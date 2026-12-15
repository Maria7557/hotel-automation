import { createContext, useContext, type ReactNode } from "react";
import { StyleSheet, Text, type StyleProp, type TextStyle } from "react-native";
import { theme } from "@hotel/design";
import { t } from "../i18n";
import { DetailLink } from "./DetailLink";
import { Tooltip } from "./Tooltip";

export const RoomNavigation = createContext({ openRoom: (_id: string) => {}, roomOpen: false });
export const useRoomNavigation = () => useContext(RoomNavigation);

export function RoomLink({ roomId, name, style, plain, children, lines, hint }: {
  roomId: string;
  name: string;
  style?: StyleProp<TextStyle>;
  plain?: boolean;
  lines?: number | undefined;
  hint?: string | undefined;
  children?: ReactNode;
}) {
  const { openRoom } = useRoomNavigation();
  const content = <>
    <Text numberOfLines={lines} style={[style, !plain && styles.label]}>{name}</Text>
    {children}
  </>;
  const link = { kind: "room" as const, id: roomId, label: t("View room {{v0}}", { v0: name }), style: styles.link };
  if (!hint) return <DetailLink {...link} onOpen={() => openRoom(roomId)}>{content}</DetailLink>;
  return <Tooltip passive content={hint}>{({ triggerProps, dismiss }) =>
    <DetailLink {...link} {...triggerProps} onOpen={() => { dismiss(); openRoom(roomId); }}>{content}</DetailLink>}
  </Tooltip>;
}

const styles = StyleSheet.create({
  link: { minHeight: theme.controls.helperSize, maxWidth: "100%", flexShrink: 1, alignSelf: "flex-start", justifyContent: "center" },
  label: { color: theme.colors.action, textDecorationLine: "underline" },
});
