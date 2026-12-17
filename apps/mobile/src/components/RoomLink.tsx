import { staffRoomName } from "../i18n/room-name";
import { createContext, useContext, type ReactNode } from "react";
import { StyleSheet, Text, View, type StyleProp, type TextStyle } from "react-native";
import type { RoomNameTranslations } from "@hotel/contracts";
import { theme } from "@hotel/design";
import { roomAmenityLabel } from "@hotel/i18n";
import { getLanguage, t } from "../i18n";
import { RoomFeatureIcon, RoomFeatureMarker } from "./RoomFeatureIcon";
import { DetailLink } from "./DetailLink";
import { Tooltip } from "./Tooltip";

export const RoomNavigation = createContext({ openRoom: (_id: string) => {}, roomOpen: false });
export const useRoomNavigation = () => useContext(RoomNavigation);

export function RoomLink({ roomId, name, nameTranslations, style, plain, children, lines, hint, feature, compactFeatures }: {
  roomId: string;
  name: string;
  nameTranslations?: RoomNameTranslations | undefined;
  style?: StyleProp<TextStyle>;
  plain?: boolean;
  lines?: number | undefined;
  hint?: string | undefined;
  feature?: string | undefined;
  compactFeatures?: readonly string[] | undefined;
  children?: ReactNode;
}) {
  const { openRoom } = useRoomNavigation();
  const label = staffRoomName({ name, nameTranslations });
  const title = <Text numberOfLines={lines} style={[style, !plain && styles.label, feature && styles.markedLabel]}>{label}</Text>;
  const content = compactFeatures?.length
    ? <View style={[styles.featureGrid, compactFeatures.length === 1 && styles.singleFeature]}>
      {compactFeatures.map((value) => <RoomFeatureIcon key={value} feature={value} />)}
    </View>
    : <>
      {feature ? <View style={styles.title}><RoomFeatureMarker feature={feature} />{title}</View> : title}
      {children}
    </>;
  const features = compactFeatures ?? (feature ? [feature] : []);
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
  featureGrid: { width: 34, flexDirection: "row", flexWrap: "wrap", gap: 2 },
  singleFeature: { justifyContent: "center" },
  title: { flexDirection: "row", alignItems: "flex-start", gap: 4 },
  markedLabel: { flexShrink: 1 },
  label: { color: theme.colors.action, textDecorationLine: "underline" },
});
