import { randomUUID } from "node:crypto";
import type { FastifyInstance } from "fastify";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { createApp } from "../src/app.js";
import { createDatabase } from "../src/db/client.js";
import { unsealPrivateValue } from "../src/lib/public-token.js";
import { createPostgresRepositories } from "../src/repositories/postgres.js";

const databaseUrl = process.env.OFFERS_TEST_DATABASE_URL;
const env = { AUTH_SECRET: "offers-integration-secret-at-least-32-characters", PUBLIC_BASE_URL: "https://offers.example", SESSION_TTL_DAYS: 30, corsOrigins: [] };

describe.skipIf(!databaseUrl)("reservation offers PostgreSQL concurrency", () => {
  let core: ReturnType<typeof createDatabase>;
  let app: FastifyInstance;
  const owners: Array<{ id: string; userId: string }> = [];
  beforeAll(async () => {
    core = createDatabase(databaseUrl!);
    await migrate(core.db, { migrationsFolder: "./drizzle" });
    app = await createApp({ env, repositories: createPostgresRepositories(core.db), logger: false });
  }, 20_000);
  afterEach(async () => {
    for (const owner of owners.splice(0)) {
      await core.client`delete from hotels where id = ${owner.id}`;
      await core.client`delete from users where id = ${owner.userId}`;
    }
  });
  afterAll(async () => { await app?.close(); await core?.client.end(); });

  async function setup() {
    const registration = await app.inject({ method: "POST", url: "/v1/auth/register", payload: { email: `offers-${randomUUID()}@example.com`, password: "a-strong-password", displayName: "Owner" } });
    expect(registration.statusCode, registration.body).toBe(201);
    const headers = { authorization: `Bearer ${registration.json().data.accessToken}` };
    const hotel = await app.inject({ method: "POST", url: "/v1/hotel", headers, payload: { name: "Offers test hotel", city: "Firenze", website: "https://hotel.example/booking" } });
    expect(hotel.statusCode, hotel.body).toBe(201);
    const hotelId = hotel.json().data.hotel.id as string;
    owners.push({ id: hotelId, userId: registration.json().data.user.id });
    const room = await app.inject({ method: "POST", url: "/v1/rooms", headers, payload: { name: "Double room", maxAdults: 2, maxChildren: 0, maxGuests: 2, beds: [], amenities: [], photoUrls: [] } });
    expect(room.statusCode, room.body).toBe(201);
    const created = await app.inject({ method: "POST", url: "/v1/inquiries", headers: { ...headers, "idempotency-key": randomUUID() }, payload: {
      guest: { name: "Phone guest", email: "guest@example.com", phone: "+393331234567" }, checkIn: "2027-01-10", checkOut: "2027-01-12",
      occupancy: { adults: 2, childAges: [] }, mealPlan: "BB", note: "Discussed prices", sendOffer: false,
    } });
    expect(created.statusCode, created.body).toBe(201);
    const inquiryId = created.json().data.inquiryId as string;
    const reservationNumber = created.json().data.reservationNumber as string;
    const offers = [{ roomId: room.json().data.room.id, planName: "Offer", totalCents: 20_002 }];
    const send = (baseOfferId: string | null, key = randomUUID(), changes: { sendNotifications?: boolean; note?: string } = {}) =>
      app.inject({ method: "POST", url: `/v1/inquiries/${inquiryId}/offers`, headers: { ...headers, "idempotency-key": key },
        payload: { baseOfferId, offers: offers.map((offer) => ({ ...offer, note: changes.note })), sendNotifications: changes.sendNotifications } });
    const tokenFor = async (offerId: string) => {
      const [delivery] = await core.client`select payload from deliveries where offer_version_id = ${offerId} limit 1`;
      return unsealPrivateValue(delivery!.payload.proposalUrlCiphertext, env.AUTH_SECRET).split("/").at(-1)!;
    };
    return { hotelId, roomId: room.json().data.room.id as string, inquiryId, reservationNumber, headers, send, tokenFor };
  }

  function confirm(context: Awaited<ReturnType<typeof setup>>, offerId: string, key: string, overrides: Record<string, string> = {}) {
    return app.inject({ method: "POST", url: `/v1/inquiries/${context.inquiryId}/manual-sent`,
      headers: { ...context.headers, "idempotency-key": key }, payload: { offerId, channel: "email", language: "en", ...overrides } });
  }

  it("keeps alternative messages for other languages when saving a language", async () => {
    const owner = await setup();
    const save = (alternativeStayMessages: object) => app.inject({
      method: "PUT", url: "/v1/offer-settings", headers: owner.headers, payload: { alternativeStayMessages },
    });
    expect((await save({ en: { weekdays: "Custom English reason" } })).statusCode).toBe(200);
    expect((await save({ it: { availability: "Motivo personalizzato" } })).statusCode).toBe(200);
    const updated = await save({ en: { weekdays: "" } });
    expect(updated.statusCode, updated.body).toBe(200);
    expect(updated.json().data.settings.alternativeStayMessages).toEqual({
      en: { weekdays: "" }, it: { availability: "Motivo personalizzato" },
    });
  });

  it("resolves the original All Inclusive selection on a legacy website request", async () => {
    const owner = await setup();
    await core.client`update inquiries set meal_plan = null, source = ${JSON.stringify({
      type: "existing_form", adapter: "multipart", heldForGuestNote: true,
      enquiryDetails: { requestedMealPlan: "All Inclusive" },
      automationIssues: [{ type: "guest_note" }, { type: "meal_plan_needed" }],
    })}::jsonb where id = ${owner.inquiryId}`;

    const detail = await app.inject({ url: `/v1/inquiries/${owner.inquiryId}`, headers: owner.headers });
    expect(detail.json().data.inquiry).toMatchObject({
      mealPlan: "FB", details: { requestedMealPlan: "All Inclusive" }, automaticOfferIssues: [{ type: "guest_note" }],
    });
    const sent = await owner.send(null);
    expect(sent.statusCode, sent.body).toBe(201);
    expect(sent.json().data.inquiry.offers).toMatchObject([{ mealPlan: "FB" }]);
    const [row] = await core.client`select meal_plan, website_meal_plan from inquiries where id = ${owner.inquiryId}`;
    expect(row).toEqual({ meal_plan: null, website_meal_plan: "FB" });
  });

  it("confirms one phone on the request and rejects conflicting concurrent updates", async () => {
    const owner = await setup();
    const otherHotel = await setup();
    await core.client`update inquiries set guest_phone = null where id = ${owner.inquiryId}`;
    const url = `/v1/inquiries/${owner.inquiryId}/phone`;
    const confirm = (phone: string, headers = owner.headers) =>
      app.inject({ method: "PUT", url, headers, payload: { phone } });
    expect((await confirm("+442079460958", otherHotel.headers)).statusCode).toBe(404);
    const results = await Promise.all([confirm("+442079460958"), confirm("+442079460999")]);
    expect(results.map(({ statusCode }) => statusCode).sort()).toEqual([200, 409]);
    const phone = results.find(({ statusCode }) => statusCode === 200)!.json().data.inquiry.guestPhone;
    expect((await confirm(phone)).statusCode).toBe(200);
    const [record] = await core.client`select guest_phone from inquiries where id = ${owner.inquiryId}`;
    expect(record?.guest_phone).toBe(phone);
  });

  it("deletes an unaccepted request and invalidates its offers and queued deliveries", async () => {
    const owner = await setup();
    const otherHotel = await setup();
    const sent = await owner.send(null);
    expect(sent.statusCode, sent.body).toBe(201);
    const token = await owner.tokenFor(sent.json().data.inquiry.currentOfferId);
    const url = `/v1/inquiries/${owner.inquiryId}`;
    const remove = (headers?: typeof owner.headers) => app.inject({ method: "DELETE", url, ...(headers ? { headers } : {}) });
    expect((await remove()).statusCode).toBe(401);
    expect((await remove(otherHotel.headers)).statusCode).toBe(404);

    await core.client`update deliveries set state = 'processing' where inquiry_id = ${owner.inquiryId} and channel = 'whatsapp'`;
    expect((await remove(owner.headers)).json().error.code).toBe("INQUIRY_DELIVERY_IN_PROGRESS");
    await core.client`update deliveries set state = 'scheduled' where inquiry_id = ${owner.inquiryId} and state = 'processing'`;

    expect((await remove(owner.headers)).statusCode).toBe(204);
    expect((await remove(owner.headers)).statusCode).toBe(404);
    expect((await app.inject({ url, headers: owner.headers })).statusCode).toBe(404);
    expect((await app.inject(`/proposal/${token}`)).statusCode).toBe(404);
    expect(await core.client`select id from deliveries where inquiry_id = ${owner.inquiryId}`).toHaveLength(0);
    expect((await app.inject({ url: `/v1/inquiries/${otherHotel.inquiryId}`, headers: otherHotel.headers })).statusCode).toBe(200);
  });

  it("preserves accepted requests when deletion is attempted", async () => {
    const owner = await setup();
    const sent = await owner.send(null);
    expect(sent.statusCode, sent.body).toBe(201);
    const token = await owner.tokenFor(sent.json().data.inquiry.currentOfferId);
    expect((await app.inject({ method: "POST", url: `/v1/public/offers/${token}/accept`, payload: { option: 0 } })).statusCode).toBe(200);
    const url = `/v1/inquiries/${owner.inquiryId}`;
    const deleted = await app.inject({ method: "DELETE", url, headers: owner.headers });
    expect(deleted.statusCode).toBe(409);
    expect(deleted.json().error.code).toBe("RESERVATION_ACCEPTED");
    expect((await app.inject({ url, headers: owner.headers })).statusCode).toBe(200);
  });

  it("stores and claims migration redirects per hotel", async () => {
    const hotel = await setup();
    const url = "/v1/hotel/migration-testing";
    const defaults = { enabled: false, email: null, phone: null };
    const redirects = { enabled: true, email: "migrations@example.com", phone: "+393331112233" };
    expect((await app.inject(url)).statusCode).toBe(401);
    expect((await app.inject({ url, headers: hotel.headers })).json().data.settings).toEqual(defaults);
    expect((await app.inject({ method: "PUT", url, headers: hotel.headers, payload: { ...redirects, phone: null } })).statusCode).toBe(400);
    const saved = await app.inject({ method: "PUT", url, headers: hotel.headers, payload: { ...redirects, phone: "0039 333 111 2233" } });
    expect(saved.statusCode, saved.body).toBe(200);
    expect(saved.json().data.settings).toEqual(redirects);
    expect((await hotel.send(null, randomUUID(), { sendNotifications: true })).statusCode).toBe(201);
    const worker = createPostgresRepositories(core.db).deliveryWorker;
    const claimed = await worker.claimNextDelivery(new Date());
    expect(claimed).toMatchObject({ delivery: { hotelId: hotel.hotelId }, migrationTesting: redirects });
    const disabled = await app.inject({ method: "PUT", url, headers: hotel.headers, payload: { ...redirects, enabled: false } });
    expect(disabled.json().data.settings).toEqual({ ...redirects, enabled: false });
    expect(await worker.claimNextDelivery(new Date())).toMatchObject({ migrationTesting: { ...redirects, enabled: false } });
    const otherHotel = await setup();
    expect((await app.inject({ url, headers: otherHotel.headers })).json().data.settings).toEqual(defaults);
  });

  it("accepts the proposal and starts one attached payment on concurrent submissions", async () => {
    const { inquiryId, headers, roomId, tokenFor } = await setup();
    const reservation = `/v1/inquiries/${inquiryId}`;
    const bank = await app.inject({ method: "PUT", url: "/v1/hotel/payment-methods/bank-transfer", headers,
      payload: { bankTransfer: { beneficiary: "Offers test hotel", iban: "IT18 E030 6978 5611 1257 0224 406",
        bic: "BCITITMM", bank: "Example branch", businessDays: 3, referencePrefix: "Deposit" } } });
    expect(bank.statusCode, bank.body).toBe(200);
    expect((await app.inject({ method: "PUT", url: "/v1/offer-settings", headers,
      payload: { cancellationPolicy: "Cancel up to 48 hours before arrival." },
    })).statusCode).toBe(200);
    const sent = await app.inject({ method: "POST", url: `${reservation}/offers`, headers: { ...headers, "idempotency-key": randomUUID() },
      payload: { baseOfferId: null, offers: [{ roomId, planName: "Flexible rate", totalCents: 20_000, depositPercent: 20, attachPayment: true }] } });
    expect(sent.statusCode, sent.body).toBe(201);
    const { currentOfferId: offerId } = sent.json().data.inquiry;
    const path = `/proposal/${await tokenFor(offerId)}`;
    const chooseBank = () => app.inject({ method: "POST", url: `${path}/payment/bank`, payload: { offerId, option: 0, cancellationPolicyAccepted: "1" } });
    const attempts = await Promise.all([chooseBank(), chooseBank()]);
    for (const result of attempts) expect(result.statusCode, result.body).toBe(303);
    const rows = await core.client`select offer.state, offer.accepted_at is not null as accepted,
      payment.amount_cents, payment.bank_requested_at is not null as bank_requested,
      payment.bank_details_authorized_at is not null as bank_details_authorized, payment.paid_at
      from offer_versions offer join deposit_payments payment on payment.offer_version_id = offer.id where offer.id = ${offerId}`;
    expect(rows).toEqual([{ state: "accepted", accepted: true, amount_cents: 4_000, bank_requested: false, bank_details_authorized: true, paid_at: null }]);
    const confirmation = await app.inject({ method: "POST", url: `${reservation}/finalise-booking`, headers });
    expect(confirmation.statusCode, confirmation.body).toBe(200);
    expect(confirmation.json().data.inquiry).toMatchObject({ workflowState: "booking_finalised", acceptedAt: expect.any(String) });
  });

  it("creates one proposal per room with all jointly available dates and accepts each room independently", async () => {
    const { hotelId, roomId, headers } = await setup();
    const room = await app.inject({ method: "PATCH", url: `/v1/rooms/${roomId}`, headers, payload: { roomCount: 2 } });
    expect(room.statusCode, room.body).toBe(200);
    const rate = await app.inject({ method: "POST", url: `/v1/rooms/${roomId}/rates`, headers, payload: {
      planCode: "standard", planName: "Standard", mealPlan: "BB", start: "2027-01-01", endInclusive: "2027-01-31", nightlyBaseCents: 12_000,
    } });
    expect(rate.statusCode, rate.body).toBe(201);
    await createPostgresRepositories(core.db).roomAvailability.update(hotelId, {
      roomId, start: "2027-01-20", endExclusive: "2027-01-22", availableCount: 1,
    });
    const key = randomUUID();
    const create = () => app.inject({ method: "POST", url: "/v1/inquiries", headers: { ...headers, "idempotency-key": key }, payload: {
      guest: { name: "Guest", email: "multi@example.com", phone: "+393331234567", language: "en" },
      checkIn: "2027-01-10", checkOut: "2027-01-12", occupancy: { adults: 2, childAges: [] }, mealPlan: "BB", sendOffer: true,
      offers: [{ roomId, planCode: "standard", pricingMode: "automatic" }],
      details: {
        additionalRooms: [{ occupancy: { adults: 1, childAges: [] }, mealPlan: "BB" }],
        alternativeDates: [
          { checkIn: "2027-01-15", checkOut: "2027-01-17" },
          { checkIn: "2027-01-20", checkOut: "2027-01-22" },
        ],
      },
    } });
    const submissions = await Promise.all([create(), create()]);
    for (const response of submissions) {
      expect(response.statusCode, response.body).toBeLessThan(300);
      expect(response.json().data).toMatchObject({ automated: true, deliveriesScheduled: 4, roomProposalCount: 2 });
    }
    expect(submissions.map((response) => response.json().data.replayed).sort()).toEqual([false, true]);
    const { reservationNumber } = submissions[0]!.json().data;
    const dashboard = await app.inject({ url: `/v1/dashboard?scope=all&search=%23${reservationNumber}`, headers });
    expect(dashboard.statusCode, dashboard.body).toBe(200);
    expect(dashboard.json().data.inquiries).toHaveLength(2);
    const offers = await core.client`select offer.proposal_url_ciphertext
      from offer_versions offer join inquiries on inquiries.id = offer.inquiry_id
      where offer.hotel_id = ${hotelId} and inquiries.guest_email = 'multi@example.com'`;
    expect(offers).toHaveLength(2);
    const tokens = offers.map(({ proposal_url_ciphertext }) => unsealPrivateValue(proposal_url_ciphertext, env.AUTH_SECRET).split("/").at(-1));
    for (const token of tokens) {
      const proposal = await app.inject({ url: `/v1/public/offers/${token}` });
      const options = proposal.json().data.offer.offers;
      expect(options).toHaveLength(2);
      expect(options).toMatchObject([
        { checkIn: "2027-01-10", checkOut: "2027-01-12" },
        { checkIn: "2027-01-15", checkOut: "2027-01-17" },
      ]);
    }
    const acceptances = await Promise.all(tokens.map((token) => app.inject({
      method: "POST", url: `/v1/public/offers/${token}/accept`, payload: { option: 1 },
    })));
    for (const response of acceptances) {
      expect(response.statusCode, response.body).toBe(200);
      expect(response.json().data.offer.state).toBe("accepted");
    }
  });

  it("does not accept the same last available alternative for two different requests", async () => {
    const { hotelId, roomId, headers } = await setup();
    const rate = await app.inject({ method: "POST", url: `/v1/rooms/${roomId}/rates`, headers, payload: {
      planCode: "standard", planName: "Standard", mealPlan: "BB", start: "2027-01-01", endInclusive: "2027-01-31", nightlyBaseCents: 12_000,
    } });
    expect(rate.statusCode, rate.body).toBe(201);
    await createPostgresRepositories(core.db).roomAvailability.update(hotelId, {
      roomId, start: "2027-01-01", endExclusive: "2027-01-12", availableCount: 0,
    });
    const create = () => app.inject({ method: "POST", url: "/v1/inquiries", headers: { ...headers, "idempotency-key": randomUUID() }, payload: {
      guest: { name: "Guest", email: "guest@example.com", phone: "+393331234567", language: "en" }, checkIn: "2027-01-10", checkOut: "2027-01-12",
      occupancy: { adults: 2, childAges: [] }, mealPlan: "BB", note: "", sendOffer: true,
    } });
    const requests = await Promise.all([create(), create()]);
    const paths = requests.map((result) => {
      expect(result.statusCode, result.body).toBe(201);
      return new URL(result.json().data.proposalUrl).pathname;
    });
    for (const path of paths) {
      const offer = await app.inject(`/v1/public/offers/${path.split("/").at(-1)}`);
      expect(offer.json().data.offer.offers).toMatchObject([{ checkIn: "2027-01-12", checkOut: "2027-01-14" }]);
      expect(offer.json().data.offer.offers).toHaveLength(1);
    }
    const acceptances = await Promise.all(paths.map((path) => app.inject({
      method: "POST", url: `/v1/public/offers/${path.split("/").at(-1)}/accept`, payload: { option: 0 },
    })));
    expect(acceptances.map(({ statusCode }) => statusCode).sort()).toEqual([200, 409]);
    const unavailable = acceptances.findIndex(({ statusCode }) => statusCode === 409);
    expect(acceptances[unavailable]?.json().error.code).toBe("OFFER_STAY_UNAVAILABLE");
    const page = await app.inject(paths[unavailable]!);
    expect(page.body).toContain("No options are available.");
    expect(page.body).not.toContain('name="option"');
  });

  it("can re-activate without sending or queue one fresh delivery per guest channel", async () => {
    const context = await setup();
    const path = `/v1/inquiries/${context.inquiryId}/offers`;
    const sent = await app.inject({ method: "POST", url: path, headers: { ...context.headers, "idempotency-key": randomUUID() },
      payload: { baseOfferId: null, offers: [{ roomId: context.roomId, planName: "Flexible rate", totalCents: 20_000 }] } });
    expect(sent.statusCode, sent.body).toBe(201);
    const original = sent.json().data.inquiry;
    const offerId = original.currentOfferId;
    expect((await confirm(context, offerId, randomUUID())).statusCode).toBe(200);
    const deliveryCount = async () => {
      const [row] = await core.client`select count(*)::int as total from deliveries where inquiry_id = ${context.inquiryId} and kind = 'offer'`;
      return row!.total;
    };
    const originalCount = await deliveryCount();
    const deactivate = async () => {
      const response = await app.inject({ method: "POST", url: `${path}/deactivate`, headers: context.headers, payload: { offerId } });
      expect(response.statusCode, response.body).toBe(200);
      return response.json().data.inquiry.offerReactivation.revokedAt as string;
    };
    const reactivate = (revokedAt: string, sendNotifications: boolean) => app.inject({
      method: "POST", url: `${path}/reactivate`, headers: context.headers, payload: { offerId, revokedAt, keepDeadline: true, sendNotifications },
    });

    const exit = await reactivate(await deactivate(), false);
    expect(exit.statusCode, exit.body).toBe(200);
    expect(await deliveryCount()).toBe(originalCount);
    const revokedAt = await deactivate();
    const resends = await Promise.all([reactivate(revokedAt, true), reactivate(revokedAt, true)]);
    for (const response of resends) {
      expect(response.statusCode, response.body).toBe(200);
      expect(response.json().data).toMatchObject({
        expiresAt: original.offerExpiresAt,
        inquiry: { proposalLinks: original.proposalLinks, offerExpiresAt: original.offerExpiresAt,
          workflowState: "new", channelStates: { email: "scheduled", whatsapp: "scheduled" } },
      });
    }
    expect(await deliveryCount()).toBe(originalCount + 2);
    const scheduled = await core.client`select channel, recipient, payload from deliveries
      where inquiry_id = ${context.inquiryId} and kind = 'offer' and state = 'scheduled' order by channel`;
    expect(scheduled.map(({ channel, recipient }) => ({ channel, recipient }))).toEqual([
      { channel: "email", recipient: "guest@example.com" }, { channel: "whatsapp", recipient: "+393331234567" },
    ]);
    for (const delivery of scheduled) {
      expect(unsealPrivateValue(delivery.payload.proposalUrlCiphertext, env.AUTH_SECRET)).toBe(original.proposalLinks.guestUrl);
    }
    const token = new URL(original.proposalLinks.guestUrl).pathname.split("/").at(-1);
    expect((await app.inject(`/v1/public/offers/${token}`)).json().data.offer.state).toBe("active");
  });

  it("keeps an active deadline during reactivation and uses the hotel duration after expiration", async () => {
    const context = await setup();
    const settings = (proposalDeadlineHours: number) => app.inject({
      method: "PUT", url: "/v1/offer-settings", headers: context.headers, payload: { proposalDeadlineHours },
    });
    expect((await settings(48)).statusCode).toBe(200);
    const sent = await context.send(null);
    expect(sent.statusCode, sent.body).toBe(201);
    const first = sent.json().data.inquiry;
    const saved = await context.send(first.currentOfferId, randomUUID(), { sendNotifications: false });
    expect(saved.statusCode, saved.body).toBe(201);
    const current = saved.json().data.inquiry;
    const guestPath = new URL(first.proposalLinks.guestUrl).pathname;
    const publicPath = `/v1/public/offers/${guestPath.split("/").at(-1)}`;
    const change = (action: "deactivate" | "reactivate", payload: object, headers = context.headers) =>
      app.inject({ method: "POST", url: `/v1/inquiries/${context.inquiryId}/offers/${action}`, headers, payload });
    const offerId = current.currentOfferId;
    const otherHotel = await setup();
    expect((await change("deactivate", { offerId }, otherHotel.headers)).statusCode).toBe(404);
    expect((await change("deactivate", { offerId: first.currentOfferId })).statusCode).toBe(409);

    const worker = createPostgresRepositories(core.db).deliveryWorker;
    const inFlight = await worker.claimNextDelivery(new Date());
    expect(inFlight?.delivery.offerVersionId).toBe(first.currentOfferId);
    const deactivated = await change("deactivate", { offerId });
    expect(deactivated.statusCode, deactivated.body).toBe(200);
    const inactive = deactivated.json().data.inquiry;
    expect(inactive).toMatchObject({
      currentOfferId: offerId, offerExpiresAt: first.offerExpiresAt, proposalLinks: null,
      offerReactivation: { validityHours: 48 }, workflowState: "needs_attention",
    });
    expect(inactive.offers.map(({ status }: { status: string }) => status)).toEqual(["revoked"]);
    expect((await change("deactivate", { offerId })).json().data.inquiry.offerReactivation).toEqual(inactive.offerReactivation);
    const now = new Date();
    expect(await worker.settleClaimedDelivery({ deliveryId: inFlight!.delivery.id, state: "scheduled", attemptCount: 1,
      nextAttemptAt: now, providerMessageId: null, lastErrorCode: null, lastErrorMessage: null, processedAt: null, now })).toBe(true);
    const deliveries = await core.client`select state from deliveries where inquiry_id = ${context.inquiryId} and kind = 'offer'`;
    expect(deliveries.map(({ state }) => state)).toEqual(["cancelled", "cancelled"]);
    expect((await app.inject({ url: `${guestPath}?lang=en` })).body).toContain("This proposal is no longer available.");
    expect((await app.inject({ url: publicPath })).json().error.code).toBe("OFFER_REVOKED");
    const blocked = await app.inject({ method: "POST", url: `${publicPath}/accept`, payload: { option: 0, offerId } });
    expect(blocked.statusCode).toBe(410);

    const reopen = (revokedAt: string, keepDeadline: boolean) => change("reactivate", { offerId, revokedAt, keepDeadline });
    const kept = await reopen(inactive.offerReactivation.revokedAt, true);
    expect(kept.statusCode, kept.body).toBe(200);
    expect(kept.json().data.inquiry).toMatchObject({
      offerExpiresAt: first.offerExpiresAt, proposalLinks: first.proposalLinks, offerReactivation: null,
    });
    expect((await app.inject({ url: publicPath })).json().data.offer.id).toBe(offerId);

    const second = await change("deactivate", { offerId });
    expect(second.statusCode, second.body).toBe(200);
    const { revokedAt } = second.json().data.inquiry.offerReactivation;
    expect((await settings(72)).statusCode).toBe(200);
    await core.client`update offer_versions set expires_at = now() - interval '1 second' where id = ${offerId}`;
    const changed = await reopen(revokedAt, true);
    expect(changed.statusCode).toBe(409);
    expect(changed.json().error.code).toBe("OFFER_DEADLINE_CHANGED");
    const before = Date.now();
    const renewed = await reopen(revokedAt, false);
    expect(renewed.statusCode, renewed.body).toBe(200);
    const updated = renewed.json().data.inquiry;
    const renewalStart = Date.parse(updated.offerExpiresAt) - 72 * 3_600_000;
    expect(renewalStart).toBeGreaterThanOrEqual(before);
    expect(renewalStart).toBeLessThanOrEqual(Date.now());
    expect(updated.proposalLinks).toEqual(first.proposalLinks);
    expect((await reopen(revokedAt, false)).json().data.inquiry.offerExpiresAt).toBe(updated.offerExpiresAt);

    expect((await app.inject({ method: "POST", url: `${publicPath}/accept`, payload: { option: 0, offerId } })).statusCode).toBe(200);
    expect((await change("deactivate", { offerId })).json().error.code).toBe("RESERVATION_ACCEPTED");
    const deleted = await app.inject({ method: "DELETE", url: `/v1/inquiries/${context.inquiryId}/offers/${offerId}`, headers: context.headers });
    expect(deleted.statusCode).toBe(409);
    expect(deleted.json().error.code).toBe("RESERVATION_ACCEPTED");
  });

  it("permanently deletes only the selected proposal, its revisions and its deliveries", async () => {
    const context = await setup();
    const saved = await context.send(null);
    expect(saved.statusCode, saved.body).toBe(201);
    const survivorId = saved.json().data.inquiry.currentOfferId;
    const sent = await context.send(null);
    expect(sent.statusCode, sent.body).toBe(201);
    const originalId = sent.json().data.inquiry.currentOfferId;
    const guestPath = new URL(sent.json().data.inquiry.proposalLinks.guestUrl).pathname;
    const revised = await context.send(originalId, randomUUID(), { sendNotifications: false });
    expect(revised.statusCode, revised.body).toBe(201);
    const revisedId = revised.json().data.inquiry.currentOfferId;
    const remove = (id: string, headers = context.headers) =>
      app.inject({ method: "DELETE", url: `/v1/inquiries/${context.inquiryId}/offers/${id}`, headers });

    const otherHotel = await setup();
    expect((await remove(revisedId, otherHotel.headers)).statusCode).toBe(404);
    expect((await remove(originalId)).statusCode).toBe(409);
    expect((await app.inject(guestPath)).statusCode).toBe(200);

    for (const response of await Promise.all([remove(revisedId), remove(revisedId)])) {
      expect(response.statusCode, response.body).toBe(200);
      expect(response.json().data.inquiry).toMatchObject({
        currentOfferId: survivorId, offers: [{ proposalVersionId: survivorId, status: "available" }],
      });
    }
    expect((await app.inject(guestPath)).statusCode).toBe(404);
    const survivorToken = await context.tokenFor(survivorId);
    expect((await app.inject(`/v1/public/offers/${survivorToken}`)).statusCode).toBe(200);
    const [remainingOffers, remainingDeliveries] = await Promise.all([
      core.client`select id from offer_versions where inquiry_id = ${context.inquiryId}`,
      core.client`select distinct offer_version_id from deliveries where inquiry_id = ${context.inquiryId} and kind = 'offer'`,
    ]);
    expect(remainingOffers.map(({ id }) => id)).toEqual([survivorId]);
    expect(remainingDeliveries.map(({ offer_version_id }) => offer_version_id)).toEqual([survivorId]);

    const last = await remove(survivorId);
    expect(last.statusCode, last.body).toBe(200);
    expect(last.json().data.inquiry).toMatchObject({ currentOfferId: null, offers: [], proposalLinks: null });
    const [inquiry] = await core.client`select current_offer_id from inquiries where id = ${context.inquiryId}`;
    expect(inquiry!.current_offer_id).toBeNull();
  });

  it("saves separate profile terms, shares the cancellation default and freezes the terms on sent proposals", async () => {
    const context = await setup();
    const settings = { defaultDepositPercent: 20, proposalDeadlineHours: 48, cancellationPolicy: "Cancel up to 48 hours before arrival." };
    const editProfile = (payload: object) => app.inject({ method: "PATCH", url: "/v1/hotel", headers: context.headers, payload });
    const loadProfile = () => app.inject({ method: "GET", url: "/v1/hotel", headers: context.headers });
    const termsText = "**Quiet hours** start at 22:00.\n- Keep noise down\n- Use the side entrance";
    expect((await editProfile({ termsText })).statusCode).toBe(200);
    expect((await app.inject({ method: "PUT", url: "/v1/offer-settings", headers: context.headers, payload: settings })).statusCode).toBe(200);
    expect((await loadProfile()).json().data.hotel).toMatchObject({ termsText, bookingMethod: null, cancellationPolicy: settings.cancellationPolicy });

    const bookingMethod = "Reply to the hotel.\nMention the <proposal> number.";
    const cancellationPolicy = "Cancel up to 24 hours before arrival.";
    expect((await editProfile({ bookingMethod, cancellationPolicy })).statusCode).toBe(200);
    expect((await loadProfile()).json().data.hotel).toMatchObject({ termsText, bookingMethod, cancellationPolicy });
    const loadSettings = () => app.inject({ method: "GET", url: "/v1/offer-settings", headers: context.headers });
    expect((await loadSettings()).json().data.settings).toMatchObject({ ...settings, cancellationPolicy });
    const depositChange = await app.inject({ method: "PUT", url: "/v1/offer-settings", headers: context.headers, payload: { defaultDepositPercent: 25 } });
    expect(depositChange.json().data.settings).toMatchObject({ ...settings, defaultDepositPercent: 25, cancellationPolicy });

    const sent = await context.send(null);
    expect(sent.statusCode, sent.body).toBe(201);
    const token = await context.tokenFor(sent.json().data.inquiry.currentOfferId);
    expect((await editProfile({ termsText: "Quiet hours start at 23:00.", bookingMethod: null, cancellationPolicy: "" })).statusCode).toBe(200);
    expect((await loadSettings()).json().data.settings).toMatchObject({ ...settings, defaultDepositPercent: 25, cancellationPolicy: "" });
    const proposal = await app.inject({ method: "GET", url: `/proposal/${token}?lang=en` });
    expect(proposal.statusCode, proposal.body).toBe(200);
    expect(proposal.body).toMatch(/<article class="option-card"[^>]*>.*?<details class="offer-section guest-rules guest-terms".*?Guest terms<\/summary>\s*<div class="guest-rule-content"><ul class="guest-terms-list"><li><strong>Quiet hours<\/strong> start at 22:00\.<\/li><\/ul><ul class="guest-terms-list"><li>Keep noise down<\/li><li>Use the side entrance<\/li><\/ul><\/div>.*?<\/article>/s);
    expect(proposal.body).toContain("<dt>Booking method</dt><dd>Reply to the hotel.\nMention the &lt;proposal&gt; number.</dd>");
    expect(proposal.body).toMatch(/<article class="option-card"[^>]*>.*?<details class="offer-section guest-rules cancellation-section".*?Cancellation policy<\/summary>.*?<\/article>/s);
    expect(proposal.body).toContain(cancellationPolicy);
  });

  it("binds manual confirmations to the opened offer and replays only identical confirmation details", async () => {
    const context = await setup();
    const initial = await context.send(null);
    const offerId = initial.json().data.inquiry.currentOfferId as string;
    const key = randomUUID();
    const results = await Promise.all(Array.from({ length: 5 }, () => confirm(context, offerId, key)));
    for (const result of results) expect(result.statusCode, result.body).toBe(200);
    const [counts] = await core.client`select count(*)::int as total from deliveries where inquiry_id = ${context.inquiryId} and payload->>'source' = 'manual'`;
    expect(counts!.total).toBe(1);
    const automatic = await core.client`select channel, state from deliveries where inquiry_id = ${context.inquiryId} and coalesce(payload->>'source', '') <> 'manual'`;
    expect(automatic).toEqual(expect.arrayContaining([{ channel: "email", state: "cancelled" }, { channel: "whatsapp", state: "scheduled" }]));
    for (const overrides of [{ language: "it" }, { channel: "whatsapp" }, { offerId: randomUUID() }]) {
      const conflict = await confirm(context, offerId, key, overrides);
      expect(conflict.statusCode, conflict.body).toBe(409);
      expect(conflict.json().error.code).toBe("IDEMPOTENCY_CONFLICT");
    }
    const replacement = await context.send(offerId);
    expect(replacement.statusCode, replacement.body).toBe(201);
    const stale = await confirm(context, offerId, randomUUID());
    expect(stale.statusCode, stale.body).toBe(409);
    expect(stale.json().error.code).toBe("OFFERS_CHANGED");
    // A lost-response retry is still successful after a later replacement.
    expect((await confirm(context, offerId, key)).statusCode).toBe(200);
    const newId = replacement.json().data.inquiry.currentOfferId;
    const [current] = await core.client`select count(*)::int as total from deliveries where offer_version_id = ${newId} and payload->>'source' = 'manual'`;
    expect(current!.total).toBe(0);
  });

  it("rejects concurrent cross-inquiry reuse of a hotel-scoped confirmation key", async () => {
    const context = await setup();
    const first = await context.send(null);
    const created = await app.inject({ method: "POST", url: "/v1/inquiries", headers: { ...context.headers, "idempotency-key": randomUUID() }, payload: {
      guest: { name: "Other Guest", email: "other@example.com", phone: "+393331234568" }, checkIn: "2027-01-10", checkOut: "2027-01-12",
      occupancy: { adults: 2, childAges: [] }, mealPlan: "BB", sendOffer: false,
    } });
    expect(created.statusCode, created.body).toBe(201);
    const otherId = created.json().data.inquiryId;
    const second = await app.inject({ method: "POST", url: `/v1/inquiries/${otherId}/offers`, headers: { ...context.headers, "idempotency-key": randomUUID() },
      payload: { baseOfferId: null, offers: [{ roomId: context.roomId, planName: "Other", totalCents: 10000 }] } });
    expect(second.statusCode, second.body).toBe(201);
    const key = randomUUID();
    const results = await Promise.all([confirm(context, first.json().data.inquiry.currentOfferId, key),
      confirm({ ...context, inquiryId: otherId }, second.json().data.inquiry.currentOfferId, key)]);
    expect(results.map(({ statusCode }) => statusCode).sort()).toEqual([200, 409]);
    expect(results.find(({ statusCode }) => statusCode === 409)!.json().error.code).toBe("IDEMPOTENCY_CONFLICT");
  });

  it("cancels queued sends but preserves processing sends and suppresses their subsequent retries", async () => {
    const context = await setup();
    const sent = await context.send(null);
    const offerId = sent.json().data.inquiry.currentOfferId;
    const repository = createPostgresRepositories(core.db);
    // Isolate this channel, then claim as the real worker does.
    await core.client`update deliveries set state = 'cancelled' where inquiry_id = ${context.inquiryId} and channel = 'whatsapp'`;
    const claims = await Promise.all([repository.deliveryWorker.claimNextDelivery(new Date()), repository.deliveryWorker.claimNextDelivery(new Date())]);
    expect(claims.filter(Boolean)).toHaveLength(1);
    const claim = claims.find(Boolean);
    expect(claim?.delivery.offerVersionId).toBe(offerId);
    expect((await confirm(context, offerId, randomUUID())).statusCode).toBe(200);
    const [processing] = await core.client`select state from deliveries where id = ${claim!.delivery.id}`;
    expect(processing!.state).toBe("processing");
    // External delivery may already have started. A retry after its failure
    // must not be claimed once staff have confirmed sending this version.
    await repository.deliveryWorker.settleClaimedDelivery({ deliveryId: claim!.delivery.id, state: "scheduled", attemptCount: 1,
      nextAttemptAt: new Date(), providerMessageId: null, lastErrorCode: "RETRY", lastErrorMessage: null, processedAt: null, now: new Date() });
    const acknowledgement = await repository.deliveryWorker.claimNextDelivery(new Date());
    expect(acknowledgement?.delivery.kind).toBe("inquiry_confirmation");
    expect(acknowledgement?.suppressConfirmation).toBe(true);
    expect(await repository.deliveryWorker.claimNextDelivery(new Date())).toBeNull();
    // Force a creation-time tie to ensure manual confirmation remains visible
    // rather than letting UUID ordering select the old automatic attempt.
    await core.client`update deliveries set created_at = now() where offer_version_id = ${offerId}`;
    const detail = await app.inject({ method: "GET", url: `/v1/inquiries/${context.inquiryId}`, headers: context.headers });
    expect(detail.json().data.inquiry).toMatchObject({ workflowState: "offer_sent", channelStates: { email: "provider_accepted" } });
    const dashboard = await app.inject({ method: "GET", url: "/v1/dashboard?scope=today&status=waiting", headers: context.headers });
    expect(dashboard.json().data.inquiries).toEqual(expect.arrayContaining([expect.objectContaining({ id: context.inquiryId, workflowState: "offer_sent", channelStates: { email: "provider_accepted", whatsapp: "cancelled" } })]));
  });

  it.each([
    { whatsappState: "provider_accepted", suppress: true },
    { whatsappState: "failed", suppress: false },
  ])("checks both proposal channels before claiming the fallback ($whatsappState)", async ({ whatsappState, suppress }) => {
    const context = await setup();
    expect((await context.send(null)).statusCode).toBe(201);
    const repository = createPostgresRepositories(core.db);
    await core.client`update deliveries set state = 'failed' where inquiry_id = ${context.inquiryId} and kind = 'offer' and channel = 'email'`;
    const whatsapp = await repository.deliveryWorker.claimNextDelivery(new Date());
    expect(whatsapp?.delivery.channel).toBe("whatsapp");
    expect(await repository.deliveryWorker.claimNextDelivery(new Date())).toBeNull();
    await core.client`update deliveries set state = ${whatsappState} where id = ${whatsapp!.delivery.id}`;
    const fallback = await repository.deliveryWorker.claimNextDelivery(new Date());
    expect(fallback?.delivery.kind).toBe("inquiry_confirmation");
    expect(fallback?.inquiry).toMatchObject({ id: context.inquiryId, guestName: "Phone guest" });
    expect(fallback?.suppressConfirmation).toBe(suppress);
  });

  it("rejects missing offer IDs, foreign owners and confirmations against expired offers", async () => {
    const context = await setup();
    const sent = await context.send(null);
    const offerId = sent.json().data.inquiry.currentOfferId;
    const missing = await app.inject({ method: "POST", url: `/v1/inquiries/${context.inquiryId}/manual-sent`,
      headers: { ...context.headers, "idempotency-key": randomUUID() }, payload: { channel: "email", language: "en" } });
    expect(missing.statusCode).toBe(400);
    const other = await setup();
    expect((await confirm({ ...context, headers: other.headers }, offerId, randomUUID())).statusCode).toBe(404);
    await core.client`update offer_versions set state = 'expired' where id = ${offerId}`;
    expect((await confirm(context, offerId, randomUUID())).statusCode).toBe(404);
    const [count] = await core.client`select count(*)::int as total from deliveries where inquiry_id = ${context.inquiryId} and payload->>'source' = 'manual'`;
    expect(count!.total).toBe(0);
  });

  it("saves capacity limits and priorities independently when both settings pages save at once", async () => {
    const { headers } = await setup();
    const defaults = await app.inject({ method: "GET", url: "/v1/offer-settings", headers });
    expect(defaults.json().data.settings.automaticRules.roomCapacity)
      .toEqual({ enabled: true, allowLowerPriorityRooms: true, maxEmptyPlaces: 1, minDaysBeforeCheckIn: 0, shortArrivalRules: [] });
    const patchRules = (payload: Record<string, unknown>) =>
      app.inject({ method: "PATCH", url: "/v1/offer-settings/rules", headers, payload });
    for (const response of await Promise.all([
      patchRules({ enabled: true, allowLowerPriorityRooms: true }),
      patchRules({ maxEmptyPlaces: 0, minDaysBeforeCheckIn: 7 }),
    ])) expect(response.statusCode, response.body).toBe(200);
    const saved = await app.inject({ method: "GET", url: "/v1/offer-settings", headers });
    expect(saved.json().data.settings.automaticRules.roomCapacity)
      .toEqual({ enabled: true, allowLowerPriorityRooms: true, maxEmptyPlaces: 0, minDaysBeforeCheckIn: 7, shortArrivalRules: [] });
    expect((await patchRules({ maxEmptyPlaces: -1 })).statusCode).toBe(400);
  });

  it("serializes competing acceptances for the same custom-case room number", async () => {
    const { headers, roomId, hotelId } = await setup();
    const year = new Date().getUTCFullYear() + 1;
    const checkIn = `${year}-06-01`;
    const checkOut = `${year}-06-03`;
    expect((await app.inject({ method: "PATCH", url: `/v1/rooms/${roomId}`, headers,
      payload: { roomNumbers: ["101", "102"] } })).statusCode).toBe(200);
    expect((await app.inject({ method: "POST", url: `/v1/rooms/${roomId}/rates`, headers, payload: {
      planCode: "standard", planName: "Standard", mealPlan: "BB", start: checkIn, endInclusive: checkOut, nightlyBaseCents: 15000,
    } })).statusCode).toBe(201);
    const customRoomCases = [{ name: "Numbered doubles", adults: 2, children: 0, childAges: null, nights: null, dates: null,
      mealPlans: ["BB"], rooms: [{ roomId, excluded: false, units: [
        { number: "102", excluded: false }, { number: "101", excluded: false },
      ] }] }];
    const saved = await app.inject({ method: "PUT", url: "/v1/offer-settings", headers, payload: { customRoomCases } });
    expect(saved.json().data.settings.customRoomCases).toEqual(customRoomCases);
    expect((await app.inject({ method: "PATCH", url: "/v1/offer-settings/rules", headers, payload: { maxEmptyPlaces: 0 } })).statusCode).toBe(200);
    const submit = async () => {
      const response = await app.inject({ method: "POST", url: "/v1/inquiries", headers: { ...headers, "idempotency-key": randomUUID() }, payload: {
        guest: { name: "Guest", email: "guest@example.com" }, checkIn, checkOut,
        occupancy: { adults: 2 }, mealPlan: "BB", receivedVia: "phone", sendOffer: true,
      } });
      expect(response.statusCode, response.body).toBe(201);
      const data = response.json().data;
      const detail = await app.inject({ url: `/v1/inquiries/${data.inquiryId}`, headers });
      return { data, number: detail.json().data.inquiry.offers[0].assignedRoomNumber };
    };
    const first = await submit();
    const second = await submit();
    expect([first.number, second.number]).toEqual(["102", "102"]);
    const accept = ({ data }: typeof first) =>
      app.inject({ method: "POST", url: `/v1/public/offers/${data.proposalUrl.split("/").at(-1)}/accept`, payload: { option: 0 } });
    const responses = await Promise.all([accept(first), accept(second)]);
    expect(responses.map(({ statusCode }) => statusCode).sort()).toEqual([200, 409]);
    expect((await submit()).number).toBe("101");
    const [persisted] = await core.client`select settings from hotel_offer_settings where hotel_id = ${hotelId}`;
    expect(persisted!.settings.customRoomCases).toEqual(customRoomCases);
  });

  it("persists extras and defaults and freezes a calculated alternative stay on the same reservation", async () => {
    const context = await setup();
    const extraId = randomUUID();
    const settings = { extras: [{ id: extraId, name: "Parking", description: "Covered", chargeMode: "per_night", unitPriceCents: 1400, active: true, defaultSelected: true }], defaultDepositPercent: 30, cancellationPolicy: "Flexible cancellation" };
    const saved = await app.inject({ method: "PUT", url: "/v1/offer-settings", headers: context.headers, payload: settings });
    expect(saved.statusCode, saved.body).toBe(200);
    const [stored] = await core.client`select settings from hotel_offer_settings where hotel_id = ${context.hotelId}`;
    expect(stored!.settings).toEqual(settings);
    const rate = await app.inject({ method: "POST", url: `/v1/rooms/${context.roomId}/rates`, headers: context.headers, payload: { planCode: "standard", planName: "Standard", mealPlan: "HB", start: "2027-01-01", endInclusive: "2027-12-31", nightlyBaseCents: 15000 } });
    expect(rate.statusCode, rate.body).toBe(201);
    const sent = await app.inject({ method: "POST", url: `/v1/inquiries/${context.inquiryId}/offers`, headers: { ...context.headers, "idempotency-key": randomUUID() }, payload: { baseOfferId: null, language: "en-GB", offers: [{ roomId: context.roomId, planCode: "standard", pricingMode: "automatic", mealPlan: "HB", checkIn: "2027-02-01", checkOut: "2027-02-04", quotedTotalCents: 49200 }] } });
    expect(sent.statusCode, sent.body).toBe(201);
    expect(sent.json().data.inquiry.locale).toBe("en-GB");
    expect(sent.json().data.inquiry.offers[0]).toMatchObject({ totalCents: 49200, depositCents: 14760, extras: [{ quantity: 3, totalCents: 4200 }] });
    const token = await context.tokenFor(sent.json().data.inquiry.currentOfferId);
    expect((await app.inject({ method: "POST", url: `/v1/public/offers/${token}/accept` })).statusCode).toBe(200);
    const [stay] = await core.client`select reservation_number::text, locale, check_in::text, check_out::text, meal_plan, occupancies from inquiries where id = ${context.inquiryId}`;
    expect(stay).toMatchObject({ reservation_number: context.reservationNumber, locale: "en-GB", check_in: "2027-02-01", check_out: "2027-02-04", meal_plan: "HB", occupancies: [{ adults: 2, childrenAges: [] }] });

    const updatedHotel = await app.inject({ method: "PATCH", url: "/v1/hotel", headers: context.headers,
      payload: { name: "Casa Blu", description: "Overlooking the harbour.", address: "Via Roma 30", locationDescription: "30 meters from the sea", locationLink: { label: "Excellent location", url: "https://maps.example/casa-blu" }, phone: "+39 06 1234567", email: "hello@hotel.example", website: "https://hotel.example/contact", logoUrl: "https://hotel.example/new-logo.png" } });
    expect(updatedHotel.statusCode, updatedHotel.body).toBe(200);
    await createPostgresRepositories(core.db).channels.activateMailConnectionForHotel({
      hotelId: context.hotelId, kind: "smtp", encryptedCredentials: "stored-credentials",
      metadata: { senderEmail: "bookings@hotel.example" }, lastCheckedAt: new Date(), lastErrorCode: null,
    });
    const pending = await app.inject({ method: "GET", url: `/proposal/${token}` });
    expect(pending.statusCode, pending.body).toBe(200);
    expect(pending.body).toContain('<html lang="en">');
    expect(pending.body).toContain('<h1 id="confirmation-title">Dear Phone guest,</h1>');
    expect(pending.body).toContain("Thank you for accepting our stay proposal.");
    expect(pending.body).toContain('<span>Via Roma 30 – <a class="guest-page-location-link" href="#hotel-map">Excellent location</a> – 30 meters from the sea</span>');
    expect(pending.body).toContain('id="hotel-map"');
    expect(pending.body).toContain('<a class="guest-page-brand" href="https://hotel.example/contact"');
    expect(pending.body).toContain('<img class="guest-page-logo" src="https://hotel.example/new-logo.png"');
    expect(pending.body).toContain('<p class="hotel-contact-description">Overlooking the harbour.</p>');
    expect(pending.body).toMatch(/<a class="hotel-contact-action" href="tel:\+39061234567">.*?<span>Call \+39 06 1234567<\/span><\/a>/);
    expect(pending.body).toContain('href="https://wa.me/39061234567"');
    expect(pending.body).toContain('href="mailto:bookings@hotel.example"');
    expect(pending.body).not.toContain('hello@hotel.example');
    expect(pending.body).toContain('href="https://hotel.example/contact"');
    expect(pending.body).toContain("1 February 2027");
    expect(pending.body).toContain("4 February 2027");
    expect(pending.body).toContain("€492.00");
    expect(pending.body).toContain("Booking awaiting confirmation");
    expect(pending.body).toContain("Please look out for the hotel’s confirmation email.");

    const finalised = await app.inject({ method: "POST", url: `/v1/inquiries/${context.inquiryId}/finalise-booking`, headers: context.headers });
    expect(finalised.statusCode, finalised.body).toBe(200);
    const confirmed = await app.inject({ method: "GET", url: `/proposal/${token}?lang=it` });
    expect(confirmed.statusCode, confirmed.body).toBe(200);
    expect(confirmed.body).toContain('<html lang="it">');
    expect(confirmed.body).toContain("Prenotazione confermata");
    expect(confirmed.body).not.toContain('class="booking-status booking-pending"');
  });

  it("defaults the proposal deadline for stored legacy settings and preserves it when older clients save", async () => {
    const context = await setup();
    const getSettings = () => app.inject({ method: "GET", url: "/v1/offer-settings", headers: context.headers });
    const saveSettings = (payload: Record<string, unknown>) => app.inject({ method: "PUT", url: "/v1/offer-settings", headers: context.headers, payload });
    await core.client`insert into hotel_offer_settings (hotel_id, settings)
      values (${context.hotelId}, '{"extras":[],"defaultDepositPercent":30,"cancellationPolicy":""}')`;
    expect((await getSettings()).json().data.settings.proposalDeadlineHours).toBe(168);

    const saved = await saveSettings({ proposalDeadlineHours: 36 });
    expect(saved.statusCode, saved.body).toBe(200);
    expect(saved.json().data.settings.proposalDeadlineHours).toBe(36);
    for (const invalid of [0, -1, 1.5, "24"]) {
      expect((await saveSettings({ proposalDeadlineHours: invalid })).statusCode).toBe(400);
    }

    const legacySave = await saveSettings({ defaultDepositPercent: 45 });
    expect(legacySave.statusCode, legacySave.body).toBe(200);
    expect((await getSettings()).json().data.settings).toMatchObject({ defaultDepositPercent: 45, proposalDeadlineHours: 36 });
  });

  it("retries sending concurrently without creating another reservation, offer set, or delivery", async () => {
    const context = await setup();
    const key = randomUUID();
    const results = await Promise.all(Array.from({ length: 6 }, () => context.send(null, key)));
    expect(results.filter(({ statusCode }) => statusCode === 201)).toHaveLength(1);
    expect(results.filter(({ statusCode }) => statusCode === 200)).toHaveLength(5);
    for (const result of results) expect(result.json().data.inquiry).toMatchObject({ id: context.inquiryId, reservationNumber: context.reservationNumber });
    const [counts] = await core.client`select
      (select count(*)::int from inquiries where hotel_id = ${context.hotelId}) as reservations,
      (select count(*)::int from offer_versions where inquiry_id = ${context.inquiryId}) as offers,
      (select count(*)::int from deliveries where inquiry_id = ${context.inquiryId}) as deliveries`;
    expect(counts).toEqual({ reservations: 1, offers: 1, deliveries: 3 });
  });

  it("saves silently and resends on the same legacy guest link", async () => {
    const context = await setup();
    const sent = await context.send(null);
    const original = sent.json().data.inquiry;
    const token = await context.tokenFor(original.currentOfferId);
    const path = `/proposal/${token}`;
    // Older offers stored their URLs only in the delivery payload.
    await core.client`update offer_versions set proposal_url_ciphertext = null where id = ${original.currentOfferId}`;
    const manualKey = randomUUID();
    expect((await confirm(context, original.currentOfferId, manualKey)).statusCode).toBe(200);
    const before = await app.inject({ method: "GET", url: path });
    expect(before.body).toContain(`name="offerId" value="${original.currentOfferId}"`);
    const deliveryRows = () => core.client`select id, state, channel from deliveries
      where inquiry_id = ${context.inquiryId} and kind = 'offer' order by id`;
    const previousDeliveries = await deliveryRows();
    const key = randomUUID();
    const changes = { sendNotifications: false, note: "Quiet edit for the guest" };
    const saved = await context.send(original.currentOfferId, key, changes);
    expect(saved.statusCode, saved.body).toBe(201);
    const revision = saved.json().data.inquiry;
    expect(revision).toMatchObject({ workflowState: "offer_sent", channelStates: { email: "provider_accepted", whatsapp: "scheduled" } });
    expect(revision.offers[0].expiresAt).toBe(original.offers[0].expiresAt);
    expect(await deliveryRows()).toEqual(previousDeliveries);
    expect((await context.send(original.currentOfferId, key, changes)).statusCode).toBe(200);
    expect((await confirm(context, original.currentOfferId, manualKey)).statusCode).toBe(200);
    const dashboard = await app.inject({ method: "GET", url: "/v1/dashboard?scope=today&status=waiting", headers: context.headers });
    expect(dashboard.json().data.inquiries).toEqual(expect.arrayContaining([expect.objectContaining({ id: context.inquiryId, currentOfferId: revision.currentOfferId })]));
    const page = await app.inject({ method: "GET", url: path });
    expect(page.body).toContain(changes.note);
    expect(page.body).toContain(`name="offerId" value="${revision.currentOfferId}"`);
    const stale = await app.inject({ method: "POST", url: `${path}/accept`, payload: { option: 0, offerId: original.currentOfferId } });
    expect(stale.statusCode).toBe(303);
    expect(stale.headers.location).toBe(path);
    const latest = await app.inject({ method: "GET", url: `/v1/public/offers/${token}` });
    expect(latest.json().data.offer).toMatchObject({ id: revision.currentOfferId, state: "active" });
    const share = await app.inject({ method: "GET", url: `/v1/inquiries/${context.inquiryId}/share-message?channel=email`, headers: context.headers });
    expect(new URL(share.json().data.message.proposalUrl).pathname).toBe(path);
    await core.client`update deliveries set state = 'cancelled'
      where inquiry_id = ${context.inquiryId} and kind = 'inquiry_confirmation'`;
    const repository = createPostgresRepositories(core.db);
    const pending = await repository.deliveryWorker.claimNextDelivery(new Date());
    expect(pending?.delivery).toMatchObject({ channel: "whatsapp", offerVersionId: original.currentOfferId });
    expect(pending?.offer).toMatchObject({ id: revision.currentOfferId });

    const resent = await context.send(revision.currentOfferId, randomUUID(), { sendNotifications: true, note: "Resent revision" });
    expect(resent.statusCode, resent.body).toBe(201);
    const resentId = resent.json().data.inquiry.currentOfferId;
    const resendJobs = await core.client`select channel, payload from deliveries where offer_version_id = ${resentId} order by channel`;
    expect(resendJobs.map(({ channel }) => channel)).toEqual(["email", "whatsapp"]);
    for (const { payload } of resendJobs) expect(new URL(unsealPrivateValue(payload.proposalUrlCiphertext, env.AUTH_SECRET)).pathname).toBe(path);
    expect((await app.inject({ method: "GET", url: path })).body).toContain("Resent revision");
    const accepted = await app.inject({ method: "POST", url: `${path}/accept`, payload: { option: 0, offerId: resentId } });
    expect(accepted.statusCode, accepted.body).toBe(303);
    expect((await app.inject({ method: "GET", url: `/v1/public/offers/${token}` })).json().data.offer).toMatchObject({ id: resentId, state: "accepted" });
  });

  it("uses the hotel deadline for separate links and accepts only one across the reservation", async () => {
    const context = await setup();
    const path = `/v1/inquiries/${context.inquiryId}/offers`;
    const choice = (index: number) => ({
      roomId: context.roomId, planName: `Offer ${index}`, totalCents: 20_000 + index, validityHours: index * 24,
    });
    const send = (offers: ReturnType<typeof choice>[], baseOfferId: string | null = null, sendNotifications = true) => app.inject({
      method: "POST", url: path, headers: { ...context.headers, "idempotency-key": randomUUID() },
      payload: { baseOfferId, offers, sendNotifications },
    });
    const view = (token: string) => app.inject({ url: `/v1/public/offers/${token}` });
    const accept = (token: string) => app.inject({ method: "POST", url: `/v1/public/offers/${token}/accept` });

    const first = await send([choice(1), choice(2)]);
    expect(first.statusCode, first.body).toBe(201);
    const [short, long] = first.json().data.inquiry.offers;
    expect(long.expiresAt).toBe(short.expiresAt);
    const shortToken = await context.tokenFor(short.proposalVersionId);
    const longToken = await context.tokenFor(long.proposalVersionId);
    expect(shortToken).not.toBe(longToken);
    const edit = await send([{ ...choice(2), planName: "Revised offer" }], long.proposalVersionId, false);
    expect(edit.statusCode, edit.body).toBe(201);
    const revised = edit.json().data.inquiry.offers[1];
    expect(revised.expiresAt).toBe(long.expiresAt);

    const more = await send(Array.from({ length: 7 }, (_, index) => choice(index + 3)));
    expect(more.statusCode, more.body).toBe(201);
    const contenders = await Promise.all([send([choice(10)]), send([choice(11)])]);
    expect(contenders.map(({ statusCode }) => statusCode).sort()).toEqual([201, 409]);
    expect(contenders.find(({ statusCode }) => statusCode === 409)!.json().error.code).toBe("OFFER_LIMIT");
    const detail = contenders.find(({ statusCode }) => statusCode === 201)!.json().data.inquiry;
    expect(detail.offers).toHaveLength(10);
    expect(detail.offers.every(({ status }: { status: string }) => status === "available")).toBe(true);
    expect((await view(shortToken)).json().data.offer.expiresAt).toBe(short.expiresAt);
    expect((await view(longToken)).json().data.offer).toMatchObject({ id: revised.proposalVersionId, expiresAt: long.expiresAt, state: "active" });
    const jobs = await core.client`select count(*)::int as total from deliveries
      where inquiry_id = ${context.inquiryId} and kind = 'offer' and state = 'scheduled'`;
    expect(jobs[0]?.total).toBe(20);

    await core.client`update offer_versions set expires_at = now() - interval '1 second' where id = ${short.proposalVersionId}`;
    expect((await accept(shortToken)).json().error.code).toBe("OFFER_EXPIRED");
    expect((await view(longToken)).statusCode).toBe(200);
    const latestToken = await context.tokenFor(detail.currentOfferId);
    const anotherToken = await context.tokenFor(detail.offers[2].proposalVersionId);
    const results = await Promise.all([accept(longToken), accept(anotherToken)]);
    expect(results.map(({ statusCode }) => statusCode).sort()).toEqual([200, 410]);
    expect((await accept(latestToken)).json().error.code).toBe("OFFER_EXPIRED");
    const accepted = results.find(({ statusCode }) => statusCode === 200)!.json().data.offer;
    const updated = (await app.inject({ url: `/v1/inquiries/${context.inquiryId}`, headers: context.headers })).json().data.inquiry;
    expect(updated).toMatchObject({ currentOfferId: accepted.id, workflowState: "requires_confirmation", reservationNumber: context.reservationNumber });
    expect(updated.offers.map(({ status }: { status: string }) => status).sort()).toEqual(["accepted", ...Array(9).fill("expired")]);
    const remaining = await core.client`select count(*)::int as total from deliveries
      where inquiry_id = ${context.inquiryId} and kind = 'offer' and state = 'scheduled'`;
    expect(remaining[0]?.total).toBe(0);
    expect((await send([choice(12)])).json().error.code).toBe("RESERVATION_ACCEPTED");
    const dashboard = await app.inject({ url: "/v1/dashboard?scope=actions&status=payment", headers: context.headers });
    expect(dashboard.json().data.inquiries).toEqual(expect.arrayContaining([expect.objectContaining({ currentOfferId: accepted.id })]));
  });

  it("schedules offer review reminders after a send and suppresses them after acceptance", async () => {
    const context = await setup();
    const settings = await app.inject({ method: "PUT", url: "/v1/expiration-settings", headers: context.headers,
      payload: { offerLinkHours: 48, offerReminderHours: 2 } });
    expect(settings.statusCode, settings.body).toBe(200);
    const sent = await context.send(null);
    expect(sent.statusCode, sent.body).toBe(201);
    const offerId = sent.json().data.inquiry.currentOfferId;
    const token = await context.tokenFor(offerId);
    const worker = createPostgresRepositories(core.db).deliveryWorker;
    const now = new Date();
    const first = await worker.claimNextDelivery(now);
    expect(first?.delivery.kind).toBe("offer");
    const settled = {
      deliveryId: first!.delivery.id, state: "provider_accepted" as const, attemptCount: 1, nextAttemptAt: now,
      providerMessageId: null, lastErrorCode: null, lastErrorMessage: null, processedAt: now, now,
    };
    expect(await worker.settleClaimedDelivery(settled)).toBe(true);
    expect(await worker.settleClaimedDelivery(settled)).toBe(false);
    const reminders = await core.client`select id, extract(epoch from next_attempt_at) * 1000 as due_ms, channel from deliveries
      where inquiry_id = ${context.inquiryId} and kind = 'offer_review_reminder'`;
    expect(reminders).toHaveLength(1);
    expect(reminders[0]?.channel).toBe(first?.delivery.channel);
    const due = new Date(now.getTime() + 2 * 3_600_000);
    expect(Number(reminders[0]?.due_ms)).toBe(due.getTime());
    await core.client`update deliveries set next_attempt_at = ${new Date(due.getTime() + 1).toISOString()}
      where inquiry_id = ${context.inquiryId} and id <> ${reminders[0]!.id} and state = 'scheduled'`;
    const pending = await worker.claimNextDelivery(due);
    expect(pending).toMatchObject({ delivery: { id: reminders[0]?.id, kind: "offer_review_reminder" }, suppressReminder: false });
    expect(await worker.settleClaimedDelivery({ ...settled, deliveryId: pending!.delivery.id, state: "scheduled", nextAttemptAt: due })).toBe(true);
    expect((await app.inject({ method: "POST", url: `/v1/public/offers/${token}/accept`, payload: { option: 0 } })).statusCode).toBe(200);
    expect(await worker.claimNextDelivery(due)).toMatchObject({ delivery: { id: pending!.delivery.id }, suppressReminder: true });
  });

  it("enables attached payment atomically for only the accepted proposal", async () => {
    const context = await setup();
    const paymentSettings = "/v1/payment-availability-settings";
    const rule = { enabled: true, roomIds: [context.roomId], checkInFrom: "2027-01-01", checkOutBy: "2027-01-31",
      minNights: 2, maxNights: 3, maxGuests: 1, mealPlans: ["BB"] };
    expect((await app.inject({ method: "PUT", url: paymentSettings, headers: context.headers, payload: rule })).statusCode).toBe(200);
    expect((await app.inject({ url: paymentSettings, headers: context.headers })).json().data.rule)
      .toEqual({ enabled: true, roomIds: [], checkInFrom: null, checkOutBy: null,
        minNights: null, maxNights: null, maxGuests: null, mealPlans: [] });
    expect((await app.inject({ url: "/v1/offer-settings", headers: context.headers })).statusCode).toBe(200);
    const sent = await app.inject({ method: "POST", url: `/v1/inquiries/${context.inquiryId}/offers`, headers: { ...context.headers, "idempotency-key": randomUUID() }, payload: {
      baseOfferId: null, offers: [
        { roomId: context.roomId, planName: "One", totalCents: 20_000, depositPercent: 30, attachPayment: true },
        { roomId: context.roomId, planName: "Two", totalCents: 24_000, depositPercent: 25, attachPayment: true },
      ],
    } });
    expect(sent.statusCode, sent.body).toBe(201);
    const ids = sent.json().data.inquiry.offers.map(({ proposalVersionId }: { proposalVersionId: string }) => proposalVersionId);
    const tokens = await Promise.all(ids.map(context.tokenFor));
    const results = await Promise.all(tokens.map((token) => app.inject({ method: "POST", url: `/v1/public/offers/${token}/accept`, payload: { option: 0 } })));
    expect(results.map(({ statusCode }) => statusCode).sort()).toEqual([200, 410]);
    const winner = results.findIndex(({ statusCode }) => statusCode === 200);
    const [payment] = await core.client`select offer_version_id, amount_cents from deposit_payments where inquiry_id = ${context.inquiryId}`;
    expect(payment).toMatchObject({ offer_version_id: ids[winner], amount_cents: 6_000 });
    expect((await app.inject(`/proposal/${tokens[winner]}?lang=en`)).body).toContain("Confirm your stay");
    expect((await app.inject({ method: "POST", url: `/proposal/${tokens[1 - winner]}/payment/bank` })).statusCode).toBe(404);
  });

  it("queues a single deposit link per channel and settles both under concurrent workers", async () => {
    const context = await setup();
    const settings = await app.inject({ method: "PUT", url: "/v1/offer-settings", headers: context.headers,
      payload: { defaultDepositPercent: 30, proposalDeadlineHours: 48, cancellationPolicy: "Cancel at least 48 hours before arrival." } });
    expect(settings.statusCode, settings.body).toBe(200);
    const expirations = await app.inject({ method: "PUT", url: "/v1/expiration-settings", headers: context.headers,
      payload: { offerLinkHours: 48, paymentLinkHours: 72, paymentReminderHours: 4 } });
    expect(expirations.statusCode, expirations.body).toBe(200);
    const sent = await context.send(null);
    expect(sent.statusCode, sent.body).toBe(201);
    const offerId = sent.json().data.inquiry.currentOfferId;
    const token = await context.tokenFor(offerId);
    expect((await app.inject({ method: "POST", url: `/v1/public/offers/${token}/accept`, payload: { option: 0 } })).statusCode).toBe(200);

    const queue = () => app.inject({ method: "POST", url: `/v1/inquiries/${context.inquiryId}/payment-link`, headers: context.headers });
    const results = await Promise.all([queue(), queue()]);
    expect(results.map(({ statusCode }) => statusCode)).toEqual([202, 202]);
    const payment = await core.client`select id, amount_cents, currency, expires_at - created_at = interval '72 hours' as has_deadline
      from deposit_payments where inquiry_id = ${context.inquiryId}`;
    expect(payment).toHaveLength(1);
    expect(payment[0]).toMatchObject({ amount_cents: 6_001, currency: "EUR", has_deadline: true });
    const deliveries = await core.client`select id, channel from deliveries where inquiry_id = ${context.inquiryId} and kind = 'payment_link' order by channel`;
    expect(deliveries.map(({ channel }) => channel)).toEqual(["email", "whatsapp"]);
    await core.client`update deliveries set state = 'processing' where inquiry_id = ${context.inquiryId} and kind = 'payment_link'`;
    const repository = createPostgresRepositories(core.db).deliveryWorker;
    const now = new Date();
    expect(await Promise.all(deliveries.map(({ id }) => repository.settleClaimedDelivery({
      deliveryId: id, state: "provider_accepted", attemptCount: 1, nextAttemptAt: now, providerMessageId: null,
      lastErrorCode: null, lastErrorMessage: null, processedAt: now, now,
    })))).toEqual([true, true]);
    const [closed] = await core.client`select closed_at is not null as sent from inquiries where id = ${context.inquiryId}`;
    expect(closed?.sent).toBe(true);
    const due = new Date(now.getTime() + 4 * 3_600_000);
    async function claimPaymentReminders(suppressed: boolean) {
      const claimable = [];
      for (let job; (job = await repository.claimNextDelivery(due));) claimable.push(job);
      const reminders = claimable.filter(({ delivery }) => delivery.kind === "payment_reminder");
      expect(reminders.map(({ delivery, suppressReminder }) => [delivery.channel, delivery.nextAttemptAt, suppressReminder]))
        .toEqual(expect.arrayContaining([["email", due, suppressed], ["whatsapp", due, suppressed]]));
      expect(reminders).toHaveLength(2);
    }
    const rescheduleReminders = () => core.client`update deliveries set state = 'scheduled'
      where inquiry_id = ${context.inquiryId} and kind = 'payment_reminder'`;

    // Older proposals could have a selected option and a sent payment link before guest acceptance.
    await core.client`update offer_versions set state = 'active', accepted_at = null where id = ${offerId}`;
    await claimPaymentReminders(true);
    await rescheduleReminders();
    expect((await app.inject({ method: "POST", url: `/v1/public/offers/${token}/accept`, payload: { option: 0 } })).statusCode).toBe(200);
    await claimPaymentReminders(false);
    await rescheduleReminders();

    const [guestLink] = await core.client`select payload from deliveries where inquiry_id = ${context.inquiryId} and kind = 'payment_link' limit 1`;
    const paymentUrl = unsealPrivateValue(guestLink!.payload.urlCiphertext, env.AUTH_SECRET);
    const nexiPath = new URL(paymentUrl).pathname + "/payment/nexi";
    // A legacy offer stores its guest URL only in the original proposal delivery.
    await core.client`update offer_versions set proposal_url_ciphertext = null where id = ${offerId}`;
    const unaccepted = await app.inject({ method: "POST", url: nexiPath });
    expect(unaccepted.statusCode, unaccepted.body).toBe(400);
    expect(unaccepted.json().error.code).toBe("CANCELLATION_POLICY_NOT_ACCEPTED");
    const choices = await Promise.all([nexiPath, nexiPath].map((url) => app.inject({
      method: "POST", url, headers: { "content-type": "application/x-www-form-urlencoded" }, payload: "cancellationPolicyAccepted=1",
    })));
    expect(choices.map(({ statusCode }) => statusCode)).toEqual([303, 303]);
    const notices = await core.client`select payload from deliveries
      where inquiry_id = ${context.inquiryId} and kind = 'hotel_payment_notice'`;
    expect(notices).toEqual([{ payload: { amountCents: 6001, currency: "EUR", method: "nexi" } }]);
    await claimPaymentReminders(true);
  });

  it("serializes editing against acceptance of the previous email link", async () => {
    const context = await setup();
    const sent = await context.send(null);
    const offerId = sent.json().data.inquiry.currentOfferId;
    const token = await context.tokenFor(offerId);
    const [edit, accept] = await Promise.all([
      context.send(offerId),
      app.inject({ method: "POST", url: `/v1/public/offers/${token}/accept`, payload: { option: 0, offerId } }),
    ]);
    expect([[201, 409], [409, 200]]).toContainEqual([edit.statusCode, accept.statusCode]);
    const [row] = await core.client`select count(*)::int as reservations from inquiries where hotel_id = ${context.hotelId}`;
    expect(row!.reservations).toBe(1);
    if (edit.statusCode === 201) {
      const previous = await app.inject({ method: "GET", url: `/proposal/${token}` });
      expect(previous.statusCode).toBe(200);
      expect(previous.body).toContain(`name="offerId" value="${edit.json().data.inquiry.currentOfferId}"`);
      expect(accept.json().error.code).toBe("OFFER_UPDATED");
    }
  });
});
