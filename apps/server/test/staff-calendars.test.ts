import { randomUUID } from "node:crypto";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import type { FastifyInstance } from "fastify";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { AvailabilityRoom, MealPlan } from "@hotel/contracts";
import { calendarRatesByDate } from "@hotel/domain";
import { demoOfferSnapshot } from "@hotel/templates";
import { createApp } from "../src/app.js";
import { createPublicToken, hashPublicToken } from "../src/lib/public-token.js";
import { createDatabase } from "../src/db/client.js";
import { createPostgresRepositories } from "../src/repositories/postgres.js";
import { createMemoryRepositories } from "./helpers/memory-repositories.js";

const env = { AUTH_SECRET: "calendar-test-secret-that-is-at-least-32-characters", SESSION_TTL_DAYS: 30, corsOrigins: [] };
const range = { start: "2027-03-27", endExclusive: "2027-03-30" };
const availability = "/v1/room-availability";
const schedule = "/v1/reservation-schedule";
const databaseUrl = process.env.CALENDAR_TEST_DATABASE_URL;

describe.each(databaseUrl ? ["memory", "postgres"] : ["memory"])("staff calendars (%s)", (backend) => {
  const db = backend === "postgres" ? createDatabase(databaseUrl!) : null;
  const repositories = db ? createPostgresRepositories(db.db) : createMemoryRepositories();
  let app: FastifyInstance;
  const owners: Array<{ userId: string; hotelId: string }> = [];

  beforeAll(async () => {
    if (db) await migrate(db.db, { migrationsFolder: "./drizzle" });
    app = await createApp({ env, repositories });
  }, 20_000);
  afterAll(async () => {
    await app?.close();
    if (db) {
      for (const owner of owners) {
        await db.client`DELETE FROM hotels WHERE id = ${owner.hotelId}`;
        await db.client`DELETE FROM users WHERE id = ${owner.userId}`;
      }
      await db.client.end();
    }
  });

  async function owner() {
    const registration = await app.inject({ method: "POST", url: "/v1/auth/register", payload: {
      email: `calendar-${randomUUID()}@example.com`, password: "example-password",
    } });
    const headers = { authorization: `Bearer ${registration.json().data.accessToken}` };
    const hotel = await app.inject({ method: "POST", url: "/v1/hotel", headers, payload: { name: "Test", city: "Rome" } });
    const userId = registration.json().data.user.id as string;
    const hotelId = hotel.json().data.hotel.id as string;
    owners.push({ userId, hotelId });
    async function get(path: string, dates: typeof range & { near?: string } = range) {
      const result = await app.inject({ method: "GET", headers, url: path, query: dates });
      expect(result.statusCode, result.body).toBe(200);
      expect(result.headers["cache-control"]).toBe("private, no-store");
      return result.json().data;
    }
    async function addRate(roomId: string, start: string, endInclusive: string, active = true, nightlyBaseCents = 10_000, planCode = "standard") {
      const response = await app.inject({ method: "POST", url: `/v1/rooms/${roomId}/rates`, headers,
        payload: { planCode, planName: planCode, mealPlan: "BB", start, endInclusive, nightlyBaseCents, active } });
      expect(response.statusCode, response.body).toBe(201);
      return response.json().data.ratePeriod.id as string;
    }
    return {
      headers, hotelId, userId, addRate,
      async create(name: string, roomNumbers: string[] = [], withRate = true) {
        const response = await app.inject({ method: "POST", url: "/v1/rooms", headers,
          payload: { name, roomCount: 4, roomNumbers, maxGuests: 2, maxAdults: 2 } });
        expect(response.statusCode).toBe(201);
        const roomId = response.json().data.room.id as string;
        if (withRate) await addRate(roomId, "2026-12-01", "2027-10-31");
        return roomId;
      },
      async rooms(dates = range): Promise<AvailabilityRoom[]> { return (await get(availability, dates)).rooms; },
      async stays(dates = range) { return (await get(schedule, dates)).stays; },
      async nearest(path: string, near: string) { return (await get(path, { ...range, near })).nearestDay; },
      async capacity() { return (await get(schedule)).roomCapacity; },
      async change(roomId: string, availableCount: number | null, fields: Record<string, unknown> = {}) {
        const result = await app.inject({ method: "PUT", url: availability, headers, payload: { ...range, roomId, availableCount, ...fields } });
        return result.statusCode;
      },
      async edit(roomId: string, payload: Record<string, unknown>) {
        const result = await app.inject({ method: "PATCH", url: "/v1/rooms/" + roomId, headers, payload });
        expect(result.statusCode, result.body).toBe(200);
      },
    };
  }

  it("authenticates, scopes to the signed-in hotel and rejects invalid ranges and targets", async () => {
    const a = await owner(), b = await owner();
    const roomId = await a.create("Double", ["01", "02"]);
    const other = await b.create("Suite", ["01"]);
    const roomUnitId = (await b.rooms())[0]!.units[0]!.id;
    for (const url of [availability, schedule]) {
      expect((await app.inject({ method: "GET", url, query: range })).statusCode).toBe(401);
      for (const query of [{ ...range, hotelId: b.hotelId }, { ...range, start: range.endExclusive },
        { ...range, start: "2027-02-29" }, { ...range, start: "2026-11-01" }]) {
        expect((await app.inject({ method: "GET", url, query, headers: a.headers })).statusCode).toBe(400);
      }
    }
    expect((await app.inject({ method: "PUT", url: availability, payload: { ...range, roomId, availableCount: 0 } })).statusCode).toBe(401);
    expect(await a.change(other, 0)).toBe(404);
    expect(await a.change(roomId, 0, { roomUnitId })).toBe(404);
    expect(await a.change(roomId, 1, { roomUnitId })).toBe(400);
    expect(await a.change(roomId, 3)).toBe(422);
    for (const count of [-1, 0.5]) expect(await a.change(roomId, count)).toBe(400);
    for (const fields of [{ hotelId: b.hotelId }, { start: range.endExclusive }, { endExclusive: "2028-04-01" }]) {
      expect(await a.change(roomId, 0, fields)).toBe(400);
    }
    expect(await a.rooms()).toMatchObject([{ roomId, nights: [{ available: 2 }, { available: 2 }, { available: 2 }] }]);
    await a.edit(roomId, { active: false });
    expect(await a.rooms()).toEqual([]);
    expect(await a.change(roomId, 0)).toBe(404);
  });

  it("uses the hotel's active room count for the schedule regardless of nightly limits", async () => {
    const a = await owner(), b = await owner();
    await b.create("Suite");
    expect(await a.capacity()).toBe(0);
    const double = await a.create("Double", ["01", "02"]);
    const twin = await a.create("Twin");
    expect(await a.capacity()).toBe(6);
    expect(await a.change(twin, 0)).toBe(204);
    expect(await a.capacity()).toBe(6);
    await a.edit(double, { active: false });
    expect(await a.capacity()).toBe(4);
    expect((await app.inject({ method: "DELETE", url: "/v1/rooms/" + twin, headers: a.headers })).statusCode).toBe(204);
    expect(await a.capacity()).toBe(0);
  });

  it("loads up to 123 days in one request for either staff calendar", async () => {
    const a = await owner();
    const roomId = await a.create("Double");
    const dates = { start: "2027-07-01", endExclusive: "2027-11-01" };
    expect(await a.change(roomId, 0, { ...dates, start: "2027-10-31" })).toBe(204);
    const [room] = await a.rooms(dates);
    expect(room!.nights).toHaveLength(123);
    expect(room!.nights[0]).toMatchObject({ date: "2027-07-01", available: 4 });
    expect(room!.nights[122]).toMatchObject({ date: "2027-10-31", available: 0 });
    expect(await a.stays(dates)).toEqual([]);
    for (const url of [availability, schedule]) {
      const response = await app.inject({ method: "GET", headers: a.headers, url, query: { ...dates, endExclusive: "2027-11-02" } });
      expect(response.statusCode).toBe(400);
    }
  });

  it("returns current guest limits, room priority, features and name translations with the calendar inventory", async () => {
    const a = await owner();
    const roomId = await a.create("Garden suite", ["101", "102"]);
    expect(await a.rooms()).toMatchObject([{ roomId, maxAdults: 2, maxChildren: 0, maxGuests: 2, amenities: [] }]);
    const settings = { maxAdults: 3, maxChildren: 2, maxGuests: 4, bookingPreference: 6, amenities: ["Balcony", "Piano"], nameTranslations: { it: "Suite con giardino", en: "Garden suite" } };
    await a.edit(roomId, settings);
    expect(await a.rooms()).toMatchObject([{ roomId, ...settings, nights: [{ available: 2 }, { available: 2 }, { available: 2 }] }]);
  });

  it("updates only the selected nights, respects capacity changes and leaves inventory untouched", async () => {
    const a = await owner();
    const roomId = await a.create("Suite");
    const inventory = async () => (await app.inject({ method: "GET", url: "/v1/rooms", headers: a.headers })).json();
    const initial = await inventory();
    expect(await a.change(roomId, 3)).toBe(204);
    expect(await a.change(roomId, 0, { start: "2027-03-28", endExclusive: "2027-03-29" })).toBe(204);
    expect(await a.change(roomId, null, { start: "2027-03-29" })).toBe(204);
    const counts = async () => (await a.rooms())[0]!.nights.map(({ available }) => available);
    expect(await counts()).toEqual([3, 0, 4]);
    expect(await inventory()).toEqual(initial);
    await a.edit(roomId, { roomCount: 2 });
    expect(await counts()).toEqual([2, 0, 2]);
    expect(await Promise.all([a.change(roomId, 0), a.change(roomId, 1)])).toEqual([204, 204]);
    expect(new Set(await counts()).size).toBe(1);
    expect((await app.inject({ method: "DELETE", url: "/v1/rooms/" + roomId, headers: a.headers })).statusCode).toBe(204);
    expect(await a.rooms()).toEqual([]);
    expect(await a.change(roomId, null)).toBe(404);
  });

  it("counts a room only on nights covered by an active rate for that category", async () => {
    const a = await owner();
    const roomId = await a.create("Double", [], false);
    await a.create("Suite");
    const active = await a.addRate(roomId, "2027-03-28", "2027-03-28");
    await a.addRate(roomId, "2027-03-29", "2027-03-29", false);
    const nights = async () => (await a.rooms()).find((room) => room.roomId === roomId)!.nights;
    expect(await nights()).toMatchObject([
      { available: 0, hasRate: false }, { available: 4, hasRate: true }, { available: 0, hasRate: false },
    ]);
    expect(await a.change(roomId, 0)).toBe(204);
    expect((await nights())[1]).toMatchObject({ available: 0, hasRate: true });
    expect((await app.inject({ method: "DELETE", url: `/v1/rooms/${roomId}/rates/${active}`, headers: a.headers })).statusCode).toBe(204);
    expect((await nights())[1]).toMatchObject({ available: 0, hasRate: false });
  });

  it("opens on the first available night from today and shows the lowest active rate even when sold out", async () => {
    const a = await owner(), b = await owner();
    const roomId = await a.create("Double", [], false);
    await b.create("Other hotel");
    expect(await a.nearest(availability, range.start)).toBeNull();
    await a.addRate(roomId, "2027-02-14", "2027-02-15");
    await a.addRate(roomId, "2027-08-01", "2027-08-03");
    await a.addRate(roomId, range.start, range.start, false);
    expect(await a.nearest(availability, range.start)).toBe("2027-08-01");
    expect(await a.nearest(availability, "2027-08-02")).toBe("2027-08-02");
    expect(await a.nearest(availability, "2027-08-04")).toBeNull();

    await a.addRate(roomId, "2027-03-26", "2027-03-26");
    await a.addRate(roomId, "2027-03-28", "2027-03-28");
    await a.addRate(roomId, "2027-03-28", "2027-03-28", true, 8_550, "budget");
    expect(await a.nearest(availability, range.start)).toBe("2027-03-28");
    expect(await a.change(roomId, 0)).toBe(204);
    expect(await a.nearest(availability, range.start)).toBe("2027-08-01");
    const [room] = await a.rooms();
    expect(room!.nights[0]).not.toHaveProperty("nightlyRate");
    expect(room!.nights[1]).toMatchObject({ available: 0, nightlyRate: { amountCents: 8_550, currency: "EUR" } });
  });

  it("returns the active board rates and guest pricing needed for the calendar", async () => {
    const a = await owner();
    const roomId = await a.create("Family", [], false);
    await a.edit(roomId, { maxChildren: 1, maxGuests: 3, rateDiscounts: [{ percent: 10 }] });
    const dates = { start: "2027-03-28", endInclusive: "2027-04-30" };
    const imported = await app.inject({ method: "POST", url: `/v1/rooms/${roomId}/rates/import-weekly`, headers: a.headers,
      payload: { maxChildAge: 12, minNights: 7, periods: [{ ...dates, mealPlan: "HB", weeklyPrices: [
        { listCents: 100_000, saleCents: 70_000 }, { listCents: 120_000, saleCents: 84_000 },
        { listCents: 140_000, saleCents: 98_000 },
      ] }] } });
    expect(imported.statusCode, imported.body).toBe(201);
    const tariffs = [
      { mealPlan: "BB", extraAdultCents: 2_000, extraChildCents: 1_500, boardAdultCents: 500 },
      { mealPlan: "FB", packagePricing: {
        period: { type: "weekly" }, roomPriceCents: 140_000, guestsIncluded: 1, freeChildrenUnder: 3,
        extraAdults: [35_000], extraChildren: [{ fromAge: 3, toAge: 12, priceCents: 14_000 }],
        discounts: [{ reason: "Weekly discount", percent: 20 }],
      } },
    ];
    for (const tariff of tariffs) {
      const response = await app.inject({ method: "POST", url: `/v1/rooms/${roomId}/rates`, headers: a.headers,
        payload: { planCode: "standard", planName: "Standard", ...dates,
          nightlyBaseCents: 10_000, includedAdults: 1, maxChildAge: 12, ...tariff } });
      expect(response.statusCode, response.body).toBe(201);
    }
    await a.addRate(roomId, "2027-04-01", "2027-04-05", true, 5_000, "future");
    const [room] = await a.rooms();
    expect(room!.ratePeriods).toHaveLength(3);
    const prices = (date: string, adults: number, childAges: number[], boards: MealPlan[] = ["BB", "HB", "FB"]) =>
      calendarRatesByDate([date], room!.ratePeriods!, boards, { adults, childAges }, room!.rateDiscounts)
        .get(date)!.map(({ board, cents }) => [board, cents]);
    expect(prices("2027-03-27", 1, [])).toEqual([["BB", undefined], ["HB", undefined], ["FB", undefined]]);
    expect(prices("2027-03-28", 1, [])).toEqual([["BB", 9_450], ["HB", 63_000], ["FB", 100_800]]);
    expect(prices("2027-03-28", 2, [8])).toEqual([["BB", 13_050], ["HB", 75_600], ["FB", 136_080]]);
    expect(prices("2027-03-28", 2, [14], ["HB"])).toEqual([["HB", 88_200]]);
  });

  it("checks the next night after a room block ends and ignores other hotels' rooms", async () => {
    const a = await owner(), b = await owner();
    const roomId = await a.create("Single", ["01"], false);
    await a.edit(roomId, { roomCount: 1 });
    await a.addRate(roomId, range.start, "2027-03-30");
    await b.create("Other hotel");
    const roomUnitId = (await a.rooms())[0]!.units[0]!.id;
    expect(await a.change(roomId, 0, { roomUnitId })).toBe(204);
    expect(await a.nearest(availability, range.start)).toBe(range.endExclusive);
  });

  it("keeps a physical block when limits reset and the number changes category", async () => {
    const a = await owner();
    const first = await a.create("Double", ["01", "02", "03"]);
    const second = await a.create("Twin", ["04"]);
    const roomUnitId = (await a.rooms())[0]!.units[0]!.id;
    expect(await a.change(first, 0, { roomUnitId })).toBe(204);
    expect(await a.change(first, 1)).toBe(204);
    const counts = async () => (await a.rooms()).map((room) => room.nights[0]!.available);
    expect(await counts()).toEqual([1, 1]);
    expect(await a.change(first, null)).toBe(204);
    expect(await counts()).toEqual([2, 1]);
    await a.edit(first, { roomNumbers: ["02", "03"] });
    await a.edit(second, { roomNumbers: ["04", "01"] });
    expect(await counts()).toEqual([2, 1]);
    expect(await a.change(first, null, { roomUnitId })).toBe(404);
    expect(await a.change(second, null, { roomUnitId })).toBe(204);
    expect(await counts()).toEqual([2, 2]);
  });

  it("deducts the chosen room on occupied nights and releases it on checkout", async () => {
    const a = await owner(), b = await owner();
    const roomId = await a.create("Quadruple room");
    await a.edit(roomId, { roomCount: 1, maxGuests: 4, maxAdults: 4, beds: [{ type: "double", count: 2 }] });
    expect((await a.rooms())[0]).toMatchObject({ roomId, name: "Quadruple room", roomCount: 1, maxGuests: 4,
      beds: [{ type: "double", count: 2 }] });
    const other = await a.create("Twin");
    await b.create("Quadruple room");
    const december = { start: "2026-12-01", endExclusive: "2027-01-01" };
    const nights = async () => (await a.rooms(december)).find((room) => room.roomId === roomId)!.nights;
    const reserve = async (checkIn: string, checkOut: string) => {
      const id = randomUUID(), offerId = randomUUID(), publicTokenHash = randomUUID();
      const occupancy = { adults: 2, childAges: [] };
      await repositories.automation.createInquiryBundle({
        inquiry: { id, hotelId: a.hotelId, idempotencyKey: randomUUID(), guestName: "Guest", guestPhone: null,
          guestEmail: "guest@example.com", locale: "it", checkIn, checkOut, mealPlan: "BB", occupancy,
          source: {}, note: "", attentionReason: null, closedAt: null, bookingFinalisedAt: null },
        offer: { id: offerId, inquiryId: id, hotelId: a.hotelId, publicTokenHash, version: 1, state: "active",
          expiresAt: new Date(Date.now() + 60_000), acceptedAt: null, revokedAt: null, selectedOptionIndex: null,
          snapshot: { options: [{ roomId: other, roomName: "Twin" }, { roomId, roomName: "Quadruple room", checkIn,
            checkOut, mealPlan: "BB", occupancy, totalCents: 32000, currency: "EUR", depositCents: 9600, attachPayment: true }] } },
      });
      return {
        accept: () => repositories.automation.acceptOfferByTokenHash(publicTokenHash, new Date(), 1, offerId),
        startPayment: () => repositories.automation.startAttachedPaymentByTokenHash(publicTokenHash, new Date(), 1, offerId),
        finalise: () => repositories.automation.finaliseBookingForUser(a.userId, id, new Date()),
      };
    };
    const first = await reserve("2026-12-08", "2026-12-14");
    const second = await reserve("2026-12-14", "2026-12-24");
    const pending = await reserve("2026-12-28", "2026-12-31");
    expect((await nights()).every((night) => night.available === 1)).toBe(true);
    await first.accept();
    expect(await pending.startPayment()).toMatchObject({ state: "accepted", acceptedAt: expect.any(Date), selectedOptionIndex: 1 });
    expect((await nights()).every((night) => night.available === 1 && night.reserved === 0)).toBe(true);
    expect(await a.stays(december)).toEqual([]);
    const offerInventory = await repositories.roomAvailability.list(a.hotelId, december, "automatic-offer");
    const offerNights = offerInventory.find((room) => room.roomId === roomId)!.nights;
    for (const index of [7, 27, 28, 29]) {
      expect(offerNights[index]).toMatchObject({ available: 0, reserved: 1 });
    }
    await first.finalise();
    await second.accept();
    await second.finalise();
    await a.edit(roomId, { name: "Quadruple room with balcony" });
    const month = await nights();
    expect(month).toHaveLength(31);
    expect(month.slice(7, 23).every((night) => night.available === 0 && night.reserved === 1 && night.limit === null)).toBe(true);
    expect(month[23]).toMatchObject({ date: "2026-12-24", available: 1, reserved: 0 });
    expect(await a.change(other, 0, { start: "2026-12-20", endExclusive: "2026-12-25" })).toBe(204);
    expect(await a.nearest(availability, "2026-12-20")).toBe("2026-12-24");
    expect(month.slice(27, 30).every((night) => night.available === 1 && night.reserved === 0)).toBe(true);
    expect((await a.rooms(december)).find((room) => room.roomId === other)!.nights[13]!.available).toBe(4);
    expect((await b.rooms(december))[0]!.nights[13]!.reserved).toBe(0);
    const overlap = await reserve("2026-12-13", "2026-12-15");
    await overlap.accept();
    await overlap.finalise();
    expect((await nights())[13]).toMatchObject({ available: 0, reserved: 2 });
    await a.edit(roomId, { roomCount: 4, roomNumbers: ["101", "102", "103", "104"] });
    const roomUnitId = (await a.rooms(december)).find((room) => room.roomId === roomId)!.units[0]!.id;
    expect(await a.change(roomId, 0, { ...december, roomUnitId })).toBe(204);
    expect((await nights())[13]).toMatchObject({ available: 1, reserved: 2 });
    expect(await a.change(roomId, 2, december)).toBe(204);
    expect((await nights())[13]).toMatchObject({ available: 0, reserved: 2 });
    expect(await a.change(roomId, null, december)).toBe(204);
    expect(await a.change(roomId, null, { ...december, roomUnitId })).toBe(204);
    expect((await nights())[13]).toMatchObject({ available: 2, reserved: 2 });
  });

  it("reports the selected price and credits only a captured deposit on the schedule and stay details", async () => {
    const a = await owner();
    const roomId = await a.create("Double");
    const id = randomUUID(), offerId = randomUUID(), publicTokenHash = randomUUID(), orderId = randomUUID();
    const now = new Date();
    const extras = [{ id: randomUUID(), name: "Parking", description: "", unitPriceCents: 2005,
      chargeMode: "per_stay", quantity: 1, totalCents: 2005 }];
    const nights = [27, 28, 29].map((day) => ({
      date: `2027-03-${day}`, ratePeriodId: roomId, baseCents: 10000, extraAdultCents: 0, extraChildCents: 0, boardCents: 0, totalCents: 10000,
    }));
    const stay = { checkIn: range.start, checkOut: range.endExclusive, mealPlan: "BB" as const, occupancy: { adults: 2, childAges: [] } };
    await repositories.automation.createInquiryBundle({
      inquiry: { id, hotelId: a.hotelId, idempotencyKey: randomUUID(), guestName: "Ada", guestPhone: null,
        guestEmail: "ada@example.com", locale: "it", ...stay, source: {}, note: "", attentionReason: null, closedAt: null, bookingFinalisedAt: null },
      offer: { id: offerId, inquiryId: id, hotelId: a.hotelId, publicTokenHash, version: 1, state: "active",
        expiresAt: new Date(now.getTime() + 60_000), acceptedAt: null, revokedAt: null, selectedOptionIndex: null,
        snapshot: { options: [{ roomName: "Alternative", totalCents: 50000, currency: "EUR" },
          { ...stay, roomId, roomName: "Double", note: "Private", nights, extras, accommodationCents: 30000,
            totalCents: 32005, currency: "USD", depositCents: 9602, attachPayment: true }] } },
    });
    await repositories.automation.acceptOfferByTokenHash(publicTokenHash, now, 1, offerId);
    await repositories.automation.finaliseBookingForUser(a.userId, id, now);
    const { payment } = (await repositories.automation.findDepositPaymentByOfferToken(publicTokenHash))!;
    const pricing = { nights, extras, accommodationCents: 30000, discountCents: 0, discountPercent: 0,
      totalCents: 32005, currency: "USD", depositCents: 9602, depositPaidCents: null, depositPaidAt: null,
      bankTransferRequestedAt: null, nexiRequestedAt: null };
    expect((await a.stays())[0].pricing).toEqual(pricing);
    await repositories.automation.requestNexiPayment(payment.id, now);
    expect(await a.stays()).toMatchObject([{ pricing: { ...pricing, nexiRequestedAt: now.toISOString() } }]);
    await repositories.automation.savePaypalOrder(payment.id, payment.paypalAttempt, orderId, "https://example.com", now);
    await repositories.automation.recordPaypalDeposit(payment.id, orderId, randomUUID(), now);
    const paid = { depositPaidCents: 9602, depositPaidAt: now.toISOString() };
    expect(await a.stays()).toMatchObject([{ pricing: { ...pricing, ...paid, nexiRequestedAt: now.toISOString() } }]);
    const details = await app.inject({ method: "GET", headers: a.headers, url: `/v1/inquiries/${id}` });
    expect(details.json().data.inquiry).toMatchObject({ ...paid, offerSummary: { totalCents: 32005, currency: "USD" } });
  });

  it("confirms a selected offer option before guest acceptance", async () => {
    const a = await owner(), b = await owner();
    const roomId = await a.create("Double");
    const id = randomUUID(), offerId = randomUUID(), token = createPublicToken();
    const publicTokenHash = hashPublicToken(token);
    const [first] = demoOfferSnapshot.options;
    await repositories.automation.createInquiryBundle({
      inquiry: { id, hotelId: a.hotelId, idempotencyKey: randomUUID(), guestName: "Ada", guestPhone: null,
        guestEmail: "ada@example.com", locale: "en", checkIn: "2027-06-01", checkOut: "2027-06-04", mealPlan: "BB",
        occupancy: { adults: 2, childAges: [] }, source: {}, note: "", attentionReason: null, closedAt: null, bookingFinalisedAt: null },
      offer: { id: offerId, inquiryId: id, hotelId: a.hotelId, publicTokenHash, version: 1, state: "active",
        expiresAt: new Date(Date.now() + 60_000), acceptedAt: null, revokedAt: null, selectedOptionIndex: null,
        snapshot: { ...demoOfferSnapshot, options: [{ ...first, roomId, roomName: "Other option" },
          { ...first, roomId, roomName: "Double", checkIn: "2027-03-26", checkOut: "2027-03-28", mealPlan: "HB",
            occupancy: { adults: 1, childAges: [] }, totalCents: 32000, currency: "EUR",
            attachPayment: true, depositCents: 9600, cancellationPolicy: "Contact the hotel to cancel." }] } },
    });
    const path = `/proposal/${token}`;
    const finalise = (payload: object, headers = a.headers) => app.inject({
      method: "POST", url: `/v1/inquiries/${id}/finalise-booking`, headers, payload,
    });
    const selection = { offerId, optionIndex: 1 };
    expect((await finalise({})).statusCode).toBe(404);
    expect((await finalise({ selection: { ...selection, optionIndex: 2 } })).statusCode).toBe(404);
    expect((await finalise({ selection }, b.headers)).statusCode).toBe(404);
    expect(await a.stays()).toEqual([]);
    const result = await finalise({ selection, note: "Confirmed by phone." });
    expect(result.statusCode, result.body).toBe(200);
    expect(result.json().data.inquiry).toMatchObject({
      workflowState: "booking_finalised", acceptedAt: null, bookingConfirmationNote: "Confirmed by phone.",
      checkIn: "2027-03-26", checkOut: "2027-03-28", mealPlan: "HB", offerSummary: { roomName: "Double", totalCents: 32000 },
    });
    expect(await a.stays()).toMatchObject([{ id, roomId, guestCounts: { adults: 1, children: 0 },
      checkIn: "2027-03-26", checkOut: "2027-03-28", pricing: { totalCents: 32000 } }]);
    expect((await finalise({ selection, note: "Retry." })).json().data.inquiry.bookingConfirmationNote).toBe("Confirmed by phone.");
    const page = await app.inject({ method: "GET", url: `${path}?lang=en` });
    expect(page.statusCode, page.body).toBe(200);
    expect(page.body).toContain('class="booking-status booking-confirmed"');
    expect(page.body).not.toContain('<form class="offer-actions"');
    expect(page.body).not.toContain('class="proposal-expiry"');
    const lateAcceptance = await app.inject({ method: "POST", url: `/v1/public/offers/${token}/accept`, payload: { option: 1, offerId } });
    expect(lateAcceptance.statusCode).toBe(410);
    expect(await repositories.automation.findOfferByTokenHash(publicTokenHash)).toMatchObject({ acceptedAt: null, selectedOptionIndex: 1 });
    expect(await repositories.automation.findDepositPaymentByOfferToken(publicTokenHash)).toBeNull();
  });

  it("lists only finalised stays through departure day and releases the room on cancellation", async () => {
    const a = await owner(), b = await owner();
    const roomNumbers = ["001", "102", "103", "4A"];
    const roomId = await a.create("Double", roomNumbers);
    const id = randomUUID(), offerId = randomUUID(), publicTokenHash = randomUUID();
    const { inquiry } = await repositories.automation.createInquiryBundle({
      inquiry: { id, hotelId: a.hotelId, idempotencyKey: randomUUID(), guestName: "Ada", guestPhone: null,
        guestEmail: "ada@example.com", locale: "it", checkIn: "2027-06-01", checkOut: "2027-06-04", mealPlan: "BB",
        occupancy: { adults: 2, childAges: [] }, source: {}, note: "", attentionReason: null, closedAt: null, bookingFinalisedAt: null },
      offer: { id: offerId, inquiryId: id, hotelId: a.hotelId, publicTokenHash, version: 1, state: "active",
        expiresAt: new Date(Date.now() + 60_000), acceptedAt: null, revokedAt: null, selectedOptionIndex: null,
        snapshot: { options: [{ roomName: "Alternative" }, { roomId, roomName: "Double", checkIn: "2027-03-26",
          checkOut: "2027-03-28", mealPlan: "BB", occupancy: { adults: 2, childAges: [7] }, totalCents: 32000, currency: "EUR" }] } },
    });
    expect(await a.stays({ start: "2027-06-01", endExclusive: "2027-06-05" })).toEqual([]);
    expect(await a.change(roomId, 0)).toBe(204);
    await repositories.automation.acceptOfferByTokenHash(publicTokenHash, new Date(), 1, offerId);
    const url = `/v1/inquiries/${id}`;
    const cancel = (note: string, headers = a.headers) => app.inject({
      method: "POST", url: `${url}/cancel-booking`, headers, payload: { note },
    });
    const finalise = (note?: string, headers = a.headers) => app.inject({
      method: "POST", url: `${url}/finalise-booking`, headers, ...(note === undefined ? {} : { payload: { note } }),
    });
    expect(await a.stays()).toEqual([]);
    expect((await cancel("Too early")).statusCode).toBe(404);
    expect(await a.nearest(schedule, "2027-06-01")).toBeNull();
    expect((await app.inject({ method: "POST", url: `${url}/payment-link-sent`, headers: a.headers })).statusCode).toBe(200);
    expect(await a.stays()).toEqual([]);
    expect((await finalise("Another hotel", b.headers)).statusCode).toBe(404);
    expect((await finalise("a".repeat(1001))).statusCode).toBe(400);
    expect(await a.stays()).toEqual([]);
    const confirmed = await finalise("  Payment verified.\nLate arrival arranged.  ");
    expect(confirmed.statusCode, confirmed.body).toBe(200);
    expect(await a.nearest(schedule, "2027-02-01")).toBe("2027-03-26");
    expect(await a.nearest(schedule, "2027-06-01")).toBe("2027-03-28");
    expect(await b.nearest(schedule, "2027-06-01")).toBeNull();
    const bookingConfirmationNote = "Payment verified.\nLate arrival arranged.";
    expect(confirmed.json().data.inquiry).toMatchObject({ workflowState: "booking_finalised", bookingConfirmationNote });
    expect((await finalise("Later retry")).json().data.inquiry).toMatchObject({ bookingConfirmationNote });
    await a.edit(roomId, { nameTranslations: { en: "Double Room", it: "Camera matrimoniale" } });
    const stays = await a.stays();
    expect(stays).toEqual([{ id, reservationNumber: inquiry.reservationNumber, guestName: "Ada", roomId, roomName: "Double", categoryRoomNumbers: roomNumbers,
      roomNameTranslations: { en: "Double Room", it: "Camera matrimoniale" },
      guestCounts: { adults: 2, children: 1 },
      checkIn: "2027-03-26", checkOut: "2027-03-28", pricing: { totalCents: 32000, currency: "EUR",
        accommodationCents: 32000, extras: [], discountPercent: 0, discountCents: 0,
        depositPaidCents: null, depositPaidAt: null, bankTransferRequestedAt: null, nexiRequestedAt: null } }]);
    const details = await app.inject({ method: "GET", headers: a.headers, url });
    expect(details.statusCode, details.body).toBe(200);
    expect(details.json().data.inquiry).toMatchObject({
      id, guestName: "Ada", guestEmail: "ada@example.com", checkIn: "2027-03-26", checkOut: "2027-03-28",
      bookingConfirmationNote,
      offerSummary: { roomName: "Double", mealPlan: "BB", totalCents: 32000, currency: "EUR" },
      offers: [expect.objectContaining({ roomId, roomNameTranslations: { en: "Double Room", it: "Camera matrimoniale" } })],
    });
    expect((await app.inject({ method: "GET", headers: b.headers, url })).statusCode).toBe(404);
    expect(await b.stays()).toEqual([]);
    const fourMonths = { start: "2026-12-01", endExclusive: "2027-04-01" };
    expect(await a.stays(fourMonths)).toEqual(stays);
    expect(await b.stays(fourMonths)).toEqual([]);
    expect(await a.stays({ ...range, start: "2027-03-28" })).toEqual(stays);
    expect(await a.stays({ ...range, start: "2027-03-29" })).toEqual([]);
    expect(await a.stays({ start: "2027-03-20", endExclusive: "2027-03-26" })).toEqual([]);
    expect((await a.rooms())[0]!.nights.map(({ available }) => available)).toEqual([0, 0, 0]);
    expect(await a.change(roomId, null)).toBe(204);
    expect((await a.rooms())[0]!.nights.map(({ available }) => available)).toEqual([3, 4, 4]);
    expect((await app.inject({ method: "POST", url: `${url}/cancel-booking`, payload: { note: "test" } })).statusCode).toBe(401);
    expect((await cancel("Another hotel", b.headers)).statusCode).toBe(404);
    for (const note of ["", "  \n", "a".repeat(1001)]) expect((await cancel(note)).statusCode).toBe(400);
    expect(await a.stays()).toEqual(stays);
    const cancelled = await cancel("  Called to cancel.  ");
    expect(cancelled.statusCode, cancelled.body).toBe(200);
    expect(await a.nearest(schedule, "2027-06-01")).toBeNull();
    const { bookingCancelledAt } = cancelled.json().data.inquiry;
    expect(Number.isFinite(Date.parse(bookingCancelledAt))).toBe(true);
    const expected = { workflowState: "booking_cancelled", bookingCancellationNote: "Called to cancel.", bookingCancelledAt,
      bookingFinalisedAt: confirmed.json().data.inquiry.bookingFinalisedAt, bookingConfirmationNote, note: "" };
    expect(cancelled.json().data.inquiry).toMatchObject(expected);
    const summaries = await app.inject({ method: "POST", url: "/v1/inquiries/summaries", headers: a.headers, payload: { inquiryIds: [id] } });
    expect(summaries.json().data.inquiries[0]).not.toHaveProperty("bookingCancellationNote");
    expect(summaries.json().data.inquiries[0]).not.toHaveProperty("bookingConfirmationNote");
    expect((await cancel("Later retry")).json().data.inquiry).toMatchObject(expected);
    expect((await finalise()).statusCode).toBe(404);
    expect((await app.inject({ method: "GET", headers: a.headers, url })).json().data.inquiry).toMatchObject(expected);
    expect(await a.stays()).toEqual([]);
    expect((await a.rooms())[0]!.nights.map(({ available }) => available)).toEqual([4, 4, 4]);
    if (db) {
      const [row] = await db.client`SELECT booking_cancelled_by FROM inquiries WHERE id = ${id}`;
      expect(row?.booking_cancelled_by).toBe(a.userId);
    }
  });
});
