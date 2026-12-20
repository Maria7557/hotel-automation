import { PUBLIC_OFFER_PREVIEW_PATH, type PublicOfferPreviewPage, type PublicOfferPreviewPaymentState } from "@hotel/templates";
import type { FastifyInstance } from "fastify";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createApp } from "../src/app.js";
import { createMemoryRepositories, type MemoryRepositories } from "./helpers/memory-repositories.js";

const linkPath = "/v1/hotel/public-offer-preview-link";
const demoPath = `${PUBLIC_OFFER_PREVIEW_PATH}/demo`;
const previewUrl = (page: PublicOfferPreviewPage, payment: PublicOfferPreviewPaymentState = "awaiting-payment", booking = "pending") =>
  `${demoPath}/${page}/${payment}/${booking}?lang=en`;

describe("public offer previews", () => {
  let app: FastifyInstance;
  let repositories: MemoryRepositories;
  const providerFetch = vi.fn<typeof fetch>();

  beforeEach(async () => {
    repositories = createMemoryRepositories();
    app = await createApp({
      env: { AUTH_SECRET: "public-offer-preview-test-secret-at-least-32-characters", SESSION_TTL_DAYS: 30, corsOrigins: [], PUBLIC_BASE_URL: "https://offers.example" },
      repositories, providerFetch, logger: false,
    });
  });
  afterEach(async () => {
    await app.close();
    expect(providerFetch).not.toHaveBeenCalled();
    expect(repositories.automation.inquiries.size).toBe(0);
    expect(repositories.automation.offers.size).toBe(0);
    expect(repositories.automation.deliveries.size).toBe(0);
  });

  it("uses the current profile on an authenticated, read-only browser link", async () => {
    expect((await app.inject(linkPath)).statusCode).toBe(401);
    const registered = await app.inject({
      method: "POST", url: "/v1/auth/register",
      payload: { email: "owner@example.com", password: "a-strong-password", displayName: "Owner" },
    });
    expect(registered.statusCode).toBe(201);
    const headers = { authorization: `Bearer ${registered.json().data.accessToken}` };
    expect((await app.inject({
      method: "POST", url: "/v1/hotel", headers, payload: { name: "Original Hotel", city: "Firenze" },
    })).statusCode).toBe(201);
    const link = await app.inject({ url: linkPath, headers });
    expect(link.statusCode).toBe(200);
    expect(link.headers["cache-control"]).toBe("private, no-store");
    const previewPath = new URL(link.json().data.url).pathname;

    const cancellationPolicy = "Cancel up to 48 hours before arrival.";
    expect((await app.inject({
      method: "PATCH", url: "/v1/hotel", headers,
      payload: { name: "Updated Hotel", logoUrl: "https://hotel.example/logo.png", website: "https://hotel.example", phone: "+39 055 1234567", email: "stay@hotel.example", address: "Via Roma 1", locationDescription: " 30 meters from the sea ", cancellationPolicy },
    })).statusCode).toBe(200);
    const path = `${previewPath}/approved-offer-with-payment/paid/confirmed`;
    const disconnected = await app.inject(path);
    expect(disconnected.body).not.toContain("stay@hotel.example");
    expect(disconnected.body).not.toContain("owner@example.com");
    const userId = registered.json().data.user.id;
    await repositories.channels.configureMailForUser({
      userId, kind: "smtp", encryptedCredentials: "stored-credentials", metadata: { senderEmail: "bookings@hotel.example" },
    });
    const profile = await app.inject({ url: "/v1/hotel", headers });
    expect(profile.json().data.hotel).toMatchObject({ email: "stay@hotel.example", senderEmail: "bookings@hotel.example" });
    const templates = await app.inject({ url: "/v1/hotel/email-templates?language=en", headers });
    expect(templates.statusCode).toBe(200);
    expect(templates.body.replaceAll("\u200B", "")).toContain("bookings@hotel.example");
    expect(templates.body.replaceAll("\u200B", "")).not.toContain("stay@hotel.example");
    const page = await app.inject(`${path}?lang=fr`);
    expect(page.statusCode).toBe(200);
    expect(page.headers["content-security-policy"]).toContain("form-action 'none'");
    expect(page.headers["cache-control"]).toBe("private, no-store");
    expect(page.body).toContain('<html lang="fr">');
    expect(page.body).toContain('class="guest-page-logo" src="https://hotel.example/logo.png"');
    expect(page.body).toMatch(/<p class="guest-page-address">Via Roma 1<\/p>\s*<p class="guest-page-location">30 meters from the sea<\/p>/);
    for (const value of ["Updated Hotel", "https://hotel.example/", "Via Roma 1", "mailto:bookings@hotel.example", "https://wa.me/390551234567", "booking-confirmed", "payment-notice paid"]) {
      expect(page.body).toContain(value);
    }
    const italianHref = page.body.match(/href="([^"]+)" lang="it"/)?.[1]?.replaceAll("&amp;", "&");
    expect(italianHref).toBeDefined();
    const italianUrl = new URL(italianHref!, `https://offers.example${path}`);
    const italian = await app.inject(italianUrl.pathname + italianUrl.search);
    expect(italian.body).toContain('<html lang="it">');
    expect(italian.body).toContain('class="payment-notice paid"');
    expect(italian.body).toContain('<p class="guest-page-location">30 meters from the sea</p>');
    const locationLink = {
      label: "Excellent location",
      url: "https://maps.example/hotel?place=1&zoom=16#map",
      title: 'Check the "hotel" location',
    };
    const cover = "https://hotel.example/exterior.jpg";
    const updated = await app.inject({ method: "PATCH", url: "/v1/hotel", headers, payload: { locationLink, photoUrls: [cover] } });
    expect(updated.statusCode).toBe(200);
    expect(updated.json().data.hotel.locationLink).toEqual(locationLink);
    const linkedPage = await app.inject(`${path}?lang=en`);
    expect(linkedPage.body).toContain('<svg class="guest-page-location-pin"');
    expect(linkedPage.body).toContain('<span>Via Roma 1 – <a class="guest-page-location-link" href="#hotel-map">Excellent location</a> – 30 meters from the sea</span>');
    expect(linkedPage.body).toContain('id="hotel-map"');
    expect(linkedPage.body).toMatch(/<iframe src="https:\/\/www\.google\.com\/maps\?q=Via\+Roma\+1.*?&amp;hl=en&amp;output=embed".*?<\/iframe>/);
    expect(linkedPage.body.indexOf('id="hotel-map"')).toBeLessThan(linkedPage.body.indexOf('<footer class="hotel-contact-footer"'));
    expect(linkedPage.headers["content-security-policy"]).toContain("frame-src https://www.google.com");
    expect(linkedPage.body).not.toContain("maps.example");
    const alternative = await app.inject(`${previewPath}/alternative-stays/awaiting-payment/pending?lang=en`);
    const standard = await app.inject(`${previewPath}/offer/awaiting-payment/pending?lang=en`);
    for (const preview of [alternative, standard]) {
      expect(preview.statusCode).toBe(200);
      expect(preview.body).toContain(`class="proposal-hotel-cover" aria-hidden="true" style="background-image:url(&quot;${cover}&quot;)"`);
      expect(preview.body).toMatch(/class="proposal-expiry"[\s\S]*id="hotel-map"[\s\S]*class="hotel-contact-footer"/);
    }
    expect(alternative.body).toMatch(/class="alternative-stay alternative-proposed"(?:(?!<\/section>)[\s\S])*<\/section>\s*<aside class="alternative-reason"[\s\S]*?<\/aside>\s*<div class="offer-list">/);
    expect(standard.body).not.toContain('class="alternative-reason"');
    expect((await app.inject({
      method: "PATCH", url: "/v1/hotel", headers, payload: { locationLink: { label: "Excellent location", url: "https://" } },
    })).statusCode).toBe(400);
    expect((await app.inject({
      method: "PATCH", url: "/v1/hotel", headers, payload: { locationLink: { ...locationLink, url: "javascript:alert(1)" } },
    })).statusCode).toBe(400);
    expect((await app.inject({
      method: "PATCH", url: "/v1/hotel", headers, payload: { locationLink: { label: "Good location", showMap: true } },
    })).statusCode).toBe(200);
    expect((await app.inject(`${path}?lang=it`)).body).toContain(">Buona posizione</a> – 30 meters from the sea");
    expect((await app.inject({
      method: "PATCH", url: "/v1/hotel", headers, payload: { locationLink: { ...locationLink, showMap: false } },
    })).statusCode).toBe(200);
    const ratedPage = await app.inject(`${path}?lang=en`);
    expect(ratedPage.body).toContain('<svg class="guest-page-location-pin"');
    expect(ratedPage.body).toContain("<span>Via Roma 1 – <strong>Excellent location</strong> – 30 meters from the sea</span>");
    expect(ratedPage.body).not.toContain('id="hotel-map"');
    expect((await app.inject({ method: "PATCH", url: "/v1/hotel", headers, payload: { locationLink: { showMap: true } } })).statusCode).toBe(200);
    expect((await app.inject(`${path}?lang=en`)).body).toContain('href="#hotel-map">Via Roma 1</a>');
    expect((await app.inject({ method: "PATCH", url: "/v1/hotel", headers, payload: { address: null } })).statusCode).toBe(200);
    expect((await app.inject(path)).body).not.toContain('id="hotel-map"');
    expect((await app.inject({ method: "PATCH", url: "/v1/hotel", headers, payload: { locationLink: null } })).statusCode).toBe(200);
    expect((await app.inject(path)).body).toContain('<p class="guest-page-location">30 meters from the sea</p>');
    expect((await app.inject({ method: "PATCH", url: "/v1/hotel", headers, payload: { locationDescription: null } })).statusCode).toBe(200);
    expect((await app.inject(path)).body).not.toContain('class="guest-page-location"');
    expect((await app.inject(path.replace(previewPath, `${previewPath}invalid`))).statusCode).toBe(404);
    expect((await app.inject({ method: "POST", url: path })).statusCode).toBe(404);

    const savedBank = await app.inject({ method: "PUT", url: "/v1/hotel/payment-methods/bank-transfer", headers,
      payload: { bankTransfer: { beneficiary: "Updated Hotel", iban: "IT18 E030 6978 5611 1257 0224 406", bic: "BCITITMM",
        bank: "Example branch", referencePrefix: "", businessDays: 3 } } });
    expect(savedBank.statusCode, savedBank.body).toBe(200);
    for (const state of ["offer-with-payment/awaiting-payment", "approved-offer-with-payment/awaiting-payment",
      "approved-offer-with-payment/paypal-disabled"]) {
      const preview = await app.inject(`${previewPath}/${state}/pending?lang=en`);
      expect(preview.body).toContain(cancellationPolicy);
      expect(preview.body).toContain('class="payment-method-primary" type="button" disabled');
      expect(preview.body).not.toContain("Example branch");
      expect(preview.body).not.toContain("IT18 E030 6978 5611 1257 0224 406");
    }
    const plainOffer = `${previewPath}/offer/awaiting-payment/pending?lang=en`;
    const paymentOffer = `${previewPath}/offer-with-payment/awaiting-payment/pending?lang=en`;
    expect((await app.inject(plainOffer)).body).toContain(cancellationPolicy);
    expect((await app.inject({ method: "PATCH", url: "/v1/hotel", headers, payload: { cancellationPolicy: "" } })).statusCode).toBe(200);
    expect((await app.inject(plainOffer)).body).not.toContain(cancellationPolicy);
    const withoutPolicy = await app.inject(paymentOffer);
    expect(withoutPolicy.body).toContain("Contact the hotel for cancellation terms before paying.");
    expect(withoutPolicy.body).not.toContain('name="cancellationPolicyAccepted"');
  });

  it("renders each guest page with sample data, shared contact details and inactive actions", async () => {
    const pages = {
      offer: 'class="offer-list"',
      "alternative-stays": "Alternative stay dates",
      "offer-with-payment": '<h2 id="payment-title">Deposit for your stay</h2>',
      "approved-offer": 'id="booking-status-title"',
      "approved-offer-with-payment": '<h2 id="payment-title">Deposit for your stay</h2>',
      expired: 'class="status expired"',
      revoked: 'class="status revoked"',
      "staff-preview": 'class="test-banner preview-banner"',
    } satisfies Record<PublicOfferPreviewPage, string>;
    for (const [state, expected] of Object.entries(pages)) {
      const response = await app.inject(previewUrl(state as PublicOfferPreviewPage));
      expect(response.statusCode).toBe(200);
      expect(response.body).toContain(expected);
      expect(response.body).toContain('class="guest-page-header"');
      expect(response.body).toContain("booking@casaaurelia.it");
      expect(response.body).not.toMatch(/<form\b|formaction=|type="submit"/);
    }
    const confirmed = await app.inject(previewUrl("approved-offer-with-payment", "paid", "confirmed"));
    expect(confirmed.body).toContain('<h2 id="booking-status-title"><span aria-hidden="true">✓</span> Full confirmed</h2>');
  });

  it.each(["test-offer", "approved-test-offer", "payment-page"])("rejects the retired preview type %s", async (page) => {
    const response = await app.inject(`${demoPath}/${page}/awaiting-payment/pending?lang=en`);
    expect(response.statusCode).toBe(400);
  });

  it("shows the supported payment statuses on offers with payment", async () => {
    const paymentStates = {
      "awaiting-payment": "payment-deadline",
      paid: 'class="payment-notice paid"',
      expired: "This payment link has expired",
    } satisfies Record<PublicOfferPreviewPaymentState, string>;
    for (const [state, expected] of Object.entries(paymentStates)) {
      for (const page of ["offer-with-payment", "approved-offer-with-payment"] as const) {
        const response = await app.inject(previewUrl(page, state as PublicOfferPreviewPaymentState));
        expect(response.statusCode).toBe(200);
        expect(response.body.split("<body>")[1], `${page} ${state}`).toContain(expected);
      }
    }
  });
});
