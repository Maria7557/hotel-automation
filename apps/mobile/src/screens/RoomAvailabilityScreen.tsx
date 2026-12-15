import { useState } from "react";
import { KeyboardAvoidingView, Modal, Platform, ScrollView, StyleSheet, Text, useWindowDimensions, View } from "react-native";
import { Ban, ChevronDown, ChevronUp, Hash, Minus, X } from "lucide-react-native";
import { availabilityUpdateSchema, isoDateSchema, type AvailabilityRoom } from "@hotel/contracts";
import { theme } from "@hotel/design";
import { apiClient, scopedApiClient } from "../api/client";
import { FilterDateField } from "../clients/FilterDateField";
import { actionStyles } from "../components/actionStyles";
import { shiftDate } from "../calendar/period";
import { CalendarGrid } from "../components/CalendarGrid";
import { RoomLink, useRoomNavigation } from "../components/RoomLink";
import { RoomSummary } from "../components/RoomSummary";
import { SelectField } from "../components/SelectField";
import { StaffCalendar, displayDate, type CalendarProps } from "../components/StaffCalendar";
import { Button, EmptyState, Field, InlineState, uiStyles } from "../components/ui";
import { t } from "../i18n";
import { Pressable } from "../monitoring/Pressable";
import { monitoredAction } from "../monitoring/actions";

type Night = AvailabilityRoom["nights"][number];
type Edit = { room: AvailabilityRoom; night: Night; unit?: AvailabilityRoom["units"][number] };

function availabilityTone(available: number, reserved: number, total: number) {
  if (!available) return reserved >= total ? "info" : "danger";
  return available < total ? "warning" : "success";
}

function Legend() {
  return <View style={styles.legend}>
    <KeyDot color={theme.colors.success} label={t("All open")} />
    <KeyDot color={theme.colors.warning} label={t("Limited")} />
    <KeyDot color={theme.colors.info} label={t("Fully booked")} />
    <KeyDot color={theme.colors.danger} label={t("Closed")} />
  </View>;
}

