import { StyleSheet, Text, View } from "react-native";
import { theme } from "@hotel/design";
import { monthRows } from "../calendar/period";
import { Pressable } from "../monitoring/Pressable";
import { displayDate } from "../calendar/date-label";
import type { CalendarDaysProps } from "./StaffCalendar";
import { uiStyles } from "./ui";

type Summary = { count: number; label: string };

// Keep dates, totals and room counts aligned across all seven columns.
export const calendarTable = StyleSheet.create({
  columns: { flexDirection: "row", gap: theme.spacing[1] },
  cell: { flex: 1, borderRadius: theme.radii.sm, alignItems: "center", justifyContent: "center" },
});

export function CalendarGrid({ calendar, summary, readOnly = false }: {
  calendar: CalendarDaysProps; readOnly?: boolean; summary: (date: string, index: number) => Summary;
}) {
  const { view, dates, day, today, selectDay } = calendar;
  const month = view === "month";
  const rows = month ? monthRows(dates) : [dates];
  // The second row of a month is always a full week, without leading blanks.
  const weekdays = month ? rows[1]! : dates;
  return <View style={styles.grid}>
    <View style={calendarTable.columns}>
      {weekdays.map((date) => <Text key={date} style={styles.weekday}>{displayDate(date!, { weekday: "short" })}</Text>)}
    </View>
    {rows.map((week, row) => <View key={row} style={calendarTable.columns}>
      {week.map((date, index) => {
        if (!date) return <View key={index} style={styles.space} />;
        const selected = !readOnly && date === day;
        const { count, label } = summary(date, month ? Number(date.slice(-2)) - 1 : index);
        const cell = [styles.day, date === today && styles.today, selected && styles.selected];
        const content = <>
          <Text style={styles.number}>{Number(date.slice(-2))}</Text>
          <Text style={styles.count}>{count}</Text>
        </>;
        if (readOnly) return <View key={date} accessible accessibilityLabel={label} style={cell}>{content}</View>;
        return <Pressable key={date} signalPlacement="CalendarGrid.day" accessibilityRole="button"
          accessibilityLabel={label} accessibilityState={{ selected }} onPress={() => selectDay(date)}
          style={({ pressed }) => [cell, pressed && styles.pressed]}>
          {content}
        </Pressable>;
      })}
    </View>)}
  </View>;
}

const styles = StyleSheet.create({
  grid: { gap: theme.spacing[1] },
  space: { flex: 1 },
  weekday: { ...uiStyles.caption, flex: 1, textAlign: "center" },
  day: { ...calendarTable.cell, minHeight: theme.controls.minTarget, paddingVertical: 4,
    backgroundColor: theme.colors.surface, borderWidth: 1, borderColor: theme.colors.border },
  number: { fontFamily: "Inter_600SemiBold", fontSize: 16, lineHeight: 20, color: theme.colors.text },
  count: { ...theme.typography.caption, fontSize: 13, paddingTop: 2, color: theme.colors.textSecondary },
  today: { borderColor: theme.colors.actionAccent },
  selected: { backgroundColor: theme.colors.actionTint, borderColor: theme.colors.actionAccent,
    outlineColor: theme.colors.actionAccent, outlineWidth: 2, outlineOffset: -2, outlineStyle: "solid" },
  pressed: { opacity: 0.7 },
});
