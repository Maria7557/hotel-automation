import { StyleSheet, Text, View } from "react-native";
import { Check, Send } from "lucide-react-native";
import { theme } from "@hotel/design";
import type { HotelRequest } from "../api/types";
import { t } from "../i18n";
import { Button } from "./ui";

export const PAYMENT_LINK_POLL_INTERVAL_MS = 3_000;

export function paymentLinkQueued(request: Pick<HotelRequest, "paymentLinkChannels"> | null) {
  const { email, whatsapp } = request?.paymentLinkChannels ?? {};
  return email === "scheduled" || email === "processing" || whatsapp === "scheduled" || whatsapp === "processing";
}

export function PaymentLinkActions({ request, busy, onMarkSent, onSend }: {
  request: HotelRequest;
  busy: boolean;
  onMarkSent: () => void;
  onSend: () => void;
}) {
  const { email, whatsapp } = request.paymentLinkChannels ?? {};
  const queued = paymentLinkQueued(request);
  const retryable = email === "failed" || whatsapp === "failed";
  const needsReview = email === "unknown" || whatsapp === "unknown";
  return <View style={styles.container}>
    <View style={styles.actions}>
      <Button signalAction="ui.PaymentLinkActions.onMarkSent.press" signalPlacement="PaymentLinkActions.onMarkSent" variant="secondary" icon={Check}
        accessibilityHint={t("Records a payment link you sent manually.")}
        disabled={busy || queued || Boolean(request.paymentLinkSentAt)} onPress={onMarkSent}>
        {t("Mark payment link as sent")}
      </Button>
      <Button signalAction="ui.PaymentLinkActions.onSend.press" signalPlacement="PaymentLinkActions.onSend" icon={Send}
        accessibilityHint={t("Sends the payment page to the guest by email and WhatsApp when available.")}
        disabled={busy || queued || (needsReview && !retryable)} onPress={onSend}>
        {t(retryable ? "Retry payment link delivery" : "Send payment link")}
      </Button>
    </View>
    <PaymentLinkDeliveryStatus request={request} />
  </View>;
}

export function PaymentLinkDeliveryStatus({ request }: { request: HotelRequest }) {
  const { email, whatsapp } = request.paymentLinkChannels ?? {};
  const pendingChannels = [
    email === "scheduled" || email === "processing" ? t("Email") : null,
    whatsapp === "scheduled" || whatsapp === "processing" ? "WhatsApp" : null,
  ].filter(Boolean).join(" · ");
  return <>
    {pendingChannels ? <Text accessibilityLiveRegion="polite" style={styles.status}>{request.paymentLinkSentAt
      ? t("Payment link delivery pending on {{v0}}.", { v0: pendingChannels })
      : t("Payment link queued for delivery.")}</Text> : null}
    {email === "failed" || whatsapp === "failed" ? <Text accessibilityLiveRegion="polite" style={styles.status}>{t("Payment link delivery failed on {{v0}}.", { v0: [
      email === "failed" ? t("Email") : null, whatsapp === "failed" ? "WhatsApp" : null,
    ].filter(Boolean).join(" · ") })}</Text> : null}
    {email === "unknown" || whatsapp === "unknown" ? <Text accessibilityLiveRegion="polite" style={styles.status}>{t("Check the channel before sending another payment link. The delivery result is unknown.")}</Text> : null}
  </>;
}

const styles = StyleSheet.create({
  container: { marginTop: theme.spacing[2], gap: theme.spacing[2] },
  actions: { flexDirection: "row", flexWrap: "wrap", gap: theme.spacing[2] },
  status: { ...theme.typography.caption, color: theme.colors.textSecondary },
});
