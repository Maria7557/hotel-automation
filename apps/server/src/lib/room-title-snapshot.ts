import { roomTitleFeaturesByRoom } from "@hotel/templates";

export type RoomTitleCatalogue = readonly { id: string; amenities: readonly string[] }[];

function record(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function withRoomTitleFeatures(snapshot: Record<string, unknown>, rooms: RoomTitleCatalogue): Record<string, unknown> {
  if (!Array.isArray(snapshot.options) || !snapshot.options.length) return snapshot;
  const titles = roomTitleFeaturesByRoom(rooms);
  const options = snapshot.options.map((option: unknown) => {
    if (!record(option) || typeof option.roomId !== "string") return option;
    const featureIcons = titles.get(option.roomId);
    if (!featureIcons) return option;
    const roomSnapshot = record(option.roomSnapshot) ? option.roomSnapshot : {};
    return { ...option, roomSnapshot: { ...roomSnapshot, featureIcons } };
  });
  return { ...snapshot, options };
}
