import { staffRoomName } from "../i18n/room-name";
import { Switch } from "../monitoring/controls";
import { monitoredAction } from "../monitoring/actions";
import { ApiError, scopedApiClient } from "../api/client";
import { t, translateLabel, locale } from "../i18n";
import { formatOccupancy, formatTimestamp } from "./presentation";
import { hasAcceptedOffer } from "./status";

import { useCallback, useEffect, useRef, useState } from "react";
import { ActivityIndicator, KeyboardAvoidingView, Linking, Modal, Platform, ScrollView, StyleSheet, Text, useWindowDimensions, View } from "react-native";
import * as Clipboard from "expo-clipboard";
import { Pressable } from "@/monitoring/Pressable";
import { SafeAreaView } from "react-native-safe-area-context";
import { Ban, Check, ChevronDown, ChevronUp, Copy, Eye, Pencil, Plus, RotateCcw, X } from "lucide-react-native";
import { DEFAULT_GUEST_LANGUAGE, MAX_RESERVATION_OFFERS, offerWhatsAppPhoneSchema, reservationOfferInputSchema, type OfferEditorData, type OfferQuote, type ReactivateReservationOfferInput, type ReservationOffer, type ReservationProposal, type SendReservationOffersInput } from "@hotel/contracts";
import { theme } from "@hotel/design";
import { apiClient } from "../api/client";
import type { HotelRequest, MealPlan } from "../api/types";
import { FilterDateField } from "../clients/FilterDateField";
import { StatusPill } from "../components/StatusPill";
import { RoomLink, useRoomNavigation } from "../components/RoomLink";
import { SelectField } from "../components/SelectField";
import { GuestLanguageField } from "../components/GuestLanguageField";
import { RoomGuestFields } from "./EnquiryFields";
import { Button, Field, InlineState } from "../components/ui";
import { actionStyles } from "../components/actionStyles";
import { OfferDetails } from "./OfferDetails";
import { OfferMessageHistory } from "./OfferMessageHistory";
import { DraftOfferActionDialog, OfferActionDialog, OfferDialog } from "./OfferActionDialog";
import { extraChargeLabels, newOfferKey, offerMoney } from "./offer-format";
import { hasDuplicateOfferChoices, nextOfferAlternative } from "./offer-alternatives";

type Choice = SendReservationOffersInput["offers"][number];
type Draft = { key: string; roomId: string; planCode: string; planName: string; description: string; checkIn: string; checkOut: string; adults: string; childAges: string[]; mealPlan: MealPlan | ""; extraIds: string[]; discount: string; deposit: string; attachPayment: boolean; note: string };
type Preview = { input: string; quote: OfferQuote | null; error: string | null; busy: boolean };
type AvailabilityConfirmation = { action: "deactivate"; offerId: string }
  | { action: "reactivate"; input: ReactivateReservationOfferInput; expiresAt: string; validityHours: number };
type OfferConfirmation = AvailabilityConfirmation | { action: "actions" | "delete"; offerId: string };
type OfferAction = "deactivate" | "delete" | "exit" | "send";
const offerActionErrors = {
  deactivate: "Could not deactivate the offer. Try again.",
  delete: "Could not delete the offer. Try again.",
  exit: "Could not reactivate the offer. Try again.",
  send: "Could not reactivate the offer. Try again.",
} as const;
const offerStatusLabels = { available: "Active", expired: "Expired", accepted: "Accepted", revoked: "Deactivated" } as const;

