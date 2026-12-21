import { hotelWeekdays, defaultMigrationTestingSettings, type BankTransferSettings, type MigrationTestingSettings, type PayPalSetupInput, type PaymentMethodsSettings } from "@hotel/contracts";
import type { ActionScope } from "@hotel/monitoring/actions";
import { cancelBookingSchema, finaliseBookingSchema, type AvailabilityRoom, type AvailabilityUpdate, type BookingOfferSelection, type CalendarQuery, type ReservationSchedule } from "@hotel/contracts";
import { nearestCalendarDay, sortRoomsByPriority } from "@hotel/domain";
import { demoCategoryRoomNumbers, demoRoomAvailability, demoStayRoomId, updateDemoRoomAvailability } from "./demo-availability";
import { refreshActionContext } from "@hotel/monitoring/actions";
import { actions } from "../monitoring/actions";
import { observe } from "@hotel/monitoring";
import { traceRequest } from "@hotel/monitoring/request";
import { monitor } from "../monitoring";
import { identifyMonitoringUser, identifyMonitoringHotel, clearMonitoringUser, monitoringIdentity as captureMonitoringIdentity } from "../monitoring/identity";
import { locale as uiLocale, getLanguage, t } from "../i18n";
import { canBulkDeleteRequest, hasAcceptedOffer, requestLabel } from "../requests/status";
import { newOfferKey, offerMoney } from "../requests/offer-format";
import { stayPricingForRequest } from "../calendar/stay-pricing";
import { AUTOMATIC_SENDING_TIMEOUT_MS, AUTOMATIC_SENDING_TIMEOUT_REASON, DEFAULT_PROPOSAL_DEADLINE_HOURS, guestEmailLanguageFor, proposalExpiresAt, type HotelEmailTemplate, type HotelWhatsAppTemplate, type ReactivateReservationOfferInput, type TemplateLanguage } from "@hotel/contracts";
import { DASHBOARD_PAGE_SIZE, MAX_RESERVATION_OFFERS, internationalGuestPhoneSchema, offerProposalId, dashboardQuerySchema, dashboardIncludesRequest, type BulkRequestDeletion, type BulkRequestDeletionResult, type RequestDeletionFilters, type RequestDeletionPreview, type DashboardCounts, type DashboardQuery, type ExpirationSettings, type OfferEditorData, type OfferQuote, type OfferSettings, type OfferSettingsUpdate, type PaymentAvailabilityData, type PaymentAvailabilitySettings, type ReservationOffer, type ReservationProposal, type SendReservationOffersInput } from "@hotel/contracts";
import { demoHasCustomRoomCase, demoOfferEditor, demoRooms, findDemoRoom, getDemoExpirationSettings, getDemoOfferSettings, getDemoPaymentAvailability, newDemoProposalExpiry, prefillDemoOffers, quoteDemoOffer, quoteDemoRoomStays, saveDemoExpirationSettings, saveDemoOfferSettings, saveDemoPaymentAvailability } from "./demo-offers";
import type { AutomaticOfferRules, ClientDeletionPreview, ClientDeletionQuery, RoomCapacityRuleUpdate } from "@hotel/contracts";
import { automaticOfferRulesSchema } from "@hotel/contracts";
import { PUBLIC_OFFER_PREVIEW_PATH, demoOfferSnapshot, type PublicOfferPreviewSelection } from "@hotel/templates";
import { demoMessageSettings, renderDemoMessagePreview } from "./demo-message-preview";
import type { ClientFilters, ClientFilterOptions, ClientPage, ClientHistory, ClientInput, ClientProfile, OfferShareMessage, RequestClientStatus } from "./types";
import type { ClientListGroup } from "@hotel/contracts/clients";
import { Platform } from "react-native";
import * as SecureStore from "expo-secure-store";
import { mockDashboard, mockProfile, refreshDemoSendingStatuses } from "./mock";
import { requestJson, RequestTimeoutError, SESSION_REQUEST_TIMEOUT_MS, SLOW_REQUEST_TIMEOUT_MS } from "./request-json";
import type {
  AuthSession,
  DashboardSnapshot,
  DeliverySummary,
  HotelProfile,
  HotelRequest,
  LinkedRoom,
  RequestStatus,
  ManualInquiryInput,
  ManualInquiryResult,
  ManualRequestSource,
  HotelProfileInput,
  HotelIntakeSettings,
  ConnectionStatus,
  NotificationSettings,
  PlatformWhatsAppSession,
  PlatformWhatsAppSnapshot,
  RatePeriod,
  RatePeriodInput,
  RatePreview,
  Room,
  RoomInput,
  SessionUser,
} from "./types";

const apiUrl = process.env.EXPO_PUBLIC_API_URL?.replace(/\/$/, "");


const sessionTokenKey = "hotel.session.token";
const webCookieSession = "web-cookie-session";
let volatileWebToken: string | null = null;

type ApiErrorPayload = {
  error?: { code?: string; message?: string; details?: unknown };
};

type ApiHotel = {
  id?: string;
  name: string;
  city?: string;
  address?: string | null;
  locationDescription?: string | null;
  locationLink?: HotelProfile["locationLink"];
  countryCode?: string;
  locale?: string;
  email?: string | null;
  senderEmail?: string | null;
  currency?: string;
  timezone?: string;
  description?: string | null;
  phone?: string | null;
  website?: string | null;
  logoUrl?: string | null;
  photoUrls?: string[];
  servicePhotoUrls?: string[];
  termsText?: string | null;
  bookingMethod?: string | null;
  cancellationPolicy?: string;
  allowedCheckInDays?: HotelProfile["allowedCheckInDays"];
  publicKey?: string;
  allowedOrigins?: string[];
  widgetCss?: string;
};

type ApiDeliveryState = NonNullable<DeliverySummary["state"]>;

type ApiDashboard = {
  hasRequests: boolean;
  nextProcessingDeadlineAt?: string | null;
  counts: DashboardCounts;
  pagination: DashboardSnapshot["pagination"];
  inquiries: Array<{
    id: string;
    reservationNumber: string;
    guestName: string;
    guestEmail: string | null;
    guestPhone: string | null;
    locale: string;
    note: string;
    receivedVia?: ManualRequestSource | null;
    offerExpiresAt: string | null;
    offerSentAt: string | null;
    acceptedAt: string | null;
    paymentLinkSentAt: string | null;
    paymentLinkExpiresAt?: string | null;
    paymentLinkChannels?: HotelRequest["paymentLinkChannels"];
    depositPaidAt?: string | null;
    depositPaidCents?: number | null;
    bankTransferRequestedAt?: string | null;
    nexiRequestedAt?: string | null;
    bookingFinalisedAt: string | null;
    bookingCancelledAt: string | null;
    bookingConfirmationNote?: string | null;
    bookingCancellationNote?: string | null;
    mealPlan: "BB" | "HB" | "FB" | null;
    checkIn: string;
    checkOut: string;
    occupancy: { adults: number; childAges: number[] };
    originalStay?: HotelRequest["originalStay"];
    details?: import("@hotel/contracts").ReceivedEnquiryDetails | null;
    offerSummary: { roomName: string; totalCents: number; currency: string } | null;
    currentOfferId?: string | null;
    proposalLinks?: HotelRequest["proposalLinks"];
    proposals?: HotelRequest["proposals"];
    offerReactivation?: HotelRequest["offerReactivation"];
    offers?: ReservationOffer[];
    channelStates: { email: ApiDeliveryState | null; whatsapp: ApiDeliveryState | null };
    channelDetails: {
      email: { state: ApiDeliveryState; attemptCount?: number; recipient: string; lastErrorCode: string | null; processedAt: string | null } | null;
      whatsapp: { state: ApiDeliveryState; attemptCount?: number; recipient: string; lastErrorCode: string | null; processedAt: string | null } | null;
    };
    canDelete?: boolean;
    canArchiveFromRequests?: boolean;
    workflowState: "new" | "offer_sent" | "requires_confirmation" | "payment_link_sent" | "booking_finalised" | "booking_cancelled" | "needs_attention";
    attentionReason: string | null;
    automaticOfferIssues?: HotelRequest["automaticOfferIssues"];
    processingDeadlineAt?: string | null;
    createdAt: string;
  }>;
};

export class ApiError extends Error {
  constructor(
    public readonly code: string,
    message: string,
    public readonly status?: number,
    public readonly details?: unknown,
  ) {
    super(message);
    this.name = "ApiError";
  }
}

const demoOfferSends = new Set<string>();

function requireApiUrl(): string {
  if (!apiUrl) {
    throw new ApiError(
      "API_NOT_CONFIGURED",
      "Set EXPO_PUBLIC_API_URL to use a real account.",
    );
  }
  return apiUrl;
}

async function readToken(): Promise<string | null> {
  if (Platform.OS === "web") return volatileWebToken;
  return SecureStore.getItemAsync(sessionTokenKey);
}

async function saveToken(token: string): Promise<void> {
  if (Platform.OS === "web") {
    // The real web token is stored only in the server-issued HttpOnly cookie.
    volatileWebToken = webCookieSession;
    return;
  }
  await SecureStore.setItemAsync(sessionTokenKey, token, {
    keychainAccessible: SecureStore.AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY,
  });
}

async function clearToken(): Promise<void> {
  if (Platform.OS === "web") {
    volatileWebToken = null;
    return;
  }
  await SecureStore.deleteItemAsync(sessionTokenKey);
}

async function performApiRequest<T>(
  path: string,
  options: RequestInit & { timeoutMs?: number } = {},
  token?: string | null,
  clearUnauthorized = true,
  signalScope?: ActionScope,
): Promise<T> {
  const baseUrl = requireApiUrl();
  const monitoringIdentity = captureMonitoringIdentity();
  return traceRequest(monitor, path, (options.method ?? "GET").toUpperCase(), Platform.OS === "web" && typeof window !== "undefined" ? window.location.origin : "", async (signalHeaders, received) => {
    const headers = new Headers(options.headers);
    for (const [name, value] of Object.entries(signalHeaders)) headers.set(name, value);
    headers.set("Accept", "application/json");
    headers.set("Accept-Language", getLanguage());
    if (options.body) headers.set("Content-Type", "application/json");
    if (token && token !== webCookieSession) headers.set("Authorization", `Bearer ${token}`);

    let response: Response;
    let payload: unknown;
    const { timeoutMs, ...requestOptions } = options;
    try {
      const result = await requestJson(`${baseUrl}${path}`, {
        ...requestOptions,
        headers,
        ...(Platform.OS === "web" ? { credentials: "include" as const } : {}),
      }, timeoutMs);
      response = result.response;
      received(response.status);
      payload = result.body;
    } catch (error) {
      if (error instanceof RequestTimeoutError) {
        const readOnly = ["GET", "HEAD", "OPTIONS"].includes((options.method ?? "GET").toUpperCase());
        throw new ApiError("REQUEST_TIMEOUT", readOnly ? error.message
          : "The server took too long to respond. The action may still complete. Refresh before trying again.");
      }
      throw new ApiError("NETWORK_ERROR", "Could not reach the server. Check your connection and try again.");
    }

    if (response.status === 204) return undefined as T;

    const body = payload as (ApiErrorPayload & T) | null;
    if (!response.ok) {
      if (response.status === 401 && token && clearUnauthorized) { await clearToken(); clearMonitoringUser(monitoringIdentity); }
      const serverError = body?.error;
      throw new ApiError(
        serverError?.code ?? "REQUEST_FAILED",
        serverError?.message ?? "The server could not complete the request.",
        response.status,
        serverError?.details,
      );
    }

    if (!body) throw new ApiError("INVALID_RESPONSE", "The server returned an empty response.", response.status);
    return body;
  }, signalScope);
}

