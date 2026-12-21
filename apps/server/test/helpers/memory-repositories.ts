import { hotelWeekdays } from "@hotel/contracts";
import { assertInquiryDeletable, canArchiveRequest, inquiryDeletionBlock, requestDeletionPlan, selectedRequestDeletionPlan } from "../../src/lib/request-deletion.js";
import { memoryReservationSchedule, memoryRoomAvailability } from "./calendar-repositories.js";
import { isMailConnection, selectMailConnection } from "../../src/repositories/mail-selection.js";
import { randomUUID } from "node:crypto";
import { sentMessagesForDelivery } from "../../src/lib/offer-message-history.js";
import { dashboardIncludesRequest, defaultMigrationTestingSettings, requestStatusLabels, type MigrationTestingSettings } from "@hotel/contracts";
import type { BookingOfferSelection, BulkRequestDeletion, BulkRequestDeletionResult, RequestDeletionFilters, DashboardQuery, OfferSettings, RequestStatus, RoomNameTranslationUpdate } from "@hotel/contracts";
import { AUTOMATIC_SENDING_TIMEOUT_MS, proposalExpiresAt } from "@hotel/contracts";
import { translate } from "@hotel/i18n";
import { LEGACY_BANK_TRANSFER_CONFIRMATION_KIND, CONFIRMATION_SUPPRESSED_BY_PROPOSAL_STATES, HOTEL_PAYMENT_NOTICE_KIND, INQUIRY_CONFIRMATION_KIND, PAYMENT_LINK_KIND, PAYMENT_REMINDER_KIND, PENDING_PROPOSAL_DELIVERY_STATES } from "../../src/repositories/types.js";

import type {
  AuthRepository,
  AutomationRepository,
  ChannelRepository,
  ClaimedDelivery,
  ConnectionKind,
  ConnectionRecord,
  DashboardFacts,
  DashboardPageFacts,
  DeliveryRecord,
  DepositPayment,
  QueuePaymentLink,
  DeliveryWorkerRepository,
  HotelCreate,
  HotelIntakeUpdate,
  HotelProfile,
  HotelProfileWithOfferSettings,
  HotelRepository,
  HotelUpdate,
  InventoryRepository,
  InquiryBundle,
  InquiryBundleCreate,
  InquiryRecord,
  MessageSettings,
  MessageSettingsUpdate,
  ManualOfferSentCreate,
  NotificationPreferences,
  NotificationRepository,
  OfferPageRecord,
  OfferRecord,
  ReservationOffersCreate,
  ReservationOfferChange,
  PlatformAdminRepository,
  PushDeviceRecord,
  RatePeriodCreate,
  RatePeriodProfile,
  RatePeriodUpdate,
  Repositories,
  RoomCreate,
  RoomCopy,
  RoomRateGroupImport,
  RoomProfile,
  RoomUpdate,
  SocialProvider,
  StoredOfferSettings,
  SystemRepository,
  UserRecord,
  WhatsAppSupportRecord,
} from "../../src/repositories/types.js";
import { AppError, errors } from "../../src/lib/errors.js";
import { proposalUrlCiphertext } from "../../src/lib/offer-proposal-url.js";
import { firstPaymentLinkSentAt, nexiPaymentNotice, paymentDelivery, paymentLinkDeliveries, paymentLinkExpired, paymentLinkRecipients } from "../../src/lib/payment-delivery.js";
import { offerIsActive, primaryProposal, proposalHeads, validateOfferWrite } from "../../src/lib/reservation-proposals.js";
import { acceptedCancellationPolicy, acceptedDeposit, acceptedStay, staffBookingStay } from "../../src/lib/accepted-stay.js";
import { expirationSettingsFromStorage, offerSettingsFromStorage } from "../../src/lib/expiration-settings.js";
import { paymentAvailabilityFromStorage } from "../../src/lib/payment-availability.js";
import { guestReminderDelivery, isGuestReminder, paymentAwaitingGuest, reminderSuppressed } from "../../src/lib/guest-reminder.js";

class MemoryAuthRepository implements AuthRepository {
  readonly users = new Map<string, UserRecord>();
  readonly sessions = new Map<string, { userId: string; expiresAt: Date }>();
  readonly passwordResets = new Map<string, {
    userId: string; tokenHash: string; expiresAt: Date; requestedAt: Date; consumedAt: Date | null;
  }>();

  async findUserByEmail(email: string): Promise<UserRecord | null> {
    return [...this.users.values()].find((user) => user.email === email) ?? null;
  }

  async createUser(input: { email: string; displayName: string | null; passwordHash: string }): Promise<UserRecord> {
    if (await this.findUserByEmail(input.email)) {
      const error = Object.assign(new Error("duplicate email"), { code: "23505" });
      throw error;
    }
    const user: UserRecord = {
      id: randomUUID(),
      ...input,
      googleSubject: null,
      appleSubject: null,
    };
    this.users.set(user.id, user);
    return user;
  }

  async findOrCreateSocialUser(input: {
    provider: SocialProvider;
    subject: string;
    email: string;
    displayName: string | null;
    allowEmailLink: boolean;
  }): Promise<UserRecord> {
    const subjectKey = input.provider === "google" ? "googleSubject" : "appleSubject";
    const bySubject = [...this.users.values()].find((user) => user[subjectKey] === input.subject);
    if (bySubject) return bySubject;

    const byEmail = await this.findUserByEmail(input.email);
    if (byEmail) {
      if (!input.allowEmailLink) {
        const error = new Error("non-authoritative email link");
        error.name = "SocialIdentityConflictError";
        throw error;
      }
      if (byEmail[subjectKey] && byEmail[subjectKey] !== input.subject) {
        const error = new Error("social identity conflict");
        error.name = "SocialIdentityConflictError";
        throw error;
      }
      byEmail[subjectKey] = input.subject;
      byEmail.displayName ||= input.displayName;
      return byEmail;
    }

    const user: UserRecord = {
      id: randomUUID(),
      email: input.email,
      displayName: input.displayName,
      passwordHash: null,
      googleSubject: input.provider === "google" ? input.subject : null,
      appleSubject: input.provider === "apple" ? input.subject : null,
    };
    this.users.set(user.id, user);
    return user;
  }

  async updateUserLanguage(userId: string, uiLanguage: "en" | "it"): Promise<void> {
    const user = this.users.get(userId);
    if (user) user.uiLanguage = uiLanguage;
  }

  async createSession(input: { userId: string; tokenHash: string; expiresAt: Date; expectedPasswordHash?: string }): Promise<boolean> {
    const user = this.users.get(input.userId);
    if (!user || (input.expectedPasswordHash !== undefined && user.passwordHash !== input.expectedPasswordHash)) return false;
    this.sessions.set(input.tokenHash, { userId: input.userId, expiresAt: input.expiresAt });
    return true;
  }

  async findUserBySessionHash(tokenHash: string, now: Date) {
    const session = this.sessions.get(tokenHash);
    if (!session || session.expiresAt <= now) return null;
    const user = this.users.get(session.userId);
    return user ? { id: user.id, email: user.email, displayName: user.displayName, ...(user.uiLanguage ? { uiLanguage: user.uiLanguage } : {}) } : null;
  }

  async refreshSessionExpiry(input: {
    tokenHash: string;
    now: Date;
    renewBefore: Date;
    expiresAt: Date;
  }): Promise<void> {
    const session = this.sessions.get(input.tokenHash);
    if (session && session.expiresAt > input.now && session.expiresAt < input.renewBefore) {
      this.sessions.set(input.tokenHash, { ...session, expiresAt: input.expiresAt });
    }
  }

  async deleteSession(tokenHash: string): Promise<void> {
    this.sessions.delete(tokenHash);
  }

  async issuePasswordReset(input: {
    userId: string; tokenHash: string; expiresAt: Date; requestedAt: Date; resendBefore: Date;
  }): Promise<boolean> {
    if (!this.users.get(input.userId)?.passwordHash) return false;
    const existing = this.passwordResets.get(input.userId);
    if (existing && existing.requestedAt > input.resendBefore) return false;
    const { resendBefore: _, ...token } = input;
    this.passwordResets.set(input.userId, { ...token, consumedAt: null });
    return true;
  }

  async consumePasswordReset(input: { tokenHash: string; passwordHash: string; now: Date }) {
    const token = [...this.passwordResets.values()].find((reset) => reset.tokenHash === input.tokenHash);
    if (!token || token.consumedAt || token.expiresAt <= input.now) return null;
    const user = this.users.get(token.userId);
    if (!user) return null;
    token.consumedAt = input.now;
    user.passwordHash = input.passwordHash;
    for (const [key, session] of this.sessions) {
      if (session.userId === user.id) this.sessions.delete(key);
    }
    return { id: user.id, email: user.email, displayName: user.displayName, ...(user.uiLanguage ? { uiLanguage: user.uiLanguage } : {}) };
  }

  async resetPasswordAsAdmin(input: Parameters<AuthRepository["resetPasswordAsAdmin"]>[0]): Promise<boolean> {
    const admin = this.users.get(input.adminUserId);
    const target = this.users.get(input.targetUserId);
    if (!target || target.id === admin?.id || admin?.passwordHash !== input.expectedAdminPasswordHash) return false;
    target.passwordHash = input.passwordHash;
    const reset = this.passwordResets.get(target.id);
    if (reset && !reset.consumedAt) reset.consumedAt = input.now;
    for (const [key, session] of this.sessions) {
      if (session.userId === target.id) this.sessions.delete(key);
    }
    return true;
  }
}

class MemoryHotelRepository implements HotelRepository {
  readonly hotels = new Map<string, HotelProfile>();
  readonly memberships = new Map<string, string>();
  readonly payPalConnections = new Map<string, string>();
  readonly migrationTesting = new Map<string, MigrationTestingSettings>();

  async findMigrationTestingForUser(userId: string) {
    const hotel = await this.findForUser(userId);
    return hotel ? this.migrationTesting.get(hotel.id) ?? defaultMigrationTestingSettings : null;
  }

  async updateMigrationTestingForUser(userId: string, settings: MigrationTestingSettings) {
    const hotel = await this.findForUser(userId);
    if (!hotel) return null;
    this.migrationTesting.set(hotel.id, settings);
    return settings;
  }

  async findPayPalConnection(hotelId: string) {
    return this.hotels.has(hotelId) ? this.payPalConnections.get(hotelId) ?? null : null;
  }

  async savePayPalConnection(hotelId: string, previous: string | null, ciphertext: string) {
    if (!this.hotels.has(hotelId) || (this.payPalConnections.get(hotelId) ?? null) !== previous) return false;
    this.payPalConnections.set(hotelId, ciphertext);
    return true;
  }
  readonly offerSettings = new Map<string, StoredOfferSettings>();

  async findById(hotelId: string): Promise<HotelProfile | null> {
    return this.hotels.get(hotelId) ?? null;
  }

  async createForUser(userId: string, input: HotelCreate): Promise<HotelProfileWithOfferSettings> {
    if (this.memberships.has(userId)) {
      const error = new Error("membership conflict");
      error.name = "HotelMembershipConflictError";
      throw error;
    }
    const now = new Date();
    const { cancellationPolicy, ...profile } = input;
    const hotel = {
      id: randomUUID(),
      publicKey: randomUUID(),
      allowedOrigins: [],
      widgetCss: "",
      ...profile,
      address: input.address ?? null,
      locationDescription: input.locationDescription ?? null,
      locationLink: input.locationLink ?? null,
      bookingMethod: input.bookingMethod ?? null,
      servicePhotoUrls: input.servicePhotoUrls ?? [],
      allowedCheckInDays: input.allowedCheckInDays ?? [...hotelWeekdays],
      createdAt: now,
      updatedAt: now,
    };
    this.hotels.set(hotel.id, hotel);
    this.memberships.set(userId, hotel.id);
    if (cancellationPolicy) this.saveOfferSettings(hotel.id, { cancellationPolicy });
    return this.withOfferSettings(hotel);
  }

