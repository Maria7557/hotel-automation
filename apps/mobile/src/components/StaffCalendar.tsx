import { useEffect, useState, type ReactNode } from "react";
import { ActivityIndicator, ScrollView, StyleSheet, Text, useWindowDimensions, View } from "react-native";
import { CalendarDays, ChevronLeft, ChevronRight, RefreshCw } from "lucide-react-native";
import { theme } from "@hotel/design";
import { isoDateSchema, type CalendarRange } from "@hotel/contracts";
import { enumerateNights } from "@hotel/domain";
import { adjacentPeriod, firstDay, lastDay, periodFor, type CalendarView, type Period } from "../calendar/period";
import { FilterDateField } from "../clients/FilterDateField";
import { locale, t } from "../i18n";
import { Pressable } from "../monitoring/Pressable";
import { actionStyles } from "./actionStyles";
import { SelectField } from "./SelectField";
import { selectStyles } from "./selectStyles";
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
  const end = displayDate(last, { day: "numeric", month: "short", year: "numeric" });
  if (view === "day") return end;
  if (start.slice(0, 7) === last.slice(0, 7)) return displayDate(start, { day: "numeric" }) + "–" + end;
  const first = displayDate(start, { day: "numeric", month: "short", ...(start.slice(0, 4) !== last.slice(0, 4) ? { year: "numeric" } : {}) });
  return first + " – " + end;
}

type StaffCalendarProps<T> = CalendarProps & {
  allowDay?: boolean;
  active?: boolean;
  filters?: (view: CalendarView, data: T | undefined) => ReactNode;
  load: (range: CalendarRange, demo: boolean) => Promise<T>;
  pinned?: (data: T, calendar: CalendarDaysProps) => ReactNode;
  children: (data: T, calendar: CalendarDaysProps, refresh: () => void) => ReactNode;
};

