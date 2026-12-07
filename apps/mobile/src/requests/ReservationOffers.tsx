import { Switch } from "../monitoring/controls";
import { monitoredAction } from "../monitoring/actions";
import { ApiError, scopedApiClient } from "../api/client";
import { t, translateLabel, locale } from "../i18n";
import { formatOccupancy, formatTimestamp } from "./presentation";
import { hasAcceptedOffer } from "./status";

import { useCallback, useEffect, useRef, useState } from "react";
import { ActivityIndicator, KeyboardAvoidingView, Linking, Modal, Platform, ScrollView, StyleSheet, Text, View } from "react-native";
import * as Clipboard from "expo-clipboard";
import { Pressable } from "@/monitoring/Pressable";
import { SafeAreaView } from "react-native-safe-area-context";
import { Ban, Check, ChevronDown, ChevronUp, Copy, Plus, RotateCcw, Trash2, X } from "lucide-react-native";
import { DEFAULT_GUEST_LANGUAGE, MAX_RESERVATION_OFFERS, reservationOfferInputSchema, type OfferEditorData, type OfferQuote, type ReactivateReservationOfferInput, type ReservationOffer, type SendReservationOffersInput } from "@hotel/contracts";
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
import { extraChargeLabels, newOfferKey, offerMoney } from "./offer-format";
import { hasDuplicateOfferChoices, nextOfferAlternative } from "./offer-alternatives";

type Choice = SendReservationOffersInput["offers"][number];
type Draft = { key: string; roomId: string; planCode: string; planName: string; description: string; checkIn: string; checkOut: string; adults: string; childAges: string[]; mealPlan: MealPlan | ""; extraIds: string[]; discount: string; deposit: string; note: string };
type Preview = { input: string; quote: OfferQuote | null; error: string | null; busy: boolean };
type AvailabilityConfirmation = { action: "deactivate"; offerId: string }
  | { action: "reactivate"; input: ReactivateReservationOfferInput; expiresAt: string; validityHours: number };
const offerStatusLabels = { available: "Active", expired: "Expired", accepted: "Accepted", revoked: "Deactivated" } as const;

