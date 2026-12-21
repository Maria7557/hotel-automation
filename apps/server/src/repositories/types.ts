import type { BankTransferSettings, BulkRequestDeletion, BulkRequestDeletionResult, RequestDeletionFilters, RequestDeletionPreview, DashboardCounts, DashboardPagination, DashboardQuery, ExpirationSettings, HotelLocationLink, MealPlan, MessageTemplateSettings, OfferSettings, OfferSettingsUpdate, PackagePricing, PaymentAvailabilitySettings, RoomCategory, RoomNameTranslationUpdate, RoomNameTranslations, TemplateLanguage, WeeklyPrices } from "@hotel/contracts";
import type { BookingOfferSelection, HotelWeekday, MigrationTestingSettings, RoomCapacityRuleUpdate } from "@hotel/contracts";

export type StoredOfferSettings = Omit<Partial<OfferSettingsUpdate>, "automaticRules"> & {
  expirations?: ExpirationSettings;
  paymentAvailability?: PaymentAvailabilitySettings;
  automaticRules?: { roomCapacity: RoomCapacityRuleUpdate } | undefined;
};
export type { MessageTemplates } from "@hotel/contracts";

export type UserRecord = {
  uiLanguage?: "en" | "it" | null;
  id: string;
  email: string;
  displayName: string | null;
  passwordHash: string | null;
  googleSubject: string | null;
  appleSubject: string | null;
};

export type PublicUser = Pick<UserRecord, "id" | "email" | "displayName" | "uiLanguage">;

export type SocialProvider = "google" | "apple";

export type HotelProfile = {
  id: string;
  publicKey: string;
  allowedOrigins: string[];
  widgetCss: string;
  allowedCheckInDays: HotelWeekday[];
  name: string;
  city: string;
  address: string | null;
  locationDescription: string | null;
  locationLink: HotelLocationLink | null;
  countryCode: string;
  locale: string;
  description: string | null;
  currency: string;
  timezone: string;
  email: string | null;
  phone: string | null;
  website: string | null;
  logoUrl: string | null;
  photoUrls: string[];
  servicePhotoUrls: string[];
  termsText: string | null;
  bookingMethod: string | null;
  bankTransfer?: BankTransferSettings | null;
  createdAt: Date;
  updatedAt: Date;
};

export type HotelProfileWithOfferSettings = HotelProfile & Pick<OfferSettings, "cancellationPolicy">;
export type HotelCreate = Omit<
  HotelProfile,
  "id" | "publicKey" | "allowedOrigins" | "widgetCss" | "createdAt" | "updatedAt" | "address" | "locationDescription" | "locationLink" | "bookingMethod" | "allowedCheckInDays" | "servicePhotoUrls"
> & Partial<Pick<HotelProfileWithOfferSettings, "address" | "locationDescription" | "locationLink" | "bookingMethod" | "cancellationPolicy" | "allowedCheckInDays" | "servicePhotoUrls">>;
export type HotelUpdate = Partial<HotelCreate>;
export type HotelIntakeUpdate = Partial<Pick<HotelProfile, "allowedOrigins" | "widgetCss">>;

export type Bed = {
  type: "single" | "double" | "queen" | "king" | "sofa_bed" | "bunk" | "crib";
  count: number;
};

export type RoomProfile = {
  rateDiscounts?: import("@hotel/contracts").RoomDiscount[];
  id: string;
  hotelId: string;
  name: string;
  description: string | null;
  internalDescriptionNote: string | null;
  roomCount: number;
  category: RoomCategory;
  bookingPreference: number;
  bookingPreferenceNote: string | null;
  roomNumbers: string[];
  nameTranslations?: RoomNameTranslations;
  maxAdults: number;
  maxChildren: number;
  maxChildAge: number | null;
  maxGuests: number;
  beds: Bed[];
  amenities: string[];
  photoUrls: string[];
  active: boolean;
  archived?: true;
  createdAt: Date;
  updatedAt: Date;
};

