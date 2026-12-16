import { useEffect, useState, type ReactNode } from "react";
import { ActivityIndicator, ScrollView, StyleSheet, Text, useWindowDimensions, View } from "react-native";
import { CalendarDays, ChevronLeft, ChevronRight } from "lucide-react-native";
import { theme } from "@hotel/design";
import type { CalendarRange } from "@hotel/contracts";
import { enumerateNights } from "@hotel/domain";
import { adjacentPeriod, isWeeklyView, periodFor, type CalendarView, type Period } from "../calendar/period";
import { CalendarMenu, useCalendarDropdown } from "../calendar/CalendarMenu";
import { DatePicker } from "./DatePicker";
import { periodLabel } from "../calendar/date-label";
import { t } from "../i18n";
import { Pressable } from "../monitoring/Pressable";
import { actionStyles } from "./actionStyles";
import { Button, InlineState, uiStyles } from "./ui";

export type CalendarProps = { demo: boolean; timezone: string; reloadVersion?: number };
export type CalendarDaysProps = {
  view: CalendarView;
  dates: string[];
  today: string;
  day: string;
  selectDay: (day: string) => void;
};

const navigationLabels = {
  day: ["Previous day", "Next day"],
  week: ["Previous week", "Next week"],
  twoWeeks: ["Previous 2 weeks", "Next 2 weeks"],
  month: ["Previous month", "Next month"],
  fourMonths: ["Previous 4 months", "Next 4 months"],
} as const;

type StaffCalendarProps<T> = CalendarProps & {
  mode: "availability" | "schedule";
  active?: boolean;
  filters?: (view: CalendarView, data: T | undefined) => ReactNode;
  belowToolbar?: (data: T | undefined) => ReactNode;
  load: (range: CalendarRange, demo: boolean) => Promise<T>;
  pinned?: (data: T, calendar: CalendarDaysProps) => ReactNode;
  children: (data: T, calendar: CalendarDaysProps, refresh: () => void) => ReactNode;
};

