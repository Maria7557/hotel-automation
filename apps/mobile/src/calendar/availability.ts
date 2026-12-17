import type { AvailabilityRoom } from "@hotel/contracts";
import { roomFeatureIconKey } from "@hotel/design";
import { roomFitsGuestCounts } from "@hotel/domain";
import { normalizeRoomAmenities, rankRoomFeatures } from "@hotel/i18n";

export type AvailabilityFilters = {
  category: string;
  adults: number;
  children: number;
  features: string[];
};

export const defaultAvailabilityFilters: AvailabilityFilters = { category: "", adults: 1, children: 0, features: [] };

export const availabilityFeatures = rankRoomFeatures;

export function availabilityRoomFeatureIcons(rooms: readonly Pick<AvailabilityRoom, "roomId" | "amenities">[]) {
  const featuresByRoom = rooms.map(({ roomId, amenities }) => {
    const features = new Map<string, string>();
    for (const feature of normalizeRoomAmenities(amenities)) {
      const key = roomFeatureIconKey(feature);
      if (key && !features.has(key)) features.set(key, feature);
    }
    return { roomId, features };
  });
  const rankedIcons = rankRoomFeatures(featuresByRoom.map(({ features }) => ({ amenities: [...features.keys()] })));
  return new Map(featuresByRoom.map(({ roomId, features }) => [
    roomId, rankedIcons.filter((key) => features.has(key)).slice(0, 4).map((key) => features.get(key)!),
  ]));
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
