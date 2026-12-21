import { RoomTitle } from "./RoomTitle";
import { monitoredAction } from "../monitoring/actions";
import { scopedApiClient } from "../api/client";
import { t, translateLabel, locale } from "../i18n";
import { useEffect, useState, type ReactNode } from "react";
import { ActivityIndicator, AppState, Linking, Modal, Platform, StyleSheet, Text, useWindowDimensions, View } from "react-native";
import { Pressable } from "@/monitoring/Pressable";
import * as Clipboard from "expo-clipboard";
import parsePhoneNumber, { isSupportedCountry } from "libphonenumber-js";
import { ArrowRight, ArrowUpRight, Baby, BedDouble, Check, ChevronDown, ChevronUp, CircleAlert, Clock, Copy, CreditCard, Inbox, Info, Languages, Mail, MessageCircle, Minus, Moon, Phone, Plus, Search, UserRound, Users, X, type LucideIcon } from "lucide-react-native";
import { theme, type StatusColors } from "@hotel/design";
import { renderHotelEmailFooter, renderPaymentLinkEmailDraft, type HotelEmailProfile } from "@hotel/templates";
import { AUTOMATIC_SENDING_TIMEOUT_REASON, guestDeliveryRecipient, guestEmailLanguageFor, internationalGuestPhoneSchema, requestStatusLabels, type TemplateLanguage } from "@hotel/contracts";
import type { DeliverySummary, HotelRequest } from "@/api/types";
import { DetailLink } from "./DetailLink";
import { RoomLink } from "./RoomLink";
import { BoardBadge } from "./BoardBadge";
import { StatusPill } from "./StatusPill";
import { StaySummary } from "./StaySummary";
import { Tooltip } from "./Tooltip";
import { actionStyles } from "./actionStyles";
import { RequestClientStatus, useRequestClient } from "./RequestClientStatus";
import { hasAcceptedOffer, requestAppearance, requestSendingDetails, requestStatusHelp } from "../requests/status";
import { automaticOfferReviewReasons } from "../requests/automatic-offer-review";
import { contactUrl, formatOccupancyParts, formatPaymentLinkWait, formatStay, formatStaySummary, formatTimestamp, requestWait, roomsForRequest } from "../requests/presentation";
import { demoRoomReference } from "../api/demo-offers";
import { requestSourceLabels } from "../requests/sources";
import { StayPriceDetails } from "../requests/OfferDetails";
import { OfferDialog } from "../requests/OfferActionDialog";
import { Button, Field, InlineState } from "./ui";
import { href, type AvailabilitySearch } from "../navigation/routes";

const waitPillWidth = 92;

type Props = {
  request: HotelRequest;
  hotel: HotelEmailProfile;
  demo?: boolean;
  onOpen?: () => void;
  onCreateOffer?: () => void;
  onOpenAvailability?: (search: AvailabilitySearch) => void;
  onOpenClient: (clientId: string) => void;
  onChanged?: (request: HotelRequest) => void;
  children?: ReactNode;
  variant?: "card" | "list" | "page" | "stay";
};