export type RoomCreate = Omit<RoomProfile, "id" | "hotelId" | "archived" | "createdAt" | "updatedAt">;
export type RoomUpdate = Partial<RoomCreate>;
export type RoomCopy = Pick<RoomCreate, "name" | "roomNumbers"> & { copyPhotos: boolean };

export type RatePeriodProfile = {
  id: string;
  hotelId: string;
  roomId: string;
  planCode: string;
  planName: string;
  mealPlan: MealPlan;
  start: string;
  endExclusive: string;
  nightlyBaseCents: number;
  weeklyPrices?: WeeklyPrices;
  packagePricing?: PackagePricing;
  currency: string;
  includedAdults: number;
  includedChildren: number;
  extraAdultCents: number;
  extraChildCents: number;
  boardAdultCents: number;
  boardChildCents: number;
  maxChildAge: number;
  minNights: number;
  active: boolean;
  createdAt: Date;
  updatedAt: Date;
};

export type RatePeriodCreate = Omit<
  RatePeriodProfile,
  "id" | "hotelId" | "roomId" | "createdAt" | "updatedAt"
>;
export type RatePeriodUpdate = Partial<RatePeriodCreate>;
export type RoomRateGroupImport = {
  source: RoomCreate;
  copies: RoomCopy[];
  rates: RatePeriodCreate[];
};

export type RateOverlap = Pick<RatePeriodProfile, "id" | "start" | "endExclusive">;

export interface AuthRepository {
  updateUserLanguage(userId: string, uiLanguage: "en" | "it"): Promise<void>;
  findUserByEmail(email: string): Promise<UserRecord | null>;
  createUser(input: { email: string; displayName: string | null; passwordHash: string }): Promise<UserRecord>;
  findOrCreateSocialUser(input: {
    provider: SocialProvider;
    subject: string;
    email: string;
    displayName: string | null;
    allowEmailLink: boolean;
  }): Promise<UserRecord>;
  createSession(input: { userId: string; tokenHash: string; expiresAt: Date; expectedPasswordHash?: string }): Promise<boolean>;
  findUserBySessionHash(tokenHash: string, now: Date): Promise<PublicUser | null>;
  refreshSessionExpiry(input: {
    tokenHash: string;
    now: Date;
    renewBefore: Date;
    expiresAt: Date;
  }): Promise<void>;
  deleteSession(tokenHash: string): Promise<void>;
  issuePasswordReset(input: {
    userId: string;
    tokenHash: string;
    expiresAt: Date;
    requestedAt: Date;
    resendBefore: Date;
  }): Promise<boolean>;
  consumePasswordReset(input: {
    tokenHash: string;
    passwordHash: string;
    now: Date;
  }): Promise<PublicUser | null>;
  resetPasswordAsAdmin(input: {
    adminUserId: string;
    expectedAdminPasswordHash: string;
    targetUserId: string;
    passwordHash: string;
    now: Date;
  }): Promise<boolean>;
}

export interface HotelRepository {
  createForUser(userId: string, input: HotelCreate): Promise<HotelProfileWithOfferSettings>;
  findById(hotelId: string): Promise<HotelProfile | null>;
  findForUser(userId: string): Promise<HotelProfileWithOfferSettings | null>;
  updateForUser(userId: string, input: HotelUpdate): Promise<HotelProfileWithOfferSettings | null>;
  updateIntakeSettingsForUser(userId: string, settings: HotelIntakeUpdate): Promise<HotelProfile | null>;
  findMigrationTestingForUser(userId: string): Promise<MigrationTestingSettings | null>;
  updateMigrationTestingForUser(userId: string, settings: MigrationTestingSettings): Promise<MigrationTestingSettings | null>;
  softDeleteForUser(userId: string): Promise<boolean>;
  findPayPalConnection(hotelId: string): Promise<string | null>;
  savePayPalConnection(hotelId: string, previous: string | null, ciphertext: string): Promise<boolean>;
}

export type InquiryAttentionReason =
  | "no_matching_room"
  | "meal_plan_unavailable"
  | "missing_rate"
  | "ambiguous_rate"
  | "invalid_guest_data"
  | "manual_review";

