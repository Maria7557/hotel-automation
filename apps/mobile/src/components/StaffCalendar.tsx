import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { ActivityIndicator, ScrollView, StyleSheet, Text, useWindowDimensions, View } from "react-native";
import { CalendarDays, ChevronLeft, ChevronRight } from "lucide-react-native";
import { theme } from "@hotel/design";
import type { CalendarQuery, CalendarRange } from "@hotel/contracts";
import { enumerateNights } from "@hotel/domain";
import { adjacentPeriod, availabilityPeriod, isWeeklyView, periodFor, rollingMonthPeriod, stayEnd, type CalendarView, type Period } from "../calendar/period";
import { CalendarMenu } from "../calendar/CalendarMenu";
import { useDropdown } from "./useDropdown";
import { DatePicker } from "./DatePicker";
import { hotelToday, periodLabel } from "../calendar/date-label";
import { locale, t } from "../i18n";
import { Pressable } from "../monitoring/Pressable";
import { actionStyles } from "./actionStyles";
import { Button, InlineState, uiStyles } from "./ui";

export type CalendarProps = { demo: boolean; timezone: string; reloadVersion?: number };
export type CalendarDaysProps = {
  view: CalendarView;
  dates: string[];
  today: string;
  day: string;
  stayEndExclusive?: string;
  selectDay: (day: string) => void;
};

const navigationLabels = {
  day: ["Previous day", "Next day"],
  week: ["Previous week", "Next week"],
  twoWeeks: ["Previous week", "Next week"],
  month: ["Previous month", "Next month"],
  fourMonths: ["Previous month", "Next month"],
} as const;

type StaffCalendarProps<T> = CalendarProps & {
  mode: "availability" | "schedule";
  initialDate?: string | undefined;
  stayNights?: number;
  active?: boolean;
  filters?: (view: CalendarView, data: T | undefined) => ReactNode;
  belowToolbar?: (data: T | undefined) => ReactNode;
  load: (range: CalendarQuery, demo: boolean) => Promise<T>;
  pinned?: (data: T, calendar: CalendarDaysProps) => ReactNode;
  children: (data: T, calendar: CalendarDaysProps, refresh: () => void) => ReactNode;
};

type CalendarRequest = { period: Period; range: CalendarRange; demo: boolean; reloadVersion: number | undefined };