function mapHotel(hotel: ApiHotel): HotelProfile {
  return {
    ...(hotel.id ? { id: hotel.id } : {}),
    name: hotel.name,
    city: hotel.city?.trim() ?? "",
    address: hotel.address ?? "",
    locationDescription: hotel.locationDescription ?? "",
    locationLink: hotel.locationLink ?? null,
    countryCode: hotel.countryCode?.trim().toUpperCase() ?? "IT",
    email: hotel.email ?? "",
    senderEmail: hotel.senderEmail ?? null,
    currency: hotel.currency ?? "EUR",
    locale: hotel.locale ?? "en-GB",
    timezone: hotel.timezone ?? "Europe/Rome",
    description: hotel.description ?? "",
    phone: hotel.phone ?? "",
    website: hotel.website ?? "",
    logoUrl: hotel.logoUrl ?? "",
    photoUrls: hotel.photoUrls ?? [],
    servicePhotoUrls: hotel.servicePhotoUrls ?? [],
    termsText: hotel.termsText ?? "",
    bookingMethod: hotel.bookingMethod ?? "",
    cancellationPolicy: hotel.cancellationPolicy ?? "",
    allowedCheckInDays: hotel.allowedCheckInDays ?? [...hotelWeekdays],
    publicKey: hotel.publicKey ?? "",
    allowedOrigins: hotel.allowedOrigins ?? [],
    widgetCss: hotel.widgetCss ?? "",
  };
}


async function requireToken(): Promise<string> {
  const token = await readToken();
  if (!token) throw new ApiError("NO_SESSION", "No saved session was found.", 401);
  return token;
}

// Contacts have their own short timeout and never participate in dashboard loading.

let demoMigrationTestingSettings = defaultMigrationTestingSettings;