export function RequestCard({ request, hotel, demo = false, onOpen, onCreateOffer, onOpenAvailability, onOpenClient, variant, onChanged, children }: Props) {
  const [expanded, setExpanded] = useState(false);
  const [showOriginalStay, setShowOriginalStay] = useState(false);
  const { width } = useWindowDimensions();
  const isList = variant === "list";
  const narrow = isList && width < 960;
  const isPage = variant === "page" || variant === "stay";
  const isStay = variant === "stay";
  const showContactDetails = variant === "page" || expanded;
  const { status, clientId } = useRequestClient(request.id);
  const appearance: StatusColors = requestAppearance(request);
  const sendingDetails = isStay ? [] : requestSendingDetails(request);
  const reviewReasons = isStay ? [] : automaticOfferReviewReasons(request);
  const showNoteInReview = reviewReasons.length > 0 && request.automaticOfferIssues?.some((issue) => issue.type === "guest_note");
  const reviewNote = isList && showNoteInReview && request.note ? `${t("Guest note:")} ${request.note}` : undefined;
  const occupancy = formatOccupancyParts(request);
  const linkedRooms = roomsForRequest(request);
  const demoRoom = demo && linkedRooms.length === 0 ? demoRoomReference(request.roomLabel) : undefined;
  const rooms = demoRoom ? [demoRoom] : linkedRooms;
  const wait = isStay ? null : requestWait(request);
  const paymentPending = !isStay && request.status === "payment";
  const paymentLinkDelivered = request.depositPaidAt || [request.paymentLinkChannels?.email, request.paymentLinkChannels?.whatsapp]
    .some((state) => state === "provider_accepted" || state === "delivered");
  const primaryOfferRevoked = request.offers?.some(({ id, proposalVersionId, status }) =>
    (proposalVersionId ?? id.split(":")[0]) === request.currentOfferId && status === "revoked");
  const offerContext: OfferContext | undefined = !isStay && request.status !== "cancelled" && request.currentOfferId && !primaryOfferRevoked ? {
    inquiryId: request.id,
    demo,
    language: request.locale?.toLowerCase().startsWith("en") ? "en" : "it",
    onManualSent: onChanged,
  } : undefined;
  const selectable = !onOpen;
  const textPointerEvents = selectable ? "auto" : "none";
  const number = <CopyValue value={request.reservationNumber} label={isStay ? t("Reservation number") : t("Request number")}
    display={`#${request.reservationNumber}`} selectable={selectable} compact={isList && !narrow} />;
  const guestNote = request.note ? <AdditionalDetail icon={MessageCircle}>
    <Text selectable={selectable} style={styles.text}>{t("Guest note:")}{" "}{request.note}</Text>
  </AdditionalDetail> : null;
  const confirmationNote = request.bookingConfirmationNote ? <AdditionalDetail icon={Check}>
    <Text selectable={selectable} style={styles.caption}>{t("Booking confirmation note")}{" · "}{request.bookingConfirmationNote}</Text>
  </AdditionalDetail> : null;
  const additional = variant === "page" ? <View pointerEvents={textPointerEvents} style={styles.additional}>
    <View style={styles.sectionHeading}><Info size={theme.controls.actionIconSize} style={actionStyles.icon} color={theme.colors.textMuted} /><Text selectable accessibilityRole="header" style={styles.sectionTitle}>{t("More")}</Text></View>
    <View style={[styles.additionalDetails, styles.detailsInset]}>
      <AdditionalDetail icon={Inbox} tooltip={t("When the guest’s request arrived.")}><Text selectable={selectable} style={styles.caption}>{t("Received")}{" "}{formatTimestamp(request.receivedAt)}</Text></AdditionalDetail>
      {request.receivedVia ? <AdditionalDetail icon={Inbox}><Text selectable={selectable} style={styles.caption}>{t("Received via ·")}{" "}{t(requestSourceLabels[request.receivedVia])}</Text></AdditionalDetail> : null}
      <GuestDetails request={request} selectable={selectable} />
      {showNoteInReview ? null : guestNote}
      {request.originalStay ? <AdditionalDetail icon={Clock}><View>
        <Pressable signalAction="ui.RequestCard.showOriginalStay.press" signalPlacement="RequestCard.showOriginalStay"
          accessibilityRole="button" accessibilityState={{ expanded: showOriginalStay }} onPress={() => setShowOriginalStay((value) => !value)}>
          <Text style={styles.caption}>{t("Original request")} {showOriginalStay ? "▴" : "▾"}</Text>
        </Pressable>
        {showOriginalStay ? <Text selectable={selectable} style={styles.caption}>{formatStay(request.originalStay.checkIn, request.originalStay.checkOut, true)}</Text> : null}
      </View></AdditionalDetail> : null}
      {request.details?.alternativeDates?.map((dates, index) => <AdditionalDetail key={`dates-${index}`} icon={Clock}><Text selectable={selectable} style={styles.caption}>{t("Alternative dates")}{" "}{index + 1}: {formatStay(dates.checkIn, dates.checkOut, true)}</Text></AdditionalDetail>)}
      {request.details?.additionalRooms?.map((room, index) => <AdditionalDetail key={`room-${index}`} icon={BedDouble}><Text selectable={selectable} style={styles.caption}>{t("Room {{v0}}", { v0: index + 2 })}: {room.mealPlan ?? room.requestedMealPlan ?? t("Board needed")} · {t("{{v0}} adults", { v0: room.occupancy.adults })}{room.occupancy.childAges.length ? ` · ${t("Children’s ages:")} ${room.occupancy.childAges.join(", ")}` : ""}</Text></AdditionalDetail>)}
      {request.details?.consents ? <AdditionalDetail icon={Check}><Text selectable={selectable} style={styles.caption}>{t("Data processing consent")}: {request.details.consents.privacy ? t("Yes") : t("No")} · {t("Marketing consent")}: {request.details.consents.marketing ? t("Yes") : t("No")}</Text></AdditionalDetail> : null}
      {request.locale ? <AdditionalDetail icon={Languages}><Text selectable={selectable} style={styles.caption}>{t("Guest language:")}{" "}{request.locale}</Text></AdditionalDetail> : null}
      {request.offerExpiresAt && (request.offers?.length ?? 0) <= 1 ? <AdditionalDetail icon={Clock}><Text selectable={selectable} style={styles.caption}>{t("Offer expires:")}{" "}{formatTimestamp(request.offerExpiresAt)}</Text></AdditionalDetail> : null}
      {request.acceptedAt ? <AdditionalDetail icon={Check} tooltip={t("When the guest accepted the offer.")}><Text selectable={selectable} style={styles.caption}>{t("Accepted:")}{" "}{formatTimestamp(request.acceptedAt)}</Text></AdditionalDetail> : null}
      {request.paymentLinkSentAt ? <AdditionalDetail icon={CreditCard}><Text selectable={selectable} style={styles.caption}>{t(paymentLinkDelivered ? "Payment link sent" : "Payment link marked sent:")}{" "}{formatTimestamp(request.paymentLinkSentAt)}</Text></AdditionalDetail> : null}
      {request.depositPaidAt ? <AdditionalDetail icon={Check}><Text selectable={selectable} style={styles.caption}>{t("PayPal deposit paid")}{" · "}{formatTimestamp(request.depositPaidAt)}</Text></AdditionalDetail> : null}
      {request.nexiRequestedAt ? <AdditionalDetail icon={CreditCard}><Text selectable={selectable} style={styles.caption}>{t("Nexi payment requested")}{" · "}{formatTimestamp(request.nexiRequestedAt)}</Text></AdditionalDetail> : null}
      {request.bookingFinalisedAt ? <AdditionalDetail icon={Check}><Text selectable={selectable} style={styles.caption}>{t(requestStatusLabels.booked)}{" · "}{formatTimestamp(request.bookingFinalisedAt)}</Text></AdditionalDetail> : null}
      {confirmationNote}
      {request.bookingCancelledAt ? <AdditionalDetail icon={X}>
        <Text selectable={selectable} style={styles.caption}>{t(requestStatusLabels.cancelled)}{" · "}{formatTimestamp(request.bookingCancelledAt)}
          {request.bookingCancellationNote ? `\n${t("Cancellation note")} · ${request.bookingCancellationNote}` : null}
        </Text>
      </AdditionalDetail> : null}
      {request.attentionReason && !reviewReasons.length ? <AdditionalDetail icon={CircleAlert}><Text selectable={selectable} style={styles.error}>{t("Issue:")}{" "}{request.attentionReason.replace(/_/g, " ").toLowerCase()}</Text></AdditionalDetail> : null}
      {([request.email, request.whatsapp]).map((delivery, index) => delivery.lastErrorCode ? <AdditionalDetail key={index} icon={CircleAlert}><Text selectable={selectable} style={styles.error}>{index ? "WhatsApp" : t("Email")}: {delivery.lastErrorCode.replace(/_/g, " ").toLowerCase()}</Text></AdditionalDetail> : null)}
      {request.nextAction && !reviewReasons.length ? <AdditionalDetail icon={ArrowRight}><Text selectable={selectable} style={styles.nextAction}>{t("Next:")}{" "}{translateLabel(request.nextAction)}</Text></AdditionalDetail> : null}
    </View>
  </View> : null;
  const stay = formatStaySummary(request.checkIn, request.checkOut, true);
  const waitPill = wait ? <WaitPill since={wait.since} description={wait.description} selectable={selectable} /> : null;
  const clientStatus = status !== "present" && status !== "loading" ? <RequestClientStatus inquiryId={request.id} /> : null;
  const staySummary = <StaySummary {...stay} people={occupancy.people} selectable={selectable} pointerEvents={textPointerEvents}>
    {isPage || request.occupancy.childAges.length > 0 ? <Text selectable={selectable} style={styles.text}>{occupancy.breakdown}</Text> : null}
  </StaySummary>;
  const availability = onOpenAvailability ? <AvailabilityLink onOpen={onOpenAvailability} search={{
    kind: "availabilitySearch", date: request.checkIn, occupancy: request.occupancy,
    ...(stay.nights ? { nights: stay.nights } : {}),
    ...(request.mealPlan ? { mealPlan: request.mealPlan } : {}),
    category: rooms.length === 1 ? rooms[0]!.roomId : "", ...(demo ? { demo: true } : {}),
  }} /> : null;
  const price = <View pointerEvents={textPointerEvents} style={[styles.priceWrap, isList && styles.listPrice, narrow && styles.listPriceNarrow]}>
    <Text selectable={selectable} numberOfLines={isList ? 1 : undefined} style={[styles.price, narrow && styles.listPriceText]}>
      {request.totalLabel === "—" ? "—" : new Intl.NumberFormat(locale(), { style: "currency", currency: request.currency }).format(request.totalCents / 100)}
    </Text>
  </View>;
  const board = <BoardBadge mealPlan={request.mealPlan} requestedMealPlan={request.details?.requestedMealPlan} selectable={selectable} singleLine={isList} />;
  const statusHelp = requestStatusHelp(request);
  const statusDot = <RequestStatusDot label={translateLabel(request.statusLabel)}
    description={statusHelp} appearance={appearance} reviewNote={reviewNote} />;
  const summary = <View pointerEvents="box-none" style={styles.summary}>
    <View pointerEvents={textPointerEvents} style={request.mealPlan ? styles.boardSlot : undefined}>{board}</View>
    <View pointerEvents="box-none" style={styles.stayDetails}>
      {staySummary}
      {availability}
      {isStay ? null : number}
      {variant === "page" ? <View style={styles.statusSummary}><Text selectable style={styles.statusLabel}>{t("Status")}</Text><StatusPill label={translateLabel(request.statusLabel)} appearance={appearance} selectable={selectable} /></View> : null}
      {waitPill}
      {!isPage ? statusDot : null}
    </View>
    {!isStay ? price : null}
  </View>;
  const noOffer = request.roomLabel === "No offer created";
  const noOfferInList = isList && noOffer && !rooms.length;
  const canCreateOffer = noOfferInList && !request.currentOfferId && !request.offers?.length &&
    !request.proposals?.length && !hasAcceptedOffer(request);
  const room = <View pointerEvents="box-none" style={isList ? styles.listRoom : [styles.row, styles.detailsInset]}>
    <View pointerEvents={rooms.length || noOfferInList ? "box-none" : textPointerEvents} style={[styles.entityLine, isList && styles.listEntity]}>
      {!isList ? <View pointerEvents="none"><BedDouble size={theme.controls.actionIconSize} style={actionStyles.icon} color={theme.colors.textMuted} /></View> : null}
      {rooms.length ? <View pointerEvents="box-none" style={[styles.roomLinks, isList && styles.listRoomLinks]}>
        {rooms.map(({ roomId, roomName, roomNameTranslations }) => <RoomLink key={roomId} roomId={roomId} name={roomName} nameTranslations={roomNameTranslations} lines={isList ? 1 : undefined} hideDecorations={narrow} alignedDecorations={isList && !narrow} style={styles.text} />)}
      </View> : noOfferInList ? <NoOfferReason reasons={reviewReasons} attentionReason={request.attentionReason} reviewNote={reviewNote} />
        : <RoomTitle matchName={!noOffer} selectable={selectable} lines={isList ? 1 : undefined} hideDecorations={narrow} alignedDecorations={isList && !narrow} style={styles.text}
          name={noOffer ? t("No offer created") : request.roomLabel} />}
      {canCreateOffer && onCreateOffer ? <Pressable
        signalPlacement="RequestCard.createOffer"
        accessibilityRole="button"
        accessibilityLabel={t("Create offer")}
        onPress={(event) => { event.stopPropagation(); onCreateOffer(); }}
        style={({ pressed }) => [actionStyles.helperIconButton, styles.createOffer, pressed && styles.pressed]}
      >
        <Plus aria-hidden size={theme.controls.helperIconSize} color={theme.colors.onAction} />
      </Pressable> : null}
    </View>
  </View>;
  const toggle = <Pressable signalAction="ui.RequestCard.setExpanded.press" signalPlacement="RequestCard.setExpanded" accessibilityRole="button" accessibilityLabel={isList ? t(expanded ? "Hide details" : "Show details") : t(expanded ? "Hide contact details" : "Show contact details")} accessibilityState={{ expanded }} onPress={(event) => { event.stopPropagation(); setExpanded((value) => !value); }} style={({ pressed }) => [isList ? actionStyles.helperIconButton : styles.toggle, pressed && styles.pressed]}>
    {expanded ? <ChevronUp size={theme.controls.actionIconSize} color={theme.colors.textMuted} /> : <ChevronDown size={theme.controls.actionIconSize} color={theme.colors.textMuted} />}
  </Pressable>;
  const guest = <View pointerEvents="box-none" style={isList ? [styles.listName, narrow && styles.listNameNarrow] : [styles.nameRow, styles.detailsInset]}>
    <View pointerEvents="box-none" style={[styles.clientDetails, isList && styles.listEntity]}>
      <View pointerEvents="box-none" style={[styles.inline, isList && styles.listEntity]}>
        <View pointerEvents="box-none" style={[styles.nameValue, isList && styles.listEntity]}>
          {!narrow ? <View pointerEvents="none"><UserRound size={theme.controls.actionIconSize} style={actionStyles.icon} color={theme.colors.textMuted} /></View> : null}
          {status === "present" && clientId ? <DetailLink kind="client" id={clientId} label={t("View client {{v0}}", { v0: request.guestName })} onOpen={() => onOpenClient(clientId)} style={[styles.nameButton, isList && styles.listNameText]}><Text selectable={selectable} numberOfLines={isList ? 1 : undefined} style={styles.nameLink}>{request.guestName}</Text></DetailLink> : <View pointerEvents={textPointerEvents} style={isList ? styles.listNameText : undefined}><Text selectable={selectable} numberOfLines={isList ? 1 : undefined} style={styles.name}>{request.guestName}</Text></View>}
          {isList ? toggle : null}
          {showContactDetails && !isList ? <CopyValue value={request.guestName} label={t("Client name")} iconOnly /> : null}
        </View>
        {!isList && variant !== "page" ? toggle : null}
      </View>
      {!isList ? clientStatus : null}
    </View>
  </View>;
  return <View style={isPage ? styles.page : [styles.card, { borderLeftColor: appearance.color }]}>
    {/* A sibling link covers the card. Controls above it stay independent, without nested links. */}
    {onOpen ? <DetailLink kind="reservation" id={request.id} label={t("Request #{{v0}} details", { v0: request.reservationNumber })} onOpen={onOpen} style={({ pressed }) => [StyleSheet.absoluteFill, styles.cardLink, pressed && styles.cardLinkActive]}>{null}</DetailLink> : null}
    <View pointerEvents="box-none" style={isPage ? styles.pageContent : [styles.content, isList && styles.listContent]}>
      {isPage ? <View style={styles.sectionHeading}>
        <BedDouble size={theme.controls.actionIconSize} style={actionStyles.icon} color={theme.colors.textMuted} />
        <Text selectable accessibilityRole="header" style={styles.sectionTitle}>{isStay ? t("Reservation") : t("Request")}</Text>
        {isStay ? number : null}
      </View> : null}
      {isList ? <View pointerEvents="box-none" style={[styles.listRow, narrow && styles.listRowNarrow]}>
        <View pointerEvents="box-none" style={[styles.listStay, narrow && styles.listStayNarrow]}>
          <View pointerEvents={textPointerEvents} style={[styles.listBoard, narrow && styles.listBoardNarrow]}>{board}</View>
          <Text pointerEvents={textPointerEvents} selectable={selectable} style={[styles.listCount, styles.listDates, narrow && styles.listCountNarrow]}>{stay.dates}</Text>
          <View pointerEvents={textPointerEvents} style={styles.listNights}>
            {stay.nights === null ? null : <>
              <Moon aria-hidden size={theme.controls.helperIconSize} color={theme.colors.text} />
              <Text selectable={selectable} accessibilityLabel={t("{{count}} night", { count: stay.nights })}
                style={[styles.listCount, narrow && styles.listCountNarrow]}>{stay.nights}</Text>
            </>}
          </View>
          <View pointerEvents={textPointerEvents} style={[styles.listOccupancy, narrow && styles.listOccupancyNarrow]}>
            <View style={styles.listPeople}>
              <Users aria-hidden size={theme.controls.helperIconSize} color={theme.colors.text} />
              <Text selectable={selectable} accessibilityLabel={t("{{count}} person", { count: occupancy.people })}
                style={[styles.listCount, narrow && styles.listCountNarrow]}>{occupancy.people}</Text>
            </View>
            <Text selectable={selectable} style={narrow ? styles.caption : styles.text}>
              {occupancy.children ? occupancy.breakdown : `(${t("{{count}} adult", { count: occupancy.adults })})`}
            </Text>
          </View>
          <View pointerEvents="box-none" style={actionStyles.associated}>{availability}{statusDot}</View>
        </View>
        <View pointerEvents="box-none" style={[styles.listOffer, narrow && styles.listOfferNarrow]}>
          {room}
          {guest}
          {!narrow ? <View pointerEvents="box-none" style={styles.listWait}>{waitPill}</View> : null}
          {!narrow ? <View pointerEvents="box-none" style={styles.listNumber}>{number}</View> : null}
          {price}
        </View>
      </View> : <>{summary}{room}</>}
      {isList && expanded ? <View pointerEvents="box-none" style={styles.listDetails}>
        {narrow ? <View pointerEvents="box-none" style={actionStyles.row}>{number}{waitPill}</View> : null}
        <View pointerEvents="box-none" style={actionStyles.row}>
          <CopyValue value={request.guestName} label={t("Client name")} selectable />
          {clientStatus}
        </View>
      </View> : null}
      {(!isList || expanded) && reviewReasons.length ? <View pointerEvents={textPointerEvents} style={[styles.reviewReasons, !isList && styles.detailsInset]}>
        <View style={styles.row}>
          <CircleAlert size={theme.controls.helperIconSize} style={actionStyles.helperIcon} color={theme.colors.warning} />
          <Text selectable={selectable} style={styles.reviewHeading}>{t("Automatic offer needs review")}</Text>
        </View>
        {(isPage ? reviewReasons : reviewReasons.slice(0, 1)).map((reason) => <Text key={reason} selectable={selectable} style={styles.sendingLabel}>{reason}</Text>)}
        {showNoteInReview ? guestNote : null}
      </View> : null}
      {isStay ? <View style={[styles.additionalDetails, styles.detailsInset]}>
        <GuestDetails request={request} selectable={selectable} showPhone={!showContactDetails} />
        {guestNote}
        {confirmationNote}
      </View> : null}
      {isStay ? <StayPriceDetails request={request} /> : null}
      {(!isList || expanded) && sendingDetails.length ? <View pointerEvents={textPointerEvents} style={[styles.sendingDetails, !isList && styles.detailsInset]}>
        {sendingDetails.map(({ channel, label }) => {
          const Icon = channel === "email" ? Mail : channel === "whatsapp" ? MessageCircle : Clock;
          return <View key={channel ?? "sending"} style={styles.row}>
            <Icon size={theme.controls.helperIconSize} style={actionStyles.helperIcon} color={theme.colors.textMuted} />
            <Text selectable={selectable} style={styles.sendingLabel}>{channel ? `${channel === "email" ? t("Email") : "WhatsApp"} · ` : ""}{translateLabel(label)}</Text>
          </View>;
        })}
      </View> : null}
      {variant === "page" ? <View style={[styles.sectionHeading, styles.clientHeading]}><UserRound size={theme.controls.actionIconSize} style={actionStyles.icon} color={theme.colors.textMuted} /><Text selectable accessibilityRole="header" style={styles.sectionTitle}>{t("Client")}</Text></View> : null}
      {!isList ? guest : null}
      {showContactDetails ? <View pointerEvents="box-none" style={[styles.contacts, isPage && styles.pageContacts, isPage && styles.detailsInset]}>
        <ContactDetail channel="email" hotel={hotel} demo={demo} guestLanguage={request.locale} detail={request.email} selectable={selectable} showDeliveryStatus={!isStay}
          paymentStay={paymentPending ? request : undefined} offerContext={paymentPending ? undefined : offerContext} />
        <ContactDetail channel="whatsapp" demo={demo} detail={request.whatsapp} fallbackPhone={request.details?.phoneWithoutCountryCode}
          phoneAction={!demo && onChanged && !request.whatsapp.recipient && request.details?.phoneWithoutCountryCode
            ? <RequestPhoneEditor requestId={request.id} phone={request.details.phoneWithoutCountryCode} countryCode={hotel.countryCode} onSaved={onChanged} /> : undefined}
          selectable={selectable} showDeliveryStatus={!isStay} offerContext={offerContext} />
      </View> : null}
      {additional}
      {!isList || expanded ? children : null}
    </View>
  </View>;
}

