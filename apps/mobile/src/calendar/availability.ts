import type { AvailabilityRoom } from "@hotel/contracts";
import { roomFeatureSvg } from "@hotel/design";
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

export function collapsedRoomFeatures(amenities: readonly string[], rankedFeatures: readonly string[]) {
  const roomFeatures = new Set(normalizeRoomAmenities(amenities));
  const orderedFeatures = new Set([...rankedFeatures.filter((feature) => roomFeatures.has(feature)), ...roomFeatures]);
  const artwork = new Set<string>();
  const features: string[] = [];
  for (const feature of orderedFeatures) {
    const svg = roomFeatureSvg(feature);
    if (!svg || artwork.has(svg)) continue;
    artwork.add(svg);
    features.push(feature);
    if (features.length === 4) break;
  }
  return features;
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