export function StaffCalendar<T>({ timezone, demo, allowDay, active = true, filters, load, pinned, children, reloadVersion }: StaffCalendarProps<T>) {
  const { width } = useWindowDimensions();
  const stacked = width < 800;
  const today = new Intl.DateTimeFormat("sv-SE", { timeZone: timezone }).format(new Date());
  const [period, setPeriod] = useState(() => periodFor("week", today));
  const [jump, setJump] = useState<string | null>(null);
  const [revision, setRevision] = useState(0);
  const [result, setResult] = useState<{ data: T; revision: number } | { error: string } | null>(null);
  const { view, start, endExclusive, day } = period;
  const dates = enumerateNights(start, endExclusive);
  const validJump = jump && jump >= firstDay && jump <= lastDay && isoDateSchema.safeParse(jump).success;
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
    setJump(null);
    if (target.start !== start || target.endExclusive !== endExclusive) setResult(null);
    setPeriod(target);
    setRevision((value) => value + 1);
  }
  // Keep the list mounted during a refresh so room edits preserve the scroll position.
  const refresh = () => setRevision((value) => value + 1);
  const refreshing = !!result && "data" in result && result.revision !== revision;
  const calendar = { view, dates, day, today, selectDay: (date: string) => setPeriod({ ...period, day: date }) };
  const header = result && "data" in result && pinned?.(result.data, calendar);
  const filter = filters?.(view, result && "data" in result ? result.data : undefined);
  return <ScrollView style={uiStyles.screen} contentContainerStyle={[styles.content, width < 360 && styles.narrow]} keyboardShouldPersistTaps="handled"
    stickyHeaderIndices={header ? [1] : []}>
    <View style={styles.toolbar}>
      <View style={[styles.controls, stacked && styles.stacked]}>
        <View style={[styles.fields, !stacked && styles.desktopFields]}>
          <View style={stacked ? styles.narrowView : styles.grow}>
            <SelectField toolbar label={t("View")} value={view} options={[
              ...(allowDay ? [{ value: "day", label: t("Day") }] : []),
              { value: "week", label: t("Week") }, { value: "month", label: t("Month") },
            ]} onChange={(value) => show(periodFor(value as CalendarView, day))} />
          </View>
          {filter ? <View style={styles.grow}>{filter}</View> : null}
        </View>
        <View style={[styles.navigation, stacked && styles.compactNavigation]}>
          <View style={[selectStyles.trigger, selectStyles.toolbar, styles.pager, stacked && styles.grow]}>
            <Pressable signalPlacement="Calendar.previous" accessibilityRole="button"
              accessibilityLabel={t(view === "month" ? "Previous month" : view === "day" ? "Previous day" : "Previous week")}
              disabled={!previous} onPress={() => previous && show(previous)} style={actionStyles.iconButton}>
              <ChevronLeft size={20} color={theme.colors.text} />
            </Pressable>
            <Pressable signalPlacement="Calendar.jump" accessibilityRole="button" accessibilityLabel={t("Go to date")}
              accessibilityState={{ expanded: jump !== null }} onPress={() => setJump(jump === null ? day : null)} style={styles.range}>
              <CalendarDays size={16} color={theme.colors.action} />
              <Text style={styles.rangeText}>{periodLabel(view, start, dates[dates.length - 1]!)}</Text>
            </Pressable>
            <Pressable signalPlacement="Calendar.next" accessibilityRole="button"
              accessibilityLabel={t(view === "month" ? "Next month" : view === "day" ? "Next day" : "Next week")}
              disabled={!next} onPress={() => next && show(next)} style={actionStyles.iconButton}>
              <ChevronRight size={20} color={theme.colors.text} />
            </Pressable>
          </View>
          <Button signalPlacement="Calendar.today" size="compact" variant="tertiary" onPress={() => show(periodFor(view, today))}>{t("Today")}</Button>
          <Pressable signalPlacement="Calendar.refresh" accessibilityRole="button" accessibilityLabel={t("Refresh")}
            accessibilityState={{ busy: refreshing }} disabled={refreshing} onPress={refresh}
            style={({ pressed }) => [selectStyles.trigger, selectStyles.toolbar, styles.refresh, pressed && styles.refreshing]}>
            {width < 420 ? <RefreshCw size={18} color={theme.colors.action} style={refreshing && styles.hidden} />
              : <Text style={[styles.refreshText, refreshing && styles.hidden]}>{t("Refresh")}</Text>}
            {refreshing ? <ActivityIndicator style={StyleSheet.absoluteFill} color={theme.colors.action} /> : null}
          </Pressable>
        </View>
      </View>
      {jump !== null ? <View style={styles.jump}>
        <View style={styles.grow}><FilterDateField label={t("Go to date")} value={jump} onChange={setJump} /></View>
        <Button signalPlacement="Calendar.go" disabled={!validJump} onPress={() => show(periodFor(view, jump))}>{t("Go")}</Button>
      </View> : null}
    </View>
    {header}
    {!result ? <ActivityIndicator color={theme.colors.action} /> : "error" in result ? <>
      <InlineState tone="danger">{result.error}</InlineState>
      <Button signalPlacement="Calendar.retry" variant="secondary" onPress={refresh}>{t("Try again")}</Button>
    </> : <View style={[styles.body, refreshing && styles.refreshing]} pointerEvents={refreshing ? "none" : "auto"}>
      {children(result.data, calendar, refresh)}
    </View>}
  </ScrollView>;
}

const controlWidth = 256;
const controlGap = theme.spacing[3];
const styles = StyleSheet.create({
  content: { alignSelf: "center", width: "100%", flexGrow: 1, maxWidth: 1480, paddingHorizontal: 16, paddingVertical: 8 },
  narrow: { paddingHorizontal: 8, paddingTop: 6 },
  toolbar: { gap: 8, marginBottom: 8 },
  body: { flexGrow: 1, gap: 16 },
  refreshing: { opacity: 0.6 },
  grow: { flex: 1, minWidth: 0 },
  controls: { flexDirection: "row", justifyContent: "space-between", gap: controlGap },
  stacked: { flexDirection: "column", gap: 8 },
  fields: { flexDirection: "row", gap: controlGap },
  desktopFields: { flex: 1, maxWidth: 2 * controlWidth + controlGap },
  narrowView: { width: 128 },
  navigation: { flexDirection: "row", alignItems: "center", gap: controlGap },
  compactNavigation: { gap: 4 },
  pager: { width: controlWidth, paddingHorizontal: 0, gap: 0 },
  refresh: { minWidth: selectStyles.toolbar.minHeight, justifyContent: "center" },
  refreshText: { ...theme.typography.button, color: theme.colors.action },
  hidden: { opacity: 0 },
  range: { flexDirection: "row", gap: 6, alignItems: "center", justifyContent: "center", minHeight: theme.controls.actionSize, flex: 1 },
  rangeText: { ...theme.typography.bodySmallMedium, color: theme.colors.text, flexShrink: 1, textAlign: "center" },
  jump: { flexDirection: "row", alignItems: "flex-end", gap: 12, maxWidth: 380 },
});
