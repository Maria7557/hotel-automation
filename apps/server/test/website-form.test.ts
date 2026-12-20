import { runInNewContext } from "node:vm";
import { randomUUID } from "node:crypto";
import type { FastifyInstance } from "fastify";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createApp } from "../src/app.js";
import { sealPrivateValue, unsealPrivateValue } from "../src/lib/public-token.js";
import { GoogleProvider } from "../src/providers/google.js";
import { WahaProvider } from "../src/providers/waha.js";
import { DeliveryWorker } from "../src/services/delivery-worker.js";
import { decodeGmailMessage } from "./helpers/gmail-message.js";
import { createMemoryRepositories } from "./helpers/memory-repositories.js";

const origin = "https://hotel.example";
const secret = "website-form-test-secret-123456789012";
const capturedFields = {
  id_sito: "9000", idsito: "9000", action: "send", hotel: "Another hotel", captcha: "", REMOTE_ADDR: "192.0.2.10",
  CLIENT_ID: "analytics-example", urlback: "https://hotel.example/en/rooms/?res=sent",
  nome: "Sample", cognome: "Guest", email: "guest@example.test", telefono: "1234567", language: "en",
  data_arrivo: "2027-06-13", data_partenza: "2027-06-20", DataArrivo: "", DataPartenza: "",
  adulti: "5", bambini: "1", TipoSoggiorno_1: " All Inclusive", NumAdulti_1: "2", NumBambini_1: "1",
  EtaB1_1: "0", EtaB2_1: "", TipoSoggiorno_3: " Half Board", NumAdulti_3: "3", NumBambini_3: "", EtaB1_3: "",
  messaggio: "Rooms next to each other, please.", consenso: "on",
};

