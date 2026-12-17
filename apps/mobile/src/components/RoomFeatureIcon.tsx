import { roomFeatureSvg, theme } from "@hotel/design";
import { SvgXml } from "react-native-svg";

export function RoomFeatureIcon({ feature, color = theme.colors.action }: { feature: string; color?: string }) {
  const svg = roomFeatureSvg(feature);
  return svg ? <SvgXml xml={svg} color={color} accessible={false} /> : null;
}