function createApiClient(signalScope?: ActionScope) {
  const apiRequest = <T>(path: string, options: RequestInit & { timeoutMs?: number } = {}, token?: string | null, clearUnauthorized = true) => performApiRequest<T>(path, options, token, clearUnauthorized, signalScope);
async function authenticate(
  path: "/v1/auth/register" | "/v1/auth/login" | "/v1/auth/social",
  payload: Record<string, unknown>,
): Promise<AuthSession> {
  const monitoringIdentity = captureMonitoringIdentity();
  const response = await apiRequest<{ data: AuthSession }>(path, {
    method: "POST",
    body: JSON.stringify(payload),
  });
  await saveToken(response.data.accessToken);
  if (identifyMonitoringUser(response.data.user, monitoringIdentity)) refreshActionContext(monitor, signalScope, true);
  observe(() => monitor?.info("session.login.completed", { ...signalScope?.correlation, placement: "auth.authenticate" }));
  return response.data;
}

async function clientRequest<T>(path: string, options: RequestInit = {}): Promise<T> {
  const token = await requireToken();
  return apiRequest<T>(path, { ...options, timeoutMs: 4000 }, token, false);
}

return {
  async listClients(search = "", cursor?: string, filters: ClientFilters = {}, group: ClientListGroup = "clients"): Promise<ClientPage> {
    const query = new URLSearchParams({ search, group, ...(cursor ? { cursor } : {}) });
    for (const [key, value] of Object.entries(filters)) {
      if (value !== undefined) query.set(key, String(value));
    }
    return (await clientRequest<{ data: ClientPage }>(`/v1/clients?${query}`)).data;
  },
  async previewClientDeletion(query: ClientDeletionQuery): Promise<ClientDeletionPreview> {
    return (await clientRequest<{ data: ClientDeletionPreview }>("/v1/clients/bulk-delete/preview", {
      method: "POST", body: JSON.stringify(query),
    })).data;
  },
  async deleteClients(query: ClientDeletionQuery, revision: string): Promise<{ deleted: number }> {
    return (await clientRequest<{ data: { deleted: number } }>("/v1/clients/bulk-delete", {
      method: "POST", body: JSON.stringify({ query, revision }),
    })).data;
  },
  async getClientFilterOptions(): Promise<ClientFilterOptions> {
    return (await clientRequest<{ data: ClientFilterOptions }>("/v1/clients/filter-options")).data;
  },
  async createClient(input: ClientInput): Promise<{ client: ClientProfile; created: boolean }> {
    return (await clientRequest<{ data: { client: ClientProfile; created: boolean } }>("/v1/clients", { method: "POST", body: JSON.stringify(input) })).data;
  },
  async getClient(id: string): Promise<ClientProfile> {
    return (await clientRequest<{ data: { client: ClientProfile } }>(`/v1/clients/${encodeURIComponent(id)}`)).data.client;
  },
  async changeClientMembership(id: string, action: "add" | "remove"): Promise<void> {
    await clientRequest<void>(`/v1/clients/${encodeURIComponent(id)}`, { method: "PATCH", body: JSON.stringify({ action }) });
  },
  async getClientHistory(id: string, cursor?: string): Promise<ClientHistory> {
    const page = (await clientRequest<{ data: { requests: Array<{ id: string }>; nextCursor: string | null } }>(`/v1/clients/${encodeURIComponent(id)}/requests${cursor ? `?cursor=${encodeURIComponent(cursor)}` : ""}`)).data;
    if (!page.requests.length) return { ...page, requests: [] };
    const token = await requireToken();
    const response = await apiRequest<{ data: { inquiries: ApiDashboard["inquiries"] } }>("/v1/inquiries/summaries", {
      method: "POST", body: JSON.stringify({ inquiryIds: page.requests.map((request) => request.id) }),
    }, token);
    const requests = new Map(response.data.inquiries.map((inquiry) => [inquiry.id, mapRequest(inquiry)]));
    return { nextCursor: page.nextCursor, requests: page.requests.flatMap(({ id }) => requests.get(id) ? [requests.get(id)!] : []) };
  },
  async getRequestClientStatuses(inquiryIds: string[]): Promise<RequestClientStatus[]> {
    return (await clientRequest<{ data: { statuses: RequestClientStatus[] } }>("/v1/clients/request-statuses", { method: "POST", body: JSON.stringify({ inquiryIds }) })).data.statuses;
  },
  async addRequestClient(inquiryId: string): Promise<ClientProfile> {
    return (await clientRequest<{ data: { client: ClientProfile } }>(`/v1/inquiries/${encodeURIComponent(inquiryId)}/client`, { method: "POST" })).data.client;
  },
  register: (input: { displayName: string; email: string; password: string }) =>
    authenticate("/v1/auth/register", input),

  login: (input: { email: string; password: string }) =>
    authenticate("/v1/auth/login", input),

  async forgotPassword(email: string): Promise<void> {
    await apiRequest("/v1/auth/forgot-password", { method: "POST", body: JSON.stringify({ email }) });
  },

  async resetPassword(input: { token: string; password: string }): Promise<void> {
    const monitoringIdentity = captureMonitoringIdentity();
    await apiRequest<void>("/v1/auth/reset-password", { method: "POST", body: JSON.stringify(input) });
    await clearToken();
    clearMonitoringUser(monitoringIdentity);
  },

  async getPasswordResetAdminAccess(): Promise<boolean> {
    try {
      const { data } = await apiRequest<{ data: { enabled: boolean } }>("/v1/platform-admin/passwords/access");
      return data.enabled;
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) return false;
      throw error;
    }
  },

  async resetPasswordAsAdmin(input: { email: string; password: string; adminPassword: string }): Promise<void> {
    await apiRequest<void>("/v1/platform-admin/passwords/reset", { method: "POST", body: JSON.stringify(input) });
  },

  socialLogin: (input: { provider: "google" | "apple"; idToken: string }) =>
    authenticate("/v1/auth/social", input),

  async getSession(): Promise<SessionUser | null> {
    const monitoringIdentity = captureMonitoringIdentity();
    const token = await readToken();
    if (!token && Platform.OS !== "web") { clearMonitoringUser(); return null; }
    try {
      const response = await apiRequest<{ data: { user: SessionUser } }>(
        "/v1/auth/session",
        { timeoutMs: SESSION_REQUEST_TIMEOUT_MS },
        token,
      );
      if (Platform.OS === "web") volatileWebToken = webCookieSession;
      if (identifyMonitoringUser(response.data.user, monitoringIdentity)) refreshActionContext(monitor, signalScope);
      return response.data.user;
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) {
        await clearToken();
        clearMonitoringUser(monitoringIdentity);
        if (Platform.OS === "web") return null;
      }
      throw error;
    }
  },

  async updateLanguage(uiLanguage: "en" | "it"): Promise<void> {
    const token = await requireToken();
    await apiRequest("/v1/auth/preferences", { method: "PATCH", body: JSON.stringify({ uiLanguage }) }, token);
  },

  async logout(): Promise<void> {
    const monitoringIdentity = captureMonitoringIdentity();
    const token = await readToken();
    try {
      if (token) await apiRequest<void>("/v1/auth/logout", { method: "POST" }, token);
    } finally {
      // Capture the old identity before rotating; uploads never hold up logout.
      observe(() => {
        monitor?.action("session.logout", { ...signalScope?.correlation, placement: "auth.logout" });
        clearMonitoringUser(monitoringIdentity);
      });
      await clearToken();
    }
  },

  async createHotel(input: {
    name: string;
    city: string;
    countryCode: string;
    locale: string;
    email: string;
    logoUrl?: string;
  }): Promise<HotelProfile> {
    const monitoringIdentity = captureMonitoringIdentity();
    const token = await requireToken();
    const response = await apiRequest<{ data: { hotel: ApiHotel } }>(
      "/v1/hotel",
      {
        method: "POST",
        body: JSON.stringify({ ...input, currency: "EUR", timezone: "Europe/Rome" }),
      },
      token,
    );
    if (identifyMonitoringHotel(response.data.hotel, monitoringIdentity)) refreshActionContext(monitor, signalScope);
    return mapHotel(response.data.hotel);
  },

  async getHotel(): Promise<HotelProfile> {
    const monitoringIdentity = captureMonitoringIdentity();
    const token = await requireToken();
    const response = await apiRequest<{ data: { hotel: ApiHotel } }>("/v1/hotel", { timeoutMs: SESSION_REQUEST_TIMEOUT_MS }, token);
    if (identifyMonitoringHotel(response.data.hotel, monitoringIdentity)) refreshActionContext(monitor, signalScope);
    return mapHotel(response.data.hotel);
  },

  async updateHotel(input: Partial<HotelProfileInput & Pick<HotelProfile, "allowedCheckInDays">>): Promise<HotelProfile> {
    const monitoringIdentity = captureMonitoringIdentity();
    const token = await requireToken();
    const response = await apiRequest<{ data: { hotel: ApiHotel } }>(
      "/v1/hotel",
      {
        method: "PATCH",
        body: JSON.stringify({
          ...input,
          address: input.address === "" ? null : input.address,
          locationDescription: input.locationDescription === "" ? null : input.locationDescription,
          email: input.email === "" ? null : input.email,
          phone: input.phone === "" ? null : input.phone,
          website: input.website === "" ? null : input.website,
          description: input.description === "" ? null : input.description,
          logoUrl: input.logoUrl === "" ? null : input.logoUrl,
          termsText: input.termsText === "" ? null : input.termsText,
          bookingMethod: input.bookingMethod === "" ? null : input.bookingMethod,
        }),
      },
      token,
    );
    if (identifyMonitoringHotel(response.data.hotel, monitoringIdentity)) refreshActionContext(monitor, signalScope);
    return mapHotel(response.data.hotel);
  },

  async updateIntakeSettings(settings: Partial<Omit<HotelIntakeSettings, "publicKey">>): Promise<HotelIntakeSettings> {
    const token = await requireToken();
    const response = await apiRequest<{ data: HotelIntakeSettings }>(
      "/v1/hotel/intake-settings",
      { method: "PUT", body: JSON.stringify(settings) },
      token,
    );
    return response.data;
  },

  async getRoomAvailability({ near, ...range }: CalendarQuery, demo: boolean): Promise<{ rooms: AvailabilityRoom[]; nearestDay?: string | null }> {
    const data = demo ? demoRoomAvailability(range, near)
      : (await apiRequest<{ data: { rooms: AvailabilityRoom[]; nearestDay?: string | null } }>(
        `/v1/room-availability?${new URLSearchParams({ ...range, ...(near ? { near } : {}) })}`, {}, await requireToken())).data;
    return { ...data, rooms: sortRoomsByPriority(data.rooms) };
  },
  async updateRoomAvailability(input: AvailabilityUpdate, demo: boolean): Promise<void> {
    if (demo) return updateDemoRoomAvailability(input);
    await apiRequest<void>("/v1/room-availability", { method: "PUT", body: JSON.stringify(input) }, await requireToken());
  },
  async getReservationSchedule({ near, ...range }: CalendarQuery, demo: boolean): Promise<ReservationSchedule> {
    if (demo) {
      const booked = mockDashboard.requests.filter((item) => item.status === "booked");
      const stays = booked.filter((item) => item.checkIn < range.endExclusive && item.checkOut >= range.start)
        .map((request) => {
          const { id, reservationNumber, guestName, checkIn, checkOut, roomLabel, occupancy } = request;
          const assignedRoomNumber = request.offers?.find(({ status }) => status === "accepted")?.assignedRoomNumber;
          return { id, reservationNumber, guestName, checkIn, checkOut, roomName: roomLabel,
            roomId: demoStayRoomId(request),
            ...(assignedRoomNumber ? { assignedRoomNumber } : {}),
            guestCounts: { adults: occupancy.adults, children: occupancy.childAges.length },
            categoryRoomNumbers: demoCategoryRoomNumbers(request), pricing: stayPricingForRequest(request) };
        });
      const roomCapacity = demoRooms.reduce((total, room) => total + (room.active ? room.roomCount : 0), 0);
      return { stays, roomCapacity, ...(near ? {
        nearestDay: nearestCalendarDay(near, booked.map(({ checkIn, checkOut }) => ({ start: checkIn, endInclusive: checkOut }))),
      } : {}) };
    }
    const response = await apiRequest<{ data: ReservationSchedule }>(
      `/v1/reservation-schedule?${new URLSearchParams({ ...range, ...(near ? { near } : {}) })}`, {}, await requireToken());
    return response.data;
  },

  async listRooms(options: { demo?: boolean } = {}): Promise<Room[]> {
    if (options.demo) return demoRooms.flatMap(({ id }) => {
      const room = findDemoRoom(id);
      return room ? [room] : [];
    });
    const token = await requireToken();
    const response = await apiRequest<{ data: { rooms: Room[] } }>("/v1/rooms", {}, token);
    return response.data.rooms;
  },

  async getRoom(roomId: string, options: { demo?: boolean } = {}): Promise<LinkedRoom> {
    // Unsaved message templates preview with the built-in proposal's sample rooms.
    if (options.demo || demoOfferSnapshot.options.some((option) => option.roomId === roomId)) {
      const room = findDemoRoom(roomId);
      if (!room) throw new ApiError("ROOM_NOT_FOUND", "Room was not found.");
      return { ...room, sample: true };
    }
    const token = await requireToken();
    const response = await apiRequest<{ data: { room: LinkedRoom } }>(
      `/v1/rooms/${encodeURIComponent(roomId)}?includeArchived=true`, {}, token,
    );
    return response.data.room;
  },

  async createRoom(input: RoomInput): Promise<Room> {
    const token = await requireToken();
    const response = await apiRequest<{ data: { room: Room } }>(
      "/v1/rooms",
      { method: "POST", body: JSON.stringify(input) },
      token,
    );
    return response.data.room;
  },

  async importRoomChart(input: import("@hotel/contracts").RoomChartImport): Promise<Room[]> {
    const token = await requireToken();
    const response = await apiRequest<{ data: { rooms: Room[] } }>(
      "/v1/rooms/import-categories", { method: "POST", body: JSON.stringify(input) }, token,
    );
    return response.data.rooms;
  },

  async copyRoom(roomId: string, input: { name: string; roomNumbers?: string[]; copyPhotos?: boolean }): Promise<Room> {
    const token = await requireToken();
    const response = await apiRequest<{ data: { room: Room } }>(
      `/v1/rooms/${encodeURIComponent(roomId)}/copy`,
      { method: "POST", body: JSON.stringify(input) },
      token,
    );
    return response.data.room;
  },

  async updateRoom(roomId: string, input: Partial<RoomInput>): Promise<Room> {
    const token = await requireToken();
    const response = await apiRequest<{ data: { room: Room } }>(
      `/v1/rooms/${encodeURIComponent(roomId)}`,
      { method: "PATCH", body: JSON.stringify(input) },
      token,
    );
    return response.data.room;
  },

  async deleteRoom(roomId: string): Promise<void> {
    const token = await requireToken();
    try {
      await apiRequest<void>(`/v1/rooms/${encodeURIComponent(roomId)}`, { method: "DELETE" }, token);
    } catch (error) {
      // A retry after a completed removal can return ROOM_NOT_FOUND.
      if (!(error instanceof ApiError && error.code === "ROOM_NOT_FOUND")) throw error;
    }
  },

  async listRates(roomId: string): Promise<RatePeriod[]> {
    const token = await requireToken();
    const response = await apiRequest<{ data: { ratePeriods: RatePeriod[] } }>(
      `/v1/rooms/${encodeURIComponent(roomId)}/rates`,
      {},
      token,
    );
    return response.data.ratePeriods;
  },

  async createRate(roomId: string, input: RatePeriodInput): Promise<RatePeriod> {
    const token = await requireToken();
    const response = await apiRequest<{ data: { ratePeriod: RatePeriod } }>(
      `/v1/rooms/${encodeURIComponent(roomId)}/rates`,
      { method: "POST", body: JSON.stringify(input) },
      token,
    );
    return response.data.ratePeriod;
  },

  async updateRate(roomId: string, ratePeriodId: string, input: Partial<RatePeriodInput>): Promise<RatePeriod> {
    const token = await requireToken();
    const response = await apiRequest<{ data: { ratePeriod: RatePeriod } }>(
      `/v1/rooms/${encodeURIComponent(roomId)}/rates/${encodeURIComponent(ratePeriodId)}`,
      { method: "PATCH", body: JSON.stringify(input) },
      token,
    );
    return response.data.ratePeriod;
  },

  async uploadImage(input: { base64: string; mimeType: "image/jpeg" | "image/png" | "image/webp" }): Promise<string> {
    const token = await requireToken();
    try {
      const response = await apiRequest<{ data: { url: string } }>(
        "/v1/media/images",
        { method: "POST", body: JSON.stringify(input), timeoutMs: SLOW_REQUEST_TIMEOUT_MS },
        token,
      );
      return response.data.url;
    } catch (error) {
      if (error instanceof ApiError && error.status === 413) {
        throw new ApiError("IMAGE_TOO_LARGE", "This image is too large to upload. Choose a smaller file.", error.status);
      }
      throw error;
    }
  },

  async previewRate(
    roomId: string,
    input: { planCode: string; mealPlan: "BB" | "HB" | "FB"; checkIn: string; checkOut: string; adults: number; childAges: number[] },
  ): Promise<RatePreview> {
    const token = await requireToken();
    const response = await apiRequest<{ data: { preview: RatePreview } }>(
      `/v1/rooms/${encodeURIComponent(roomId)}/rates/preview`,
      {
        method: "POST",
        body: JSON.stringify({
          planCode: input.planCode,
          mealPlan: input.mealPlan,
          checkIn: input.checkIn,
          checkOut: input.checkOut,
          occupancy: { adults: input.adults, childAges: input.childAges },
        }),
      },
      token,
    );
    return response.data.preview;
  },

  async getPublicOfferPreviewUrl({ page, paymentState, bookingFinalised, language }: PublicOfferPreviewSelection, demo: boolean) {
    const base = demo ? `${apiUrl ?? "https://ospio.online"}${PUBLIC_OFFER_PREVIEW_PATH}/demo`
      : (await apiRequest<{ data: { url: string } }>("/v1/hotel/public-offer-preview-link", {}, await requireToken())).data.url;
    const bookingStatus = bookingFinalised ? "confirmed" : "pending";
    return `${base}/${page}/${paymentState}/${bookingStatus}?lang=${language}`;
  },

  async listMessageTemplates(language: TemplateLanguage) {
    const token = await requireToken();
    const response = await apiRequest<{ data: { templates: HotelEmailTemplate[]; whatsappTemplates: HotelWhatsAppTemplate[] } }>(
      `/v1/hotel/email-templates?language=${encodeURIComponent(language)}`,
      {},
      token,
    );
    return response.data;
  },

  async getConnections(): Promise<ConnectionStatus[]> {
    const token = await requireToken();
    const response = await apiRequest<{ data: { connections: ConnectionStatus[] } }>(
      "/v1/connections",
      {},
      token,
    );
    return response.data.connections;
  },

  async disconnectMail(): Promise<ConnectionStatus> {
    const token = await requireToken();
    const response = await apiRequest<{ data: { connection: ConnectionStatus } }>(
      "/v1/connections/mail",
      { method: "DELETE" },
      token,
    );
    return response.data.connection;
  },

  async connectWaha(): Promise<{ connection: ConnectionStatus; qrCode: string | null }> {
    const token = await requireToken();
    const response = await apiRequest<{
      data: { connection: ConnectionStatus; qrCode: string | null };
    }>(
      "/v1/connections/waha/connect",
      { method: "POST" },
      token,
    );
    return response.data;
  },

  async checkWaha(): Promise<ConnectionStatus> {
    const token = await requireToken();
    const response = await apiRequest<{ data: { connection: ConnectionStatus } }>(
      "/v1/connections/waha/check",
      { method: "POST" },
      token,
    );
    return response.data.connection;
  },

  async disconnectWaha(): Promise<ConnectionStatus> {
    const token = await requireToken();
    const response = await apiRequest<{ data: { connection: ConnectionStatus } }>(
      "/v1/connections/waha",
      { method: "DELETE" },
      token,
    );
    return response.data.connection;
  },

  async getNotificationSettings(): Promise<NotificationSettings> {
    const token = await requireToken();
    const response = await apiRequest<{ data: { settings: NotificationSettings } }>("/v1/notifications/settings", {}, token);
    return response.data.settings;
  },

  async updateNotificationSettings(input: { pushAllRequests: boolean; emailIncomingRequests: boolean; emailAddress: string | null }): Promise<NotificationSettings> {
    const token = await requireToken();
    const response = await apiRequest<{ data: { settings: NotificationSettings } }>(
      "/v1/notifications/settings",
      { method: "PUT", body: JSON.stringify(input) },
      token,
    );
    return response.data.settings;
  },

  async registerPushDevice(input: { expoPushToken: string; platform: "ios" | "android"; deviceName: string | null }): Promise<NotificationSettings> {
    const token = await requireToken();
    const response = await apiRequest<{ data: { settings: NotificationSettings } }>(
      "/v1/notifications/devices",
      { method: "POST", body: JSON.stringify(input) },
      token,
    );
    return response.data.settings;
  },

  async getPlatformAdminAccess(): Promise<boolean> {
    const token = await requireToken();
    const response = await apiRequest<{ data: { enabled: boolean } }>("/v1/platform-admin/access", {}, token);
    return response.data.enabled;
  },

  async getPlatformWhatsAppSessions(): Promise<PlatformWhatsAppSnapshot> {
    const token = await requireToken();
    const response = await apiRequest<{ data: PlatformWhatsAppSnapshot }>(
      "/v1/platform-admin/whatsapp/sessions",
      {},
      token,
    );
    return response.data;
  },

  async restartPlatformWhatsAppSession(hotelId: string): Promise<PlatformWhatsAppSession> {
    const token = await requireToken();
    const response = await apiRequest<{ data: { session: PlatformWhatsAppSession } }>(
      `/v1/platform-admin/whatsapp/hotels/${encodeURIComponent(hotelId)}/restart`,
      { method: "POST" },
      token,
    );
    return response.data.session;
  },

  async startGoogleOAuth(): Promise<{ authorizationUrl: string; expiresAt: string }> {
    const token = await requireToken();
    const response = await apiRequest<{ data: { authorizationUrl: string; expiresAt: string } }>(
      "/v1/connections/google/oauth/start",
      {},
      token,
    );
    return response.data;
  },

  async detectMailProvider(email: string): Promise<{ provider: "google" | "microsoft" | "smtp"; confidence: string }> {
    const token = await requireToken(); const response = await apiRequest<{ data: { provider: "google" | "microsoft" | "smtp"; confidence: string } }>("/v1/connections/mail/detect", { method: "POST", body: JSON.stringify({ email }) }, token); return response.data;
  },
  async startMailOAuth(provider: "google" | "microsoft", email: string): Promise<{ authorizationUrl: string; expiresAt: string }> {
    const token = await requireToken(); const response = await apiRequest<{ data: { authorizationUrl: string; expiresAt: string } }>(`/v1/connections/mail/${provider}/oauth/start`, { method: "POST", body: JSON.stringify({ email }) }, token); return response.data;
  },
  async connectSmtp(input: { email: string; hostname: string; port: 465 | 587; username: string; appPassword: string; encryption: "tls" | "starttls" }): Promise<ConnectionStatus> {
    const token = await requireToken(); const response = await apiRequest<{ data: { connection: ConnectionStatus } }>("/v1/connections/mail/smtp", { method: "POST", body: JSON.stringify(input), timeoutMs: SLOW_REQUEST_TIMEOUT_MS }, token); return response.data.connection;
  },

  async createManualRequest(input: ManualInquiryInput, idempotencyKey: string, options: { demo?: boolean } = {}): Promise<ManualInquiryResult> {
    if (options.demo) {
      const id = `manual:${idempotencyKey}`;
      const existing = mockDashboard.requests.find((request) => request.id === id);
      if (existing) {
        return { inquiryId: id, reservationNumber: existing.reservationNumber, automated: !!existing.offers?.length,
          attentionReason: existing.attentionReason ?? null, deliveriesScheduled: 0, replayed: true };
      }
      const firstNumber = Math.max(0, ...mockDashboard.requests.map((request) => Number(request.reservationNumber))) + 1;
      const nights = nightsBetween(input.checkIn, input.checkOut);
      const phone = internationalGuestPhoneSchema.safeParse(input.guest.phone);
      const details = !phone.success && input.guest.phone
        ? { ...input.details, phoneWithoutCountryCode: input.guest.phone } : input.details ?? null;
      const offerContext = { id, guestName: input.guest.name, checkIn: input.checkIn, checkOut: input.checkOut,
        occupancy: input.occupancy, mealPlan: input.mealPlan, details };
      const multipleRooms = !!details?.additionalRooms?.length;
      const customRoomCase = input.sendOffer && (multipleRooms || !input.offers?.length) && demoHasCustomRoomCase(offerContext);
      const roomQuotes = multipleRooms || customRoomCase
        ? input.sendOffer ? quoteDemoRoomStays(offerContext, (range) => demoRoomAvailability(range).rooms) : []
        : [input.offers?.map((offer) => quoteDemoOffer(offerContext, offer)) ??
          (input.sendOffer ? demoOfferEditor(offerContext, true).suggestions : [])];
      const requests = (roomQuotes.length ? roomQuotes : [[]]).map((quotes, index): HotelRequest => {
        const reservationNumber = String(firstNumber + index);
        const currentOfferId = quotes.length ? `00000000-0000-4000-8000-${reservationNumber.padStart(12, "0")}` : null;
        const expiresAt = newDemoProposalExpiry();
        const offers: ReservationOffer[] = quotes.map((quote, option) => ({
          ...quote, id: `${currentOfferId}:${option}`, status: "available", expiresAt,
        }));
        const first = offers[0];
        const occupancy = first?.occupancy ?? input.occupancy;
        const status = input.sendOffer && first ? "new" : "attention";
        return {
          id: index ? `${id}:room:${index + 1}` : id, reservationNumber, guestName: input.guest.name,
          mealPlan: first?.mealPlan ?? input.mealPlan, checkIn: input.checkIn, checkOut: input.checkOut, occupancy,
          details: multipleRooms && first ? { ...details, additionalRooms: [] } : details,
          stayLabel: `${input.checkIn} — ${input.checkOut} · ${countLabel(nights, "night", "nights")}`,
          guestLabel: `${countLabel(occupancy.adults, "adult", "adults")}${occupancy.childAges.length ? ` · ${countLabel(occupancy.childAges.length, "child", "children")}` : ""}`,
          roomLabel: first?.roomName ?? "No offer created",
          totalLabel: first ? new Intl.NumberFormat(uiLocale(), { style: "currency", currency: "EUR" }).format(first.totalCents / 100) : "—",
          totalCents: first?.totalCents ?? 0, currency: "EUR", currentOfferId, offers,
          offerExpiresAt: first ? expiresAt : null,
          receivedAt: new Date().toISOString(), receivedVia: input.receivedVia,
          status, statusLabel: requestLabel(status), attentionReason: status === "new" ? null : "manual_review",
          ...(input.sendOffer && !first && (customRoomCase || multipleRooms) ? {
            automaticOfferIssues: [{ type: customRoomCase ? "custom_room_case_unavailable" : "multi_room_offer_unavailable" }],
          } : {}),
          note: input.note, locale: input.guest.language,
          email: { status: "unused", ...(input.guest.email ? { recipient: input.guest.email } : {}) },
          whatsapp: { status: "unused", ...(phone.success ? { recipient: phone.data } : {}) },
        };
      });
      mockDashboard.requests.unshift(...requests);
      const primary = requests[0]!;
      return { inquiryId: id, reservationNumber: primary.reservationNumber, automated: !!primary.offers?.length,
        attentionReason: primary.attentionReason ?? null, ...(requests.length > 1 ? { roomProposalCount: requests.length } : {}),
        deliveriesScheduled: 0, replayed: false };
    }
    const token = await requireToken();
    const response = await apiRequest<{ data: ManualInquiryResult }>("/v1/inquiries", {
      method: "POST", headers: { "Idempotency-Key": idempotencyKey }, body: JSON.stringify(input),
    }, token);
    return response.data;
  },
  async getDashboard(options: { demo?: boolean } & Partial<DashboardQuery> = {}): Promise<DashboardSnapshot> {
    const { demo, ...parameters } = options;
    const query = dashboardQuerySchema.parse({ limit: DASHBOARD_PAGE_SIZE, ...parameters });
    if (options.demo) {
      await new Promise((resolve) => setTimeout(resolve, 240));
      refreshDemoSendingStatuses();
      const requests = mockDashboard.requests;
      const day = new Intl.DateTimeFormat("en-CA", { timeZone: mockProfile.timezone });
      const today = day.format(new Date());
      const receivedToday = (request: HotelRequest) => day.format(new Date(request.receivedAt)) === today;
      const reservationNumber = /^#?\s*0*(\d+)$/.exec(query.search)?.[1];
      const filtered = requests.filter((request) => dashboardIncludesRequest(query, request.status, receivedToday(request)) && (query.status === "all" || request.status === query.status) && (!query.search ||
        (reservationNumber !== undefined ? request.reservationNumber === reservationNumber :
          [request.guestName, request.mealPlan ?? "", request.email.recipient ?? "", request.whatsapp.recipient ?? "", request.stayLabel, request.roomLabel, request.guestLabel, request.statusLabel, t(request.statusLabel)]
            .some((value) => value.toLocaleLowerCase().includes(query.search.toLocaleLowerCase())))));
      const direction = query.sort === "asc" ? 1 : -1;
      filtered.sort((left, right) => direction * (Date.parse(left.receivedAt) - Date.parse(right.receivedAt) || left.id.localeCompare(right.id)));
      const page = Math.min(query.page, Math.max(1, Math.ceil(filtered.length / query.limit)));
      const statusCounts: DashboardSnapshot["statusCounts"] = { new: 0, waiting: 0, payment: 0, completed: 0, booked: 0, cancelled: 0, attention: 0 };
      for (const request of requests) statusCounts[request.status]++;
      return { hasRequests: requests.length > 0, statusCounts,
        pagination: { page, limit: query.limit, total: filtered.length },
        nextProcessingDeadlineAt: requests.filter((request) => request.status === "new" && request.processingDeadlineAt)
          .map((request) => request.processingDeadlineAt!).sort()[0] ?? null,
        requests: filtered.slice((page - 1) * query.limit, page * query.limit),
      };
    }
    const token = await requireToken();
    const search = new URLSearchParams(Object.entries(query).map(([key, value]) => [key, String(value)]));
    const response = await apiRequest<{ data: ApiDashboard }>(`/v1/dashboard?${search}`, {}, token);
    return mapDashboard(response.data);
  },
  async getRequest(id: string, options: { demo?: boolean } = {}): Promise<HotelRequest> {
    if (options.demo) {
      refreshDemoSendingStatuses();
      const request = mockDashboard.requests.find((item) => item.id === id);
      if (!request) throw new ApiError("INQUIRY_NOT_FOUND", "Reservation was not found.");
      return prefillDemoOffers(request);
    }
    const token = await requireToken();
    const response = await apiRequest<{ data: { inquiry: ApiDashboard["inquiries"][number] } }>(`/v1/inquiries/${encodeURIComponent(id)}`, {}, token);
    return mapRequest(response.data.inquiry);
  },
  async deleteRequest(id: string, options: { demo?: boolean } = {}): Promise<void> {
    if (options.demo) {
      const request = mockDashboard.requests.find((item) => item.id === id);
      if (request && hasAcceptedOffer(request)) throw new ApiError("RESERVATION_ACCEPTED", "An offer has already been accepted for this reservation.");
      mockDashboard.requests = mockDashboard.requests.filter((item) => item.id !== id);
      return;
    }
    const token = await requireToken();
    try {
      await apiRequest<void>(`/v1/inquiries/${encodeURIComponent(id)}`, { method: "DELETE" }, token);
    } catch (error) {
      if (!(error instanceof ApiError && error.code === "INQUIRY_NOT_FOUND")) throw error;
    }
  },
  async previewRequestDeletion(filters: RequestDeletionFilters, options: { demo?: boolean } = {}): Promise<RequestDeletionPreview> {
    if (options.demo) return demoRequestDeletionPlan(filters).preview;
    const token = await requireToken();
    return (await apiRequest<{ data: RequestDeletionPreview }>("/v1/inquiries/bulk-delete/preview", {
      method: "POST", body: JSON.stringify(filters),
    }, token)).data;
  },
  async deleteRequests(input: BulkRequestDeletion, options: { demo?: boolean } = {}): Promise<BulkRequestDeletionResult> {
    if (options.demo) {
      refreshDemoSendingStatuses();
      const changed = () => new ApiError("REQUEST_DELETION_CHANGED", "The matching requests changed. Review the matches again.");
      let ids: Set<string>;
      if ("filters" in input) {
        const plan = demoRequestDeletionPlan(input.filters);
        if (plan.preview.revision !== input.revision) throw changed();
        ids = new Set(plan.ids);
      } else {
        ids = new Set(input.ids);
        const requests = mockDashboard.requests.filter(({ id }) => ids.has(id));
        if (input.archiveIds?.length || requests.length !== ids.size || requests.some((request) => !canBulkDeleteRequest(request))) throw changed();
      }
      mockDashboard.requests = mockDashboard.requests.filter(({ id }) => !ids.has(id));
      return { deleted: ids.size, archived: 0 };
    }
    const token = await requireToken();
    const response = await apiRequest<{ data: BulkRequestDeletionResult }>("/v1/inquiries/bulk-delete", {
      method: "POST", body: JSON.stringify(input),
    }, token);
    return { deleted: response.data.deleted, archived: response.data.archived ?? 0 };
  },
  async confirmRequestPhone(id: string, phone: string): Promise<HotelRequest> {
    const token = await requireToken();
    const response = await apiRequest<{ data: { inquiry: ApiDashboard["inquiries"][number] } }>(
      `/v1/inquiries/${encodeURIComponent(id)}/phone`, { method: "PUT", body: JSON.stringify({ phone }) }, token,
    );
    return mapRequest(response.data.inquiry);
  },
  async getOfferShareMessage(id: string, channel: "email" | "whatsapp", options: { demo?: boolean; language?: "en" | "it" } = {}): Promise<OfferShareMessage> {
    if (options.demo) {
      const source = mockDashboard.requests.find((item) => item.id === id);
      if (!source) throw new ApiError("INQUIRY_NOT_FOUND", "Request was not found.");
      if (source.status === "cancelled") throw new ApiError("OFFER_REVOKED", "This offer has been revoked.");
      const request = prefillDemoOffers(source);
      const offers = (request.offers ?? []).filter((offer) => offerProposalId(offer) === request.currentOfferId);
      if (offers.some(({ status }) => status === "revoked")) throw new ApiError("OFFER_REVOKED", "This offer has been revoked.");
      const snapshot = { ...demoOfferSnapshot, inquiryId: request.id,
        hotelSnapshot: { ...demoOfferSnapshot.hotelSnapshot, name: mockProfile.name },
        guestSnapshot: { ...demoOfferSnapshot.guestSnapshot, name: request.guestName, checkIn: request.checkIn, checkOut: request.checkOut,
          occupancy: request.occupancy, mealPlan: request.mealPlan ?? "BB" as const },
        options: offers.map((offer) => ({ ...offer, planCode: offer.planCode ?? "personal", mealPlan: offer.mealPlan ?? request.mealPlan ?? "BB" as const, nights: offer.nights ?? [] })),
      };
      const language = channel === "email" ? guestEmailLanguageFor(request.locale) : options.language ?? "it";
      const preview = renderDemoMessagePreview(channel, demoMessageSettings, apiUrl ?? "https://ospio.online", language, snapshot);
      const summary = { offerId: request.currentOfferId ?? request.id, offers, proposalUrl: preview.offer.url, language };
      return preview.channel === "email"
        ? { ...summary, channel: "email", subject: preview.subject, text: preview.text }
        : { ...summary, channel: "whatsapp", text: preview.text };
    }
    const token = await requireToken();
    const response = await apiRequest<{ data: { message: OfferShareMessage } }>(
      `/v1/inquiries/${encodeURIComponent(id)}/share-message?channel=${channel}${options.language ? `&language=${options.language}` : ""}`,
      {},
      token,
    );
    return response.data.message;
  },
  async markManualOfferSent(id: string, offerId: string, channel: "email" | "whatsapp", language: TemplateLanguage, idempotencyKey: string, options: { demo?: boolean } = {}): Promise<HotelRequest> {
    if (options.demo) {
      const request = mockDashboard.requests.find((item) => item.id === id);
      if (!request) throw new ApiError("INQUIRY_NOT_FOUND", "Request was not found.");
      const recipient = request[channel].recipient;
      if (!recipient || !request.currentOfferId) throw new ApiError("OFFER_NOT_FOUND", "Offer was not found.");
      if (request.currentOfferId !== offerId) throw new ApiError("OFFERS_CHANGED", "Refresh the reservation before confirming.");
      if (request.offers?.some(({ status }) => status === "revoked")) throw new ApiError("OFFER_REVOKED", "This offer has been revoked.");
      const sentAt = new Date().toISOString();
      request[channel] = { status: "sent", state: "provider_accepted", attemptCount: 0, recipient, lastErrorCode: null, processedAt: sentAt };
      request.proposals = demoProposals(request).map((proposal) => {
        const history = proposal.messageHistory ?? [];
        if (proposal.id !== offerId || history.some(({ id: messageId }) => messageId === idempotencyKey)) return proposal;
        return { ...proposal, messageHistory: [
          { id: idempotencyKey, groupId: offerId, template: { channel, kind: "stay_proposal", language }, sentAt, recipient },
          ...history,
        ] };
      });
      Object.assign(request, { status: "waiting", statusLabel: requestLabel("waiting"), offerSentAt: sentAt, processingDeadlineAt: null, attentionReason: null, nextAction: undefined });
      return { ...request };
    }
    const token = await requireToken();
    const response = await apiRequest<{ data: { inquiry: ApiDashboard["inquiries"][number] } }>(`/v1/inquiries/${encodeURIComponent(id)}/manual-sent`, {
      method: "POST",
      headers: { "Idempotency-Key": idempotencyKey },
      body: JSON.stringify({ offerId, channel, language }),
    }, token);
    return mapRequest(response.data.inquiry);
  },
  async sendReservationOffers(id: string, input: SendReservationOffersInput, idempotencyKey: string, options: { demo?: boolean } = {}): Promise<HotelRequest> {
    if (options.demo) {
      const request = mockDashboard.requests.find((item) => item.id === id);
      if (!request) throw new ApiError("INQUIRY_NOT_FOUND", "Reservation was not found.");
      const sendKey = JSON.stringify([id, idempotencyKey]);
      if (demoOfferSends.has(sendKey)) return request;
      if (hasAcceptedOffer(request) || request.paymentLinkSentAt) throw new ApiError("RESERVATION_ACCEPTED", "An offer has already been accepted.");
      const previous = prefillDemoOffers(request).offers ?? [];
      const base = previous.filter((offer) => offerProposalId(offer) === input.baseOfferId);
      const sendNotifications = input.sendNotifications !== false;
      if (input.baseOfferId && !base.length) throw new ApiError("OFFERS_CHANGED", "Refresh the reservation before editing.");
      if (base.some(({ status }) => status === "revoked")) throw new ApiError("OFFER_REVOKED", "This offer has been revoked.");
      const currentProposals = demoProposals(request);
      const grouped = Boolean(input.baseOfferId || input.groupOptions);
      if (!input.baseOfferId && currentProposals.length + (grouped ? 1 : input.offers.length) > MAX_RESERVATION_OFFERS) {
        throw new ApiError("OFFER_LIMIT", "A reservation can have up to 10 offers.");
      }
      const proposals = currentProposals.filter(({ id }) => id !== input.baseOfferId);
      const baseProposal = currentProposals.find(({ id }) => id === input.baseOfferId);
      const baseValidity = baseProposal?.validityHours;
      const defaultValidity = getDemoOfferSettings().proposalDeadlineHours;
      const now = new Date();
      const offers: ReservationOffer[] = input.offers.map((offer, index) => {
        const proposalVersionId = grouped || index === 0 ? idempotencyKey : newOfferKey();
        const validityHours = !sendNotifications ? baseValidity ?? defaultValidity : defaultValidity;
        const expiresAt = !sendNotifications && base[0] ? base[0].expiresAt : proposalExpiresAt(now, validityHours).toISOString();
        if (!proposals.some(({ id }) => id === proposalVersionId)) {
          proposals.push({ id: proposalVersionId, validityHours, reactivation: null, links: baseProposal?.links ?? null, messageHistory: baseProposal?.messageHistory ?? [] });
        }
        return { ...quoteDemoOffer(request, offer), id: `${proposalVersionId}:${grouped ? index : 0}`, proposalVersionId,
          status: Date.parse(expiresAt) > now.getTime() ? "available" : "expired", expiresAt };
      });
      if (sendNotifications) queueDemoOfferDelivery(request);
      Object.assign(request, {
        offers: [...previous.filter((offer) => offerProposalId(offer) !== input.baseOfferId), ...offers],
        proposals, locale: input.language ?? request.locale,
      });
      updateDemoPrimaryProposal(request);
      demoOfferSends.add(sendKey);
      return { ...request };
    }
    const token = await requireToken();
    const response = await apiRequest<{ data: { inquiry: ApiDashboard["inquiries"][number] } }>(`/v1/inquiries/${encodeURIComponent(id)}/offers`, {
      method: "POST", headers: { "Idempotency-Key": idempotencyKey }, body: JSON.stringify(input),
    }, token);
    return mapRequest(response.data.inquiry);
  },
  async deactivateReservationOffer(id: string, offerId: string, options: { demo?: boolean } = {}): Promise<HotelRequest> {
    if (options.demo) {
      const request = await this.getRequest(id, options);
      if (hasAcceptedOffer(request)) throw new ApiError("RESERVATION_ACCEPTED", "An offer has already been accepted for this reservation.");
      const offers = request.offers ?? [];
      const proposal = demoProposals(request).find(({ id }) => id === offerId);
      if (!proposal) throw new ApiError("OFFERS_CHANGED", "These offers have changed. Refresh the reservation before editing.");
      if (proposal.reactivation) return request;
      if (!offers.some((offer) => offerProposalId(offer) === offerId && demoOfferIsActive(offer))) {
        throw new ApiError("OFFER_EXPIRED", "This offer has expired.");
      }
      request.proposals = demoProposals(request).map((item) => item.id === offerId
        ? { ...item, links: null, reactivation: { revokedAt: new Date().toISOString(), validityHours: getDemoExpirationSettings().offerLinkHours } } : item);
      request.offers = offers.map((offer) => offerProposalId(offer) === offerId ? { ...offer, status: "revoked" } : offer);
      updateDemoPrimaryProposal(request);
      if (!request.offers.some(demoOfferIsActive)) {
        request.processingDeadlineAt = null;
        request.status = "attention";
        request.statusLabel = requestLabel("attention");
        request.nextAction = "Review rates and request";
        for (const channel of ["email", "whatsapp"] as const) {
          if (request[channel].state === "scheduled") request[channel] = { ...request[channel], status: "unused", state: "cancelled" };
        }
      }
      return { ...request };
    }
    const token = await requireToken();
    const response = await apiRequest<{ data: { inquiry: ApiDashboard["inquiries"][number] } }>(
      `/v1/inquiries/${encodeURIComponent(id)}/offers/deactivate`,
      { method: "POST", body: JSON.stringify({ offerId }) },
      token,
    );
    return mapRequest(response.data.inquiry);
  },
  async deleteReservationOffer(id: string, offerId: string, options: { demo?: boolean } = {}): Promise<HotelRequest> {
    if (options.demo) {
      const request = await this.getRequest(id, options);
      if (!demoProposals(request).some(({ id }) => id === offerId)) return request;
      if (hasAcceptedOffer(request)) throw new ApiError("RESERVATION_ACCEPTED", "An offer has already been accepted for this reservation.");
      request.proposals = demoProposals(request).filter(({ id }) => id !== offerId);
      request.offers = (request.offers ?? []).filter((offer) => offerProposalId(offer) !== offerId);
      if (request.offers.length) {
        updateDemoPrimaryProposal(request);
      } else {
        const status = request.attentionReason ? "attention" : "new";
        Object.assign(request, {
          currentOfferId: null, proposalLinks: null, offerExpiresAt: null, offerReactivation: null, offerSentAt: null,
          roomLabel: "No offer created", totalCents: 0, totalLabel: "—", processingDeadlineAt: null,
          status, statusLabel: requestLabel(status), nextAction: status === "attention" ? "Review rates and request" : undefined,
        });
        for (const channel of ["email", "whatsapp"] as const) {
          const recipient = request[channel].recipient;
          request[channel] = { status: "unused", ...(recipient ? { recipient } : {}) };
        }
      }
      return { ...request };
    }
    const token = await requireToken();
    const response = await apiRequest<{ data: { inquiry: ApiDashboard["inquiries"][number] } }>(
      `/v1/inquiries/${encodeURIComponent(id)}/offers/${encodeURIComponent(offerId)}`,
      { method: "DELETE" },
      token,
    );
    return mapRequest(response.data.inquiry);
  },
  async reactivateReservationOffer(id: string, input: ReactivateReservationOfferInput, options: { demo?: boolean } = {}): Promise<{ inquiry: HotelRequest; expiresAt: string | null }> {
    if (options.demo) {
      const request = await this.getRequest(id, options);
      if (hasAcceptedOffer(request)) throw new ApiError("RESERVATION_ACCEPTED", "An offer has already been accepted for this reservation.");
      const choice = request.offers?.find((offer) => offerProposalId(offer) === input.offerId);
      const proposal = demoProposals(request).find(({ id }) => id === input.offerId);
      if (!choice || !proposal) throw new ApiError("OFFERS_CHANGED", "These offers have changed. Refresh the reservation before editing.");
      const reactivation = proposal.reactivation;
      if (!reactivation) return { inquiry: request, expiresAt: choice.expiresAt };
      if (reactivation.revokedAt !== input.revokedAt) throw new ApiError("OFFERS_CHANGED", "These offers have changed. Refresh the reservation before editing.");
      const now = new Date();
      const keepDeadline = Date.parse(choice.expiresAt) > now.getTime();
      if (keepDeadline !== input.keepDeadline) {
        throw new ApiError("OFFER_DEADLINE_CHANGED", "The offer deadline changed. Reopen this dialog to review the new deadline.");
      }
      if (input.sendNotifications && !request.email.recipient && !request.whatsapp.recipient) {
        throw new ApiError("OFFER_CONTACT_REQUIRED", "Add an email or WhatsApp number to the request before sending offers.");
      }
      const validityHours = keepDeadline ? proposal.validityHours : getDemoExpirationSettings().offerLinkHours;
      const expiresAt = keepDeadline ? choice.expiresAt : proposalExpiresAt(now, validityHours).toISOString();
      request.offers = (request.offers ?? []).map((offer) => offerProposalId(offer) === input.offerId ? { ...offer, status: "available", expiresAt } : offer);
      request.proposals = demoProposals(request).map((item) => item.id === input.offerId ? { ...item, validityHours, reactivation: null } : item);
      updateDemoPrimaryProposal(request);
      if (input.sendNotifications) {
        queueDemoOfferDelivery(request);
      } else if (request.email.status === "sent" || request.whatsapp.status === "sent") {
        request.status = "waiting";
        request.statusLabel = requestLabel("waiting");
        delete request.nextAction;
      }
      return { inquiry: { ...request }, expiresAt };
    }
    const token = await requireToken();
    const response = await apiRequest<{ data: { inquiry: ApiDashboard["inquiries"][number]; expiresAt: string | null } }>(
      `/v1/inquiries/${encodeURIComponent(id)}/offers/reactivate`,
      { method: "POST", body: JSON.stringify(input) },
      token,
    );
    return { inquiry: mapRequest(response.data.inquiry), expiresAt: response.data.expiresAt };
  },
  async getPaymentMethods(): Promise<PaymentMethodsSettings> {
    const response = await apiRequest<{ data: PaymentMethodsSettings }>("/v1/hotel/payment-methods", {}, await requireToken());
    return response.data;
  },
  async saveBankTransfer(bankTransfer: BankTransferSettings | null): Promise<BankTransferSettings | null> {
    const response = await apiRequest<{ data: BankTransferSettings | null }>("/v1/hotel/payment-methods/bank-transfer",
      { method: "PUT", body: JSON.stringify({ bankTransfer }) }, await requireToken());
    return response.data;
  },
  async connectPayPal(input: PayPalSetupInput): Promise<PaymentMethodsSettings> {
    const response = await apiRequest<{ data: PaymentMethodsSettings }>("/v1/hotel/payment-methods/paypal",
      { method: "PUT", body: JSON.stringify(input) }, await requireToken());
    return response.data;
  },
  async getPaymentAvailability(options: { demo?: boolean } = {}): Promise<PaymentAvailabilityData> {
    if (options.demo) return getDemoPaymentAvailability();
    const response = await apiRequest<{ data: PaymentAvailabilityData }>("/v1/payment-availability-settings", {}, await requireToken());
    return response.data;
  },
  async savePaymentAvailability(rule: Pick<PaymentAvailabilitySettings, "enabled">, options: { demo?: boolean } = {}): Promise<PaymentAvailabilityData> {
    if (options.demo) return saveDemoPaymentAvailability(rule);
    const response = await apiRequest<{ data: PaymentAvailabilityData }>("/v1/payment-availability-settings",
      { method: "PUT", body: JSON.stringify(rule) }, await requireToken());
    return response.data;
  },
  async getMigrationTesting(options: { demo?: boolean } = {}): Promise<MigrationTestingSettings> {
    if (options.demo) return demoMigrationTestingSettings;
    const response = await apiRequest<{ data: { settings: MigrationTestingSettings } }>("/v1/hotel/migration-testing", {}, await requireToken());
    return response.data.settings;
  },
  async saveMigrationTesting(settings: MigrationTestingSettings, options: { demo?: boolean } = {}): Promise<MigrationTestingSettings> {
    if (options.demo) {
      demoMigrationTestingSettings = settings;
      return settings;
    }
    const response = await apiRequest<{ data: { settings: MigrationTestingSettings } }>("/v1/hotel/migration-testing",
      { method: "PUT", body: JSON.stringify(settings) }, await requireToken());
    return response.data.settings;
  },
  async getExpirationSettings(options: { demo?: boolean } = {}): Promise<ExpirationSettings> {
    if (options.demo) return getDemoExpirationSettings();
    const response = await apiRequest<{ data: { settings: ExpirationSettings } }>("/v1/expiration-settings", {}, await requireToken());
    return response.data.settings;
  },
  async saveExpirationSettings(settings: ExpirationSettings, options: { demo?: boolean } = {}): Promise<ExpirationSettings> {
    if (options.demo) return saveDemoExpirationSettings(settings);
    const response = await apiRequest<{ data: { settings: ExpirationSettings } }>("/v1/expiration-settings", { method: "PUT", body: JSON.stringify(settings) }, await requireToken());
    return response.data.settings;
  },
  async getOfferSettings(options: { demo?: boolean } = {}): Promise<OfferSettings> {
    if (options.demo) return getDemoOfferSettings();
    const response = await apiRequest<{ data: { settings: OfferSettings } }>("/v1/offer-settings", {}, await requireToken());
    return response.data.settings;
  },
  async saveOfferSettings(settings: OfferSettingsUpdate, options: { demo?: boolean } = {}): Promise<OfferSettings> {
    if (options.demo) return saveDemoOfferSettings(settings);
    const response = await apiRequest<{ data: { settings: OfferSettings } }>("/v1/offer-settings", { method: "PUT", body: JSON.stringify(settings) }, await requireToken());
    return response.data.settings;
  },
  async saveRoomCapacityRule(update: RoomCapacityRuleUpdate, options: { demo?: boolean } = {}): Promise<AutomaticOfferRules> {
    if (options.demo) {
      const { automaticRules } = getDemoOfferSettings();
      const rules = automaticOfferRulesSchema.parse({ roomCapacity: { ...automaticRules.roomCapacity, ...update } });
      return saveDemoOfferSettings({ automaticRules: rules }).automaticRules;
    }
    const response = await apiRequest<{ data: { rules: AutomaticOfferRules } }>("/v1/offer-settings/rules", { method: "PATCH", body: JSON.stringify(update) }, await requireToken());
    return response.data.rules;
  },
  async getOfferEditor(id: string, options: { demo?: boolean } = {}): Promise<OfferEditorData> {
    if (options.demo) return demoOfferEditor(await this.getRequest(id, options));
    const response = await apiRequest<{ data: OfferEditorData }>(`/v1/inquiries/${encodeURIComponent(id)}/offer-editor`, {}, await requireToken());
    return response.data;
  },
  async previewReservationOffer(id: string, input: SendReservationOffersInput["offers"][number], options: { demo?: boolean } = {}): Promise<OfferQuote> {
    if (options.demo) return quoteDemoOffer(await this.getRequest(id, options), input);
    const response = await apiRequest<{ data: { offer: OfferQuote } }>(`/v1/inquiries/${encodeURIComponent(id)}/offers/preview`, { method: "POST", body: JSON.stringify(input) }, await requireToken());
    return response.data.offer;
  },
  async sendPaymentLink(inquiryId: string, options: { demo?: boolean } = {}): Promise<void> {
    if (options.demo) {
      mockDashboard.requests = mockDashboard.requests.map((request) => request.id === inquiryId && (request.status === "payment" ||
        (request.status === "completed" && !request.depositPaidAt && Date.parse(request.paymentLinkExpiresAt ?? "") <= Date.now())) ? {
        ...request, status: "completed", statusLabel: requestLabel("completed"), paymentLinkSentAt: new Date().toISOString(),
        paymentLinkExpiresAt: proposalExpiresAt(new Date(), getDemoExpirationSettings().paymentLinkHours).toISOString(),
        paymentLinkChannels: { email: request.email.recipient ? "provider_accepted" : null, whatsapp: request.whatsapp.recipient ? "provider_accepted" : null },
      } : request);
      return;
    }
    await apiRequest(`/v1/inquiries/${encodeURIComponent(inquiryId)}/payment-link`, { method: "POST" }, await requireToken());
  },
  async markPaymentLinkSent(inquiryId: string, options: { demo?: boolean } = {}): Promise<void> {
    if (options.demo) {
      mockDashboard.requests = mockDashboard.requests.map((item) => {
        if (item.id !== inquiryId || item.status === "booked" || item.status === "cancelled") return item;
        const { nextAction: _next, ...request } = item;
        return { ...request, status: "completed", statusLabel: requestLabel("completed"), paymentLinkSentAt: new Date().toISOString() };
      });
      return;
    }
    const token = await requireToken();
    await apiRequest(`/v1/inquiries/${encodeURIComponent(inquiryId)}/payment-link-sent`, { method: "POST" }, token);
  },
  async finaliseBooking(inquiryId: string, options: { demo?: boolean; note?: string; selection?: BookingOfferSelection | undefined } = {}): Promise<HotelRequest> {
    const input = finaliseBookingSchema.parse({ note: options.note, selection: options.selection });
    if (options.demo) {
      const request = mockDashboard.requests.find(({ id }) => id === inquiryId);
      const unavailable = () => new ApiError("BOOKING_UNAVAILABLE", "Choose an active offer or confirm the guest’s selected stay.");
      if (!request || request.status === "cancelled") throw unavailable();
      if (request.status === "booked") return request;
      const selection = input.selection;
      const offer = selection && prefillDemoOffers(request).offers?.find(({ id }) => id === `${selection.offerId}:${selection.optionIndex}`);
      const guestSelected = hasAcceptedOffer(request);
      if (guestSelected && selection && offer?.status !== "accepted") throw new ApiError("OFFERS_CHANGED", "Refresh the reservation before confirming.");
      if (!guestSelected && (!offer || !demoOfferIsActive(offer))) throw unavailable();
      const { nextAction: _next, ...details } = request;
      const checkIn = offer?.checkIn ?? request.checkIn, checkOut = offer?.checkOut ?? request.checkOut;
      const updated: HotelRequest = {
        ...details,
        ...(!guestSelected && offer && selection ? {
          currentOfferId: selection.offerId, roomLabel: offer.roomName,
          checkIn, checkOut, mealPlan: offer.mealPlan, occupancy: offer.occupancy ?? request.occupancy,
          stayLabel: `${checkIn} — ${checkOut} · ${countLabel(nightsBetween(checkIn, checkOut), "night", "nights")}`,
          totalCents: offer.totalCents, currency: offer.currency, totalLabel: offerMoney(offer.totalCents, offer.currency),
          offers: request.offers?.map((item): ReservationOffer => ({ ...item, status: item.id === offer.id ? "accepted" : "expired" })) ?? [],
        } : {}),
        status: "booked",
        statusLabel: requestLabel("booked"),
        canDelete: false,
        bookingFinalisedAt: request.bookingFinalisedAt ?? new Date().toISOString(),
        bookingConfirmationNote: input.note || null,
      };
      mockDashboard.requests = mockDashboard.requests.map((item) => item.id === inquiryId ? updated : item);
      return updated;
    }
    const response = await apiRequest<{ data: { inquiry: ApiDashboard["inquiries"][number] } }>(
      `/v1/inquiries/${encodeURIComponent(inquiryId)}/finalise-booking`, { method: "POST", body: JSON.stringify(input) }, await requireToken());
    return mapRequest(response.data.inquiry);
  },
  async cancelBooking(inquiryId: string, note: string, options: { demo?: boolean } = {}): Promise<HotelRequest> {
    const input = cancelBookingSchema.parse({ note });
    if (options.demo) {
      const request = mockDashboard.requests.find((item) => item.id === inquiryId);
      if (request?.status === "cancelled") return request;
      if (request?.status !== "booked") throw new ApiError("BOOKING_CANCELLATION_UNAVAILABLE", "Only confirmed bookings can be cancelled.");
      const updated: HotelRequest = {
        ...request, status: "cancelled", statusLabel: requestLabel("cancelled"),
        bookingCancelledAt: new Date().toISOString(), bookingCancellationNote: input.note,
        proposalLinks: null, proposals: request.proposals?.map((proposal) => ({ ...proposal, links: null })) ?? [],
      };
      mockDashboard.requests = mockDashboard.requests.map((item) => item.id === inquiryId ? updated : item);
      return updated;
    }
    const response = await apiRequest<{ data: { inquiry: ApiDashboard["inquiries"][number] } }>(
      `/v1/inquiries/${encodeURIComponent(inquiryId)}/cancel-booking`, { method: "POST", body: JSON.stringify(input) }, await requireToken());
    return mapRequest(response.data.inquiry);
  },
};

}

