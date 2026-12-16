import { roomFeatureSvg, theme } from "@hotel/design";
import { roomAmenityLabel } from "@hotel/i18n";
import { StyleSheet, Text } from "react-native";
import { SvgXml } from "react-native-svg";
import { getLanguage } from "../i18n";

export function RoomFeatureIcon({ feature, color = theme.colors.action }: { feature: string; color?: string }) {
  const svg = roomFeatureSvg(feature);
  return svg ? <SvgXml xml={svg} color={color} accessible={false} /> : null;
}

export function RoomFeatureMarker({ feature }: { feature: string }) {
  if (roomFeatureSvg(feature)) return <RoomFeatureIcon feature={feature} />;
  return <Text numberOfLines={1} style={styles.custom}>{roomAmenityLabel(feature, getLanguage())}</Text>;
}

const styles = StyleSheet.create({
  custom: { ...theme.typography.caption, color: theme.colors.action, maxWidth: "40%", flexShrink: 1 },
});