export function ReservationOffers({ request, demo, createSignal = 0, onOpenMessageTemplate, onChanged }: { request: HotelRequest; demo: boolean; createSignal?: number; onOpenMessageTemplate: (id: string) => void; onChanged: (request: HotelRequest) => void }) {
  const [editor, setEditor] = useState<{ baseOfferId: string | null } | null>(null);
  const [now, setNow] = useState(Date.now());
  const [saved, setSaved] = useState<"save" | "send" | null>(null);
  const [confirmation, setConfirmation] = useState<OfferConfirmation | null>(null);
  const [updatingAvailability, setUpdatingAvailability] = useState<OfferAction | null>(null);
  const [availabilityError, setAvailabilityError] = useState<string | null>(null);
  const [reactivated, setReactivated] = useState<{ expiresAt: string; sentAgain: boolean } | null>(null);
  const availabilityPending = useRef(false);
  const offers = request.offers ?? [];
  const accepted = hasAcceptedOffer(request);
  const { email: paymentEmail, whatsapp: paymentWhatsApp } = request.paymentLinkChannels ?? {};
  const hasPaymentLink = Boolean(request.paymentLinkExpiresAt || request.depositPaidAt || request.bankTransferRequestedAt ||
    request.nexiRequestedAt || paymentEmail || paymentWhatsApp);
  const atLimit = offers.length >= MAX_RESERVATION_OFFERS;
  const proposalFor = (id: string): Omit<ReservationProposal, "validityHours"> | undefined => request.proposals?.find((proposal) => proposal.id === id)
    ?? (id === request.currentOfferId ? { id, links: request.proposalLinks ?? null, reactivation: request.offerReactivation ?? null, messageHistory: [] } : undefined);
  const updateAvailability = monitoredAction("action.ReservationOffers.updateAvailability", "ReservationOffers.updateAvailability", async (signalScope, change: AvailabilityConfirmation | { action: "delete"; offerId: string }, action: OfferAction) => {
    if (availabilityPending.current) return;
    const apiClient = scopedApiClient(signalScope);
    availabilityPending.current = true;
    setUpdatingAvailability(action);
    setAvailabilityError(null);
    try {
      if (change.action === "reactivate") {
        const { inquiry, expiresAt } = await apiClient.reactivateReservationOffer(request.id, { ...change.input, sendNotifications: action === "send" }, { demo });
        onChanged(inquiry);
        setReactivated(expiresAt ? { expiresAt, sentAgain: action === "send" } : null);
      } else {
        const updated = change.action === "delete"
          ? await apiClient.deleteReservationOffer(request.id, change.offerId, { demo })
          : await apiClient.deactivateReservationOffer(request.id, change.offerId, { demo });
        onChanged(updated);
        setReactivated(null);
      }
      setSaved(null);
      setConfirmation(null);
    } catch (error) {
      signalScope.fail(error);
      if (change.action === "reactivate" && error instanceof ApiError && error.code === "OFFER_DEADLINE_CHANGED" && change.input.keepDeadline) {
        setConfirmation({ ...change, input: { ...change.input, keepDeadline: false } });
        setAvailabilityError(t("The previous deadline has passed. Review the new duration before confirming."));
      } else {
        setAvailabilityError(error instanceof Error ? error.message : t(offerActionErrors[action]));
      }
    } finally {
      availabilityPending.current = false;
      setUpdatingAvailability(null);
    }
  });
  const confirmReactivation = (proposal: Pick<ReservationProposal, "id" | "reactivation">, expiresAt: string) => {
    const { id: offerId, reactivation } = proposal;
    if (!reactivation) return;
    setAvailabilityError(null);
    setConfirmation({ action: "reactivate", expiresAt, validityHours: reactivation.validityHours,
      input: { offerId, revokedAt: reactivation.revokedAt, keepDeadline: Date.parse(expiresAt) > Date.now() },
    });
  };
  const openEditor = (baseOfferId: string | null) => {
    setSaved(null);
    setEditor({ baseOfferId });
  };
  const closeConfirmation = () => { if (!availabilityPending.current) setConfirmation(null); };
  useEffect(() => { const interval = setInterval(() => setNow(Date.now()), 30_000); return () => clearInterval(interval); }, []);
  useEffect(() => {
    if (createSignal > 0 && !accepted && !atLimit) openEditor(null);
  }, [createSignal]);
  return <View style={styles.section}>
    <Text accessibilityRole="header" style={styles.title}>{t("Offers ·")}{" "}{offers.length}/{MAX_RESERVATION_OFFERS}</Text>
    {reactivated ? <InlineState tone="success">
      {t("Offer re-activated until {{v0}}.", { v0: formatTimestamp(reactivated.expiresAt) })}
      {reactivated.sentAgain ? ` ${t(demo ? "Delivery simulated in demo." : "Offer queued to send again.")}` : null}
    </InlineState> : null}
    {request.note && request.attentionReason === "manual_review" ? <InlineState tone="warning">{t("Request note:")}{" "}{request.note} {" "}{t("Review it, then create and send the offer.")}</InlineState> : null}
    {request.proposals?.filter((proposal) => proposal.kind === "alternative_stays" &&
      !offers.some((offer) => offerProposalId(offer) === proposal.id)).map((proposal) => <View key={proposal.id} style={styles.offer}>
      <Text style={styles.offerTitle}>{t("Alternative stay dates")}</Text>
      {proposal.links ? <OfferLinkActions {...proposal.links} /> : null}
      <OfferMessageHistory history={proposal.messageHistory ?? []} onOpenTemplate={onOpenMessageTemplate} />
    </View>)}
    {offers.map((offer, index) => {
      const status = offer.status === "available" && Date.parse(offer.expiresAt) <= now ? "expired" : offer.status;
      const paymentAttached = offer.attachPayment || (status === "accepted" && hasPaymentLink);
      const proposalId = offerProposalId(offer);
      const offerProposal = proposalFor(proposalId);
      const proposal = offers.find((choice) => offerProposalId(choice) === proposalId)?.id === offer.id ? offerProposal : undefined;
      return <View key={offer.id} style={styles.offer}>
        <View style={styles.heading}>
          <View style={styles.offerName}><Text style={styles.offerTitle}>{offerProposal?.kind === "alternative_stays" ? t("Alternative stay dates") : `${t("Offer")} ${index + 1}`} ·</Text><RoomLink roomId={offer.roomId} name={offer.roomName} nameTranslations={offer.roomNameTranslations} style={styles.offerTitle} /></View>
          <View style={styles.offerBadges}>
            <StatusPill label={t(offerStatusLabels[status])} tone={status === "accepted" ? "success" : status === "available" ? "action" : "neutral"} />
            <StatusPill label={t(paymentAttached ? "Payment attached" : "No payment attached")} tone={paymentAttached ? "action" : "neutral"} />
          </View>
        </View>
        <OfferDetails offer={offer} />
        <Text style={styles.hint}>{t("Offer expires:")} {formatTimestamp(offer.expiresAt)}</Text>
        {proposal ? <View style={styles.offerActions}>
          {proposal.links ? <OfferLinkActions key={proposal.links.guestUrl} {...proposal.links} /> : null}
          {!accepted ? <View style={[styles.offerActionGroup, styles.manageOfferActions]}>
            {status !== "revoked" ? <Button signalAction="ui.ReservationOffers.editProposal.press" signalPlacement="ReservationOffers.editProposal" variant="secondary" size="compact" icon={Pencil} disabled={updatingAvailability !== null} onPress={() => openEditor(proposal.id)}>{t("Edit offer")}</Button> : null}
            <Button signalAction="ui.ReservationOffers.deactivate.press" signalPlacement="ReservationOffers.deactivate" variant="secondary" size="compact" disabled={updatingAvailability !== null} icon={Ban} onPress={() => {
              setAvailabilityError(null);
              setConfirmation({ action: "actions", offerId: proposal.id });
            }}>{t("Deactivate")}</Button>
            {proposal.reactivation ? <Button signalAction="ui.ReservationOffers.reactivate.press" signalPlacement="ReservationOffers.reactivate" variant="secondary" size="compact" disabled={updatingAvailability !== null} icon={RotateCcw} onPress={() => confirmReactivation(proposal, offer.expiresAt)}>{t("Re-activate offer")}</Button> : null}
          </View> : null}
        </View> : null}
        <OfferMessageHistory history={proposal?.messageHistory ?? []} onOpenTemplate={onOpenMessageTemplate} />
      </View>;
    })}
    <View style={styles.linkActions}>
      <Button signalAction="ui.ReservationOffers.edit.press" signalPlacement="ReservationOffers.edit" variant="create" icon={Plus}
        disabled={accepted || atLimit || updatingAvailability !== null} onPress={() => openEditor(null)}>
        {t(offers.length ? "Add offer" : "Create offer")}
      </Button>
    </View>
    {saved ? <InlineState tone="success">{demo ? t("Offers saved in this demo. No messages were sent.") : saved === "send" ? t("Offers queued for request #{{v0}}.", { v0: request.reservationNumber }) : t("Offers saved without resending.")}</InlineState> : null}
    {editor ? <OfferEditor request={request} demo={demo} baseOfferId={editor.baseOfferId} onClose={() => setEditor(null)} onSaved={(updated, action) => { onChanged(updated); setReactivated(null); setSaved(action); setEditor(null); }} /> : null}
    {confirmation ? <Modal visible transparent animationType="fade" onRequestClose={closeConfirmation}>
      {confirmation.action === "reactivate" || confirmation.action === "deactivate"
        ? <OfferAvailabilityDialog confirmation={confirmation} pendingAction={updatingAvailability}
            canSend={!!request.email.recipient || !!request.whatsapp.recipient}
            error={availabilityError} onClose={closeConfirmation} onConfirm={(action) => void updateAvailability(confirmation, action)} />
        : <OfferActionDialog step={confirmation.action} busy={updatingAvailability === "delete"} error={availabilityError}
            onClose={closeConfirmation} onChooseDelete={() => setConfirmation({ action: "delete", offerId: confirmation.offerId })}
            onDelete={() => void updateAvailability({ action: "delete", offerId: confirmation.offerId }, "delete")}
            onDeactivate={offers.some((offer) => offerProposalId(offer) === confirmation.offerId && offer.status === "available" && Date.parse(offer.expiresAt) > now)
              ? () => setConfirmation({ action: "deactivate", offerId: confirmation.offerId }) : undefined} />}
    </Modal> : null}
  </View>;
}

