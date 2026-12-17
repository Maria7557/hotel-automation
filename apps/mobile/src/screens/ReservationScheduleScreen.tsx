import { RoomTitle } from "../components/RoomTitle";
import { useState } from "react";
import { StyleSheet, Text, useWindowDimensions, View, type PressableStateCallbackType } from "react-native";
import { BedDouble, LogIn, LogOut, Settings } from "lucide-react-native";
import { theme } from "@hotel/design";
import type { ScheduledStay } from "@hotel/contracts";
import { apiClient } from "../api/client";
import { CalendarIconButton } from "../calendar/CalendarMenu";
import { isWeeklyView } from "../calendar/period";
import { scheduledRoomName, scheduleForDay, searchScheduledStays, type StayType } from "../calendar/schedule";
import { formatSchedulePricing } from "../calendar/stay-pricing";
import { StayTypeFilter } from "../calendar/StayTypeFilter";
import { CalendarGrid, CalendarMonthGrids, calendarRowGaps, calendarTable, desktopCalendarCellSize, useDesktopCalendar } from "../components/CalendarGrid";
import { displayDate } from "../calendar/date-label";
import { StaffCalendar, type CalendarDaysProps, type CalendarProps } from "../components/StaffCalendar";
import { DetailLink } from "../components/DetailLink";
import { StaySummary } from "../components/StaySummary";
import { Button, EmptyState, Field, uiStyles } from "../components/ui";
import { t } from "../i18n";
import { formatStaySummary } from "../requests/presentation";

type StayNavigation = { onOpenStay: (id: string) => void };

export function ReservationScheduleScreen({ onOpenStay, ...props }: CalendarProps & StayNavigation) {
  const [types, setTypes] = useState<StayType[]>([]);
  const [query, setQuery] = useState("");
  const [settingsOpen, setSettingsOpen] = useState(false);
  return <StaffCalendar {...props} mode="schedule" load={apiClient.getReservationSchedule}
    filters={() => <>
      <StayTypeFilter value={types} onChange={setTypes} />
      <CalendarIconButton icon={Settings} placement="Schedule.settings" label={t("Settings")}
        expanded={settingsOpen} active={!!query.trim()} onPress={() => setSettingsOpen((open) => !open)} />
    </>}
    belowToolbar={() => settingsOpen && <>
      <View style={styles.search}>
        <Field label={t("Search schedule")} value={query} onChangeText={setQuery} autoCorrect={false} autoCapitalize="none"
          returnKeyType="search" placeholder={t("Guest name, room number, category or reservation number")}
          helper={t("Room numbers match the booked category. Search covers the dates in the current view.")} />
      </View>
      {(query || types.length > 0) ? <Button signalPlacement="Schedule.resetFilters" variant="tertiary" size="compact"
        onPress={() => { setQuery(""); setTypes([]); }}>{t("Reset filters")}</Button> : null}
    </>}>
    {({ stays, roomCapacity }, calendar) => <Agenda stays={searchScheduledStays(stays, query)} roomCapacity={roomCapacity} searching={!!query.trim()}
      calendar={calendar} types={types} onOpenStay={onOpenStay} />}
  </StaffCalendar>;
}

const sections = [
  { title: "Arrivals", icon: LogIn },
  { title: "Stay over", icon: BedDouble },
  { title: "Departures", icon: LogOut },
] as const;

