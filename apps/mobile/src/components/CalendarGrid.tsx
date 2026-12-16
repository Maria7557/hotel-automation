import { useEffect, useRef, useState, type ComponentRef, type ReactNode } from "react";
import { ScrollView, StyleSheet, Text, useWindowDimensions, View } from "react-native";
import { ChevronLeft, ChevronRight } from "lucide-react-native";
import { theme } from "@hotel/design";
import { monthRows, monthStripStart } from "../calendar/period";
import { t } from "../i18n";
import { Pressable } from "../monitoring/Pressable";
import { displayDate } from "../calendar/date-label";
import type { CalendarDaysProps } from "./StaffCalendar";
import { uiStyles } from "./ui";
import { actionStyles } from "./actionStyles";

type Summary = { count: number; label: string; backgroundColor?: string; textColor?: string; showZero?: boolean };

// Keep dates, totals and room counts aligned across all columns.
export const calendarTable = StyleSheet.create({
  columns: { flexDirection: "row", gap: theme.spacing[1] },
  compactColumns: { gap: 2 },
  cell: { flex: 1, minWidth: 0, borderRadius: theme.radii.sm, alignItems: "center", justifyContent: "center" },
});

export function CalendarWeekCells({ calendar, children }: {
  calendar: Pick<CalendarDaysProps, "view" | "dates">; children: ReactNode[];
}) {
  if (calendar.view !== "twoWeeks") return children;
  const secondWeek = calendar.dates.findIndex((date, index) => index > 0 && new Date(date + "T00:00:00Z").getUTCDay() === 0);
  if (secondWeek < 0) return children;
  return <>
    {children.slice(0, secondWeek)}
    <View pointerEvents="none" style={styles.weekBoundary} />
    {children.slice(secondWeek)}
  </>;
}

function MonthStrip({ calendar, children }: { calendar: CalendarDaysProps; children: ReactNode }) {
  const { dates, day } = calendar;
  const { width } = useWindowDimensions();
  const scroll = useRef<ComponentRef<typeof ScrollView>>(null);
  const [viewport, setViewport] = useState(0);
  const [offset, setOffset] = useState(0);
  const step = (viewport + calendarTable.columns.gap) / 7;
  const last = dates.length - 7;
  const index = dates.indexOf(day);
  // Reveal the chosen week on entry, resize or a date-picker jump. Tapping a visible day keeps the row still.
  const position = useRef<number | null>(null);
  useEffect(() => {
    if (!viewport) return;
    const x = position.current;
    if (x !== null && index * step >= x - 1 && index * step <= x + 6 * step + 1) return;
    position.current = monthStripStart(day, dates.length) * step;
    scroll.current?.scrollTo({ x: position.current, animated: false });
  }, [day, index, step, viewport, dates.length]);

  function arrow(direction: -1 | 1) {
    const Icon = direction < 0 ? ChevronLeft : ChevronRight;
    const disabled = direction < 0 ? offset <= 0 : offset >= last;
    return width >= 700 && <Pressable signalPlacement="CalendarGrid.scroll" accessibilityRole="button"
      accessibilityLabel={t(direction < 0 ? "Previous week" : "Next week")} disabled={disabled}
      accessibilityState={{ disabled }} style={({ pressed }) => [actionStyles.iconButton, (pressed || disabled) && styles.muted]}
      onPress={() => scroll.current?.scrollTo({ x: monthStripStart(dates[offset]!, dates.length, direction) * step })}>
      <Icon size={18} color={theme.colors.textSecondary} />
    </Pressable>;
  }
  return <View style={styles.strip}>
    {arrow(-1)}
    <ScrollView ref={scroll} horizontal style={styles.scroller} keyboardShouldPersistTaps="handled"
      onLayout={({ nativeEvent }) => setViewport(nativeEvent.layout.width)}
      scrollEventThrottle={32} onScroll={({ nativeEvent }) => {
        position.current = nativeEvent.contentOffset.x;
        setOffset(Math.max(0, Math.min(last, Math.round(position.current / step))));
      }}>
      {viewport > 0 && <View style={{ width: step * dates.length - calendarTable.columns.gap }}>{children}</View>}
    </ScrollView>
    {arrow(1)}
  </View>;
}

