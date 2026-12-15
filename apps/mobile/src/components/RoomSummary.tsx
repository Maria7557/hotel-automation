import { StyleSheet, Text, View } from "react-native";
import { Users } from "lucide-react-native";
import { theme } from "@hotel/design";
import type { BedType, Room } from "../api/types";
import { t } from "../i18n";

export const bedOptions = [
  { value: "single", label: "Single bed" }, { value: "double", label: "Double bed" },
  { value: "queen", label: "Queen bed" }, { value: "king", label: "King bed" },
  { value: "sofa_bed", label: "Sofa bed" }, { value: "bunk", label: "Bunk bed" }, { value: "crib", label: "Cot" },
] satisfies Array<{ value: BedType; label: string }>;

export function bedSummary(room: Pick<Room, "beds">): string {
  if (room.beds.length === 0) return t("beds not specified");
  return room.beds.map((bed) => {
    return `${bed.count} × ${t(bedOptions.find((option) => option.value === bed.type)?.label ?? "Beds").toLowerCase()}`;
  }).join(" · ");
}

type SummaryRoom = Pick<Room, "maxGuests" | "beds" | "roomCount">;

export function roomSummaryText(room: SummaryRoom) {
  return [t("up to") + " " + room.maxGuests, bedSummary(room), t("{{count}} room", { count: room.roomCount })].join(" · ");
}

export function RoomSummary({ room, compact = false, singleLine = false }: { room: SummaryRoom; compact?: boolean; singleLine?: boolean }) {
  return <View style={[styles.row, compact && styles.compact]}>
    <Users size={14} color={theme.colors.textMuted} />
    <Text style={[styles.text, singleLine && styles.single]} numberOfLines={singleLine ? 1 : undefined}>{roomSummaryText(room)}</Text>
  </View>;
}

const styles = StyleSheet.create({
  row: { flexDirection: "row", alignItems: "center", gap: theme.spacing[1], marginTop: theme.spacing[2] },
  compact: { marginTop: 2 },
  single: { fontFamily: theme.typography.caption.fontFamily, lineHeight: 14, color: theme.colors.textMuted },
  text: { ...theme.typography.captionMedium, color: theme.colors.textSecondary, flexShrink: 1 },
});
