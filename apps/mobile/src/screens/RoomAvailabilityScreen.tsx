import { useState } from "react";
import { KeyboardAvoidingView, Modal, Platform, ScrollView, StyleSheet, Text, useWindowDimensions, View } from "react-native";
import { Ban, ChevronDown, ChevronUp, Minus, X } from "lucide-react-native";
import { availabilityUpdateSchema, isoDateSchema, type AvailabilityRoom } from "@hotel/contracts";
import { theme } from "@hotel/design";
import { apiClient, scopedApiClient } from "../api/client";
import { FilterDateField } from "../clients/FilterDateField";
import { actionStyles } from "../components/actionStyles";
import { CalendarWeek, displayDate, shiftDate, type CalendarProps } from "../components/CalendarWeek";
import { Button, EmptyState, Field, InlineState, uiStyles } from "../components/ui";
import { t } from "../i18n";
import { Pressable } from "../monitoring/Pressable";
import { monitoredAction } from "../monitoring/actions";

type Night = AvailabilityRoom["nights"][number];
type Edit = { room: AvailabilityRoom; night: Night; unit?: AvailabilityRoom["units"][number] };

export function RoomAvailabilityScreen(props: CalendarProps) {
  const { width } = useWindowDimensions();
  const compact = width < 700;
  const [expanded, setExpanded] = useState<string | null>(null);
  const [edit, setEdit] = useState<Edit | null>(null);
  return <CalendarWeek {...props} title={t("Room availability")} load={apiClient.getRoomAvailability}
    description={t("Select a night to adjust availability. Reservations do not change these counts automatically.")}
    pinned={(rooms, dates, today) => rooms.length ? <View style={styles.pinned}>
      <View style={styles.legend}>
        <KeyDot color={theme.colors.success} label={t("All open")} />
        <KeyDot color={theme.colors.warning} label={t("Limited")} />
        <KeyDot color={theme.colors.danger} label={t("Closed")} />
      </View>
      <View style={styles.tableHeader}>
        <View style={[styles.row, compact && styles.stacked]}>
          <Text style={[styles.title, !compact && styles.first]}>{t("Available rooms")}</Text>
          <View style={styles.cells}>
            {dates.map((date, index) => <View key={date} style={[styles.day, date === today && styles.today]}>
              <Text style={[styles.weekday, date === today && styles.action]}>{displayDate(date, { weekday: "short" })}</Text>
              <Text style={[styles.title, date === today && styles.action]}>{Number(date.slice(-2))}</Text>
              <Text style={styles.total}>{rooms.reduce((sum, room) => sum + room.nights[index]!.available, 0)}</Text>
            </View>)}
          </View>
        </View>
      </View>
    </View> : null}>
    {(rooms, _dates, _today, refresh) => rooms.length ? <>
      <View style={styles.table}>
        {rooms.map((room) => {
          const open = room.roomId === expanded;
          const Toggle = open ? ChevronUp : ChevronDown;
          return <View key={room.roomId} style={styles.category}>
            <View style={[styles.row, compact && styles.stacked]}>
              <View style={[styles.name, !compact && styles.first]}>
                <Text style={styles.title}>{room.name}</Text>
                <Text style={styles.hint}>{t("Total rooms · {{v0}}", { v0: room.roomCount })}</Text>
                {room.units.length ? <Pressable signalPlacement="RoomAvailability.numbers" accessibilityRole="button"
                  accessibilityLabel={t("Room numbers for {{v0}}", { v0: room.name })} accessibilityState={{ expanded: open }}
                  style={styles.toggle} onPress={() => setExpanded(open ? null : room.roomId)}>
                  <Text style={styles.link}>{t("Room numbers")}</Text><Toggle size={15} color={theme.colors.action} />
                </Pressable> : null}
              </View>
              <View style={styles.cells}>
                {room.nights.map((night) => {
                  const closed = night.available === 0;
                  const limited = night.available < room.roomCount;
                  return <Pressable key={night.date} signalPlacement="RoomAvailability.limit" accessibilityRole="button"
                    accessibilityLabel={t("{{v0}} · {{v1}} · Available rooms: {{v2}}", { v0: room.name, v1: displayDate(night.date), v2: night.available })}
                    onPress={() => setEdit({ room, night })}
                    style={({ pressed }) => [styles.cell, closed ? styles.closed : limited ? styles.limited : styles.full, pressed && styles.pressed]}>
                    <Text style={[styles.value, { color: closed ? theme.colors.danger : limited ? theme.colors.warning : theme.colors.success }]}>{night.available}</Text>
                    {night.limit !== null ? <View style={styles.marker} /> : null}
                  </Pressable>;
                })}
              </View>
            </View>
            {open ? <>
              <Text style={styles.hint}>{t("Select a room and night to add or remove a block. Category limits still apply.")}</Text>
              {room.units.map((unit) => <View key={unit.id} style={[styles.row, compact && styles.stacked]}>
                <Text style={[styles.unit, !compact && styles.first]}>{t("Room {{v0}}", { v0: unit.number })}</Text>
                <View style={styles.cells}>
                  {room.nights.map((night) => {
                    const blocked = night.blockedUnitIds.includes(unit.id);
                    return <Pressable key={night.date} signalPlacement="RoomAvailability.block" accessibilityRole="button"
                      accessibilityLabel={[t("Room {{v0}}", { v0: unit.number }), displayDate(night.date), blocked ? t("Remove block") : t("Block room")].join(" · ")}
                      onPress={() => setEdit({ room, night, unit })}
                      style={({ pressed }) => [styles.cell, blocked ? styles.closed : styles.neutral, pressed && styles.pressed]}>
                      {blocked ? <Ban size={16} color={theme.colors.danger} /> : <Minus size={16} color={theme.colors.textMuted} />}
                    </Pressable>;
                  })}
                </View>
              </View>)}
            </> : null}
          </View>;
        })}
      </View>
      {edit ? <AvailabilityEditor {...edit} demo={props.demo} onClose={() => setEdit(null)}
        onSaved={() => { setEdit(null); refresh(); }} /> : null}
    </> : <EmptyState title={t("No active rooms")} description={t("Add active rooms in Rooms & rates.")} />}
  </CalendarWeek>;
}

