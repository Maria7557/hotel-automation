import { StyleSheet, Text, View } from "react-native";
import { theme } from "@hotel/design";
import { monthRows } from "../calendar/period";
import { Pressable } from "../monitoring/Pressable";
import { displayDate, type CalendarDaysProps } from "./StaffCalendar";
import { uiStyles } from "./ui";

type Summary = { count: number; label: string; tone?: "success" | "warning" | "danger" | "info" };

export function CalendarGrid({ calendar, summary, compact = false }: {
  calendar: CalendarDaysProps; compact?: boolean; summary: (date: string, index: number) => Summary;
}) {
  const { view, dates, day, today, selectDay } = calendar;
  const month = view === "month";
  const rows = month ? monthRows(dates) : [dates];
  return <View style={[styles.grid, compact && styles.compactGrid]}>
    {month ? <View style={styles.row}>
      {rows[1]!.map((date) => <Text key={date} style={styles.weekday}>{displayDate(date!, { weekday: "short" })}</Text>)}
    </View> : null}
    {rows.map((week, row) => <View key={row} style={styles.row}>
      {week.map((date, index) => {
        if (!date) return <View key={index} style={styles.space} />;
        const selected = date === day;
        const isToday = date === today;
        const { count, label, tone } = summary(date, month ? Number(date.slice(-2)) - 1 : index);
        const empty = !tone && count === 0;
        return <Pressable key={date} signalPlacement="CalendarGrid.day" accessibilityRole="button"
          accessibilityLabel={label} accessibilityState={{ selected }} onPress={() => selectDay(date)}
          style={({ pressed }) => [styles.day, month && styles.monthDay, compact && styles.compactDay,
            selected && !isToday && styles.selectedFill, empty && styles.empty, tone && { backgroundColor: theme.colors[`${tone}Tint`] },
            isToday && styles.today, selected && styles.selected, pressed && styles.pressed]}>
          {!month ? <Text style={uiStyles.caption}>{displayDate(date, { weekday: "short" })}</Text> : null}
          <Text style={[month ? styles.monthNumber : styles.dayNumber, compact && styles.compactNumber]}>{Number(date.slice(-2))}</Text>
          <Text style={[styles.count, empty && styles.emptyCount, tone && { color: theme.colors[tone] }]}>{empty ? "–" : count}</Text>
        </Pressable>;
      })}
    </View>)}
  </View>;
}

const styles = StyleSheet.create({
  grid: { gap: 4, paddingBottom: 4 },
  row: { flexDirection: "row", gap: 4 },
  space: { flex: 1 },
  weekday: { ...uiStyles.caption, flex: 1, textAlign: "center", paddingBottom: 4 },
  day: { flex: 1, alignItems: "center", justifyContent: "center", gap: 2, paddingVertical: 6,
    backgroundColor: theme.colors.surface, borderRadius: theme.radii.sm, borderWidth: 1, borderColor: theme.colors.border },
  monthDay: { gap: 1, minHeight: 48, paddingVertical: 5 },
  compactGrid: { gap: 2 },
  compactDay: { gap: 0, minHeight: 36, paddingVertical: 0 },
  compactNumber: { ...theme.typography.captionMedium },
  empty: { backgroundColor: theme.colors.surfaceMuted },
  selectedFill: { backgroundColor: theme.colors.actionTint },
  today: { borderColor: theme.colors.actionAccent },
  selected: { borderColor: theme.colors.actionAccent, outlineColor: theme.colors.actionAccent, outlineWidth: 1, outlineStyle: "solid" },
  pressed: { opacity: 0.7 },
  dayNumber: { ...theme.typography.bodyMedium, lineHeight: 20, color: theme.colors.text },
  monthNumber: { ...theme.typography.bodySmallMedium, color: theme.colors.text },
  count: { ...theme.typography.captionMedium, color: theme.colors.actionPressed },
  emptyCount: { color: theme.colors.textMuted },
});
