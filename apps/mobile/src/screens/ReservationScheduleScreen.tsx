import { useRef, useState, type ComponentRef } from "react";
import { ScrollView, StyleSheet, Text, useWindowDimensions, View, type PressableStateCallbackType } from "react-native";
import { ArrowLeft, ArrowRight, BedDouble, LogIn, LogOut, Settings } from "lucide-react-native";
import { theme } from "@hotel/design";
import type { ScheduledStay } from "@hotel/contracts";
import { apiClient } from "../api/client";
import { CalendarIconButton } from "../calendar/CalendarMenu";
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

const pricingWidth = 336;

function Agenda({ calendar, stays, searching, types, onOpenStay }: StayNavigation & {
  calendar: CalendarDaysProps; stays: ScheduledStay[]; searching: boolean; types: StayType[];
}) {
  const { width } = useWindowDimensions();
  const pricePages = useRef<Partial<Record<StayType, ComponentRef<typeof ScrollView> | null>>>({});
  const swipePrices = width < 720;
  const compact = width - (swipePrices ? 0 : pricingWidth) < 520;
  const { day, dates, view } = calendar;
  const days = dates.map((date) => scheduleForDay(stays, date, types));
  const { groups, count } = days[dates.indexOf(day)]!;
  return <>
    {view !== "day" ? <CalendarGrid calendar={calendar} summary={(date, index) => {
      const count = days[index]!.count;
      return { count, label: t("{{v0}} · Reservations: {{v1}}", { v0: displayDate(date), v1: count }) };
    }} /> : null}
    {view !== "day" && <Text accessibilityRole="header" style={[uiStyles.h3, styles.dateHeading]}>
      {displayDate(day, { weekday: "long", day: "numeric", month: "long", year: "numeric" })}
    </Text>}
    {!count ? <EmptyState title={t("No scheduled stays")}
      description={searching ? t("No stays match your search on this date.")
        : types.length ? t("No stays match the selected types on this date.") : t("There are no arrivals, stays or departures on this date.")} /> : null}
    {sections.map(({ title, icon: Icon }) => {
      const items = groups[title];
      if (!items.length) return null;
      const section = <View key={title} style={styles.section}>
        <View style={styles.groupTitle}>
          <Icon size={18} color={theme.colors.action} />
          <Text style={styles.label}>{t(title)} · {items.length}</Text>
          {swipePrices && <Pressable signalPlacement="Schedule.prices" accessibilityRole="button"
            style={styles.showPrices} onPress={() => pricePages.current[title]?.scrollToEnd()}>
            <Text style={styles.priceLink}>{t("Price breakdown")}</Text>
            <ArrowRight size={16} color={theme.colors.action} />
          </Pressable>}
          <View style={[styles.pricing, swipePrices && styles.pricePage]}>
            {swipePrices && <Pressable signalPlacement="Schedule.stays" accessibilityRole="button"
              accessibilityLabel={t("Stay details")} onPress={() => pricePages.current[title]?.scrollTo({ x: 0 })}
              style={styles.back}><ArrowLeft size={16} color={theme.colors.action} /></Pressable>}
            <Text numberOfLines={1} style={[styles.column, styles.amountLabel]}>{t("Final price")}</Text>
            <Text numberOfLines={1} style={[styles.column, styles.amountLabel]}>{t("Paid")}</Text>
            <Text numberOfLines={1} style={[styles.column, styles.amountLabel, styles.dueColumn]}>{t("Pay at check-in")}</Text>
          </View>
        </View>
        {items.map((stay) => <ScheduleEntry key={stay.id} stay={stay}
          compact={compact} swipePrices={swipePrices} onOpenStay={onOpenStay} />)}
      </View>;
      // On phones, swipe each group together so prices stay under their headings.
      return swipePrices
        ? <ScrollView key={title} ref={(node) => { pricePages.current[title] = node; }} horizontal contentContainerStyle={styles.pages}>{section}</ScrollView>
        : section;
    })}
  </>;
}