function AvailabilityLink({ search, onOpen }: { search: AvailabilitySearch; onOpen: (search: AvailabilitySearch) => void }) {
  const web = Platform.OS === "web";
  const linkProps = web ? { href: href(search), hrefAttrs: { target: "_blank", rel: "noopener noreferrer" } } : {};
  return <Pressable {...linkProps} signalPlacement="RequestCard.openAvailability" accessibilityRole="link"
    accessibilityLabel={t("Open availability")} hitSlop={theme.controls.helperHitSlop}
    onPress={(event) => { event.stopPropagation(); if (!web) onOpen(search); }}
    style={({ pressed }) => [actionStyles.helperIconButton, pressed && styles.pressed]}>
    <Search aria-hidden size={theme.controls.helperIconSize} color={theme.colors.action} />
  </Pressable>;
}

function GuestDetails({ request, selectable, showPhone = false }: { request: HotelRequest; selectable: boolean; showPhone?: boolean }) {
  return <>
    {request.occupancy.childAges.length ? <AdditionalDetail icon={Baby}><Text selectable={selectable} style={styles.caption}>{t("Children’s ages:")}{" "}{request.occupancy.childAges.join(", ")}</Text></AdditionalDetail> : null}
    {showPhone && request.details?.phoneWithoutCountryCode ? <AdditionalDetail icon={Phone}><Text selectable={selectable} style={styles.caption}>{t("Phone")}{" · "}{request.details.phoneWithoutCountryCode}</Text></AdditionalDetail> : null}
  </>;
}