  async findForUser(userId: string): Promise<HotelProfileWithOfferSettings | null> {
    const hotelId = this.memberships.get(userId);
    const hotel = hotelId ? this.hotels.get(hotelId) : undefined;
    return hotel ? this.withOfferSettings(hotel) : null;
  }

  async updateForUser(userId: string, input: HotelUpdate): Promise<HotelProfileWithOfferSettings | null> {
    const hotelId = this.memberships.get(userId);
    const current = hotelId ? this.hotels.get(hotelId) : undefined;
    if (!current) return null;
    const { cancellationPolicy, ...profile } = input;
    const updated = { ...current, ...profile, updatedAt: new Date() };
    if (cancellationPolicy !== undefined) this.saveOfferSettings(current.id, { cancellationPolicy });
    this.hotels.set(current.id, updated);
    return this.withOfferSettings(updated);
  }

  async updateIntakeSettingsForUser(userId: string, settings: HotelIntakeUpdate): Promise<HotelProfile | null> {
    const current = await this.findForUser(userId);
    if (!current) return null;
    const updated = { ...current, ...settings, updatedAt: new Date() };
    this.hotels.set(current.id, updated);
    return updated;
  }

  async softDeleteForUser(userId: string): Promise<boolean> {
    const hotelId = this.memberships.get(userId);
    if (!hotelId) return false;
    this.memberships.delete(userId);
    this.hotels.delete(hotelId);
    this.offerSettings.delete(hotelId);
    this.migrationTesting.delete(hotelId);
    return true;
  }

  saveOfferSettings(hotelId: string, settings: StoredOfferSettings): OfferSettings {
    const previous = this.offerSettings.get(hotelId);
    const saved = { ...previous, ...settings };
    if (settings.automaticRules) {
      saved.automaticRules = { roomCapacity: { ...previous?.automaticRules?.roomCapacity, ...settings.automaticRules.roomCapacity } };
    }
    if (settings.alternativeStayMessages) {
      saved.alternativeStayMessages = { ...previous?.alternativeStayMessages, ...settings.alternativeStayMessages };
    }
    this.offerSettings.set(hotelId, saved);
    return offerSettingsFromStorage(saved);
  }

  private withOfferSettings(hotel: HotelProfile): HotelProfileWithOfferSettings {
    return { ...hotel, cancellationPolicy: this.offerSettings.get(hotel.id)?.cancellationPolicy ?? "" };
  }
}

class MemoryAutomationRepository implements AutomationRepository {
  private nextReservationNumber = 1n;
  readonly inquiries = new Map<string, InquiryRecord>();
  readonly offers = new Map<string, OfferRecord>();
  readonly deliveries = new Map<string, DeliveryRecord>();
  readonly payments = new Map<string, DepositPayment>();

  constructor(
    private readonly hotels: MemoryHotelRepository,
    private readonly inventory: MemoryInventoryRepository,
    private readonly auth: MemoryAuthRepository,
  ) {}

  async findPublicHotelByKey(publicKey: string): Promise<HotelProfile | null> {
    return [...this.hotels.hotels.values()].find((hotel) => hotel.publicKey === publicKey) ?? null;
  }

  async findOfferSettingsForHotel(hotelId: string): Promise<OfferSettings | null> {
    const settings = this.hotels.offerSettings.get(hotelId);
    return settings ? offerSettingsFromStorage(settings) : null;
  }

  async findExpirationSettingsForHotel(hotelId: string) {
    return expirationSettingsFromStorage(this.hotels.offerSettings.get(hotelId));
  }

  async findPaymentAvailabilityForHotel(hotelId: string) {
    return paymentAvailabilityFromStorage(this.hotels.offerSettings.get(hotelId));
  }

  async findMessageSettingsForHotel(_hotelId: string) {
    return null;
  }

  async saveOfferSettingsForUser(userId: string, settings: StoredOfferSettings): Promise<OfferSettings | null> {
    const hotel = await this.hotels.findForUser(userId);
    if (!hotel) return null;
    return this.hotels.saveOfferSettings(hotel.id, settings);
  }

  async listCatalogForHotel(hotelId: string) {
    const rooms = [...this.inventory.rooms.values()].filter((room) => room.hotelId === hotelId && room.active);
    const roomIds = new Set(rooms.map(({ id }) => id));
    return {
      rooms,
      ratePeriods: [...this.inventory.rates.values()].filter((rate) => roomIds.has(rate.roomId) && rate.active),
    };
  }

  async findInquiryByIdempotency(hotelId: string, idempotencyKey: string): Promise<InquiryRecord | null> {
    return [...this.inquiries.values()].find(
      (inquiry) => inquiry.hotelId === hotelId && inquiry.idempotencyKey === idempotencyKey,
    ) ?? null;
  }

  async createInquiryBundle(input: InquiryBundleCreate, relatedRooms: InquiryBundleCreate[] = []): Promise<InquiryBundle> {
    const existing = [...this.inquiries.values()].find(({ hotelId, idempotencyKey }) =>
      hotelId === input.inquiry.hotelId && idempotencyKey === input.inquiry.idempotencyKey);
    if (existing) {
      return {
        inquiry: existing,
        offer: existing.currentOfferId ? (this.offers.get(existing.currentOfferId) ?? null) : null,
        deliveries: [...this.deliveries.values()].filter(({ inquiryId }) =>
          inquiryId === existing.id || this.inquiries.get(inquiryId ?? "")?.source.roomEnquiryId === existing.id),
        replayed: true,
      };
    }
    const now = new Date();
    const inquiry: InquiryRecord = {
      ...input.inquiry,
      reservationNumber: (this.nextReservationNumber++).toString(),
      bookingConfirmationNote: null, bookingCancelledAt: null, bookingCancellationNote: null,
      currentOfferId: input.offer?.id ?? null,
      createdAt: now,
      updatedAt: now,
    };
    this.inquiries.set(inquiry.id, inquiry);
    let offer: OfferRecord | null = null;
    if (input.offer) {
      offer = { ...input.offer, createdAt: now };
      this.offers.set(offer.id, offer);
    }
    const createdDeliveries = (input.deliveries ?? []).map((delivery) => ({
      ...delivery,
      createdAt: now,
      updatedAt: now,
    }));
    for (const delivery of createdDeliveries) this.deliveries.set(delivery.id, delivery);
    for (const room of relatedRooms) {
      const related = await this.createInquiryBundle(room);
      createdDeliveries.push(...related.deliveries);
    }
    return { inquiry, offer, deliveries: createdDeliveries, replayed: false };
  }

  async findOfferByTokenHash(tokenHash: string): Promise<OfferRecord | null> {
    const offer = this.offerForPage(tokenHash);
    return offer && !this.inquiries.get(offer.inquiryId)?.bookingCancelledAt ? offer : null;
  }

  private offerForPage(tokenHash: string) {
    const linked = [...this.offers.values()].find(({ publicTokenHash }) => publicTokenHash === tokenHash);
    if (!linked) return null;
    return proposalHeads([...this.offers.values()].filter(({ inquiryId }) => inquiryId === linked.inquiryId))
      .find((offer) => (offer.proposalId ?? offer.id) === (linked.proposalId ?? linked.id)) ?? linked;
  }

  async findOfferPageByTokenHash(tokenHash: string): Promise<OfferPageRecord | null> {
    const offer = this.offerForPage(tokenHash);
    if (!offer) return null;
    const inquiry = this.inquiries.get(offer.inquiryId);
    if (!inquiry || inquiry.hotelId !== offer.hotelId) return null;
    return {
      offer,
      hotel: await this.hotels.findById(offer.hotelId),
      guestLanguage: inquiry.locale,
      reservationNumber: inquiry.reservationNumber,
      payment: !inquiry.bookingCancelledAt && inquiry.currentOfferId === offer.id
        ? [...this.payments.values()].find((payment) => payment.offerVersionId === offer.id) ?? null : null,
      bookingFinalised: inquiry.currentOfferId === offer.id && inquiry.bookingFinalisedAt !== null && !inquiry.bookingCancelledAt,
      bookingCancelled: inquiry.currentOfferId === offer.id && !!inquiry.bookingCancelledAt,
    };
  }

  async deleteInquiryForUser(userId: string, inquiryId: string): Promise<boolean> {
    const hotel = await this.hotels.findForUser(userId);
    const inquiry = this.inquiries.get(inquiryId);
    if (!hotel || !inquiry || inquiry.hotelId !== hotel.id) return false;
    const facts = await this.dashboardFactsForUser(userId);
    assertInquiryDeletable(this.deletionBlock(inquiry, facts!));
    return this.deleteInquiry(inquiryId);
  }

  private deletionBlock(inquiry: InquiryRecord, facts: DashboardFacts) {
    return inquiryDeletionBlock(inquiry, facts.offers.filter(({ inquiryId }) => inquiryId === inquiry.id), facts);
  }

  private removalCandidate(inquiry: InquiryRecord, facts: DashboardFacts) {
    const offer = facts.offers.find(({ id }) => id === inquiry.currentOfferId);
    const option = Array.isArray(offer?.snapshot.options) ? offer.snapshot.options[offer.selectedOptionIndex ?? 0] : null;
    return { id: inquiry.id, block: this.deletionBlock(inquiry, facts),
      roomRemoved: typeof option?.roomId === "string" && this.inventory.isArchivedRoom(inquiry.hotelId, option.roomId) };
  }

  private deleteInquiry(id: string) {
    for (const offer of this.offers.values()) if (offer.inquiryId === id) this.offers.delete(offer.id);
    for (const delivery of this.deliveries.values()) if (delivery.inquiryId === id) this.deliveries.delete(delivery.id);
    return this.inquiries.delete(id);
  }

  private filteredDeletionPlan(facts: DashboardFacts, filters: RequestDeletionFilters) {
    const day = new Intl.DateTimeFormat("en-CA", { timeZone: facts.hotel.timezone });
    return requestDeletionPlan(this.dashboardRequestItems(facts, new Date()).flatMap(({ inquiry, status }) => {
      const received = day.format(inquiry.createdAt);
      if (filters.statuses.length && !filters.statuses.includes(status) ||
        filters.receivedFrom && received < filters.receivedFrom ||
        filters.receivedTo && received > filters.receivedTo) return [];
      return [this.removalCandidate(inquiry, facts)];
    }));
  }

  async previewInquiryDeletionForUser(userId: string, filters: RequestDeletionFilters) {
    const facts = await this.dashboardFactsForUser(userId);
    if (!facts) throw errors.hotelNotFound();
    return this.filteredDeletionPlan(facts, filters).preview;
  }

