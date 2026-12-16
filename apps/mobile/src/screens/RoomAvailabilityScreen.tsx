import { useState } from "react";
import { KeyboardAvoidingView, Modal, Platform, ScrollView, StyleSheet, Text, useWindowDimensions, View, type PressableStateCallbackType } from "react-native";
import { Ban, Minus, PanelLeftClose, PanelLeftOpen, Settings, X } from "lucide-react-native";
import { availabilityUpdateSchema, isoDateSchema, type AvailabilityRoom } from "@hotel/contracts";
import { theme } from "@hotel/design";
import { apiClient, scopedApiClient } from "../api/client";
import { FilterDateField } from "../clients/FilterDateField";
import { actionStyles } from "../components/actionStyles";
import { AvailabilitySettings } from "../calendar/AvailabilitySettings";
import { availabilityFeatures, defaultAvailabilityFilters, filterAvailability } from "../calendar/availability";
import { CalendarIconButton } from "../calendar/CalendarMenu";
import { calendarMonths, isWeeklyView, shiftDate } from "../calendar/period";
import { calendarTable, CalendarGrid, CalendarWeekCells } from "../components/CalendarGrid";
import { RoomLink, useRoomNavigation } from "../components/RoomLink";
import { RoomSummary, roomSummaryText } from "../components/RoomSummary";
import { displayDate } from "../calendar/date-label";
import { StaffCalendar, type CalendarDaysProps, type CalendarProps } from "../components/StaffCalendar";
import { Button, EmptyState, Field, InlineState, uiStyles } from "../components/ui";
import { t } from "../i18n";
import { Pressable } from "../monitoring/Pressable";
import { monitoredAction } from "../monitoring/actions";

type Night = AvailabilityRoom["nights"][number];
type Edit = { room: AvailabilityRoom; night: Night; unit?: AvailabilityRoom["units"][number] };

const availabilityColors = {
  open: { backgroundColor: theme.colors.successTint, textColor: theme.colors.success },
  limited: { backgroundColor: theme.colors.warningTint, textColor: theme.colors.warning },
  booked: { backgroundColor: theme.colors.surfaceMuted, textColor: theme.colors.textMuted },
} as const;

function availabilityAppearance(available: number, total: number) {
  if (available === 0) return availabilityColors.booked;
  return available < total ? availabilityColors.limited : availabilityColors.open;
}

function dayAvailability(rooms: AvailabilityRoom[], date: string, index: number) {
  const count = rooms.reduce((sum, room) => sum + room.nights[index]!.available, 0);
  return { count, label: t("{{v0}} · Available: {{v1}}", { v0: displayDate(date), v1: count }) };
}