export type InquiryRecord = {
  id: string;
  reservationNumber: string;
  hotelId: string;
  idempotencyKey: string;
  guestName: string;
  guestEmail: string | null;
  guestPhone: string | null;
  locale: string;
  checkIn: string;
  checkOut: string;
  occupancy: { adults: number; childAges: number[] };
  // A request can have no supported board code and require staff review.
  mealPlan: MealPlan | null;
  source: Record<string, unknown>;
  note: string;
  attentionReason: InquiryAttentionReason | null;
  currentOfferId: string | null;
  requestsArchivedAt?: Date | null;
  closedAt: Date | null;
  bookingFinalisedAt: Date | null;
  bookingConfirmationNote: string | null;
  bookingCancelledAt: Date | null;
  bookingCancellationNote: string | null;
  createdAt: Date;
  updatedAt: Date;
};

export type OfferRecord = {
  id: string;
  hotelId: string;
  inquiryId: string;
  version: number;
  state: "active" | "accepted" | "expired" | "revoked";
  publicTokenHash: string;
  proposalId?: string | null;
  proposalUrlCiphertext?: string | null;
  deliveryVersionId?: string | null;
  snapshot: Record<string, unknown>;
  expiresAt: Date;
  acceptedAt: Date | null;
  selectedOptionIndex: number | null;
  revokedAt: Date | null;
  createdAt: Date;
};

export type OfferPageRecord = {
  offer: OfferRecord;
  hotel: Pick<HotelProfile, "name" | "description" | "address" | "locationDescription" | "locationLink" | "city" | "countryCode" | "phone" | "email" | "website" | "logoUrl" | "photoUrls" | "servicePhotoUrls" | "allowedOrigins" | "timezone" | "bankTransfer"> | null;
  guestLanguage: string;
  reservationNumber: string;
  bookingFinalised: boolean;
  bookingCancelled: boolean;
  payment?: DepositPayment | null;
};

type ReservationOfferReactivation = {
  revokedAt: string | null;
  keepDeadline: boolean;
  validityHours: number;
  resend?: Pick<OfferRecord, "id" | "publicTokenHash"> & {
    proposalUrlCiphertext: string;
    deliveries: Array<Omit<DeliveryRecord, "createdAt" | "updatedAt">>;
  };
};
export type ReservationOfferChange = { action: "deactivate" | "delete" }
  | ({ action: "reactivate" } & ReservationOfferReactivation);

export const INQUIRY_CONFIRMATION_KIND = "inquiry_confirmation";
export const PAYMENT_LINK_KIND = "payment_link";
export const OFFER_REMINDER_KIND = "offer_review_reminder";
export const PAYMENT_REMINDER_KIND = "payment_reminder";
export const HOTEL_PAYMENT_NOTICE_KIND = "hotel_payment_notice";
// The worker claims older queued acknowledgments to cancel them.
export const LEGACY_BANK_TRANSFER_CONFIRMATION_KIND = "bank_transfer_confirmation";

export type ManualPaymentMethod = "bank" | "nexi";
export type DepositPayment = {
  id: string;
  inquiryId: string;
  offerVersionId: string;
  tokenHash: string;
  amountCents: number;
  currency: string;
  staffEmail: string;
  expiresAt: Date | null;
  paypalAttempt: number;
  paypalOrderId: string | null;
  paypalApprovalUrl: string | null;
  paypalCaptureId: string | null;
  paidAt: Date | null;
  bankDetailsAuthorizedAt: Date | null;
  bankRequestedAt: Date | null;
  nexiRequestedAt: Date | null;
};

export type DepositPaymentContext = { payment: DepositPayment; inquiry: InquiryRecord; hotel: HotelProfile; cancellationPolicy: string };
export type QueuePaymentLink = {
  userId: string;
  inquiryId: string;
  paymentId: string;
  now: Date;
};
export type QueuePaymentLinkResult = {
  channels: Array<"email" | "whatsapp">;
};


