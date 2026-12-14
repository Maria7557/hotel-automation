import { useState } from "react";
import { StyleSheet, Text, View } from "react-native";
import { BedDouble, ChevronRight, LogIn, LogOut } from "lucide-react-native";
import { theme } from "@hotel/design";
import type { ScheduledStay } from "@hotel/contracts";
import { apiClient } from "../api/client";
import { scheduleForDay, type StayType } from "../calendar/schedule";
import { StayTypeFilter } from "../calendar/StayTypeFilter";
import { CalendarGrid } from "../components/CalendarGrid";
import { StaffCalendar, displayDate, type CalendarDaysProps, type CalendarProps } from "../components/StaffCalendar";
import { DetailLink } from "../components/DetailLink";
import { EmptyState, uiStyles } from "../components/ui";
import { t } from "../i18n";

type StayNavigation = { onOpenStay: (id: string) => void };

export function ReservationScheduleScreen({ onOpenStay, ...props }: CalendarProps & StayNavigation) {
  const [types, setTypes] = useState<StayType[]>([]);
  return <StaffCalendar {...props} title={t("Reservation schedule")} load={apiClient.getReservationSchedule} allowDay
    filters={() => <StayTypeFilter value={types} onChange={setTypes} />}
    description={t("Only fully confirmed bookings appear here. Select a day to see arrivals, overnight stays and departures.")}>
    {(stays, calendar) => <Agenda stays={stays} calendar={calendar} types={types} onOpenStay={onOpenStay} />}
  </StaffCalendar>;
}

const sections = [
  { title: "Arrivals", icon: LogIn },
  { title: "Stay over", icon: BedDouble },
  { title: "Departures", icon: LogOut },
] as const;

function Agenda({ calendar, stays, types, onOpenStay }: StayNavigation & {
  calendar: CalendarDaysProps; stays: ScheduledStay[]; types: StayType[];
}) {
  const { day, dates, view } = calendar;
  const days = dates.map((date) => scheduleForDay(stays, date, types));
  const { groups, count } = days[dates.indexOf(day)]!;
  return <>
    {view !== "day" ? <CalendarGrid calendar={calendar} summary={(date, index) => ({
      count: days[index]!.count, label: t("{{v0}} · Reservations: {{v1}}", { v0: displayDate(date), v1: days[index]!.count }),
    })} /> : null}
    <Text accessibilityRole="header" style={uiStyles.h3}>{displayDate(day, { weekday: "long", day: "numeric", month: "long" })}</Text>
    {!count ? <EmptyState title={t("No scheduled stays")}
      description={types.length ? t("No stays match the selected types on this date.") : t("There are no arrivals, stays or departures on this date.")} /> : null}
    {sections.map(({ title, icon: Icon }) => {
      const items = groups[title];
      return items.length ? <View key={title} style={styles.section}>
        <View style={styles.groupTitle}>
          <Icon size={18} color={theme.colors.action} />
          <Text style={styles.label}>{t(title)} · {items.length}</Text>
        </View>
        <View style={styles.list}>
          {items.map(({ id, guestName, reservationNumber, checkIn, checkOut, roomName }, index) => {
            const detail = `${roomName || t("Room unspecified")} · ${displayDate(checkIn)} – ${displayDate(checkOut)}`;
            return <DetailLink key={id} kind="scheduleItem" id={id} onOpen={() => onOpenStay(id)}
              label={`${guestName} #${reservationNumber} · ${detail}`}
              style={({ pressed }) => [styles.entry, index > 0 && styles.divider, pressed && styles.pressed]}>
              <View style={styles.info}>
                <Text style={styles.guest}>{guestName} <Text style={styles.number}>#{reservationNumber}</Text></Text>
                <Text style={styles.detail}>{detail}</Text>
              </View>
              <ChevronRight size={18} color={theme.colors.textMuted} />
            </DetailLink>;
          })}
        </View>
      </View> : null;
    })}
  </>;
}

const styles = StyleSheet.create({
  pressed: { opacity: 0.7 },
  section: { gap: 10, paddingBottom: 4 },
  groupTitle: { flexDirection: "row", alignItems: "center", gap: 8 },
  label: { ...theme.typography.bodyMedium, color: theme.colors.text },
  list: { ...uiStyles.card, paddingVertical: 0 },
  entry: { flexDirection: "row", alignItems: "center", paddingVertical: 16, gap: 12 },
  divider: { borderTopWidth: 1, borderTopColor: theme.colors.border },
  info: { flex: 1, gap: 4 },
  guest: { ...theme.typography.bodyMedium, color: theme.colors.text },
  number: { ...theme.typography.bodySmall, color: theme.colors.textMuted },
  detail: { ...theme.typography.bodySmall, color: theme.colors.textSecondary },
});