export function RoomAvailabilityScreen(props: CalendarProps) {
  const { width, height } = useWindowDimensions();
  const split = width >= 820;
  const desktop = width >= 980;
  const roomColumn = desktop ? styles.desktopColumn : styles.first;
  const shortMonth = !split && height < 820;
  const { roomOpen } = useRoomNavigation();
  const [category, setCategory] = useState("");
  const [expanded, setExpanded] = useState<string | null>(null);
  const [edit, setEdit] = useState<Edit | null>(null);
  const visibleRooms = (rooms: AvailabilityRoom[]) => {
    const room = rooms.find(({ roomId }) => roomId === category);
    return room ? [room] : rooms;
  };
  return <StaffCalendar {...props} wide active={!roomOpen} title={t("Room availability")} load={apiClient.getRoomAvailability}
    filters={(_, rooms) => <SelectField toolbar label={t("Room category")} value={category} onChange={setCategory}
      options={[{ value: "", label: t("All rooms") }, ...rooms.map((room) => ({ value: room.roomId, label: room.name }))]} />}
    pinned={(data, { dates, today, view }) => {
      if (view === "month" || !data.length) return null;
      const rooms = visibleRooms(data);
      const compact = width < 700;
      return <View style={styles.pinned}>
        {!desktop ? <Legend /> : null}
        <View style={styles.tableHeader}>
          <View style={[styles.row, compact && styles.stacked]}>
            <View style={[styles.columnHeading, !compact && roomColumn]}>
              <Text style={styles.title}>{t("Available rooms")}</Text>
              {desktop ? <Legend /> : null}
            </View>
            <View style={styles.cells}>
              {dates.map((date, index) => <View key={date} style={[styles.day, date === today && styles.today]}>
                <View style={[styles.dayLabel, desktop && styles.inlineDate]}>
                  <Text style={[styles.weekday, date === today && styles.action]}>{displayDate(date, { weekday: "short" })}</Text>
                  <Text style={[styles.title, date === today && styles.action]}>{Number(date.slice(-2))}</Text>
                </View>
                <Text style={styles.total}>{rooms.reduce((sum, room) => sum + room.nights[index]!.available, 0)}</Text>
              </View>)}
            </View>
          </View>
        </View>
      </View>;
    }}>
    {(data, calendar, refresh) => {
      if (!data.length) return <EmptyState title={t("No active rooms")} description={t("Add active rooms in Rooms & rates.")} />;
      const rooms = visibleRooms(data);
      const total = rooms.reduce((sum, room) => sum + room.roomCount, 0);
      const month = calendar.view === "month";
      const compact = !month && width < 700;
      const selected = calendar.dates.indexOf(calendar.day);
      // Flex shares the space left by the toolbar and wrapped labels. Keep short lists compact.
      const fill = desktop && height / rooms.length <= 80;
      return <View style={[styles.layout, month && split && styles.split, fill && styles.fill]}>
        {month ? <View style={[styles.overview, split && styles.calendarColumn]}>
          {split ? <Text accessibilityRole="header" style={uiStyles.h3}>{t("Available rooms")}</Text> : null}
          <Legend />
          <CalendarGrid calendar={calendar} compact={shortMonth} summary={(date, index) => {
            const count = rooms.reduce((sum, room) => sum + room.nights[index]!.available, 0);
            const reserved = rooms.reduce((sum, room) => sum + room.nights[index]!.reserved, 0);
            return { count, tone: availabilityTone(count, reserved, total),
              label: t("{{v0}} · Available rooms: {{v1}}", { v0: displayDate(date), v1: count }) };
          }} />
        </View> : null}
        <View style={[styles.details, month && split ? styles.grow : fill && styles.fill]}>
          {month ? <Text accessibilityRole="header" style={uiStyles.h3}>
            {displayDate(calendar.day, { weekday: "long", day: "numeric", month: "long" })}
          </Text> : null}
          <View style={[styles.table, month && styles.monthTable, fill && styles.fill]}>
            {rooms.map((room) => {
              const nights = month ? [room.nights[selected]!] : room.nights;
              const open = room.roomId === expanded;
              const Toggle = open ? ChevronUp : ChevronDown;
              return <View key={room.roomId} style={[styles.category, fill && styles.fitCategory]}>
                <View style={[styles.row, compact && styles.stacked]}>
                  <View style={[styles.name, month ? styles.grow : !compact && roomColumn]}>
                    <RoomLink roomId={room.roomId} name={room.name} style={styles.title}>
                      <RoomSummary room={room} compact />
                    </RoomLink>
                    {room.units.length ? <Pressable signalPlacement="RoomAvailability.numbers" accessibilityRole="button"
                      accessibilityLabel={t("Room numbers for {{v0}}", { v0: room.name })} accessibilityState={{ expanded: open }}
                      style={styles.toggle} onPress={() => setExpanded(open ? null : room.roomId)}>
                      {width >= 1260 ? <Text style={styles.link}>{t("Room numbers")}</Text> : <Hash size={16} color={theme.colors.action} />}
                      <Toggle size={15} color={theme.colors.action} />
                    </Pressable> : null}
                  </View>
                  <View style={month ? styles.single : styles.cells}>
                    {nights.map((night) => {
                      const tone = availabilityTone(night.available, night.reserved, room.roomCount);
                      return <Pressable key={night.date} signalPlacement="RoomAvailability.limit" accessibilityRole="button"
                        accessibilityLabel={t("{{v0}} · {{v1}} · Available rooms: {{v2}}", { v0: room.name, v1: displayDate(night.date), v2: night.available })}
                        onPress={() => setEdit({ room, night })}
                        style={({ pressed }) => [styles.cell, { backgroundColor: theme.colors[`${tone}Tint`] }, pressed && styles.pressed]}>
                        <Text style={[styles.value, { color: theme.colors[tone] }]}>{night.available}</Text>
                        {night.limit !== null ? <View style={styles.marker} /> : null}
                      </Pressable>;
                    })}
                  </View>
                </View>
                {open ? <>
                  <Text style={styles.hint}>{t("Select a room and night to add or remove a block. Category limits still apply.")}</Text>
                  {room.units.map((unit) => <View key={unit.id} style={[styles.row, compact && styles.stacked]}>
                    <Text style={[styles.unit, month ? styles.grow : !compact && roomColumn]}>{t("Room {{v0}}", { v0: unit.number })}</Text>
                    <View style={month ? styles.single : styles.cells}>
                      {nights.map((night) => {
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
        </View>
        {edit ? <AvailabilityEditor {...edit} demo={props.demo} onClose={() => setEdit(null)}
          onSaved={() => { setEdit(null); refresh(); }} /> : null}
      </View>;
    }}
  </StaffCalendar>;
}

function KeyDot({ color, label }: { color: string; label: string }) {
  return <View style={actionStyles.associated}><View style={[styles.dot, { backgroundColor: color }]} />
    <Text style={styles.legendText}>{label}</Text></View>;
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
        <Text style={styles.hint}>{t("{{v0}} · Reserved: {{v1}} · Available: {{v2}}", {
          v0: displayDate(night.date), v1: night.reserved, v2: night.available,
        })}</Text>
        <View style={styles.dates}>
          <View style={styles.date}><FilterDateField label={t("First night")} value={start} disabled={saving}
            onChange={(value) => { setStart(value); if (value > last) setLast(value); setError(null); }} /></View>
          <View style={styles.date}><FilterDateField label={t("Last night")} value={last} disabled={saving}
            onChange={(value) => { setLast(value); setError(null); }} /></View>
        </View>
        {unit ? <Text style={styles.hint}>{t("The block applies only to this room number. The last night is included.")}</Text> : <>
          <Field label={t("Nightly room limit")} keyboardType="number-pad" value={count} editable={!saving}
            onChangeText={(text) => { setCount(text); setError(null); }}
            helper={t("The limit applies before reservations are deducted. Enter 0 to close the category. Raising the limit does not remove room blocks.")} />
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
  layout: { gap: 12 },
  split: { flexDirection: "row", gap: 24 },
  fill: { flexGrow: 1 },
  calendarColumn: { width: "40%" },
  overview: { gap: 8 },
  details: { gap: 8, minWidth: 0 },
  pinned: { backgroundColor: theme.colors.background, gap: 6 },
  legend: { flexDirection: "row", alignItems: "center", flexWrap: "wrap", columnGap: 10, rowGap: 4 },
  legendText: { ...theme.typography.captionMedium, color: theme.colors.textSecondary },
  dot: { width: 9, height: 9, borderRadius: 5 },
  tableHeader: { ...uiStyles.card, paddingHorizontal: 10, paddingVertical: 4, borderBottomWidth: 0, borderBottomLeftRadius: 0, borderBottomRightRadius: 0 },
  table: { ...uiStyles.card, paddingHorizontal: 10, paddingVertical: 0, borderTopLeftRadius: 0, borderTopRightRadius: 0 },
  row: { flexDirection: "row", alignItems: "center", gap: 10 },
  stacked: { flexDirection: "column", alignItems: "stretch", gap: 6 },
  first: { width: "40%" },
  desktopColumn: { width: "50%", maxWidth: 624 },
  columnHeading: { gap: 2 },
  category: { borderTopWidth: 1, borderTopColor: theme.colors.border, paddingVertical: 5, gap: 6 },
  fitCategory: { flexGrow: 1, justifyContent: "center", paddingVertical: 0 },
  name: { minWidth: 0, flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8 },
  title: { ...theme.typography.bodySmallMedium, color: theme.colors.text },
  hint: { ...theme.typography.bodySmall, color: theme.colors.textSecondary },
  toggle: { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 4, minWidth: theme.controls.minTarget, minHeight: theme.controls.minTarget },
  link: { ...theme.typography.captionMedium, color: theme.colors.actionPressed },
  cells: { flexDirection: "row", flex: 1, minWidth: 0, minHeight: theme.controls.minTarget, gap: 4 },
  day: { flex: 1, gap: 2, alignItems: "center", paddingVertical: 1, borderRadius: theme.radii.sm },
  dayLabel: { alignItems: "center" },
  inlineDate: { flexDirection: "row", gap: 4, flexWrap: "wrap", justifyContent: "center" },
  weekday: { ...theme.typography.captionMedium, color: theme.colors.textSecondary },
  today: { backgroundColor: theme.colors.actionTint },
  action: { color: theme.colors.actionPressed },
  total: { ...theme.typography.button, color: theme.colors.text },
  cell: { flex: 1, minHeight: theme.controls.minTarget, alignItems: "center", justifyContent: "center",
    borderRadius: theme.radii.sm, borderColor: theme.colors.surface, borderTopWidth: 1, borderBottomWidth: 1 },
  monthTable: { borderTopLeftRadius: theme.radii.lg, borderTopRightRadius: theme.radii.lg },
  single: { flexDirection: "row", width: 72 },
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
