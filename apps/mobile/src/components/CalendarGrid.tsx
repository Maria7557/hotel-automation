import { useState, type ReactNode } from "react";
import { Platform, StyleSheet, Text, useWindowDimensions, View } from "react-native";
import { theme } from "@hotel/design";
import { calendarMonths, monthRows } from "../calendar/period";
import { Pressable } from "../monitoring/Pressable";
import { displayDate } from "../calendar/date-label";
import type { CalendarDaysProps } from "./StaffCalendar";
import { uiStyles } from "./ui";

type Summary = { count: number; label: string; backgroundColor?: string; textColor?: string; showZero?: boolean; countText?: string };
type SummarizeDay = (date: string, index: number) => Summary;
type CalendarRow = Pick<CalendarDaysProps, "view" | "dates">;

// Keep dates, totals and room counts aligned across all columns.
export const calendarTable = StyleSheet.create({
  columns: { flexDirection: "row", gap: theme.spacing[1] },
  compactColumns: { gap: 2 },
  cell: { flex: 1, minWidth: 0, borderRadius: theme.radii.sm, alignItems: "center", justifyContent: "center" },
});

export const desktopCalendarCellSize = 48;
const desktopMonthWidth = 7 * desktopCalendarCellSize + 6 * calendarTable.columns.gap;
const monthGap = theme.spacing[4];
const monthInset = theme.spacing[2];
const weekBoundaryWidth = 1.5;
const monthWeekBoundaryWidth = 2;

function desktopMonthRowWidth(columns: number) {
  return columns * desktopMonthWidth + (columns - 1) * monthGap;
}

function weekBoundaries({ view, dates }: CalendarRow, divideWeeks: boolean) {
  if (!divideWeeks && view !== "twoWeeks") return [];
  return dates.flatMap((date, index) =>
    index > 0 && new Date(date + "T00:00:00Z").getUTCDay() === 0 ? [index] : []);
}

export function calendarRowGaps(calendar: CalendarRow, divideWeeks = false) {
  const gap = calendarTable.columns.gap;
  const dividerWidth = divideWeeks ? monthWeekBoundaryWidth : weekBoundaryWidth;
  return (calendar.dates.length - 1) * gap + weekBoundaries(calendar, divideWeeks).length * (dividerWidth + gap);
}

export function CalendarWeekCells({ calendar, children, divideWeeks = false }: {
  calendar: CalendarRow; children: ReactNode[]; divideWeeks?: boolean;
}) {
  const boundaries = weekBoundaries(calendar, divideWeeks);
  return children.flatMap((child, index) => boundaries.includes(index)
    ? [<View key={`week-${index}`} pointerEvents="none" style={[styles.weekBoundary, divideWeeks && styles.monthWeekBoundary]} />, child]
    : [child]);
}

export function useDesktopCalendar() {
  const { width } = useWindowDimensions();
  return Platform.OS === "web" && width >= 700;
}

export function calendarCellWidth(size: number) {
  return { flexGrow: 0, flexShrink: 0, flexBasis: size, width: size };
}

export function calendarCellSquare(size: number) {
  return { ...calendarCellWidth(size), height: size, minHeight: 0 };
}

export function CalendarMonthGrids({ calendar, summary }: { calendar: CalendarDaysProps; summary: SummarizeDay }) {
  const { width } = useWindowDimensions();
  const desktop = useDesktopCalendar();
  const [containerWidth, setContainerWidth] = useState<number>();
  const availableWidth = (containerWidth ?? width) - 2 * monthInset;
  const desktopColumns = availableWidth >= desktopMonthRowWidth(4) ? 4 : availableWidth >= desktopMonthRowWidth(2) ? 2 : 1;
  const columns = desktop ? styles.desktopMonth
    : calendar.view === "month" || width < 640 ? styles.oneColumn : width < 1220 ? styles.twoColumns : styles.fourColumns;
  return <View style={styles.monthInset} onLayout={({ nativeEvent }) => setContainerWidth(nativeEvent.layout.width)}>
    <View style={[styles.months, desktop && { maxWidth: desktopMonthRowWidth(desktopColumns) }]}>
      {calendarMonths(calendar.dates).map(({ dates, offset }) => <View key={dates[0]} style={[styles.month, columns]}>
        <Text accessibilityRole="header" style={styles.monthTitle}>
          {displayDate(dates[0]!, { month: "long", year: "numeric" })}
        </Text>
        <CalendarGrid calendar={{ ...calendar, view: "month", dates }} monthGrid
          summary={(date, index) => summary(date, offset + index)} />
      </View>)}
    </View>
  </View>;
}

