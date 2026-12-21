import { hotelGuestContact, hotelSenderEmail } from "../lib/hotel-guest-contact.js";
import { withCurrentRoomDetails } from "../lib/offer-room-snapshot.js";
import { roomTitleFeaturesByRoom } from "@hotel/templates";
import { createHash, randomUUID } from "node:crypto";
import { getCountryCallingCode, isSupportedCountry, parsePhoneNumberFromString } from "libphonenumber-js/max";
import { ZodError } from "zod";
import { AUTOMATIC_SENDING_TIMEOUT_MS, AUTOMATIC_SENDING_TIMEOUT_REASON, alternativeStayReasonSchema, automaticOfferIssueSchema, receivedEnquiryDetailsSchema, requestedDateRanges, guestEmailLanguageFor, type AlternativeStayReason, type AvailabilityRoom, type AutomaticOfferIssue, type AutomaticOfferRules, type ReceivedEnquiryDetails, type TemplateLanguage } from "@hotel/contracts";
import { inquiryDeletionBlock } from "../lib/request-deletion.js";
import { DEFAULT_GUEST_LANGUAGE, DEFAULT_PROPOSAL_DEADLINE_HOURS, isoDateSchema, manualRequestSourceSchema, mealPlanSchema, occupancySchema, offerSettingsSchema, proposalExpiresAt, type BulkRequestDeletion, type CustomRoomCase, type RequestDeletionFilters, type DashboardQuery, type ExpirationSettings, type InquiryFormInput, type ManualInquiryInput, type MealPlan, type OfferEditorData, type OfferSettings, type OfferSettingsUpdate, type ReactivateReservationOfferInput, type ReservationOffer, type SendReservationOffersInput } from "@hotel/contracts";

import { buildOfferDraft, isWholeWeekStay, matchCustomRoomSlots, matchingRoomCase, matchRequestedRooms, roomFitsOccupancy, roomInventorySlots, roomStayAvailable } from "@hotel/domain";
import { observe } from "@hotel/monitoring";
import { monitoringCarrier, monitoringScope } from "../monitoring/scope.js";
import type { Monitor } from "../monitoring/workflows.js";
import { escapeHtml, requirePublicOfferUrl } from "@hotel/templates";
import { MAX_OFFER_STAY_NIGHTS, quoteReservationOffer } from "./reservation-offer-pricing.js";

import { toDomainHotel, toDomainInquiry, toDomainRatePeriod, toDomainRoom } from "../adapters/domain.js";
import { AppError, errors } from "../lib/errors.js";
import { snapshotRoomNameTranslations } from "../lib/room-name-translations.js";
import { acceptedCancellationPolicy, acceptedDeposit, acceptedStay, checksStayAvailability, depositSummary, offerPriceFields, requireCancellationPolicyAcceptance } from "../lib/accepted-stay.js";
import { createPublicToken, hashPublicToken, sealPrivateValue, unsealPrivateValue } from "../lib/public-token.js";
import { hotelDate } from "../lib/payment-availability.js";
import type { PaymentAvailabilitySettings } from "@hotel/contracts";
import { proposalUrlCiphertext as recoverProposalUrl } from "../lib/offer-proposal-url.js";
import { primaryProposal, proposalHeads } from "../lib/reservation-proposals.js";
import { offerMessageHistory } from "../lib/offer-message-history.js";
import { firstPaymentLinkSentAt } from "../lib/payment-delivery.js";
import type { BookingOfferSelection, ReservationProposal } from "@hotel/contracts";
import { verifyTestOfferToken } from "../lib/test-offer-token.js";
import { INQUIRY_CONFIRMATION_KIND, PAYMENT_LINK_KIND } from "../repositories/types.js";
import type { RoomAvailabilityRepository } from "../repositories/room-availability.js";
import type {
  AutomationRepository,
  ChannelRepository,
  DashboardFacts,
  DeliveryRecord,
  HotelProfile,
  InquiryAttentionReason,
  InquiryBundle,
  InquiryBundleCreate,
  InquiryRecord,
  OfferRecord,
  StoredOfferSettings,
} from "../repositories/types.js";
import type { NotificationEvent, NotificationService } from "./notifications.js";
import { clientIdentity } from "./client-identity.js";
import { snapshotRequestedStay } from "./inquiry-confirmation.js";
import { renderOfferDelivery } from "./offer-delivery-renderer.js";
import { allowedStayWeekdays, availableRoomIds, findAlternativeStays, type AlternativeRule, type Stay } from "./alternative-stays.js";

type QuotedInquiry = Omit<InquiryRecord, "reservationNumber">;
type OfferCatalog = Awaited<ReturnType<AutomationRepository["listCatalogForHotel"]>>;
const customCaseFailure = { ok: false as const, attentionReason: "no_matching_room" as const,
  issues: [{ type: "custom_room_case_unavailable" as const }] };

export type PublicInquiryInput = {
  guest: { name: string; email: string | null; phone: string | null; language: string };
  checkIn: string;
  checkOut: string;
  occupancy: { adults: number; childAges: number[] };
  mealPlan: MealPlan | null;
  note: string;
  source: Record<string, unknown>;
  details?: ReceivedEnquiryDetails | undefined;
};

function phoneInHotelCountry(phone: string | null | undefined, countryCode: string) {
  const country = countryCode.trim().toUpperCase();
  if (!phone || !isSupportedCountry(country)) return null;
  const number = parsePhoneNumberFromString(phone, { defaultCountry: country, extract: false });
  return number?.countryCallingCode === getCountryCallingCode(country) && number.isValid() ? number.number : null;
}

function intakeReviewIssues(inquiry: Pick<InquiryRecord, "source" | "mealPlan" | "guestEmail" | "guestPhone">, details?: ReceivedEnquiryDetails | null) {
  const issues: AutomaticOfferIssue[] = [];
  if (inquiry.source.heldForGuestNote === true) issues.push({ type: "guest_note" });
  if (details?.additionalRooms?.some(({ mealPlan }) => !mealPlan) && inquiry.mealPlan) issues.push({ type: "meal_plan_needed" });
  if (!inquiry.guestPhone && !inquiry.guestEmail) issues.push({ type: "missing_guest_contact" });
  if (!inquiry.mealPlan) issues.push({ type: "meal_plan_needed" });
  return issues;
}

function storedOfferIssues(inquiry: InquiryRecord, details: ReceivedEnquiryDetails | null): AutomaticOfferIssue[] {
  const stored = inquiry.source.automationIssues;
  const issues = Array.isArray(stored) ? stored.flatMap((issue) => {
    const parsed = automaticOfferIssueSchema.safeParse(issue);
    if (!parsed.success || (parsed.data.type === "meal_plan_needed" && inquiry.mealPlan && !details?.additionalRooms?.some(({ mealPlan }) => !mealPlan))) return [];
    if (parsed.data.type === "alternative_dates" || parsed.data.type === "additional_rooms" || parsed.data.type === "staff_review_selected") return [];
    if (parsed.data.type === "missing_phone_country_code" || parsed.data.type === "missing_guest_contact") {
      return inquiry.guestEmail || inquiry.guestPhone ? [] : [{ type: "missing_guest_contact" as const }];
    }
    return [parsed.data];
  }) : [];
  if (issues.length || inquiry.attentionReason !== "manual_review") return issues;
  return intakeReviewIssues(inquiry, details);
}

function alternativeStaySnapshot(rule: AlternativeRule, stay: Stay, days: number[], weeklyOnly: boolean, issues: readonly AutomaticOfferIssue[] = []) {
  const wholeWeeks = weeklyOnly && !isWholeWeekStay(stay.checkIn, stay.checkOut);
  const minimums = issues.flatMap((issue) => issue.type === "min_stay" ? [issue.requiredNights] : []);
  const minimumNights = minimums.length ? Math.min(...minimums) : undefined;
  const kind = rule === "weekdays" ? (wholeWeeks || minimumNights ? "combined" : "weekdays")
    : rule === "duration" ? (wholeWeeks ? "weekly" : "minimum") : "availability";
  const alternativeReason: AlternativeStayReason = {
    kind, ...(rule === "weekdays" ? { weekdays: days } : {}),
    ...(wholeWeeks ? { wholeWeeks } : {}), ...(minimumNights ? { minimumNights } : {}),
  };
  return { kind: "alternative_stays" as const, alternativeReason, ...(rule !== "availability" ? { alternativeForDateRules: true } : {}) };
}

type TestOfferSample = {
  guestName?: string;
  checkIn?: string;
  checkOut?: string;
  guestCount?: number;
  mealPlan?: MealPlan;
};

export class AutomationService {
  constructor(
    private readonly repository: AutomationRepository,
    private readonly roomAvailability: RoomAvailabilityRepository,
    private readonly channels: ChannelRepository,
    private readonly authSecret: string,
    private readonly publicBaseUrl: string,
    private readonly notifications?: NotificationService,
    private readonly monitor?: Monitor | null,
  ) {}

  async intake(publicKey: string, origin: string | undefined, idempotencyKey: string, input: PublicInquiryInput) {
    const hotel = await this.repository.findPublicHotelByKey(publicKey);
    if (!hotel) throw errors.publicHotelNotFound();
    if (!origin || !hotel.allowedOrigins.includes(origin)) throw errors.originNotAllowed();
    if (idempotencyKey.length < 1 || idempotencyKey.length > 160) throw errors.idempotencyKeyRequired();

    const heldForGuestNote = !!input.note.trim();
    return this.createInquiry(hotel, idempotencyKey, { ...input, source: { ...input.source, origin, heldForGuestNote } }, !heldForGuestNote && !!input.mealPlan);
  }

  async createFormInquiry(userId: string, idempotencyKey: string, input: InquiryFormInput) {
    const facts = await this.repository.dashboardFactsForUser(userId, []);
    if (!facts) throw errors.hotelNotFound();
    return this.createInquiry(facts.hotel, `form:${idempotencyKey}`, {
      ...input,
      source: { type: "embed", widgetVersion: "v1", heldForGuestNote: !!input.note.trim() },
    }, !input.note.trim());
  }

  async createManualInquiry(userId: string, idempotencyKey: string, input: ManualInquiryInput) {
    const facts = await this.repository.dashboardFactsForUser(userId, []);
    if (!facts) throw errors.hotelNotFound();
    return this.createInquiry(facts.hotel, `manual:${idempotencyKey}`, {
      ...input,
      source: { type: "manual", receivedVia: input.receivedVia, createdByUserId: userId },
    }, input.sendOffer, input.details?.additionalRooms?.length ? undefined : input.offers);
  }

