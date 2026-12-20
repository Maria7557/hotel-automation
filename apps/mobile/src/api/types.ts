export type { DashboardQuery, DashboardPagination, RequestStatus } from "@hotel/contracts";
export type { ClientFilters, ClientFilterOptions } from "@hotel/contracts";
export type { ManualInquiryInput, ManualInquiryResult, ManualRequestSource } from "@hotel/contracts";
import type { AutomaticOfferIssue, ReceivedEnquiryDetails, ManualRequestSource, MessageTemplateSettings, OfferReactivationDetails, ProposalLinks, RequestStatus, ReservationOffer, ReservationProposal, RoomNameTranslations, TemplateLanguage } from "@hotel/contracts";
export type { MessageTemplates } from "@hotel/contracts";

export type DeliverySummary = {
  status: "sent" | "pending" | "failed" | "unused";
  state?: "scheduled" | "processing" | "provider_accepted" | "delivered" | "failed" | "unknown" | "cancelled";
  attemptCount?: number;
  recipient?: string;
  lastErrorCode?: string | null;
  processedAt?: string | null;
};

export type OfferShareMessage = { offerId: string; offers: ReservationOffer[]; proposalUrl: string; language: TemplateLanguage } & (
  | { channel: "email"; subject: string; text: string }
  | { channel: "whatsapp"; text: string }
);

export type RoomReference = Pick<ReservationOffer, "roomId" | "roomName" | "roomNameTranslations">;

export type HotelRequest = {
  id: string;
  reservationNumber: string;
  guestName: string;
  mealPlan: MealPlan | null;
  checkIn: string;
  checkOut: string;
  occupancy: { adults: number; childAges: number[] };
  originalStay?: { checkIn: string; checkOut: string };
  details?: ReceivedEnquiryDetails | null;
  stayLabel: string;
  guestLabel: string;
  roomLabel: string;
  totalLabel: string;
  totalCents: number;
  currency: string;
  receivedAt: string;
  canDelete?: boolean | undefined;
  canArchiveFromRequests?: boolean | undefined;
  status: RequestStatus;
  statusLabel: string;
  nextAction?: string;
  attentionReason?: string | null;
  automaticOfferIssues?: AutomaticOfferIssue[];
  processingDeadlineAt?: string | null;
  note?: string;
  locale?: string;
  receivedVia?: ManualRequestSource | null;
  offerExpiresAt?: string | null;
  offerSentAt?: string | null;
  acceptedAt?: string | null;
  paymentLinkSentAt?: string | null;
  paymentLinkExpiresAt?: string | null;
  paymentLinkChannels?: { email: NonNullable<DeliverySummary["state"]> | null; whatsapp: NonNullable<DeliverySummary["state"]> | null };
  depositPaidAt?: string | null;
  depositPaidCents?: number | null;
  bankTransferRequestedAt?: string | null;
  nexiRequestedAt?: string | null;
  bookingFinalisedAt?: string | null;
  bookingCancelledAt?: string | null;
  bookingConfirmationNote?: string | null;
  bookingCancellationNote?: string | null;
  currentOfferId?: string | null;
  offerReactivation?: OfferReactivationDetails | null;
  proposalLinks?: ProposalLinks | null;
  proposals?: ReservationProposal[];
  offers?: ReservationOffer[];
  email: DeliverySummary;
  whatsapp: DeliverySummary;
};

export type DashboardSnapshot = {
  hasRequests: boolean;
  statusCounts: Record<RequestStatus, number>;
  pagination: import("@hotel/contracts").DashboardPagination;
  nextProcessingDeadlineAt?: string | null;
  requests: HotelRequest[];
};

export type HotelProfile = {
  id?: string;
  name: string;
  city: string;
  address: string;
  locationDescription: string;
  locationLink: import("@hotel/contracts").HotelLocationLink | null;
  countryCode: string;
  email: string;
  senderEmail?: string | null;
  currency: string;
  locale: string;
  timezone: string;
  description: string;
  phone: string;
  website: string;
  logoUrl: string;
  photoUrls: string[];
  servicePhotoUrls: string[];
  termsText: string;
  bookingMethod: string;
  cancellationPolicy: string;
  publicKey: string;
  allowedOrigins: string[];
  widgetCss: string;
  allowedCheckInDays: import("@hotel/contracts").HotelWeekday[];
};

export type HotelProfileInput = Omit<
  HotelProfile,
  "id" | "senderEmail" | "currency" | "timezone" | "publicKey" | "allowedOrigins" | "widgetCss" | "locationDescription" | "locationLink" | "bookingMethod" | "cancellationPolicy" | "allowedCheckInDays" | "servicePhotoUrls"
> & Partial<Pick<HotelProfile, "locationDescription" | "locationLink" | "bookingMethod" | "cancellationPolicy" | "servicePhotoUrls">>;

export type HotelIntakeSettings = Pick<HotelProfile, "publicKey" | "allowedOrigins" | "widgetCss">;

export type SessionUser = {
  uiLanguage?: "en" | "it" | null;
  id: string;
  email: string;
  displayName: string | null;
};

export type AuthSession = {
  accessToken: string;
  expiresAt: string;
  user: SessionUser;
};

export type BedType = "single" | "double" | "queen" | "king" | "sofa_bed" | "bunk" | "crib";

