import type { AvailabilityRoom, CalendarRange } from "@hotel/contracts";
import { enumerateNights } from "./dates.js";

export type AvailabilityInventory = Omit<AvailabilityRoom, "nights">;
export type AvailabilityEntry = {
  roomId: string | null;
  roomUnitId: string | null;
  night: string;
  availableCount: number;
};

// A category limit is an upper bound. Releasing a physical room never lifts
// that limit, and increasing a limit never releases a physical room.
export function roomAvailabilityForRange(
  inventory: AvailabilityInventory[], entries: AvailabilityEntry[], range: CalendarRange,
): AvailabilityRoom[] {
  const limits = new Map<string, number>();
  const blocks = new Set<string>();
  for (const { roomId, roomUnitId, night, availableCount } of entries) {
    if (roomId) limits.set(roomId + night, availableCount);
    if (roomUnitId) blocks.add(roomUnitId + night);
  }
  const dates = enumerateNights(range.start, range.endExclusive);
  return inventory.map((room) => ({
    ...room,
    nights: dates.map((date) => {
      const limit = limits.get(room.roomId + date) ?? null;
      const blockedUnitIds = room.units.filter(({ id }) => blocks.has(id + date)).map(({ id }) => id);
      const available = Math.min(limit ?? room.roomCount, room.roomCount - blockedUnitIds.length);
      return { date, limit, blockedUnitIds, available };
    }),
  }));
}