export function StaffCalendar<T extends { nearestDay?: string | null }>({ timezone, demo, mode, initialDate, stayNights = 1, active = true, filters, belowToolbar, load, pinned, children, reloadVersion }: StaffCalendarProps<T>) {
  const { width, height } = useWindowDimensions();
  const availability = mode === "availability";
  const stacked = width < 640;
  const today = hotelToday(timezone);
  const [requestedPeriod, show] = useState(() => availability ? periodFor("month", initialDate ?? today) : rollingMonthPeriod(today));
  const findOpeningDay = useRef(availability && !initialDate);
  function navigate(nextPeriod: typeof requestedPeriod) {
    findOpeningDay.current = false;
    show(nextPeriod);
  }
  const [result, setResult] = useState<{ request: CalendarRequest; day: string; data: T }>();
  const [failure, setFailure] = useState<{ request: CalendarRequest; message: string }>();
  const loaded = result?.request.demo === demo ? result : undefined;
  const selectedDay = loaded?.request.period === requestedPeriod ? loaded.day : requestedPeriod.day;
  const period = { ...requestedPeriod, day: selectedDay };
  const { view, start, endExclusive, day } = period;
  const range = availability && stayNights > 1 ? availabilityPeriod(period, day, stayNights) : period;
  const { start: rangeStart, endExclusive: rangeEnd } = range;
  const request = useMemo(() => ({
    period: requestedPeriod, range: { start: rangeStart, endExclusive: rangeEnd }, demo, reloadVersion,
  }), [requestedPeriod, rangeStart, rangeEnd, demo, reloadVersion]);
  const error = failure?.request === request ? failure.message : undefined;
  const loading = active && loaded?.request !== request && error === undefined;
  const requestedDates = enumerateNights(start, endExclusive);
  const calendarLocale = locale();
  const headingFormat = useMemo(() => new Intl.DateTimeFormat(calendarLocale, {
    day: availability ? "numeric" : undefined, month: "long", year: "numeric", timeZone: "UTC",
  }), [availability, calendarLocale]);
  const headingLabel = availability ? headingFormat.format(new Date(day + "T00:00:00Z"))
    : periodLabel(view, start, requestedDates[requestedDates.length - 1]!, today, !!period.monthAnchor);
  const year = Number((availability ? day : start).slice(0, 4));
  const monthHeadings = useMemo(() => {
    return Array.from({ length: 12 }, (_, month) => headingFormat.format(Date.UTC(year, month, 28)));
  }, [headingFormat, year]);
  const headingStyle = [styles.heading, width < 360 && styles.smallHeading];
  // Keep the second row of actions accessible while the picker is open.
  const heading = useDropdown({ menuWidth: width >= 680 ? 660 : 336, offset: stacked ? theme.controls.actionSize + theme.spacing[2] : 0 });
  const previous = adjacentPeriod(period, -1);
  const next = adjacentPeriod(period, 1);

  useEffect(() => {
    if (!active) return;
    let current = true;
    const { start, endExclusive, day } = request.period;
    const near = findOpeningDay.current ? day : undefined;
    void load({ ...request.range, ...(near ? { near } : {}) }, request.demo)
      .then((data) => {
        if (!current) return;
        const openingDay = near && findOpeningDay.current ? data.nearestDay ?? day : day;
        findOpeningDay.current = false;
        if (openingDay < start || openingDay >= endExclusive) {
          show(periodFor(request.period.view, openingDay));
          return;
        }
        setResult((previous) => ({
          request, data,
          day: previous?.request.period === request.period && previous.request.demo === request.demo ? previous.day : openingDay,
        }));
        setFailure(undefined);
      })
      .catch((cause) => {
        if (current) setFailure({ request, message: cause instanceof Error ? cause.message : t("Could not load calendar.") });
      });
    return () => { current = false; };
  }, [active, request, load]);

  // Keep dates, view and results together until the requested range succeeds.
  const displayed = loaded?.request.period ?? requestedPeriod;
  const displayedRange = loaded?.request.range ?? request.range;
  const displayedDay = loaded?.day ?? day;
  const fit = availability && (isWeeklyView(displayed.view) || displayed.view === "month");
  const calendar: CalendarDaysProps = {
    view: displayed.view,
    dates: enumerateNights(displayedRange.start, displayedRange.endExclusive),
    day: displayedDay,
    ...(availability && stayNights > 1 ? { stayEndExclusive: stayEnd(displayedDay, stayNights) } : {}),
    today,
    selectDay: (date) => {
      if (date < displayed.start || date >= displayed.endExclusive) {
        navigate(periodFor(displayed.view, date));
        return;
      }
      setResult((previous) => previous && previous.request === loaded?.request ? { ...previous, day: date } : previous);
    },
  };
  const refresh = () => show(period);
  const header = loaded && pinned?.(loaded.data, calendar);
  const settings = belowToolbar?.(loaded?.data);
  const views: { value: CalendarView; label: string }[] = [
    { value: "week", label: t("Week") },
    { value: "twoWeeks", label: t("2 weeks") },
    { value: "month", label: t("Month") },
    { value: "fourMonths", label: t("4 months") },
  ];
  if (!availability) views.unshift({ value: "day", label: t("Day") });

  const controls = <View style={styles.controls}>
    <View style={[styles.toolbar, stacked && styles.stacked]}>
      <View style={styles.pager}>
        <Pressable signalPlacement="Calendar.previous" accessibilityRole="button"
          accessibilityLabel={t(navigationLabels[view][0])}
          disabled={!previous} onPress={() => previous && navigate(previous)} style={actionStyles.iconButton}>
          <ChevronLeft size={20} color={theme.colors.text} />
        </Pressable>
        <Pressable ref={heading.trigger} signalPlacement="Calendar.heading" accessibilityRole="button"
          accessibilityLabel={headingLabel} accessibilityHint={t("Select date")} accessibilityState={{ expanded: heading.open }}
          onPress={heading.toggle}
          style={({ pressed }) => [styles.dateButton, (pressed || heading.open) && styles.dateActive]}>
          <View aria-hidden importantForAccessibility="no-hide-descendants" style={styles.headingSizer}>
            {monthHeadings.map((label) => <Text key={label} style={headingStyle} numberOfLines={1}>{label}</Text>)}
          </View>
          <Text accessibilityRole="header" accessibilityLiveRegion="polite" style={headingStyle}>
            {headingLabel}
          </Text>
        </Pressable>
        <Pressable signalPlacement="Calendar.next" accessibilityRole="button"
          accessibilityLabel={t(navigationLabels[view][1])}
          disabled={!next} onPress={() => next && navigate(next)} style={actionStyles.iconButton}>
          <ChevronRight size={20} color={theme.colors.text} />
        </Pressable>
      </View>
      {heading.popup((dropdown, close) => <DatePicker dropdown={dropdown} showNextMonth
        label={t("Select date")} value={day} today={today}
        onSelect={(date) => { close(); navigate(period.monthAnchor ? rollingMonthPeriod(date) : periodFor(view, date)); }} onClose={close} />)}
      <View style={[actionStyles.content, stacked && styles.stackedActions]}>
        <CalendarMenu icon={CalendarDays} placement="Calendar.view" label={t("View")} value={view} options={views}
          onChange={(choice) => navigate(!availability && choice === "month" ? rollingMonthPeriod(today) : periodFor(choice, day))} />
        {filters?.(view, loaded?.data)}
      </View>
    </View>
    {settings && (availability
      ? <ScrollView style={[styles.settingsCard, { maxHeight: height * 0.4 }]}
          contentContainerStyle={styles.settingsContent} keyboardShouldPersistTaps="handled">
          {settings}
        </ScrollView>
      : <View style={[styles.settingsCard, styles.settingsContent]}>{settings}</View>)}
  </View>;

  const timeline = <ScrollView style={uiStyles.screen} contentContainerStyle={[styles.content, fit && styles.fit]}
    keyboardShouldPersistTaps="handled" stickyHeaderIndices={header ? [availability ? 0 : 1] : []}>
    {availability ? header : controls}
    {!availability && header}
    {error !== undefined && <View style={styles.body}>
      <InlineState tone="danger">{error}</InlineState>
      <Button signalPlacement="Calendar.retry" variant="secondary" onPress={refresh}>{t("Try again")}</Button>
    </View>}
    {(loaded || loading) && <View style={[styles.body, loaded && fit && styles.tableBody]}>
      {loaded && children(loaded.data, calendar, refresh)}
      {loading && <View pointerEvents="none" style={[styles.loader, loaded && styles.refreshLoader]}>
        <ActivityIndicator size="small" color={theme.colors.action} accessibilityLabel={t("Loading calendar…")} />
      </View>}
    </View>}
  </ScrollView>;
  if (!availability) return timeline;
  return <View style={uiStyles.screen}>
    <View style={styles.fixedControls}>{controls}</View>
    {timeline}
  </View>;
}