export type RoomBed = { type: BedType; count: number };

export type Room = {
  rateDiscounts?: import("@hotel/contracts").RoomDiscount[] | undefined;
  id: string;
  name: string;
  description: string | null;
  internalDescriptionNote?: string | null;
  roomCount: number;
  category?: import("@hotel/contracts").RoomCategory;
  bookingPreference: number;
  bookingPreferenceNote?: string | null;
  roomNumbers?: string[] | undefined;
  nameTranslations?: RoomNameTranslations | undefined;
  maxAdults: number;
  maxChildren: number;
  maxChildAge?: number | null;
  maxGuests: number;
  beds: RoomBed[];
  amenities: string[];
  photoUrls: string[];
  active: boolean;
};

export type RoomInput = Omit<Room, "id">;
export type LinkedRoom = Room & { archived?: boolean; sample?: true };

export type MealPlan = "BB" | "HB" | "FB";

export type RatePeriod = {
  id: string;
  roomId: string;
  planCode: string;
  planName: string;
  mealPlan: MealPlan;
  start: string;
  endInclusive: string;
  endExclusive: string;
  nightlyBaseCents: number;
  weeklyPrices?: import("@hotel/contracts").WeeklyPrices;
  packagePricing?: import("@hotel/contracts").PackagePricing;
  currency: "EUR";
  includedAdults: number;
  includedChildren: number;
  extraAdultCents: number;
  extraChildCents: number;
  boardAdultCents: number;
  boardChildCents: number;
  maxChildAge: number;
  minNights: number;
  active: boolean;
};

type RequiredRateFields = "planCode" | "planName" | "mealPlan" | "start" | "endInclusive" | "nightlyBaseCents";
export type RatePeriodInput = Pick<RatePeriod, RequiredRateFields> &
  Partial<Omit<RatePeriod, RequiredRateFields | "id" | "roomId" | "endExclusive">>;

export type RatePreview =
  | {
      ok: true;
      price: {
        currency: "EUR";
        totalCents: number;
        rateDiscountCents?: number;
        rateDiscountLines?: import("@hotel/contracts").RateDiscountLine[];
        roomDiscountLines?: import("@hotel/contracts").RoomDiscountLine[];
        nights: Array<{ date: string; totalCents: number; baseCents: number; extraAdultCents: number; extraChildCents: number; boardCents: number }>;
      };
    }
  | { ok: false; issues: Array<{ type: string; date?: string }> };

export type MessageChannel = "email" | "whatsapp";

export type MessageSettingsInput = MessageTemplateSettings;

export type MessageOfferContext = {
  url: string;
  hotelName: string;
  checkIn: string;
  checkOut: string;
  roomNames: string[];
  rooms?: RoomReference[];
};

export type MessagePreview =
  | { channel: "email"; subject: string; text: string; html: string; offer: MessageOfferContext }
  | { channel: "whatsapp"; text: string; offer: MessageOfferContext };

export type ConnectionStatus = {
  kind: "mail" | "waha";
  provider?: "google" | "microsoft" | "smtp" | null;
  senderEmail?: string | null;
  configured: boolean;
  available: boolean;
  state: string;
  lastCheckedAt: string | null;
  lastErrorCode: string | null;
  baseUrl?: string | null;
  sessionName?: string | null;
  phoneNumber?: string | null;
};

export type PlatformWhatsAppSession = {
  hotelId: string;
  hotelName: string;
  city: string;
  contactEmail: string | null;
  contactPhone: string | null;
  configured: boolean;
  health: "connected" | "connecting" | "attention" | "disconnected";
  providerStatus: string;
  phoneNumber: string | null;
  pushName: string | null;
  engine: string | null;
  messageCapping: { status: string; totalQuota: number | null; usedQuota: number | null; cycleEnd: number | null } | null;
  sessionName: string | null;
  lastCheckedAt: string | null;
  lastSuccessfulMessageAt: string | null;
  lastFailedMessageAt: string | null;
  lastErrorCode: string | null;
};

export type PlatformWhatsAppSnapshot = {
  provider: { configured: boolean; reachable: boolean; errorCode: string | null };
  counts: { total: number; connected: number; connecting: number; attention: number; disconnected: number };
  sessions: PlatformWhatsAppSession[];
};

export type NotificationSettings = {
  pushPaymentsAndErrors: true;
  pushAllRequests: boolean;
  pushDeviceRegistered: boolean;
  pushDeviceCount: number;
  emailIncomingRequests: boolean;
  emailAddress: string;
  emailDeliveryAvailable: boolean;
};

export type ClientProfile = {
  id: string;
  name: string;
  email: string | null;
  phone: string | null;
  requestPhone?: string;
  locale: string;
  notes: string;
  source: "manual" | "inquiry";
  acceptedProposal: boolean;
  firstInquiryAt: string | null;
  lastInquiryAt: string | null;
  createdAt: string;
  requestCount: number;
};
export type ClientInput = { name: string; email: string | null; phone: string | null; locale: string; notes: string };
export type ClientPage = { clients: ClientProfile[]; nextCursor: string | null };
export type ClientHistory = { requests: HotelRequest[]; nextCursor: string | null };
export type RequestClientStatus = { inquiryId: string; inContacts: boolean; clientId: string | null };
