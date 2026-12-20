import { italian } from "./catalog.js";
import type { Language } from "./index.js";

export const roomAmenityOptions = [
  "Premium room",
  "Wi-Fi", "Air conditioning", "Private bathroom", "Breakfast", "Balcony", "Terrace",
  "Sea view", "City view", "Courtyard view", "Kitchen", "Minibar", "Coffee machine",
  "TV", "Sky TV", "Beach service", "Safe", "Workspace", "Soundproofing", "Accessible", "Parking",
] as const satisfies readonly (keyof typeof italian)[];

// Older rooms and offer snapshots can contain translated defaults or API codes.
// Only match room features, so custom text never becomes a staff UI translation.
const knownFeatures = [
  ...roomAmenityOptions, "Garden view", "Heating", "Hair dryer", "Desk",
  "Pool", "Pets allowed", "Breakfast included", "Flat-screen TV", "Free Wi-Fi",
] as const satisfies readonly (keyof typeof italian)[];
type Feature = typeof knownFeatures[number];
const aliases = new Map<string, Feature>([
  ["wifi", "Wi-Fi"], ["cort view", "Courtyard view"], ["vista cortile", "Courtyard view"],
  ["vista città", "City view"], ["vista giardino", "Garden view"], ["accessibile", "Accessible"],
  ["spazio di lavoro", "Workspace"], ["insonorizzazione", "Soundproofing"],
]);
for (const key of knownFeatures) {
  aliases.set(key.toLowerCase(), key);
  aliases.set(italian[key].toLowerCase(), key);
}

function featureKey(value: string) {
  return aliases.get(value.trim().toLowerCase().replaceAll("_", " "));
}

export function normalizeRoomAmenities(values: readonly string[]): string[] {
  return [...new Set(values.map((value) => featureKey(value) ?? value))];
}

export function roomAmenityLabel(value: string, language: Language): string {
  const key = featureKey(value);
  if (!key) return value;
  return language === "it" ? italian[key] : key;
}

/** Features present in only part of the catalogue, ranked by the number of categories that have them. */
export function rankRoomFeatures(rooms: readonly { amenities: readonly string[] }[]): string[] {
  const counts = new Map<string, number>();
  for (const { amenities } of rooms) {
    for (const feature of normalizeRoomAmenities(amenities)) {
      counts.set(feature, (counts.get(feature) ?? 0) + 1);
    }
  }
  return [...counts]
    .filter(([, count]) => count < rooms.length)
    .sort(([left, leftCount], [right, rightCount]) =>
      leftCount - rightCount || (left < right ? -1 : left === right ? 0 : 1))
    .map(([feature]) => feature);
}

export function roomFeatureMarker(amenities: readonly string[], rankedFeatures: readonly string[]): string | undefined {
  const ownFeatures = new Set(normalizeRoomAmenities(amenities));
  return rankedFeatures.find((feature) => ownFeatures.has(feature));
}
