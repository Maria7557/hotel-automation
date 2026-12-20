import type { AvailabilityRoom, CustomRoomCase, MealPlan, Occupancy } from "@hotel/contracts";
import { dateToEpochDay } from "./dates.js";
import { roomStayAvailable } from "./room-availability.js";

type RequestedRoom = { checkIn: string; checkOut: string; occupancy: Occupancy; mealPlan: MealPlan | null };

function matchesGuestCounts(rule: CustomRoomCase, adults: number, children: number) {
  return rule.totalGuests === undefined
    ? adults === rule.adults && children === rule.children
    : adults + children <= rule.totalGuests && adults <= rule.adults && children <= rule.children;
}

export function matchingRoomCase(cases: readonly CustomRoomCase[], request: RequestedRoom) {
  const { checkIn, checkOut, occupancy: { adults, childAges }, mealPlan } = request;
  const nights = dateToEpochDay(checkOut) - dateToEpochDay(checkIn);
  return cases.find((rule) => matchesGuestCounts(rule, adults, childAges.length) &&
    mealPlan !== null && rule.mealPlans.includes(mealPlan) &&
    (!rule.nights || (nights >= rule.nights.from && nights <= rule.nights.to)) &&
    (!rule.dates || (checkIn >= rule.dates.from && checkOut <= rule.dates.to)) &&
    (!rule.childAges || childAges.every((age) => age >= rule.childAges!.from && age <= rule.childAges!.to)));
}

type Unit = AvailabilityRoom["units"][number];
type Slot = { roomId: string; unit?: Unit };
type Edge = { to: number; capacity: number; reverse: Edge };

export function matchCustomRoomSlots(
  inventory: AvailabilityRoom[], offset: number, nights: number,
  parties: ReadonlyArray<{ rule: CustomRoomCase | undefined; roomIds: readonly string[] }>,
): Slot[] | undefined {
  const graph: Edge[][] = parties.map(() => []);
  const node = () => graph.push([]) - 1;
  const sink = node();
  function connect(from: number, to: number, capacity: number) {
    const forward = { to, capacity } as Edge;
    const reverse = { to: from, capacity: 0, reverse: forward };
    forward.reverse = reverse;
    graph[from]!.push(forward);
    graph[to]!.push(reverse);
    return forward;
  }
  const slots = new Map<number, Slot>();
  const byRoom = new Map<string, number[]>();
  for (const available of inventory) {
    const room = { ...available, nights: available.nights.slice(offset, offset + nights) };
    if (!roomStayAvailable(room, nights)) continue;
    const roomNode = node();
    const capacity = Math.min(parties.length, ...room.nights.map((night) => night.available));
    connect(roomNode, sink, capacity);
    const addSlot = (unit?: Unit) => {
      const slot = node();
      slots.set(slot, { roomId: room.roomId, ...(unit ? { unit } : {}) });
      connect(slot, roomNode, 1);
      return slot;
    };
    byRoom.set(room.roomId, [
      ...room.units.filter(({ id }) => roomStayAvailable(room, nights, id)).map(addSlot),
      ...Array.from({ length: Math.min(capacity, Math.max(0, room.roomCount - room.units.length)) }, () => addSlot()),
    ]);
  }

  const choices = parties.map(({ roomIds, rule }, index) => {
    const configured = new Map(rule?.rooms.map((room) => [room.roomId, room]));
    const rooms = rule ? [...configured.keys()].filter((id) => roomIds.includes(id))
      .concat(roomIds.filter((id) => !configured.has(id))) : roomIds;
    return rooms.flatMap((id) => {
      const preference = configured.get(id);
      if (preference?.excluded) return [];
      const slotIds = byRoom.get(id) ?? [];
      if (!preference?.units.length) return slotIds.map((slot) => connect(index, slot, 1));
      const ordered = new Map(preference.units.map((unit, rank) => [unit.number.toLowerCase(), { ...unit, rank }]));
      const eligible = slotIds.map((slot) => {
        const unit = slots.get(slot)?.unit;
        return { slot, preference: unit && ordered.get(unit.number.toLowerCase()), numbered: !!unit };
      }).filter((slot) => !slot.preference?.excluded);
      return eligible.sort((a, b) => Number(b.numbered) - Number(a.numbered) ||
        (a.preference?.rank ?? slotIds.length + ordered.size) - (b.preference?.rank ?? slotIds.length + ordered.size))
        .map(({ slot }) => connect(index, slot, 1));
    });
  });

  // Route one party at a time. A residual path can move an earlier party to
  // another slot when two parties need the same unit or a category hits its limit.
  for (const [party, edges] of choices.entries()) {
    if (!edges.length) return;
    const queue = [party];
    const previous = new Map<number, Edge>();
    for (let cursor = 0; cursor < queue.length && !previous.has(sink); cursor++) {
      for (const edge of graph[queue[cursor]!]!) {
        if (!edge.capacity || edge.to === party || previous.has(edge.to)) continue;
        previous.set(edge.to, edge);
        queue.push(edge.to);
      }
    }
    if (!previous.has(sink)) return;
    for (let current = sink; current !== party;) {
      const edge = previous.get(current)!;
      edge.capacity--;
      edge.reverse.capacity++;
      current = edge.reverse.to;
    }
  }
  return choices.map((edges) => slots.get(edges.find((edge) => edge.capacity === 0)!.to)!);
}