  private async createInquiry(hotel: HotelProfile, idempotencyKey: string, input: PublicInquiryInput, sendOffer = true, choices?: ManualInquiryInput["offers"]) {
    const current = monitoringScope.getStore();
    if (current) Object.assign(current, { companyId: hotel.id, companyName: hotel.name });
    const now = new Date();
    const inquiryId = randomUUID();
    const { enquiryDetails: _untrustedDetails, consentRecordedAt: _untrustedTime, automationIssues: _untrustedIssues, roomEnquiryId: _untrustedRoomEnquiry, roomEnquiryCount: _untrustedCount, ...source } = input.source;
    const internationalPhone = clientIdentity(input.guest).normalizedPhone;
    const localPhone = internationalPhone ? null : input.guest.phone ?? input.details?.phoneWithoutCountryCode;
    const guestPhone = internationalPhone ?? phoneInHotelCountry(localPhone, hotel.countryCode);
    if (!input.guest.email && !guestPhone) {
      throw new ZodError([{ code: "custom", path: ["guest", "phone"], message: "Enter a valid phone number with country code." }]);
    }
    const details = localPhone ? { ...input.details, phoneWithoutCountryCode: localPhone } : input.details;
    const inquiry: Omit<InquiryRecord, "reservationNumber"> = {
      id: inquiryId,
      hotelId: hotel.id,
      idempotencyKey,
      guestName: input.guest.name,
      guestEmail: input.guest.email,
      guestPhone,
      locale: input.guest.language,
      checkIn: input.checkIn,
      checkOut: input.checkOut,
      occupancy: input.occupancy,
      mealPlan: input.mealPlan,
      source: { ...source, ...(details ? { enquiryDetails: details } : {}), ...(details?.consents ? { consentRecordedAt: now.toISOString() } : {}) },
      note: input.note,
      attentionReason: sendOffer ? null : "manual_review",
      currentOfferId: null,
      closedAt: null,
      bookingFinalisedAt: null,
      bookingConfirmationNote: null, bookingCancelledAt: null, bookingCancellationNote: null,
      createdAt: now,
      updatedAt: now,
    };
    const confirmation: Omit<DeliveryRecord, "createdAt" | "updatedAt"> | null = inquiry.guestEmail ? {
      id: randomUUID(),
      hotelId: hotel.id,
      inquiryId,
      offerVersionId: null,
      kind: INQUIRY_CONFIRMATION_KIND,
      channel: "email",
      state: "scheduled",
      idempotencyKey: `${inquiryId}:${INQUIRY_CONFIRMATION_KIND}`,
      recipient: inquiry.guestEmail,
      payload: { requestedStay: snapshotRequestedStay(inquiry), monitoring: monitoringCarrier() },
      attemptCount: 0,
      nextAttemptAt: now,
      providerMessageId: null,
      lastErrorCode: null,
      lastErrorMessage: null,
      processedAt: null,
    } : null;
    const additionalRooms = details?.additionalRooms ?? [];
    const multiple = sendOffer && additionalRooms.length
      ? await this.buildMultiRoomOffers(hotel, inquiry, details!, additionalRooms)
      : null;
    const result = multiple ?? (choices?.length
      ? { ok: true as const, ...await this.buildStaffInquiryOffer(hotel, inquiry, choices) }
      : sendOffer
        ? await this.buildInquiryOffer(hotel, inquiry, input.details)
        : { ok: false as const, attentionReason: "manual_review" as const, issues: intakeReviewIssues(inquiry, input.details) });

    if (!result.ok) {
      const bundle = await this.repository.createInquiryBundle({
        inquiry: {
          ...this.persistableInquiry(inquiry),
          attentionReason: result.attentionReason,
          source: { ...inquiry.source, automationIssues: result.issues },
        },
        deliveries: confirmation ? [confirmation] : [],
      });
      observe(() => this.monitor?.warn("offer.automation.deferred", { ...monitoringScope.getStore(), placement: "automation.createInquiry", attributes: { reason: result.attentionReason, replayed: bundle.replayed } }));
      if (!bundle.replayed) {
        await this.safeNotify({
          type: "inquiry",
          hotelId: hotel.id,
          inquiryId: bundle.inquiry.id,
          guestName: bundle.inquiry.guestName,
          checkIn: bundle.inquiry.checkIn,
          checkOut: bundle.inquiry.checkOut,
          mealPlan: input.mealPlan ?? input.details?.requestedMealPlan ?? null,
          attentionReason: bundle.inquiry.attentionReason,
        });
      }
      return this.intakeResponse(bundle);
    }

    const proposals = "proposals" in result
      ? result.proposals
      : [{ inquiry, draft: result.draft }];
    const bundles = proposals.map(({ inquiry: roomInquiry, draft }) => {
      const rawToken = createPublicToken();
      const proposalUrl = `${this.publicBaseUrl}/proposal/${rawToken}`;
      const offer = {
        id: randomUUID(),
        hotelId: hotel.id,
        inquiryId: roomInquiry.id,
        version: 1,
        state: "active" as const,
        publicTokenHash: hashPublicToken(rawToken),
        proposalUrlCiphertext: sealPrivateValue(proposalUrl, this.authSecret),
        snapshot: { schemaVersion: 2, ...draft, proposalValidityHours: result.proposalDeadlineHours },
        expiresAt: proposalExpiresAt(now, result.proposalDeadlineHours),
        acceptedAt: null,
        selectedOptionIndex: null,
        revokedAt: null,
      };
      return {
        proposalUrl,
        bundle: {
          inquiry: this.persistableInquiry(roomInquiry),
          offer,
          deliveries: sendOffer ? scheduledOfferDeliveries(roomInquiry, offer, now) : [],
        } satisfies InquiryBundleCreate,
      };
    });
    const [primary, ...relatedRooms] = bundles;
    const bundle = await this.repository.createInquiryBundle({
      ...primary!.bundle,
      deliveries: confirmation ? [confirmation, ...primary!.bundle.deliveries] : primary!.bundle.deliveries,
    }, relatedRooms.map(({ bundle }) => bundle));
    if (!bundle.replayed) {
      await this.safeNotify({
        type: "inquiry",
        hotelId: hotel.id,
        inquiryId: bundle.inquiry.id,
        guestName: bundle.inquiry.guestName,
        checkIn: bundle.inquiry.checkIn,
        checkOut: bundle.inquiry.checkOut,
        mealPlan: input.mealPlan,
        attentionReason: bundle.inquiry.attentionReason,
      });
    }
    return { ...this.intakeResponse(bundle), ...(bundle.replayed ? {} : { proposalUrl: primary!.proposalUrl }) };
  }

  async offerSettings(userId: string): Promise<OfferSettings> {
    const facts = await this.repository.dashboardFactsForUser(userId, []);
    if (!facts) throw errors.hotelNotFound();
    return this.settingsForHotel(facts.hotel);
  }

  async paymentAvailability(userId: string) {
    const facts = await this.repository.dashboardFactsForUser(userId, []);
    if (!facts) throw errors.hotelNotFound();
    const rule = await this.repository.findPaymentAvailabilityForHotel(facts.hotel.id);
    return { rule, rooms: [] };
  }

  async savePaymentAvailability(userId: string, rule: PaymentAvailabilitySettings) {
    const updated = await this.repository.saveOfferSettingsForUser(userId, { paymentAvailability: rule });
    if (!updated) throw errors.hotelNotFound();
    return { rule, rooms: [] };
  }

  async expirationSettings(userId: string) {
    const facts = await this.repository.dashboardFactsForUser(userId, []);
    if (!facts) throw errors.hotelNotFound();
    return this.repository.findExpirationSettingsForHotel(facts.hotel.id);
  }

  async saveExpirationSettings(userId: string, expirations: ExpirationSettings) {
    if (!await this.repository.saveOfferSettingsForUser(userId, { expirations })) throw errors.hotelNotFound();
    return expirations;
  }

  async saveOfferSettings(userId: string, settings: OfferSettingsUpdate) {
    const saved = await this.repository.saveOfferSettingsForUser(userId, settings);
    if (!saved) throw errors.hotelNotFound();
    return saved;
  }

  async saveAutomaticOfferRules(userId: string, automaticRules: NonNullable<StoredOfferSettings["automaticRules"]>): Promise<AutomaticOfferRules> {
    const saved = await this.repository.saveOfferSettingsForUser(userId, { automaticRules });
    if (!saved) throw errors.hotelNotFound();
    return saved.automaticRules;
  }

  private async settingsForHotel(hotel: HotelProfile): Promise<OfferSettings> {
    return await this.repository.findOfferSettingsForHotel(hotel.id)
      ?? offerSettingsSchema.parse({});
  }

  async offerEditor(userId: string, inquiryId: string): Promise<OfferEditorData> {
    const facts = await this.repository.dashboardFactsForUser(userId, [inquiryId]);
    if (!facts) throw errors.hotelNotFound();
    const inquiry = facts.inquiries.find(({ id }) => id === inquiryId);
    if (!inquiry) throw errors.inquiryNotFound();
    const [catalog, settings] = await Promise.all([this.repository.listCatalogForHotel(facts.hotel.id), this.settingsForHotel(facts.hotel)]);
    const details = receivedEnquiryDetailsSchema.safeParse(inquiry.source.enquiryDetails).data;
    let suggestions: OfferEditorData["suggestions"] = [];
    if (inquiry.mealPlan) {
      if (details?.alternativeDates?.length) {
        suggestions = (await this.quoteRequestedStays(facts.hotel, inquiry, details, catalog, settings)).options;
      } else {
        const result = buildOfferDraft({ hotel: toDomainHotel(facts.hotel), inquiry: toDomainInquiry(inquiry),
          rooms: catalog.rooms.map(toDomainRoom), ratePeriods: catalog.ratePeriods.map(toDomainRatePeriod),
          weeklyStaysOnly: settings.weeklyStaysOnly });
        if (result.ok) suggestions = result.draft.options.map(({ roomId, planCode }) =>
          quoteReservationOffer(facts.hotel, inquiry, { roomId, planCode, pricingMode: "automatic", note: "" }, catalog, settings));
      }
    }
    const plans = [...new Map(catalog.ratePeriods.map((rate) => [`${rate.roomId}:${rate.planCode}:${rate.mealPlan}`,
      { roomId: rate.roomId, planCode: rate.planCode, planName: rate.planName, mealPlan: rate.mealPlan }])).values()];
    return { settings, rooms: catalog.rooms.map(({ id, name, nameTranslations, maxAdults, maxChildren, maxGuests }) => ({ id, name, ...(nameTranslations ? { nameTranslations } : {}), maxAdults, maxChildren, maxGuests })), plans, suggestions };
  }

  async previewReservationOffer(userId: string, inquiryId: string, choice: SendReservationOffersInput["offers"][number]) {
    const facts = await this.repository.dashboardFactsForUser(userId, [inquiryId]);
    if (!facts) throw errors.hotelNotFound();
    const inquiry = facts.inquiries.find(({ id }) => id === inquiryId);
    if (!inquiry) throw errors.inquiryNotFound();
    const [catalog, settings] = await Promise.all([this.repository.listCatalogForHotel(facts.hotel.id), this.settingsForHotel(facts.hotel)]);
    return quoteReservationOffer(facts.hotel, inquiry, { ...choice, pricingMode: "automatic" }, catalog, settings);
  }

