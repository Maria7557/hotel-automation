import type { AvailabilityUpdate, CalendarRange } from "@hotel/contracts";
import { enumerateNights, roomAvailabilityForRange, type AvailabilityEntry } from "@hotel/domain";
import { demoRoomReference, demoRooms } from "./demo-offers";
import { mockDashboard } from "./mock";
import { hasAcceptedOffer } from "../requests/status";
import type { HotelRequest } from "./types";

const entries = new Map<string, AvailabilityEntry>();
const inventory = demoRooms.map(({ id, name, roomCount, maxAdults, maxChildren, maxGuests, beds, amenities }, index) => {
  return {
    roomId: id, name, roomCount, maxAdults, maxChildren, maxGuests, beds, amenities,
    units: index > 1 ? [] : Array.from({ length: roomCount }, (_, offset) => {
      const number = String((index + 1) * 100 + offset + 1);
      return { id: "00000000-0000-4000-8000-000000000" + number, number };
    }),
  };
});

function demoStayRoomId({ offers, roomLabel }: Pick<HotelRequest, "offers" | "roomLabel">) {
  return offers?.find((offer) => offer.status === "accepted")?.roomId ?? demoRoomReference(roomLabel)?.roomId ?? null;
}

export function demoCategoryRoomNumbers(request: HotelRequest) {
  const roomId = demoStayRoomId(request);
  return inventory.find((room) => room.roomId === roomId)?.units.map(({ number }) => number) ?? [];
}

export function demoRoomAvailability(range: CalendarRange) {
  const stays = mockDashboard.requests.filter((item) => item.status !== "cancelled" && hasAcceptedOffer(item)).map((request) => ({
    checkIn: request.checkIn, checkOut: request.checkOut, roomId: demoStayRoomId(request),
  }));
  return roomAvailabilityForRange(inventory, [...entries.values()], range, stays);
}

export function updateDemoRoomAvailability({ roomId, roomUnitId, start, endExclusive, availableCount }: AvailabilityUpdate) {
  for (const night of enumerateNights(start, endExclusive)) {
    const key = (roomUnitId ?? roomId) + night;
    if (availableCount === null) entries.delete(key);
    else entries.set(key, { night, roomId: roomUnitId ? null : roomId, roomUnitId: roomUnitId ?? null, availableCount });
  }
}
