import type { AvailabilityUpdate, CalendarRange } from "@hotel/contracts";
import { enumerateNights, roomAvailabilityForRange, type AvailabilityEntry } from "@hotel/domain";
import { demoRoomReference } from "./demo-offers";

const entries = new Map<string, AvailabilityEntry>();
const inventory = ["Deluxe Room", "Junior Suite", "Family Room", "Classic Double"].map((name, index) => {
  const roomCount = [4, 2, 3, 6][index]!;
  return {
    roomId: demoRoomReference(name)!.roomId, name, roomCount,
    units: index > 1 ? [] : Array.from({ length: roomCount }, (_, offset) => {
      const number = String((index + 1) * 100 + offset + 1);
      return { id: "00000000-0000-4000-8000-000000000" + number, number };
    }),
  };
});

export function demoRoomAvailability(range: CalendarRange) {
  return roomAvailabilityForRange(inventory, [...entries.values()], range);
}

export function updateDemoRoomAvailability({ roomId, roomUnitId, start, endExclusive, availableCount }: AvailabilityUpdate) {
  for (const night of enumerateNights(start, endExclusive)) {
    const key = (roomUnitId ?? roomId) + night;
    if (availableCount === null) entries.delete(key);
    else entries.set(key, { night, roomId: roomUnitId ? null : roomId, roomUnitId: roomUnitId ?? null, availableCount });
  }
}
