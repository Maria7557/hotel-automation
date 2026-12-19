import type { FastifyInstance } from "fastify";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { roomImportExample } from "../../mobile/src/screens/room-import-example.js";
import { createApp } from "../src/app.js";
import { createMemoryRepositories } from "./helpers/memory-repositories.js";

const testEnv = {
  AUTH_SECRET: "test-auth-secret-that-is-at-least-32-characters",
  SESSION_TTL_DAYS: 30,
  corsOrigins: ["http://localhost:8081"],
};

describe("inventory API", () => {
  let app: FastifyInstance;

  beforeEach(async () => {
    app = await createApp({ env: testEnv, repositories: createMemoryRepositories(), logger: false });
  });

  afterEach(async () => {
    await app.close();
  });

  it("saves and clears the staff room note independently of the description", async () => {
    const headers = auth(await onboardedOwner(app, "owner@example.com", "Casa Blu"));
    const created = await app.inject({ method: "POST", url: "/v1/rooms", headers, payload: {
      ...roomPayload(), internalDescriptionNote: "  Ask maintenance about the lock.  ",
    } });
    expect(created.statusCode).toBe(201);
    const room = created.json().data.room;
    const url = `/v1/rooms/${room.id}`;
    expect((await app.inject(url)).statusCode).toBe(401);
    const edited = await app.inject({ method: "PATCH", url, headers, payload: { description: "Garden view" } });
    expect(edited.json().data.room).toMatchObject({
      description: "Garden view", internalDescriptionNote: "Ask maintenance about the lock.",
    });
    const cleared = await app.inject({ method: "PATCH", url, headers, payload: { internalDescriptionNote: null } });
    expect(cleared.statusCode).toBe(200);
    const saved = await app.inject({ url, headers });
    expect(saved.json().data.room).toMatchObject({ description: "Garden view", internalDescriptionNote: null });
  });

  it("saves and clears the booking preference note independently of the score", async () => {
    const headers = auth(await onboardedOwner(app, "owner@example.com", "Casa Blu"));
    const created = await app.inject({ method: "POST", url: "/v1/rooms", headers, payload: {
      ...roomPayload(), bookingPreference: 5, bookingPreferenceNote: "  Prioritize the garden wing.  ",
    } });
    expect(created.statusCode, created.body).toBe(201);
    const url = `/v1/rooms/${created.json().data.room.id}`;
    expect((await app.inject(url)).statusCode).toBe(401);
    const edited = await app.inject({ method: "PATCH", url, headers, payload: { bookingPreference: 7 } });
    expect(edited.json().data.room).toMatchObject({ bookingPreference: 7, bookingPreferenceNote: "Prioritize the garden wing." });
    const cleared = await app.inject({ method: "PATCH", url, headers, payload: { bookingPreferenceNote: null } });
    expect(cleared.statusCode, cleared.body).toBe(200);
    const saved = await app.inject({ url, headers });
    expect(saved.json().data.room).toMatchObject({ bookingPreference: 7, bookingPreferenceNote: null });
  });

  it("applies a room’s optional child age limit when previewing rates", async () => {
    const token = await onboardedOwner(app, "owner@example.com", "Casa Blu");
    const headers = auth(token);
    const created = await createRoom(app, token);
    expect(created.statusCode).toBe(201);
    const room = created.json().data.room;
    expect(room.maxChildAge).toBeNull();

    const rate = await createRate(app, token, room.id, ratePayload("2026-01-01", "2026-01-31", 10_000));
    expect(rate.statusCode).toBe(201);
    const url = `/v1/rooms/${room.id}`;
    const setLimit = (maxChildAge: number | null) =>
      app.inject({ method: "PATCH", url, headers, payload: { maxChildAge } });
    const preview = (childAges: number[]) => app.inject({
      method: "POST", url: `${url}/rates/preview`, headers,
      payload: {
        planCode: "BB", mealPlan: "BB", checkIn: "2026-01-10", checkOut: "2026-01-11",
        occupancy: { adults: 2, childAges },
      },
    });

    expect((await setLimit(18)).statusCode).toBe(400);
    expect((await setLimit(0)).json().data.room.maxChildAge).toBe(0);
    expect((await app.inject({ url, headers })).json().data.room.maxChildAge).toBe(0);
    const copied = await app.inject({ method: "POST", url: `${url}/copy`, headers, payload: { name: "Room copy" } });
    expect(copied.statusCode).toBe(201);
    expect(copied.json().data.room.maxChildAge).toBe(0);
    expect((await preview([0])).json().data.preview.ok).toBe(true);
    expect((await preview([])).json().data.preview.ok).toBe(true);
    const tooOld = await preview([1]);
    expect(tooOld.statusCode).toBe(422);
    expect(tooOld.json().error.code).toBe("ROOM_CAPACITY_EXCEEDED");
    expect((await setLimit(null)).json().data.room.maxChildAge).toBeNull();
    expect((await preview([17])).json().data.preview.ok).toBe(true);
  });

  it("saves and clears translations with just the selected room’s settings", async () => {
    const token = await onboardedOwner(app, "owner@example.com", "Casa Blu");
    const headers = auth(token);
    const create = (name: string) => app.inject({ method: "POST", url: "/v1/rooms", headers, payload: {
      ...roomPayload(), name, nameTranslations: { en: "  Sea view  ", it: "Vista mare" },
    } });
    const created = await create("Mare");
    expect(created.statusCode).toBe(201);
    const room = created.json().data.room;
    expect(room.nameTranslations).toEqual({ en: "Sea view", it: "Vista mare" });
    const other = (await create("Mare Plus")).json().data.room;
    const url = `/v1/rooms/${room.id}`;
    const update = (payload: object) => app.inject({ method: "PATCH", url, headers, payload });

    const renamed = await update({ name: "Mare Deluxe" });
    expect(renamed.json().data.room.nameTranslations).toEqual(room.nameTranslations);
    const changed = await update({ description: "Balcone", nameTranslations: { en: "Sea view deluxe", fr: "Vue mer" } });
    expect(changed.statusCode).toBe(200);
    const saved = (await app.inject({ method: "GET", url, headers })).json().data.room;
    expect(saved).toMatchObject({ name: "Mare Deluxe", description: "Balcone" });
    expect(saved.nameTranslations).toEqual({ en: "Sea view deluxe", fr: "Vue mer" });
    expect((await update({ nameTranslations: {} })).json().data.room.nameTranslations).toEqual({});
    const untouched = await app.inject({ method: "GET", url: `/v1/rooms/${other.id}`, headers });
    expect(untouched.json().data.room.nameTranslations).toEqual(other.nameTranslations);
  });

  it("rejects invalid translated names without saving other room changes", async () => {
    const token = await onboardedOwner(app, "owner@example.com", "Casa Blu");
    const headers = auth(token);
    const room = (await createRoom(app, token)).json().data.room;
    const url = `/v1/rooms/${room.id}`;
    for (const nameTranslations of [{ xx: "Unknown" }, { de: "  " }, { en: "a".repeat(161) }, { fr: null }]) {
      const payload = { ...roomPayload(), name: "Changed", nameTranslations };
      expect((await app.inject({ method: "POST", url: "/v1/rooms", headers, payload })).statusCode).toBe(400);
      expect((await app.inject({ method: "PATCH", url, headers, payload })).statusCode).toBe(400);
    }
    const saved = await app.inject({ method: "GET", url, headers });
    expect(saved.json().data.room.name).toBe(room.name);
  });

  it("saves each room-name language independently and rejects a batch containing another hotel's room", async () => {
    const owner = await onboardedOwner(app, "owner@example.com", "Casa Blu");
    const foreign = await onboardedOwner(app, "another@example.com", "Casa Verde");
    const room = (await createRoom(app, owner)).json().data.room;
    const foreignRoom = (await createRoom(app, foreign)).json().data.room;
    const update = (language: string, names: Array<{ roomId: string; name: string | null }>) => app.inject({
      method: "PATCH", url: "/v1/rooms/name-translations", headers: auth(owner), payload: { language, names },
    });
    expect((await update("en", [{ roomId: room.id, name: "Deluxe Room" }])).statusCode).toBe(200);
    expect((await update("it", [{ roomId: room.id, name: "Camera de luxe" }])).statusCode).toBe(200);
    expect((await update("en", [{ roomId: room.id, name: "Changed" }, { roomId: foreignRoom.id, name: "Foreign" }])).statusCode).toBe(404);

    const list = await app.inject({ method: "GET", url: "/v1/rooms", headers: auth(owner) });
    expect(list.json().data.rooms).toMatchObject([{ id: room.id, name: room.name,
      nameTranslations: { en: "Deluxe Room", it: "Camera de luxe" },
    }]);
    expect((await update("en", [{ roomId: room.id, name: null }])).json().data.rooms[0].nameTranslations)
      .toEqual({ it: "Camera de luxe" });
  });

  it("counts room numbers and copies the list only when new numbers are supplied", async () => {
    const token = await onboardedOwner(app, "owner@example.com", "Casa Blu");
    const headers = auth(token);
    const created = await app.inject({ method: "POST", url: "/v1/rooms", headers, payload: {
      ...roomPayload(), roomNumbers: ["26", "028", "30"], photoUrls: ["https://example.com/room.jpg"],
    } });
    expect(created.statusCode).toBe(201);
    const room = created.json().data.room;
    expect(room).toMatchObject({ roomCount: 3, roomNumbers: ["26", "028", "30"] });
    const copy = await app.inject({ method: "POST", url: `/v1/rooms/${room.id}/copy`, headers, payload: {
      name: "Another category", roomNumbers: ["32", "34"], copyPhotos: false,
    } });
    expect(copy.statusCode).toBe(201);
    expect(copy.json().data.room).toMatchObject({ roomCount: 2, roomNumbers: ["32", "34"], photoUrls: [] });
    const defaultCopy = await app.inject({ method: "POST", url: `/v1/rooms/${room.id}/copy`, headers, payload: { name: "Copy" } });
    expect(defaultCopy.json().data.room).toMatchObject({ roomCount: 3, roomNumbers: [], photoUrls: ["https://example.com/room.jpg"] });
    const update = await app.inject({ method: "PATCH", url: `/v1/rooms/${room.id}`, headers, payload: { roomNumbers: ["26"] } });
    expect(update.json().data.room).toMatchObject({ roomCount: 1, roomNumbers: ["26"] });
  });

  it("requires individual alphanumeric room numbers in creates, updates, copies and imports", async () => {
    const token = await onboardedOwner(app, "numbers@example.com", "Casa Blu");
    const headers = auth(token);
    const room = (await createRoom(app, token)).json().data.room;
    for (const roomNumbers of ["101,102", ["101,102"], ["12 34"], ["1\n2"], ["a-2"], ["!"], [""], [" 101"], ["a".repeat(25)], ["2a", "2A"], [102]]) {
      const request = await app.inject({ method: "POST", url: "/v1/rooms", headers, payload: { ...roomPayload(), roomNumbers } });
      expect(request.statusCode, JSON.stringify(roomNumbers)).toBe(400);
    }
    const bad = { roomNumbers: ["101;102"] };
    const url = `/v1/rooms/${room.id}`;
    expect((await app.inject({ method: "PATCH", url, headers, payload: bad })).statusCode).toBe(400);
    expect((await app.inject({ method: "POST", url: url + "/copy", headers, payload: { name: "Copy", ...bad } })).statusCode).toBe(400);
    const data = { hotelName: "Casa Blu", maxChildAge: 2, minNights: 7,
      categories: [{ name: "Single", maxGuests: 1, ...bad }],
      periods: [{ mealPlan: "BB", start: "2027-05-01", endInclusive: "2027-05-07", weeklyPrices: [{ listCents: 500, saleCents: 400 }] }],
    };
    expect((await app.inject({ method: "POST", url: "/v1/rooms/import-categories", headers, payload: data })).statusCode).toBe(400);
  });

  it("reserves each number once per hotel, including across copies, until it is released", async () => {
    const token = await onboardedOwner(app, "numbers@example.com", "Casa Blu");
    const other = await onboardedOwner(app, "numbers2@example.com", "Casa Verde");
    const headers = auth(token);
    const create = (user: string, roomNumbers: string[]) =>
      app.inject({ method: "POST", url: "/v1/rooms", headers: auth(user), payload: { ...roomPayload(), roomNumbers } });
    const first = (await create(token, ["2A", "028", "28"])).json().data.room;
    expect(first).toMatchObject({ roomCount: 3, roomNumbers: ["2A", "028", "28"] });
    const second = (await create(token, ["C"])).json().data.room;
    expect((await create(other, ["2a"])).statusCode).toBe(201);
    for (const result of [
      await create(token, ["2a"]),
      await app.inject({ method: "POST", url: `/v1/rooms/${first.id}/copy`, headers, payload: { name: "Copy", roomNumbers: ["2A"] } }),
      await app.inject({ method: "PATCH", url: `/v1/rooms/${second.id}`, headers, payload: { roomNumbers: ["2a"] } }),
    ]) {
      expect(result.statusCode).toBe(409);
      expect(result.json().error.code).toBe("ROOM_NUMBER_CONFLICT");
    }
    const edited = await app.inject({ method: "PATCH", url: `/v1/rooms/${first.id}`, headers, payload: { roomNumbers: ["2a"] } });
    expect(edited.json().data.room).toMatchObject({ roomNumbers: ["2a"], roomCount: 1 });
    expect((await create(token, ["028"])).statusCode).toBe(201);
    expect((await app.inject({ method: "DELETE", url: `/v1/rooms/${first.id}`, headers })).statusCode).toBe(204);
    expect((await create(token, ["2A"])).statusCode).toBe(201);
  });

  it("accepts the exact JSON example shown on the room import screen", async () => {
    const example = JSON.parse(roomImportExample);
    const headers = auth(await onboardedOwner(app, "owner@example.com", example.hotelName));
    const result = await app.inject({
      method: "POST", url: "/v1/rooms/import-categories",
      headers: { ...headers, "content-type": "application/json" }, payload: roomImportExample,
    });
    expect(result.statusCode, result.body).toBe(201);
    const rooms = result.json().data.rooms;
    expect(rooms).toMatchObject(example.categories);
    const rates = await app.inject({ method: "GET", url: `/v1/rooms/${rooms[0].id}/rates`, headers });
    expect(rates.json().data.ratePeriods[0].weeklyPrices).toEqual(example.periods[0].weeklyPrices);
  });

  it("imports categories with one tariff per capacity, including copies, and rejects repeats", async () => {
    const token = await onboardedOwner(app, "owner@example.com", "Casa Blu");
    const headers = auth(token);
    const weeklyPrices = [{ listCents: 103_429, saleCents: 72_400 }, { listCents: 136_714, saleCents: 95_700 },
      { listCents: 185_286, saleCents: 129_700 }];
    const categories = [
      { name: "Double basic", maxGuests: 2, roomNumbers: ["26", "28"] },
      { name: "Triple", maxGuests: 3, roomNumbers: ["104"] },
      { name: "Double balcony", maxGuests: 2, roomNumbers: ["32", "34", "36"] },
    ];
    const payload = {
      hotelName: "Casa Blu", categories, maxChildAge: 2, minNights: 7,
      periods: [{ mealPlan: "BB", start: "2027-05-29", endInclusive: "2027-06-12", weeklyPrices }],
    };
    const submit = (body: object) => app.inject({ method: "POST", url: "/v1/rooms/import-categories", headers, payload: body });
    const created = await submit(payload);
    expect(created.statusCode, created.body).toBe(201);
    const rooms = created.json().data.rooms as { id: string; name: string }[];
    expect(rooms).toHaveLength(3);
    for (const category of categories) {
      const room = rooms.find(({ name }) => name === category.name)!;
      expect(room).toMatchObject({ ...category, roomCount: category.roomNumbers.length, photoUrls: [] });
      const rates = await app.inject({ method: "GET", url: `/v1/rooms/${room.id}/rates`, headers });
      expect(rates.json().data.ratePeriods).toMatchObject([{ weeklyPrices: weeklyPrices.slice(0, category.maxGuests), minNights: 7 }]);
    }
    expect((await submit(payload)).json().error.code).toBe("ROOM_IMPORT_CONFLICT");
    expect((await submit({ ...payload, hotelName: "Another Hotel" })).json().error.code).toBe("ROOM_IMPORT_HOTEL_MISMATCH");
    expect((await app.inject({ method: "GET", url: "/v1/rooms", headers })).json().data.rooms).toHaveLength(3);
  });

  it("requires authentication and an onboarded hotel", async () => {
    expect((await app.inject({ method: "GET", url: "/v1/rooms" })).statusCode).toBe(401);

    const token = await registeredToken(app, "owner@example.com");
    const response = await app.inject({
      method: "POST",
      url: "/v1/rooms",
      headers: auth(token),
      payload: roomPayload(),
    });
    expect(response.statusCode).toBe(404);
    expect(response.json().error.code).toBe("HOTEL_NOT_FOUND");
  });

  it("creates, lists, updates and soft deletes rooms", async () => {
    const token = await onboardedOwner(app, "owner@example.com", "Casa Blu");
    const created = await createRoom(app, token);
    expect(created.statusCode).toBe(201);
    const room = created.json().data.room;
    expect(room).toMatchObject({
      name: "Camera Deluxe",
      roomCount: 1,
      maxAdults: 2,
      maxChildren: 1,
      maxGuests: 3,
      active: true,
    });

    const list = await app.inject({ method: "GET", url: "/v1/rooms", headers: auth(token) });
    expect(list.statusCode).toBe(200);
    expect(list.json().data.rooms).toHaveLength(1);

    const update = await app.inject({
      method: "PATCH",
      url: `/v1/rooms/${room.id}`,
      headers: auth(token),
      payload: { roomCount: 8, description: "Vista sul giardino", amenities: ["wifi", "air_conditioning"] },
    });
    expect(update.statusCode).toBe(200);
    expect(update.json().data.room).toMatchObject({
      roomCount: 8,
      description: "Vista sul giardino",
      amenities: ["wifi", "air_conditioning"],
    });

    const invalidCapacity = await app.inject({
      method: "PATCH",
      url: `/v1/rooms/${room.id}`,
      headers: auth(token),
      payload: { maxAdults: 4 },
    });
    expect(invalidCapacity.statusCode).toBe(422);
    expect(invalidCapacity.json().error.code).toBe("INVALID_ROOM_CAPACITY");

    const removed = await app.inject({
      method: "DELETE",
      url: `/v1/rooms/${room.id}`,
      headers: auth(token),
    });
    expect(removed.statusCode).toBe(204);
    expect(
      (await app.inject({ method: "GET", url: `/v1/rooms/${room.id}`, headers: auth(token) })).statusCode,
    ).toBe(404);
    const archived = await app.inject({ method: "GET", url: `/v1/rooms/${room.id}?includeArchived=true`, headers: auth(token) });
    expect(archived.statusCode).toBe(200);
    expect(archived.json().data.room).toMatchObject({ id: room.id, name: room.name, roomCount: 8, active: false, archived: true });
  });

  it("accepts a room count on creation and rejects invalid counts on create and update", async () => {
    const token = await onboardedOwner(app, "owner@example.com", "Casa Blu");
    const headers = auth(token);
    const created = await app.inject({ method: "POST", url: "/v1/rooms", headers, payload: { ...roomPayload(), roomCount: 12 } });
    expect(created.statusCode).toBe(201);
    const { id, roomCount } = created.json().data.room;
    expect(roomCount).toBe(12);
    const url = `/v1/rooms/${id}`;

    for (const invalid of [0, -1, 1.5, "12", 2_147_483_648]) {
      const create = await app.inject({ method: "POST", url: "/v1/rooms", headers, payload: { ...roomPayload(), roomCount: invalid } });
      expect(create.statusCode).toBe(400);
      const update = await app.inject({ method: "PATCH", url, headers, payload: { roomCount: invalid } });
      expect(update.statusCode).toBe(400);
    }

    const updated = await app.inject({ method: "PATCH", url, headers, payload: { description: "Vista sul giardino" } });
    expect(updated.statusCode).toBe(200);
    const list = await app.inject({ method: "GET", url: "/v1/rooms", headers });
    expect(list.json().data.rooms).toMatchObject([{ id, roomCount: 12 }]);
  });

  it("copies all room details and rate periods into an independently editable room", async () => {
    const token = await onboardedOwner(app, "owner@example.com", "Casa Blu");
    const headers = auth(token);
    const roomInput = {
      ...roomPayload(), roomCount: 6, active: false, amenities: ["wifi", "balcony"],
      photoUrls: ["https://images.example/cover.jpg", "https://images.example/room.jpg"],
    };
    const created = await app.inject({ method: "POST", url: "/v1/rooms", headers, payload: roomInput });
    expect(created.statusCode).toBe(201);
    const source = created.json().data.room;
    const sourceUrl = `/v1/rooms/${source.id}`;

    const rates = [];
    for (const [index, mealPlan] of ["BB", "HB", "FB"].entries()) {
      const rate = await createRate(app, token, source.id, {
        ...ratePayload("2026-01-01", "2026-01-31", 10_000 + index * 1_000),
        mealPlan, active: mealPlan !== "FB", includedChildren: 1, minNights: 3,
      });
      expect(rate.statusCode).toBe(201);
      rates.push(rate.json().data.ratePeriod);
    }
    const removed = await createRate(app, token, source.id, ratePayload("2026-02-01", "2026-02-28", 9_000));
    expect(removed.statusCode).toBe(201);
    const deleted = await app.inject({ method: "DELETE", url: `${sourceUrl}/rates/${removed.json().data.ratePeriod.id}`, headers });
    expect(deleted.statusCode).toBe(204);

    const copy = await app.inject({ method: "POST", url: `${sourceUrl}/copy`, headers, payload: { name: " Camera Deluxe Garden " } });
    expect(copy.statusCode).toBe(201);
    const room = copy.json().data.room;
    expect(room).toMatchObject({ ...roomInput, name: "Camera Deluxe Garden", hotelId: source.hotelId });
    expect(room.id).not.toBe(source.id);
    const copyUrl = `/v1/rooms/${room.id}`;

    const copiedRates = (await app.inject({ method: "GET", url: `${copyUrl}/rates`, headers })).json().data.ratePeriods;
    expect(copiedRates).toHaveLength(rates.length);
    for (const { id, roomId, createdAt, updatedAt, ...fields } of rates) {
      const copiedRate = copiedRates.find((rate: { mealPlan: string }) => rate.mealPlan === fields.mealPlan);
      expect(copiedRate).toMatchObject({ ...fields, roomId: room.id });
      expect(copiedRate.id).not.toBe(id);
    }

    const edited = await app.inject({ method: "PATCH", url: `${copyUrl}/rates/${copiedRates[0].id}`, headers, payload: { nightlyBaseCents: 25_000 } });
    expect(edited.statusCode).toBe(200);
    const originalRoom = (await app.inject({ method: "GET", url: sourceUrl, headers })).json().data.room;
    expect(originalRoom).toEqual(source);
    const originalRates = (await app.inject({ method: "GET", url: `${sourceUrl}/rates`, headers })).json().data.ratePeriods;
    expect(originalRates).toHaveLength(rates.length);
    expect(originalRates).toEqual(expect.arrayContaining(rates));
  });

  it("copies a room without rates", async () => {
    const token = await onboardedOwner(app, "owner@example.com", "Casa Blu");
    const headers = auth(token);
    const { id } = (await createRoom(app, token)).json().data.room;
    const copy = await app.inject({ method: "POST", url: `/v1/rooms/${id}/copy`, headers, payload: { name: "Empty copy" } });
    expect(copy.statusCode).toBe(201);
    const list = await app.inject({ method: "GET", url: `/v1/rooms/${copy.json().data.room.id}/rates`, headers });
    expect(list.json().data.ratePeriods).toEqual([]);
  });

  it("does not expose another hotel's rooms or rates", async () => {
    const owner = await onboardedOwner(app, "owner@example.com", "Owner Hotel");
    const other = await onboardedOwner(app, "other@example.com", "Other Hotel");
    const roomId = (await createRoom(app, owner)).json().data.room.id as string;

    const roomRead = await app.inject({ method: "GET", url: `/v1/rooms/${roomId}`, headers: auth(other) });
    expect(roomRead.statusCode).toBe(404);

    const rateCreate = await app.inject({
      method: "POST",
      url: `/v1/rooms/${roomId}/rates`,
      headers: auth(other),
      payload: ratePayload("2026-01-01", "2026-01-31", 10_000),
    });
    expect(rateCreate.statusCode).toBe(404);

    const copyUrl = `/v1/rooms/${roomId}/copy`;
    const payload = { name: "Room copy" };
    expect((await app.inject({ method: "POST", url: copyUrl, payload })).statusCode).toBe(401);
    expect((await app.inject({ method: "POST", url: copyUrl, headers: auth(other), payload })).statusCode).toBe(404);

    await app.inject({ method: "DELETE", url: `/v1/rooms/${roomId}`, headers: auth(owner) });
    const archivedRead = await app.inject({ method: "GET", url: `/v1/rooms/${roomId}?includeArchived=true`, headers: auth(other) });
    expect(archivedRead.statusCode).toBe(404);
    expect((await app.inject({ method: "POST", url: copyUrl, headers: auth(owner), payload })).statusCode).toBe(404);
  });

  it("converts the inclusive UI end date and rejects overlapping active rates with 409", async () => {
    const token = await onboardedOwner(app, "owner@example.com", "Casa Blu");
    const roomId = (await createRoom(app, token)).json().data.room.id as string;

    const january = await createRate(app, token, roomId, ratePayload("2026-01-01", "2026-01-31", 10_000));
    expect(january.statusCode).toBe(201);
    expect(january.json().data.ratePeriod).toMatchObject({
      start: "2026-01-01",
      endInclusive: "2026-01-31",
      endExclusive: "2026-02-01",
    });

    const adjacent = await createRate(app, token, roomId, ratePayload("2026-02-01", "2026-02-28", 12_000));
    expect(adjacent.statusCode).toBe(201);

    const invalidOccupancy = await createRate(app, token, roomId, {
      ...ratePayload("2026-03-01", "2026-03-31", 12_000),
      includedAdults: 3,
    });
    expect(invalidOccupancy.statusCode).toBe(422);
    expect(invalidOccupancy.json().error.code).toBe("INVALID_RATE_OCCUPANCY");

    const list = await app.inject({
      method: "GET",
      url: `/v1/rooms/${roomId}/rates`,
      headers: auth(token),
    });
    expect(list.statusCode).toBe(200);
    expect(list.json().data.ratePeriods).toHaveLength(2);
    expect(list.json().data.ratePeriods[1]).toMatchObject({
      start: "2026-02-01",
      endInclusive: "2026-02-28",
      endExclusive: "2026-03-01",
    });

    const overlap = await createRate(app, token, roomId, ratePayload("2026-01-15", "2026-02-15", 11_000));
    expect(overlap.statusCode).toBe(409);
    expect(overlap.json().error.code).toBe("RATE_PERIOD_OVERLAP");
    expect(overlap.json().error.details.conflicts).toHaveLength(2);

    const secondId = adjacent.json().data.ratePeriod.id as string;
    const overlappingUpdate = await app.inject({
      method: "PATCH",
      url: `/v1/rooms/${roomId}/rates/${secondId}`,
      headers: auth(token),
      payload: { start: "2026-01-20" },
    });
    expect(overlappingUpdate.statusCode).toBe(409);

    const otherPlan = await createRate(app, token, roomId, {
      ...ratePayload("2026-01-01", "2026-01-31", 9_000),
      planCode: "HB",
      planName: "Room only",
      mealPlan: "HB",
    });
    expect(otherPlan.statusCode).toBe(201);
  });

  it("previews a boundary-spanning stay through @hotel/domain", async () => {
    const token = await onboardedOwner(app, "owner@example.com", "Casa Blu");
    const roomId = (await createRoom(app, token)).json().data.room.id as string;
    await createRate(app, token, roomId, ratePayload("2026-01-01", "2026-01-31", 10_000));
    await createRate(app, token, roomId, ratePayload("2026-02-01", "2026-02-28", 12_000));

    const preview = await app.inject({
      method: "POST",
      url: `/v1/rooms/${roomId}/rates/preview`,
      headers: auth(token),
      payload: {
        planCode: "BB",
        mealPlan: "BB",
        checkIn: "2026-01-31",
        checkOut: "2026-02-02",
        occupancy: { adults: 2, childAges: [] },
      },
    });
    expect(preview.statusCode).toBe(200);
    expect(preview.json().data.preview).toMatchObject({
      ok: true,
      price: {
        currency: "EUR",
        totalCents: 26_800,
        nights: [
          { date: "2026-01-31", baseCents: 10_000, boardCents: 2_400, totalCents: 12_400 },
          { date: "2026-02-01", baseCents: 12_000, boardCents: 2_400, totalCents: 14_400 },
        ],
      },
    });

    const gap = await app.inject({
      method: "POST",
      url: `/v1/rooms/${roomId}/rates/preview`,
      headers: auth(token),
      payload: {
        planCode: "BB",
        mealPlan: "BB",
        checkIn: "2026-03-01",
        checkOut: "2026-03-02",
        occupancy: { adults: 2, childAges: [] },
      },
    });
    expect(gap.statusCode).toBe(200);
    expect(gap.json().data.preview).toEqual({
      ok: false,
      issues: [{ type: "gap", date: "2026-03-01" }],
    });

    const tooManyGuests = await app.inject({
      method: "POST",
      url: `/v1/rooms/${roomId}/rates/preview`,
      headers: auth(token),
      payload: {
        planCode: "BB",
        mealPlan: "BB",
        checkIn: "2026-01-10",
        checkOut: "2026-01-11",
        occupancy: { adults: 3, childAges: [] },
      },
    });
    expect(tooManyGuests.statusCode).toBe(422);
    expect(tooManyGuests.json().error.code).toBe("ROOM_CAPACITY_EXCEEDED");
  });

  it("imports weekly occupancy prices atomically and quotes the exact sale price", async () => {
    const token = await onboardedOwner(app, "owner@example.com", "Casa Blu");
    const other = await onboardedOwner(app, "other@example.com", "Other Hotel");
    const roomId = (await createRoom(app, token)).json().data.room.id as string;
    const url = `/v1/rooms/${roomId}/rates`;
    const period = {
      mealPlan: "BB",
      start: "2027-05-29",
      endInclusive: "2027-06-12",
      weeklyPrices: [
        { listCents: 103_000, saleCents: 72_400 },
        { listCents: 137_100, saleCents: 95_700 },
        { listCents: 185_500, saleCents: 129_700 },
      ],
    };
    const importRates = (owner: string, periods: typeof period[]) => app.inject({
      method: "POST", url: `${url}/import-weekly`, headers: auth(owner), payload: { maxChildAge: 2, minNights: 1, periods },
    });
    expect((await importRates(other, [period])).statusCode).toBe(404);
    expect((await importRates(token, [period, period])).statusCode).toBe(409);
    expect((await app.inject({ method: "GET", url, headers: auth(token) })).json().data.ratePeriods).toEqual([]);
    const imported = await importRates(token, [period, { ...period, mealPlan: "FB" }]);
    expect(imported.statusCode).toBe(201);
    expect(imported.json().data.ratePeriods[0]).toMatchObject({ endExclusive: "2027-06-13", weeklyPrices: period.weeklyPrices });
    for (const [occupancy, totalCents, rateDiscountCents] of [
      [{ adults: 2, childAges: [2] }, 95_700, 41_400],
      [{ adults: 2, childAges: [3] }, 129_700, 55_800],
    ] as const) {
      const preview = await app.inject({
        method: "POST", url: `${url}/preview`, headers: auth(token),
        payload: { planCode: "standard", mealPlan: "BB", checkIn: "2027-05-29", checkOut: "2027-06-05", occupancy },
      });
      expect(preview.json().data.preview).toMatchObject({ ok: true, price: { totalCents, rateDiscountCents } });
    }
  });

  it("adds a tier after a capacity increase and keeps archived rates out of quotes", async () => {
    const token = await onboardedOwner(app, "owner@example.com", "Casa Blu");
    const roomId = (await createRoom(app, token)).json().data.room.id as string;
    const roomUrl = `/v1/rooms/${roomId}`;
    const headers = auth(token);
    const weeklyPrices = [
      { listCents: 103_429, saleCents: 72_400 },
      { listCents: 136_714, saleCents: 95_700 },
      { listCents: 185_286, saleCents: 129_700 },
    ];
    const imported = await app.inject({
      method: "POST", url: `${roomUrl}/rates/import-weekly`, headers,
      payload: { maxChildAge: 2, minNights: 1, periods: [{
        mealPlan: "BB", start: "2027-05-29", endInclusive: "2027-06-12", weeklyPrices,
      }] },
    });
    expect(imported.statusCode).toBe(201);
    const rateUrl = `${roomUrl}/rates/${imported.json().data.ratePeriods[0].id}`;
    const setCapacity = (maxAdults: number) => app.inject({
      method: "PATCH", url: roomUrl, headers, payload: { maxAdults, maxGuests: maxAdults },
    });
    const updateRate = (payload: object) => app.inject({ method: "PATCH", url: rateUrl, headers, payload });
    const preview = async (adults: number) => (await app.inject({
      method: "POST", url: `${roomUrl}/rates/preview`, headers,
      payload: { planCode: "standard", mealPlan: "BB", checkIn: "2027-05-29", checkOut: "2027-06-05", occupancy: { adults } },
    })).json().data.preview;
    expect((await setCapacity(4)).statusCode).toBe(200);
    expect(await preview(4)).toMatchObject({ ok: false });
    const expanded = [...weeklyPrices, { listCents: 219_571, saleCents: 153_700 }];
    expect((await updateRate({ weeklyPrices: expanded })).statusCode).toBe(200);
    expect(await preview(4)).toMatchObject({ ok: true, price: { totalCents: 153_700 } });
    expect((await setCapacity(3)).statusCode).toBe(200);
    expect((await updateRate({ active: false })).json().data.ratePeriod.active).toBe(false);
    expect(await preview(3)).toMatchObject({ ok: false });
    expect((await updateRate({ active: true })).statusCode).toBe(422);
    expect((await updateRate({ weeklyPrices, active: true })).statusCode).toBe(200);
    expect(await preview(3)).toMatchObject({ ok: true, price: { totalCents: 129_700 } });
  });

  it("uses the same guest supplements and free-child age for daily, weekly and custom prices", async () => {
    const token = await onboardedOwner(app, "owner@example.com", "Casa Blu");
    const roomId = (await createRoom(app, token)).json().data.room.id as string;
    const url = `/v1/rooms/${roomId}`;
    const headers = auth(token);
    expect((await app.inject({ method: "PATCH", url, headers, payload: { maxAdults: 5, maxChildren: 3, maxGuests: 5 } })).statusCode).toBe(200);
    const daily = { type: "daily" } as const;
    const weekly = { type: "weekly" } as const;
    const custom = { type: "custom", nights: 3 } as const;
    const packagePricing = {
      roomPriceCents: 10_000, guestsIncluded: 1, freeChildrenUnder: 3,
      discounts: [{ reason: "Early booking", percent: 7.5 }, { reason: "Returning guest", percent: 2.5 }],
      extraAdults: [2_000, 3_500], extraChildren: [
        { fromAge: 3, toAge: 7, priceCents: 1_000 },
        { fromAge: 3, toAge: 7, priceCents: 1_500 },
      ],
    };
    for (const [period, start, end] of [[daily, "2027-01-01", "2027-01-31"],
      [weekly, "2027-02-01", "2027-02-28"], [custom, "2027-03-01", "2027-03-31"]] as const) {
      const saved = await createRate(app, token, roomId, { ...ratePayload(start, end, 99_999),
        packagePricing: { ...packagePricing, period } });
      expect(saved.statusCode, saved.body).toBe(201);
      expect(saved.json().data.ratePeriod).toMatchObject({ packagePricing: { ...packagePricing, period } });
    }

    for (const [checkIn, checkOut, adults, childAges, totalCents, firstDiscount, secondDiscount] of [
      ["2027-01-01", "2027-01-02", 2, [2], 10_823, 900, 277],
      ["2027-01-01", "2027-01-02", 2, [3], 11_725, 975, 300],
      ["2027-02-01", "2027-02-08", 3, [7, 3], 16_233, 1_351, 416],
      ["2027-03-01", "2027-03-07", 2, [8, 2], 27_958, 2_326, 716],
    ] as const) {
      const preview = await app.inject({
        method: "POST", url: `${url}/rates/preview`, headers,
        payload: { planCode: "BB", mealPlan: "BB", checkIn, checkOut, occupancy: { adults, childAges } },
      });
      expect(preview.json().data.preview).toMatchObject({ ok: true, price: {
        totalCents,
        rateDiscountCents: firstDiscount + secondDiscount,
        rateDiscountLines: [
          { ...packagePricing.discounts[0], amountCents: firstDiscount },
          { ...packagePricing.discounts[1], amountCents: secondDiscount },
        ],
      } });
    }
    const overlap = await createRate(app, token, roomId, {
      ...ratePayload("2027-04-01", "2027-04-30", 10_000),
      packagePricing: { ...packagePricing, period: daily, extraChildren: [...packagePricing.extraChildren, { fromAge: 6, toAge: 12, priceCents: 500 }] },
    });
    expect(overlap.statusCode).toBe(400);
    const largeDiscounts = await createRate(app, token, roomId, {
      ...ratePayload("2027-04-01", "2027-04-30", 10_000),
      packagePricing: { ...packagePricing, period: daily, discounts: [
        { reason: "First discount", percent: 60 }, { reason: "Second discount", percent: 45 },
      ] },
    });
    expect(largeDiscounts.statusCode, largeDiscounts.body).toBe(201);
  });

  it("reads, updates and deletes a rate period", async () => {
    const token = await onboardedOwner(app, "owner@example.com", "Casa Blu");
    const roomId = (await createRoom(app, token)).json().data.room.id as string;
    const created = await createRate(app, token, roomId, ratePayload("2026-01-01", "2026-01-31", 10_000));
    const rateId = created.json().data.ratePeriod.id as string;

    const read = await app.inject({
      method: "GET",
      url: `/v1/rooms/${roomId}/rates/${rateId}`,
      headers: auth(token),
    });
    expect(read.statusCode).toBe(200);

    const invalidRange = await app.inject({
      method: "PATCH",
      url: `/v1/rooms/${roomId}/rates/${rateId}`,
      headers: auth(token),
      payload: { start: "2026-02-10" },
    });
    expect(invalidRange.statusCode).toBe(422);
    expect(invalidRange.json().error.code).toBe("INVALID_RATE_RANGE");

    const update = await app.inject({
      method: "PATCH",
      url: `/v1/rooms/${roomId}/rates/${rateId}`,
      headers: auth(token),
      payload: { nightlyBaseCents: 10_500, endInclusive: "2026-02-05" },
    });
    expect(update.statusCode).toBe(200);
    expect(update.json().data.ratePeriod).toMatchObject({
      nightlyBaseCents: 10_500,
      endInclusive: "2026-02-05",
      endExclusive: "2026-02-06",
    });

    const removed = await app.inject({
      method: "DELETE",
      url: `/v1/rooms/${roomId}/rates/${rateId}`,
      headers: auth(token),
    });
    expect(removed.statusCode).toBe(204);
    expect(
      (
        await app.inject({
          method: "GET",
          url: `/v1/rooms/${roomId}/rates/${rateId}`,
          headers: auth(token),
        })
      ).statusCode,
    ).toBe(404);
  });
});

