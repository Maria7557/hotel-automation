import { MicrosoftProvider } from "../src/providers/microsoft.js";
import { SmtpProvider } from "../src/providers/smtp.js";
import { randomUUID } from "node:crypto";
import { createMonitor } from "@hotel/monitoring";
import { hotelWeekdays } from "@hotel/contracts";

import { describe, expect, it, vi } from "vitest";

import { sealPrivateValue, unsealPrivateValue } from "../src/lib/public-token.js";
import { GoogleProvider } from "../src/providers/google.js";
import type { ProviderFetch } from "../src/providers/http.js";
import { WahaProvider } from "../src/providers/waha.js";
import type {
  ConnectionKind,
  DeliveryRecord,
  HotelProfile,
  OfferRecord,
} from "../src/repositories/types.js";
import { DeliveryWorker } from "../src/services/delivery-worker.js";
import { decodeGmailMessage } from "./helpers/gmail-message.js";
import { createMemoryRepositories, type MemoryRepositories } from "./helpers/memory-repositories.js";

const secret = "delivery-worker-secret-that-is-at-least-32-characters";
const googleConfig = {
  GOOGLE_CLIENT_ID: "client-id",
  GOOGLE_CLIENT_SECRET: "client-secret",
  GOOGLE_REDIRECT_URI: "https://api.example/oauth/callback",
};
const now = new Date("2026-11-01T10:00:00.000Z");

describe("delivery worker repository claim", () => {
  it("claims an offer exactly once under concurrency and ignores kind=test", async () => {
    const repositories = createMemoryRepositories();
    const { delivery } = seedDelivery(repositories, "whatsapp");
    repositories.automation.deliveries.set("test-delivery", {
      ...delivery,
      id: "test-delivery",
      kind: "test",
      idempotencyKey: "test-delivery",
    });

    const [first, second] = await Promise.all([
      repositories.deliveryWorker.claimNextDelivery(now),
      repositories.deliveryWorker.claimNextDelivery(now),
    ]);
    expect([first, second].filter(Boolean)).toHaveLength(1);
    expect(first?.delivery.id ?? second?.delivery.id).toBe(delivery.id);
    expect(repositories.automation.deliveries.get(delivery.id)?.state).toBe("processing");
    expect(repositories.automation.deliveries.get("test-delivery")?.state).toBe("scheduled");
  });
});

