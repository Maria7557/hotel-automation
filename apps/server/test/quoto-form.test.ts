import { runInNewContext } from "node:vm";
import type { FastifyInstance } from "fastify";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createApp } from "../src/app.js";
import { createMemoryRepositories } from "./helpers/memory-repositories.js";

const origin = "https://hotel.example";
const capturedFields = {
  id_sito: "9000", idsito: "9000", action: "send", hotel: "Another hotel", captcha: "", REMOTE_ADDR: "192.0.2.10",
  CLIENT_ID: "analytics-example", urlback: "https://hotel.example/en/rooms/?res=sent",
  nome: "Sample", cognome: "Guest", email: "guest@example.test", telefono: "02079460958", language: "en",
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
    app = await createApp({ env: { AUTH_SECRET: "quoto-form-test-secret-123456789012", SESSION_TTL_DAYS: 30, corsOrigins: [] }, repositories });
    const account = await app.inject({ method: "POST", url: "/v1/auth/register", payload: { email: "owner@example.test", password: "a-strong-test-password" } });
    authorization = `Bearer ${account.json().data.accessToken}`;
    const hotel = await app.inject({ method: "POST", url: "/v1/hotel", headers: { authorization }, payload: { name: "Test hotel", city: "Roma" } });
    url = `/v1/public/hotels/${hotel.json().data.hotel.publicKey}/inquiries`;
    await app.inject({ method: "PUT", url: "/v1/hotel/intake-settings", headers: { authorization }, payload: { allowedOrigins: [origin] } });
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

  it("creates one website request with both rooms and preserves the unsupported board and local phone for review", async () => {
    // Both requests have the original widget field names, without a custom header.
    const results = await Promise.all([submit(capturedFields), submit({ ...capturedFields, CLIENT_ID: "different-tracker" })]);
    const fresh = results.find((result) => result.statusCode === 202);
    const replay = results.find((result) => result.statusCode === 200);
    expect(fresh?.body, results.map((result) => result.body).join("\n")).toBeDefined();
    expect(replay?.body).toBeDefined();
    const { inquiryId, reservationNumber } = fresh!.json().data;
    expect(fresh!.json().data).toMatchObject({ reservationNumber: expect.stringMatching(/^\d+$/), mealPlan: null, automated: false, attentionReason: "manual_review", deliveriesScheduled: 0, replayed: false });
    expect(replay!.json().data).toMatchObject({ inquiryId, reservationNumber, replayed: true });
    expect(repositories.automation.inquiries.size).toBe(1);
    expect(repositories.automation.offers.size).toBe(0);
    expect(repositories.automation.deliveries.size).toBe(0);
    expect(repositories.automation.inquiries.get(inquiryId)?.source).toEqual({
      adapter: "quoto", type: "existing_form", origin, heldForGuestNote: true,
      automationIssues: [], consentRecordedAt: expect.any(String), enquiryDetails: expect.any(Object),
    });

    const staff = await app.inject({ method: "GET", url: `/v1/inquiries/${inquiryId}`, headers: { authorization } });
    expect(staff.statusCode, staff.body).toBe(200);
    expect(staff.json().data.inquiry).toMatchObject({
      receivedVia: "website", guestName: "Sample Guest", guestEmail: "guest@example.test", guestPhone: null, locale: "en",
      checkIn: "2027-06-13", checkOut: "2027-06-20", occupancy: { adults: 2, childAges: [0] }, note: capturedFields.messaggio,
      mealPlan: null, details: {
        firstName: "Sample", lastName: "Guest", requestedMealPlan: "All Inclusive", phoneWithoutCountryCode: capturedFields.telefono,
        additionalRooms: [{ mealPlan: "HB", requestedMealPlan: "Half Board", occupancy: { adults: 3, childAges: [] } }],
        consents: { privacy: true, marketing: false },
      },
    });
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

  it("connects a Quoto form created after the website connection script loads", async () => {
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
        currentScript: { src: "https://api.example/embed.js", dataset: { publicKey, mode: "multipart", form: "#form_quoto" } },
        querySelector: (selector: string) => selector === "#form_quoto" ? activeForm : undefined, documentElement: {},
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

  it.each([
    { board: "All Inclusive", phone: "+442079460958", code: null },
    { board: "Half Board", phone: "02079460958", code: "HB" },
  ])("routes a single $board room with phone $phone to review when pricing or WhatsApp cannot be resolved", async ({ board, phone, code }) => {
    const response = await submit({
      ...capturedFields, TipoSoggiorno_1: board, TipoSoggiorno_3: "", NumAdulti_3: "", telefono: phone, messaggio: "",
    });
    expect(response.statusCode, response.body).toBe(202);
    expect(response.json().data).toMatchObject({ mealPlan: code, attentionReason: "manual_review", automated: false, deliveriesScheduled: 0 });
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
