import { DEFAULT_BOOKING_PREFERENCE, type AvailabilityRoom, type CalendarRange, type CalendarRatePeriod } from "@hotel/contracts";
import { dateToEpochDay, enumerateNights, epochDayToDate } from "./dates.js";

export type AvailabilityInventory = Omit<AvailabilityRoom, "nights" | "ratePeriods">;
export type AvailabilityStay = { roomId: string | null; checkIn: string; checkOut: string };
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
  type Change = { rates: number; reserved: number; limit: number | null; blocked: number };
  const rooms = new Map(inventory.map((room) => [room.roomId, { room, changes: new Map<number, Change>() }]));
  const unitRooms = new Map(inventory.flatMap(({ roomId, units }) => units.map(({ id }) => [id, roomId] as const)));
  const first = dateToEpochDay(start);
  const endOfCalendar = dateToEpochDay("9999-12-31");
  let earliest = endOfCalendar;

  function changeAt(changes: Map<number, Change>, day: number) {
    const change = changes.get(day) ?? { rates: 0, reserved: 0, limit: null, blocked: 0 };
    changes.set(day, change);
    return change;
  }
  function addSpan(roomId: string | null, start: string, endExclusive: string, field: "rates" | "reserved") {
    const room = roomId ? rooms.get(roomId) : undefined;
    const end = dateToEpochDay(endExclusive);
    if (!room || end <= first) return;
    changeAt(room.changes, Math.max(first, dateToEpochDay(start)))[field]++;
    changeAt(room.changes, end)[field]--;
  }
  for (const rate of rates) addSpan(rate.roomId, rate.start, rate.endExclusive, "rates");
  for (const stay of stays) addSpan(stay.roomId, stay.checkIn, stay.checkOut, "reserved");
  for (const entry of entries) {
    const room = rooms.get(entry.roomId ?? unitRooms.get(entry.roomUnitId ?? "") ?? "");
    const night = dateToEpochDay(entry.night);
    if (!room || night < first) continue;
    const change = changeAt(room.changes, night);
    if (entry.roomId) change.limit = entry.availableCount;
    else change.blocked++;
    // Limits and blocks last one night. Recheck when they expire.
    changeAt(room.changes, night + 1);
  }
  for (const { room, changes } of rooms.values()) {
    let activeRates = 0;
    let reserved = 0;
    for (const [day, change] of [...changes].sort(([a], [b]) => a - b)) {
      if (day >= earliest) break;
      activeRates += change.rates;
      reserved += change.reserved;
      if (activeRates > 0 && remainingRooms(room.roomCount, change.limit, change.blocked, reserved) > 0) {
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
  // Count each reservation once per occupied night, even on a same-day turnover.
  // A stay reserves a category and does not assign a physical room number.
  const reservations = new Map<string, number>();
  for (const { roomId, checkIn, checkOut } of stays) {
    if (!roomId) continue;
    for (const date of dates) {
      if (date < checkIn || date >= checkOut) continue;
      const key = roomId + date;
      reservations.set(key, (reservations.get(key) ?? 0) + 1);
    }
  }
  return inventory.map((room) => ({
    ...room,
    ...(activeRates ? { ratePeriods: ratesByRoom.get(room.roomId) ?? [] } : {}),
    nights: dates.map((date) => {
      const limit = limits.get(room.roomId + date) ?? null;
      const blockedUnitIds = room.units.filter(({ id }) => blocks.has(id + date)).map(({ id }) => id);
      const reserved = reservations.get(room.roomId + date) ?? 0;
      const rate = ratesByRoom.get(room.roomId)?.find(({ start, endExclusive }) => start <= date && date < endExclusive);
      const hasRate = activeRates && !!rate;
      return { date, limit, blockedUnitIds, reserved,
        available: hasRate === false ? 0 : remainingRooms(room.roomCount, limit, blockedUnitIds.length, reserved),
        ...(hasRate === undefined ? {} : { hasRate }),
        ...(rate ? { nightlyRate: { amountCents: rate.nightlyBaseCents, currency: rate.currency } } : {}) };
    }),
  }));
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
