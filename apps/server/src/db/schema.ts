import {
  bigint,
  boolean,
  check,
  date,
  index,
  integer,
  jsonb,
  pgEnum,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
  varchar,
} from "drizzle-orm/pg-core";
import { sql } from "drizzle-orm";
import { DEFAULT_ROOM_CATEGORY, hotelWeekdays, roomCategories, type HotelWeekday } from "@hotel/contracts";
import type { BankTransferSettings, HotelLocationLink, MessageTemplates, MigrationTestingSettings, RoomDiscount, RoomNameTranslations, TemplateLanguage } from "@hotel/contracts";
import type { StoredOfferSettings } from "../repositories/types.js";

const timestamps = {
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
};

export const memberRole = pgEnum("member_role", ["owner", "staff"]);
export const connectionKind = pgEnum("connection_kind", ["google", "microsoft", "smtp", "waha"]);
export const connectionState = pgEnum("connection_state", [
  "disconnected",
  "connecting",
  "connected",
  "attention",
]);
export const offerState = pgEnum("offer_state", ["active", "accepted", "expired", "revoked"]);
export const deliveryChannel = pgEnum("delivery_channel", ["email", "whatsapp", "push"]);
export const deliveryState = pgEnum("delivery_state", [
  "scheduled",
  "processing",
  "provider_accepted",
  "delivered",
  "failed",
  "unknown",
  "cancelled",
]);

export const users = pgTable(
  "users",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    email: varchar("email", { length: 320 }).notNull(),
    displayName: varchar("display_name", { length: 120 }),
    uiLanguage: varchar("ui_language", { length: 2 }).$type<"en" | "it">(),
    passwordHash: text("password_hash"),
    googleSubject: varchar("google_subject", { length: 255 }),
    appleSubject: varchar("apple_subject", { length: 255 }),
    ...timestamps,
  },
  (table) => [
    uniqueIndex("users_email_lower_unique").on(table.email),
    uniqueIndex("users_google_subject_unique").on(table.googleSubject),
    uniqueIndex("users_apple_subject_unique").on(table.appleSubject),
  ],
);

export const authSessions = pgTable(
  "auth_sessions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    tokenHash: varchar("token_hash", { length: 64 }).notNull(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    lastSeenAt: timestamp("last_seen_at", { withTimezone: true }).notNull().defaultNow(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("auth_sessions_token_hash_unique").on(table.tokenHash),
    index("auth_sessions_user_idx").on(table.userId),
    index("auth_sessions_expiry_idx").on(table.expiresAt),
  ],
);

export const passwordResetTokens = pgTable("password_reset_tokens", {
  userId: uuid("user_id").primaryKey().references(() => users.id, { onDelete: "cascade" }),
  tokenHash: varchar("token_hash", { length: 64 }).notNull().unique(),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  requestedAt: timestamp("requested_at", { withTimezone: true }).notNull(),
  consumedAt: timestamp("consumed_at", { withTimezone: true }),
});

export const hotels = pgTable("hotels", {
  id: uuid("id").primaryKey().defaultRandom(),
  publicKey: uuid("public_key").notNull().defaultRandom().unique(),
  allowedOrigins: jsonb("allowed_origins").$type<string[]>().notNull().default([]),
  widgetCss: text("widget_css").notNull().default(""),
  allowedCheckInDays: jsonb("allowed_check_in_days").$type<HotelWeekday[]>().notNull().default([...hotelWeekdays]),
  name: varchar("name", { length: 120 }).notNull(),
  city: varchar("city", { length: 120 }).notNull(),
  address: varchar("address", { length: 300 }),
  locationDescription: varchar("location_description", { length: 200 }),
  locationLink: jsonb("location_link").$type<HotelLocationLink>(),
  countryCode: varchar("country_code", { length: 2 }).notNull().default("IT"),
  locale: varchar("locale", { length: 16 }).notNull().default("en-GB"),
  description: text("description"),
  currency: varchar("currency", { length: 3 }).notNull().default("EUR"),
  timezone: varchar("timezone", { length: 64 }).notNull().default("Europe/Rome"),
  email: varchar("email", { length: 320 }),
  phone: varchar("phone", { length: 50 }),
  website: text("website"),
  logoUrl: text("logo_url"),
  photoUrls: jsonb("photo_urls").$type<string[]>().notNull().default([]),
  servicePhotoUrls: jsonb("service_photo_urls").$type<string[]>().notNull().default([]),
  termsText: text("terms_text"),
  bookingMethod: text("booking_method"),
  bankTransfer: jsonb("bank_transfer").$type<BankTransferSettings>(),
  paypalConnectionCiphertext: text("paypal_connection_ciphertext"),
  migrationTesting: jsonb("migration_testing").$type<MigrationTestingSettings>(),
  deletedAt: timestamp("deleted_at", { withTimezone: true }),
  ...timestamps,
});

