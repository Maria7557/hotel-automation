import type { AvailabilityRoom, CalendarRange, RatePeriod } from "@hotel/contracts";
import { enumerateNights } from "./dates.js";

export type AvailabilityInventory = Omit<AvailabilityRoom, "nights">;
export type AvailabilityStay = { roomId: string | null; checkIn: string; checkOut: string };
export type AvailabilityRate = Pick<RatePeriod, "roomId" | "start" | "endExclusive">;
export type AvailabilityEntry = {
  roomId: string | null;
  roomUnitId: string | null;
  night: string;
  availableCount: number;
};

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
      const hasRate = activeRates && (ratesByRoom.get(room.roomId) ?? [])
        .some(({ start, endExclusive }) => start <= date && date < endExclusive);
      return { date, limit, blockedUnitIds, reserved,
        available: hasRate === false ? 0 : Math.max(0, capacity - reserved),
        ...(hasRate === undefined ? {} : { hasRate }) };
    }),
  }));
}
