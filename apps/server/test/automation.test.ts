import { createHash } from "node:crypto";
import { runInNewContext } from "node:vm";
import { AUTOMATIC_SENDING_TIMEOUT_MS, AUTOMATIC_SENDING_TIMEOUT_REASON, OFFER_VALIDITY_MS } from "@hotel/contracts";

import type { FastifyInstance } from "fastify";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { createApp } from "../src/app.js";
import { sealPrivateValue, unsealPrivateValue } from "../src/lib/public-token.js";
import { GoogleProvider } from "../src/providers/google.js";
import { WahaProvider } from "../src/providers/waha.js";
import { DeliveryWorker } from "../src/services/delivery-worker.js";
import { decodeGmailMessage } from "./helpers/gmail-message.js";
import { createMemoryRepositories, type MemoryRepositories } from "./helpers/memory-repositories.js";

const origin = "https://hotel.example";
const testEnv = {
  AUTH_SECRET: "test-auth-secret-that-is-at-least-32-characters",
  SESSION_TTL_DAYS: 30,
  PUBLIC_BASE_URL: "https://offers.example",
  corsOrigins: ["http://localhost:8081"],
};

describe("public intake and proposal automation", () => {
  let app: FastifyInstance;
  let repositories: MemoryRepositories;

  beforeEach(async () => {
    repositories = createMemoryRepositories();
    app = await createApp({ env: testEnv, repositories, logger: false });
  });

  afterEach(async () => { await app.close(); vi.useRealTimers(); });

  function sentToken(offerId: string): string {
    const delivery = [...repositories.automation.deliveries.values()].find(({ offerVersionId }) => offerVersionId === offerId)!;
    return unsealPrivateValue(String(delivery.payload.proposalUrlCiphertext), testEnv.AUTH_SECRET).split("/").at(-1)!;
  }

  it.each(["accepted", "failed", "unknown", "settlement-error"] as const)("uses the acknowledgment only if the automatic email fails (%s)", async (outcome) => {
    const owner = await setupHotel(app, "fallback@example.com", true);
    const created = await app.inject({
      method: "POST", url: `/v1/public/hotels/${owner.publicKey}/inquiries`, headers: { origin, "idempotency-key": "fallback" },
      payload: formPayload({ guest: { name: "Anna", email: "anna@example.com", phone: null, language: "it-IT" } }),
    });
    expect(created.statusCode, created.body).toBe(202);
    expect(created.json().data).toMatchObject({ automated: true, deliveriesScheduled: 1 });
    const deliveries = [...repositories.automation.deliveries.values()];
    const proposal = deliveries.find(({ kind }) => kind === "offer")!;
    const acknowledgment = deliveries.find(({ kind }) => kind === "inquiry_confirmation")!;
    let now = new Date();
    await repositories.channels.activateMailConnectionForHotel({
      hotelId: proposal.hotelId, kind: "google", metadata: {}, lastCheckedAt: now, lastErrorCode: null,
      encryptedCredentials: sealPrivateValue(JSON.stringify({ accessToken: "access", refreshToken: "refresh",
        accessTokenExpiresAt: new Date(now.getTime() + 3_600_000).toISOString() }), testEnv.AUTH_SECRET),
    });
    const providerFetch = vi.fn(async (_url: string | URL, _init?: RequestInit) => Response.json({ id: "accepted" }));
    if (outcome === "failed") {
      providerFetch.mockResolvedValueOnce(Response.json({}, { status: 503 }));
      providerFetch.mockResolvedValueOnce(Response.json({}, { status: 400 }));
    } else if (outcome === "unknown") {
      providerFetch.mockRejectedValueOnce(new Error("Connection closed before the provider returned a result"));
    }
    const worker = new DeliveryWorker(repositories.deliveryWorker, repositories.channels, testEnv.AUTH_SECRET, {
      GOOGLE_CLIENT_ID: "client", GOOGLE_CLIENT_SECRET: "secret", GOOGLE_REDIRECT_URI: "https://api.example/callback",
    }, new GoogleProvider(providerFetch), new WahaProvider(providerFetch));

    if (outcome === "settlement-error") {
      const error = new Error("Temporary database failure");
      vi.spyOn(repositories.deliveryWorker, "settleClaimedDelivery").mockRejectedValueOnce(error);
      await expect(worker.processNext(now)).rejects.toThrow(error);
      expect(await worker.processNext(now)).toBe(false);
      expect(repositories.automation.deliveries.get(proposal.id)?.state).toBe("processing");
      expect(repositories.automation.deliveries.get(acknowledgment.id)?.state).toBe("scheduled");
      expect(providerFetch).toHaveBeenCalledTimes(1);
      return;
    }
    expect(await worker.processNext(now)).toBe(true);
    if (outcome === "failed") {
      expect(await worker.processNext(now)).toBe(false);
      expect(providerFetch).toHaveBeenCalledTimes(1);
      now = new Date(now.getTime() + 60_000);
      expect(await worker.processNext(now)).toBe(true);
      expect(repositories.automation.deliveries.get(proposal.id)?.state).toBe("failed");
    }
    expect(await worker.processNext(now)).toBe(true);
    expect(await worker.processNext(now)).toBe(false);
    expect(repositories.automation.deliveries.get(acknowledgment.id)?.state).toBe(outcome === "failed" ? "provider_accepted" : "cancelled");
    const messages = providerFetch.mock.calls.map(([, request]) =>
      decodeGmailMessage(JSON.parse(String(request?.body)).raw).html);
    expect(messages[0]).toContain("/proposal/");
    expect(messages.filter((message) => message.includes("Grazie per la tua richiesta!"))).toHaveLength(outcome === "failed" ? 1 : 0);
    expect(messages).toHaveLength(outcome === "failed" ? 3 : 1);
  });

  it.each([
    { language: undefined, expected: "it", htmlLanguage: "it" },
    { language: "en-GB", expected: "en-GB", htmlLanguage: "en" },
  ])("uses guest language $expected for the request, immutable offer and public page", async ({ language, expected, htmlLanguage }) => {
    const owner = await setupHotel(app, "guest-language@example.com", true);
    const response = await manualIntake(app, owner.token, "guest-language", {
      guest: { name: "Anna", email: "anna@example.com", ...(language ? { language } : {}) },
      sendOffer: true,
    });
    expect(response.statusCode, response.body).toBe(201);
    const inquiry = repositories.automation.inquiries.get(response.json().data.inquiryId)!;
    expect(inquiry.locale).toBe(expected);
    const offer = repositories.automation.offers.get(inquiry.currentOfferId!)!;
    expect(offer.snapshot.guestSnapshot).toMatchObject({ language: expected });
    const token = response.json().data.proposalUrl.split("/").at(-1);
    const page = await app.inject({ method: "GET", url: `/proposal/${token}` });
    expect(page.statusCode).toBe(200);
    expect(page.body).toContain(`<html lang="${htmlLanguage}">`);
    const sent = await app.inject({ method: "POST", url: `/v1/inquiries/${inquiry.id}/offers`,
      headers: { ...auth(owner.token), "idempotency-key": "staff-language" },
      payload: { baseOfferId: offer.id, offers: [{ roomId: owner.roomId, planName: "Agreed terms", totalCents: 12_345 }] } });
    expect(sent.statusCode, sent.body).toBe(201);
    const replacement = repositories.automation.offers.get(sent.json().data.inquiry.currentOfferId)!;
    expect(replacement.snapshot.guestSnapshot).toMatchObject({ language: expected });
  });

  it("keeps email in the guest language while previewing WhatsApp in either language", async () => {
    const owner = await setupHotel(app, "share-owner@example.com", true);
    const created = await intake(app, owner.publicKey, "share-preview");
    expect(created.statusCode, created.body).toBe(202);
    const inquiryId = created.json().data.inquiryId as string;
    const offerId = repositories.automation.inquiries.get(inquiryId)!.currentOfferId!;
    const beforeOffer = structuredClone(repositories.automation.offers.get(offerId));
    const beforeDeliveries = structuredClone([...repositories.automation.deliveries.values()]);
    const profile = await app.inject({ method: "PATCH", url: "/v1/hotel", headers: auth(owner.token),
      payload: { name: "Casa Blu", address: "Via Roma 30", phone: "+39 06 1234567", website: "https://hotel.example", email: "hello@hotel.example" } });
    expect(profile.statusCode, profile.body).toBe(200);
    await repositories.channels.configureMailForUser({
      userId: owner.userId, kind: "smtp", encryptedCredentials: "stored-credentials", metadata: { senderEmail: "bookings@hotel.example" },
    });
    for (const channel of ["email", "whatsapp"] as const) {
      for (const language of ["en", "it"] as const) {
        const response = await app.inject({ method: "GET", url: `/v1/inquiries/${inquiryId}/share-message?channel=${channel}&language=${language}`, headers: auth(owner.token) });
        expect(response.statusCode, response.body).toBe(200);
        expect(response.headers["cache-control"]).toBe("private, no-store");
        const message = response.json().data.message;
        const expectedLanguage = channel === "email" ? "it" : language;
        expect(message).toMatchObject({ channel, language: expectedLanguage, offerId, offers: [{ roomName: "Camera Deluxe", checkIn: "2026-06-10", checkOut: "2026-06-12" }] });
        expect(new URL(message.proposalUrl).searchParams.get("lang")).toBe(expectedLanguage);
        expect(message.text).toContain(message.proposalUrl);
        if (channel === "email") {
          expect(message.subject).toBe("Proposta di soggiorno — Hotel share-owner@example.com");
          expect(message.text.replaceAll("\u200B", "")).toMatch(/Casa Blu\nVia Roma 30\nTelefono \/ WhatsApp: \+39 06 1234567\nSito web: https:\/\/hotel\.example\nEmail: bookings@hotel\.example$/);
          expect(message.text.replaceAll("\u200B", "")).not.toContain("hello@hotel.example");
        } else {
          expect(message.text).not.toContain("bookings@hotel.example");
        }
        const url = new URL(message.proposalUrl);
        const page = await app.inject({ method: "GET", url: url.pathname + url.search });
        expect(page.statusCode).toBe(200);
        expect(page.body).toContain(`<html lang="${expectedLanguage}">`);
        expect(page.body).toContain('href="mailto:bookings@hotel.example"');
      }
    }
    expect(repositories.automation.offers.get(offerId)).toEqual(beforeOffer);
    expect([...repositories.automation.deliveries.values()]).toEqual(beforeDeliveries);
  });

  it("shares and records a French email using the guest language despite an English preview request", async () => {
    const owner = await setupHotel(app, "french-share@example.com", true);
    const created = await formIntake(app, owner.token, "french-share", {
      guest: { name: "Camille", email: "camille@example.com", phone: "+33612345678", language: "fr-CA" },
    });
    expect(created.statusCode, created.body).toBe(202);
    const { inquiryId } = created.json().data;
    const preview = await app.inject({ method: "GET", url: `/v1/inquiries/${inquiryId}/share-message?channel=email&language=en`, headers: auth(owner.token) });
    expect(preview.statusCode, preview.body).toBe(200);
    const message = preview.json().data.message;
    expect(message).toMatchObject({
      language: "fr", subject: expect.stringContaining("Proposition de séjour"),
      text: expect.stringContaining("Bonjour Camille"), html: expect.stringContaining('<html lang="fr">'),
    });
    const confirmed = await app.inject({ method: "POST", url: `/v1/inquiries/${inquiryId}/manual-sent`,
      headers: { ...auth(owner.token), "idempotency-key": "french-manual-email" },
      payload: { offerId: message.offerId, channel: "email", language: message.language } });
    expect(confirmed.statusCode, confirmed.body).toBe(200);
  });

  it("returns the same current version for preview content and message after an offer replacement", async () => {
    const owner = await setupHotel(app, "share-replace@example.com", true);
    const created = await intake(app, owner.publicKey, "share-replace");
    const inquiryId = created.json().data.inquiryId as string;
    const oldOfferId = repositories.automation.inquiries.get(inquiryId)!.currentOfferId!;
    const replacement = await app.inject({ method: "POST", url: `/v1/inquiries/${inquiryId}/offers`,
      headers: { ...auth(owner.token), "idempotency-key": "share-replaced" },
      payload: { baseOfferId: oldOfferId, offers: [{ roomId: owner.roomId, planName: "Changed offer", totalCents: 12345,
        checkIn: "2026-06-15", checkOut: "2026-06-18" }] } });
    expect(replacement.statusCode, replacement.body).toBe(201);
    const newOfferId = replacement.json().data.inquiry.currentOfferId;
    expect(newOfferId).not.toBe(oldOfferId);
    const preview = await app.inject({ method: "GET", url: `/v1/inquiries/${inquiryId}/share-message?channel=email&language=en`, headers: auth(owner.token) });
    expect(preview.statusCode, preview.body).toBe(200);
    const message = preview.json().data.message;
    expect(message).toMatchObject({ offerId: newOfferId, offers: [{ totalCents: 12345, checkIn: "2026-06-15", checkOut: "2026-06-18" }] });
    expect(message.offers[0].id).toBe(`${newOfferId}:0`);
    expect(message.text).toContain(message.proposalUrl);
    expect(repositories.automation.offers.get(oldOfferId)?.state).toBe("expired");
  });

  it("protects offer preview from other hotels, anonymous access, invalid inputs and unavailable offers", async () => {
    const owner = await setupHotel(app, "share-private@example.com", true);
    const other = await setupHotel(app, "share-other@example.com", true);
    const created = await intake(app, owner.publicKey, "share-private");
    const inquiryId = created.json().data.inquiryId as string;
    const path = `/v1/inquiries/${inquiryId}/share-message`;
    expect((await app.inject({ method: "GET", url: `${path}?channel=email` })).statusCode).toBe(401);
    expect((await app.inject({ method: "GET", url: `${path}?channel=email`, headers: auth(other.token) })).statusCode).toBe(404);
    for (const query of ["channel=sms", "channel=email&language=de", "language=en"]) {
      expect((await app.inject({ method: "GET", url: `${path}?${query}`, headers: auth(owner.token) })).statusCode).toBe(400);
    }
    const offer = repositories.automation.offers.get(repositories.automation.inquiries.get(inquiryId)!.currentOfferId!)!;
    offer.state = "expired";
    expect((await app.inject({ method: "GET", url: `${path}?channel=email`, headers: auth(owner.token) })).statusCode).toBe(410);
    offer.state = "revoked";
    expect((await app.inject({ method: "GET", url: `${path}?channel=whatsapp`, headers: auth(owner.token) })).statusCode).toBe(410);
  });

  it("records manual sending only after confirmation and cancels the queued duplicate channel", async () => {
    const owner = await setupHotel(app, "manual-send@example.com", true);
    const created = await manualIntake(app, owner.token, "manual-send", {
      guest: { name: "Manual Guest", email: "manual@example.com", phone: "+393331234567", language: "en" },
      sendOffer: true,
    });
    const inquiryId = created.json().data.inquiryId as string;
    expect([...repositories.automation.deliveries.values()].filter(({ kind, state }) => kind === "offer" && state === "scheduled")).toHaveLength(2);

    const confirmed = await app.inject({
      method: "POST",
      url: `/v1/inquiries/${inquiryId}/manual-sent`,
      headers: { ...auth(owner.token), "idempotency-key": "manual-email-confirmation" },
      payload: { offerId: repositories.automation.inquiries.get(inquiryId)!.currentOfferId, channel: "email", language: "en" },
    });
    expect(confirmed.statusCode, confirmed.body).toBe(200);
    expect(confirmed.headers["cache-control"]).toBe("private, no-store");
    expect(confirmed.json().data.inquiry).toMatchObject({
      id: inquiryId,
      workflowState: "offer_sent",
      channelStates: { email: "provider_accepted", whatsapp: "scheduled" },
    });
    const emailDeliveries = [...repositories.automation.deliveries.values()].filter(({ channel }) => channel === "email");
    expect(emailDeliveries).toEqual(expect.arrayContaining([
      expect.objectContaining({ state: "cancelled" }),
      expect.objectContaining({ state: "provider_accepted", recipient: "manual@example.com", payload: expect.objectContaining({ source: "manual", actorUserId: owner.userId, language: "en" }) }),
    ]));

    const replay = await app.inject({
      method: "POST",
      url: `/v1/inquiries/${inquiryId}/manual-sent`,
      headers: { ...auth(owner.token), "idempotency-key": "manual-email-confirmation" },
      payload: { offerId: repositories.automation.inquiries.get(inquiryId)!.currentOfferId, channel: "email", language: "en" },
    });
    expect(replay.statusCode, replay.body).toBe(200);
    expect([...repositories.automation.deliveries.values()].filter(({ channel, state }) => channel === "email" && state === "provider_accepted")).toHaveLength(1);
  });

  it("submits the settings form as an ordinary website enquiry with real offers and deliveries", async () => {
    const owner = await setupHotel(app, "form-owner@example.com", true);
    await app.inject({ method: "PUT", url: "/v1/hotel/intake-settings", headers: auth(owner.token), payload: { allowedOrigins: [] } });
    const response = await formIntake(app, owner.token, "form-enquiry");
    expect(response.statusCode, response.body).toBe(202);
    expect(response.headers["cache-control"]).toBe("private, no-store");
    const result = response.json().data;
    expect(result).toMatchObject({ automated: true, attentionReason: null, deliveriesScheduled: 2, replayed: false });
    expect(repositories.automation.inquiries.get(result.inquiryId)).toMatchObject({
      guestName: "Form Guest", guestEmail: "guest@example.com", guestPhone: "+393331234567", locale: "en-GB",
      checkIn: "2026-06-10", checkOut: "2026-06-12", occupancy: { adults: 2, childAges: [7] },
      mealPlan: "BB", note: "", source: { type: "embed", widgetVersion: "v1" },
    });
    expect(repositories.automation.inquiries.get(result.inquiryId)!.source).toEqual({ type: "embed", widgetVersion: "v1", heldForGuestNote: false });
    const detail = await app.inject({ method: "GET", url: `/v1/inquiries/${result.inquiryId}`, headers: auth(owner.token) });
    expect(detail.json().data.inquiry).toMatchObject({ receivedVia: "website", reservationNumber: result.reservationNumber,
      offerSummary: { roomName: "Camera Deluxe", totalCents: 23_000 } });
    expect([...repositories.automation.deliveries.values()]).toEqual(expect.arrayContaining([
      expect.objectContaining({ channel: "email", state: "scheduled", recipient: "guest@example.com", kind: "offer" }),
      expect.objectContaining({ channel: "whatsapp", state: "scheduled", recipient: "+393331234567", kind: "offer" }),
    ]));
    const rawToken = result.proposalUrl.split("/").at(-1);
    expect((await app.inject({ method: "POST", url: `/v1/public/offers/${rawToken}/accept` })).statusCode).toBe(200);
    const accepted = await app.inject({ method: "GET", url: `/v1/inquiries/${result.inquiryId}`, headers: auth(owner.token) });
    expect(accepted.json().data.inquiry.workflowState).toBe("requires_confirmation");
  });

  it("deduplicates concurrent settings form retries and uses the normal missing-rate review flow", async () => {
    const owner = await setupHotel(app, "form-retry@example.com", true);
    const responses = await Promise.all(Array.from({ length: 4 }, () => formIntake(app, owner.token, "same-form")));
    expect(responses.map((response) => response.statusCode).sort()).toEqual([200, 200, 200, 202]);
    expect(new Set(responses.map((response) => response.json().data.inquiryId)).size).toBe(1);
    expect(repositories.automation.inquiries.size).toBe(1);
    expect(repositories.automation.offers.size).toBe(1);
    expect(repositories.automation.deliveries.size).toBe(3);
    const unavailable = await formIntake(app, owner.token, "no-hb-rates", { mealPlan: "HB" });
    expect(unavailable.statusCode).toBe(202);
    expect(unavailable.json().data).toMatchObject({ automated: false, attentionReason: "meal_plan_unavailable", deliveriesScheduled: 0 });
    expect(repositories.automation.inquiries.size).toBe(2);
    expect(repositories.automation.offers.size).toBe(1);
    expect(repositories.automation.deliveries.size).toBe(4);
  });

  it("requires authentication and hotel membership for the settings form and isolates hotel data", async () => {
    const owner = await setupHotel(app, "form-tenant@example.com", true);
    const other = await setupHotel(app, "form-other@example.com", true);
    expect((await app.inject({ method: "POST", url: "/v1/inquiries/form", headers: { "idempotency-key": "no-session" }, payload: formPayload() })).statusCode).toBe(401);
    const registration = await app.inject({ method: "POST", url: "/v1/auth/register", payload: { email: "form-no-hotel@example.com", password: "a-strong-password" } });
    expect((await formIntake(app, registration.json().data.accessToken, "no-hotel")).statusCode).toBe(404);
    const created = await formIntake(app, owner.token, "tenant-form");
    expect((await app.inject({ method: "GET", url: `/v1/inquiries/${created.json().data.inquiryId}`, headers: auth(other.token) })).statusCode).toBe(404);
    expect((await formIntake(app, other.token, "tenant-form")).statusCode).toBe(202);
    const otherDashboard = await app.inject({ method: "GET", url: "/v1/dashboard", headers: auth(other.token) });
    expect(otherDashboard.json().data.inquiries).toHaveLength(1);
    expect(otherDashboard.json().data.inquiries[0].id).not.toBe(created.json().data.inquiryId);
  });

  it("validates all settings form details and rejects caller-supplied hotel and test metadata", async () => {
    const owner = await setupHotel(app, "form-validation@example.com", true);
    const invalidInputs = [
      { guest: { name: "Guest" } }, { guest: { name: "", email: "guest@example.com" } },
      { guest: { name: "Guest", email: "invalid" } }, { guest: { name: "Guest", phone: "123" } },
      { guest: { name: "Guest", email: "guest@example.com", language: "" } },
      { checkIn: "2026-02-30" }, { checkOut: "2026-06-10" }, { checkOut: "2026-06-09" },
      { occupancy: { adults: 0 } }, { occupancy: { adults: 1.5 } }, { occupancy: { adults: 2, childAges: [18] } },
      { mealPlan: undefined }, { mealPlan: "RO" }, { note: "x".repeat(2_001) },
      { hotelId: "11111111-1111-4111-8111-111111111111" }, { source: { type: "test" } }, { sendOffer: false },
    ];
    for (const [index, input] of invalidInputs.entries()) {
      const response = await formIntake(app, owner.token, `invalid-form-${index}`, input);
      expect(response.statusCode, JSON.stringify(input)).toBe(400);
    }
    for (const key of [undefined, " ", "x".repeat(156)]) {
      expect((await app.inject({ method: "POST", url: "/v1/inquiries/form", headers: { ...auth(owner.token), ...(key === undefined ? {} : { "idempotency-key": key }) }, payload: formPayload() })).statusCode).toBe(400);
    }
    expect(repositories.automation.inquiries.size).toBe(0);
    expect(repositories.automation.offers.size).toBe(0);
    expect(repositories.automation.deliveries.size).toBe(0);
  });

  it("creates an independent reservation with copied offers without requiring a saved client or changing the original", async () => {
    const owner = await setupHotel(app, "duplicate-reservation@example.com", true);
    const created = await intake(app, owner.publicKey, "original-reservation");
    const original = created.json().data;
    const rawToken = original.proposalUrl.split("/").at(-1);
    await app.inject({ method: "POST", url: `/v1/public/offers/${rawToken}/accept` });
    await app.inject({ method: "POST", url: `/v1/inquiries/${original.inquiryId}/payment-link-sent`, headers: auth(owner.token) });
    const originalInquiry = structuredClone(repositories.automation.inquiries.get(original.inquiryId)!);
    const originalOffers = structuredClone([...repositories.automation.offers.values()]);
    const oldDeliveries = structuredClone([...repositories.automation.deliveries.values()]);
    const input = {
      guest: { name: originalInquiry.guestName, email: originalInquiry.guestEmail, phone: originalInquiry.guestPhone, language: originalInquiry.locale },
      checkIn: "2026-07-10", checkOut: "2026-07-12", occupancy: originalInquiry.occupancy,
      mealPlan: originalInquiry.mealPlan, note: originalInquiry.note,
      offers: [{ roomId: owner.roomId, planName: "Copied agreed rate", totalCents: 31_415, note: "Copied offer terms" }],
    };
    const duplicate = await manualIntake(app, owner.token, "duplicate-reservation", input);
    expect(duplicate.statusCode, duplicate.body).toBe(201);
    const result = duplicate.json().data;
    expect(result.inquiryId).not.toBe(original.inquiryId);
    expect(result.reservationNumber).not.toBe(original.reservationNumber);
    expect(result).toMatchObject({ deliveriesScheduled: 0, attentionReason: "manual_review", replayed: false });
    const detail = await app.inject({ method: "GET", url: `/v1/inquiries/${result.inquiryId}`, headers: auth(owner.token) });
    expect(detail.json().data.inquiry).toMatchObject({
      guestName: originalInquiry.guestName, guestEmail: originalInquiry.guestEmail, guestPhone: originalInquiry.guestPhone,
      checkIn: "2026-07-10", checkOut: "2026-07-12", note: originalInquiry.note,
      workflowState: "needs_attention", acceptedAt: null, paymentLinkSentAt: null,
      offers: [expect.objectContaining({ roomId: owner.roomId, planName: "Copied agreed rate", totalCents: 31_415, note: "Copied offer terms", status: "available" })],
    });
    expect(repositories.automation.inquiries.get(original.inquiryId)).toEqual(originalInquiry);
    expect([...repositories.automation.offers.values()].filter(({ inquiryId }) => inquiryId === original.inquiryId)).toEqual(originalOffers);
    expect([...repositories.automation.deliveries.values()].filter(({ inquiryId }) => inquiryId === original.inquiryId)).toEqual(oldDeliveries);
    expect([...repositories.automation.deliveries.values()].filter(({ inquiryId }) => inquiryId === result.inquiryId)).toEqual([
      expect.objectContaining({ kind: "inquiry_confirmation", recipient: originalInquiry.guestEmail }),
    ]);
    const replay = await manualIntake(app, owner.token, "duplicate-reservation", input);
    expect(replay.statusCode).toBe(200);
    expect(replay.json().data).toMatchObject({ inquiryId: result.inquiryId, reservationNumber: result.reservationNumber, replayed: true });
    expect(repositories.automation.inquiries.size).toBe(2);
    expect(repositories.automation.offers.size).toBe(2);
  });

  it("saves copied offers for review and sends the edited prices only when explicitly requested", async () => {
    const owner = await setupHotel(app, "copy-offer-prices@example.com", false);
    const offers = [{ roomId: owner.roomId, planName: "Agreed by phone", totalCents: 27_099, note: "Breakfast included" }];
    const saved = await manualIntake(app, owner.token, "save-copied-offers", { offers });
    expect(saved.statusCode, saved.body).toBe(201);
    expect(saved.json().data.deliveriesScheduled).toBe(0);
    const sent = await manualIntake(app, owner.token, "send-copied-offers", {
      guest: { name: "Guest", email: "guest@example.com" }, offers, sendOffer: true,
    });
    expect(sent.statusCode, sent.body).toBe(201);
    expect(sent.json().data).toMatchObject({ deliveriesScheduled: 2, attentionReason: null });
    const snapshot = [...repositories.automation.offers.values()].find(({ inquiryId }) => inquiryId === sent.json().data.inquiryId)!.snapshot;
    expect(snapshot.options).toEqual([expect.objectContaining({ totalCents: 27_099, note: "Breakfast included", pricingSource: "staff" })]);
    expect([...repositories.automation.deliveries.values()]).toEqual(expect.arrayContaining([
      expect.objectContaining({ channel: "email", recipient: "guest@example.com", state: "scheduled" }),
      expect.objectContaining({ channel: "whatsapp", recipient: "+393331234567", state: "scheduled" }),
    ]));
  });

  it("rejects copied offers from another hotel or rooms that cannot accommodate the edited guests", async () => {
    const owner = await setupHotel(app, "copy-room-owner@example.com", true);
    const other = await setupHotel(app, "copy-room-other@example.com", true);
    const offer = { roomId: other.roomId, planName: "Other hotel", totalCents: 10_000, note: "" };
    expect((await manualIntake(app, owner.token, "foreign-room", { offers: [offer] })).statusCode).toBe(404);
    const capacity = await manualIntake(app, owner.token, "room-capacity", { occupancy: { adults: 4, childAges: [] }, offers: [{ ...offer, roomId: owner.roomId }] });
    expect(capacity.statusCode).toBe(422);
    expect(capacity.json().error.code).toBe("ROOM_CAPACITY_EXCEEDED");
    for (const offers of [[], Array(11).fill({ ...offer, roomId: owner.roomId }), [{ ...offer, roomId: owner.roomId, totalCents: -1 }]]) {
      expect((await manualIntake(app, owner.token, "invalid-offers", { offers })).statusCode).toBe(400);
    }
    expect(repositories.automation.inquiries.size).toBe(0);
    expect(repositories.automation.offers.size).toBe(0);
    expect(repositories.automation.deliveries.size).toBe(0);
  });

  it("sends and edits six priced offers on the same reservation, with safe retries and stale edit protection", async () => {
    const owner = await setupHotel(app, "six-offers@example.com", true);
    const created = await intake(app, owner.publicKey, "six-offers");
    const { inquiryId, reservationNumber, proposalUrl } = created.json().data;
    const original = repositories.automation.inquiries.get(inquiryId)!;
    const originalOffer = repositories.automation.offers.get(original.currentOfferId!)!;
    expect(Math.abs(originalOffer.expiresAt.getTime() - originalOffer.createdAt.getTime() - OFFER_VALIDITY_MS)).toBeLessThan(1_000);
    const offers = Array.from({ length: 6 }, (_, index) => ({ roomId: owner.roomId, planName: `Agreed option ${index + 1}`, totalCents: 20_000 + index * 1_000, note: "Discussed by phone" }));
    const send = (key: string, baseOfferId: string | null, choices = offers) => app.inject({ method: "POST", url: `/v1/inquiries/${inquiryId}/offers`,
      headers: { ...auth(owner.token), "idempotency-key": key }, payload: { baseOfferId, offers: choices } });
    const sent = await send("six-choices", null);
    expect(sent.statusCode, sent.body).toBe(201);
    const request = sent.json().data.inquiry;
    expect(request).toMatchObject({ id: inquiryId, reservationNumber, note: "", attentionReason: null });
    expect(request.offers).toHaveLength(7);
    expect(request.offers.map(({ status }: { status: string }) => status)).toEqual(Array(7).fill("available"));
    expect(repositories.automation.inquiries.size).toBe(1);
    expect(repositories.automation.offers.get(originalOffer.id)?.state).toBe("active");
    expect([...repositories.automation.deliveries.values()].filter(({ offerVersionId }) => offerVersionId === originalOffer.id).every(({ state }) => state === "scheduled")).toBe(true);
    expect((await app.inject({ method: "GET", url: new URL(proposalUrl).pathname })).body).toContain('class="option-card"');
    const replay = await send("six-choices", null);
    expect(replay.statusCode).toBe(200);
    expect(replay.json().data.replayed).toBe(true);
    expect(repositories.automation.offers.size).toBe(7);
    expect(repositories.automation.deliveries.size).toBe(15);
    // A retry must still replay its immutable quote after the room leaves the catalog.
    const room = repositories.inventory.rooms.get(owner.roomId)!;
    repositories.inventory.rooms.set(room.id, { ...room, active: false });
    expect((await send("six-choices", null)).statusCode).toBe(200);
    repositories.inventory.rooms.set(room.id, room);
    const edited = await send("edited-choice", request.currentOfferId, [{ ...offers[5]!, totalCents: 12_345, note: "Updated price" }]);
    expect(edited.statusCode, edited.body).toBe(201);
    expect((await send("stale-editor", request.currentOfferId, [offers[5]!])).statusCode).toBe(409);
    expect(edited.json().data.inquiry).toMatchObject({ id: inquiryId, reservationNumber });
    expect(edited.json().data.inquiry.offers.at(-1)).toMatchObject({ totalCents: 12_345, note: "Updated price" });
    const token = sentToken(edited.json().data.inquiry.currentOfferId);
    expect(token).toBe(sentToken(request.currentOfferId));
    const page = await app.inject({ method: "GET", url: `/proposal/${token}` });
    expect(page.body.match(/class="option-card"/g)).toHaveLength(1);
    expect(page.body).toContain("Updated price");
    expect(page.body).toContain("123,45");
    expect(repositories.automation.inquiries.get(inquiryId)?.reservationNumber).toBe(reservationNumber);
    expect(repositories.automation.inquiries.size).toBe(1);
  });

  it("accepts exactly one of six offers and keeps that choice accepted after the validity period", async () => {
    const owner = await setupHotel(app, "accept-six@example.com", true);
    const created = await manualIntake(app, owner.token, "accept-six", {
      sendOffer: true,
      offers: Array.from({ length: 6 }, (_, index) => ({ roomId: owner.roomId, planName: `Offer ${index}`, totalCents: 20_000 + index })),
    });
    expect(created.statusCode, created.body).toBe(201);
    const { inquiryId, reservationNumber } = created.json().data;
    const offerId = repositories.automation.inquiries.get(inquiryId)!.currentOfferId!;
    const token = sentToken(offerId);
    const results = await Promise.all([1, 4].map((option) => app.inject({ method: "POST", url: `/v1/public/offers/${token}/accept`, payload: { option } })));
    expect(results.map(({ statusCode }) => statusCode).sort()).toEqual([200, 410]);
    const accepted = results.find(({ statusCode }) => statusCode === 200)!.json().data.offer;
    expect(accepted.offers.filter(({ status }: { status: string }) => status === "accepted")).toHaveLength(1);
    expect(accepted.offers.filter(({ status }: { status: string }) => status === "expired")).toHaveLength(5);
    const current = repositories.automation.offers.get(offerId)!;
    repositories.automation.offers.set(offerId, { ...current, expiresAt: new Date(0) });
    expect((await app.inject({ method: "POST", url: `/v1/public/offers/${token}/accept`, payload: { option: accepted.selectedOptionIndex } })).statusCode).toBe(200);
    const page = await app.inject({ method: "GET", url: `/proposal/${token}` });
    expect(page.body).toContain('id="confirmation-title"');
    expect(page.body).not.toContain('id="expired-title"');
    const blocked = await app.inject({ method: "POST", url: `/v1/inquiries/${inquiryId}/offers`, headers: { ...auth(owner.token), "idempotency-key": "after-acceptance" },
      payload: { baseOfferId: offerId, offers: [{ roomId: owner.roomId, planName: "Too late", totalCents: 100 }] } });
    expect(blocked.statusCode).toBe(409);
    expect(blocked.json().error.code).toBe("RESERVATION_ACCEPTED");
    const detail = (await app.inject({ method: "GET", url: `/v1/inquiries/${inquiryId}`, headers: auth(owner.token) })).json().data.inquiry;
    expect(detail).toMatchObject({ id: inquiryId, reservationNumber, workflowState: "requires_confirmation", offerSummary: { totalCents: 20_000 + accepted.selectedOptionIndex } });
    expect(detail.offers).toEqual(accepted.offers.map((offer: object) => ({ ...offer, expiresAt: new Date(0).toISOString() })));
    expect(repositories.automation.inquiries.size).toBe(1);
  });

  it("applies the proposal deadline to new offers and keeps existing deadlines", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-06-01T10:00:00Z"));
    const owner = await setupHotel(app, "proposal-deadline@example.com", true);
    const saveDeadline = (offerLinkHours: number) => app.inject({
      method: "PUT", url: "/v1/expiration-settings", headers: auth(owner.token), payload: { offerLinkHours },
    });

    expect((await app.inject({ url: "/v1/expiration-settings" })).statusCode).toBe(401);
    expect((await app.inject({ method: "PUT", url: "/v1/expiration-settings", headers: auth(owner.token),
      payload: { offerLinkHours: 24, offerReminderHours: 24 } })).statusCode).toBe(400);
    expect((await saveDeadline(24)).statusCode).toBe(200);
    expect((await app.inject({ url: "/v1/expiration-settings", headers: auth(owner.token) })).json().data.settings)
      .toEqual({ offerLinkHours: 24, paymentLinkHours: 168, offerReminderHours: null, paymentReminderHours: null });
    const automatic = await intake(app, owner.publicKey, "proposal-deadline");
    expect(automatic.statusCode, automatic.body).toBe(202);
    const token = automatic.json().data.proposalUrl.split("/").at(-1);
    const publicUrl = `/v1/public/offers/${token}`;
    const expiresAt = new Date("2026-06-02T10:00:00Z");
    const original = await app.inject({ method: "GET", url: publicUrl });
    expect(original.json().data.offer.expiresAt).toBe(expiresAt.toISOString());

    const offers = [{ roomId: owner.roomId, totalCents: 20_000 }];
    const manual = await manualIntake(app, owner.token, "staff-proposal-deadline", { offers, sendOffer: true });
    expect(manual.statusCode, manual.body).toBe(201);
    const { inquiryId } = manual.json().data;
    const baseOfferId = repositories.automation.inquiries.get(inquiryId)!.currentOfferId!;
    expect(repositories.automation.offers.get(baseOfferId)?.expiresAt).toEqual(expiresAt);

    expect((await saveDeadline(48)).statusCode).toBe(200);
    const replacement = await app.inject({
      method: "POST", url: `/v1/inquiries/${inquiryId}/offers`,
      headers: { ...auth(owner.token), "idempotency-key": "updated-proposal-deadline" },
      payload: { baseOfferId: null, offers: offers.map((offer) => ({ ...offer, validityHours: 5 })) },
    });
    expect(replacement.statusCode, replacement.body).toBe(201);
    expect(replacement.json().data.inquiry.offers.map(({ expiresAt }: { expiresAt: string }) => expiresAt))
      .toEqual([expiresAt.toISOString(), "2026-06-03T10:00:00.000Z"]);

    const proposal = await app.inject({ method: "GET", url: `/proposal/${token}?lang=en` });
    expect(proposal.statusCode, proposal.body).toBe(200);
    expect(proposal.body).toMatch(/<\/form>\s*<p class="proposal-expiry" data-expired-label="This reservation offer has expired">Proposal expires <time datetime="2026-06-02T10:00:00\.000Z">2 June 2026 at 12:00 CEST<\/time><\/p>\s*<footer class="hotel-contact-footer"[^>]*>.+<\/footer>\s*<\/main>/);
    const scriptPath = "/proposal/guest-offer-countdown.js";
    expect(proposal.body).toContain(`<script defer src="${scriptPath}"></script>`);
    const script = await app.inject(scriptPath);
    expect(script.statusCode).toBe(200);
    expect(script.headers["content-type"]).toContain("application/javascript");
    const time = { dateTime: expiresAt.toISOString(), textContent: "2 June 2026 at 12:00 CEST", setAttribute: vi.fn() };
    const timer = { querySelector: () => time, dataset: { expiredLabel: "This reservation offer has expired" }, textContent: "" };
    const scheduleUpdate = vi.fn<(update: () => void, delay: number) => void>();
    runInNewContext(script.body, { Date, document: {
      documentElement: { lang: "en" }, querySelector: () => timer, defaultView: { setTimeout: scheduleUpdate },
    } });
    expect(time.textContent).toMatch(/^1 day/);
    expect(scheduleUpdate.mock.lastCall?.[1]).toBe(1000);

    vi.setSystemTime(expiresAt.getTime() - 1);
    scheduleUpdate.mock.lastCall?.[0]();
    expect(time.textContent).toBe("1 sec");
    expect(scheduleUpdate.mock.lastCall?.[1]).toBe(1);
    expect((await app.inject({ method: "GET", url: publicUrl })).statusCode).toBe(200);
    vi.setSystemTime(expiresAt);
    scheduleUpdate.mock.lastCall?.[0]();
    expect(timer.textContent).toBe("This reservation offer has expired");
    expect(scheduleUpdate).toHaveBeenCalledTimes(2);
    expect((await app.inject({ method: "POST", url: `${publicUrl}/accept` })).statusCode).toBe(410);
  });

  it("keeps expired email links working and directs stale form submissions to the expired reservation screen", async () => {
    const owner = await setupHotel(app, "expired-screen@example.com", true);
    const created = await intake(app, owner.publicKey, "expired-screen");
    const token = created.json().data.proposalUrl.split("/").at(-1);
    const offer = [...repositories.automation.offers.values()][0]!;
    repositories.automation.offers.set(offer.id, { ...offer, expiresAt: new Date(0) });
    const page = await app.inject({ method: "GET", url: `/proposal/${token}` });
    expect(page.statusCode).toBe(200);
    expect(page.body).toContain('id="expired-title"');
    expect(page.body).toContain('href="https://hotel.example/"');
    expect(page.body).toContain("Nuova prenotazione e disponibilità");
    expect(page.body).not.toContain("<form");
    const staleSubmit = await app.inject({ method: "POST", url: `/proposal/${token}/accept`, payload: { option: 0 } });
    expect(staleSubmit.statusCode).toBe(303);
    expect(staleSubmit.headers.location).toBe(`/proposal/${token}`);
    const detail = (await app.inject({ method: "GET", url: `/v1/inquiries/${created.json().data.inquiryId}`, headers: auth(owner.token) })).json().data.inquiry;
    expect(detail.offers[0].status).toBe("expired");
  });

  it("enforces the ten-offer limit, prices, room ownership, authentication, and reservation ownership", async () => {
    const owner = await setupHotel(app, "offer-owner@example.com", true);
    const other = await setupHotel(app, "offer-other@example.com", true);
    const created = await intake(app, owner.publicKey, "offer-validation");
    const id = created.json().data.inquiryId;
    const baseOfferId = repositories.automation.inquiries.get(id)!.currentOfferId;
    const offer = { roomId: owner.roomId, planName: "Agreed offer", totalCents: 20_000 };
    const send = (offers: unknown[], token = owner.token) => app.inject({ method: "POST", url: `/v1/inquiries/${id}/offers`, headers: { ...auth(token), "idempotency-key": "validation" }, payload: { baseOfferId, offers } });
    expect((await app.inject({ method: "POST", url: `/v1/inquiries/${id}/offers`, payload: { baseOfferId, offers: [offer] } })).statusCode).toBe(401);
    expect((await send([offer], other.token)).statusCode).toBe(404);
    expect((await send([{ ...offer, roomId: other.roomId }])).statusCode).toBe(404);
    for (const offers of [[], Array(11).fill(offer), [{ ...offer, totalCents: -1 }], [{ ...offer, totalCents: 123.45 }]]) {
      expect((await send(offers)).statusCode).toBe(400);
    }
    expect(repositories.automation.offers.size).toBe(1);
    expect(repositories.automation.inquiries.size).toBe(1);
  });

  it("adds offers to a manually recorded phone request without creating another reservation", async () => {
    const owner = await setupHotel(app, "phone-offers@example.com", false);
    const created = await app.inject({ method: "POST", url: "/v1/inquiries", headers: { ...auth(owner.token), "idempotency-key": "phone" }, payload: {
      guest: { name: "Phone guest", email: "guest@example.com", phone: "+393331234567" }, checkIn: "2027-01-10", checkOut: "2027-01-12",
      occupancy: { adults: 2, childAges: [] }, mealPlan: "HB", receivedVia: "phone", note: "Agreed €250 with dinner", sendOffer: false,
    } });
    expect(created.statusCode).toBe(201);
    const { inquiryId, reservationNumber } = created.json().data;
    const sent = await app.inject({ method: "POST", url: `/v1/inquiries/${inquiryId}/offers`, headers: { ...auth(owner.token), "idempotency-key": "phone-offer" }, payload: {
      baseOfferId: null, offers: [{ roomId: owner.roomId, planName: "As agreed by phone", totalCents: 25_000, note: "Dinner included" }],
    } });
    expect(sent.statusCode, sent.body).toBe(201);
    expect(sent.json().data.inquiry).toMatchObject({ id: inquiryId, reservationNumber, note: "Agreed €250 with dinner", offers: [{ mealPlan: "HB", totalCents: 25_000, status: "available" }] });
    expect(repositories.automation.inquiries.size).toBe(1);
    expect(repositories.automation.offers.size).toBe(1);
  });

  it("saves a phone enquiry with both contacts before website setup and does not send an offer by default", async () => {
    const owner = await setupHotel(app, "manual-owner@example.com", true);
    await app.inject({ method: "PUT", url: "/v1/hotel/intake-settings", headers: auth(owner.token), payload: { allowedOrigins: [] } });
    const response = await manualIntake(app, owner.token, "called-reception");
    expect(response.statusCode).toBe(201);
    expect(response.json().data).toMatchObject({ automated: false, attentionReason: "manual_review", deliveriesScheduled: 0, replayed: false });
    const result = response.json().data;
    expect(result.reservationNumber).toMatch(/^[1-9]\d*$/);
    const stored = repositories.automation.inquiries.get(result.inquiryId)!;
    expect(stored).toMatchObject({ guestName: "Phone Guest", guestEmail: "guest@example.com", guestPhone: "+393331234567",
      mealPlan: "BB", note: "Late arrival", source: { type: "manual", receivedVia: "phone" } });
    expect(stored.source.createdByUserId).toEqual(expect.any(String));
    expect(repositories.automation.offers.size).toBe(0);
    expect([...repositories.automation.deliveries.values()]).toEqual([
      expect.objectContaining({ kind: "inquiry_confirmation", recipient: stored.guestEmail }),
    ]);
    const dashboard = await app.inject({ method: "GET", url: "/v1/dashboard", headers: auth(owner.token) });
    expect(dashboard.json().data.inquiries).toEqual([expect.objectContaining({
      id: result.inquiryId, receivedVia: "phone", workflowState: "needs_attention", automaticOfferIssues: [],
    })]);
  });

  it("saves a walk-in without rooms or rates", async () => {
    const registration = await app.inject({ method: "POST", url: "/v1/auth/register", payload: { email: "walk-in@example.com", password: "a-strong-password" } });
    const token = registration.json().data.accessToken as string;
    await app.inject({ method: "POST", url: "/v1/hotel", headers: auth(token), payload: { name: "Walk-in Hotel", city: "Firenze" } });
    const response = await manualIntake(app, token, "walk-in", { receivedVia: "walk_in" });
    expect(response.statusCode).toBe(201);
    expect(response.json().data).toMatchObject({ automated: false, attentionReason: "manual_review", deliveriesScheduled: 0 });
    expect(repositories.automation.inquiries.get(response.json().data.inquiryId)?.source.receivedVia).toBe("walk_in");
  });

  it.each(["website", "email", "whatsapp"])("keeps the %s channel when staff save and reopen a request", async (receivedVia) => {
    const owner = await setupHotel(app, `manual-${receivedVia}@example.com`, false);
    const response = await manualIntake(app, owner.token, `via-${receivedVia}`, { receivedVia });
    expect(response.statusCode, response.body).toBe(201);
    expect(response.json().data).toMatchObject({ deliveriesScheduled: 0, attentionReason: "manual_review" });
    const id = response.json().data.inquiryId as string;
    expect(repositories.automation.inquiries.get(id)?.source).toMatchObject({ type: "manual", receivedVia });
    const detail = await app.inject({ method: "GET", url: `/v1/inquiries/${id}`, headers: auth(owner.token) });
    expect(detail.json().data.inquiry.receivedVia).toBe(receivedVia);
    const dashboard = await app.inject({ method: "GET", url: "/v1/dashboard", headers: auth(owner.token) });
    expect(dashboard.json().data.inquiries).toEqual([expect.objectContaining({ id, receivedVia })]);
  });

  it("prepares and queues an offer only when staff explicitly selects sending", async () => {
    const owner = await setupHotel(app, "manual-send@example.com", true);
    const response = await manualIntake(app, owner.token, "send-offer", {
      guest: { name: "Calling Guest", email: "caller@example.com", phone: "+393331234567", language: "en-GB" },
      occupancy: { adults: 2, childAges: [7] }, sendOffer: true, receivedVia: "other",
    });
    expect(response.statusCode).toBe(201);
    expect(response.json().data).toMatchObject({ automated: true, deliveriesScheduled: 2, attentionReason: null });
    const result = response.json().data;
    const detail = await app.inject({ method: "GET", url: `/v1/inquiries/${result.inquiryId}`, headers: auth(owner.token) });
    expect(detail.json().data.inquiry).toMatchObject({ reservationNumber: result.reservationNumber, receivedVia: "other", occupancy: { adults: 2, childAges: [7] }, offerSummary: { roomName: "Camera Deluxe", totalCents: 23_000 } });
    expect([...repositories.automation.deliveries.values()]).toEqual(expect.arrayContaining([
      expect.objectContaining({ channel: "email", state: "scheduled", recipient: "caller@example.com" }),
      expect.objectContaining({ channel: "whatsapp", state: "scheduled", recipient: "+393331234567" }),
    ]));
    const rawToken = result.proposalUrl.split("/").at(-1);
    const acceptance = await app.inject({ method: "POST", url: `/v1/public/offers/${rawToken}/accept` });
    expect(acceptance.statusCode).toBe(200);
    const accepted = await app.inject({ method: "GET", url: `/v1/inquiries/${result.inquiryId}`, headers: auth(owner.token) });
    expect(accepted.json().data.inquiry.workflowState).toBe("requires_confirmation");
  });

  it("keeps manual offers needing review when the requested board has no matching rates", async () => {
    const owner = await setupHotel(app, "manual-board@example.com", true);
    const response = await manualIntake(app, owner.token, "unavailable-board", {
      guest: { name: "Guest", email: "guest@example.com" }, mealPlan: "HB", sendOffer: true,
    });
    expect(response.statusCode).toBe(201);
    expect(response.json().data).toMatchObject({ mealPlan: "HB", automated: false, attentionReason: "meal_plan_unavailable", deliveriesScheduled: 0 });
    expect(repositories.automation.offers.size).toBe(0);
    expect([...repositories.automation.deliveries.values()]).toEqual([expect.objectContaining({ kind: "inquiry_confirmation" })]);
  });

  it("replays concurrent manual submissions without duplicating requests, offers or deliveries", async () => {
    const owner = await setupHotel(app, "manual-retry@example.com", true);
    const input = { guest: { name: "Guest", email: "guest@example.com" }, sendOffer: true };
    const responses = await Promise.all(Array.from({ length: 5 }, () => manualIntake(app, owner.token, "same-call", input)));
    expect(responses.filter((response) => response.statusCode === 201)).toHaveLength(1);
    expect(responses.filter((response) => response.statusCode === 200)).toHaveLength(4);
    expect(new Set(responses.map((response) => response.json().data.reservationNumber)).size).toBe(1);
    expect(repositories.automation.inquiries.size).toBe(1);
    expect(repositories.automation.offers.size).toBe(1);
    expect(repositories.automation.deliveries.size).toBe(3);
    await intake(app, owner.publicKey, "same-call");
    expect(repositories.automation.inquiries.size).toBe(2);
  });

  it("requires authentication and hotel membership and scopes manual submissions to the staff member’s hotel", async () => {
    const owner = await setupHotel(app, "manual-tenant@example.com", true);
    const other = await setupHotel(app, "manual-other@example.com", true);
    expect((await app.inject({ method: "POST", url: "/v1/inquiries", headers: { "idempotency-key": "unauthorized" }, payload: manualPayload() })).statusCode).toBe(401);
    const registration = await app.inject({ method: "POST", url: "/v1/auth/register", payload: { email: "no-hotel@example.com", password: "a-strong-password" } });
    expect((await manualIntake(app, registration.json().data.accessToken, "no-hotel")).statusCode).toBe(404);
    const created = await manualIntake(app, owner.token, "same-key");
    expect((await app.inject({ method: "GET", url: `/v1/inquiries/${created.json().data.inquiryId}`, headers: auth(other.token) })).statusCode).toBe(404);
    expect((await manualIntake(app, other.token, "same-key")).statusCode).toBe(201);
    expect(repositories.automation.inquiries.size).toBe(2);
  });

  it.each([
    { email: "guest@example.com", phone: null, channel: "email", recipient: "guest@example.com" },
    { email: "", phone: "0039 333 1234567", channel: "whatsapp", recipient: "+393331234567" },
    { email: "", phone: "3331234567", channel: "whatsapp", recipient: "+393331234567" },
    { email: "guest@example.com", phone: "1234567", channel: "email", recipient: "guest@example.com" },
  ])("sends a manual offer using the available $channel contact", async ({ email, phone, channel, recipient }) => {
    const owner = await setupHotel(app, "manual-one-contact@example.com", true);
    const response = await manualIntake(app, owner.token, "one-contact", { guest: { email, phone }, sendOffer: true });
    expect(response.statusCode, response.body).toBe(201);
    expect(response.json().data).toMatchObject({ automated: true, deliveriesScheduled: 1 });
    expect([...repositories.automation.deliveries.values()].filter(({ kind }) => kind === "offer")).toMatchObject([
      { channel, recipient },
    ]);
  });

  it("validates manual request dates, board, occupancy, contacts and trusted metadata before saving", async () => {
    const owner = await setupHotel(app, "manual-validation@example.com", true);
    const invalidInputs = [
      { guest: { name: " " } }, { guest: { name: "Guest", email: "invalid" } },
      { guest: { name: "Guest", phone: "123" } }, { guest: { name: "Guest", createdByUserId: "forged" } },
      { sendOffer: true, guest: { name: "Guest", email: null, phone: null } }, { sendOffer: true, guest: { name: "Guest", email: null, phone: "12345" } },
      { checkIn: "2026-02-30" }, { checkOut: "2026-06-10" },
      { checkOut: "2026-06-09" }, { mealPlan: undefined }, { mealPlan: "bb" }, { mealPlan: "RO" },
      { occupancy: { adults: 0 } }, { occupancy: { adults: 1.5 } },
      { occupancy: { adults: 51 } }, { occupancy: { adults: 2, childAges: [18] } },
      { occupancy: { adults: 2, childAges: Array(21).fill(4) } },
      { receivedVia: "unsupported" }, { sendOffer: "true" }, { hotelId: "11111111-1111-4111-8111-111111111111" },
      { source: { type: "website" } }, { note: "x".repeat(2_001) },
    ];
    for (const [index, input] of invalidInputs.entries()) {
      const response = await manualIntake(app, owner.token, `invalid-${index}`, input);
      expect(response.statusCode, JSON.stringify(input)).toBe(400);
    }
    for (const key of [undefined, " ", "x".repeat(154)]) {
      const response = await app.inject({ method: "POST", url: "/v1/inquiries", headers: { ...auth(owner.token), ...(key === undefined ? {} : { "idempotency-key": key }) }, payload: manualPayload() });
      expect(response.statusCode).toBe(400);
    }
    expect(repositories.automation.inquiries.size).toBe(0);
    expect(repositories.automation.offers.size).toBe(0);
    expect(repositories.automation.deliveries.size).toBe(0);
  });

  it("opens historical reservations with full summaries and isolates them by hotel", async () => {
    const owner = await setupHotel(app, "detail-owner@example.com", true);
    const other = await setupHotel(app, "detail-other@example.com", true);
    const response = await intake(app, owner.publicKey, "historical-detail");
    const id = response.json().data.inquiryId as string;
    const original = repositories.automation.inquiries.get(id)!;
    repositories.automation.inquiries.set(id, { ...original, createdAt: new Date("2020-01-01T12:00:00Z"), note: "Quiet room, please" });
    expect((await app.inject({ method: "GET", url: `/v1/inquiries/${id}` })).statusCode).toBe(401);
    const detail = await app.inject({ method: "GET", url: `/v1/inquiries/${id}`, headers: auth(owner.token) });
    expect(detail.statusCode).toBe(200);
    expect(detail.headers["cache-control"]).toBe("private, no-store");
    expect(detail.json().data.inquiry).toMatchObject({ id, reservationNumber: original.reservationNumber,
      guestName: original.guestName, guestEmail: original.guestEmail, guestPhone: original.guestPhone,
      note: "Quiet room, please", receivedVia: "website", occupancy: original.occupancy, createdAt: "2020-01-01T12:00:00.000Z",
      offerSummary: { roomName: "Camera Deluxe", totalCents: 20_000 }, workflowState: "new",
    });
    const summaries = await app.inject({ method: "POST", url: "/v1/inquiries/summaries", headers: auth(owner.token), payload: { inquiryIds: [id, id] } });
    const { proposalLinks, offerReactivation, proposals, ...summary } = detail.json().data.inquiry;
    expect(proposalLinks?.previewUrl).toBe(`${proposalLinks?.guestUrl}/preview`);
    expect(offerReactivation).toBeNull();
    expect(proposals).toMatchObject([{ links: proposalLinks }]);
    expect(summaries.json().data.inquiries).toEqual([summary]);
    expect((await app.inject({ method: "GET", url: `/v1/inquiries/${id}`, headers: auth(other.token) })).statusCode).toBe(404);
    expect((await app.inject({ method: "POST", url: "/v1/inquiries/summaries", headers: auth(other.token), payload: { inquiryIds: [id] } })).json().data.inquiries).toEqual([]);
    expect((await app.inject({ method: "POST", url: "/v1/inquiries/summaries", headers: auth(owner.token), payload: { inquiryIds: Array(101).fill(id) } })).statusCode).toBe(400);
  });

  it("serves an embeddable form script and silently discards honeypot submissions", async () => {
    const script = await app.inject({ method: "GET", url: "/embed.js" });
    expect(script.statusCode).toBe(200);
    expect(script.headers["content-type"]).toContain("application/javascript");
    expect(script.headers["x-content-type-options"]).toBe("nosniff");
    expect(script.body).toContain("data-public-key");
    expect(script.body).toContain("Idempotency-Key");
    expect(script.body).toContain('script.dataset.mode === "adapter"');
    expect(script.body).toContain('formSelector = script.dataset.form || "[data-hotel-inquiry-form]"');
    expect(script.body).toContain('data-hotel-field="');
    expect(script.body).toContain('"existing_form"');
    expect(script.body).toContain('"embed"');
    expect(script.body).toContain("host.attachShadow");
    expect(() => new Function(script.body)).not.toThrow();

    const owner = await setupHotel(app, "honeypot@example.com", true);
    const trapped = await app.inject({
      method: "POST",
      url: `/v1/public/hotels/${owner.publicKey}/inquiries`,
      headers: { origin, "idempotency-key": "bot-submission" },
      payload: {
        guest: { name: "Bot", email: "bot@example.com", phone: null, language: "it" },
        checkIn: "2026-06-10",
        checkOut: "2026-06-12",
        occupancy: { adults: 2, childAges: [] },
        mealPlan: "BB",
        note: "",
        website: "https://spam.example",
        source: { type: "embed" },
      },
    });
    expect(trapped.statusCode).toBe(202);
    expect(repositories.automation.inquiries).toHaveLength(0);
  });

  it("keeps widget mode as the default and exposes selector mapping for an existing form", async () => {
    const script = await app.inject({ method: "GET", url: "/embed.js" });

    expect(script.statusCode).toBe(200);
    expect(script.body).toContain('data-mode="adapter"');
    expect(script.body).toContain("script.dataset.checkIn");
    expect(script.body).toContain("script.dataset.checkOut");
    expect(script.body).toContain("script.dataset.childAges");
    expect(script.body).toContain('[data-hotel-inquiry-status]');
    expect(script.body).toContain('form.dataset.hotelInquiryBound === "true"');
    expect(script.body).toContain('script.dataset.submitBehavior === "replace"');
    expect(script.body).toContain('keepalive: sourceType === "existing_form"');
    expect(script.body).toContain("{ capture: true }");

    const adapterBranch = script.body.indexOf('script.dataset.mode === "adapter"');
    const widgetCreation = script.body.indexOf('document.createElement("div")');
    expect(adapterBranch).toBeGreaterThan(0);
    expect(widgetCreation).toBeGreaterThan(adapterBranch);
  });

  it.each([
    ["", "", "it", null],
    ["en-GB", "", "en-GB", null],
    ["en-GB", "it-IT", "it-IT", null],
    ["", "it", "it", [["0"], ["4"], ["4"], ["17"]]],
    ["en", "", "en", [["0", "4", "17"]]],
    ["en", "", "en", []],
    ["en", "", "en", [[""]]],
  ] satisfies Array<[string, string, string, string[][] | null]>)("captures an existing form with guest language %s / %s → %s and child dropdowns %j", async (scriptLanguage, fieldLanguage, expectedLanguage, ageSelections) => {
    const response = await app.inject({ method: "GET", url: "/embed.js" });
    const fields: Record<string, { value: string; type?: string }> = {
      "#arrival": { value: "2026-08-10" },
      "#departure": { value: "2026-08-13" },
      "#guest": { value: "Giulia Bianchi" },
      "#mail": { value: "giulia@example.com" },
      "#phone": { value: "+393331112222" },
      "#language": { value: fieldLanguage },
      "#adults": { value: "2" },
      "#ages": { value: "4, 9" },
      "#board": { value: "HB" },
      "#message": { value: "Late arrival" },
    };
    const ageSelects = ageSelections?.map((values) => ({ tagName: "SELECT", selectedOptions: values.map((value) => ({ value })) })) ?? [];
    if (ageSelections) delete fields["#ages"];
    const submitButton = { disabled: false };
    const status = { dataset: {} as Record<string, string>, textContent: "" };
    let submitHandler: ((event: { preventDefault(): void; stopImmediatePropagation(): void }) => Promise<void>) | undefined;
    let listenerOptions: unknown;
    const dispatched: string[] = [];
    const form = {
      dataset: {} as Record<string, string>,
      querySelector(selector: string) {
        if (selector === "[data-hotel-inquiry-status]") return status;
        return fields[selector] ?? null;
      },
      querySelectorAll: (selector: string) => selector === "#ages" ? ageSelects : [submitButton],
      addEventListener(_name: string, handler: typeof submitHandler, options: unknown) {
        submitHandler = handler;
        listenerOptions = options;
      },
      dispatchEvent(event: { type: string }) { dispatched.push(event.type); },
    };
    const script = {
      src: "https://api.example.com/embed.js",
      dataset: {
        publicKey: "11111111-1111-4111-8111-111111111111",
        mode: "adapter",
        form: "#booking-form",
        checkIn: "#arrival",
        checkOut: "#departure",
        name: "#guest",
        email: "#mail",
        phone: "#phone",
        language: scriptLanguage,
        guestLanguage: "#language",
        adults: "#adults",
        childAges: "#ages",
        mealPlan: "#board",
        note: "#message",
      },
    };
    const documentStub = {
      currentScript: script,
      documentElement: { lang: "en-GB" },
      querySelector: (selector: string) => selector === "#booking-form" ? form : null,
    };
    const requests: Array<{ url: string; init: { body: string; headers: Record<string, string> } }> = [];
    const fetchStub = async (url: string, init: { body: string; headers: Record<string, string> }) => {
      requests.push({ url, init });
      return { ok: true };
    };
    class CustomEventStub {
      constructor(public readonly type: string) {}
    }

    const run = new Function("document", "fetch", "crypto", "location", "CustomEvent", response.body);
    run(documentStub, fetchStub, { randomUUID: () => "request-id" }, { origin: origin, pathname: "/booking" }, CustomEventStub);

    expect(form.dataset.hotelInquiryBound).toBe("true");
    expect(listenerOptions).toEqual({ capture: true });
    expect(submitHandler).toBeTypeOf("function");
    let prevented = false;
    let propagationStopped = false;
    await submitHandler?.({
      preventDefault: () => { prevented = true; },
      stopImmediatePropagation: () => { propagationStopped = true; },
    });

    expect(prevented).toBe(false);
    expect(propagationStopped).toBe(false);
    if (ageSelections?.flat().includes("")) {
      expect(requests).toHaveLength(0);
      expect(status.dataset.state).toBe("error");
      expect(dispatched).toEqual(["hotel-inquiry:sending", "hotel-inquiry:error"]);
      return;
    }
    expect(requests).toHaveLength(1);
    expect(requests[0]?.url).toBe("https://api.example.com/v1/public/hotels/11111111-1111-4111-8111-111111111111/inquiries");
    expect(requests[0]?.init.headers["Idempotency-Key"]).toBe("request-id");
    expect(JSON.parse(requests[0]?.init.body ?? "{}")).toMatchObject({
      guest: { name: "Giulia Bianchi", email: "giulia@example.com", phone: "+393331112222", language: expectedLanguage },
      checkIn: "2026-08-10",
      checkOut: "2026-08-13",
      occupancy: { adults: 2, childAges: ageSelections ? ageSelections.flat().map(Number) : [4, 9] },
      mealPlan: "HB",
      note: "Late arrival",
      source: { type: "existing_form", page: "https://hotel.example/booking", widgetVersion: "v1" },
    });
    expect(submitButton.disabled).toBe(false);
    expect(status).toMatchObject({ dataset: { state: "success" }, textContent: "Request sent. The hotel will review your message before sending an offer." });
    expect(dispatched).toEqual(["hotel-inquiry:sending", "hotel-inquiry:success"]);
  });

  it.each(["BB", "HB", "FB"] as const)("prices and preserves a %s request through acceptance", async (mealPlan) => {
    const owner = await setupHotel(app, `${mealPlan}@example.com`, false);
    for (const [board, price] of [["BB", 10_000], ["HB", 16_000], ["FB", 20_000]] as const) {
      const created = await app.inject({
        method: "POST", url: `/v1/rooms/${owner.roomId}/rates`, headers: auth(owner.token),
        payload: { planCode: "standard", planName: "Standard", mealPlan: board,
          start: "2026-01-01", endInclusive: "2026-12-31", nightlyBaseCents: price,
          extraChildCents: 1_500, boardAdultCents: 1_000, boardChildCents: 500 },
      });
      expect(created.statusCode).toBe(201);
    }
    const response = await app.inject({
      method: "POST", url: `/v1/public/hotels/${owner.publicKey}/inquiries`,
      headers: { origin, "idempotency-key": `board-${mealPlan}` },
      payload: { guest: { name: "Board Guest", email: "guest@example.com" }, mealPlan,
        checkIn: "2026-06-10", checkOut: "2026-06-12", occupancy: { adults: 2, childAges: [8] } },
    });
    expect(response.statusCode).toBe(202);
    expect(response.json().data).toMatchObject({ mealPlan, automated: true });
    const token = (response.json().data.proposalUrl as string).split("/").at(-1)!;
    const offer = [...repositories.automation.offers.values()][0]!;
    const expected = ({ BB: 28_000, HB: 40_000, FB: 48_000 })[mealPlan];
    expect(offer.snapshot).toMatchObject({ schemaVersion: 2, guestSnapshot: { mealPlan }, options: [{ mealPlan, totalCents: expected }] });
    expect(offer.snapshot.options).toHaveLength(1);
    const page = await app.inject({ method: "GET", url: `/proposal/${token}` });
    const boardName = ({ BB: "Camera e colazione", HB: "Mezza pensione", FB: "All Inclusive" })[mealPlan];
    const boardFact = `<dt>Trattamento</dt><dd>${boardName}</dd>`;
    expect(page.body).toContain(boardFact);
    expect(page.body.indexOf(boardFact)).toBeLessThan(page.body.indexOf('class="room-name"'));

    // Repricing the catalog cannot change the board or price already quoted.
    for (const period of repositories.inventory.rates.values()) period.nightlyBaseCents = 99_999;
    const accepted = await app.inject({ method: "POST", url: `/v1/public/offers/${token}/accept`, payload: { option: 0 } });
    expect(accepted.statusCode).toBe(200);
    expect(accepted.json().data.offer.snapshot.options).toMatchObject([{ mealPlan, totalCents: expected }]);
    const dashboard = await app.inject({ method: "GET", url: "/v1/dashboard", headers: auth(owner.token) });
    expect(dashboard.json().data.inquiries[0]).toMatchObject({ mealPlan, workflowState: "requires_confirmation", offerSummary: { mealPlan, totalCents: expected } });
    const acceptedPage = await app.inject({ method: "GET", url: `/proposal/${token}` });
    expect(acceptedPage.body).toContain(`<dt>Trattamento</dt><dd>${boardName}</dd>`);
  });

  it("keeps an unavailable requested board visible without substituting another board", async () => {
    const owner = await setupHotel(app, "hb-missing@example.com", true);
    const response = await intake(app, owner.publicKey, "missing-hb", origin, "HB");
    expect(response.json().data).toMatchObject({ mealPlan: "HB", automated: false, attentionReason: "meal_plan_unavailable" });
    expect(repositories.automation.offers.size).toBe(0);
    const dashboard = await app.inject({ method: "GET", url: "/v1/dashboard", headers: auth(owner.token) });
    expect(dashboard.json().data.inquiries[0]).toMatchObject({ mealPlan: "HB", offerSummary: null, workflowState: "needs_attention" });
  });

  it.each([undefined, "breakfast", "room_only", "bb", "HB ", "AI", ""])("rejects missing or unsupported website board %s", async (mealPlan) => {
    const owner = await setupHotel(app, "invalid-board@example.com", true);
    const response = await app.inject({ method: "POST", url: `/v1/public/hotels/${owner.publicKey}/inquiries`,
      headers: { origin, "idempotency-key": "invalid-board" }, payload: {
        guest: { name: "Guest", email: "guest@example.com" }, mealPlan,
        checkIn: "2026-06-10", checkOut: "2026-06-12", occupancy: { adults: 2 },
      } });
    expect(response.statusCode).toBe(400);
    expect(repositories.automation.inquiries.size).toBe(0);
  });

  it("rejects acceptance of an option with an invalid board", async () => {
    const owner = await setupHotel(app, "mismatch@example.com", true);
    const response = await intake(app, owner.publicKey, "mismatch");
    const token = (response.json().data.proposalUrl as string).split("/").at(-1)!;
    const offer = [...repositories.automation.offers.values()][0]!;
    const options = offer.snapshot.options as Array<Record<string, unknown>>;
    options[0]!.mealPlan = "AI";
    const accepted = await app.inject({ method: "POST", url: `/v1/public/offers/${token}/accept`, payload: { option: 0 } });
    expect(accepted.statusCode).toBe(422);
    expect(offer.acceptedAt).toBeNull();
  });

  it.each([
    { state: "scheduled" as const, attemptCount: 0, lastErrorCode: null },
    { state: "processing" as const, attemptCount: 0, lastErrorCode: null },
    { state: "scheduled" as const, attemptCount: 0, lastErrorCode: "EMAIL_CONNECTION_NOT_READY" },
    { state: "scheduled" as const, attemptCount: 2, lastErrorCode: "SMTP_UNAVAILABLE" },
  ])("preserves sending metadata in new reservation summaries: $state / $lastErrorCode", async (sending) => {
    const owner = await setupHotel(app, "sending-details@example.com", true);
    const created = await app.inject({ method: "POST", url: `/v1/public/hotels/${owner.publicKey}/inquiries`,
      headers: { origin, "idempotency-key": "sending-details" }, payload: {
        guest: { name: "Sending Guest", email: "sending@example.com", phone: "+393331234567" },
        checkIn: "2026-06-10", checkOut: "2026-06-12", occupancy: { adults: 2, childAges: [] }, mealPlan: "BB", note: "",
      } });
    const inquiryId = created.json().data.inquiryId as string;
    for (const delivery of repositories.automation.deliveries.values()) {
      repositories.automation.deliveries.set(delivery.id, { ...delivery, ...sending });
    }
    const expected = { workflowState: "new", channelDetails: { email: sending, whatsapp: sending } };
    const dashboard = await app.inject({ method: "GET", url: "/v1/dashboard", headers: auth(owner.token) });
    expect(dashboard.json().data.inquiries[0]).toMatchObject(expected);
    const detail = await app.inject({ method: "GET", url: `/v1/inquiries/${inquiryId}`, headers: auth(owner.token) });
    expect(detail.json().data.inquiry).toMatchObject(expected);
  });

  it.each([
    { state: "scheduled" as const, attemptCount: 0, lastErrorCode: null },
    { state: "processing" as const, attemptCount: 0, lastErrorCode: null },
    { state: "scheduled" as const, attemptCount: 0, lastErrorCode: "EMAIL_CONNECTION_NOT_READY" },
    { state: "scheduled" as const, attemptCount: 2, lastErrorCode: "SMTP_UNAVAILABLE" },
  ])("moves unprocessed $state / $lastErrorCode requests to errors at exactly 15 minutes", async (sending) => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-11-09T10:00:00Z"));
    const owner = await setupHotel(app, "sending-timeout@example.com", true);
    const created = await app.inject({ method: "POST", url: `/v1/public/hotels/${owner.publicKey}/inquiries`,
      headers: { origin, "idempotency-key": "sending-timeout" }, payload: {
        guest: { name: "Sending Guest", email: "sending@example.com", phone: "+393331234567" },
        checkIn: "2026-11-10", checkOut: "2026-11-12", occupancy: { adults: 2, childAges: [] }, mealPlan: "BB", note: "",
      } });
    expect(created.json().data.automated).toBe(true);
    const inquiryId = created.json().data.inquiryId as string;
    const inquiry = repositories.automation.inquiries.get(inquiryId)!;
    const offer = [...repositories.automation.offers.values()][0]!;
    const deadline = offer.createdAt.getTime() + AUTOMATIC_SENDING_TIMEOUT_MS;
    // A new offer gets its own window even on an older reservation.
    repositories.automation.inquiries.set(inquiryId, { ...inquiry, createdAt: new Date(Date.now() - 2 * 60 * 60_000) });
    for (const delivery of repositories.automation.deliveries.values()) {
      repositories.automation.deliveries.set(delivery.id, { ...delivery, ...sending, updatedAt: new Date(deadline - 1) });
    }
    const dashboard = async (status: string) => (await app.inject({ method: "GET", url: `/v1/dashboard?status=${status}`, headers: auth(owner.token) })).json().data;
    vi.setSystemTime(deadline - 1);
    const pending = await dashboard("new");
    expect(pending.counts).toMatchObject({ new: 1, needsAttention: 0 });
    expect(pending.inquiries[0]).toMatchObject({ workflowState: "new", attentionReason: null, processingDeadlineAt: new Date(deadline).toISOString() });
    expect(pending.nextProcessingDeadlineAt).toBe(new Date(deadline).toISOString());
    vi.setSystemTime(deadline);
    const errors = await dashboard("attention");
    expect(errors.counts).toMatchObject({ new: 0, needsAttention: 1 });
    expect(errors.pagination.total).toBe(1);
    expect(errors.inquiries[0]).toMatchObject({ id: inquiryId, workflowState: "needs_attention", attentionReason: AUTOMATIC_SENDING_TIMEOUT_REASON, channelStates: { email: sending.state } });
    expect(errors.nextProcessingDeadlineAt).toBeNull();
    expect((await dashboard("new")).inquiries).toEqual([]);
    const detail = await app.inject({ method: "GET", url: `/v1/inquiries/${inquiryId}`, headers: auth(owner.token) });
    expect(detail.json().data.inquiry).toMatchObject({ workflowState: "needs_attention", attentionReason: AUTOMATIC_SENDING_TIMEOUT_REASON });
    // A late successful send clears the derived timeout; a second channel may still be pending.
    const email = [...repositories.automation.deliveries.values()].find(({ kind, channel }) => kind === "offer" && channel === "email")!;
    repositories.automation.deliveries.set(email.id, { ...email, state: "provider_accepted", processedAt: new Date() });
    expect((await dashboard("waiting")).inquiries[0]).toMatchObject({ workflowState: "offer_sent", attentionReason: null, processingDeadlineAt: null });
  });

  it("creates one immutable offer and fake deliveries without persisting the raw token", async () => {
    const owner = await setupHotel(app, "owner@example.com", true);
    const staffNote = "Ask maintenance about the lock.";
    const preferenceNote = "Prioritize the garden wing.";
    const room = await app.inject({
      method: "PATCH", url: `/v1/rooms/${owner.roomId}`, headers: auth(owner.token),
      payload: { internalDescriptionNote: staffNote, bookingPreferenceNote: preferenceNote },
    });
    expect(room.json().data.room).toMatchObject({ internalDescriptionNote: staffNote, bookingPreferenceNote: preferenceNote });
    const first = await intake(app, owner.publicKey, "same-request");
    expect(first.statusCode).toBe(202);
    expect(first.headers["access-control-allow-origin"]).toBe(origin);
    expect(first.json().data).toMatchObject({ automated: true, deliveriesScheduled: 2, replayed: false });
    const reservationNumber = first.json().data.reservationNumber;
    expect(reservationNumber).toBe("1");
    expect(repositories.automation.inquiries.get(first.json().data.inquiryId)?.reservationNumber).toBe(reservationNumber);

    const proposalUrl = first.json().data.proposalUrl as string;
    const rawToken = proposalUrl.split("/").at(-1) as string;
    expect(rawToken).toBeTruthy();
    expect(repositories.automation.inquiries).toHaveLength(1);
    expect(repositories.automation.offers).toHaveLength(1);
    expect(repositories.automation.deliveries).toHaveLength(3);
    expect(JSON.stringify([...repositories.automation.offers.values()])).not.toContain(rawToken);
    expect(JSON.stringify([...repositories.automation.deliveries.values()])).not.toContain(rawToken);
    expect(JSON.stringify([...repositories.automation.offers.values()])).not.toContain(staffNote);
    expect(JSON.stringify([...repositories.automation.deliveries.values()])).not.toContain(staffNote);
    expect(JSON.stringify([...repositories.automation.offers.values()])).not.toContain(preferenceNote);
    expect(JSON.stringify([...repositories.automation.deliveries.values()])).not.toContain(preferenceNote);
    expect([...repositories.automation.offers.values()][0]?.publicTokenHash).toBe(
      createHash("sha256").update(rawToken).digest("hex"),
    );

    const initialDashboard = await app.inject({
      method: "GET",
      url: "/v1/dashboard",
      headers: auth(owner.token),
    });
    expect(initialDashboard.statusCode).toBe(200);
    expect(initialDashboard.json().data.inquiries[0]).toMatchObject({
      id: first.json().data.inquiryId,
      reservationNumber,
      guestName: "Mario Rossi",
      checkIn: "2026-06-10",
      checkOut: "2026-06-12",
      occupancy: { adults: 2, childAges: [] },
        mealPlan: "BB",
      offerSummary: { roomName: "Camera Deluxe", totalCents: 20_000, currency: "EUR" },
      channelStates: { email: "scheduled", whatsapp: "scheduled" },
      workflowState: "new",
      attentionReason: null,
    });
    expect(initialDashboard.json().data.inquiries[0].createdAt).toMatch(/^\d{4}-\d{2}-\d{2}T/);

    for (const delivery of repositories.automation.deliveries.values()) {
      repositories.automation.deliveries.set(delivery.id, {
        ...delivery,
        state: delivery.channel === "email" ? "delivered" : "failed",
        updatedAt: new Date(),
      });
    }
    const deliveredDashboard = await app.inject({
      method: "GET",
      url: "/v1/dashboard",
      headers: auth(owner.token),
    });
    expect(deliveredDashboard.json().data.inquiries[0]).toMatchObject({
      reservationNumber,
      channelStates: { email: "delivered", whatsapp: "failed" },
      workflowState: "offer_sent",
    });

    const replay = await intake(app, owner.publicKey, "same-request");
    expect(replay.statusCode).toBe(200);
    expect(replay.json().data).toMatchObject({
      inquiryId: first.json().data.inquiryId,
      reservationNumber,
      replayed: true,
      deliveriesScheduled: 2,
    });
    expect(replay.json().data.proposalUrl).toBeUndefined();
    expect(repositories.automation.inquiries).toHaveLength(1);

    const read = await app.inject({ method: "GET", url: `/v1/public/offers/${rawToken}` });
    expect(read.statusCode).toBe(200);
    expect(read.body).not.toContain(staffNote);
    expect(read.json().data.offer).toMatchObject({ state: "active", acceptedAt: null });

    const page = await app.inject({ method: "GET", url: `/proposal/${rawToken}` });
    expect(page.statusCode).toBe(200);
    expect(page.body).not.toContain(staffNote);
    expect(page.headers["content-type"]).toContain("text/html");
    expect(page.headers["cache-control"]).toBe("private, no-store");
    expect(page.headers["x-robots-tag"]).toContain("noindex");
    expect(page.body).toContain(`<form method="post" action="/proposal/${rawToken}/accept"`);
    expect((page.body.match(/<form\b/g) ?? [])).toHaveLength(1);

    const invalidOption = await app.inject({
      method: "POST",
      url: `/v1/public/offers/${rawToken}/accept`,
      payload: { option: 99 },
    });
    expect(invalidOption.statusCode).toBe(422);
    expect(invalidOption.json().error.code).toBe("INVALID_OFFER_OPTION");

    const accepted = await app.inject({
      method: "POST",
      url: `/proposal/${rawToken}/accept`,
      headers: { "content-type": "application/x-www-form-urlencoded" },
      payload: "option=0",
    });
    expect(accepted.statusCode).toBe(303);
    expect(accepted.headers.location).toBe(`/proposal/${rawToken}`);
    const acceptedOffer = await app.inject({ method: "GET", url: `/v1/public/offers/${rawToken}` });
    const acceptedAt = acceptedOffer.json().data.offer.acceptedAt;
    expect(acceptedOffer.json().data.offer).toMatchObject({
      state: "accepted",
      selectedOptionIndex: 0,
    });
    const repeated = await app.inject({ method: "POST", url: `/v1/public/offers/${rawToken}/accept` });
    expect(repeated.statusCode).toBe(200);
    expect(repeated.json().data.offer).toMatchObject({ state: "accepted", acceptedAt, selectedOptionIndex: 0 });

    const acceptedDashboard = await app.inject({
      method: "GET",
      url: "/v1/dashboard",
      headers: auth(owner.token),
    });
    expect(acceptedDashboard.json().data).toMatchObject({
      counts: { requiresConfirmation: 1 },
      inquiries: [{ workflowState: "requires_confirmation" }],
    });

    const markedSent = await app.inject({
      method: "POST",
      url: `/v1/inquiries/${first.json().data.inquiryId}/payment-link-sent`,
      headers: auth(owner.token),
    });
    expect(markedSent.statusCode).toBe(200);
    expect(markedSent.json().data).toMatchObject({ inquiryId: first.json().data.inquiryId, reservationNumber });
    expect(markedSent.json().data.paymentLinkSentAt).toMatch(/^\d{4}-\d{2}-\d{2}T/);

    const completedDashboard = await app.inject({
      method: "GET",
      url: "/v1/dashboard",
      headers: auth(owner.token),
    });
    expect(completedDashboard.json().data).toMatchObject({
      counts: { requiresConfirmation: 0 },
      inquiries: [{ workflowState: "payment_link_sent", reservationNumber }],
    });

    const acceptedPage = await app.inject({ method: "GET", url: `/proposal/${rawToken}` });
    expect(acceptedPage.statusCode).toBe(200);
    expect(acceptedPage.body).not.toContain("<form");
    expect(acceptedPage.body).toContain('class="stay-summary"');
    expect(acceptedPage.body).toContain('<h1 id="confirmation-title">Gentile Mario Rossi,</h1>');
    expect(acceptedPage.body).toContain("Firenze, IT");
    expect(acceptedPage.body).toContain("Prenotazione in attesa di conferma");
    expect(acceptedPage.body).toContain("Le invieremo un’e-mail quando la prenotazione sarà confermata.");
    expect(acceptedPage.body).not.toContain("payment link");

    const noGetAccept = await app.inject({ method: "GET", url: `/v1/public/offers/${rawToken}/accept` });
    expect(noGetAccept.statusCode).toBe(404);
  });

  it("enforces the origin allowlist and stores a gap for manual attention without prices", async () => {
    const owner = await setupHotel(app, "owner@example.com", false);
    const denied = await intake(app, owner.publicKey, "denied", "https://evil.example");
    expect(denied.statusCode).toBe(403);
    expect(denied.json().error.code).toBe("ORIGIN_NOT_ALLOWED");

    const gap = await intake(app, owner.publicKey, "gap");
    expect(gap.statusCode).toBe(202);
    expect(gap.json().data).toMatchObject({ automated: false, attentionReason: "meal_plan_unavailable" });
    expect(gap.json().data.reservationNumber).toBe("1");
    expect(repositories.automation.offers).toHaveLength(0);
    expect([...repositories.automation.deliveries.values()]).toEqual([expect.objectContaining({ kind: "inquiry_confirmation" })]);
    expect(JSON.stringify([...repositories.automation.inquiries.values()])).not.toContain("totalCents");

    const dashboard = await app.inject({ method: "GET", url: "/v1/dashboard", headers: auth(owner.token) });
    expect(dashboard.json().data.inquiries[0]).toMatchObject({
      reservationNumber: gap.json().data.reservationNumber,
      occupancy: { adults: 2, childAges: [] },
        mealPlan: "BB",
      offerSummary: null,
      channelStates: { email: null, whatsapp: null },
      workflowState: "needs_attention",
      attentionReason: "meal_plan_unavailable",
    });
  });

  it("assigns different reservation numbers to simultaneous requests and across hotels", async () => {
    const owner = await setupHotel(app, "owner@example.com", true);
    const other = await setupHotel(app, "other@example.com", false);
    const responses = await Promise.all([
      ...Array.from({ length: 12 }, (_, index) => intake(app, owner.publicKey, `request-${index}`)),
      intake(app, other.publicKey, "request-0"),
    ]);
    const numbers = responses.map((response) => {
      expect(response.statusCode).toBe(202);
      expect(response.json().data.reservationNumber).toMatch(/^[1-9]\d*$/);
      return response.json().data.reservationNumber as string;
    });
    expect(new Set(numbers).size).toBe(responses.length);
    expect(numbers.map(Number).sort((left, right) => left - right)).toEqual(Array.from({ length: 13 }, (_, index) => index + 1));

    const replay = await intake(app, owner.publicKey, "request-0");
    expect(replay.json().data).toMatchObject({ replayed: true, reservationNumber: numbers[0] });
    const dashboard = await app.inject({ method: "GET", url: "/v1/dashboard", headers: auth(owner.token) });
    expect(dashboard.json().data.inquiries.map((inquiry: { reservationNumber: string }) => inquiry.reservationNumber).sort())
      .toEqual(numbers.slice(0, 12).sort());
  });

  it("blocks expired and revoked offers and isolates tenant dashboards", async () => {
    const owner = await setupHotel(app, "owner@example.com", true);
    const other = await setupHotel(app, "other@example.com", true);
    const response = await intake(app, owner.publicKey, "owner-intake");
    const rawToken = (response.json().data.proposalUrl as string).split("/").at(-1) as string;
    const [offer] = repositories.automation.offers.values();
    if (!offer) throw new Error("expected offer");
    repositories.automation.offers.set(offer.id, { ...offer, expiresAt: new Date(0) });
    const expired = await app.inject({ method: "POST", url: `/v1/public/offers/${rawToken}/accept` });
    expect(expired.statusCode).toBe(410);
    expect(expired.json().error.code).toBe("OFFER_EXPIRED");

    repositories.automation.offers.set(offer.id, { ...offer, state: "revoked", revokedAt: new Date() });
    const revoked = await app.inject({ method: "GET", url: `/v1/public/offers/${rawToken}` });
    expect(revoked.statusCode).toBe(410);
    expect(revoked.json().error.code).toBe("OFFER_REVOKED");

    const ownerDashboard = await app.inject({ method: "GET", url: "/v1/dashboard", headers: auth(owner.token) });
    expect(ownerDashboard.json().data.counts.total).toBe(1);
    const otherDashboard = await app.inject({ method: "GET", url: "/v1/dashboard", headers: auth(other.token) });
    expect(otherDashboard.json().data.counts.total).toBe(0);
  });
});

