import { roomTitleFeaturesByRoom } from "@hotel/templates";
import { toDomainRoomPhotos } from "../adapters/domain.js";
import type { RoomProfile } from "../repositories/types.js";

export type RoomTitleCatalogue = readonly { id: string; amenities: readonly string[] }[];

function record(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function withCurrentRoomDetails(snapshot: Record<string, unknown>, rooms: readonly RoomProfile[]): Record<string, unknown> {
  if (!Array.isArray(snapshot.options) || !snapshot.options.length) return snapshot;
  const titles = roomTitleFeaturesByRoom(rooms);
  const roomsById = new Map(rooms.map((room) => [room.id, room]));
  const options = snapshot.options.map((option: unknown) => {
    if (!record(option) || typeof option.roomId !== "string") return option;
    const room = roomsById.get(option.roomId);
    if (!room) return option;
    const roomSnapshot = record(option.roomSnapshot) ? option.roomSnapshot : {};
    return { ...option, roomSnapshot: {
      ...roomSnapshot,
      featureIcons: titles.get(room.id) ?? [],
      photos: toDomainRoomPhotos(room),
    } };
  });
  return { ...snapshot, options };
}