const unscopedClient = createApiClient();
const scopedMethods = new Map<PropertyKey, unknown>();
// Effects, retries and pagination also get one scope per API operation. Explicit
// UI workflows use scopedApiClient so multiple operations retain one action ID.
export const apiClient = new Proxy(unscopedClient, {
  get(client, property, receiver) {
    const value: unknown = Reflect.get(client, property, receiver);
    if (typeof property !== "string" || !Object.hasOwn(client, property) || typeof value !== "function") return value;
    if (!scopedMethods.has(property)) scopedMethods.set(property, (...args: unknown[]) => actions.run(`operation.api.${property}`, `apiClient.${property}`, (scope) => {
      const scoped = createApiClient(scope);
      return Reflect.apply(Reflect.get(scoped, property) as (...args: unknown[]) => unknown, scoped, args);
    }));
    return scopedMethods.get(property);
  },
});
export function scopedApiClient(scope: ActionScope) { return createApiClient(scope); }

function demoRequestDeletionPlan(filters: RequestDeletionFilters) {
  refreshDemoSendingStatuses();
  const day = new Intl.DateTimeFormat("en-CA", { timeZone: mockProfile.timezone });
  const matches = mockDashboard.requests.filter((request) => {
    const received = day.format(new Date(request.receivedAt));
    return (!filters.statuses.length || filters.statuses.includes(request.status))
      && (!filters.receivedFrom || received >= filters.receivedFrom)
      && (!filters.receivedTo || received <= filters.receivedTo);
  });
  const ids = matches.filter(canBulkDeleteRequest).map(({ id }) => id).sort();
  const skipped = matches.length - ids.length;
  return { ids, preview: { count: ids.length, archived: 0, skipped, revision: JSON.stringify([ids, skipped]) } };
}