  async deleteInquiriesForUser(userId: string, input: BulkRequestDeletion): Promise<BulkRequestDeletionResult> {
    const facts = await this.dashboardFactsForUser(userId);
    if (!facts) throw errors.hotelNotFound();
    let plan: ReturnType<typeof requestDeletionPlan>;
    if ("filters" in input) {
      plan = this.filteredDeletionPlan(facts, input.filters);
      if (plan.preview.revision !== input.revision) throw errors.requestDeletionChanged();
    } else {
      const ids = new Set(input.ids);
      const candidates = facts.inquiries.filter(({ id, requestsArchivedAt }) => ids.has(id) && !requestsArchivedAt)
        .map((inquiry) => this.removalCandidate(inquiry, facts));
      plan = selectedRequestDeletionPlan(candidates, input.ids, input.archiveIds ?? []);
    }
    for (const id of plan.archiveIds) this.inquiries.set(id, { ...this.inquiries.get(id)!, requestsArchivedAt: new Date() });
    const deleted = plan.ids.filter((id) => this.deleteInquiry(id)).length;
    return { deleted, archived: plan.archiveIds.length };
  }

  async confirmInquiryPhoneForUser(userId: string, inquiryId: string, phone: string, now: Date): Promise<boolean> {
    const hotel = await this.hotels.findForUser(userId);
    const inquiry = this.inquiries.get(inquiryId);
    if (!hotel || !inquiry || inquiry.hotelId !== hotel.id) return false;
    if (inquiry.guestPhone === phone) return true;
    if (inquiry.guestPhone) throw errors.inquiryPhoneAlreadyConfirmed();
    this.inquiries.set(inquiryId, { ...inquiry, guestPhone: phone, updatedAt: now });
    return true;
  }

  async saveReservationOffers(input: ReservationOffersCreate): Promise<{ replayed: boolean } | null> {
    const hotel = await this.hotels.findForUser(input.userId);
    const inquiry = this.inquiries.get(input.inquiryId);
    if (!hotel || !inquiry || hotel.id !== inquiry.hotelId || input.offers[0]!.hotelId !== hotel.id) return null;
    const existing = [...this.offers.values()].filter(({ inquiryId }) => inquiryId === inquiry.id);
    if (existing.some(({ id }) => id === input.offers[0]!.id)) return { replayed: true };
    if (input.whatsappPhone && inquiry.guestPhone && inquiry.guestPhone !== input.whatsappPhone) throw errors.offersChanged();
    if (existing.some(({ state, selectedOptionIndex }) => state === "active" && selectedOptionIndex !== null)) throw errors.paymentStarted();
    if (inquiry.closedAt || existing.some(({ state }) => state === "accepted")) throw errors.reservationAccepted();
    const base = validateOfferWrite(existing, input);
    if (base) {
      this.offers.set(base.id, { ...base, state: "expired" });
      if (input.sendNotifications) {
        for (const delivery of this.deliveries.values()) {
          if (delivery.offerVersionId === (base.deliveryVersionId ?? base.id) && delivery.kind === "offer" && delivery.state === "scheduled") {
            this.deliveries.set(delivery.id, { ...delivery, state: "cancelled", updatedAt: input.now });
          }
        }
      }
    }
    const previousVersion = Math.max(0, ...existing.map(({ version }) => version));
    input.offers.forEach((offer, index) => this.offers.set(offer.id, {
      ...offer, version: previousVersion + index + 1, createdAt: input.now,
      proposalId: base?.proposalId ?? base?.id ?? null,
      deliveryVersionId: input.sendNotifications ? null : base?.deliveryVersionId ?? base?.id ?? null,
    }));
    for (const delivery of input.deliveries) this.deliveries.set(delivery.id, { ...delivery, createdAt: input.now, updatedAt: input.now });
    this.inquiries.set(inquiry.id, { ...inquiry, currentOfferId: input.offers.at(-1)!.id, locale: input.locale,
      ...(input.whatsappPhone ? { guestPhone: input.whatsappPhone } : {}),
      attentionReason: input.sendNotifications ? null : inquiry.attentionReason, updatedAt: input.now });
    return { replayed: false };
  }

  async changeReservationOffer(
    userId: string, inquiryId: string, offerId: string, now: Date,
    change: ReservationOfferChange,
  ): Promise<boolean> {
    const hotel = await this.hotels.findForUser(userId);
    const inquiry = this.inquiries.get(inquiryId);
    if (!hotel || !inquiry || inquiry.hotelId !== hotel.id) return false;
    const existing = [...this.offers.values()].filter((offer) => offer.inquiryId === inquiryId);
    const resend = change.action === "reactivate" ? change.resend : undefined;
    if (resend && existing.some(({ id }) => id === resend.id)) return true;
    if (change.action === "delete" && !existing.some(({ id }) => id === offerId)) return true;
    const heads = proposalHeads(existing);
    const offer = heads.find(({ id }) => id === offerId);
    if (!offer) throw errors.offersChanged();
    if (existing.some(({ state, selectedOptionIndex }) => state === "active" && selectedOptionIndex !== null)) throw errors.paymentStarted();
    if (inquiry.closedAt || inquiry.bookingFinalisedAt || existing.some(({ state, acceptedAt }) => state === "accepted" || acceptedAt)) throw errors.reservationAccepted();
    const revisions = existing.filter((revision) => (revision.proposalId ?? revision.id) === (offer.proposalId ?? offer.id));
    const isRevoked = offer.state === "revoked" || offer.revokedAt !== null;
    if (change.action === "delete") {
      const deleted = new Set(revisions.map(({ id }) => id));
      for (const id of deleted) this.offers.delete(id);
      for (const delivery of this.deliveries.values()) {
        if (delivery.offerVersionId && deleted.has(delivery.offerVersionId)) this.deliveries.delete(delivery.id);
      }
      const currentOfferId = inquiry.currentOfferId && deleted.has(inquiry.currentOfferId)
        ? primaryProposal(heads.filter(({ id }) => id !== offerId), now)?.id ?? null
        : inquiry.currentOfferId;
      this.inquiries.set(inquiryId, { ...inquiry, currentOfferId, updatedAt: now });
      return true;
    }
    if (change.action === "reactivate") {
      if (!resend && !isRevoked && offer.state === "active") return true;
      if (!isRevoked || (offer.revokedAt?.toISOString() ?? null) !== change.revokedAt) throw errors.offersChanged();
      const keepDeadline = offer.expiresAt > now;
      if (keepDeadline !== change.keepDeadline) throw errors.offerReactivationDeadlineChanged();
      for (const revision of revisions) this.offers.set(revision.id, { ...revision, state: "expired", revokedAt: null });
      const active: OfferRecord = { ...offer, state: "active", revokedAt: null,
        expiresAt: keepDeadline ? offer.expiresAt : proposalExpiresAt(now, change.validityHours),
        snapshot: { ...offer.snapshot, proposalValidityHours: change.validityHours },
        ...(resend ? {
          id: resend.id, publicTokenHash: resend.publicTokenHash, proposalUrlCiphertext: resend.proposalUrlCiphertext,
          proposalId: offer.proposalId ?? offer.id, deliveryVersionId: null,
          version: Math.max(...existing.map(({ version }) => version)) + 1, createdAt: now,
        } : {}),
      };
      this.offers.set(active.id, active);
      for (const delivery of resend?.deliveries ?? []) this.deliveries.set(delivery.id, { ...delivery, createdAt: now, updatedAt: now });
      this.inquiries.set(inquiryId, {
        ...inquiry, updatedAt: now, ...(resend ? { currentOfferId: active.id, attentionReason: null } : {}),
      });
      return true;
    }
    if (isRevoked) return true;
    if (offer.state !== "active" || offer.expiresAt <= now) throw errors.offerExpired();
    const revoked = new Set(revisions.map(({ id }) => id));
    for (const revision of revisions) this.offers.set(revision.id, { ...revision, state: "revoked", revokedAt: now });
    for (const delivery of this.deliveries.values()) {
      if (delivery.inquiryId === inquiryId && delivery.kind === "offer" && delivery.state === "scheduled"
        && delivery.offerVersionId && revoked.has(delivery.offerVersionId)) {
        this.deliveries.set(delivery.id, { ...delivery, state: "cancelled", updatedAt: now });
      }
    }
    this.inquiries.set(inquiryId, { ...inquiry, updatedAt: now });
    return true;
  }

  acceptOfferByTokenHash(tokenHash: string, now: Date, selectedOptionIndex: number, expectedOfferId: string) {
    return this.selectOfferByTokenHash(tokenHash, now, selectedOptionIndex, expectedOfferId, false);
  }

  startAttachedPaymentByTokenHash(tokenHash: string, now: Date, selectedOptionIndex: number, expectedOfferId: string) {
    return this.selectOfferByTokenHash(tokenHash, now, selectedOptionIndex, expectedOfferId, true);
  }

  private async selectOfferByTokenHash(tokenHash: string, now: Date, selectedOptionIndex: number, expectedOfferId: string, startPayment: boolean): Promise<OfferRecord | null> {
    const found = await this.findOfferByTokenHash(tokenHash);
    const offer = found && proposalHeads([...this.offers.values()].filter(({ inquiryId }) => inquiryId === found.inquiryId))
      .find((head) => (head.proposalId ?? head.id) === (found.proposalId ?? found.id));
    if (!offer) return null;
    if (offer.id !== expectedOfferId) throw errors.publicOfferChanged();
    if (offer.state !== "active" || offer.expiresAt <= now) return offer;
    if (this.inquiries.get(offer.inquiryId)?.bookingFinalisedAt) throw errors.offerExpired();
    if (offer.selectedOptionIndex !== null) {
      if (offer.selectedOptionIndex !== selectedOptionIndex) throw errors.paymentStarted();
      const accepted = { ...offer, state: "accepted" as const, acceptedAt: now };
      this.offers.set(offer.id, accepted);
      return accepted;
    }
    const previous = [...this.offers.values()].find((candidate) => candidate.inquiryId === offer.inquiryId
      && (candidate.state === "accepted" || candidate.selectedOptionIndex !== null));
    if (previous) {
      const expired = { ...offer, state: "expired" as const };
      this.offers.set(offer.id, expired);
      return expired;
    }
    const deposit = acceptedDeposit(offer.snapshot, selectedOptionIndex, true);
    const hotel = this.hotels.hotels.get(offer.hotelId);
    const member = [...this.hotels.memberships.entries()].find(([, hotelId]) => hotelId === offer.hotelId);
    const staffEmail = hotel?.email ?? (member ? this.auth.users.get(member[0])?.email : undefined);
    if (startPayment && (!deposit || !staffEmail)) throw new AppError(404, "PAYMENT_LINK_NOT_FOUND", "This payment link is unavailable.");
    const selected = { ...offer, state: "accepted" as const, acceptedAt: now, selectedOptionIndex };
    this.offers.set(offer.id, selected);
    for (const sibling of this.offers.values()) {
      if (sibling.inquiryId === offer.inquiryId && sibling.id !== offer.id && (sibling.state === "active" || sibling.state === "revoked" || sibling.revokedAt)) {
        this.offers.set(sibling.id, { ...sibling, state: "expired", revokedAt: null });
      }
    }
    for (const delivery of this.deliveries.values()) {
      if (delivery.inquiryId === offer.inquiryId && delivery.kind === "offer" && delivery.state === "scheduled") {
        this.deliveries.set(delivery.id, { ...delivery, state: "cancelled", updatedAt: now });
      }
    }
    const inquiry = this.inquiries.get(offer.inquiryId);
    if (inquiry) {
      let paymentEnabled = false;
      if (deposit && staffEmail) {
        const { paymentLinkHours } = expirationSettingsFromStorage(this.hotels.offerSettings.get(offer.hotelId));
        const id = randomUUID();
        this.payments.set(id, { ...deposit, id, inquiryId: inquiry.id, offerVersionId: offer.id, tokenHash: offer.publicTokenHash,
          staffEmail, expiresAt: proposalExpiresAt(now, paymentLinkHours), paypalAttempt: 1, paypalOrderId: null, paypalApprovalUrl: null,
          paypalCaptureId: null, paidAt: null, bankDetailsAuthorizedAt: null, bankRequestedAt: null, nexiRequestedAt: null });
        paymentEnabled = true;
        const url = this.storedOfferUrl(offer);
        if (url) for (const source of paymentLinkDeliveries(inquiry, offer.id, url, deposit, now)) this.queueGuestReminder(source, now);
      }
      this.inquiries.set(inquiry.id, { ...inquiry, ...acceptedStay(offer.snapshot, selectedOptionIndex),
        currentOfferId: offer.id, updatedAt: now, ...(paymentEnabled ? { closedAt: now } : {}) });
    }
    return selected;
  }

