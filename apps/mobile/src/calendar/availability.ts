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

export function availabilityFeatures(rooms: AvailabilityRoom[], selected: string[]) {
  // Keep a removed feature selectable until the user clears it after an inventory edit.
  return normalizeRoomAmenities([...rooms.flatMap((room) => room.amenities), ...selected]);
}

export function filterAvailability(rooms: AvailabilityRoom[], { category, adults, children, features }: AvailabilityFilters) {
  const selected = rooms.find((room) => room.roomId === category);
  return (selected ? [selected] : rooms).filter((room) => {
    if (!roomFitsGuestCounts(room, adults, children)) return false;
    if (!features.length) return true;
    const amenities = normalizeRoomAmenities(room.amenities);
    return features.every((feature) => amenities.includes(feature));
  });
}