const styles = StyleSheet.create({
  content: { width: "100%", paddingVertical: theme.spacing[1] },
  fit: { flexGrow: 1 },
  // Keep the room list independently scrollable, even with the filters open on short screens.
  tableBody: { flexGrow: 1, flexBasis: 180 },
  controls: { zIndex: 2, paddingHorizontal: theme.spacing[2], paddingTop: theme.spacing[2] },
  fixedControls: { zIndex: 2, paddingTop: theme.spacing[1] },
  toolbar: { flexDirection: "row", alignItems: "center", gap: theme.spacing[2], marginBottom: theme.spacing[1], zIndex: 1 },
  stacked: { flexDirection: "column", alignItems: "stretch", gap: theme.spacing[2] },
  pager: { flexDirection: "row", alignItems: "center", justifyContent: "center", flexShrink: 1 },
  loader: { alignItems: "center", padding: theme.spacing[2] },
  refreshLoader: { position: "absolute", top: theme.spacing[1], right: theme.spacing[2], zIndex: 1,
    backgroundColor: theme.colors.surface, borderRadius: theme.radii.pill },
  dateButton: { minHeight: theme.controls.minTarget, flexShrink: 1, justifyContent: "center",
    paddingHorizontal: theme.spacing[2], borderRadius: theme.radii.sm },
  dateActive: { backgroundColor: theme.colors.surfaceMuted },
  // Let the widest localized heading size the button without taking up any height.
  headingSizer: { height: 0, overflow: "hidden" },
  heading: { ...theme.typography.h3, fontFamily: theme.typography.bodyMedium.fontFamily,
    color: theme.colors.text, textAlign: "center", fontVariant: ["tabular-nums"] },
  smallHeading: { fontSize: theme.typography.bodyMedium.fontSize },
  stackedActions: { alignSelf: "center" },
  settingsCard: { ...uiStyles.card, flexGrow: 0, padding: 0, marginBottom: theme.spacing[3] },
  settingsContent: { flexDirection: "row", flexWrap: "wrap", alignItems: "flex-start",
    gap: theme.spacing[4], padding: theme.spacing[3] },
  body: { gap: 16 },
});
