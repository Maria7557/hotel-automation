import { useEffect, useState, type ReactNode } from "react";
import { ActivityIndicator, ScrollView, StyleSheet, Text, useWindowDimensions, View } from "react-native";
import { CalendarDays, ChevronLeft, ChevronRight, RefreshCw } from "lucide-react-native";
import { theme } from "@hotel/design";
import type { CalendarRange } from "@hotel/contracts";
import { enumerateNights } from "@hotel/domain";
import { adjacentPeriod, periodFor, type CalendarView, type Period } from "../calendar/period";
import { CalendarMenu, useCalendarDropdown } from "../calendar/CalendarMenu";
import { DatePicker } from "./DatePicker";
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
  selectDay: (day: string) => void;
};

export function displayDate(date: string, options: Intl.DateTimeFormatOptions = { day: "numeric", month: "short" }) {
  return new Intl.DateTimeFormat(locale(), { ...options, timeZone: "UTC" }).format(new Date(date + "T00:00:00Z"));
}

function periodLabel(view: CalendarView, start: string, last: string) {
  if (view === "month") return displayDate(start, { month: "long", year: "numeric" });
  const parts: Intl.DateTimeFormatOptions = view === "fourMonths" ? { month: "short" } : { day: "numeric", month: "short" };
  const end = displayDate(last, { ...parts, year: "numeric" });
  if (view === "day") return end;
  if (start.slice(0, 7) === last.slice(0, 7)) return displayDate(start, { day: "numeric" }) + "–" + end;
  const first = displayDate(start, { ...parts, ...(start.slice(0, 4) !== last.slice(0, 4) ? { year: "numeric" } : {}) });
  if (view === "fourMonths") return first.replace(" ", "\u00a0") + " – " + end.replace(" ", "\u00a0");
  return first + " – " + end;
}

const navigationLabels = {
  day: ["Previous day", "Next day"],
  week: ["Previous week", "Next week"],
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
  const fit = availability && view === "week";
  const dates = enumerateNights(start, endExclusive);
  const rangeLabel = periodLabel(view, start, dates[dates.length - 1]!);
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
  const views: { value: CalendarView; label: string }[] = [
    { value: "week", label: t("Week") }, { value: "month", label: t("Month") },
  ];
  if (availability) views.push({ value: "fourMonths", label: t("4 months") });
  else views.unshift({ value: "day", label: t("Day") });

  const controls = <View style={styles.controls}>
    <View style={[styles.toolbar, stacked && styles.stacked]}>
      <View style={[styles.pager, !stacked && styles.inlinePager]}>
        <Pressable signalPlacement="Calendar.previous" accessibilityRole="button"
          accessibilityLabel={t(navigationLabels[view][0])}
          disabled={!previous} onPress={() => previous && show(previous)} style={actionStyles.iconButton}>
          <ChevronLeft size={20} color={theme.colors.text} />
        </Pressable>
        <Pressable ref={heading.trigger} signalPlacement="Calendar.heading" accessibilityRole="button"
          accessibilityLabel={rangeLabel} accessibilityHint={t("Select date")} accessibilityState={{ expanded: heading.open }}
          onPress={heading.toggle}
          style={({ pressed }) => [styles.dateButton, (pressed || heading.open) && styles.dateActive]}>
          <Text accessibilityRole="header" accessibilityLiveRegion="polite" numberOfLines={1} style={[uiStyles.h2, styles.heading]}>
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
      <View style={[styles.actions, !stacked && styles.grow]}>
        <Pressable signalPlacement="Calendar.refresh" accessibilityRole="button" accessibilityLabel={t("Refresh")}
          accessibilityState={{ busy: refreshing }} disabled={refreshing} onPress={refresh}
          style={({ pressed }) => [actionStyles.iconButton, pressed && styles.refreshing]}>
          {refreshing ? <ActivityIndicator size="small" color={theme.colors.action} /> : <RefreshCw size={16} color={theme.colors.action} />}
        </Pressable>
        <View style={actionStyles.content}>
          <CalendarMenu icon={CalendarDays} placement="Calendar.view" label={t("View")} value={view} options={views}
            onChange={(choice) => show(periodFor(choice, day))} />
          {filters?.(view, data)}
        </View>
      </View>
    </View>
    {belowToolbar?.(data)}
  </View>;

  return <ScrollView style={uiStyles.screen} contentContainerStyle={[styles.content, fit && styles.fit, width < 360 && styles.narrow]} keyboardShouldPersistTaps="handled"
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
  content: { width: "100%", padding: 16, paddingTop: 10, paddingBottom: 40 },
  fit: { flexGrow: 1, paddingBottom: 10 },
  // Keep the room list independently scrollable, even with the filters open on short screens.
  weekBody: { flexGrow: 1, flexBasis: 180 },
  narrow: { paddingHorizontal: 8, paddingTop: 6 },
  controls: { zIndex: 2 },
  toolbar: { flexDirection: "row", alignItems: "center", gap: theme.spacing[3], marginBottom: theme.spacing[3], zIndex: 1 },
  stacked: { flexDirection: "column", alignItems: "stretch", gap: theme.spacing[2] },
  pager: { flexDirection: "row", alignItems: "center" },
  inlinePager: { width: 300 + 2 * theme.controls.actionSize, flexShrink: 1 },
  dateButton: { ...actionStyles.associated, minHeight: theme.controls.minTarget, flex: 1, minWidth: 0, justifyContent: "center",
    paddingHorizontal: theme.spacing[1], borderRadius: theme.radii.sm },
  dateActive: { backgroundColor: theme.colors.actionTint },
  heading: { flexShrink: 1, textAlign: "center" },
  actions: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  body: { gap: 16 },
  refreshing: { opacity: 0.6 },
  grow: { flex: 1, minWidth: 0 },
});