export const hotelMessageSettings = pgTable("hotel_message_settings", {
  hotelId: uuid("hotel_id")
    .primaryKey()
    .references(() => hotels.id, { onDelete: "cascade" }),
  templateLanguage: varchar("template_language", { length: 2 }).$type<TemplateLanguage>().notNull().default("it"),
  translations: jsonb("translations").$type<Partial<Record<TemplateLanguage, MessageTemplates>>>().notNull().default({}),
  emailSubjectTemplate: varchar("email_subject_template", { length: 160 }).notNull(),
  emailBodyTemplate: text("email_body_template").notNull(),
  whatsappBodyTemplate: text("whatsapp_body_template").notNull(),
  ...timestamps,
});

export const hotelOfferSettings = pgTable("hotel_offer_settings", {
  hotelId: uuid("hotel_id").primaryKey().references(() => hotels.id, { onDelete: "cascade" }),
  settings: jsonb("settings").$type<StoredOfferSettings>().notNull(),
  ...timestamps,
});

export const hotelMembers = pgTable(
  "hotel_members",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    hotelId: uuid("hotel_id")
      .notNull()
      .references(() => hotels.id, { onDelete: "cascade" }),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    role: memberRole("role").notNull().default("staff"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("hotel_members_hotel_user_unique").on(table.hotelId, table.userId),
    index("hotel_members_user_idx").on(table.userId),
  ],
);

export const notificationPreferences = pgTable("notification_preferences", {
  userId: uuid("user_id")
    .primaryKey()
    .references(() => users.id, { onDelete: "cascade" }),
  pushAllRequests: boolean("push_all_requests").notNull().default(false),
  emailIncomingRequests: boolean("email_incoming_requests").notNull().default(false),
  emailAddress: varchar("email_address", { length: 320 }),
  ...timestamps,
});

export const pushDevices = pgTable(
  "push_devices",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    expoPushToken: varchar("expo_push_token", { length: 255 }).notNull(),
    platform: varchar("platform", { length: 20 }).notNull(),
    deviceName: varchar("device_name", { length: 120 }),
    active: boolean("active").notNull().default(true),
    lastRegisteredAt: timestamp("last_registered_at", { withTimezone: true }).notNull().defaultNow(),
    ...timestamps,
  },
  (table) => [
    uniqueIndex("push_devices_token_unique").on(table.expoPushToken),
    index("push_devices_user_idx").on(table.userId),
  ],
);

export const roomCategory = pgEnum("room_category", roomCategories);

