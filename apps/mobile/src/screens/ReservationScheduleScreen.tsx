import { useState } from "react";
import { StyleSheet, Text, useWindowDimensions, View, type PressableStateCallbackType } from "react-native";
import { BedDouble, LogIn, LogOut, Settings } from "lucide-react-native";
import { theme } from "@hotel/design";
import type { ScheduledStay } from "@hotel/contracts";
import { apiClient } from "../api/client";
import { CalendarIconButton } from "../calendar/CalendarMenu";
import { isWeeklyView } from "../calendar/period";
import { scheduleForDay, searchScheduledStays, type StayType } from "../calendar/schedule";
import { formatStayPricing } from "../calendar/stay-pricing";
import { StayTypeFilter } from "../calendar/StayTypeFilter";
import { CalendarGrid } from "../components/CalendarGrid";
import { displayDate } from "../calendar/date-label";
import { StaffCalendar, type CalendarDaysProps, type CalendarProps } from "../components/StaffCalendar";
import { DetailLink } from "../components/DetailLink";
import { Button, EmptyState, Field, uiStyles } from "../components/ui";
import { t } from "../i18n";
import { Pressable } from "../monitoring/Pressable";

type StayNavigation = { onOpenStay: (id: string) => void };

export function ReservationScheduleScreen({ onOpenStay, ...props }: CalendarProps & StayNavigation) {
  const [types, setTypes] = useState<StayType[]>([]);
  const [query, setQuery] = useState("");
  const [settingsOpen, setSettingsOpen] = useState(false);
  return <StaffCalendar {...props} mode="schedule" load={apiClient.getReservationSchedule}
    filters={() => <>
      <StayTypeFilter value={types} onChange={setTypes} />
      <CalendarIconButton icon={Settings} placement="Schedule.settings" label={t("Settings")}
        expanded={settingsOpen} active={!!query.trim()} onPress={() => setSettingsOpen((open) => !open)} />
    </>}
    belowToolbar={() => settingsOpen && <>
      <View style={styles.search}>
        <Field label={t("Search schedule")} value={query} onChangeText={setQuery} autoCorrect={false} autoCapitalize="none"
          returnKeyType="search" placeholder={t("Guest name, room number, category or reservation number")}
          helper={t("Room numbers match the booked category. Search covers the dates in the current view.")} />
      </View>
      {(query || types.length > 0) ? <Button signalPlacement="Schedule.resetFilters" variant="tertiary" size="compact"
        onPress={() => { setQuery(""); setTypes([]); }}>{t("Reset filters")}</Button> : null}
    </>}>
    {({ stays }, calendar) => <Agenda stays={searchScheduledStays(stays, query)} searching={!!query.trim()}
      calendar={calendar} types={types} onOpenStay={onOpenStay} />}
  </StaffCalendar>;
}

const sections = [
  { title: "Arrivals", icon: LogIn },
  { title: "Stay over", icon: BedDouble },
  { title: "Departures", icon: LogOut },
] as const;

function Agenda({ calendar, stays, searching, types, onOpenStay }: StayNavigation & {
  calendar: CalendarDaysProps; stays: ScheduledStay[]; searching: boolean; types: StayType[];
}) {
  const { width } = useWindowDimensions();
  const stacked = width < 960;
  const { day, dates, view } = calendar;
  const days = dates.map((date) => scheduleForDay(stays, date, types));
  const { groups, count } = days[dates.indexOf(day)]!;
  return <>
    {view !== "day" && <View style={isWeeklyView(view) && styles.weekGrid}>
      <CalendarGrid calendar={calendar} scrollMonth compactColumns={view === "twoWeeks" && width < 700} summary={(date, index) => {
        const count = days[index]!.count;
        return { count, label: t("{{v0}} · Reservations: {{v1}}", { v0: displayDate(date), v1: count }) };
      }} />
    </View>}
    {view !== "day" && <Text accessibilityRole="header" style={[uiStyles.h3, styles.dateHeading]}>
      {displayDate(day, { weekday: "long", day: "numeric", month: "long", year: "numeric" })}
    </Text>}
    {!count ? <EmptyState title={t("No scheduled stays")}
      description={searching ? t("No stays match your search on this date.")
        : types.length ? t("No stays match the selected types on this date.") : t("There are no arrivals, stays or departures on this date.")} /> : null}
    {sections.map(({ title, icon: Icon }) => {
      const items = groups[title];
      if (!items.length) return null;
      return <View key={title} style={styles.section}>
        <View style={styles.groupTitle}>
          <Icon size={17} color={theme.colors.action} />
          <Text style={styles.label}>{t(title)}</Text>
          <Text style={styles.badge}>{items.length}</Text>
        </View>
        {items.map((stay) => <ScheduleEntry key={stay.id} stay={stay} stacked={stacked}
          narrow={width < 560} onOpenStay={onOpenStay} />)}
      </View>;
    })}
  </>;
}

