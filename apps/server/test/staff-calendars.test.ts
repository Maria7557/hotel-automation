import { randomUUID } from "node:crypto";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import type { FastifyInstance } from "fastify";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { AvailabilityRoom } from "@hotel/contracts";
import { createApp } from "../src/app.js";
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
    async function get(path: string, dates = range) {
      const result = await app.inject({ method: "GET", headers, url: path, query: dates });
      expect(result.statusCode, result.body).toBe(200);
      expect(result.headers["cache-control"]).toBe("private, no-store");
      return result.json().data;
    }
    return {
      headers, hotelId, userId,
      async create(name: string, roomNumbers: string[] = []) {
        const response = await app.inject({ method: "POST", url: "/v1/rooms", headers,
          payload: { name, roomCount: 4, roomNumbers, maxGuests: 2, maxAdults: 2 } });
        expect(response.statusCode).toBe(201);
        return response.json().data.room.id as string;
      },
      async rooms(): Promise<AvailabilityRoom[]> { return (await get(availability)).rooms; },
      async stays(dates = range) { return (await get(schedule, dates)).stays; },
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
        { ...range, start: "2027-02-29" }, { ...range, start: "2027-01-01" }]) {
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

  it("lists only accepted stays through departure day, independently of manual closures", async () => {
    const a = await owner(), b = await owner();
    const roomId = await a.create("Double");
    const id = randomUUID(), offerId = randomUUID(), publicTokenHash = randomUUID();
    const { inquiry } = await repositories.automation.createInquiryBundle({
      inquiry: { id, hotelId: a.hotelId, idempotencyKey: randomUUID(), guestName: "Ada", guestPhone: null,
        guestEmail: "ada@example.com", locale: "it", checkIn: "2027-06-01", checkOut: "2027-06-04", mealPlan: "BB",
        occupancy: { adults: 2, childAges: [] }, source: {}, note: "", attentionReason: null, closedAt: null, bookingFinalisedAt: null },
      offer: { id: offerId, inquiryId: id, hotelId: a.hotelId, publicTokenHash, version: 1, state: "active",
        expiresAt: new Date(Date.now() + 60_000), acceptedAt: null, revokedAt: null, selectedOptionIndex: null,
        snapshot: { options: [{ roomName: "Alternative" }, { roomId, roomName: "Double", checkIn: "2027-03-26",
          checkOut: "2027-03-28", mealPlan: "BB", occupancy: { adults: 2, childAges: [] } }] } },
    });
    expect(await a.stays({ start: "2027-06-01", endExclusive: "2027-06-05" })).toEqual([]);
    expect(await a.change(roomId, 0)).toBe(204);
    await repositories.automation.acceptOfferByTokenHash(publicTokenHash, new Date(), 1, offerId);
    expect(await a.stays()).toEqual([{ reservationNumber: inquiry.reservationNumber, guestName: "Ada", roomName: "Double",
      checkIn: "2027-03-26", checkOut: "2027-03-28", confirmed: false }]);
    expect(await b.stays()).toEqual([]);
    await repositories.automation.finaliseBookingForUser(a.userId, id, new Date());
    expect(await a.stays({ ...range, start: "2027-03-28" })).toMatchObject([{ confirmed: true }]);
    expect(await a.stays({ ...range, start: "2027-03-29" })).toEqual([]);
    expect(await a.stays({ start: "2027-03-20", endExclusive: "2027-03-26" })).toEqual([]);
    expect((await a.rooms())[0]!.nights.map(({ available }) => available)).toEqual([0, 0, 0]);
    expect(await a.change(roomId, null)).toBe(204);
    expect((await a.rooms())[0]!.nights.map(({ available }) => available)).toEqual([4, 4, 4]);
    expect(await a.stays()).toMatchObject([{ confirmed: true }]);
  });
});