  private quoteCustomRooms(
    hotel: HotelProfile, catalog: OfferCatalog, settings: OfferSettings,
    inquiries: readonly QuotedInquiry[], cases: readonly (CustomRoomCase | undefined)[],
    inventory: AvailabilityRoom[], nights: number,
  ) {
    const rooms = catalog.rooms.map(toDomainRoom);
    const hotelInput = toDomainHotel(hotel);
    const ratePeriods = catalog.ratePeriods.map(toDomainRatePeriod);
    const candidates = inquiries.map((inquiry, index) => {
      const rule = cases[index];
      const excluded = new Set(rule?.rooms.filter((room) => room.excluded).map(({ roomId }) => roomId));
      const partySize = inquiry.occupancy.adults + inquiry.occupancy.childAges.length;
      const eligible = rooms.filter((room) => !excluded.has(room.id) && roomFitsOccupancy(room, inquiry.occupancy));
      if (!rule) eligible.sort((a, b) => Number(b.maxGuests === partySize) - Number(a.maxGuests === partySize) ||
        b.bookingPreference - a.bookingPreference);
      return new Map(eligible.flatMap((room) => {
        const result = buildOfferDraft({
          hotel: hotelInput, rooms: [room], ratePeriods, inquiry: toDomainInquiry(inquiry), maxOptions: 1,
          capacityRule: rule ? undefined : { rule: settings.automaticRules.roomCapacity, requestDate: hotelDate(inquiry.createdAt, hotel.timezone) },
        });
        return result.ok ? [[room.id, result.draft.options[0]!.planCode] as const] : [];
      }));
    });
    const slots = matchCustomRoomSlots(inventory, 0, nights, candidates.map((options, index) => ({
      roomIds: [...options.keys()], rule: cases[index],
    })));
    return slots?.map(({ roomId, unit }, index) => ({
      ...quoteReservationOffer(hotel, inquiries[index]!, {
        roomId, planCode: candidates[index]!.get(roomId)!, pricingMode: "automatic", note: "",
      }, catalog, settings),
      ...(unit ? { roomUnitId: unit.id, assignedRoomNumber: unit.number } : {}),
    }));
  }

  private async quoteCustomStay(
    hotel: HotelProfile, catalog: OfferCatalog, settings: OfferSettings, inquiry: QuotedInquiry, rule: CustomRoomCase,
  ) {
    const { checkIn, checkOut } = inquiry;
    const nights = (Date.parse(checkOut) - Date.parse(checkIn)) / 86_400_000;
    if (checkIn < hotelDate(inquiry.createdAt, hotel.timezone) || nights > MAX_OFFER_STAY_NIGHTS ||
      !allowedStayWeekdays(inquiry, hotel.allowedCheckInDays) ||
      (settings.weeklyStaysOnly && !isWholeWeekStay(checkIn, checkOut))) return;
    const inventory = await this.roomAvailability.list(hotel.id, { start: checkIn, endExclusive: checkOut }, "automatic-offer");
    return this.quoteCustomRooms(hotel, catalog, settings, [inquiry], [rule], inventory, nights)?.[0];
  }

  private async buildMultiRoomOffers(
    hotel: HotelProfile,
    inquiry: Omit<InquiryRecord, "reservationNumber">,
    details: ReceivedEnquiryDetails,
    additionalRooms: NonNullable<ReceivedEnquiryDetails["additionalRooms"]>,
  ) {
    if (!inquiry.mealPlan || additionalRooms.some(({ mealPlan }) => !mealPlan)) {
      return { ok: false as const, attentionReason: "manual_review" as const, issues: [{ type: "meal_plan_needed" as const }] };
    }
    const { additionalRooms: _otherRooms, requestedMealPlan, ...sharedDetails } = details;
    const requestedRooms = [{ occupancy: inquiry.occupancy, mealPlan: inquiry.mealPlan, requestedMealPlan }, ...additionalRooms];
    const [catalog, settings, paymentRule] = await Promise.all([
      this.repository.listCatalogForHotel(hotel.id), this.settingsForHotel(hotel),
      this.repository.findPaymentAvailabilityForHotel(hotel.id),
    ]);
    const domainHotel = toDomainHotel(hotel);
    const domainRooms = catalog.rooms.map(toDomainRoom);
    const preferences = new Map(domainRooms.map(({ id, bookingPreference }) => [id, bookingPreference]));
    const capacities = new Map(domainRooms.map(({ id, maxGuests }) => [id, maxGuests]));
    const capacityRule = { rule: settings.automaticRules.roomCapacity, requestDate: hotelDate(inquiry.createdAt, hotel.timezone) };
    const ratePeriods = catalog.ratePeriods.map(toDomainRatePeriod);
    const roomInquiries = requestedRooms.map((requested, index) => {
      const id = index ? randomUUID() : inquiry.id;
      return {
        ...inquiry, id, idempotencyKey: index ? id : inquiry.idempotencyKey,
        occupancy: requested.occupancy, mealPlan: requested.mealPlan,
        source: { ...inquiry.source, roomEnquiryId: inquiry.id, roomEnquiryCount: requestedRooms.length, enquiryDetails: {
          ...sharedDetails, ...(requested.requestedMealPlan ? { requestedMealPlan: requested.requestedMealPlan } : {}),
        } },
      };
    });
    const primaryCases = roomInquiries.map((room) => matchingRoomCase(settings.customRoomCases, room));
    const primaryIsCustom = primaryCases.some(Boolean);
    const requestedStayOptions = !!details.alternativeDates?.length;
    const partySizes = requestedRooms.map(({ occupancy }) => occupancy.adults + occupancy.childAges.length);
    const days = hotel.allowedCheckInDays;
    const availabilityFor = (range: { start: string; endExclusive: string }) =>
      this.roomAvailability.list(hotel.id, range, "automatic-offer");
    const quoteStay = ({ checkIn, checkOut }: Stay, inventory: AvailabilityRoom[], offset: number, nights: number) => {
      const slots = roomInventorySlots(inventory.map(({ roomId, nights: available }) => ({
        roomId, nights: available.slice(offset, offset + nights),
      })), nights, requestedRooms.length)
        .sort((left, right) => (preferences.get(right) ?? 0) - (preferences.get(left) ?? 0));
      const drafts = roomInquiries.map((roomInquiry) => domainRooms.map((room) => ({
        room, result: buildOfferDraft({
          hotel: domainHotel, rooms: [room], ratePeriods,
          inquiry: toDomainInquiry({ ...roomInquiry, checkIn, checkOut }), maxOptions: 1, capacityRule,
        }),
      })));
      const candidates = drafts.map((party) => new Map(party.flatMap(({ room, result }) =>
        result.ok ? [[room.id, result.draft.options[0]!] as const] : [])));
      const roomIds = matchRequestedRooms(slots, candidates, partySizes, capacities);
      if (!roomIds) {
        const missing = drafts.filter((_, index) => candidates[index]!.size === 0);
        const rule = !missing.length ? "availability" : missing.every((party) => party.some(({ result }) =>
          !result.ok && result.issues.some(({ type }) => type === "min_stay"))) ? "duration" : undefined;
        return { options: undefined, rule } satisfies { options: undefined; rule: AlternativeRule | undefined };
      }
      return { options: roomInquiries.map((roomInquiry, index) => {
        const { roomId, planCode } = candidates[index]!.get(roomIds[index]!)!;
        const option = quoteReservationOffer(hotel, roomInquiry, {
          roomId, planCode, checkIn, checkOut, pricingMode: "automatic", note: "",
        }, catalog, settings);
        return paymentRule.enabled && checkIn >= capacityRule.requestDate && option.depositCents > 0
          ? { ...option, attachPayment: true } : option;
      }) };
    };
    const dates = requestedDateRanges(inquiry, details).filter((stay) => !primaryIsCustom ||
      primaryCases.every((rule, index) => !rule || matchingRoomCase([rule], { ...roomInquiries[index]!, ...stay })));
    const stays = await Promise.all(dates.map(async ({ checkIn, checkOut }) => {
      const nights = (Date.parse(checkOut) - Date.parse(checkIn)) / 86_400_000;
      const parties = roomInquiries.map((room) => ({ ...room, checkIn, checkOut }));
      const cases = primaryIsCustom ? primaryCases : parties.map((room) => matchingRoomCase(settings.customRoomCases, room));
      if (cases.some(Boolean)) {
        if (checkIn >= capacityRule.requestDate && nights <= MAX_OFFER_STAY_NIGHTS &&
          allowedStayWeekdays({ checkIn, checkOut }, days) && (!settings.weeklyStaysOnly || isWholeWeekStay(checkIn, checkOut))) {
          const inventory = await availabilityFor({ start: checkIn, endExclusive: checkOut });
          const options = this.quoteCustomRooms(hotel, catalog, settings, parties, cases, inventory, nights);
          if (options) return { options: options.map((option) => paymentRule.enabled && option.depositCents > 0
            ? { ...option, attachPayment: true } : option) };
        }
        return { type: "custom_room_case_unavailable" as const, rule: undefined };
      }
      if (nights > MAX_OFFER_STAY_NIGHTS) return { type: "stay_too_long" as const };
      if (!allowedStayWeekdays({ checkIn, checkOut }, days)) return { type: "stay_weekdays" as const, rule: "weekdays" as const };
      if (settings.weeklyStaysOnly && !isWholeWeekStay(checkIn, checkOut)) {
        return { type: "weekly_stay_required" as const, rule: "duration" as const };
      }
      const inventory = requestedStayOptions && checkIn < capacityRule.requestDate ? []
        : await availabilityFor({ start: checkIn, endExclusive: checkOut });
      const result = quoteStay({ checkIn, checkOut }, inventory, 0, nights);
      return result.options ? result : { type: "multi_room_offer_unavailable" as const, rule: result.rule };
    }));
    let matchedStays = stays.flatMap((stay) => "options" in stay && stay.options ? [stay.options] : []);
    let alternativeRule: AlternativeRule | undefined;
    if (!matchedStays.length) {
      const primary = stays[0];
      const primaryFailure = primary && "type" in primary ? primary : undefined;
      const type = primaryFailure?.type ?? "multi_room_offer_unavailable";
      alternativeRule = primaryFailure?.rule;
      if (alternativeRule) {
        const rates = ratePeriods.filter((rate) => rate.active && rate.currency === hotel.currency &&
          requestedRooms.some((party) => party.mealPlan === rate.mealPlan &&
            domainRooms.some((room) => room.id === rate.roomId && roomFitsOccupancy(room, party.occupancy))));
        matchedStays = await findAlternativeStays(inquiry, alternativeRule, {
          today: capacityRule.requestDate, days, rates, weeklyOnly: settings.weeklyStaysOnly,
        }, availabilityFor, (stay, inventory, offset, nights) => quoteStay(stay, inventory, offset, nights).options);
      }
      if (!matchedStays.length) {
        const issues: AutomaticOfferIssue[] = [{ type }];
        if (alternativeRule) issues.unshift({ type: "alternative_proposition_failed" });
        return { ok: false as const, attentionReason: type === "multi_room_offer_unavailable" || type === "custom_room_case_unavailable"
          ? "no_matching_room" as const : "manual_review" as const, issues };
      }
    }
    const proposals = roomInquiries.map((roomInquiry, index) => ({
      inquiry: roomInquiry,
      draft: {
        ...inquiryOfferSnapshot(hotel, roomInquiry, matchedStays[0]![index]!.mealPlan),
        ...(primaryIsCustom ? { customRoomCaseApplied: true } : {}),
        ...(alternativeRule ? alternativeStaySnapshot(alternativeRule, inquiry, days, settings.weeklyStaysOnly) : requestedStayOptions ? { requestedStayOptions } : {}),
        options: matchedStays.map((options) => options[index]!),
      },
    }));
    return { ok: true as const, proposalDeadlineHours: settings.proposalDeadlineHours, proposals };
  }

