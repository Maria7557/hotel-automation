import { useEffect, useState, type ReactNode } from "react";
import { ActivityIndicator, ScrollView, StyleSheet, Text, useWindowDimensions, View } from "react-native";
import { CalendarDays, ChevronLeft, ChevronRight, RefreshCw } from "lucide-react-native";
import { theme } from "@hotel/design";
import { isoDateSchema, type CalendarRange } from "@hotel/contracts";
import { dateToEpochDay, epochDayToDate, enumerateNights } from "@hotel/domain";
import { FilterDateField } from "../clients/FilterDateField";
import { locale, t } from "../i18n";
import { Pressable } from "../monitoring/Pressable";
import { actionStyles } from "./actionStyles";
import { Button, InlineState, uiStyles } from "./ui";

export type CalendarProps = { demo: boolean; timezone: string };

export function shiftDate(date: string, days: number) {
  return epochDayToDate(dateToEpochDay(date) + days);
}

export function displayDate(date: string, options: Intl.DateTimeFormatOptions = { day: "numeric", month: "short" }) {
  return new Intl.DateTimeFormat(locale(), { ...options, timeZone: "UTC" }).format(new Date(date + "T00:00:00Z"));
}

type WeekProps<T> = CalendarProps & {
  title: string;
  description: string;
  load: (range: CalendarRange, demo: boolean) => Promise<T[]>;
  pinned?: (data: T[], dates: string[], today: string) => ReactNode;
  children: (data: T[], dates: string[], today: string, refresh: () => void) => ReactNode;
};

export function CalendarWeek<T>({ timezone, demo, title, description, load, pinned, children }: WeekProps<T>) {
  const { width } = useWindowDimensions();
  const today = new Intl.DateTimeFormat("sv-SE", { timeZone: timezone }).format(new Date());
  const [start, setStart] = useState(today);
  const [jump, setJump] = useState<string | null>(null);
  const [revision, setRevision] = useState(0);
  const [result, setResult] = useState<{ data: T[]; revision: number } | { error: string } | null>(null);
  const endExclusive = shiftDate(start, 7);
  const dates = enumerateNights(start, endExclusive);
  const last = dates[6]!;
  const validJump = jump && jump >= "0100-01-01" && jump <= "9999-12-24" && isoDateSchema.safeParse(jump).success;

  useEffect(() => {
    let active = true;
    void load({ start, endExclusive }, demo)
      .then((data) => { if (active) setResult({ data, revision }); })
      .catch((cause) => { if (active) setResult({ error: cause instanceof Error ? cause.message : "Could not load calendar." }); });
    return () => { active = false; };
  }, [start, endExclusive, demo, revision, load]);

  function show(date: string) {
    setJump(null);
    setResult(null);
    setStart(date);
    setRevision((value) => value + 1);
  }
  // Keep the list mounted during a refresh so room edits preserve the scroll position.
  const refresh = () => setRevision((value) => value + 1);
  const refreshing = result && "data" in result && result.revision !== revision;
  const header = result && "data" in result && pinned?.(result.data, dates, today);
  return <ScrollView style={uiStyles.screen} contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled"
    stickyHeaderIndices={header ? [1] : []}>
    <View style={styles.intro}>
      <View style={styles.heading}>
        <Text accessibilityRole="header" style={[width < 420 ? uiStyles.h2 : uiStyles.h1, styles.grow]}>{title}</Text>
        <Pressable signalPlacement="CalendarWeek.refresh" accessibilityRole="button" accessibilityLabel={t("Refresh")}
          onPress={refresh} style={actionStyles.iconButton}>
          {refreshing ? <ActivityIndicator color={theme.colors.action} /> : <RefreshCw size={19} color={theme.colors.textSecondary} />}
        </Pressable>
      </View>
      <Text style={styles.description}>{description}</Text>
      <View style={styles.toolbar}>
        <View style={styles.pager}>
          <Pressable signalPlacement="CalendarWeek.previous" accessibilityRole="button" accessibilityLabel={t("Previous week")}
            disabled={start < "0100-01-08"} onPress={() => show(shiftDate(start, -7))} style={actionStyles.iconButton}>
            <ChevronLeft size={20} color={theme.colors.text} />
          </Pressable>
          <Pressable signalPlacement="CalendarWeek.jump" accessibilityRole="button" accessibilityLabel={t("Go to date")}
            accessibilityState={{ expanded: jump !== null }} onPress={() => setJump(jump === null ? start : null)} style={styles.range}>
            <CalendarDays size={16} color={theme.colors.action} />
            <Text style={styles.rangeText}>{displayDate(start, { day: "numeric", month: "short", ...(start.slice(0, 4) !== last.slice(0, 4) ? { year: "numeric" } : {}) })}
              {" – "}{displayDate(last, { day: "numeric", month: "short", year: "numeric" })}</Text>
          </Pressable>
          <Pressable signalPlacement="CalendarWeek.next" accessibilityRole="button" accessibilityLabel={t("Next week")}
            disabled={start > "9999-12-17"} onPress={() => show(shiftDate(start, 7))} style={actionStyles.iconButton}>
            <ChevronRight size={20} color={theme.colors.text} />
          </Pressable>
        </View>
        <Button signalPlacement="CalendarWeek.today" size="compact" variant="tertiary" onPress={() => show(today)}>{t("Today")}</Button>
      </View>
      {jump !== null ? <View style={styles.jump}>
        <View style={styles.grow}><FilterDateField label={t("Go to date")} value={jump} onChange={setJump} /></View>
        <Button signalPlacement="CalendarWeek.go" disabled={!validJump} onPress={() => show(jump)}>{t("Go")}</Button>
      </View> : null}
    </View>
    {header}
    {!result ? <ActivityIndicator color={theme.colors.action} /> : "error" in result ? <>
      <InlineState tone="danger">{result.error}</InlineState>
      <Button signalPlacement="CalendarWeek.retry" variant="secondary" onPress={refresh}>{t("Try again")}</Button>
    </> : <View style={[styles.body, refreshing && styles.refreshing]} pointerEvents={refreshing ? "none" : "auto"}>
      {children(result.data, dates, today, refresh)}
    </View>}
  </ScrollView>;
}

const styles = StyleSheet.create({
  content: { alignSelf: "center", width: "100%", maxWidth: 1120, padding: 16, paddingBottom: 40 },
  intro: { gap: 16, marginBottom: 16 },
  body: { gap: 16 },
  refreshing: { opacity: 0.6 },
  heading: { flexDirection: "row", alignItems: "center", gap: 8 },
  grow: { flex: 1 },
  description: { ...theme.typography.bodySmall, color: theme.colors.textSecondary, marginTop: -8 },
  toolbar: { flexDirection: "row", alignItems: "center", gap: 4 },
  pager: { flexDirection: "row", alignItems: "center", borderWidth: 1, borderColor: theme.colors.border,
    backgroundColor: theme.colors.surface, borderRadius: theme.radii.md, maxWidth: "100%", flexShrink: 1 },
  range: { flexDirection: "row", gap: 6, alignItems: "center", minHeight: 44, flexShrink: 1 },
  rangeText: { ...theme.typography.bodySmallMedium, color: theme.colors.text, flexShrink: 1, textAlign: "center" },
  jump: { flexDirection: "row", alignItems: "flex-end", gap: 12, maxWidth: 380 },
});
