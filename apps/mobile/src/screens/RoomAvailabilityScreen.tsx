import { roomTitleFeaturesByRoom } from "@hotel/templates";
import { RoomTitle } from "../components/RoomTitle";
import { staffRoomName } from "../i18n/room-name";
import { useState, type ReactNode } from "react";
import { KeyboardAvoidingView, Modal, Platform, ScrollView, StyleSheet, Text, useWindowDimensions, View, type ViewStyle } from "react-native";
import { Ban, Minus, PanelLeftClose, PanelLeftOpen, Pen, Settings, X } from "lucide-react-native";
import { availabilityUpdateSchema, isoDateSchema, type AvailabilityRoom } from "@hotel/contracts";
import { theme } from "@hotel/design";
import { roomAmenityLabel } from "@hotel/i18n";
import { apiClient, scopedApiClient } from "../api/client";
import { FilterDateField } from "../clients/FilterDateField";
import { actionStyles } from "../components/actionStyles";
import { AvailabilitySettings } from "../calendar/AvailabilitySettings";
import { availabilityFeatures, defaultAvailabilityFilters, filterAvailability } from "../calendar/availability";
import { CalendarIconButton } from "../calendar/CalendarMenu";
import { isWeeklyView, shiftDate } from "../calendar/period";
import { calendarCellSquare, calendarRowGaps, calendarTable, CalendarGrid, CalendarMonthGrids, CalendarWeekCells, desktopCalendarCellSize, useDesktopCalendar } from "../components/CalendarGrid";
import { RoomLink, useRoomNavigation } from "../components/RoomLink";
import { RoomSummary, roomSummaryText } from "../components/RoomSummary";
import { displayDate } from "../calendar/date-label";
import { StaffCalendar, type CalendarDaysProps, type CalendarProps } from "../components/StaffCalendar";
import { Button, EmptyState, Field, InlineState, uiStyles } from "../components/ui";
import { getLanguage, t } from "../i18n";
import { Pressable } from "../monitoring/Pressable";
import { monitoredAction } from "../monitoring/actions";

type Night = AvailabilityRoom["nights"][number];
type Edit = { room: AvailabilityRoom; night: Night; unit?: AvailabilityRoom["units"][number] };

const desktopRoomNameWidth = 220;
const editButtonWidth = 28;

const availabilityColors = {
  open: { backgroundColor: theme.colors.successTint, textColor: theme.colors.success },
  limited: { backgroundColor: theme.colors.warningTint, textColor: theme.colors.warning },
  booked: { backgroundColor: theme.colors.dangerTint, textColor: theme.colors.danger },
  noRate: { backgroundColor: theme.colors.surfaceMuted, textColor: theme.colors.textSecondary },
} as const;

function availabilityAppearance(available: number, total: number) {
  if (available === 0) return availabilityColors.booked;
  return available < total ? availabilityColors.limited : availabilityColors.open;
}

function dayAvailability(rooms: AvailabilityRoom[], date: string, index: number) {
  const count = rooms.reduce((sum, room) => sum + room.nights[index]!.available, 0);
  return {
    count,
    label: t("{{v0}} · Available: {{v1}}", { v0: displayDate(date), v1: count }),
    showZero: true,
    ...(count === 0 && availabilityColors.booked),
  };
}

function AvailabilityMonths({ calendar, rooms }: { calendar: CalendarDaysProps; rooms: AvailabilityRoom[] }) {
  const capacity = rooms.reduce((sum, room) => sum + room.roomCount, 0);
  return <CalendarMonthGrids calendar={calendar} summary={(date, index) => {
    const summary = dayAvailability(rooms, date, index);
    return { ...summary, ...availabilityAppearance(summary.count, capacity) };
  }} />;
}

