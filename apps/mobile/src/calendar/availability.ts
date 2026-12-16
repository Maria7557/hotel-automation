import type { AvailabilityRoom } from "@hotel/contracts";
import { roomFitsGuestCounts } from "@hotel/domain";
import { normalizeRoomAmenities } from "@hotel/i18n";

export type AvailabilityFilters = {
  category: string;
  adults: number;
  children: number;
  features: string[];
};

export const defaultAvailabilityFilters: AvailabilityFilters = { category: "", adults: 1, children: 0, features: [] };

export function availabilityFeatures(rooms: AvailabilityRoom[]) {
  const counts = new Map<string, number>();
  for (const room of rooms) {
    for (const feature of normalizeRoomAmenities(room.amenities)) {
      counts.set(feature, (counts.get(feature) ?? 0) + 1);
    }
  }
  return [...counts].filter(([, count]) => count < rooms.length).map(([feature]) => feature);
}

export function filterAvailability(rooms: AvailabilityRoom[], { category, adults, children, features }: AvailabilityFilters) {
  const selected = rooms.find((room) => room.roomId === category);
  const options = features.length ? availabilityFeatures(rooms) : [];
  const required = features.filter((feature) => options.includes(feature));
  return (selected ? [selected] : rooms).filter((room) => {
    if (!roomFitsGuestCounts(room, adults, children)) return false;
    if (!required.length) return true;
    const amenities = normalizeRoomAmenities(room.amenities);
    return required.every((feature) => amenities.includes(feature));
  });
}