describe("DeliveryWorker", () => {
  it("links persisted workflow correlation to an explicit deferred job outcome without claiming delivery success", async () => {
    const uploads: any[] = [];
    const monitor = createMonitor({ endpoint: "https://collector.example/api/ingest", token: "synthetic", platform: "server", service: "ospio-delivery-worker", serviceVersion: "test-worker-release",
      fetch: async (_input, init) => { uploads.push(JSON.parse(String(init?.body))); return Response.json({}); } });
    try {
      await monitor.ready;
      const repositories = createMemoryRepositories();
      const { delivery, hotel } = seedDelivery(repositories, "whatsapp");
      const carrier = { sessionId: randomUUID(), actionId: randomUUID(), traceId: randomUUID() };
      delivery.payload.monitoring = carrier;
      const transport = vi.fn();
      const worker = new DeliveryWorker(repositories.deliveryWorker, repositories.channels, secret, googleConfig,
        new GoogleProvider(transport), new WahaProvider(transport), 5, undefined, {}, {}, undefined, undefined, undefined, monitor);
      expect(await worker.processNext(now)).toBe(true);
      await monitor.flush();
      const events = uploads.flatMap((upload) => upload.events);
      expect(events.map((event) => event.name)).toEqual(["offer.delivery.started", "offer.delivery.deferred"]);
      expect(events.every((event) => event.source === "worker" && event.sessionKind === "process" && event.traceId === carrier.traceId && event.actionId === carrier.actionId)).toBe(true);
      expect(events.every((event) => event.sessionId !== carrier.sessionId && event.attributes.originSessionId === carrier.sessionId)).toBe(true);
      expect(events[1]).toMatchObject({ attributes: { failureCode: "WHATSAPP_CONNECTION_NOT_READY", attempt: 0, jobId: delivery.id } });
      expect(uploads.flatMap((upload) => upload.contexts ?? []).some((context) => context.companyId === hotel.id && context.companyName === hotel.name)).toBe(true);
      expect(transport).not.toHaveBeenCalled();
    } finally { await monitor.stop(); }
  });

  it.each([
    { language: undefined, greeting: "Gentile Anna," },
    { language: "it", greeting: "Gentile Anna," },
    { language: "en-GB", greeting: "Hello Anna," },
  ])("delivers in the guest language with an Italian default ($language)", async ({ language, greeting }) => {
    const repositories = createMemoryRepositories();
    const { hotel, offer } = seedDelivery(repositories, "whatsapp");
    hotel.locale = "en-GB";
    if (language) Object.assign(offer.snapshot.guestSnapshot as object, { language });
    connectWaha(repositories, hotel.id);
    const fetchMock = wahaFetch(async () => new Response(JSON.stringify({ id: "language-message" }), {
      status: 201, headers: { "content-type": "application/json" },
    }));
    await createWorker(repositories, fetchMock).processNext(now);
    const sent = (fetchMock.mock.calls as unknown as Array<[string | URL, RequestInit?]>)
      .find(([url]) => String(url).endsWith("/api/sendText"));
    expect(JSON.parse(String(sent?.[1]?.body)).text).toContain(greeting);
  });

  it("leaves a delivery scheduled without consuming an attempt when the connection is missing", async () => {
    const repositories = createMemoryRepositories();
    const { delivery } = seedDelivery(repositories, "whatsapp");
    const fetchMock = vi.fn();
    const worker = createWorker(repositories, fetchMock);

    expect(await worker.processNext(now)).toBe(true);
    expect(repositories.automation.deliveries.get(delivery.id)).toMatchObject({
      state: "scheduled",
      attemptCount: 0,
      nextAttemptAt: new Date("2026-11-01T10:05:00.000Z"),
      lastErrorCode: "WHATSAPP_CONNECTION_NOT_READY",
      processedAt: null,
    });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("renders custom WhatsApp settings from the immutable snapshot and records provider acceptance", async () => {
    const repositories = createMemoryRepositories();
    const { delivery, hotel } = seedDelivery(repositories, "whatsapp");
    connectWaha(repositories, hotel.id);
    repositories.channels.settings.set(hotel.id, {
      hotelId: hotel.id,
      emailSubjectTemplate: "{{hotel_name}}",
      emailBodyTemplate: "{{offer_url}}",
      whatsappBodyTemplate: "Ciao {{guest_name}} — {{total}} — {{offer_url}}",
      createdAt: now,
      updatedAt: now,
    });
    const fetchMock = wahaFetch(async () =>
      new Response(JSON.stringify({ id: "waha-message-1" }), {
        status: 201,
        headers: { "content-type": "application/json" },
      }),
    );
    const worker = createWorker(repositories, fetchMock);

    await worker.processNext(now);
    expect(repositories.automation.deliveries.get(delivery.id)).toMatchObject({
      state: "provider_accepted",
      attemptCount: 1,
      providerMessageId: "waha-message-1",
      lastErrorCode: null,
      processedAt: now,
    });
    const request = (fetchMock.mock.calls as unknown as Array<[string | URL, RequestInit?]>)
      .find(([url]) => String(url).endsWith("/api/sendText"));
    const body = JSON.parse(String(request?.[1]?.body)) as Record<string, unknown>;
    expect(body).toMatchObject({
      session: "hotel-main",
      chatId: "89902624575692@lid",
    });
    expect(body.text).toContain("Ciao Anna");
    expect(body.text).toContain("220,00");
    expect(body.text).toContain("https://offers.example/proposal/opaque-token");
    expect(body.text).not.toContain("v1.");
  });

  it.each([
    ["it-IT", "it", "Gentile Anna,", "Proposta di soggiorno — Hotel Sole"],
    ["de-AT", "de", "Guten Tag Anna,", "Angebot für Ihren Aufenthalt — Hotel Sole"],
  ])("sends a Gmail offer in the saved guest language %s", async (locale, language, greeting, subject) => {
    const repositories = createMemoryRepositories();
    const { delivery, hotel, offer } = seedDelivery(repositories, "email");
    Object.assign(offer.snapshot.guestSnapshot as object, { language: locale });
    connectGoogle(repositories, hotel.id);
    const fetchMock = vi.fn(async () =>
      new Response(JSON.stringify({ id: "gmail-message-1" }), {
        status: 200,
        headers: { "content-type": "application/json" },
      }),
    );
    const worker = createWorker(repositories, fetchMock);

    await worker.processNext(now);
    expect(repositories.automation.deliveries.get(delivery.id)).toMatchObject({
      state: "provider_accepted",
      attemptCount: 1,
      providerMessageId: "gmail-message-1",
    });
    const request = (fetchMock.mock.calls as unknown as Array<[string | URL, RequestInit?]>)[0];
    const requestBody = JSON.parse(String(request?.[1]?.body)) as { raw: string };
    const { headers, subject: sentSubject, html, text } = decodeGmailMessage(requestBody.raw);
    expect(headers).toContain("From: sender@example.com");
    expect(headers).toContain("To: anna@example.com");
    expect(sentSubject).toBe(subject);
    const action = 'href="https://offers.example/proposal/opaque-token"';
    expect(text).toContain(greeting);
    expect(text).toContain("https://offers.example/proposal/opaque-token");
    expect(html).toContain(`<html lang="${language}">`);
    expect(html).toContain(greeting);
    expect(html).toContain(action);
    expect(html).not.toContain('class="price-breakdown"');
    expect(html.indexOf(greeting)).toBeLessThan(html.indexOf(action));
    expect(text).toContain("sender@example.com");
    expect(html).toContain("sender@example.com");
    expect(text).not.toContain("hotel@example.com");
    expect(html).toContain("Hotel Sole");
  });

  it("retries 429/5xx with exponential backoff and fails at max attempts", async () => {
    const repositories = createMemoryRepositories();
    const { delivery, hotel } = seedDelivery(repositories, "whatsapp");
    connectWaha(repositories, hotel.id);
    const fetchMock = wahaFetch(async () =>
      new Response(JSON.stringify({ error: "busy" }), {
        status: 429,
        headers: { "content-type": "application/json" },
      }),
    );
    const worker = createWorker(repositories, fetchMock, 2);

    await worker.processNext(now);
    expect(repositories.automation.deliveries.get(delivery.id)).toMatchObject({
      state: "scheduled",
      attemptCount: 1,
      nextAttemptAt: new Date("2026-11-01T10:01:00.000Z"),
      lastErrorCode: "WAHA_SEND_HTTP_429",
    });
    await worker.processNext(new Date("2026-11-01T10:01:00.000Z"));
    expect(repositories.automation.deliveries.get(delivery.id)).toMatchObject({
      state: "failed",
      attemptCount: 2,
      lastErrorCode: "MAX_ATTEMPTS_WAHA_SEND_HTTP_429",
    });
    expect(fetchMock).toHaveBeenCalledTimes(4);
  });

  it("fails a permanent provider 4xx without retry", async () => {
    const repositories = createMemoryRepositories();
    const { delivery, hotel } = seedDelivery(repositories, "whatsapp");
    connectWaha(repositories, hotel.id);
    const fetchMock = wahaFetch(async () =>
      new Response(JSON.stringify({ error: "bad request" }), {
        status: 400,
        headers: { "content-type": "application/json" },
      }),
    );

    await createWorker(repositories, fetchMock).processNext(now);
    expect(repositories.automation.deliveries.get(delivery.id)).toMatchObject({
      state: "failed",
      attemptCount: 1,
      lastErrorCode: "WAHA_SEND_HTTP_400",
    });
  });

  it("retries an explicit timeout but quarantines an ambiguous network outcome", async () => {
    const timeoutRepositories = createMemoryRepositories();
    const timeoutSeed = seedDelivery(timeoutRepositories, "whatsapp");
    connectWaha(timeoutRepositories, timeoutSeed.hotel.id);
    const timeout = new Error("timeout");
    timeout.name = "TimeoutError";
    const timeoutFetch = wahaFetch(async () => Promise.reject(timeout));
    await createWorker(timeoutRepositories, timeoutFetch).processNext(now);
    expect(timeoutRepositories.automation.deliveries.get(timeoutSeed.delivery.id)).toMatchObject({
      state: "scheduled",
      attemptCount: 1,
      lastErrorCode: "WAHA_SEND_TIMEOUT",
      nextAttemptAt: new Date("2026-11-01T10:01:00.000Z"),
    });

    const ambiguousRepositories = createMemoryRepositories();
    const ambiguousSeed = seedDelivery(ambiguousRepositories, "whatsapp");
    connectWaha(ambiguousRepositories, ambiguousSeed.hotel.id);
    const networkFetch = wahaFetch(async () => Promise.reject(new Error("socket closed")));
    await createWorker(ambiguousRepositories, networkFetch).processNext(now);
    expect(ambiguousRepositories.automation.deliveries.get(ambiguousSeed.delivery.id)).toMatchObject({
      state: "unknown",
      attemptCount: 1,
      lastErrorCode: "WAHA_SEND_NETWORK_ERROR",
      processedAt: now,
    });
    expect(await createWorker(ambiguousRepositories, networkFetch).processNext(now)).toBe(false);
    expect(networkFetch).toHaveBeenCalledTimes(2);
  });

  it("does not send email when Google runtime config is absent", async () => {
    const repositories = createMemoryRepositories();
    const { delivery, hotel } = seedDelivery(repositories, "email");
    connectGoogle(repositories, hotel.id);
    const fetchMock = vi.fn();
    const worker = new DeliveryWorker(
      repositories.deliveryWorker,
      repositories.channels,
      secret,
      {},
      new GoogleProvider(fetchMock as ProviderFetch),
      new WahaProvider(fetchMock as ProviderFetch),
    );
    await worker.processNext(now);
    expect(repositories.automation.deliveries.get(delivery.id)).toMatchObject({
      state: "scheduled",
      attemptCount: 0,
      lastErrorCode: "GOOGLE_CONFIG_REQUIRED",
    });
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

function createWorker(
  repositories: MemoryRepositories,
  fetchMock: ReturnType<typeof vi.fn>,
  maxAttempts = 5,
) {
  const providerFetch = fetchMock as ProviderFetch;
  return new DeliveryWorker(
    repositories.deliveryWorker,
    repositories.channels,
    secret,
    googleConfig,
    new GoogleProvider(providerFetch),
    new WahaProvider(providerFetch),
    maxAttempts,
  );
}

function wahaFetch(send: (input: string | URL, init?: RequestInit) => Promise<Response>) {
  return vi.fn(async (input: string | URL, init?: RequestInit) => {
    if (String(input).includes("/api/contacts/check-exists")) {
      return new Response(JSON.stringify({
        numberExists: true,
        chatId: "89902624575692@lid",
        pn: "393331234567@c.us",
      }), { status: 200, headers: { "content-type": "application/json" } });
    }
    return send(input, init);
  });
}

function seedDelivery(repositories: MemoryRepositories, channel: "email" | "whatsapp") {
  const hotel = hotelRecord();
  const offer = offerRecord(hotel.id);
  const delivery: DeliveryRecord = {
    id: randomUUID(),
    hotelId: hotel.id,
    inquiryId: offer.inquiryId,
    offerVersionId: offer.id,
    kind: "offer",
    channel,
    state: "scheduled",
    idempotencyKey: `${offer.id}:${channel}`,
    recipient: channel === "email" ? "anna@example.com" : "+393331234567",
    payload: {
      schemaVersion: 1,
      proposalUrlCiphertext: sealPrivateValue(
        "https://offers.example/proposal/opaque-token",
        secret,
      ),
    },
    attemptCount: 0,
    nextAttemptAt: now,
    providerMessageId: null,
    lastErrorCode: null,
    lastErrorMessage: null,
    processedAt: null,
    createdAt: new Date("2026-11-01T09:00:00.000Z"),
    updatedAt: new Date("2026-11-01T09:00:00.000Z"),
  };
  repositories.hotels.hotels.set(hotel.id, hotel);
  repositories.automation.offers.set(offer.id, offer);
  repositories.automation.deliveries.set(delivery.id, delivery);
  return { hotel, offer, delivery };
}

function hotelRecord(): HotelProfile {
  return {
    id: randomUUID(),
    publicKey: randomUUID(),
    allowedOrigins: [],
    widgetCss: "",
    allowedCheckInDays: [...hotelWeekdays],
    name: "Hotel Sole",
    city: "Roma",
    address: null,
    locationDescription: null,
    locationLink: null,
    countryCode: "IT",
    locale: "it-IT",
    description: "Hotel in centro",
    currency: "EUR",
    timezone: "Europe/Rome",
    email: "hotel@example.com",
    phone: null,
    website: null,
    logoUrl: null,
    photoUrls: [],
    servicePhotoUrls: [],
    termsText: null,
    bookingMethod: null,
    createdAt: now,
    updatedAt: now,
  };
}

function offerRecord(hotelId: string): OfferRecord {
  return {
    id: randomUUID(),
    hotelId,
    inquiryId: randomUUID(),
    version: 1,
    state: "active",
    publicTokenHash: "a".repeat(64),
    snapshot: {
      schemaVersion: 1,
      inquiryId: "inquiry-1",
      hotelSnapshot: {
        id: hotelId,
        name: "Hotel Sole",
        description: "Hotel in centro",
        currency: "EUR",
        locale: "it-IT",
        timezone: "Europe/Rome",
        logoUrl: null,
        photos: [],
      },
      guestSnapshot: {
        name: "Anna",
        checkIn: "2027-01-10",
        checkOut: "2027-01-12",
        occupancy: { adults: 2, childAges: [] },
      },
      options: [
        {
          roomId: "room-1",
          roomName: "Camera Doppia",
          planCode: "BB",
          planName: "Colazione inclusa",
          mealPlan: "BB",
          currency: "EUR",
          nights: [
            {
              date: "2027-01-10",
              ratePeriodId: "rate-1",
              baseCents: 11_000,
              extraAdultCents: 0,
              extraChildCents: 0,
              totalCents: 11_000,
            },
            {
              date: "2027-01-11",
              ratePeriodId: "rate-1",
              baseCents: 11_000,
              extraAdultCents: 0,
              extraChildCents: 0,
              totalCents: 11_000,
            },
          ],
          totalCents: 22_000,
        },
      ],
    },
    expiresAt: new Date("2027-01-01T00:00:00.000Z"),
    acceptedAt: null,
    selectedOptionIndex: null,
    revokedAt: null,
    createdAt: now,
  };
}

function connectWaha(repositories: MemoryRepositories, hotelId: string) {
  setConnection(repositories, hotelId, "waha", {
    credentials: sealPrivateValue(JSON.stringify({ apiKey: "waha-secret" }), secret),
    metadata: { baseUrl: "https://waha.example", sessionName: "hotel-main" },
  });
}

function connectGoogle(repositories: MemoryRepositories, hotelId: string) {
  setConnection(repositories, hotelId, "google", {
    credentials: sealPrivateValue(
      JSON.stringify({
        accessToken: "access-token",
        refreshToken: "refresh-token",
        accessTokenExpiresAt: "2030-01-01T00:00:00.000Z",
        scope: "https://www.googleapis.com/auth/gmail.send",
        tokenType: "Bearer",
      }),
      secret,
    ),
    metadata: { senderEmail: "sender@example.com" },
  });
}

function setConnection(
  repositories: MemoryRepositories,
  hotelId: string,
  kind: ConnectionKind,
  input: { credentials: string; metadata: Record<string, unknown> },
) {
  repositories.channels.connections.set(`${hotelId}:${kind}`, {
    id: randomUUID(),
    hotelId,
    kind,
    state: "connected",
    encryptedCredentials: input.credentials,
    metadata: input.metadata,
    lastCheckedAt: now,
    lastErrorCode: null,
    createdAt: now,
    updatedAt: now,
  });
}

describe("queued mail provider selection", () => {
  const microsoftConfig = { MICROSOFT_CLIENT_ID: "id", MICROSOFT_CLIENT_SECRET: "secret", MICROSOFT_REDIRECT_URI: "https://api.example/callback" };
  const smtpCredentials = { email: "sender@example.com", hostname: "smtp.example.com", username: "sender", appPassword: "synthetic-password", port: 465, encryption: "tls" };

  function worker(repositories: MemoryRepositories, fetcher: ProviderFetch, smtp = new SmtpProvider(), configured = true) {
    return new DeliveryWorker(repositories.deliveryWorker, repositories.channels, secret, googleConfig, new GoogleProvider(fetcher), new WahaProvider(fetcher), 5, undefined, {}, configured ? microsoftConfig : {}, new MicrosoftProvider(fetcher), smtp);
  }

  function connectMicrosoft(repositories: MemoryRepositories, hotelId: string) {
    setConnection(repositories, hotelId, "microsoft", {
      credentials: sealPrivateValue(JSON.stringify({ accessToken: "synthetic-access", refreshToken: "synthetic-refresh", accessTokenExpiresAt: "2099-01-01T00:00:00.000Z", scope: "Mail.Send" }), secret), metadata: {},
    });
  }

  it("uses persisted Microsoft credentials instead of an earlier disconnected Google row", async () => {
    const repositories = createMemoryRepositories();
    const { hotel, delivery } = seedDelivery(repositories, "email");
    connectGoogle(repositories, hotel.id);
    repositories.channels.connections.get(`${hotel.id}:google`)!.state = "disconnected";
    connectMicrosoft(repositories, hotel.id);
    const fetcher = vi.fn(async () => new Response(null, { status: 202, headers: { "request-id": "ms-queued-1" } }));
    await worker(repositories, fetcher).processNext(now);
    expect(repositories.automation.deliveries.get(delivery.id)).toMatchObject({ state: "provider_accepted", providerMessageId: "ms-queued-1" });
    expect(fetcher).toHaveBeenCalledWith("https://graph.microsoft.com/v1.0/me/sendMail", expect.objectContaining({ headers: expect.objectContaining({ Authorization: "Bearer synthetic-access" }) }));
  });

  it("refreshes stored Microsoft credentials and saves the rotated refresh token", async () => {
    const repositories = createMemoryRepositories();
    const { hotel, delivery } = seedDelivery(repositories, "email");
    connectMicrosoft(repositories, hotel.id);
    repositories.channels.connections.get(`${hotel.id}:microsoft`)!.encryptedCredentials = sealPrivateValue(JSON.stringify({ accessToken: "old", refreshToken: "old-refresh", accessTokenExpiresAt: "2000-01-01T00:00:00.000Z", scope: null }), secret);
    const fetcher = vi.fn().mockResolvedValueOnce(new Response(JSON.stringify({ access_token: "new", refresh_token: "new-refresh", expires_in: 3600 }), { status: 200 })).mockResolvedValueOnce(new Response(null, { status: 202 }));
    await worker(repositories, fetcher).processNext(now);
    expect(repositories.automation.deliveries.get(delivery.id)?.state).toBe("provider_accepted");
    const saved = repositories.channels.connections.get(`${hotel.id}:microsoft`)!.encryptedCredentials!;
    expect(JSON.parse(unsealPrivateValue(saved, secret))).toMatchObject({ accessToken: "new", refreshToken: "new-refresh" });
  });

  it("sends SMTP offers with the stored account and no OAuth calls", async () => {
    const repositories = createMemoryRepositories();
    const { hotel, delivery } = seedDelivery(repositories, "email");
    setConnection(repositories, hotel.id, "smtp", { credentials: sealPrivateValue(JSON.stringify(smtpCredentials), secret), metadata: {} });
    const fetcher = vi.fn();
    const smtp = new SmtpProvider();
    const send = vi.spyOn(smtp, "send").mockResolvedValue({ providerMessageId: "smtp-queued-1" });
    await worker(repositories, fetcher, smtp).processNext(now);
    expect(repositories.automation.deliveries.get(delivery.id)).toMatchObject({ state: "provider_accepted", providerMessageId: "smtp-queued-1" });
    expect(send).toHaveBeenCalledWith(smtpCredentials, expect.objectContaining({ to: "anna@example.com" }), undefined);
    expect(fetcher).not.toHaveBeenCalled();
  });

  it("defers ambiguous legacy accounts without sending or consuming an attempt", async () => {
    const repositories = createMemoryRepositories();
    const { hotel, delivery } = seedDelivery(repositories, "email");
    connectGoogle(repositories, hotel.id);
    connectMicrosoft(repositories, hotel.id);
    const fetcher = vi.fn();
    await worker(repositories, fetcher).processNext(now);
    expect(repositories.automation.deliveries.get(delivery.id)).toMatchObject({ state: "scheduled", attemptCount: 0, lastErrorCode: "EMAIL_CONNECTION_NOT_READY" });
    expect(fetcher).not.toHaveBeenCalled();
  });

  it("defers Microsoft when platform configuration is missing, without spending an attempt", async () => {
    const repositories = createMemoryRepositories();
    const { hotel, delivery } = seedDelivery(repositories, "email");
    connectMicrosoft(repositories, hotel.id);
    const fetcher = vi.fn();
    await worker(repositories, fetcher, undefined, false).processNext(now);
    expect(repositories.automation.deliveries.get(delivery.id)).toMatchObject({ state: "scheduled", attemptCount: 0, lastErrorCode: "MICROSOFT_CONFIG_REQUIRED" });
    expect(fetcher).not.toHaveBeenCalled();
  });

  it("serializes a provider switch behind an in-flight send without reactivating the old account", async () => {
    const repositories = createMemoryRepositories();
    const { hotel, delivery } = seedDelivery(repositories, "email");
    connectGoogle(repositories, hotel.id);
    connectMicrosoft(repositories, hotel.id);
    repositories.channels.connections.get(`${hotel.id}:microsoft`)!.state = "disconnected";
    let switching: Promise<unknown> | undefined;
    const fetcher = vi.fn(async () => {
      switching = repositories.channels.activateMailConnectionForHotel({ hotelId: hotel.id, kind: "microsoft", encryptedCredentials: "replacement-ciphertext", metadata: {}, lastCheckedAt: now, lastErrorCode: null });
      return new Response(JSON.stringify({ id: "already-accepted" }), { status: 200 });
    });
    await worker(repositories, fetcher).processNext(now);
    await switching;
    expect(repositories.automation.deliveries.get(delivery.id)?.state).toBe("provider_accepted");
    expect(repositories.channels.connections.get(`${hotel.id}:google`)).toMatchObject({ state: "disconnected", encryptedCredentials: null });
    expect(repositories.channels.connections.get(`${hotel.id}:microsoft`)).toMatchObject({ state: "connected", encryptedCredentials: "replacement-ciphertext" });
  });
});

describe("concurrent mail credential persistence", () => {
  it("does not reseal an unchanged send and block another send from saving refreshed credentials", async () => {
    const repositories = createMemoryRepositories();
    const { hotel, delivery } = seedDelivery(repositories, "email");
    connectGoogle(repositories, hotel.id);
    const originalCiphertext = repositories.channels.connections.get(`${hotel.id}:google`)!.encryptedCredentials;
    repositories.automation.deliveries.set("second", { ...delivery, id: "second", idempotencyKey: "second" });
    let release!: () => void;
    const firstCompleted = new Promise<void>((resolve) => { release = resolve; });
    let sends = 0;
    const fetcher = vi.fn(async (input: string | URL) => {
      if (String(input).includes("oauth2.googleapis.com")) return new Response(JSON.stringify({ access_token: "rotated", refresh_token: "rotated-refresh", expires_in: 3600 }), { status: 200 });
      sends += 1;
      if (sends === 2) { await firstCompleted; return new Response(null, { status: 401 }); }
      return new Response(JSON.stringify({ id: `accepted-${sends}` }), { status: 200 });
    });
    const worker = createWorker(repositories, fetcher);
    const first = worker.processNext(now);
    const second = worker.processNext(now);
    await first;
    expect(repositories.channels.connections.get(`${hotel.id}:google`)!.encryptedCredentials).toBe(originalCiphertext);
    release();
    await second;
    const saved = repositories.channels.connections.get(`${hotel.id}:google`)!.encryptedCredentials!;
    expect(JSON.parse(unsealPrivateValue(saved, secret))).toMatchObject({ accessToken: "rotated", refreshToken: "rotated-refresh" });
    expect(repositories.automation.deliveries.get("second")?.state).toBe("provider_accepted");
  });
});