  private async quoteRequestedStays(
    hotel: HotelProfile,
    inquiry: Omit<InquiryRecord, "reservationNumber">,
    details: ReceivedEnquiryDetails,
    catalog: Awaited<ReturnType<AutomationRepository["listCatalogForHotel"]>>,
    settings: OfferSettings,
    applyCapacityRule = false,
  ) {
    const today = hotelDate(new Date(), hotel.timezone);
    const capacityRule = applyCapacityRule
      ? { rule: settings.automaticRules.roomCapacity, requestDate: hotelDate(inquiry.createdAt, hotel.timezone) }
      : undefined;
    const rooms = catalog.rooms.map(toDomainRoom).filter((room) => roomFitsOccupancy(room, inquiry.occupancy));
    if (!rooms.length) {
      return { options: [], failure: { ok: false as const, attentionReason: "no_matching_room" as const,
        issues: [{ type: catalog.rooms.length ? "room_capacity" as const : "no_active_rooms" as const }] } };
    }
    const domainHotel = toDomainHotel(hotel);
    const ratePeriods = catalog.ratePeriods.map(toDomainRatePeriod);
    const results = await Promise.all(requestedDateRanges(inquiry, details).map(async ({ checkIn, checkOut }) => {
      const nights = (Date.parse(checkOut) - Date.parse(checkIn)) / 86_400_000;
      if (nights > MAX_OFFER_STAY_NIGHTS) {
        return { ok: false as const, attentionReason: "manual_review" as const, issues: [{ type: "stay_too_long" as const }] };
      }
      const stay = { ...inquiry, checkIn, checkOut };
      const customCase = applyCapacityRule && matchingRoomCase(settings.customRoomCases, stay);
      if (customCase) {
        const option = await this.quoteCustomStay(hotel, catalog, settings, stay, customCase);
        return option ? { ok: true as const, option } : customCaseFailure;
      }
      const input = { hotel: domainHotel, inquiry: toDomainInquiry(stay), rooms, ratePeriods,
        selectPreferredRoom: true, weeklyStaysOnly: settings.weeklyStaysOnly, capacityRule };
      if (applyCapacityRule && !allowedStayWeekdays(stay, hotel.allowedCheckInDays)) {
        return { ok: false as const, attentionReason: "manual_review" as const, issues: [{ type: "stay_weekdays" as const }] };
      }
      const draft = buildOfferDraft(input);
      if (!draft.ok) return draft;
      const inventory = checkIn < today ? [] : await this.roomAvailability.list(hotel.id, { start: checkIn, endExclusive: checkOut }, "automatic-offer");
      const available = availableRoomIds(inventory, 0, nights);
      const availableRooms = rooms.filter(({ id }) => available.has(id));
      if (!availableRooms.length) {
        return { ok: false as const, attentionReason: "no_matching_room" as const, issues: [{ type: "rooms_unavailable" as const }] };
      }
      const result = available.has(draft.draft.options[0]!.roomId) ? draft : buildOfferDraft({ ...input, rooms: availableRooms });
      if (!result.ok) return result;
      const { roomId, planCode } = result.draft.options[0]!;
      return { ok: true as const, option: quoteReservationOffer(hotel, stay, { roomId, planCode, pricingMode: "automatic", note: "" }, catalog, settings) };
    }));
    return { options: results.flatMap((result) => result.ok ? [result.option] : []), failure: results.find((result) => !result.ok) };
  }

  private async buildInquiryOffer(hotel: HotelProfile, inquiry: Omit<InquiryRecord, "reservationNumber">, details?: ReceivedEnquiryDetails) {
    const [catalog, settings, paymentRule] = await Promise.all([
      this.repository.listCatalogForHotel(hotel.id), this.settingsForHotel(hotel),
      this.repository.findPaymentAvailabilityForHotel(hotel.id),
    ]);
    const customCase = matchingRoomCase(settings.customRoomCases, inquiry);
    if (customCase && inquiry.mealPlan) {
      const options = (await Promise.all(requestedDateRanges(inquiry, details).map(async (dates) => {
        const stay = { ...inquiry, ...dates };
        if (matchingRoomCase([customCase], stay)) return this.quoteCustomStay(hotel, catalog, settings, stay, customCase);
      }))).flatMap((option) => option ? [paymentRule.enabled && option.depositCents > 0 ? { ...option, attachPayment: true } : option] : []);
      if (!options.length) return customCaseFailure;
      return { ok: true as const, proposalDeadlineHours: settings.proposalDeadlineHours, draft: {
        ...inquiryOfferSnapshot(hotel, inquiry, inquiry.mealPlan), customRoomCaseApplied: true,
        ...(details?.alternativeDates?.length ? { requestedStayOptions: true } : {}), options,
      } };
    }
    if (details?.alternativeDates?.length && inquiry.mealPlan) {
      const { options } = await this.quoteRequestedStays(hotel, inquiry, details, catalog, settings, true);
      if (options.length) return { ok: true as const, proposalDeadlineHours: settings.proposalDeadlineHours, draft: {
        ...inquiryOfferSnapshot(hotel, inquiry, inquiry.mealPlan),
        requestedStayOptions: true,
        options: options.map((option) => paymentRule.enabled && option.depositCents > 0 ? { ...option, attachPayment: true } : option),
      } };
    }
    const { checkIn, checkOut } = inquiry;
    const nights = (Date.parse(checkOut) - Date.parse(checkIn)) / 86_400_000;
    if (nights > MAX_OFFER_STAY_NIGHTS) {
      return { ok: false as const, attentionReason: "manual_review" as const, issues: [{ type: "stay_too_long" as const }] };
    }
    const today = hotelDate(inquiry.createdAt, hotel.timezone);
    const draftInput = {
      hotel: toDomainHotel(hotel), rooms: catalog.rooms.map(toDomainRoom),
      ratePeriods: catalog.ratePeriods.map(toDomainRatePeriod), inquiry: toDomainInquiry(inquiry),
      selectPreferredRoom: true,
      weeklyStaysOnly: settings.weeklyStaysOnly,
      capacityRule: { rule: settings.automaticRules.roomCapacity, requestDate: today },
    };
    const quote = (roomId: string, planCode: string, arrival = checkIn, departure = checkOut) => {
      const offer = quoteReservationOffer(hotel, inquiry, {
        roomId, planCode, checkIn: arrival, checkOut: departure, pricingMode: "automatic", note: "",
      }, catalog, settings);
      return paymentRule.enabled && arrival >= today && offer.depositCents > 0 ? { ...offer, attachPayment: true } : offer;
    };
    const availabilityFor = (range: { start: string; endExclusive: string }) =>
      this.roomAvailability.list(hotel.id, range, "automatic-offer");
    const suitable = draftInput.rooms.filter((room) => roomFitsOccupancy(room, inquiry.occupancy));
    if (!suitable.length) {
      return { ok: false as const, attentionReason: "no_matching_room" as const,
        issues: [{ type: catalog.rooms.length ? "room_capacity" as const : "no_active_rooms" as const }] };
    }
    const days = hotel.allowedCheckInDays;
    const requestedStayInput = { ...draftInput, multiCategoryOffer: settings.multiCategoryOffer };
    const unrestricted = buildOfferDraft({ ...requestedStayInput, rooms: suitable });
    let rule: AlternativeRule;
    let failure;
    if (!allowedStayWeekdays(inquiry, days)) {
      rule = "weekdays";
      failure = { attentionReason: "manual_review" as const, issues: [{ type: "stay_weekdays" as const }] };
    } else if (!unrestricted.ok && unrestricted.issues.some(({ type }) => type === "min_stay" || type === "weekly_stay_required")) {
      rule = "duration";
      failure = unrestricted;
    } else {
      if (!unrestricted.ok && unrestricted.issues.some(({ type }) => type === "room_capacity_rule")) return unrestricted;
      // Preserve rate-only quoting for historical single-date requests.
      const useInventory = checkIn >= today || details?.alternativeDates?.length;
      const ids = useInventory ? availableRoomIds(checkIn >= today
        ? await availabilityFor({ start: checkIn, endExclusive: checkOut }) : [], 0, nights) : null;
      const rooms = ids ? suitable.filter(({ id }) => ids.has(id)) : suitable;
      const result = ids ? buildOfferDraft({ ...requestedStayInput, rooms }) : unrestricted;
      if (result.ok) {
        return { ...result, proposalDeadlineHours: settings.proposalDeadlineHours, draft: {
          ...result.draft,
          hotelSnapshot: { ...result.draft.hotelSnapshot, ...hotelOfferTerms(hotel) },
          options: result.draft.options.map(({ roomId, planCode }) => quote(roomId, planCode)),
        } };
      }
      if (!ids || result.issues.some(({ type }) => type === "room_capacity_rule") || (rooms.length && !unrestricted.ok)) return result;
      rule = "availability";
      failure = { attentionReason: "no_matching_room" as const, issues: [{ type: "rooms_unavailable" as const }] };
    }

    if (!inquiry.mealPlan) return { ...failure, ok: false as const };
    const roomIds = new Set(suitable.map(({ id }) => id));
    const rates = draftInput.ratePeriods.filter((rate) =>
      rate.active && roomIds.has(rate.roomId) && rate.mealPlan === inquiry.mealPlan && rate.currency === hotel.currency);
    const alternatives = await findAlternativeStays(inquiry, rule, { today, days, rates, weeklyOnly: settings.weeklyStaysOnly }, availabilityFor,
      (stay, inventory, offset, length) => {
        const ids = availableRoomIds(inventory, offset, length);
        if (!ids.size) return;
        const result = buildOfferDraft({ ...draftInput, rooms: suitable.filter(({ id }) => ids.has(id)),
          inquiry: { ...draftInput.inquiry, ...stay } });
        if (result.ok) return result.draft;
      });
    if (!alternatives.length) {
      return { ...failure, ok: false as const, issues: [{ type: "alternative_proposition_failed" as const }, ...failure.issues] };
    }
    return { ok: true as const, proposalDeadlineHours: settings.proposalDeadlineHours, draft: {
      ...inquiryOfferSnapshot(hotel, inquiry, inquiry.mealPlan),
      ...alternativeStaySnapshot(rule, inquiry, days, settings.weeklyStaysOnly, unrestricted.ok ? [] : unrestricted.issues),
      options: alternatives.flatMap(({ guestSnapshot, options }) =>
        options.map(({ roomId, planCode }) => quote(roomId, planCode, guestSnapshot.checkIn, guestSnapshot.checkOut))),
    } };
  }

  private async buildStaffInquiryOffer(hotel: HotelProfile, inquiry: Omit<InquiryRecord, "reservationNumber">, choices: SendReservationOffersInput["offers"]) {
    const mealPlan = inquiry.mealPlan ?? choices[0]?.mealPlan;
    if (!mealPlan) throw errors.offerBoardRequired();
    const [catalog, settings] = await Promise.all([this.repository.listCatalogForHotel(hotel.id), this.settingsForHotel(hotel)]);
    return {
      proposalDeadlineHours: settings.proposalDeadlineHours,
      draft: {
        ...inquiryOfferSnapshot(hotel, inquiry, mealPlan),
        options: choices.map((choice) => quoteReservationOffer(hotel, inquiry, choice, catalog, settings)),
      },
    };
  }

