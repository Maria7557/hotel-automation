import { RefreshControl } from "../monitoring/controls";
import { monitoredAction } from "../monitoring/actions";
import { scopedApiClient } from "../api/client";
import { t, translateLabel } from "../i18n";
import { hasAcceptedOffer } from "../requests/status";
import { CancelBooking } from "../requests/CancelBooking";
import { useEffect, useRef, useState } from "react";
import { ActivityIndicator, KeyboardAvoidingView, Modal, Platform, ScrollView, StyleSheet, Text, View } from "react-native";
import { Pressable } from "@/monitoring/Pressable";
import { ArrowLeft, Check, CopyPlus, Plus, Send, Trash2 } from "lucide-react-native";
import { theme } from "@hotel/design";
import { MAX_BOOKING_CONFIRMATION_NOTE_LENGTH, MAX_RESERVATION_OFFERS, offerProposalId } from "@hotel/contracts";
import { apiClient } from "@/api/client";
import type { HotelProfile } from "@/api/types";
import { useReservation } from "../requests/use-reservation";
import { RequestCard } from "@/components/RequestCard";
import { actionStyles } from "@/components/actionStyles";
import { PAYMENT_LINK_POLL_INTERVAL_MS, PaymentLinkActions, PaymentLinkDeliveryStatus, paymentLinkQueued } from "@/components/PaymentLinkActions";
import { Button, EmptyState, Field, InlineState, uiStyles } from "@/components/ui";
import { ReservationOffers } from "../requests/ReservationOffers";
import { ManualRequestModal } from "../requests/ManualRequestModal";
import { OfferDialog } from "../requests/OfferActionDialog";
import { groupOfferOptions, offerMoney } from "../requests/offer-format";
import { SelectField } from "../components/SelectField";
import { staffRoomName } from "../i18n/room-name";
import type { AvailabilitySearch } from "../navigation/routes";

