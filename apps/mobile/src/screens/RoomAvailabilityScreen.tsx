import { useState } from "react";
import { KeyboardAvoidingView, Modal, Platform, ScrollView, StyleSheet, Text, useWindowDimensions, View } from "react-native";
import { Ban, BedDouble, ChevronDown, ChevronUp, Hash, Minus, Settings, X } from "lucide-react-native";
import { availabilityUpdateSchema, isoDateSchema, type AvailabilityRoom } from "@hotel/contracts";
import { theme } from "@hotel/design";
import { apiClient, scopedApiClient } from "../api/client";
import { FilterDateField } from "../clients/FilterDateField";
import { actionStyles } from "../components/actionStyles";
import { AvailabilitySettings } from "../calendar/AvailabilitySettings";
import { defaultAvailabilityFilters, filterAvailability } from "../calendar/availability";
import { CalendarIconButton, CalendarMenu } from "../calendar/CalendarMenu";
import { calendarMonths, shiftDate } from "../calendar/period";
import { availabilityTable, CalendarGrid } from "../components/CalendarGrid";
import { RoomLink, useRoomNavigation } from "../components/RoomLink";
import { RoomSummary } from "../components/RoomSummary";
import { displayDate } from "../calendar/date-label";
import { StaffCalendar, type CalendarDaysProps, type CalendarProps } from "../components/StaffCalendar";
import { Button, EmptyState, Field, InlineState, uiStyles } from "../components/ui";
import { t } from "../i18n";
import { Pressable } from "../monitoring/Pressable";
import { monitoredAction } from "../monitoring/actions";

type Night = AvailabilityRoom["nights"][number];
type Edit = { room: AvailabilityRoom; night: Night; unit?: AvailabilityRoom["units"][number] };

const availabilityColors = {
  open: { backgroundColor: "#A5EBC6", color: "#38B77A", textColor: "#064B31" },
  limited: { backgroundColor: "#FFBE3D", color: "#D98A00", textColor: "#543100" },
  booked: { backgroundColor: "#CB293E", color: "#B71D32", textColor: "#FFFFFF" },
} as const;

function availabilityAppearance(available: number, total: number) {
  if (available === 0) return availabilityColors.booked;
  return available < total ? availabilityColors.limited : availabilityColors.open;
}

function dayAvailability(rooms: AvailabilityRoom[], date: string, index: number) {
  const count = rooms.reduce((sum, room) => sum + room.nights[index]!.available, 0);
  const total = rooms.reduce((sum, room) => sum + room.roomCount, 0);
  return { count, appearance: availabilityAppearance(count, total),
    label: t("{{v0}} · Available: {{v1}}", { v0: displayDate(date), v1: count }) };
}

function AvailabilityMonths({ calendar, rooms }: { calendar: CalendarDaysProps; rooms: AvailabilityRoom[] }) {
  const { width } = useWindowDimensions();
  const multiple = calendar.view === "fourMonths";
  const columns = !multiple || width < 640 ? styles.oneColumn : width < 1220 ? styles.twoColumns : styles.fourColumns;
  return <View style={styles.months}>
    {calendarMonths(calendar.dates).map(({ dates, offset }) => <View key={dates[0]} style={[styles.month, columns]}>
      {multiple && <Text accessibilityRole="header" style={styles.monthTitle}>
        {displayDate(dates[0]!, { month: "long", year: "numeric" })}
      </Text>}
      <CalendarGrid calendar={{ ...calendar, view: "month", dates }}
        summary={(date, index) => dayAvailability(rooms, date, offset + index)} />
    </View>)}
  </View>;
}

function RoomNumber({ unit, night, showNumber, onPress }: {
  unit: AvailabilityRoom["units"][number]; night: Night; showNumber: boolean; onPress: () => void;
}) {
  const blocked = night.blockedUnitIds.includes(unit.id);
  return <Pressable signalPlacement="RoomAvailability.block" accessibilityRole="button"
    accessibilityLabel={[t("Room {{v0}}", { v0: unit.number }), displayDate(night.date), blocked ? t("Remove block") : t("Block room")].join(" · ")}
    onPress={onPress}
    style={({ pressed }) => [styles.cell, showNumber ? styles.numberButton : styles.weekCell, blocked ? styles.blocked : styles.neutral, pressed && styles.pressed]}>
    {blocked ? <Ban size={16} color={theme.colors.danger} /> : !showNumber && <Minus size={16} color={theme.colors.textMuted} />}
    {showNumber && <Text style={[styles.unit, styles.numberText, blocked && styles.blockedNumber]}>{unit.number}</Text>}
  </Pressable>;
}

