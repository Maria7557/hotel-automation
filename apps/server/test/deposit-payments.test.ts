import { randomUUID } from "node:crypto";
import { runInNewContext } from "node:vm";
import type { FastifyInstance } from "fastify";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createApp } from "../src/app.js";
import { createPublicToken, hashPublicToken, sealPrivateValue, unsealPrivateValue } from "../src/lib/public-token.js";
import type { ProviderFetch } from "../src/providers/http.js";
import { GoogleProvider } from "../src/providers/google.js";
import { WahaProvider } from "../src/providers/waha.js";
import { DeliveryWorker } from "../src/services/delivery-worker.js";
import { decodeGmailMessage } from "./helpers/gmail-message.js";
import { createMemoryRepositories } from "./helpers/memory-repositories.js";

const env = { AUTH_SECRET: "payment-link-test-secret-at-least-32-characters", PUBLIC_BASE_URL: "https://offers.example", SESSION_TTL_DAYS: 30, corsOrigins: [] };
const bank = {
  beneficiary: "Example Hotel & Co", iban: "IT18 E030 6978 5611 1257 0224 406", bic: "BCITITMM",
  bank: "Example branch", businessDays: 3, referencePrefix: "Caparra confirmatoria preventivo",
};
const header = {
  "paypal-auth-algo": "SHA256withRSA", "paypal-cert-url": "https://api-m.sandbox.paypal.com/cert",
  "paypal-transmission-id": "transmission", "paypal-transmission-sig": "signature", "paypal-transmission-time": "2026-12-07T10:00:00Z",
};