function Agenda({ calendar, stays, roomCapacity, searching, types, onOpenStay }: StayNavigation & {
  calendar: CalendarDaysProps; stays: ScheduledStay[]; roomCapacity: number; searching: boolean; types: StayType[];
}) {
  const { width } = useWindowDimensions();
  const desktop = useDesktopCalendar();
  const stacked = width < 960;
  const { day, dates, view } = calendar;
  // Leave room for the side insets and scrollbar when all fourteen dates are visible.
  const weeklyCellSize = Math.min(desktopCalendarCellSize,
    Math.floor((width - 2 * theme.spacing[2] - 20 - calendarRowGaps(calendar)) / dates.length));
  const days = dates.map((date) => scheduleForDay(stays, date, types));
  const { groups, count } = days[dates.indexOf(day)]!;
  function summary(date: string, index: number) {
    const count = days[index]!.count;
    const backgroundColor = count === 0 ? "#ECEDEF"
      : count <= roomCapacity / 2 ? theme.colors.successTint : theme.colors.warningTint;
    return { count, backgroundColor, label: t("{{v0}} · Reservations: {{v1}}", { v0: displayDate(date), v1: count }) };
  }
  return <>
    {isWeeklyView(view) ? <View style={styles.calendarInset}>
      <CalendarGrid calendar={calendar} compactColumns={view === "twoWeeks" && width < 700}
        cellSize={desktop ? weeklyCellSize : undefined} summary={summary} />
    </View> : view === "month" ? <ScheduleMonth calendar={calendar} summary={summary} />
      : view === "fourMonths" && <CalendarMonthGrids calendar={calendar} summary={summary} />}
    {view !== "day" && <Text accessibilityRole="header" style={[uiStyles.h3, styles.dateHeading]}>
      {displayDate(day, { weekday: "long", day: "numeric", month: "long", year: "numeric" })}
    </Text>}
    {!count ? <EmptyState title={t("No scheduled stays")}
      description={searching ? t("No stays match your search on this date.")
        : types.length ? t("No stays match the selected types on this date.") : t("There are no arrivals, stays or departures on this date.")} /> : null}
    {sections.map(({ title, icon: Icon }) => {
      const items = groups[title];
      if (!items.length) return null;
      return <View key={title} style={styles.section}>
        <View style={styles.groupTitle}>
          <Icon size={17} color={theme.colors.action} />
          <Text style={styles.label}>{t(title)}</Text>
          <Text style={styles.badge}>{items.length}</Text>
        </View>
        {items.map((stay) => <ScheduleEntry key={stay.id} stay={stay} arrival={title === "Arrivals"} stacked={stacked}
          narrow={width < 560} onOpenStay={onOpenStay} />)}
      </View>;
    })}
  </>;
}

function ScheduleMonth({ calendar, summary }: {
  calendar: CalendarDaysProps;
  summary: (date: string, index: number) => { count: number; backgroundColor: string; label: string };
}) {
  const { width } = useWindowDimensions();
  const [measuredWidth, setMeasuredWidth] = useState<number>();
  const availableWidth = (measuredWidth ?? width) - 2 * theme.spacing[2];
  const { dates } = calendar;
  const minimumCellSize = 34;
  const gap = calendarTable.compactColumns.gap;
  const columns = Math.max(1, Math.floor((availableWidth + gap) / (minimumCellSize + gap)));
  const rowCount = Math.ceil(dates.length / columns);
  const daysPerRow = Math.ceil(dates.length / rowCount);
  const cellSize = Math.min(desktopCalendarCellSize, Math.floor((availableWidth - (daysPerRow - 1) * gap) / daysPerRow));
  return <View style={[styles.calendarInset, styles.monthRows]}
    onLayout={({ nativeEvent }) => { if (nativeEvent.layout.width > 0) setMeasuredWidth(nativeEvent.layout.width); }}>
    {Array.from({ length: rowCount }, (_, row) => {
      const offset = row * daysPerRow;
      const rowDates = dates.slice(offset, offset + daysPerRow);
      if (!rowDates.length) return null;
      return <CalendarGrid key={rowDates[0]} calendar={{ ...calendar, dates: rowDates }}
        compactColumns cellSize={cellSize} summary={(date, index) => summary(date, offset + index)} />;
    })}
  </View>;
}

