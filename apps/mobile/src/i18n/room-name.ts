import { localizedRoomName, type RoomNameTranslations } from "@hotel/contracts";
import { getLanguage } from "./index";

export function staffRoomName({ name, nameTranslations }: { name: string; nameTranslations?: RoomNameTranslations | undefined }) {
  return localizedRoomName(name, nameTranslations, getLanguage());
}
