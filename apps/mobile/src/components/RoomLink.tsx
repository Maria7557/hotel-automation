import { staffRoomName } from "../i18n/room-name";
import { createContext, useContext, type ReactNode } from "react";
import { StyleSheet, Text, View, type StyleProp, type TextStyle } from "react-native";
import type { RoomNameTranslations } from "@hotel/contracts";
import { theme } from "@hotel/design";
import { roomAmenityLabel } from "@hotel/i18n";
import { getLanguage, t } from "../i18n";
import { RoomFeatureIcon } from "./RoomFeatureIcon";
import { DetailLink } from "./DetailLink";
import { Tooltip } from "./Tooltip";

export const RoomNavigation = createContext({ openRoom: (_id: string) => {}, roomOpen: false });
export const useRoomNavigation = () => useContext(RoomNavigation);

export function RoomLink({ roomId, name, nameTranslations, style, plain, children, lines, hint, features = [], iconsOnly }: {
  roomId: string;
  name: string;
  nameTranslations?: RoomNameTranslations | undefined;
  style?: StyleProp<TextStyle>;
  plain?: boolean;
  lines?: number | undefined;
  hint?: string | undefined;
  features?: readonly string[] | undefined;
  iconsOnly?: boolean;
  children?: ReactNode;
}) {
  const { openRoom } = useRoomNavigation();
  const label = staffRoomName({ name, nameTranslations });
  const details = <>
    <Text numberOfLines={lines} style={[style, !plain && styles.label]}>{label}</Text>
    {children}
  </>;
  const grid = features.length ? <View style={[styles.featureGrid, features.length === 1 && styles.singleFeature]}>
    {features.map((feature) => <RoomFeatureIcon key={feature} feature={feature} />)}
  </View> : null;
  const content = grid ? iconsOnly ? grid : <View style={styles.title}>
    {grid}
    <View style={styles.details}>{details}</View>
  </View> : details;
  const linkLabel = t("View room {{v0}}", { v0: label });
  const accessibleLabel = [linkLabel, ...features.map((value) => roomAmenityLabel(value, getLanguage()))].join(" · ");
  const link = { kind: "room" as const, id: roomId, label: accessibleLabel, style: styles.link };
  if (!hint) return <DetailLink {...link} onOpen={() => openRoom(roomId)}>{content}</DetailLink>;
  return <Tooltip passive content={hint}>{({ triggerProps, dismiss }) =>
    <DetailLink {...link} {...triggerProps} onOpen={() => { dismiss(); openRoom(roomId); }}>{content}</DetailLink>}
  </Tooltip>;
}

const styles = StyleSheet.create({
  link: { minHeight: theme.controls.helperSize, maxWidth: "100%", flexShrink: 1, alignSelf: "flex-start", justifyContent: "center" },
  featureGrid: { width: 34, flexShrink: 0, flexDirection: "row", flexWrap: "wrap", gap: 2 },
  singleFeature: { justifyContent: "center" },
  title: { flexDirection: "row", alignItems: "center", gap: 6 },
  details: { flexShrink: 1, minWidth: 0 },
  label: { color: theme.colors.action, textDecorationLine: "underline" },
});