function demoProposals(request: HotelRequest): ReservationProposal[] {
  return request.proposals ?? (request.currentOfferId ? [{
    id: request.currentOfferId, links: request.proposalLinks ?? null, reactivation: request.offerReactivation ?? null,
    validityHours: DEFAULT_PROPOSAL_DEADLINE_HOURS,
  }] : []);
}

function demoOfferIsActive(offer: ReservationOffer) {
  return offer.status === "available" && Date.parse(offer.expiresAt) > Date.now();
}

function updateDemoPrimaryProposal(request: HotelRequest) {
  const offers = request.offers ?? [];
  const primary = offers.findLast(demoOfferIsActive) ?? offers.at(-1);
  if (!primary) return;
  const proposal = demoProposals(request).find(({ id }) => id === offerProposalId(primary));
  Object.assign(request, {
    currentOfferId: offerProposalId(primary), offerExpiresAt: primary.expiresAt, offerReactivation: proposal?.reactivation ?? null,
    proposalLinks: proposal?.links ?? null, roomLabel: primary.roomName, totalCents: primary.totalCents,
    totalLabel: new Intl.NumberFormat(uiLocale(), { style: "currency", currency: primary.currency }).format(primary.totalCents / 100),
  });
}

function queueDemoOfferDelivery(request: HotelRequest) {
  for (const channel of ["email", "whatsapp"] as const) {
    const recipient = request[channel].recipient;
    request[channel] = recipient ? { status: "pending", state: "scheduled", attemptCount: 0, recipient, lastErrorCode: null, processedAt: null } : { status: "unused" };
  }
  Object.assign(request, { status: "new", statusLabel: requestLabel("new"), attentionReason: null,
    nextAction: undefined, offerSentAt: null, processingDeadlineAt: new Date(Date.now() + AUTOMATIC_SENDING_TIMEOUT_MS).toISOString() });
}