function ScheduleEntry({ stay, arrival, stacked, narrow, onOpenStay }: StayNavigation & {
  stay: ScheduledStay; arrival: boolean; stacked: boolean; narrow: boolean;
}) {
  const { id, guestName, reservationNumber, checkIn, checkOut, pricing, guestCounts } = stay;
  const guestTotal = guestCounts ? guestCounts.adults + guestCounts.children : undefined;
  const party = guestCounts
    ? `${t("{{count}} adult", { count: guestCounts.adults })}, ${t("{{count}} child", { count: guestCounts.children })}`
    : null;
  const room = scheduledRoomName(stay) || t("Room unspecified");
  const staySummary = formatStaySummary(checkIn, checkOut);
  const nightsLabel = staySummary.nights === null ? null : `${staySummary.nights} ${staySummary.nightUnit}`;
  const price = arrival && pricing ? formatSchedulePricing(pricing) : null;
  const { amounts = [], details = [] } = price ?? {};
  const unavailable = arrival && !price ? t("Price unavailable") : null;
  const label = [guestName + " #" + reservationNumber, room, staySummary.dates, nightsLabel, party, unavailable,
    ...amounts.map((row) => row.label + " " + row.amount), ...details].filter(Boolean).join(" · ");
  return <DetailLink kind="scheduleItem" id={id} onOpen={() => onOpenStay(id)} label={label}
    style={({ pressed, hovered }: PressableStateCallbackType & { hovered?: boolean }) =>
      [styles.entry, hovered && styles.hovered, pressed && styles.pressed]}>
    <View style={[styles.summary, !stacked && styles.horizontal]}>
      <View style={[styles.info, !stacked && styles.infoWide, !narrow && styles.horizontal]}>
        <View style={!narrow && styles.field}>
          {!narrow && <Text style={uiStyles.caption}>{t("Guest")}</Text>}
          <View style={[styles.guest, !narrow && styles.guestValue]}>
            <Text style={styles.name}>{guestName}</Text>
            <Text style={styles.reference}>#{reservationNumber}</Text>
          </View>
        </View>
        <View style={!narrow && styles.field}>
          {!narrow && <Text style={uiStyles.caption}>{t("Room")}</Text>}
          <View style={!narrow && styles.fieldValue}>
            <RoomTitle roomId={stay.roomId} matchName={Boolean(stay.roomName)} name={room} style={styles.detail} />
          </View>
        </View>
        <View style={!narrow && styles.field}>
          {!narrow && <Text style={uiStyles.caption}>{t("Stay dates")}</Text>}
          <StaySummary {...staySummary} people={guestTotal} />
        </View>
      </View>
      {(price || unavailable || !stacked) && <View style={[styles.horizontal, !stacked && styles.totalsWide]}>
        {amounts.map((row) => <View key={row.label} style={styles.field}>
          <Text style={uiStyles.caption}>{row.label}</Text>
          <View style={!narrow && styles.fieldValue}>
            <Text style={[styles.value, row.due && styles.due]}>{row.amount}</Text>
          </View>
        </View>)}
        {unavailable && <Text style={uiStyles.caption}>{unavailable}</Text>}
      </View>}
    </View>
    {!!details.length && <View style={styles.breakdown}>
      {details.map((line, index) => <Text key={index} style={styles.note}>{line}</Text>)}
    </View>}
  </DetailLink>;
}

const columnGap = 16;

const styles = StyleSheet.create({
  search: { flexGrow: 1, flexBasis: 340, minWidth: 0, maxWidth: "100%" },
  pressed: { opacity: 0.7 },
  calendarInset: { paddingHorizontal: theme.spacing[2] },
  monthRows: { gap: theme.spacing[2] },
  dateHeading: { paddingHorizontal: theme.spacing[3], fontSize: 18 },
  section: { paddingHorizontal: theme.spacing[3], gap: 8 },
  groupTitle: { flexDirection: "row", alignItems: "center", gap: 7 },
  label: { ...theme.typography.bodyMedium, color: theme.colors.text },
  badge: { ...theme.typography.captionMedium, color: theme.colors.onAction, backgroundColor: theme.colors.actionTint,
    paddingHorizontal: 7, paddingVertical: 2, borderRadius: theme.radii.pill },
  entry: { ...uiStyles.card, padding: 0, borderRadius: theme.radii.md, overflow: "hidden" },
  hovered: { borderColor: theme.colors.actionAccent },
  summary: { padding: 14, gap: 14 },
  horizontal: { flexDirection: "row", columnGap },
  info: { gap: 8 },
  // Include interior gaps in each group's basis so its fields get the same width.
  infoWide: { flexGrow: 3, flexBasis: 2 * columnGap, minWidth: 0 },
  totalsWide: { flexGrow: 2, flexBasis: columnGap, minWidth: 0 },
  field: { flexGrow: 1, flexBasis: 0, minWidth: 0, gap: 3 },
  fieldValue: { minHeight: theme.controls.actionSize, justifyContent: "center" },
  guestValue: { minHeight: theme.controls.actionSize },
  guest: { flexDirection: "row", alignItems: "center", gap: 6 },
  name: { ...theme.typography.button, color: theme.colors.text, flexShrink: 1 },
  reference: { ...theme.typography.captionMedium, color: theme.colors.textMuted },
  detail: { ...theme.typography.bodySmall, color: theme.colors.text },
  value: { ...theme.typography.bodySmallMedium, color: theme.colors.text, fontVariant: ["tabular-nums"] },
  due: { fontFamily: theme.typography.button.fontFamily, color: theme.colors.actionPressed },
  breakdown: { flexDirection: "row", flexWrap: "wrap", columnGap: 24, rowGap: 5, paddingVertical: 9, paddingHorizontal: 14,
    borderTopWidth: 1, borderTopColor: theme.colors.border, backgroundColor: "rgba(35, 57, 82, 0.025)" },
  note: { ...theme.typography.caption, color: theme.colors.textSecondary, maxWidth: "100%" },
});