  async sendReservationOffers(userId: string, inquiryId: string, idempotencyKey: string, input: SendReservationOffersInput) {
    const facts = await this.repository.dashboardFactsForUser(userId, [inquiryId]);
    if (!facts) throw errors.hotelNotFound();
    const inquiry = facts.inquiries.find(({ id }) => id === inquiryId);
    if (!inquiry) throw errors.inquiryNotFound();
    // A stable revision ID makes both save and resend retries safe.
    const revisionId = (index: number) => {
      const key = [facts.hotel.id, inquiryId, idempotencyKey];
      if (index > 0) key.push(String(index));
      return offerRevisionId(key);
    };
    if (facts.offers.some(({ id }) => id === revisionId(0))) return { inquiry: await this.request(userId, inquiryId), replayed: true };
    const sendNotifications = input.sendNotifications !== false;
    const details = receivedEnquiryDetailsSchema.safeParse(inquiry.source.enquiryDetails).data;
    const inferredPhone = sendNotifications && !input.whatsappPhone && !inquiry.guestPhone
      ? phoneInHotelCountry(details?.phoneWithoutCountryCode, facts.hotel.countryCode) : null;
    const whatsappPhone = input.whatsappPhone ?? inferredPhone;
    const guestPhone = whatsappPhone ?? inquiry.guestPhone;
    if (sendNotifications && !inquiry.guestEmail && !guestPhone) throw errors.offerContactRequired();
    const base = facts.offers.find(({ id }) => id === input.baseOfferId);
    const locale = input.language ?? inquiry.locale;
    const offerInquiry = { ...inquiry, guestPhone, locale };
    const previousOptions = Array.isArray(base?.snapshot.options) ? base.snapshot.options : [];
    const choices = input.offers.map((choice, index) => {
      const previous: unknown = previousOptions[index];
      return choice.attachPayment === undefined && isRecord(previous) && previous.attachPayment === true
        ? { ...choice, attachPayment: true } : choice;
    });
    const { draft, proposalDeadlineHours } = await this.buildStaffInquiryOffer(facts.hotel, offerInquiry, choices);
    const now = new Date();
    const optionGroups = input.baseOfferId || input.groupOptions ? [draft.options] : draft.options.map((option) => [option]);
    const kind = base?.snapshot.kind === "alternative_stays" ? "alternative_stays" : undefined;
    const alternativeReason = alternativeStayReasonSchema.safeParse(base?.snapshot.alternativeReason).data;
    const requestedStayOptions = !kind && (base?.snapshot.requestedStayOptions === true ||
      !!(input.groupOptions && details?.alternativeDates?.length && !details.additionalRooms?.length));
    const offers = optionGroups.map((options, index) => {
      const rawToken = createPublicToken();
      const validityHours = !sendNotifications && base ? offerValidityHours(base, facts.offers) : proposalDeadlineHours;
      return {
        id: revisionId(index), hotelId: facts.hotel.id, inquiryId, state: "active" as const,
        publicTokenHash: hashPublicToken(rawToken),
        proposalUrlCiphertext: (base && recoverProposalUrl(base, facts.deliveries))
          ?? sealPrivateValue(`${this.publicBaseUrl}/proposal/${rawToken}`, this.authSecret),
        snapshot: { schemaVersion: 2, ...draft, ...(kind ? { kind, alternativeForDateRules: base?.snapshot.alternativeForDateRules === true,
          ...(alternativeReason ? { alternativeReason } : {}) } : {}), ...(requestedStayOptions ? { requestedStayOptions } : {}), options, proposalValidityHours: validityHours },
        expiresAt: !sendNotifications && base ? base.expiresAt : proposalExpiresAt(now, validityHours),
        acceptedAt: null, selectedOptionIndex: null, revokedAt: null,
      };
    });
    const result = await this.repository.saveReservationOffers({
      userId, inquiryId, baseOfferId: input.baseOfferId, sendNotifications, locale, offers, now,
      ...(whatsappPhone ? { whatsappPhone } : {}),
      deliveries: sendNotifications ? offers.flatMap((offer) => scheduledOfferDeliveries(offerInquiry, offer, now)) : [],
    });
    if (!result) throw errors.inquiryNotFound();
    return { inquiry: await this.request(userId, inquiryId), replayed: result.replayed };
  }

  async deactivateReservationOffer(userId: string, inquiryId: string, offerId: string) {
    const updated = await this.repository.changeReservationOffer(userId, inquiryId, offerId, new Date(), { action: "deactivate" });
    if (!updated) throw errors.inquiryNotFound();
    return { inquiry: await this.request(userId, inquiryId) };
  }

  async deleteReservationOffer(userId: string, inquiryId: string, offerId: string) {
    const updated = await this.repository.changeReservationOffer(userId, inquiryId, offerId, new Date(), { action: "delete" });
    if (!updated) throw errors.inquiryNotFound();
    return { inquiry: await this.request(userId, inquiryId) };
  }

  async reactivateReservationOffer(userId: string, inquiryId: string, { offerId, revokedAt, keepDeadline, sendNotifications }: ReactivateReservationOfferInput) {
    const facts = await this.repository.dashboardFactsForUser(userId, [inquiryId]);
    const inquiry = facts?.inquiries.find(({ id }) => id === inquiryId);
    if (!facts || !inquiry) throw errors.inquiryNotFound();
    const offer = facts.offers.find(({ id }) => id === offerId);
    if (!offer) throw errors.offersChanged();
    const now = new Date();
    const validityHours = keepDeadline ? offerValidityHours(offer, facts.offers) : (await this.settingsForHotel(facts.hotel)).proposalDeadlineHours;
    const resend = sendNotifications ? offerReactivationResend(inquiry, offer, revokedAt, facts.deliveries, now) : undefined;
    const updated = await this.repository.changeReservationOffer(userId, inquiryId, offerId, now, {
      action: "reactivate", revokedAt, keepDeadline, validityHours,
      ...(resend ? { resend } : {}),
    });
    if (!updated) throw errors.inquiryNotFound();
    const request = await this.request(userId, inquiryId);
    const reactivatedId = resend?.id ?? offerId;
    const expiresAt = request.offers.find(({ proposalVersionId }) => proposalVersionId === reactivatedId)?.expiresAt ?? null;
    return { inquiry: request, expiresAt };
  }

  async getProposal(rawToken: string) {
    const offer = await this.repository.findOfferByTokenHash(hashPublicToken(rawToken));
    if (!offer) throw errors.offerNotFound();
    this.ensurePublicOfferAvailable(offer, new Date());
    return this.publicOffer(offer);
  }

  async testProposalPage(rawToken: string) {
    const verified = verifyTestOfferToken(rawToken, this.authSecret, new Date());
    if (!verified) throw errors.offerNotFound();
    const hotel = await this.repository.findPublicHotelByKey(verified.publicKey);
    if (!hotel) throw errors.offerNotFound();
    const [catalog, settings] = await Promise.all([this.repository.listCatalogForHotel(hotel.id), this.settingsForHotel(hotel)]);
    const snapshot = this.testOfferSnapshot(hotel, catalog, {
      guestName: "Test Guest",
      checkIn: verified.checkIn,
      checkOut: verified.checkOut,
      guestCount: verified.adults,
      mealPlan: verified.mealPlan,
    }, settings);
    return { snapshot, hotel: await hotelGuestContact(hotel, this.channels), expiresAt: new Date(verified.expiresAt) };
  }

  async proposalPage(rawToken: string) {
    const page = await this.repository.findOfferPageByTokenHash(hashPublicToken(rawToken));
    if (!page) throw errors.offerNotFound();
    const { offer, hotel } = page;
    const state = page.bookingCancelled ? "cancelled" : offer.acceptedAt ? "accepted" : page.bookingFinalised ? "active"
      : offer.revokedAt ? "revoked"
      : offer.state === "active" && !page.payment && offer.expiresAt <= new Date() ? "expired" : offer.state;
    const websiteUrl = hotel?.website || hotel?.allowedOrigins[0] || null;
    const [snapshot, email, selectableOptions, settings] = await Promise.all([
      this.currentRoomSnapshot(offer),
      hotel ? hotelSenderEmail(offer.hotelId, this.channels) : null,
      state === "active" && !page.bookingFinalised && !page.payment && checksStayAvailability(offer.snapshot) && Array.isArray(offer.snapshot.options)
        ? Promise.all(offer.snapshot.options.map((_option, index) => this.offerStayAvailable(offer, index, new Date())))
        : undefined,
      offer.snapshot.kind === "alternative_stays" ? this.repository.findOfferSettingsForHotel(offer.hotelId) : null,
    ]);
    return { ...page, hotel: hotel ? { ...hotel, email } : null, offer: { ...offer, snapshot }, state, websiteUrl, selectableOptions,
      alternativeStayMessages: settings?.alternativeStayMessages } as const;
  }

  async acceptProposal(rawToken: string, selectedOptionIndex = 0, expectedOfferId?: string | null) {
    return this.selectProposal(rawToken, selectedOptionIndex, expectedOfferId);
  }

  async startAttachedPayment(rawToken: string, selectedOptionIndex: number, expectedOfferId: string, payment: {
    cancellationPolicyAccepted: boolean;
    checkAvailability?: (hotelId: string, deposit: { amountCents: number; currency: string }) => Promise<boolean>;
  }) {
    await this.selectProposal(rawToken, selectedOptionIndex, expectedOfferId, payment);
  }

