import { roomFeatureIconKey, roomFeatureSvg } from "@hotel/design";
import { normalizeRoomAmenities, rankRoomFeatures } from "@hotel/i18n";
import { escapeHtml } from "./security.js";

export function roomTitleFeaturesByRoom(rooms: readonly { id: string; amenities: readonly string[] }[]) {
  const catalogue = rooms.map(({ id, amenities }) => {
    const features = new Map<string, string>();
    for (const feature of normalizeRoomAmenities(amenities)) {
      const key = roomFeatureIconKey(feature);
      if (key && !features.has(key)) features.set(key, feature);
    }
    return { id, features };
  });
  const ranked = rankRoomFeatures(catalogue.map(({ features }) => ({ amenities: [...features.keys()] })));
  return new Map(catalogue.map(({ id, features }) => [
    id, ranked.filter((key) => features.has(key)).slice(0, 4).map((key) => features.get(key)!),
  ]));
}

export function roomTitle(name: string, features: readonly string[] = []) {
  const icons = new Map<string, string>();
  for (const feature of normalizeRoomAmenities(features)) {
    const key = roomFeatureIconKey(feature);
    if (key && !icons.has(key)) icons.set(key, feature);
    if (icons.size === 4) break;
  }
  return { name, features: [...icons.values()] };
}

export function renderRoomTitle(name: string, features?: readonly string[]): string {
  const title = roomTitle(name, features);
  const icons = title.features.map((feature) => roomFeatureSvg(feature)).join("");
  return `${icons ? `<span aria-hidden="true" style="display:inline-flex;gap:3px;vertical-align:middle;margin-inline-end:6px">${icons}</span>` : ""}${escapeHtml(title.name)}`;
}
