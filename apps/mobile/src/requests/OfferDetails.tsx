import { locale, t } from "../i18n";
import { useState, type ReactNode } from "react";
import { StyleSheet, Text, View } from "react-native";
import { CalendarDays, ChevronDown, ChevronUp, Info, ReceiptText, Tag, Users, Utensils, type LucideIcon } from "lucide-react-native";
import type { OfferQuote, ReservationOffer } from "@hotel/contracts";
import { theme } from "@hotel/design";
import { copyFor, guestBoardLabel, offerPriceBreakdown, type OfferPriceRow } from "@hotel/templates";
import type { HotelRequest } from "../api/types";
import { formatStayPricing, stayPricingForRequest } from "../calendar/stay-pricing";
import { Pressable } from "../monitoring/Pressable";
import { offerMoney } from "./offer-format";

export function OfferDetails({ offer }: { offer: ReservationOffer | OfferQuote }) {
  const language = locale();
  const copy = copyFor(language);
  const { charges, total, payments } = offerPriceBreakdown(offer, language);
  const occupancy = offer.occupancy;
  const board = offer.mealPlan ? `${offer.mealPlan} · ${guestBoardLabel(offer.mealPlan, language)}` : t("Board needed");
  return <View style={styles.content}>
    {offer.checkIn && offer.checkOut ? <DetailGroup icon={CalendarDays}>
      <Text selectable style={styles.body}>{offer.checkIn} — {offer.checkOut} · {copy.nights((Date.parse(offer.checkOut) - Date.parse(offer.checkIn)) / 86_400_000)}</Text>
    </DetailGroup> : null}
    <DetailGroup icon={Utensils}><Text style={styles.body}>{board}</Text></DetailGroup>
    {occupancy ? <DetailGroup icon={Users}>
      <Text style={styles.body}>
        {copy.adults(occupancy.adults)}
        {occupancy.childAges.length ? ` · ${copy.children(occupancy.childAges.length)} (${copy.ages(occupancy.childAges.join(", "))})` : null}
      </Text>
    </DetailGroup> : null}
    <DetailGroup icon={Tag}>
      <Text style={styles.body}>{offer.planName}</Text>
      {offer.description ? <Text selectable style={styles.hint}>{offer.description}</Text> : null}
    </DetailGroup>
    {offer.note ? <View style={styles.note}><Text style={styles.strong}>{t("Guest note")}</Text><Text selectable style={styles.body}>{offer.note}</Text></View> : null}
    <View style={styles.pricing}>
      <PriceBreakdown charges={charges} />
      <PriceRow row={total} total />
      {payments.map((payment) => <PriceRow key={payment.label} row={payment} />)}
    </View>
    {offer.cancellationPolicy?.trim() ? <CancellationPolicy policy={offer.cancellationPolicy} /> : null}
  </View>;
}

export function StayPriceDetails({ request }: { request: HotelRequest }) {
  const pricing = stayPricingForRequest(request);
  if (!pricing) return <Text style={styles.hint}>{t("Price unavailable")}</Text>;
  const offer = request.offers?.find(({ status }) => status === "accepted");
  const charges = offer ? offerPriceBreakdown(offer, locale()).charges : [];
  const { total, paid, due } = formatStayPricing(pricing);
  return <View style={styles.pricing}>
    <PriceBreakdown charges={charges} />
    <PriceRow row={total} />
    <PriceRow row={paid} />
    {!pricing.depositPaidAt && offer?.depositCents ? <Text selectable style={styles.quotedDeposit}>
      {t("Quoted deposit")} · {offerMoney(offer.depositCents, pricing.currency)}
    </Text> : null}
    <PriceRow row={due} total />
  </View>;
}