  private async selectProposal(rawToken: string, selectedOptionIndex: number, expectedOfferId?: string | null, payment?: {
    cancellationPolicyAccepted: boolean;
    checkAvailability?: (hotelId: string, deposit: { amountCents: number; currency: string }) => Promise<boolean>;
  }) {
    const hash = hashPublicToken(rawToken);
    const now = new Date();
    const current = await this.repository.findOfferByTokenHash(hash);
    if (!current) throw errors.offerNotFound();
    this.ensurePublicOfferAvailable(current, now);
    // Older browser forms without a revision ID can only accept an original offer.
    const stale = expectedOfferId === null ? current.proposalId != null : expectedOfferId !== undefined && expectedOfferId !== current.id;
    if (stale) throw errors.publicOfferChanged();
    if (current.state === "accepted" && current.selectedOptionIndex !== selectedOptionIndex) throw errors.offerExpired();
    const options = Array.isArray(current.snapshot.options) ? current.snapshot.options : [];
    if (!Number.isInteger(selectedOptionIndex) || selectedOptionIndex < 0 || selectedOptionIndex >= options.length) {
      throw errors.invalidOfferOption();
    }
    const selected = options[selectedOptionIndex];
    if (!isRecord(selected)) throw errors.invalidOfferOption();
    if (checksStayAvailability(current.snapshot) && current.state === "active" && current.selectedOptionIndex === null &&
      !await this.offerStayAvailable(current, selectedOptionIndex, now)) {
      throw errors.offerStayUnavailable();
    }
    if (payment) {
      const deposit = acceptedDeposit(current.snapshot, selectedOptionIndex, true);
      if (!deposit) throw new AppError(404, "PAYMENT_LINK_NOT_FOUND", "This payment link is unavailable.");
      requireCancellationPolicyAcceptance(acceptedCancellationPolicy(current.snapshot, selectedOptionIndex), payment.cancellationPolicyAccepted);
      if (payment.checkAvailability && !await payment.checkAvailability(current.hotelId, deposit)) {
        throw new AppError(409, "PAYPAL_NOT_CONFIGURED", "PayPal is unavailable.");
      }
    }
    const selectedPlan = snapshotMealPlan(selected.mealPlan);
    if (!selectedPlan) throw errors.invalidOfferOption();
    if (current.state !== "accepted" && (await this.repository.findOfferSettingsForHotel(current.hotelId))?.weeklyStaysOnly) {
      const guest = isRecord(current.snapshot.guestSnapshot) ? current.snapshot.guestSnapshot : {};
      const checkIn = isoDateSchema.safeParse(selected.checkIn ?? guest.checkIn);
      const checkOut = isoDateSchema.safeParse(selected.checkOut ?? guest.checkOut);
      if (!checkIn.success || !checkOut.success || !isWholeWeekStay(checkIn.data, checkOut.data)) {
        throw errors.weeklyStayRequired();
      }
    }
    const offer = payment
      ? await this.repository.startAttachedPaymentByTokenHash(hash, new Date(), selectedOptionIndex, current.id)
      : await this.repository.acceptOfferByTokenHash(hash, new Date(), selectedOptionIndex, current.id);
    if (!offer) throw errors.offerNotFound();
    this.ensurePublicOfferAvailable(offer, now);
    if (offer.selectedOptionIndex !== selectedOptionIndex) throw errors.offerExpired();
    if (!payment && current.state !== "accepted" && offer.state === "accepted") {
      const guestSnapshot = offer.snapshot.guestSnapshot;
      const guestName = typeof guestSnapshot === "object" && guestSnapshot && "name" in guestSnapshot
        ? String(guestSnapshot.name)
        : "Guest";
      await this.safeNotify({ type: "payment", hotelId: offer.hotelId, inquiryId: offer.inquiryId, guestName, mealPlan: selectedPlan });
    }
    return this.publicOffer(offer);
  }

  private async offerStayAvailable(offer: OfferRecord, index: number, now: Date) {
    const stay = acceptedStay(offer.snapshot, index);
    if (!stay?.roomId) return false;
    const profile = isRecord(offer.snapshot.hotelSnapshot) ? offer.snapshot.hotelSnapshot : {};
    const timezone = typeof profile.timezone === "string" ? profile.timezone : "UTC";
    if (stay.checkIn < hotelDate(now, timezone)) return false;
    const nights = (Date.parse(stay.checkOut) - Date.parse(stay.checkIn)) / 86_400_000;
    const inventory = await this.roomAvailability.list(offer.hotelId, {
      start: stay.checkIn, endExclusive: stay.checkOut,
    }, "automatic-offer");
    return inventory.some((room) => room.roomId === stay.roomId && roomStayAvailable(room, nights, stay.roomUnitId));
  }

  private async safeNotify(event: NotificationEvent): Promise<void> {
    try {
      await this.notifications?.notify(event);
    } catch {
      // Notifications must never prevent a guest request or acceptance from completing.
    }
  }

  async markPaymentLinkSent(userId: string, inquiryId: string) {
    const inquiry = await this.repository.markPaymentLinkSentForUser(userId, inquiryId, new Date());
    if (!inquiry) throw errors.inquiryNotFound();
    return { inquiryId: inquiry.id, reservationNumber: inquiry.reservationNumber, paymentLinkSentAt: inquiry.closedAt?.toISOString() ?? null };
  }

  async finaliseBooking(userId: string, inquiryId: string, note: string, selection?: BookingOfferSelection) {
    const inquiry = await this.repository.finaliseBookingForUser(userId, inquiryId, new Date(), note || null, selection);
    if (!inquiry) throw errors.bookingUnavailable();
    return { inquiry: await this.request(userId, inquiryId) };
  }

  async cancelBooking(userId: string, inquiryId: string, note: string) {
    const inquiry = await this.repository.cancelBookingForUser(userId, inquiryId, note, new Date());
    if (!inquiry) throw errors.bookingCancellationUnavailable();
    return { inquiry: await this.request(userId, inquiryId) };
  }

  async markManualOfferSent(userId: string, inquiryId: string, idempotencyKey: string, offerId: string, channel: "email" | "whatsapp", language: TemplateLanguage) {
    const delivery = await this.repository.recordManualOfferSentForUser({
      userId, inquiryId, idempotencyKey, offerId, channel, language, now: new Date(),
    });
    if (!delivery) throw errors.offerNotFound();
    return { inquiry: await this.request(userId, inquiryId) };
  }

  async dashboard(userId: string, query: DashboardQuery) {
    const facts = await this.repository.dashboardPageForUser(userId, query);
    if (!facts) throw errors.hotelNotFound();
    const items = this.requestSummaries(facts, facts.evaluatedAt).map((item) => ({
      ...item, canArchiveFromRequests: facts.bulkArchiveIds?.has(item.id) ?? false,
    }));
    return {
      hotel: { id: facts.hotel.id, name: facts.hotel.name, publicKey: facts.hotel.publicKey },
      hasRequests: facts.hasRequests,
      counts: facts.counts,
      pagination: facts.pagination,
      nextProcessingDeadlineAt: facts.nextProcessingDeadlineAt?.toISOString() ?? null,
      inquiries: items,
    };
  }

  async requests(userId: string, inquiryIds: string[]) {
    const facts = await this.repository.dashboardFactsForUser(userId, inquiryIds);
    if (!facts) throw errors.hotelNotFound();
    return this.requestSummaries(facts);
  }

  async request(userId: string, inquiryId: string) {
    const facts = await this.repository.dashboardFactsForUser(userId, [inquiryId]);
    if (!facts) throw errors.hotelNotFound();
    const [inquiry] = this.requestSummaries(facts);
    const [record] = facts.inquiries;
    if (!inquiry || !record) throw errors.inquiryNotFound();
    const offerDeadlineHours = (await this.settingsForHotel(facts.hotel)).proposalDeadlineHours;
    const offers = facts.offers.filter(({ inquiryId: id }) => id === inquiryId);
    const history = offerMessageHistory(facts.hotel, record, offers, facts.deliveries, this.authSecret);
    const proposals = proposalHeads(offers).map((offer) => ({
      ...this.reservationProposal(offer, facts, offerDeadlineHours),
      ...(record.bookingCancelledAt ? { links: null, reactivation: null } : {}),
      messageHistory: history.get(offer.proposalId ?? offer.id) ?? [],
    }));
    const primary = proposals.find(({ id }) => id === inquiry.currentOfferId);
    return { ...inquiry,
      ...(record.bookingConfirmationNote ? { bookingConfirmationNote: record.bookingConfirmationNote } : {}),
      ...(record.bookingCancelledAt ? { bookingCancellationNote: record.bookingCancellationNote } : {}),
      proposals, proposalLinks: primary?.links ?? null, offerReactivation: primary?.reactivation ?? null };
  }

  async deleteRequest(userId: string, inquiryId: string): Promise<void> {
    if (!await this.repository.deleteInquiryForUser(userId, inquiryId)) throw errors.inquiryNotFound();
  }

  previewRequestDeletion(userId: string, filters: RequestDeletionFilters) {
    return this.repository.previewInquiryDeletionForUser(userId, filters);
  }

  async deleteRequests(userId: string, input: BulkRequestDeletion) {
    return this.repository.deleteInquiriesForUser(userId, input);
  }

  async confirmRequestPhone(userId: string, inquiryId: string, phone: string) {
    if (!await this.repository.confirmInquiryPhoneForUser(userId, inquiryId, phone, new Date())) throw errors.inquiryNotFound();
    return this.request(userId, inquiryId);
  }

  private reservationProposal(offer: OfferRecord, facts: DashboardFacts, offerDeadlineHours: number): ReservationProposal {
    const validityHours = offerValidityHours(offer, facts.offers);
    const reactivation = offer.state === "revoked" || offer.revokedAt
      ? { revokedAt: offer.revokedAt?.toISOString() ?? null, validityHours: offerDeadlineHours } : null;
    const sealedUrl = !reactivation && recoverProposalUrl(offer, facts.deliveries);
    let links = null;
    if (sealedUrl) {
      try {
        const guestUrl = requirePublicOfferUrl(unsealPrivateValue(sealedUrl, this.authSecret));
        const previewUrl = new URL(guestUrl);
        previewUrl.pathname += "/preview";
        links = { guestUrl, previewUrl: previewUrl.href };
      } catch {
        // The reservation is still available if its stored link cannot be recovered.
      }
    }
    return { id: offer.id, links, reactivation, validityHours,
      ...(offer.snapshot.kind === "alternative_stays" ? { kind: "alternative_stays" as const } : {}) };
  }

  async offerShareMessage(userId: string, inquiryId: string, channel: "email" | "whatsapp", requestedLanguage?: "en" | "it") {
    const facts = await this.repository.dashboardFactsForUser(userId, [inquiryId]);
    if (!facts) throw errors.hotelNotFound();
    const inquiry = facts.inquiries.find(({ id }) => id === inquiryId);
    if (!inquiry) throw errors.inquiryNotFound();
    if (inquiry.bookingCancelledAt) throw errors.offerRevoked();
    const offer = primaryProposal(proposalHeads(facts.offers.filter((item) => item.inquiryId === inquiryId)), new Date());
    if (!offer) throw errors.offerNotFound();
    this.ensurePublicOfferAvailable(offer, new Date());
    const sealedUrl = recoverProposalUrl(offer, facts.deliveries);
    if (!sealedUrl) throw errors.offerNotFound();
    const canonicalUrl = unsealPrivateValue(sealedUrl, this.authSecret);
    const language = channel === "email" || offer.snapshot.kind === "alternative_stays"
      ? guestEmailLanguageFor(inquiry.locale) : requestedLanguage;
    const url = new URL(canonicalUrl);
    if (language === "en" || language === "it") url.searchParams.set("lang", language);
    const proposalUrl = url.href;
    const guestSnapshot = isRecord(offer.snapshot.guestSnapshot) ? offer.snapshot.guestSnapshot : null;
    const snapshot = language && guestSnapshot
      ? { ...offer.snapshot, guestSnapshot: { ...guestSnapshot, language } }
      : offer.snapshot;
    const rendered = renderOfferDelivery({
      snapshot,
      hotel: channel === "email" ? await hotelGuestContact(facts.hotel, this.channels) : facts.hotel,
      proposalUrl: canonicalUrl,
      channel,
      settings: await this.repository.findMessageSettingsForHotel(facts.hotel.id),
    });
    // Validate/render the sealed canonical URL first. Only the supported locale
    // is added here, without relaxing the template URL safety contract.
    const localized = rendered.channel === "email"
      ? { ...rendered, subject: rendered.subject.replaceAll(canonicalUrl, proposalUrl),
        text: rendered.text.replaceAll(canonicalUrl, proposalUrl),
        html: rendered.html.replaceAll(escapeHtml(canonicalUrl), escapeHtml(proposalUrl)) }
      : { ...rendered, text: rendered.text.replaceAll(canonicalUrl, proposalUrl) };
    return { ...localized, language: language ?? guestEmailLanguageFor(inquiry.locale), proposalUrl, offerId: offer.id, offers: reservationOffers(offer, new Date(), facts.roomTranslations ?? new Map()) };
  }