  async queuePaymentLink(input: QueuePaymentLink) {
    const hotel = await this.hotels.findForUser(input.userId);
    const inquiry = this.inquiries.get(input.inquiryId);
    const offer = inquiry?.currentOfferId ? this.offers.get(inquiry.currentOfferId) : null;
    const user = this.auth.users.get(input.userId);
    if (!hotel || !inquiry || inquiry.bookingCancelledAt || inquiry.hotelId !== hotel.id || !offer ||
      (offer.state !== "accepted" && offer.selectedOptionIndex === null) || !user) throw errors.inquiryNotFound();
    const requireUrl = () => {
      const url = this.storedOfferUrl(offer);
      if (!url) throw new AppError(409, "PAYMENT_OFFER_LINK_UNAVAILABLE", "The accepted offer link is unavailable.");
      return url;
    };
    const previous = [...this.deliveries.values()].filter((delivery) => delivery.inquiryId === inquiry.id && delivery.kind === PAYMENT_LINK_KIND);
    const previousChannels = previous.flatMap(({ channel }) => channel === "push" ? [] : [channel]);
    const payment = [...this.payments.values()].find((item) => item.inquiryId === inquiry.id);
    const { paymentLinkHours } = expirationSettingsFromStorage(this.hotels.offerSettings.get(hotel.id));
    const expiresAt = proposalExpiresAt(input.now, paymentLinkHours);
    if (payment && !payment.paidAt && !inquiry.bookingFinalisedAt && paymentLinkExpired(payment, input.now)
      && !previous.some(({ state }) => state === "processing")) {
      const urlCiphertext = requireUrl();
      const jobs = previous.length ? [] : paymentLinkDeliveries(inquiry, offer.id, urlCiphertext, payment, input.now, true);
      if (!previous.length && !jobs.length) throw new AppError(409, "PAYMENT_LINK_NO_RECIPIENT", "Add a guest email address or an international phone number before sending a payment link.");
      this.payments.set(payment.id, { ...payment, expiresAt });
      for (const job of jobs) this.deliveries.set(job.id, job);
      for (const delivery of previous) this.deliveries.set(delivery.id, {
        ...delivery, state: "scheduled", attemptCount: 0, nextAttemptAt: input.now, updatedAt: input.now,
        providerMessageId: null, lastErrorCode: null, lastErrorMessage: null, processedAt: null,
        payload: { ...delivery.payload, urlCiphertext, renewed: true, sentMessages: sentMessagesForDelivery(delivery) },
      });
      return { channels: [...previousChannels, ...jobs.map(({ channel }) => channel as "email" | "whatsapp")] };
    }
    const retryingRenewal = !payment?.paidAt && previous.some(({ payload, state }) => payload.renewed === true && state === "failed");
    if (inquiry.bookingFinalisedAt || (inquiry.closedAt && !retryingRenewal)) {
      if (previousChannels.length > 0) return { channels: previousChannels };
      throw new AppError(409, "PAYMENT_LINK_NOT_NEEDED", "This request is no longer waiting for a payment link.");
    }
    const recipients = paymentLinkRecipients(inquiry);
    if (recipients.length === 0) throw new AppError(409, "PAYMENT_LINK_NO_RECIPIENT", "Add a guest email address or an international phone number before sending a payment link.");
    if (previous.length > 0) {
      for (const delivery of previous) {
        if (delivery.state === "failed") this.deliveries.set(delivery.id, {
          ...delivery, state: "scheduled", attemptCount: 0, nextAttemptAt: input.now, updatedAt: input.now,
          lastErrorCode: null, lastErrorMessage: null, processedAt: null,
        });
      }
      return { channels: previousChannels };
    }
    const deposit = acceptedDeposit(offer.snapshot, offer.selectedOptionIndex);
    if (!deposit) throw new AppError(409, "PAYMENT_DEPOSIT_MISSING", "This accepted offer has no deposit to collect.");
    const urlCiphertext = requireUrl();
    this.payments.set(input.paymentId, {
      ...deposit, id: input.paymentId, inquiryId: inquiry.id, offerVersionId: offer.id, tokenHash: offer.publicTokenHash,
      staffEmail: user.email, expiresAt, paypalAttempt: 1, paypalOrderId: null, paypalApprovalUrl: null, paypalCaptureId: null,
      paidAt: null, bankDetailsAuthorizedAt: null, bankRequestedAt: null, nexiRequestedAt: null,
    });
    for (const job of paymentLinkDeliveries(inquiry, offer.id, urlCiphertext, deposit, input.now)) this.deliveries.set(job.id, job);
    return { channels: recipients.map(({ channel }) => channel) };
  }

  private paymentContext(payment: DepositPayment | undefined) {
    const inquiry = payment ? this.inquiries.get(payment.inquiryId) : null;
    const hotel = inquiry ? this.hotels.hotels.get(inquiry.hotelId) : null;
    const offer = payment ? this.offers.get(payment.offerVersionId) : null;
    return payment && inquiry?.currentOfferId === payment.offerVersionId && hotel && offer
      ? { payment, inquiry, hotel, cancellationPolicy: acceptedCancellationPolicy(offer.snapshot, offer.selectedOptionIndex) }
      : null;
  }

  async findDepositPaymentByToken(tokenHash: string) {
    return this.paymentContext([...this.payments.values()].find((payment) => payment.tokenHash === tokenHash));
  }

  async findDepositPaymentByOfferToken(tokenHash: string) {
    const offer = await this.findOfferByTokenHash(tokenHash);
    return this.paymentContext([...this.payments.values()].find((payment) => payment.offerVersionId === offer?.id));
  }

  private storedOfferUrl(offer: OfferRecord) {
    return proposalUrlCiphertext(offer, [...this.deliveries.values()]);
  }

  async findPaymentOfferUrl(offerVersionId: string) {
    const offer = this.offers.get(offerVersionId);
    return offer ? this.storedOfferUrl(offer) : undefined;
  }

  async findDepositPaymentByOrder(hotelId: string, orderId: string) {
    const context = this.paymentContext([...this.payments.values()].find((payment) => payment.paypalOrderId === orderId));
    return context?.hotel.id === hotelId ? context : null;
  }

  async savePaypalOrder(paymentId: string, attempt: number, orderId: string, approvalUrl: string, now: Date) {
    const payment = this.payments.get(paymentId);
    if (!payment || payment.paidAt || payment.paypalOrderId || payment.paypalAttempt !== attempt || paymentLinkExpired(payment, now)) return false;
    this.payments.set(paymentId, { ...payment, paypalOrderId: orderId, paypalApprovalUrl: approvalUrl });
    return true;
  }

  async resetPaypalOrder(paymentId: string, orderId: string) {
    const payment = this.payments.get(paymentId);
    if (!payment || payment.paidAt || payment.paypalOrderId !== orderId) return false;
    this.payments.set(paymentId, { ...payment, paypalOrderId: null, paypalApprovalUrl: null, paypalAttempt: payment.paypalAttempt + 1 });
    return true;
  }

  async recordPaypalDeposit(paymentId: string, orderId: string, captureId: string, now: Date) {
    const context = this.paymentContext(this.payments.get(paymentId));
    if (!context || context.payment.paidAt || context.payment.paypalOrderId !== orderId) return false;
    this.payments.set(paymentId, { ...context.payment, paypalCaptureId: captureId, paidAt: now });
    const { inquiry } = context;
    this.inquiries.set(inquiry.id, { ...inquiry, closedAt: inquiry.closedAt ?? now, updatedAt: now });
    return true;
  }

  async authorizeBankDetails(paymentId: string, now: Date) {
    const context = this.paymentContext(this.payments.get(paymentId));
    if (!context || context.payment.paidAt || context.payment.bankDetailsAuthorizedAt || paymentLinkExpired(context.payment, now)) return;
    this.payments.set(paymentId, { ...context.payment, bankDetailsAuthorizedAt: now });
  }

  async requestNexiPayment(paymentId: string, now: Date) {
    const context = this.paymentContext(this.payments.get(paymentId));
    if (!context || context.payment.paidAt || context.payment.nexiRequestedAt || paymentLinkExpired(context.payment, now)) return false;
    const { payment } = context;
    this.payments.set(paymentId, { ...payment, nexiRequestedAt: now });
    const notice = nexiPaymentNotice(context, now);
    this.deliveries.set(notice.id, notice);
    return true;
  }

  async markPaymentLinkSentForUser(userId: string, inquiryId: string, now: Date): Promise<InquiryRecord | null> {
    const hotel = await this.hotels.findForUser(userId);
    const inquiry = this.inquiries.get(inquiryId);
    if (!hotel || !inquiry || inquiry.hotelId !== hotel.id || !inquiry.currentOfferId) return null;
    const offer = this.offers.get(inquiry.currentOfferId);
    if (!offer?.acceptedAt || inquiry.bookingCancelledAt) return null;
    if (inquiry.closedAt) return inquiry;
    for (const delivery of this.deliveries.values()) {
      if (delivery.inquiryId === inquiryId && delivery.kind === PAYMENT_LINK_KIND && delivery.state === "scheduled") {
        this.deliveries.set(delivery.id, { ...delivery, state: "cancelled", updatedAt: now });
      }
    }
    const updated = { ...inquiry, closedAt: now, updatedAt: now };
    this.inquiries.set(inquiry.id, updated);
    return updated;
  }

  async finaliseBookingForUser(userId: string, inquiryId: string, now: Date, note: string | null = null,
    selection?: BookingOfferSelection): Promise<InquiryRecord | null> {
    const hotel = await this.hotels.findForUser(userId);
    const inquiry = this.inquiries.get(inquiryId);
    if (!hotel || !inquiry || inquiry.hotelId !== hotel.id || !inquiry.currentOfferId) return null;
    const offer = this.offers.get(inquiry.currentOfferId);
    if (inquiry.bookingCancelledAt) return null;
    if (inquiry.bookingFinalisedAt) return inquiry;
    const chosen = offer && (offer.acceptedAt || offer.selectedOptionIndex !== null) ? offer : null;
    if (chosen && selection && (chosen.id !== selection.offerId || chosen.selectedOptionIndex !== selection.optionIndex)) {
      throw errors.offersChanged();
    }
    const offers = [...this.offers.values()].filter((item) => item.inquiryId === inquiryId);
    const candidate = selection && !chosen ? proposalHeads(offers).find(({ id }) => id === selection.offerId) : undefined;
    const stay = candidate && selection && offerIsActive(candidate, now) ? staffBookingStay(candidate.snapshot, selection.optionIndex) : null;
    if (!chosen && (!candidate || !stay || !selection)) return null;
    if (candidate && stay && selection) {
      this.offers.set(candidate.id, { ...candidate, selectedOptionIndex: selection.optionIndex });
      for (const sibling of offers) {
        if (sibling.id !== candidate.id && (sibling.state === "active" || sibling.state === "revoked" || sibling.revokedAt)) {
          this.offers.set(sibling.id, { ...sibling, state: "expired", revokedAt: null });
        }
      }
      for (const delivery of this.deliveries.values()) {
        if (delivery.inquiryId === inquiryId && delivery.kind === "offer" && delivery.state === "scheduled") {
          this.deliveries.set(delivery.id, { ...delivery, state: "cancelled", updatedAt: now });
        }
      }
    }
    const updated = { ...inquiry, bookingFinalisedAt: now, bookingConfirmationNote: note, updatedAt: now,
      ...(candidate && stay ? { currentOfferId: candidate.id, checkIn: stay.checkIn, checkOut: stay.checkOut,
        mealPlan: stay.mealPlan, occupancy: stay.occupancy } : {}) };
    this.inquiries.set(inquiryId, updated);
    return updated;
  }