function AvailabilityMonths({ calendar, rooms }: { calendar: CalendarDaysProps; rooms: AvailabilityRoom[] }) {
  const { width } = useWindowDimensions();
  const multiple = calendar.view === "fourMonths";
  const capacity = rooms.reduce((sum, room) => sum + room.roomCount, 0);
  const columns = !multiple || width < 640 ? styles.oneColumn : width < 1220 ? styles.twoColumns : styles.fourColumns;
  return <View style={styles.months}>
    {calendarMonths(calendar.dates).map(({ dates, offset }) => <View key={dates[0]} style={[styles.month, columns]}>
      {multiple && <Text accessibilityRole="header" style={styles.monthTitle}>
        {displayDate(dates[0]!, { month: "long", year: "numeric" })}
      </Text>}
      <CalendarGrid calendar={{ ...calendar, view: "month", dates }}
        summary={(date, index) => {
          const summary = dayAvailability(rooms, date, offset + index);
          if (!multiple) return summary;
          const appearance = summary.count === 0
            ? { backgroundColor: theme.colors.dangerTint, textColor: theme.colors.danger }
            : availabilityAppearance(summary.count, capacity);
          return { ...summary, ...appearance, showZero: true };
        }} />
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
  const { width, height } = useWindowDimensions();
  const compact = width < 700;
  const shortDesktop = Platform.OS === "web" && width >= 1024 && height < 720;
  const weekRow = compact ? styles.stackedRow : styles.weekRow;
  const [collapsed, setCollapsed] = useState(false);
  const CollapseIcon = collapsed ? PanelLeftOpen : PanelLeftClose;
  const nameColumn = (dayCount: number) => collapsed
    ? { width: Math.max(48, (width - dayCount * calendarTable.columns.gap) / (dayCount + 1)) }
    : styles.expandedColumn;
  const { roomOpen } = useRoomNavigation();
  const [filters, setFilters] = useState(defaultAvailabilityFilters);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const toggleSettings = () => setSettingsOpen((open) => !open);
  const guestCountsChanged = filters.adults > 1 || filters.children > 0;
  const [expanded, setExpanded] = useState<string | null>(null);
  const [edit, setEdit] = useState<Edit | null>(null);
  return <StaffCalendar {...props} mode="availability" active={!roomOpen} load={apiClient.getRoomAvailability}
    filters={(_, rooms = []) =>
      <CalendarIconButton icon={Settings} placement="RoomAvailability.settings" label={t("Settings")}
        expanded={settingsOpen} onPress={toggleSettings}
        active={guestCountsChanged || rooms.some((room) => room.roomId === filters.category)
          || availabilityFeatures(rooms).some((feature) => filters.features.includes(feature))} />}
    belowToolbar={(rooms = []) => settingsOpen && <AvailabilitySettings rooms={rooms} value={filters} onChange={setFilters}
      canReset={guestCountsChanged || filters.features.length > 0 || !!filters.category} />}
    pinned={(data, calendar) => {
      if (!isWeeklyView(calendar.view)) return null;
      const rooms = filterAvailability(data, filters);
      if (!rooms.length) return null;
      return <View style={[styles.tableHeader, styles.weekRow]}>
        {!compact && <Pressable signalPlacement="RoomAvailability.names" accessibilityRole="button"
          accessibilityLabel={t(collapsed ? "Expand room names" : "Collapse room names")}
          accessibilityState={{ expanded: !collapsed }} onPress={() => setCollapsed(!collapsed)}
          style={({ pressed }) => [nameColumn(calendar.dates.length), styles.nameHeading, pressed && styles.pressed]}>
          <Text numberOfLines={1} style={styles.nameLabel}>{t("Room")}</Text>
          <CollapseIcon pointerEvents="none" size={17} color={theme.colors.actionPressed} />
        </Pressable>}
        <View style={[styles.grow, styles.dateColumns]}>
          <CalendarGrid calendar={calendar} readOnly compactColumns={compact && calendar.view === "twoWeeks"}
            summary={(date, index) => dayAvailability(rooms, date, index)} />
        </View>
      </View>;
    }}>
    {(data, calendar, refresh) => {
      if (!data.length) return <EmptyState title={t("No active rooms")} description={t("Add active rooms in Rooms & rates.")} />;
      const rooms = filterAvailability(data, filters);
      if (!rooms.length) return <EmptyState title={t("No matching rooms")}
        description={t("Try another room category, fewer guests or fewer required features.")} />;
      const monthly = !isWeeklyView(calendar.view);
      const sideBySide = !monthly && !compact;
      const roomColumn = sideBySide && nameColumn(calendar.dates.length);
      const compactColumns = compact && calendar.view === "twoWeeks";
      const cells = [styles.cells, compactColumns && calendarTable.compactColumns];
      const namesOnly = sideBySide && collapsed;
      // Allow two lines when each room has space for its title, summary and gutter.
      const nameLines = namesOnly || height >= 200 + rooms.length * 54 ? 2 : 1;
      const selected = calendar.dates.indexOf(calendar.day);
      const rows = rooms.map((room, index) => {
        const nights = monthly ? [room.nights[selected]!] : room.nights;
        const open = room.roomId === expanded;
        const numbers = monthly && room.units.length > 0 && <View style={[styles.numbers, !compact && styles.grow]}>
          {room.units.map((unit) => <RoomNumber key={unit.id} unit={unit} night={nights[0]!} showNumber
            onPress={() => setEdit({ room, night: nights[0]!, unit })} />)}
        </View>;
        const fitRow = !monthly && !compact && !open;
        return <View key={room.roomId} style={[monthly && styles.category, monthly && index > 0 && styles.divider,
          fitRow && styles.weekCategory]}>
          <View style={monthly ? styles.row : [weekRow, fitRow && styles.fillRow]}>
            <View style={[styles.name, monthly ? styles.grow : [styles.weekLabel, styles.roomCard, roomColumn]]}>
              <View style={styles.roomInfo}>
                <RoomLink plain roomId={room.roomId} name={room.name} lines={sideBySide ? nameLines : undefined}
                  hint={sideBySide ? room.name + "\n" + roomSummaryText(room) : undefined}
                  style={[styles.roomName, sideBySide && styles.shortName]}>
                  {!namesOnly && <RoomSummary room={room} compact singleLine={sideBySide} />}
                </RoomLink>
              </View>
              {!monthly && room.units.length > 0 && <Pressable signalPlacement="RoomAvailability.numbers" accessibilityRole="button"
                accessibilityLabel={t("Room numbers for {{v0}}", { v0: room.name })} accessibilityState={{ expanded: open }}
                style={({ pressed }) => [styles.toggle, shortDesktop && styles.shortControl, (pressed || open) && styles.toggleActive]}
                onPress={() => setExpanded(open ? null : room.roomId)}>
                <Text style={styles.toggleText}>#</Text>
              </Pressable>}
            </View>
            {!compact && numbers}
            <View style={monthly ? styles.single : cells}>
              <CalendarWeekCells calendar={calendar}>{nights.map((night) => {
                const appearance = availabilityAppearance(night.available, room.roomCount);
                return <Pressable key={night.date} signalPlacement="RoomAvailability.limit" accessibilityRole="button"
                  accessibilityLabel={t("{{v0}} · {{v1}} · Available: {{v2}}", { v0: room.name, v1: displayDate(night.date), v2: night.available })}
                  onPress={() => setEdit({ room, night })}
                  style={({ pressed, hovered }: PressableStateCallbackType & { hovered?: boolean }) => [styles.cell, monthly ? styles.grow : styles.weekCell,
                    shortDesktop && !monthly && styles.shortControl, { backgroundColor: appearance.backgroundColor },
                    hovered && styles.hovered, pressed && styles.pressed]}>
                  {night.available > 0 && <Text numberOfLines={1}
                    style={[styles.value, compactColumns && styles.compactValue, { color: appearance.textColor }]}>{night.available}</Text>}
                  {night.limit !== null ? <View style={[styles.marker, { backgroundColor: appearance.textColor }]} /> : null}
                </Pressable>;
              })}</CalendarWeekCells>
            </View>
          </View>
          {compact && numbers}
          {!monthly && open && <>
            <Text style={[styles.hint, styles.weekLabel, styles.weekDivider]}>{t("Select a room and night to add or remove a block. Category limits still apply.")}</Text>
            {room.units.map((unit) => <View key={unit.id} style={[weekRow, styles.weekDivider]}>
              <Text style={[styles.unit, styles.weekLabel, sideBySide && [roomColumn, styles.unitLabel]]}>#{unit.number}</Text>
              <View style={cells}>
                <CalendarWeekCells calendar={calendar}>
                  {nights.map((night) => <RoomNumber key={night.date} unit={unit} night={night} showNumber={false}
                    onPress={() => setEdit({ room, night, unit })} />)}
                </CalendarWeekCells>
              </View>
            </View>)}
          </>}
        </View>;
      });
      return <>
        {monthly ? <>
          <AvailabilityMonths calendar={calendar} rooms={rooms} />
          <Text accessibilityRole="header" style={[uiStyles.h3, styles.dateHeading]}>
            {displayDate(calendar.day, { weekday: "long", day: "numeric", month: "long", year: "numeric" })}
          </Text>
          <View style={styles.monthTable}>{rows}</View>
        </> : <ScrollView nestedScrollEnabled keyboardShouldPersistTaps="handled" style={styles.table}
          contentContainerStyle={[styles.roomList, shortDesktop && styles.shortList]}>{rows}</ScrollView>}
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
  tableHeader: { backgroundColor: theme.colors.background, paddingBottom: theme.spacing[1] },
  table: { flex: 1, minHeight: 0 },
  roomList: { flexGrow: 1, flexShrink: 1, gap: theme.spacing[1] },
  shortList: { gap: 3 },
  shortControl: { minHeight: 36 },
  shortName: { lineHeight: 16, fontSize: 13 },
  // Share the remaining height between categories, letting wrapped details keep their natural size.
  weekCategory: Platform.OS === "web" ? { flexBasis: 60, flexShrink: 1, minHeight: "auto" } : {},
  fillRow: { flexGrow: 1 },
  row: { flexDirection: "row", alignItems: "center", gap: 10 },
  weekRow: { ...calendarTable.columns, alignItems: "stretch" },
  stackedRow: { gap: theme.spacing[1] },
  weekLabel: { paddingHorizontal: theme.spacing[2] },
  weekDivider: { marginTop: theme.spacing[1] },
  expandedColumn: { width: "18.75%" },
  nameHeading: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", alignSelf: "flex-end",
    minHeight: 48, paddingHorizontal: 10, borderRadius: theme.radii.sm, backgroundColor: theme.colors.surface,
    borderWidth: 1, borderColor: theme.colors.border },
  nameLabel: { ...theme.typography.bodySmallMedium, color: theme.colors.textSecondary, flexShrink: 1 },
  roomCard: { backgroundColor: theme.colors.surface, borderRadius: theme.radii.sm, borderWidth: 1,
    borderColor: theme.colors.border, paddingRight: 2, gap: 2 },
  unitLabel: { alignSelf: "center" },
  dateHeading: { paddingHorizontal: theme.spacing[3] },
  category: { paddingVertical: 10, gap: 10 },
  divider: { borderTopWidth: 1, borderTopColor: theme.colors.border },
  name: { minWidth: 0, flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8 },
  roomInfo: { flexShrink: 1, minWidth: 0 },
  roomName: { ...theme.typography.bodySmallMedium, color: theme.colors.text, textDecorationLine: "none" },
  title: { ...theme.typography.bodyMedium, color: theme.colors.text },
  hint: { ...theme.typography.bodySmall, color: theme.colors.textSecondary },
  toggle: { alignItems: "center", justifyContent: "center", minWidth: 34, minHeight: theme.controls.minTarget,
    borderRadius: theme.radii.sm },
  toggleActive: { backgroundColor: theme.colors.actionTint },
  toggleText: { ...theme.typography.bodyMedium, color: theme.colors.actionPressed },
  dateColumns: { minWidth: 0 },
  cells: { ...calendarTable.columns, flex: 1, minWidth: 0 },
  cell: { minHeight: theme.controls.minTarget, alignItems: "center", justifyContent: "center", borderRadius: theme.radii.sm },
  weekCell: { ...calendarTable.cell, borderWidth: 1, borderColor: "rgba(25, 45, 50, 0.045)" },
  monthTable: { ...uiStyles.card, paddingVertical: 0, paddingHorizontal: 10 },
  numbers: { flexDirection: "row", flexWrap: "wrap", gap: 6 },
  numberButton: { minWidth: theme.controls.minTarget, maxWidth: "100%", flexDirection: "row", paddingHorizontal: 10, gap: 4, borderWidth: 1, borderColor: theme.colors.border },
  numberText: { flexShrink: 1 },
  blockedNumber: { color: theme.colors.danger },
  single: { flexDirection: "row", width: 72 },
  blocked: { backgroundColor: theme.colors.dangerTint },
  neutral: { backgroundColor: theme.colors.surface },
  marker: { position: "absolute", bottom: 4, height: 2, width: 12, borderRadius: 2 },
  hovered: { borderColor: theme.colors.actionAccent },
  pressed: { opacity: 0.65 },
  value: { ...theme.typography.bodySmallMedium, fontVariant: ["tabular-nums"] },
  compactValue: { fontSize: 11 },
  unit: { ...theme.typography.bodySmallMedium, color: theme.colors.textSecondary },
  grow: { flex: 1 },
  backdrop: { flex: 1, backgroundColor: "rgba(20,30,50,.35)", padding: 16, alignItems: "center", justifyContent: "center" },
  dialog: { width: "100%", maxWidth: 490, maxHeight: "92%", flexGrow: 0, borderRadius: theme.radii.lg, backgroundColor: theme.colors.surface },
  form: { padding: 20, gap: 16 },
  dates: { flexDirection: "row", flexWrap: "wrap", gap: 12 },
  date: { flexGrow: 1, flexBasis: 170 },
});