export function ReservationOffers({ request, demo, createSignal = 0, onChanged }: { request: HotelRequest; demo: boolean; createSignal?: number; onChanged: (request: HotelRequest) => void }) {
  const [mode, setMode] = useState<"create" | "edit" | null>(null);
  const [now, setNow] = useState(Date.now());
  const [saved, setSaved] = useState<"save" | "send" | null>(null);
  const [confirmation, setConfirmation] = useState<AvailabilityConfirmation | null>(null);
  const [updatingAvailability, setUpdatingAvailability] = useState(false);
  const [availabilityError, setAvailabilityError] = useState<string | null>(null);
  const [reactivatedUntil, setReactivatedUntil] = useState<string | null>(null);
  const availabilityPending = useRef(false);
  const offers = request.offers ?? [];
  const accepted = hasAcceptedOffer(request);
  const links = request.proposalLinks;
  const canDeactivate = !accepted && !!request.currentOfferId
    && offers.some((offer) => offer.status === "available" && Date.parse(offer.expiresAt) > now);
  const canReactivate = !accepted && !!request.offerReactivation && !!request.currentOfferId && !!request.offerExpiresAt;
  const updateAvailability = monitoredAction("action.ReservationOffers.updateAvailability", "ReservationOffers.updateAvailability", async (signalScope, change: AvailabilityConfirmation) => {
    if (availabilityPending.current) return;
    const apiClient = scopedApiClient(signalScope);
    availabilityPending.current = true;
    setUpdatingAvailability(true);
    setAvailabilityError(null);
    try {
      const updated = change.action === "reactivate"
        ? await apiClient.reactivateReservationOffer(request.id, change.input, { demo })
        : await apiClient.deactivateReservationOffer(request.id, change.offerId, { demo });
      onChanged(updated);
      setSaved(null);
      setReactivatedUntil(change.action === "reactivate" ? updated.offerExpiresAt ?? null : null);
      setConfirmation(null);
    } catch (error) {
      signalScope.fail(error);
      if (change.action === "reactivate" && error instanceof ApiError && error.code === "OFFER_DEADLINE_CHANGED" && change.input.keepDeadline) {
        setConfirmation({ ...change, input: { ...change.input, keepDeadline: false } });
        setAvailabilityError(t("The previous deadline has passed. Review the new duration before confirming."));
      } else {
        setAvailabilityError(error instanceof Error ? error.message : t(change.action === "reactivate"
          ? "Could not reactivate the offer. Try again." : "Could not deactivate the offer. Try again."));
      }
    } finally {
      availabilityPending.current = false;
      setUpdatingAvailability(false);
    }
  });
  const confirmAvailability = (action: AvailabilityConfirmation["action"]) => {
    const offerId = request.currentOfferId;
    if (!offerId) return;
    setAvailabilityError(null);
    if (action === "deactivate") {
      setConfirmation({ action, offerId });
    } else {
      const expiresAt = request.offerExpiresAt;
      const reactivation = request.offerReactivation;
      if (!expiresAt || !reactivation) return;
      setConfirmation({ action, expiresAt, validityHours: reactivation.validityHours,
        input: { offerId, revokedAt: reactivation.revokedAt, keepDeadline: Date.parse(expiresAt) > Date.now() },
      });
    }
  };
  const closeConfirmation = () => { if (!availabilityPending.current) setConfirmation(null); };
  useEffect(() => { const interval = setInterval(() => setNow(Date.now()), 30_000); return () => clearInterval(interval); }, []);
  useEffect(() => {
    if (createSignal > 0 && !accepted) {
      setSaved(null);
      setMode(offers.length ? "edit" : "create");
    }
  }, [createSignal]);
  return <View style={styles.section}>
    <View style={styles.heading}><Text accessibilityRole="header" style={styles.title}>{t("Offers ·")}{" "}{offers.length}/{MAX_RESERVATION_OFFERS}</Text><Button signalAction="ui.ReservationOffers.edit.press" signalPlacement="ReservationOffers.edit" variant="create" disabled={accepted || updatingAvailability} onPress={() => { setSaved(null); setMode(offers.length ? "edit" : "create"); }}>{offers.length ? t("Edit offers") : t("Create offer")}</Button></View>
    {links || canDeactivate || canReactivate ? <View style={styles.linkActions}>
      {links ? <OfferLinkActions key={links.guestUrl} {...links} /> : null}
      {canDeactivate ? <Button signalAction="ui.ReservationOffers.deactivate.press" signalPlacement="ReservationOffers.deactivate" variant="secondary" icon={Ban} onPress={() => confirmAvailability("deactivate")}>{t("Deactivate offer")}</Button> : null}
      {canReactivate ? <Button signalAction="ui.ReservationOffers.reactivate.press" signalPlacement="ReservationOffers.reactivate" variant="secondary" icon={RotateCcw} onPress={() => confirmAvailability("reactivate")}>{t("Re-activate offer")}</Button> : null}
    </View> : null}
    {reactivatedUntil ? <InlineState tone="success">{t("Offer re-activated until {{v0}}.", { v0: formatTimestamp(reactivatedUntil) })}</InlineState> : null}
    {request.note && request.attentionReason === "manual_review" ? <InlineState tone="warning">{t("Request note:")}{" "}{request.note} {" "}{t("Review it, then create and send the offer.")}</InlineState> : null}
    {offers.map((offer, index) => {
      const status = offer.status === "available" && Date.parse(offer.expiresAt) <= now ? "expired" : offer.status;
      return <View key={offer.id} style={styles.offer}>
        <View style={styles.heading}>
          <View style={styles.offerName}><Text style={styles.offerTitle}>{t("Offer")} {index + 1} ·</Text><RoomLink roomId={offer.roomId} name={offer.roomName} style={styles.offerTitle} /></View>
          <StatusPill label={t(offerStatusLabels[status])} tone={status === "accepted" ? "success" : status === "available" ? "action" : "neutral"} />
        </View>
        <OfferDetails offer={offer} />
      </View>;
    })}
    {saved ? <InlineState tone="success">{demo ? t("Offers saved in this demo. No messages were sent.") : saved === "send" ? t("Offers queued for request #{{v0}}.", { v0: request.reservationNumber }) : t("Offers saved without resending.")}</InlineState> : null}
    {mode ? <OfferEditor request={request} demo={demo} mode={mode} onClose={() => setMode(null)} onSaved={(updated, action) => { onChanged(updated); setReactivatedUntil(null); setSaved(action); setMode(null); }} /> : null}
    {confirmation ? <OfferAvailabilityDialog confirmation={confirmation} busy={updatingAvailability} error={availabilityError} onClose={closeConfirmation} onConfirm={() => void updateAvailability(confirmation)} /> : null}
  </View>;
}