function EditAvailabilityButton({ edit, onEdit }: { edit: Edit; onEdit: (edit: Edit) => void }) {
  const { room, night, unit } = edit;
  const target = unit ? t("Room {{v0}}", { v0: unit.number }) : staffRoomName(room);
  return <Pressable signalPlacement={unit ? "RoomAvailability.block" : "RoomAvailability.limit"} accessibilityRole="button"
    accessibilityLabel={[t("Edit availability"), target, displayDate(night.date)].join(" · ")}
    onPress={() => onEdit(edit)}
    style={({ pressed }) => [styles.editButton, pressed && styles.pressed]}>
    <Pen size={14} color={theme.colors.actionPressed} />
  </Pressable>;
}

function RoomNumber({ unit, night, editButton, cellSize }: {
  unit: AvailabilityRoom["units"][number]; night: Night; editButton?: ReactNode; cellSize: number | undefined;
}) {
  const blocked = night.blockedUnitIds.includes(unit.id);
  const label = [t("Room {{v0}}", { v0: unit.number }), displayDate(night.date), t(blocked ? "Blocked" : "Unblocked")].join(" · ");
  const status = blocked ? <Ban size={16} color={theme.colors.danger} /> : !editButton && <Minus size={16} color={theme.colors.textMuted} />;
  const color = blocked ? styles.blocked : styles.neutral;
  const square = cellSize ? calendarCellSquare(cellSize) : undefined;
  if (!editButton) return <View accessible accessibilityLabel={label} style={[styles.cell, styles.weekCell, color, square]}>{status}</View>;
  if (square) return <View style={styles.numberWithEdit}>
    <View style={[styles.cell, styles.weekCell, color, square, styles.numberSquare]}>
      <Text accessibilityLabel={label} numberOfLines={1} style={[styles.unit, blocked && styles.blockedNumber]}>{unit.number}</Text>
      {status}
    </View>
    {editButton}
  </View>;
  return <View style={[styles.cell, styles.numberBadge, color]}>
    {status}
    <Text accessibilityLabel={label} style={[styles.unit, styles.numberText, blocked && styles.blockedNumber]}>{unit.number}</Text>
    {editButton}
  </View>;
}

function monthRoomLabel(pinned: boolean, label: ReactNode) {
  return pinned ? <View style={styles.pinnedRoomLabel}>{label}</View> : label;
}

function monthEditControl(pinned: boolean, control: ReactNode) {
  return pinned ? <View style={styles.pinnedEdit}>{control}</View> : control;
}