function NoOfferReason({ reasons, attentionReason, reviewNote }: {
  reasons: string[]; attentionReason: HotelRequest["attentionReason"]; reviewNote?: string | undefined;
}) {
  const label = t("No offer created");
  const fallback = attentionReason === "manual_review" ? "This request needs staff review before an offer can be created."
    : attentionReason === "invalid_guest_data" ? "The guest details need to be corrected before an offer can be created."
    : attentionReason === AUTOMATIC_SENDING_TIMEOUT_REASON ? "Automatic sending did not complete within 15 minutes"
    : "No reason was recorded.";
  const description = reasons.length ? reasons.join("\n\n") : t(fallback);
  return <View pointerEvents="box-none" style={styles.noOfferReason}><Tooltip content={reviewNote ? `${description}\n\n${reviewNote}` : description} verbatim scrollable={!!reviewNote}>{({ triggerProps, visible, toggle }) =>
    <Pressable
      {...triggerProps}
      signalAction="ui.NoOfferReason.toggle.press"
      signalPlacement="NoOfferReason.toggle"
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ expanded: visible }}
      onPress={(event) => { event.stopPropagation(); toggle(); }}
      style={actionStyles.helperContent}
    >
      <Info aria-hidden size={theme.controls.helperIconSize} style={actionStyles.helperIcon} color={theme.colors.helperIcon} />
      <Text numberOfLines={1} style={[styles.text, styles.noOfferReason]}>{label}</Text>
    </Pressable>}
  </Tooltip></View>;
}