  async cancelBookingForUser(userId: string, inquiryId: string, note: string, now: Date) {
    const hotel = await this.hotels.findForUser(userId);
    const inquiry = this.inquiries.get(inquiryId);
    if (!hotel || !inquiry?.bookingFinalisedAt || inquiry.hotelId !== hotel.id) return null;
    if (inquiry.bookingCancelledAt) return inquiry;
    const updated = { ...inquiry, bookingCancelledAt: now, bookingCancellationNote: note, updatedAt: now };
    this.inquiries.set(inquiryId, updated);
    for (const payment of this.payments.values()) {
      if (payment.inquiryId === inquiryId && !payment.paidAt && !paymentLinkExpired(payment, now)) {
        this.payments.set(payment.id, { ...payment, expiresAt: now });
      }
    }
    for (const delivery of this.deliveries.values()) {
      if (delivery.inquiryId === inquiryId && delivery.state === "scheduled") {
        this.deliveries.set(delivery.id, { ...delivery, state: "cancelled", updatedAt: now });
      }
    }
    return updated;
  }

  async recordManualOfferSentForUser(input: ManualOfferSentCreate): Promise<DeliveryRecord | null> {
    const hotel = await this.hotels.findForUser(input.userId);
    const inquiry = this.inquiries.get(input.inquiryId);
    if (!hotel || !inquiry || inquiry.hotelId !== hotel.id || !inquiry.currentOfferId) return null;
    const storageKey = `manual:${input.idempotencyKey}`;
    const existing = [...this.deliveries.values()].find((delivery) => delivery.hotelId === hotel.id && delivery.idempotencyKey === storageKey);
    if (existing) {
      if (existing.inquiryId !== input.inquiryId || (existing.payload.offerId ?? existing.offerVersionId) !== input.offerId || existing.channel !== input.channel
        || existing.payload.language !== input.language || existing.payload.actorUserId !== input.userId || existing.payload.source !== "manual") throw errors.idempotencyConflict();
      return existing;
    }
    const offer = proposalHeads([...this.offers.values()].filter(({ inquiryId }) => inquiryId === inquiry.id))
      .find(({ id }) => id === input.offerId);
    if (!offer) throw errors.offersChanged();
    const recipient = input.channel === "email" ? inquiry.guestEmail : inquiry.guestPhone;
    if (inquiry.closedAt || !offerIsActive(offer, input.now) || !recipient) return null;
    const deliveryVersionId = offer.deliveryVersionId ?? offer.id;
    for (const delivery of this.deliveries.values()) {
      if (delivery.offerVersionId === deliveryVersionId && delivery.channel === input.channel && delivery.kind === "offer" && delivery.state === "scheduled") {
        this.deliveries.set(delivery.id, { ...delivery, state: "cancelled", updatedAt: input.now });
      }
    }
    const created: DeliveryRecord = {
      id: randomUUID(), hotelId: hotel.id, inquiryId: inquiry.id, offerVersionId: deliveryVersionId,
      kind: "offer", channel: input.channel, state: "provider_accepted", idempotencyKey: storageKey, recipient,
      payload: { schemaVersion: 1, source: "manual", offerId: offer.id, actorUserId: input.userId, confirmedAt: input.now.toISOString(), language: input.language },
      attemptCount: 0, nextAttemptAt: input.now, providerMessageId: null, lastErrorCode: null, lastErrorMessage: null,
      processedAt: input.now, createdAt: input.now, updatedAt: input.now,
    };
    this.deliveries.set(created.id, created);
    this.queueGuestReminder(created, input.now);
    return created;
  }

  queueGuestReminder(source: DeliveryRecord, now: Date) {
    if (source.kind !== "offer" && source.kind !== PAYMENT_LINK_KIND) return;
    const offer = source.kind === "offer" && source.offerVersionId ? this.offerForDelivery(source.offerVersionId) : undefined;
    const payment = source.kind === PAYMENT_LINK_KIND ? [...this.payments.values()].find(({ inquiryId }) => inquiryId === source.inquiryId) : undefined;
    if (source.kind === "offer" && (!offer || !offerIsActive(offer, now))) return;
    if (source.kind === PAYMENT_LINK_KIND && (!payment || !paymentAwaitingGuest(payment, now))) return;
    const urlCiphertext = source.kind === PAYMENT_LINK_KIND ? source.payload.urlCiphertext
      : offer && proposalUrlCiphertext(offer, [...this.deliveries.values()]);
    const settings = expirationSettingsFromStorage(this.hotels.offerSettings.get(source.hotelId));
    const reminder = guestReminderDelivery(source, settings, now, { ...(offer ? { offer } : {}), ...(payment ? { payment } : {}), urlCiphertext });
    if (reminder && ![...this.deliveries.values()].some(({ hotelId, idempotencyKey }) => hotelId === source.hotelId && idempotencyKey === reminder.idempotencyKey)) {
      this.deliveries.set(reminder.id, reminder);
    }
  }

  offerForDelivery(id: string) {
    const offer = this.offers.get(id);
    if (!offer) return undefined;
    const head = proposalHeads([...this.offers.values()].filter(({ inquiryId }) => inquiryId === offer.inquiryId))
      .find((version) => (version.proposalId ?? version.id) === (offer.proposalId ?? offer.id));
    return head?.deliveryVersionId === id ? head : offer;
  }

  private dashboardRequestItems(facts: DashboardFacts, now: Date) {
    return facts.inquiries.filter(({ requestsArchivedAt }) => !requestsArchivedAt).map((inquiry) => {
      const latest = primaryProposal(proposalHeads(facts.offers.filter((offer) => offer.inquiryId === inquiry.id)), now);
      const deliveryVersion = latest?.deliveryVersionId ? this.offers.get(latest.deliveryVersionId) : latest;
      const currentDeliveries = facts.deliveries.filter((delivery) => delivery.inquiryId === inquiry.id && delivery.kind === "offer"
        && (!deliveryVersion || delivery.offerVersionId === deliveryVersion.id));
      const processingDeadlineAt = new Date((deliveryVersion?.createdAt ?? inquiry.createdAt).getTime() + AUTOMATIC_SENDING_TIMEOUT_MS);
      const paymentLinks = facts.deliveries.filter((delivery) => delivery.inquiryId === inquiry.id && delivery.kind === PAYMENT_LINK_KIND);
      const status: RequestStatus = inquiry.bookingCancelledAt ? "cancelled" : inquiry.bookingFinalisedAt ? "booked"
        : firstPaymentLinkSentAt(inquiry.closedAt, paymentLinks) ? "completed" : latest?.acceptedAt ? "payment" : inquiry.attentionReason ? "attention"
        : latest && (latest.state === "expired" || latest.state === "revoked" || latest.expiresAt <= now) ? "attention"
        : latest && currentDeliveries.some(({ state }) => state === "provider_accepted" || state === "delivered") ? "waiting"
        : processingDeadlineAt <= now ? "attention" : "new";
      const options = latest?.snapshot.options;
      const option = Array.isArray(options) ? options[latest?.selectedOptionIndex ?? 0] as Record<string, unknown> | undefined : undefined;
      return { inquiry, status, option, processingDeadlineAt };
    });
  }

  async dashboardPageForUser(userId: string, query: DashboardQuery): Promise<DashboardPageFacts | null> {
    const facts = await this.dashboardFactsForUser(userId);
    if (!facts) return null;
    const now = new Date();
    const day = new Intl.DateTimeFormat("en-CA", { timeZone: facts.hotel.timezone });
    const receivedToday = (inquiry: InquiryRecord) => day.format(inquiry.createdAt) === day.format(now);
    const items = this.dashboardRequestItems(facts, now);
    const reservationNumber = /^#?\s*0*(\d+)$/.exec(query.search)?.[1];
    const matchingRequest = items.find(({ inquiry }) => inquiry.reservationNumber === reservationNumber)?.inquiry;
    const filtered = items.filter(({ inquiry, status, option }) => dashboardIncludesRequest(query, status, receivedToday(inquiry)) && (query.status === "all" || query.status === status) && (!query.search ||
      (reservationNumber !== undefined ? inquiry.id === matchingRequest?.id || (!!matchingRequest && inquiry.source.roomEnquiryId === matchingRequest.id) :
        [inquiry.guestName, inquiry.guestEmail, inquiry.guestPhone, inquiry.mealPlan, option?.roomName, inquiry.checkIn, inquiry.checkOut,
          requestStatusLabels[status], translate("it", requestStatusLabels[status]), status === "attention" ? "Not delivered" : ""]
          .some((value) => typeof value === "string" && value.toLocaleLowerCase().includes(query.search.toLocaleLowerCase())))));
    const direction = query.sort === "asc" ? 1 : -1;
    filtered.sort((a, b) => direction * (a.inquiry.createdAt.getTime() - b.inquiry.createdAt.getTime() || a.inquiry.id.localeCompare(b.inquiry.id)));
    const page = Math.min(query.page, Math.max(1, Math.ceil(filtered.length / query.limit)));
    const inquiries = filtered.slice((page - 1) * query.limit, page * query.limit).map(({ inquiry }) => inquiry);
    return { ...facts, hasRequests: items.length > 0, inquiries,
      bulkArchiveIds: new Set(inquiries.map((inquiry) => this.removalCandidate(inquiry, facts)).filter(canArchiveRequest).map(({ id }) => id)),
      counts: { total: items.filter(({ inquiry }) => receivedToday(inquiry)).length, new: items.filter(({ status }) => status === "new").length,
        offerSent: items.filter(({ inquiry, status }) => receivedToday(inquiry) && status === "waiting").length,
        requiresConfirmation: items.filter(({ status }) => status === "payment").length,
        requiresConfirmationTotalCents: items.filter(({ status }) => status === "payment").reduce((total, { option }) => total + (typeof option?.totalCents === "number" ? option.totalCents : 0), 0),
        needsAttention: items.filter(({ status }) => status === "attention").length,
        waitingForReply: items.filter(({ status }) => status === "waiting").length,
        waitingForPayment: items.filter(({ status }) => status === "completed").length,
        booked: items.filter(({ status }) => status === "booked").length,
        cancelled: items.filter(({ status }) => status === "cancelled").length },
      pagination: { page, limit: query.limit, total: filtered.length },
      evaluatedAt: now, nextProcessingDeadlineAt: items.filter(({ status }) => status === "new").map(({ processingDeadlineAt }) => processingDeadlineAt)
        .sort((a, b) => a.getTime() - b.getTime())[0] ?? null };
  }