function offerProposalId(offer: ReservationOffer) {
  return offer.proposalVersionId ?? offer.id.split(":")[0]!;
}

function OfferAvailabilityDialog({ confirmation, pendingAction, canSend, error, onClose, onConfirm }: {
  confirmation: AvailabilityConfirmation; pendingAction: OfferAction | null; canSend: boolean; error: string | null;
  onClose: () => void; onConfirm: (action: "deactivate" | "exit" | "send") => void;
}) {
  const reactivating = confirmation.action === "reactivate";
  const busy = pendingAction !== null;
  let message: string;
  if (confirmation.action === "deactivate") {
    message = t("The guest link will close for every option in this proposal.");
  } else if (confirmation.input.keepDeadline) {
    message = t("The guest link will reopen and stay active until {{v0}}.", { v0: formatTimestamp(confirmation.expiresAt) });
  } else {
    const fullDays = confirmation.validityHours % 24 === 0;
    const duration = new Intl.NumberFormat(locale(), { style: "unit", unit: fullDays ? "day" : "hour", unitDisplay: "long" })
      .format(fullDays ? confirmation.validityHours / 24 : confirmation.validityHours);
    message = t("The guest link will reopen for {{v0}} from the time you confirm.", { v0: duration });
  }
  return <OfferDialog title={t(reactivating ? "Re-activate this offer?" : "Deactivate this offer?")} actions={<>
    <Button variant="secondary" disabled={busy} signalAction="ui.OfferAvailabilityDialog.cancel.press" signalPlacement="OfferAvailabilityDialog.cancel" onPress={onClose}>{t("Cancel")}</Button>
    {reactivating ? <>
      <Button variant="secondary" disabled={busy} loading={pendingAction === "exit"} signalAction="ui.OfferAvailabilityDialog.exit.press" signalPlacement="OfferAvailabilityDialog.exit" onPress={() => onConfirm("exit")}>{t("Re-activate & Exit")}</Button>
      <Button disabled={busy || !canSend} loading={pendingAction === "send"} signalAction="ui.OfferAvailabilityDialog.send.press" signalPlacement="OfferAvailabilityDialog.send" onPress={() => onConfirm("send")}>{t("Re-activate & Send again")}</Button>
    </> : <Button loading={pendingAction === "deactivate"} signalAction="ui.OfferAvailabilityDialog.confirm.press" signalPlacement="OfferAvailabilityDialog.confirm" onPress={() => onConfirm("deactivate")}>{t("Deactivate offer")}</Button>}
  </>}>
    <Text style={styles.body}>{message}</Text>
    {!reactivating ? <Text style={styles.hint}>{t("You will be able to re-activate the offer.")}</Text> : null}
    {reactivating && !canSend ? <Text style={styles.hint}>{t("Add an email or WhatsApp number to the request before sending offers.")}</Text> : null}
    {error ? <InlineState tone="danger">{translateLabel(error)}</InlineState> : null}
  </OfferDialog>;
}

