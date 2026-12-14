import { useState } from "react";
import { StyleSheet, Text, View } from "react-native";
import { BedDouble, LogIn, LogOut } from "lucide-react-native";
import { theme } from "@hotel/design";
import type { ScheduledStay } from "@hotel/contracts";
import { apiClient } from "../api/client";
import { CalendarWeek, displayDate, type CalendarProps } from "../components/CalendarWeek";
import { EmptyState, uiStyles } from "../components/ui";
import { t } from "../i18n";
import { Pressable } from "../monitoring/Pressable";

export function ReservationScheduleScreen(props: CalendarProps) {
  return <CalendarWeek {...props} title={t("Reservation schedule")} load={apiClient.getReservationSchedule}
    description={t("Select a day to see arrivals, guests staying overnight and departures for accepted and confirmed stays.")}>
    {(stays, dates, today) => <Agenda key={dates[0]} stays={stays} dates={dates} today={today} />}
  </CalendarWeek>;
}

const sections = [
  { title: "Arrivals", icon: LogIn, matches: (stay: ScheduledStay, day: string) => stay.checkIn === day },
  { title: "Staying over", icon: BedDouble, matches: (stay: ScheduledStay, day: string) => stay.checkIn < day && day < stay.checkOut },
  { title: "Departures", icon: LogOut, matches: (stay: ScheduledStay, day: string) => stay.checkOut === day },
];

function Agenda({ dates, stays, today }: { dates: string[]; stays: ScheduledStay[]; today: string }) {
  const [day, setDay] = useState(dates[0]!);
  const groups = sections.map((section) => ({ ...section, items: stays.filter((stay) => section.matches(stay, day)) }));
  return <>
    <View style={styles.week}>
      {dates.map((date) => {
        const selected = date === day;
        const count = stays.filter(({ checkIn, checkOut }) => checkIn <= date && date <= checkOut).length;
        return <Pressable key={date} signalPlacement="ReservationSchedule.day" accessibilityRole="button"
          accessibilityLabel={t("{{v0}} · Reservations: {{v1}}", { v0: displayDate(date), v1: count })}
          accessibilityState={{ selected }} onPress={() => setDay(date)}
          style={({ pressed }) => [styles.day, date === today && styles.today, selected && styles.selected, pressed && styles.pressed]}>
          <Text style={[uiStyles.caption, selected && styles.inverse]}>{displayDate(date, { weekday: "short" })}</Text>
          <Text style={[styles.dayNumber, selected && styles.inverse]}>{Number(date.slice(-2))}</Text>
          <Text style={[styles.count, selected && styles.inverse]}>{count || "–"}</Text>
        </Pressable>;
      })}
    </View>
    <Text accessibilityRole="header" style={uiStyles.h3}>{displayDate(day, { weekday: "long", day: "numeric", month: "long" })}</Text>
    {groups.every(({ items }) => !items.length) ? <EmptyState title={t("No scheduled stays")}
      description={t("There are no arrivals, stays or departures on this date.")} /> : null}
    {groups.map(({ title, icon: Icon, items }) => items.length ? <View key={title} style={styles.section}>
      <View style={styles.groupTitle}>
        <Icon size={18} color={theme.colors.action} />
        <Text style={styles.label}>{t(title)} · {items.length}</Text>
      </View>
      <View style={styles.list}>
        {items.map(({ guestName, reservationNumber, checkIn, checkOut, roomName, confirmed }, index) =>
          <View key={reservationNumber} style={[styles.entry, index > 0 && styles.divider]}>
            <View style={styles.info}>
              <Text style={styles.guest}>{guestName} <Text style={styles.number}>#{reservationNumber}</Text></Text>
              <Text style={styles.detail}>{roomName || t("Room unspecified")} · {displayDate(checkIn)} – {displayDate(checkOut)}</Text>
            </View>
            <View style={[styles.badge, confirmed && styles.confirmed]}>
              <Text style={[styles.status, confirmed && styles.confirmedText]}>{confirmed ? t("Confirmed") : t("Accepted")}</Text>
            </View>
          </View>)}
      </View>
    </View> : null)}
  </>;
}

const styles = StyleSheet.create({
  week: { flexDirection: "row", gap: 4, paddingBottom: 8 },
  day: { flex: 1, alignItems: "center", justifyContent: "center", gap: 4, paddingVertical: 10,
    backgroundColor: theme.colors.surface, borderRadius: theme.radii.md, borderWidth: 1, borderColor: theme.colors.border },
  today: { borderColor: theme.colors.action },
  selected: { backgroundColor: theme.colors.action, borderColor: theme.colors.action },
  pressed: { opacity: 0.7 },
  dayNumber: { ...theme.typography.h4, color: theme.colors.text },
  count: { ...theme.typography.captionMedium, color: theme.colors.action },
  inverse: { color: theme.colors.onAction },
  section: { gap: 10, paddingBottom: 4 },
  groupTitle: { flexDirection: "row", alignItems: "center", gap: 8 },
  label: { ...theme.typography.bodyMedium, color: theme.colors.text },
  list: { ...uiStyles.card, paddingVertical: 0 },
  entry: { flexDirection: "row", alignItems: "center", paddingVertical: 16, gap: 12, flexWrap: "wrap" },
  divider: { borderTopWidth: 1, borderTopColor: theme.colors.border },
  info: { flexGrow: 1, flexBasis: 170, gap: 4 },
  guest: { ...theme.typography.bodyMedium, color: theme.colors.text },
  number: { ...theme.typography.bodySmall, color: theme.colors.textMuted },
  detail: { ...theme.typography.bodySmall, color: theme.colors.textSecondary },
  badge: { borderRadius: theme.radii.sm, backgroundColor: theme.colors.actionTint, paddingHorizontal: 10, paddingVertical: 6 },
  confirmed: { backgroundColor: theme.colors.successTint },
  status: { ...theme.typography.captionMedium, color: theme.colors.actionPressed },
  confirmedText: { color: theme.colors.success },
});