async function registeredToken(app: FastifyInstance, email: string): Promise<string> {
  const response = await app.inject({
    method: "POST",
    url: "/v1/auth/register",
    payload: { email, password: "a-strong-password", displayName: "Owner" },
  });
  return response.json().data.accessToken as string;
}

async function onboardedOwner(app: FastifyInstance, email: string, hotelName: string): Promise<string> {
  const token = await registeredToken(app, email);
  const hotel = await app.inject({
    method: "POST",
    url: "/v1/hotel",
    headers: auth(token),
    payload: { name: hotelName, city: "Firenze" },
  });
  expect(hotel.statusCode).toBe(201);
  return token;
}

function createRoom(app: FastifyInstance, token: string) {
  return app.inject({
    method: "POST",
    url: "/v1/rooms",
    headers: auth(token),
    payload: roomPayload(),
  });
}

function createRate(app: FastifyInstance, token: string, roomId: string, payload: Record<string, unknown>) {
  return app.inject({
    method: "POST",
    url: `/v1/rooms/${roomId}/rates`,
    headers: auth(token),
    payload,
  });
}

function roomPayload() {
  return {
    name: "Camera Deluxe",
    description: "Camera matrimoniale",
    maxAdults: 2,
    maxChildren: 1,
    maxGuests: 3,
    beds: [{ type: "king", count: 1 }],
    amenities: ["wifi"],
    photoUrls: ["https://images.example/room.jpg"],
  };
}

function ratePayload(start: string, endInclusive: string, nightlyBaseCents: number) {
  return {
    planCode: "BB",
    planName: "Breakfast included",
    mealPlan: "BB",
    start,
    endInclusive,
    nightlyBaseCents,
    includedAdults: 2,
    includedChildren: 0,
    extraAdultCents: 3_000,
    extraChildCents: 1_500,
    boardAdultCents: 1_200,
    boardChildCents: 600,
    maxChildAge: 12,
    minNights: 1,
  };
}

function auth(token: string): Record<string, string> {
  return { authorization: `Bearer ${token}` };
}