export function RoomAvailabilityScreen(props: CalendarProps) {
  const { width } = useWindowDimensions();
  const compact = width < 700;
  const weekRow = !compact && styles.weekRow;
  const { roomOpen } = useRoomNavigation();
  const [filters, setFilters] = useState(defaultAvailabilityFilters);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const toggleSettings = () => setSettingsOpen((open) => !open);
  const settingsActive = filters.adults > 1 || filters.children > 0 || filters.features.length > 0;
  const [expanded, setExpanded] = useState<string | null>(null);
  const [edit, setEdit] = useState<Edit | null>(null);
  return <StaffCalendar {...props} mode="availability" active={!roomOpen} load={apiClient.getRoomAvailability}
    filters={(_, rooms = []) => <>
      <CalendarMenu icon={BedDouble} placement="Calendar.room" label={t("Room category")}
        value={filters.category} active={rooms.some((room) => room.roomId === filters.category)}
        onChange={(category) => setFilters({ ...filters, category })}
        options={[{ value: "", label: t("All rooms") }, ...rooms.map((room) => ({ value: room.roomId, label: room.name }))]} />
      <CalendarIconButton icon={Settings} placement="RoomAvailability.settings" label={t("Settings")}
        expanded={settingsOpen} onPress={toggleSettings} active={settingsActive} />
    </>}
    belowToolbar={(rooms = []) => settingsOpen && <AvailabilitySettings rooms={rooms} value={filters} onChange={setFilters}
      canReset={settingsActive || !!filters.category} />}
    pinned={(data, calendar) => {
      if (calendar.view !== "week") return null;
      const rooms = filterAvailability(data, filters);
      if (!rooms.length) return null;
      return <View style={[styles.tableHeader, styles.weekRow]}>
        {!compact && <View style={styles.first} />}
        <View style={styles.grow}>
          <CalendarGrid calendar={calendar} readOnly summary={(date, index) => dayAvailability(rooms, date, index)} />
        </View>
      </View>;
    }}>
    {(data, calendar, refresh) => {
      if (!data.length) return <EmptyState title={t("No active rooms")} description={t("Add active rooms in Rooms & rates.")} />;
      const rooms = filterAvailability(data, filters);
      if (!rooms.length) return <EmptyState title={t("No matching rooms")}
        description={t("Try another room category, fewer guests or fewer required features.")} />;
      const monthly = calendar.view !== "week";
      const selected = calendar.dates.indexOf(calendar.day);
      const rows = rooms.map((room, index) => {
        const nights = monthly ? [room.nights[selected]!] : room.nights;
        const open = room.roomId === expanded;
        const Toggle = open ? ChevronUp : ChevronDown;
        const numbers = monthly && room.units.length > 0 && <View style={[styles.numbers, !compact && styles.grow]}>
          {room.units.map((unit) => <RoomNumber key={unit.id} unit={unit} night={nights[0]!} showNumber
            onPress={() => setEdit({ room, night: nights[0]!, unit })} />)}
        </View>;
        return <View key={room.roomId} style={[monthly && styles.category, index > 0 && (monthly ? styles.divider : styles.weekDivider)]}>
          <View style={monthly ? styles.row : weekRow}>
            <View style={[styles.name, monthly ? styles.grow : [styles.weekLabel, !compact && styles.first]]}>
              <RoomLink plain roomId={room.roomId} name={room.name} style={styles.roomName}>
                <RoomSummary room={room} compact />
              </RoomLink>
              {!monthly && room.units.length > 0 && <Pressable signalPlacement="RoomAvailability.numbers" accessibilityRole="button"
                accessibilityLabel={t("Room numbers for {{v0}}", { v0: room.name })} accessibilityState={{ expanded: open }}
                style={styles.toggle} onPress={() => setExpanded(open ? null : room.roomId)}>
                {width >= 1260 ? <Text style={styles.link}>{t("Room numbers")}</Text> : <Hash size={16} color={theme.colors.action} />}
                <Toggle size={15} color={theme.colors.action} />
              </Pressable>}
            </View>
            {!compact && numbers}
            <View style={monthly ? styles.single : styles.cells}>
              {nights.map((night) => {
                const appearance = availabilityAppearance(night.available, room.roomCount);
                return <Pressable key={night.date} signalPlacement="RoomAvailability.limit" accessibilityRole="button"
                  accessibilityLabel={t("{{v0}} · {{v1}} · Available: {{v2}}", { v0: room.name, v1: displayDate(night.date), v2: night.available })}
                  onPress={() => setEdit({ room, night })}
                  style={({ pressed }) => [styles.cell, monthly ? styles.grow : styles.weekCell, { backgroundColor: appearance.backgroundColor }, pressed && styles.pressed]}>
                  <Text style={[styles.value, { color: appearance.textColor }]}>{night.available}</Text>
                  {night.limit !== null ? <View style={[styles.marker, { backgroundColor: appearance.textColor }]} /> : null}
                </Pressable>;
              })}
            </View>
          </View>
          {compact && numbers}
          {!monthly && open && <>
            <Text style={[styles.hint, styles.weekLabel, styles.weekDivider]}>{t("Select a room and night to add or remove a block. Category limits still apply.")}</Text>
            {room.units.map((unit) => <View key={unit.id} style={[weekRow, styles.weekDivider]}>
              <Text style={[styles.unit, styles.weekLabel, !compact && styles.first]}>{t("Room {{v0}}", { v0: unit.number })}</Text>
              <View style={styles.cells}>
                {nights.map((night) => <RoomNumber key={night.date} unit={unit} night={night} showNumber={false}
                  onPress={() => setEdit({ room, night, unit })} />)}
              </View>
            </View>)}
          </>}
        </View>;
      });
      return <>
        {monthly ? <>
          <AvailabilityMonths calendar={calendar} rooms={rooms} />
          <Text accessibilityRole="header" style={uiStyles.h3}>
            {displayDate(calendar.day, { weekday: "long", day: "numeric", month: "long", year: "numeric" })}
          </Text>
          <View style={styles.monthTable}>{rows}</View>
        </> : <ScrollView nestedScrollEnabled keyboardShouldPersistTaps="handled" style={styles.table}>{rows}</ScrollView>}
        {edit ? <AvailabilityEditor {...edit} today={calendar.today} demo={props.demo} onClose={() => setEdit(null)}
          onSaved={() => { setEdit(null); refresh(); }} /> : null}
      </>;
    }}
  </StaffCalendar>;
}