  async dashboardFactsForUser(userId: string, inquiryIds?: string[]): Promise<DashboardFacts | null> {
    const hotel = await this.hotels.findForUser(userId);
    if (!hotel) return null;
    return {
      hotel,
      inquiries: [...this.inquiries.values()].filter(({ hotelId, id }) => hotelId === hotel.id && (!inquiryIds || inquiryIds.includes(id))),
      offers: [...this.offers.values()].filter(({ hotelId }) => hotelId === hotel.id),
      roomTranslations: new Map([...this.inventory.rooms.values()].filter((room) => room.hotelId === hotel.id && !room.archived)
        .map(({ id, nameTranslations }) => [id, nameTranslations ?? {}])),
      deliveries: [...this.deliveries.values()].filter(({ hotelId }) => hotelId === hotel.id),
      depositPayments: [...this.payments.values()].filter(({ inquiryId }) => this.inquiries.get(inquiryId)?.hotelId === hotel.id),
    };
  }
}

class MemoryInventoryRepository implements InventoryRepository {
  readonly rooms = new Map<string, RoomProfile>();
  readonly rates = new Map<string, RatePeriodProfile>();
  private readonly archivedRooms = new Map<string, RoomProfile>();

  constructor(private readonly hotels: MemoryHotelRepository) {}

  private checkRoomNumbers(hotelId: string, numbers: string[], excludeRoomId?: string) {
    const requested = new Set(numbers.map((value) => value.toLowerCase()));
    for (const room of this.rooms.values()) {
      if (room.hotelId === hotelId && room.id !== excludeRoomId && room.roomNumbers.some((value) => requested.has(value.toLowerCase()))) {
        throw errors.roomNumberConflict();
      }
    }
  }

  async createRoomForUser(userId: string, input: RoomCreate): Promise<RoomProfile | null> {
    const hotelId = this.hotels.memberships.get(userId);
    if (!hotelId) return null;
    this.checkRoomNumbers(hotelId, input.roomNumbers);
    const now = new Date();
    const room = { id: randomUUID(), hotelId, ...input, createdAt: now, updatedAt: now };
    this.rooms.set(room.id, room);
    return room;
  }

  async copyRoomForUser(userId: string, roomId: string, input: RoomCopy): Promise<RoomProfile | null> {
    const source = await this.findRoomForUser(userId, roomId);
    if (!source) return null;
    this.checkRoomNumbers(source.hotelId, input.roomNumbers);
    const now = new Date();
    const room = { ...structuredClone(source), id: randomUUID(), name: input.name, nameTranslations: {}, roomNumbers: input.roomNumbers,
      roomCount: input.roomNumbers.length || source.roomCount, photoUrls: input.copyPhotos ? [...source.photoUrls] : [],
      createdAt: now, updatedAt: now };
    const rates = [...this.rates.values()].filter((rate) => rate.roomId === roomId).map((rate) => ({
      ...rate, id: randomUUID(), roomId: room.id, createdAt: now, updatedAt: now,
    }));
    this.rooms.set(room.id, room);
    for (const rate of rates) this.rates.set(rate.id, rate);
    return room;
  }

  async importRoomGroupsForUser(userId: string, hotelName: string, groups: RoomRateGroupImport[]): Promise<RoomProfile[] | null> {
    const hotelId = this.hotels.memberships.get(userId);
    const hotel = hotelId && this.hotels.hotels.get(hotelId);
    if (!hotel) return null;
    if (hotel.name.toLowerCase() !== hotelName.toLowerCase()) throw errors.roomImportHotelMismatch();
    const existing = [...this.rooms.values()].filter((room) => room.hotelId === hotelId);
    if (groups.some(({ source, copies }) => [source, ...copies].some(({ name, roomNumbers }) => existing.some((room) =>
      room.name.toLowerCase() === name.toLowerCase() || room.roomNumbers.some((existingNumber) =>
        roomNumbers.some((number) => number.toLowerCase() === existingNumber.toLowerCase())))))) throw errors.roomImportConflict();

    const imported: RoomProfile[] = [];
    for (const { source, rates, copies } of groups) {
      const room = (await this.createRoomForUser(userId, source))!;
      await this.createRatePeriodsForUser(userId, room.id, rates);
      imported.push(room);
      for (const copy of copies) imported.push((await this.copyRoomForUser(userId, room.id, copy))!);
    }
    return imported;
  }

  async listRoomsForUser(userId: string): Promise<RoomProfile[]> {
    const hotelId = this.hotels.memberships.get(userId);
    return hotelId ? [...this.rooms.values()].filter((room) => room.hotelId === hotelId) : [];
  }

  async findRoomForUser(userId: string, roomId: string, includeArchived = false): Promise<RoomProfile | null> {
    const hotelId = this.hotels.memberships.get(userId);
    const room = this.rooms.get(roomId) ?? (includeArchived ? this.archivedRooms.get(roomId) : undefined);
    return hotelId && room?.hotelId === hotelId ? room : null;
  }

  async updateRoomNameTranslationsForUser(userId: string, input: RoomNameTranslationUpdate): Promise<RoomProfile[] | null> {
    const hotelId = this.hotels.memberships.get(userId);
    if (!hotelId || input.names.some(({ roomId }) => this.rooms.get(roomId)?.hotelId !== hotelId)) return null;
    return input.names.map(({ roomId, name }) => {
      const current = this.rooms.get(roomId)!;
      const nameTranslations = { ...current.nameTranslations };
      if (name === null) delete nameTranslations[input.language];
      else nameTranslations[input.language] = name;
      const room = { ...current, nameTranslations, updatedAt: new Date() };
      this.rooms.set(roomId, room);
      return room;
    });
  }

  async updateRoomForUser(userId: string, roomId: string, input: RoomUpdate): Promise<RoomProfile | null> {
    const current = await this.findRoomForUser(userId, roomId);
    if (!current) return null;
    if (input.roomNumbers) this.checkRoomNumbers(current.hotelId, input.roomNumbers, roomId);
    const room = { ...current, ...input, updatedAt: new Date() };
    this.rooms.set(roomId, room);
    return room;
  }

  isArchivedRoom(hotelId: string, id: string) {
    return this.archivedRooms.get(id)?.hotelId === hotelId;
  }

  async softDeleteRoomForUser(userId: string, roomId: string): Promise<boolean> {
    const room = await this.findRoomForUser(userId, roomId);
    if (!room) return false;
    this.archivedRooms.set(roomId, { ...room, active: false, archived: true, updatedAt: new Date() });
    this.rooms.delete(roomId);
    for (const [id, rate] of this.rates) if (rate.roomId === roomId) this.rates.delete(id);
    return true;
  }

  async createRatePeriodForUser(
    userId: string,
    roomId: string,
    input: RatePeriodCreate,
  ): Promise<RatePeriodProfile | null> {
    const room = await this.findRoomForUser(userId, roomId);
    if (!room) return null;
    const now = new Date();
    const rate = {
      id: randomUUID(),
      hotelId: room.hotelId,
      roomId,
      ...input,
      createdAt: now,
      updatedAt: now,
    };
    this.rates.set(rate.id, rate);
    return rate;
  }

  async listRatePeriodsForUser(userId: string, roomId: string): Promise<RatePeriodProfile[] | null> {
    if (!(await this.findRoomForUser(userId, roomId))) return null;
    return [...this.rates.values()]
      .filter((rate) => rate.roomId === roomId)
      .sort((left, right) => left.start.localeCompare(right.start));
  }

  async createRatePeriodsForUser(userId: string, roomId: string, inputs: RatePeriodCreate[]): Promise<RatePeriodProfile[] | null> {
    const room = await this.findRoomForUser(userId, roomId);
    if (!room) return null;
    const compared = [...this.rates.values()].filter((rate) => rate.roomId === roomId);
    const now = new Date();
    const created = inputs.map((input) => {
      if (input.active && compared.some((rate) => rate.active && input.planCode === rate.planCode &&
        input.mealPlan === rate.mealPlan && input.start < rate.endExclusive && rate.start < input.endExclusive)) {
        const error = new Error("Overlapping rates");
        error.name = "RateOverlapConflictError";
        throw error;
      }
      const rate = { ...input, id: randomUUID(), hotelId: room.hotelId, roomId, createdAt: now, updatedAt: now };
      compared.push(rate);
      return rate;
    });
    for (const rate of created) this.rates.set(rate.id, rate);
    return created;
  }

  async findRatePeriodForUser(
    userId: string,
    roomId: string,
    ratePeriodId: string,
  ): Promise<RatePeriodProfile | null> {
    if (!(await this.findRoomForUser(userId, roomId))) return null;
    const rate = this.rates.get(ratePeriodId);
    return rate?.roomId === roomId ? rate : null;
  }

  async updateRatePeriodForUser(
    userId: string,
    roomId: string,
    ratePeriodId: string,
    input: RatePeriodUpdate,
  ): Promise<RatePeriodProfile | null> {
    const current = await this.findRatePeriodForUser(userId, roomId, ratePeriodId);
    if (!current) return null;
    const rate = { ...current, ...input, updatedAt: new Date() };
    this.rates.set(ratePeriodId, rate);
    return rate;
  }

  async softDeleteRatePeriodForUser(userId: string, roomId: string, ratePeriodId: string): Promise<boolean> {
    if (!(await this.findRatePeriodForUser(userId, roomId, ratePeriodId))) return false;
    this.rates.delete(ratePeriodId);
    return true;
  }

  async findRateOverlapsForUser(input: {
    userId: string;
    roomId: string;
    planCode: string;
    mealPlan: "BB" | "HB" | "FB";
    start: string;
    endExclusive: string;
    excludeRatePeriodId?: string;
  }) {
    if (!(await this.findRoomForUser(input.userId, input.roomId))) return null;
    return [...this.rates.values()]
      .filter(
        (rate) =>
          rate.roomId === input.roomId &&
          rate.id !== input.excludeRatePeriodId &&
          rate.active &&
          rate.planCode === input.planCode &&
          rate.mealPlan === input.mealPlan &&
          rate.start < input.endExclusive &&
          input.start < rate.endExclusive,
      )
      .map(({ id, start, endExclusive }) => ({ id, start, endExclusive }));
  }
}

class MemorySystemRepository implements SystemRepository {
  databaseUp = true;

  async checkDatabase(): Promise<boolean> {
    return this.databaseUp;
  }
}

class MemoryNotificationRepository implements NotificationRepository {
  readonly preferences = new Map<string, NotificationPreferences>();
  readonly devices = new Map<string, PushDeviceRecord>();

  constructor(
    private readonly auth: MemoryAuthRepository,
    private readonly hotels: MemoryHotelRepository,
  ) {}

  async findPreferencesForUser(userId: string) {
    const user = this.auth.users.get(userId);
    if (!user) return null;
    return {
      user: { id: user.id, email: user.email, displayName: user.displayName, ...(user.uiLanguage ? { uiLanguage: user.uiLanguage } : {}) },
      preferences: this.preferences.get(userId) ?? null,
      devices: [...this.devices.values()].filter((device) => device.userId === userId && device.active),
    };
  }

  async upsertPreferencesForUser(
    userId: string,
    input: Pick<NotificationPreferences, "pushAllRequests" | "emailIncomingRequests" | "emailAddress">,
  ) {
    if (!this.auth.users.has(userId)) return null;
    const now = new Date();
    const current = this.preferences.get(userId);
    const preference: NotificationPreferences = {
      userId,
      ...input,
      createdAt: current?.createdAt ?? now,
      updatedAt: now,
    };
    this.preferences.set(userId, preference);
    return preference;
  }

