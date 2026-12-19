import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { StyleSheet, Text, View, type StyleProp, type TextStyle } from "react-native";
import { DEFAULT_BOOKING_PREFERENCE } from "@hotel/contracts";
import { theme } from "@hotel/design";
import { roomTitle, roomTitleFeaturesByRoom } from "@hotel/templates";
import { Pressable } from "@/monitoring/Pressable";
import { apiClient } from "../api/client";
import { demoRooms, findDemoRoom } from "../api/demo-offers";
import type { Room } from "../api/types";
import { t } from "../i18n";
import { RoomFeatureIcon } from "./RoomFeatureIcon";
import { Tooltip } from "./Tooltip";

type TitleRoom = Pick<Room, "id" | "name" | "nameTranslations" | "active" | "amenities" | "bookingPreference" | "bookingPreferenceNote">;
type PreferenceLevel = "high" | "medium" | "low";
type RoomPreference = { level: PreferenceLevel; score: number; backgroundColor: string; note: string | undefined };

const preferenceLabels = {
  high: "High preference for booking",
  medium: "Medium preference for booking",
  low: "Low preference for booking",
} as const;
const preferenceGray = [241, 241, 241];
const preferenceGreen = [108, 184, 144];

const RoomTitleContext = createContext<{
  features: ReadonlyMap<string, readonly string[]>;
  preferences: ReadonlyMap<string, RoomPreference>;
  roomIdByName: ReadonlyMap<string, string | null>;
  refresh: () => void;
}>({ features: new Map(), preferences: new Map(), roomIdByName: new Map(), refresh: () => {} });

export function RoomTitleProvider({ demo, children }: { demo: boolean; children: ReactNode }) {
  const [rooms, setRooms] = useState<TitleRoom[]>(() => demo ? demoRooms : []);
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
    const scores = (activeRooms.length ? activeRooms : rooms).map((room) => room.bookingPreference ?? DEFAULT_BOOKING_PREFERENCE);
    const minimum = Math.min(...scores);
    const maximum = Math.max(...scores);
    const preferences = new Map<string, RoomPreference>(rooms.map((room) => {
      const score = room.bookingPreference ?? DEFAULT_BOOKING_PREFERENCE;
      const position = minimum === maximum ? 0.5 : Math.max(0, Math.min(1, (score - minimum) / (maximum - minimum)));
      const level = position < 1 / 3 ? "low" : position > 2 / 3 ? "high" : "medium";
      const channels = preferenceGray.map((channel, index) => Math.round(channel + (preferenceGreen[index]! - channel) * position));
      return [room.id, { level, score, backgroundColor: `rgb(${channels.join(", ")})`, note: room.bookingPreferenceNote?.trim() || undefined }];
    }));
    return { features: roomTitleFeaturesByRoom(activeRooms), preferences, roomIdByName, refresh };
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
  return {
    ...roomTitle(name, features ?? (id ? catalogue.features.get(id) : undefined)),
    preference: id ? catalogue.preferences.get(id) : undefined,
  };
}

export function RoomTitle({ roomId, name, features, style, lines, iconsOnly, children, grid, matchName, selectable, hideDecorations, alignedDecorations }: {
  roomId?: string | null | undefined;
  name: string;
  features?: readonly string[] | undefined;
  style?: StyleProp<TextStyle>;
  lines?: number | undefined;
  iconsOnly?: boolean | undefined;
  hideDecorations?: boolean | undefined;
  alignedDecorations?: boolean | undefined;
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
  const preference = title.preference ? <BookingPreferenceIcon {...title.preference} /> : null;
  const iconCount = title.features.length + (iconsOnly && preference ? 1 : 0);
  const icons = iconCount > 0 && <View style={[styles.icons, (grid || alignedDecorations) && styles.grid, (grid || alignedDecorations) && iconCount === 1 && styles.single]}>
    {iconsOnly ? preference : null}
    {title.features.map((feature) => <RoomFeatureIcon key={feature} feature={feature} />)}
  </View>;
  if (hideDecorations || (!alignedDecorations && !iconCount && !preference)) return details;
  return iconsOnly ? icons : <View style={styles.row}>
    {alignedDecorations ? <View style={styles.alignedDecorations}>
      <View style={styles.decorationIcons}>{icons}</View>
      {preference}
    </View> : <>{icons}{preference}</>}
    <View style={styles.details}>{details}</View>
  </View>;
}

function BookingPreferenceIcon({ level, score, backgroundColor, note }: RoomPreference) {
  const label = `${t(preferenceLabels[level])} (${score})`;
  return <Tooltip content={note ?? label} verbatim>{({ triggerProps, visible, toggle }) =>
    <Pressable
      signalAction="ui.RoomTitle.bookingPreference.press"
      signalPlacement="RoomTitle.bookingPreference"
      {...triggerProps}
      accessibilityRole="button"
      accessibilityLabel={note ? label : t("Preference for booking")}
      accessibilityState={{ expanded: visible }}
      hitSlop={4}
      onFocus={(event) => { event.stopPropagation(); triggerProps.onFocus?.(event); }}
      onBlur={(event) => { event.stopPropagation(); triggerProps.onBlur?.(event); }}
      onPress={(event) => {
        event.stopPropagation();
        event.preventDefault();
        toggle();
      }}
      style={[styles.preference, { backgroundColor }]}
    >
      <Text style={styles.preferenceLetter}>P</Text>
    </Pressable>}
  </Tooltip>;
}

const styles = StyleSheet.create({
  row: { flexDirection: "row", alignItems: "center", gap: 6, flexShrink: 1, minWidth: 0 },
  icons: { flexDirection: "row", gap: 2, flexShrink: 0, alignItems: "center" },
  grid: { width: 34, flexWrap: "wrap" },
  alignedDecorations: { width: 56, flexShrink: 0, flexDirection: "row", alignItems: "center", gap: 6 },
  decorationIcons: { width: 34 },
  single: { justifyContent: "center" },
  details: { flexShrink: 1, minWidth: 0 },
  preference: { width: 16, height: 16, borderRadius: 5, alignItems: "center", justifyContent: "center" },
  preferenceLetter: { ...theme.typography.captionMedium, fontSize: 11, lineHeight: 14, color: theme.colors.text },
});