  private requestSummaries(facts: DashboardFacts, now = new Date()) {
    const roomTranslations = facts.roomTranslations ?? new Map();
    return facts.inquiries.map((inquiry) => {
      const source = manualRequestSourceSchema.safeParse(inquiry.source.type === "manual"
        ? inquiry.source.receivedVia
        : typeof inquiry.source.origin === "string" || inquiry.source.type === "embed" || inquiry.source.type === "existing_form" ? "website" : null);
      const offers = facts.offers.filter(({ inquiryId }) => inquiryId === inquiry.id);
      const heads = proposalHeads(offers);
      const latest = primaryProposal(heads, now);
      const versions = new Map(offers.map(({ id, version }) => [id, version]));
      const firstVersion = (offer: OfferRecord) => versions.get(offer.proposalId ?? offer.id) ?? offer.version;
      const deliveryVersion = latest?.deliveryVersionId ? offers.find(({ id }) => id === latest.deliveryVersionId) : latest;
      const deliveries = facts.deliveries
        .filter(
          (delivery) =>
            delivery.inquiryId === inquiry.id &&
            delivery.kind === "offer" &&
            (deliveryVersion === undefined || delivery.offerVersionId === deliveryVersion.id),
        )
        .sort((left, right) => right.createdAt.getTime() - left.createdAt.getTime() || right.id.localeCompare(left.id));
      // Confirmation is authoritative for this channel/version even when an
      // older automatic attempt finishes later or timestamps share a millisecond.
      const channelDelivery = (channel: "email" | "whatsapp") => deliveries.find((delivery) => delivery.channel === channel
        && delivery.payload.source === "manual" && ["provider_accepted", "delivered"].includes(delivery.state))
        ?? deliveries.find((delivery) => delivery.channel === channel);
      const summary = latest ? offerSummary(latest) : null;
      const depositPayment = facts.depositPayments?.find(({ inquiryId, offerVersionId }) => inquiryId === inquiry.id && offerVersionId === latest?.id);
      const paymentLink = facts.deliveries.filter((delivery) => delivery.inquiryId === inquiry.id && delivery.kind === PAYMENT_LINK_KIND);
      const paymentLinkSentAt = firstPaymentLinkSentAt(inquiry.closedAt, paymentLink);
      const paymentLinkChannel = (channel: "email" | "whatsapp") => paymentLink.find((delivery) => delivery.channel === channel)?.state ?? null;
      const emailDelivery = channelDelivery("email");
      const whatsappDelivery = channelDelivery("whatsapp");
      const processingDeadlineAt = new Date((deliveryVersion?.createdAt ?? inquiry.createdAt).getTime() + AUTOMATIC_SENDING_TIMEOUT_MS);
      const offerUnavailable = latest && (latest.state === "expired" || latest.state === "revoked" || latest.revokedAt || latest.expiresAt <= now);
      const offerWasSent = latest && deliveries.some(({ state }) => ["provider_accepted", "delivered"].includes(state));
      const waitingForSending = !inquiry.bookingFinalisedAt && !paymentLinkSentAt && !latest?.acceptedAt && !inquiry.attentionReason && !offerUnavailable && !offerWasSent;
      const sendingTimedOut = waitingForSending && processingDeadlineAt <= now;
      const sentAt = deliveries
        .filter(({ state }) => state === "provider_accepted" || state === "delivered")
        .map((delivery) => delivery.processedAt ?? delivery.createdAt)
        .sort((left, right) => left.getTime() - right.getTime())[0];
      const workflowState = inquiry.bookingCancelledAt ? "booking_cancelled"
        : inquiry.bookingFinalisedAt ? "booking_finalised"
        : paymentLinkSentAt ? "payment_link_sent"
        : latest?.acceptedAt ? "requires_confirmation"
        : inquiry.attentionReason || offerUnavailable || sendingTimedOut ? "needs_attention"
        : offerWasSent ? "offer_sent" : "new";
      const details = receivedEnquiryDetailsSchema.safeParse(inquiry.source.enquiryDetails).data ?? null;
      const original = (latest?.acceptedAt || inquiry.bookingFinalisedAt) && latest?.snapshot.kind === "alternative_stays" && isRecord(latest.snapshot.guestSnapshot)
        ? latest.snapshot.guestSnapshot : null;
      const originalCheckIn = isoDateSchema.safeParse(original?.checkIn);
      const originalCheckOut = isoDateSchema.safeParse(original?.checkOut);
      return {
        id: inquiry.id,
        reservationNumber: inquiry.reservationNumber,
        guestName: inquiry.guestName,
        guestEmail: inquiry.guestEmail,
        guestPhone: inquiry.guestPhone,
        locale: inquiry.locale,
        note: inquiry.note,
        receivedVia: source.success ? source.data : null,
        checkIn: inquiry.checkIn,
        checkOut: inquiry.checkOut,
        occupancy: inquiry.occupancy,
        mealPlan: inquiry.mealPlan,
        ...(originalCheckIn.success && originalCheckOut.success ? {
          originalStay: { checkIn: originalCheckIn.data, checkOut: originalCheckOut.data },
        } : {}),
        details,
        offerSummary: summary,
        currentOfferId: latest?.id ?? null,
        offers: heads.sort((a, b) => firstVersion(a) - firstVersion(b)).flatMap((offer) =>
          reservationOffers(offer, now, roomTranslations, !!inquiry.bookingFinalisedAt && inquiry.currentOfferId === offer.id)),
        channelStates: {
          email: emailDelivery?.state ?? null,
          whatsapp: whatsappDelivery?.state ?? null,
        },
        channelDetails: {
          email: emailDelivery ? deliverySummary(emailDelivery) : null,
          whatsapp: whatsappDelivery ? deliverySummary(whatsappDelivery) : null,
        },
        canDelete: inquiryDeletionBlock(inquiry, offers, facts) === null,
        workflowState,
        attentionReason: inquiry.attentionReason ?? (sendingTimedOut ? AUTOMATIC_SENDING_TIMEOUT_REASON : null),
        ...(workflowState === "needs_attention" && inquiry.attentionReason ? { automaticOfferIssues: storedOfferIssues(inquiry, details) } : {}),
        processingDeadlineAt: waitingForSending ? processingDeadlineAt.toISOString() : null,
        offerExpiresAt: latest?.expiresAt.toISOString() ?? null,
        offerSentAt: sentAt?.toISOString() ?? null,
        acceptedAt: latest?.acceptedAt?.toISOString() ?? null,
        paymentLinkSentAt: paymentLinkSentAt?.toISOString() ?? null,
        paymentLinkExpiresAt: depositPayment?.expiresAt?.toISOString() ?? null,
        paymentLinkChannels: { email: paymentLinkChannel("email"), whatsapp: paymentLinkChannel("whatsapp") },
        ...depositSummary(depositPayment, summary?.currency),
        bookingFinalisedAt: inquiry.bookingFinalisedAt?.toISOString() ?? null,
        bookingCancelledAt: inquiry.bookingCancelledAt?.toISOString() ?? null,
        createdAt: inquiry.createdAt.toISOString(),
      };
    });
  }

  private async currentRoomSnapshot(offer: Pick<OfferRecord, "hotelId" | "snapshot">): Promise<Record<string, unknown>> {
    if (!Array.isArray(offer.snapshot.options) || !offer.snapshot.options.length) return offer.snapshot;
    const { rooms } = await this.repository.listCatalogForHotel(offer.hotelId);
    return withCurrentRoomDetails(offer.snapshot, rooms);
  }

  private persistableInquiry(inquiry: Omit<InquiryRecord, "reservationNumber">) {
    const { currentOfferId: _currentOfferId, createdAt: _createdAt, updatedAt: _updatedAt, ...persistable } = inquiry;
    return persistable;
  }

  private testOfferSnapshot(
    hotel: Awaited<ReturnType<AutomationRepository["findPublicHotelByKey"]>> & {},
    catalog: Awaited<ReturnType<AutomationRepository["listCatalogForHotel"]>>,
    sample: TestOfferSample,
    settings: Pick<OfferSettings, "cancellationPolicy" | "weeklyStaysOnly">,
  ) {
    const requested = {
      guestName: sample.guestName ?? "Test Guest",
      checkIn: sample.checkIn ?? "2027-06-10",
      checkOut: sample.checkOut ?? "2027-06-12",
      adults: Math.max(1, Math.min(20, sample.guestCount ?? 2)),
      mealPlan: sample.mealPlan ?? "BB",
    };
    const requestedDraft = this.buildTestDraft(hotel, catalog, requested, settings);
    if (requestedDraft) return requestedDraft;

    const periods = [...catalog.ratePeriods].sort((left, right) => left.start.localeCompare(right.start));
    for (const period of periods) {
      const room = catalog.rooms.find(({ id }) => id === period.roomId);
      if (!room || room.maxAdults < 1) continue;
      const nights = settings.weeklyStaysOnly ? 7 * Math.ceil(period.minNights / 7) : period.minNights;
      const checkOut = addDays(period.start, nights);
      if (checkOut > period.endExclusive) continue;
      const draft = this.buildTestDraft(hotel, catalog, {
        guestName: requested.guestName,
        checkIn: period.start,
        checkOut,
        adults: Math.min(room.maxAdults, room.maxGuests, Math.max(1, period.includedAdults)),
        mealPlan: sample.mealPlan ?? period.mealPlan,
      }, settings);
      if (draft) return draft;
    }

    return {
      inquiryId: randomUUID(),
      hotelSnapshot: {
        id: hotel.id,
        name: hotel.name,
        description: hotel.description ?? "",
        currency: hotel.currency,
        locale: hotel.locale,
        timezone: hotel.timezone,
        logoUrl: hotel.logoUrl,
        ...hotelOfferTerms(hotel),
        photos: hotel.photoUrls.map((url, sortOrder) => ({ url, alt: hotel.name, sortOrder })),
      },
      guestSnapshot: {
        name: requested.guestName,
        language: DEFAULT_GUEST_LANGUAGE,
        checkIn: requested.checkIn,
        checkOut: requested.checkOut,
        occupancy: { adults: requested.adults, childAges: [] },
        mealPlan: requested.mealPlan,
      },
      options: [],
    };
  }