export function RoomAvailabilityScreen(props: CalendarProps) {
  const { width, height } = useWindowDimensions();
  const desktop = useDesktopCalendar();
  const compact = width < 700;
  const shortDesktop = Platform.OS === "web" && width >= 1024 && height < 720;
  const [collapsed, setCollapsed] = useState(false);
  const CollapseIcon = collapsed ? PanelLeftOpen : PanelLeftClose;
  const tableLayout = ({ dates, view }: CalendarDaysProps) => {
    const scrollable = view === "month";
    const days = dates.length;
    const gap = calendarTable.columns.gap;
    const gaps = calendarRowGaps({ dates, view }, scrollable);
    // Budget for the edit button, row gutters and a desktop scrollbar.
    const rowControls = editButtonWidth + 2 * (theme.spacing[2] + gap);
    const controls = rowControls + 20;
    const cellSize = scrollable ? desktopCalendarCellSize
      : Math.min(desktopCalendarCellSize, Math.floor((width - controls - 92 - gaps) / days));
    const labelWidth = scrollable ? desktopRoomNameWidth * 0.75
      : Math.min(desktopRoomNameWidth * 0.75, width - controls - gaps - days * cellSize);
    const fixedWidth = desktop || scrollable;
    const sideBySide = scrollable || !compact;
    const pinnedColumns = scrollable && Platform.OS === "web";
    const nameWidth = collapsed ? desktopCalendarCellSize : labelWidth;
    const nameColumn = fixedWidth ? { width: nameWidth, flexShrink: 0 }
      : collapsed ? { width: Math.max(48, (width - days * gap) / (days + 1)) } : styles.expandedColumn;
    return {
      cellSize: fixedWidth ? cellSize : undefined, sideBySide, nameColumn, pinnedColumns,
      row: sideBySide ? [styles.weekRow, fixedWidth && styles.desktopWeekRow, pinnedColumns && styles.pinnedColumnRow] : styles.stackedRow,
      datesStyle: fixedWidth ? [styles.desktopWeekDates, pinnedColumns && styles.pinnedDates] : styles.weekDates,
      columns: fixedWidth ? styles.desktopDateColumns : styles.cells,
      compactColumns: compact && view === "twoWeeks",
      tableWidth: (pinnedColumns ? rowControls : controls) + nameWidth + gaps + days * cellSize,
    };
  };
  const { roomOpen } = useRoomNavigation();
  const [filters, setFilters] = useState(defaultAvailabilityFilters);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const toggleSettings = () => setSettingsOpen((open) => !open);
  const guestCountsChanged = filters.adults > 1 || filters.children > 0;
  const [expanded, setExpanded] = useState<string | null>(null);
  const [edit, setEdit] = useState<Edit | null>(null);
  const tableHeader = (rooms: AvailabilityRoom[], calendar: CalendarDaysProps, layout: ReturnType<typeof tableLayout>) => {
    const { sideBySide, nameColumn, cellSize, datesStyle, compactColumns, pinnedColumns } = layout;
    return <View style={[styles.tableHeader, styles.weekRow, cellSize !== undefined && styles.desktopWeekRow,
      pinnedColumns && styles.pinnedColumnRow]}>
      {sideBySide && monthRoomLabel(pinnedColumns, <Pressable signalPlacement="RoomAvailability.names" accessibilityRole="button"
        accessibilityLabel={t(collapsed ? "Expand room names" : "Collapse room names")}
        accessibilityState={{ expanded: !collapsed }} onPress={() => setCollapsed(!collapsed)}
        style={({ pressed }) => [nameColumn, styles.nameHeading, collapsed && styles.collapsedHeading, pressed && styles.pressed]}>
        {!collapsed && <Text numberOfLines={1} style={styles.nameLabel}>{t("Room")}</Text>}
        <CollapseIcon pointerEvents="none" size={17} color={theme.colors.actionPressed} />
      </Pressable>)}
      <View style={datesStyle}>
        <View style={cellSize === undefined ? styles.dateColumns : styles.fixedDateHeader}>
          <CalendarGrid calendar={calendar} readOnly={calendar.view !== "month"}
            compactColumns={compactColumns} cellSize={cellSize} divideWeeks={calendar.view === "month"}
            summary={(date, index) => dayAvailability(rooms, date, index)} />
        </View>
        {monthEditControl(pinnedColumns, <View style={styles.editSpacer} />)}
      </View>
    </View>;
  };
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
      return rooms.length ? tableHeader(rooms, calendar, tableLayout(calendar)) : null;
    }}>
    {(data, calendar, refresh) => {
      if (!data.length) return <EmptyState title={t("No active rooms")} description={t("Add active rooms in Rooms & rates.")} />;
      const rooms = filterAvailability(data, filters);
      if (!rooms.length) return <EmptyState title={t("No matching rooms")}
        description={t("Try another room category, fewer guests or fewer required features.")} />;
      const monthly = calendar.view === "fourMonths";
      const layout = tableLayout(calendar);
      const cellSize = monthly ? desktop ? desktopCalendarCellSize : undefined : layout.cellSize;
      const square = cellSize ? calendarCellSquare(cellSize) : undefined;
      const sideBySide = !monthly && layout.sideBySide;
      const roomColumn = sideBySide && layout.nameColumn;
      const { compactColumns, datesStyle, pinnedColumns } = layout;
      const divideWeeks = calendar.view === "month";
      const cells = [layout.columns, compactColumns && calendarTable.compactColumns];
      const collapsedRooms = sideBySide && collapsed;
      // Allow two lines when each room has space for its title, summary and gutter.
      const nameLines = collapsedRooms ? 2 : desktop && cellSize !== undefined && cellSize < desktopCalendarCellSize ? 1
        : height >= 200 + rooms.length * 54 ? 2 : 1;
      const selected = calendar.dates.indexOf(calendar.day);
      const featuresByRoom = roomTitleFeaturesByRoom(data.map(({ roomId, amenities }) => ({ id: roomId, amenities })));
      const rows = rooms.map((room, index) => {
        const roomLabel = staffRoomName(room);
        const features = featuresByRoom.get(room.roomId) ?? [];
        const hint = [roomLabel, ...features.map((value) => roomAmenityLabel(value, getLanguage())), roomSummaryText(room)].join("\n");
        const selectedNight = room.nights[selected]!;
        const nights = monthly ? [selectedNight] : room.nights;
        const open = !collapsedRooms && room.roomId === expanded;
        const numbers = monthly && room.units.length > 0 && <View style={[styles.numbers, !desktop && !compact && styles.grow,
          desktop && styles.desktopNumbers]}>
          {room.units.map((unit) => <RoomNumber key={unit.id} unit={unit} night={selectedNight}
            cellSize={cellSize}
            editButton={<EditAvailabilityButton edit={{ room, night: selectedNight, unit }} onEdit={setEdit} />} />)}
        </View>;
        const fitRow = sideBySide && cellSize === undefined && !open;
        const counts = <View style={monthly ? [styles.single, desktop && styles.desktopSingle] : cells}>
          <CalendarWeekCells calendar={calendar} divideWeeks={divideWeeks}>{nights.map((night) => {
            const noRate = night.hasRate === false;
            const appearance = noRate ? availabilityColors.noRate : availabilityAppearance(night.available, room.roomCount);
            const value = noRate ? t("No rate") : night.available;
            return <View key={night.date} accessible
              accessibilityLabel={noRate ? [roomLabel, displayDate(night.date), value].join(" · ")
                : t("{{v0}} · {{v1}} · Available: {{v2}}", { v0: roomLabel, v1: displayDate(night.date), v2: night.available })}
              style={[styles.cell, monthly ? styles.grow : styles.weekCell,
                shortDesktop && !monthly && styles.shortControl, square, { backgroundColor: appearance.backgroundColor }]}>
              <Text numberOfLines={noRate ? undefined : 1}
                style={[styles.value, (noRate || compactColumns) && styles.compactValue,
                  noRate && styles.noRateValue, { color: appearance.textColor }]}>{value}</Text>
              {night.limit !== null ? <View style={[styles.marker, { backgroundColor: appearance.textColor }]} /> : null}
            </View>;
          })}</CalendarWeekCells>
        </View>;
        const editButton = <EditAvailabilityButton edit={{ room, night: selectedNight }} onEdit={setEdit} />;
        return <View key={room.roomId} style={[monthly && styles.category, monthly && index > 0 && styles.divider,
          fitRow && styles.weekCategory]}>
          <View style={monthly ? styles.row : [layout.row, fitRow && styles.fillRow]}>
            {monthRoomLabel(pinnedColumns, <View style={[styles.name, monthly ? desktop ? styles.desktopMonthName : styles.grow
              : [styles.weekLabel, styles.roomCard, roomColumn, collapsedRooms && styles.collapsedCard]]}>
              <View style={styles.roomInfo}>
                <RoomLink plain roomId={room.roomId} name={roomLabel} features={features} iconsOnly={collapsedRooms}
                  lines={sideBySide ? nameLines : undefined} hint={sideBySide ? hint : undefined}
                  style={[styles.roomName, sideBySide && styles.shortName, collapsedRooms && styles.collapsedName]}>
                  {!collapsedRooms && <RoomSummary room={room} compact singleLine={sideBySide} />}
                </RoomLink>
              </View>
              {!monthly && !collapsedRooms && room.units.length > 0 && <Pressable signalPlacement="RoomAvailability.numbers" accessibilityRole="button"
                accessibilityLabel={t("Room numbers for {{v0}}", { v0: roomLabel })} accessibilityState={{ expanded: open }}
                style={({ pressed }) => [styles.toggle, shortDesktop && styles.shortControl, (pressed || open) && styles.toggleActive]}
                onPress={() => setExpanded(open ? null : room.roomId)}>
                <Text style={styles.toggleText}>#</Text>
              </Pressable>}
            </View>)}
            {!desktop && !compact && numbers}
            {monthly && desktop ? <View style={styles.desktopMonthValues}>{numbers}{counts}{editButton}</View>
              : monthly ? <>{counts}{editButton}</> : <View style={datesStyle}>{counts}{monthEditControl(pinnedColumns, editButton)}</View>}
          </View>
          {compact && numbers}
          {!monthly && open && <>
            {room.units.map((unit) => <View key={unit.id} style={[layout.row, styles.weekDivider]}>
              {monthRoomLabel(pinnedColumns, <Text numberOfLines={cellSize === undefined ? undefined : 1}
                style={[styles.unit, styles.weekLabel, sideBySide && [roomColumn, styles.unitLabel]]}>#{unit.number}</Text>)}
              <View style={datesStyle}>
                <View style={cells}>
                  <CalendarWeekCells calendar={calendar} divideWeeks={divideWeeks}>
                    {nights.map((night) => <RoomNumber key={night.date} unit={unit} night={night} cellSize={cellSize} />)}
                  </CalendarWeekCells>
                </View>
                {monthEditControl(pinnedColumns, <EditAvailabilityButton edit={{ room, night: selectedNight, unit }} onEdit={setEdit} />)}
              </View>
            </View>)}
          </>}
        </View>;
      });
      const roomList = <ScrollView nestedScrollEnabled keyboardShouldPersistTaps="handled" style={styles.table}
        contentContainerStyle={[styles.roomList, shortDesktop && styles.shortList]}>{rows}</ScrollView>;
      return <>
        {monthly ? <>
          <AvailabilityMonths calendar={calendar} rooms={rooms} />
          <Text accessibilityRole="header" style={[uiStyles.h3, styles.dateHeading]}>
            {displayDate(calendar.day, { weekday: "long", day: "numeric", month: "long", year: "numeric" })}
          </Text>
          <View style={styles.monthTable}>{rows}</View>
        </> : pinnedColumns
          ? <ScrollView keyboardShouldPersistTaps="handled" stickyHeaderIndices={[0]}
            style={[styles.table, styles.monthScroll]} contentContainerStyle={{ width: layout.tableWidth }}>
            {tableHeader(rooms, calendar, layout)}
            <View style={[styles.roomList, shortDesktop && styles.shortList]}>{rows}</View>
          </ScrollView>
          : calendar.view === "month"
          ? <ScrollView horizontal nestedScrollEnabled keyboardShouldPersistTaps="handled" style={styles.table}>
            <View style={{ width: layout.tableWidth }}>
              {tableHeader(rooms, calendar, layout)}
              {roomList}
            </View>
          </ScrollView>
          : roomList}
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
        <RoomTitle roomId={room.roomId} name={`${staffRoomName(room)} · ${t("Total rooms · {{v0}}", { v0: room.roomCount })}`} style={styles.title} />
        <Text style={styles.hint}>{t("{{v0}} · Reserved: {{v1}} · Available: {{v2}}", {
          v0: displayDate(night.date), v1: night.reserved, v2: night.hasRate === false ? t("No rate") : night.available,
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
  desktopWeekRow: { paddingHorizontal: theme.spacing[2] },
  // The monthly web grid shares one scroll container across the date header and sticky columns.
  monthScroll: { overflowX: "auto" } as ViewStyle & { overflowX: "auto" },
  pinnedColumnRow: { paddingHorizontal: 0, gap: 0 },
  pinnedDates: { gap: 0 },
  pinnedRoomLabel: { position: "sticky" as ViewStyle["position"], left: 0, zIndex: 1, flexShrink: 0,
    flexDirection: "row", alignItems: "stretch", paddingLeft: theme.spacing[2], paddingRight: calendarTable.columns.gap,
    backgroundColor: theme.colors.background },
  pinnedEdit: { position: "sticky" as ViewStyle["position"], right: 0, zIndex: 1, flexShrink: 0,
    justifyContent: "center", paddingLeft: calendarTable.columns.gap, paddingRight: theme.spacing[2],
    backgroundColor: theme.colors.background },
  stackedRow: { gap: theme.spacing[1] },
  weekLabel: { paddingHorizontal: theme.spacing[2] },
  weekDivider: { marginTop: theme.spacing[1] },
  expandedColumn: { width: "14.0625%" },
  desktopMonthName: { width: desktopRoomNameWidth },
  nameHeading: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", alignSelf: "flex-end",
    minHeight: 48, paddingHorizontal: 10, borderRadius: theme.radii.sm, backgroundColor: theme.colors.surface,
    borderWidth: 1, borderColor: theme.colors.border },
  collapsedHeading: { justifyContent: "center", paddingHorizontal: 0 },
  nameLabel: { ...theme.typography.bodySmallMedium, color: theme.colors.textSecondary, flexShrink: 1 },
  roomCard: { backgroundColor: theme.colors.surface, borderRadius: theme.radii.sm, borderWidth: 1,
    borderColor: theme.colors.border, paddingRight: 2, gap: 2 },
  collapsedCard: { justifyContent: "center", paddingHorizontal: 3 },
  collapsedName: { textAlign: "center" },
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
  weekDates: { ...calendarTable.columns, flex: 1, minWidth: 0 },
  desktopWeekDates: { ...calendarTable.columns, flexShrink: 0 },
  dateColumns: { flex: 1, minWidth: 0 },
  fixedDateHeader: { flexShrink: 0 },
  desktopDateColumns: { ...calendarTable.columns, flexShrink: 0 },
  editSpacer: { width: editButtonWidth },
  editButton: { width: editButtonWidth, height: 32, alignSelf: "center", alignItems: "center", justifyContent: "center" },
  cells: { ...calendarTable.columns, flex: 1, minWidth: 0 },
  cell: { minHeight: theme.controls.minTarget, alignItems: "center", justifyContent: "center", borderRadius: theme.radii.sm },
  weekCell: { ...calendarTable.cell, borderWidth: 1, borderColor: "rgba(25, 45, 50, 0.045)" },
  monthTable: { ...uiStyles.card, paddingVertical: 0, paddingHorizontal: 10, marginHorizontal: theme.spacing[2] },
  numbers: { flexDirection: "row", flexWrap: "wrap", gap: 6 },
  desktopNumbers: { flexShrink: 1, minWidth: 0 },
  desktopMonthValues: { flex: 1, flexDirection: "row", alignItems: "center", gap: 10 },
  numberWithEdit: { flexDirection: "row", alignItems: "center" },
  numberSquare: { paddingHorizontal: 2 },
  numberBadge: { maxWidth: "100%", flexDirection: "row", paddingLeft: 10, gap: 4, borderWidth: 1, borderColor: theme.colors.border },
  numberText: { flexShrink: 1 },
  blockedNumber: { color: theme.colors.danger },
  single: { flexDirection: "row", width: 72 },
  desktopSingle: { width: desktopCalendarCellSize, flexShrink: 0 },
  blocked: { backgroundColor: theme.colors.dangerTint },
  neutral: { backgroundColor: theme.colors.surface },
  marker: { position: "absolute", bottom: 4, height: 2, width: 12, borderRadius: 2 },
  pressed: { opacity: 0.65 },
  value: { ...theme.typography.bodySmallMedium, fontVariant: ["tabular-nums"] },
  compactValue: { fontSize: 11 },
  noRateValue: { textAlign: "center" },
  unit: { ...theme.typography.bodySmallMedium, color: theme.colors.textSecondary },
  grow: { flex: 1 },
  backdrop: { flex: 1, backgroundColor: "rgba(20,30,50,.35)", padding: 16, alignItems: "center", justifyContent: "center" },
  dialog: { width: "100%", maxWidth: 490, maxHeight: "92%", flexGrow: 0, borderRadius: theme.radii.lg, backgroundColor: theme.colors.surface },
  form: { padding: 20, gap: 16 },
  dates: { flexDirection: "row", flexWrap: "wrap", gap: 12 },
  date: { flexGrow: 1, flexBasis: 170 },
});