function mapDeliveryState(state: ApiDeliveryState | null): "sent" | "pending" | "failed" | "unused" {
  if (state === null || state === "cancelled") return "unused";
  if (state === "provider_accepted" || state === "delivered") return "sent";
  if (state === "scheduled" || state === "processing") return "pending";
  return "failed";
}

function nightsBetween(checkIn: string, checkOut: string): number {
  return Math.max(0, Math.round((Date.parse(`${checkOut}T00:00:00Z`) - Date.parse(`${checkIn}T00:00:00Z`)) / 86_400_000));
}

function countLabel(value: number, singular: string, plural: string): string {
  return `${value} ${value === 1 ? singular : plural}`;
}

function mapDashboard(input: ApiDashboard): DashboardSnapshot {
  return {
    hasRequests: input.hasRequests,
    nextProcessingDeadlineAt: input.nextProcessingDeadlineAt ?? null,
    statusCounts: {
      new: input.counts.new,
      waiting: input.counts.waitingForReply,
      payment: input.counts.requiresConfirmation,
      completed: input.counts.waitingForPayment,
      booked: input.counts.booked,
      cancelled: input.counts.cancelled ?? 0,
      attention: input.counts.needsAttention,
    },
    pagination: input.pagination,
    requests: input.inquiries.map(mapRequest),
  };
}

