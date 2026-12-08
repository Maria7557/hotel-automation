import { RefreshControl } from "../monitoring/controls";
import { monitoredAction } from "../monitoring/actions";
import { Alert, confirmAction } from "../monitoring/dialogs";
import { scopedApiClient } from "../api/client";
import { t, translateLabel } from "../i18n";
import { hasAcceptedOffer } from "../requests/status";
import { useEffect, useState } from "react";
import { ActivityIndicator, Platform, ScrollView, StyleSheet, Text, View } from "react-native";
import { Pressable } from "@/monitoring/Pressable";
import { ArrowLeft, Check, CopyPlus, Plus, Send } from "lucide-react-native";
import { theme } from "@hotel/design";
import { MAX_RESERVATION_OFFERS } from "@hotel/contracts";
import { apiClient } from "@/api/client";
import type { HotelProfile, HotelRequest } from "@/api/types";
import { RequestCard } from "@/components/RequestCard";
import { actionStyles } from "@/components/actionStyles";
import { PAYMENT_LINK_POLL_INTERVAL_MS, PaymentLinkActions, PaymentLinkDeliveryStatus, paymentLinkQueued } from "@/components/PaymentLinkActions";
import { Button, EmptyState, InlineState, uiStyles } from "@/components/ui";
import { ReservationOffers } from "../requests/ReservationOffers";
import { ManualRequestModal } from "../requests/ManualRequestModal";