  private buildTestDraft(
    hotel: NonNullable<Awaited<ReturnType<AutomationRepository["findPublicHotelByKey"]>>>,
    catalog: Awaited<ReturnType<AutomationRepository["listCatalogForHotel"]>>,
    sample: { guestName: string; checkIn: string; checkOut: string; adults: number; mealPlan: MealPlan },
    { cancellationPolicy, weeklyStaysOnly }: Pick<OfferSettings, "cancellationPolicy" | "weeklyStaysOnly">,
  ) {
    const now = new Date();
    const inquiry: Omit<InquiryRecord, "reservationNumber"> = {
      id: randomUUID(), hotelId: hotel.id, idempotencyKey: `test:${randomUUID()}`,
      guestName: sample.guestName, guestEmail: null, guestPhone: null, locale: DEFAULT_GUEST_LANGUAGE,
      checkIn: sample.checkIn, checkOut: sample.checkOut,
      occupancy: { adults: sample.adults, childAges: [] }, source: { test: true }, note: "",
      mealPlan: sample.mealPlan,
      attentionReason: null, currentOfferId: null, closedAt: null, bookingFinalisedAt: null, createdAt: now, updatedAt: now,
      bookingConfirmationNote: null, bookingCancelledAt: null, bookingCancellationNote: null,
    };
    const result = buildOfferDraft({
      hotel: toDomainHotel(hotel),
      rooms: catalog.rooms.map(toDomainRoom),
      ratePeriods: catalog.ratePeriods.map(toDomainRatePeriod),
      inquiry: toDomainInquiry(inquiry),
      weeklyStaysOnly,
    });
    if (!result.ok) return null;
    const titles = roomTitleFeaturesByRoom(catalog.rooms);
    return {
      ...result.draft,
      hotelSnapshot: { ...result.draft.hotelSnapshot, ...hotelOfferTerms(hotel) },
      options: result.draft.options.map((option) => ({
        ...option,
        roomSnapshot: { ...option.roomSnapshot, featureIcons: titles.get(option.roomId) ?? [] },
        ...(cancellationPolicy ? { cancellationPolicy } : {}),
        ...(option.rateDiscountCents ? { discountCents: option.rateDiscountCents, accommodationCents: option.totalCents + option.rateDiscountCents } : {}),
      })),
    };
  }

  private intakeResponse(bundle: InquiryBundle) {
    return {
      inquiryId: bundle.inquiry.id,
      reservationNumber: bundle.inquiry.reservationNumber,
      mealPlan: bundle.inquiry.mealPlan,
      automated: bundle.inquiry.currentOfferId !== null || bundle.offer !== null,
      attentionReason: bundle.inquiry.attentionReason,
      ...(typeof bundle.inquiry.source.roomEnquiryCount === "number" ? { roomProposalCount: bundle.inquiry.source.roomEnquiryCount } : {}),
      deliveriesScheduled: bundle.deliveries.filter(({ kind }) => kind === "offer").length,
      replayed: bundle.replayed,
    };
  }

  private ensurePublicOfferAvailable(offer: OfferRecord, now: Date): void {
    if (offer.state === "accepted" && offer.acceptedAt) return;
    if (offer.state === "revoked" || offer.revokedAt) throw errors.offerRevoked();
    if (offer.state === "expired" || offer.expiresAt <= now) throw errors.offerExpired();
  }

  private publicOffer(offer: OfferRecord) {
    return {
      id: offer.id,
      state: offer.state,
      snapshot: offer.snapshot,
      expiresAt: offer.expiresAt.toISOString(),
      acceptedAt: offer.acceptedAt?.toISOString() ?? null,
      selectedOptionIndex: offer.selectedOptionIndex,
      offers: reservationOffers(offer, new Date()),
    };
  }
}

function inquiryOfferSnapshot(hotel: HotelProfile, inquiry: Omit<InquiryRecord, "reservationNumber">, mealPlan: MealPlan) {
  return {
    inquiryId: inquiry.id,
    hotelSnapshot: { id: hotel.id, name: hotel.name, description: hotel.description,
      currency: hotel.currency, locale: hotel.locale, timezone: hotel.timezone,
      logoUrl: hotel.logoUrl, websiteUrl: hotel.website,
      ...hotelOfferTerms(hotel),
      photos: hotel.photoUrls.map((url, sortOrder) => ({ url, alt: hotel.name, sortOrder })) },
    guestSnapshot: { name: inquiry.guestName, language: inquiry.locale, checkIn: inquiry.checkIn, checkOut: inquiry.checkOut,
      occupancy: inquiry.occupancy, mealPlan },
  };
}

function offerRevisionId(parts: Array<string | null>): string {
  const digest = createHash("sha256").update(JSON.stringify(parts)).digest("hex");
  return `${digest.slice(0, 8)}-${digest.slice(8, 12)}-8${digest.slice(13, 16)}-a${digest.slice(17, 20)}-${digest.slice(20, 32)}`;
}

function offerReactivationResend(inquiry: InquiryRecord, offer: OfferRecord, revokedAt: string | null, deliveries: DeliveryRecord[], now: Date) {
  if (!inquiry.guestEmail && !inquiry.guestPhone) throw errors.offerContactRequired();
  const proposalUrlCiphertext = recoverProposalUrl(offer, deliveries);
  if (!proposalUrlCiphertext) throw errors.offerNotFound();
  const id = offerRevisionId(["reactivate", inquiry.hotelId, inquiry.id, offer.id, revokedAt]);
  return {
    id, publicTokenHash: hashPublicToken(createPublicToken()), proposalUrlCiphertext,
    deliveries: scheduledOfferDeliveries(inquiry, { id, proposalUrlCiphertext }, now),
  };
}

function scheduledOfferDeliveries(inquiry: Pick<InquiryRecord, "id" | "hotelId" | "guestEmail" | "guestPhone">, offer: { id: string; proposalUrlCiphertext: string }, now: Date) {
  const recipients = [
    ...(inquiry.guestEmail ? [{ channel: "email" as const, recipient: inquiry.guestEmail }] : []),
    ...(inquiry.guestPhone ? [{ channel: "whatsapp" as const, recipient: inquiry.guestPhone }] : []),
  ];
  return recipients.map(({ channel, recipient }) => ({
    id: randomUUID(), hotelId: inquiry.hotelId, inquiryId: inquiry.id, offerVersionId: offer.id, kind: "offer",
    channel, state: "scheduled" as const, idempotencyKey: `${offer.id}:${channel}`, recipient,
    payload: { schemaVersion: 1, proposalUrlCiphertext: offer.proposalUrlCiphertext, monitoring: monitoringCarrier() },
    attemptCount: 0, nextAttemptAt: now, providerMessageId: null, lastErrorCode: null, lastErrorMessage: null, processedAt: null,
  }));
}

function offerValidityHours(offer: OfferRecord, revisions: OfferRecord[]): number {
  const savedHours = offer.snapshot.proposalValidityHours;
  if (typeof savedHours === "number" && Number.isSafeInteger(savedHours) && savedHours > 0) return savedHours;
  // Older saves retained the expiration and linked to the revision that set it.
  const deadlineSource = revisions.find(({ id }) => id === offer.deliveryVersionId) ?? offer;
  const hours = Math.round((offer.expiresAt.getTime() - deadlineSource.createdAt.getTime()) / 3_600_000);
  return hours > 0 ? hours : DEFAULT_PROPOSAL_DEADLINE_HOURS;
}

function hotelOfferTerms({ termsText, bookingMethod }: HotelProfile) {
  return {
    ...(termsText ? { termsText } : {}),
    ...(bookingMethod ? { bookingMethod } : {}),
  };
}

function reservationOffers(offer: OfferRecord, now: Date, staffTranslations?: DashboardFacts["roomTranslations"], bookingFinalised = false): ReservationOffer[] {
  if (!Array.isArray(offer.snapshot.options)) return [];
  const guest = isRecord(offer.snapshot.guestSnapshot) ? offer.snapshot.guestSnapshot : {};
  return offer.snapshot.options.flatMap((option, index) => {
    if (!isRecord(option) || typeof option.roomId !== "string" || typeof option.roomName !== "string" ||
      typeof option.totalCents !== "number" || typeof option.currency !== "string") return [];
    const status = (offer.state === "accepted" || bookingFinalised) && offer.selectedOptionIndex === index ? "accepted" as const
      : offer.state === "revoked" || offer.revokedAt ? "revoked" as const
      : !bookingFinalised && offer.state === "active" && offer.expiresAt > now ? "available" as const : "expired" as const;
    const occupancy = occupancySchema.safeParse(option.occupancy ?? guest.occupancy);
    const translations = staffTranslations
      ? staffTranslations.get(option.roomId) ?? snapshotRoomNameTranslations(option.roomSnapshot)
      : undefined;
    return [{ ...(translations && Object.keys(translations).length ? { roomNameTranslations: translations } : {}), id: `${offer.id}:${index}`, proposalVersionId: offer.id, roomId: option.roomId, roomName: option.roomName,
      ...(staffTranslations && typeof option.assignedRoomNumber === "string" ? { assignedRoomNumber: option.assignedRoomNumber } : {}),
      planName: typeof option.planName === "string" ? option.planName : "Personal offer",
      planCode: typeof option.planCode === "string" ? option.planCode : "personal",
      ...(typeof (option.checkIn ?? guest.checkIn) === "string" ? { checkIn: String(option.checkIn ?? guest.checkIn) } : {}),
      ...(typeof (option.checkOut ?? guest.checkOut) === "string" ? { checkOut: String(option.checkOut ?? guest.checkOut) } : {}),
      ...(occupancy.success ? { occupancy: occupancy.data } : {}),
      description: typeof option.description === "string" ? option.description : "",
      pricingSource: option.pricingSource === "rates" || (Array.isArray(option.nights) && option.nights.length > 0) ? "rates" as const : "staff" as const,
      ...offerPriceFields(option, option.totalCents),
      ...(typeof option.depositPercent === "number" ? { depositPercent: option.depositPercent } : {}),
      ...(option.attachPayment === true ? { attachPayment: true } : {}),
      ...(typeof option.cancellationPolicy === "string" ? { cancellationPolicy: option.cancellationPolicy } : {}),
      mealPlan: snapshotMealPlan(option.mealPlan), totalCents: option.totalCents, currency: option.currency,
      note: typeof option.note === "string" ? option.note : "", status, expiresAt: offer.expiresAt.toISOString() }];
  });
}

function deliverySummary(delivery: DeliveryRecord) {
  return {
    state: delivery.state,
    attemptCount: delivery.attemptCount,
    recipient: delivery.recipient,
    lastErrorCode: delivery.lastErrorCode,
    processedAt: delivery.processedAt?.toISOString() ?? null,
  };
}

function offerSummary(offer: OfferRecord): { roomName: string; mealPlan: MealPlan | null; totalCents: number; currency: string } | null {
  const options = offer.snapshot.options;
  if (!Array.isArray(options)) return null;
  const selectedIndex = offer.selectedOptionIndex ?? 0;
  const selected = options[selectedIndex];
  if (!isRecord(selected)) return null;
  const { roomName, totalCents, currency } = selected;
  if (typeof roomName !== "string" || typeof totalCents !== "number" || typeof currency !== "string") return null;
  return { roomName, mealPlan: snapshotMealPlan(selected.mealPlan), totalCents, currency };
}

function snapshotMealPlan(value: unknown): MealPlan | null {
  // Existing immutable breakfast offers retain their original snapshots.
  if (value === "breakfast") return "BB";
  const parsed = mealPlanSchema.safeParse(value);
  return parsed.success ? parsed.data : null;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function addDays(date: string, days: number): string {
  const value = new Date(`${date}T00:00:00.000Z`);
  value.setUTCDate(value.getUTCDate() + days);
  return value.toISOString().slice(0, 10);
}