export const rooms = pgTable(
  "rooms",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    hotelId: uuid("hotel_id")
      .notNull()
      .references(() => hotels.id, { onDelete: "cascade" }),
    name: varchar("name", { length: 120 }).notNull(),
    description: text("description"),
    internalDescriptionNote: text("internal_description_note"),
    roomCount: integer("room_count").notNull().default(1),
    category: roomCategory("category").notNull().default(DEFAULT_ROOM_CATEGORY),
    bookingPreference: integer("booking_preference").notNull().default(0),
    bookingPreferenceNote: text("booking_preference_note"),
    nameTranslations: jsonb("name_translations").$type<RoomNameTranslations>().notNull().default({}),
    roomNumbers: jsonb("room_numbers").$type<string[]>().notNull().default([]),
    rateDiscounts: jsonb("rate_discounts").$type<RoomDiscount[]>().notNull().default([]),
    maxAdults: integer("max_adults").notNull(),
    maxChildren: integer("max_children").notNull().default(0),
    maxChildAge: integer("max_child_age"),
    maxGuests: integer("max_guests").notNull(),
    beds: jsonb("beds").$type<Array<{ type: string; count: number }>>().notNull().default([]),
    amenities: jsonb("amenities").$type<string[]>().notNull().default([]),
    photoUrls: jsonb("photo_urls").$type<string[]>().notNull().default([]),
    active: boolean("active").notNull().default(true),
    deletedAt: timestamp("deleted_at", { withTimezone: true }),
    ...timestamps,
  },
  (table) => [
    index("rooms_hotel_idx").on(table.hotelId),
    check("rooms_room_count_positive", sql`${table.roomCount} > 0`),
    check("rooms_numbers_match_count", sql`jsonb_array_length(${table.roomNumbers}) IN (0, ${table.roomCount})`),
    check("rooms_max_child_age_range", sql`${table.maxChildAge} between 0 and 17`),
  ],
);

// Each physical room keeps its identity when its category changes. A null
// roomId means the number is currently unassigned and cannot be booked.
export const roomUnits = pgTable(
  "room_units",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    hotelId: uuid("hotel_id").notNull().references(() => hotels.id, { onDelete: "cascade" }),
    roomId: uuid("room_id").references(() => rooms.id, { onDelete: "set null" }),
    number: varchar("number", { length: 24 }).notNull(),
  },
  (table) => [
    uniqueIndex("room_units_hotel_number_unique").on(table.hotelId, sql`lower(${table.number} COLLATE "C")`),
    index("room_units_room_idx").on(table.roomId),
    check("room_units_number_format", sql`${table.number} COLLATE "C" ~ '^[A-Za-z0-9]{1,24}$'`),
  ],
);

// Each night has either a category limit or a block on one physical room.
// The unit's current category and hotel are always resolved through inventory.
export const roomAvailability = pgTable(
  "room_availability",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    roomId: uuid("room_id").references(() => rooms.id, { onDelete: "cascade" }),
    roomUnitId: uuid("room_unit_id").references(() => roomUnits.id, { onDelete: "cascade" }),
    night: date("night").notNull(),
    availableCount: integer("available_count").notNull(),
    ...timestamps,
  },
  (table) => [
    uniqueIndex("room_availability_category_night").on(table.roomId, table.night),
    uniqueIndex("room_availability_unit_night").on(table.roomUnitId, table.night),
    check("room_availability_target", sql`
      (${table.roomId} IS NOT NULL AND ${table.roomUnitId} IS NULL AND ${table.availableCount} >= 0)
      OR (${table.roomId} IS NULL AND ${table.roomUnitId} IS NOT NULL AND ${table.availableCount} = 0)
    `),
  ],
);

export const ratePeriods = pgTable(
  "rate_periods",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    roomId: uuid("room_id")
      .notNull()
      .references(() => rooms.id, { onDelete: "cascade" }),
    planKey: varchar("plan_key", { length: 40 }).notNull(),
    planName: varchar("plan_name", { length: 120 }).notNull(),
    mealPlan: varchar("meal_plan", { length: 40 }).notNull(),
    startDate: date("start_date").notNull(),
    endDateExclusive: date("end_date_exclusive").notNull(),
    nightlyPriceCents: integer("nightly_price_cents").notNull(),
    weeklyPrices: jsonb("weekly_prices").$type<import("@hotel/contracts").WeeklyPrices>(),
    packagePricing: jsonb("package_pricing").$type<import("@hotel/contracts").PackagePricing>(),
    currency: varchar("currency", { length: 3 }).notNull().default("EUR"),
    includedAdults: integer("included_adults").notNull().default(2),
    includedChildren: integer("included_children").notNull().default(0),
    extraAdultCents: integer("extra_adult_cents").notNull().default(0),
    extraChildCents: integer("extra_child_cents").notNull().default(0),
    boardAdultCents: integer("board_adult_cents").notNull().default(0),
    boardChildCents: integer("board_child_cents").notNull().default(0),
    childMaxAge: integer("child_max_age").notNull().default(17),
    minimumNights: integer("minimum_nights").notNull().default(1),
    active: boolean("active").notNull().default(true),
    deletedAt: timestamp("deleted_at", { withTimezone: true }),
    ...timestamps,
  },
  (table) => [
    index("rate_periods_room_idx").on(table.roomId),
    check("rate_periods_meal_plan_valid", sql`${table.deletedAt} IS NOT NULL OR ${table.mealPlan} IN ('BB', 'HB', 'FB')`),
  ],
);