describe("website multipart enquiries", () => {
  let app: FastifyInstance;
  let repositories: ReturnType<typeof createMemoryRepositories>;
  let authorization: string;
  let url: string;

  beforeEach(async () => {
    repositories = createMemoryRepositories();
    app = await createApp({ env: { AUTH_SECRET: secret, SESSION_TTL_DAYS: 30, corsOrigins: [] }, repositories });
    const account = await app.inject({ method: "POST", url: "/v1/auth/register", payload: { email: "owner@example.test", password: "a-strong-test-password" } });
    authorization = `Bearer ${account.json().data.accessToken}`;
    const hotel = await app.inject({ method: "POST", url: "/v1/hotel", headers: { authorization }, payload: { name: "Test hotel", city: "Roma" } });
    url = `/v1/public/hotels/${hotel.json().data.hotel.publicKey}/inquiries`;
    await app.inject({ method: "PUT", url: "/v1/hotel/intake-settings", headers: { authorization }, payload: { allowedOrigins: [origin] } });
  });

  it("sends one branded confirmation with all requested rooms, even when the enquiry needs review", async () => {
    const profile = {
      name: "Hotel & Spa", address: "Via Roma 10, Roma", email: "reception@hotel.example",
      phone: "+39 06 1234567", website: origin, logoUrl: `${origin}/hotel-logo.png`,
    };
    const saved = await app.inject({ method: "PATCH", url: "/v1/hotel", headers: { authorization }, payload: profile });
    expect(saved.statusCode, saved.body).toBe(200);
    expect(saved.json().data.hotel).toMatchObject(profile);

    const fields = { ...capturedFields, language: "eng", messaggio: `<script>guest note</script>\n${"é".repeat(900)}` };
    const created = await submit(fields);
    expect(created.statusCode, created.body).toBe(202);
    const { inquiryId } = created.json().data;
    const [delivery] = repositories.automation.deliveries.values();
    expect(delivery).toMatchObject({ inquiryId, kind: "inquiry_confirmation", offerVersionId: null });
    const fetcher = vi.fn(async (_url: string | URL, _init?: RequestInit) => Response.json({ id: "confirmation-1" }));
    const worker = new DeliveryWorker(repositories.deliveryWorker, repositories.channels, secret, {
      GOOGLE_CLIENT_ID: "test-id", GOOGLE_CLIENT_SECRET: "test-secret", GOOGLE_REDIRECT_URI: "https://api.example/callback",
    }, new GoogleProvider(fetcher), new WahaProvider(fetcher));
    const now = new Date();
    expect(await worker.processNext(now)).toBe(true);
    expect(fetcher).not.toHaveBeenCalled();
    expect(repositories.automation.deliveries.get(delivery!.id)).toMatchObject({
      state: "scheduled", lastErrorCode: "EMAIL_CONNECTION_NOT_READY", attemptCount: 0,
    });

    const senderEmail = "sender@hotel.example";
    await repositories.channels.activateMailConnectionForHotel({
      hotelId: saved.json().data.hotel.id,
      kind: "google",
      encryptedCredentials: sealPrivateValue(JSON.stringify({
        accessToken: "test-access", refreshToken: "test-refresh", accessTokenExpiresAt: new Date(Date.now() + 3_600_000).toISOString(),
      }), secret),
      metadata: { senderEmail },
      lastCheckedAt: now,
      lastErrorCode: null,
    });
    const due = new Date(now.getTime() + 5 * 60_000);
    expect(await worker.processNext(due)).toBe(true);
    expect(repositories.automation.deliveries.get(delivery!.id)).toMatchObject({ state: "provider_accepted", providerMessageId: "confirmation-1" });
    expect(fetcher).toHaveBeenCalledExactlyOnceWith("https://gmail.googleapis.com/gmail/v1/users/me/messages/send", expect.any(Object));
    const raw = JSON.parse(String(fetcher.mock.calls[0]?.[1]?.body)).raw;
    const { headers, html, text } = decodeGmailMessage(raw);
    expect(headers).toContain(`To: ${fields.email}`);
    expect(headers).toContain(`Reply-To: ${senderEmail}`);
    expect(headers).toContain("Content-Type: multipart/alternative");
    expect(text).toContain(`Click here to answer: ${senderEmail}`);
    expect(text).toContain("é".repeat(900));
    for (const fragment of [
      "Thank you for your request!", `href="mailto:${senderEmail}" style="display:inline-block`, ">Click here to answer</a>",
      profile.logoUrl, "Hotel &amp; Spa", profile.address, profile.phone, profile.website,
      'scope="row" width="38%"', ">Sample</td>", ">Guest</td>", `>${fields.email}</td>`, fields.telefono,
      "13 June 2027", "20 June 2027", "Total Adults</th><td", ">5</td>", "Total Children</th><td", ">1</td>",
      "All Inclusive", ">Half Board</td>", ">Room 1</h3>", ">Room 2</h3>", ">Age</th>", ">0</td>",
      "&lt;script&gt;guest note&lt;/script&gt;<br>", "é".repeat(900),
    ]) expect(html).toContain(fragment);
    expect(html).not.toContain("\u200B");
    expect(html.match(/href="[^"]*"/g)).toEqual([`href="mailto:${senderEmail}"`]);
    expect(html).not.toContain("<script>");
    expect(html).not.toContain(profile.email);

    expect((await submit(fields)).json().data).toMatchObject({ replayed: true, inquiryId });
    expect(await worker.processNext(due)).toBe(false);
    const detail = await app.inject({ method: "GET", url: `/v1/inquiries/${inquiryId}`, headers: { authorization } });
    expect(detail.json().data.inquiry).toMatchObject({
      workflowState: "needs_attention", channelStates: { email: null, whatsapp: null }, offerSentAt: null,
    });
  });

  afterEach(async () => { await app.close(); });

  async function submit(fields: Record<string, string>, headers: Record<string, string> = {}, extraPart?: (form: FormData) => void, endpoint = url) {
    const form = new FormData();
    for (const [name, value] of Object.entries(fields)) form.append(name, value);
    extraPart?.(form);
    const encoded = new Response(form);
    return app.inject({ method: "POST", url: endpoint, headers: { origin, "content-type": encoded.headers.get("content-type")!, ...headers },
      payload: Buffer.from(await encoded.arrayBuffer()) });
  }

  it("creates one website request with both rooms and maps their submitted meal plans", async () => {
    // Both requests have the original widget field names, without a custom header.
    const results = await Promise.all([submit(capturedFields), submit({ ...capturedFields, CLIENT_ID: "different-tracker" })]);
    const fresh = results.find((result) => result.statusCode === 202);
    const replay = results.find((result) => result.statusCode === 200);
    expect(fresh?.body, results.map((result) => result.body).join("\n")).toBeDefined();
    expect(replay?.body).toBeDefined();
    const { inquiryId, reservationNumber } = fresh!.json().data;
    expect(fresh!.json().data).toMatchObject({ reservationNumber: expect.stringMatching(/^\d+$/), mealPlan: "FB", automated: false, attentionReason: "manual_review", deliveriesScheduled: 0, replayed: false });
    expect(replay!.json().data).toMatchObject({ inquiryId, reservationNumber, replayed: true });
    expect(repositories.automation.inquiries.size).toBe(1);
    expect(repositories.automation.offers.size).toBe(0);
    expect([...repositories.automation.deliveries.values()]).toEqual([
      expect.objectContaining({ kind: "inquiry_confirmation", inquiryId, recipient: capturedFields.email }),
    ]);
    const automaticOfferIssues = [{ type: "guest_note" }];
    expect(repositories.automation.inquiries.get(inquiryId)?.source).toEqual({
      adapter: "multipart", type: "existing_form", origin, heldForGuestNote: true,
      automationIssues: automaticOfferIssues, consentRecordedAt: expect.any(String), enquiryDetails: expect.any(Object),
    });

    const staff = await app.inject({ method: "GET", url: `/v1/inquiries/${inquiryId}`, headers: { authorization } });
    expect(staff.statusCode, staff.body).toBe(200);
    expect(staff.json().data.inquiry).toMatchObject({
      automaticOfferIssues,
      receivedVia: "website", guestName: "Sample Guest", guestEmail: "guest@example.test", guestPhone: null, locale: "en",
      checkIn: "2027-06-13", checkOut: "2027-06-20", occupancy: { adults: 2, childAges: [0] }, note: capturedFields.messaggio,
      mealPlan: "FB", details: {
        firstName: "Sample", lastName: "Guest", requestedMealPlan: "All Inclusive", phoneWithoutCountryCode: capturedFields.telefono,
        additionalRooms: [{ mealPlan: "HB", requestedMealPlan: "Half Board", occupancy: { adults: 3, childAges: [] } }],
        consents: { privacy: true, marketing: false },
      },
    });
  });

  async function setRoomRates(roomCount: number) {
    const headers = { authorization };
    const room = await app.inject({ method: "POST", url: "/v1/rooms", headers, payload: {
      name: "Family room", roomCount, maxAdults: 3, maxChildren: 1, maxGuests: 4, beds: [], amenities: [], photoUrls: [],
    } });
    expect(room.statusCode, room.body).toBe(201);
    const { id } = room.json().data.room;
    for (const mealPlan of ["FB", "HB"]) {
      const rate = await app.inject({ method: "POST", url: `/v1/rooms/${id}/rates`, headers, payload: {
        planCode: mealPlan, planName: mealPlan, mealPlan, start: "2027-06-01", endInclusive: "2027-06-30", nightlyBaseCents: 12_000,
      } });
      expect(rate.statusCode, rate.body).toBe(201);
    }
  }

  it("creates independently acceptable proposals for each requested room and replays the complete enquiry", async () => {
    await setRoomRates(2);
    const fields = { ...capturedFields, messaggio: "" };
    const results = await Promise.all([submit(fields), submit(fields)]);
    const fresh = results.find(({ statusCode }) => statusCode === 202);
    const replay = results.find(({ statusCode }) => statusCode === 200);
    expect(fresh?.json().data).toMatchObject({ automated: true, deliveriesScheduled: 2, replayed: false });
    const { inquiryId } = fresh!.json().data;
    expect(replay?.json().data).toMatchObject({ inquiryId, deliveriesScheduled: 2, replayed: true });
    expect(repositories.automation.inquiries.size).toBe(2);
    expect(repositories.automation.offers.size).toBe(2);
    const deliveries = [...repositories.automation.deliveries.values()];
    expect(deliveries.filter(({ kind }) => kind === "inquiry_confirmation")).toHaveLength(1);
    const proposals = deliveries.filter(({ kind }) => kind === "offer");
    expect(proposals).toHaveLength(2);
    const snapshots = [];
    for (const delivery of proposals) {
      const proposalUrl = unsealPrivateValue(String(delivery.payload.proposalUrlCiphertext), secret);
      const token = proposalUrl.split("/").at(-1);
      const accepted = await app.inject({ method: "POST", url: `/v1/public/offers/${token}/accept`, payload: { option: 0 } });
      expect(accepted.statusCode, accepted.body).toBe(200);
      const offer = accepted.json().data.offer;
      expect(offer.state).toBe("accepted");
      snapshots.push(offer.snapshot.guestSnapshot);
    }
    expect(snapshots).toEqual(expect.arrayContaining([
      expect.objectContaining({ mealPlan: "FB", occupancy: { adults: 2, childAges: [0] } }),
      expect.objectContaining({ mealPlan: "HB", occupancy: { adults: 3, childAges: [] } }),
    ]));
  });

  it("keeps the enquiry together for review when there is only one available unit for two requested rooms", async () => {
    await setRoomRates(1);
    const response = await submit({ ...capturedFields, messaggio: "" });
    expect(response.statusCode, response.body).toBe(202);
    expect(response.json().data).toMatchObject({ automated: false, attentionReason: "no_matching_room", deliveriesScheduled: 0 });
    expect(repositories.automation.inquiries.size).toBe(1);
    expect(repositories.automation.offers.size).toBe(0);
  });

  it("returns the original browser confirmation POST with the Ospio reservation number", async () => {
    const navigation = { "sec-fetch-mode": "navigate", accept: "text/html,application/xhtml+xml" };
    const fields = { ...capturedFields, urlback: `${origin}/en/rooms/?res=stale&campaign=summer` };
    const sent = await submit(fields, navigation);
    expect(sent.statusCode, sent.body).toBe(200);
    expect(sent.headers["content-type"]).toContain("text/html");
    expect(sent.headers["content-security-policy"]).toContain(`form-action ${origin}`);
    const [enquiry] = repositories.automation.inquiries.values();
    const number = enquiry!.reservationNumber;
    const encoded = Buffer.from(number).toString("base64");
    expect(sent.body).toContain(`<form id="confirmation" action="${origin}/en/rooms/?res=sent&amp;TnVtZXJvUHJlbm90YXppb25l=${encoded}&amp;campaign=summer" method="post">`);
    expect(sent.body).toContain(`name="NumeroPrenotazione" value="${number}"`);
    expect(sent.body).toContain('name="idsito" value="9000"');
    expect(sent.body).not.toContain(capturedFields.email);

    const replay = await submit(fields, { accept: navigation.accept });
    expect(replay.statusCode).toBe(200);
    expect(replay.body).toContain(`name="NumeroPrenotazione" value="${number}"`);
    expect(repositories.automation.inquiries.size).toBe(1);
    const json = await submit(fields, { "sec-fetch-mode": "cors", accept: "application/json" });
    expect(json.json().data).toMatchObject({ reservationNumber: number, replayed: true });
  });

  it("allows a confirmation only on the submitting company's configured website", async () => {
    for (const address of ["https://other.example/en/rooms/", `https://guest@${new URL(origin).host}/en/rooms/`, "javascript:alert(1)", ""]) {
      const response = await submit({ ...capturedFields, urlback: address }, { "sec-fetch-mode": "navigate" });
      expect(response.statusCode).toBe(400);
      expect(response.json().error.code).toBe("INVALID_FORM_RETURN_URL");
    }
    expect(repositories.automation.inquiries.size).toBe(0);
  });

  it("routes by the company key in the URL and validates that company's allowlist", async () => {
    const account = await app.inject({ method: "POST", url: "/v1/auth/register", payload: { email: "second-owner@example.test", password: "a-strong-test-password" } });
    const secondAuthorization = `Bearer ${account.json().data.accessToken}`;
    const created = await app.inject({ method: "POST", url: "/v1/hotel", headers: { authorization: secondAuthorization }, payload: { name: "Another hotel", city: "Milano" } });
    const { id, publicKey } = created.json().data.hotel;
    const otherOrigin = "https://other.example";
    const otherEndpoint = `/v1/public/hotels/${publicKey}/inquiries`;
    await app.inject({ method: "PUT", url: "/v1/hotel/intake-settings", headers: { authorization: secondAuthorization }, payload: { allowedOrigins: [otherOrigin] } });

    const fields = { ...capturedFields, hotel: "Another hotel", idsito: id, id_sito: id };
    const denied = await submit(fields, {}, undefined, otherEndpoint);
    expect(denied.statusCode).toBe(403);
    const accepted = await submit(fields);
    expect(accepted.statusCode).toBe(202);
    const { inquiryId } = accepted.json().data;
    expect(repositories.automation.inquiries.get(inquiryId)?.hotelId).not.toBe(id);
    const path = `/v1/inquiries/${inquiryId}`;
    expect((await app.inject({ method: "GET", url: path, headers: { authorization } })).statusCode).toBe(200);
    expect((await app.inject({ method: "GET", url: path, headers: { authorization: secondAuthorization } })).statusCode).toBe(404);
    const second = await submit(fields, { origin: otherOrigin }, undefined, otherEndpoint);
    expect(second.statusCode).toBe(202);
    expect(repositories.automation.inquiries.get(second.json().data.inquiryId)?.hotelId).toBe(id);
  });

  it.each([
    { formSelector: "#booking-form", expectedSelector: "#booking-form" },
    { formSelector: undefined, expectedSelector: 'form:has([name="idsito"]):has([name="consenso"])' },
  ])("connects a website form created after the connection script loads ($expectedSelector)", async ({ formSelector, expectedSelector }) => {
    const embed = await app.inject({ method: "GET", url: "/embed.js" });
    const publicKey = url.split("/").at(-2);
    const attributes = new Map([["action", "https://legacy.example/send"], ["method", "GET"]]);
    const form = {
      tagName: "FORM", action: { name: "action", value: "send" },
      setAttribute: (name: string, value: string) => attributes.set(name, value),
      querySelector: () => ({ value: `${origin}/en/rooms/` }),
    };
    let activeForm: typeof form | undefined;
    let onMutation = () => {};
    let disconnected = false;
    runInNewContext(embed.body, {
      URL, location: { origin, pathname: "/en/rooms/" },
      document: {
        currentScript: { src: "https://api.example/embed.js", dataset: { publicKey, mode: "multipart", form: formSelector } },
        querySelector: (selector: string) => selector === expectedSelector ? activeForm : undefined, documentElement: {},
      },
      MutationObserver: class {
        constructor(callback: () => void) { onMutation = callback; }
        observe() {}
        disconnect() { disconnected = true; }
      },
    });
    activeForm = form;
    onMutation();
    expect(Object.fromEntries(attributes)).toEqual({ action: `https://api.example${url}`, method: "post", enctype: "multipart/form-data" });
    expect(form.action.value).toBe("send");
    expect(disconnected).toBe(true);
  });

  it("normalizes an explicit international number and lets a single supported room use ordinary pricing", async () => {
    const fields = { ...capturedFields, TipoSoggiorno_1: " Mezza pensione ", TipoSoggiorno_3: "", NumAdulti_3: "", telefono: "0044 20 7946 0958", messaggio: "" };
    const response = await submit(fields, { "idempotency-key": "test-submission" });
    expect(response.statusCode, response.body).toBe(202);
    expect(response.json().data).toMatchObject({ mealPlan: "HB", attentionReason: "no_matching_room" });
    expect(repositories.automation.inquiries.get(response.json().data.inquiryId)?.guestPhone).toBe("+442079460958");
    expect((await submit(fields, { "idempotency-key": "test-submission" })).statusCode).toBe(200);
    expect((await submit(fields, { "idempotency-key": "new-submission" })).statusCode).toBe(202);
  });

  it("routes a single room with an unsupported board to review", async () => {
    const response = await submit({
      ...capturedFields, TipoSoggiorno_1: "Room Only", TipoSoggiorno_3: "", NumAdulti_3: "", messaggio: "",
    });
    expect(response.statusCode, response.body).toBe(202);
    expect(response.json().data).toMatchObject({ mealPlan: null, attentionReason: "manual_review", automated: false, deliveriesScheduled: 0 });
  });

  it.each([
    { board: " All Inclusive", mealPlan: "FB", phone: "06 12345678", email: capturedFields.email, whatsappRecipient: "+390612345678" },
    { board: "Half Board", mealPlan: "HB", phone: "0044 20 7946 0958", email: capturedFields.email, whatsappRecipient: "+442079460958" },
    { board: "Half Board", mealPlan: "HB", phone: "0044 20 7946 0958", email: "", whatsappRecipient: "+442079460958" },
    { board: "Half Board", mealPlan: "HB", phone: "", email: capturedFields.email, whatsappRecipient: null },
  ])("prices $board and queues an offer for each usable contact", async ({ board, mealPlan, phone, email, whatsappRecipient }) => {
    const room = await app.inject({
      method: "POST", url: "/v1/rooms", headers: { authorization },
      payload: { name: "Family room", maxAdults: 2, maxChildren: 1, maxGuests: 3 },
    });
    expect(room.statusCode, room.body).toBe(201);
    const rate = await app.inject({
      method: "POST", url: `/v1/rooms/${room.json().data.room.id}/rates`, headers: { authorization },
      payload: { planCode: mealPlan, planName: board.trim(), mealPlan, start: "2027-06-01", endInclusive: "2027-06-30",
        nightlyBaseCents: 15000, includedAdults: 2, includedChildren: 1 },
    });
    expect(rate.statusCode, rate.body).toBe(201);

    const fields = {
      ...capturedFields, TipoSoggiorno_1: board, TipoSoggiorno_3: "", NumAdulti_3: "", telefono: phone, email, messaggio: "",
    };
    const response = await submit(fields);
    expect(response.statusCode, response.body).toBe(202);
    expect(response.json().data).toMatchObject({
      mealPlan, attentionReason: null, automated: true, deliveriesScheduled: Number(!!email) + Number(!!whatsappRecipient),
    });
    expect([...repositories.automation.offers.values()][0]?.snapshot).toMatchObject({ options: [{ mealPlan }] });
    expect([...repositories.automation.deliveries.values()]).toEqual([
      ...(email ? [
        expect.objectContaining({ kind: "inquiry_confirmation", channel: "email", recipient: email }),
        expect.objectContaining({ kind: "offer", channel: "email", recipient: email }),
      ] : []),
      ...(whatsappRecipient ? [expect.objectContaining({ kind: "offer", channel: "whatsapp", recipient: whatsappRecipient })] : []),
    ]);
  });

  it.each([true, false])("checks a phone-only local enquiry and sends WhatsApp when registered (%s)", async (numberExists) => {
    await setRoomRates(1);
    const profile = await app.inject({ method: "PATCH", url: "/v1/hotel", headers: { authorization }, payload: { countryCode: "GB" } });
    expect(profile.statusCode, profile.body).toBe(200);
    const response = await submit({
      ...capturedFields, email: "", telefono: "020 7946 0958", TipoSoggiorno_1: "Half Board",
      TipoSoggiorno_3: "", NumAdulti_3: "", messaggio: "",
    });
    expect(response.statusCode, response.body).toBe(202);
    expect(response.json().data).toMatchObject({ automated: true, deliveriesScheduled: 1 });
    const [delivery] = repositories.automation.deliveries.values();
    const recipient = "+442079460958";
    expect(delivery).toMatchObject({ kind: "offer", channel: "whatsapp", recipient });

    const { hotelId, id } = delivery!;
    const now = new Date();
    repositories.channels.connections.set(`${hotelId}:waha`, {
      id: randomUUID(), hotelId, kind: "waha", state: "connected", lastCheckedAt: now, lastErrorCode: null, createdAt: now, updatedAt: now,
      metadata: { baseUrl: "https://waha.example", sessionName: "test-hotel" },
      encryptedCredentials: sealPrivateValue(JSON.stringify({ apiKey: "test-waha" }), secret),
    });
    const chatId = `${recipient.slice(1)}@c.us`;
    const fetcher = vi.fn(async (input: string | URL, _init?: RequestInit) =>
      new URL(input).pathname.endsWith("/check-exists") ? Response.json({ numberExists, chatId }) : Response.json({ id: "test-message" }));
    const worker = new DeliveryWorker(repositories.deliveryWorker, repositories.channels, secret, {}, new GoogleProvider(fetcher), new WahaProvider(fetcher));
    expect(await worker.processNext(now)).toBe(true);
    const [lookup] = fetcher.mock.calls;
    expect(new URL(lookup![0]).searchParams.get("phone")).toBe(recipient.slice(1));
    if (numberExists) {
      const [endpoint, init] = fetcher.mock.calls[1]!;
      expect(new URL(endpoint).pathname).toBe("/api/sendText");
      expect(JSON.parse(String(init?.body))).toMatchObject({ chatId });
      expect(repositories.automation.deliveries.get(id)).toMatchObject({ state: "provider_accepted" });
    } else {
      expect(fetcher).toHaveBeenCalledTimes(1);
      expect(repositories.automation.deliveries.get(id)).toMatchObject({ lastErrorCode: "WAHA_PHONE_NOT_REGISTERED" });
    }
  });

  it("uses a staff-confirmed international number when sending the offer and saves it on the request", async () => {
    const room = await app.inject({
      method: "POST", url: "/v1/rooms", headers: { authorization },
      payload: { name: "Family room", maxAdults: 2, maxChildren: 1, maxGuests: 3 },
    });
    expect(room.statusCode, room.body).toBe(201);
    const response = await submit({
      ...capturedFields, TipoSoggiorno_1: "Half Board", TipoSoggiorno_3: "", NumAdulti_3: "",
    });
    expect(response.statusCode, response.body).toBe(202);
    const { inquiryId } = response.json().data;
    const send = (whatsappPhone: string, idempotencyKey: string) => app.inject({
      method: "POST", url: `/v1/inquiries/${inquiryId}/offers`,
      headers: { authorization, "idempotency-key": idempotencyKey },
      payload: { baseOfferId: null, whatsappPhone, offers: [{ roomId: room.json().data.room.id, pricingMode: "manual", totalCents: 20_000 }] },
    });
    expect((await send(capturedFields.telefono, "offer-invalid-phone")).statusCode).toBe(400);
    expect(repositories.automation.offers.size).toBe(0);
    expect(repositories.automation.inquiries.get(inquiryId)?.guestPhone).toBeNull();

    const result = await send("0044 20 7946 0958", "offer-confirmed-phone");
    expect(result.statusCode, result.body).toBe(201);
    expect(result.json().data.inquiry).toMatchObject({
      guestPhone: "+442079460958", details: { phoneWithoutCountryCode: capturedFields.telefono },
    });
    expect((await send("0044 20 7946 0958", "offer-confirmed-phone")).statusCode).toBe(200);
    expect((await send("+442079460999", "offer-conflicting-phone")).statusCode).toBe(409);
    expect([...repositories.automation.deliveries.values()].filter(({ kind }) => kind === "offer")).toEqual([
      expect.objectContaining({ channel: "email", recipient: capturedFields.email }),
      expect.objectContaining({ channel: "whatsapp", recipient: "+442079460958" }),
    ]);
  });

  it("uses the hotel country when sending an offer for a request with only a stored local phone", async () => {
    const headers = { authorization };
    const setCountry = (countryCode: string) => app.inject({
      method: "PATCH", url: "/v1/hotel", headers, payload: { countryCode },
    });
    expect((await setCountry("FR")).statusCode).toBe(200);
    const created = await submit({ ...capturedFields, telefono: "333 1234567" });
    expect(created.statusCode, created.body).toBe(202);
    const { inquiryId } = created.json().data;
    expect(repositories.automation.inquiries.get(inquiryId)?.guestPhone).toBeNull();

    expect((await setCountry("IT")).statusCode).toBe(200);
    const room = await app.inject({
      method: "POST", url: "/v1/rooms", headers, payload: { name: "Family room", maxAdults: 2, maxChildren: 1, maxGuests: 3 },
    });
    expect(room.statusCode, room.body).toBe(201);
    const result = await app.inject({
      method: "POST", url: `/v1/inquiries/${inquiryId}/offers`, headers: { ...headers, "idempotency-key": "send-local-phone" },
      payload: { baseOfferId: null, offers: [{ roomId: room.json().data.room.id, pricingMode: "manual", totalCents: 20_000 }] },
    });
    expect(result.statusCode, result.body).toBe(201);
    expect(result.json().data.inquiry).toMatchObject({ guestPhone: "+393331234567" });
    expect([...repositories.automation.deliveries.values()]).toContainEqual(
      expect.objectContaining({ kind: "offer", channel: "whatsapp", recipient: "+393331234567" }),
    );
  });

  it("uses the confirmed request phone for WhatsApp and redirects both test deliveries", async () => {
    const room = await app.inject({
      method: "POST", url: "/v1/rooms", headers: { authorization },
      payload: { name: "Family room", maxAdults: 2, maxChildren: 1, maxGuests: 3 },
    });
    expect(room.statusCode, room.body).toBe(201);
    const fields = { ...capturedFields, TipoSoggiorno_1: "Half Board", TipoSoggiorno_3: "", NumAdulti_3: "" };
    const created = await submit(fields);
    expect(created.statusCode, created.body).toBe(202);
    const { inquiryId } = created.json().data;
    const inquiryUrl = `/v1/inquiries/${inquiryId}`;
    const confirmPhone = (phone: string) => app.inject({
      method: "PUT", url: `${inquiryUrl}/phone`, headers: { authorization }, payload: { phone },
    });
    expect((await confirmPhone(fields.telefono)).statusCode).toBe(400);
    const guestPhone = "+442079460958";
    const confirmed = await confirmPhone("0044 20 7946 0958");
    expect(confirmed.statusCode, confirmed.body).toBe(200);
    expect(confirmed.json().data.inquiry).toMatchObject({ guestPhone, details: { phoneWithoutCountryCode: fields.telefono } });
    expect((await confirmPhone(guestPhone)).statusCode).toBe(200);
    expect((await confirmPhone("+442079460999")).statusCode).toBe(409);
    expect([...repositories.automation.deliveries.values()].map(({ kind }) => kind)).toEqual(["inquiry_confirmation"]);

    const redirect = { enabled: true, email: "staff-test@example.test", phone: "+442079460999" };
    const saved = await app.inject({ method: "PUT", url: "/v1/hotel/migration-testing", headers: { authorization }, payload: redirect });
    expect(saved.statusCode, saved.body).toBe(200);
    const result = await app.inject({
      method: "POST", url: `${inquiryUrl}/offers`, headers: { authorization, "idempotency-key": "test-redirected-offer" },
      payload: { baseOfferId: null, offers: [{ roomId: room.json().data.room.id, pricingMode: "manual", totalCents: 20_000 }] },
    });
    expect(result.statusCode, result.body).toBe(201);
    const scheduled = [...repositories.automation.deliveries.values()].filter(({ kind }) => kind === "offer");
    expect(scheduled).toMatchObject([{ channel: "email", recipient: fields.email }, { channel: "whatsapp", recipient: guestPhone }]);

    const hotelId = scheduled[0]!.hotelId;
    const now = new Date();
    await repositories.channels.activateMailConnectionForHotel({
      hotelId, kind: "google", metadata: { senderEmail: "hotel@example.test" }, lastCheckedAt: now, lastErrorCode: null,
      encryptedCredentials: sealPrivateValue(JSON.stringify({
        accessToken: "test-access", refreshToken: "test-refresh", accessTokenExpiresAt: new Date(now.getTime() + 3_600_000).toISOString(),
      }), secret),
    });
    repositories.channels.connections.set(`${hotelId}:waha`, {
      id: randomUUID(), hotelId, kind: "waha", state: "connected", lastCheckedAt: now, lastErrorCode: null, createdAt: now, updatedAt: now,
      metadata: { baseUrl: "https://waha.example", sessionName: "test-hotel" },
      encryptedCredentials: sealPrivateValue(JSON.stringify({ apiKey: "test-waha" }), secret),
    });
    const chatId = `${redirect.phone.slice(1)}@c.us`;
    const fetcher = vi.fn(async (input: string | URL, _init?: RequestInit) =>
      new URL(input).pathname.endsWith("/check-exists") ? Response.json({ numberExists: true, chatId }) : Response.json({ id: "test-message" }));
    const worker = new DeliveryWorker(repositories.deliveryWorker, repositories.channels, secret, {
      GOOGLE_CLIENT_ID: "test-id", GOOGLE_CLIENT_SECRET: "test-secret", GOOGLE_REDIRECT_URI: "https://api.example/callback",
    }, new GoogleProvider(fetcher), new WahaProvider(fetcher));
    while (await worker.processNext(now)) { /* Process the pending confirmation and offer channels. */ }
    expect(fetcher.mock.calls.filter(([input]) => new URL(input).pathname.endsWith("/check-exists"))
      .map(([input]) => new URL(input).searchParams.get("phone"))).toEqual([redirect.phone.slice(1)]);
    const sentTexts = fetcher.mock.calls.filter(([input]) => new URL(input).pathname.endsWith("/sendText"));
    expect(sentTexts.map(([, init]) => JSON.parse(String(init?.body)).chatId)).toEqual([chatId]);
    const sentEmails = fetcher.mock.calls.filter(([input]) => new URL(input).pathname.endsWith("/messages/send"));
    expect(sentEmails).toHaveLength(1);
    for (const [, init] of sentEmails) {
      const { headers } = decodeGmailMessage(JSON.parse(String(init?.body)).raw);
      expect(headers).toContain(`To: ${redirect.email}`);
      expect(headers).not.toContain(`To: ${fields.email}`);
    }
    expect(scheduled.map(({ id }) => repositories.automation.deliveries.get(id)?.state)).toEqual(["provider_accepted", "provider_accepted"]);
  });

  it("accepts the configured website and rejects submissions from other origins", async () => {
    const preflight = await app.inject({ method: "OPTIONS", url, headers: { origin, "access-control-request-method": "POST", "access-control-request-headers": "idempotency-key" } });
    expect(preflight.statusCode).toBe(204);
    expect(preflight.headers["access-control-allow-origin"]).toBe(origin);
    expect(preflight.headers["access-control-allow-headers"]).toBe("idempotency-key");
    const blocked = await submit(capturedFields, { origin: "https://other.example" });
    expect(blocked.statusCode, blocked.body).toBe(403);
    const unauthorized = await submit(capturedFields, { origin: "null" });
    expect(unauthorized.statusCode).toBe(403);
    expect(repositories.automation.inquiries.size).toBe(0);
  });

  it("rejects malformed, oversized and ambiguous data without creating requests", async () => {
    const missingConsent = await submit({ ...capturedFields, consenso: "" });
    expect(missingConsent.statusCode, missingConsent.body).toBe(400);
    const missingAge = await submit({ ...capturedFields, NumBambini_1: "2" });
    expect(missingAge.statusCode, missingAge.body).toBe(400);
    const duplicate = await submit(capturedFields, {}, (form) => form.append("email", "other@example.test"));
    expect(duplicate.statusCode, duplicate.body).toBe(400);
    const upload = await submit(capturedFields, {}, (form) => form.append("file", new Blob(["sample"]), "sample.txt"));
    expect(upload.statusCode, upload.body).toBe(400);
    const malformed = await app.inject({ method: "POST", url, headers: { origin, "content-type": "multipart/form-data; boundary=broken" }, payload: "--broken\r\n" });
    expect(malformed.statusCode, malformed.body).toBe(400);
    const oversized = await submit({ ...capturedFields, ignored: "x".repeat(32 * 1024) });
    expect(oversized.statusCode, oversized.body).toBe(413);
    expect(repositories.automation.inquiries.size).toBe(0);
  });
});
