import { DEFAULT_BOOKING_PREFERENCE, type AvailabilityRoom, type CalendarRange, type RatePeriod } from "@hotel/contracts";
import { enumerateNights, nearestCalendarDay } from "./dates.js";

export type AvailabilityInventory = Omit<AvailabilityRoom, "nights">;
export type AvailabilityStay = { roomId: string | null; checkIn: string; checkOut: string };
type AvailabilityRate = Pick<RatePeriod, "roomId" | "start" | "endExclusive" | "nightlyBaseCents" | "currency">;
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

export function nearestRatedDay(day: string, rates: readonly Pick<AvailabilityRate, "start" | "endExclusive">[]) {
  return nearestCalendarDay(day, rates.map(({ start, endExclusive }) => ({
    start, endInclusive: new Date(Date.parse(endExclusive) - 86_400_000).toISOString().slice(0, 10),
  })));
}

// A category limit is an upper bound. Releasing a physical room never lifts
// that limit, and increasing a limit never releases a physical room.
export function roomAvailabilityForRange(
  inventory: AvailabilityInventory[], entries: AvailabilityEntry[], range: CalendarRange, stays: AvailabilityStay[],
  activeRates?: readonly AvailabilityRate[],
): AvailabilityRoom[] {
  const limits = new Map<string, number>();
  const blocks = new Set<string>();
  for (const { roomId, roomUnitId, night, availableCount } of entries) {
    if (roomId) limits.set(roomId + night, availableCount);
    if (roomUnitId) blocks.add(roomUnitId + night);
  }
  const dates = enumerateNights(range.start, range.endExclusive);
  const ratesByRoom = new Map<string, AvailabilityRate[]>();
  for (const rate of activeRates ?? []) {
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
    nights: dates.map((date) => {
      const limit = limits.get(room.roomId + date) ?? null;
      const blockedUnitIds = room.units.filter(({ id }) => blocks.has(id + date)).map(({ id }) => id);
      const reserved = reservations.get(room.roomId + date) ?? 0;
      const capacity = Math.min(limit ?? room.roomCount, room.roomCount - blockedUnitIds.length);
      const rate = ratesByRoom.get(room.roomId)?.find(({ start, endExclusive }) => start <= date && date < endExclusive);
      const hasRate = activeRates && !!rate;
      return { date, limit, blockedUnitIds, reserved,
        available: hasRate === false ? 0 : Math.max(0, capacity - reserved),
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