async function setupHotel(app: FastifyInstance, email: string, withRate: boolean) {
  const registration = await app.inject({
    method: "POST",
    url: "/v1/auth/register",
    payload: { email, password: "a-strong-password", displayName: "Owner" },
  });
  const token = registration.json().data.accessToken as string;
  const userId = registration.json().data.user.id as string;
  const created = await app.inject({
    method: "POST",
    url: "/v1/hotel",
    headers: auth(token),
    payload: { name: `Hotel ${email}`, city: "Firenze" },
  });
  const hotel = created.json().data.hotel;
  const rules = await app.inject({ method: "PATCH", url: "/v1/offer-settings/rules", headers: auth(token), payload: { enabled: false } });
  expect(rules.statusCode, rules.body).toBe(200);
  await app.inject({
    method: "PUT",
    url: "/v1/hotel/intake-settings",
    headers: auth(token),
    payload: { allowedOrigins: [origin] },
  });
  const room = await app.inject({
    method: "POST",
    url: "/v1/rooms",
    headers: auth(token),
    payload: {
      name: "Camera Deluxe",
      maxAdults: 2,
      maxChildren: 1,
      maxGuests: 3,
      beds: [{ type: "king", count: 1 }],
      amenities: ["wifi"],
      photoUrls: [],
    },
  });
  if (withRate) {
    await app.inject({
      method: "POST",
      url: `/v1/rooms/${room.json().data.room.id}/rates`,
      headers: auth(token),
      payload: {
        planCode: "BB",
        planName: "Breakfast included",
        mealPlan: "BB",
        start: "2026-01-01",
        endInclusive: "2026-12-31",
        nightlyBaseCents: 10_000,
        includedAdults: 2,
        includedChildren: 0,
        extraAdultCents: 3_000,
        extraChildCents: 1_500,
        maxChildAge: 12,
        minNights: 1,
      },
    });
  }
  return { token, userId, publicKey: hotel.publicKey as string, roomId: room.json().data.room.id as string };
}