function OfferAvailabilityDialog({ confirmation, busy, error, onClose, onConfirm }: {
  confirmation: AvailabilityConfirmation; busy: boolean; error: string | null; onClose: () => void; onConfirm: () => void;
}) {
  const reactivating = confirmation.action === "reactivate";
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
  return <Modal visible transparent animationType="fade" onRequestClose={onClose}>
    <View style={[styles.backdrop, styles.confirmationBackdrop]}>
      <View accessibilityViewIsModal style={styles.confirmationSheet}>
        <Text accessibilityRole="header" style={styles.title}>{t(reactivating ? "Re-activate this offer?" : "Deactivate this offer?")}</Text>
        <Text style={styles.body}>{message}</Text>
        {!reactivating ? <Text style={styles.hint}>{t("You will be able to re-activate the offer.")}</Text> : null}
        {error ? <InlineState tone="danger">{translateLabel(error)}</InlineState> : null}
        <View style={styles.confirmationActions}>
          <Button variant="secondary" disabled={busy} signalAction="ui.OfferAvailabilityDialog.cancel.press" signalPlacement="OfferAvailabilityDialog.cancel" onPress={onClose}>{t("Cancel")}</Button>
          <Button loading={busy} signalAction="ui.OfferAvailabilityDialog.confirm.press" signalPlacement="OfferAvailabilityDialog.confirm" onPress={onConfirm}>{t(reactivating ? "Re-activate offer" : "Deactivate offer")}</Button>
        </View>
      </View>
    </View>
  </Modal>;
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

  return <View style={styles.smallGap}>
    <View style={styles.linkActions}>
      <Text accessibilityRole="link" style={styles.previewLink} {...linkProps}>{t("Preview offer")}</Text>
      <Button signalAction="ui.OfferLinkActions.copy.press" signalPlacement="OfferLinkActions.copy" variant="secondary" icon={copied ? Check : Copy} onPress={() => void copy()}>
        {t("Copy offer link")}
      </Button>
      {copied ? <Text accessibilityLiveRegion="polite" style={styles.hint}>{t("Copied")}</Text> : null}
    </View>
    {error ? <InlineState tone="danger">{error}</InlineState> : null}
  </View>;
}

