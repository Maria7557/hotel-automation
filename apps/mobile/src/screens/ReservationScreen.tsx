import { RefreshControl } from "../monitoring/controls";
import { monitoredAction } from "../monitoring/actions";
import { Alert, confirmAction } from "../monitoring/dialogs";
import { scopedApiClient } from "../api/client";
import { t, translateLabel } from "../i18n";
import { hasAcceptedOffer, requestLabel } from "../requests/status";
import { useEffect, useState } from "react";
import { ActivityIndicator, Platform, ScrollView, StyleSheet, Text, View } from "react-native";
import { Pressable } from "@/monitoring/Pressable";
import { ArrowLeft, Check, CopyPlus, Plus } from "lucide-react-native";
import { theme } from "@hotel/design";
import { apiClient } from "@/api/client";
import type { HotelProfile, HotelRequest } from "@/api/types";
import { RequestCard } from "@/components/RequestCard";
import { actionStyles } from "@/components/actionStyles";
import { PaymentLinkSentAction } from "@/components/PaymentLinkSentAction";
import { Button, EmptyState, InlineState, uiStyles } from "@/components/ui";
import { ReservationOffers } from "../requests/ReservationOffers";
import { ManualRequestModal } from "../requests/ManualRequestModal";

export function ReservationScreen({ id, hotel, demo, onBack, onOpenClient, onOpenRequest, onChanged }: { id: string; hotel: HotelProfile; demo: boolean; onBack: () => void; onOpenClient: (id: string) => void; onOpenRequest: (id: string) => void; onChanged: () => void }) {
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
  const markSent = monitoredAction("action.ReservationScreen.markSent", "ReservationScreen.markSent", async (signalScope) => {
    const apiClient = scopedApiClient(signalScope);
    if (!request) return;
    setSaving(true); setError(null);
    try {
      await apiClient.markPaymentLinkSent(id, { demo });
      const { nextAction: _next, ...rest } = request;
      const completed: HotelRequest = { ...rest, status: "completed", statusLabel: requestLabel("completed"), paymentLinkSentAt: new Date().toISOString() };
      setRequest(completed); onChanged();
    } catch { signalScope.fail(undefined); setError("Could not mark the payment link as sent. Try again."); }
    finally { setSaving(false); }
  });
  const finaliseBooking = monitoredAction("action.ReservationScreen.finaliseBooking", "ReservationScreen.finaliseBooking", async (signalScope) => {
    setSaving(true); setError(null);
    try {
      setRequest(await scopedApiClient(signalScope).finaliseBooking(id, { demo }));
      onChanged();
    } catch (error) {
      signalScope.fail(error);
      setError("Could not finalise the booking. Try again.");
    } finally { setSaving(false); }
  });
  const confirmBooking = () => {
    const title = t("Mark this booking as finalised?");
    if (Platform.OS === "web") {
      if (confirmAction(title)) void finaliseBooking();
    } else {
      Alert.alert(title, undefined, [
        { text: t("Cancel"), style: "cancel" },
        { text: t("Finalise booking"), onPress: () => void finaliseBooking() },
      ]);
    }
  };
  return <><ScrollView style={uiStyles.screen} contentContainerStyle={styles.content} refreshControl={<RefreshControl signalPlacement="ReservationScreen" refreshing={loading && !!request} onRefresh={() => setReload((value) => value + 1)} tintColor={theme.colors.action} />}>
    <View style={styles.heading}><Pressable signalAction="ui.ReservationScreen.onBack.press" signalPlacement="ReservationScreen.onBack" accessibilityRole="button" accessibilityLabel={t("Back")} onPress={onBack} style={styles.back}><ArrowLeft size={theme.controls.actionIconSize} color={theme.colors.text} /></Pressable><Text selectable accessibilityRole="header" style={styles.title}>{t("Request")}{request ? ` #${request.reservationNumber}` : ""}</Text>{request ? <View style={styles.actions}><Button signalAction="ui.ReservationScreen.setCreateOfferSignal.press" signalPlacement="ReservationScreen.setCreateOfferSignal" variant="create" icon={Plus} disabled={loading || saving || hasAcceptedOffer(request)} onPress={() => setCreateOfferSignal((value) => value + 1)}>{request.offers?.length ? t("Edit offers") : t("Create offer")}</Button><Button signalAction="ui.ReservationScreen.setDuplicating.press" signalPlacement="ReservationScreen.setDuplicating" variant="tertiary" icon={CopyPlus} disabled={loading || saving} onPress={() => setDuplicating(true)}>{t("Duplicate")}</Button></View> : null}</View>
    {loading && !request ? <ActivityIndicator color={theme.colors.action} /> : null}
    {error ? <InlineState tone="danger">{translateLabel(error)}</InlineState> : null}
    {!loading && !request ? <><EmptyState title={t("Request unavailable")} description={t("Try again or go back to the request list.")} /><Button signalAction="ui.ReservationScreen.setReload.press" signalPlacement="ReservationScreen.setReload" onPress={() => setReload((value) => value + 1)}>{t("Try again")}</Button></> : null}
    {request ? <RequestCard request={request} hotel={hotel} demo={demo} onOpenClient={onOpenClient} variant="page" onManualSent={(updated) => { setRequest(updated); onChanged(); }}>
      {request.status === "payment" ? <PaymentLinkSentAction busy={saving || loading} onPress={() => void markSent()} /> : null}
      {hasAcceptedOffer(request) && request.status !== "booked" ? <Button signalAction="ui.ReservationScreen.confirmBooking.press" signalPlacement="ReservationScreen.confirmBooking" variant="secondary" icon={Check} disabled={loading || saving} onPress={confirmBooking}>{t("Finalise booking")}</Button> : null}
    </RequestCard> : null}
    {request ? <ReservationOffers request={request} demo={demo} createSignal={createOfferSignal} onSent={(updated) => { setRequest(updated); onChanged(); }} /> : null}
  </ScrollView>{duplicating && request ? <ManualRequestModal demo={demo} initialRequest={request} onClose={() => setDuplicating(false)} onCreated={(result) => { setDuplicating(false); onChanged(); onOpenRequest(result.inquiryId); }} /> : null}</>;
}
const styles = StyleSheet.create({
  content: { padding: theme.controls.contentInset, paddingBottom: theme.spacing[8], gap: theme.spacing[6] }, heading: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: theme.controls.actionGap }, back: { ...actionStyles.iconButton }, title: { ...theme.typography.h3, color: theme.colors.text, flex: 1, minWidth: 160 },
  actions: { flexDirection: "row", flexWrap: "wrap", gap: theme.spacing[2], justifyContent: "flex-end", flexShrink: 1, marginLeft: "auto" },
});