export function ReservationScreen({ id, hotel, demo, onBack, onOpenClient, onOpenRequest, onOpenMessageTemplate, onChanged }: { id: string; hotel: HotelProfile; demo: boolean; onBack: () => void; onOpenClient: (id: string) => void; onOpenRequest: (id: string) => void; onOpenMessageTemplate: (id: string) => void; onChanged: () => void }) {
  const [request, setRequest] = useState<HotelRequest | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [reload, setReload] = useState(0);
  const [duplicating, setDuplicating] = useState(false);
  const [createOfferSignal, setCreateOfferSignal] = useState(0);
  useEffect(() => {
    let active = true;
    setLoading(true); setError(null);
    void apiClient.getRequest(id, { demo }).then((value) => { if (active) setRequest(value); })
      .catch((e) => { if (active) setError(e instanceof Error ? e.message : t("Could not load request.")); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [id, demo, reload]);
  useEffect(() => {
    const deadline = Date.parse(request?.processingDeadlineAt ?? "");
    if (request?.status !== "new" || !Number.isFinite(deadline)) return;
    const timer = setTimeout(() => setReload((value) => value + 1), Math.max(250, deadline - Date.now() + 50));
    return () => clearTimeout(timer);
  }, [request?.id, request?.status, request?.processingDeadlineAt]);
  const paymentLinkIsQueued = paymentLinkQueued(request);
  const status = request?.status;
  const offerMessagesPending = request?.email.status === "pending" || request?.whatsapp.status === "pending";
  const paymentDeadline = Date.parse(request?.paymentLinkExpiresAt ?? "");
  const paymentLinkExpired = paymentDeadline <= Date.now() && !request?.depositPaidAt && request?.status !== "booked";
  const paymentChannels = Object.values(request?.paymentLinkChannels ?? {});
  const canRetryPayment = request?.status === "completed" && !request.depositPaidAt && paymentChannels.includes("failed");
  useEffect(() => {
    if (!Number.isFinite(paymentDeadline) || paymentLinkExpired || request?.depositPaidAt || request?.status === "booked") return;
    let timer: ReturnType<typeof setTimeout>;
    const check = () => {
      const remaining = paymentDeadline - Date.now();
      if (remaining <= 0) setReload((value) => value + 1);
      else timer = setTimeout(check, Math.min(remaining, 2_147_483_647));
    };
    check();
    return () => clearTimeout(timer);
  }, [paymentDeadline, paymentLinkExpired, request?.depositPaidAt, request?.status]);
  useEffect(() => {
    if ((!paymentLinkIsQueued && !offerMessagesPending) || demo || loading || saving) return;
    let active = true;
    let timer: ReturnType<typeof setTimeout>;
    const interval = paymentLinkIsQueued && status === "payment" ? PAYMENT_LINK_POLL_INTERVAL_MS : 10_000;
    const poll = () => {
      void apiClient.getRequest(id).then((value) => {
        if (!active) return;
        setRequest(value);
        if (value.status !== status) onChanged();
      }).catch(() => undefined).finally(() => {
        if (active) timer = setTimeout(poll, interval);
      });
    };
    timer = setTimeout(poll, interval);
    return () => { active = false; clearTimeout(timer); };
  }, [id, demo, loading, saving, status, paymentLinkIsQueued, offerMessagesPending, onChanged]);
  const [paymentMessage, setPaymentMessage] = useState<string | null>(null);
  const updatePaymentLink = monitoredAction("action.ReservationScreen.updatePaymentLink", "ReservationScreen.updatePaymentLink", async (signalScope, send: boolean) => {
    const apiClient = scopedApiClient(signalScope);
    if (!request) return;
    setSaving(true); setError(null); setPaymentMessage(null);
    try {
      if (send) await apiClient.sendPaymentLink(id, { demo });
      else await apiClient.markPaymentLinkSent(id, { demo });
      setRequest(await apiClient.getRequest(id, { demo }));
      if (send && demo) setPaymentMessage(t("Payment link simulated. No messages were sent."));
      onChanged();
    } catch (error) {
      signalScope.fail(error);
      setError(error instanceof Error ? error.message : t("Could not update the payment link. Try again."));
    }
    finally { setSaving(false); }
  });
  const finaliseBooking = monitoredAction("action.ReservationScreen.finaliseBooking", "ReservationScreen.finaliseBooking", async (signalScope) => {
    setSaving(true); setError(null);
    try {
      setRequest(await scopedApiClient(signalScope).finaliseBooking(id, { demo }));
      onChanged();
    } catch (error) {
      signalScope.fail(error);
      setError("Could not confirm the booking. Try again.");
    } finally { setSaving(false); }
  });
  const confirmBooking = () => {
    const title = t("Confirm this booking?");
    if (Platform.OS === "web") {
      if (confirmAction(title)) void finaliseBooking();
    } else {
      Alert.alert(title, undefined, [
        { text: t("Cancel"), style: "cancel" },
        { text: t("Confirm booking"), onPress: () => void finaliseBooking() },
      ]);
    }
  };
  return <><ScrollView style={uiStyles.screen} contentContainerStyle={styles.content} refreshControl={<RefreshControl signalPlacement="ReservationScreen" refreshing={loading && !!request} onRefresh={() => setReload((value) => value + 1)} tintColor={theme.colors.action} />}>
    <View style={styles.heading}><Pressable signalAction="ui.ReservationScreen.onBack.press" signalPlacement="ReservationScreen.onBack" accessibilityRole="button" accessibilityLabel={t("Back")} onPress={onBack} style={styles.back}><ArrowLeft size={theme.controls.actionIconSize} color={theme.colors.text} /></Pressable><Text selectable accessibilityRole="header" style={styles.title}>{t("Request")}{request ? ` #${request.reservationNumber}` : ""}</Text>{request ? <View style={styles.actions}><Button signalAction="ui.ReservationScreen.setCreateOfferSignal.press" signalPlacement="ReservationScreen.setCreateOfferSignal" variant="create" icon={Plus} disabled={loading || saving || hasAcceptedOffer(request) || (request.offers?.length ?? 0) >= MAX_RESERVATION_OFFERS} onPress={() => setCreateOfferSignal((value) => value + 1)}>{t(request.offers?.length ? "Add offer" : "Create offer")}</Button><Button signalAction="ui.ReservationScreen.setDuplicating.press" signalPlacement="ReservationScreen.setDuplicating" variant="tertiary" icon={CopyPlus} disabled={loading || saving} onPress={() => setDuplicating(true)}>{t("Duplicate")}</Button></View> : null}</View>
    {loading && !request ? <ActivityIndicator color={theme.colors.action} /> : null}
    {error ? <InlineState tone="danger">{translateLabel(error)}</InlineState> : null}
    {paymentMessage ? <InlineState tone="success">{paymentMessage}</InlineState> : null}
    {!loading && !request ? <><EmptyState title={t("Request unavailable")} description={t("Try again or go back to the request list.")} /><Button signalAction="ui.ReservationScreen.setReload.press" signalPlacement="ReservationScreen.setReload" onPress={() => setReload((value) => value + 1)}>{t("Try again")}</Button></> : null}
    {request ? <RequestCard request={request} hotel={hotel} demo={demo} onOpenClient={onOpenClient} variant="page" onManualSent={(updated) => { setRequest(updated); onChanged(); }}>
      {paymentLinkExpired ? <View>
        <InlineState tone="warning">{t("The payment link has expired.")}</InlineState>
        <Button signalAction="ui.ReservationScreen.renewPaymentLink.press" signalPlacement="ReservationScreen.updatePaymentLink"
          icon={Send} disabled={loading || saving || paymentChannels.includes("processing")} onPress={() => void updatePaymentLink(true)}>{t("Renew and resend payment link")}</Button>
      </View> : request.status === "payment" ? <PaymentLinkActions request={request} busy={saving || loading} onMarkSent={() => void updatePaymentLink(false)} onSend={() => void updatePaymentLink(true)} /> : null}
      {canRetryPayment && !paymentLinkExpired ? <Button signalAction="ui.ReservationScreen.retryPaymentLink.press"
        signalPlacement="ReservationScreen.updatePaymentLink" icon={Send} disabled={loading || saving || paymentLinkIsQueued}
        onPress={() => void updatePaymentLink(true)}>{t("Retry payment link delivery")}</Button> : null}
      {request.status === "completed" && !paymentLinkExpired && !request.depositPaidAt ? <PaymentLinkDeliveryStatus request={request} /> : null}
      {hasAcceptedOffer(request) && request.status !== "booked" ? <Button signalAction="ui.ReservationScreen.confirmBooking.press" signalPlacement="ReservationScreen.confirmBooking" variant="secondary" icon={Check} disabled={loading || saving} onPress={confirmBooking}>{t("Confirm booking")}</Button> : null}
    </RequestCard> : null}
    {request ? <ReservationOffers request={request} demo={demo} createSignal={createOfferSignal} onOpenMessageTemplate={onOpenMessageTemplate} onChanged={(updated) => { setRequest(updated); onChanged(); }} /> : null}
  </ScrollView>{duplicating && request ? <ManualRequestModal demo={demo} initialRequest={request} onClose={() => setDuplicating(false)} onCreated={(result) => { setDuplicating(false); onChanged(); onOpenRequest(result.inquiryId); }} /> : null}</>;
}
const styles = StyleSheet.create({
  content: { padding: theme.controls.contentInset, paddingBottom: theme.spacing[8], gap: theme.spacing[6] }, heading: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: theme.controls.actionGap }, back: { ...actionStyles.iconButton }, title: { ...theme.typography.h3, color: theme.colors.text, flex: 1, minWidth: 160 },
  actions: { flexDirection: "row", flexWrap: "wrap", gap: theme.spacing[2], justifyContent: "flex-end", flexShrink: 1, marginLeft: "auto" },
});