export function StaffCalendar<T>({ timezone, demo, mode, active = true, filters, belowToolbar, load, pinned, children, reloadVersion }: StaffCalendarProps<T>) {
  const { width } = useWindowDimensions();
  const availability = mode === "availability";
  const stacked = width < 640;
  const today = new Intl.DateTimeFormat("sv-SE", { timeZone: timezone }).format(new Date());
  const [period, setPeriod] = useState(() => periodFor("week", today));
  const [revision, setRevision] = useState(0);
  const [result, setResult] = useState<{ data: T; revision: number } | { error: string } | null>(null);
  const { view, start, endExclusive, day } = period;
  const fit = availability && isWeeklyView(view);
  const dates = enumerateNights(start, endExclusive);
  const rangeLabel = periodLabel(view, start, dates[dates.length - 1]!, today);
  // Keep the second row of actions accessible while the picker is open.
  const heading = useCalendarDropdown({ offset: stacked ? theme.controls.actionSize + theme.spacing[2] : 0 });
  const previous = adjacentPeriod(period, -1);
  const next = adjacentPeriod(period, 1);

  useEffect(() => {
    if (!active) return;
    let current = true;
    void load({ start, endExclusive }, demo)
      .then((data) => { if (current) setResult({ data, revision }); })
      .catch((cause) => { if (current) setResult({ error: cause instanceof Error ? cause.message : "Could not load calendar." }); });
    return () => { current = false; };
  }, [active, start, endExclusive, demo, revision, load, reloadVersion]);

  function show(target: Period) {
    if (target.start !== start || target.endExclusive !== endExclusive) setResult(null);
    setPeriod(target);
    setRevision((value) => value + 1);
  }
  // Keep the list mounted during a refresh so room edits preserve the scroll position.
  const refresh = () => setRevision((value) => value + 1);
  const refreshing = !!result && "data" in result && result.revision !== revision;
  const calendar = { view, dates, day, today, selectDay: (date: string) => setPeriod({ ...period, day: date }) };
  const header = result && "data" in result && pinned?.(result.data, calendar);
  const data = result && "data" in result ? result.data : undefined;
  const settings = belowToolbar?.(data);
  const views: { value: CalendarView; label: string }[] = [{ value: "week", label: t("Week") }];
  if (availability) views.push({ value: "twoWeeks", label: t("2 weeks") });
  else views.unshift({ value: "day", label: t("Day") });
  views.push({ value: "month", label: t("Month") });
  if (availability) views.push({ value: "fourMonths", label: t("4 months") });

  const controls = <View style={styles.controls}>
    <View style={[styles.toolbar, stacked && styles.stacked]}>
      <View style={styles.pager}>
        <Pressable signalPlacement="Calendar.previous" accessibilityRole="button"
          accessibilityLabel={t(navigationLabels[view][0])}
          disabled={!previous} onPress={() => previous && show(previous)} style={actionStyles.iconButton}>
          <ChevronLeft size={20} color={theme.colors.text} />
        </Pressable>
        <Pressable ref={heading.trigger} signalPlacement="Calendar.heading" accessibilityRole="button"
          accessibilityLabel={rangeLabel} accessibilityHint={t("Select date")} accessibilityState={{ expanded: heading.open }}
          onPress={heading.toggle}
          style={({ pressed }) => [styles.dateButton, (pressed || heading.open) && styles.dateActive]}>
          <Text accessibilityRole="header" accessibilityLiveRegion="polite" numberOfLines={1}
            style={[styles.heading, width < 360 && styles.smallHeading]}>
            {rangeLabel}
          </Text>
        </Pressable>
        <Pressable signalPlacement="Calendar.next" accessibilityRole="button"
          accessibilityLabel={t(navigationLabels[view][1])}
          disabled={!next} onPress={() => next && show(next)} style={actionStyles.iconButton}>
          <ChevronRight size={20} color={theme.colors.text} />
        </Pressable>
      </View>
      {heading.popup((dropdown, close) => <DatePicker dropdown={dropdown}
        label={t("Select date")} value={day} today={today}
        onSelect={(date) => { close(); show(periodFor(view, date)); }} onClose={close} />)}
      <View style={[actionStyles.content, styles.actions]}>
        <CalendarMenu icon={CalendarDays} placement="Calendar.view" label={t("View")} value={view} options={views}
          onChange={(choice) => show(periodFor(choice, day))} />
        {filters?.(view, data)}
      </View>
    </View>
    {settings ? <View style={styles.settings}>{settings}</View> : null}
  </View>;

  return <ScrollView style={uiStyles.screen} contentContainerStyle={[styles.content, fit && styles.fit]} keyboardShouldPersistTaps="handled"
    stickyHeaderIndices={header ? [1] : []}>
    {controls}
    {header}
    {!result ? <ActivityIndicator color={theme.colors.action} /> : "error" in result ? <>
      <InlineState tone="danger">{result.error}</InlineState>
      <Button signalPlacement="Calendar.retry" variant="secondary" onPress={refresh}>{t("Try again")}</Button>
    </> : <View style={[styles.body, fit && styles.weekBody, refreshing && styles.refreshing]} pointerEvents={refreshing ? "none" : "auto"}>
      {children(result.data, calendar, refresh)}
    </View>}
  </ScrollView>;
}

const styles = StyleSheet.create({
  content: { width: "100%", paddingVertical: theme.spacing[1] },
  fit: { flexGrow: 1 },
  // Keep the room list independently scrollable, even with the filters open on short screens.
  weekBody: { flexGrow: 1, flexBasis: 180 },
  controls: { zIndex: 2, paddingHorizontal: theme.spacing[2] },
  toolbar: { flexDirection: "row", alignItems: "center", gap: theme.spacing[1], marginBottom: theme.spacing[1], zIndex: 1 },
  stacked: { flexDirection: "column", alignItems: "stretch", gap: theme.spacing[2] },
  pager: { flexDirection: "row", alignItems: "center", justifyContent: "center", flexShrink: 1 },
  dateButton: { minHeight: theme.controls.minTarget, flexShrink: 1, justifyContent: "center",
    paddingHorizontal: theme.spacing[2], borderRadius: theme.radii.sm },
  dateActive: { backgroundColor: theme.colors.surfaceMuted },
  heading: { ...theme.typography.h3, fontFamily: theme.typography.bodyMedium.fontFamily,
    color: theme.colors.text, textAlign: "center", fontVariant: ["tabular-nums"] },
  smallHeading: { fontSize: theme.typography.bodyMedium.fontSize },
  actions: { marginLeft: "auto" },
  settings: { ...uiStyles.card, flexDirection: "row", flexWrap: "wrap", alignItems: "flex-start",
    gap: theme.spacing[4], padding: theme.spacing[3], marginBottom: theme.spacing[3] },
  body: { gap: 16 },
  refreshing: { opacity: 0.6 },
});