function OfferLinkActions({ guestUrl, previewUrl }: NonNullable<HotelRequest["proposalLinks"]>) {
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    if (!copied) return;
    const timer = setTimeout(() => setCopied(false), 3_000);
    return () => clearTimeout(timer);
  }, [copied]);

  const copy = monitoredAction("action.OfferLinkActions.copy", "OfferLinkActions.copy", async (signalScope) => {
    setCopied(false);
    setError(null);
    try {
      if (await Clipboard.setStringAsync(guestUrl)) {
        setCopied(true);
        return;
      }
      signalScope.fail(undefined);
    } catch (cause) {
      signalScope.fail(cause);
    }
    setError(t("Could not copy. Try again."));
  });
  const openPreview = monitoredAction("action.OfferLinkActions.preview", "OfferLinkActions.preview", async (signalScope) => {
    setError(null);
    try {
      await Linking.openURL(previewUrl);
    } catch (cause) {
      signalScope.fail(cause);
      setError(t("Could not open the offer. Please try again."));
    }
  });
  const linkProps = Platform.OS === "web"
    ? { href: previewUrl, hrefAttrs: { target: "_blank", rel: "noopener noreferrer" } }
    : { onPress: openPreview };

  return <View style={styles.offerLinkGroup}>
    <View style={styles.offerActionGroup}>
      <Pressable signalAction="ui.OfferLinkActions.preview.press" signalPlacement="OfferLinkActions.preview"
        accessibilityRole="link" style={styles.previewLink} {...linkProps}>
        <Eye aria-hidden size={theme.controls.helperIconSize} color={theme.colors.action} />
        <Text style={styles.previewLabel}>{t("Preview offer")}</Text>
      </Pressable>
      <Button signalAction="ui.OfferLinkActions.copy.press" signalPlacement="OfferLinkActions.copy" variant="secondary" size="compact" icon={copied ? Check : Copy} onPress={() => void copy()}>
        {t("Copy offer link")}
      </Button>
    </View>
    {copied ? <Text accessibilityLiveRegion="polite" style={styles.hint}>{t("Copied")}</Text> : null}
    {error ? <InlineState tone="danger">{error}</InlineState> : null}
  </View>;
}

