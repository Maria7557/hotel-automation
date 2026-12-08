import { locale, t, translateLabel } from "../i18n";
import type { ReactNode } from "react";
import { StyleSheet, Text, View } from "react-native";
import { CalendarDays, PackagePlus, ReceiptText, Tag, Users, Utensils, type LucideIcon } from "lucide-react-native";
import type { OfferQuote, ReservationOffer } from "@hotel/contracts";
import { theme } from "@hotel/design";
import { boardLabel, offerAccommodationLines } from "@hotel/templates";
import { extraChargeLabels, offerMoney } from "./offer-format";

export function OfferDetails({ offer }: { offer: ReservationOffer | OfferQuote }) {
  const occupancy = offer.occupancy;
  const accommodation = offerAccommodationLines(offer, locale());
  const board = offer.mealPlan ? boardLabel(offer.mealPlan, locale()) : t("Board needed");
  const extras = offer.extras ?? [];
  const discount = offer.discountCents ?? 0;
  const rateDiscount = offer.rateDiscountCents ?? 0;
  return <View style={styles.content}>
    {offer.checkIn && offer.checkOut ? <DetailGroup icon={CalendarDays}>
      <Text selectable style={styles.body}>{offer.checkIn} — {offer.checkOut} · {t("{{count}} night", { count: (Date.parse(offer.checkOut) - Date.parse(offer.checkIn)) / 86_400_000 })}</Text>
    </DetailGroup> : null}
    <DetailGroup icon={Utensils}><Text style={styles.body}>{board}</Text></DetailGroup>
    {occupancy ? <DetailGroup icon={Users}>
      <Text style={styles.body}>
        {t("{{v0}} adults", { v0: occupancy.adults })}
        {occupancy.childAges.length ? t(" · children aged {{v0}}", { v0: occupancy.childAges.join(", ") }) : null}
      </Text>
    </DetailGroup> : null}
    <DetailGroup icon={Tag}>
      <Text style={styles.body}>{offer.planName}</Text>
      {offer.description ? <Text selectable style={styles.hint}>{offer.description}</Text> : null}
    </DetailGroup>
    {accommodation.length ? <DetailGroup icon={ReceiptText}>
      <Text accessibilityRole="header" style={styles.strong}>{t("Price breakdown")}</Text>
      {accommodation.map(({ label, cents, calculation }) => <View key={`${label}:${calculation ?? cents}`} style={styles.extra}>
        <PriceRow label={label} cents={cents} currency={offer.currency} />
        {calculation ? <Text selectable style={styles.hint}>{calculation}</Text> : null}
      </View>)}
    </DetailGroup> : null}
    <DetailGroup icon={PackagePlus}>
      {extras.length ? extras.map((extra) => <View key={extra.id} style={styles.extra}>
        <PriceRow label={extra.name} cents={extra.totalCents} currency={offer.currency} />
        <Text style={styles.hint}>{offerMoney(extra.unitPriceCents, offer.currency)} · {translateLabel(extraChargeLabels[extra.chargeMode])} · ×{extra.quantity}</Text>
        {extra.description ? <Text style={styles.hint}>{extra.description}</Text> : null}
      </View>) : <Text style={[styles.hint, styles.emptyExtras]}>{t("Extras: none selected")}</Text>}
    </DetailGroup>
    {offer.discountPercent || rateDiscount ? <>
      <PriceRow label={t("Subtotal")} cents={offer.totalCents + discount} currency={offer.currency} />
      {rateDiscount > 0 ? <PriceRow label={t("Discount")} cents={-rateDiscount} currency={offer.currency} /> : null}
      {offer.discountPercent ? <PriceRow label={t("Discount ({{v0}}%)", { v0: offer.discountPercent })} cents={rateDiscount - discount} currency={offer.currency} /> : null}
    </> : null}
    <View style={styles.total}><Text style={styles.strong}>{t("Total stay")}</Text><Text selectable style={styles.price}>{offerMoney(offer.totalCents, offer.currency)}</Text></View>
    {offer.depositPercent !== undefined ? <PriceRow label={t("Deposit ({{v0}}%)", { v0: offer.depositPercent })} cents={offer.depositCents ?? 0} currency={offer.currency} /> : null}
    {offer.note ? <View style={styles.extra}><Text style={styles.strong}>{t("Guest note")}</Text><Text selectable style={styles.body}>{offer.note}</Text></View> : null}
  </View>;
}
function DetailGroup({ icon: Icon, children }: { icon: LucideIcon; children: ReactNode }) {
  return <View style={styles.detailGroup}>
    <View style={styles.detailIcon}>
      <Icon aria-hidden size={theme.controls.helperIconSize} color={theme.colors.textMuted} />
    </View>
    <View style={styles.detailContent}>{children}</View>
  </View>;
}
function PriceRow({ label, cents, currency }: { label: string; cents: number; currency: string }) {
  return <View style={styles.row}><Text style={[styles.body, styles.grow]}>{label}</Text><Text selectable style={styles.body}>{offerMoney(cents, currency)}</Text></View>;
}
const styles = StyleSheet.create({
  content: { gap: theme.spacing[2] }, body: { ...theme.typography.bodySmall, color: theme.colors.text }, hint: { ...theme.typography.caption, color: theme.colors.textSecondary }, strong: { ...theme.typography.bodySmallMedium, color: theme.colors.text },
  detailGroup: { flexDirection: "row", gap: theme.spacing[2] },
  detailIcon: { height: theme.typography.bodySmall.lineHeight, justifyContent: "center" },
  detailContent: { flex: 1, minWidth: 0, gap: theme.spacing[2] },
  emptyExtras: { lineHeight: theme.typography.bodySmall.lineHeight },
  price: { ...theme.typography.h3, color: theme.colors.text }, row: { flexDirection: "row", gap: theme.spacing[3], justifyContent: "space-between" }, grow: { flex: 1 }, extra: { gap: theme.spacing[1] }, total: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: theme.spacing[3], borderTopWidth: 1, borderColor: theme.colors.border, paddingTop: theme.spacing[3], marginTop: theme.spacing[2] },
});