function intake(app: FastifyInstance, publicKey: string, key: string, requestOrigin = origin, mealPlan: "BB" | "HB" | "FB" = "BB") {
  return app.inject({
    method: "POST",
    url: `/v1/public/hotels/${publicKey}/inquiries`,
    headers: { origin: requestOrigin, "idempotency-key": key },
    payload: {
      guest: { name: "Mario Rossi", email: "mario@example.com", phone: "+393331234567", language: "it" },
      checkIn: "2026-06-10",
      checkOut: "2026-06-12",
      occupancy: { adults: 2, childAges: [] },
        mealPlan,
      note: "",
      source: { widgetVersion: "v1" },
    },
  });
}

function auth(token: string): Record<string, string> {
  return { authorization: `Bearer ${token}` };
}

function formPayload(overrides: Record<string, unknown> = {}) {
  return { guest: { name: "Form Guest", email: "guest@example.com", phone: "+393331234567", language: "en-GB" },
    checkIn: "2026-06-10", checkOut: "2026-06-12", occupancy: { adults: 2, childAges: [7] },
    mealPlan: "BB", note: "", ...overrides };
}

function formIntake(app: FastifyInstance, token: string, key: string, overrides: Record<string, unknown> = {}) {
  return app.inject({ method: "POST", url: "/v1/inquiries/form", headers: { ...auth(token), "idempotency-key": key }, payload: formPayload(overrides) });
}

function manualPayload(overrides: Record<string, unknown> = {}) {
  const guest = { name: "Phone Guest", email: "guest@example.com", phone: "+393331234567" };
  return { guest, checkIn: "2026-06-10", checkOut: "2026-06-12",
    occupancy: { adults: 2, childAges: [] }, mealPlan: "BB", note: "Late arrival", ...overrides,
    ...(overrides.guest && typeof overrides.guest === "object" ? { guest: { ...guest, ...overrides.guest } } : {}) };
}

function manualIntake(app: FastifyInstance, token: string, key: string, overrides: Record<string, unknown> = {}) {
  return app.inject({ method: "POST", url: "/v1/inquiries", headers: { ...auth(token), "idempotency-key": key }, payload: manualPayload(overrides) });
}