describe("deposit payment links", () => {
  let app: FastifyInstance;
  afterEach(async () => { await app?.close(); vi.useRealTimers(); });

  async function setup(attachPayment = false, cancellationPolicy = "Cancellation terms", termsText?: string, providerFetch?: ProviderFetch, accept = true) {
    const repositories = createMemoryRepositories();
    app = await createApp({ env, repositories, ...(providerFetch ? { providerFetch } : {}) });
    const registration = await app.inject({
      method: "POST", url: "/v1/auth/register", payload: { email: "staff@example.com", password: "a-strong-password", displayName: "Staff" },
    });
    expect(registration.statusCode, registration.body).toBe(201);
    const headers = { authorization: `Bearer ${registration.json().data.accessToken}` };
    const hotel = await app.inject({
      method: "POST", url: "/v1/hotel", headers, payload: { name: "Hotel Payment", city: "Firenze", email: "team@hotel.example", phone: "+39055123456",
        website: "https://hotel.example/stay", logoUrl: "https://hotel.example/logo.png", cancellationPolicy, termsText },
    });
    expect(hotel.statusCode, hotel.body).toBe(201);
    const hotelId: string = hotel.json().data.hotel.id;
    const room = await app.inject({
      method: "POST", url: "/v1/rooms", headers, payload: { name: "Double room", maxAdults: 2, maxChildren: 0, maxGuests: 2, beds: [], amenities: [], photoUrls: [] },
    });
    expect(room.statusCode, room.body).toBe(201);
    const roomId: string = room.json().data.room.id;
    const created = await app.inject({ method: "POST", url: "/v1/inquiries", headers: { ...headers, "idempotency-key": randomUUID() }, payload: {
      guest: { name: "Marie", email: "guest@example.com", phone: "+33612345678", language: "fr-FR" },
      checkIn: "2027-01-10", checkOut: "2027-01-12", occupancy: { adults: 2, childAges: [] },
      mealPlan: "BB", note: "", sendOffer: false,
    } });
    expect(created.statusCode, created.body).toBe(201);
    const { inquiryId } = created.json().data as { inquiryId: string };
    const depositLink = `/v1/inquiries/${inquiryId}/payment-link`;
    const offered = await app.inject({ method: "POST", url: `/v1/inquiries/${inquiryId}/offers`, headers: { ...headers, "idempotency-key": randomUUID() },
      payload: { baseOfferId: null, offers: [
        { roomId, planName: "Offer one", totalCents: 24_000, depositPercent: 30, attachPayment },
        { roomId, planName: "Offer two", totalCents: 20_000, depositPercent: 20 },
      ] },
    });
    expect(offered.statusCode, offered.body).toBe(201);
    const offerId = offered.json().data.inquiry.offers[0].proposalVersionId;
    const delivery = [...repositories.automation.deliveries.values()].find((row) => row.kind === "offer" && row.offerVersionId === offerId)!;
    const offerUrl = unsealPrivateValue(String(delivery.payload.proposalUrlCiphertext), env.AUTH_SECRET);
    const offerToken = offerUrl.split("/").at(-1);
    expect((await app.inject({ method: "POST", url: depositLink, headers })).statusCode).toBe(404);
    const before = await app.inject(new URL(offerUrl).pathname);
    if (attachPayment) {
      expect(before.body).toContain('id="payment-methods-0"');
      expect(before.body).toContain(`formaction="/proposal/${offerToken}/payment/nexi?lang=fr"`);
      expect(before.body).not.toContain("/payment/bank");
      expect(before.body).not.toContain('class="offer-form"');
    } else {
      expect(before.body).toContain('class="offer-form"');
      expect(before.body).not.toContain('class="payment-methods"');
    }
    if (accept) {
      const accepted = await app.inject({ method: "POST", url: `/proposal/${offerToken}/accept`, payload: { option: 0, offerId } });
      expect(accepted.statusCode, accepted.body).toBe(303);
    }
    const queue = () => app.inject({ method: "POST", url: depositLink, headers });
    const alternative = [...repositories.automation.offers.values()].find((offer) => offer.id !== offerId)!;
    const alternativeUrl = unsealPrivateValue(alternative.proposalUrlCiphertext!, env.AUTH_SECRET);
    return { repositories, inquiryId, hotelId, roomId, headers, queue, depositLink, offerId, offerUrl, alternative, alternativeUrl };
  }

  it("accepts the proposal from the payment button even when no method is chosen", async () => {
    const { repositories, headers, roomId, offerId, offerUrl } = await setup(true, "Cancellation terms", undefined, undefined, false);
    const path = new URL(offerUrl).pathname;
    const photoUrls = ["https://hotel.example/double-cover.jpg", "https://hotel.example/double-detail.jpg"];
    const editedRoom = await app.inject({ method: "PATCH", url: `/v1/rooms/${roomId}`, headers, payload: { photoUrls } });
    expect(editedRoom.statusCode, editedRoom.body).toBe(200);

    const initial = await app.inject(`${path}?lang=en`);
    expect(initial.body).toContain(`<a class="room-hero" href="#photo-0-0" aria-label="Open photo 1 of 2"><img src="${photoUrls[0]}"`);
    expect(initial.body).toContain(`src="${photoUrls[1]}"`);
    const preview = await app.inject(`${path}/preview?lang=en`);
    expect(preview.body).toContain(`src="${photoUrls[0]}"`);
    expect(initial.body).toContain(`<form class="offer-actions" method="post" action="${path}/accept">`);
    expect(initial.body).toContain('<button class="payment-action" type="submit">Accept &amp; Go to Payment</button>');
    expect(repositories.automation.offers.get(offerId)).toMatchObject({ state: "active", acceptedAt: null });
    expect(repositories.automation.payments.size).toBe(0);
    const proceed = () => app.inject({ method: "POST", url: `${path}/accept`, payload: { offerId, option: 0, lang: "en", payment: "1" } });
    const accepted = await proceed();
    expect(accepted.statusCode, accepted.body).toBe(303);
    expect(accepted.headers.location).toBe(`${path}?lang=en&payment=1#payment-methods`);
    const offer = repositories.automation.offers.get(offerId);
    expect(offer).toMatchObject({ state: "accepted", acceptedAt: expect.any(Date), selectedOptionIndex: 0 });
    const checkout = await app.inject(accepted.headers.location!);
    expect(checkout.body).toContain("Thank you for accepting our stay proposal.");
    expect(checkout.body).toContain(`src="${photoUrls[0]}"`);
    expect(checkout.body).toContain(`src="${photoUrls[1]}"`);
    expect(checkout.body).toContain('<a class="payment-action" href="#payment-methods" aria-controls="payment-options">Confirm your stay</a>');
    expect(checkout.body).toContain('id="payment-methods"');
    expect(checkout.body).not.toContain("Accept &amp; Go to Payment");
    expect((await proceed()).statusCode).toBe(303);
    expect(repositories.automation.offers.get(offerId)?.acceptedAt).toEqual(offer?.acceptedAt);
    expect([...repositories.automation.payments.values()]).toEqual([expect.objectContaining({ offerVersionId: offerId, paidAt: null })]);
  });

  it("adds current shared service photos to every proposal gallery after the room photos", async () => {
    const { headers, roomId, offerId, offerUrl, alternativeUrl } = await setup(false, "Cancellation terms", undefined, undefined, false);
    const path = new URL(offerUrl).pathname;
    const alternativePath = new URL(alternativeUrl).pathname;
    const cover = "https://hotel.example/double-cover.jpg";
    const pool = "https://hotel.example/pool.jpg";
    const dining = "https://hotel.example/dining.jpg";
    const updatePhotos = (servicePhotoUrls: string[]) => app.inject({
      method: "PATCH", url: "/v1/hotel", headers, payload: { servicePhotoUrls },
    });
    const room = await app.inject({ method: "PATCH", url: `/v1/rooms/${roomId}`, headers, payload: { photoUrls: [cover] } });
    expect(room.statusCode, room.body).toBe(200);
    const saved = await updatePhotos([pool, dining, cover]);
    expect(saved.statusCode, saved.body).toBe(200);
    expect(saved.json().data.hotel.servicePhotoUrls).toEqual([pool, dining, cover]);

    for (const page of [path, `${path}/preview`, alternativePath]) {
      const response = await app.inject(`${page}?lang=en`);
      expect(response.statusCode, response.body).toBe(200);
      expect(response.body).toContain('<span class="gallery-count" aria-live="polite">1/3</span>');
      expect(response.body).toContain(`href="#photo-0-0" aria-label="Open photo 1 of 3"><img src="${cover}"`);
      expect(response.body).toContain(`href="#photo-0-1" aria-label="Open photo 2 of 3"><img src="${pool}"`);
      expect(response.body).toContain(`href="#photo-0-2" aria-label="Open photo 3 of 3"><img src="${dining}"`);
      expect(response.body).toContain('class="photo-nav photo-next photo-finish" href="#option-0"');
    }

    const accepted = await app.inject({ method: "POST", url: `${path}/accept`, payload: { offerId, option: 0, lang: "en" } });
    expect(accepted.statusCode, accepted.body).toBe(303);
    expect((await app.inject(path)).body).toContain(`src="${pool}"`);
    const cleared = await updatePhotos([]);
    expect(cleared.statusCode, cleared.body).toBe(200);
    const updated = await app.inject(path);
    expect(updated.body).toContain(`src="${cover}"`);
    expect(updated.body).not.toContain(`src="${pool}"`);
  });

  it("reveals bank details only after consent on an open proposal, without sending a request", async () => {
    const { repositories, headers, offerId, offerUrl, alternativeUrl } = await setup(true, "Cancellation terms", undefined, undefined, false);
    const path = new URL(offerUrl).pathname;
    const alternative = new URL(alternativeUrl).pathname;
    const selectBank = (url: string, payload: object) => app.inject({ method: "POST", url: `${url}/payment/bank?lang=en`, payload });
    expect((await app.inject({ method: "PUT", url: "/v1/hotel/payment-methods/bank-transfer", headers, payload: { bankTransfer: bank } })).statusCode).toBe(200);
    const initial = await app.inject(`${path}?lang=en`);
    for (const value of [bank.bank, "Example Hotel &amp; Co", bank.iban, bank.bic]) {
      expect(initial.body).not.toContain(value);
    }
    expect(initial.body).toContain('<fieldset class="payment-methods" disabled');
    expect(initial.body).toContain(`formaction="${path}/payment/bank?lang=en"`);
    expect(initial.body).not.toContain("Transfer reference");
    expect(initial.body).toContain('<button class="payment-action" type="submit">Accept &amp; Go to Payment</button>');
    expect(initial.body).toMatch(/id="option-0"[\s\S]*class="proposal-expiry"[\s\S]*id="payment-methods-0"[\s\S]*class="hotel-contact-footer"/);
    expect(initial.body).toContain('class="payment-heading deposit-summary"');
    expect(initial.body).toMatch(/\.payment-heading\.deposit-summary\{[^}]+\}/);
    expect(initial.body).not.toMatch(/\.payment-heading\.deposit-summary\{[^}]*\bbackground(?:-color)?\s*:/);
    expect(initial.body).not.toContain('class="payment-heading awaiting-payment"');
    expect(initial.body).not.toContain("Accept proposal");
    const alternativePage = await app.inject(`${alternative}?lang=en`);
    expect(alternativePage.body).toContain('<div class="offer-actions"><button type="submit">Accept proposal</button></div>');
    expect(alternativePage.body).not.toContain('class="payment-action"');
    expect(repositories.automation.payments.size).toBe(0);
    expect((await selectBank(path, { option: 0, offerId })).statusCode).toBe(400);
    expect(repositories.automation.payments.size).toBe(0);
    const selected = await selectBank(path, { option: 0, offerId, cancellationPolicyAccepted: "1" });
    expect(selected.statusCode, selected.body).toBe(303);
    const offer = repositories.automation.offers.get(offerId);
    expect(offer).toMatchObject({ state: "accepted", acceptedAt: expect.any(Date), selectedOptionIndex: 0 });
    const payment = [...repositories.automation.payments.values()][0];
    expect(payment).toMatchObject({ offerVersionId: offerId, amountCents: 7_200, bankRequestedAt: null, bankDetailsAuthorizedAt: expect.any(Date) });
    const page = await app.inject(selected.headers.location!);
    expect(page.body).toContain('class="payment-methods"');
    expect(page.body).toContain('<a class="payment-action" href="#payment-methods"');
    expect(page.body).toContain(bank.iban);
    expect(page.body).toContain("Transfer reference");
    expect(page.body).not.toContain("We’ll send you instructions to complete your payment.");
    expect(page.body).not.toContain("/payment/bank");
    expect([...repositories.automation.deliveries.values()].some(({ kind }) => kind === "hotel_payment_notice" || kind === "bank_transfer_confirmation")).toBe(false);
    expect(page.body).toMatch(/id="option-0"[\s\S]*id="payment-methods"[\s\S]*class="hotel-contact-footer"/);
    expect(page.body).not.toContain("Accept proposal");
    expect((await selectBank(path, { option: 0, offerId, cancellationPolicyAccepted: "1" })).statusCode).toBe(303);
    expect(repositories.automation.payments.size).toBe(1);
  });

  it("uses current bank instructions and the reservation number after consent on an accepted proposal", async () => {
    const { headers, inquiryId, offerUrl, repositories } = await setup(true, "Cancellation terms");
    const settings = "/v1/hotel/payment-methods";
    const path = new URL(offerUrl).pathname;
    expect((await app.inject(settings)).statusCode).toBe(401);
    expect((await app.inject({ method: "PUT", url: `${settings}/bank-transfer`, headers,
      payload: { bankTransfer: { ...bank, iban: bank.iban.replace("IT18", "IT19") } } })).statusCode).toBe(400);
    const saved = await app.inject({ method: "PUT", url: `${settings}/bank-transfer`, headers, payload: { bankTransfer: bank } });
    expect(saved.statusCode, saved.body).toBe(200);
    expect((await app.inject({ url: settings, headers })).json().data.bankTransfer.iban).toBe(bank.iban.replaceAll(" ", ""));
    expect((await app.inject(`${path}?payment=1&cancellationPolicyAccepted=1`)).body).not.toContain(bank.iban);
    const selectBank = (cancellationPolicyAccepted: string) => app.inject({
      method: "POST", url: `${path}/payment/bank?lang=it`, payload: { cancellationPolicyAccepted },
    });
    expect((await selectBank("0")).statusCode).toBe(400);
    const selected = await selectBank("1");
    expect(selected.statusCode, selected.body).toBe(303);
    expect(selected.headers.location).toBe(`${path}?lang=it&payment=1#payment-methods`);
    const italian = await app.inject(selected.headers.location!);
    const { reservationNumber } = repositories.automation.inquiries.get(inquiryId)!;
    expect(italian.body).toMatch(/<div class="payment-policy">[\s\S]*?<section class="bank-transfer-details"[\s\S]*?<fieldset class="payment-methods"/);
    expect(italian.body).toContain(`<span id="bank-transfer-value-5" data-bank-value>${reservationNumber}</span>`);
    expect(italian.body).toContain(`<span id="bank-transfer-value-6" data-bank-value>${reservationNumber}</span>`);
    expect(italian.body.match(/class="bank-transfer-copy"/g)).toHaveLength(7);
    expect(italian.body).toContain("3 giorni lavorativi");
    expect(italian.body).toContain("Example Hotel &amp; Co");
    expect(italian.body).toContain("72,00");
    expect(italian.body).toContain("30%");
    expect(italian.body).toContain("voucher dell’hotel");

    const updated = await app.inject({ method: "PUT", url: `${settings}/bank-transfer`, headers,
      payload: { bankTransfer: { ...bank, bank: "Updated branch", businessDays: 5 } } });
    expect(updated.statusCode).toBe(200);
    const french = await app.inject(path);
    expect(french.body).toContain("5 jours ouvrés");
    expect(french.body).toContain("Updated branch");
    expect(french.body).not.toContain("Example branch");
    expect((await app.inject(`${path}/preview`)).body).not.toContain("Updated branch");

    const payment = [...repositories.automation.payments.values()][0]!;
    repositories.automation.payments.set(payment.id, { ...payment, expiresAt: new Date(0) });
    expect((await app.inject(path)).body).not.toContain(bank.iban);
  });

  it("copies only the bank row value and shows its field name in the confirmation", async () => {
    app = await createApp({ env, repositories: createMemoryRepositories() });
    const script = await app.inject("/proposal/guest-payment.js");
    const iban = "IT18 E030 6978 5611 1257 0224 406";
    const button = {
      dataset: { copySuccess: "IBAN copied successfully" },
      textContent: `IBAN ${iban}`,
      querySelector: (selector: string) => selector === "[data-bank-value]" ? { textContent: iban } : null,
      addEventListener: vi.fn<(event: string, handler: () => Promise<void>) => void>(),
    };
    const toast = { textContent: "", dataset: { copyFailure: "Copy this value manually." } };
    const section = { querySelector: () => toast, querySelectorAll: () => [button] };
    const writeText = vi.fn().mockResolvedValue(undefined);
    const setTimeout = vi.fn();
    runInNewContext(script.body, {
      document: {
        querySelector: () => null,
        querySelectorAll: (selector: string) => selector === ".bank-transfer-details" ? [section] : [],
      },
      navigator: { clipboard: { writeText } },
      setTimeout,
      clearTimeout: vi.fn(),
    });
    const [event, click] = button.addEventListener.mock.calls[0]!;
    expect(event).toBe("click");
    await click();
    expect(writeText).toHaveBeenCalledExactlyOnceWith(iban);
    expect(toast.textContent).toBe("IBAN copied successfully");
    setTimeout.mock.calls[0]![0]();
    expect(toast.textContent).toBe("");
  });

  it("starts hosted PayPal checkout from a merchant email and records only verified deposits", async () => {
    let verified = false;
    let webhookUrl = "";
    const transport = vi.fn<ProviderFetch>(async (input) => {
      const url = new URL(input);
      if (url.pathname === "/v1/oauth2/token") return Response.json({ access_token: "mock-access", expires_in: 3600 });
      if (url.pathname === "/v1/notifications/webhooks/WEBHOOK") return Response.json({
        url: webhookUrl, event_types: [{ name: "CHECKOUT.ORDER.APPROVED" }, { name: "PAYMENT.CAPTURE.COMPLETED" }],
      });
      if (url.hostname === "ipnpb.paypal.com") return new Response(verified ? "VERIFIED" : "INVALID");
      throw new Error(`Unexpected provider request: ${url.pathname}`);
    });
    const { headers, inquiryId, hotelId, offerUrl, repositories } = await setup(true, "Cancellation terms", undefined, transport);
    const path = new URL(offerUrl).pathname;
    const recipient = "merchant@hotel.example";
    const connect = (paymentEmail: string) => app.inject({
      method: "PUT", url: "/v1/hotel/payment-methods/paypal", headers, payload: { paymentEmail },
    });
    const connected = await connect(recipient);
    expect(connected.statusCode, connected.body).toBe(200);
    expect(connected.json().data).toMatchObject({ paypal: null, paypalPaymentEmail: recipient, paypalMode: "email" });
    expect((await app.inject({ method: "POST", url: `${path}/payment/paypal` })).statusCode).toBe(400);

    const start = () => app.inject({
      method: "POST", url: `${path}/payment/paypal?lang=en`,
      payload: { cancellationPolicyAccepted: "1" },
    });
    const checkout = await start();
    expect(checkout.statusCode, checkout.body).toBe(200);
    expect(checkout.body).toContain('action="https://www.paypal.com/cgi-bin/webscr"');
    expect(checkout.body).toContain('name="cmd" value="_xclick"');
    expect(checkout.body).toContain(`name="business" value="${recipient}"`);
    expect(checkout.body).toContain('name="amount" value="72.00"');
    expect(checkout.body).toContain('name="currency_code" value="EUR"');
    expect(checkout.body).toContain('name="lc" value="US"');
    expect(checkout.body).toContain('name="image_url" value="https://hotel.example/logo.png"');
    const notificationPath = `/v1/public/paypal/${hotelId}/ipn`;
    expect(checkout.body).toContain(`name="notify_url" value="https://offers.example${notificationPath}"`);
    expect(checkout.body).toContain(`name="return" value="https://offers.example${path}/payment/paypal/return?lang=en"`);
    const payment = [...repositories.automation.payments.values()][0]!;
    const invoice = `wps-${payment.id}`;
    expect(checkout.body).toContain(`name="invoice" value="${invoice}"`);
    expect(transport).not.toHaveBeenCalled();
    const returnUrl = `${path}/payment/paypal/return?lang=en`;
    expect((await app.inject(returnUrl)).headers.location).toContain("paypal=pending");

    expect((await connect("new-address@hotel.example")).statusCode).toBe(200);
    webhookUrl = `https://offers.example/v1/public/paypal/${hotelId}/webhook`;
    const changedMode = await app.inject({
      method: "PUT", url: "/v1/hotel/payment-methods/paypal", headers,
      payload: { environment: "live", merchantId: "MERCHANT", clientId: "client", clientSecret: "secret", webhookId: "WEBHOOK" },
    });
    expect(changedMode.statusCode, changedMode.body).toBe(200);
    expect(changedMode.json().data).toMatchObject({
      paypalPaymentEmail: "new-address@hotel.example", paypalMode: "business", paypal: { merchantId: "MERCHANT" },
    });
    transport.mockClear();
    expect((await start()).body).toContain(`name="business" value="${recipient}"`);
    const notice = new URLSearchParams({
      custom: invoice, invoice, txn_id: "PAYPAL123", receiver_email: recipient,
      payment_status: "Completed", mc_currency: "EUR", mc_gross: "72.00", first_name: "Guest Name",
    });
    const notify = (payload: string) => app.inject({
      method: "POST", url: notificationPath, headers: { "content-type": "application/x-www-form-urlencoded" }, payload,
    });
    const wrongAmount = new URLSearchParams(notice);
    wrongAmount.set("mc_gross", "0.01");
    const wrongPayee = new URLSearchParams(notice);
    wrongPayee.set("receiver_email", "wrong@hotel.example");
    for (const invalid of [wrongAmount, wrongPayee]) expect((await notify(invalid.toString())).statusCode).toBe(200);
    expect(transport).not.toHaveBeenCalled();
    const original = notice.toString().replace("Guest+Name", "Guest%20Name");
    expect((await notify(original)).statusCode).toBe(200);
    expect(repositories.automation.payments.get(payment.id)?.paidAt).toBeNull();
    expect(transport.mock.calls[0]?.[0]).toBe("https://ipnpb.paypal.com/cgi-bin/webscr");
    expect(Buffer.from(transport.mock.calls[0]?.[1]?.body as Uint8Array).toString()).toBe(`cmd=_notify-validate&${original}`);
    verified = true;
    expect((await notify(original)).statusCode).toBe(200);
    expect((await notify(original)).statusCode).toBe(200);
    expect(transport).toHaveBeenCalledTimes(2);
    expect(repositories.automation.payments.get(payment.id)).toMatchObject({
      paidAt: expect.any(Date), paypalCaptureId: "PAYPAL123",
    });
    expect(repositories.automation.inquiries.get(inquiryId)?.bookingFinalisedAt).toBeNull();
    expect((await app.inject(returnUrl)).headers.location).toContain("paypal=paid");
  });

  it("verifies and stores a PayPal app for the signed-in hotel and enables its guest checkout", async () => {
    let webhookUrl = "";
    let paymentReference = "";
    let captured = false;
    const transport: ProviderFetch = async (input, request) => {
      const url = new URL(String(input));
      if (url.pathname === "/v1/oauth2/token") return Response.json({ access_token: "mock-access", expires_in: 3600 });
      if (url.pathname === "/v1/notifications/webhooks/WEBHOOK") return Response.json({
        url: webhookUrl, event_types: [{ name: "CHECKOUT.ORDER.APPROVED" }, { name: "PAYMENT.CAPTURE.COMPLETED" }],
      });
      if (url.pathname === "/v2/checkout/orders") {
        const order = JSON.parse(String(request?.body));
        expect(order).toMatchObject({
          purchase_units: [{ description: expect.stringMatching(/^Acompte #.+ \| Hotel Payment$/) }],
          payment_source: { paypal: { experience_context: {
            brand_name: "Hotel Payment", locale: "fr", user_action: "PAY_NOW",
          } } },
        });
        paymentReference = order.purchase_units[0].reference_id;
        return Response.json({ id: "ORDER", links: [{ rel: "payer-action", href: "https://www.sandbox.paypal.com/checkoutnow?token=ORDER" }] });
      }
      if (url.pathname === "/v2/checkout/orders/ORDER/capture") {
        captured = true;
        return Response.json({ status: "COMPLETED" });
      }
      if (url.pathname === "/v2/checkout/orders/ORDER") {
        const amount = { currency_code: "EUR", value: "72.00" };
        return Response.json({ id: "ORDER", status: captured ? "COMPLETED" : "APPROVED",
          purchase_units: [{ reference_id: paymentReference, amount, payee: { merchant_id: "MERCHANT" },
            payments: { captures: captured ? [{ id: "CAPTURE", status: "COMPLETED", amount }] : [] } }],
        });
      }
      return Response.json({}, { status: 404 });
    };
    const { headers, hotelId, offerId, offerUrl, repositories } = await setup(true, "Cancellation terms", undefined, transport, false);
    const settings = "/v1/hotel/payment-methods";
    webhookUrl = (await app.inject({ url: settings, headers })).json().data.paypalWebhookUrl;
    expect(webhookUrl).toBe(`https://offers.example/v1/public/paypal/${hotelId}/webhook`);
    const input = {
      environment: "sandbox", merchantId: "MERCHANT", clientId: "client", clientSecret: "private-paypal-secret", webhookId: "WEBHOOK",
    };
    const connect = (payload: typeof input) => app.inject({ method: "PUT", url: `${settings}/paypal`, headers, payload });
    expect((await connect({ ...input, webhookId: "INVALID" })).statusCode).toBe(422);
    const saved = await connect(input);
    expect(saved.statusCode, saved.body).toBe(200);
    expect(saved.json().data).toMatchObject({
      paypalMode: "business", paypal: { merchantId: input.merchantId, clientId: input.clientId },
    });
    expect(saved.body).not.toContain(input.clientSecret);
    const ciphertext = await repositories.hotels.findPayPalConnection(hotelId);
    expect(ciphertext).toBeTruthy();
    expect(ciphertext).not.toContain(input.clientSecret);
    expect(JSON.parse(unsealPrivateValue(ciphertext!, env.AUTH_SECRET))).toEqual(input);

    const secondUser = await app.inject({ method: "POST", url: "/v1/auth/register", payload: {
      email: "other-hotel@example.com", password: "a-strong-password", displayName: "Other hotel",
    } });
    const otherHeaders = { authorization: `Bearer ${secondUser.json().data.accessToken}` };
    expect((await app.inject({ method: "POST", url: "/v1/hotel", headers: otherHeaders, payload: { name: "Other hotel", city: "Rome" } })).statusCode).toBe(201);
    expect((await app.inject({ url: settings, headers: otherHeaders })).json().data).toMatchObject({ paypal: null, bankTransfer: null });

    const path = new URL(offerUrl).pathname;
    const page = await app.inject(`${path}?lang=en`);
    expect(page.body).toContain('<span class="payment-percent">(30%)</span>');
    expect(page.body).toContain("Pay with PayPal");
    expect(page.body).toContain("Complete your deposit payment on PayPal. You’ll return here to see its status.");
    const checkout = await app.inject({ method: "POST", url: `${path}/payment/paypal`, payload: { offerId, option: 0, cancellationPolicyAccepted: "1" } });
    expect(checkout.statusCode, checkout.body).toBe(303);
    expect(checkout.headers.location).toBe("https://www.sandbox.paypal.com/checkoutnow?token=ORDER");
    expect(repositories.automation.offers.get(offerId)).toMatchObject({ state: "accepted", acceptedAt: expect.any(Date) });
    const cancelledCheckout = await app.inject(`${path}/payment/paypal/cancel?lang=en`);
    expect(cancelledCheckout.headers.location).toBe(`${path}?lang=en&payment=1#payment-methods`);
    expect(repositories.automation.offers.get(offerId)?.state).toBe("accepted");
    expect([...repositories.automation.payments.values()][0]?.paidAt).toBeNull();
    expect((await app.inject({ method: "POST", url: `${path}/payment/bank`, payload: { cancellationPolicyAccepted: "1" } })).statusCode).toBe(303);
    const afterBankRequest = await app.inject(`${path}?lang=en`);
    expect(afterBankRequest.body).toContain("Pay with PayPal");
    expect(afterBankRequest.body).not.toContain("Switch to PayPal");
    expect(afterBankRequest.body).toContain('<p class="payment-deadline">Payment link available until');
    const emailMode = await app.inject({
      method: "PUT", url: `${settings}/paypal`, headers, payload: { paymentEmail: "merchant@hotel.example" },
    });
    expect(emailMode.statusCode, emailMode.body).toBe(200);
    expect(emailMode.json().data).toMatchObject({
      paypalMode: "email", paypalPaymentEmail: "merchant@hotel.example", paypal: null, paypalBusiness: { merchantId: "MERCHANT" },
    });
    expect(emailMode.body).not.toContain(input.clientSecret);
    const original = repositories.automation.offers.get(offerId)!;
    const options = original.snapshot.options as Record<string, unknown>[];
    repositories.automation.offers.set(offerId, {
      ...original, snapshot: { ...original.snapshot, options: options.map((option) => ({ ...option, cancellationPolicy: "" })) },
    });
    const oldCheckout = await app.inject(`${path}/payment/paypal/return?token=ORDER&lang=en`);
    expect(oldCheckout.headers.location).toContain("paypal=unavailable");
    expect(captured).toBe(false);
    repositories.automation.offers.set(offerId, original);
    const returned = await app.inject(`${path}/payment/paypal/return?token=ORDER&lang=en`);
    expect(returned.headers.location).toContain("paypal=paid");
    expect([...repositories.automation.payments.values()][0]).toMatchObject({ paypalCaptureId: "CAPTURE", paidAt: expect.any(Date) });
    expect(repositories.automation.offers.get(offerId)).toMatchObject({ state: "accepted", acceptedAt: expect.any(Date) });
  });

  it("closes payment and guest actions after cancellation without exposing the internal note", async () => {
    const { repositories, inquiryId, headers, offerUrl, queue } = await setup();
    const path = new URL(offerUrl).pathname;
    const url = `/v1/inquiries/${inquiryId}`;
    expect((await queue()).statusCode).toBe(202);
    expect((await app.inject({ method: "POST", url: `${url}/finalise-booking`, headers })).statusCode).toBe(200);
    const note = "Private staff note";
    const response = await app.inject({ method: "POST", url: `${url}/cancel-booking`, headers, payload: { note } });
    expect(response.json().data.inquiry).toMatchObject({ bookingCancellationNote: note, proposalLinks: null });
    expect([...repositories.automation.deliveries.values()].filter((row) => row.state === "scheduled")).toEqual([]);
    const guest = await app.inject(path);
    expect(guest.body).toContain("Cette réservation a été annulée.");
    expect(guest.body).not.toContain(note);
    expect(guest.body).not.toMatch(/payment-form|id="payment-methods"|id="booking-status-title"|<form /);
    expect((await app.inject(`${path}?lang=en`)).body).toContain("This booking has been cancelled.");
    expect((await app.inject(`${path}/preview?lang=it`)).body).toContain("Questa prenotazione è stata annullata.");
    for (const link of [path, `/proposal/payment/${path.split("/").at(-1)}`]) {
      for (const method of ["bank", "nexi", "paypal"]) {
        const action = link === path ? `${path}/payment/${method}` : `${link}/${method}`;
        expect((await app.inject({ method: "POST", url: action })).statusCode).toBe(404);
      }
    }
    expect((await queue()).statusCode).toBe(404);
    expect((await app.inject({ method: "GET", url: `${url}/share-message?channel=email`, headers })).statusCode).toBe(410);
  });

  it("opens attached payment after acceptance and renews it using the same offer URL", async () => {
    const { repositories, offerUrl, queue } = await setup(true);
    const path = new URL(offerUrl).pathname;
    expect((await app.inject(path)).body).toContain("Confirmez votre séjour");
    const previewPath = `${path}/preview?lang=en`;
    const preview = await app.inject(previewPath);
    expect(preview.body).toContain("Offer preview · Read-only");
    const methodButtons = preview.body.match(/<button\b[^>]*>\s*<span class="payment-method-icon">/g);
    expect(methodButtons).toHaveLength(1);
    expect(methodButtons?.every((button) => button.includes('type="button" disabled'))).toBe(true);
    expect(preview.body).not.toMatch(/<form\b|formaction=|guest-payment\.js/);
    expect([...repositories.automation.deliveries.values()].filter(({ kind }) => kind === "payment_link")).toEqual([]);
    const payment = [...repositories.automation.payments.values()][0]!;
    expect(payment.amountCents).toBe(7_200);
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(payment.expiresAt!);
    expect((await app.inject(path)).body).not.toContain('class="payment-form"');
    const expiredPreview = await app.inject(previewPath);
    expect(expiredPreview.body).toContain("This payment link has expired");
    expect(expiredPreview.body).not.toContain('class="payment-methods"');
    expect((await queue()).statusCode).toBe(202);
    const renewed = [...repositories.automation.deliveries.values()].filter(({ kind }) => kind === "payment_link");
    expect(renewed.map(({ payload }) => unsealPrivateValue(String(payload.urlCiphertext), env.AUTH_SECRET))).toEqual([offerUrl, offerUrl]);
    expect((await app.inject(path)).body).toContain("Confirmez votre séjour");
  });

  it("requires the accepted offer's cancellation policy before selecting any payment method", async () => {
    const policy = "Refunds for cancellations made < 48 hours before arrival are subject to a fee.";
    const { repositories, headers, offerUrl, queue } = await setup(false, policy);
    expect((await queue()).statusCode).toBe(202);
    const updated = await app.inject({
      method: "PUT", url: "/v1/offer-settings", headers, payload: { cancellationPolicy: "Updated policy for future offers." },
    });
    expect(updated.statusCode, updated.body).toBe(200);
    const path = new URL(offerUrl).pathname;
    const page = await app.inject(`${path}?lang=en`);
    expect(page.body).toContain('<script defer src="/proposal/guest-payment.js"></script>');
    const script = await app.inject("/proposal/guest-payment.js");
    expect(script.statusCode).toBe(200);
    expect(script.headers["content-type"]).toMatch(/^application\/javascript/);
    const form = page.body.match(/<form class="payment-form" method="post">([\s\S]*?)<\/form>/)?.[1];
    expect(form).toContain('role="switch" name="cancellationPolicyAccepted" value="1" autocomplete="off" required> I accept the cancellation policy');
    expect(form).toMatch(/I accept the cancellation policy<\/label>\s*<p class="payment-policy-error" id="payment-policy-required" role="alert" hidden>Accept the cancellation policy to proceed with payment\.<\/p>/);
    expect(form).toContain("<summary>Read the policies</summary>");
    expect(form).toContain(policy.replace("<", "&lt;"));
    expect(page.body).not.toContain("Updated policy for future offers.");

    const buttons = form?.match(/<button\b[^>]*>[\s\S]*?<\/button>/g);
    expect(buttons?.map((button) => button.match(/class="payment-logo-(\w+)"/)?.[1])).toEqual(["nexi"]);
    for (const method of ["bank", "nexi", "paypal"]) {
      const button = buttons?.find((html) => html.includes(`formaction="${path}/payment/${method}?lang=en"`));
      if (method === "nexi") expect(button).toContain('<svg class="payment-logo-nexi"');
      else expect(button).toBeUndefined();
      const rejected = await app.inject({ method: "POST", url: `${path}/payment/${method}` });
      expect(rejected.statusCode, rejected.body).toBe(400);
      expect(rejected.json().error.code).toBe("CANCELLATION_POLICY_NOT_ACCEPTED");
    }
    expect([...repositories.automation.payments.values()][0]).toMatchObject({
      bankRequestedAt: null, nexiRequestedAt: null, paypalOrderId: null,
    });
    for (const method of ["nexi"]) {
      const sent = await app.inject({
        method: "POST", url: `${path}/payment/${method}?lang=en`,
        headers: { "content-type": "application/x-www-form-urlencoded" }, payload: "cancellationPolicyAccepted=1",
      });
      expect(sent.statusCode, sent.body).toBe(303);
      expect(sent.headers.location).toBe(`${path}?lang=en`);
    }
    const pending = (await app.inject(`${path}?lang=en`)).body;
    expect(pending).toContain("We’ve received your request.");
    expect(pending).toMatch(/<strong class="payment-amount">€72\.00 <span class="payment-percent">\(30%\)<\/span><\/strong>\s*<\/div>\s*<div class="payment-options" id="payment-options">/);
    expect(pending).not.toContain("formaction=");
    expect(pending).not.toContain('class="payment-notice paid"');
    expect(pending).not.toContain('class="payment-action"');
    expect(pending).not.toContain('tabindex="-1" data-focus-payment');
  });

  it("blocks every payment method when the proposal has no cancellation terms", async () => {
    const { repositories, headers, offerUrl, queue } = await setup(false, "");
    expect((await app.inject({ method: "PUT", url: "/v1/hotel/payment-methods/bank-transfer", headers,
      payload: { bankTransfer: bank },
    })).statusCode).toBe(200);
    expect((await queue()).statusCode).toBe(202);
    const path = new URL(offerUrl).pathname;
    const page = await app.inject(`${path}?lang=it`);
    expect(page.body).toContain("Contatta l’hotel per conoscere le condizioni di cancellazione prima di pagare.");
    expect(page.body).not.toContain(bank.iban);
    expect(page.body).not.toContain("formaction=");
    for (const method of ["bank", "nexi", "paypal"]) {
      const blocked = await app.inject({ method: "POST", url: `${path}/payment/${method}`,
        payload: { cancellationPolicyAccepted: "1" },
      });
      expect(blocked.statusCode, blocked.body).toBe(409);
      expect(blocked.json().error.code).toBe("CANCELLATION_POLICY_UNAVAILABLE");
    }
    expect([...repositories.automation.payments.values()][0]).toMatchObject({
      bankDetailsAuthorizedAt: null, nexiRequestedAt: null, paypalOrderId: null,
    });
  });

  it("announces the inline policy error on invalid submission and clears it on acceptance", async () => {
    app = await createApp({ env, repositories: createMemoryRepositories() });
    const script = await app.inject("/proposal/guest-payment.js");
    const methods = { disabled: false };
    const consent = Object.assign(new EventTarget(), {
      checked: false, focus: vi.fn(), setAttribute: vi.fn(), removeAttribute: vi.fn(),
      closest: () => ({ querySelector: () => error }),
      form: { querySelector: (selector: string) => selector === ".payment-methods" ? methods : null },
    });
    const error = { id: "payment-policy-required", hidden: true };
    runInNewContext(script.body, {
      document: {
        querySelector: () => null,
        querySelectorAll: (selector: string) => selector === 'input[name="cancellationPolicyAccepted"]' ? [consent] : [],
      },
    });

    expect(error.hidden).toBe(true);
    expect(methods.disabled).toBe(true);
    const invalid = new Event("invalid", { cancelable: true });
    consent.dispatchEvent(invalid);
    expect(invalid.defaultPrevented).toBe(true);
    expect(error.hidden).toBe(false);
    expect(consent.setAttribute).toHaveBeenCalledWith("aria-invalid", "true");
    expect(consent.setAttribute).toHaveBeenCalledWith("aria-describedby", error.id);
    expect(consent.focus).toHaveBeenCalledOnce();

    consent.checked = true;
    consent.dispatchEvent(new Event("change"));
    expect(error.hidden).toBe(true);
    expect(methods.disabled).toBe(false);
    expect(consent.removeAttribute).toHaveBeenCalledWith("aria-invalid");
    expect(consent.removeAttribute).toHaveBeenCalledWith("aria-describedby");
    consent.checked = false;
    consent.dispatchEvent(new Event("change"));
    expect(methods.disabled).toBe(true);
  });

  it("requires consent when the accepted proposal stores cancellation terms under Guest terms", async () => {
    const policy = "Cancellation within 15 days of the arrival date: the deposit is refundable.";
    const { offerUrl } = await setup(true, "", policy);
    const path = new URL(offerUrl).pathname;
    const page = await app.inject(`${path}?payment=1&lang=en`);
    expect(page.body).toContain(`<div class="payment-policy-content"><ul class="guest-terms-list"><li>${policy}</li></ul></div>`);
    expect(page.body).toContain('role="switch" name="cancellationPolicyAccepted"');
    const rejected = await app.inject({ method: "POST", url: `${path}/payment/bank` });
    expect(rejected.statusCode, rejected.body).toBe(400);
    expect(rejected.json().error.code).toBe("CANCELLATION_POLICY_NOT_ACCEPTED");
  });

  it("uses calendar availability for every night before generating an offer with payment", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-12-08T12:00:00Z"));
    const { repositories, hotelId, roomId, headers } = await setup();
    const settings = "/v1/payment-availability-settings";
    expect((await app.inject({ url: settings, headers })).json().data.rule.enabled).toBe(false);
    const saved = await app.inject({ method: "PUT", url: settings, headers, payload: { enabled: true } });
    expect(saved.statusCode, saved.body).toBe(200);
    expect(saved.json().data.rule).toMatchObject({ enabled: true });
    const rates = ["BB", "HB"].map((mealPlan) => app.inject({ method: "POST", url: `/v1/rooms/${roomId}/rates`, headers,
      payload: { planCode: "standard", planName: "Standard", mealPlan, start: "2027-01-01", endInclusive: "2027-02-01",
        nightlyBaseCents: 12_000, minNights: mealPlan === "HB" ? 2 : 1 } }));
    for (const rate of await Promise.all(rates)) expect(rate.statusCode, rate.body).toBe(201);
    await repositories.roomAvailability.update(hotelId, {
      roomId, start: "2027-01-18", endExclusive: "2027-01-19", availableCount: 0,
    });
    const generated = (overrides: object) => app.inject({
      method: "POST", url: "/v1/inquiries", headers: { ...headers, "idempotency-key": randomUUID() },
      payload: { guest: { name: "Marie", email: "guest@example.com", phone: "+33612345678", language: "fr-FR" },
        checkIn: "2027-01-12", checkOut: "2027-01-13", occupancy: { adults: 2, childAges: [] },
        mealPlan: "BB", note: "", sendOffer: true, ...overrides },
    });
    for (const [overrides, dates] of [
      [{ checkIn: "2027-01-11" }, [["2027-01-08", "2027-01-10"], ["2027-01-13", "2027-01-15"]]],
      [{ checkIn: "2027-01-17", checkOut: "2027-01-19" }, [["2027-01-15", "2027-01-17"], ["2027-01-19", "2027-01-21"]]],
    ] as const) {
      const request = await generated(overrides);
      expect(request.statusCode, request.body).toBe(201);
      expect(request.json().data).toMatchObject({ automated: true, deliveriesScheduled: 2, attentionReason: null });
      const { inquiryId, proposalUrl } = request.json().data;
      const proposals = [...repositories.automation.offers.values()].filter((offer) => offer.inquiryId === inquiryId);
      expect(proposals).toHaveLength(1);
      expect(proposals[0]?.snapshot).toMatchObject({ kind: "alternative_stays", options: dates.map(([checkIn, checkOut]) =>
        ({ checkIn, checkOut, mealPlan: "BB", totalCents: 24_000, attachPayment: true })) });
      const page = await app.inject(new URL(proposalUrl).pathname);
      expect(page.body).toContain("Autres dates de séjour");
      expect(page.body).toContain("aucune chambre");
    }
    const minimumStay = await generated({ mealPlan: "HB" });
    expect(minimumStay.statusCode, minimumStay.body).toBe(201);
    const { inquiryId: minimumStayId } = minimumStay.json().data;
    const minimumStayOffer = [...repositories.automation.offers.values()].find(({ inquiryId }) => inquiryId === minimumStayId);
    expect(minimumStayOffer?.snapshot).toMatchObject({
      kind: "alternative_stays", alternativeForDateRules: true,
      options: [{ checkIn: "2027-01-12", checkOut: "2027-01-14", mealPlan: "HB", attachPayment: true }],
    });
    for (const { overrides, attentionReason, automaticOfferIssues } of [
      { overrides: { occupancy: { adults: 3, childAges: [] } }, attentionReason: "no_matching_room",
        automaticOfferIssues: [{ type: "room_capacity" }] },
      { overrides: { checkIn: "2027-01-31", checkOut: "2027-02-03" }, attentionReason: "missing_rate",
        automaticOfferIssues: [{ type: "gap", date: "2027-02-02" }] },
    ]) {
      const request = await generated(overrides);
      expect(request.statusCode, request.body).toBe(201);
      const { inquiryId, proposalUrl } = request.json().data;
      expect(request.json().data).toMatchObject({ automated: false, attentionReason });
      expect(proposalUrl).toBeUndefined();
      expect(request.json().data.automaticOfferIssues).toBeUndefined();
      const staff = await app.inject({ url: `/v1/inquiries/${inquiryId}`, headers });
      expect(staff.statusCode, staff.body).toBe(200);
      expect(staff.json().data.inquiry).toMatchObject({ workflowState: "needs_attention", attentionReason, automaticOfferIssues });
    }
    for (const overrides of [
      {}, // Same-day turnover after the existing stay.
      { checkIn: "2027-01-13", checkOut: "2027-01-18", mealPlan: "HB" }, // A block on checkout day is fine.
    ]) {
      const offer = await generated(overrides);
      expect(offer.statusCode, offer.body).toBe(201);
      const { proposalUrl, inquiryId } = offer.json().data;
      const path = new URL(proposalUrl).pathname;
      const versionId = repositories.automation.inquiries.get(inquiryId)?.currentOfferId;
      expect((await app.inject(path)).body).not.toContain('id="payment-methods"');
      const accepted = await app.inject({ method: "POST", url: `${path}/accept`, payload: { option: 0, offerId: versionId } });
      expect(accepted.statusCode, accepted.body).toBe(303);
      expect((await app.inject(path)).body).toContain("Confirmez votre séjour");
    }
  });

  it.each([false, true])("uses the chosen deposit and sends the hotel its Nexi notice with migration testing set to %s", async (enabled) => {
    const { repositories, inquiryId, hotelId, headers, queue, depositLink, offerUrl, alternative, alternativeUrl } = await setup();
    const testingEmail = "redirect@example.com";
    const testingPhone = "+393331112233";
    const acceptedPath = new URL(offerUrl).pathname;
    expect((await app.inject(acceptedPath)).body).not.toContain('id="payment-methods"');
    expect((await app.inject({ method: "POST", url: `${acceptedPath}/payment/bank` })).statusCode).toBe(404);
    expect((await app.inject({ method: "POST", url: depositLink })).statusCode).toBe(401);
    const [first, second] = await Promise.all([queue(), queue()]);
    expect(first.statusCode, first.body).toBe(202);
    expect(second.statusCode, second.body).toBe(202);
    expect(first.json().data.channels).toEqual(["email", "whatsapp"]);
    const jobs = [...repositories.automation.deliveries.values()].filter((row) => row.kind === "payment_link");
    expect(jobs).toHaveLength(2);
    expect(jobs.map((job) => job.payload.amountCents)).toEqual([7_200, 7_200]);
    const paymentUrl = unsealPrivateValue(String(jobs[0]?.payload.urlCiphertext), env.AUTH_SECRET);
    expect(unsealPrivateValue(String(jobs[1]?.payload.urlCiphertext), env.AUTH_SECRET)).toBe(paymentUrl);
    expect(paymentUrl).toBe(offerUrl);
    const path = new URL(paymentUrl).pathname;
    const alternativePath = new URL(alternativeUrl).pathname;
    expect(alternative.state).toBe("expired");
    expect((await app.inject(alternativePath)).body).not.toContain('id="payment-methods"');
    for (const method of ["bank", "nexi", "paypal"]) {
      expect((await app.inject({ method: "POST", url: `${alternativePath}/payment/${method}` })).statusCode).toBe(404);
    }
    const losingAccept = await app.inject({ method: "POST", url: `/v1/public/offers/${alternativePath.split("/").at(-1)}/accept`,
      payload: { offerId: alternative.id, option: 0 } });
    expect(losingAccept.statusCode).toBe(410);
    const guestPage = await app.inject(path);
    expect(guestPage.statusCode, guestPage.body).toBe(200);
    expect(guestPage.headers["referrer-policy"]).toBe("no-referrer");
    expect(guestPage.body).toContain('<html lang="fr">');
    expect(guestPage.body).not.toContain('class="bank-transfer-details"');
    expect(guestPage.body).toContain("Nexi");
    expect(guestPage.body).toContain("72,00");
    expect(guestPage.body).toContain('<a class="guest-page-brand" href="https://hotel.example/stay"');
    expect(guestPage.body).toContain('<img class="guest-page-logo" src="https://hotel.example/logo.png"');
    expect(guestPage.body).toContain("img-src 'self' https:");
    expect(guestPage.body).toMatch(/<section class="option-card accepted-stay"[\s\S]*?<section class="payment-controls"[\s\S]*?class="hotel-contact-footer"/);
    expect(guestPage.body).toContain('<a class="payment-action" href="#payment-methods" aria-controls="payment-options">Confirmez votre séjour</a>');
    expect(guestPage.body).toMatch(/<fieldset class="payment-methods"[^>]*>\s*<button[^>]+\/nexi[\s\S]*?<\/fieldset>/);
    expect(guestPage.body).toContain("Offer one");
    expect(guestPage.body).not.toContain("Offer two");
    expect(guestPage.body).toContain('href="?lang=fr" lang="fr" hreflang="fr" aria-current="true"');
    expect((await app.inject(`${path}?payment=1`)).body).toContain('tabindex="-1" data-focus-payment>');

    const translated = await app.inject(`${path}?lang=it-IT&paypal=pending`);
    expect(translated.body).toContain('<html lang="it">');
    expect(translated.body).toContain('href="?lang=fr&amp;paypal=pending"');
    expect(translated.body).toContain("PayPal sta verificando il pagamento");
    expect(translated.body).not.toContain("/payment/bank");
    const requested = await app.inject({ method: "POST", url: `${path}/payment/bank?lang=it`, payload: { cancellationPolicyAccepted: "1" } });
    expect(requested.headers.location).toBe(`${path}?lang=it&payment=1#payment-methods`);
    expect((await app.inject(`${path}/payment/paypal/cancel?lang=it`)).headers.location).toBe(`${path}?lang=it&payment=1#payment-methods`);

    for (const method of ["bank", "bank", "nexi", "nexi"]) {
      const result = await app.inject({ method: "POST", url: `${path}/payment/${method}`, payload: { cancellationPolicyAccepted: "1" } });
      expect(result.statusCode, result.body).toBe(303);
    }
    const notices = [...repositories.automation.deliveries.values()].filter((row) => row.kind === "hotel_payment_notice");
    expect(notices.map(({ recipient, payload }) => [recipient, payload.method])).toEqual([["team@hotel.example", "nexi"]]);
    const acknowledgements = [...repositories.automation.deliveries.values()].filter((row) => row.kind === "bank_transfer_confirmation");
    expect(acknowledgements).toEqual([]);
    expect((await app.inject(path)).body).toContain("Demande envoyée à l’hôtel.");
    expect((await app.inject(`${path}?lang=en`)).body).toContain("We’ll send you instructions to complete your payment.");

    const now = new Date();
    const savedRedirects = await app.inject({ method: "PUT", url: "/v1/hotel/migration-testing", headers,
      payload: { enabled, email: testingEmail, phone: testingPhone } });
    expect(savedRedirects.statusCode, savedRedirects.body).toBe(200);
    await repositories.channels.activateMailConnectionForHotel({
      hotelId, kind: "google", metadata: { senderEmail: "bookings@hotel.example" }, lastCheckedAt: now, lastErrorCode: null,
      encryptedCredentials: sealPrivateValue(JSON.stringify({ accessToken: "access", refreshToken: "refresh", accessTokenExpiresAt: "2030-01-01T00:00:00Z" }), env.AUTH_SECRET),
    });
    repositories.channels.connections.set(`${hotelId}:waha`, {
      id: randomUUID(), hotelId, kind: "waha", state: "connected", metadata: { baseUrl: "https://waha.example", sessionName: "hotel" },
      encryptedCredentials: sealPrivateValue(JSON.stringify({ apiKey: "token" }), env.AUTH_SECRET),
      lastCheckedAt: now, lastErrorCode: null, createdAt: now, updatedAt: now,
    });
    const transport = vi.fn(async (url: string | URL, _request?: RequestInit) =>
      String(url).includes("/api/contacts/check-exists")
        ? Response.json({ numberExists: true, chatId: "33612345678@c.us" })
        : Response.json({ id: "sent" }));
    const worker = new DeliveryWorker(repositories.deliveryWorker, repositories.channels, env.AUTH_SECRET,
      { GOOGLE_CLIENT_ID: "id", GOOGLE_CLIENT_SECRET: "secret", GOOGLE_REDIRECT_URI: "https://offers.example/oauth" },
      new GoogleProvider(transport), new WahaProvider(transport));
    const status = async () => (await app.inject({ method: "GET", url: `/v1/inquiries/${inquiryId}`, headers })).json().data.inquiry;
    expect(await status()).toMatchObject({
      workflowState: "requires_confirmation", paymentLinkSentAt: null,
      paymentLinkChannels: { email: "scheduled", whatsapp: "scheduled" },
    });
    const firstSendAt = new Date(now.getTime() + 1_000);
    const emailJob = jobs.find(({ channel }) => channel === "email")!;
    const whatsappJob = jobs.find(({ channel }) => channel === "whatsapp")!;
    const legacyId = randomUUID();
    repositories.automation.deliveries.set(legacyId, {
      ...emailJob, id: legacyId, kind: "bank_transfer_confirmation",
      idempotencyKey: `legacy-bank-confirmation:${legacyId}`,
      payload: {
        amountCents: emailJob.payload.amountCents,
        currency: emailJob.payload.currency,
        paymentUrlCiphertext: emailJob.payload.urlCiphertext,
      },
    });
    repositories.automation.deliveries.set(whatsappJob.id, {
      ...whatsappJob, nextAttemptAt: new Date(firstSendAt.getTime() + 60_000),
    });
    while (repositories.automation.deliveries.get(emailJob.id)?.state === "scheduled" && await worker.processNext(firstSendAt)) { /* Process the first channel. */ }
    expect(await status()).toMatchObject({
      workflowState: "payment_link_sent", paymentLinkSentAt: firstSendAt.toISOString(),
      paymentLinkChannels: { email: "provider_accepted", whatsapp: "scheduled" },
    });
    while (await worker.processNext(new Date(firstSendAt.getTime() + 60_000))) { /* Drain test outbox. */ }
    expect(repositories.automation.deliveries.get(legacyId)).toMatchObject({ state: "cancelled", attemptCount: 0 });
    const delivered = await status();
    expect(delivered).toMatchObject({
      workflowState: "payment_link_sent", paymentLinkChannels: { email: "provider_accepted", whatsapp: "provider_accepted" },
      paymentLinkSentAt: firstSendAt.toISOString(),
      bankTransferRequestedAt: null, nexiRequestedAt: expect.any(String), depositPaidAt: null,
    });
    const [history, empty] = delivered.proposals.map(({ messageHistory }: { messageHistory: unknown[] }) => messageHistory)
      .sort((a: unknown[], b: unknown[]) => b.length - a.length);
    expect(empty).toEqual([]);
    expect(history).toEqual(expect.arrayContaining([
      expect.objectContaining({ subject: "Acompte pour votre séjour — Hotel Payment", recipient: enabled ? testingEmail : "guest@example.com",
        template: { channel: "email", kind: "payment_link", language: "fr" } }),
      expect.objectContaining({ recipient: enabled ? testingPhone : "+33612345678", template: { channel: "whatsapp", kind: "payment_link", language: "fr" } }),
    ]));
    const emails = transport.mock.calls
      .filter(([url]) => String(url).includes("gmail"))
      .map(([, request]) => decodeGmailMessage(JSON.parse(String(request?.body)).raw));
    const guestEmail = emails.find(({ html }) => html.includes("Acompte pour votre séjour") && html.includes(paymentUrl));
    const hotelEmail = emails.find(({ headers }) => headers.includes("To: team@hotel.example"));
    const email = guestEmail?.html;
    expect(guestEmail?.headers).toContain(`To: ${enabled ? testingEmail : "guest@example.com"}`);
    expect(hotelEmail?.headers).toContain(`Reply-To: ${enabled ? testingEmail : "guest@example.com"}`);
    const checkoutUrl = `${paymentUrl}?payment=1#payment-methods`;
    expect(email?.replaceAll("\u200B", "")).toContain("bookings@hotel.example");
    expect(email).not.toMatch(/janvier 2027|Lien de paiement valable jusqu’au|72,00/);
    expect(email?.replace(/<[^>]*>/g, "")).not.toContain(`#${delivered.reservationNumber}`);
    expect(email?.match(/href="[^"]*"/g)).toEqual([`href="${checkoutUrl}"`]);
    const confirmation = emails.find(({ html }) => html.includes("Demande de virement reçue"));
    expect(confirmation).toBeUndefined();
    const whatsapp = transport.mock.calls.find(([url]) => String(url).endsWith("/api/sendText"));
    const whatsappText = JSON.parse(String(whatsapp?.[1]?.body)).text;
    expect(whatsappText).toContain(checkoutUrl);
    expect(whatsappText).not.toMatch(/janvier 2027|Lien de paiement valable jusqu’au|72,00/);
    const lookup = transport.mock.calls.find(([url]) => String(url).includes("/api/contacts/check-exists"));
    expect(new URL(String(lookup?.[0])).searchParams.get("phone")).toBe((enabled ? testingPhone : "+33612345678").slice(1));
  });

  it("expires payment links, renders their contact details and renews them with the current hotel duration", async () => {
    const { repositories, hotelId, inquiryId, headers, queue } = await setup();
    await repositories.channels.activateMailConnectionForHotel({
      hotelId, kind: "smtp", encryptedCredentials: "stored-credentials",
      metadata: { senderEmail: "bookings@hotel.example" }, lastCheckedAt: new Date(), lastErrorCode: null,
    });
    const save = (paymentLinkHours: number) => app.inject({
      method: "PUT", url: "/v1/expiration-settings", headers, payload: { paymentLinkHours },
    });
    expect((await save(24)).statusCode).toBe(200);
    expect((await queue()).statusCode).toBe(202);
    const payment = [...repositories.automation.payments.values()][0]!;
    const job = [...repositories.automation.deliveries.values()].find(({ kind }) => kind === "payment_link")!;
    repositories.automation.deliveries.set(job.id, { ...job, state: "provider_accepted", processedAt: job.createdAt });
    expect(payment.expiresAt!.getTime() - job.createdAt.getTime()).toBe(24 * 3_600_000);
    const path = new URL(unsealPrivateValue(String(job.payload.urlCiphertext), env.AUTH_SECRET)).pathname;

    vi.useFakeTimers({ toFake: ["Date"] });
    try {
      vi.setSystemTime(payment.expiresAt!);
      const expired = await app.inject(`${path}?lang=en`);
      expect(expired.statusCode).toBe(200);
      expect(expired.body).toContain("This payment link has expired.");
      expect(expired.body).toContain('<strong class="payment-amount">€72.00</strong>');
      expect(expired.body).toContain('href="mailto:bookings@hotel.example"');
      expect(expired.body).not.toContain("team@hotel.example");
      expect(expired.body).not.toContain('method="post"');
      expect((await app.inject({ method: "POST", url: `${path}/payment/nexi` })).headers.location).toBe(`${path}?payment=1#payment-methods`);
      expect(repositories.automation.payments.get(payment.id)?.nexiRequestedAt).toBeNull();
      expect((await save(12)).statusCode).toBe(200);
      expect((await queue()).statusCode).toBe(202);
      expect(repositories.automation.payments.get(payment.id)?.expiresAt?.getTime()).toBe(Date.now() + 12 * 3_600_000);
      expect((await app.inject(path)).statusCode).toBe(200);
      const inquiry = (await app.inject({ url: `/v1/inquiries/${inquiryId}`, headers })).json().data.inquiry;
      expect(inquiry.paymentLinkExpiresAt).toBe(repositories.automation.payments.get(payment.id)?.expiresAt?.toISOString());
      expect(repositories.automation.deliveries.get(job.id)?.state).toBe("scheduled");
      expect(inquiry.proposals.flatMap(({ messageHistory }: { messageHistory: unknown[] }) => messageHistory)).toEqual([
        expect.objectContaining({ sentAt: job.createdAt.toISOString(), recipient: job.recipient,
          template: { kind: "payment_link", channel: job.channel, language: "fr" } }),
      ]);
    } finally {
      vi.useRealTimers();
    }
  });

  it("redirects previously issued payment URLs to the accepted offer and requires consent on the standalone page", async () => {
    const policy = "Cancellations made on arrival are non-refundable.";
    const { repositories, queue, offerUrl, headers } = await setup(false, policy);
    expect((await app.inject({ method: "PUT", url: "/v1/hotel/payment-methods/bank-transfer", headers,
      payload: { bankTransfer: bank },
    })).statusCode).toBe(200);
    expect((await queue()).statusCode).toBe(202);
    const payment = [...repositories.automation.payments.values()][0]!;
    const legacy = createPublicToken();
    repositories.automation.payments.set(payment.id, { ...payment, tokenHash: hashPublicToken(legacy) });
    const offerPath = new URL(offerUrl).pathname;
    const oldPath = `/proposal/payment/${legacy}`;
    const oldLink = await app.inject(`${oldPath}?lang=it`);
    expect(oldLink.statusCode).toBe(303);
    expect(oldLink.headers.location).toBe(`${offerPath}?lang=it&payment=1#payment-methods`);
    const cancel = await app.inject(`${oldPath}/paypal/cancel?lang=fr`);
    expect(cancel.headers.location).toBe(`${offerPath}?lang=fr&payment=1#payment-methods`);
    expect((await app.inject(offerPath)).body).toContain("Confirmez votre séjour");

    const accepted = repositories.automation.offers.get(payment.offerVersionId)!;
    repositories.automation.offers.set(accepted.id, { ...accepted, proposalUrlCiphertext: null });
    for (const [id, delivery] of repositories.automation.deliveries) {
      if (delivery.kind === "offer" && delivery.offerVersionId === accepted.id) repositories.automation.deliveries.delete(id);
    }
    const standalone = await app.inject(`${oldPath}?lang=it`);
    expect(standalone.statusCode, standalone.body).toBe(200);
    expect(standalone.body).toContain("Accetto le condizioni di cancellazione");
    expect(standalone.body).toContain('role="alert" hidden>Accetti le condizioni di cancellazione per procedere con il pagamento.</p>');
    expect(standalone.body).toContain(policy);
    expect(standalone.body).not.toContain(bank.iban);
    expect((await app.inject({ method: "POST", url: `${oldPath}/bank` })).statusCode).toBe(400);
    const selected = await app.inject({ method: "POST", url: `${oldPath}/bank?lang=it`,
      payload: { cancellationPolicyAccepted: "1" },
    });
    expect(selected.headers.location).toBe(`${oldPath}?lang=it&payment=1#payment-methods`);
    expect((await app.inject(selected.headers.location!)).body).toContain(bank.iban);
    expect((await app.inject({ method: "POST", url: `${oldPath}/nexi` })).statusCode).toBe(400);
    expect((await app.inject({ method: "POST", url: `${oldPath}/nexi`,
      headers: { "content-type": "application/x-www-form-urlencoded" }, payload: "cancellationPolicyAccepted=1",
    })).headers.location).toBe(oldPath);
  });

  it("keeps the existing mark-as-sent action manual", async () => {
    const { repositories, inquiryId, headers, queue } = await setup();
    const marked = await app.inject({ method: "POST", url: `/v1/inquiries/${inquiryId}/payment-link-sent`, headers });
    expect(marked.statusCode, marked.body).toBe(200);
    expect(marked.json().data.paymentLinkSentAt).toEqual(expect.any(String));
    expect((await queue()).statusCode).toBe(409);
    expect([...repositories.automation.deliveries.values()].some((row) => row.kind === "payment_link")).toBe(false);
  });

  it("captures from a verified PayPal webhook and records payment only for the matching completed capture", async () => {
    const { repositories, hotelId, inquiryId, headers, queue } = await setup(false, "Cancellations on arrival are non-refundable.");
    const queued = await queue();
    expect(queued.statusCode, queued.body).toBe(202);
    const payment = [...repositories.automation.payments.values()][0]!;
    const paymentJob = [...repositories.automation.deliveries.values()].find(({ kind }) => kind === "payment_link")!;
    const path = new URL(unsealPrivateValue(String(paymentJob.payload.urlCiphertext), env.AUTH_SECRET)).pathname;
    const webhook = `/v1/public/paypal/${hotelId}/webhook`;
    let signatureValid = false;
    let merchantId = "MERCHANT";
    let orderStatus = "APPROVED";
    let captureStatus = "PENDING";
    const requestedAmount = { currency_code: "EUR", value: "72.00" };
    let capturedAmount = requestedAmount;
    const providerFetch = vi.fn(async (input: string | URL, request?: RequestInit) => {
      const url = new URL(input);
      if (url.pathname === "/v1/oauth2/token") return Response.json({ access_token: "mock", expires_in: 1000 });
      if (url.pathname === "/v1/notifications/verify-webhook-signature") {
        expect(JSON.parse(String(request?.body))).toMatchObject({ webhook_id: "WEBHOOK1", transmission_sig: "signature" });
        return Response.json({ verification_status: signatureValid ? "SUCCESS" : "FAILURE" });
      }
      if (url.pathname === "/v2/checkout/orders" && request?.method === "POST") {
        expect(JSON.parse(String(request.body))).toMatchObject({
          intent: "CAPTURE", purchase_units: [{ reference_id: payment.id, amount: requestedAmount }],
          payment_source: { paypal: { experience_context: {
            brand_name: "Hotel Payment", locale: "it",
            return_url: `https://offers.example${path}/payment/paypal/return?lang=it`,
            cancel_url: `https://offers.example${path}/payment/paypal/cancel?lang=it`,
          } } },
        });
        expect(new Headers(request.headers).get("paypal-request-id")).toBe(`create-${payment.id}-1`);
        return Response.json({ id: "ORDER111", links: [{ rel: "payer-action", href: "https://www.sandbox.paypal.com/checkoutnow?token=ORDER111" }] });
      }
      if (url.pathname === "/v2/checkout/orders/ORDER111/capture") {
        expect(new Headers(request?.headers).get("paypal-request-id")).toBe(`capture-${payment.id}-1`);
        orderStatus = "COMPLETED";
        return Response.json({ id: "ORDER111", status: orderStatus });
      }
      if (url.pathname === "/v2/checkout/orders/ORDER111") return Response.json({
        id: "ORDER111", status: orderStatus,
        purchase_units: [{ reference_id: payment.id, payee: { merchant_id: merchantId }, amount: requestedAmount,
          payments: { captures: orderStatus === "COMPLETED" ? [{ id: "CAPTURE111", status: captureStatus, amount: capturedAmount }] : [] } }],
      });
      throw new Error(`Unexpected fixture endpoint: ${url.pathname}`);
    });
    await app.close();
    app = await createApp({
      env: { ...env, PAYPAL_CONNECTIONS: { [hotelId]: {
        environment: "sandbox", merchantId: "MERCHANT", clientId: "client", clientSecret: "secret", webhookId: "WEBHOOK1",
      } } }, repositories, providerFetch,
    });
    expect((await app.inject({ method: "POST", url: `${path}/payment/paypal?lang=it`,
      payload: { cancellationPolicyAccepted: "0" },
    })).statusCode).toBe(400);
    expect(providerFetch).not.toHaveBeenCalled();
    const start = await app.inject({ method: "POST", url: `${path}/payment/paypal?lang=it`,
      headers: { "content-type": "application/x-www-form-urlencoded" }, payload: "cancellationPolicyAccepted=1",
    });
    expect(start.headers.location).toBe("https://www.sandbox.paypal.com/checkoutnow?token=ORDER111");
    const incorrectReturn = await app.inject(`${path}/payment/paypal/return?lang=it&token=WRONG`);
    expect(incorrectReturn.headers.location).toBe(`${path}?paypal=cancelled&lang=it&payment=1#payment-methods`);
    const send = (event: object) => app.inject({ method: "POST", url: webhook, headers: header, payload: event });
    const approved = { event_type: "CHECKOUT.ORDER.APPROVED", resource: { id: "ORDER111" } };
    expect((await send(approved)).statusCode).toBe(400);
    signatureValid = true;
    merchantId = "WRONG";
    expect((await send(approved)).statusCode).toBe(502);
    merchantId = "MERCHANT";
    expect((await send(approved)).statusCode).toBe(204);
    expect(repositories.automation.payments.get(payment.id)?.paidAt).toBeNull();
    captureStatus = "COMPLETED";
    const complete = { event_type: "PAYMENT.CAPTURE.COMPLETED", resource: { id: "CAPTURE111", supplementary_data: { related_ids: { order_id: "ORDER111" } } } };
    capturedAmount = { ...requestedAmount, value: "0.01" };
    expect((await send(complete)).statusCode).toBe(502);
    expect(repositories.automation.payments.get(payment.id)?.paidAt).toBeNull();
    capturedAmount = requestedAmount;
    expect((await send(complete)).statusCode).toBe(204);
    const paid = repositories.automation.payments.get(payment.id)?.paidAt;
    expect(paid).toBeInstanceOf(Date);
    expect((await send(complete)).statusCode).toBe(204);
    expect(repositories.automation.payments.get(payment.id)?.paidAt).toEqual(paid);
    expect(providerFetch.mock.calls.filter(([url]) => String(url).endsWith("/capture"))).toHaveLength(1);
    expect((await app.inject(path)).body).toContain("Acompte payé");
    const italian = (await app.inject(`${path}?lang=it`)).body;
    expect(italian).toMatch(/<h2 id="payment-title">Pagamento riuscito<\/h2><strong class="payment-amount">72,00\s€<\/strong>/);
    expect(italian).toMatch(/<p class="payment-balance"><strong>Da pagare il giorno del check-in<\/strong><strong class="payment-amount">168,00\s€<\/strong><\/p>/);
    expect(italian).not.toMatch(/class="payment-(form|rows|action)"/);
    expect((await app.inject(`${path}?lang=en`)).body).toContain('<h2 id="payment-title">Paid successfully</h2>');
    const paidPreview = await app.inject(`${path}/preview?lang=en`);
    expect(paidPreview.body).toContain('<h2 id="payment-title">Paid successfully</h2>');
    expect(paidPreview.body).not.toContain('class="payment-methods"');
    const staffView = await app.inject({ method: "GET", url: `/v1/inquiries/${inquiryId}`, headers });
    expect(staffView.json().data.inquiry).toMatchObject({ depositPaidAt: paid!.toISOString(), bookingFinalisedAt: null });
    const schedule = async () => (await app.inject({
      method: "GET", url: "/v1/reservation-schedule?start=2027-01-10&endExclusive=2027-01-13", headers,
    })).json().data.stays;
    expect(await schedule()).toEqual([]);
    expect((await app.inject({ method: "POST", url: `/v1/inquiries/${inquiryId}/finalise-booking`, headers })).statusCode).toBe(200);
    expect(await schedule()).toMatchObject([{ id: inquiryId }]);
    const cancelled = await app.inject({ method: "POST", url: `/v1/inquiries/${inquiryId}/cancel-booking`, headers, payload: { note: "Guest called" } });
    expect(cancelled.json().data.inquiry).toMatchObject({ workflowState: "booking_cancelled", depositPaidAt: paid!.toISOString() });
    expect(await schedule()).toEqual([]);
  });
});
