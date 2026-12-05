import { locale, t, translateLabel } from "../i18n";
import { StyleSheet, Text, View } from "react-native";
import type { OfferQuote, ReservationOffer } from "@hotel/contracts";
import { theme } from "@hotel/design";
import { boardLabel, offerAccommodationLines } from "@hotel/templates";
import { extraChargeLabels, offerMoney } from "./offer-format";

export function OfferDetails({ offer }: { offer: ReservationOffer | OfferQuote }) {
  const occupancy = offer.occupancy;
  const accommodation = offerAccommodationLines(offer, locale());
  const board = offer.mealPlan ? boardLabel(offer.mealPlan, locale()) : t("Board needed");
  return <View style={styles.content}>
    {offer.checkIn && offer.checkOut ? <Text selectable style={styles.body}>{offer.checkIn} — {offer.checkOut} · {t("{{count}} night", { count: (Date.parse(offer.checkOut) - Date.parse(offer.checkIn)) / 86_400_000 })}</Text> : null}
    <Text style={styles.body}>
      {board}
      {occupancy ? ` ${t("{{v0}} adults", { v0: occupancy.adults })}` : null}
      {occupancy?.childAges.length ? t(" · children aged {{v0}}", { v0: occupancy.childAges.join(", ") }) : null}
    </Text>
    <Text style={styles.body}>{offer.planName}</Text>
    {offer.description ? <Text selectable style={styles.hint}>{offer.description}</Text> : null}
    {accommodation.length ? <Text style={styles.strong}>{t("Price breakdown")}</Text> : null}
    {accommodation.map(({ label, cents, calculation }) => <View key={`${label}:${calculation ?? cents}`} style={styles.extra}>
      <PriceRow label={label} cents={cents} currency={offer.currency} />
      {calculation ? <Text selectable style={styles.hint}>{calculation}</Text> : null}
    </View>)}
    {(offer.extras ?? []).map((extra) => <View key={extra.id} style={styles.extra}>
      <PriceRow label={extra.name} cents={extra.totalCents} currency={offer.currency} />
      <Text style={styles.hint}>{offerMoney(extra.unitPriceCents, offer.currency)} · {translateLabel(extraChargeLabels[extra.chargeMode])} · ×{extra.quantity}</Text>
      {extra.description ? <Text style={styles.hint}>{extra.description}</Text> : null}
    </View>)}
    {!offer.extras?.length ? <Text style={styles.hint}>{t("Extras: none selected")}</Text> : null}
    {offer.discountPercent ? <>
      <PriceRow label={t("Subtotal")} cents={offer.totalCents + (offer.discountCents ?? 0)} currency={offer.currency} />
      <PriceRow label={t("Discount ({{v0}}%)", { v0: offer.discountPercent })} cents={-(offer.discountCents ?? 0)} currency={offer.currency} />
    </> : null}
    <View style={styles.total}><Text style={styles.strong}>{t("Total stay")}</Text><Text selectable style={styles.price}>{offerMoney(offer.totalCents, offer.currency)}</Text></View>
    {offer.depositPercent !== undefined ? <PriceRow label={t("Deposit ({{v0}}%)", { v0: offer.depositPercent })} cents={offer.depositCents ?? 0} currency={offer.currency} /> : null}
    {offer.cancellationPolicy ? <View style={styles.extra}><Text style={styles.strong}>{t("Cancellation policy")}</Text><Text selectable style={styles.hint}>{offer.cancellationPolicy}</Text></View> : null}
    {offer.note ? <View style={styles.extra}><Text style={styles.strong}>{t("Guest note")}</Text><Text selectable style={styles.body}>{offer.note}</Text></View> : null}
  </View>;
}
function PriceRow({ label, cents, currency }: { label: string; cents: number; currency: string }) {
  return <View style={styles.row}><Text style={[styles.body, styles.grow]}>{label}</Text><Text selectable style={styles.body}>{offerMoney(cents, currency)}</Text></View>;
}
const styles = StyleSheet.create({
  content: { gap: theme.spacing[2] }, body: { ...theme.typography.bodySmall, color: theme.colors.text }, hint: { ...theme.typography.caption, color: theme.colors.textSecondary }, strong: { ...theme.typography.bodySmallMedium, color: theme.colors.text },
  price: { ...theme.typography.h3, color: theme.colors.text }, row: { flexDirection: "row", gap: theme.spacing[3], justifyContent: "space-between" }, grow: { flex: 1 }, extra: { gap: theme.spacing[1] }, total: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: theme.spacing[3], borderTopWidth: 1, borderColor: theme.colors.border, paddingTop: theme.spacing[3], marginTop: theme.spacing[2] },
});