const workflowStatuses = {
  new: "new",
  offer_sent: "waiting",
  requires_confirmation: "payment",
  payment_link_sent: "completed",
  booking_finalised: "booked",
  booking_cancelled: "cancelled",
  needs_attention: "attention",
} as const satisfies Record<ApiDashboard["inquiries"][number]["workflowState"], RequestStatus>;

function mapRequest(inquiry: ApiDashboard["inquiries"][number]): HotelRequest {
  const nights = nightsBetween(inquiry.checkIn, inquiry.checkOut);
  const adults = countLabel(inquiry.occupancy.adults, "adult", "adults");
  const children = inquiry.occupancy.childAges.length;
  const workflow = inquiry.workflowState;
  const status = workflowStatuses[workflow] ?? "new";
  const sendingTimedOut = inquiry.attentionReason === AUTOMATIC_SENDING_TIMEOUT_REASON;
  const statusLabel = requestLabel(status, sendingTimedOut || inquiry.channelStates.email === "failed" || inquiry.channelStates.whatsapp === "failed");
  const nextAction = workflow === "needs_attention"
    ? sendingTimedOut ? "Check delivery and channel connections" : "Review rates and request"
    : undefined;
  return {
    id: inquiry.id,
    reservationNumber: inquiry.reservationNumber,
    guestName: inquiry.guestName,
    mealPlan: inquiry.mealPlan,
    checkIn: inquiry.checkIn,
    checkOut: inquiry.checkOut,
    occupancy: inquiry.occupancy,
    ...(inquiry.originalStay ? { originalStay: inquiry.originalStay } : {}),
    details: inquiry.details ?? null,
    locale: inquiry.locale,
    note: inquiry.note,
    receivedVia: inquiry.receivedVia ?? null,
    offerExpiresAt: inquiry.offerExpiresAt,
    offerSentAt: inquiry.offerSentAt,
    acceptedAt: inquiry.acceptedAt,
    paymentLinkSentAt: inquiry.paymentLinkSentAt,
    paymentLinkExpiresAt: inquiry.paymentLinkExpiresAt ?? null,
    paymentLinkChannels: inquiry.paymentLinkChannels ?? { email: null, whatsapp: null },
    depositPaidAt: inquiry.depositPaidAt ?? null,
    depositPaidCents: inquiry.depositPaidCents ?? null,
    bankTransferRequestedAt: inquiry.bankTransferRequestedAt ?? null,
    nexiRequestedAt: inquiry.nexiRequestedAt ?? null,
    bookingFinalisedAt: inquiry.bookingFinalisedAt ?? null,
    bookingCancelledAt: inquiry.bookingCancelledAt ?? null,
    bookingConfirmationNote: inquiry.bookingConfirmationNote ?? null,
    bookingCancellationNote: inquiry.bookingCancellationNote ?? null,
    currentOfferId: inquiry.currentOfferId ?? null,
    proposalLinks: inquiry.proposalLinks ?? null,
    proposals: inquiry.proposals ?? [],
    offerReactivation: inquiry.offerReactivation ?? null,
    offers: inquiry.offers ?? [],
    stayLabel: `${inquiry.checkIn} — ${inquiry.checkOut} · ${countLabel(nights, "night", "nights")}`,
    guestLabel: `${adults}${children ? ` · ${countLabel(children, "child", "children")}` : ""}`,
    roomLabel: inquiry.offerSummary?.roomName ?? "No offer created",
    totalCents: inquiry.offerSummary?.totalCents ?? 0,
    currency: inquiry.offerSummary?.currency ?? "EUR",
    totalLabel: inquiry.offerSummary
      ? new Intl.NumberFormat(uiLocale(), { style: "currency", currency: inquiry.offerSummary.currency }).format(inquiry.offerSummary.totalCents / 100)
      : "—",
    receivedAt: inquiry.createdAt,
    canDelete: inquiry.canDelete,
    canArchiveFromRequests: inquiry.canArchiveFromRequests,
    status,
    statusLabel,
    ...(nextAction ? { nextAction } : {}),
    attentionReason: inquiry.attentionReason,
    ...(inquiry.automaticOfferIssues ? { automaticOfferIssues: inquiry.automaticOfferIssues } : {}),
    processingDeadlineAt: inquiry.processingDeadlineAt ?? null,
    email: mapDeliveryDetail(inquiry.channelStates.email, inquiry.channelDetails.email, inquiry.guestEmail),
    whatsapp: mapDeliveryDetail(inquiry.channelStates.whatsapp, inquiry.channelDetails.whatsapp, inquiry.guestPhone),
  };
}