export const inquiries = pgTable(
  "inquiries",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    reservationNumber: bigint("reservation_number", { mode: "bigint" }).notNull().generatedAlwaysAsIdentity(),
    hotelId: uuid("hotel_id")
      .notNull()
      .references(() => hotels.id, { onDelete: "cascade" }),
    idempotencyKey: varchar("idempotency_key", { length: 160 }).notNull(),
    guestName: varchar("guest_name", { length: 160 }).notNull(),
    guestEmail: varchar("guest_email", { length: 320 }),
    guestPhone: varchar("guest_phone", { length: 50 }),
    clientSyncPending: boolean("client_sync_pending").notNull().default(true),
    locale: varchar("locale", { length: 16 }).notNull().default("it"),
    checkIn: date("check_in").notNull(),
    checkOut: date("check_out").notNull(),
    mealPlan: varchar("meal_plan", { length: 2 }),
    websiteMealPlan: varchar("website_meal_plan", { length: 2 }).generatedAlwaysAs(sql`
      case when meal_plan is null and source @> '{"type":"existing_form","adapter":"multipart"}'
        and lower(btrim(regexp_replace(source #>> '{enquiryDetails,requestedMealPlan}', '[[:space:]]+', ' ', 'g'))) = 'all inclusive'
      then 'FB' end
    `),
    occupancies: jsonb("occupancies")
      .$type<Array<{ adults: number; childrenAges: number[] }>>()
      .notNull(),
    source: jsonb("source").$type<Record<string, unknown>>().notNull().default({}),
    note: text("note").notNull().default(""),
    attentionReason: varchar("attention_reason", { length: 40 }),
    currentOfferId: uuid("current_offer_id"),
    requestsArchivedAt: timestamp("requests_archived_at", { withTimezone: true }),
    closedAt: timestamp("closed_at", { withTimezone: true }),
    bookingFinalisedAt: timestamp("booking_finalised_at", { withTimezone: true }),
    bookingConfirmationNote: text("booking_confirmation_note"),
    bookingCancelledAt: timestamp("booking_cancelled_at", { withTimezone: true }),
    bookingCancelledBy: uuid("booking_cancelled_by").references(() => users.id, { onDelete: "set null" }),
    bookingCancellationNote: text("booking_cancellation_note"),
    ...timestamps,
  },
  (table) => [
    uniqueIndex("inquiries_reservation_number_unique").on(table.reservationNumber),
    uniqueIndex("inquiries_hotel_idempotency_unique").on(table.hotelId, table.idempotencyKey),
    index("inquiries_hotel_created_idx").on(table.hotelId, table.createdAt),
    check("inquiries_meal_plan_valid", sql`${table.mealPlan} IN ('BB', 'HB', 'FB')`),
    check("inquiries_booking_cancellation_valid", sql`
      (${table.bookingCancelledAt} is null and ${table.bookingCancellationNote} is null and ${table.bookingCancelledBy} is null)
      or (${table.bookingCancelledAt} is not null and ${table.bookingFinalisedAt} is not null
        and ${table.bookingCancellationNote} is not null and length(trim(${table.bookingCancellationNote})) between 1 and 1000)`),
    index("inquiries_client_pending_idx").on(table.hotelId, table.createdAt, table.id).where(sql`${table.clientSyncPending} = true`),
  ],
);