function AvailabilityEditor({ room, night, unit, demo, today, onClose, onSaved }: Edit & {
  demo: boolean; today: string; onClose: () => void; onSaved: () => void;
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
          <View style={styles.date}><FilterDateField label={t("First night")} value={start} today={today} disabled={saving}
            onChange={(value) => { setStart(value); if (value > last) setLast(value); setError(null); }} /></View>
          <View style={styles.date}><FilterDateField label={t("Last night")} value={last} today={today} initialDate={start} disabled={saving}
            onChange={(value) => { setLast(value); setError(null); }} /></View>
        </View>
        {unit ? <Text style={styles.hint}>{t("The block applies only to this room number. The last night is included.")}</Text> : <>
          <Field label={t("Nightly room limit")} keyboardType="number-pad" value={count} editable={!saving}
            onChangeText={(text) => { setCount(text); setError(null); }}
            helper={t("The limit applies before reservations are deducted. Raising the limit does not remove room blocks.")} />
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
  months: { flexDirection: "row", flexWrap: "wrap", gap: 16 },
  month: { flexGrow: 1, minWidth: 0, gap: 8 },
  oneColumn: { flexBasis: "100%" },
  twoColumns: { flexBasis: "47%" },
  fourColumns: { flexBasis: "23%" },
  monthTitle: { ...theme.typography.h4, color: theme.colors.text, textAlign: "center" },
  tableHeader: { ...uiStyles.card, padding: 0, borderBottomWidth: 0, borderBottomLeftRadius: 0, borderBottomRightRadius: 0 },
  table: { ...uiStyles.card, flexGrow: 0, flexShrink: 1, padding: 0, borderTopColor: theme.colors.borderStrong, borderTopLeftRadius: 0, borderTopRightRadius: 0 },
  row: { flexDirection: "row", alignItems: "center", gap: 10 },
  weekRow: { flexDirection: "row", alignItems: "stretch" },
  weekLabel: { paddingHorizontal: 10, paddingVertical: 5 },
  weekDivider: { borderTopWidth: 1, borderTopColor: theme.colors.borderStrong },
  first: { width: "40%", borderRightWidth: 1, borderRightColor: theme.colors.borderStrong },
  category: { paddingVertical: 10, gap: 10 },
  divider: { borderTopWidth: 1, borderTopColor: theme.colors.border },
  name: { minWidth: 0, flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8 },
  roomName: { ...theme.typography.bodyMedium, color: "#000000", textDecorationLine: "none" },
  title: { ...theme.typography.bodyMedium, color: theme.colors.text },
  hint: { ...theme.typography.bodySmall, color: theme.colors.textSecondary },
  toggle: { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 4, minWidth: theme.controls.minTarget, minHeight: theme.controls.minTarget },
  link: { ...theme.typography.captionMedium, color: theme.colors.actionPressed },
  cells: { ...availabilityTable.columns, flex: 1, minWidth: 0, minHeight: theme.controls.minTarget },
  cell: { minHeight: theme.controls.minTarget, alignItems: "center", justifyContent: "center", borderRadius: theme.radii.sm },
  weekCell: { ...availabilityTable.cell, flex: 1 },
  monthTable: { ...uiStyles.card, paddingVertical: 0, paddingHorizontal: 10 },
  numbers: { flexDirection: "row", flexWrap: "wrap", gap: 6 },
  numberButton: { minWidth: theme.controls.minTarget, maxWidth: "100%", flexDirection: "row", paddingHorizontal: 10, gap: 4, borderWidth: 1, borderColor: theme.colors.border },
  numberText: { flexShrink: 1 },
  blockedNumber: { color: theme.colors.danger },
  single: { flexDirection: "row", width: 72 },
  blocked: { backgroundColor: theme.colors.dangerTint },
  neutral: { backgroundColor: theme.colors.background },
  marker: { position: "absolute", bottom: 4, height: 2, width: 12, borderRadius: 2 },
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
