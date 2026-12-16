import { roomNameTranslationsSchema } from "@hotel/contracts";

export function snapshotRoomNameTranslations(snapshot: unknown) {
  if (!snapshot || typeof snapshot !== "object" || !("nameTranslations" in snapshot)) return undefined;
  return roomNameTranslationsSchema.safeParse(snapshot.nameTranslations).data;
}
