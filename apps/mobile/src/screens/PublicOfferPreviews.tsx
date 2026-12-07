import { useMemo, useState } from "react";
import { StyleSheet, Text, View } from "react-native";
import type { TemplateLanguage } from "@hotel/contracts";
import { theme } from "@hotel/design";
import { publicOfferPreviewPages, publicOfferPreviewPaymentStates, type PublicOfferPreviewPage, type PublicOfferPreviewPaymentState, type PublicOfferPreviewSelection } from "@hotel/templates";
import type { HotelProfile } from "../api/types";
import { PublicOfferPreview } from "../components/PublicOfferPreview";
import { SelectField } from "../components/SelectField";
import { getLanguage, t } from "../i18n";
import { templateLanguageOptions } from "../i18n/template-languages";

const pageLabels: Record<PublicOfferPreviewPage, string> = {
  offer: "Offer",
  "offer-with-payment": "Offer with payment",
  "approved-offer": "Approved offer",
  "approved-offer-with-payment": "Approved offer with payment",
  expired: "Expired offer",
  revoked: "Revoked offer",
  "test-offer": "Test offer",
  "approved-test-offer": "Approved test offer",
  "staff-preview": "Offer preview link",
  "payment-page": "Standalone payment page",
};

const paymentLabels: Record<PublicOfferPreviewPaymentState, string> = {
  "awaiting-payment": "Awaiting payment",
  "paypal-disabled": "Awaiting payment · PayPal disabled",
  "bank-requested": "Bank transfer requested",
  "nexi-requested": "Nexi payment requested",
  "bank-and-nexi-requested": "Bank transfer and Nexi requested",
  "paypal-pending": "PayPal payment pending",
  "paypal-unavailable": "PayPal temporarily unavailable",
  paid: "Deposit paid",
  expired: "Payment link expired",
};

export function PublicOfferPreviews({ hotel, demo }: { hotel: HotelProfile; demo: boolean }) {
  const [page, setPage] = useState<PublicOfferPreviewPage>("offer");
  const [paymentState, setPaymentState] = useState<PublicOfferPreviewPaymentState>("awaiting-payment");
  const [bookingFinalised, setBookingFinalised] = useState(false);
  const [chosenLanguage, setLanguage] = useState<TemplateLanguage>(getLanguage);
  const approved = page === "approved-offer" || page === "approved-offer-with-payment";
  const hasPaymentStates = page === "approved-offer-with-payment" || page === "payment-page";
  const allGuestLanguages = approved || page === "approved-test-offer" || page === "payment-page";
  const language = allGuestLanguages || chosenLanguage === "it" || chosenLanguage === "en" ? chosenLanguage : getLanguage();
  const selection = useMemo<PublicOfferPreviewSelection>(() => ({ page, paymentState, language, bookingFinalised }),
    [page, paymentState, language, bookingFinalised]);
  const languageOptions = templateLanguageOptions().filter(({ value }) => allGuestLanguages || value === "en" || value === "it");
  const title = t(pageLabels[page]);

  return <View style={styles.section}>
    <Text style={styles.help}>{t("Previews use sample stays. Booking and payment actions are disabled.")}</Text>
    <View style={styles.fields}>
      <View style={styles.field}>
        <SelectField label={t("Guest page")} value={page}
          options={publicOfferPreviewPages.map((value) => ({ value, label: t(pageLabels[value]) }))}
          onChange={(value) => setPage(value as PublicOfferPreviewPage)} />
      </View>
      <View style={styles.field}>
        <SelectField label={t("Guest page language")} value={language} options={languageOptions}
          onChange={(value) => setLanguage(value as TemplateLanguage)} />
      </View>
      {hasPaymentStates ? <View style={styles.field}>
        <SelectField label={t("Payment status")} value={paymentState}
          options={publicOfferPreviewPaymentStates.map((value) => ({ value, label: t(paymentLabels[value]) }))}
          onChange={(value) => setPaymentState(value as PublicOfferPreviewPaymentState)} />
      </View> : null}
      {approved ? <View style={styles.field}>
        <SelectField label={t("Booking status")} value={bookingFinalised ? "confirmed" : "pending"}
          options={[
            { value: "pending", label: t("Awaiting hotel confirmation") },
            { value: "confirmed", label: t("Booking confirmed") },
          ]} onChange={(value) => setBookingFinalised(value === "confirmed")} />
      </View> : null}
    </View>
    <PublicOfferPreview selection={selection} title={title} hotel={hotel} demo={demo} onLanguageChange={setLanguage} />
  </View>;
}

const styles = StyleSheet.create({
  section: { gap: theme.spacing[4] },
  help: { ...theme.typography.bodySmall, color: theme.colors.textSecondary },
  fields: { flexDirection: "row", flexWrap: "wrap", gap: theme.spacing[3] },
  field: { flexGrow: 1, flexBasis: 185, minWidth: 0 },
});
