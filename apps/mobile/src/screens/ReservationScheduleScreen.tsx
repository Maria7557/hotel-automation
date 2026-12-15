import { useState } from "react";
import { StyleSheet, Text, View } from "react-native";
import { BedDouble, ChevronRight, LogIn, LogOut } from "lucide-react-native";
import { theme } from "@hotel/design";
import type { ReservationSchedule, ScheduledStay } from "@hotel/contracts";
import { apiClient } from "../api/client";
import { scheduleDayBackground, scheduleForDay, type StayType } from "../calendar/schedule";
import { formatStayPricing } from "../calendar/stay-pricing";
import { StayTypeFilter } from "../calendar/StayTypeFilter";
import { CalendarGrid } from "../components/CalendarGrid";
import { StaffCalendar, displayDate, type CalendarDaysProps, type CalendarProps } from "../components/StaffCalendar";
import { DetailLink } from "../components/DetailLink";
import { EmptyState, uiStyles } from "../components/ui";
import { t } from "../i18n";

type StayNavigation = { onOpenStay: (id: string) => void };

export function ReservationScheduleScreen({ onOpenStay, ...props }: CalendarProps & StayNavigation) {
  const [types, setTypes] = useState<StayType[]>([]);
  return <StaffCalendar {...props} mode="schedule" load={apiClient.getReservationSchedule}
    filters={() => <StayTypeFilter value={types} onChange={setTypes} />}>
    {(schedule, calendar) => <Agenda {...schedule} calendar={calendar} types={types} onOpenStay={onOpenStay} />}
  </StaffCalendar>;
}

const sections = [
  { title: "Arrivals", icon: LogIn },
  { title: "Stay over", icon: BedDouble },
  { title: "Departures", icon: LogOut },
] as const;

function Agenda({ calendar, stays, roomCapacity, types, onOpenStay }: StayNavigation & ReservationSchedule & {
  calendar: CalendarDaysProps; types: StayType[];
}) {
  const { day, dates, view } = calendar;
  const days = dates.map((date) => scheduleForDay(stays, date, types));
  const { groups, count } = days[dates.indexOf(day)]!;
  return <>
    {view !== "day" ? <CalendarGrid calendar={calendar} summary={(date, index) => {
      const count = days[index]!.count;
      return { count, backgroundColor: scheduleDayBackground(count, roomCapacity),
        label: t("{{v0}} · Reservations: {{v1}}", { v0: displayDate(date), v1: count }) };
    }} /> : null}
    {view !== "day" && <Text accessibilityRole="header" style={uiStyles.h3}>
      {displayDate(day, { weekday: "long", day: "numeric", month: "long", year: "numeric" })}
    </Text>}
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
          {items.map((stay, index) => <ScheduleEntry key={stay.id} stay={stay}
            divider={index > 0} onOpenStay={onOpenStay} />)}
        </View>
      </View> : null;
    })}
  </>;
}

function ScheduleEntry({ stay, divider, onOpenStay }: StayNavigation & {
  stay: ScheduledStay; divider: boolean;
}) {
  const { id, guestName, reservationNumber, checkIn, checkOut, roomName, pricing } = stay;
  const detail = `${roomName || t("Room unspecified")} · ${displayDate(checkIn)} – ${displayDate(checkOut)}`;
  const price = pricing ? formatStayPricing(pricing) : null;
  const amounts = price ? [price.total, price.paid, price.due] : [];
  const label = [`${guestName} #${reservationNumber}`, detail, price?.heading ?? t("Price unavailable"),
    ...(price?.charges ?? []).flatMap((row) => [`${row.label} ${row.amount}`, row.calculation, row.description]),
    ...amounts.map((row) => `${row.label} ${row.amount}`), price?.quotedDeposit, price?.paid.description].filter(Boolean).join(" · ");
  return <DetailLink kind="scheduleItem" id={id} onOpen={() => onOpenStay(id)} label={label}
    style={({ pressed }) => [styles.entry, divider && styles.divider, pressed && styles.pressed]}>
    <View style={styles.content}>
      <View style={styles.info}>
        <Text style={styles.guest}>{guestName} <Text style={styles.number}>#{reservationNumber}</Text></Text>
        <Text style={styles.detail}>{detail}</Text>
      </View>
      {price ? <>
        <View style={styles.breakdown}>
          <Text style={styles.amountLabel}>{price.heading}</Text>
          {price.charges.map((row, index) => <View key={index}>
            <View style={styles.charge}>
              <Text style={styles.chargeLabel}>{row.label}</Text>
              <Text style={styles.amount}>{row.amount}</Text>
            </View>
            {row.calculation ? <Text style={styles.amountLabel}>{row.calculation}</Text> : null}
            {row.description ? <Text style={styles.amountLabel}>{row.description}</Text> : null}
          </View>)}
        </View>
        <View style={styles.pricing}>
          <View style={styles.amounts}>
            {amounts.map((row) => <View key={row.label} style={styles.column}>
              <Text style={styles.amountLabel}>{row.label}</Text>
              <Text style={[styles.amount, row === price.due && styles.due]}>{row.amount}</Text>
            </View>)}
          </View>
          {price.quotedDeposit ? <Text style={styles.amountLabel}>{price.quotedDeposit}</Text> : null}
          {price.paid.description ? <Text style={styles.amountLabel}>{price.paid.description}</Text> : null}
        </View>
      </> : <Text style={styles.detail}>{t("Price unavailable")}</Text>}
    </View>
    <ChevronRight size={18} color={theme.colors.textMuted} />
  </DetailLink>;
}

const styles = StyleSheet.create({
  pressed: { opacity: 0.7 },
  section: { gap: 10, paddingBottom: 4 },
  groupTitle: { flexDirection: "row", alignItems: "center", gap: 8 },
  label: { ...theme.typography.bodyMedium, color: theme.colors.text },
  list: { ...uiStyles.card, paddingVertical: 0 },
  entry: { flexDirection: "row", alignItems: "center", paddingVertical: 16, gap: 12 },
  divider: { borderTopWidth: 1, borderTopColor: theme.colors.border },
  content: { flex: 1, flexDirection: "row", flexWrap: "wrap", alignItems: "center", columnGap: theme.spacing[6], rowGap: theme.spacing[3] },
  info: { flexBasis: 220, flexGrow: 1, flexShrink: 1, gap: 4 },
  breakdown: { flexBasis: 260, flexGrow: 1, flexShrink: 1, maxWidth: 400, gap: theme.spacing[1] },
  charge: { flexDirection: "row", flexWrap: "wrap", justifyContent: "space-between", gap: theme.spacing[2] },
  chargeLabel: { ...theme.typography.bodySmall, color: theme.colors.text, flexShrink: 1 },
  pricing: { flexBasis: 340, flexGrow: 1, flexShrink: 1, maxWidth: 400, gap: theme.spacing[1] },
  amounts: { flexDirection: "row", flexWrap: "wrap", justifyContent: "space-between", gap: theme.spacing[1] },
  column: { minWidth: "28%" },
  amountLabel: { ...theme.typography.caption, color: theme.colors.textSecondary },
  amount: { ...theme.typography.button, color: theme.colors.text, fontVariant: ["tabular-nums"] },
  due: { color: theme.colors.actionPressed },
  guest: { ...theme.typography.bodyMedium, color: theme.colors.text },
  number: { ...theme.typography.bodySmall, color: theme.colors.textMuted },
  detail: { ...theme.typography.bodySmall, color: theme.colors.textSecondary },
});
