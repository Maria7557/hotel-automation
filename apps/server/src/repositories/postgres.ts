import { randomUUID } from "node:crypto";
import { roomStayAvailable } from "@hotel/domain";
import { PostgresRoomAvailabilityRepository, activeRooms, readRoomAvailability } from "./room-availability.js";
import { PostgresReservationScheduleRepository } from "./reservation-schedule.js";
import { MailConnectionLostError, MailConnectionBusyError, mailKinds, selectMailConnection } from "./mail-selection.js";
import { and, asc, desc, eq, getTableColumns, gt, gte, inArray, isNotNull, isNull, lt, lte, ne, or, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import type { BookingOfferSelection, BulkRequestDeletion, BulkRequestDeletionResult, DashboardQuery, RequestDeletionFilters, MealPlan, OfferSettings, RoomNameTranslationUpdate } from "@hotel/contracts";
import { AUTOMATIC_SENDING_TIMEOUT_MS, dashboardActionStatuses, proposalExpiresAt, receivedEnquiryDetailsSchema, requestStatusLabels } from "@hotel/contracts";
import { translate } from "@hotel/i18n";
import { defaultMigrationTestingSettings, type MigrationTestingSettings } from "@hotel/contracts";

import { createMailDatabase, type Database } from "../db/client.js";
import {
  authSessions,
  connections,
  deliveries,
  depositPayments,
  hotelMessageSettings,
  hotelOfferSettings,
  hotelMembers,
  hotels,
  inquiries,
  notificationPreferences,
  offerVersions,
  passwordResetTokens,
  pushDevices,
  ratePeriods,
  rooms,
  users,
} from "../db/schema.js";
import { LEGACY_BANK_TRANSFER_CONFIRMATION_KIND, CONFIRMATION_SUPPRESSED_BY_PROPOSAL_STATES, HOTEL_PAYMENT_NOTICE_KIND, INQUIRY_CONFIRMATION_KIND, OFFER_REMINDER_KIND, PAYMENT_LINK_KIND, PAYMENT_REMINDER_KIND, PENDING_PROPOSAL_DELIVERY_STATES } from "./types.js";
import type {
  AutomationRepository,
  AuthRepository,
  ChannelRepository,
  ClaimedDelivery,
  ConnectionKind,
  ConnectionRecord,
  DeliveryWorkerRepository,
  DashboardFacts,
  DashboardPageFacts,
  DeliveryRecord,
  QueuePaymentLink,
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
  OfferPageRecord,
  MessageSettings,
  MessageSettingsUpdate,
  ManualOfferSentCreate,
  NotificationPreferences,
  NotificationRepository,
  OfferRecord,
  ReservationOffersCreate,
  ReservationOfferChange,
  PlatformAdminRepository,
  RatePeriodCreate,
  RatePeriodProfile,
  RatePeriodUpdate,
  Repositories,
  RoomCopy,
  RoomCreate,
  RoomProfile,
  RoomRateGroupImport,
  RoomUpdate,
  PushDeviceRecord,
  SystemRepository,
  SocialProvider,
  StoredOfferSettings,
  UserRecord,
  WhatsAppSupportRecord,
} from "./types.js";
import { AppError, errors } from "../lib/errors.js";
import { proposalUrlCiphertext } from "../lib/offer-proposal-url.js";
import { nexiPaymentNotice, paymentDelivery, paymentLinkDeliveries, paymentLinkExpired, paymentLinkRecipients } from "../lib/payment-delivery.js";
import { checksStayAvailability, acceptedCancellationPolicy, acceptedDeposit, acceptedStay, staffBookingStay } from "../lib/accepted-stay.js";
import { offerIsActive, primaryProposal, proposalHeads, validateOfferWrite } from "../lib/reservation-proposals.js";
import { expirationSettingsFromStorage, offerSettingsFromStorage } from "../lib/expiration-settings.js";
import { paymentAvailabilityFromStorage } from "../lib/payment-availability.js";
import { guestReminderDelivery, isGuestReminder, paymentAwaitingGuest, reminderSuppressed } from "../lib/guest-reminder.js";
import { sentMessagesForDelivery } from "../lib/offer-message-history.js";
import { assertInquiryDeletable, canArchiveRequest, requestDeletionPlan, selectedRequestDeletionPlan, type InquiryDeletionBlock } from "../lib/request-deletion.js";

function dashboardRequestStatus(db: Pick<Database, "selectDistinctOn">, hotelId: string) {
  const latest = db.selectDistinctOn([offerVersions.inquiryId]).from(offerVersions)
    .where(eq(offerVersions.hotelId, hotelId))
    .orderBy(asc(offerVersions.inquiryId), desc(or(isNotNull(offerVersions.acceptedAt), isNotNull(offerVersions.selectedOptionIndex))!),
      desc(and(eq(offerVersions.state, "active"), isNull(offerVersions.revokedAt), sql`${offerVersions.expiresAt} > now()`)!), desc(offerVersions.version))
    .as("latest_offer");
  const deliveryVersion = alias(offerVersions, "delivery_version");
  const processingDeadline = sql<Date>`coalesce(${deliveryVersion.createdAt}, ${latest.createdAt}, ${inquiries.createdAt}) + ${AUTOMATIC_SENDING_TIMEOUT_MS} * interval '1 millisecond'`;
  // This follows requestSummaries' precedence, including an accepted but expired offer.
  const status = sql<string>`case
    when ${inquiries.bookingCancelledAt} is not null then 'cancelled'
    when ${inquiries.bookingFinalisedAt} is not null then 'booked'
    when ${inquiries.closedAt} is not null or exists (select 1 from ${deliveries}
      where ${deliveries.inquiryId} = ${inquiries.id} and ${deliveries.kind} = ${PAYMENT_LINK_KIND}
      and (${deliveries.state} in ('provider_accepted', 'delivered')
        or ${deliveries.payload} #>> '{sentMessages,0,sentAt}' is not null)) then 'completed'
    when ${latest.acceptedAt} is not null then 'payment'
    when ${inquiries.attentionReason} is not null then 'attention'
    when ${latest.state} in ('expired', 'revoked') or ${latest.expiresAt} <= now() then 'attention'
    when exists (select 1 from ${deliveries} where ${deliveries.inquiryId} = ${inquiries.id}
      and ${deliveries.offerVersionId} = coalesce(${latest.deliveryVersionId}, ${latest.id})
      and ${deliveries.kind} = 'offer' and ${deliveries.state} in ('provider_accepted', 'delivered')) then 'waiting'
    when ${processingDeadline} <= now() then 'attention'
    else 'new' end`;
  return { latest, deliveryVersion, processingDeadline, status };
}

function inquiryDeletionBlock() {
  // Qualify the outer ID even when this expression is selected from inquiries alone.
  const inquiryId = sql`${inquiries}.${sql.identifier(inquiries.id.name)}`;
  return sql<InquiryDeletionBlock>`case
    when ${inquiries.closedAt} is not null or ${inquiries.bookingFinalisedAt} is not null or ${inquiries.bookingCancelledAt} is not null
      or exists (select 1 from ${offerVersions} where ${offerVersions.inquiryId} = ${inquiryId}
        and (${offerVersions.state} = 'accepted' or ${offerVersions.acceptedAt} is not null or ${offerVersions.selectedOptionIndex} is not null))
      then 'accepted'
    when exists (select 1 from ${depositPayments} where ${depositPayments.inquiryId} = ${inquiryId}) then 'payment'
    when exists (select 1 from ${deliveries} where ${deliveries.inquiryId} = ${inquiryId} and ${deliveries.state} = 'processing') then 'sending'
    else null end`;
}

function inquiryDeletionCandidate() {
  const inquiryId = sql`${inquiries}.${sql.identifier(inquiries.id.name)}`;
  const inquiryHotelId = sql`${inquiries}.${sql.identifier(inquiries.hotelId.name)}`;
  const currentOfferId = sql`${inquiries}.${sql.identifier(inquiries.currentOfferId.name)}`;
  const offer = (name: string) => sql`${sql.identifier("current_request_offer")}.${sql.identifier(name)}`;
  const room = (name: string) => sql`${sql.identifier("current_request_room")}.${sql.identifier(name)}`;
  return {
    id: inquiries.id,
    block: inquiryDeletionBlock(),
    roomRemoved: sql<boolean>`exists (
      select 1 from ${offerVersions} as ${sql.identifier("current_request_offer")}
      join ${rooms} as ${sql.identifier("current_request_room")} on ${room(rooms.hotelId.name)} = ${inquiryHotelId}
        and ${room(rooms.id.name)}::text = ${offer(offerVersions.snapshot.name)}->'options'->coalesce(${offer(offerVersions.selectedOptionIndex.name)}, 0)->>'roomId'
      where ${offer(offerVersions.id.name)} = ${currentOfferId} and ${offer(offerVersions.inquiryId.name)} = ${inquiryId}
        and ${offer(offerVersions.hotelId.name)} = ${inquiryHotelId} and ${room(rooms.deletedAt.name)} is not null
    )`,
  };
}

function inquiryIdsMatch(ids: string[]) {
  return sql`${inquiries.id} = any(${`{${ids.join(",")}}`}::uuid[])`;
}

async function lockInquiryDeliveries(db: Pick<Database, "select">, ids: string[]) {
  // The worker locks delivery rows before claiming messages.
  await db.select({ id: deliveries.id }).from(deliveries)
    .where(sql`${deliveries.inquiryId} = any(${`{${ids.join(",")}}`}::uuid[])`)
    .orderBy(deliveries.id).for("update");
}

function filteredInquiryDeletionRows(db: Pick<Database, "select" | "selectDistinctOn">, hotel: { id: string; timezone: string }, filters: RequestDeletionFilters) {
  const { latest, deliveryVersion, status } = dashboardRequestStatus(db, hotel.id);
  const localDate = sql`(${inquiries.createdAt} at time zone ${hotel.timezone})::date`;
  return db.select(inquiryDeletionCandidate()).from(inquiries)
    .leftJoin(latest, eq(latest.inquiryId, inquiries.id))
    .leftJoin(deliveryVersion, eq(deliveryVersion.id, latest.deliveryVersionId))
    .where(and(eq(inquiries.hotelId, hotel.id), isNull(inquiries.requestsArchivedAt),
      filters.statuses.length ? inArray(status, filters.statuses) : undefined,
      filters.receivedFrom ? sql`${localDate} >= ${filters.receivedFrom}::date` : undefined,
      filters.receivedTo ? sql`${localDate} <= ${filters.receivedTo}::date` : undefined));
}

async function inquiryDeletionHotel(db: Pick<Database, "select">, userId: string) {
  const [hotel] = await db.select({ id: hotels.id, timezone: hotels.timezone }).from(hotelMembers)
    .innerJoin(hotels, eq(hotels.id, hotelMembers.hotelId))
    .where(and(eq(hotelMembers.userId, userId), isNull(hotels.deletedAt))).limit(1);
  if (!hotel) throw errors.hotelNotFound();
  return hotel;
}

function requireRow<T>(rows: T[], operation: string): T {
  const row = rows[0];
  if (!row) throw new Error(`Database did not return a row for ${operation}.`);
  return row;
}

function mapUser(row: typeof users.$inferSelect): UserRecord {
  return {
    id: row.id,
    email: row.email,
    displayName: row.displayName,
    passwordHash: row.passwordHash,
    ...(row.uiLanguage ? { uiLanguage: row.uiLanguage } : {}),
    googleSubject: row.googleSubject,
    appleSubject: row.appleSubject,
  };
}

function mapHotel(row: typeof hotels.$inferSelect): HotelProfile {
  return {
    id: row.id,
    publicKey: row.publicKey,
    allowedOrigins: row.allowedOrigins,
    widgetCss: row.widgetCss,
    allowedCheckInDays: row.allowedCheckInDays,
    name: row.name,
    city: row.city,
    address: row.address,
    locationDescription: row.locationDescription,
    locationLink: row.locationLink,
    countryCode: row.countryCode,
    locale: row.locale,
    description: row.description,
    currency: row.currency,
    timezone: row.timezone,
    email: row.email,
    phone: row.phone,
    website: row.website,
    logoUrl: row.logoUrl,
    photoUrls: row.photoUrls,
    servicePhotoUrls: row.servicePhotoUrls,
    termsText: row.termsText,
    bookingMethod: row.bookingMethod,
    bankTransfer: row.bankTransfer,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

function mapInquiry(row: typeof inquiries.$inferSelect): InquiryRecord {
  const occupancy = row.occupancies[0] ?? { adults: 1, childrenAges: [] };
  return {
    id: row.id,
    reservationNumber: row.reservationNumber.toString(),
    hotelId: row.hotelId,
    idempotencyKey: row.idempotencyKey,
    guestName: row.guestName,
    guestEmail: row.guestEmail,
    guestPhone: row.guestPhone,
    locale: row.locale,
    checkIn: row.checkIn,
    checkOut: row.checkOut,
    occupancy: { adults: occupancy.adults, childAges: occupancy.childrenAges },
    mealPlan: (row.mealPlan ?? row.websiteMealPlan) as MealPlan | null,
    source: row.source,
    note: row.note,
    attentionReason: row.attentionReason as InquiryRecord["attentionReason"],
    currentOfferId: row.currentOfferId,
    requestsArchivedAt: row.requestsArchivedAt,
    closedAt: row.closedAt,
    bookingFinalisedAt: row.bookingFinalisedAt,
    bookingConfirmationNote: row.bookingConfirmationNote,
    bookingCancelledAt: row.bookingCancelledAt,
    bookingCancellationNote: row.bookingCancellationNote,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

function mapOffer(row: typeof offerVersions.$inferSelect): OfferRecord {
  return { ...row };
}

function mapDepositPaymentContext(row: {
  payment: typeof depositPayments.$inferSelect;
  inquiry: typeof inquiries.$inferSelect;
  hotel: typeof hotels.$inferSelect;
  snapshot: OfferRecord["snapshot"];
  selectedOptionIndex: number | null;
}) {
  return {
    payment: row.payment, inquiry: mapInquiry(row.inquiry), hotel: mapHotel(row.hotel),
    cancellationPolicy: acceptedCancellationPolicy(row.snapshot, row.selectedOptionIndex),
  };
}

const currentProposalOffer = alias(offerVersions, "current_proposal_offer");
const sameProposal = and(
  eq(currentProposalOffer.inquiryId, offerVersions.inquiryId),
  sql`coalesce(${currentProposalOffer.proposalId}, ${currentProposalOffer.id}) = coalesce(${offerVersions.proposalId}, ${offerVersions.id})`,
);

async function offerForDelivery(db: Pick<Database, "select">, offerId: string) {
  const [row] = await db.select({ original: offerVersions, current: currentProposalOffer })
    .from(offerVersions).innerJoin(currentProposalOffer, sameProposal)
    .where(eq(offerVersions.id, offerId)).orderBy(desc(currentProposalOffer.version)).limit(1);
  return row && (row.current.deliveryVersionId === offerId ? row.current : row.original);
}

function mapDelivery(row: typeof deliveries.$inferSelect): DeliveryRecord {
  return { ...row };
}

function mapMessageSettings(row: typeof hotelMessageSettings.$inferSelect): MessageSettings {
  return { ...row };
}

function mapConnection(row: typeof connections.$inferSelect): ConnectionRecord {
  return { ...row };
}

function mapNotificationPreferences(row: typeof notificationPreferences.$inferSelect): NotificationPreferences {
  return { ...row };
}

function mapPushDevice(row: typeof pushDevices.$inferSelect): PushDeviceRecord {
  return { ...row };
}

function mapRoom(row: typeof rooms.$inferSelect): RoomProfile {
  return {
    id: row.id,
    hotelId: row.hotelId,
    name: row.name,
    description: row.description,
    internalDescriptionNote: row.internalDescriptionNote,
    roomCount: row.roomCount,
    category: row.category,
    bookingPreference: row.bookingPreference,
    bookingPreferenceNote: row.bookingPreferenceNote,
    roomNumbers: row.roomNumbers,
    nameTranslations: row.nameTranslations,
    rateDiscounts: row.rateDiscounts,
    maxAdults: row.maxAdults,
    maxChildren: row.maxChildren,
    maxChildAge: row.maxChildAge,
    maxGuests: row.maxGuests,
    beds: row.beds as RoomProfile["beds"],
    amenities: row.amenities,
    photoUrls: row.photoUrls,
    active: row.active,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

function mapRatePeriod(row: typeof ratePeriods.$inferSelect, hotelId: string): RatePeriodProfile {
  return {
    id: row.id,
    hotelId,
    roomId: row.roomId,
    planCode: row.planKey,
    planName: row.planName,
    mealPlan: row.mealPlan as RatePeriodProfile["mealPlan"],
    start: row.startDate,
    endExclusive: row.endDateExclusive,
    nightlyBaseCents: row.nightlyPriceCents,
    ...(row.weeklyPrices ? { weeklyPrices: row.weeklyPrices } : {}),
    ...(row.packagePricing ? { packagePricing: row.packagePricing } : {}),
    currency: row.currency,
    includedAdults: row.includedAdults,
    includedChildren: row.includedChildren,
    extraAdultCents: row.extraAdultCents,
    extraChildCents: row.extraChildCents,
    boardAdultCents: row.boardAdultCents,
    boardChildCents: row.boardChildCents,
    maxChildAge: row.childMaxAge,
    minNights: row.minimumNights,
    active: row.active,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

class PostgresAuthRepository implements AuthRepository {
  constructor(private readonly db: Database) {}

  async findUserByEmail(email: string): Promise<UserRecord | null> {
    const [row] = await this.db.select().from(users).where(eq(users.email, email)).limit(1);
    return row ? mapUser(row) : null;
  }

  async createUser(input: { email: string; displayName: string | null; passwordHash: string }): Promise<UserRecord> {
    const rows = await this.db.insert(users).values(input).returning();
    const row = requireRow(rows, "create user");
    return mapUser(row);
  }

  async findOrCreateSocialUser(input: {
    provider: SocialProvider;
    subject: string;
    email: string;
    displayName: string | null;
    allowEmailLink: boolean;
  }): Promise<UserRecord> {
    return this.db.transaction(async (transaction) => {
      const subjectColumn = input.provider === "google" ? users.googleSubject : users.appleSubject;
      const [bySubject] = await transaction.select().from(users).where(eq(subjectColumn, input.subject)).limit(1);
      if (bySubject) return mapUser(bySubject);

      const [byEmail] = await transaction.select().from(users).where(eq(users.email, input.email)).limit(1);
      if (byEmail) {
        if (!input.allowEmailLink) {
          const error = new Error("The provider is not authoritative for automatic email linking.");
          error.name = "SocialIdentityConflictError";
          throw error;
        }
        const linkedSubject = input.provider === "google" ? byEmail.googleSubject : byEmail.appleSubject;
        if (linkedSubject && linkedSubject !== input.subject) {
          const error = new Error("This provider is already linked to another identity for the account.");
          error.name = "SocialIdentityConflictError";
          throw error;
        }

        const rows = await transaction
          .update(users)
          .set({
            ...(input.provider === "google"
              ? { googleSubject: input.subject }
              : { appleSubject: input.subject }),
            ...(byEmail.displayName ? {} : { displayName: input.displayName }),
            updatedAt: new Date(),
          })
          .where(and(eq(users.id, byEmail.id), isNull(subjectColumn)))
          .returning();
        const linked = rows[0];
        if (linked) return mapUser(linked);

        const [current] = await transaction.select().from(users).where(eq(users.id, byEmail.id)).limit(1);
        if (current && (input.provider === "google" ? current.googleSubject : current.appleSubject) === input.subject) {
          return mapUser(current);
        }
        const error = new Error("Social identity link changed concurrently.");
        error.name = "SocialIdentityConflictError";
        throw error;
      }

      const rows = await transaction
        .insert(users)
        .values({
          email: input.email,
          displayName: input.displayName,
          passwordHash: null,
          ...(input.provider === "google"
            ? { googleSubject: input.subject }
            : { appleSubject: input.subject }),
        })
        .returning();
      return mapUser(requireRow(rows, "create social user"));
    });
  }

  async updateUserLanguage(userId: string, uiLanguage: "en" | "it"): Promise<void> {
    await this.db.update(users).set({ uiLanguage }).where(eq(users.id, userId));
  }

  async createSession(input: { userId: string; tokenHash: string; expiresAt: Date; expectedPasswordHash?: string }): Promise<boolean> {
    return this.db.transaction(async (transaction) => {
      const [user] = await transaction.select({ passwordHash: users.passwordHash }).from(users)
        .where(eq(users.id, input.userId)).for("update");
      // A login that verified the old password before a reset must not recreate a revoked session.
      if (!user || (input.expectedPasswordHash !== undefined && user.passwordHash !== input.expectedPasswordHash)) return false;
      await transaction.insert(authSessions).values({ userId: input.userId, tokenHash: input.tokenHash, expiresAt: input.expiresAt });
      return true;
    });
  }

  async findUserBySessionHash(tokenHash: string, now: Date) {
    const [row] = await this.db
      .select({ id: users.id, email: users.email, displayName: users.displayName, uiLanguage: users.uiLanguage })
      .from(authSessions)
      .innerJoin(users, eq(users.id, authSessions.userId))
      .where(and(eq(authSessions.tokenHash, tokenHash), gt(authSessions.expiresAt, now)))
      .limit(1);

    return row ?? null;
  }

  async refreshSessionExpiry(input: {
    tokenHash: string;
    now: Date;
    renewBefore: Date;
    expiresAt: Date;
  }): Promise<void> {
    await this.db
      .update(authSessions)
      .set({ expiresAt: input.expiresAt })
      .where(and(
        eq(authSessions.tokenHash, input.tokenHash),
        gt(authSessions.expiresAt, input.now),
        lt(authSessions.expiresAt, input.renewBefore),
      ));
  }

  async deleteSession(tokenHash: string): Promise<void> {
    await this.db.delete(authSessions).where(eq(authSessions.tokenHash, tokenHash));
  }

  async issuePasswordReset(input: {
    userId: string; tokenHash: string; expiresAt: Date; requestedAt: Date; resendBefore: Date;
  }): Promise<boolean> {
    return this.db.transaction(async (transaction) => {
      // Serialize requests and consumption for the same account across API instances.
      const [user] = await transaction.select().from(users).where(eq(users.id, input.userId)).for("update");
      if (!user?.passwordHash) return false;
      const [existing] = await transaction.select().from(passwordResetTokens)
        .where(eq(passwordResetTokens.userId, input.userId));
      if (existing && existing.requestedAt > input.resendBefore) return false;
      const values = {
        userId: input.userId, tokenHash: input.tokenHash, expiresAt: input.expiresAt,
        requestedAt: input.requestedAt, consumedAt: null,
      };
      await transaction.insert(passwordResetTokens).values(values)
        .onConflictDoUpdate({ target: passwordResetTokens.userId, set: values });
      return true;
    });
  }

  async consumePasswordReset(input: { tokenHash: string; passwordHash: string; now: Date }) {
    return this.db.transaction(async (transaction) => {
      const [token] = await transaction.select().from(passwordResetTokens)
        .where(eq(passwordResetTokens.tokenHash, input.tokenHash));
      if (!token) return null;
      await transaction.select({ id: users.id }).from(users).where(eq(users.id, token.userId)).for("update");
      const [consumed] = await transaction.update(passwordResetTokens).set({ consumedAt: input.now })
        .where(and(
          eq(passwordResetTokens.userId, token.userId), eq(passwordResetTokens.tokenHash, input.tokenHash),
          gt(passwordResetTokens.expiresAt, input.now), isNull(passwordResetTokens.consumedAt),
        )).returning();
      if (!consumed) return null;
      const [user] = await transaction.update(users)
        .set({ passwordHash: input.passwordHash, updatedAt: input.now }).where(eq(users.id, consumed.userId)).returning();
      await transaction.delete(authSessions).where(eq(authSessions.userId, consumed.userId));
      return user ? { id: user.id, email: user.email, displayName: user.displayName, uiLanguage: user.uiLanguage } : null;
    });
  }

  async resetPasswordAsAdmin(input: Parameters<AuthRepository["resetPasswordAsAdmin"]>[0]): Promise<boolean> {
    return this.db.transaction(async (transaction) => {
      const accounts = await transaction.select({ id: users.id, passwordHash: users.passwordHash })
        .from(users).where(inArray(users.id, [input.adminUserId, input.targetUserId]))
        .orderBy(users.id).for("update");
      const admin = accounts.find(({ id }) => id === input.adminUserId);
      if (accounts.length !== 2 || admin?.passwordHash !== input.expectedAdminPasswordHash) return false;
      await transaction.update(users).set({ passwordHash: input.passwordHash, updatedAt: input.now })
        .where(eq(users.id, input.targetUserId));
      await transaction.update(passwordResetTokens).set({ consumedAt: input.now })
        .where(and(eq(passwordResetTokens.userId, input.targetUserId), isNull(passwordResetTokens.consumedAt)));
      await transaction.delete(authSessions).where(eq(authSessions.userId, input.targetUserId));
      return true;
    });
  }
}

function saveHotelOfferSettings(db: Pick<Database, "insert">, hotelId: string, settings: StoredOfferSettings) {
  const merged = sql`${hotelOfferSettings.settings} || excluded.settings`;
  const automaticRules = settings.automaticRules ? sql`jsonb_set(
    ${merged},
    '{automaticRules,roomCapacity}',
    coalesce(${hotelOfferSettings.settings} #> '{automaticRules,roomCapacity}', '{}'::jsonb)
      || (excluded.settings #> '{automaticRules,roomCapacity}')
  )` : merged;
  const updatedSettings = settings.alternativeStayMessages ? sql`jsonb_set(
    ${automaticRules}, '{alternativeStayMessages}',
    coalesce(${hotelOfferSettings.settings}->'alternativeStayMessages', '{}'::jsonb) ||
      (excluded.settings->'alternativeStayMessages')
  )` : automaticRules;
  return db.insert(hotelOfferSettings).values({ hotelId, settings })
    .onConflictDoUpdate({
      target: hotelOfferSettings.hotelId,
      set: { settings: updatedSettings, updatedAt: new Date() },
    }).returning();
}

async function hotelExpirations(db: Pick<Database, "select">, hotelId: string) {
  const [row] = await db.select({ settings: hotelOfferSettings.settings }).from(hotelOfferSettings)
    .where(eq(hotelOfferSettings.hotelId, hotelId));
  return expirationSettingsFromStorage(row?.settings);
}

function paymentLinkOpenAt(now: Date) {
  return or(isNull(depositPayments.expiresAt), gt(depositPayments.expiresAt, now));
}

async function storedOfferUrl(db: Pick<Database, "select">, offer: Pick<OfferRecord, "id" | "proposalUrlCiphertext" | "deliveryVersionId">) {
  if (offer.proposalUrlCiphertext) return offer.proposalUrlCiphertext;
  const sources = await db.select({
    offerVersionId: deliveries.offerVersionId, kind: deliveries.kind, payload: deliveries.payload,
  }).from(deliveries).where(and(eq(deliveries.kind, "offer"),
    inArray(deliveries.offerVersionId, [...new Set([offer.id, offer.deliveryVersionId ?? offer.id])])));
  return proposalUrlCiphertext(offer, sources);
}

async function queueGuestReminder(db: Pick<Database, "select" | "insert">, source: DeliveryRecord, now: Date) {
  if (source.kind !== "offer" && source.kind !== PAYMENT_LINK_KIND) return;
  const settings = await hotelExpirations(db, source.hotelId);
  if (source.kind === "offer" ? settings.offerReminderHours === null : settings.paymentReminderHours === null) return;
  const [offer, payment] = await Promise.all([
    source.kind === "offer" && source.offerVersionId ? offerForDelivery(db, source.offerVersionId) : undefined,
    source.kind === PAYMENT_LINK_KIND && source.inquiryId
      ? db.select().from(depositPayments).where(eq(depositPayments.inquiryId, source.inquiryId)).then(([row]) => row)
      : undefined,
  ]);
  if (source.kind === "offer" && (!offer || !offerIsActive(offer, now))) return;
  if (source.kind === PAYMENT_LINK_KIND && (!payment || !paymentAwaitingGuest(payment, now))) return;
  let urlCiphertext = source.kind === PAYMENT_LINK_KIND ? source.payload.urlCiphertext : offer?.proposalUrlCiphertext ?? source.payload.proposalUrlCiphertext;
  if (offer && typeof urlCiphertext !== "string") {
    const sources = await db.select().from(deliveries).where(and(eq(deliveries.offerVersionId, source.offerVersionId!), eq(deliveries.kind, "offer")));
    urlCiphertext = proposalUrlCiphertext(offer, sources);
  }
  const reminder = guestReminderDelivery(source, settings, now, { ...(offer ? { offer } : {}), ...(payment ? { payment } : {}), urlCiphertext });
  if (reminder) await db.insert(deliveries).values(reminder).onConflictDoNothing({
    target: [deliveries.hotelId, deliveries.idempotencyKey],
  });
}

class PostgresHotelRepository implements HotelRepository {
  constructor(private readonly db: Database) {}

  async findMigrationTestingForUser(userId: string) {
    const [row] = await this.db.select({ settings: hotels.migrationTesting }).from(hotelMembers)
      .innerJoin(hotels, eq(hotelMembers.hotelId, hotels.id))
      .where(and(eq(hotelMembers.userId, userId), isNull(hotels.deletedAt))).limit(1);
    return row ? row.settings ?? defaultMigrationTestingSettings : null;
  }

  async updateMigrationTestingForUser(userId: string, settings: MigrationTestingSettings) {
    const memberships = this.db.select({ id: hotelMembers.hotelId }).from(hotelMembers).where(eq(hotelMembers.userId, userId));
    const [row] = await this.db.update(hotels).set({ migrationTesting: settings, updatedAt: new Date() })
      .where(and(inArray(hotels.id, memberships), isNull(hotels.deletedAt)))
      .returning({ settings: hotels.migrationTesting });
    return row?.settings ?? null;
  }

  async findPayPalConnection(hotelId: string) {
    const [row] = await this.db.select({ value: hotels.paypalConnectionCiphertext }).from(hotels)
      .where(and(eq(hotels.id, hotelId), isNull(hotels.deletedAt))).limit(1);
    return row?.value ?? null;
  }

  async savePayPalConnection(hotelId: string, previous: string | null, ciphertext: string) {
    const [row] = await this.db.update(hotels).set({ paypalConnectionCiphertext: ciphertext, updatedAt: new Date() })
      .where(and(eq(hotels.id, hotelId), isNull(hotels.deletedAt),
        previous === null ? isNull(hotels.paypalConnectionCiphertext) : eq(hotels.paypalConnectionCiphertext, previous)))
      .returning({ id: hotels.id });
    return Boolean(row);
  }

  async findById(hotelId: string): Promise<HotelProfile | null> {
    const [row] = await this.db.select().from(hotels)
      .where(and(eq(hotels.id, hotelId), isNull(hotels.deletedAt))).limit(1);
    return row ? mapHotel(row) : null;
  }

  async createForUser(userId: string, input: HotelCreate): Promise<HotelProfileWithOfferSettings> {
    const { cancellationPolicy, ...profile } = input;
    return this.db.transaction(async (transaction) => {
      const existing = await transaction
        .select({ id: hotels.id })
        .from(hotelMembers)
        .innerJoin(hotels, eq(hotels.id, hotelMembers.hotelId))
        .where(and(eq(hotelMembers.userId, userId), isNull(hotels.deletedAt)))
        .limit(1);

      if (existing.length > 0) {
        const error = new Error("User already belongs to an active hotel.");
        error.name = "HotelMembershipConflictError";
        throw error;
      }

      const hotelRows = await transaction.insert(hotels).values(profile).returning();
      const hotel = requireRow(hotelRows, "create hotel");
      await transaction.insert(hotelMembers).values({ hotelId: hotel.id, userId, role: "owner" });
      if (cancellationPolicy) {
        await saveHotelOfferSettings(transaction, hotel.id, { cancellationPolicy });
      }
      return { ...mapHotel(hotel), cancellationPolicy: cancellationPolicy ?? "" };
    });
  }

  async findForUser(userId: string): Promise<HotelProfileWithOfferSettings | null> {
    const [row] = await this.db
      .select({ hotel: hotels, offerSettings: hotelOfferSettings.settings })
      .from(hotelMembers)
      .innerJoin(hotels, eq(hotels.id, hotelMembers.hotelId))
      .leftJoin(hotelOfferSettings, eq(hotels.id, hotelOfferSettings.hotelId))
      .where(and(eq(hotelMembers.userId, userId), isNull(hotels.deletedAt)))
      .limit(1);

    return row ? { ...mapHotel(row.hotel), cancellationPolicy: row.offerSettings?.cancellationPolicy ?? "" } : null;
  }

  async updateForUser(userId: string, input: HotelUpdate): Promise<HotelProfileWithOfferSettings | null> {
    const current = await this.findForUser(userId);
    if (!current) return null;

    const { cancellationPolicy, ...profile } = input;
    return this.db.transaction(async (transaction) => {
      const [hotel] = await transaction.update(hotels).set({ ...profile, updatedAt: new Date() })
        .where(and(eq(hotels.id, current.id), isNull(hotels.deletedAt))).returning();
      if (!hotel) return null;
      const [offerSettings] = cancellationPolicy === undefined
        ? await transaction.select().from(hotelOfferSettings).where(eq(hotelOfferSettings.hotelId, hotel.id))
        : await saveHotelOfferSettings(transaction, hotel.id, { cancellationPolicy });
      return { ...mapHotel(hotel), cancellationPolicy: offerSettings?.settings.cancellationPolicy ?? "" };
    });
  }

  async updateIntakeSettingsForUser(userId: string, settings: HotelIntakeUpdate): Promise<HotelProfile | null> {
    const current = await this.findForUser(userId);
    if (!current) return null;
    const rows = await this.db
      .update(hotels)
      .set({ ...settings, updatedAt: new Date() })
      .where(and(eq(hotels.id, current.id), isNull(hotels.deletedAt)))
      .returning();
    return rows[0] ? mapHotel(rows[0]) : null;
  }

  async softDeleteForUser(userId: string): Promise<boolean> {
    const current = await this.findForUser(userId);
    if (!current) return false;

    const rows = await this.db
      .update(hotels)
      .set({ deletedAt: new Date(), updatedAt: new Date() })
      .where(and(eq(hotels.id, current.id), isNull(hotels.deletedAt)))
      .returning({ id: hotels.id });

    return rows.length === 1;
  }
}

class PostgresAutomationRepository implements AutomationRepository {
  constructor(private readonly db: Database) {}

  async findOfferSettingsForHotel(hotelId: string): Promise<OfferSettings | null> {
    const [row] = await this.db.select().from(hotelOfferSettings).where(eq(hotelOfferSettings.hotelId, hotelId)).limit(1);
    return row ? offerSettingsFromStorage(row.settings) : null;
  }

  findExpirationSettingsForHotel(hotelId: string) {
    return hotelExpirations(this.db, hotelId);
  }

  async findPaymentAvailabilityForHotel(hotelId: string) {
    const [row] = await this.db.select({ settings: hotelOfferSettings.settings }).from(hotelOfferSettings)
      .where(eq(hotelOfferSettings.hotelId, hotelId));
    return paymentAvailabilityFromStorage(row?.settings);
  }

  async findMessageSettingsForHotel(hotelId: string): Promise<MessageSettings | null> {
    const [row] = await this.db.select().from(hotelMessageSettings).where(eq(hotelMessageSettings.hotelId, hotelId)).limit(1);
    return row ? mapMessageSettings(row) : null;
  }

  async saveOfferSettingsForUser(userId: string, settings: StoredOfferSettings): Promise<OfferSettings | null> {
    const [membership] = await this.db.select({ hotelId: hotels.id }).from(hotelMembers)
      .innerJoin(hotels, and(eq(hotels.id, hotelMembers.hotelId), isNull(hotels.deletedAt)))
      .where(eq(hotelMembers.userId, userId)).limit(1);
    if (!membership) return null;
    // Older clients omit the deadline. Merge the settings atomically to retain it.
    const [row] = await saveHotelOfferSettings(this.db, membership.hotelId, settings);
    return row ? offerSettingsFromStorage(row.settings) : null;
  }

  async findPublicHotelByKey(publicKey: string): Promise<HotelProfile | null> {
    const [row] = await this.db
      .select()
      .from(hotels)
      .where(and(eq(hotels.publicKey, publicKey), isNull(hotels.deletedAt)))
      .limit(1);
    return row ? mapHotel(row) : null;
  }

  async listCatalogForHotel(hotelId: string) {
    const roomRows = await this.db
      .select()
      .from(rooms)
      .where(and(eq(rooms.hotelId, hotelId), eq(rooms.active, true), isNull(rooms.deletedAt)))
      .orderBy(asc(rooms.name));
    if (roomRows.length === 0) return { rooms: [], ratePeriods: [] };
    const rateRows = await this.db
      .select()
      .from(ratePeriods)
      .where(
        and(
          inArray(ratePeriods.roomId, roomRows.map(({ id }) => id)),
          eq(ratePeriods.active, true),
          isNull(ratePeriods.deletedAt),
        ),
      )
      .orderBy(asc(ratePeriods.startDate));
    return {
      rooms: roomRows.map(mapRoom),
      ratePeriods: rateRows.map((rate) => mapRatePeriod(rate, hotelId)),
    };
  }

  async findInquiryByIdempotency(hotelId: string, idempotencyKey: string): Promise<InquiryRecord | null> {
    const [row] = await this.db
      .select()
      .from(inquiries)
      .where(and(eq(inquiries.hotelId, hotelId), eq(inquiries.idempotencyKey, idempotencyKey)))
      .limit(1);
    return row ? mapInquiry(row) : null;
  }

  async createInquiryBundle(input: InquiryBundleCreate, relatedRooms: InquiryBundleCreate[] = []): Promise<InquiryBundle> {
    return this.db.transaction(async (transaction) => {
      const primary = await this.insertInquiryBundle(transaction, input);
      if (!primary.replayed) {
        for (const room of relatedRooms) {
          const related = await this.insertInquiryBundle(transaction, room);
          if (related.replayed) throw new Error("Related room enquiry already exists");
          primary.deliveries.push(...related.deliveries);
        }
      }
      return primary;
    });
  }

  private async insertInquiryBundle(transaction: Parameters<Parameters<Database["transaction"]>[0]>[0], input: InquiryBundleCreate): Promise<InquiryBundle> {
    const extraRooms = receivedEnquiryDetailsSchema.safeParse(input.inquiry.source.enquiryDetails).data?.additionalRooms ?? [];
    const inserted = await transaction
      .insert(inquiries)
      .values({
        id: input.inquiry.id,
        hotelId: input.inquiry.hotelId,
        idempotencyKey: input.inquiry.idempotencyKey,
        guestName: input.inquiry.guestName,
        guestEmail: input.inquiry.guestEmail,
        guestPhone: input.inquiry.guestPhone,
        locale: input.inquiry.locale,
        checkIn: input.inquiry.checkIn,
        checkOut: input.inquiry.checkOut,
        occupancies: [input.inquiry.occupancy, ...extraRooms.map((room) => room.occupancy)].map((room) => ({ adults: room.adults, childrenAges: room.childAges })),
        mealPlan: input.inquiry.mealPlan,
        source: input.inquiry.source,
        note: input.inquiry.note,
        attentionReason: input.inquiry.attentionReason,
        closedAt: input.inquiry.closedAt,
      })
      .onConflictDoNothing({ target: [inquiries.hotelId, inquiries.idempotencyKey] })
      .returning();

    if (!inserted[0]) {
      const existing = await transaction
        .select()
        .from(inquiries)
        .where(
          and(
            eq(inquiries.hotelId, input.inquiry.hotelId),
            eq(inquiries.idempotencyKey, input.inquiry.idempotencyKey),
          ),
        )
        .limit(1);
      const inquiry = mapInquiry(requireRow(existing, "find replayed inquiry"));
      const [offerRow] = inquiry.currentOfferId
        ? await transaction.select().from(offerVersions).where(eq(offerVersions.id, inquiry.currentOfferId)).limit(1)
        : [];
      const related = inquiry.source.roomEnquiryId === inquiry.id
        ? await transaction.select({ id: inquiries.id }).from(inquiries).where(and(
          eq(inquiries.hotelId, inquiry.hotelId), ne(inquiries.id, inquiry.id),
          sql`${inquiries.source}->>'roomEnquiryId' = ${inquiry.id}`,
        ))
        : [];
      const deliveryRows = await transaction.select().from(deliveries)
        .where(inArray(deliveries.inquiryId, [inquiry.id, ...related.map(({ id }) => id)]));
      return {
        inquiry,
        offer: offerRow ? mapOffer(offerRow) : null,
        deliveries: deliveryRows.map(mapDelivery),
        replayed: true,
      };
    }

    let offer: OfferRecord | null = null;
    if (input.offer) {
      const offerRows = await transaction.insert(offerVersions).values(input.offer).returning();
      offer = mapOffer(requireRow(offerRows, "create offer"));
      await transaction
        .update(inquiries)
        .set({ currentOfferId: offer.id, updatedAt: new Date() })
        .where(eq(inquiries.id, input.inquiry.id));
    }
    const deliveryRows = input.deliveries?.length
      ? await transaction.insert(deliveries).values(input.deliveries).returning()
      : [];
    const [finalInquiry] = await transaction.select().from(inquiries).where(eq(inquiries.id, input.inquiry.id)).limit(1);
    return {
      inquiry: mapInquiry(requireRow(finalInquiry ? [finalInquiry] : [], "read created inquiry")),
      offer,
      deliveries: deliveryRows.map(mapDelivery),
      replayed: false,
    };
  }

  async findOfferByTokenHash(tokenHash: string, db: Pick<Database, "select"> = this.db): Promise<OfferRecord | null> {
    const [row] = await db
      .select({ current: currentProposalOffer })
      .from(offerVersions)
      .innerJoin(inquiries, and(eq(inquiries.id, offerVersions.inquiryId), isNull(inquiries.bookingCancelledAt)))
      .innerJoin(currentProposalOffer, sameProposal)
      .where(eq(offerVersions.publicTokenHash, tokenHash))
      .orderBy(desc(currentProposalOffer.version))
      .limit(1);
    return row ? mapOffer(row.current) : null;
  }

  async findOfferPageByTokenHash(tokenHash: string): Promise<OfferPageRecord | null> {
    const [row] = await this.db
      .select({
        current: currentProposalOffer,
        hotel: {
          name: hotels.name,
          description: hotels.description,
          address: hotels.address,
          locationDescription: hotels.locationDescription,
          locationLink: hotels.locationLink,
          city: hotels.city,
          countryCode: hotels.countryCode,
          phone: hotels.phone,
          email: hotels.email,
          website: hotels.website,
          logoUrl: hotels.logoUrl,
          photoUrls: hotels.photoUrls,
          servicePhotoUrls: hotels.servicePhotoUrls,
          allowedOrigins: hotels.allowedOrigins,
          timezone: hotels.timezone,
          bankTransfer: hotels.bankTransfer,
        },
        reservationNumber: inquiries.reservationNumber,
        guestLanguage: inquiries.locale,
        currentOfferId: inquiries.currentOfferId,
        bookingFinalisedAt: inquiries.bookingFinalisedAt,
        bookingCancelledAt: inquiries.bookingCancelledAt,
        payment: depositPayments,
      })
      .from(offerVersions)
      .innerJoin(inquiries, and(eq(inquiries.id, offerVersions.inquiryId), eq(inquiries.hotelId, offerVersions.hotelId)))
      .innerJoin(currentProposalOffer, sameProposal)
      .leftJoin(depositPayments, and(eq(depositPayments.offerVersionId, currentProposalOffer.id),
        eq(depositPayments.inquiryId, inquiries.id), eq(currentProposalOffer.id, inquiries.currentOfferId)))
      .leftJoin(hotels, and(eq(hotels.id, offerVersions.hotelId), isNull(hotels.deletedAt)))
      .where(eq(offerVersions.publicTokenHash, tokenHash))
      .orderBy(desc(currentProposalOffer.version))
      .limit(1);
    if (!row) return null;
    const offer = mapOffer(row.current);
    return {
      offer,
      hotel: row.hotel,
      guestLanguage: row.guestLanguage,
      reservationNumber: row.reservationNumber.toString(),
      bookingFinalised: row.currentOfferId === offer.id && row.bookingFinalisedAt !== null && !row.bookingCancelledAt,
      bookingCancelled: row.currentOfferId === offer.id && !!row.bookingCancelledAt,
      payment: row.hotel && !row.bookingCancelledAt ? row.payment : null,
    };
  }

  async deleteInquiryForUser(userId: string, inquiryId: string): Promise<boolean> {
    return this.db.transaction(async (transaction) => {
      const [row] = await transaction.select({ inquiry: inquiries }).from(inquiries)
        .innerJoin(hotelMembers, and(eq(hotelMembers.hotelId, inquiries.hotelId), eq(hotelMembers.userId, userId)))
        .innerJoin(hotels, and(eq(hotels.id, inquiries.hotelId), isNull(hotels.deletedAt)))
        .where(eq(inquiries.id, inquiryId)).for("update", { of: inquiries });
      if (!row) return false;
      await lockInquiryDeliveries(transaction, [inquiryId]);
      const [candidate] = await transaction.select({ block: inquiryDeletionBlock() }).from(inquiries).where(eq(inquiries.id, inquiryId));
      assertInquiryDeletable(candidate!.block);
      await transaction.delete(inquiries).where(eq(inquiries.id, inquiryId));
      return true;
    });
  }

  async previewInquiryDeletionForUser(userId: string, filters: RequestDeletionFilters) {
    const hotel = await inquiryDeletionHotel(this.db, userId);
    return requestDeletionPlan(await filteredInquiryDeletionRows(this.db, hotel, filters)).preview;
  }

  async deleteInquiriesForUser(userId: string, input: BulkRequestDeletion): Promise<BulkRequestDeletionResult> {
    return this.db.transaction(async (db) => {
      const hotel = await inquiryDeletionHotel(db, userId);
      const filteredPlan = async (filters: RequestDeletionFilters, revision: string) => {
        const plan = requestDeletionPlan(await filteredInquiryDeletionRows(db, hotel, filters));
        if (plan.preview.revision !== revision) throw errors.requestDeletionChanged();
        return plan;
      };
      const initial = "filters" in input ? await filteredPlan(input.filters, input.revision) : input;
      const ids = [...new Set([...initial.ids, ...(initial.archiveIds ?? [])])];
      if (!ids.length) return { deleted: 0, archived: 0 };
      const matches = and(eq(inquiries.hotelId, hotel.id), isNull(inquiries.requestsArchivedAt), inquiryIdsMatch(ids));
      const locked = await db.select({ id: inquiries.id }).from(inquiries).where(matches).orderBy(inquiries.id).for("update");
      if (locked.length !== ids.length) throw errors.requestDeletionChanged();
      await lockInquiryDeliveries(db, ids);

      const plan = "filters" in input
        ? await filteredPlan(input.filters, input.revision)
        : selectedRequestDeletionPlan(await db.select(inquiryDeletionCandidate()).from(inquiries).where(matches), ids, input.archiveIds ?? []);
      if (plan.archiveIds.length) {
        await db.update(inquiries).set({ requestsArchivedAt: new Date() }).where(and(matches, inquiryIdsMatch(plan.archiveIds)));
      }
      if (plan.ids.length) {
        await db.delete(inquiries).where(and(matches, inquiryIdsMatch(plan.ids)));
      }
      return { deleted: plan.ids.length, archived: plan.archiveIds.length };
    });
  }

  async confirmInquiryPhoneForUser(userId: string, inquiryId: string, phone: string, now: Date): Promise<boolean> {
    return this.db.transaction(async (transaction) => {
      const [row] = await transaction.select({ phone: inquiries.guestPhone }).from(inquiries)
        .innerJoin(hotelMembers, and(eq(hotelMembers.hotelId, inquiries.hotelId), eq(hotelMembers.userId, userId)))
        .innerJoin(hotels, and(eq(hotels.id, inquiries.hotelId), isNull(hotels.deletedAt)))
        .where(eq(inquiries.id, inquiryId)).for("update", { of: inquiries });
      if (!row) return false;
      if (row.phone === phone) return true;
      if (row.phone) throw errors.inquiryPhoneAlreadyConfirmed();
      await transaction.update(inquiries).set({ guestPhone: phone, updatedAt: now }).where(eq(inquiries.id, inquiryId));
      return true;
    });
  }

  async saveReservationOffers(input: ReservationOffersCreate): Promise<{ replayed: boolean } | null> {
    return this.db.transaction(async (transaction) => {
      // Editing and accepting take this same reservation lock. No new inquiry is inserted.
      const [row] = await transaction.select({ inquiry: inquiries }).from(inquiries)
        .innerJoin(hotelMembers, and(eq(hotelMembers.hotelId, inquiries.hotelId), eq(hotelMembers.userId, input.userId)))
        .where(and(eq(inquiries.id, input.inquiryId), eq(inquiries.hotelId, input.offers[0]!.hotelId)))
        .for("update", { of: inquiries });
      if (!row) return null;
      const existing = await transaction.select().from(offerVersions).where(eq(offerVersions.inquiryId, input.inquiryId));
      if (existing.some(({ id }) => id === input.offers[0]!.id)) return { replayed: true };
      if (input.whatsappPhone && row.inquiry.guestPhone && row.inquiry.guestPhone !== input.whatsappPhone) throw errors.offersChanged();
      if (existing.some(({ state, selectedOptionIndex }) => state === "active" && selectedOptionIndex !== null)) throw errors.paymentStarted();
      if (row.inquiry.closedAt || existing.some(({ state }) => state === "accepted")) throw errors.reservationAccepted();
      const base = validateOfferWrite(existing, input);
      if (base) {
        await transaction.update(offerVersions).set({ state: "expired" }).where(eq(offerVersions.id, base.id));
        if (input.sendNotifications) {
          await transaction.update(deliveries).set({ state: "cancelled", updatedAt: input.now })
            .where(and(eq(deliveries.offerVersionId, base.deliveryVersionId ?? base.id),
              eq(deliveries.kind, "offer"), eq(deliveries.state, "scheduled")));
        }
      }
      const previousVersion = Math.max(0, ...existing.map(({ version }) => version));
      await transaction.insert(offerVersions).values(input.offers.map((offer, index) => ({
        ...offer, version: previousVersion + index + 1,
        proposalId: base?.proposalId ?? base?.id ?? null,
        deliveryVersionId: input.sendNotifications ? null : base?.deliveryVersionId ?? base?.id ?? null,
      })));
      if (input.deliveries.length) await transaction.insert(deliveries).values(input.deliveries);
      await transaction.update(inquiries).set({ currentOfferId: input.offers.at(-1)!.id, locale: input.locale,
        ...(input.whatsappPhone ? { guestPhone: input.whatsappPhone } : {}),
        attentionReason: input.sendNotifications ? null : row.inquiry.attentionReason, updatedAt: input.now })
        .where(eq(inquiries.id, input.inquiryId));
      return { replayed: false };
    });
  }

  async changeReservationOffer(
    userId: string, inquiryId: string, offerId: string, now: Date,
    change: ReservationOfferChange,
  ): Promise<boolean> {
    return this.db.transaction(async (transaction) => {
      const [inquiry] = await transaction.select({
        hotelId: inquiries.hotelId, currentOfferId: inquiries.currentOfferId,
        closedAt: inquiries.closedAt, bookingFinalisedAt: inquiries.bookingFinalisedAt,
      }).from(inquiries)
        .innerJoin(hotelMembers, and(eq(hotelMembers.hotelId, inquiries.hotelId), eq(hotelMembers.userId, userId)))
        .innerJoin(hotels, and(eq(hotels.id, inquiries.hotelId), isNull(hotels.deletedAt)))
        .where(eq(inquiries.id, inquiryId))
        .for("update", { of: inquiries });
      if (!inquiry) return false;
      const existing = await transaction.select().from(offerVersions)
        .where(and(eq(offerVersions.inquiryId, inquiryId), eq(offerVersions.hotelId, inquiry.hotelId)));
      const resend = change.action === "reactivate" ? change.resend : undefined;
      if (resend && existing.some(({ id }) => id === resend.id)) return true;
      if (change.action === "delete" && !existing.some(({ id }) => id === offerId)) return true;
      const heads = proposalHeads(existing);
      const offer = heads.find(({ id }) => id === offerId);
      if (!offer) throw errors.offersChanged();
      if (existing.some(({ state, selectedOptionIndex }) => state === "active" && selectedOptionIndex !== null)) throw errors.paymentStarted();
      if (inquiry.closedAt || inquiry.bookingFinalisedAt || existing.some(({ acceptedAt, state }) => acceptedAt || state === "accepted")) throw errors.reservationAccepted();
      const isRevoked = offer.state === "revoked" || offer.revokedAt !== null;
      const proposal = and(eq(offerVersions.inquiryId, inquiryId),
        sql`coalesce(${offerVersions.proposalId}, ${offerVersions.id}) = ${offer.proposalId ?? offer.id}`);
      if (change.action === "delete") {
        // Deleting every revision invalidates old guest links and cascades to their deliveries.
        const deleted = await transaction.delete(offerVersions).where(proposal).returning({ id: offerVersions.id });
        const currentOfferId = deleted.some(({ id }) => id === inquiry.currentOfferId)
          ? primaryProposal(heads.filter(({ id }) => id !== offerId), now)?.id ?? null
          : inquiry.currentOfferId;
        await transaction.update(inquiries).set({ currentOfferId, updatedAt: now }).where(eq(inquiries.id, inquiryId));
        return true;
      }
      if (change.action === "reactivate") {
        if (!resend && !isRevoked && offer.state === "active") return true;
        if (!isRevoked || (offer.revokedAt?.toISOString() ?? null) !== change.revokedAt) throw errors.offersChanged();
        const keepDeadline = offer.expiresAt > now;
        if (keepDeadline !== change.keepDeadline) throw errors.offerReactivationDeadlineChanged();
        const expiresAt = keepDeadline ? offer.expiresAt : proposalExpiresAt(now, change.validityHours);
        const snapshot = { ...offer.snapshot, proposalValidityHours: change.validityHours };
        await transaction.update(offerVersions).set({ state: "expired", revokedAt: null })
          .where(resend ? proposal : and(proposal, ne(offerVersions.id, offerId)));
        if (resend) {
          // A fresh revision gives the resend its own delivery history while keeping the guest link.
          await transaction.insert(offerVersions).values({
            ...offer, id: resend.id, publicTokenHash: resend.publicTokenHash, proposalUrlCiphertext: resend.proposalUrlCiphertext,
            proposalId: offer.proposalId ?? offer.id, deliveryVersionId: null, version: Math.max(...existing.map(({ version }) => version)) + 1,
            state: "active", revokedAt: null, expiresAt, snapshot, createdAt: now,
          });
          await transaction.insert(deliveries).values(resend.deliveries);
        } else {
          await transaction.update(offerVersions).set({ state: "active", revokedAt: null, expiresAt, snapshot }).where(eq(offerVersions.id, offerId));
        }
        await transaction.update(inquiries).set({
          updatedAt: now, ...(resend ? { currentOfferId: resend.id, attentionReason: null } : {}),
        }).where(eq(inquiries.id, inquiryId));
        return true;
      }
      if (isRevoked) return true;
      if (offer.state !== "active" || offer.expiresAt <= now) throw errors.offerExpired();

      // Revoke every revision behind the shared link, including links issued before an edit.
      const revoked = await transaction.update(offerVersions).set({ state: "revoked", revokedAt: now })
        .where(proposal)
        .returning({ id: offerVersions.id });
      await transaction.update(deliveries).set({ state: "cancelled", updatedAt: now })
        .where(and(eq(deliveries.inquiryId, inquiryId), eq(deliveries.kind, "offer"),
          inArray(deliveries.offerVersionId, revoked.map(({ id }) => id)), eq(deliveries.state, "scheduled")));
      await transaction.update(inquiries).set({ updatedAt: now }).where(eq(inquiries.id, inquiryId));
      return true;
    });
  }

  acceptOfferByTokenHash(tokenHash: string, now: Date, selectedOptionIndex: number, expectedOfferId: string) {
    return this.selectOfferByTokenHash(tokenHash, now, selectedOptionIndex, expectedOfferId, false);
  }

  startAttachedPaymentByTokenHash(tokenHash: string, now: Date, selectedOptionIndex: number, expectedOfferId: string) {
    return this.selectOfferByTokenHash(tokenHash, now, selectedOptionIndex, expectedOfferId, true);
  }

  private async selectOfferByTokenHash(tokenHash: string, now: Date, selectedOptionIndex: number, expectedOfferId: string, startPayment: boolean): Promise<OfferRecord | null> {
    return this.db.transaction(async (transaction) => {
      const [found] = await transaction.select({ inquiryId: offerVersions.inquiryId }).from(offerVersions)
        .where(eq(offerVersions.publicTokenHash, tokenHash)).limit(1);
      if (!found) return null;
      const [inquiry] = await transaction.select().from(inquiries).where(eq(inquiries.id, found.inquiryId)).for("update");
      if (!inquiry) return null;
      const current = await this.findOfferByTokenHash(tokenHash, transaction);
      if (!current) return null;
      if (current.id !== expectedOfferId) throw errors.publicOfferChanged();
      if (current.state !== "active" || current.expiresAt <= now) return current;
      if (inquiry.bookingFinalisedAt) throw errors.offerExpired();
      if (current.selectedOptionIndex !== null) {
        if (current.selectedOptionIndex !== selectedOptionIndex) throw errors.paymentStarted();
        // A payment started before guest acceptance was recorded already has a deposit.
        const [accepted] = await transaction.update(offerVersions).set({ state: "accepted", acceptedAt: now })
          .where(eq(offerVersions.id, current.id)).returning();
        return accepted ? mapOffer(accepted) : null;
      }
      const [chosen] = await transaction.select({ id: offerVersions.id }).from(offerVersions)
        .where(and(eq(offerVersions.inquiryId, current.inquiryId),
          or(eq(offerVersions.state, "accepted"), isNotNull(offerVersions.selectedOptionIndex)))).limit(1);
      if (chosen) {
        const [expired] = await transaction.update(offerVersions).set({ state: "expired" }).where(eq(offerVersions.id, current.id)).returning();
        return expired ? mapOffer(expired) : null;
      }
      const stay = acceptedStay(current.snapshot, selectedOptionIndex);
      if (stay?.roomId) {
        // Serialize competing acceptances and availability edits for this room.
        const [room] = await transaction.select({ id: rooms.id }).from(rooms)
          .where(and(activeRooms(current.hotelId), eq(rooms.id, stay.roomId))).for("update");
        if (checksStayAvailability(current.snapshot) || inquiry.source.roomEnquiryId) {
          const inventory = room ? await readRoomAvailability(transaction, current.hotelId, {
            start: stay.checkIn, endExclusive: stay.checkOut,
          }, "automatic-offer") : [];
          const nights = (Date.parse(stay.checkOut) - Date.parse(stay.checkIn)) / 86_400_000;
          if (!inventory.some((room) => room.roomId === stay.roomId && roomStayAvailable(room, nights, stay.roomUnitId))) {
            throw errors.offerStayUnavailable();
          }
        }
      }
      const [result] = await transaction.update(offerVersions).set({ state: "accepted", acceptedAt: now, selectedOptionIndex })
        .where(and(eq(offerVersions.id, current.id), eq(offerVersions.state, "active"), gt(offerVersions.expiresAt, now))).returning();
      if (!result) return current;
      await transaction.update(offerVersions).set({ state: "expired", revokedAt: null }).where(and(eq(offerVersions.inquiryId, current.inquiryId),
        ne(offerVersions.id, current.id), or(inArray(offerVersions.state, ["active", "revoked"]), isNotNull(offerVersions.revokedAt))));
      await transaction.update(deliveries).set({ state: "cancelled", updatedAt: now }).where(and(eq(deliveries.inquiryId, current.inquiryId),
        eq(deliveries.kind, "offer"), eq(deliveries.state, "scheduled")));
      const deposit = acceptedDeposit(current.snapshot, selectedOptionIndex, true);
      let paymentEnabled = false;
      if (deposit) {
        const [staff] = await transaction.select({ email: users.email }).from(hotelMembers)
          .innerJoin(users, eq(users.id, hotelMembers.userId))
          .innerJoin(hotels, and(eq(hotels.id, hotelMembers.hotelId), isNull(hotels.deletedAt)))
          .where(eq(hotelMembers.hotelId, current.hotelId))
          .orderBy(desc(eq(hotelMembers.role, "owner")), asc(hotelMembers.createdAt)).limit(1);
        if (staff) {
          const expirations = await hotelExpirations(transaction, current.hotelId);
          const created = await transaction.insert(depositPayments).values({
            ...deposit, id: randomUUID(), inquiryId: inquiry.id, offerVersionId: current.id,
            tokenHash: current.publicTokenHash, staffEmail: staff.email, expiresAt: proposalExpiresAt(now, expirations.paymentLinkHours),
            createdAt: now, updatedAt: now,
          }).onConflictDoNothing({ target: depositPayments.inquiryId }).returning({ id: depositPayments.id });
          paymentEnabled = created.length > 0;
          const url = paymentEnabled && expirations.paymentReminderHours !== null ? await storedOfferUrl(transaction, current) : undefined;
          if (url) {
            for (const source of paymentLinkDeliveries(inquiry, current.id, url, deposit, now)) {
              await queueGuestReminder(transaction, source, now);
            }
          }
        }
      }
      if (startPayment && !paymentEnabled) throw new AppError(404, "PAYMENT_LINK_NOT_FOUND", "This payment link is unavailable.");
      await transaction.update(inquiries).set({ currentOfferId: current.id, updatedAt: now, ...(paymentEnabled ? { closedAt: now } : {}),
        ...(stay ? { checkIn: stay.checkIn, checkOut: stay.checkOut, mealPlan: stay.mealPlan,
          occupancies: [{ adults: stay.occupancy.adults, childrenAges: stay.occupancy.childAges }] } : {}),
      }).where(eq(inquiries.id, current.inquiryId));
      return mapOffer(result);
    });
  }

  async queuePaymentLink(input: QueuePaymentLink) {
    return this.db.transaction(async (transaction) => {
      const [row] = await transaction.select({ inquiry: inquiries, offer: offerVersions, staffEmail: users.email })
        .from(inquiries)
        .innerJoin(hotelMembers, and(eq(hotelMembers.hotelId, inquiries.hotelId), eq(hotelMembers.userId, input.userId)))
        .innerJoin(users, eq(users.id, hotelMembers.userId))
        .innerJoin(hotels, and(eq(hotels.id, inquiries.hotelId), isNull(hotels.deletedAt)))
        .innerJoin(offerVersions, eq(offerVersions.id, inquiries.currentOfferId))
        .where(and(eq(inquiries.id, input.inquiryId),
          or(eq(offerVersions.state, "accepted"), isNotNull(offerVersions.selectedOptionIndex))))
        .for("update", { of: inquiries });
      if (!row || row.inquiry.bookingCancelledAt) throw errors.inquiryNotFound();
      const { inquiry, offer } = row;
      const requireUrl = async () => {
        const url = await storedOfferUrl(transaction, offer);
        if (!url) throw new AppError(409, "PAYMENT_OFFER_LINK_UNAVAILABLE", "The accepted offer link is unavailable.");
        return url;
      };
      const previous = await transaction.select().from(deliveries)
        .where(and(eq(deliveries.inquiryId, inquiry.id), eq(deliveries.kind, PAYMENT_LINK_KIND))).for("update");
      const previousChannels = previous.flatMap(({ channel }) => channel === "push" ? [] : [channel]);
      const [payment] = await transaction.select().from(depositPayments).where(eq(depositPayments.inquiryId, inquiry.id));
      const renew = payment && !payment.paidAt && !inquiry.bookingFinalisedAt && paymentLinkExpired(payment, input.now)
        && !previous.some(({ state }) => state === "processing");
      if (renew) {
        const urlCiphertext = await requireUrl();
        const { paymentLinkHours } = await hotelExpirations(transaction, inquiry.hotelId);
        const updated = await transaction.update(depositPayments).set({
          expiresAt: proposalExpiresAt(input.now, paymentLinkHours), updatedAt: input.now,
        }).where(and(eq(depositPayments.id, payment.id), isNull(depositPayments.paidAt))).returning({ id: depositPayments.id });
        if (!updated.length) return { channels: previousChannels };
        if (!previous.length) {
          const jobs = paymentLinkDeliveries(inquiry, offer.id, urlCiphertext, payment, input.now, true);
          if (!jobs.length) throw new AppError(409, "PAYMENT_LINK_NO_RECIPIENT", "Add a guest email address or an international phone number before sending a payment link.");
          await transaction.insert(deliveries).values(jobs);
          return { channels: jobs.map(({ channel }) => channel as "email" | "whatsapp") };
        }
        for (const delivery of previous) {
          await transaction.update(deliveries).set({
            state: "scheduled", attemptCount: 0, nextAttemptAt: input.now, updatedAt: input.now,
            providerMessageId: null, lastErrorCode: null, lastErrorMessage: null, processedAt: null,
            payload: { ...delivery.payload, urlCiphertext, renewed: true, sentMessages: sentMessagesForDelivery(delivery) },
          }).where(eq(deliveries.id, delivery.id));
        }
        return { channels: previousChannels };
      }
      const retryingRenewal = !payment?.paidAt && previous.some(({ payload, state }) => payload.renewed === true && state === "failed");
      if (inquiry.bookingFinalisedAt || (inquiry.closedAt && !retryingRenewal)) {
        if (previousChannels.length > 0) return { channels: previousChannels };
        throw new AppError(409, "PAYMENT_LINK_NOT_NEEDED", "This request is no longer waiting for a payment link.");
      }
      const recipients = paymentLinkRecipients(inquiry);
      if (recipients.length === 0) throw new AppError(409, "PAYMENT_LINK_NO_RECIPIENT", "Add a guest email address or an international phone number before sending a payment link.");
      if (previous.length > 0) {
        await transaction.update(deliveries).set({
          state: "scheduled", attemptCount: 0, nextAttemptAt: input.now, updatedAt: input.now,
          lastErrorCode: null, lastErrorMessage: null, processedAt: null,
        }).where(and(eq(deliveries.inquiryId, inquiry.id), eq(deliveries.kind, PAYMENT_LINK_KIND), eq(deliveries.state, "failed")));
        return { channels: previousChannels };
      }
      const deposit = acceptedDeposit(offer.snapshot, offer.selectedOptionIndex);
      if (!deposit) throw new AppError(409, "PAYMENT_DEPOSIT_MISSING", "This accepted offer has no deposit to collect.");
      const urlCiphertext = await requireUrl();
      const { paymentLinkHours } = await hotelExpirations(transaction, inquiry.hotelId);
      await transaction.insert(depositPayments).values({
        ...deposit, id: input.paymentId, inquiryId: inquiry.id, offerVersionId: offer.id,
        tokenHash: offer.publicTokenHash, staffEmail: row.staffEmail, expiresAt: proposalExpiresAt(input.now, paymentLinkHours),
        createdAt: input.now, updatedAt: input.now,
      });
      await transaction.insert(deliveries).values(paymentLinkDeliveries(inquiry, offer.id, urlCiphertext, deposit, input.now));
      return { channels: recipients.map(({ channel }) => channel) };
    });
  }

  private depositQuery() {
    return this.db.select({
      payment: depositPayments, inquiry: inquiries, hotel: hotels,
      snapshot: offerVersions.snapshot, selectedOptionIndex: offerVersions.selectedOptionIndex,
    })
      .from(depositPayments)
      .innerJoin(inquiries, and(eq(inquiries.id, depositPayments.inquiryId), eq(inquiries.currentOfferId, depositPayments.offerVersionId)))
      .innerJoin(offerVersions, eq(offerVersions.id, depositPayments.offerVersionId))
      .innerJoin(hotels, and(eq(hotels.id, inquiries.hotelId), isNull(hotels.deletedAt)));
  }

  async findDepositPaymentByToken(tokenHash: string) {
    const [row] = await this.depositQuery().where(eq(depositPayments.tokenHash, tokenHash)).limit(1);
    return row ? mapDepositPaymentContext(row) : null;
  }

  async findDepositPaymentByOfferToken(tokenHash: string) {
    const offer = await this.findOfferByTokenHash(tokenHash);
    if (!offer) return null;
    const [row] = await this.depositQuery().where(eq(depositPayments.offerVersionId, offer.id)).limit(1);
    return row ? mapDepositPaymentContext(row) : null;
  }

  async findPaymentOfferUrl(offerVersionId: string) {
    const [offer] = await this.db.select({
      id: offerVersions.id, proposalUrlCiphertext: offerVersions.proposalUrlCiphertext, deliveryVersionId: offerVersions.deliveryVersionId,
    }).from(offerVersions).where(eq(offerVersions.id, offerVersionId));
    return offer ? storedOfferUrl(this.db, offer) : undefined;
  }

  async findDepositPaymentByOrder(hotelId: string, orderId: string) {
    const [row] = await this.depositQuery()
      .where(and(eq(hotels.id, hotelId), eq(depositPayments.paypalOrderId, orderId))).limit(1);
    return row ? mapDepositPaymentContext(row) : null;
  }

  async savePaypalOrder(paymentId: string, attempt: number, orderId: string, approvalUrl: string, now: Date) {
    const rows = await this.db.update(depositPayments).set({ paypalOrderId: orderId, paypalApprovalUrl: approvalUrl, updatedAt: now })
      .where(and(eq(depositPayments.id, paymentId), eq(depositPayments.paypalAttempt, attempt),
        isNull(depositPayments.paypalOrderId), isNull(depositPayments.paidAt), paymentLinkOpenAt(now)))
      .returning({ id: depositPayments.id });
    return rows.length === 1;
  }

  async resetPaypalOrder(paymentId: string, orderId: string, now: Date) {
    const rows = await this.db.update(depositPayments).set({
      paypalOrderId: null, paypalApprovalUrl: null, paypalAttempt: sql`${depositPayments.paypalAttempt} + 1`, updatedAt: now,
    }).where(and(eq(depositPayments.id, paymentId), eq(depositPayments.paypalOrderId, orderId), isNull(depositPayments.paidAt)))
      .returning({ id: depositPayments.id });
    return rows.length === 1;
  }

  async recordPaypalDeposit(paymentId: string, orderId: string, captureId: string, now: Date) {
    return this.db.transaction(async (transaction) => {
      await transaction.select({ id: inquiries.id }).from(inquiries)
        .innerJoin(depositPayments, eq(depositPayments.inquiryId, inquiries.id))
        .where(eq(depositPayments.id, paymentId)).for("update", { of: inquiries });
      const [payment] = await transaction.update(depositPayments)
        .set({ paypalCaptureId: captureId, paidAt: now, updatedAt: now })
        .where(and(eq(depositPayments.id, paymentId), eq(depositPayments.paypalOrderId, orderId), isNull(depositPayments.paidAt)))
        .returning();
      if (!payment) return false;
      await transaction.update(inquiries).set({ closedAt: sql`coalesce(${inquiries.closedAt}, ${now.toISOString()}::timestamptz)`, updatedAt: now })
        .where(eq(inquiries.id, payment.inquiryId));
      return true;
    });
  }

  async authorizeBankDetails(paymentId: string, now: Date) {
    await this.db.update(depositPayments).set({ bankDetailsAuthorizedAt: now, updatedAt: now })
      .where(and(eq(depositPayments.id, paymentId), isNull(depositPayments.bankDetailsAuthorizedAt),
        isNull(depositPayments.paidAt), paymentLinkOpenAt(now)));
  }

  async requestNexiPayment(paymentId: string, now: Date) {
    return this.db.transaction(async (transaction) => {
      const [payment] = await transaction.update(depositPayments).set({ nexiRequestedAt: now, updatedAt: now })
        .where(and(eq(depositPayments.id, paymentId), isNull(depositPayments.nexiRequestedAt), isNull(depositPayments.paidAt), paymentLinkOpenAt(now)))
        .returning();
      if (!payment) return false;
      const [row] = await transaction.select({ inquiry: inquiries, hotel: hotels }).from(inquiries)
        .innerJoin(hotels, and(eq(hotels.id, inquiries.hotelId), isNull(hotels.deletedAt)))
        .where(eq(inquiries.id, payment.inquiryId));
      if (!row) throw errors.inquiryNotFound();
      await transaction.insert(deliveries).values(nexiPaymentNotice({
        payment, inquiry: mapInquiry(row.inquiry), hotel: mapHotel(row.hotel),
      }, now));
      return true;
    });
  }

  async markPaymentLinkSentForUser(userId: string, inquiryId: string, now: Date): Promise<InquiryRecord | null> {
    return this.db.transaction(async (transaction) => {
      const [row] = await transaction.select({ inquiry: inquiries }).from(inquiries)
        .innerJoin(hotelMembers, and(eq(hotelMembers.hotelId, inquiries.hotelId), eq(hotelMembers.userId, userId)))
        .innerJoin(hotels, and(eq(hotels.id, inquiries.hotelId), isNull(hotels.deletedAt)))
        .innerJoin(offerVersions, eq(offerVersions.id, inquiries.currentOfferId))
        .where(and(eq(inquiries.id, inquiryId), isNotNull(offerVersions.acceptedAt)))
        .for("update", { of: inquiries });
      if (!row || row.inquiry.bookingCancelledAt) return null;
      if (row.inquiry.closedAt) return mapInquiry(row.inquiry);
      await transaction.update(deliveries).set({ state: "cancelled", updatedAt: now })
        .where(and(eq(deliveries.inquiryId, inquiryId), eq(deliveries.kind, PAYMENT_LINK_KIND), eq(deliveries.state, "scheduled")));
      const [updated] = await transaction.update(inquiries).set({ closedAt: now, updatedAt: now })
        .where(eq(inquiries.id, inquiryId)).returning();
      return updated ? mapInquiry(updated) : null;
    });
  }

  async finaliseBookingForUser(userId: string, inquiryId: string, now: Date, note: string | null = null,
    selection?: BookingOfferSelection): Promise<InquiryRecord | null> {
    return this.db.transaction(async (transaction) => {
      const [row] = await transaction.select({ inquiry: inquiries })
        .from(inquiries)
        .innerJoin(hotelMembers, and(eq(hotelMembers.hotelId, inquiries.hotelId), eq(hotelMembers.userId, userId)))
        .innerJoin(hotels, and(eq(hotels.id, inquiries.hotelId), isNull(hotels.deletedAt)))
        .where(eq(inquiries.id, inquiryId))
        .for("update", { of: inquiries });
      if (!row || row.inquiry.bookingCancelledAt) return null;
      const inquiry = row.inquiry;
      if (inquiry.bookingFinalisedAt) return mapInquiry(inquiry);
      const offers = (await transaction.select().from(offerVersions)
        .where(eq(offerVersions.inquiryId, inquiryId)).orderBy(desc(offerVersions.version))).map(mapOffer);
      const chosen = offers.find((offer) => offer.id === inquiry.currentOfferId && (offer.acceptedAt || offer.selectedOptionIndex !== null));
      if (chosen && selection && (chosen.id !== selection.offerId || chosen.selectedOptionIndex !== selection.optionIndex)) {
        throw errors.offersChanged();
      }
      const offer = selection && !chosen ? proposalHeads(offers).find(({ id }) => id === selection.offerId) : undefined;
      const stay = offer && selection && offerIsActive(offer, now) ? staffBookingStay(offer.snapshot, selection.optionIndex) : null;
      if (!chosen && (!offer || !stay || !selection)) return null;
      if (offer && stay && selection) {
        const [room] = await transaction.select({ id: rooms.id }).from(rooms)
          .where(and(activeRooms(offer.hotelId), eq(rooms.id, stay.roomId))).for("update");
        if (!room) throw errors.offerStayUnavailable();
        if (checksStayAvailability(offer.snapshot) || inquiry.source.roomEnquiryId) {
          const inventory = await readRoomAvailability(transaction, offer.hotelId, {
            start: stay.checkIn, endExclusive: stay.checkOut,
          }, "automatic-offer");
          const nights = (Date.parse(stay.checkOut) - Date.parse(stay.checkIn)) / 86_400_000;
          if (!inventory.some((item) => item.roomId === stay.roomId && roomStayAvailable(item, nights, stay.roomUnitId))) {
            throw errors.offerStayUnavailable();
          }
        }
        // A staff selection reserves the option without recording guest acceptance or opening a deposit payment.
        await transaction.update(offerVersions).set({ selectedOptionIndex: selection.optionIndex }).where(eq(offerVersions.id, offer.id));
        await transaction.update(offerVersions).set({ state: "expired", revokedAt: null }).where(and(
          eq(offerVersions.inquiryId, inquiryId), ne(offerVersions.id, offer.id),
          or(inArray(offerVersions.state, ["active", "revoked"]), isNotNull(offerVersions.revokedAt))));
        await transaction.update(deliveries).set({ state: "cancelled", updatedAt: now }).where(and(
          eq(deliveries.inquiryId, inquiryId), eq(deliveries.kind, "offer"), eq(deliveries.state, "scheduled")));
      }
      const [updated] = await transaction.update(inquiries)
        .set({ bookingFinalisedAt: now, bookingConfirmationNote: note, updatedAt: now,
          ...(offer && stay ? { currentOfferId: offer.id, checkIn: stay.checkIn, checkOut: stay.checkOut, mealPlan: stay.mealPlan,
            occupancies: [{ adults: stay.occupancy.adults, childrenAges: stay.occupancy.childAges }] } : {}) })
        .where(eq(inquiries.id, inquiryId))
        .returning();
      return updated ? mapInquiry(updated) : null;
    });
  }

  async cancelBookingForUser(userId: string, inquiryId: string, note: string, now: Date) {
    return this.db.transaction(async (transaction) => {
      const [row] = await transaction.select({ inquiry: inquiries }).from(inquiries)
        .innerJoin(hotelMembers, and(eq(hotelMembers.hotelId, inquiries.hotelId), eq(hotelMembers.userId, userId)))
        .innerJoin(hotels, and(eq(hotels.id, inquiries.hotelId), isNull(hotels.deletedAt)))
        .where(and(eq(inquiries.id, inquiryId), isNotNull(inquiries.bookingFinalisedAt)))
        .for("update", { of: inquiries });
      if (!row) return null;
      // Retries must preserve the first cancellation note, timestamp and actor.
      if (row.inquiry.bookingCancelledAt) return mapInquiry(row.inquiry);
      const [updated] = await transaction.update(inquiries).set({
        bookingCancelledAt: now, bookingCancelledBy: userId, bookingCancellationNote: note, updatedAt: now,
      }).where(eq(inquiries.id, inquiryId)).returning();
      await transaction.update(depositPayments).set({ expiresAt: now, updatedAt: now })
        .where(and(eq(depositPayments.inquiryId, inquiryId), isNull(depositPayments.paidAt), paymentLinkOpenAt(now)));
      await transaction.update(deliveries).set({ state: "cancelled", updatedAt: now })
        .where(and(eq(deliveries.inquiryId, inquiryId), eq(deliveries.state, "scheduled")));
      return mapInquiry(updated!);
    });
  }

  async recordManualOfferSentForUser(input: ManualOfferSentCreate): Promise<DeliveryRecord | null> {
    return this.db.transaction(async (transaction) => {
      const [row] = await transaction
        .select({ inquiry: inquiries })
        .from(inquiries)
        .innerJoin(hotelMembers, and(eq(hotelMembers.hotelId, inquiries.hotelId), eq(hotelMembers.userId, input.userId)))
        .innerJoin(hotels, and(eq(hotels.id, inquiries.hotelId), isNull(hotels.deletedAt)))
        .where(eq(inquiries.id, input.inquiryId))
        .for("update", { of: inquiries });
      if (!row) return null;

      const storageKey = `manual:${input.idempotencyKey}`;
      // Serialize hotel-scoped key reuse even across different inquiry row locks.
      await transaction.execute(sql`select pg_advisory_xact_lock(hashtextextended(${`manual-sent:${row.inquiry.hotelId}:${storageKey}`}, 0))`);
      const [existing] = await transaction.select().from(deliveries)
        .where(and(eq(deliveries.hotelId, row.inquiry.hotelId), eq(deliveries.idempotencyKey, storageKey)))
        .limit(1);
      if (existing) {
        if (existing.inquiryId !== input.inquiryId || (existing.payload.offerId ?? existing.offerVersionId) !== input.offerId || existing.channel !== input.channel
          || existing.payload.language !== input.language || existing.payload.actorUserId !== input.userId || existing.payload.source !== "manual") throw errors.idempotencyConflict();
        return mapDelivery(existing);
      }
      const offers = await transaction.select().from(offerVersions).where(eq(offerVersions.inquiryId, input.inquiryId));
      if (!offers.length) return null;
      const offer = proposalHeads(offers).find(({ id }) => id === input.offerId);
      if (!offer) throw errors.offersChanged();
      if (!offerIsActive(offer, input.now) || row.inquiry.closedAt) return null;
      const recipient = input.channel === "email" ? row.inquiry.guestEmail : row.inquiry.guestPhone;
      if (!recipient) return null;
      const deliveryVersionId = offer.deliveryVersionId ?? offer.id;

      await transaction.update(deliveries).set({ state: "cancelled", updatedAt: input.now })
        .where(and(
          eq(deliveries.offerVersionId, deliveryVersionId),
          eq(deliveries.channel, input.channel),
          eq(deliveries.kind, "offer"),
          eq(deliveries.state, "scheduled"),
        ));
      const [created] = await transaction.insert(deliveries).values({
        hotelId: row.inquiry.hotelId,
        inquiryId: row.inquiry.id,
        offerVersionId: deliveryVersionId,
        kind: "offer",
        channel: input.channel,
        state: "provider_accepted",
        idempotencyKey: storageKey,
        recipient,
        payload: {
          schemaVersion: 1,
          source: "manual",
          offerId: offer.id,
          actorUserId: input.userId,
          confirmedAt: input.now.toISOString(),
          language: input.language,
        },
        attemptCount: 0,
        nextAttemptAt: input.now,
        providerMessageId: null,
        lastErrorCode: null,
        lastErrorMessage: null,
        processedAt: input.now,
      }).returning();
      if (created) await queueGuestReminder(transaction, mapDelivery(created), input.now);
      return created ? mapDelivery(created) : null;
    });
  }

  async dashboardPageForUser(userId: string, query: DashboardQuery): Promise<DashboardPageFacts | null> {
    // Keep the counts and page contents consistent while offers or deliveries change.
    return this.db.transaction(async (db) => {
      const [membership] = await db
        .select({ hotel: hotels })
        .from(hotelMembers)
        .innerJoin(hotels, eq(hotels.id, hotelMembers.hotelId))
        .where(and(eq(hotelMembers.userId, userId), isNull(hotels.deletedAt)))
        .limit(1);
      if (!membership) return null;
      const hotel = membership.hotel;
      const { latest, deliveryVersion, processingDeadline, status } = dashboardRequestStatus(db, hotel.id);
      const option = sql`${latest.snapshot}->'options'->coalesce(${latest.selectedOptionIndex}, 0)`;
      const todayStart = sql<Date>`date_trunc('day', now() at time zone ${hotel.timezone}) at time zone ${hotel.timezone}`;
      const rows = db.$with("dashboard_requests").as(db.select({
        id: inquiries.id,
        receivedToday: sql<boolean>`${inquiries.createdAt} >= ${todayStart}`.as("received_today"),
        createdAt: inquiries.createdAt,
        reservationNumber: inquiries.reservationNumber,
        roomEnquiryId: sql<string | null>`${inquiries.source}->>'roomEnquiryId'`.as("room_enquiry_id"),
        status: status.as("status"),
        processingDeadlineAt: processingDeadline.as("processing_deadline_at"),
        totalCents: sql<number>`case when jsonb_typeof(${option}->'totalCents') = 'number'
          then (${option}->>'totalCents')::numeric else 0 end`.as("total_cents"),
        searchText: sql<string>`concat_ws(' ', ${inquiries.guestName}, ${inquiries.guestEmail}, ${inquiries.guestPhone},
          coalesce(${inquiries.mealPlan}, ${inquiries.websiteMealPlan}), ${option}->>'roomName', ${inquiries.checkIn}, ${inquiries.checkOut},
          concat(${inquiries.checkOut} - ${inquiries.checkIn}, case when ${inquiries.checkOut} - ${inquiries.checkIn} = 1 then ' night' else ' nights' end),
          concat(coalesce((${inquiries.occupancies}->0->>'adults')::int, 1),
            case when coalesce((${inquiries.occupancies}->0->>'adults')::int, 1) = 1 then ' adult' else ' adults' end),
          concat(jsonb_array_length(coalesce(${inquiries.occupancies}->0->'childrenAges', '[]'::jsonb)),
            case when jsonb_array_length(coalesce(${inquiries.occupancies}->0->'childrenAges', '[]'::jsonb)) = 1 then ' child' else ' children' end), ${status},
          case ${status} when 'payment' then ${requestStatusLabels.payment}
            when 'completed' then ${`${requestStatusLabels.completed} ${translate("it", requestStatusLabels.completed)}`}
            when 'booked' then ${`${requestStatusLabels.booked} ${translate("it", requestStatusLabels.booked)}`}
            when 'cancelled' then ${`${requestStatusLabels.cancelled} ${translate("it", requestStatusLabels.cancelled)}`}
            when 'waiting' then ${requestStatusLabels.waiting}
            when 'attention' then ${`${requestStatusLabels.attention} Not delivered`}
            else ${requestStatusLabels.new} end)`.as("search_text"),
      }).from(inquiries).leftJoin(latest, eq(latest.inquiryId, inquiries.id))
        .leftJoin(deliveryVersion, eq(deliveryVersion.id, latest.deliveryVersionId))
        .where(and(eq(inquiries.hotelId, hotel.id), isNull(inquiries.requestsArchivedAt))));

      const reservationNumber = /^#?\s*0*(\d+)$/.exec(query.search)?.[1];
      const escapedSearch = query.search.replace(/[\\%_]/g, "\\$&");
      const scope = query.scope === "actions" ? inArray(rows.status, [...dashboardActionStatuses])
        : query.scope === "today" && !query.search ? eq(rows.receivedToday, true) : undefined;
      const matches = and(scope, query.status === "all" ? undefined : eq(rows.status, query.status),
        !query.search ? undefined : reservationNumber !== undefined
          ? or(sql`${rows.reservationNumber}::text = ${reservationNumber}`, sql`${rows.roomEnquiryId} = (
            select ${inquiries.id}::text from ${inquiries}
            where ${inquiries.hotelId} = ${hotel.id} and ${inquiries.reservationNumber}::text = ${reservationNumber}
          )`)
          : sql`${rows.searchText} ilike ${`%${escapedSearch}%`}`);
      const [totals] = await db.with(rows).select({
        hasRequests: sql<boolean>`count(*) > 0`,
        // Keep the daily metrics for existing clients. Status filter totals cover every date.
        total: sql<number>`count(*) filter (where ${rows.receivedToday})::int`,
        new: sql<number>`count(*) filter (where ${rows.status} = 'new')::int`,
        offerSent: sql<number>`count(*) filter (where ${rows.receivedToday} and ${rows.status} = 'waiting')::int`,
        requiresConfirmation: sql<number>`count(*) filter (where ${rows.status} = 'payment')::int`,
        requiresConfirmationTotalCents: sql<number>`coalesce(sum(${rows.totalCents}) filter (where ${rows.status} = 'payment'), 0)::float8`,
        needsAttention: sql<number>`count(*) filter (where ${rows.status} = 'attention')::int`,
        waitingForReply: sql<number>`count(*) filter (where ${rows.status} = 'waiting')::int`,
        waitingForPayment: sql<number>`count(*) filter (where ${rows.status} = 'completed')::int`,
        booked: sql<number>`count(*) filter (where ${rows.status} = 'booked')::int`,
        cancelled: sql<number>`count(*) filter (where ${rows.status} = 'cancelled')::int`,
        filteredTotal: sql<number>`count(*) filter (where ${matches ?? sql`true`})::int`,
        nextProcessingDeadlineAt: sql<Date | null>`min(${rows.processingDeadlineAt}) filter (where ${rows.status} = 'new')`,
        evaluatedAt: sql<Date>`now()`,
      }).from(rows);
      const { hasRequests, filteredTotal, nextProcessingDeadlineAt, evaluatedAt, ...counts } = totals!;
      const page = Math.min(query.page, Math.max(1, Math.ceil(filteredTotal / query.limit)));
      const order = query.sort === "asc" ? asc : desc;
      const pageRows = await db.with(rows).select({ inquiry: inquiries }).from(rows)
        .innerJoin(inquiries, eq(inquiries.id, rows.id)).where(matches)
        .orderBy(order(rows.createdAt), order(rows.id)).limit(query.limit).offset((page - 1) * query.limit);
      const ids = pageRows.map(({ inquiry }) => inquiry.id);
      const [offerRows, deliveryRows, paymentRows, removalRows] = ids.length === 0 ? [[], [], [], []] : await Promise.all([
        db.select().from(offerVersions).where(and(eq(offerVersions.hotelId, hotel.id), inArray(offerVersions.inquiryId, ids))),
        db.select().from(deliveries).where(and(eq(deliveries.hotelId, hotel.id), inArray(deliveries.inquiryId, ids))),
        db.select().from(depositPayments).where(inArray(depositPayments.inquiryId, ids)),
        db.select(inquiryDeletionCandidate()).from(inquiries).where(inArray(inquiries.id, ids)),
      ]);
      return { hotel: mapHotel(hotel), inquiries: pageRows.map(({ inquiry }) => mapInquiry(inquiry)),
        offers: offerRows.map(mapOffer), deliveries: deliveryRows.map(mapDelivery), depositPayments: paymentRows, counts, hasRequests,
        bulkArchiveIds: new Set(removalRows.filter(canArchiveRequest).map(({ id }) => id)),
        ...(offerRows.length ? { roomTranslations: await this.staffRoomTranslations(db, hotel.id) } : {}),
        pagination: { page, limit: query.limit, total: filteredTotal },
        nextProcessingDeadlineAt: nextProcessingDeadlineAt ? new Date(nextProcessingDeadlineAt) : null,
        evaluatedAt: new Date(evaluatedAt) };
    }, { isolationLevel: "repeatable read", accessMode: "read only" });
  }

  private async staffRoomTranslations(db: Pick<Database, "select">, hotelId: string) {
    const rows = await db.select({ id: rooms.id, nameTranslations: rooms.nameTranslations }).from(rooms)
      .where(and(eq(rooms.hotelId, hotelId), isNull(rooms.deletedAt)));
    return new Map(rows.map(({ id, nameTranslations }) => [id, nameTranslations]));
  }

  async dashboardFactsForUser(userId: string, inquiryIds?: string[]): Promise<DashboardFacts | null> {
    const [membership] = await this.db
      .select({ hotel: hotels })
      .from(hotelMembers)
      .innerJoin(hotels, eq(hotels.id, hotelMembers.hotelId))
      .where(and(eq(hotelMembers.userId, userId), isNull(hotels.deletedAt)))
      .limit(1);
    if (!membership) return null;
    const todayStart = sql<Date>`date_trunc('day', now() at time zone ${membership.hotel.timezone}) at time zone ${membership.hotel.timezone}`;
    const inquiryRows = await this.db
      .select()
      .from(inquiries)
      .where(and(eq(inquiries.hotelId, membership.hotel.id), inquiryIds
        ? inArray(inquiries.id, inquiryIds)
        : gte(inquiries.createdAt, todayStart)))
      .orderBy(desc(inquiries.createdAt))
      .limit(1_000);
    const foundIds = inquiryRows.map(({ id }) => id);
    const [offerRows, deliveryRows, paymentRows] = foundIds.length === 0
      ? [[], [], []]
      : await Promise.all([
          this.db.select().from(offerVersions).where(and(eq(offerVersions.hotelId, membership.hotel.id), inArray(offerVersions.inquiryId, foundIds))),
          this.db.select().from(deliveries).where(and(eq(deliveries.hotelId, membership.hotel.id), inArray(deliveries.inquiryId, foundIds))),
          this.db.select().from(depositPayments).where(inArray(depositPayments.inquiryId, foundIds)),
        ]);
    return {
      hotel: mapHotel(membership.hotel),
      inquiries: inquiryRows.map(mapInquiry),
      offers: offerRows.map(mapOffer),
      deliveries: deliveryRows.map(mapDelivery),
      depositPayments: paymentRows,
      ...(offerRows.length ? { roomTranslations: await this.staffRoomTranslations(this.db, membership.hotel.id) } : {}),
    };
  }
}

function throwRoomNumberConflict(error: unknown): never {
  const cause = error instanceof Error ? error.cause ?? error : error;
  if (typeof cause === "object" && cause && "code" in cause && cause.code === "23505"
    && "constraint_name" in cause && cause.constraint_name === "room_units_hotel_number_unique") {
    throw errors.roomNumberConflict();
  }
  throw error;
}

class PostgresInventoryRepository implements InventoryRepository {
  constructor(private readonly db: Database) {}

  async createRoomForUser(userId: string, input: RoomCreate): Promise<RoomProfile | null> {
    const hotelId = await this.findActiveHotelId(userId);
    if (!hotelId) return null;
    const rows = await this.db.insert(rooms).values({ hotelId, ...input }).returning().catch(throwRoomNumberConflict);
    return mapRoom(requireRow(rows, "create room"));
  }

  async copyRoomForUser(userId: string, roomId: string, input: RoomCopy): Promise<RoomProfile | null> {
    return this.db.transaction(async (transaction) => {
      const source = await this.findRoomRowForUser(transaction, userId, roomId);
      return source ? mapRoom(await this.copyRoomAndRates(transaction, source, input)) : null;
    }, { isolationLevel: "repeatable read" }).catch(throwRoomNumberConflict);
  }

  async importRoomGroupsForUser(userId: string, hotelName: string, groups: RoomRateGroupImport[]): Promise<RoomProfile[] | null> {
    try {
      return await this.db.transaction(async (transaction) => {
        const hotelId = await this.findActiveHotelId(userId, transaction);
        if (!hotelId) return null;
        const [hotel] = await transaction.select({ name: hotels.name }).from(hotels)
          .where(and(eq(hotels.id, hotelId), isNull(hotels.deletedAt))).for("update");
        if (!hotel) return null;
        if (hotel.name.toLowerCase() !== hotelName.toLowerCase()) throw errors.roomImportHotelMismatch();

        const existing = await transaction.select({ name: rooms.name, roomNumbers: rooms.roomNumbers }).from(rooms)
          .where(and(eq(rooms.hotelId, hotelId), isNull(rooms.deletedAt)));
        const names = new Set(existing.map(({ name }) => name.toLowerCase()));
        const numbers = new Set(existing.flatMap(({ roomNumbers }) => roomNumbers.map((number) => number.toLowerCase())));
        if (groups.some(({ source, copies }) => [source, ...copies].some(({ name, roomNumbers }) =>
          names.has(name.toLowerCase()) || roomNumbers.some((number) => numbers.has(number.toLowerCase()))))) throw errors.roomImportConflict();

        const added: RoomProfile[] = [];
        for (const { source, rates, copies } of groups) {
          const created = await transaction.insert(rooms).values({ hotelId, ...source }).returning();
          const room = requireRow(created, "import room category");
          await transaction.insert(ratePeriods).values(rates.map((rate) => ratePeriodValues(room.id, rate)));
          added.push(mapRoom(room));
          for (const copy of copies) added.push(mapRoom(await this.copyRoomAndRates(transaction, room, copy)));
        }
        return added;
      }).catch(throwRoomNumberConflict);
    } catch (error) {
      throwRateOverlap(error);
    }
  }

  private async copyRoomAndRates(
    db: Pick<Database, "insert" | "select">, source: typeof rooms.$inferSelect, input: RoomCopy,
  ) {
    const { id, deletedAt, createdAt, updatedAt, ...fields } = source;
    const copied = await db.insert(rooms).values({
      ...fields, name: input.name, nameTranslations: {}, roomNumbers: input.roomNumbers,
      roomCount: input.roomNumbers.length || source.roomCount,
      photoUrls: input.copyPhotos ? source.photoUrls : [],
    }).returning();
    const room = requireRow(copied, "copy room");

    await db.insert(ratePeriods).select(
      db.select({
        ...getTableColumns(ratePeriods),
        id: sql`gen_random_uuid()`.as("id"),
        roomId: sql`${room.id}::uuid`.as("room_id"),
        deletedAt: sql`null`.as("deleted_at"),
        createdAt: sql`now()`.as("created_at"),
        updatedAt: sql`now()`.as("updated_at"),
      }).from(ratePeriods)
        .where(and(eq(ratePeriods.roomId, id), isNull(ratePeriods.deletedAt))),
    );
    return room;
  }

  async listRoomsForUser(userId: string): Promise<RoomProfile[]> {
    const hotelId = await this.findActiveHotelId(userId);
    if (!hotelId) return [];
    const rows = await this.db
      .select()
      .from(rooms)
      .where(and(eq(rooms.hotelId, hotelId), isNull(rooms.deletedAt)))
      .orderBy(asc(rooms.name), asc(rooms.createdAt));
    return rows.map(mapRoom);
  }

  async findRoomForUser(userId: string, roomId: string, includeArchived = false): Promise<RoomProfile | null> {
    const row = await this.findRoomRowForUser(this.db, userId, roomId, includeArchived);
    if (!row) return null;
    return { ...mapRoom(row), ...(row.deletedAt ? { archived: true } : {}) };
  }

  async updateRoomNameTranslationsForUser(userId: string, input: RoomNameTranslationUpdate): Promise<RoomProfile[] | null> {
    return this.db.transaction(async (transaction) => {
      const hotelId = await this.findActiveHotelId(userId, transaction);
      if (!hotelId) return null;
      const names = new Map(input.names.map(({ roomId, name }) => [roomId, name]));
      const selected = await transaction.select().from(rooms)
        .where(and(eq(rooms.hotelId, hotelId), isNull(rooms.deletedAt), inArray(rooms.id, [...names.keys()])))
        .orderBy(asc(rooms.id)).for("update");
      if (selected.length !== names.size) return null;
      const updated = [];
      for (const room of selected) {
        const name = names.get(room.id);
        const nameTranslations = { ...room.nameTranslations };
        if (name == null) delete nameTranslations[input.language];
        else nameTranslations[input.language] = name;
        const rows = await transaction.update(rooms).set({ nameTranslations, updatedAt: new Date() })
          .where(eq(rooms.id, room.id)).returning();
        updated.push(mapRoom(requireRow(rows, "update room translation")));
      }
      return updated;
    });
  }

  async updateRoomForUser(userId: string, roomId: string, input: RoomUpdate): Promise<RoomProfile | null> {
    const current = await this.findRoomForUser(userId, roomId);
    if (!current) return null;
    const rows = await this.db
      .update(rooms)
      .set({ ...input, updatedAt: new Date() })
      .where(and(eq(rooms.id, roomId), eq(rooms.hotelId, current.hotelId), isNull(rooms.deletedAt)))
      .returning().catch(throwRoomNumberConflict);
    const row = rows[0];
    return row ? mapRoom(row) : null;
  }

  async softDeleteRoomForUser(userId: string, roomId: string): Promise<boolean> {
    const current = await this.findRoomForUser(userId, roomId);
    if (!current) return false;
    const rows = await this.db
      .update(rooms)
      .set({ active: false, deletedAt: new Date(), updatedAt: new Date() })
      .where(and(eq(rooms.id, roomId), eq(rooms.hotelId, current.hotelId), isNull(rooms.deletedAt)))
      .returning({ id: rooms.id });
    return rows.length === 1;
  }

  async createRatePeriodForUser(
    userId: string,
    roomId: string,
    input: RatePeriodCreate,
  ): Promise<RatePeriodProfile | null> {
    const rates = await this.createRatePeriodsForUser(userId, roomId, [input]);
    return rates?.[0] ?? null;
  }

  async createRatePeriodsForUser(
    userId: string,
    roomId: string,
    inputs: RatePeriodCreate[],
  ): Promise<RatePeriodProfile[] | null> {
    const room = await this.findRoomForUser(userId, roomId);
    if (!room) return null;
    try {
      const rows = await this.db
        .insert(ratePeriods)
        .values(inputs.map((input) => ratePeriodValues(roomId, input)))
        .returning();
      return rows.map((row) => mapRatePeriod(row, room.hotelId));
    } catch (error) {
      throwRateOverlap(error);
    }
  }

  async listRatePeriodsForUser(userId: string, roomId: string): Promise<RatePeriodProfile[] | null> {
    const room = await this.findRoomForUser(userId, roomId);
    if (!room) return null;
    const rows = await this.db
      .select()
      .from(ratePeriods)
      .where(and(eq(ratePeriods.roomId, roomId), isNull(ratePeriods.deletedAt)))
      .orderBy(asc(ratePeriods.planKey), asc(ratePeriods.startDate));
    return rows.map((row) => mapRatePeriod(row, room.hotelId));
  }

  async findRatePeriodForUser(
    userId: string,
    roomId: string,
    ratePeriodId: string,
  ): Promise<RatePeriodProfile | null> {
    const room = await this.findRoomForUser(userId, roomId);
    if (!room) return null;
    const [row] = await this.db
      .select()
      .from(ratePeriods)
      .where(
        and(
          eq(ratePeriods.id, ratePeriodId),
          eq(ratePeriods.roomId, roomId),
          isNull(ratePeriods.deletedAt),
        ),
      )
      .limit(1);
    return row ? mapRatePeriod(row, room.hotelId) : null;
  }

  async updateRatePeriodForUser(
    userId: string,
    roomId: string,
    ratePeriodId: string,
    input: RatePeriodUpdate,
  ): Promise<RatePeriodProfile | null> {
    const current = await this.findRatePeriodForUser(userId, roomId, ratePeriodId);
    if (!current) return null;
    const values = {
      ...(input.planCode === undefined ? {} : { planKey: input.planCode }),
      ...(input.planName === undefined ? {} : { planName: input.planName }),
      ...(input.mealPlan === undefined ? {} : { mealPlan: input.mealPlan }),
      ...(input.start === undefined ? {} : { startDate: input.start }),
      ...(input.endExclusive === undefined ? {} : { endDateExclusive: input.endExclusive }),
      ...(input.nightlyBaseCents === undefined ? {} : { nightlyPriceCents: input.nightlyBaseCents }),
      ...(input.weeklyPrices === undefined ? {} : { weeklyPrices: input.weeklyPrices }),
      ...(input.packagePricing === undefined ? {} : { packagePricing: input.packagePricing }),
      ...(input.currency === undefined ? {} : { currency: input.currency }),
      ...(input.includedAdults === undefined ? {} : { includedAdults: input.includedAdults }),
      ...(input.includedChildren === undefined ? {} : { includedChildren: input.includedChildren }),
      ...(input.extraAdultCents === undefined ? {} : { extraAdultCents: input.extraAdultCents }),
      ...(input.extraChildCents === undefined ? {} : { extraChildCents: input.extraChildCents }),
      ...(input.boardAdultCents === undefined ? {} : { boardAdultCents: input.boardAdultCents }),
      ...(input.boardChildCents === undefined ? {} : { boardChildCents: input.boardChildCents }),
      ...(input.maxChildAge === undefined ? {} : { childMaxAge: input.maxChildAge }),
      ...(input.minNights === undefined ? {} : { minimumNights: input.minNights }),
      ...(input.active === undefined ? {} : { active: input.active }),
      updatedAt: new Date(),
    };
    try {
      const rows = await this.db
        .update(ratePeriods)
        .set(values)
        .where(
          and(
            eq(ratePeriods.id, ratePeriodId),
            eq(ratePeriods.roomId, roomId),
            isNull(ratePeriods.deletedAt),
          ),
        )
        .returning();
      const row = rows[0];
      return row ? mapRatePeriod(row, current.hotelId) : null;
    } catch (error) {
      throwRateOverlap(error);
    }
  }

  async softDeleteRatePeriodForUser(userId: string, roomId: string, ratePeriodId: string): Promise<boolean> {
    const current = await this.findRatePeriodForUser(userId, roomId, ratePeriodId);
    if (!current) return false;
    const rows = await this.db
      .update(ratePeriods)
      .set({ active: false, deletedAt: new Date(), updatedAt: new Date() })
      .where(
        and(
          eq(ratePeriods.id, ratePeriodId),
          eq(ratePeriods.roomId, roomId),
          isNull(ratePeriods.deletedAt),
        ),
      )
      .returning({ id: ratePeriods.id });
    return rows.length === 1;
  }

  async findRateOverlapsForUser(input: {
    userId: string;
    roomId: string;
    planCode: string;
    mealPlan: MealPlan;
    start: string;
    endExclusive: string;
    excludeRatePeriodId?: string;
  }) {
    const room = await this.findRoomForUser(input.userId, input.roomId);
    if (!room) return null;
    const conditions = [
      eq(ratePeriods.roomId, input.roomId),
      eq(ratePeriods.planKey, input.planCode),
      eq(ratePeriods.mealPlan, input.mealPlan),
      eq(ratePeriods.active, true),
      isNull(ratePeriods.deletedAt),
      lt(ratePeriods.startDate, input.endExclusive),
      gt(ratePeriods.endDateExclusive, input.start),
    ];
    if (input.excludeRatePeriodId) conditions.push(ne(ratePeriods.id, input.excludeRatePeriodId));
    return this.db
      .select({ id: ratePeriods.id, start: ratePeriods.startDate, endExclusive: ratePeriods.endDateExclusive })
      .from(ratePeriods)
      .where(and(...conditions))
      .orderBy(asc(ratePeriods.startDate));
  }

  private async findRoomRowForUser(db: Pick<Database, "select">, userId: string, roomId: string, includeArchived = false) {
    const hotelId = await this.findActiveHotelId(userId, db);
    if (!hotelId) return null;
    const [row] = await db
      .select()
      .from(rooms)
      .where(and(eq(rooms.id, roomId), eq(rooms.hotelId, hotelId), includeArchived ? undefined : isNull(rooms.deletedAt)))
      .limit(1);
    return row ?? null;
  }

  private async findActiveHotelId(userId: string, db: Pick<Database, "select"> = this.db): Promise<string | null> {
    const [row] = await db
      .select({ id: hotels.id })
      .from(hotelMembers)
      .innerJoin(hotels, eq(hotels.id, hotelMembers.hotelId))
      .where(and(eq(hotelMembers.userId, userId), isNull(hotels.deletedAt)))
      .limit(1);
    return row?.id ?? null;
  }
}

// Bound dedicated mail sessions without consuming the main application pool.
const mailLockSlots = new WeakMap<object, { active: number; waiting: Array<() => void> }>();

async function acquireMailLockSlot(db: Database): Promise<() => void> {
  const max = db.$client.options.max;
  const limit = Math.max(1, Math.floor(max / 2));
  let slots = mailLockSlots.get(db);
  if (!slots) { slots = { active: 0, waiting: [] }; mailLockSlots.set(db, slots); }
  if (slots.active >= limit) await new Promise<void>((resolve) => slots!.waiting.push(resolve));
  else slots.active += 1;
  return () => {
    const next = slots!.waiting.shift();
    if (next) next();
    else slots!.active -= 1;
  };
}

class PostgresChannelRepository implements ChannelRepository {
  constructor(private readonly db: Database, private readonly mailLockHotelId?: string, private readonly mailSignal?: AbortSignal) {}

  mailConnectionSignal() { return this.mailSignal; }

  private assertMailScope(hotelId: string) {
    this.mailSignal?.throwIfAborted();
    if (this.mailLockHotelId && this.mailLockHotelId !== hotelId) throw new Error("MAIL_LOCK_SCOPE_MISMATCH");
  }

  async withMailConnectionLock<T>(hotelId: string, work: (repository: ChannelRepository) => Promise<T>): Promise<T> {
    this.assertMailScope(hotelId);
    if (this.mailLockHotelId) return work(this);
    const deadline = Date.now() + 30_000;
    while (true) {
      const releaseSlot = await acquireMailLockSlot(this.db);
      const controller = new AbortController();
      // A full dedicated client supports Drizzle transactions; a reserved Sql
      // does not. All writes commit here before send and cannot reconnect after
      // lock loss. Closing this client releases its session lock unconditionally.
      let dedicated: ReturnType<typeof createMailDatabase>;
      try {
        dedicated = createMailDatabase(this.db, () => {
          controller.abort(new MailConnectionLostError());
          void dedicated.client.end({ timeout: 0 }).catch(() => undefined);
        });
      } catch (error) { releaseSlot(); throw error; }
      const client = dedicated.client;
      try {
        const [row] = await client`select pg_try_advisory_lock(hashtextextended(${`hotel-mail:${hotelId}`}, 0)) as acquired`;
        if (row?.acquired) {
          const repository = new PostgresChannelRepository(dedicated.db, hotelId, controller.signal);
          return await work(repository);
        }
      } finally {
        // Business outcome is authoritative even if final socket cleanup fails.
        // Never return this session (possibly still locked) to a shared pool.
        controller.abort(new MailConnectionLostError());
        try { await client.end({ timeout: 1 }); } catch { /* dedicated client is ending */ }
        releaseSlot();
      }
      if (Date.now() >= deadline) throw new MailConnectionBusyError();
      await new Promise((resolve) => setTimeout(resolve, 25));
    }
  }

  async listConnectionsForHotel(hotelId: string): Promise<ConnectionRecord[]> {
    this.assertMailScope(hotelId);
    const rows = await this.db.select().from(connections).where(eq(connections.hotelId, hotelId)).orderBy(asc(connections.kind));
    return rows.map(mapConnection);
  }

  async findMessageSettingsForUser(userId: string): Promise<MessageSettings | null> {
    const hotelId = await this.findActiveHotelId(userId);
    if (!hotelId) return null;
    const [row] = await this.db
      .select()
      .from(hotelMessageSettings)
      .where(eq(hotelMessageSettings.hotelId, hotelId))
      .limit(1);
    return row ? mapMessageSettings(row) : null;
  }

  async upsertMessageSettingsForUser(
    userId: string,
    input: MessageSettingsUpdate,
  ): Promise<MessageSettings | null> {
    const hotelId = await this.findActiveHotelId(userId);
    if (!hotelId) return null;
    const rows = await this.db
      .insert(hotelMessageSettings)
      .values({ hotelId, ...input })
      .onConflictDoUpdate({
        target: hotelMessageSettings.hotelId,
        set: { ...input, updatedAt: new Date() },
      })
      .returning();
    return rows[0] ? mapMessageSettings(rows[0]) : null;
  }

  async listConnectionsForUser(userId: string): Promise<ConnectionRecord[] | null> {
    const hotelId = await this.findActiveHotelId(userId);
    return hotelId ? this.listConnectionsForHotel(hotelId) : null;
  }

  async findConnectionForUser(
    userId: string,
    kind: ConnectionRecord["kind"],
  ): Promise<ConnectionRecord | null> {
    const hotelId = await this.findActiveHotelId(userId);
    if (!hotelId) return null;
    const [row] = await this.db
      .select()
      .from(connections)
      .where(and(eq(connections.hotelId, hotelId), eq(connections.kind, kind)))
      .limit(1);
    return row ? mapConnection(row) : null;
  }

  async configureMailForUser(input: { userId: string; kind: "smtp"; encryptedCredentials: string; metadata: Record<string, unknown> }) {
    const hotelId = await this.findActiveHotelId(input.userId);
    if (!hotelId) return null;
    return this.activateMailConnectionForHotel({ ...input, hotelId, lastCheckedAt: new Date(), lastErrorCode: null });
  }

  async activateMailConnectionForHotel(input: Parameters<ChannelRepository["activateMailConnectionForHotel"]>[0]) {
    this.assertMailScope(input.hotelId);
    if (!this.mailLockHotelId) return this.withMailConnectionLock(input.hotelId, (repository) => repository.activateMailConnectionForHotel(input));
    return this.db.transaction(async (transaction) => {
      // Serialize provider switches per hotel, including the first connection.
      const [hotel] = await transaction.select({ id: hotels.id }).from(hotels)
        .where(and(eq(hotels.id, input.hotelId), isNull(hotels.deletedAt))).for("update");
      if (!hotel) return null;
      this.assertMailScope(input.hotelId);
      if (input.expectedOAuthAttemptId !== undefined) {
        const [current] = await transaction.select().from(connections).where(and(eq(connections.hotelId, input.hotelId), eq(connections.kind, input.kind)));
        if (current?.state !== "connecting" || current.metadata.oauthAttemptId !== input.expectedOAuthAttemptId) return null;
      }
      this.assertMailScope(input.hotelId);
      await transaction.update(connections).set({
        state: "disconnected", encryptedCredentials: null, lastCheckedAt: input.lastCheckedAt,
        lastErrorCode: null, updatedAt: input.lastCheckedAt,
      }).where(and(eq(connections.hotelId, input.hotelId), inArray(connections.kind, [...mailKinds]), ne(connections.kind, input.kind)));
      const values = {
        state: "connected" as const, encryptedCredentials: input.encryptedCredentials, metadata: { ...input.metadata, mailGeneration: randomUUID(), oauthAttemptId: null },
        lastCheckedAt: input.lastCheckedAt, lastErrorCode: null, updatedAt: input.lastCheckedAt,
      };
      this.assertMailScope(input.hotelId);
      const [row] = await transaction.insert(connections).values({ hotelId: input.hotelId, kind: input.kind, ...values })
        .onConflictDoUpdate({ target: [connections.hotelId, connections.kind], set: values }).returning();
      return row ? mapConnection(row) : null;
    });
  }

  async beginMailOAuthForUser(input: { userId: string; kind: "google" | "microsoft"; nonceHash: string; expiresAt: Date; metadata: Record<string, unknown> }) {
    const hotelId = await this.findActiveHotelId(input.userId); if (!hotelId) return null;
    this.assertMailScope(hotelId);
    if (!this.mailLockHotelId) return this.withMailConnectionLock(hotelId, (repository) => repository.beginMailOAuthForUser(input));
    const metadata = { ...input.metadata, oauthAttemptId: input.nonceHash, oauthNonceHash: input.nonceHash, oauthExpiresAt: input.expiresAt.toISOString() };
    const rows = await this.db.insert(connections).values({ hotelId, kind: input.kind, state: "connecting", metadata }).onConflictDoUpdate({ target: [connections.hotelId, connections.kind], set: { state: "connecting", metadata, lastCheckedAt: null, lastErrorCode: null, updatedAt: new Date() } }).returning();
    return rows[0] ? { hotelId, connection: mapConnection(rows[0]) } : null;
  }

  async consumeMailOAuthState(input: { hotelId: string; kind: "google" | "microsoft"; nonceHash: string; now: Date }) {
    this.assertMailScope(input.hotelId);
    if (!this.mailLockHotelId) return this.withMailConnectionLock(input.hotelId, (repository) => repository.consumeMailOAuthState(input));
    const [current] = await this.db.select().from(connections).where(and(eq(connections.hotelId, input.hotelId), eq(connections.kind, input.kind))).limit(1);
    if (!current || current.state !== "connecting" || current.metadata.oauthNonceHash !== input.nonceHash || typeof current.metadata.oauthExpiresAt !== "string" || new Date(current.metadata.oauthExpiresAt) <= input.now) return null;
    const rows = await this.db.update(connections).set({ state: "connecting", metadata: { ...current.metadata, oauthNonceHash: null, oauthExpiresAt: null, authorizationReceivedAt: input.now.toISOString() }, lastCheckedAt: input.now, lastErrorCode: "TOKEN_EXCHANGE_PENDING", updatedAt: input.now }).where(and(eq(connections.id, current.id), eq(connections.state, "connecting"), sql`${connections.metadata}->>'oauthNonceHash' = ${input.nonceHash}`)).returning();
    return rows[0] ? mapConnection(rows[0]) : null;
  }

  async configureWahaForUser(input: {
    userId: string;
    encryptedCredentials: string;
    metadata: Record<string, unknown>;
  }): Promise<ConnectionRecord | null> {
    const hotelId = await this.findActiveHotelId(input.userId);
    if (!hotelId) return null;
    const rows = await this.db
      .insert(connections)
      .values({
        hotelId,
        kind: "waha",
        state: "disconnected",
        encryptedCredentials: input.encryptedCredentials,
        metadata: input.metadata,
        lastCheckedAt: null,
        lastErrorCode: null,
      })
      .onConflictDoUpdate({
        target: [connections.hotelId, connections.kind],
        set: {
          state: "disconnected",
          encryptedCredentials: input.encryptedCredentials,
          metadata: input.metadata,
          lastCheckedAt: null,
          lastErrorCode: null,
          updatedAt: new Date(),
        },
      })
      .returning();
    return rows[0] ? mapConnection(rows[0]) : null;
  }

  async beginGoogleOAuthForUser(input: {
    userId: string;
    nonceHash: string;
    expiresAt: Date;
  }): Promise<{ hotelId: string; connection: ConnectionRecord } | null> {
    const hotelId = await this.findActiveHotelId(input.userId);
    if (!hotelId) return null;
    this.assertMailScope(hotelId);
    if (!this.mailLockHotelId) return this.withMailConnectionLock(hotelId, (repository) => repository.beginGoogleOAuthForUser(input));
    const metadata = {
      oauthAttemptId: input.nonceHash,
      oauthNonceHash: input.nonceHash,
      oauthExpiresAt: input.expiresAt.toISOString(),
    };
    const rows = await this.db
      .insert(connections)
      .values({ hotelId, kind: "google", state: "connecting", metadata })
      .onConflictDoUpdate({
        target: [connections.hotelId, connections.kind],
        set: {
          state: "connecting",
          metadata,
          lastCheckedAt: null,
          lastErrorCode: null,
          updatedAt: new Date(),
        },
      })
      .returning();
    const row = rows[0];
    return row ? { hotelId, connection: mapConnection(row) } : null;
  }

  async consumeGoogleOAuthState(input: {
    hotelId: string;
    nonceHash: string;
    now: Date;
  }): Promise<ConnectionRecord | null> {
    this.assertMailScope(input.hotelId);
    if (!this.mailLockHotelId) return this.withMailConnectionLock(input.hotelId, (repository) => repository.consumeGoogleOAuthState(input));
    const [current] = await this.db
      .select()
      .from(connections)
      .where(and(eq(connections.hotelId, input.hotelId), eq(connections.kind, "google")))
      .limit(1);
    if (!current || current.state !== "connecting") return null;
    const expiresAt = current.metadata.oauthExpiresAt;
    if (
      current.metadata.oauthNonceHash !== input.nonceHash ||
      typeof expiresAt !== "string" ||
      new Date(expiresAt) <= input.now
    ) {
      return null;
    }
    const {
      oauthNonceHash: _oauthNonceHash,
      oauthExpiresAt: _oauthExpiresAt,
      ...metadata
    } = current.metadata;
    const rows = await this.db
      .update(connections)
      .set({
        state: "connecting",
        metadata: { ...metadata, authorizationReceivedAt: input.now.toISOString() },
        lastCheckedAt: input.now,
        lastErrorCode: "TOKEN_EXCHANGE_PENDING",
        updatedAt: input.now,
      })
      .where(
        and(
          eq(connections.id, current.id),
          eq(connections.state, "connecting"),
          sql`${connections.metadata}->>'oauthNonceHash' = ${input.nonceHash}`,
        ),
      )
      .returning();
    return rows[0] ? mapConnection(rows[0]) : null;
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
    const rows = await this.db
      .update(connections)
      .set({
        state: input.state,
        ...(input.encryptedCredentials === undefined ? {} : { encryptedCredentials: input.encryptedCredentials }),
        ...(input.metadata === undefined ? {} : { metadata: input.metadata }),
        lastCheckedAt: input.lastCheckedAt,
        lastErrorCode: input.lastErrorCode,
        updatedAt: input.lastCheckedAt,
      })
      .where(and(
        eq(connections.hotelId, input.hotelId), eq(connections.kind, input.kind),
        ...(input.expectedOAuthAttemptId === undefined ? [] : [
          eq(connections.state, "connecting"), sql`${connections.metadata}->>'oauthAttemptId' = ${input.expectedOAuthAttemptId}`,
        ]),
        ...(input.expectedEncryptedCredentials === undefined ? [] : [
          eq(connections.encryptedCredentials, input.expectedEncryptedCredentials),
          eq(connections.state, "connected"),
        ]),
      ))
      .returning();
    return rows[0] ? mapConnection(rows[0]) : null;
  }

  private async findActiveHotelId(userId: string): Promise<string | null> {
    const [row] = await this.db
      .select({ id: hotels.id })
      .from(hotelMembers)
      .innerJoin(hotels, eq(hotels.id, hotelMembers.hotelId))
      .where(and(eq(hotelMembers.userId, userId), isNull(hotels.deletedAt)))
      .limit(1);
    if (row) this.assertMailScope(row.id);
    return row?.id ?? null;
  }
}

class PostgresPlatformAdminRepository implements PlatformAdminRepository {
  constructor(private readonly db: Database) {}

  async listWhatsAppSupportRecords(): Promise<WhatsAppSupportRecord[]> {
    const [hotelRows, connectionRows, successRows, failureRows] = await Promise.all([
      this.db.select().from(hotels).where(isNull(hotels.deletedAt)).orderBy(asc(hotels.name)),
      this.db.select().from(connections).where(eq(connections.kind, "waha")),
      this.db
        .selectDistinctOn([deliveries.hotelId], {
          hotelId: deliveries.hotelId,
          processedAt: deliveries.processedAt,
          updatedAt: deliveries.updatedAt,
        })
        .from(deliveries)
        .where(and(eq(deliveries.channel, "whatsapp"), inArray(deliveries.state, ["provider_accepted", "delivered"])))
        .orderBy(deliveries.hotelId, desc(deliveries.updatedAt)),
      this.db
        .selectDistinctOn([deliveries.hotelId], {
          hotelId: deliveries.hotelId,
          processedAt: deliveries.processedAt,
          updatedAt: deliveries.updatedAt,
          lastErrorCode: deliveries.lastErrorCode,
        })
        .from(deliveries)
        .where(and(eq(deliveries.channel, "whatsapp"), inArray(deliveries.state, ["failed", "unknown"])))
        .orderBy(deliveries.hotelId, desc(deliveries.updatedAt)),
    ]);
    const connectionByHotel = new Map(connectionRows.map((row) => [row.hotelId, mapConnection(row)]));
    const successByHotel = new Map(successRows.map((row) => [row.hotelId, row.processedAt ?? row.updatedAt]));
    const failureByHotel = new Map(failureRows.map((row) => [row.hotelId, row]));
    return hotelRows.map((row) => {
      const failure = failureByHotel.get(row.id);
      return {
        hotel: {
          id: row.id,
          name: row.name,
          city: row.city,
          email: row.email,
          phone: row.phone,
        },
        connection: connectionByHotel.get(row.id) ?? null,
        lastSuccessfulMessageAt: successByHotel.get(row.id) ?? null,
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
    const [row] = await this.db
      .update(connections)
      .set({
        state: input.state,
        metadata: input.metadata,
        lastCheckedAt: input.lastCheckedAt,
        lastErrorCode: input.lastErrorCode,
        updatedAt: input.lastCheckedAt,
      })
      .where(and(eq(connections.hotelId, input.hotelId), eq(connections.kind, "waha")))
      .returning();
    return row ? mapConnection(row) : null;
  }
}

class PostgresDeliveryWorkerRepository implements DeliveryWorkerRepository {
  constructor(private readonly db: Database) {}

  listRoomTitleCatalogue(hotelId: string) {
    return this.db.select({ id: rooms.id, amenities: rooms.amenities }).from(rooms)
      .where(and(eq(rooms.hotelId, hotelId), eq(rooms.active, true), isNull(rooms.deletedAt)));
  }

  async claimNextDelivery(now: Date): Promise<ClaimedDelivery | null> {
    return this.db.transaction(async (transaction) => {
      const proposal = alias(deliveries, "proposal_delivery");
      // Check all proposal channels for the same inquiry before claiming its fallback email.
      // A sent or possibly sent proposal takes precedence over one still awaiting a result.
      const proposalOutcome = transaction.select({ state: proposal.state })
        .from(proposal)
        .where(and(
          eq(deliveries.kind, INQUIRY_CONFIRMATION_KIND),
          eq(proposal.inquiryId, deliveries.inquiryId),
          eq(proposal.hotelId, deliveries.hotelId),
          eq(proposal.kind, "offer"),
          inArray(proposal.channel, ["email", "whatsapp"]),
          inArray(proposal.state, [...PENDING_PROPOSAL_DELIVERY_STATES, ...CONFIRMATION_SUPPRESSED_BY_PROPOSAL_STATES]),
        ))
        .orderBy(desc(inArray(proposal.state, CONFIRMATION_SUPPRESSED_BY_PROPOSAL_STATES)))
        .limit(1)
        .as("proposal_outcome");
      const [candidate] = await transaction
        .select({ id: deliveries.id, proposalState: proposalOutcome.state })
        .from(deliveries)
        .leftJoinLateral(proposalOutcome, sql`true`)
        .where(
          and(
            eq(deliveries.state, "scheduled"),
            lte(deliveries.nextAttemptAt, now),
            or(
              and(eq(deliveries.kind, INQUIRY_CONFIRMATION_KIND), eq(deliveries.channel, "email"),
                or(isNull(proposalOutcome.state), inArray(proposalOutcome.state, CONFIRMATION_SUPPRESSED_BY_PROPOSAL_STATES))),
              and(inArray(deliveries.kind, [PAYMENT_LINK_KIND, OFFER_REMINDER_KIND, PAYMENT_REMINDER_KIND]),
                inArray(deliveries.channel, ["email", "whatsapp"])),
              and(inArray(deliveries.kind, [HOTEL_PAYMENT_NOTICE_KIND, LEGACY_BANK_TRANSFER_CONFIRMATION_KIND]), eq(deliveries.channel, "email")),
              and(
                eq(deliveries.kind, "offer"),
                inArray(deliveries.channel, ["email", "whatsapp"]),
                // A processing attempt may have scheduled a retry after a manual send.
                sql`not exists (select 1 from deliveries manual_confirmation
                  where manual_confirmation.hotel_id = ${deliveries.hotelId}
                    and manual_confirmation.offer_version_id = ${deliveries.offerVersionId}
                    and manual_confirmation.channel = ${deliveries.channel}
                    and manual_confirmation.payload->>'source' = 'manual'
                    and manual_confirmation.state in ('provider_accepted', 'delivered'))`,
              ),
            ),
          ),
        )
        .orderBy(asc(deliveries.nextAttemptAt), asc(deliveries.createdAt))
        .limit(1)
        .for("update", { of: deliveries, skipLocked: true });
      if (!candidate) return null;

      const [claimed] = await transaction
        .update(deliveries)
        .set({ state: "processing", updatedAt: now })
        .where(and(eq(deliveries.id, candidate.id), eq(deliveries.state, "scheduled")))
        .returning();
      if (!claimed) return null;

      const confirmation = claimed.kind === INQUIRY_CONFIRMATION_KIND;
      const reminder = isGuestReminder(claimed.kind);
      const [offer, inquiry, hotel, settings, connectionRows, expirations, payment] = await Promise.all([
        claimed.offerVersionId ? offerForDelivery(transaction, claimed.offerVersionId) : Promise.resolve(null),
        claimed.kind !== "offer" && claimed.inquiryId
          ? transaction
              .select()
              .from(inquiries)
              .where(and(eq(inquiries.id, claimed.inquiryId), eq(inquiries.hotelId, claimed.hotelId)))
              .limit(1)
              .then((rows) => rows[0] ?? null)
          : Promise.resolve(null),
        transaction
          .select()
          .from(hotels)
          .where(and(eq(hotels.id, claimed.hotelId), isNull(hotels.deletedAt)))
          .limit(1)
          .then((rows) => rows[0] ?? null),
        confirmation
          ? Promise.resolve(null)
          : transaction
              .select()
              .from(hotelMessageSettings)
              .where(eq(hotelMessageSettings.hotelId, claimed.hotelId))
              .limit(1)
              .then((rows) => rows[0] ?? null),
        transaction
          .select()
          .from(connections)
          .where(
            and(
              eq(connections.hotelId, claimed.hotelId),
              claimed.channel === "email" ? inArray(connections.kind, ["google", "microsoft", "smtp"]) : eq(connections.kind, "waha"),
            ),
          ),
        reminder ? hotelExpirations(transaction, claimed.hotelId) : null,
        (claimed.kind === PAYMENT_LINK_KIND || claimed.kind === PAYMENT_REMINDER_KIND) && claimed.inquiryId
          ? transaction.select().from(depositPayments).where(eq(depositPayments.inquiryId, claimed.inquiryId)).then(([row]) => row ?? null)
          : null,
      ]);

      const mappedInquiry = inquiry ? mapInquiry(inquiry) : null;
      const depositMessage = claimed.kind === PAYMENT_LINK_KIND || claimed.kind === PAYMENT_REMINDER_KIND;
      const canonical = depositMessage && offer ? await storedOfferUrl(transaction, offer) : undefined;
      return {
        delivery: mapDelivery(canonical ? { ...claimed, payload: { ...claimed.payload, urlCiphertext: canonical } } : claimed),
        migrationTesting: hotel?.migrationTesting ?? null,
        suppressConfirmation: candidate.proposalState !== null && CONFIRMATION_SUPPRESSED_BY_PROPOSAL_STATES.includes(candidate.proposalState),
        suppressReminder: expirations !== null && reminderSuppressed(claimed, expirations, mappedInquiry, offer ?? null, payment, now),
        payment,
        offer: offer ? mapOffer(offer) : null,
        inquiry: mappedInquiry,
        hotel: hotel ? mapHotel(hotel) : null,
        settings: settings ? mapMessageSettings(settings) : null,
        connection: claimed.channel === "email"
          ? selectMailConnection(connectionRows.map(mapConnection)).connection
          : connectionRows[0] ? mapConnection(connectionRows[0]) : null,
      };
    });
  }

  async settleClaimedDelivery(input: Parameters<DeliveryWorkerRepository["settleClaimedDelivery"]>[0]): Promise<boolean> {
    return this.db.transaction(async (transaction) => {
      const [delivery] = await transaction.select()
        .from(deliveries).where(eq(deliveries.id, input.deliveryId));
      const linkInquiryId = delivery?.kind === PAYMENT_LINK_KIND ? delivery.inquiryId : null;
      const retryOfferId = input.state === "scheduled" && delivery?.kind === "offer" ? delivery.offerVersionId : null;
      const lockedInquiryId = retryOfferId ? delivery?.inquiryId : linkInquiryId;
      const [inquiry] = lockedInquiryId
        ? await transaction.select({ closedAt: inquiries.closedAt }).from(inquiries).where(eq(inquiries.id, lockedInquiryId)).for("update")
        : [];
      // Check after taking the reservation lock so acceptance, edits and revocation also cover retries.
      const retryOffer = retryOfferId ? await offerForDelivery(transaction, retryOfferId) : null;
      const state = input.state === "scheduled" && ((linkInquiryId && inquiry?.closedAt && !delivery?.payload.renewed) || (retryOfferId && (!retryOffer || !offerIsActive(retryOffer, input.now))))
        ? "cancelled" : input.state;
      const sentMessage = state === "provider_accepted" && delivery && input.sentMessage
        ? { ...input.sentMessage, sentAt: (input.processedAt ?? input.now).toISOString() } : null;
      const rows = await transaction.update(deliveries)
        .set({
          state,
          attemptCount: input.attemptCount,
          nextAttemptAt: input.nextAttemptAt,
          providerMessageId: input.providerMessageId,
          lastErrorCode: input.lastErrorCode,
          lastErrorMessage: input.lastErrorMessage,
          processedAt: input.processedAt,
          ...(delivery && sentMessage ? { payload: { ...delivery.payload, sentMessages: [...sentMessagesForDelivery(delivery), sentMessage] } } : {}),
          updatedAt: input.now,
        })
        .where(and(eq(deliveries.id, input.deliveryId), eq(deliveries.state, "processing")))
        .returning();
      if (!rows[0]) return false;
      if (state === "provider_accepted") await queueGuestReminder(transaction, mapDelivery(rows[0]), input.now);
      if (linkInquiryId && input.state === "provider_accepted") {
        await transaction.update(inquiries).set({ closedAt: input.now, updatedAt: input.now }).where(and(
          eq(inquiries.id, linkInquiryId), isNull(inquiries.closedAt),
          sql`not exists (select 1 from deliveries where inquiry_id = ${linkInquiryId}
            and kind = ${PAYMENT_LINK_KIND} and state not in ('provider_accepted', 'delivered'))`,
        ));
      }
      return true;
    });
  }
}

class PostgresNotificationRepository implements NotificationRepository {
  constructor(private readonly db: Database) {}

  async findPreferencesForUser(userId: string) {
    const [user] = await this.db
      .select({ id: users.id, email: users.email, displayName: users.displayName, uiLanguage: users.uiLanguage })
      .from(users)
      .where(eq(users.id, userId))
      .limit(1);
    if (!user) return null;
    const [preferenceRows, deviceRows] = await Promise.all([
      this.db.select().from(notificationPreferences).where(eq(notificationPreferences.userId, userId)).limit(1),
      this.db.select().from(pushDevices).where(and(eq(pushDevices.userId, userId), eq(pushDevices.active, true))).orderBy(desc(pushDevices.lastRegisteredAt)),
    ]);
    return {
      user,
      preferences: preferenceRows[0] ? mapNotificationPreferences(preferenceRows[0]) : null,
      devices: deviceRows.map(mapPushDevice),
    };
  }

  async upsertPreferencesForUser(
    userId: string,
    input: Pick<NotificationPreferences, "pushAllRequests" | "emailIncomingRequests" | "emailAddress">,
  ) {
    const rows = await this.db
      .insert(notificationPreferences)
      .values({ userId, ...input })
      .onConflictDoUpdate({
        target: notificationPreferences.userId,
        set: { ...input, updatedAt: new Date() },
      })
      .returning();
    return rows[0] ? mapNotificationPreferences(rows[0]) : null;
  }

  async registerPushDeviceForUser(
    userId: string,
    input: { expoPushToken: string; platform: string; deviceName: string | null },
  ) {
    const now = new Date();
    const rows = await this.db
      .insert(pushDevices)
      .values({ userId, ...input, active: true, lastRegisteredAt: now })
      .onConflictDoUpdate({
        target: pushDevices.expoPushToken,
        set: { userId, platform: input.platform, deviceName: input.deviceName, active: true, lastRegisteredAt: now, updatedAt: now },
      })
      .returning();
    return rows[0] ? mapPushDevice(rows[0]) : null;
  }

  async deactivatePushDeviceForUser(userId: string, expoPushToken: string): Promise<boolean> {
    const rows = await this.db
      .update(pushDevices)
      .set({ active: false, updatedAt: new Date() })
      .where(and(eq(pushDevices.userId, userId), eq(pushDevices.expoPushToken, expoPushToken)))
      .returning({ id: pushDevices.id });
    return rows.length === 1;
  }

  async deactivatePushDeviceByToken(expoPushToken: string): Promise<void> {
    await this.db
      .update(pushDevices)
      .set({ active: false, updatedAt: new Date() })
      .where(eq(pushDevices.expoPushToken, expoPushToken));
  }

  async listTargetsForHotel(hotelId: string) {
    const memberRows = await this.db
      .select({ id: users.id, email: users.email, displayName: users.displayName, uiLanguage: users.uiLanguage })
      .from(hotelMembers)
      .innerJoin(users, eq(users.id, hotelMembers.userId))
      .where(eq(hotelMembers.hotelId, hotelId));
    if (memberRows.length === 0) return [];
    const userIds = memberRows.map(({ id }) => id);
    const [preferenceRows, deviceRows] = await Promise.all([
      this.db.select().from(notificationPreferences).where(inArray(notificationPreferences.userId, userIds)),
      this.db.select().from(pushDevices).where(and(inArray(pushDevices.userId, userIds), eq(pushDevices.active, true))),
    ]);
    return memberRows.map((user) => ({
      user,
      preferences: preferenceRows.find(({ userId }) => userId === user.id)
        ? mapNotificationPreferences(preferenceRows.find(({ userId }) => userId === user.id)!)
        : null,
      devices: deviceRows.filter(({ userId }) => userId === user.id).map(mapPushDevice),
    }));
  }
}

function ratePeriodValues(roomId: string, input: RatePeriodCreate): typeof ratePeriods.$inferInsert {
  return {
    roomId, planKey: input.planCode, planName: input.planName, mealPlan: input.mealPlan,
    startDate: input.start, endDateExclusive: input.endExclusive, nightlyPriceCents: input.nightlyBaseCents,
    weeklyPrices: input.weeklyPrices ?? null, packagePricing: input.packagePricing ?? null,
    currency: input.currency, includedAdults: input.includedAdults, includedChildren: input.includedChildren,
    extraAdultCents: input.extraAdultCents, extraChildCents: input.extraChildCents,
    boardAdultCents: input.boardAdultCents, boardChildCents: input.boardChildCents,
    childMaxAge: input.maxChildAge, minimumNights: input.minNights, active: input.active,
  };
}

function throwRateOverlap(error: unknown): never {
  const cause: unknown = error instanceof Error ? error.cause ?? error : error;
  if (typeof cause === "object" && cause !== null && "code" in cause && cause.code === "23P01") {
    const conflict = new Error("Rate period overlap.");
    conflict.name = "RateOverlapConflictError";
    throw conflict;
  }
  throw error;
}

class PostgresSystemRepository implements SystemRepository {
  constructor(private readonly db: Database) {}

  async checkDatabase(): Promise<boolean> {
    try {
      const [row] = await this.db.execute<{ ready: boolean }>(sql`
        select has_table_privilege('public.deposit_payments', 'SELECT')
          and has_table_privilege('public.deposit_payments', 'INSERT')
          and has_table_privilege('public.deposit_payments', 'UPDATE') as ready
      `);
      return row?.ready === true;
    } catch {
      return false;
    }
  }
}

export function createPostgresRepositories(db: Database): Repositories {
  return {
    auth: new PostgresAuthRepository(db),
    hotels: new PostgresHotelRepository(db),
    inventory: new PostgresInventoryRepository(db),
    roomAvailability: new PostgresRoomAvailabilityRepository(db),
    reservationSchedule: new PostgresReservationScheduleRepository(db),
    automation: new PostgresAutomationRepository(db),
    channels: new PostgresChannelRepository(db),
    platformAdmin: new PostgresPlatformAdminRepository(db),
    deliveryWorker: new PostgresDeliveryWorkerRepository(db),
    notifications: new PostgresNotificationRepository(db),
    system: new PostgresSystemRepository(db),
  };
}