export type DeliveryRecord = {
  id: string;
  hotelId: string;
  inquiryId: string | null;
  offerVersionId: string | null;
  kind: string;
  channel: "email" | "whatsapp" | "push";
  state: "scheduled" | "processing" | "provider_accepted" | "delivered" | "failed" | "unknown" | "cancelled";
  idempotencyKey: string;
  recipient: string;
  payload: Record<string, unknown>;
  attemptCount: number;
  nextAttemptAt: Date;
  providerMessageId: string | null;
  lastErrorCode: string | null;
  lastErrorMessage: string | null;
  processedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
};

export const PENDING_PROPOSAL_DELIVERY_STATES: readonly DeliveryRecord["state"][] = ["scheduled", "processing"];
export const CONFIRMATION_SUPPRESSED_BY_PROPOSAL_STATES: readonly DeliveryRecord["state"][] = ["provider_accepted", "delivered", "unknown"];

export type InquiryBundleCreate = {
  inquiry: Omit<InquiryRecord, "reservationNumber" | "currentOfferId" | "createdAt" | "updatedAt" | "bookingConfirmationNote" | "bookingCancelledAt" | "bookingCancellationNote">;
  offer?: Omit<OfferRecord, "createdAt">;
  deliveries?: Array<Omit<DeliveryRecord, "createdAt" | "updatedAt">>;
};

export type InquiryBundle = {
  inquiry: InquiryRecord;
  offer: OfferRecord | null;
  deliveries: DeliveryRecord[];
  replayed: boolean;
};

export type DashboardFacts = {
  hotel: HotelProfile;
  inquiries: InquiryRecord[];
  offers: OfferRecord[];
  deliveries: DeliveryRecord[];
  depositPayments?: DepositPayment[];
  roomTranslations?: ReadonlyMap<string, RoomNameTranslations>;
};

export type DashboardPageFacts = DashboardFacts & {
  bulkArchiveIds?: ReadonlySet<string>;
  hasRequests: boolean;
  counts: DashboardCounts;
  pagination: DashboardPagination;
  nextProcessingDeadlineAt: Date | null;
  evaluatedAt: Date;
};

export type ReservationOffersCreate = {
  userId: string;
  inquiryId: string;
  baseOfferId: string | null;
  sendNotifications: boolean;
  whatsappPhone?: string;
  locale: string;
  offers: Array<Omit<OfferRecord, "createdAt" | "version">>;
  deliveries: Array<Omit<DeliveryRecord, "createdAt" | "updatedAt">>;
  now: Date;
};

export type ManualOfferSentCreate = {
  offerId: string;
  userId: string;
  inquiryId: string;
  channel: "email" | "whatsapp";
  language: TemplateLanguage;
  idempotencyKey: string;
  now: Date;
};

export interface PaymentRepository {
  queuePaymentLink(input: QueuePaymentLink): Promise<QueuePaymentLinkResult>;
  findDepositPaymentByToken(tokenHash: string): Promise<DepositPaymentContext | null>;
  findDepositPaymentByOfferToken(tokenHash: string): Promise<DepositPaymentContext | null>;
  findPaymentOfferUrl(offerVersionId: string): Promise<string | undefined>;
  findDepositPaymentByOrder(hotelId: string, orderId: string): Promise<DepositPaymentContext | null>;
  savePaypalOrder(paymentId: string, attempt: number, orderId: string, approvalUrl: string, now: Date): Promise<boolean>;
  resetPaypalOrder(paymentId: string, orderId: string, now: Date): Promise<boolean>;
  recordPaypalDeposit(paymentId: string, orderId: string, captureId: string, now: Date): Promise<boolean>;
  authorizeBankDetails(paymentId: string, now: Date): Promise<void>;
  requestNexiPayment(paymentId: string, now: Date): Promise<boolean>;
}

