import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { StyleSheet, Text, View, type StyleProp, type TextStyle } from "react-native";
import { roomTitle, roomTitleFeaturesByRoom } from "@hotel/templates";
import { apiClient } from "../api/client";
import { demoRooms, findDemoRoom } from "../api/demo-offers";
import type { Room } from "../api/types";
import { RoomFeatureIcon } from "./RoomFeatureIcon";

const RoomTitleContext = createContext<{
  features: ReadonlyMap<string, readonly string[]>;
  roomIdByName: ReadonlyMap<string, string | null>;
  refresh: () => void;
}>({ features: new Map(), roomIdByName: new Map(), refresh: () => {} });

export function RoomTitleProvider({ demo, children }: { demo: boolean; children: ReactNode }) {
  const [rooms, setRooms] = useState<Array<Pick<Room, "id" | "name" | "nameTranslations" | "active" | "amenities">>>(() => demo ? demoRooms : []);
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
  const value = useMemo(() => {
    const activeRooms = rooms.filter(({ active }) => active);
    const roomIdByName = new Map<string, string | null>();
    for (const { id, name, nameTranslations } of activeRooms) {
      for (const label of [name, ...Object.values(nameTranslations ?? {})]) {
        if (!label) continue;
        const key = label.trim().toLowerCase();
        if (!roomIdByName.has(key)) roomIdByName.set(key, id);
        else if (roomIdByName.get(key) !== id) roomIdByName.set(key, null);
      }
    }
    return { features: roomTitleFeaturesByRoom(activeRooms), roomIdByName, refresh };
  }, [rooms, refresh]);
  return <RoomTitleContext.Provider value={value}>{children}</RoomTitleContext.Provider>;
}

export function useRefreshRoomTitles() {
  return useContext(RoomTitleContext).refresh;
}

export function useRoomTitle(roomId: string | null | undefined, name: string, features?: readonly string[]) {
  const catalogue = useContext(RoomTitleContext);
  const demoId = roomId?.startsWith("demo-") ? findDemoRoom(roomId)?.id : undefined;
  const id = demoId ?? roomId;
  return roomTitle(name, features ?? (id ? catalogue.features.get(id) : undefined));
}

export function RoomTitle({ roomId, name, features, style, lines, iconsOnly, children, grid, matchName, selectable }: {
  roomId?: string | null | undefined;
  name: string;
  features?: readonly string[] | undefined;
  style?: StyleProp<TextStyle>;
  lines?: number | undefined;
  iconsOnly?: boolean | undefined;
  grid?: boolean | undefined;
  matchName?: boolean;
  selectable?: boolean | undefined;
  children?: ReactNode;
}) {
  const { roomIdByName } = useContext(RoomTitleContext);
  const id = roomId ?? (matchName ? roomIdByName.get(name.trim().toLowerCase()) : undefined);
  const title = useRoomTitle(id, name, features);
  const details = <>
    <Text selectable={selectable} numberOfLines={lines} style={style}>{title.name}</Text>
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