  async registerPushDeviceForUser(
    userId: string,
    input: { expoPushToken: string; platform: string; deviceName: string | null },
  ) {
    if (!this.auth.users.has(userId)) return null;
    const now = new Date();
    const existing = [...this.devices.values()].find(({ expoPushToken }) => expoPushToken === input.expoPushToken);
    const device: PushDeviceRecord = {
      id: existing?.id ?? randomUUID(),
      userId,
      ...input,
      active: true,
      lastRegisteredAt: now,
      createdAt: existing?.createdAt ?? now,
      updatedAt: now,
    };
    this.devices.set(device.id, device);
    return device;
  }

  async deactivatePushDeviceForUser(userId: string, expoPushToken: string) {
    const device = [...this.devices.values()].find((item) => item.userId === userId && item.expoPushToken === expoPushToken);
    if (!device) return false;
    this.devices.set(device.id, { ...device, active: false, updatedAt: new Date() });
    return true;
  }

  async deactivatePushDeviceByToken(expoPushToken: string) {
    const device = [...this.devices.values()].find((item) => item.expoPushToken === expoPushToken);
    if (device) this.devices.set(device.id, { ...device, active: false, updatedAt: new Date() });
  }

  async listTargetsForHotel(hotelId: string) {
    const userIds = [...this.hotels.memberships.entries()]
      .filter(([, memberHotelId]) => memberHotelId === hotelId)
      .map(([userId]) => userId);
    return userIds.flatMap((userId) => {
      const user = this.auth.users.get(userId);
      if (!user) return [];
      return [{
        user: { id: user.id, email: user.email, displayName: user.displayName, ...(user.uiLanguage ? { uiLanguage: user.uiLanguage } : {}) },
        preferences: this.preferences.get(userId) ?? null,
        devices: [...this.devices.values()].filter((device) => device.userId === userId && device.active),
      }];
    });
  }
}

class MemoryChannelRepository implements ChannelRepository {
  readonly settings: Map<string, MessageSettings>;
  readonly connections: Map<string, ConnectionRecord>;
  private readonly mailLocks: Map<string, Promise<void>>;

  constructor(
    private readonly hotels: MemoryHotelRepository,
    shared?: MemoryChannelRepository,
    private readonly mailLockHotelId?: string,
  ) {
    this.settings = shared?.settings ?? new Map();
    this.connections = shared?.connections ?? new Map();
    this.mailLocks = shared?.mailLocks ?? new Map();
  }

  mailConnectionSignal(): AbortSignal | undefined { return undefined; }

  private assertMailScope(hotelId: string) {
    if (this.mailLockHotelId && this.mailLockHotelId !== hotelId) throw new Error("MAIL_LOCK_SCOPE_MISMATCH");
  }

  async withMailConnectionLock<T>(hotelId: string, work: (repository: ChannelRepository) => Promise<T>): Promise<T> {
    this.assertMailScope(hotelId);
    if (this.mailLockHotelId) return work(this);
    const previous = this.mailLocks.get(hotelId) ?? Promise.resolve();
    let release!: () => void;
    const held = new Promise<void>((resolve) => { release = resolve; });
    const tail = previous.then(() => held);
    this.mailLocks.set(hotelId, tail);
    await previous;
    try { return await work(new MemoryChannelRepository(this.hotels, this, hotelId)); }
    finally {
      release();
      if (this.mailLocks.get(hotelId) === tail) this.mailLocks.delete(hotelId);
    }
  }

  async listConnectionsForHotel(hotelId: string): Promise<ConnectionRecord[]> {
    this.assertMailScope(hotelId);
    return [...this.connections.values()].filter((connection) => connection.hotelId === hotelId);
  }

  async findMessageSettingsForUser(userId: string): Promise<MessageSettings | null> {
    const hotelId = this.hotels.memberships.get(userId);
    if (hotelId) this.assertMailScope(hotelId);
    return hotelId ? (this.settings.get(hotelId) ?? null) : null;
  }

  async upsertMessageSettingsForUser(
    userId: string,
    input: MessageSettingsUpdate,
  ): Promise<MessageSettings | null> {
    const hotelId = this.hotels.memberships.get(userId);
    if (hotelId) this.assertMailScope(hotelId);
    if (!hotelId) return null;
    const current = this.settings.get(hotelId);
    const now = new Date();
    const settings = {
      hotelId,
      ...input,
      createdAt: current?.createdAt ?? now,
      updatedAt: now,
    };
    this.settings.set(hotelId, settings);
    return settings;
  }

  async listConnectionsForUser(userId: string): Promise<ConnectionRecord[] | null> {
    const hotelId = this.hotels.memberships.get(userId);
    if (hotelId) this.assertMailScope(hotelId);
    if (!hotelId) return null;
    return this.listConnectionsForHotel(hotelId);
  }

  async findConnectionForUser(
    userId: string,
    kind: ConnectionKind,
  ): Promise<ConnectionRecord | null> {
    const hotelId = this.hotels.memberships.get(userId);
    if (hotelId) this.assertMailScope(hotelId);
    return hotelId ? (this.connections.get(`${hotelId}:${kind}`) ?? null) : null;
  }

  async configureWahaForUser(input: {
    userId: string;
    encryptedCredentials: string;
    metadata: Record<string, unknown>;
  }): Promise<ConnectionRecord | null> {
    const hotelId = this.hotels.memberships.get(input.userId);
    if (!hotelId) return null;
    return this.saveConnection(hotelId, "waha", {
      state: "disconnected",
      encryptedCredentials: input.encryptedCredentials,
      metadata: input.metadata,
      lastCheckedAt: null,
      lastErrorCode: null,
    });
  }

  async configureMailForUser(input: { userId: string; kind: "smtp"; encryptedCredentials: string; metadata: Record<string, unknown> }) {
    const hotelId = this.hotels.memberships.get(input.userId);
    if (!hotelId) return null;
    return this.activateMailConnectionForHotel({ ...input, hotelId, lastCheckedAt: new Date(), lastErrorCode: null });
  }

  async beginMailOAuthForUser(input: { userId: string; kind: "google" | "microsoft"; nonceHash: string; expiresAt: Date; metadata: Record<string, unknown> }) {
    const hotelId = this.hotels.memberships.get(input.userId); if (!hotelId) return null;
    this.assertMailScope(hotelId);
    if (!this.mailLockHotelId) return this.withMailConnectionLock(hotelId, (repository) => repository.beginMailOAuthForUser(input));
    const connection = this.saveConnection(hotelId, input.kind, { state: "connecting", encryptedCredentials: this.connections.get(`${hotelId}:${input.kind}`)?.encryptedCredentials ?? null, metadata: { ...input.metadata, oauthAttemptId: input.nonceHash, oauthNonceHash: input.nonceHash, oauthExpiresAt: input.expiresAt.toISOString() }, lastCheckedAt: null, lastErrorCode: null });
    return { hotelId, connection };
  }

  async consumeMailOAuthState(input: { hotelId: string; kind: "google" | "microsoft"; nonceHash: string; now: Date }) {
    this.assertMailScope(input.hotelId);
    if (!this.mailLockHotelId) return this.withMailConnectionLock(input.hotelId, (repository) => repository.consumeMailOAuthState(input));
    const current = this.connections.get(`${input.hotelId}:${input.kind}`); const expires = current?.metadata.oauthExpiresAt;
    if (!current || current.state !== "connecting" || current.metadata.oauthNonceHash !== input.nonceHash || typeof expires !== "string" || new Date(expires) <= input.now) return null;
    return this.saveConnection(input.hotelId, input.kind, { state: "connecting", encryptedCredentials: current.encryptedCredentials, metadata: { ...current.metadata, oauthNonceHash: null, oauthExpiresAt: null }, lastCheckedAt: input.now, lastErrorCode: "TOKEN_EXCHANGE_PENDING" });
  }

  async beginGoogleOAuthForUser(input: {
    userId: string;
    nonceHash: string;
    expiresAt: Date;
  }): Promise<{ hotelId: string; connection: ConnectionRecord } | null> {
    const hotelId = this.hotels.memberships.get(input.userId);
    if (!hotelId) return null;
    this.assertMailScope(hotelId);
    if (!this.mailLockHotelId) return this.withMailConnectionLock(hotelId, (repository) => repository.beginGoogleOAuthForUser(input));
    const connection = this.saveConnection(hotelId, "google", {
      state: "connecting",
      encryptedCredentials: this.connections.get(`${hotelId}:google`)?.encryptedCredentials ?? null,
      metadata: {
        oauthAttemptId: input.nonceHash,
        oauthNonceHash: input.nonceHash,
        oauthExpiresAt: input.expiresAt.toISOString(),
      },
      lastCheckedAt: null,
      lastErrorCode: null,
    });
    return { hotelId, connection };
  }

  async consumeGoogleOAuthState(input: {
    hotelId: string;
    nonceHash: string;
    now: Date;
  }): Promise<ConnectionRecord | null> {
    this.assertMailScope(input.hotelId);
    if (!this.mailLockHotelId) return this.withMailConnectionLock(input.hotelId, (repository) => repository.consumeGoogleOAuthState(input));
    const current = this.connections.get(`${input.hotelId}:google`);
    const expiresAt = current?.metadata.oauthExpiresAt;
    if (
      !current ||
      current.state !== "connecting" ||
      current.metadata.oauthNonceHash !== input.nonceHash ||
      typeof expiresAt !== "string" ||
      new Date(expiresAt) <= input.now
    ) {
      return null;
    }
    return this.saveConnection(input.hotelId, "google", {
      state: "connecting",
      encryptedCredentials: current.encryptedCredentials,
      metadata: {
        ...current.metadata,
        oauthNonceHash: undefined,
        oauthExpiresAt: undefined,
        authorizationReceivedAt: input.now.toISOString(),
      },
      lastCheckedAt: input.now,
      lastErrorCode: "TOKEN_EXCHANGE_PENDING",
    });
  }

  async activateMailConnectionForHotel(input: Parameters<ChannelRepository["activateMailConnectionForHotel"]>[0]) {
    this.assertMailScope(input.hotelId);
    if (!this.mailLockHotelId) return this.withMailConnectionLock(input.hotelId, (repository) => repository.activateMailConnectionForHotel(input));
    if (input.expectedOAuthAttemptId !== undefined) {
      const current = this.connections.get(`${input.hotelId}:${input.kind}`);
      if (current?.state !== "connecting" || current.metadata.oauthAttemptId !== input.expectedOAuthAttemptId) return null;
    }
    if (!this.hotels.hotels.has(input.hotelId)) return null;
    for (const current of this.connections.values()) {
      if (current.hotelId === input.hotelId && isMailConnection(current) && current.kind !== input.kind) {
        this.saveConnection(input.hotelId, current.kind, { ...current, state: "disconnected", encryptedCredentials: null, lastCheckedAt: input.lastCheckedAt, lastErrorCode: null });
      }
    }
    return this.saveConnection(input.hotelId, input.kind, { state: "connected", encryptedCredentials: input.encryptedCredentials, metadata: { ...input.metadata, mailGeneration: randomUUID(), oauthAttemptId: null }, lastCheckedAt: input.lastCheckedAt, lastErrorCode: null });
  }