export function CalendarGrid({ calendar, summary, readOnly = false, compactColumns = false,
  monthGrid = false, divideWeeks = false, cellSize }: {
  compactColumns?: boolean; monthGrid?: boolean; divideWeeks?: boolean; cellSize?: number | undefined;
  calendar: CalendarDaysProps; readOnly?: boolean; summary: SummarizeDay;
}) {
  const { dates, day, today, selectDay } = calendar;
  const desktop = useDesktopCalendar();
  const size = cellSize ?? (desktop ? desktopCalendarCellSize : undefined);
  const square = size === undefined ? undefined : calendarCellSquare(size);
  const shortSquare = size !== undefined && size < desktopCalendarCellSize;
  const compactText = compactColumns || shortSquare;
  const rows = monthGrid ? monthRows(dates) : [dates];
  // The second row of a month is always a full week, without leading blanks.
  const weekdays = monthGrid ? rows[1]! : dates;
  const columns = [calendarTable.columns, compactColumns && calendarTable.compactColumns];
  return <View style={styles.grid}>
    <View style={columns}>
      <CalendarWeekCells calendar={calendar} divideWeeks={divideWeeks}>
        {weekdays.map((date) => <Text key={date} style={[styles.weekday, size !== undefined
          && { flexGrow: 0, flexShrink: 0, flexBasis: size, width: size }]} numberOfLines={1}>
          {displayDate(date!, { weekday: compactColumns ? "narrow" : "short" })}
        </Text>)}
      </CalendarWeekCells>
    </View>
    {rows.map((week, row) => <View key={row} style={columns}>
      <CalendarWeekCells calendar={calendar} divideWeeks={divideWeeks}>{week.map((date, index) => {
        if (!date) return <View key={index} style={square ?? styles.space} />;
        const selected = date === day;
        const isToday = date === today;
        const { count, label, backgroundColor, textColor, showZero, countText } =
          summary(date, monthGrid ? Number(date.slice(-2)) - 1 : index);
        const cell = [styles.day, square, shortSquare && styles.shortDay, selected && styles.selected,
          backgroundColor ? { backgroundColor } : count === 0 && styles.empty];
        const content = <>
          <View style={[styles.dateNumber, shortSquare && styles.shortNumber]}>
            {isToday && <View style={[styles.todayCircle, compactText && styles.compactCircle]} />}
            <Text style={[styles.number, compactText && styles.compactNumber, shortSquare && styles.shortNumber, isToday && styles.todayNumber]}>
              {Number(date.slice(-2))}
            </Text>
          </View>
          <Text style={[styles.count, compactText && styles.compactCount, shortSquare && styles.shortCount, textColor && { color: textColor }]}
            numberOfLines={1}>{countText ?? (count || showZero ? count : "")}</Text>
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
}

const styles = StyleSheet.create({
  monthInset: { paddingHorizontal: monthInset },
  months: { flexDirection: "row", flexWrap: "wrap", gap: monthGap },
  month: { flexGrow: 1, minWidth: 0, gap: 8 },
  desktopMonth: { flexGrow: 0, width: desktopMonthWidth },
  oneColumn: { flexBasis: "100%" },
  twoColumns: { flexBasis: "47%" },
  fourColumns: { flexBasis: "23%" },
  monthTitle: { ...theme.typography.h4, color: theme.colors.text, textAlign: "center" },
  grid: { gap: theme.spacing[1] },
  empty: { backgroundColor: theme.colors.surfaceMuted },
  space: { flex: 1 },
  weekBoundary: { width: weekBoundaryWidth, flexShrink: 0, alignSelf: "stretch", backgroundColor: theme.colors.border },
  monthWeekBoundary: { width: monthWeekBoundaryWidth, backgroundColor: theme.colors.textMuted, opacity: 0.55 },
  weekday: { ...uiStyles.caption, flex: 1, minWidth: 0, textAlign: "center" },
  day: { ...calendarTable.cell, minHeight: theme.controls.minTarget, paddingVertical: 4,
    backgroundColor: theme.colors.surface, borderWidth: 1, borderColor: theme.colors.border },
  shortDay: { paddingVertical: 0 },
  dateNumber: { height: 20, alignItems: "center", justifyContent: "center" },
  number: { fontFamily: "Inter_600SemiBold", fontSize: 16, lineHeight: 20, color: theme.colors.text },
  compactNumber: { fontSize: 13 },
  shortNumber: { height: 16, lineHeight: 16 },
  todayCircle: { position: "absolute", width: 24, height: 24, borderRadius: 12, backgroundColor: theme.colors.actionPressed },
  compactCircle: { width: 18, height: 18, borderRadius: 9 },
  todayNumber: { color: theme.colors.onStrong },
  count: { ...theme.typography.caption, minHeight: 18, fontSize: 13, paddingTop: 2, color: theme.colors.textSecondary },
  compactCount: { fontSize: 11 },
  shortCount: { lineHeight: 14, minHeight: 14, paddingTop: 0 },
  selected: { borderColor: "#7C8EAD" },
  pressed: { opacity: 0.7 },
});