export const offerVersions = pgTable(
  "offer_versions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    hotelId: uuid("hotel_id")
      .notNull()
      .references(() => hotels.id, { onDelete: "cascade" }),
    inquiryId: uuid("inquiry_id")
      .notNull()
      .references(() => inquiries.id, { onDelete: "cascade" }),
    version: integer("version").notNull(),
    state: offerState("state").notNull().default("active"),
    publicTokenHash: varchar("public_token_hash", { length: 64 }).notNull(),
    // Revisions share the original link. A save without resending also keeps the last delivery batch.
    proposalId: uuid("proposal_id"),
    proposalUrlCiphertext: text("proposal_url_ciphertext"),
    deliveryVersionId: uuid("delivery_version_id"),
    snapshot: jsonb("snapshot").$type<Record<string, unknown>>().notNull(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    acceptedAt: timestamp("accepted_at", { withTimezone: true }),
    selectedOptionIndex: integer("selected_option_index"),
    revokedAt: timestamp("revoked_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("offer_versions_inquiry_version_unique").on(table.inquiryId, table.version),
    uniqueIndex("offer_versions_public_token_unique").on(table.publicTokenHash),
    index("offer_versions_inquiry_idx").on(table.inquiryId),
    index("offer_versions_client_acceptance_idx").on(table.hotelId, table.inquiryId).where(sql`${table.acceptedAt} is not null`),
  ],
);

export const depositPayments = pgTable(
  "deposit_payments",
  {
    id: uuid("id").primaryKey(),
    inquiryId: uuid("inquiry_id").notNull().unique().references(() => inquiries.id, { onDelete: "cascade" }),
    offerVersionId: uuid("offer_version_id").notNull().references(() => offerVersions.id, { onDelete: "cascade" }),
    tokenHash: varchar("token_hash", { length: 64 }).notNull().unique(),
    amountCents: integer("amount_cents").notNull(),
    currency: varchar("currency", { length: 3 }).notNull(),
    staffEmail: varchar("staff_email", { length: 320 }).notNull(),
    paypalAttempt: integer("paypal_attempt").notNull().default(1),
    paypalOrderId: varchar("paypal_order_id", { length: 64 }).unique(),
    paypalApprovalUrl: text("paypal_approval_url"),
    paypalCaptureId: varchar("paypal_capture_id", { length: 64 }).unique(),
    expiresAt: timestamp("expires_at", { withTimezone: true }),
    paidAt: timestamp("paid_at", { withTimezone: true }),
    bankDetailsAuthorizedAt: timestamp("bank_details_authorized_at", { withTimezone: true }),
    bankRequestedAt: timestamp("bank_requested_at", { withTimezone: true }),
    nexiRequestedAt: timestamp("nexi_requested_at", { withTimezone: true }),
    ...timestamps,
  },
  (table) => [check("deposit_payments_amount_positive", sql`${table.amountCents} > 0`)],
);

export const deliveries = pgTable(
  "deliveries",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    hotelId: uuid("hotel_id")
      .notNull()
      .references(() => hotels.id, { onDelete: "cascade" }),
    inquiryId: uuid("inquiry_id").references(() => inquiries.id, { onDelete: "cascade" }),
    offerVersionId: uuid("offer_version_id").references(() => offerVersions.id, { onDelete: "cascade" }),
    kind: varchar("kind", { length: 64 }).notNull(),
    channel: deliveryChannel("channel").notNull(),
    state: deliveryState("state").notNull().default("scheduled"),
    idempotencyKey: varchar("idempotency_key", { length: 200 }).notNull(),
    recipient: varchar("recipient", { length: 320 }).notNull(),
    payload: jsonb("payload").$type<Record<string, unknown>>().notNull(),
    attemptCount: integer("attempt_count").notNull().default(0),
    nextAttemptAt: timestamp("next_attempt_at", { withTimezone: true }).notNull().defaultNow(),
    providerMessageId: varchar("provider_message_id", { length: 200 }),
    lastErrorCode: varchar("last_error_code", { length: 100 }),
    lastErrorMessage: text("last_error_message"),
    processedAt: timestamp("processed_at", { withTimezone: true }),
    ...timestamps,
  },
  (table) => [
    uniqueIndex("deliveries_hotel_idempotency_unique").on(table.hotelId, table.idempotencyKey),
    index("deliveries_worker_idx").on(table.state, table.nextAttemptAt),
    index("deliveries_inquiry_idx").on(table.inquiryId),
  ],
);

