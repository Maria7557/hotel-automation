import type { AvailabilityUpdate, CalendarRange } from "@hotel/contracts";
import { enumerateNights, firstAvailableDay, roomAvailabilityForRange, type AvailabilityEntry } from "@hotel/domain";
import { demoRates, demoRoomReference, demoRooms } from "./demo-offers";
import { mockDashboard } from "./mock";
import type { HotelRequest } from "./types";

const entries = new Map<string, AvailabilityEntry>();
const inventory = demoRooms.filter(({ active }) => active).map(({ id, name, roomCount, maxAdults, maxChildren, maxGuests, bookingPreference, beds, amenities, rateDiscounts }, index) => {
  return {
    roomId: id, name, roomCount, maxAdults, maxChildren, maxGuests, bookingPreference, beds, amenities, rateDiscounts,
    units: index > 1 ? [] : Array.from({ length: roomCount }, (_, offset) => {
      const number = String((index + 1) * 100 + offset + 1);
      return { id: "00000000-0000-4000-8000-000000000" + number, number };
    }),
  };
});

export function demoStayRoomId({ offers, roomLabel }: Pick<HotelRequest, "offers" | "roomLabel">) {
  return offers?.find((offer) => offer.status === "accepted")?.roomId ?? demoRoomReference(roomLabel)?.roomId ?? null;
}

export function demoCategoryRoomNumbers(request: HotelRequest) {
  const roomId = demoStayRoomId(request);
  return inventory.find((room) => room.roomId === roomId)?.units.map(({ number }) => number) ?? [];
}

export function demoRoomAvailability(range: CalendarRange, near?: string | undefined) {
  const stays = mockDashboard.requests.filter((item) => item.status === "booked").map((request) => ({
    checkIn: request.checkIn, checkOut: request.checkOut, roomId: demoStayRoomId(request),
  }));
  const rates = demoRates.filter(({ active, roomId }) => active && inventory.some((room) => room.roomId === roomId));
  const overrides = [...entries.values()];
  return {
    rooms: roomAvailabilityForRange(inventory, overrides, range, stays, rates),
    ...(near ? { nearestDay: firstAvailableDay(near, inventory, overrides, stays, rates) } : {}),
  };
}

export function updateDemoRoomAvailability({ roomId, roomUnitId, start, endExclusive, availableCount }: AvailabilityUpdate) {
  for (const night of enumerateNights(start, endExclusive)) {
    const key = (roomUnitId ?? roomId) + night;
    if (availableCount === null) entries.delete(key);
    else entries.set(key, { night, roomId: roomUnitId ? null : roomId, roomUnitId: roomUnitId ?? null, availableCount });
  }
}