function ScheduleEntry({ stay, compact, swipePrices, onOpenStay }: StayNavigation & {
  stay: ScheduledStay; compact: boolean; swipePrices: boolean;
}) {
  const { id, guestName, reservationNumber, checkIn, checkOut, roomName, pricing } = stay;
  const room = roomName || t("Room unspecified");
  const dates = compact && checkIn.slice(0, 7) === checkOut.slice(0, 7)
    ? `${displayDate(checkIn, { day: "numeric" })}–${displayDate(checkOut)}`
    : `${displayDate(checkIn)} – ${displayDate(checkOut)}`;
  const price = pricing ? formatStayPricing(pricing) : null;
  const amounts = price ? [price.total, price.paid, price.due] : [];
  const unavailable = !price ? t("Price unavailable") : null;
  const details = [
    ...(price?.charges ?? []).map((row) => [row.label, row.amount, row.calculation, row.description].filter(Boolean).join(" ")),
    price?.quotedDeposit, price?.paid.description,
  ].filter(Boolean).join(" · ");
  const label = [`${guestName} #${reservationNumber}`, room, dates, unavailable, details,
    ...amounts.map((row) => `${row.label} ${row.amount}`)].filter(Boolean).join(" · ");
  return <DetailLink kind="scheduleItem" id={id} onOpen={() => onOpenStay(id)} label={label}
    style={({ pressed, hovered }: PressableStateCallbackType & { hovered?: boolean }) =>
      [styles.entry, swipePrices && styles.touchEntry,
        hovered && styles.hovered, pressed && styles.pressed]}>
    <View style={styles.info}>
      <View style={styles.guest}>
        <Text numberOfLines={1} style={styles.name}>{guestName}</Text>
        <Text numberOfLines={1} style={styles.number}>#{reservationNumber}</Text>
      </View>
      <Text numberOfLines={1} style={[styles.detail, styles.room, compact && styles.small]}>{room}</Text>
      <Text numberOfLines={1} style={[styles.detail, compact ? styles.small : styles.dates]}>{dates}</Text>
    </View>
    <View style={[styles.priceDetails, swipePrices && styles.pricePage]}>
      <View style={styles.totals}>
        {swipePrices && <Text numberOfLines={1} style={styles.reference}>#{reservationNumber}</Text>}
        {amounts.map((row) => <Text key={row.label} numberOfLines={1}
          style={[styles.column, styles.amount, row === price?.due && [styles.dueColumn, styles.due], compact && styles.small]}>{row.amount}</Text>)}
        {unavailable && <Text numberOfLines={1} style={[styles.detail, styles.column]}>{unavailable}</Text>}
      </View>
      {!!details && <Text style={styles.breakdown}>{details}</Text>}
    </View>
  </DetailLink>;
}

const styles = StyleSheet.create({
  search: { flexGrow: 1, flexBasis: 340, minWidth: 0, maxWidth: "100%" },
  pressed: { opacity: 0.7 },
  dateHeading: { paddingHorizontal: theme.spacing[3] },
  section: { width: "100%", paddingHorizontal: theme.spacing[3] },
  pages: { width: "200%" },
  groupTitle: { flexDirection: "row", alignItems: "center", gap: 8, marginBottom: 4 },
  label: { ...theme.typography.bodyMedium, color: theme.colors.text, flex: 1 },
  entry: { flexDirection: "row", alignItems: "center", minHeight: 32 },
  touchEntry: { minHeight: theme.controls.minTarget },
  hovered: { backgroundColor: theme.colors.actionTint },
  info: { flex: 1, flexDirection: "row", alignItems: "center", gap: 8 },
  guest: { flex: 1.7, maxWidth: 312, flexDirection: "row", alignItems: "center", gap: 4 },
  name: { ...theme.typography.bodySmallMedium, color: theme.colors.text, flexShrink: 1 },
  number: { ...theme.typography.caption, color: theme.colors.textMuted, flexShrink: 0 },
  room: { flex: 1, maxWidth: 248 },
  dates: { width: 128, flexShrink: 0, fontVariant: ["tabular-nums"] },
  detail: { ...theme.typography.bodySmall, color: theme.colors.textSecondary },
  small: { fontSize: theme.typography.caption.fontSize, lineHeight: theme.typography.caption.lineHeight },
  priceDetails: { width: pricingWidth, gap: 2, paddingVertical: 6 },
  totals: { flexDirection: "row", alignItems: "center" },
  breakdown: { ...theme.typography.caption, color: theme.colors.textSecondary, textAlign: "right" },
  pricing: { width: pricingWidth, flexDirection: "row", alignItems: "center" },
  showPrices: { flexDirection: "row", alignItems: "center", gap: 4, minHeight: theme.controls.helperSize },
  priceLink: { ...theme.typography.captionMedium, color: theme.colors.action },
  back: { width: 44, minHeight: theme.controls.helperSize, justifyContent: "center" },
  pricePage: { width: "50%" },
  reference: { ...theme.typography.caption, color: theme.colors.textMuted, width: 44 },
  column: { flex: 1, textAlign: "right" },
  dueColumn: { minWidth: 100 },
  amountLabel: { ...theme.typography.caption, color: theme.colors.textSecondary },
  amount: { ...theme.typography.bodySmall, color: theme.colors.textSecondary, fontVariant: ["tabular-nums"] },
  due: { ...theme.typography.bodySmallMedium, color: theme.colors.actionPressed },
});