export function ReservationScreen({ id, hotel, demo, onBack, onOpenClient, onOpenRequest, onOpenMessageTemplate, onOpenAvailability, onChanged }: {
  id: string; hotel: HotelProfile; demo: boolean; onBack: () => void; onOpenClient: (id: string) => void; onOpenRequest: (id: string) => void;
  onOpenMessageTemplate: (id: string) => void; onOpenAvailability: (search: AvailabilitySearch) => void; onChanged: () => void;
}) {
  const { request, setRequest, loading, error, setError, reload } = useReservation(id, demo);
  const offerCount = request ? groupOfferOptions(request).size : 0;
  const [saving, setSaving] = useState(false);
  const [duplicating, setDuplicating] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const deleting = useRef(false);
  const [confirmationNote, setConfirmationNote] = useState("");
  const [confirmationError, setConfirmationError] = useState<string | null>(null);
  const [confirmationOptionId, setConfirmationOptionId] = useState("");
  const [createOfferSignal, setCreateOfferSignal] = useState(0);
  useEffect(() => {
    const deadline = Date.parse(request?.processingDeadlineAt ?? "");
    if (request?.status !== "new" || !Number.isFinite(deadline)) return;
    const timer = setTimeout(reload, Math.max(250, deadline - Date.now() + 50));
    return () => clearTimeout(timer);
  }, [request?.id, request?.status, request?.processingDeadlineAt, reload]);
  const paymentLinkIsQueued = paymentLinkQueued(request);
  const status = request?.status;
  const offerMessagesPending = request?.email.status === "pending" || request?.whatsapp.status === "pending";
  const paymentDeadline = Date.parse(request?.paymentLinkExpiresAt ?? "");
  const closed = status === "booked" || status === "cancelled";
  const guestSelected = !!request && hasAcceptedOffer(request);
  const availableOptions = (request?.offers ?? []).filter(({ status, expiresAt }) => status === "available" && Date.parse(expiresAt) > Date.now());
  const selectedOption = availableOptions.find(({ id }) => id === confirmationOptionId);
  const canConfirmBooking = !!request && !closed && (guestSelected || availableOptions.length > 0);
  const canSubmitConfirmation = canConfirmBooking && (confirmationOptionId ? !!selectedOption : guestSelected);
  const canDeleteRequest = !!request && !hasAcceptedOffer(request);
  const paymentLinkExpired = paymentDeadline <= Date.now() && !request?.depositPaidAt && !closed;
  const paymentChannels = Object.values(request?.paymentLinkChannels ?? {});
  const canRetryPayment = request?.status === "completed" && !request.depositPaidAt && paymentChannels.includes("failed");
  useEffect(() => {
    if (!Number.isFinite(paymentDeadline) || paymentLinkExpired || request?.depositPaidAt || closed) return;
    let timer: ReturnType<typeof setTimeout>;
    const check = () => {
      const remaining = paymentDeadline - Date.now();
      if (remaining <= 0) reload();
      else timer = setTimeout(check, Math.min(remaining, 2_147_483_647));
    };
    check();
    return () => clearTimeout(timer);
  }, [paymentDeadline, paymentLinkExpired, request?.depositPaidAt, closed, reload]);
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
    if (!canSubmitConfirmation || loading || saving) return;
    setSaving(true); setError(null); setConfirmationError(null);
    try {
      const selection = selectedOption ? {
        offerId: offerProposalId(selectedOption), optionIndex: Number(selectedOption.id.split(":").at(-1)),
      } : undefined;
      setRequest(await scopedApiClient(signalScope).finaliseBooking(id, { demo, note: confirmationNote, selection }));
    } catch (error) {
      signalScope.fail(error);
      setConfirmationError(error instanceof Error ? error.message : t("Could not confirm the booking. Try again."));
      return;
    } finally { setSaving(false); }
    resetConfirmation();
    onChanged();
  });
  function resetConfirmation() {
    setConfirming(false);
    setConfirmationNote("");
    setConfirmationError(null);
    setConfirmationOptionId("");
  }
  function closeConfirmation() {
    if (!saving) resetConfirmation();
  }
  function closeDeleteConfirmation() {
    if (deleting.current) return;
    setConfirmingDelete(false);
    setDeleteError(null);
  }
  const deleteRequest = monitoredAction("action.ReservationScreen.deleteRequest", "ReservationScreen.deleteRequest", async (signalScope) => {
    if (!canDeleteRequest || loading || saving || deleting.current) return;
    deleting.current = true;
    setSaving(true);
    setDeleteError(null);
    try {
      await scopedApiClient(signalScope).deleteRequest(id, { demo });
    } catch (error) {
      signalScope.fail(error);
      setDeleteError(error instanceof Error ? error.message : t("Could not delete the request. Try again."));
      return;
    } finally {
      deleting.current = false;
      setSaving(false);
    }
    closeDeleteConfirmation();
    onChanged();
    onBack();
  });
  return <><ScrollView style={uiStyles.screen} contentContainerStyle={styles.content} refreshControl={<RefreshControl signalPlacement="ReservationScreen" refreshing={loading && !!request} onRefresh={reload} tintColor={theme.colors.action} />}>
    <View style={styles.heading}><Pressable signalAction="ui.ReservationScreen.onBack.press" signalPlacement="ReservationScreen.onBack" accessibilityRole="button" accessibilityLabel={t("Back")} onPress={onBack} style={styles.back}><ArrowLeft size={theme.controls.actionIconSize} color={theme.colors.text} /></Pressable><Text selectable accessibilityRole="header" style={styles.title}>{t("Request")}{request ? ` #${request.reservationNumber}` : ""}</Text>{request ? <View style={styles.actions}><Button signalAction="ui.ReservationScreen.setCreateOfferSignal.press" signalPlacement="ReservationScreen.setCreateOfferSignal" variant="create" icon={Plus} disabled={loading || saving || hasAcceptedOffer(request) || offerCount >= MAX_RESERVATION_OFFERS} onPress={() => setCreateOfferSignal((value) => value + 1)}>{t(offerCount ? "Add separate offer" : "Create offer")}</Button><Button signalAction="ui.ReservationScreen.setDuplicating.press" signalPlacement="ReservationScreen.setDuplicating" variant="tertiary" icon={CopyPlus} disabled={loading || saving} onPress={() => setDuplicating(true)}>{t("Duplicate")}</Button></View> : null}</View>
    {loading && !request ? <ActivityIndicator color={theme.colors.action} /> : null}
    {error ? <InlineState tone="danger">{translateLabel(error)}</InlineState> : null}
    {paymentMessage ? <InlineState tone="success">{paymentMessage}</InlineState> : null}
    {!loading && !request ? <><EmptyState title={t("Request unavailable")} description={t("Try again or go back to the request list.")} /><Button signalAction="ui.ReservationScreen.setReload.press" signalPlacement="ReservationScreen.setReload" onPress={reload}>{t("Try again")}</Button></> : null}
    {request ? <RequestCard request={request} hotel={hotel} demo={demo} onOpenClient={onOpenClient} onOpenAvailability={onOpenAvailability}
      variant="page" onChanged={(updated) => { setRequest(updated); onChanged(); }}>
      {paymentLinkExpired ? <View>
        <InlineState tone="warning">{t("The payment link has expired.")}</InlineState>
        <Button signalAction="ui.ReservationScreen.renewPaymentLink.press" signalPlacement="ReservationScreen.updatePaymentLink"
          icon={Send} disabled={loading || saving || paymentChannels.includes("processing")} onPress={() => void updatePaymentLink(true)}>{t("Renew and resend payment link")}</Button>
      </View> : request.status === "payment" ? <PaymentLinkActions request={request} busy={saving || loading} onMarkSent={() => void updatePaymentLink(false)} onSend={() => void updatePaymentLink(true)} /> : null}
      {canRetryPayment && !paymentLinkExpired ? <Button signalAction="ui.ReservationScreen.retryPaymentLink.press"
        signalPlacement="ReservationScreen.updatePaymentLink" icon={Send} disabled={loading || saving || paymentLinkIsQueued}
        onPress={() => void updatePaymentLink(true)}>{t("Retry payment link delivery")}</Button> : null}
      {request.status === "completed" && !paymentLinkExpired && !request.depositPaidAt ? <PaymentLinkDeliveryStatus request={request} /> : null}
      {canConfirmBooking ? <Button signalAction="ui.ReservationScreen.confirmBooking.press" signalPlacement="ReservationScreen.confirmBooking" variant="secondary" icon={Check} disabled={loading || saving} onPress={() => {
        if (!guestSelected && availableOptions.length === 1) setConfirmationOptionId(availableOptions[0]!.id);
        setConfirming(true);
      }}>{t("Confirm booking")}</Button> : null}
      <CancelBooking request={request} demo={demo} disabled={loading || saving}
        onCancelled={(updated) => { setRequest(updated); setPaymentMessage(null); onChanged(); }} />
    </RequestCard> : null}
    {request ? <ReservationOffers request={request} demo={demo} createSignal={createOfferSignal} onOpenMessageTemplate={onOpenMessageTemplate} onChanged={(updated) => { setRequest(updated); onChanged(); }} /> : null}
    {canDeleteRequest ? <View style={styles.actions}>
      <Button signalAction="ui.ReservationScreen.openDeleteRequest.press" signalPlacement="ReservationScreen.openDeleteRequest"
        variant="tertiary" icon={Trash2} disabled={loading || saving} onPress={() => setConfirmingDelete(true)}>{t("Delete request")}</Button>
    </View> : null}
  </ScrollView>
    {confirmingDelete && request ? <Modal visible transparent animationType="fade" onRequestClose={closeDeleteConfirmation}>
      <OfferDialog title={t("Delete request #{{v0}}?", { v0: request.reservationNumber })} actions={<>
        <Button signalPlacement="ReservationScreen.cancelDeleteRequest" variant="secondary" disabled={saving}
          onPress={closeDeleteConfirmation}>{t("Cancel")}</Button>
        <Button signalPlacement="ReservationScreen.confirmDeleteRequest" variant="danger" icon={Trash2}
          loading={saving} disabled={loading || !canDeleteRequest} onPress={() => void deleteRequest()}>{t("Delete request")}</Button>
      </>}>
        <Text style={uiStyles.body}>{t("This permanently deletes the request and its offers. Existing proposal links will stop working.")}</Text>
        {deleteError ? <InlineState tone="danger">{translateLabel(deleteError)}</InlineState> : null}
      </OfferDialog>
    </Modal> : null}
    {confirming ? <Modal visible transparent animationType="fade" onRequestClose={closeConfirmation}>
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === "ios" ? "padding" : undefined}>
        <ScrollView contentContainerStyle={{ flexGrow: 1 }} keyboardShouldPersistTaps="handled">
          <OfferDialog title={t("Confirm this booking?")} actions={<>
            <Button signalPlacement="ReservationScreen.cancelConfirmation" variant="secondary" disabled={saving}
              onPress={closeConfirmation}>{t("Cancel")}</Button>
            <Button signalPlacement="ReservationScreen.submitConfirmation" loading={saving}
              disabled={loading || !canSubmitConfirmation} onPress={() => void finaliseBooking()}>{t("Confirm booking")}</Button>
          </>}>
            <Text style={uiStyles.body}>{t("Verify that you have received any required payment before adding this stay to the schedule.")}</Text>
            {!guestSelected ? <SelectField label={t("Offer to confirm")} placeholder={t("Select an option")}
              value={selectedOption?.id ?? ""} disabled={saving}
              options={availableOptions.map((option) => ({ value: option.id,
                label: [staffRoomName({ name: option.roomName, nameTranslations: option.roomNameTranslations }), option.planName, option.mealPlan,
                  [option.checkIn, option.checkOut].filter(Boolean).join(" – "), offerMoney(option.totalCents, option.currency)].filter(Boolean).join(" · "),
              }))} onChange={setConfirmationOptionId} /> : null}
            <Field label={t("Booking confirmation note (optional)")} helper={t("Only hotel staff can see this note.")}
              value={confirmationNote} onChangeText={setConfirmationNote} multiline maxLength={MAX_BOOKING_CONFIRMATION_NOTE_LENGTH} editable={!saving} />
            {confirmationError ? <InlineState tone="danger">{translateLabel(confirmationError)}</InlineState> : null}
          </OfferDialog>
        </ScrollView>
      </KeyboardAvoidingView>
    </Modal> : null}
    {duplicating && request ? <ManualRequestModal demo={demo} initialRequest={request} onClose={() => setDuplicating(false)} onCreated={(result) => { setDuplicating(false); onChanged(); onOpenRequest(result.inquiryId); }} /> : null}
  </>;
}
const styles = StyleSheet.create({
  content: { padding: theme.controls.contentInset, paddingBottom: theme.spacing[8], gap: theme.spacing[6] }, heading: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: theme.controls.actionGap }, back: { ...actionStyles.iconButton }, title: { ...theme.typography.h3, color: theme.colors.text, flex: 1, minWidth: 160 },
  actions: { flexDirection: "row", flexWrap: "wrap", gap: theme.spacing[2], justifyContent: "flex-end", flexShrink: 1, marginLeft: "auto" },
});