function KeyDot({ color, label }: { color: string; label: string }) {
  return <View style={actionStyles.associated}><View style={[styles.dot, { backgroundColor: color }]} />
    <Text style={styles.hint}>{label}</Text></View>;
}

function AvailabilityEditor({ room, night, unit, demo, onClose, onSaved }: Edit & {
  demo: boolean; onClose: () => void; onSaved: () => void;
}) {
  const [start, setStart] = useState(night.date);
  const [last, setLast] = useState(night.date);
  const [count, setCount] = useState(String(Math.min(night.limit ?? room.roomCount, room.roomCount)));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const blocked = !!unit && night.blockedUnitIds.includes(unit.id);
  const setLabel = unit ? t("Block room") : t("Save limit");
  const clearLabel = unit ? t("Remove block") : t("Remove limit");
  const save = monitoredAction("action.RoomAvailability.save", "RoomAvailability.save", async (scope, reset: boolean) => {
    const availableCount = reset ? null : unit ? 0 : Number(count);
    if (!unit && !reset && (!/^\d+$/.test(count) || Number(count) > room.roomCount)) {
      setError(t("Enter a whole number from 0 to {{v0}}.", { v0: room.roomCount }));
      return;
    }
    const result = availabilityUpdateSchema.safeParse({
      roomId: room.roomId, roomUnitId: unit?.id, start, availableCount,
      endExclusive: isoDateSchema.safeParse(last).success && last >= "0100-01-01" && last < "9999-12-31" ? shiftDate(last, 1) : "",
    });
    if (!result.success) {
      setError(t("Choose a valid range of 1 to 366 nights."));
      return;
    }
    setSaving(true);
    setError(null);
    try {
      await scopedApiClient(scope).updateRoomAvailability(result.data, demo);
      onSaved();
    } catch (cause) {
      scope.fail(cause);
      setError(cause instanceof Error ? cause.message : t("Could not save availability."));
      setSaving(false);
    }
  });

  return <Modal visible transparent animationType="fade" onRequestClose={() => { if (!saving) onClose(); }}>
    <KeyboardAvoidingView style={styles.backdrop} behavior={Platform.OS === "ios" ? "padding" : undefined}>
      <ScrollView style={styles.dialog} contentContainerStyle={styles.form} keyboardShouldPersistTaps="handled">
        <View style={styles.row}>
          <Text accessibilityRole="header" style={[uiStyles.h2, styles.grow]}>{unit ? t("Room {{v0}}", { v0: unit.number }) : t("Edit availability")}</Text>
          <Pressable signalPlacement="RoomAvailability.close" accessibilityLabel={t("Close")} accessibilityRole="button"
            style={actionStyles.iconButton} disabled={saving} onPress={onClose}><X size={20} color={theme.colors.text} /></Pressable>
        </View>
        <Text style={styles.title}>{room.name} · {t("Total rooms · {{v0}}", { v0: room.roomCount })}</Text>
        <View style={styles.dates}>
          <View style={styles.date}><FilterDateField label={t("First night")} value={start} disabled={saving}
            onChange={(value) => { setStart(value); if (value > last) setLast(value); setError(null); }} /></View>
          <View style={styles.date}><FilterDateField label={t("Last night")} value={last} disabled={saving}
            onChange={(value) => { setLast(value); setError(null); }} /></View>
        </View>
        {unit ? <Text style={styles.hint}>{t("The block applies only to this room number. The last night is included.")}</Text> : <>
          <Field label={t("Nightly room limit")} keyboardType="number-pad" value={count} editable={!saving}
            onChangeText={(text) => { setCount(text); setError(null); }}
            helper={t("Enter 0 to close the category. Blocked rooms stay closed even if you raise the limit.")} />
          {start <= night.date && night.date <= last && night.blockedUnitIds.length ? <Text style={styles.hint}>{t("Rooms blocked on {{v0}} · {{v1}}", { v0: displayDate(night.date), v1: night.blockedUnitIds.length })}</Text> : null}
        </>}
        {error ? <InlineState tone="danger">{error}</InlineState> : null}
        <Button signalPlacement="RoomAvailability.save" loading={saving} onPress={() => void save(blocked)}>
          {blocked ? clearLabel : setLabel}
        </Button>
        <Button signalPlacement="RoomAvailability.reset" disabled={saving} variant="secondary" onPress={() => void save(!blocked)}>
          {blocked ? setLabel : clearLabel}
        </Button>
      </ScrollView>
    </KeyboardAvoidingView>
  </Modal>;
}