function ScheduleEntry({ stay, stacked, narrow, onOpenStay }: StayNavigation & {
  stay: ScheduledStay; stacked: boolean; narrow: boolean;
}) {
  const { id, guestName, reservationNumber, checkIn, checkOut, roomName, pricing } = stay;
  const room = roomName || t("Room unspecified");
  const dates = displayDate(checkIn) + " – " + displayDate(checkOut);
  const price = pricing ? formatStayPricing(pricing) : null;
  const amounts = price ? [price.total, price.paid, price.due] : [];
  const details = [
    ...(price?.charges ?? []).map((row) => [row.label, row.amount, row.calculation, row.description].filter(Boolean).join(" · ")),
    price?.quotedDeposit, price?.paid.description,
  ].filter(Boolean);
  const label = [guestName + " #" + reservationNumber, room, dates, !price && t("Price unavailable"),
    ...amounts.map((row) => row.label + " " + row.amount), ...details].filter(Boolean).join(" · ");
  return <DetailLink kind="scheduleItem" id={id} onOpen={() => onOpenStay(id)} label={label}
    style={({ pressed, hovered }: PressableStateCallbackType & { hovered?: boolean }) =>
      [styles.entry, hovered && styles.hovered, pressed && styles.pressed]}>
    <View style={[styles.summary, !stacked && styles.horizontal]}>
      <View style={[styles.info, !stacked && styles.infoWide, !narrow && styles.horizontal]}>
        <View style={!narrow && styles.field}>
          {!narrow && <Text style={uiStyles.caption}>{t("Guest")}</Text>}
          <View style={styles.guest}>
            <Text style={styles.name}>{guestName}</Text>
            <Text style={styles.reference}>#{reservationNumber}</Text>
          </View>
        </View>
        <View style={!narrow && styles.field}>
          {!narrow && <Text style={uiStyles.caption}>{t("Room")}</Text>}
          <Text style={styles.detail}>{room}</Text>
        </View>
        <View style={!narrow && styles.dateField}>
          {!narrow && <Text style={uiStyles.caption}>{t("Stay dates")}</Text>}
          <Text style={styles.detail}>{dates}</Text>
        </View>
      </View>
      {price ? <View style={[styles.totals, !stacked && styles.totalsWide]}>
        {amounts.map((row) => <View key={row.label} style={styles.amount}>
          <Text style={[uiStyles.caption, styles.right]}>{row.label}</Text>
          <Text style={[styles.value, row === price.due && styles.due]}>{row.amount}</Text>
        </View>)}
      </View> : <Text style={uiStyles.caption}>{t("Price unavailable")}</Text>}
    </View>
    {!!details.length && <View style={styles.breakdown}>
      {details.map((line, index) => <Text key={index} style={styles.note}>{line}</Text>)}
    </View>}
  </DetailLink>;
}

const styles = StyleSheet.create({
  search: { flexGrow: 1, flexBasis: 340, minWidth: 0, maxWidth: "100%" },
  pressed: { opacity: 0.7 },
  weekGrid: { paddingHorizontal: 8 },
  dateHeading: { paddingHorizontal: theme.spacing[3], fontSize: 18 },
  section: { paddingHorizontal: theme.spacing[3], gap: 8 },
  groupTitle: { flexDirection: "row", alignItems: "center", gap: 7 },
  label: { ...theme.typography.bodyMedium, color: theme.colors.text },
  badge: { ...theme.typography.captionMedium, color: theme.colors.onAction, backgroundColor: theme.colors.actionTint,
    paddingHorizontal: 7, paddingVertical: 2, borderRadius: theme.radii.pill },
  entry: { ...uiStyles.card, padding: 0, borderRadius: theme.radii.md, overflow: "hidden" },
  hovered: { borderColor: theme.colors.actionAccent },
  summary: { padding: 14, gap: 14 },
  horizontal: { flexDirection: "row", gap: 16 },
  info: { gap: 4 },
  infoWide: { flex: 1.4 },
  field: { flex: 1, gap: 3, minWidth: 0 },
  dateField: { minWidth: 132, gap: 3 },
  guest: { flexDirection: "row", alignItems: "center", gap: 6 },
  name: { ...theme.typography.button, color: theme.colors.text, flexShrink: 1 },
  reference: { ...theme.typography.captionMedium, color: theme.colors.textMuted },
  detail: { ...theme.typography.bodySmall, color: theme.colors.text },
  totals: { flexDirection: "row", gap: 8, justifyContent: "space-between" },
  totalsWide: { flex: 1, alignSelf: "flex-start", borderLeftWidth: 1, borderLeftColor: theme.colors.border, paddingLeft: 12 },
  amount: { flex: 1, minWidth: 0, gap: 3, justifyContent: "space-between" },
  right: { textAlign: "right" },
  value: { ...theme.typography.bodySmallMedium, color: theme.colors.text, textAlign: "right", fontVariant: ["tabular-nums"] },
  due: { fontFamily: theme.typography.button.fontFamily, color: theme.colors.actionPressed },
  breakdown: { flexDirection: "row", flexWrap: "wrap", columnGap: 24, rowGap: 5, paddingVertical: 9, paddingHorizontal: 14,
    borderTopWidth: 1, borderTopColor: theme.colors.border, backgroundColor: "rgba(35, 57, 82, 0.025)" },
  note: { ...theme.typography.caption, color: theme.colors.textSecondary, maxWidth: "100%" },
});
