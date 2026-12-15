import { createContext, useContext, type ReactNode } from "react";
import { StyleSheet, Text, type StyleProp, type TextStyle } from "react-native";
import { theme } from "@hotel/design";
import { t } from "../i18n";
import { DetailLink } from "./DetailLink";

export const RoomNavigation = createContext({ openRoom: (_id: string) => {}, roomOpen: false });
export const useRoomNavigation = () => useContext(RoomNavigation);

export function RoomLink({ roomId, name, style, plain, children }: {
  roomId: string;
  name: string;
  style?: StyleProp<TextStyle>;
  plain?: boolean;
  children?: ReactNode;
}) {
  const { openRoom } = useRoomNavigation();
  return <DetailLink kind="room" id={roomId} label={t("View room {{v0}}", { v0: name })} onOpen={() => openRoom(roomId)} style={styles.link}>
    <Text style={[style, !plain && styles.label]}>{name}</Text>
    {children}
  </DetailLink>;
}

const styles = StyleSheet.create({
  link: { minHeight: theme.controls.helperSize, flexShrink: 1, alignSelf: "flex-start", justifyContent: "center" },
  label: { color: theme.colors.action, textDecorationLine: "underline" },
});
