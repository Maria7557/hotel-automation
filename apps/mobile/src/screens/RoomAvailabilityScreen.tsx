import { roomTitleFeaturesByRoom } from "@hotel/templates";
import { RoomTitle } from "../components/RoomTitle";
import { staffRoomName } from "../i18n/room-name";
import { useRef, useState, type ComponentRef, type ReactNode } from "react";
import { Animated, KeyboardAvoidingView, Modal, Platform, ScrollView, StyleSheet, Text, useWindowDimensions, View, type ViewStyle } from "react-native";
import { Ban, DollarSign, Minus, PanelLeftClose, PanelLeftOpen, Pen, Settings, X } from "lucide-react-native";
import { availabilityUpdateSchema, isoDateSchema, mealPlanSchema, type AvailabilityRoom, type CalendarQuery, type MealPlan } from "@hotel/contracts";
import { theme } from "@hotel/design";
import { calendarRatesByDate, type CalendarBoardPrice } from "@hotel/domain";
import { roomAmenityLabel } from "@hotel/i18n";
import { apiClient, scopedApiClient } from "../api/client";
import { FilterDateField } from "../clients/FilterDateField";
import { actionStyles } from "../components/actionStyles";
import { AvailabilityGuests, AvailabilitySettings } from "../calendar/AvailabilitySettings";
import { availabilityFeatures, defaultAvailabilityFilters, filterAvailability, summarizeAvailability } from "../calendar/availability";
import { CalendarIconButton } from "../calendar/CalendarMenu";
import { shiftDate } from "../calendar/period";
import { BoardFilter } from "../components/BoardBadge";
import { CalendarBoardRateOverlay, calendarBoardRateLabels } from "../components/CalendarBoardRates";
import { calendarCellSquare, calendarRowGaps, calendarTable, CalendarGrid, CalendarMonthGrids, CalendarWeekCells, desktopCalendarCellSize, useDesktopCalendar } from "../components/CalendarGrid";
import { RoomLink, useRoomNavigation } from "../components/RoomLink";
import { RoomSummary, roomSummaryText } from "../components/RoomSummary";
import { selectStyles } from "../components/selectStyles";
import { displayDate } from "../calendar/date-label";
import { StaffCalendar, type CalendarDaysProps, type CalendarProps } from "../components/StaffCalendar";
import { Button, EmptyState, Field, InlineState, uiStyles } from "../components/ui";
import { getLanguage, t } from "../i18n";
import { Pressable } from "../monitoring/Pressable";
import { monitoredAction } from "../monitoring/actions";
import { href, type AvailabilitySearch } from "../navigation/routes";

type Night = AvailabilityRoom["nights"][number];
type Edit = { room: AvailabilityRoom; night: Night; unit?: AvailabilityRoom["units"][number] };

const desktopRoomNameWidth = 220;
const tableRoomNameWidth = 330;
const editButtonWidth = 28;

async function loadRoomAvailability(range: CalendarQuery, demo: boolean) {
  const [availability, capacityRule] = await Promise.all([
    apiClient.getRoomAvailability(range, demo),
    apiClient.getOfferSettings({ demo }).then(({ automaticRules }) => automaticRules.roomCapacity).catch(() => null),
  ]);
  return { ...availability, capacityRule };
}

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

function dayAvailability(rooms: AvailabilityRoom[], date: string, index: number, capacity?: number) {
  const { count, noRate } = summarizeAvailability(rooms, index);
  if (noRate) {
    return { count, countText: "-", label: [displayDate(date), t("No rate")].join(" · "), ...availabilityColors.noRate };
  }
  return {
    count,
    label: t("{{v0}} · Available: {{v1}}", { v0: displayDate(date), v1: count }),
    showZero: true,
    ...(count === 0 || capacity !== undefined ? availabilityAppearance(count, capacity ?? 0) : {}),
  };
}

