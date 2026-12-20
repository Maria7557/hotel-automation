import { staffRoomName } from "../i18n/room-name";
import { createContext, useContext, type ReactNode } from "react";
import { StyleSheet, type StyleProp, type TextStyle } from "react-native";
import type { RoomNameTranslations } from "@hotel/contracts";
import { theme } from "@hotel/design";
import { roomAmenityLabel } from "@hotel/i18n";
import { getLanguage, t } from "../i18n";
import { RoomTitle, roomCapacityLabel, useRoomTitle } from "./RoomTitle";
import { DetailLink } from "./DetailLink";
import { Tooltip } from "./Tooltip";

export const RoomNavigation = createContext({ openRoom: (_id: string) => {}, roomOpen: false });
export const useRoomNavigation = () => useContext(RoomNavigation);

export function RoomLink({ roomId, name, nameTranslations, style, plain, children, lines, hint, features, iconsOnly, maxGuests, hideDecorations, alignedDecorations }: {
  roomId: string;
  name: string;
  nameTranslations?: RoomNameTranslations | undefined;
  style?: StyleProp<TextStyle>;
  plain?: boolean;
  lines?: number | undefined;
  hint?: string | undefined;
  features?: readonly string[] | undefined;
  iconsOnly?: boolean;
  maxGuests?: number;
  hideDecorations?: boolean;
  alignedDecorations?: boolean;
  children?: ReactNode;
}) {
  const { openRoom } = useRoomNavigation();
  const label = staffRoomName({ name, nameTranslations });
  const title = useRoomTitle(roomId, label, features);
  const content = <RoomTitle roomId={roomId} name={title.name} features={title.features} grid
    iconsOnly={iconsOnly} maxGuests={maxGuests} hideDecorations={hideDecorations} alignedDecorations={alignedDecorations}
    lines={lines} style={[style, !plain && styles.label]}>{children}</RoomTitle>;
  const linkLabel = t("View room {{v0}}", { v0: label });
  const accessibleLabel = [linkLabel, ...title.features.map((value) => roomAmenityLabel(value, getLanguage()))];
  const capacity = maxGuests ?? (alignedDecorations ? title.maxGuests : undefined);
  if (!hideDecorations && capacity !== undefined) accessibleLabel.push(roomCapacityLabel(capacity));
  const link = { kind: "room" as const, id: roomId, label: accessibleLabel.join(" · "), style: styles.link };
  if (!hint) return <DetailLink {...link} onOpen={() => openRoom(roomId)}>{content}</DetailLink>;
  return <Tooltip passive content={hint}>{({ triggerProps, dismiss }) =>
    <DetailLink {...link} {...triggerProps} onOpen={() => { dismiss(); openRoom(roomId); }}>{content}</DetailLink>}
  </Tooltip>;
}

const styles = StyleSheet.create({
  link: { minHeight: theme.controls.helperSize, maxWidth: "100%", flexShrink: 1, alignSelf: "flex-start", justifyContent: "center" },
  label: { color: theme.colors.action, textDecorationLine: "underline" },
});