function RequestStatusDot({ label, description, appearance, reviewNote }: {
  label: string; description: string; appearance: StatusColors; reviewNote?: string | undefined;
}) {
  const help = reviewNote ? `${description}\n\n${reviewNote}` : description;
  return <Tooltip content={`${label}. ${help}`} verbatim scrollable={!!reviewNote}>{({ triggerProps, visible, toggle }) => <Pressable signalAction="ui.RequestStatusDot.toggle.press" signalPlacement="RequestStatusDot.toggle"
    {...triggerProps}
    accessibilityRole="button"
    accessibilityLabel={t("Status: {{v0}}", { v0: label })}
    accessibilityHint={help}
    accessibilityState={{ expanded: visible }}
    hitSlop={theme.controls.helperHitSlop}
    onPress={(event) => { event.stopPropagation(); toggle(); }}
    style={styles.statusDotTrigger}
  >
    <View aria-hidden pointerEvents="none" style={[styles.statusDot, { borderColor: appearance.color, backgroundColor: appearance.backgroundColor }]} />
  </Pressable>}</Tooltip>;
}

function AdditionalDetail({ icon: Icon, children, tooltip }: { icon: LucideIcon; children: ReactNode; tooltip?: string | undefined }) {
  const detail = <>
    <Icon size={theme.controls.actionIconSize} style={actionStyles.icon} color={theme.colors.textMuted} />
    {children}
  </>;
  return tooltip ? <View style={styles.additionalHint}><Tooltip content={tooltip}>{({ triggerProps, visible, toggle }) => <Pressable signalAction="ui.AdditionalDetail.toggle.press" signalPlacement="AdditionalDetail.toggle"
    {...triggerProps}
    accessibilityRole="button"
    accessibilityState={{ expanded: visible }}
    onPress={(event) => { event.stopPropagation(); toggle(); }}
    style={styles.additionalRow}
  >{detail}</Pressable>}</Tooltip></View> : <View style={styles.additionalRow}>{detail}</View>;
}

function WaitPill({ since, description, selectable }: { since: string; description: string; selectable: boolean }) {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    if (!Number.isFinite(Date.parse(since))) return;
    const update = () => setNow(Date.now());
    update();
    const timer = setInterval(update, 60_000);
    const subscription = AppState.addEventListener("change", (state) => { if (state === "active") update(); });
    return () => { clearInterval(timer); subscription.remove(); };
  }, [since]);
  const label = formatPaymentLinkWait(since, now);
  return label ? <Tooltip content={translateLabel(description)}>{({ triggerProps, visible, toggle }) => <Pressable signalAction="ui.WaitPill.toggle.press" signalPlacement="WaitPill.toggle"
    {...triggerProps}
    accessibilityRole="button"
    accessibilityLabel={`${description}: ${label}`}
    accessibilityState={{ expanded: visible }}
    hitSlop={theme.controls.helperHitSlop}
    onPress={(event) => { event.stopPropagation(); toggle(); }}
  >
    <StatusPill label={translateLabel(label)} icon={<Clock size={theme.controls.helperIconSize} color={theme.colors.textMuted} />} tone="neutral" selectable={selectable} style={styles.waitPill} />
  </Pressable>}</Tooltip> : null;
}

export function CopyValue({ value, label, display = value, iconOnly = false, selectable = false, compact = false }: { value: string; label: string; display?: string; iconOnly?: boolean; selectable?: boolean; compact?: boolean }) {
  const [state, setState] = useState<"idle" | "copied" | "failed">("idle");
  useEffect(() => {
    if (state === "idle") return;
    const timer = setTimeout(() => setState("idle"), 3_000);
    return () => clearTimeout(timer);
  }, [state]);
  const copy = monitoredAction("action.CopyValue.copy", "CopyValue.copy", async (signalScope) => {
    const apiClient = scopedApiClient(signalScope);
    try { setState(await Clipboard.setStringAsync(value) ? "copied" : "failed"); }
    catch { signalScope.fail(undefined); setState("failed"); }
  });
  const title = label.charAt(0).toUpperCase() + label.slice(1);
  return <View pointerEvents="box-none" style={styles.copyWrap}>
    <View pointerEvents="box-none" style={styles.copyRow}>
      {selectable && !iconOnly ? <Text selectable numberOfLines={compact ? 1 : undefined} style={styles.text}>{display}</Text> : null}
      <Pressable signalAction="ui.CopyValue.copy.press" signalPlacement="CopyValue.copy" accessibilityRole="button" accessibilityLabel={state === "copied" ? t("{{v0}} copied", { v0: title }) : t("Copy {{v0}}: {{v1}}", { v0: label.toLowerCase(), v1: value })} hitSlop={theme.controls.helperHitSlop} onPress={(event) => { event.stopPropagation(); void copy(); }} style={({ pressed }) => [styles.copy, (iconOnly || selectable) && styles.copyIconOnly, pressed && styles.pressed]}>
        {!selectable && !iconOnly ? <Text numberOfLines={compact ? 1 : undefined} style={styles.text}>{display}</Text> : null}
        <View pointerEvents="none" style={actionStyles.helperIconButton}>{state === "copied" ? <Check size={theme.controls.helperIconSize} color={theme.colors.success} /> : <Copy size={theme.controls.helperIconSize} color={theme.colors.helperIcon} />}</View>
      </Pressable>
    </View>
    {state !== "idle" ? <Text pointerEvents="none" accessibilityLiveRegion="polite" style={[styles.caption, state === "failed" && styles.error]}>{state === "copied" ? t("Copied") : t("Could not copy. Try again.")}</Text> : null}
  </View>;
}

type OfferContext = { inquiryId: string; demo: boolean; language: "en" | "it"; onManualSent?: ((request: HotelRequest) => void) | undefined };
type PaymentStay = Pick<HotelRequest, "guestName" | "checkIn" | "checkOut" | "offers" | "paymentLinkExpiresAt" | "proposalLinks">;