function AvailabilityMonths({ calendar, rooms }: { calendar: CalendarDaysProps; rooms: AvailabilityRoom[] }) {
  const capacity = rooms.reduce((sum, room) => sum + room.roomCount, 0);
  return <CalendarMonthGrids calendar={calendar} summary={(date, index) => dayAvailability(rooms, date, index, capacity)} />;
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
  if (!editButton) return <View accessible accessibilityLabel={label}
    style={[styles.cell, styles.weekCell, color, square]}>{status}</View>;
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

function scrollRoomLabel(layout: { pinnedColumns: boolean }, label: ReactNode) {
  return Platform.OS === "web" ? <View style={[styles.scrollRoomLabel, layout.pinnedColumns && styles.pinnedRoomLabel]}>{label}</View> : label;
}

export function RoomAvailabilityScreen({ search, ...props }: CalendarProps & { search?: AvailabilitySearch | undefined }) {
  const { width, height } = useWindowDimensions();
  const desktop = useDesktopCalendar();
  const compact = width < 700;
  const shortDesktop = Platform.OS === "web" && width >= 1024 && height < 720;
  const [collapsed, setCollapsed] = useState(false);
  const [showRates, setShowRates] = useState(!!search);
  const [viewportWidth, setViewportWidth] = useState(width);
  const [tableScrollX] = useState(() => new Animated.Value(0));
  const tableScroll = useRef<ComponentRef<typeof ScrollView>>(null);
  const positionedTable = useRef<ComponentRef<typeof ScrollView>>(null);
  const CollapseIcon = collapsed ? PanelLeftOpen : PanelLeftClose;
  const tableLayout = (dates: string[]) => {
    const gap = calendarTable.columns.gap;
    const rowControls = editButtonWidth + 2 * (theme.spacing[2] + gap);
    const nameWidth = collapsed ? desktopCalendarCellSize : tableRoomNameWidth;
    const web = Platform.OS === "web";
    // Let the room and edit columns scroll when pinning them would cover the dates.
    const pinnedColumns = web && viewportWidth >= nameWidth + desktopCalendarCellSize + rowControls + 20;
    return {
      nameWidth, pinnedColumns,
      nameColumn: { width: nameWidth, flexShrink: 0 },
      row: [styles.tableRow, web && styles.pinnedColumnRow],
      datesStyle: [styles.tableDates, web && styles.pinnedDates],
      tableWidth: rowControls + nameWidth + calendarRowGaps(dates) + dates.length * desktopCalendarCellSize,
    };
  };
  const { roomOpen } = useRoomNavigation();
  const [filters, setFilters] = useState(() => search
    ? { ...defaultAvailabilityFilters, ...search.occupancy, category: search.category, nights: search.nights ?? defaultAvailabilityFilters.nights }
    : defaultAvailabilityFilters);
  const [settingsOpen, setSettingsOpen] = useState(!!search);
  const [boards, setBoards] = useState<MealPlan[]>(() => search?.mealPlan ? [search.mealPlan] : []);
  const shownBoards = mealPlanSchema.options.filter((board) => boards.length === 0 || boards.includes(board));
  const occupancy = { adults: filters.adults, childAges: filters.childAges };
  const rateColumns = (rooms: AvailabilityRoom[], calendar: CalendarDaysProps) => {
    const rates = new Map<string, Map<string, CalendarBoardPrice[]>>();
    for (const room of showRates ? rooms : []) {
      const dates = room.nights.filter(({ date, hasRate }) =>
        hasRate !== false && (calendar.view !== "fourMonths" || date === calendar.day)).map(({ date }) => date);
      rates.set(room.roomId, calendarRatesByDate(dates, room.ratePeriods ?? [], shownBoards, occupancy, room.rateDiscounts));
    }
    return rates;
  };
  function toggleBoard(board: MealPlan) {
    setBoards((current) => current.includes(board) ? current.filter((value) => value !== board) : [...current, board]);
  }
  const toggleSettings = () => setSettingsOpen((open) => !open);
  const stayFiltersChanged = filters.adults > 1 || filters.childAges.length > 0 || filters.nights !== defaultAvailabilityFilters.nights;
  const [expanded, setExpanded] = useState<string | null>(null);
  const [edit, setEdit] = useState<Edit | null>(null);
  const tableEditControl = (layout: ReturnType<typeof tableLayout>, control: ReactNode) => {
    if (Platform.OS === "web") return <View style={[styles.tableEdit, layout.pinnedColumns && styles.pinnedEdit]}>{control}</View>;
    // Counter the native horizontal scroll so each row keeps its own control visible.
    const scrollRange = Math.max(0, layout.tableWidth - viewportWidth);
    const translateX = tableScrollX.interpolate({
      inputRange: [0, Math.max(1, scrollRange)], outputRange: [-scrollRange, 0], extrapolate: "clamp",
    });
    return <Animated.View style={[styles.nativePinnedEdit, { transform: [{ translateX }] }]}>{control}</Animated.View>;
  };
  const tableHeader = (rooms: AvailabilityRoom[], calendar: CalendarDaysProps, layout: ReturnType<typeof tableLayout>) => {
    return <View style={[styles.tableHeader, layout.row]}>
      {scrollRoomLabel(layout, <Pressable signalPlacement="RoomAvailability.names" accessibilityRole="button"
        accessibilityLabel={t(collapsed ? "Expand room names" : "Collapse room names")}
        accessibilityState={{ expanded: !collapsed }} onPress={() => setCollapsed(!collapsed)}
        style={({ pressed }) => [layout.nameColumn, styles.nameHeading, collapsed && styles.collapsedHeading, pressed && styles.pressed]}>
        {!collapsed && <Text numberOfLines={1} style={styles.nameLabel}>{t("Room")}</Text>}
        <CollapseIcon pointerEvents="none" size={17} color={theme.colors.actionPressed} />
      </Pressable>)}
      <View style={layout.datesStyle}>
        <View style={styles.dateHeader}>
          <CalendarGrid calendar={calendar} cellSize={desktopCalendarCellSize}
            summary={(date, index) => dayAvailability(rooms, date, index)} />
        </View>
        {tableEditControl(layout, <View style={styles.editSpacer} />)}
      </View>
    </View>;
  };
  return <StaffCalendar {...props} mode="availability" initialDate={search?.date} stayNights={filters.nights} active={!roomOpen} load={loadRoomAvailability}
    filters={(_, data) => {
      const rooms = data?.rooms ?? [];
      return <>
        <CalendarIconButton icon={Settings} placement="RoomAvailability.settings" label={t("Settings")}
          expanded={settingsOpen} onPress={toggleSettings}
          active={!filters.applyOfferRules || stayFiltersChanged || rooms.some((room) => room.roomId === filters.category)
            || availabilityFeatures(rooms).some((feature) => filters.features.includes(feature))} />
        <CalendarIconButton icon={DollarSign} placement="RoomAvailability.rates" label={t("Show rates")}
          selected={showRates} onPress={() => setShowRates((shown) => !shown)} />
      </>;
    }}
    belowToolbar={(data) => (showRates || settingsOpen) && <>
      {showRates && <>
        <View style={styles.boards}>
          <Text style={selectStyles.label}>{t("Board basis")}</Text>
          <BoardFilter compact selected={boards} onToggle={toggleBoard} />
        </View>
        <AvailabilityGuests value={filters} onChange={setFilters} showAges />
      </>}
      {settingsOpen && <AvailabilitySettings rooms={data?.rooms ?? []} value={filters} onChange={setFilters}
        showGuests={!showRates} canReset={!filters.applyOfferRules || stayFiltersChanged || filters.features.length > 0 || !!filters.category} />}
    </>}>
    {({ rooms: data, capacityRule }, calendar, refresh) => {
      if (!data.length) return <EmptyState title={t("No active rooms")} description={t("Add active rooms in Rooms & rates.")} />;
      if (filters.applyOfferRules && !capacityRule) return <View style={styles.ruleError}>
        <InlineState tone="danger">{t("Could not load offer rules.")}</InlineState>
        <Button signalPlacement="RoomAvailability.retryOfferRules" variant="secondary" onPress={refresh}>{t("Try again")}</Button>
      </View>;
      const rooms = filterAvailability(data, filters, capacityRule
        ? { rule: capacityRule, requestDate: calendar.today, checkIn: calendar.day } : undefined);
      const excludedByRules = !rooms.length && filters.applyOfferRules && filterAvailability(data, filters).length > 0;
      const noMatch = !rooms.length && <EmptyState title={t("No matching rooms")} description={t(excludedByRules
          ? "No rooms meet the offer rules for this guest count and arrival date. You can turn off offer rules in the filters."
          : "Try another room category, fewer guests or fewer required features.")} />;
      const monthly = calendar.view === "fourMonths";
      const ratesByRoom = rateColumns(rooms, calendar);
      const layout = tableLayout(calendar.dates);
      const cellSize = !monthly || desktop ? desktopCalendarCellSize : undefined;
      const cellDimensions = cellSize === undefined ? undefined : calendarCellSquare(cellSize);
      const rowDates = monthly ? [calendar.day] : calendar.dates;
      const collapsedRooms = !monthly && collapsed;
      // Allow two lines when each room has space for its title, summary and gutter.
      const nameLines = collapsedRooms || height >= 200 + rooms.length * 54 ? 2 : 1;
      const selected = calendar.dates.indexOf(calendar.day);
      const tableKey = calendar.view + calendar.dates[0];
      const positionOpeningDate = () => {
        const scroll = tableScroll.current;
        if (!scroll || selected < 0 || positionedTable.current === scroll) return;
        positionedTable.current = scroll;
        if (Platform.OS !== "web") tableScrollX.setValue(0);
        const throughSelected = calendar.dates.slice(0, selected + 1);
        const cellOffset = selected * desktopCalendarCellSize + calendarRowGaps(throughSelected);
        const dayStart = theme.spacing[2] + layout.nameWidth + calendarTable.columns.gap + cellOffset;
        const editWidth = layout.pinnedColumns || Platform.OS !== "web" ? editButtonWidth + theme.spacing[2] + calendarTable.columns.gap : 0;
        if (search?.date !== calendar.day && dayStart + desktopCalendarCellSize <= viewportWidth - editWidth) return;
        scroll.scrollTo({ x: layout.pinnedColumns ? cellOffset : dayStart - theme.spacing[2], animated: false });
      };
      const featuresByRoom = roomTitleFeaturesByRoom(data.map(({ roomId, amenities }) => ({ id: roomId, amenities })));
      const rows = rooms.map((room, index) => {
        const roomLabel = staffRoomName(room);
        const features = featuresByRoom.get(room.roomId) ?? [];
        const hint = [roomLabel, ...features.map((value) => roomAmenityLabel(value, getLanguage())), roomSummaryText(room)].join("\n");
        const selectedNight = room.nights[selected]!;
        const nights = monthly ? [selectedNight] : room.nights;
        const pricesByDate = ratesByRoom.get(room.roomId);
        const open = !collapsedRooms && room.roomId === expanded;
        const numbers = monthly && room.units.length > 0 && <View style={[styles.numbers, !desktop && !compact && styles.grow,
          desktop && styles.desktopNumbers]}>
          {room.units.map((unit) => <RoomNumber key={unit.id} unit={unit} night={selectedNight}
            cellSize={cellSize}
            editButton={<EditAvailabilityButton edit={{ room, night: selectedNight, unit }} onEdit={setEdit} />} />)}
        </View>;
        const counts = <View style={monthly ? [styles.single, desktop && styles.desktopSingle] : styles.dateCells}>
          <CalendarWeekCells dates={rowDates}>{nights.map((night, nightIndex) => {
            const noRate = night.hasRate === false;
            const appearance = noRate ? availabilityColors.noRate : availabilityAppearance(night.available, room.roomCount);
            const rates = pricesByDate?.get(night.date);
            const weekday = new Date(night.date + "T00:00:00Z").getUTCDay();
            const spreadRates = rates?.some(({ weekly, cents }) => weekly && cents !== undefined) &&
              weekday > 0 && weekday < 6 && nightIndex > 0 && nightIndex < nights.length - 1 &&
              nights.slice(Math.max(0, nightIndex - 2), nightIndex + 3)
                .every(({ date }) => date === night.date || pricesByDate?.get(date)?.length === 0);
            const value = showRates ? "—" : noRate ? "-" : night.available;
            const label = noRate ? [roomLabel, displayDate(night.date), t("No rate")].join(" · ")
              : t("{{v0}} · {{v1}} · Available: {{v2}}", { v0: roomLabel, v1: displayDate(night.date), v2: night.available });
            return <View key={night.date} accessible
              accessibilityLabel={rates ? [label, ...calendarBoardRateLabels(rates)].join(" · ") : label}
              style={[styles.cell, monthly ? styles.grow : styles.weekCell,
                shortDesktop && !monthly && styles.shortControl, cellDimensions, spreadRates && styles.spreadRateCell,
                { backgroundColor: appearance.backgroundColor }]}>
              {rates ? <CalendarBoardRateOverlay prices={rates}
                columns={spreadRates ? { width: desktopCalendarCellSize, gap: calendarTable.columns.gap } : undefined} /> : <Text numberOfLines={1}
                style={[styles.value, { color: appearance.textColor }]}>{value}</Text>}
              {night.limit !== null ? <View style={[styles.marker, { backgroundColor: appearance.textColor }]} /> : null}
            </View>;
          })}</CalendarWeekCells>
        </View>;
        const editButton = <EditAvailabilityButton edit={{ room, night: selectedNight }} onEdit={setEdit} />;
        const name = <View style={[styles.name, monthly ? desktop ? styles.desktopMonthName : styles.grow
          : [styles.roomLabel, styles.roomCard, layout.nameColumn, collapsedRooms && styles.collapsedCard]]}>
          <View style={styles.roomInfo}>
            <RoomLink plain roomId={room.roomId} name={roomLabel} features={features} iconsOnly={collapsedRooms} maxGuests={room.maxGuests}
              lines={monthly ? undefined : nameLines} hint={monthly ? undefined : hint}
              style={[styles.roomName, !monthly && styles.shortName, collapsedRooms && styles.collapsedName]}>
              {!collapsedRooms && <RoomSummary room={room} compact singleLine={!monthly} />}
            </RoomLink>
          </View>
          {!monthly && !collapsedRooms && room.units.length > 0 && <Pressable signalPlacement="RoomAvailability.numbers" accessibilityRole="button"
            accessibilityLabel={t("Room numbers for {{v0}}", { v0: roomLabel })} accessibilityState={{ expanded: open }}
            style={({ pressed }) => [styles.toggle, shortDesktop && styles.shortControl, (pressed || open) && styles.toggleActive]}
            onPress={() => setExpanded(open ? null : room.roomId)}>
            <Text style={styles.toggleText}>#</Text>
          </Pressable>}
        </View>;
        return <View key={room.roomId} style={[monthly && styles.category, monthly && index > 0 && styles.divider]}>
          <View style={monthly ? styles.row : layout.row}>
            {monthly ? name : scrollRoomLabel(layout, name)}
            {!desktop && !compact && numbers}
            {monthly && desktop ? <View style={styles.desktopMonthValues}>{numbers}{counts}{editButton}</View>
              : monthly ? <>{counts}{editButton}</> : <View style={layout.datesStyle}>{counts}{tableEditControl(layout, editButton)}</View>}
          </View>
          {compact && numbers}
          {!monthly && open && <>
            {room.units.map((unit) => <View key={unit.id} style={[layout.row, styles.unitRow]}>
              {scrollRoomLabel(layout, <Text numberOfLines={1}
                style={[styles.unit, styles.roomLabel, layout.nameColumn, styles.unitLabel]}>#{unit.number}</Text>)}
              <View style={layout.datesStyle}>
                <View style={styles.dateCells}>
                  <CalendarWeekCells dates={rowDates}>
                    {nights.map((night) => <RoomNumber key={night.date} unit={unit} night={night} cellSize={cellSize} />)}
                  </CalendarWeekCells>
                </View>
                {tableEditControl(layout, <EditAvailabilityButton edit={{ room, night: selectedNight, unit }} onEdit={setEdit} />)}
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
          {!!rooms.length && <View style={styles.monthTable}>{rows}</View>}
        </> : Platform.OS === "web"
          ? <ScrollView key={tableKey} ref={tableScroll} keyboardShouldPersistTaps="handled" stickyHeaderIndices={[0]}
            style={[styles.table, styles.webTableScroll]} contentContainerStyle={{ width: layout.tableWidth }}
            onContentSizeChange={positionOpeningDate}
            onLayout={({ nativeEvent }) => setViewportWidth(nativeEvent.layout.width)}>
            {tableHeader(rooms, calendar, layout)}
            <View style={[styles.roomList, shortDesktop && styles.shortList]}>{rows}</View>
          </ScrollView>
          : <Animated.ScrollView key={tableKey} ref={tableScroll} horizontal nestedScrollEnabled keyboardShouldPersistTaps="handled" style={styles.table}
            bounces={false} overScrollMode="never" scrollEventThrottle={16}
            onContentSizeChange={positionOpeningDate}
            onLayout={({ nativeEvent }) => setViewportWidth(nativeEvent.layout.width)}
            onScroll={Animated.event([{ nativeEvent: { contentOffset: { x: tableScrollX } } }], { useNativeDriver: true })}>
            <View style={{ width: layout.tableWidth }}>
              {tableHeader(rooms, calendar, layout)}
              {roomList}
            </View>
          </Animated.ScrollView>}
        {noMatch}
        {edit ? <AvailabilityEditor {...edit} today={calendar.today} demo={props.demo} onClose={() => setEdit(null)}
          onSaved={() => { setEdit(null); refresh(); }} /> : null}
      </>;
    }}
  </StaffCalendar>;
}

function AvailabilityEditor({ room, night, unit, demo, today, onClose, onSaved }: Edit & {
  demo: boolean; today: string; onClose: () => void; onSaved: () => void;
}) {
  const { openRoom } = useRoomNavigation();
  const [start, setStart] = useState(night.date);
  const [last, setLast] = useState(night.date);
  const [count, setCount] = useState(String(Math.min(night.limit ?? room.roomCount, room.roomCount)));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const blocked = !!unit && night.blockedUnitIds.includes(unit.id);
  const needsRates = room.nights.some(({ date, hasRate }) => start <= date && date <= last && hasRate === false);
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
          v0: displayDate(night.date), v1: night.reserved, v2: night.hasRate === false ? "-" : night.available,
        })}</Text>
        <View style={styles.dates}>
          <View style={styles.date}><FilterDateField label={t("First night")} value={start} today={today} disabled={saving}
            onChange={(value) => { setStart(value); if (value > last) setLast(value); setError(null); }} /></View>
          <View style={styles.date}><FilterDateField label={t("Last night")} value={last} today={today} initialDate={start} disabled={saving}
            onChange={(value) => { setLast(value); setError(null); }} /></View>
        </View>
        {needsRates && <>
          <InlineState tone="warning">{t("Set rates for this room to offer it on these dates.")}</InlineState>
          <Button signalPlacement="RoomAvailability.setRates" variant="secondary" disabled={saving}
            href={href({ kind: "room", id: room.roomId })} onPress={() => { onClose(); openRoom(room.roomId); }}>
            {t("Set rates")}
          </Button>
        </>}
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
  ruleError: { alignItems: "flex-start", gap: theme.spacing[2], paddingHorizontal: theme.spacing[3] },
  table: { flex: 1, minHeight: 0 },
  roomList: { flexGrow: 1, flexShrink: 1, gap: theme.spacing[1] },
  shortList: { gap: 3 },
  shortControl: { minHeight: 36 },
  shortName: { lineHeight: 16, fontSize: 13 },
  row: { flexDirection: "row", alignItems: "center", gap: 10 },
  tableRow: { ...calendarTable.columns, alignItems: "stretch", paddingHorizontal: theme.spacing[2] },
  // The web grid shares one scroll container across the date header and sticky columns.
  webTableScroll: { overflowX: "auto" } as ViewStyle & { overflowX: "auto" },
  pinnedColumnRow: { paddingHorizontal: 0, gap: 0 },
  pinnedDates: { gap: 0 },
  scrollRoomLabel: { flexShrink: 0,
    flexDirection: "row", alignItems: "stretch", paddingLeft: theme.spacing[2], paddingRight: calendarTable.columns.gap,
    backgroundColor: theme.colors.background },
  pinnedRoomLabel: { position: "sticky" as ViewStyle["position"], left: 0, zIndex: 1 },
  tableEdit: { flexShrink: 0,
    justifyContent: "center", paddingLeft: calendarTable.columns.gap, paddingRight: theme.spacing[2],
    backgroundColor: theme.colors.background },
  pinnedEdit: { position: "sticky" as ViewStyle["position"], right: 0, zIndex: 1 },
  nativePinnedEdit: { zIndex: 1, flexShrink: 0, justifyContent: "center", backgroundColor: theme.colors.background },
  roomLabel: { paddingHorizontal: theme.spacing[2] },
  unitRow: { marginTop: theme.spacing[1] },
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
  tableDates: { ...calendarTable.columns, flexShrink: 0 },
  dateHeader: { flexShrink: 0 },
  dateCells: { ...calendarTable.columns, flexShrink: 0, zIndex: 0 },
  editSpacer: { width: editButtonWidth },
  editButton: { width: editButtonWidth, height: 32, alignSelf: "center", alignItems: "center", justifyContent: "center" },
  cell: { minHeight: theme.controls.minTarget, alignItems: "center", justifyContent: "center", borderRadius: theme.radii.sm },
  spreadRateCell: { zIndex: 1 },
  boards: { gap: theme.spacing[1] },
  weekCell: { ...calendarTable.cell, borderWidth: 1, borderColor: "rgba(25, 45, 50, 0.045)" },
  monthTable: { ...uiStyles.card, paddingVertical: 0, paddingHorizontal: 10, marginHorizontal: theme.spacing[2] },
  numbers: { flexDirection: "row", flexWrap: "wrap", gap: 6 },
  desktopNumbers: { flexShrink: 1, minWidth: 0 },
  desktopMonthValues: { flex: 1, flexDirection: "row", alignItems: "center", justifyContent: "flex-end", gap: 10 },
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
  unit: { ...theme.typography.bodySmallMedium, color: theme.colors.textSecondary },
  grow: { flex: 1 },
  backdrop: { flex: 1, backgroundColor: "rgba(20,30,50,.35)", padding: 16, alignItems: "center", justifyContent: "center" },
  dialog: { width: "100%", maxWidth: 490, maxHeight: "92%", flexGrow: 0, borderRadius: theme.radii.lg, backgroundColor: theme.colors.surface },
  form: { padding: 20, gap: 16 },
  dates: { flexDirection: "row", flexWrap: "wrap", gap: 12 },
  date: { flexGrow: 1, flexBasis: 170 },
});