const styles = StyleSheet.create({
  pinned: { backgroundColor: theme.colors.background, gap: 12 },
  legend: { flexDirection: "row", alignItems: "center", flexWrap: "wrap", gap: 16 },
  dot: { width: 9, height: 9, borderRadius: 5 },
  tableHeader: { ...uiStyles.card, padding: 10, borderBottomWidth: 0, borderBottomLeftRadius: 0, borderBottomRightRadius: 0 },
  table: { ...uiStyles.card, padding: 10, paddingTop: 0, gap: 12, borderTopLeftRadius: 0, borderTopRightRadius: 0 },
  row: { flexDirection: "row", alignItems: "center", gap: 10 },
  stacked: { flexDirection: "column", alignItems: "stretch", gap: 6 },
  first: { width: "24%" },
  category: { borderTopWidth: 1, borderTopColor: theme.colors.border, paddingVertical: 10, gap: 10 },
  name: { gap: 3 },
  title: { ...theme.typography.bodyMedium, color: theme.colors.text },
  hint: { ...theme.typography.bodySmall, color: theme.colors.textSecondary },
  toggle: { flexDirection: "row", alignItems: "center", alignSelf: "flex-start", gap: 4, minHeight: 34 },
  link: { ...theme.typography.bodySmallMedium, color: theme.colors.actionPressed },
  cells: { flexDirection: "row", flexGrow: 1, flexBasis: "auto", gap: 4 },
  day: { flex: 1, gap: 2, alignItems: "center", paddingVertical: 6, borderRadius: theme.radii.sm },
  weekday: { ...theme.typography.captionMedium, color: theme.colors.textSecondary },
  today: { backgroundColor: theme.colors.actionTint },
  action: { color: theme.colors.actionPressed },
  total: { ...theme.typography.button, color: theme.colors.text, marginTop: 8 },
  cell: { flex: 1, minHeight: 44, alignItems: "center", justifyContent: "center", borderRadius: theme.radii.sm },
  full: { backgroundColor: theme.colors.successTint },
  limited: { backgroundColor: theme.colors.warningTint },
  closed: { backgroundColor: theme.colors.dangerTint },
  neutral: { backgroundColor: theme.colors.background },
  marker: { position: "absolute", bottom: 4, height: 2, width: 12, borderRadius: 2, backgroundColor: theme.colors.textMuted },
  pressed: { opacity: 0.65 },
  value: { ...theme.typography.bodyMedium },
  unit: { ...theme.typography.bodySmallMedium, color: theme.colors.textSecondary },
  grow: { flex: 1 },
  backdrop: { flex: 1, backgroundColor: "rgba(20,30,50,.35)", padding: 16, alignItems: "center", justifyContent: "center" },
  dialog: { width: "100%", maxWidth: 490, maxHeight: "92%", flexGrow: 0, borderRadius: theme.radii.lg, backgroundColor: theme.colors.surface },
  form: { padding: 20, gap: 16 },
  dates: { flexDirection: "row", flexWrap: "wrap", gap: 12 },
  date: { flexGrow: 1, flexBasis: 170 },
});
