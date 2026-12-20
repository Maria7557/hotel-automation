import { DEFAULT_BOOKING_PREFERENCE, type AvailabilityRoom, type CalendarRange, type CalendarRatePeriod } from "@hotel/contracts";
import { dateToEpochDay, enumerateNights, epochDayToDate } from "./dates.js";

export type AvailabilityInventory = Omit<AvailabilityRoom, "nights" | "ratePeriods">;
export type AvailabilityStay = { roomId: string | null; roomUnitId?: string | null; checkIn: string; checkOut: string };
export type AvailabilityEntry = {
  roomId: string | null;
  roomUnitId: string | null;
  night: string;
  availableCount: number;
};

export function sortRoomsByPriority<T extends Pick<AvailabilityRoom, "bookingPreference" | "maxGuests">>(rooms: readonly T[]) {
  return [...rooms].sort((left, right) =>
    (right.bookingPreference ?? DEFAULT_BOOKING_PREFERENCE) - (left.bookingPreference ?? DEFAULT_BOOKING_PREFERENCE)
    || left.maxGuests - right.maxGuests);
}

function remainingRooms(roomCount: number, limit: number | null, blocked: number, reserved: number) {
  return Math.max(0, Math.min(limit ?? roomCount, roomCount - blocked) - reserved);
}

export function firstAvailableDay(start: string, inventory: AvailabilityInventory[], entries: AvailabilityEntry[],
  stays: AvailabilityStay[], rates: readonly Pick<CalendarRatePeriod, "roomId" | "start" | "endExclusive">[]): string | null {
  type Change = { rates: number; reserved: number; limit: number | null; blocked: string[]; units: Map<string, number> };
  const rooms = new Map(inventory.map((room) => [room.roomId, { room, changes: new Map<number, Change>() }]));
  const unitRooms = new Map(inventory.flatMap(({ roomId, units }) => units.map(({ id }) => [id, roomId] as const)));
  const first = dateToEpochDay(start);
  const endOfCalendar = dateToEpochDay("9999-12-31");
  let earliest = endOfCalendar;

  function changeAt(changes: Map<number, Change>, day: number) {
    const change: Change = changes.get(day) ?? { rates: 0, reserved: 0, limit: null, blocked: [], units: new Map() };
    changes.set(day, change);
    return change;
  }
  function addSpan(roomId: string | null, start: string, endExclusive: string, field: "rates" | "reserved", roomUnitId?: string | null) {
    const room = roomId ? rooms.get(roomId) : undefined;
    const end = dateToEpochDay(endExclusive);
    if (!room || end <= first) return;
    const arrival = changeAt(room.changes, Math.max(first, dateToEpochDay(start)));
    const departure = changeAt(room.changes, end);
    arrival[field]++;
    departure[field]--;
    if (roomUnitId && unitRooms.get(roomUnitId) === roomId) {
      arrival.units.set(roomUnitId, (arrival.units.get(roomUnitId) ?? 0) + 1);
      departure.units.set(roomUnitId, (departure.units.get(roomUnitId) ?? 0) - 1);
    }
  }
  for (const rate of rates) addSpan(rate.roomId, rate.start, rate.endExclusive, "rates");
  for (const { roomId, roomUnitId, checkIn, checkOut } of stays) {
    addSpan((roomUnitId && unitRooms.get(roomUnitId)) || roomId, checkIn, checkOut, "reserved", roomUnitId);
  }
  for (const entry of entries) {
    const room = rooms.get(entry.roomId ?? unitRooms.get(entry.roomUnitId ?? "") ?? "");
    const night = dateToEpochDay(entry.night);
    if (!room || night < first) continue;
    const change = changeAt(room.changes, night);
    if (entry.roomId) change.limit = entry.availableCount;
    else if (entry.roomUnitId) change.blocked.push(entry.roomUnitId);
    // Limits and blocks last one night. Recheck when they expire.
    changeAt(room.changes, night + 1);
  }
  for (const { room, changes } of rooms.values()) {
    let activeRates = 0;
    let reserved = 0;
    const reservedUnits = new Map<string, number>();
    for (const [day, change] of [...changes].sort(([a], [b]) => a - b)) {
      if (day >= earliest) break;
      activeRates += change.rates;
      reserved += change.reserved;
      for (const [id, delta] of change.units) {
        const count = (reservedUnits.get(id) ?? 0) + delta;
        if (count) reservedUnits.set(id, count);
        else reservedUnits.delete(id);
      }
      const blocked = change.blocked.filter((id) => !reservedUnits.has(id)).length;
      if (activeRates > 0 && remainingRooms(room.roomCount, change.limit, blocked, reserved) > 0) {
        earliest = day;
        break;
      }
    }
  }
  return earliest < endOfCalendar ? epochDayToDate(earliest) : null;
}