  async updateConnectionForHotel(input: {
    hotelId: string;
    kind: ConnectionKind;
    state: ConnectionRecord["state"];
    encryptedCredentials?: string | null;
    expectedEncryptedCredentials?: string;
    expectedOAuthAttemptId?: string;
    metadata?: Record<string, unknown>;
    lastCheckedAt: Date;
    lastErrorCode: string | null;
  }): Promise<ConnectionRecord | null> {
    this.assertMailScope(input.hotelId);
    if (input.kind !== "waha" && !this.mailLockHotelId) return this.withMailConnectionLock(input.hotelId, (repository) => repository.updateConnectionForHotel(input));
    const current = this.connections.get(`${input.hotelId}:${input.kind}`);
    if (!current || (input.expectedEncryptedCredentials !== undefined &&
      (current.encryptedCredentials !== input.expectedEncryptedCredentials || current.state !== "connected"))) return null;
    if (input.expectedOAuthAttemptId !== undefined &&
      (current.state !== "connecting" || current.metadata.oauthAttemptId !== input.expectedOAuthAttemptId)) return null;
    return this.saveConnection(input.hotelId, input.kind, {
      state: input.state,
      encryptedCredentials: input.encryptedCredentials === undefined
        ? current.encryptedCredentials
        : input.encryptedCredentials,
      metadata: input.metadata ?? current.metadata,
      lastCheckedAt: input.lastCheckedAt,
      lastErrorCode: input.lastErrorCode,
    });
  }

  private saveConnection(
    hotelId: string,
    kind: ConnectionKind,
    input: Pick<
      ConnectionRecord,
      "state" | "encryptedCredentials" | "metadata" | "lastCheckedAt" | "lastErrorCode"
    >,
  ): ConnectionRecord {
    const key = `${hotelId}:${kind}`;
    const current = this.connections.get(key);
    const now = new Date();
    const connection = {
      id: current?.id ?? randomUUID(),
      hotelId,
      kind,
      ...input,
      createdAt: current?.createdAt ?? now,
      updatedAt: now,
    };
    this.connections.set(key, connection);
    return connection;
  }
}

class MemoryPlatformAdminRepository implements PlatformAdminRepository {
  constructor(
    private readonly hotels: MemoryHotelRepository,
    private readonly automation: MemoryAutomationRepository,
    private readonly channels: MemoryChannelRepository,
  ) {}

  async listWhatsAppSupportRecords(): Promise<WhatsAppSupportRecord[]> {
    return [...this.hotels.hotels.values()]
      .sort((left, right) => left.name.localeCompare(right.name))
      .map((hotel) => {
        const deliveries = [...this.automation.deliveries.values()]
          .filter((delivery) => delivery.hotelId === hotel.id && delivery.channel === "whatsapp")
          .sort((left, right) => right.updatedAt.getTime() - left.updatedAt.getTime());
        const success = deliveries.find(({ state }) => state === "provider_accepted" || state === "delivered");
        const failure = deliveries.find(({ state }) => state === "failed" || state === "unknown");
        return {
          hotel: { id: hotel.id, name: hotel.name, city: hotel.city, email: hotel.email, phone: hotel.phone },
          connection: this.channels.connections.get(`${hotel.id}:waha`) ?? null,
          lastSuccessfulMessageAt: success ? (success.processedAt ?? success.updatedAt) : null,
          lastFailedMessageAt: failure ? (failure.processedAt ?? failure.updatedAt) : null,
          lastDeliveryErrorCode: failure?.lastErrorCode ?? null,
        };
      });
  }

  async findWhatsAppSupportRecord(hotelId: string): Promise<WhatsAppSupportRecord | null> {
    return (await this.listWhatsAppSupportRecords()).find((record) => record.hotel.id === hotelId) ?? null;
  }

  async updateWhatsAppConnection(input: {
    hotelId: string;
    state: ConnectionRecord["state"];
    metadata: Record<string, unknown>;
    lastCheckedAt: Date;
    lastErrorCode: string | null;
  }): Promise<ConnectionRecord | null> {
    const current = this.channels.connections.get(`${input.hotelId}:waha`);
    if (!current) return null;
    const updated = {
      ...current,
      state: input.state,
      metadata: input.metadata,
      lastCheckedAt: input.lastCheckedAt,
      lastErrorCode: input.lastErrorCode,
      updatedAt: input.lastCheckedAt,
    };
    this.channels.connections.set(`${input.hotelId}:waha`, updated);
    return updated;
  }
}

class MemoryDeliveryWorkerRepository implements DeliveryWorkerRepository {
  constructor(
    private readonly hotels: MemoryHotelRepository,
    private readonly automation: MemoryAutomationRepository,
    private readonly channels: MemoryChannelRepository,
  ) {}

  async listRoomTitleCatalogue(hotelId: string) {
    return (await this.automation.listCatalogForHotel(hotelId)).rooms;
  }

  async claimNextDelivery(now: Date): Promise<ClaimedDelivery | null> {
    const deliveries = [...this.automation.deliveries.values()];
    const candidate = deliveries
      .flatMap((delivery) => {
        if (delivery.state !== "scheduled" || delivery.nextAttemptAt > now) return [];
        if (delivery.kind === INQUIRY_CONFIRMATION_KIND && delivery.channel === "email") {
          const proposals = deliveries.filter((record) => record.hotelId === delivery.hotelId
            && delivery.inquiryId !== null && record.inquiryId === delivery.inquiryId && record.kind === "offer"
            && (record.channel === "email" || record.channel === "whatsapp"));
          const suppressConfirmation = proposals.some(({ state }) => CONFIRMATION_SUPPRESSED_BY_PROPOSAL_STATES.includes(state));
          const pending = proposals.some(({ state }) => PENDING_PROPOSAL_DELIVERY_STATES.includes(state));
          return pending && !suppressConfirmation ? [] : [{ delivery, suppressConfirmation }];
        }
        if (delivery.channel !== "email" && delivery.channel !== "whatsapp") return [];
        if (delivery.kind === PAYMENT_LINK_KIND || isGuestReminder(delivery.kind) ||
          (delivery.channel === "email" && (delivery.kind === HOTEL_PAYMENT_NOTICE_KIND || delivery.kind === LEGACY_BANK_TRANSFER_CONFIRMATION_KIND))) {
          return [{ delivery, suppressConfirmation: false }];
        }
        if (delivery.kind !== "offer") return [];
        const manuallySent = deliveries.some((manual) => manual.hotelId === delivery.hotelId
          && manual.offerVersionId === delivery.offerVersionId && manual.channel === delivery.channel
          && manual.payload.source === "manual" && (manual.state === "provider_accepted" || manual.state === "delivered"));
        return manuallySent ? [] : [{ delivery, suppressConfirmation: false }];
      })
      .sort(
        (left, right) =>
          left.delivery.nextAttemptAt.getTime() - right.delivery.nextAttemptAt.getTime() ||
          left.delivery.createdAt.getTime() - right.delivery.createdAt.getTime(),
      )[0];
    if (!candidate) return null;
    const claimed = { ...candidate.delivery, state: "processing" as const, updatedAt: now };
    const inquiry = claimed.kind !== "offer" && claimed.inquiryId
      ? this.automation.inquiries.get(claimed.inquiryId)
      : undefined;
    this.automation.deliveries.set(claimed.id, claimed);
    const hotel = this.hotels.hotels.get(claimed.hotelId) ?? null;
    const connection = claimed.channel === "email"
      ? selectMailConnection([...this.channels.connections.values()].filter((record) => record.hotelId === claimed.hotelId)).connection
      : this.channels.connections.get(`${claimed.hotelId}:waha`) ?? null;
    const offer = claimed.offerVersionId ? this.automation.offerForDelivery(claimed.offerVersionId) ?? null : null;
    const payment = claimed.kind === PAYMENT_LINK_KIND || claimed.kind === PAYMENT_REMINDER_KIND
      ? [...this.automation.payments.values()].find(({ inquiryId }) => inquiryId === claimed.inquiryId) ?? null : null;
    return {
      delivery: claimed,
      migrationTesting: this.hotels.migrationTesting.get(claimed.hotelId) ?? null,
      suppressConfirmation: candidate.suppressConfirmation,
      suppressReminder: isGuestReminder(claimed.kind) && reminderSuppressed(claimed,
        expirationSettingsFromStorage(this.hotels.offerSettings.get(claimed.hotelId)), inquiry ?? null, offer, payment, now),
      payment,
      inquiry: inquiry?.hotelId === claimed.hotelId ? inquiry : null,
      offer,
      hotel,
      settings: this.channels.settings.get(claimed.hotelId) ?? null,
      connection,
    };
  }

  async settleClaimedDelivery(input: Parameters<DeliveryWorkerRepository["settleClaimedDelivery"]>[0]): Promise<boolean> {
    const current = this.automation.deliveries.get(input.deliveryId);
    if (!current || current.state !== "processing") return false;
    const revoked = current.kind === "offer" && current.offerVersionId && this.automation.offers.get(current.offerVersionId)?.state === "revoked";
    const sentMessage = input.state === "provider_accepted" && input.sentMessage
      ? { ...input.sentMessage, sentAt: (input.processedAt ?? input.now).toISOString() } : null;
    const settled = {
      ...current,
      state: input.state === "scheduled" && revoked ? "cancelled" : input.state,
      attemptCount: input.attemptCount,
      nextAttemptAt: input.nextAttemptAt,
      providerMessageId: input.providerMessageId,
      lastErrorCode: input.lastErrorCode,
      lastErrorMessage: input.lastErrorMessage,
      processedAt: input.processedAt,
      payload: sentMessage ? { ...current.payload, sentMessages: [...sentMessagesForDelivery(current), sentMessage] } : current.payload,
      updatedAt: input.now,
    } satisfies DeliveryRecord;
    this.automation.deliveries.set(input.deliveryId, settled);
    if (input.state === "provider_accepted") this.automation.queueGuestReminder(settled, input.now);
    if (current.kind === PAYMENT_LINK_KIND && current.inquiryId && input.state === "provider_accepted") {
      const inquiry = this.automation.inquiries.get(current.inquiryId);
      const unsettled = [...this.automation.deliveries.values()].some((record) => record.inquiryId === current.inquiryId
        && record.kind === PAYMENT_LINK_KIND && record.state !== "provider_accepted" && record.state !== "delivered");
      if (inquiry && !inquiry.closedAt && !unsettled) this.automation.inquiries.set(inquiry.id, { ...inquiry, closedAt: input.now, updatedAt: input.now });
    }
    return true;
  }
}

export type MemoryRepositories = Repositories & {
  auth: MemoryAuthRepository;
  hotels: MemoryHotelRepository;
  inventory: MemoryInventoryRepository;
  automation: MemoryAutomationRepository;
  channels: MemoryChannelRepository;
  platformAdmin: MemoryPlatformAdminRepository;
  deliveryWorker: MemoryDeliveryWorkerRepository;
  notifications: MemoryNotificationRepository;
  system: MemorySystemRepository;
};

export function createMemoryRepositories(): MemoryRepositories {
  const auth = new MemoryAuthRepository();
  const hotels = new MemoryHotelRepository();
  const inventory = new MemoryInventoryRepository(hotels);
  const automation = new MemoryAutomationRepository(hotels, inventory, auth);
  const channels = new MemoryChannelRepository(hotels);
  return {
    auth,
    hotels,
    inventory,
    roomAvailability: memoryRoomAvailability(inventory.rooms, automation, inventory.rates),
    reservationSchedule: memoryReservationSchedule(inventory.rooms, automation),
    automation,
    channels,
    platformAdmin: new MemoryPlatformAdminRepository(hotels, automation, channels),
    deliveryWorker: new MemoryDeliveryWorkerRepository(hotels, automation, channels),
    notifications: new MemoryNotificationRepository(auth, hotels),
    system: new MemorySystemRepository(),
  };
}