export interface AutomationRepository extends PaymentRepository {
  findOfferSettingsForHotel(hotelId: string): Promise<OfferSettings | null>;
  findExpirationSettingsForHotel(hotelId: string): Promise<ExpirationSettings>;
  findPaymentAvailabilityForHotel(hotelId: string): Promise<PaymentAvailabilitySettings>;
  findMessageSettingsForHotel(hotelId: string): Promise<MessageSettings | null>;
  saveOfferSettingsForUser(userId: string, settings: StoredOfferSettings): Promise<OfferSettings | null>;
  findPublicHotelByKey(publicKey: string): Promise<HotelProfile | null>;
  listCatalogForHotel(hotelId: string): Promise<{ rooms: RoomProfile[]; ratePeriods: RatePeriodProfile[] }>;
  findInquiryByIdempotency(hotelId: string, idempotencyKey: string): Promise<InquiryRecord | null>;
  createInquiryBundle(input: InquiryBundleCreate, relatedRooms?: InquiryBundleCreate[]): Promise<InquiryBundle>;
  deleteInquiryForUser(userId: string, inquiryId: string): Promise<boolean>;
  previewInquiryDeletionForUser(userId: string, filters: RequestDeletionFilters): Promise<RequestDeletionPreview>;
  deleteInquiriesForUser(userId: string, input: BulkRequestDeletion): Promise<BulkRequestDeletionResult>;
  confirmInquiryPhoneForUser(userId: string, inquiryId: string, phone: string, now: Date): Promise<boolean>;
  saveReservationOffers(input: ReservationOffersCreate): Promise<{ replayed: boolean } | null>;
  changeReservationOffer(
    userId: string, inquiryId: string, offerId: string, now: Date,
    change: ReservationOfferChange,
  ): Promise<boolean>;
  findOfferByTokenHash(tokenHash: string): Promise<OfferRecord | null>;
  findOfferPageByTokenHash(tokenHash: string): Promise<OfferPageRecord | null>;
  acceptOfferByTokenHash(tokenHash: string, now: Date, selectedOptionIndex: number, expectedOfferId: string): Promise<OfferRecord | null>;
  startAttachedPaymentByTokenHash(tokenHash: string, now: Date, selectedOptionIndex: number, expectedOfferId: string): Promise<OfferRecord | null>;
  recordManualOfferSentForUser(input: ManualOfferSentCreate): Promise<DeliveryRecord | null>;
  markPaymentLinkSentForUser(userId: string, inquiryId: string, now: Date): Promise<InquiryRecord | null>;
  finaliseBookingForUser(userId: string, inquiryId: string, now: Date, note?: string | null, selection?: BookingOfferSelection): Promise<InquiryRecord | null>;
  cancelBookingForUser(userId: string, inquiryId: string, note: string, now: Date): Promise<InquiryRecord | null>;
  dashboardFactsForUser(userId: string, inquiryIds?: string[]): Promise<DashboardFacts | null>;
  dashboardPageForUser(userId: string, query: DashboardQuery): Promise<DashboardPageFacts | null>;
}

export interface InventoryRepository {
  createRoomForUser(userId: string, input: RoomCreate): Promise<RoomProfile | null>;
  copyRoomForUser(userId: string, roomId: string, input: RoomCopy): Promise<RoomProfile | null>;
  importRoomGroupsForUser(userId: string, hotelName: string, groups: RoomRateGroupImport[]): Promise<RoomProfile[] | null>;
  listRoomsForUser(userId: string): Promise<RoomProfile[]>;
  findRoomForUser(userId: string, roomId: string, includeArchived?: boolean): Promise<RoomProfile | null>;
  updateRoomNameTranslationsForUser(userId: string, input: RoomNameTranslationUpdate): Promise<RoomProfile[] | null>;
  updateRoomForUser(userId: string, roomId: string, input: RoomUpdate): Promise<RoomProfile | null>;
  softDeleteRoomForUser(userId: string, roomId: string): Promise<boolean>;
  createRatePeriodForUser(
    userId: string,
    roomId: string,
    input: RatePeriodCreate,
  ): Promise<RatePeriodProfile | null>;
  createRatePeriodsForUser(userId: string, roomId: string, inputs: RatePeriodCreate[]): Promise<RatePeriodProfile[] | null>;
  listRatePeriodsForUser(userId: string, roomId: string): Promise<RatePeriodProfile[] | null>;
  findRatePeriodForUser(userId: string, roomId: string, ratePeriodId: string): Promise<RatePeriodProfile | null>;
  updateRatePeriodForUser(
    userId: string,
    roomId: string,
    ratePeriodId: string,
    input: RatePeriodUpdate,
  ): Promise<RatePeriodProfile | null>;
  softDeleteRatePeriodForUser(userId: string, roomId: string, ratePeriodId: string): Promise<boolean>;
  findRateOverlapsForUser(input: {
    userId: string;
    roomId: string;
    planCode: string;
    mealPlan: MealPlan;
    start: string;
    endExclusive: string;
    excludeRatePeriodId?: string;
  }): Promise<RateOverlap[] | null>;
}

