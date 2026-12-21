import { hotelWhatsAppTemplateKinds, type HotelEmailTemplate, type HotelWhatsAppTemplate, type MessageTemplateSettings } from "@hotel/contracts";
import type { FastifyInstance } from "fastify";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { createApp } from "../src/app.js";
import type { ProviderFetch } from "../src/providers/http.js";
import { createMemoryRepositories, type MemoryRepositories } from "./helpers/memory-repositories.js";

const baseEnv = {
  AUTH_SECRET: "test-auth-secret-that-is-at-least-32-characters",
  SESSION_TTL_DAYS: 30,
  PUBLIC_BASE_URL: "https://offers.example",
  WAHA_BASE_URL: "https://waha.example",
  WAHA_API_KEY: "platform-waha-secret",
  corsOrigins: ["http://localhost:8081"],
};

const googleEnv = {
  ...baseEnv,
  GOOGLE_CLIENT_ID: "google-client-id.apps.googleusercontent.com",
  GOOGLE_CLIENT_SECRET: "google-client-secret",
  GOOGLE_REDIRECT_URI: "https://api.example/v1/connections/google/oauth/callback",
};

describe("message settings and channel connections", () => {
  let app: FastifyInstance;
  let repositories: MemoryRepositories;
  let providerFetch: ProviderFetch;
  let providerFetchMock: ReturnType<typeof vi.fn>;

  beforeEach(async () => {
    repositories = createMemoryRepositories();
    providerFetchMock = vi.fn(async (input: string | URL) => {
      const url = String(input);
      if (url.includes("/api/sessions/")) {
        return new Response(JSON.stringify({ name: "hotel-main", status: "WORKING", me: { id: "971505554801@c.us" } }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      }
      throw new Error("Unexpected provider URL");
    });
    providerFetch = providerFetchMock as ProviderFetch;
    app = await createApp({ env: baseEnv, repositories, providerFetch, logger: false });
  });

  afterEach(async () => app.close());

  it("requires authentication and an onboarded hotel", async () => {
    expect((await app.inject({ method: "GET", url: "/v1/hotel/email-templates" })).statusCode).toBe(401);
    const token = await register(app, "owner@example.com");
    const missing = await app.inject({
      method: "GET",
      url: "/v1/hotel/email-templates",
      headers: auth(token),
    });
    expect(missing.statusCode).toBe(404);
    expect(missing.json().error.code).toBe("HOTEL_NOT_FOUND");
  });

  it("lists the real hotel email subjects and blank structures without exposing template edits", async () => {
    const hotel = {
      name: "Hotel Mizar Gargano", address: "Via Ippocampi 1 71012 Rodi Garganico (FG), Italia",
      phone: "+375255482447", website: "https://www.garganomizarhotel.com", email: "c.kse.seliverstava@gmail.com",
    };
    const owner = await onboard(app, "owner@example.com", "Casa Blu");
    const saved = await app.inject({
      method: "PATCH", url: "/v1/hotel", headers: auth(owner.token),
      payload: hotel,
    });
    expect(saved.statusCode, saved.body).toBe(200);
    const senderEmail = "bookings@hotel.example";
    await repositories.channels.activateMailConnectionForHotel({
      hotelId: owner.hotelId, kind: "smtp", encryptedCredentials: "stored-credentials",
      metadata: { senderEmail }, lastCheckedAt: new Date(), lastErrorCode: null,
    });
    saveLegacySettings(repositories, owner.hotelId, {
      emailSubjectTemplate: "Offre {{hotel_name}}",
      emailBodyTemplate: "Bonjour {{guest_name}}\nMontant: {{total}}\n{{offer_url}}",
      whatsappBodyTemplate: "{{offer_url}}",
      templateLanguage: "fr",
    });
    const listing = await app.inject({ method: "GET", url: "/v1/hotel/email-templates?language=fr", headers: auth(owner.token) });
    expect(listing.statusCode, listing.body).toBe(200);
    const templates: HotelEmailTemplate[] = listing.json().data.templates;
    const whatsappTemplates: HotelWhatsAppTemplate[] = listing.json().data.whatsappTemplates;
    expect(templates.map(({ kind }) => kind)).toEqual([
      "inquiry_confirmation",
      "stay_proposal",
      "alternative_stays",
      "offer_review_reminder",
      "payment_link",
      "payment_reminder",
      "hotel_payment_request",
      "new_request_notification",
    ]);
    expect(whatsappTemplates.map(({ kind }) => kind)).toEqual(hotelWhatsAppTemplateKinds);
    expect(whatsappTemplates.find(({ kind }) => kind === "payment_reminder")?.name).toBe(`Rappel concernant l’acompte de votre séjour — ${hotel.name}`);
    for (const { kind, text } of whatsappTemplates) {
      expect(text).not.toMatch(/Mario Rossi|\/proposal\/|\/payment\//);
      expect(text.match(/\{\{[^}]+\}\}/g) ?? []).toEqual(["stay_proposal", "alternative_stays", "offer_review_reminder"].includes(kind) ? ["{{guest_name}}", "{{offer_url}}"] : []);
    }
    expect(templates.find(({ kind }) => kind === "stay_proposal")).toMatchObject({
      subject: `Offre ${hotel.name}`,
      text: expect.stringContaining("Montant:"),
      html: expect.stringContaining('<html lang="fr">'),
    });
    expect(templates.find(({ kind }) => kind === "offer_review_reminder")?.subject).toBe(`Rappel concernant votre offre — ${hotel.name}`);
    expect(templates.find(({ kind }) => kind === "payment_reminder")?.subject).toBe(`Rappel concernant l’acompte de votre séjour — ${hotel.name}`);
    for (const { kind, html, text } of templates) {
      const footer = html.match(/<footer class="hotel-contact-footer"[^>]*>.*?<\/footer>/s)?.[0];
      for (const value of Object.values({ ...hotel, email: senderEmail })) {
        expect(footer?.replaceAll("\u200B", "")).toContain(value);
        expect(text.replaceAll("\u200B", "")).toContain(value);
      }
      expect(footer).not.toContain('href=');
      expect(footer?.replaceAll("\u200B", "")).not.toContain(hotel.email);
      expect(text.replaceAll("\u200B", "")).toContain(`WhatsApp: ${hotel.phone}`);
      expect(text).not.toContain("https://wa.me/");
      expect(html).not.toMatch(/<a\b/);
      expect(html.match(/\{\{[^}]+\}\}/g) ?? []).toEqual(kind === "alternative_stays" ? ["{{guest_name}}"] : []);
      expect(html).not.toContain("Mario Rossi");
      expect(html).not.toContain("/proposal/");
      expect(html).not.toContain("/payment/");
    }
    const changed = await app.inject({ method: "PUT", url: "/v1/hotel/message-settings", headers: auth(owner.token),
      payload: { emailSubjectTemplate: "Changed template" } });
    expect(changed.statusCode).toBe(404);
    expect(repositories.channels.settings.get(owner.hotelId)?.emailSubjectTemplate).toBe("Offre {{hotel_name}}");
    expect(repositories.automation.inquiries.size).toBe(0);
    expect(repositories.automation.offers.size).toBe(0);
    expect(repositories.automation.deliveries.size).toBe(0);
    expect(providerFetchMock).not.toHaveBeenCalled();
  });

  it.each([
    "/v1/hotel/email-templates/test-send",
    "/v1/hotel/message-settings/test-send",
    "/v1/hotel/message-settings/preview",
  ])("has retired the test workflow at %s", async (url) => {
    const owner = await onboard(app, "owner@example.com", "Casa Blu");
    const response = await app.inject({
      method: "POST", url, headers: auth(owner.token),
      payload: { kind: "stay_proposal", channel: "email", language: "en", recipient: "recipient@example.com" },
    });
    expect(response.statusCode).toBe(404);
    expect(repositories.automation.deliveries.size).toBe(0);
    expect(providerFetchMock).not.toHaveBeenCalled();
  });

  it("uses saved guest email translations and the shared WhatsApp proposal copy in previews", async () => {
    const owner = await onboard(app, "owner@example.com", "Casa Blu");
    saveLegacySettings(repositories, owner.hotelId, {
      emailSubjectTemplate: "Offerta {{hotel_name}}",
      emailBodyTemplate: "Corpo italiano per {{guest_name}} {{offer_url}}",
      whatsappBodyTemplate: "Messaggio italiano per {{guest_name}} {{offer_url}}",
      templateLanguage: "it",
      translations: {
        fr: {
          emailSubjectTemplate: "Offre {{hotel_name}}",
          emailBodyTemplate: "Bonjour {{guest_name}}, votre offre {{offer_url}}",
          whatsappBodyTemplate: "Votre offre {{offer_url}}",
        },
      },
    });
    const listing = (language: string) => app.inject({
      method: "GET", url: `/v1/hotel/email-templates?language=${language}`, headers: auth(owner.token),
    });
    const french = await listing("fr");
    expect(french.statusCode, french.body).toBe(200);
    expect(french.json().data.templates.find(({ kind }: HotelEmailTemplate) => kind === "stay_proposal"))
      .toMatchObject({ subject: "Offre Casa Blu", text: expect.stringContaining("Bonjour") });
    expect(french.json().data.whatsappTemplates.find(({ kind }: HotelWhatsAppTemplate) => kind === "stay_proposal"))
      .toMatchObject({ text: expect.stringMatching(/^Bonjour {{guest_name}},.*?\n\n{{offer_url}}\n\nCasa Blu$/s) });
    const german = await listing("de");
    expect(german.statusCode, german.body).toBe(200);
    expect(german.json().data.templates.find(({ kind }: HotelEmailTemplate) => kind === "stay_proposal"))
      .toMatchObject({ html: expect.stringContaining('<html lang="de">'), text: expect.stringContaining("Guten Tag") });
    expect(german.json().data.whatsappTemplates.find(({ kind }: HotelWhatsAppTemplate) => kind === "stay_proposal"))
      .toMatchObject({ text: expect.stringMatching(/^Guten Tag {{guest_name}},.*?\n\n{{offer_url}}\n\nCasa Blu$/s) });
    expect(providerFetchMock).not.toHaveBeenCalled();
  });

  it("isolates settings and connections by hotel", async () => {
    const owner = await onboard(app, "owner@example.com", "Owner Hotel");
    const other = await onboard(app, "other@example.com", "Other Hotel");
    saveLegacySettings(repositories, owner.hotelId, {
      emailSubjectTemplate: "OWNER {{hotel_name}}",
      emailBodyTemplate: "Owner body",
      whatsappBodyTemplate: "Owner WA",
    });
    const otherSettings = await app.inject({
      method: "GET",
      url: "/v1/hotel/message-settings",
      headers: auth(other.token),
    });
    expect(otherSettings.json().data.settings.emailSubjectTemplate).not.toContain("OWNER");

    await app.inject({
      method: "POST",
      url: "/v1/connections/waha/connect",
      headers: auth(owner.token),
    });
    const otherConnections = await app.inject({
      method: "GET",
      url: "/v1/connections",
      headers: auth(other.token),
    });
    expect(otherConnections.json().data.connections.find(({ kind }: { kind: string }) => kind === "waha"))
      .toMatchObject({ configured: false, state: "disconnected" });
  });

  it("keeps platform WAHA credentials off the public API", async () => {
    const owner = await onboard(app, "owner@example.com", "Casa Blu");
    const configured = await app.inject({
      method: "POST",
      url: "/v1/connections/waha/connect",
      headers: auth(owner.token),
    });
    expect(configured.statusCode).toBe(200);
    expect(configured.json().data.connection).toMatchObject({
      kind: "waha",
      configured: true,
      available: true,
      state: "connected",
      lastErrorCode: null,
      baseUrl: "https://waha.example",
      phoneNumber: "971505554801",
    });
    expect(configured.json().data.connection.sessionName).toMatch(/^hotel-/);
    expect(configured.body).not.toContain(baseEnv.WAHA_API_KEY);
    const stored = repositories.channels.connections.get(`${owner.hotelId}:waha`);
    expect(stored?.encryptedCredentials).toMatch(/^v1\./);
    expect(stored?.encryptedCredentials).not.toContain(baseEnv.WAHA_API_KEY);

    const status = await app.inject({
      method: "GET",
      url: "/v1/connections/waha",
      headers: auth(owner.token),
    });
    expect(status.body).not.toContain(baseEnv.WAHA_API_KEY);
    expect(status.json().data.connection.configured).toBe(true);
  });

  it("checks the connected WhatsApp session", async () => {
    const owner = await onboard(app, "owner@example.com", "Casa Blu");
    await app.inject({
      method: "POST",
      url: "/v1/connections/waha/connect",
      headers: auth(owner.token),
    });

    const checked = await app.inject({
      method: "POST",
      url: "/v1/connections/waha/check",
      headers: auth(owner.token),
    });
    expect(checked.statusCode).toBe(200);
    expect(checked.json().data.connection).toMatchObject({ state: "connected", lastErrorCode: null });
  });

  it("refreshes WhatsApp status on page load and can disconnect the linked phone", async () => {
    const owner = await onboard(app, "refresh@example.com", "Casa Verde");
    await app.inject({
      method: "POST",
      url: "/v1/connections/waha/connect",
      headers: auth(owner.token),
    });
    await repositories.channels.updateConnectionForHotel({
      hotelId: owner.hotelId,
      kind: "waha",
      state: "connecting",
      lastCheckedAt: new Date(),
      lastErrorCode: null,
    });

    const refreshed = await app.inject({
      method: "GET",
      url: "/v1/connections",
      headers: auth(owner.token),
    });
    expect(refreshed.statusCode).toBe(200);
    expect(refreshed.json().data.connections.find(({ kind }: { kind: string }) => kind === "waha"))
      .toMatchObject({ configured: true, state: "connected" });

    const disconnected = await app.inject({
      method: "DELETE",
      url: "/v1/connections/waha",
      headers: auth(owner.token),
    });
    expect(disconnected.statusCode).toBe(200);
    expect(disconnected.json().data.connection).toMatchObject({
      configured: false,
      available: true,
      state: "disconnected",
    });
    expect(repositories.channels.connections.get(`${owner.hotelId}:waha`)?.encryptedCredentials).toBeNull();
    const logoutCall = providerFetchMock.mock.calls.find(([url, init]) =>
      String(url).includes("/logout") && init?.method === "POST");
    expect(logoutCall).toBeTruthy();
  });

  it("lets a hotel connect WhatsApp without entering platform credentials", async () => {
    await app.close();
    repositories = createMemoryRepositories();
    providerFetchMock = vi.fn(async (input: string | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.includes("/api/sessions/hotel-") && init?.method === "GET") {
        return new Response(JSON.stringify({ message: "not found" }), {
          status: 404,
          headers: { "Content-Type": "application/json" },
        });
      }
      if (url.endsWith("/api/sessions") && init?.method === "POST") {
        return new Response(JSON.stringify({ status: "SCAN_QR_CODE", me: null }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      }
      if (url.includes("/auth/qr")) {
        return new Response(JSON.stringify({ mimetype: "image/png", data: "cXItYnl0ZXM=" }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      }
      throw new Error(`Unexpected provider URL: ${url}`);
    });
    providerFetch = providerFetchMock as ProviderFetch;
    app = await createApp({
      env: {
        ...baseEnv,
        WAHA_BASE_URL: "https://waha.platform.example",
        WAHA_API_KEY: "platform-waha-secret",
      },
      repositories,
      providerFetch,
      logger: false,
    });
    const owner = await onboard(app, "owner@example.com", "Casa Blu");

    const response = await app.inject({
      method: "POST",
      url: "/v1/connections/waha/connect",
      headers: auth(owner.token),
    });

    expect(response.statusCode).toBe(200);
    expect(response.json().data).toMatchObject({
      connection: { kind: "waha", configured: true, available: true, state: "connecting" },
      qrCode: "data:image/png;base64,cXItYnl0ZXM=",
    });
    expect(response.body).not.toContain("platform-waha-secret");
    const createCall = providerFetchMock.mock.calls.find(([url]) => String(url).endsWith("/api/sessions"));
    expect(createCall?.[1]?.headers).toMatchObject({ "X-Api-Key": "platform-waha-secret" });
  });

  it("waits for a starting WhatsApp session and returns its QR code", async () => {
    await app.close();
    repositories = createMemoryRepositories();
    let statusChecks = 0;
    providerFetchMock = vi.fn(async (input: string | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.includes("/api/sessions/hotel-") && init?.method === "GET") {
        statusChecks += 1;
        return new Response(JSON.stringify({
          status: statusChecks === 1 ? "STARTING" : "SCAN_QR_CODE",
          me: null,
        }), { status: 200, headers: { "Content-Type": "application/json" } });
      }
      if (url.includes("/auth/qr")) {
        return new Response(JSON.stringify({ mimetype: "image/png", data: "cXItYnl0ZXM=" }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      }
      throw new Error(`Unexpected provider URL: ${url}`);
    });
    app = await createApp({ env: baseEnv, repositories, providerFetch: providerFetchMock as ProviderFetch, logger: false });
    const owner = await onboard(app, "starting@example.com", "Casa QR");

    const response = await app.inject({
      method: "POST",
      url: "/v1/connections/waha/connect",
      headers: auth(owner.token),
    });

    expect(response.statusCode).toBe(200);
    expect(response.json().data).toMatchObject({
      connection: { state: "connecting" },
      qrCode: "data:image/png;base64,cXItYnl0ZXM=",
    });
    expect(statusChecks).toBe(2);
  });

  it("offers mail setup even when Google OAuth credentials are absent", async () => {
    const owner = await onboard(app, "owner@example.com", "Casa Blu");
    const connections = await app.inject({
      method: "GET",
      url: "/v1/connections",
      headers: auth(owner.token),
    });
    expect(connections.statusCode).toBe(200);
    expect(connections.json().data.connections).toContainEqual(expect.objectContaining({
      kind: "mail",
      provider: null,
      state: "disconnected",
      available: true,
    }));

    const response = await app.inject({
      method: "GET",
      url: "/v1/connections/google/oauth/start",
      headers: auth(owner.token),
    });
    expect(response.statusCode).toBe(503);
    expect(response.json().error.code).toBe("CONFIG_REQUIRED");
  });
});

describe("Google OAuth state architecture", () => {
  let app: FastifyInstance;
  let repositories: MemoryRepositories;
  let providerFetch: ProviderFetch;
  let providerFetchMock: ReturnType<typeof vi.fn>;

  beforeEach(async () => {
    repositories = createMemoryRepositories();
    providerFetchMock = vi.fn(async (input: string | URL) => {
      const url = String(input);
      if (url === "https://oauth2.googleapis.com/token") {
        return new Response(JSON.stringify({
          access_token: "google-access-token",
          refresh_token: "google-refresh-token",
          expires_in: 3600,
          token_type: "Bearer",
          scope: "https://www.googleapis.com/auth/gmail.send",
        }), { status: 200, headers: { "Content-Type": "application/json" } });
      }
      if (url.includes("gmail.googleapis.com")) {
        return new Response(JSON.stringify({ id: "gmail-message-1" }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      }
      if (url === "https://openidconnect.googleapis.com/v1/userinfo") {
        return Response.json({ email: "booking@casablu.example", email_verified: true });
      }
      throw new Error("Unexpected provider URL");
    });
    providerFetch = providerFetchMock as ProviderFetch;
    app = await createApp({ env: googleEnv, repositories, providerFetch, logger: false });
  });

  afterEach(async () => app.close());

  it("exchanges the code, stores encrypted tokens, and consumes signed state once", async () => {
    const owner = await onboard(app, "owner@example.com", "Casa Blu");
    const start = await app.inject({
      method: "GET",
      url: "/v1/connections/google/oauth/start",
      headers: auth(owner.token),
    });
    expect(start.statusCode).toBe(200);
    const authorizationUrl = new URL(start.json().data.authorizationUrl);
    expect(authorizationUrl.origin + authorizationUrl.pathname).toBe(
      "https://accounts.google.com/o/oauth2/v2/auth",
    );
    expect(authorizationUrl.searchParams.get("client_id")).toBe(googleEnv.GOOGLE_CLIENT_ID);
    expect(authorizationUrl.searchParams.get("redirect_uri")).toBe(googleEnv.GOOGLE_REDIRECT_URI);
    expect(authorizationUrl.searchParams.get("scope")).toBe("openid email https://www.googleapis.com/auth/gmail.send");
    expect(start.body).not.toContain(googleEnv.GOOGLE_CLIENT_SECRET);
    const state = authorizationUrl.searchParams.get("state");
    expect(state).toBeTruthy();

    const callback = await app.inject({
      method: "GET",
      url: `/v1/connections/google/oauth/callback?state=${encodeURIComponent(state!)}&code=one-time-code`,
    });
    expect(callback.statusCode).toBe(200);
    expect(callback.headers["content-type"]).toContain("text/html");
    expect(callback.body).toContain("Mail connected");
    expect(callback.body).toContain("Back to Hotel");
    const stored = repositories.channels.connections.get(`${owner.hotelId}:google`);
    expect(stored?.metadata.oauthNonceHash).toBeUndefined();
    expect(stored?.metadata.senderEmail).toBe("booking@casablu.example");
    expect(JSON.stringify(stored)).not.toContain("one-time-code");
    expect(stored?.encryptedCredentials).toMatch(/^v1\./);
    expect(callback.body).not.toContain("google-access-token");
    expect(callback.body).not.toContain("google-refresh-token");
    const tokenCall = providerFetchMock.mock.calls[0];
    expect(String(tokenCall?.[0])).toBe("https://oauth2.googleapis.com/token");
    expect(String(tokenCall?.[1]?.body)).toContain("grant_type=authorization_code");
    expect(String(tokenCall?.[1]?.body)).toContain("code=one-time-code");

    const replay = await app.inject({
      method: "GET",
      url: `/v1/connections/google/oauth/callback?state=${encodeURIComponent(state!)}&code=replayed-code`,
    });
    expect(replay.statusCode).toBe(409);
    expect(replay.headers["content-type"]).toContain("text/html");
    expect(replay.body).toContain("Connection unsuccessful");
  });

  it("keeps the selected sender address visible and can disconnect mail", async () => {
    const owner = await onboard(app, "owner@example.com", "Casa Blu");
    const start = await app.inject({
      method: "POST",
      url: "/v1/connections/mail/google/oauth/start",
      headers: auth(owner.token),
      payload: { email: "booking@casablu.example" },
    });
    expect(start.statusCode).toBe(200);
    const authorizationUrl = new URL(start.json().data.authorizationUrl);
    expect(authorizationUrl.searchParams.get("login_hint")).toBe("booking@casablu.example");
    const state = authorizationUrl.searchParams.get("state");
    const callback = await app.inject({
      method: "GET",
      url: `/v1/connections/mail/google/oauth/callback?state=${encodeURIComponent(state!)}&code=one-time-code`,
    });
    expect(callback.statusCode).toBe(200);

    const connected = await app.inject({ method: "GET", url: "/v1/connections", headers: auth(owner.token) });
    expect(connected.json().data.connections.find(({ kind }: { kind: string }) => kind === "mail"))
      .toMatchObject({ configured: true, state: "connected", senderEmail: "booking@casablu.example" });

    const disconnected = await app.inject({ method: "DELETE", url: "/v1/connections/mail", headers: auth(owner.token) });
    expect(disconnected.statusCode).toBe(200);
    expect(disconnected.json().data.connection).toMatchObject({ configured: false, state: "disconnected", senderEmail: null });
    expect(repositories.channels.connections.get(`${owner.hotelId}:google`)?.encryptedCredentials).toBeNull();
  });

  it.each(["/v1/connections/google/oauth/callback", "/v1/connections/mail/google/oauth/callback"])(
    "rejects a different Google sender at %s",
    async (callbackPath) => {
      const owner = await onboard(app, "owner@example.com", "Casa Blu");
      const start = await app.inject({
        method: "POST", url: "/v1/connections/mail/google/oauth/start",
        headers: auth(owner.token), payload: { email: "different@example.com" },
      });
      const state = new URL(start.json().data.authorizationUrl).searchParams.get("state")!;
      const callback = await app.inject({
        method: "GET", url: `${callbackPath}?state=${encodeURIComponent(state)}&code=one-time-code`,
      });
      expect(callback.statusCode).toBe(502);
      expect(providerFetchMock.mock.calls.map(([url]) => String(url))).toEqual([
        "https://oauth2.googleapis.com/token", "https://openidconnect.googleapis.com/v1/userinfo",
      ]);
      expect(repositories.channels.connections.get(`${owner.hotelId}:google`)?.encryptedCredentials).toBeNull();
    },
  );

  it("rejects a tampered signed state", async () => {
    const owner = await onboard(app, "owner@example.com", "Casa Blu");
    const start = await app.inject({
      method: "GET",
      url: "/v1/connections/google/oauth/start",
      headers: auth(owner.token),
    });
    const url = new URL(start.json().data.authorizationUrl);
    const state = url.searchParams.get("state")!;
    const response = await app.inject({
      method: "GET",
      url: `/v1/connections/google/oauth/callback?state=${encodeURIComponent(`${state}x`)}&code=code`,
    });
    expect(response.statusCode).toBe(409);
    expect(response.headers["content-type"]).toContain("text/html");
    expect(response.body).toContain("Connection unsuccessful");
  });

  it("consumes OAuth state and marks the connection attention when token exchange fails", async () => {
    providerFetchMock.mockImplementationOnce(async () =>
      new Response(JSON.stringify({ error: "invalid_grant", secret: "must-not-leak" }), {
        status: 400,
        headers: { "Content-Type": "application/json" },
      }),
    );
    const owner = await onboard(app, "failure@example.com", "Casa Blu");
    const start = await app.inject({
      method: "GET",
      url: "/v1/connections/google/oauth/start",
      headers: auth(owner.token),
    });
    const state = new URL(start.json().data.authorizationUrl).searchParams.get("state")!;
    const failed = await app.inject({
      method: "GET",
      url: `/v1/connections/google/oauth/callback?state=${encodeURIComponent(state)}&code=bad-code`,
    });
    expect(failed.statusCode).toBe(502);
    expect(failed.headers["content-type"]).toContain("text/html");
    expect(failed.body).toContain("Connection unsuccessful");
    expect(failed.body).not.toContain("must-not-leak");
    expect(repositories.channels.connections.get(`${owner.hotelId}:google`)).toMatchObject({
      state: "attention",
      lastErrorCode: "GOOGLE_TOKEN_HTTP_400",
    });
    const replay = await app.inject({
      method: "GET",
      url: `/v1/connections/google/oauth/callback?state=${encodeURIComponent(state)}&code=other-code`,
    });
    expect(replay.statusCode).toBe(409);
  });
});

function saveLegacySettings(repositories: MemoryRepositories, hotelId: string, settings: MessageTemplateSettings) {
  const now = new Date();
  repositories.channels.settings.set(hotelId, { hotelId, ...settings, createdAt: now, updatedAt: now });
}

async function register(app: FastifyInstance, email: string): Promise<string> {
  const response = await app.inject({
    method: "POST",
    url: "/v1/auth/register",
    payload: { email, password: "a-strong-password", displayName: "Owner" },
  });
  return response.json().data.accessToken as string;
}

async function onboard(app: FastifyInstance, email: string, name: string) {
  const token = await register(app, email);
  const response = await app.inject({
    method: "POST",
    url: "/v1/hotel",
    headers: auth(token),
    payload: { name, city: "Firenze" },
  });
  return { token, hotelId: response.json().data.hotel.id as string };
}

function auth(token: string): Record<string, string> {
  return { authorization: `Bearer ${token}` };
}

describe("mail connection status", () => {
  it("reports attention when legacy accounts leave the selected mail provider ambiguous", async () => {
    const repositories = createMemoryRepositories();
    const app = await createApp({ env: baseEnv, repositories, logger: false });
    try {
      const owner = await onboard(app, "ambiguous@example.com", "Mail Hotel");
      const google = await repositories.channels.activateMailConnectionForHotel({
        hotelId: owner.hotelId, kind: "google", encryptedCredentials: "legacy-google",
        metadata: {}, lastCheckedAt: new Date(), lastErrorCode: null,
      });
      await repositories.channels.activateMailConnectionForHotel({
        hotelId: owner.hotelId, kind: "microsoft", encryptedCredentials: "legacy-microsoft",
        metadata: {}, lastCheckedAt: new Date(), lastErrorCode: null,
      });
      repositories.channels.connections.set(`${owner.hotelId}:google`, google!);
      const status = await app.inject({ method: "GET", url: "/v1/connections", headers: auth(owner.token) });
      expect(status.json().data.connections).toContainEqual(expect.objectContaining({
        kind: "mail", state: "attention", provider: null, lastErrorCode: "MAIL_CONNECTION_AMBIGUOUS",
      }));
    } finally { await app.close(); }
  });
});

describe("mail OAuth provider switches", () => {
  it("keeps the old provider until Microsoft completes, then disables it without affecting another hotel", async () => {
    const repositories = createMemoryRepositories();
    const fetcher = vi.fn().mockResolvedValueOnce(new Response(JSON.stringify({ access_token: "access", refresh_token: "refresh", expires_in: 3600 }), { status: 200 })).mockResolvedValueOnce(new Response(null, { status: 202 }));
    const app = await createApp({ env: { ...googleEnv, MICROSOFT_CLIENT_ID: "id", MICROSOFT_CLIENT_SECRET: "secret", MICROSOFT_REDIRECT_URI: "https://api.example/microsoft" }, repositories, providerFetch: fetcher, logger: false });
    try {
      const owner = await onboard(app, "switch@example.com", "Mail Hotel");
      const other = await onboard(app, "other-switch@example.com", "Other Hotel");
      for (const hotelId of [owner.hotelId, other.hotelId]) await repositories.channels.activateMailConnectionForHotel({ hotelId, kind: "google", encryptedCredentials: "old", metadata: {}, lastCheckedAt: new Date(), lastErrorCode: null });
      const start = await app.inject({ method: "POST", url: "/v1/connections/mail/microsoft/oauth/start", headers: auth(owner.token), payload: { email: "sender@example.com" } });
      expect(repositories.channels.connections.get(`${owner.hotelId}:google`)?.state).toBe("connected");
      const state = new URL(start.json().data.authorizationUrl).searchParams.get("state")!;
      const callback = await app.inject({ method: "GET", url: `/v1/connections/mail/microsoft/oauth/callback?state=${encodeURIComponent(state)}&code=synthetic` });
      expect(callback.statusCode).toBe(200);
      const testEmail = JSON.parse(String(fetcher.mock.calls[1]?.[1]?.body)).message.body.content;
      expect(testEmail).toContain("<strong>Mail Hotel</strong>");
      expect(testEmail).toContain("Firenze, IT");
      expect(testEmail).not.toContain("href=");
      expect(testEmail).not.toContain("Other Hotel");
      expect(repositories.channels.connections.get(`${owner.hotelId}:microsoft`)?.state).toBe("connected");
      expect(repositories.channels.connections.get(`${owner.hotelId}:google`)).toMatchObject({ state: "disconnected", encryptedCredentials: null });
      expect(repositories.channels.connections.get(`${other.hotelId}:google`)).toMatchObject({ state: "connected", encryptedCredentials: "old" });
      const replay = await app.inject({ method: "GET", url: `/v1/connections/mail/microsoft/oauth/callback?state=${encodeURIComponent(state)}&code=synthetic` });
      expect(replay.statusCode).toBe(409);
      expect(fetcher).toHaveBeenCalledTimes(2);
    } finally { await app.close(); }
  });

  it("does not complete an OAuth flow that was disconnected before its callback", async () => {
    const repositories = createMemoryRepositories();
    const fetcher = vi.fn();
    const app = await createApp({ env: googleEnv, repositories, providerFetch: fetcher, logger: false });
    try {
      const owner = await onboard(app, "cancel-mail@example.com", "Mail Hotel");
      const start = await app.inject({ method: "POST", url: "/v1/connections/mail/google/oauth/start", headers: auth(owner.token), payload: { email: "sender@example.com" } });
      const state = new URL(start.json().data.authorizationUrl).searchParams.get("state")!;
      await app.inject({ method: "DELETE", url: "/v1/connections/mail", headers: auth(owner.token) });
      const callback = await app.inject({ method: "GET", url: `/v1/connections/mail/google/oauth/callback?state=${encodeURIComponent(state)}&code=synthetic` });
      expect(callback.statusCode).toBe(409);
      expect(fetcher).not.toHaveBeenCalled();
    } finally { await app.close(); }
  });
});