function RequestPhoneEditor({ requestId, phone, countryCode, onSaved }: {
  requestId: string;
  phone: string;
  countryCode: string | undefined;
  onSaved: (request: HotelRequest) => void;
}) {
  const [value, setValue] = useState(phone);
  const [open, setOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const parsed = internationalGuestPhoneSchema.safeParse(value);
  const openEditor = () => {
    const country = countryCode?.trim().toUpperCase();
    const suggestedPhone = country && isSupportedCountry(country)
      ? parsePhoneNumber(phone, { defaultCountry: country, extract: false })?.number
      : undefined;
    setValue(suggestedPhone ?? phone);
    setError(null);
    setOpen(true);
  };
  const close = () => { if (!saving) setOpen(false); };
  const save = monitoredAction("action.RequestPhoneEditor.save", "RequestPhoneEditor.save", async (scope) => {
    if (!parsed.success || saving) return;
    setSaving(true);
    setError(null);
    try {
      const updated = await scopedApiClient(scope).confirmRequestPhone(requestId, parsed.data);
      setOpen(false);
      onSaved(updated);
    } catch (cause) {
      scope.fail(cause);
      setError(cause instanceof Error ? cause.message : t("Could not save the phone number. Try again."));
    } finally {
      setSaving(false);
    }
  });
  return <>
    <Button variant="tertiary" size="compact" signalPlacement="RequestPhoneEditor.open"
      onPress={openEditor}>{t("Add country code")}</Button>
    {open ? <Modal visible transparent animationType="fade" onRequestClose={close}>
      <OfferDialog title={t("Add country code")} actions={<>
        <Button variant="secondary" disabled={saving} signalPlacement="RequestPhoneEditor.cancel" onPress={close}>{t("Cancel")}</Button>
        <Button loading={saving} disabled={!parsed.success} signalPlacement="RequestPhoneEditor.save" onPress={() => void save()}>{t("Save")}</Button>
      </>}>
        <Field label={t("Phone")} value={value} onChangeText={setValue} keyboardType="phone-pad" inputMode="tel"
          maxLength={50} editable={!saving} helper={t("Include the country code, e.g. +39.")} />
        {error ? <InlineState tone="danger">{translateLabel(error)}</InlineState> : null}
      </OfferDialog>
    </Modal> : null}
  </>;
}

type ContactDetailProps = (
  | { channel: "email"; hotel: HotelEmailProfile; guestLanguage?: string | undefined; paymentStay?: PaymentStay | undefined; fallbackPhone?: never; phoneAction?: never }
  | { channel: "whatsapp"; hotel?: never; guestLanguage?: never; paymentStay?: never; fallbackPhone?: string | undefined; phoneAction?: ReactNode }
) & { demo: boolean; detail: DeliverySummary; showDeliveryStatus?: boolean; selectable?: boolean; offerContext?: OfferContext | undefined };

export function ContactDetail({ channel, hotel, demo, guestLanguage, paymentStay, detail, fallbackPhone, phoneAction, showDeliveryStatus = true, selectable = false, offerContext }: ContactDetailProps) {
  const [error, setError] = useState<string | null>(null);
  const [opening, setOpening] = useState(false);
  const [confirmation, setConfirmation] = useState<{ key: string; offerId: string; language: TemplateLanguage } | null>(null);
  const [confirmationError, setConfirmationError] = useState<string | null>(null);
  const [confirming, setConfirming] = useState(false);
  const label = channel === "email" ? t("Email") : "WhatsApp";
  const displayedContact = detail.recipient || fallbackPhone;
  const contactLabel = channel === "email" ? label : t("Phone");
  const Icon = channel === "email" ? Mail : Phone;
  const accepted = paymentStay?.offers?.find((offer) => offer.status === "accepted");
  const paymentDeadline = paymentStay?.paymentLinkExpiresAt ? Date.parse(paymentStay.paymentLinkExpiresAt) : 0;
  const paymentUrl = paymentDeadline > Date.now() ? paymentStay?.proposalLinks?.guestUrl : undefined;
  const emailDraft = (contact: HotelEmailProfile) => paymentStay
    ? renderPaymentLinkEmailDraft(contact, guestLanguage, {
      guestName: paymentStay.guestName, checkIn: paymentStay.checkIn, checkOut: paymentStay.checkOut,
      proposalAccepted: Boolean(accepted),
      ...(accepted?.depositCents ? { amountCents: accepted.depositCents, currency: accepted.currency } : {}),
      ...(paymentUrl ? { url: paymentUrl } : {}),
    })
    : { text: `\n\n${renderHotelEmailFooter(contact, guestEmailLanguageFor(guestLanguage)).text}` };
  const url = contactUrl(channel, detail.recipient);
  const send = monitoredAction("action.ContactDetail.send", "ContactDetail.send", async (signalScope) => {
    if (!url || opening) return;
    setError(null);
    setOpening(true);
    let whatsappTab: Window | null = null;
    try {
      // Open the tab during the click so the browser allows it after the draft loads.
      if (Platform.OS === "web" && channel === "whatsapp") {
        whatsappTab = window.open("about:blank", "_blank");
        if (!whatsappTab) throw new Error("Could not open WhatsApp tab");
        whatsappTab.opener = null;
      }

      const api = scopedApiClient(signalScope);
      const isDemo = offerContext?.demo ?? demo;
      const [message, profile] = await Promise.all([
        offerContext ? api.getOfferShareMessage(offerContext.inquiryId, channel, {
          demo: isDemo,
          ...(channel === "whatsapp" ? { language: offerContext.language } : {}),
        }) : null,
        !offerContext && channel === "email" && !isDemo ? api.getHotel() : null,
      ]);
      const settings = await api.getMigrationTesting({ demo: isDemo });
      const recipient = guestDeliveryRecipient(channel, detail.recipient ?? null, settings);
      const draft = message ? {
        text: message.text,
        ...(message.channel === "email" ? { subject: message.subject } : {}),
      } : channel === "email" ? emailDraft(profile ? { ...profile, email: profile.senderEmail ?? null } : hotel) : undefined;
      const destination = contactUrl(channel, recipient ?? undefined, draft);
      if (!destination) throw new Error("Invalid contact");

      if (whatsappTab) {
        if (whatsappTab.closed) return;
        whatsappTab.location.replace(destination);
      } else if (Platform.OS === "web") {
        window.location.assign(destination);
      } else {
        await Linking.openURL(destination);
      }

      if (message) setConfirmation({
        key: `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}-${Math.random().toString(36).slice(2)}`,
        offerId: message.offerId,
        language: message.language,
      });
    } catch {
      whatsappTab?.close();
      signalScope.fail(undefined);
      setError(t("Could not open {{v0}}. Try again.", { v0: label }));
    } finally {
      setOpening(false);
    }
  });
  const closeConfirmation = () => {
    if (confirming) return;
    setConfirmation(null);
    setConfirmationError(null);
  };
  const confirmSent = monitoredAction("action.ContactDetail.confirmSent", "ContactDetail.confirmSent", async (signalScope) => {
    if (!confirmation || !offerContext || confirming) return;
    setConfirming(true);
    setConfirmationError(null);
    try {
      const updated = await scopedApiClient(signalScope).markManualOfferSent(
        offerContext.inquiryId, confirmation.offerId, channel, confirmation.language, confirmation.key, { demo: offerContext.demo },
      );
      setConfirmation(null);
      offerContext.onManualSent?.(updated);
    } catch {
      signalScope.fail(undefined);
      setConfirmationError(t("Could not mark sent. Try again."));
    } finally {
      setConfirming(false);
    }
  });
  const delivery = {
    sent: { label: t("Sent"), Icon: Check, color: theme.colors.success },
    pending: { label: t("Pending"), Icon: Clock, color: theme.colors.warning },
    failed: { label: t("Failed"), Icon: CircleAlert, color: theme.colors.danger },
    unused: { label: t("Not sent"), Icon: Minus, color: theme.colors.textMuted },
  }[detail.status];
  const DeliveryIcon = delivery.Icon;
  const processedAt = detail.processedAt ? formatTimestamp(detail.processedAt) : null;
  const deliveryText = detail.status === "sent" && processedAt
    ? processedAt
    : `${delivery.label}${processedAt ? ` · ${processedAt}` : ""}`;
  const deliveryHelp = detail.status === "sent"
    ? t("The offer was sent through {{v0}}. The time shows when sending was processed, not when the guest read it.", { v0: label })
    : detail.status === "pending"
      ? t("The offer is awaiting automatic sending through {{v0}}. It is queued, processing, waiting for a connection, or scheduled for an automatic retry. Sending is expected to complete automatically when the channel is ready; check the connection if it stays unavailable.", { v0: label })
      : detail.status === "failed"
        ? t("Automatic sending through {{v0}} stopped or its outcome could not be confirmed. Check the delivery issue before resending. The time shows the last processed attempt.", { v0: label })
        : t("No offer was sent through {{v0}} for this request.", { v0: label });
  return <View pointerEvents="box-none" style={styles.contact}>
    <View pointerEvents="box-none" style={styles.contactRow}>
      <View pointerEvents="box-none" style={styles.contactValue}>
        <View pointerEvents="none" style={actionStyles.icon}><Icon size={theme.controls.actionIconSize} color={theme.colors.textMuted} /></View>
        {displayedContact ? <CopyValue value={displayedContact} label={contactLabel}
          display={channel === "whatsapp" ? `${contactLabel} · ${displayedContact}` : displayedContact} selectable={selectable} />
          : <View pointerEvents={selectable ? "auto" : "none"}><Text selectable={selectable} style={styles.caption}>{channel === "whatsapp" ? t("No phone provided") : t("No email provided")}</Text></View>}
      </View>
      {url ? <Pressable signalAction="ui.ContactDetail.send.press" signalPlacement="ContactDetail.send" accessibilityRole="button"
        accessibilityLabel={t("Open {{v0}} for {{v1}}", { v0: label, v1: detail.recipient ?? "" })} accessibilityState={{ busy: opening }}
        disabled={opening} onPress={(event) => { event.stopPropagation(); void send(); }} style={({ pressed }) => [styles.send, pressed && styles.pressed, opening && styles.disabled]}>
        <Text style={styles.link}>{label}</Text>
        <ArrowUpRight size={theme.controls.actionIconSize} style={actionStyles.icon} color={theme.colors.action} />
      </Pressable> : phoneAction}
    </View>
    {showDeliveryStatus ? <View pointerEvents="box-none" style={styles.deliveryStatus}>
      <Tooltip content={deliveryHelp}>{({ triggerProps, visible, toggle }) => <Pressable signalAction="ui.ContactDetail.toggle.press" signalPlacement="ContactDetail.toggle"
        {...triggerProps}
        accessibilityRole="button"
        accessibilityLabel={t("{{v0}} offer: {{v1}}{{v2}}", { v0: label, v1: delivery.label, v2: processedAt ? `, ${processedAt}` : "" })}
        accessibilityState={{ expanded: visible }}
        hitSlop={theme.controls.helperHitSlop}
        onPress={(event) => { event.stopPropagation(); toggle(); }}
        style={styles.deliveryIndicator}
      >
        <View style={styles.deliveryIcon}><DeliveryIcon size={theme.controls.helperIconSize} color={delivery.color} /></View>
        <Text selectable={selectable} style={styles.caption}>{deliveryText}</Text>
      </Pressable>}</Tooltip>
    </View> : null}
    {error ? <Text selectable={selectable} pointerEvents={selectable ? "auto" : "none"} accessibilityRole="alert" style={styles.error}>{translateLabel(error)}</Text> : null}
    {confirmation && offerContext ? <Modal visible transparent animationType="fade" onRequestClose={closeConfirmation}>
      <View style={styles.confirmBackdrop}><View style={styles.confirmSheet}>
        <Text accessibilityRole="header" style={styles.confirmTitle}>{t("Sent?")}</Text>
        {confirmationError ? <Text accessibilityRole="alert" style={styles.error}>{confirmationError}</Text> : null}
        <View style={styles.confirmActions}>
          <Pressable signalAction="ui.ContactDetail.closeConfirmation.press" signalPlacement="ContactDetail.closeConfirmation" accessibilityRole="button" disabled={confirming} onPress={closeConfirmation} style={({ pressed }) => [styles.confirmSecondary, pressed && styles.pressed, confirming && styles.disabled]}><Text style={styles.confirmSecondaryText}>{t("Not yet")}</Text></Pressable>
          <Pressable signalAction="ui.ContactDetail.confirmSent.press" signalPlacement="ContactDetail.confirmSent" accessibilityRole="button" disabled={confirming} onPress={() => void confirmSent()} style={({ pressed }) => [styles.confirmPrimary, pressed && styles.pressed, confirming && styles.disabled]}>{confirming ? <ActivityIndicator color={theme.colors.onAction} /> : <Text style={styles.confirmPrimaryText}>{t("Yes")}</Text>}</Pressable>
        </View>
      </View></View>
    </Modal> : null}
  </View>;
}

const styles = StyleSheet.create({
  card: { position: "relative", backgroundColor: theme.colors.surface, borderWidth: 1, borderColor: theme.colors.border, borderLeftWidth: 4, borderRadius: theme.radii.lg },
  cardLink: { borderRadius: theme.radii.lg }, cardLinkActive: { backgroundColor: theme.colors.surfaceMuted },
  content: { padding: theme.spacing[4], gap: theme.spacing[1] },
  listContent: { paddingVertical: theme.spacing[1], paddingHorizontal: theme.spacing[2] },
  listRow: { flexDirection: "row", alignItems: "center", gap: theme.controls.actionGap },
  listRowNarrow: { flexDirection: "column", alignItems: "stretch", gap: theme.controls.helperGap },
  listStay: { flexDirection: "row", alignItems: "center", columnGap: theme.spacing[2], flexBasis: "48%", minWidth: 0 },
  listStayNarrow: { flexBasis: "auto", columnGap: theme.controls.helperGap },
  listCount: { ...theme.typography.button, color: theme.colors.text },
  listCountNarrow: { ...theme.typography.captionMedium },
  listDates: { flexGrow: 11, flexBasis: 0, minWidth: 0 },
  listNights: { ...actionStyles.associated, width: 52, flexShrink: 0 },
  listOccupancy: { ...actionStyles.associated, flexWrap: "wrap", flexGrow: 10, flexBasis: 0, minWidth: 0 },
  listOccupancyNarrow: { flexDirection: "column", alignItems: "flex-start" },
  listPeople: { ...actionStyles.associated, flexShrink: 0 },
  listOffer: { flexDirection: "row", alignItems: "center", gap: theme.controls.actionGap, flex: 1, minWidth: 0 },
  listOfferNarrow: { flex: 0, gap: theme.controls.helperGap },
  listBoard: { width: 40, flexShrink: 0, alignItems: "flex-start" },
  listBoardNarrow: { width: 29 },
  listNumber: { width: 82, flexShrink: 0 },
  listWait: { width: waitPillWidth, flexShrink: 0, flexDirection: "row", alignItems: "center" },
  waitPill: { minWidth: waitPillWidth },
  listRoom: { flexGrow: 4, flexBasis: 0, minWidth: 0 },
  noOfferReason: { flexShrink: 1, minWidth: 0 },
  createOffer: { backgroundColor: theme.colors.actionFill },
  listRoomLinks: { flexWrap: "nowrap", flex: 1, minWidth: 0 },
  listName: { flexGrow: 3, flexShrink: 1, flexBasis: theme.controls.helperSize + theme.controls.actionIconSize, minWidth: 0, maxWidth: 200 },
  listNameNarrow: { flexBasis: theme.controls.helperSize, maxWidth: 180 },
  listPrice: { width: 120, marginLeft: 0 },
  listPriceNarrow: { width: 86 },
  listPriceText: { ...theme.typography.captionMedium },
  listEntity: { flexWrap: "nowrap", flex: 1, minWidth: 0 },
  listNameText: { flexShrink: 1, minWidth: 0 },
  listDetails: { gap: theme.spacing[1] },
  sendingDetails: { gap: theme.spacing[1] }, sendingLabel: { ...theme.typography.captionMedium, color: theme.colors.textSecondary, flexShrink: 1 },
  reviewReasons: { gap: theme.spacing[1] }, reviewHeading: { ...theme.typography.bodySmallMedium, color: theme.colors.text, flexShrink: 1 },
  page: { flex: 1 }, pageContent: { gap: theme.spacing[1] },
  sectionHeading: { ...actionStyles.row, marginBottom: theme.spacing[2] }, sectionTitle: { ...theme.typography.h4, color: theme.colors.text },
  clientHeading: { marginTop: theme.spacing[4] },
  summary: { minHeight: theme.controls.actionSize, flexDirection: "row", alignItems: "flex-start", gap: theme.controls.actionGap },
  boardSlot: { width: theme.controls.actionSize, height: theme.controls.actionSize, flexShrink: 0, alignItems: "center", justifyContent: "center" },
  stayDetails: { ...actionStyles.row, flex: 1 },
  statusSummary: { flexDirection: "row", alignItems: "center", gap: theme.spacing[2] }, statusLabel: { ...theme.typography.caption, color: theme.colors.textMuted },
  statusDotTrigger: { minHeight: theme.controls.helperSize, alignItems: "center", justifyContent: "center" },
  statusDot: { width: theme.spacing[2], height: theme.spacing[2], borderWidth: 1, borderRadius: theme.radii.pill },
  priceWrap: { minHeight: theme.controls.actionSize, justifyContent: "center", flexShrink: 0, marginLeft: "auto" }, price: { ...theme.typography.bodyMedium, color: theme.colors.text, textAlign: "right" },
  row: { ...actionStyles.row, minHeight: theme.controls.helperSize, alignContent: "center" },
  detailsInset: { paddingLeft: theme.controls.actionSize + theme.controls.actionGap },
  entityLine: { ...actionStyles.associated, flexShrink: 1 },
  roomLinks: { flexDirection: "row", flexWrap: "wrap", columnGap: theme.controls.actionGap, flexShrink: 1 },
  text: { ...theme.typography.bodySmall, color: theme.colors.textSecondary, flexShrink: 1, minWidth: 0 },
  nameRow: { ...actionStyles.row, minHeight: theme.controls.actionSize, alignContent: "center" }, clientDetails: { ...actionStyles.row, flex: 1 },
  nameValue: { ...actionStyles.associated, flexShrink: 1 },
  inline: { ...actionStyles.row, flexShrink: 1 }, name: { ...theme.typography.bodySmall, color: theme.colors.text, flexShrink: 1 }, nameLink: { ...theme.typography.bodySmall, color: theme.colors.action, textDecorationLine: "underline" }, nameButton: { minHeight: theme.controls.actionSize, justifyContent: "center", flexShrink: 1 },
  toggle: { ...actionStyles.iconButton },
  contacts: { flexDirection: "row", flexWrap: "wrap", columnGap: theme.spacing[6], rowGap: theme.controls.actionGap }, contact: { flexShrink: 1, maxWidth: "100%", gap: theme.spacing[1] }, contactRow: { ...actionStyles.row, flexShrink: 1 }, contactValue: { ...actionStyles.associated, minHeight: theme.controls.actionSize, flexShrink: 1, minWidth: 0, maxWidth: "100%" }, send: { ...actionStyles.control, paddingHorizontal: theme.spacing[2], flexShrink: 0 }, deliveryStatus: { ...actionStyles.row },
  pageContacts: { flexDirection: "column", flexWrap: "nowrap", rowGap: theme.spacing[1], columnGap: 0 },
  deliveryIndicator: { ...actionStyles.helperContent },
  deliveryIcon: { ...actionStyles.icon, alignItems: "center", justifyContent: "center" },
  copyWrap: { flexShrink: 1, maxWidth: "100%" }, copyRow: { ...actionStyles.helperContent, flexShrink: 1 }, copy: { ...actionStyles.helperContent, flexShrink: 1 }, copyIconOnly: { width: theme.controls.helperSize, flexShrink: 0 },
  additional: { borderTopWidth: 1, borderTopColor: theme.colors.border, marginTop: theme.spacing[4], paddingTop: theme.spacing[4], gap: theme.spacing[1] },
  additionalDetails: { gap: theme.spacing[1] }, additionalRow: { ...actionStyles.associated, minHeight: theme.controls.helperSize }, additionalHint: { alignSelf: "flex-start", maxWidth: "100%" },
  caption: { ...theme.typography.caption, color: theme.colors.textMuted, flexShrink: 1 }, error: { ...theme.typography.caption, color: theme.colors.danger, flexShrink: 1 }, nextAction: { ...theme.typography.bodySmallMedium, color: theme.colors.textSecondary, flexShrink: 1 },
  link: { ...actionStyles.label, color: theme.colors.action }, pressed: { opacity: 0.65 }, disabled: { opacity: 0.45 },
  confirmBackdrop: { flex: 1, backgroundColor: "rgba(20, 30, 50, 0.35)", alignItems: "center", justifyContent: "center", padding: theme.spacing[4] },
  confirmTitle: { ...theme.typography.h3, color: theme.colors.text },
  confirmPrimaryText: { ...theme.typography.button, color: theme.colors.onAction },
  confirmSheet: { width: "100%", maxWidth: 360, backgroundColor: theme.colors.surface, borderRadius: theme.radii.lg, padding: theme.controls.contentInset, gap: theme.spacing[5] },
  confirmActions: { flexDirection: "row", gap: theme.spacing[2] },
  confirmSecondary: { flex: 1, minHeight: theme.controls.minTarget, borderRadius: theme.radii.md, borderWidth: 1, borderColor: theme.colors.border, alignItems: "center", justifyContent: "center" },
  confirmSecondaryText: { ...theme.typography.button, color: theme.colors.text },
  confirmPrimary: { flex: 1, minHeight: theme.controls.minTarget, borderRadius: theme.radii.md, backgroundColor: theme.colors.actionFill, alignItems: "center", justifyContent: "center" },
});