export interface SystemRepository {
  checkDatabase(): Promise<boolean>;
}

export type NotificationPreferences = {
  userId: string;
  pushAllRequests: boolean;
  emailIncomingRequests: boolean;
  emailAddress: string | null;
  createdAt: Date;
  updatedAt: Date;
};

export type PushDeviceRecord = {
  id: string;
  userId: string;
  expoPushToken: string;
  platform: string;
  deviceName: string | null;
  active: boolean;
  lastRegisteredAt: Date;
  createdAt: Date;
  updatedAt: Date;
};

export type NotificationTarget = {
  user: PublicUser;
  preferences: NotificationPreferences | null;
  devices: PushDeviceRecord[];
};

export interface NotificationRepository {
  findPreferencesForUser(userId: string): Promise<{ user: PublicUser; preferences: NotificationPreferences | null; devices: PushDeviceRecord[] } | null>;
  upsertPreferencesForUser(userId: string, input: Pick<NotificationPreferences, "pushAllRequests" | "emailIncomingRequests" | "emailAddress">): Promise<NotificationPreferences | null>;
  registerPushDeviceForUser(userId: string, input: { expoPushToken: string; platform: string; deviceName: string | null }): Promise<PushDeviceRecord | null>;
  deactivatePushDeviceForUser(userId: string, expoPushToken: string): Promise<boolean>;
  deactivatePushDeviceByToken(expoPushToken: string): Promise<void>;
  listTargetsForHotel(hotelId: string): Promise<NotificationTarget[]>;
}

export type MessageSettings = MessageTemplateSettings & {
  hotelId: string;
  createdAt: Date;
  updatedAt: Date;
};

export type MessageSettingsUpdate = Pick<
  MessageSettings,
  "emailSubjectTemplate" | "emailBodyTemplate" | "whatsappBodyTemplate" | "templateLanguage" | "translations"
>;

export type ConnectionKind = "google" | "microsoft" | "smtp" | "waha";
export type ConnectionRecord = {
  id: string;
  hotelId: string;
  kind: ConnectionKind;
  state: "disconnected" | "connecting" | "connected" | "attention";
  encryptedCredentials: string | null;
  metadata: Record<string, unknown>;
  lastCheckedAt: Date | null;
  lastErrorCode: string | null;
  createdAt: Date;
  updatedAt: Date;
};