function OfferEditor({ request, demo, baseOfferId, onClose, onSaved }: { request: HotelRequest; demo: boolean; baseOfferId: string | null; onClose: () => void; onSaved: (request: HotelRequest, action: "save" | "send") => void }) {
  const { roomOpen } = useRoomNavigation();
  const { width } = useWindowDimensions();
  const wideLayout = Platform.OS === "web" && width >= 1024;
  const editing = baseOfferId !== null;
  const existing = request.offers ?? [];
  const editedOffers = existing.filter((offer) => offerProposalId(offer) === baseOfferId);
  const limit = editing ? editedOffers.length : MAX_RESERVATION_OFFERS - existing.length;
  const [data, setData] = useState<OfferEditorData | null>(null);
  const [language, setLanguage] = useState(request.locale ?? DEFAULT_GUEST_LANGUAGE);
  const [whatsappPhone, setWhatsAppPhone] = useState("");
  const [drafts, setDrafts] = useState<Draft[]>([]);
  const [draftWithActions, setDraftWithActions] = useState<string | null>(null);
  const [expanded, setExpanded] = useState<string | null>(null);
  const [previews, setPreviews] = useState<Record<string, Preview>>({});
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState<"save" | "send" | null>(null);
  const [reload, setReload] = useState(0);
  const submitting = useRef(false);
  const submission = useRef<{ body: string; key: string } | null>(null);
  useEffect(() => {
    let active = true;
    setLoading(true); setError(null);
    void apiClient.getOfferEditor(request.id, { demo }).then((editor) => {
      if (!active) return;
      setData(editor);
      const initial = editedOffers.map((offer) => makeDraft(request, editor, offer));
      if (!initial.length) initial.push(makeDraft(request, editor));
      setDrafts(initial); setExpanded(initial.at(-1)?.key ?? null);
    }).catch((cause) => { if (active) setError(cause instanceof Error ? cause.message : t("Could not prepare offers.")); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [request.id, demo, baseOfferId, reload]);
  const onPreview = useCallback((key: string, value: Preview) => setPreviews((current) => ({ ...current, [key]: value })), []);
  const update = (key: string, patch: Partial<Draft>) => setDrafts((items) => items.map((item) => item.key === key ? { ...item, ...patch } : item));
  const close = () => { if (!submitting.current) onClose(); };
  const closeModal = () => draftWithActions ? setDraftWithActions(null) : close();
  const duplicateChoices = hasDuplicateOfferChoices(drafts, (draft) => JSON.stringify({
    ...draftInput(draft), extraIds: [...draft.extraIds].sort(),
  }));
  const ready = drafts.length > 0 && drafts.length <= limit && !duplicateChoices && drafts.every((draft) => {
    const preview = previews[draft.key];
    return !!preview?.quote && !preview.busy && preview.input === JSON.stringify(draftInput(draft));
  });
  const submittedLocalPhone = !demo && !request.whatsapp.recipient ? request.details?.phoneWithoutCountryCode : undefined;
  const confirmedPhone = submittedLocalPhone && whatsappPhone.trim() ? offerWhatsAppPhoneSchema.safeParse(whatsappPhone) : undefined;
  const submit = monitoredAction("action.OfferEditor.submit", "OfferEditor.submit", async (signalScope, action: "save" | "send") => {
    const apiClient = scopedApiClient(signalScope);
    if (submitting.current || !ready || (action === "send" && confirmedPhone?.success === false)) return;
    const input: SendReservationOffersInput = { baseOfferId, language, sendNotifications: action === "send",
      ...(action === "send" && confirmedPhone?.success ? { whatsappPhone: confirmedPhone.data } : {}),
      offers: drafts.map((draft) => ({ ...draftInput(draft), quotedTotalCents: previews[draft.key]!.quote!.totalCents })) };
    const body = JSON.stringify(input);
    if (submission.current?.body !== body) submission.current = { body, key: newOfferKey() };
    submitting.current = true; setSaving(action); setError(null);
    try { onSaved(await apiClient.sendReservationOffers(request.id, input, submission.current.key, { demo }), action); }
    catch (cause) { signalScope.fail(cause);
      setError(cause instanceof Error ? cause.message : t("Could not save offers. Try again."));
      setDrafts((items) => items.map((item) => ({ ...item, key: newOfferKey() })));
    } finally { submitting.current = false; setSaving(null); }
  });
  const busy = saving !== null;
  const canSave = editing && editedOffers.every(({ status }) => status !== "revoked");
  const hasRecipient = demo || !!request.email.recipient || !!request.whatsapp.recipient || confirmedPhone?.success === true;
  const canSend = hasRecipient && confirmedPhone?.success !== false;
  return <Modal visible={!roomOpen} transparent animationType="fade" onRequestClose={closeModal}>
    <View style={styles.backdrop}><SafeAreaView style={[styles.sheet, wideLayout && styles.wideSheet]}>
    <KeyboardAvoidingView style={styles.keyboard} behavior={Platform.OS === "ios" ? "padding" : undefined} aria-hidden={draftWithActions !== null} importantForAccessibility={draftWithActions ? "no-hide-descendants" : "auto"}>
      <View style={styles.header}><View style={styles.grow}><Text accessibilityRole="header" style={styles.title}>{editing ? t("Edit offer") : t("Create offer")}</Text><Text style={styles.hint}>{t("Request #")}{request.reservationNumber} · {drafts.length}/{limit}</Text></View><Button signalAction="ui.OfferEditor.close.press" signalPlacement="OfferEditor.close" variant="tertiary" icon={X} disabled={busy} onPress={close}>{t("Close")}</Button></View>
      <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        <View style={styles.note}><Text style={styles.offerTitle}>{request.guestName}</Text><Text selectable style={styles.body}>{[request.email.recipient, request.whatsapp.recipient].filter(Boolean).join(" · ") || t("No guest contact details")}</Text><Text style={styles.hint}>{request.checkIn} — {request.checkOut} · {formatOccupancy(request)} · {request.mealPlan ?? t("Choose board")}</Text>{request.note ? <Text selectable style={styles.body}>{t("Request note:")}{" "}{request.note}</Text> : null}</View>
        {submittedLocalPhone ? <View style={styles.section}>
          <Text selectable style={styles.hint}>{t("Phone")} · {submittedLocalPhone}</Text>
          <Field label={`${t("Phone / WhatsApp")} (${t("Optional")})`} value={whatsappPhone} onChangeText={setWhatsAppPhone}
            keyboardType="phone-pad" inputMode="tel" maxLength={50} editable={!busy}
            helper={confirmedPhone?.success === false ? undefined : t("Include the country code, e.g. +39.")}
            error={confirmedPhone?.success === false ? t("Include the country code, e.g. +39.") : undefined} />
        </View> : null}
        <GuestLanguageField value={language} onChange={setLanguage} disabled={busy} />
        <Text style={styles.hint}>{t("Guest details and stay settings are prefilled. Prices update automatically from your room rates. Each offer can use alternative dates, guests, board and extras.")}</Text>
        {!editing ? <Text style={styles.hint}>{t("Each offer has its own link and deadline. Accepting one expires all other offers on this reservation.")}</Text> : null}
        {loading ? <ActivityIndicator color={theme.colors.action} /> : !data ? <Button signalAction="ui.OfferEditor.setReload.press" signalPlacement="OfferEditor.setReload" onPress={() => setReload((value) => value + 1)}>{t("Try again")}</Button> : !data.rooms.length ? <InlineState tone="warning">{t("Add rooms and rates in Settings → Rooms & rates, then return to create an offer.")}</InlineState> : null}
        {data ? <View pointerEvents={busy ? "none" : "auto"} style={styles.section}>
          {drafts.map((draft, index) => <DraftOffer key={draft.key} draft={draft} index={index} request={request} demo={demo} data={data} expanded={expanded === draft.key} busy={busy} preview={previews[draft.key]} onExpand={() => setExpanded(expanded === draft.key ? null : draft.key)} onChange={(patch) => update(draft.key, patch)} onActions={drafts.length > 1 ? () => setDraftWithActions(draft.key) : undefined} onPreview={onPreview} />)}
          {!editing ? <Button signalAction="ui.OfferEditor.nextOfferAlternative.press" signalPlacement="OfferEditor.nextOfferAlternative" variant="secondary" icon={Plus} disabled={busy || !data.rooms.length || drafts.length >= limit} onPress={() => {
            if (busy || drafts.length >= limit) return;
            const next = makeDraft(request, data, undefined, drafts);
            setDrafts((items) => [...items, next]);
            setExpanded(next.key);
          }}>{t("Add offer")}</Button> : null}
        </View> : null}
      </ScrollView>
      <View style={styles.footer}>{duplicateChoices ? <InlineState tone="danger">{t("Change at least one detail to make each offer distinct.")}</InlineState> : null}{error ? <InlineState tone="danger">{translateLabel(error)}</InlineState> : null}{!hasRecipient ? <InlineState tone="warning">{t("This request needs an email or WhatsApp number before offers can be sent.")}</InlineState> : null}
        {canSave ? <>
          <Text style={styles.hint}>{t("Both options keep the same guest link.")}</Text>
          <Button signalAction="ui.OfferEditor.save.press" signalPlacement="OfferEditor.save" loading={saving === "save"} disabled={busy || loading || !ready} onPress={() => void submit("save")}>{t("Save without resending")}</Button>
        </> : null}
        <Button signalAction="ui.OfferEditor.send.press" signalPlacement="OfferEditor.send" variant={canSave ? "secondary" : "primary"} loading={saving === "send"} disabled={busy || loading || !ready || !canSend} onPress={() => void submit("send")}>{canSave ? t("Save and resend") : t("Send")}</Button>
      </View>
    </KeyboardAvoidingView>
    {draftWithActions ? <DraftOfferActionDialog onClose={() => setDraftWithActions(null)} onDelete={() => {
      setDrafts((items) => items.filter(({ key }) => key !== draftWithActions));
      setDraftWithActions(null);
    }} /> : null}
    </SafeAreaView></View>
  </Modal>;
}

function DraftOffer({ draft, index, request, demo, data, expanded, busy, preview, onExpand, onChange, onActions, onPreview }: {
  draft: Draft; index: number; request: HotelRequest; demo: boolean; data: OfferEditorData; expanded: boolean; busy: boolean; preview: Preview | undefined;
  onExpand: () => void; onChange: (patch: Partial<Draft>) => void; onActions: (() => void) | undefined; onPreview: (key: string, value: Preview) => void;
}) {
  const [extrasExpanded, setExtrasExpanded] = useState(false);
  const input = JSON.stringify(draftInput(draft));
  useEffect(() => {
    let active = true;
    onPreview(draft.key, { input, quote: null, error: null, busy: true });
    const timeout = setTimeout(() => {
      const parsed = reservationOfferInputSchema.safeParse(JSON.parse(input));
      if (!parsed.success) { onPreview(draft.key, { input, quote: null, error: t("Check the dates, guests and percentages before calculating."), busy: false }); return; }
      void apiClient.previewReservationOffer(request.id, parsed.data, { demo }).then((quote) => { if (active) onPreview(draft.key, { input, quote, error: null, busy: false }); })
        .catch((cause) => { if (active) onPreview(draft.key, { input, quote: null, error: cause instanceof Error ? cause.message : t("Could not calculate the rate."), busy: false }); });
    }, 250);
    return () => { active = false; clearTimeout(timeout); };
  }, [input, request.id, demo, draft.key, onPreview]);
  const plans = data.plans.filter((plan) => plan.roomId === draft.roomId && plan.mealPlan === draft.mealPlan);
  const selectRoomOrBoard = (patch: Pick<Partial<Draft>, "roomId" | "mealPlan">) => {
    const plan = data.plans.find((plan) => plan.roomId === (patch.roomId ?? draft.roomId) && plan.mealPlan === (patch.mealPlan ?? draft.mealPlan));
    onChange({ ...patch, planCode: plan?.planCode ?? "", planName: plan?.planName ?? t("Stay offer") });
  };
  const room = data.rooms.find(({ id }) => id === draft.roomId);
  const savedOffer = request.offers?.find(({ roomId }) => roomId === draft.roomId);
  const roomName = room?.name ?? savedOffer?.roomName;
  const nameTranslations = room ? room.nameTranslations : savedOffer?.roomNameTranslations;
  const activeExtras = data.settings.extras.filter((extra) => extra.active);
  const selectedExtraIds = draft.extraIds.filter((id) => activeExtras.some((extra) => extra.id === id));
  const extrasLabel = selectedExtraIds.length
    ? t("Extras · {{v0}} selected", { v0: selectedExtraIds.length })
    : t("Extras");
  return <View style={styles.offer}>
    <View style={styles.heading}>
      <View style={styles.draftSummary}>
        <View style={styles.grow}>
          <View style={styles.offerName}>
            <Text style={styles.offerTitle}>{t("Offer")} {index + 1} ·</Text>
            {roomName ? <RoomLink roomId={draft.roomId} name={roomName} nameTranslations={nameTranslations} style={styles.offerTitle} /> : <Text style={styles.offerTitle}>{t("Choose room")}</Text>}
          </View>
          <Text style={styles.hint}>{draft.planName} · {draft.mealPlan}</Text>
        </View>
        <Pressable signalAction="ui.DraftOffer.onExpand.press" signalPlacement="DraftOffer.onExpand" accessibilityRole="button" accessibilityLabel={t("{{v0}} offer {{v1}}", { v0: expanded ? "Collapse" : "Expand", v1: index + 1 })} accessibilityState={{ expanded }} onPress={onExpand} style={styles.draftToggle}>
          <Text style={styles.offerTitle}>{preview?.quote ? offerMoney(preview.quote.totalCents, preview.quote.currency) : "Calculating…"}</Text>
          {expanded ? <ChevronUp size={18} color={theme.colors.textMuted} /> : <ChevronDown size={18} color={theme.colors.textMuted} />}
        </Pressable>
      </View>
      {onActions ? <Button signalAction="ui.DraftOffer.deactivate.press" signalPlacement="DraftOffer.deactivate" variant="secondary" disabled={busy} icon={Ban} onPress={onActions}>{t("Deactivate")}</Button> : null}
    </View>
    {expanded ? <View style={styles.section}>
      <View style={styles.row}><View style={styles.grow}><FilterDateField label={t("Offer {{v0}} check-in", { v0: index + 1 })} value={draft.checkIn} onChange={(checkIn) => onChange({ checkIn })} /></View><View style={styles.grow}><FilterDateField label={t("Offer {{v0}} check-out", { v0: index + 1 })} value={draft.checkOut} initialDate={draft.checkIn} onChange={(checkOut) => onChange({ checkOut })} /></View></View>
      <RoomGuestFields value={{ mealPlan: draft.mealPlan || null, adults: draft.adults, childAges: draft.childAges }} onChange={(patch) => {
        if ("mealPlan" in patch) selectRoomOrBoard({ mealPlan: patch.mealPlan ?? "" });
        else onChange({ ...(patch.adults !== undefined ? { adults: patch.adults } : {}), ...(patch.childAges !== undefined ? { childAges: patch.childAges } : {}) });
      }} />
      <Choices roomTitles label={t("Offer {{v0}} room", { v0: index + 1 })} value={draft.roomId} options={data.rooms.map((room) => ({ value: room.id, label: t("{{v0}} · up to {{v1}}", { v0: staffRoomName(room), v1: room.maxGuests }) }))} onChange={(roomId) => selectRoomOrBoard({ roomId })} />
      <Choices label={t("Offer {{v0}} rate", { v0: index + 1 })} value={draft.planCode} options={plans.map((plan) => ({ value: plan.planCode, label: plan.planName }))} onChange={(planCode) => onChange({ planCode, planName: plans.find((plan) => plan.planCode === planCode)!.planName })} />
      {!plans.length ? <InlineState tone="warning">{t("No rate is configured for this room and board. Choose another combination or add rates in Settings.")}</InlineState> : null}
      <Field label={t("Name")} value={draft.planName} onChangeText={(planName) => onChange({ planName })} maxLength={160} />
      <Field label={t("Description")} value={draft.description} onChangeText={(description) => onChange({ description })} multiline maxLength={2000} />
      <View style={styles.row}><View style={styles.grow}><Field label={t("Discount (%)")} value={draft.discount} keyboardType="decimal-pad" onChangeText={(discount) => onChange({ discount })} /></View><View style={styles.grow}><Field label={t("Deposit (%)")} value={draft.deposit} keyboardType="decimal-pad" onChangeText={(deposit) => onChange({ deposit })} /></View></View>
      <View style={styles.heading}>
        <View style={styles.grow}><Text style={styles.body}>{t("Attach payment")}</Text><Text style={styles.hint}>{t("Show payment options as soon as the guest opens this offer.")}</Text></View>
        <Switch signalPlacement="ReservationOffers" accessibilityLabel={t("Attach payment")} value={draft.attachPayment}
          disabled={busy} onValueChange={(attachPayment) => onChange({ attachPayment })} />
      </View>
      <Field label={t("Guest note")} value={draft.note} onChangeText={(note) => onChange({ note })} multiline maxLength={2000} />
      <View style={styles.extrasPanel}>
        <Pressable
          signalAction="ui.DraftOffer.toggleExtras.press"
          signalPlacement="DraftOffer.toggleExtras"
          accessibilityRole="button"
          accessibilityLabel={extrasLabel}
          aria-expanded={extrasExpanded}
          disabled={busy}
          onPress={() => setExtrasExpanded((current) => !current)}
          style={styles.extrasToggle}
        >
          <Text style={[styles.grow, styles.offerTitle]}>{extrasLabel}</Text>
          {extrasExpanded ? <ChevronUp size={18} color={theme.colors.textMuted} /> : <ChevronDown size={18} color={theme.colors.textMuted} />}
        </Pressable>
        {extrasExpanded ? <View style={styles.extrasList}>
          {activeExtras.length === 0 ? <Text style={styles.hint}>{t("No extras are available.")}</Text> : null}
          {activeExtras.map((extra) => <View key={extra.id} style={styles.heading}>
            <View style={styles.grow}>
              <Text style={styles.body}>{extra.name} · {offerMoney(extra.unitPriceCents, request.currency)}</Text>
              <Text style={styles.hint}>{translateLabel(extraChargeLabels[extra.chargeMode])}{extra.description ? ` · ${extra.description}` : ""}</Text>
            </View>
            <Switch
              signalPlacement="ReservationOffers"
              accessibilityLabel={t("Offer {{v0}} extra: {{v1}}", { v0: index + 1, v1: extra.name })}
              value={draft.extraIds.includes(extra.id)}
              disabled={busy}
              onValueChange={(selected) => onChange({ extraIds: selected ? [...draft.extraIds, extra.id] : draft.extraIds.filter((id) => id !== extra.id) })}
            />
          </View>)}
        </View> : null}
      </View>
      {selectedExtraIds.length < draft.extraIds.length ? <View style={styles.smallGap}>
        <InlineState tone="warning">{t("Some previously selected extras are no longer available.")}</InlineState>
        <Button signalAction="ui.DraftOffer.onChange.press" signalPlacement="DraftOffer.onChange" variant="secondary" disabled={busy} onPress={() => onChange({ extraIds: selectedExtraIds })}>{t("Remove unavailable extras")}</Button>
      </View> : null}
      <View style={styles.note}><Text style={styles.offerTitle}>{t("Calculated price")}</Text>{preview?.busy ? <ActivityIndicator color={theme.colors.action} /> : preview?.quote ? <OfferDetails offer={preview.quote} /> : null}</View>
    </View> : null}
    {preview?.error ? <InlineState tone="danger">{preview.error}</InlineState> : null}
  </View>;
}

function makeDraft(request: HotelRequest, data: OfferEditorData, offer?: ReservationOffer, existing?: Draft[]): Draft {
  const suggestion = existing
    ? nextOfferAlternative(data, existing, request)
    : data.suggestions.find((item) => item.roomName === request.roomLabel) ?? data.suggestions[0];
  const roomId = offer?.roomId ?? suggestion?.roomId ?? (existing ? "" : data.rooms[0]?.id ?? "");
  const mealPlan = offer?.mealPlan ?? suggestion?.mealPlan ?? request.mealPlan ?? "";
  const plans = data.plans.filter((plan) => plan.roomId === roomId && plan.mealPlan === mealPlan);
  const preferredPlanCode = offer?.planCode ?? suggestion?.planCode;
  const plan = plans.find((plan) => plan.planCode === preferredPlanCode) ?? plans[0];
  return { key: newOfferKey(), roomId, planCode: plan?.planCode ?? "", planName: offer?.planName ?? plan?.planName ?? t("Stay offer"), description: offer?.description ?? "",
    checkIn: offer?.checkIn ?? request.checkIn, checkOut: offer?.checkOut ?? request.checkOut, adults: String(offer?.occupancy?.adults ?? request.occupancy.adults), childAges: (offer?.occupancy?.childAges ?? request.occupancy.childAges).map(String), mealPlan,
    extraIds: offer?.extras?.map(({ id }) => id) ?? data.settings.extras.filter((extra) => extra.active && extra.defaultSelected).map(({ id }) => id),
    discount: String(offer?.discountPercent ?? 0), deposit: String(offer?.depositPercent ?? data.settings.defaultDepositPercent), attachPayment: offer?.attachPayment ?? false, note: offer?.note ?? "" };
}
function draftInput(draft: Draft): Choice {
  return { roomId: draft.roomId, ...(draft.planCode ? { planCode: draft.planCode } : {}), pricingMode: "automatic", planName: draft.planName,
    description: draft.description, checkIn: draft.checkIn, checkOut: draft.checkOut,
    occupancy: { adults: /^\d+$/.test(draft.adults.trim()) ? Number(draft.adults) : NaN, childAges: draft.childAges.map((age) => /^\d{1,2}$/.test(age.trim()) ? Number(age) : NaN) },
    ...(draft.mealPlan ? { mealPlan: draft.mealPlan } : {}), extraIds: draft.extraIds, discountPercent: draft.discount.trim() ? Number(draft.discount.replace(",", ".")) : 0,
    depositPercent: draft.deposit.trim() ? Number(draft.deposit.replace(",", ".")) : NaN, attachPayment: draft.attachPayment, note: draft.note };
}
function Choices({ label, value, options, onChange, roomTitles }: { roomTitles?: boolean; label: string; value: string; options: Array<{ value: string; label: string }>; onChange: (value: string) => void }) {
  return <SelectField roomTitles={roomTitles ?? false} label={translateLabel(label)} value={value} options={options} onChange={onChange} />;
}
const styles = StyleSheet.create({
  section: { gap: theme.spacing[4] }, smallGap: { gap: theme.spacing[2] }, title: { ...theme.typography.h3, color: theme.colors.text, flexShrink: 1 },
  linkActions: { flexDirection: "row", alignItems: "center", flexWrap: "wrap", gap: theme.spacing[3] },
  offerActions: { flexDirection: "row", flexWrap: "wrap", alignItems: "flex-start", gap: theme.spacing[3] },
  offerActionGroup: { ...actionStyles.row, maxWidth: "100%", gap: theme.spacing[2] },
  offerLinkGroup: { maxWidth: "100%", gap: theme.spacing[2] },
  manageOfferActions: { marginStart: "auto", justifyContent: "flex-end" },
  previewLink: { ...actionStyles.associated, minHeight: theme.controls.minTarget },
  previewLabel: { ...theme.typography.bodySmallMedium, color: theme.colors.action, textDecorationLine: "underline" },
  offer: { padding: theme.spacing[4], gap: theme.spacing[4], borderWidth: 1, borderColor: theme.colors.border, borderRadius: theme.radii.lg, backgroundColor: theme.colors.surface },
  heading: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", gap: theme.spacing[3], flexWrap: "wrap" }, draftSummary: { flex: 1, minWidth: 0, flexDirection: "row", alignItems: "center", gap: theme.spacing[3] }, grow: { flex: 1, minWidth: 0 }, row: { flexDirection: "row", gap: theme.spacing[3] },
  offerName: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", columnGap: theme.spacing[1], flexShrink: 1 },
  offerBadges: { flexDirection: "row", flexWrap: "wrap", gap: theme.spacing[2], flexShrink: 1 },
  draftToggle: { ...actionStyles.associated, minHeight: theme.controls.actionSize },
  extrasPanel: { borderWidth: 1, borderColor: theme.colors.border, borderRadius: theme.radii.md },
  extrasToggle: { ...actionStyles.associated, minHeight: theme.controls.actionSize, paddingHorizontal: theme.spacing[3], paddingVertical: theme.spacing[2] },
  extrasList: { gap: theme.spacing[3], paddingHorizontal: theme.spacing[3], paddingBottom: theme.spacing[3] },
  offerTitle: { ...theme.typography.bodyMedium, color: theme.colors.text, flexShrink: 1 }, body: { ...theme.typography.bodySmall, color: theme.colors.text }, hint: { ...theme.typography.bodySmall, color: theme.colors.textSecondary },
  backdrop: { flex: 1, backgroundColor: "rgba(20, 30, 50, 0.35)", alignItems: "center", justifyContent: "center" }, sheet: { width: "100%", maxWidth: 760, maxHeight: "94%", backgroundColor: theme.colors.surface, borderRadius: theme.radii.lg, overflow: "hidden", flexShrink: 1 }, keyboard: { flexShrink: 1 },
  wideSheet: { width: "94%", maxWidth: 1120 },
  header: { padding: theme.controls.contentInset, borderBottomWidth: 1, borderColor: theme.colors.border, flexDirection: "row", alignItems: "center", gap: theme.spacing[3] }, content: { padding: theme.controls.contentInset, gap: theme.spacing[4] }, footer: { padding: theme.spacing[4], gap: theme.spacing[2], borderTopWidth: 1, borderColor: theme.colors.border },
  note: { backgroundColor: theme.colors.surfaceMuted, padding: theme.spacing[3], borderRadius: theme.radii.md, gap: theme.spacing[2] }, choices: { flexDirection: "row", flexWrap: "wrap", gap: theme.spacing[2] }, choice: { padding: theme.spacing[3], minHeight: theme.controls.minTarget, borderWidth: 1, borderColor: theme.colors.borderStrong, borderRadius: theme.radii.md }, selected: { borderColor: theme.colors.action, backgroundColor: theme.colors.actionTint },
});