// A category limit is an upper bound. Releasing a physical room never lifts
// that limit, and increasing a limit never releases a physical room.
export function roomAvailabilityForRange(
  inventory: AvailabilityInventory[], entries: AvailabilityEntry[], range: CalendarRange, stays: AvailabilityStay[],
  activeRates?: readonly CalendarRatePeriod[],
): AvailabilityRoom[] {
  const limits = new Map<string, number>();
  const blocks = new Set<string>();
  for (const { roomId, roomUnitId, night, availableCount } of entries) {
    if (roomId) limits.set(roomId + night, availableCount);
    if (roomUnitId) blocks.add(roomUnitId + night);
  }
  const dates = enumerateNights(range.start, range.endExclusive);
  const ratesByRoom = new Map<string, CalendarRatePeriod[]>();
  for (const rate of activeRates ?? []) {
    if (rate.start >= range.endExclusive || rate.endExclusive <= range.start) continue;
    const rates = ratesByRoom.get(rate.roomId) ?? [];
    rates.push(rate);
    ratesByRoom.set(rate.roomId, rates);
  }
  for (const rates of ratesByRoom.values()) {
    rates.sort((a, b) => a.nightlyBaseCents - b.nightlyBaseCents || a.currency.localeCompare(b.currency));
  }
  const reservations = new Map<string, { count: number; unitIds: Set<string> }>();
  const unitRooms = new Map(inventory.flatMap(({ roomId, units }) => units.map(({ id }) => [id, roomId] as const)));
  for (const { roomId: bookedRoomId, roomUnitId, checkIn, checkOut } of stays) {
    const assignedRoomId = roomUnitId && unitRooms.get(roomUnitId);
    const roomId = assignedRoomId || bookedRoomId;
    if (!roomId) continue;
    for (const date of dates) {
      if (date < checkIn || date >= checkOut) continue;
      const key = roomId + date;
      const held = reservations.get(key) ?? { count: 0, unitIds: new Set<string>() };
      held.count++;
      if (roomUnitId && assignedRoomId) held.unitIds.add(roomUnitId);
      reservations.set(key, held);
    }
  }
  return inventory.map((room) => ({
    ...room,
    ...(activeRates ? { ratePeriods: ratesByRoom.get(room.roomId) ?? [] } : {}),
    nights: dates.map((date) => {
      const limit = limits.get(room.roomId + date) ?? null;
      const blockedUnitIds = room.units.filter(({ id }) => blocks.has(id + date)).map(({ id }) => id);
      const held = reservations.get(room.roomId + date);
      const reserved = held?.count ?? 0;
      const unoccupiedBlocks = blockedUnitIds.filter((id) => !held?.unitIds.has(id)).length;
      const rate = ratesByRoom.get(room.roomId)?.find(({ start, endExclusive }) => start <= date && date < endExclusive);
      const hasRate = activeRates && !!rate;
      return { date, limit, blockedUnitIds, reserved,
        ...(held?.unitIds.size ? { reservedUnitIds: [...held.unitIds] } : {}),
        available: hasRate === false ? 0 : remainingRooms(room.roomCount, limit, unoccupiedBlocks, reserved),
        ...(hasRate === undefined ? {} : { hasRate }),
        ...(rate ? { nightlyRate: { amountCents: rate.nightlyBaseCents, currency: rate.currency } } : {}) };
    }),
  }));
}

export function roomStayAvailable(room: AvailabilityRoom, nightCount: number, roomUnitId?: string | null) {
  return nightCount > 0 && room.nights.length === nightCount &&
    (!roomUnitId || room.units.some(({ id }) => id === roomUnitId)) &&
    room.nights.every(({ available, blockedUnitIds, reservedUnitIds }) => available > 0 &&
      (!roomUnitId || (!blockedUnitIds.includes(roomUnitId) && !reservedUnitIds?.includes(roomUnitId))));
}

export function roomInventorySlots(
  availability: ReadonlyArray<{ roomId: string; nights: ReadonlyArray<{ available: number }> }>,
  nightCount: number,
  limit: number,
): string[] {
  return availability.flatMap(({ roomId, nights }) => {
    const count = nights.length === nightCount ? Math.min(...nights.map(({ available }) => available)) : 0;
    return Array.from({ length: Math.min(limit, count) }, () => roomId);
  });
}

export function matchRequestedRooms(
  slots: readonly string[],
  candidates: ReadonlyArray<{ has(roomId: string): boolean }>,
  partySizes: readonly number[],
  capacities?: ReadonlyMap<string, number>,
): string[] | null {
  const exactFit = (index: number, slot: number) => capacities?.get(slots[slot]!) === partySizes[index];
  const slotOrder = partySizes.map((_, index) => slots.map((_, slot) => slot).sort((left, right) =>
    Number(exactFit(index, right)) - Number(exactFit(index, left)),
  ));
  const assignments = new Map<number, number>();

  // Move flexible requests to another slot to free a constrained room's match.
  function assign(index: number, visited: Set<number>, preserveExact: boolean, exactOnly = false): boolean {
    for (const slot of slotOrder[index]!) {
      if (visited.has(slot) || !candidates[index]!.has(slots[slot]!) || (exactOnly && !exactFit(index, slot))) continue;
      visited.add(slot);
      const occupant = assignments.get(slot);
      if (occupant === undefined || assign(occupant, visited, preserveExact, preserveExact && exactFit(occupant, slot))) {
        assignments.set(slot, index);
        return true;
      }
    }
    return false;
  }

  const order = partySizes.map((_, index) => index);
  if (capacities) order.sort((left, right) => partySizes[right]! - partySizes[left]!);
  if (!order.every((index) => assign(index, new Set(), !!capacities) ||
    (!!capacities && assign(index, new Set(), false)))) return null;
  const roomIds: string[] = [];
  for (const [slot, index] of assignments) roomIds[index] = slots[slot]!;
  return roomIds;
}