export function CalendarGrid({ calendar, summary, readOnly = false, scrollMonth = false, compactColumns = false }: {
  scrollMonth?: boolean; compactColumns?: boolean;
  calendar: CalendarDaysProps; readOnly?: boolean; summary: (date: string, index: number) => Summary;
}) {
  const { view, dates, day, today, selectDay } = calendar;
  const strip = scrollMonth && view === "month";
  const month = view === "month" && !strip;
  const rows = month ? monthRows(dates) : [dates];
  // The second row of a month is always a full week, without leading blanks.
  const weekdays = month ? rows[1]! : dates;
  const columns = [calendarTable.columns, compactColumns && calendarTable.compactColumns];
  const grid = <View style={styles.grid}>
    <View style={columns}>
      <CalendarWeekCells calendar={calendar}>
        {weekdays.map((date) => <Text key={date} style={styles.weekday} numberOfLines={1}>
          {displayDate(date!, { weekday: compactColumns ? "narrow" : "short" })}
        </Text>)}
      </CalendarWeekCells>
    </View>
    {rows.map((week, row) => <View key={row} style={columns}>
      <CalendarWeekCells calendar={calendar}>{week.map((date, index) => {
        if (!date) return <View key={index} style={styles.space} />;
        const selected = !readOnly && date === day;
        const isToday = date === today;
        const { count, label, backgroundColor, textColor, showZero } = summary(date, month ? Number(date.slice(-2)) - 1 : index);
        const cell = [styles.day, selected && !isToday && styles.selected,
          backgroundColor ? { backgroundColor } : count === 0 && styles.empty];
        const content = <>
          <View style={styles.dateNumber}>
            {isToday && <View style={[styles.todayCircle, compactColumns && styles.compactCircle]} />}
            <Text style={[styles.number, compactColumns && styles.compactNumber, isToday && styles.todayNumber]}>
              {Number(date.slice(-2))}
            </Text>
          </View>
          <Text style={[styles.count, compactColumns && styles.compactCount, textColor && { color: textColor }]}
            numberOfLines={1}>{count || showZero ? count : ""}</Text>
        </>;
        if (readOnly) return <View key={date} accessible accessibilityLabel={label} style={cell}>{content}</View>;
        return <Pressable key={date} signalPlacement="CalendarGrid.day" accessibilityRole="button"
          accessibilityLabel={label} accessibilityState={{ selected }} onPress={() => selectDay(date)}
          style={({ pressed }) => [cell, pressed && styles.pressed]}>
          {content}
        </Pressable>;
      })}</CalendarWeekCells>
    </View>)}
  </View>;
  return strip ? <MonthStrip calendar={calendar}>{grid}</MonthStrip> : grid;
}

const styles = StyleSheet.create({
  grid: { gap: theme.spacing[1] },
  strip: { flexDirection: "row", alignItems: "center" },
  scroller: { flex: 1, minWidth: 0 },
  muted: { opacity: 0.35 },
  empty: { backgroundColor: theme.colors.surfaceMuted },
  space: { flex: 1 },
  weekBoundary: { width: 1, flexShrink: 0, alignSelf: "stretch", backgroundColor: theme.colors.border },
  weekday: { ...uiStyles.caption, flex: 1, minWidth: 0, textAlign: "center" },
  day: { ...calendarTable.cell, minHeight: theme.controls.minTarget, paddingVertical: 4,
    backgroundColor: theme.colors.surface, borderWidth: 1, borderColor: theme.colors.border },
  dateNumber: { height: 20, alignItems: "center", justifyContent: "center" },
  number: { fontFamily: "Inter_600SemiBold", fontSize: 16, lineHeight: 20, color: theme.colors.text },
  compactNumber: { fontSize: 13 },
  todayCircle: { position: "absolute", width: 24, height: 24, borderRadius: 12, backgroundColor: theme.colors.actionPressed },
  compactCircle: { width: 18, height: 18, borderRadius: 9 },
  todayNumber: { color: theme.colors.onStrong },
  count: { ...theme.typography.caption, minHeight: 18, fontSize: 13, paddingTop: 2, color: theme.colors.textSecondary },
  compactCount: { fontSize: 11 },
  selected: { backgroundColor: theme.colors.actionTint, borderColor: theme.colors.actionAccent,
    outlineColor: theme.colors.actionAccent, outlineWidth: 2, outlineOffset: -2, outlineStyle: "solid" },
  pressed: { opacity: 0.7 },
});
