import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { StyleSheet, Text, View, type StyleProp, type TextStyle } from "react-native";
import { roomTitle, roomTitleFeaturesByRoom } from "@hotel/templates";
import { apiClient } from "../api/client";
import { demoRooms, findDemoRoom } from "../api/demo-offers";
import type { Room } from "../api/types";
import { RoomFeatureIcon } from "./RoomFeatureIcon";

const RoomTitleContext = createContext<{
  features: ReadonlyMap<string, readonly string[]>;
  refresh: () => void;
}>({ features: new Map(), refresh: () => {} });

export function RoomTitleProvider({ demo, children }: { demo: boolean; children: ReactNode }) {
  const [rooms, setRooms] = useState<Array<Pick<Room, "id" | "active" | "amenities">>>(() => demo ? demoRooms : []);
  const [revision, setRevision] = useState(0);
  const refresh = useCallback(() => setRevision((value) => value + 1), []);
  useEffect(() => {
    if (demo) return;
    let active = true;
    void apiClient.listRooms().then((catalogue) => {
      if (active) setRooms(catalogue);
    }).catch(() => undefined);
    return () => { active = false; };
  }, [demo, revision]);
  const features = useMemo(() => roomTitleFeaturesByRoom(rooms.filter(({ active }) => active)), [rooms]);
  const value = useMemo(() => ({ features, refresh }), [features, refresh]);
  return <RoomTitleContext.Provider value={value}>{children}</RoomTitleContext.Provider>;
}

export function useRefreshRoomTitles() {
  return useContext(RoomTitleContext).refresh;
}

export function useRoomTitle(roomId: string | null | undefined, name: string, features?: readonly string[]) {
  const catalogue = useContext(RoomTitleContext).features;
  const demoId = roomId?.startsWith("demo-") ? findDemoRoom(roomId)?.id : undefined;
  return roomTitle(name, features ?? (roomId ? catalogue.get(demoId ?? roomId) : undefined));
}

export function RoomTitle({ roomId, name, features, style, lines, iconsOnly, children, grid }: {
  roomId?: string | null | undefined;
  name: string;
  features?: readonly string[] | undefined;
  style?: StyleProp<TextStyle>;
  lines?: number | undefined;
  iconsOnly?: boolean | undefined;
  grid?: boolean | undefined;
  children?: ReactNode;
}) {
  const title = useRoomTitle(roomId, name, features);
  const details = <>
    <Text numberOfLines={lines} style={style}>{title.name}</Text>
    {children}
  </>;
  if (!title.features.length) return details;
  const icons = <View style={[styles.icons, grid && styles.grid, grid && title.features.length === 1 && styles.single]}>
    {title.features.map((feature) => <RoomFeatureIcon key={feature} feature={feature} />)}
  </View>;
  return iconsOnly ? icons : <View style={styles.row}>
    {icons}
    <View style={styles.details}>{details}</View>
  </View>;
}

const styles = StyleSheet.create({
  row: { flexDirection: "row", alignItems: "center", gap: 6, flexShrink: 1, minWidth: 0 },
  icons: { flexDirection: "row", gap: 2, flexShrink: 0 },
  grid: { width: 34, flexWrap: "wrap" },
  single: { justifyContent: "center" },
  details: { flexShrink: 1, minWidth: 0 },
});
