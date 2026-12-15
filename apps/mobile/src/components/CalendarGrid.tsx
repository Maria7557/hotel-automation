import { StyleSheet, Text, View } from "react-native";
import { theme, type StatusColors } from "@hotel/design";
import { monthRows } from "../calendar/period";
import { Pressable } from "../monitoring/Pressable";
import { displayDate } from "../calendar/date-label";
import type { CalendarDaysProps } from "./StaffCalendar";
import { uiStyles } from "./ui";

type Summary = { count: number; label: string } & (
  | { backgroundColor: string; appearance?: never }
  | { appearance: StatusColors; backgroundColor?: never }
);

// The weekly inventory table uses the same seven columns for its header and room rows.
export const availabilityTable = StyleSheet.create({
  columns: { flexDirection: "row", gap: 1, backgroundColor: theme.colors.borderStrong },
  cell: { borderRadius: 0, borderColor: "transparent" },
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
    <View style={[styles.row, readOnly && styles.tableWeekdays]}>
      {weekdays.map((date) => <Text key={date} style={styles.weekday}>{displayDate(date!, { weekday: "short" })}</Text>)}
    </View>
    {rows.map((week, row) => <View key={row} style={readOnly ? availabilityTable.columns : styles.row}>
      {week.map((date, index) => {
        if (!date) return <View key={index} style={styles.space} />;
        const selected = !readOnly && date === day;
        const isToday = date === today;
        const { count, label, appearance, backgroundColor } = summary(date, month ? Number(date.slice(-2)) - 1 : index);
        const textColor = appearance && { color: appearance.textColor ?? appearance.color };
        const cell = [styles.day,
          appearance ? { backgroundColor: appearance.backgroundColor, borderColor: appearance.color } : { backgroundColor },
          readOnly && availabilityTable.cell, isToday && styles.today, selected && styles.selected];
        const content = <>
          <Text style={[styles.number, textColor]}>{Number(date.slice(-2))}</Text>
          <Text style={[styles.count, textColor]}>{count}</Text>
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
  grid: { gap: 4 },
  row: { flexDirection: "row", gap: 4 },
  tableWeekdays: { gap: availabilityTable.columns.gap, paddingTop: 10 },
  space: { flex: 1 },
  weekday: { ...uiStyles.caption, flex: 1, textAlign: "center", paddingBottom: 4 },
  day: { flex: 1, alignItems: "center", justifyContent: "center", paddingVertical: 6, borderRadius: theme.radii.sm,
    backgroundColor: theme.colors.surface, borderWidth: 1, borderColor: theme.colors.border },
  number: { fontFamily: "Inter_700Bold", fontSize: 16, lineHeight: 20, textAlign: "center", color: theme.colors.text },
  count: { fontFamily: "Inter_300Light", fontSize: 13, lineHeight: 16, textAlign: "center", paddingTop: 6, color: theme.colors.textSecondary },
  today: { borderColor: theme.colors.actionAccent },
  selected: { borderColor: theme.colors.actionAccent, outlineColor: theme.colors.actionAccent, outlineWidth: 1, outlineStyle: "solid" },
  pressed: { opacity: 0.7 },
});