export const connections = pgTable(
  "connections",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    hotelId: uuid("hotel_id")
      .notNull()
      .references(() => hotels.id, { onDelete: "cascade" }),
    kind: connectionKind("kind").notNull(),
    state: connectionState("state").notNull().default("disconnected"),
    encryptedCredentials: text("encrypted_credentials"),
    metadata: jsonb("metadata").$type<Record<string, unknown>>().notNull().default({}),
    lastCheckedAt: timestamp("last_checked_at", { withTimezone: true }),
    lastErrorCode: varchar("last_error_code", { length: 100 }),
    ...timestamps,
  },
  (table) => [uniqueIndex("connections_hotel_kind_unique").on(table.hotelId, table.kind)],
);

// Contacts are a projection of requests. Request handling never reads these tables.
export const clients = pgTable("clients", {
  id: uuid("id").primaryKey().defaultRandom(),
  hotelId: uuid("hotel_id").notNull().references(() => hotels.id, { onDelete: "cascade" }),
  name: varchar("name", { length: 160 }).notNull(),
  email: varchar("email", { length: 320 }),
  phone: varchar("phone", { length: 50 }),
  normalizedEmail: varchar("normalized_email", { length: 320 }),
  normalizedPhone: varchar("normalized_phone", { length: 16 }),
  locale: varchar("locale", { length: 16 }).notNull(),
  source: varchar("source", { length: 16 }).notNull(),
  hiddenFromEnquiries: boolean("hidden_from_enquiries").notNull().default(false),
  acceptedProposal: boolean("accepted_proposal").notNull().default(false),
  notes: text("notes").notNull().default(""),
  firstInquiryAt: timestamp("first_inquiry_at", { withTimezone: true }),
  lastInquiryAt: timestamp("last_inquiry_at", { withTimezone: true }),
  ...timestamps,
}, (table) => [
  uniqueIndex("clients_hotel_email_unique").on(table.hotelId, table.normalizedEmail),
  uniqueIndex("clients_hotel_phone_unique").on(table.hotelId, table.normalizedPhone),
  index("clients_hotel_created_idx").on(table.hotelId, table.createdAt, table.id),
]);

export const clientRequestSync = pgTable("client_request_sync", {
  inquiryId: uuid("inquiry_id").primaryKey().references(() => inquiries.id, { onDelete: "cascade" }),
  hotelId: uuid("hotel_id").notNull().references(() => hotels.id, { onDelete: "cascade" }),
  clientId: uuid("client_id").references(() => clients.id, { onDelete: "cascade" }),
  acceptanceSynced: boolean("acceptance_synced").notNull().default(false),
  attemptCount: integer("attempt_count").notNull().default(0),
  nextAttemptAt: timestamp("next_attempt_at", { withTimezone: true }).notNull().defaultNow(),
  lastError: varchar("last_error", { length: 80 }),
  ...timestamps,
}, (table) => [index("client_request_sync_client_idx").on(table.hotelId, table.clientId, table.inquiryId)]);

export const clientWorkerHotels = pgTable("client_worker_hotels", {
  hotelId: uuid("hotel_id").primaryKey().references(() => hotels.id, { onDelete: "cascade" }),
  lastRunAt: timestamp("last_run_at", { withTimezone: true }).notNull().defaultNow(),
});