export interface ChannelRepository {
  // The callback gets a scoped repository using the same lock/session. Do not use
  // an outer repository from inside it or nest a lock for another hotel.
  mailConnectionSignal(): AbortSignal | undefined;
  withMailConnectionLock<T>(hotelId: string, work: (repository: ChannelRepository) => Promise<T>): Promise<T>;
  listConnectionsForHotel(hotelId: string): Promise<ConnectionRecord[]>;
  findMessageSettingsForUser(userId: string): Promise<MessageSettings | null>;
  upsertMessageSettingsForUser(
    userId: string,
    input: MessageSettingsUpdate,
  ): Promise<MessageSettings | null>;
  listConnectionsForUser(userId: string): Promise<ConnectionRecord[] | null>;
  findConnectionForUser(userId: string, kind: ConnectionKind): Promise<ConnectionRecord | null>;
  configureWahaForUser(input: {
    userId: string;
    encryptedCredentials: string;
    metadata: Record<string, unknown>;
  }): Promise<ConnectionRecord | null>;
  configureMailForUser(input: { userId: string; kind: "smtp"; encryptedCredentials: string; metadata: Record<string, unknown> }): Promise<ConnectionRecord | null>;
  beginMailOAuthForUser(input: { userId: string; kind: "google" | "microsoft"; nonceHash: string; expiresAt: Date; metadata: Record<string, unknown> }): Promise<{ hotelId: string; connection: ConnectionRecord } | null>;
  consumeMailOAuthState(input: { hotelId: string; kind: "google" | "microsoft"; nonceHash: string; now: Date }): Promise<ConnectionRecord | null>;
  beginGoogleOAuthForUser(input: {
    userId: string;
    nonceHash: string;
    expiresAt: Date;
  }): Promise<{ hotelId: string; connection: ConnectionRecord } | null>;
  consumeGoogleOAuthState(input: {
    hotelId: string;
    nonceHash: string;
    now: Date;
  }): Promise<ConnectionRecord | null>;
  activateMailConnectionForHotel(input: {
    hotelId: string;
    kind: "google" | "microsoft" | "smtp";
    encryptedCredentials: string;
    metadata: Record<string, unknown>;
    lastCheckedAt: Date;
    lastErrorCode: null;
    expectedOAuthAttemptId?: string;
  }): Promise<ConnectionRecord | null>;
  updateConnectionForHotel(input: {
    hotelId: string;
    kind: ConnectionKind;
    state: ConnectionRecord["state"];
    encryptedCredentials?: string | null;
    expectedEncryptedCredentials?: string;
    expectedOAuthAttemptId?: string;
    metadata?: Record<string, unknown>;
    lastCheckedAt: Date;
    lastErrorCode: string | null;
  }): Promise<ConnectionRecord | null>;
}

export type WhatsAppSupportRecord = {
  hotel: Pick<HotelProfile, "id" | "name" | "city" | "email" | "phone">;
  connection: ConnectionRecord | null;
  lastSuccessfulMessageAt: Date | null;
  lastFailedMessageAt: Date | null;
  lastDeliveryErrorCode: string | null;
};

export interface PlatformAdminRepository {
  listWhatsAppSupportRecords(): Promise<WhatsAppSupportRecord[]>;
  findWhatsAppSupportRecord(hotelId: string): Promise<WhatsAppSupportRecord | null>;
  updateWhatsAppConnection(input: {
    hotelId: string;
    state: ConnectionRecord["state"];
    metadata: Record<string, unknown>;
    lastCheckedAt: Date;
    lastErrorCode: string | null;
  }): Promise<ConnectionRecord | null>;
}

export type ClaimedDelivery = {
  delivery: DeliveryRecord;
  migrationTesting: MigrationTestingSettings | null;
  suppressConfirmation: boolean;
  suppressReminder: boolean;
  payment: DepositPayment | null;
  inquiry: InquiryRecord | null;
  offer: OfferRecord | null;
  hotel: HotelProfile | null;
  settings: MessageSettings | null;
  connection: ConnectionRecord | null;
};

export interface DeliveryWorkerRepository {
  listRoomTitleCatalogue(hotelId: string): Promise<import("../lib/offer-room-snapshot.js").RoomTitleCatalogue>;
  claimNextDelivery(now: Date): Promise<ClaimedDelivery | null>;
  settleClaimedDelivery(input: {
    deliveryId: string;
    state: "scheduled" | "provider_accepted" | "failed" | "unknown" | "cancelled";
    attemptCount: number;
    nextAttemptAt: Date;
    providerMessageId: string | null;
    lastErrorCode: string | null;
    lastErrorMessage: string | null;
    processedAt: Date | null;
    sentMessage?: import("../lib/offer-message-history.js").SentMessageMetadata;
    now: Date;
  }): Promise<boolean>;
}

export type Repositories = {
  auth: AuthRepository;
  hotels: HotelRepository;
  inventory: InventoryRepository;
  roomAvailability: import("./room-availability.js").RoomAvailabilityRepository;
  reservationSchedule: import("./reservation-schedule.js").ReservationScheduleRepository;
  automation: AutomationRepository;
  channels: ChannelRepository;
  platformAdmin: PlatformAdminRepository;
  deliveryWorker: DeliveryWorkerRepository;
  notifications: NotificationRepository;
  system: SystemRepository;
};