function OfferEditor({ request, demo, mode, onClose, onSaved }: { request: HotelRequest; demo: boolean; mode: "create" | "edit"; onClose: () => void; onSaved: (request: HotelRequest, action: "save" | "send") => void }) {
  const { roomOpen } = useRoomNavigation();
  const [data, setData] = useState<OfferEditorData | null>(null);
  const [language, setLanguage] = useState(request.locale ?? DEFAULT_GUEST_LANGUAGE);
  const [drafts, setDrafts] = useState<Draft[]>([]);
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
      const initial = (request.offers ?? []).map((offer) => makeDraft(request, editor, offer));
      if (!initial.length) initial.push(makeDraft(request, editor));
      setDrafts(initial); setExpanded(initial.at(-1)?.key ?? null);
    }).catch((cause) => { if (active) setError(cause instanceof Error ? cause.message : t("Could not prepare offers.")); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [request.id, demo, mode, reload]);
  const onPreview = useCallback((key: string, value: Preview) => setPreviews((current) => ({ ...current, [key]: value })), []);
  const update = (key: string, patch: Partial<Draft>) => setDrafts((items) => items.map((item) => item.key === key ? { ...item, ...patch } : item));
  const close = () => { if (!submitting.current) onClose(); };
  const duplicateChoices = hasDuplicateOfferChoices(drafts);
  const ready = drafts.length > 0 && !duplicateChoices && drafts.every((draft) => {
    const preview = previews[draft.key];
    return !!preview?.quote && !preview.busy && preview.input === JSON.stringify(draftInput(draft));
  });
  const submit = monitoredAction("action.OfferEditor.submit", "OfferEditor.submit", async (signalScope, action: "save" | "send") => {
    const apiClient = scopedApiClient(signalScope);
    if (submitting.current || !ready) return;
    const input: SendReservationOffersInput = { baseOfferId: request.currentOfferId ?? null, language, sendNotifications: action === "send",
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
  const canSave = mode === "edit" && !!request.currentOfferId && !request.offers?.some(({ status }) => status === "revoked");
  const canSend = demo || !!request.email.recipient || !!request.whatsapp.recipient;
  return <Modal visible={!roomOpen} transparent animationType="fade" onRequestClose={close}>
    <View style={styles.backdrop}><SafeAreaView style={styles.sheet}><KeyboardAvoidingView style={styles.keyboard} behavior={Platform.OS === "ios" ? "padding" : undefined}>
      <View style={styles.header}><View style={styles.grow}><Text accessibilityRole="header" style={styles.title}>{mode === "create" ? t("Create offer") : t("Edit offers")}</Text><Text style={styles.hint}>{t("Request #")}{request.reservationNumber} · {drafts.length}/{MAX_RESERVATION_OFFERS}</Text></View><Button signalAction="ui.OfferEditor.close.press" signalPlacement="OfferEditor.close" variant="tertiary" icon={X} disabled={busy} onPress={close}>{t("Close")}</Button></View>
      <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        <View style={styles.note}><Text style={styles.offerTitle}>{request.guestName}</Text><Text selectable style={styles.body}>{[request.email.recipient, request.whatsapp.recipient].filter(Boolean).join(" · ") || t("No guest contact details")}</Text><Text style={styles.hint}>{request.checkIn} — {request.checkOut} · {formatOccupancy(request)} · {request.mealPlan ?? t("Choose board")}</Text>{request.note ? <Text selectable style={styles.body}>{t("Request note:")}{" "}{request.note}</Text> : null}</View>
        <GuestLanguageField value={language} onChange={setLanguage} disabled={busy} />
        <Text style={styles.hint}>{t("Guest details and stay settings are prefilled. Prices update automatically from your room rates. Each offer can use alternative dates, guests, board and extras.")}</Text>
        {loading ? <ActivityIndicator color={theme.colors.action} /> : !data ? <Button signalAction="ui.OfferEditor.setReload.press" signalPlacement="OfferEditor.setReload" onPress={() => setReload((value) => value + 1)}>{t("Try again")}</Button> : !data.rooms.length ? <InlineState tone="warning">{t("Add rooms and rates in Settings → Rooms & rates, then return to create an offer.")}</InlineState> : null}
        {data ? <View pointerEvents={busy ? "none" : "auto"} style={styles.section}>
          {drafts.map((draft, index) => <DraftOffer key={draft.key} draft={draft} index={index} request={request} demo={demo} data={data} expanded={expanded === draft.key} removable={drafts.length > 1} busy={busy} preview={previews[draft.key]} onExpand={() => setExpanded(expanded === draft.key ? null : draft.key)} onChange={(patch) => update(draft.key, patch)} onRemove={() => setDrafts((items) => items.filter((item) => item.key !== draft.key))} onPreview={onPreview} />)}
          <Button signalAction="ui.OfferEditor.nextOfferAlternative.press" signalPlacement="OfferEditor.nextOfferAlternative" variant="secondary" icon={Plus} disabled={busy || !data.rooms.length || drafts.length >= MAX_RESERVATION_OFFERS || !nextOfferAlternative(data, drafts, request)} onPress={() => { if (busy || drafts.length >= MAX_RESERVATION_OFFERS || !nextOfferAlternative(data, drafts, request)) return; const next = makeDraft(request, data, undefined, drafts); setDrafts((items) => [...items, next]); setExpanded(next.key); }}>{t("Add offer")}</Button>
        </View> : null}
      </ScrollView>
      <View style={styles.footer}>{duplicateChoices ? <InlineState tone="danger">{t("Choose a different room, rate, board or stay dates for each offer.")}</InlineState> : null}{error ? <InlineState tone="danger">{translateLabel(error)}</InlineState> : null}{!request.email.recipient && !request.whatsapp.recipient ? <InlineState tone="warning">{t("This request needs an email or WhatsApp number before offers can be sent.")}</InlineState> : null}
        {canSave ? <>
          <Text style={styles.hint}>{t("Both options keep the same guest link.")}</Text>
          <Button signalAction="ui.OfferEditor.save.press" signalPlacement="OfferEditor.save" loading={saving === "save"} disabled={busy || loading || !ready} onPress={() => void submit("save")}>{t("Save without resending")}</Button>
        </> : null}
        <Button signalAction="ui.OfferEditor.send.press" signalPlacement="OfferEditor.send" variant={canSave ? "secondary" : "primary"} loading={saving === "send"} disabled={busy || loading || !ready || !canSend} onPress={() => void submit("send")}>{canSave ? t("Save and resend") : t("Send")}</Button>
      </View>
    </KeyboardAvoidingView></SafeAreaView></View>
  </Modal>;
}

function DraftOffer({ draft, index, request, demo, data, expanded, removable, busy, preview, onExpand, onChange, onRemove, onPreview }: {
  draft: Draft; index: number; request: HotelRequest; demo: boolean; data: OfferEditorData; expanded: boolean; removable: boolean; busy: boolean; preview: Preview | undefined;
  onExpand: () => void; onChange: (patch: Partial<Draft>) => void; onRemove: () => void; onPreview: (key: string, value: Preview) => void;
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
  const roomName = data.rooms.find(({ id }) => id === draft.roomId)?.name
    ?? request.offers?.find(({ roomId }) => roomId === draft.roomId)?.roomName;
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
            {roomName ? <RoomLink roomId={draft.roomId} name={roomName} style={styles.offerTitle} /> : <Text style={styles.offerTitle}>{t("Choose room")}</Text>}
          </View>
          <Text style={styles.hint}>{draft.planName} · {draft.mealPlan}</Text>
        </View>
        <Pressable signalAction="ui.DraftOffer.onExpand.press" signalPlacement="DraftOffer.onExpand" accessibilityRole="button" accessibilityLabel={t("{{v0}} offer {{v1}}", { v0: expanded ? "Collapse" : "Expand", v1: index + 1 })} accessibilityState={{ expanded }} onPress={onExpand} style={styles.draftToggle}>
          <Text style={styles.offerTitle}>{preview?.quote ? offerMoney(preview.quote.totalCents, preview.quote.currency) : "Calculating…"}</Text>
          {expanded ? <ChevronUp size={18} color={theme.colors.textMuted} /> : <ChevronDown size={18} color={theme.colors.textMuted} />}
        </Pressable>
      </View>
      {removable ? <Pressable signalAction="ui.DraftOffer.onRemove.press" signalPlacement="DraftOffer.onRemove" accessibilityRole="button" accessibilityLabel={t("Remove offer")} onPress={onRemove} style={actionStyles.iconButton}><Trash2 size={18} color={theme.colors.danger} /></Pressable> : null}
    </View>
    {expanded ? <View style={styles.section}>
      <View style={styles.row}><View style={styles.grow}><FilterDateField label={t("Offer {{v0}} check-in", { v0: index + 1 })} value={draft.checkIn} onChange={(checkIn) => onChange({ checkIn })} /></View><View style={styles.grow}><FilterDateField label={t("Offer {{v0}} check-out", { v0: index + 1 })} value={draft.checkOut} onChange={(checkOut) => onChange({ checkOut })} /></View></View>
      <RoomGuestFields value={{ mealPlan: draft.mealPlan || null, adults: draft.adults, childAges: draft.childAges }} onChange={(patch) => {
        if ("mealPlan" in patch) selectRoomOrBoard({ mealPlan: patch.mealPlan ?? "" });
        else onChange({ ...(patch.adults !== undefined ? { adults: patch.adults } : {}), ...(patch.childAges !== undefined ? { childAges: patch.childAges } : {}) });
      }} />
      <Choices label={t("Offer {{v0}} room", { v0: index + 1 })} value={draft.roomId} options={data.rooms.map((room) => ({ value: room.id, label: t("{{v0}} · up to {{v1}}", { v0: room.name, v1: room.maxGuests }) }))} onChange={(roomId) => selectRoomOrBoard({ roomId })} />
      <Choices label={t("Offer {{v0}} rate", { v0: index + 1 })} value={draft.planCode} options={plans.map((plan) => ({ value: plan.planCode, label: plan.planName }))} onChange={(planCode) => onChange({ planCode, planName: plans.find((plan) => plan.planCode === planCode)!.planName })} />
      {!plans.length ? <InlineState tone="warning">{t("No rate is configured for this room and board. Choose another combination or add rates in Settings.")}</InlineState> : null}
      <Field label={t("Name")} value={draft.planName} onChangeText={(planName) => onChange({ planName })} maxLength={160} />
      <Field label={t("Description")} value={draft.description} onChangeText={(description) => onChange({ description })} multiline maxLength={2000} />
      <View style={styles.row}><View style={styles.grow}><Field label={t("Discount (%)")} value={draft.discount} keyboardType="decimal-pad" onChangeText={(discount) => onChange({ discount })} /></View><View style={styles.grow}><Field label={t("Deposit (%)")} value={draft.deposit} keyboardType="decimal-pad" onChangeText={(deposit) => onChange({ deposit })} /></View></View>
      <Field label={t("Guest note")} value={draft.note} onChangeText={(note) => onChange({ note })} multiline maxLength={2000} />
      <View style={styles.extrasPanel}>
        <Pressable
          signalAction="ui.DraftOffer.toggleExtras.press"
          signalPlacement="DraftOffer.toggleExtras"
          accessibilityRole="button"
          accessibilityLabel={extrasLabel}
          accessibilityState={{ expanded: extrasExpanded, disabled: busy }}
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
              trackColor={{ true: theme.colors.action }}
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
    discount: String(offer?.discountPercent ?? 0), deposit: String(offer?.depositPercent ?? data.settings.defaultDepositPercent), note: offer?.note ?? "" };
}
function draftInput(draft: Draft): Choice {
  return { roomId: draft.roomId, ...(draft.planCode ? { planCode: draft.planCode } : {}), pricingMode: "automatic", planName: draft.planName,
    description: draft.description, checkIn: draft.checkIn, checkOut: draft.checkOut,
    occupancy: { adults: /^\d+$/.test(draft.adults.trim()) ? Number(draft.adults) : NaN, childAges: draft.childAges.map((age) => /^\d{1,2}$/.test(age.trim()) ? Number(age) : NaN) },
    ...(draft.mealPlan ? { mealPlan: draft.mealPlan } : {}), extraIds: draft.extraIds, discountPercent: draft.discount.trim() ? Number(draft.discount.replace(",", ".")) : 0,
    depositPercent: draft.deposit.trim() ? Number(draft.deposit.replace(",", ".")) : NaN, note: draft.note };
}
function Choices({ label, value, options, onChange }: { label: string; value: string; options: Array<{ value: string; label: string }>; onChange: (value: string) => void }) {
  return <SelectField label={translateLabel(label)} value={value} options={options} onChange={onChange} />;
}
const styles = StyleSheet.create({
  section: { gap: theme.spacing[4] }, smallGap: { gap: theme.spacing[2] }, title: { ...theme.typography.h3, color: theme.colors.text, flexShrink: 1 },
  linkActions: { flexDirection: "row", alignItems: "center", flexWrap: "wrap", gap: theme.spacing[3] },
  previewLink: { ...theme.typography.bodyMedium, color: theme.colors.action, textDecorationLine: "underline", paddingVertical: theme.spacing[3] },
  offer: { padding: theme.spacing[4], gap: theme.spacing[4], borderWidth: 1, borderColor: theme.colors.border, borderRadius: theme.radii.lg, backgroundColor: theme.colors.surface },
  heading: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", gap: theme.spacing[3], flexWrap: "wrap" }, draftSummary: { flex: 1, minWidth: 0, flexDirection: "row", alignItems: "center", gap: theme.spacing[3] }, grow: { flex: 1, minWidth: 0 }, row: { flexDirection: "row", gap: theme.spacing[3] },
  offerName: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", columnGap: theme.spacing[1], flexShrink: 1 },
  draftToggle: { ...actionStyles.associated, minHeight: theme.controls.actionSize },
  extrasPanel: { borderWidth: 1, borderColor: theme.colors.border, borderRadius: theme.radii.md },
  extrasToggle: { ...actionStyles.associated, minHeight: theme.controls.actionSize, paddingHorizontal: theme.spacing[3], paddingVertical: theme.spacing[2] },
  extrasList: { gap: theme.spacing[3], paddingHorizontal: theme.spacing[3], paddingBottom: theme.spacing[3] },
  offerTitle: { ...theme.typography.bodyMedium, color: theme.colors.text, flexShrink: 1 }, body: { ...theme.typography.bodySmall, color: theme.colors.text }, hint: { ...theme.typography.bodySmall, color: theme.colors.textSecondary },
  backdrop: { flex: 1, backgroundColor: "rgba(20, 30, 50, 0.35)", alignItems: "center", justifyContent: "center" }, sheet: { width: "100%", maxWidth: 760, maxHeight: "94%", backgroundColor: theme.colors.surface, borderRadius: theme.radii.lg, overflow: "hidden", flexShrink: 1 }, keyboard: { flexShrink: 1 },
  confirmationBackdrop: { padding: theme.controls.contentInset },
  confirmationSheet: { width: "100%", maxWidth: 440, backgroundColor: theme.colors.surface, borderRadius: theme.radii.lg, padding: theme.controls.contentInset, gap: theme.spacing[3] },
  confirmationActions: { flexDirection: "row", justifyContent: "flex-end", flexWrap: "wrap", gap: theme.spacing[2], marginTop: theme.spacing[2] },
  header: { padding: theme.controls.contentInset, borderBottomWidth: 1, borderColor: theme.colors.border, flexDirection: "row", alignItems: "center", gap: theme.spacing[3] }, content: { padding: theme.controls.contentInset, gap: theme.spacing[4] }, footer: { padding: theme.spacing[4], gap: theme.spacing[2], borderTopWidth: 1, borderColor: theme.colors.border },
  note: { backgroundColor: theme.colors.surfaceMuted, padding: theme.spacing[3], borderRadius: theme.radii.md, gap: theme.spacing[2] }, choices: { flexDirection: "row", flexWrap: "wrap", gap: theme.spacing[2] }, choice: { padding: theme.spacing[3], minHeight: theme.controls.minTarget, borderWidth: 1, borderColor: theme.colors.borderStrong, borderRadius: theme.radii.md }, selected: { borderColor: theme.colors.action, backgroundColor: theme.colors.actionTint },
});