function mapDeliveryDetail(
  state: ApiDeliveryState | null,
  detail: { attemptCount?: number; recipient: string; lastErrorCode: string | null; processedAt: string | null } | null,
  contact: string | null,
) {
  return {
    status: mapDeliveryState(state),
    ...(state ? { state } : {}),
    ...(detail?.attemptCount !== undefined ? { attemptCount: detail.attemptCount } : {}),
    ...(contact || detail?.recipient ? { recipient: contact || detail!.recipient } : {}),
    ...(detail ? { lastErrorCode: detail.lastErrorCode, processedAt: detail.processedAt } : {}),
  };
}

export function authErrorMessage(error: unknown): string {
  if (!(error instanceof ApiError)) return t("Could not complete the action. Please try again.");
  const messages: Record<string, string> = {
    API_NOT_CONFIGURED: error.message,
    NETWORK_ERROR: error.message,
    REQUEST_TIMEOUT: error.message,
    EMAIL_IN_USE: "An account with this email already exists. Try signing in.",
    INVALID_CREDENTIALS: "Incorrect email or password.",
    PASSWORD_RESET_INVALID: "This reset link is invalid or expired. Request a new one.",
    PASSWORD_RESET_UNAVAILABLE: "Password reset is temporarily unavailable. Please try again later.",
    RATE_LIMITED: "Too many attempts. Try again shortly.",
    VALIDATION_ERROR: "Check the fields and try again.",
    HOTEL_EXISTS: "A hotel profile already exists for this account.",
    HOTEL_NOT_FOUND: "Create your hotel profile first.",
    NO_SESSION: "Your session has ended. Sign in again.",
    UNAUTHORIZED: "Your session has ended. Sign in again.",
    ROOM_NOT_FOUND: "This room was not found or has been deleted.",
    ROOM_NUMBER_CONFLICT: "A room number is already assigned to another category at this hotel.",
    ROOM_IMPORT_CONFLICT: "A category name or room number in this import already exists.",
    INVALID_ROOM_CAPACITY: "Check capacity: total guests must include all adults and stay within the room limit.",
    RATE_PERIOD_OVERLAP: "This room already has a rate for part of this period.",
    INVALID_RATE_RANGE: "Check the rate period dates.",
    INVALID_RATE_OCCUPANCY: "Included guests cannot exceed this room's capacity.",
    ROOM_CAPACITY_EXCEEDED: "The guest counts or children’s ages fall outside this room’s limits.",
    CONFIG_REQUIRED: "This connection is temporarily unavailable. Please try again later.",
    SOCIAL_AUTH_NOT_CONFIGURED: error.message,
    SOCIAL_AUTH_UNAVAILABLE: error.message,
    SOCIAL_AUTH_FAILED: error.message,
    SOCIAL_AUTH_CANCELLED: error.message,
    SOCIAL_TOKEN_INVALID: "The identity provider could not verify this sign-in. Please try again.",
    SOCIAL_EMAIL_UNVERIFIED: "Use an account with a verified email address.",
    SOCIAL_ACCOUNT_CONFLICT: "This email is already linked to a different sign-in method.",
    IMAGE_TOO_LARGE: error.message,
    INVALID_IMAGE: "Upload a valid JPEG or PNG image up to 5 MB.",
  };
  return t(messages[error.code] ?? "Could not complete the action. Please try again.");
}