function PriceBreakdown({ charges }: { charges: OfferPriceRow[] }) {
  return <>
    <View style={styles.heading}>
      <ReceiptText aria-hidden size={theme.controls.actionIconSize} color={theme.colors.action} />
      <Text accessibilityRole="header" style={styles.title}>{copyFor(locale()).priceBreakdown}</Text>
    </View>
    {charges.map((charge, index) => <PriceRow key={`${charge.label}:${index}`} row={charge} />)}
  </>;
}

function DetailGroup({ icon: Icon, children }: { icon: LucideIcon; children: ReactNode }) {
  return <View style={styles.detailGroup}>
    <View style={styles.detailIcon}>
      <Icon aria-hidden size={theme.controls.helperIconSize} color={theme.colors.textMuted} />
    </View>
    <View style={styles.detailContent}>{children}</View>
  </View>;
}

function PriceRow({ row: { label, amount, calculation, description }, total = false }: { row: OfferPriceRow; total?: boolean }) {
  return <View style={[styles.priceRow, total && styles.total]}>
    <View style={styles.row}>
      <Text style={[total ? styles.title : styles.strong, styles.grow]}>{label}</Text>
      <Text selectable style={[styles.amount, total && styles.price]}>{amount}</Text>
    </View>
    {calculation ? <Text selectable style={styles.hint}>{calculation}</Text> : null}
    {description ? <Text selectable style={styles.hint}>{description}</Text> : null}
  </View>;
}

function CancellationPolicy({ policy }: { policy: string }) {
  const [expanded, setExpanded] = useState(false);
  const Chevron = expanded ? ChevronUp : ChevronDown;
  return <View>
    <Pressable signalAction="ui.OfferDetails.togglePolicy.press" signalPlacement="OfferDetails.togglePolicy"
      accessibilityRole="button" accessibilityState={{ expanded }} aria-expanded={expanded}
      onPress={() => setExpanded(!expanded)} style={[styles.heading, styles.policyToggle]}>
      <Info aria-hidden size={theme.controls.helperIconSize} color={theme.colors.textMuted} />
      <Text style={[styles.strong, styles.grow]}>{t("Cancellation policy")}</Text>
      <Chevron aria-hidden size={18} color={theme.colors.textMuted} />
    </Pressable>
    {expanded ? <Text selectable style={styles.body}>{policy}</Text> : null}
  </View>;
}

const styles = StyleSheet.create({
  content: { gap: theme.spacing[2] },
  body: { ...theme.typography.bodySmall, color: theme.colors.text },
  hint: { ...theme.typography.caption, color: theme.colors.textSecondary },
  quotedDeposit: { ...theme.typography.caption, color: theme.colors.textSecondary, paddingVertical: theme.spacing[2] },
  strong: { ...theme.typography.bodySmallMedium, color: theme.colors.text },
  detailGroup: { flexDirection: "row", gap: theme.spacing[2] },
  detailIcon: { height: theme.typography.bodySmall.lineHeight, justifyContent: "center" },
  detailContent: { flex: 1, minWidth: 0, gap: theme.spacing[2] },
  note: { gap: theme.spacing[1] },
  pricing: { borderTopWidth: 1, borderColor: theme.colors.border, marginTop: theme.spacing[2], paddingTop: theme.spacing[3] },
  heading: { flexDirection: "row", alignItems: "center", gap: theme.spacing[2] },
  title: { ...theme.typography.bodyMedium, color: theme.colors.text, flexShrink: 1 },
  priceRow: { gap: theme.spacing[1], paddingVertical: theme.spacing[2], borderBottomWidth: 1, borderColor: theme.colors.border },
  row: { flexDirection: "row", gap: theme.spacing[3], alignItems: "center", justifyContent: "space-between" },
  grow: { flex: 1, minWidth: 0 },
  amount: { ...theme.typography.button, fontVariant: ["tabular-nums"], color: theme.colors.text },
  total: { backgroundColor: theme.colors.actionTint, paddingHorizontal: theme.spacing[2], borderBottomWidth: 0 },
  price: { ...theme.typography.h3 },
  policyToggle: { minHeight: theme.controls.minTarget },
});
