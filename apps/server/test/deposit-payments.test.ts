import { randomUUID } from "node:crypto";
import type { FastifyInstance } from "fastify";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createApp } from "../src/app.js";
import { sealPrivateValue, unsealPrivateValue } from "../src/lib/public-token.js";
import { GoogleProvider } from "../src/providers/google.js";
import { WahaProvider } from "../src/providers/waha.js";
import { DeliveryWorker } from "../src/services/delivery-worker.js";
import { decodeGmailMessage } from "./helpers/gmail-message.js";
import { createMemoryRepositories } from "./helpers/memory-repositories.js";

const env = { AUTH_SECRET: "payment-link-test-secret-at-least-32-characters", PUBLIC_BASE_URL: "https://offers.example", SESSION_TTL_DAYS: 30, corsOrigins: [] };
const header = {
  "paypal-auth-algo": "SHA256withRSA", "paypal-cert-url": "https://api-m.sandbox.paypal.com/cert",
  "paypal-transmission-id": "transmission", "paypal-transmission-sig": "signature", "paypal-transmission-time": "2026-12-07T10:00:00Z",
};

describe("deposit payment links", () => {
  let app: FastifyInstance;
  afterEach(async () => { await app?.close(); });

  async function setup() {
    const repositories = createMemoryRepositories();
    app = await createApp({ env, repositories });
    const registration = await app.inject({
      method: "POST", url: "/v1/auth/register", payload: { email: "staff@example.com", password: "a-strong-password", displayName: "Staff" },
    });
    expect(registration.statusCode, registration.body).toBe(201);
    const headers = { authorization: `Bearer ${registration.json().data.accessToken}` };
    const hotel = await app.inject({
      method: "POST", url: "/v1/hotel", headers, payload: { name: "Hotel Payment", city: "Firenze", email: "team@hotel.example", phone: "+39055123456",
        website: "https://hotel.example/stay", logoUrl: "https://hotel.example/logo.png" },
    });
    expect(hotel.statusCode, hotel.body).toBe(201);
    const hotelId: string = hotel.json().data.hotel.id;
    const room = await app.inject({
      method: "POST", url: "/v1/rooms", headers, payload: { name: "Double room", maxAdults: 2, maxChildren: 0, maxGuests: 2, beds: [], amenities: [], photoUrls: [] },
    });
    expect(room.statusCode, room.body).toBe(201);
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
        { roomId: room.json().data.room.id, planName: "Offer one", totalCents: 24_000, depositPercent: 30 },
        { roomId: room.json().data.room.id, planName: "Offer two", totalCents: 20_000, depositPercent: 20 },
      ] },
    });
    expect(offered.statusCode, offered.body).toBe(201);
    const offerId = offered.json().data.inquiry.offers[0].proposalVersionId;
    const delivery = [...repositories.automation.deliveries.values()].find((row) => row.kind === "offer" && row.offerVersionId === offerId)!;
    const offerUrl = unsealPrivateValue(String(delivery.payload.proposalUrlCiphertext), env.AUTH_SECRET);
    const offerToken = offerUrl.split("/").at(-1);
    expect((await app.inject({ method: "POST", url: depositLink, headers })).statusCode).toBe(404);
    const accepted = await app.inject({ method: "POST", url: `/proposal/${offerToken}/accept`, payload: { option: 0, offerId } });
    expect(accepted.statusCode, accepted.body).toBe(303);
    const queue = () => app.inject({ method: "POST", url: depositLink, headers });
    return { repositories, inquiryId, hotelId, headers, queue, depositLink, offerUrl };
  }

  it("uses the chosen deposit in both delivered messages and persists each manual method once", async () => {
    const { repositories, inquiryId, hotelId, headers, queue, depositLink, offerUrl } = await setup();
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
    const path = new URL(paymentUrl).pathname;
    const guestPage = await app.inject(path);
    expect(guestPage.statusCode, guestPage.body).toBe(200);
    expect(guestPage.headers["referrer-policy"]).toBe("no-referrer");
    expect(guestPage.body).toContain('<html lang="fr">');
    expect(guestPage.body).toContain("Virement bancaire");
    expect(guestPage.body).toContain("Nexi");
    expect(guestPage.body).toContain("72,00");
    expect(guestPage.body).toContain('<a class="guest-page-brand" href="https://hotel.example/stay"');
    expect(guestPage.body).toContain('<img class="guest-page-logo" src="https://hotel.example/logo.png"');
    expect(guestPage.headers["content-security-policy"]).toContain("img-src 'self' https:");
    expect(guestPage.body).toContain('href="?lang=fr" lang="fr" hreflang="fr" aria-current="true"');

    const translated = await app.inject(`${path}?lang=it-IT&paypal=pending`);
    expect(translated.body).toContain('<html lang="it">');
    expect(translated.body).toContain('href="?lang=fr&amp;paypal=pending"');
    expect(translated.body).toContain(`action="${path}/bank?lang=it"`);
    const requested = await app.inject({ method: "POST", url: `${path}/bank?lang=it` });
    expect(requested.headers.location).toBe(`${path}?lang=it`);
    expect((await app.inject(`${path}/paypal/cancel?lang=it`)).headers.location).toBe(`${path}?lang=it`);

    for (const method of ["bank", "bank", "nexi", "nexi"]) {
      const result = await app.inject({ method: "POST", url: `${path}/${method}` });
      expect(result.statusCode, result.body).toBe(303);
    }
    const notices = [...repositories.automation.deliveries.values()].filter((row) => row.kind === "hotel_payment_notice");
    expect(notices.map(({ recipient, payload }) => [recipient, payload.method])).toEqual([["team@hotel.example", "bank"], ["team@hotel.example", "nexi"]]);
    const acknowledgements = [...repositories.automation.deliveries.values()].filter((row) => row.kind === "bank_transfer_confirmation");
    expect(acknowledgements.map(({ channel, recipient }) => [channel, recipient])).toEqual([["email", "guest@example.com"]]);
    expect((await app.inject(path)).body).toContain("Demande envoyée à l’hôtel.");

    const now = new Date();
    await repositories.channels.activateMailConnectionForHotel({
      hotelId, kind: "google", metadata: {}, lastCheckedAt: now, lastErrorCode: null,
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
    expect((await status()).paymentLinkSentAt).toBeNull();
    while (await worker.processNext(new Date(now.getTime() + 1_000))) { /* Drain test outbox. */ }
    const delivered = await status();
    expect(delivered).toMatchObject({
      workflowState: "payment_link_sent", paymentLinkChannels: { email: "provider_accepted", whatsapp: "provider_accepted" },
      bankTransferRequestedAt: expect.any(String), nexiRequestedAt: expect.any(String), depositPaidAt: null,
    });
    const [history, empty] = delivered.proposals.map(({ messageHistory }: { messageHistory: unknown[] }) => messageHistory)
      .sort((a: unknown[], b: unknown[]) => b.length - a.length);
    expect(empty).toEqual([]);
    expect(history).toEqual(expect.arrayContaining([
      expect.objectContaining({ subject: "Lien de paiement — Hotel Payment", recipient: "guest@example.com",
        template: { channel: "email", kind: "payment_link", language: "fr" } }),
      expect.objectContaining({ recipient: "+33612345678", template: { channel: "whatsapp", kind: "payment_link", language: "fr" } }),
      expect.objectContaining({ template: { channel: "email", kind: "bank_transfer_confirmation", language: "fr" } }),
    ]));
    const emailBodies = transport.mock.calls
      .filter(([url]) => String(url).includes("gmail"))
      .map(([, request]) => decodeGmailMessage(JSON.parse(String(request?.body)).raw).html);
    const email = emailBodies.find((message) => message.includes("Lien de paiement") && message.includes(paymentUrl));
    expect(email).toContain("team@hotel.example");
    const confirmation = emailBodies.find((message) => message.includes("Mode de paiement sélectionné avec succès !"));
    expect(confirmation).toContain('<html lang="fr">');
    expect(confirmation).toContain("Mode de paiement choisi: <strong>Bonifico</strong>");
    expect(confirmation).toContain(`href="${offerUrl}"`);
    expect(confirmation).toContain(`href="${paymentUrl}"`);
    expect(confirmation).toContain("team@hotel.example");
    const whatsapp = transport.mock.calls.find(([url]) => String(url).endsWith("/api/sendText"));
    expect(JSON.parse(String(whatsapp?.[1]?.body)).text).toContain(paymentUrl);
  });

  it("expires payment links, renders their contact details and renews them with the current hotel duration", async () => {
    const { repositories, inquiryId, headers, queue } = await setup();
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
      expect(expired.statusCode).toBe(410);
      expect(expired.body).toContain("This payment link has expired.");
      expect(expired.body).toContain("team@hotel.example");
      expect(expired.body).not.toContain('method="post"');
      expect((await app.inject({ method: "POST", url: `${path}/nexi` })).headers.location).toBe(path);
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

  it("keeps the existing mark-as-sent action manual", async () => {
    const { repositories, inquiryId, headers, queue } = await setup();
    const marked = await app.inject({ method: "POST", url: `/v1/inquiries/${inquiryId}/payment-link-sent`, headers });
    expect(marked.statusCode, marked.body).toBe(200);
    expect(marked.json().data.paymentLinkSentAt).toEqual(expect.any(String));
    expect((await queue()).statusCode).toBe(409);
    expect([...repositories.automation.deliveries.values()].some((row) => row.kind === "payment_link")).toBe(false);
  });

  it("captures from a verified PayPal webhook and records payment only for the matching completed capture", async () => {
    const { repositories, hotelId, inquiryId, headers, queue } = await setup();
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
            return_url: `https://offers.example${path}/paypal/return?lang=it`,
            cancel_url: `https://offers.example${path}/paypal/cancel?lang=it`,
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
    const start = await app.inject({ method: "POST", url: `${path}/paypal?lang=it` });
    expect(start.headers.location).toBe("https://www.sandbox.paypal.com/checkoutnow?token=ORDER111");
    const incorrectReturn = await app.inject(`${path}/paypal/return?lang=it&token=WRONG`);
    expect(incorrectReturn.headers.location).toBe(`${path}?paypal=cancelled&lang=it`);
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
    const staffView = await app.inject({ method: "GET", url: `/v1/inquiries/${inquiryId}`, headers });
    expect(staffView.json().data.inquiry).toMatchObject({ depositPaidAt: paid!.toISOString(), bookingFinalisedAt: null });
  });
});
