import { randomUUID } from "node:crypto";
import type { CustomRoomCase } from "@hotel/contracts";
import type { FastifyInstance } from "fastify";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createApp } from "../src/app.js";
import { unsealPrivateValue } from "../src/lib/public-token.js";
import { renderOfferDelivery } from "../src/services/offer-delivery-renderer.js";
import { createMemoryRepositories, type MemoryRepositories } from "./helpers/memory-repositories.js";

const env = { AUTH_SECRET: "offer-composer-tests-secret-longer-than-32-characters", SESSION_TTL_DAYS: 30, PUBLIC_BASE_URL: "https://offers.example", corsOrigins: [] };
const origin = "https://hotel.example";
const parking = { id: randomUUID(), name: "Covered parking", description: "Reserved space", unitPriceCents: 1400, chargeMode: "per_night", active: true, defaultSelected: true };
const shuttle = { id: randomUUID(), name: "Station transfer", description: "Return journey", unitPriceCents: 2500, chargeMode: "per_stay", active: true, defaultSelected: false };
const settings = { extras: [parking, shuttle], defaultDepositPercent: 30, cancellationPolicy: "Free cancellation until 7 days before arrival." };

describe("automatic offer composer and extras", () => {
  let app: FastifyInstance;
  let repositories: MemoryRepositories;
  beforeEach(async () => { repositories = createMemoryRepositories(); app = await createApp({ env, repositories, logger: false }); });
  afterEach(async () => { await app.close(); vi.useRealTimers(); });
  async function setup({ useDefaultCapacityRules = false } = {}) {
    const email = `owner-${randomUUID()}@example.com`;
    const registered = await app.inject({ method: "POST", url: "/v1/auth/register", payload: { email, password: "a-strong-password", displayName: "Owner" } });
    const headers = { authorization: `Bearer ${registered.json().data.accessToken}` };
    const hotel = await app.inject({ method: "POST", url: "/v1/hotel", headers, payload: { name: "Composer Hotel", city: "Florence" } });
    const { id: hotelId, publicKey } = hotel.json().data.hotel;
    await app.inject({ method: "PUT", url: "/v1/hotel/intake-settings", headers, payload: { allowedOrigins: [origin] } });
    const room = await app.inject({ method: "POST", url: "/v1/rooms", headers, payload: { name: "Deluxe", maxAdults: 4, maxChildren: 2, maxGuests: 5, beds: [], amenities: [], photoUrls: [] } });
    const roomId = room.json().data.room.id as string;
    for (const [mealPlan, nightlyBaseCents] of [["BB", 10000], ["HB", 15000]] as const) {
      const rate = await app.inject({ method: "POST", url: `/v1/rooms/${roomId}/rates`, headers, payload: {
        planCode: "flexible", planName: "Flexible rate", mealPlan, start: "2027-01-01", endInclusive: "2027-12-31", nightlyBaseCents,
        includedAdults: 2, includedChildren: 0, extraAdultCents: 3000, extraChildCents: 1000,
      } });
      expect(rate.statusCode, rate.body).toBe(201);
    }
    const save = (value = settings) => app.inject({ method: "PUT", url: "/v1/offer-settings", headers, payload: value });
    expect((await save()).statusCode).toBe(200);
    if (!useDefaultCapacityRules) {
      const rules = await app.inject({ method: "PATCH", url: "/v1/offer-settings/rules", headers, payload: { enabled: false } });
      expect(rules.statusCode, rules.body).toBe(200);
    }
    const intake = (note = "", checkOut = "2027-01-12", overrides: Record<string, unknown> = {}) => app.inject({ method: "POST", url: `/v1/public/hotels/${publicKey}/inquiries`, headers: { origin, "idempotency-key": randomUUID() }, payload: {
      guest: { name: "Anna", email: "anna@example.com", phone: "+393331234567", language: "en-GB" },
      checkIn: "2027-01-10", checkOut, occupancy: { adults: 2, childAges: [] }, mealPlan: "BB", note, ...overrides,
    } });
    return { headers, hotelId, roomId, save, intake };
  }

  it("offers one ranked, available room per category up to the saved limit", async () => {
    vi.setSystemTime(new Date("2027-01-03T10:00:00Z"));
    const { headers, hotelId, roomId, intake } = await setup();
    const addRoom = async (name: string, category: string, bookingPreference: number) => {
      const room = await app.inject({ method: "POST", url: "/v1/rooms", headers, payload: {
        name, category, bookingPreference, maxAdults: 4, maxChildren: 2, maxGuests: 5,
      } });
      expect(room.statusCode, room.body).toBe(201);
      const id = room.json().data.room.id as string;
      expect((await app.inject({ method: "POST", url: `/v1/rooms/${id}/rates`, headers, payload: {
        planCode: "flexible", planName: "Flexible rate", mealPlan: "BB", start: "2027-01-01",
        endInclusive: "2027-12-31", nightlyBaseCents: 15_000, includedAdults: 2,
      } })).statusCode).toBe(201);
      return id;
    };
    const standard = await addRoom("Preferred standard", "standard", 40);
    const premium = await addRoom("Premium", "premium", 30);
    const otherPremium = await addRoom("Other premium", "premium", 20);
    const superior = await addRoom("Superior", "superior", 10);
    const saveRule = (enabled: boolean, maxOptions: number) => app.inject({
      method: "PUT", url: "/v1/offer-settings", headers, payload: { multiCategoryOffer: { enabled, maxOptions } },
    });
    const options = async () => {
      const response = await intake();
      expect(response.statusCode, response.body).toBe(202);
      const request = repositories.automation.inquiries.get(response.json().data.inquiryId);
      return repositories.automation.offers.get(request!.currentOfferId!)?.snapshot.options;
    };
    const defaults = await app.inject({ url: "/v1/offer-settings", headers });
    expect(defaults.json().data.settings.multiCategoryOffer).toEqual({ enabled: false, maxOptions: 2 });
    expect(await options()).toMatchObject([{ roomId: standard }]);
    expect((await saveRule(true, 5)).statusCode).toBe(400);
    expect((await saveRule(true, 2)).statusCode).toBe(200);
    expect(await options()).toMatchObject([{ roomId: standard }, { roomId: premium }]);
    expect((await saveRule(true, 3)).statusCode).toBe(200);
    expect(await options()).toMatchObject([{ roomId: standard }, { roomId: premium }, { roomId: superior }]);

    await repositories.roomAvailability.update(hotelId, {
      roomId: premium, start: "2027-01-10", endExclusive: "2027-01-12", availableCount: 0,
    });
    expect(await options()).toMatchObject([{ roomId: standard }, { roomId: otherPremium }, { roomId: superior }]);
    const update = await app.inject({ method: "PATCH", url: `/v1/rooms/${standard}`, headers,
      payload: { category: "premium" } });
    expect(update.json().data.room.category).toBe("premium");
    expect(await options()).toMatchObject([{ roomId: standard }, { roomId: superior }, { roomId: roomId }]);

    const exactCapacity = await app.inject({ method: "PATCH", url: `/v1/rooms/${standard}`, headers,
      payload: { name: "Exact-capacity Premium", maxAdults: 2, maxChildren: 0, maxGuests: 2 } });
    expect(exactCapacity.statusCode, exactCapacity.body).toBe(200);
    const allowSpareCapacity = await app.inject({ method: "PATCH", url: "/v1/offer-settings/rules", headers,
      payload: { enabled: true, maxEmptyPlaces: 3 } });
    expect(allowSpareCapacity.statusCode, allowSpareCapacity.body).toBe(200);
    expect((await saveRule(true, 2)).statusCode).toBe(200);
    expect(await options()).toMatchObject([{ roomId: standard }, { roomId: superior }]);
    const proposal = (await intake()).json().data;
    const page = await app.inject(new URL(proposal.proposalUrl).pathname);
    expect(page.statusCode).toBe(200);
    expect(page.body).toContain('id="option-name-0">Exact-capacity Premium');
    expect(page.body).toContain('id="option-name-1">Superior');

    const requireExactCapacity = await app.inject({ method: "PATCH", url: "/v1/offer-settings/rules", headers,
      payload: { maxEmptyPlaces: 0 } });
    expect(requireExactCapacity.statusCode, requireExactCapacity.body).toBe(200);
    expect(await options()).toMatchObject([{ roomId: standard }]);
    expect((await app.inject({ method: "PATCH", url: "/v1/offer-settings/rules", headers,
      payload: { maxEmptyPlaces: 3 } })).statusCode).toBe(200);
    expect((await saveRule(false, 3)).statusCode).toBe(200);
    expect(await options()).toMatchObject([{ roomId: standard }]);
  });

  it("applies the default capacity rules until a hotel saves its own values", async () => {
    vi.setSystemTime(new Date("2027-01-10T10:00:00Z"));
    const { headers, intake } = await setup({ useDefaultCapacityRules: true });
    const defaults = { enabled: true, allowLowerPriorityRooms: true, maxEmptyPlaces: 1, minDaysBeforeCheckIn: 0, shortArrivalRules: [] };
    const readRules = async () => (await app.inject({ url: "/v1/offer-settings", headers })).json().data.settings.automaticRules.roomCapacity;
    const patchRules = (payload: Partial<typeof defaults>) =>
      app.inject({ method: "PATCH", url: "/v1/offer-settings/rules", headers, payload });

    expect(await readRules()).toEqual(defaults);
    expect((await intake()).json().data).toMatchObject({ automated: false });
    expect((await intake("", "2027-01-12", { occupancy: { adults: 4, childAges: [] } })).json().data)
      .toMatchObject({ automated: true });

    expect((await patchRules({ maxEmptyPlaces: 0 })).statusCode).toBe(200);
    expect(await readRules()).toEqual({ ...defaults, maxEmptyPlaces: 0 });
    expect((await patchRules({ enabled: false, allowLowerPriorityRooms: false, minDaysBeforeCheckIn: 7 })).statusCode).toBe(200);
    expect(await readRules()).toEqual({ enabled: false, allowLowerPriorityRooms: false, maxEmptyPlaces: 0, minDaysBeforeCheckIn: 7, shortArrivalRules: [] });
  });

  it("uses the shortest matching short arrival rule and applies the shared minimum lead time", async () => {
    vi.setSystemTime(new Date("2027-01-03T10:00:00Z"));
    const { headers, intake } = await setup({ useDefaultCapacityRules: true });
    const shortArrivalRules = [{ daysBeforeArrival: 7, maxEmptyPlaces: 3 }, { daysBeforeArrival: 2, maxEmptyPlaces: 2 }];
    const saveRules = (payload: object) => app.inject({ method: "PATCH", url: "/v1/offer-settings/rules", headers, payload });
    expect((await saveRules({ shortArrivalRules: [shortArrivalRules[0], { daysBeforeArrival: 2 }], minDaysBeforeCheckIn: 1 })).json().data.rules.roomCapacity)
      .toMatchObject({ shortArrivalRules, minDaysBeforeCheckIn: 1 });
    expect((await saveRules({ shortArrivalRules: [...shortArrivalRules, { daysBeforeArrival: 2, maxEmptyPlaces: 1 }] })).statusCode).toBe(400);

    const automated = async (checkIn: string, adults = 2) =>
      (await intake("", "2027-01-12", { checkIn, occupancy: { adults } })).json().data.automated;
    expect(await automated("2027-01-11")).toBe(false);
    expect(await automated("2027-01-10")).toBe(true);
    expect(await automated("2027-01-05")).toBe(false);
    expect(await automated("2027-01-05", 3)).toBe(true);
    expect(await automated("2027-01-03", 3)).toBe(false);
    expect((await saveRules({ minDaysBeforeCheckIn: 0 })).json().data.rules.roomCapacity.shortArrivalRules).toEqual(shortArrivalRules);
    expect(await automated("2027-01-03", 3)).toBe(true);
  });

  it("uses the first matching custom case and stops if its allowed room numbers are unavailable", async () => {
    vi.setSystemTime(new Date("2027-01-03T10:00:00Z"));
    const { headers, hotelId, roomId, intake } = await setup({ useDefaultCapacityRules: true });
    const room = await app.inject({ method: "POST", url: "/v1/rooms", headers, payload: {
      name: "Numbered suite", roomCount: 3, roomNumbers: ["101", "102", "103"], maxAdults: 4, maxChildren: 2, maxGuests: 6,
    } });
    expect(room.statusCode, room.body).toBe(201);
    const suiteId = room.json().data.room.id;
    const rate = await app.inject({ method: "POST", url: `/v1/rooms/${suiteId}/rates`, headers, payload: {
      planCode: "suite", planName: "Suite rate", mealPlan: "BB", start: "2027-01-01", endInclusive: "2027-12-31", nightlyBaseCents: 15900,
    } });
    expect(rate.statusCode, rate.body).toBe(201);
    const chosen: CustomRoomCase = {
      name: "Family weekend", adults: 2, children: 1, childAges: { from: 4, to: 7 }, mealPlans: ["BB", "FB"],
      dates: { from: "2027-01-10", to: "2027-01-12" }, nights: { from: 2, to: 2 },
      rooms: [{ roomId: suiteId, excluded: false, units: [
        { number: "103", excluded: true }, { number: "102", excluded: false }, { number: "101", excluded: false },
      ] }, { roomId, excluded: false, units: [] }],
    };
    const ignored = { ...chosen, childAges: { from: 8, to: 12 }, rooms: [{ roomId, excluded: false, units: [] }] };
    const later = { ...chosen, rooms: [{ roomId, excluded: false, units: [] }] };
    const saveCases = (customRoomCases: CustomRoomCase[]) =>
      app.inject({ method: "PUT", url: "/v1/offer-settings", headers, payload: { customRoomCases } });
    expect((await saveCases([{ ...chosen, nights: { from: 3, to: 2 } }])).statusCode).toBe(400);
    expect((await saveCases([ignored, chosen, later])).json().data.settings.customRoomCases).toEqual([ignored, chosen, later]);

    const occupancy = { adults: 2, childAges: [5] };
    const submit = async (overrides: Record<string, unknown> = {}) => {
      const response = await intake("", "2027-01-12", { occupancy, ...overrides });
      expect(response.statusCode, response.body).toBe(202);
      const data = response.json().data;
      const inquiry = repositories.automation.inquiries.get(data.inquiryId)!;
      return { data, inquiry, options: repositories.automation.offers.get(inquiry.currentOfferId!)?.snapshot.options };
    };
    const first = await submit();
    expect(first.options).toMatchObject([{ roomId: suiteId, assignedRoomNumber: "102" }]);
    const group = await submit({ details: { additionalRooms: [{ occupancy, mealPlan: "BB" }] } });
    expect(group.data).toMatchObject({ automated: true, roomProposalCount: 2 });
    const groupOffers = [...repositories.automation.inquiries.values()]
      .filter(({ source }) => source.roomEnquiryId === group.inquiry.id)
      .map(({ currentOfferId }) => repositories.automation.offers.get(currentOfferId!)?.snapshot.options);
    expect(groupOffers).toMatchObject([
      [{ roomId: suiteId, assignedRoomNumber: "102" }],
      [{ roomId: suiteId, assignedRoomNumber: "101" }],
    ]);
    const waiting = await submit();
    const accept = (url: string) => app.inject({ method: "POST", url: `/v1/public/offers/${url.split("/").at(-1)}/accept`, payload: { option: 0 } });
    expect((await accept(first.data.proposalUrl)).statusCode).toBe(200);
    expect((await accept(waiting.data.proposalUrl)).statusCode).toBe(409);
    expect((await submit()).options).toMatchObject([{ roomId: suiteId, assignedRoomNumber: "101" }]);
    expect((await submit({ mealPlan: "HB" })).inquiry.source.automationIssues).toEqual([{ type: "room_capacity_rule" }]);
    expect((await submit({ checkIn: "2027-01-09" })).inquiry.source.automationIssues).toEqual([{ type: "room_capacity_rule" }]);

    const range = { start: "2027-01-10", endExclusive: "2027-01-12" };
    const inventory = await repositories.roomAvailability.list(hotelId, range, "automatic-offer");
    const unit = inventory.find((room) => room.roomId === suiteId)!.units.find(({ number }) => number === "101")!;
    await repositories.roomAvailability.update(hotelId, { ...range, roomId: suiteId, roomUnitId: unit.id, availableCount: 0 });
    const restricted = { ...chosen, rooms: [chosen.rooms[0]!, { roomId, excluded: true, units: [] }] };
    expect((await saveCases([restricted, later])).statusCode).toBe(200);
    const alternatives = { details: { alternativeDates: [{ checkIn: "2027-01-20", checkOut: "2027-01-22" }] } };
    const stopped = await submit(alternatives);
    expect(stopped.data.automated).toBe(false);
    expect(stopped.inquiry.source.automationIssues).toEqual([{ type: "custom_room_case_unavailable" }]);
    expect((await saveCases([{ ...restricted, dates: null }, later])).statusCode).toBe(200);
    expect((await submit(alternatives)).options).toMatchObject([{ roomId: suiteId, assignedRoomNumber: "102", checkIn: "2027-01-20" }]);
  });

  it("matches a custom case only when all three guest limits are met", async () => {
    vi.setSystemTime(new Date("2027-01-03T10:00:00Z"));
    const { headers, roomId, intake } = await setup();
    const rule: CustomRoomCase = {
      name: "Small groups", totalGuests: 4, adults: 3, children: 2, childAges: { from: 4, to: 7 },
      dates: null, nights: null, mealPlans: ["BB"], rooms: [{ roomId, excluded: true, units: [] }],
    };
    const saved = await app.inject({ method: "PUT", url: "/v1/offer-settings", headers, payload: { customRoomCases: [rule] } });
    expect(saved.statusCode, saved.body).toBe(200);
    expect((await app.inject({ url: "/v1/offer-settings", headers })).json().data.settings.customRoomCases).toEqual([rule]);

    const issuesFor = async (adults: number, childAges: number[]) => {
      const response = await intake("", "2027-01-12", { occupancy: { adults, childAges } });
      expect(response.statusCode, response.body).toBe(202);
      const inquiry = repositories.automation.inquiries.get(response.json().data.inquiryId)!;
      return inquiry.source.automationIssues ?? [];
    };
    const customStop = { type: "custom_room_case_unavailable" };
    expect(await issuesFor(1, [])).toEqual([customStop]);
    expect(await issuesFor(2, [4, 7])).toEqual([customStop]);
    expect(await issuesFor(3, [5])).toEqual([customStop]);
    expect(await issuesFor(3, [4, 7])).not.toContainEqual(customStop);
    expect(await issuesFor(4, [])).not.toContainEqual(customStop);
    expect(await issuesFor(1, [4, 5, 6])).not.toContainEqual(customStop);
    expect(await issuesFor(2, [8])).not.toContainEqual(customStop);
  });

  it("automatically sends ordinary website requests with calculated rates and default extras, but holds guest notes", async () => {
    const owner = await setup();
    const profileTerms = { termsText: "Check-in starts at 15:00.", bookingMethod: "Reply to the hotel to make a booking." };
    const cancellationPolicy = "Cancel up to 48 hours before arrival.";
    expect((await app.inject({ method: "PATCH", url: "/v1/hotel", headers: owner.headers, payload: { ...profileTerms, cancellationPolicy } })).statusCode).toBe(200);
    const saved = await app.inject({ method: "PUT", url: "/v1/offer-settings", headers: owner.headers, payload: { proposalDeadlineHours: 72 } });
    expect(saved.json().data.settings).toMatchObject({ ...settings, cancellationPolicy, proposalDeadlineHours: 72 });
    const created = await owner.intake();
    expect(created.json().data).toMatchObject({ automated: true, deliveriesScheduled: 2, attentionReason: null });
    const offer = [...repositories.automation.offers.values()][0]!;
    expect(offer.snapshot.hotelSnapshot).toMatchObject(profileTerms);
    expect((offer.snapshot.options as object[])[0]).toMatchObject({ accommodationCents: 20000, totalCents: 22800, pricingSource: "rates", extras: [{ name: "Covered parking", quantity: 2, totalCents: 2800 }], depositCents: 6840, cancellationPolicy });
    const before = repositories.automation.offers.size;
    const noted = await owner.intake("Please check if our dog can stay.");
    expect(noted.json().data).toMatchObject({ automated: false, deliveriesScheduled: 0, attentionReason: "manual_review" });
    expect(repositories.automation.offers.size).toBe(before);
    const id = noted.json().data.inquiryId;
    const detail = await app.inject({ method: "GET", url: `/v1/inquiries/${id}`, headers: owner.headers });
    expect(detail.json().data.inquiry).toMatchObject({ note: "Please check if our dog can stay.", offers: [], workflowState: "needs_attention" });
    const editor = await app.inject({ method: "GET", url: `/v1/inquiries/${id}/offer-editor`, headers: owner.headers });
    expect(editor.json().data.suggestions[0]).toMatchObject({ checkIn: "2027-01-10", checkOut: "2027-01-12", occupancy: { adults: 2, childAges: [] }, mealPlan: "BB", totalCents: 22800 });
  });

  it("adds two consecutive weekly prices even when their rate plan labels differ", async () => {
    vi.setSystemTime(new Date("2027-01-02T12:00:00Z"));
    const { roomId, headers, intake, save } = await setup();
    const rateUrl = `/v1/rooms/${roomId}/rates`;
    const rates = await app.inject({ url: rateUrl, headers });
    const firstRate = rates.json().data.ratePeriods.find(({ mealPlan }: { mealPlan: string }) => mealPlan === "BB");
    const weeklyPricing = {
      period: { type: "weekly" }, guestsIncluded: 2, freeChildrenUnder: 0,
      extraAdults: [], extraChildren: [], discounts: [],
    };
    const first = await app.inject({
      method: "PATCH", url: `${rateUrl}/${firstRate.id}`, headers, payload: {
        start: "2027-01-10", endInclusive: "2027-01-16", minNights: 7,
        packagePricing: { ...weeklyPricing, roomPriceCents: 70_001 },
      },
    });
    expect(first.statusCode, first.body).toBe(200);
    const second = await app.inject({
      method: "POST", url: rateUrl, headers, payload: {
        planCode: "flexible", planName: "Flexible rate, second week", mealPlan: "BB",
        start: "2027-01-17", endInclusive: "2027-01-23", minNights: 7, nightlyBaseCents: 15_000,
        packagePricing: { ...weeklyPricing, roomPriceCents: 105_003 },
      },
    });
    expect(second.statusCode, second.body).toBe(201);
    expect((await save({ ...settings, extras: [] })).statusCode).toBe(200);

    const request = await intake("", "2027-01-24");
    const result = request.json().data;
    expect(result).toMatchObject({ automated: true, attentionReason: null });
    const offer = [...repositories.automation.offers.values()].find(({ inquiryId }) => inquiryId === result.inquiryId)!;
    expect(offer.snapshot.options).toMatchObject([{
      checkIn: "2027-01-10", checkOut: "2027-01-24", totalCents: 175_004,
      planName: "Flexible rate", currency: "EUR",
    }]);
    const [option] = offer.snapshot.options as { nights: { totalCents: number }[] }[];
    expect(option!.nights).toHaveLength(14);
    expect(option!.nights.slice(0, 7).reduce((sum, night) => sum + night.totalCents, 0)).toBe(70_001);
    expect(option!.nights.slice(7).reduce((sum, night) => sum + night.totalCents, 0)).toBe(105_003);
  });

  it("automatically offers one room based on booking preference, valid rates and availability", async () => {
    const { roomId, hotelId, headers, intake } = await setup();
    const createRoom = async (name: string, bookingPreference: number) => {
      const response = await app.inject({ method: "POST", url: "/v1/rooms", headers, payload: {
        name, bookingPreference, maxAdults: 3, maxGuests: 3,
      } });
      expect(response.statusCode, response.body).toBe(201);
      expect(response.json().data.room.bookingPreference).toBe(bookingPreference);
      return response.json().data.room.id as string;
    };
    const preferred = await createRoom("Preferred room", 10);
    await createRoom("Room without rates", 20);
    for (const planCode of ["standard", "refundable"]) {
      const rate = await app.inject({ method: "POST", url: `/v1/rooms/${preferred}/rates`, headers, payload: {
        planCode, planName: planCode, mealPlan: "BB", start: "2027-01-01", endInclusive: "2027-12-31", nightlyBaseCents: 15_000,
      } });
      expect(rate.statusCode, rate.body).toBe(201);
    }
    const offeredRooms = async () => {
      const response = (await intake()).json().data;
      expect(response.automated).toBe(true);
      const offer = [...repositories.automation.offers.values()].find(({ inquiryId }) => inquiryId === response.inquiryId)!;
      return (offer.snapshot.options as { roomId: string }[]).map((option) => option.roomId);
    };
    expect(await offeredRooms()).toEqual([preferred]);

    const tie = await app.inject({ method: "PATCH", url: `/v1/rooms/${roomId}`, headers, payload: { bookingPreference: 10 } });
    expect(tie.json().data.room.bookingPreference).toBe(10);
    const tiedRooms = await offeredRooms();
    expect(tiedRooms).toHaveLength(1);
    expect([roomId, preferred]).toContain(tiedRooms[0]);

    await repositories.roomAvailability.update(hotelId, {
      roomId: preferred, start: "2027-01-10", endExclusive: "2027-01-12", availableCount: 0,
    });
    const lowered = await app.inject({ method: "PATCH", url: `/v1/rooms/${roomId}`, headers, payload: { bookingPreference: 0 } });
    expect(lowered.statusCode, lowered.body).toBe(200);
    expect(await offeredRooms()).toEqual([roomId]);

    await repositories.roomAvailability.update(hotelId, {
      roomId, start: "2027-01-10", endExclusive: "2027-01-12", availableCount: 0,
    });
    expect(await offeredRooms()).toEqual([preferred, preferred]);
  });

  it("holds notes in the authenticated website test form and allows whitespace-only notes to automate", async () => {
    const owner = await setup();
    const payload = { guest: { name: "Test", email: "guest@example.com" }, checkIn: "2027-01-10", checkOut: "2027-01-12", occupancy: { adults: 2 }, mealPlan: "BB", note: "Late arrival" };
    const held = await app.inject({ method: "POST", url: "/v1/inquiries/form", headers: { ...owner.headers, "idempotency-key": randomUUID() }, payload });
    expect(held.json().data).toMatchObject({ automated: false, deliveriesScheduled: 0, attentionReason: "manual_review" });
    expect((await owner.intake("   ")).json().data).toMatchObject({ automated: true, deliveriesScheduled: 2 });
  });

  it("prefers exact capacity, tries larger rooms within the limits, and stops when neither fits", async () => {
    // It is January 3 in Italy, seven calendar days before the requested arrival.
    vi.setSystemTime(new Date("2027-01-02T23:30:00Z"));
    const { roomId, hotelId, headers, intake, save } = await setup();
    const roomUpdate = await app.inject({ method: "PATCH", url: `/v1/rooms/${roomId}`, headers,
      payload: { maxAdults: 3, maxChildren: 1, maxGuests: 4, bookingPreference: 20 } });
    expect(roomUpdate.statusCode, roomUpdate.body).toBe(200);
    const room = await app.inject({ method: "POST", url: "/v1/rooms", headers,
      payload: { name: "Exact capacity", maxAdults: 2, maxChildren: 1, maxGuests: 3 } });
    expect(room.statusCode, room.body).toBe(201);
    const exactRoomId = room.json().data.room.id;
    const rate = await app.inject({ method: "POST", url: `/v1/rooms/${exactRoomId}/rates`, headers, payload: {
      planCode: "standard", planName: "Standard", mealPlan: "BB", start: "2027-01-01", endInclusive: "2027-12-31", nightlyBaseCents: 20_000,
    } });
    expect(rate.statusCode, rate.body).toBe(201);
    const occupancy = { adults: 2, childAges: [5] };
    const automatic = await intake("", "2027-01-12", { occupancy });
    const automaticOffer = [...repositories.automation.offers.values()].find(
      ({ inquiryId }) => inquiryId === automatic.json().data.inquiryId,
    );
    expect(automaticOffer?.snapshot.options).toMatchObject([{ roomId: exactRoomId }]);

    const roomCapacity = { enabled: true, maxEmptyPlaces: 1, minDaysBeforeCheckIn: 7 };
    const saveRules = (rule: typeof roomCapacity & { allowLowerPriorityRooms?: boolean } = roomCapacity) =>
      app.inject({ method: "PUT", url: "/v1/offer-settings/rules", headers, payload: { roomCapacity: rule } });
    expect((await saveRules({ ...roomCapacity, maxEmptyPlaces: -1 })).statusCode).toBe(400);
    const saved = await saveRules();
    expect(saved.statusCode, saved.body).toBe(200);
    expect((await app.inject({ url: "/v1/offer-settings", headers })).json().data.settings)
      .toMatchObject({ ...settings, automaticRules: { roomCapacity } });
    expect((await save()).json().data.settings.automaticRules).toEqual({
      roomCapacity: { ...roomCapacity, allowLowerPriorityRooms: true, shortArrivalRules: [] },
    });

    const submit = async (overrides: Record<string, unknown>) => {
      const response = await intake("", "2027-01-12", overrides);
      expect(response.statusCode, response.body).toBe(202);
      const data = response.json().data;
      const inquiry = repositories.automation.inquiries.get(data.inquiryId)!;
      const offer = repositories.automation.offers.get(inquiry.currentOfferId!);
      return { data, inquiry, options: offer?.snapshot.options };
    };
    expect((await submit({ occupancy })).options).toMatchObject([{ roomId: exactRoomId }]);
    expect((await submit({ occupancy, checkIn: "2027-01-09" })).options).toMatchObject([{ roomId: exactRoomId }]);
    const fallback = { occupancy, mealPlan: "HB" };
    expect((await submit(fallback)).options).toMatchObject([{ roomId }]);
    expect((await submit({ ...fallback, checkIn: "2027-01-09" })).data)
      .toMatchObject({ automated: false, deliveriesScheduled: 0 });
    const tooEarly = await submit({ ...fallback, checkIn: "2027-01-09", details: {
      alternativeDates: [{ checkIn: "2027-01-10", checkOut: "2027-01-12" }],
    } });
    expect(tooEarly.options).toMatchObject([{ roomId, checkIn: "2027-01-10" }]);
    const smallerParty = { occupancy: { adults: 1, childAges: [] } };
    expect((await submit(smallerParty)).data).toMatchObject({ automated: false });
    const additionalRoom = { ...fallback };
    expect((await submit({ occupancy, details: { additionalRooms: [additionalRoom] } })).data)
      .toMatchObject({ automated: true, roomProposalCount: 2 });
    expect((await submit({ occupancy, checkIn: "2027-01-09", details: { additionalRooms: [additionalRoom] } })).data)
      .toMatchObject({ automated: false, deliveriesScheduled: 0 });
    expect((await saveRules({ ...roomCapacity, maxEmptyPlaces: 0 })).statusCode).toBe(200);
    expect((await submit(fallback)).data).toMatchObject({ automated: false, deliveriesScheduled: 0 });
    const noFallback = { ...roomCapacity, allowLowerPriorityRooms: false };
    expect((await saveRules(noFallback)).json().data.rules).toEqual({ roomCapacity: { ...noFallback, shortArrivalRules: [] } });
    expect((await submit(fallback)).options).toMatchObject([{ roomId }]);
    expect((await submit({ ...fallback, checkIn: "2027-01-09" })).data)
      .toMatchObject({ automated: false, deliveriesScheduled: 0 });
    expect((await submit({ occupancy })).options).toMatchObject([{ roomId: exactRoomId }]);
    const oversized = await submit(smallerParty);
    expect(oversized.data).toMatchObject({ automated: false, deliveriesScheduled: 0 });
    expect(oversized.inquiry.source.automationIssues).toEqual([{ type: "room_capacity_rule" }]);
    const manualPreview = await app.inject({ method: "POST", url: `/v1/inquiries/${oversized.inquiry.id}/offers/preview`, headers,
      payload: { roomId: exactRoomId, planCode: "standard" } });
    expect(manualPreview.statusCode, manualPreview.body).toBe(200);
    expect((await saveRules({ ...roomCapacity, allowLowerPriorityRooms: true, maxEmptyPlaces: 2 })).statusCode).toBe(200);
    expect((await submit({ mealPlan: "HB" })).options).toMatchObject([{ roomId }]);
    expect((await submit(smallerParty)).options).toMatchObject([{ roomId: exactRoomId }]);
    expect((await saveRules({ ...roomCapacity, enabled: false })).statusCode).toBe(200);
    expect((await submit({ occupancy })).options).toMatchObject([{ roomId: exactRoomId }]);
    expect((await submit(fallback)).options).toMatchObject([{ roomId }]);

    expect((await saveRules({ ...roomCapacity, maxEmptyPlaces: 2 })).statusCode).toBe(200);
    await repositories.roomAvailability.update(hotelId, {
      roomId: exactRoomId, start: "2027-01-10", endExclusive: "2027-01-12", availableCount: 0,
    });
    expect((await submit({ occupancy })).options).toMatchObject([{ roomId, checkIn: "2027-01-10" }]);
    expect((await submit(smallerParty)).data).toMatchObject({ automated: false, deliveriesScheduled: 0 });
  });

  it("enforces whole weeks for previews, automatic offers, manual offers and pending acceptances", async () => {
    const owner = await setup();
    const legacy = (await owner.intake()).json().data;
    const weeklySettings = { ...settings, weeklyStaysOnly: true };
    expect((await owner.save(weeklySettings)).json().data.settings.weeklyStaysOnly).toBe(true);
    expect((await owner.save()).json().data.settings.weeklyStaysOnly).toBe(true);
    const token = new URL(legacy.proposalUrl).pathname.split("/").at(-1);
    const acceptance = await app.inject({ method: "POST", url: `/v1/public/offers/${token}/accept`, payload: { option: 0 } });
    expect(acceptance.json().error.code).toBe("WEEKLY_STAY_REQUIRED");
    const manual = await app.inject({
      method: "POST", url: `/v1/inquiries/${legacy.inquiryId}/offers`, headers: { ...owner.headers, "idempotency-key": randomUUID() },
      payload: { baseOfferId: null, offers: [{ roomId: owner.roomId, pricingMode: "manual", totalCents: 20_000 }] },
    });
    expect(manual.json().error.code).toBe("WEEKLY_STAY_REQUIRED");
    for (const [checkOut, allowed] of [
      ["2027-01-16", false], ["2027-01-17", true], ["2027-01-18", false],
      ["2027-01-24", true], ["2027-01-25", false], ["2027-01-31", true],
    ] as const) {
      const request = await owner.intake("", checkOut);
      expect(request.json().data).toMatchObject({ automated: true, attentionReason: null });
      const offer = [...repositories.automation.offers.values()].find(({ inquiryId }) => inquiryId === request.json().data.inquiryId)!;
      if (allowed) {
        expect(offer.snapshot.options).toMatchObject([{ checkIn: "2027-01-10", checkOut }]);
      } else {
        const checkOutOptions: Record<string, string[]> = {
          "2027-01-16": ["2027-01-17"],
          "2027-01-18": ["2027-01-17", "2027-01-24"],
          "2027-01-25": ["2027-01-24", "2027-01-31"],
        };
        expect(offer.snapshot).toMatchObject({ kind: "alternative_stays", alternativeForDateRules: true,
          options: checkOutOptions[checkOut]!.map((departure) => ({ checkIn: "2027-01-10", checkOut: departure })),
        });
      }
      const preview = await app.inject({
        method: "POST", url: `/v1/rooms/${owner.roomId}/rates/preview`, headers: owner.headers,
        payload: { planCode: "flexible", mealPlan: "BB", checkIn: "2027-01-10", checkOut, occupancy: { adults: 2 } },
      });
      expect(preview.json().data.preview.ok).toBe(allowed);
      if (!allowed) expect(preview.json().data.preview.issues).toEqual([{ type: "weekly_stay_required" }]);
    }
  });

  it("offers the primary dates and all available guest alternatives through one link", async () => {
    const owner = await setup();
    const primary = { checkIn: "2027-01-10", checkOut: "2027-01-12" };
    const available = { checkIn: "2027-01-20", checkOut: "2027-01-23" };
    const blocked = { checkIn: "2027-01-25", checkOut: "2027-01-27" };
    await repositories.roomAvailability.update(owner.hotelId, {
      roomId: owner.roomId, start: blocked.checkIn, endExclusive: blocked.checkOut, availableCount: 0,
    });
    const payload = {
      ...primary, guest: { name: "Anna", email: "anna@example.com", phone: "+393331234567", language: "en-GB" },
      occupancy: { adults: 2 }, mealPlan: "BB",
      details: { alternativeDates: [available, blocked, primary] },
    };
    const created = await app.inject({
      method: "POST", url: "/v1/inquiries/form",
      headers: { ...owner.headers, "idempotency-key": randomUUID() }, payload,
    });
    expect(created.statusCode, created.body).toBe(202);
    const result = created.json().data;
    expect(result).toMatchObject({ automated: true, deliveriesScheduled: 2, attentionReason: null });
    const offers = [...repositories.automation.offers.values()];
    expect(offers).toHaveLength(1);
    const [offer] = offers;
    expect(offer!.snapshot).toMatchObject({ requestedStayOptions: true, options: [
      { ...primary, totalCents: 22_800 }, { ...available, totalCents: 34_200 },
    ] });
    const message = renderOfferDelivery({ snapshot: offer!.snapshot, proposalUrl: result.proposalUrl, channel: "email",
      hotel: { name: "Composer Hotel" }, settings: null });
    expect(message.text.match(/Bed & Breakfast/g)).toHaveLength(2);
    expect(message.text).not.toContain("no rooms are available for your requested dates");

    const path = new URL(result.proposalUrl).pathname;
    const page = await app.inject(path);
    expect([...page.body.matchAll(/name="option" value="(\d+)"/g)].map((match) => match[1])).toEqual(["0", "1"]);
    await repositories.roomAvailability.update(owner.hotelId, {
      roomId: owner.roomId, start: primary.checkIn, endExclusive: primary.checkOut, availableCount: 0,
    });
    const updatedPage = await app.inject(path);
    expect(updatedPage.body).not.toContain('name="option" value="0"');
    expect(updatedPage.body).toContain('name="option" value="1"');
    const accept = (option: number) => app.inject({
      method: "POST", url: `/v1/public/offers/${path.split("/").at(-1)}/accept`, payload: { option, offerId: offer!.id },
    });
    expect((await accept(0)).statusCode).toBe(409);
    expect((await accept(1)).statusCode).toBe(200);
    expect(repositories.automation.inquiries.get(result.inquiryId)).toMatchObject(available);
  });

  it("offers available alternatives when the primary dates are blocked and preloads them for staff review", async () => {
    const owner = await setup();
    const primary = { checkIn: "2027-01-10", checkOut: "2027-01-12" };
    const alternatives = [
      { checkIn: "2027-01-15", checkOut: "2027-01-17" },
      { checkIn: "2027-01-20", checkOut: "2027-01-23" },
      { checkIn: "2027-01-28", checkOut: "2027-01-31" },
    ];
    await repositories.roomAvailability.update(owner.hotelId, {
      roomId: owner.roomId, start: primary.checkIn, endExclusive: primary.checkOut, availableCount: 0,
    });
    const payload = {
      ...primary, guest: { name: "Anna", email: "anna@example.com", phone: "+393331234567", language: "en" },
      occupancy: { adults: 2 }, mealPlan: "BB", details: { alternativeDates: alternatives },
    };
    const create = (sendOffer: boolean) => app.inject({
      method: "POST", url: "/v1/inquiries",
      headers: { ...owner.headers, "idempotency-key": randomUUID() }, payload: { ...payload, sendOffer },
    });
    const sent = await create(true);
    expect(sent.statusCode, sent.body).toBe(201);
    expect(sent.json().data).toMatchObject({ automated: true, deliveriesScheduled: 2 });
    expect([...repositories.automation.offers.values()][0]?.snapshot.options).toMatchObject(alternatives);
    const saved = (await create(false)).json().data;
    expect(saved).toMatchObject({ automated: false, attentionReason: "manual_review" });
    const editor = await app.inject({ url: `/v1/inquiries/${saved.inquiryId}/offer-editor`, headers: owner.headers });
    expect(editor.json().data.suggestions).toMatchObject(alternatives);
  });

  it("sends one localized alternative proposal and accepts only one of its stays", async () => {
    const owner = await setup();
    await repositories.roomAvailability.update(owner.hotelId, {
      roomId: owner.roomId, start: "2027-01-08", endExclusive: "2027-01-13", availableCount: 0,
    });
    const result = (await owner.intake()).json().data;
    const offer = [...repositories.automation.offers.values()][0]!;
    expect(result).toMatchObject({ automated: true, deliveriesScheduled: 2 });
    expect(offer.snapshot).toMatchObject({ kind: "alternative_stays", options: [
      { checkIn: "2027-01-06", checkOut: "2027-01-08", totalCents: 22_800, mealPlan: "BB" },
      { checkIn: "2027-01-13", checkOut: "2027-01-15", totalCents: 22_800, mealPlan: "BB" },
    ] });
    expect(repositories.automation.offers.size).toBe(1);
    const message = renderOfferDelivery({ snapshot: offer.snapshot, proposalUrl: result.proposalUrl, channel: "email",
      hotel: { name: "Composer Hotel", phone: "+393331234567", website: origin }, settings: null });
    expect(message).toMatchObject({ subject: "Alternative stay dates — Composer Hotel" });
    expect(message.text).toContain("no rooms are available for your requested dates");
    expect(message.text).not.toContain("Bed & Breakfast");
    expect(message.text.indexOf(result.proposalUrl)).toBeLessThan(message.text.indexOf("+393331234567"));
    expect(message.text.replaceAll("\u200b", "")).toContain("+393331234567");
    const path = new URL(result.proposalUrl).pathname;
    const page = await app.inject(path);
    expect(page.body).toContain("The dates you requested");
    expect(page.body.match(/class="alternative-stay alternative-proposed"/g)).toHaveLength(2);
    expect(page.body.match(/id="alternative-reason-title"/g)).toHaveLength(1);
    expect(page.body).toContain('name="option" value="0"');
    expect(page.body).toContain('name="option" value="1"');
    const acceptPath = `/v1/public/offers/${path.split("/").at(-1)}/accept`;
    const results = await Promise.all([0, 1].map((option) => app.inject({
      method: "POST", url: acceptPath, payload: { option, offerId: offer.id },
    })));
    expect(results.map(({ statusCode }) => statusCode).sort()).toEqual([200, 410]);
    const choice = results.findIndex(({ statusCode }) => statusCode === 200);
    const staff = (await app.inject({ url: `/v1/inquiries/${result.inquiryId}`, headers: owner.headers })).json().data.inquiry;
    expect(staff).toMatchObject({ checkIn: choice === 0 ? "2027-01-06" : "2027-01-13",
      originalStay: { checkIn: "2027-01-10", checkOut: "2027-01-12" }, proposals: [{ kind: "alternative_stays" }] });
  });

  it("moves both dates to allowed weekdays and sends one localized alternative", async () => {
    const owner = await setup();
    const saved = await app.inject({ method: "PATCH", url: "/v1/hotel", headers: owner.headers,
      payload: { allowedCheckInDays: [1, 3] } });
    expect(saved.statusCode, saved.body).toBe(200);
    const result = (await owner.intake()).json().data;
    expect(result).toMatchObject({ automated: true, attentionReason: null });
    const offer = [...repositories.automation.offers.values()][0]!;
    expect(offer.snapshot).toMatchObject({
      kind: "alternative_stays", alternativeForDateRules: true,
      alternativeReason: { kind: "weekdays", weekdays: [1, 3] },
      options: [{ checkIn: "2027-01-11", checkOut: "2027-01-13" }],
    });
    const message = renderOfferDelivery({ snapshot: offer.snapshot, proposalUrl: result.proposalUrl, channel: "email",
      hotel: { name: "Composer Hotel" }, settings: null });
    expect(message.text).toContain("We’ve prepared alternative dates for your stay.");
    expect(message.text).toContain(result.proposalUrl);
    const path = new URL(result.proposalUrl).pathname;
    const page = await app.inject(path);
    expect(page.body).toContain("check-in and check-out are available on Monday and Wednesday");
    expect(page.body).toContain("Accept alternative proposal");
    expect(page.body).toMatch(/<s>Sun,? 10 Jan 2027<\/s>/);
    expect([...page.body.matchAll(/name="option" value="(\d+)"/g)]).toHaveLength(1);
    const saveMessages = (alternativeStayMessages: object) => app.inject({
      method: "PUT", url: "/v1/offer-settings", headers: owner.headers, payload: { alternativeStayMessages },
    });
    expect((await saveMessages({ en: { weekdays: "Arrivals on <selected days> only.", availability: "A different reason." } })).statusCode).toBe(200);
    expect((await saveMessages({ it: { weekdays: "Testo italiano." } })).statusCode).toBe(200);
    const custom = await app.inject(path);
    expect(custom.body).toContain("Arrivals on &lt;selected days&gt; only.");
    expect(custom.body).not.toContain("A different reason.");
    expect((await app.inject(`${path}?lang=it`)).body).toContain("Testo italiano.");
    expect((await saveMessages({ en: { weekdays: "  " } })).statusCode).toBe(200);
    expect((await app.inject(path)).body).toContain("available on Monday and Wednesday");
  });

  it("keeps arrival fixed and offers both a shorter and a longer stay around a rate minimum", async () => {
    const owner = await setup();
    for (const [start, endInclusive, minNights] of [
      ["2027-01-01", "2027-01-11", 1],
      ["2027-01-12", "2027-01-31", 5],
    ] as const) {
      const rate = await app.inject({ method: "POST", url: `/v1/rooms/${owner.roomId}/rates`, headers: owner.headers,
        payload: { planCode: "standard", planName: "Standard", mealPlan: "FB", start, endInclusive, minNights, nightlyBaseCents: 12_000 },
      });
      expect(rate.statusCode, rate.body).toBe(201);
    }
    const result = (await owner.intake("", "2027-01-13", { mealPlan: "FB" })).json().data;
    expect(result).toMatchObject({ automated: true });
    const offer = [...repositories.automation.offers.values()][0]!;
    expect(offer.snapshot).toMatchObject({ kind: "alternative_stays", options: [
      { checkIn: "2027-01-10", checkOut: "2027-01-12", mealPlan: "FB" },
      { checkIn: "2027-01-10", checkOut: "2027-01-15", mealPlan: "FB" },
    ] });
  });

  it("offers alternate dates for a group only where both rooms are available", async () => {
    const owner = await setup();
    const room = await app.inject({ method: "POST", url: "/v1/rooms", headers: owner.headers,
      payload: { name: "Second category", maxAdults: 2, maxChildren: 0, maxGuests: 2 },
    });
    expect(room.statusCode, room.body).toBe(201);
    const secondRoomId = room.json().data.room.id;
    const rate = await app.inject({ method: "POST", url: `/v1/rooms/${secondRoomId}/rates`, headers: owner.headers,
      payload: { planCode: "standard", planName: "Standard", mealPlan: "BB", start: "2027-01-01",
        endInclusive: "2027-12-31", nightlyBaseCents: 12_000 },
    });
    expect(rate.statusCode, rate.body).toBe(201);
    await repositories.roomAvailability.update(owner.hotelId, {
      roomId: secondRoomId, start: "2027-01-08", endExclusive: "2027-01-14", availableCount: 0,
    });
    const result = (await owner.intake("", "2027-01-12", {
      details: { additionalRooms: [{ occupancy: { adults: 2 }, mealPlan: "BB" }] },
    })).json().data;
    expect(result).toMatchObject({ automated: true, roomProposalCount: 2 });
    const offers = [...repositories.automation.offers.values()];
    expect(offers).toHaveLength(2);
    for (const offer of offers) {
      expect(offer.snapshot).toMatchObject({ kind: "alternative_stays", options: [
        { checkIn: "2027-01-06", checkOut: "2027-01-08" },
        { checkIn: "2027-01-14", checkOut: "2027-01-16" },
      ] });
    }
  });

  it("flags a failed alternative search for staff review without creating an empty proposal", async () => {
    const owner = await setup();
    await repositories.roomAvailability.update(owner.hotelId, {
      roomId: owner.roomId, start: "2027-01-01", endExclusive: "2028-01-01", availableCount: 0,
    });
    for (const [allowedCheckInDays, issue] of [
      [[0, 1, 2, 3, 4, 5, 6], "rooms_unavailable"],
      [[1], "stay_weekdays"],
    ] as const) {
      const saved = await app.inject({ method: "PATCH", url: "/v1/hotel", headers: owner.headers, payload: { allowedCheckInDays } });
      expect(saved.statusCode, saved.body).toBe(200);
      const result = (await owner.intake()).json().data;
      expect(result).toMatchObject({ automated: false });
      expect(result.proposalUrl).toBeUndefined();
      const staff = await app.inject({ url: `/v1/inquiries/${result.inquiryId}`, headers: owner.headers });
      expect(staff.json().data.inquiry).toMatchObject({ workflowState: "needs_attention",
        automaticOfferIssues: [{ type: "alternative_proposition_failed" }, { type: issue }],
      });
    }
    expect(repositories.automation.offers.size).toBe(0);
  });

  it("returns the guest link and a read-only preview of the current proposal", async () => {
    const owner = await setup();
    const { inquiryId, proposalUrl } = (await owner.intake()).json().data;
    const detailPath = `/v1/inquiries/${inquiryId}`;
    const initialOffer = [...repositories.automation.offers.values()].find((offer) => offer.inquiryId === inquiryId)!;
    initialOffer.proposalUrlCiphertext = null; // Legacy links are stored in the offer deliveries.

    const detail = await app.inject({ method: "GET", url: detailPath, headers: owner.headers });
    expect(detail.statusCode, detail.body).toBe(200);
    const links = { guestUrl: proposalUrl, previewUrl: `${proposalUrl}/preview` };
    expect(detail.json().data.inquiry.proposalLinks).toEqual(links);
    const previewPath = new URL(links.previewUrl).pathname;
    const guestPath = new URL(links.guestUrl).pathname;
    const preview = await app.inject({ method: "GET", url: previewPath });
    expect(preview.statusCode).toBe(200);
    expect(preview.headers["cache-control"]).toBe("private, no-store");
    expect(preview.body).toContain("Hello Anna,");
    expect(preview.body).toContain("Offer preview · Read-only");
    expect(preview.body).toContain('name="option" value="0" checked disabled');
    expect(preview.body).toContain('<button type="button" disabled>Accept proposal</button>');
    expect(preview.body).toContain("form-action 'none'");
    expect(preview.body).not.toContain("<form");
    const italianHref = preview.body.match(/href="([^"]+)" lang="it"/)?.[1];
    expect(italianHref).toBe("?lang=it");
    const italian = await app.inject({ method: "GET", url: `${previewPath}${italianHref}` });
    expect(italian.body).toContain('<button type="button" disabled>Accetta la proposta</button>');
    const previewSubmission = await app.inject({ method: "POST", url: `${previewPath}/accept`, payload: { option: 0, offerId: initialOffer.id } });
    expect(previewSubmission.statusCode).toBe(404);
    expect(repositories.automation.offers.get(initialOffer.id)?.acceptedAt).toBeNull();

    const saved = await app.inject({ method: "POST", url: `${detailPath}/offers`, headers: { ...owner.headers, "idempotency-key": randomUUID() }, payload: {
      baseOfferId: initialOffer.id, sendNotifications: false,
      offers: [{ roomId: owner.roomId, planCode: "flexible", planName: "Updated stay", pricingMode: "automatic" }],
    } });
    expect(saved.statusCode, saved.body).toBe(201);
    const updated = saved.json().data.inquiry;
    expect(updated.proposalLinks).toEqual(links);
    expect((await app.inject({ method: "GET", url: previewPath })).body).toContain("Updated stay");
    const guest = await app.inject({ method: "GET", url: guestPath });
    expect(guest.body).toContain(`<form method="post" action="${guestPath}/accept"`);
    const accepted = await app.inject({ method: "POST", url: `${guestPath}/accept`, payload: { option: 0, offerId: updated.currentOfferId } });
    expect(accepted.statusCode).toBe(303);
    expect((await app.inject({ method: "GET", url: previewPath })).body).toContain('id="confirmation-title"');
  });

  it.each([
    ["it", "Gentile Anna,", "it"],
    ["en-US", "Hello Anna,", "en"],
  ])("saves the selected %s language for manual offers, messages and the proposal page", async (language, greeting, pageLanguage) => {
    const owner = await setup();
    const { inquiryId } = (await owner.intake("Please review my request")).json().data;
    const payload = { baseOfferId: null as string | null, language: ` ${language} `, offers: [{ roomId: owner.roomId, planCode: "flexible", pricingMode: "automatic" }] };
    const send = (key: string, body = payload) => app.inject({ method: "POST", url: `/v1/inquiries/${inquiryId}/offers`, headers: { ...owner.headers, "idempotency-key": key }, payload: body });
    const sent = await send("selected-language");
    expect(sent.statusCode, sent.body).toBe(201);
    expect(sent.json().data.inquiry.locale).toBe(language);
    const offer = repositories.automation.offers.get(sent.json().data.inquiry.currentOfferId)!;
    expect(offer.snapshot.guestSnapshot).toMatchObject({ language });
    for (const channel of ["email", "whatsapp"] as const) {
      const delivery = [...repositories.automation.deliveries.values()].find((item) => item.offerVersionId === offer.id && item.channel === channel)!;
      const proposalUrl = unsealPrivateValue(String(delivery.payload.proposalUrlCiphertext), env.AUTH_SECRET);
      const message = renderOfferDelivery({ snapshot: offer.snapshot, hotel: repositories.hotels.hotels.get(owner.hotelId)!, proposalUrl, channel, settings: null });
      expect(message.text).toContain(greeting);
      const page = await app.inject({ method: "GET", url: `/proposal/${proposalUrl.split("/").at(-1)}` });
      expect(page.statusCode, page.body).toBe(200);
      expect(page.body).toContain(`<html lang="${pageLanguage}">`);
    }
    const replay = await send("selected-language", { ...payload, language: "de" });
    expect(replay.statusCode, replay.body).toBe(200);
    expect(replay.json().data.inquiry.locale).toBe(language);
    const stale = await send("stale-language", { ...payload, baseOfferId: randomUUID(), language: "fr" });
    expect(stale.statusCode, stale.body).toBe(409);
    const refreshed = await app.inject({ method: "GET", url: `/v1/inquiries/${inquiryId}`, headers: owner.headers });
    expect(refreshed.json().data.inquiry.locale).toBe(language);
  });

  it("changes language when editing offers, keeps earlier snapshots and preserves it when omitted", async () => {
    const owner = await setup();
    const { inquiryId } = (await owner.intake("Please review my request")).json().data;
    const offers = [{ roomId: owner.roomId, planCode: "flexible", pricingMode: "automatic" }];
    const send = (payload: object) => app.inject({ method: "POST", url: `/v1/inquiries/${inquiryId}/offers`, headers: { ...owner.headers, "idempotency-key": randomUUID() }, payload });
    const first = await send({ baseOfferId: null, offers });
    expect(first.statusCode, first.body).toBe(201);
    expect(first.json().data.inquiry.locale).toBe("en-GB");
    const firstOfferId = first.json().data.inquiry.currentOfferId;
    const edited = await send({ baseOfferId: firstOfferId, language: "fr-FR", offers });
    expect(edited.statusCode, edited.body).toBe(201);
    expect(edited.json().data.inquiry.locale).toBe("fr-FR");
    const snapshot = repositories.automation.offers.get(edited.json().data.inquiry.currentOfferId)!.snapshot;
    expect(snapshot.guestSnapshot).toMatchObject({ language: "fr-FR" });
    expect(repositories.automation.offers.get(firstOfferId)!.snapshot.guestSnapshot).toMatchObject({ language: "en-GB" });
    const french = { emailSubjectTemplate: "Offre pour {{guest_name}}", emailBodyTemplate: "Bonjour {{guest_name}} {{offer_url}}", whatsappBodyTemplate: "Bonjour {{guest_name}} {{offer_url}}" };
    for (const channel of ["email", "whatsapp"] as const) {
      const message = renderOfferDelivery({ snapshot, hotel: repositories.hotels.hotels.get(owner.hotelId)!, proposalUrl: "https://offers.example/proposal/token", channel, settings: {
        ...french, templateLanguage: "it", translations: { fr: french }, hotelId: owner.hotelId, createdAt: new Date(), updatedAt: new Date(),
      } });
      expect(message.text).toContain("Bonjour Anna");
    }
    const resent = await send({ baseOfferId: edited.json().data.inquiry.currentOfferId, offers });
    expect(resent.statusCode, resent.body).toBe(201);
    expect(resent.json().data.inquiry.locale).toBe("fr-FR");
    expect(repositories.automation.offers.get(resent.json().data.inquiry.currentOfferId)!.snapshot.guestSnapshot).toMatchObject({ language: "fr-FR" });
    for (const language of ["", " ", "x", "a".repeat(17), 42, null]) {
      const invalid = await send({ baseOfferId: resent.json().data.inquiry.currentOfferId, language, offers });
      expect(invalid.statusCode, invalid.body).toBe(400);
    }
    expect(repositories.automation.inquiries.get(inquiryId)!.locale).toBe("fr-FR");
    expect(repositories.automation.offers.size).toBe(3);
  });

  it("sends date options in one email and edits only the selected offer", async () => {
    const owner = await setup();
    const { inquiryId } = (await owner.intake("My dates are flexible")).json().data;
    const send = (payload: object) => app.inject({ method: "POST", url: `/v1/inquiries/${inquiryId}/offers`,
      headers: { ...owner.headers, "idempotency-key": randomUUID() }, payload });
    const choice = { roomId: owner.roomId, planCode: "flexible", pricingMode: "automatic" };
    const dateOption = { ...choice, checkIn: "2027-01-13", checkOut: "2027-01-15" };
    const grouped = await send({ baseOfferId: null, groupOptions: true, offers: [choice, dateOption] });
    expect(grouped.statusCode, grouped.body).toBe(201);
    const first = grouped.json().data.inquiry;
    expect(first.proposals).toHaveLength(1);
    const original = first.proposals[0];
    expect(first.offers).toMatchObject([
      { proposalVersionId: original.id, checkIn: "2027-01-10" },
      { proposalVersionId: original.id, checkIn: "2027-01-13" },
    ]);

    const separate = await send({ baseOfferId: null, groupOptions: true, offers: [{ ...choice, planName: "Separate offer" }] });
    expect(separate.statusCode, separate.body).toBe(201);
    expect(separate.json().data.inquiry.proposals).toHaveLength(2);
    const other = separate.json().data.inquiry.proposals.find(({ id }: { id: string }) => id !== original.id);
    expect(other.links.guestUrl).not.toBe(original.links.guestUrl);
    const emailJobs = () => [...repositories.automation.deliveries.values()]
      .filter(({ kind, channel }) => kind === "offer" && channel === "email").map(({ offerVersionId }) => offerVersionId);
    expect(emailJobs()).toEqual([original.id, other.id]);

    const saved = await send({ baseOfferId: original.id, sendNotifications: false, offers: [
      choice, { ...dateOption, note: "Updated date option" }, { ...choice, checkIn: "2027-01-16", checkOut: "2027-01-18" },
    ] });
    expect(saved.statusCode, saved.body).toBe(201);
    const updated = saved.json().data.inquiry;
    const edited = updated.proposals.find(({ id }: { id: string }) => id !== other.id);
    expect(updated.proposals).toContainEqual(other);
    expect(edited.links).toEqual(original.links);
    expect(updated.offers).toMatchObject([
      { proposalVersionId: edited.id, expiresAt: first.offers[0].expiresAt },
      { proposalVersionId: edited.id, note: "Updated date option" },
      { proposalVersionId: edited.id, checkIn: "2027-01-16" },
      { proposalVersionId: other.id, planName: "Separate offer" },
    ]);
    expect(emailJobs()).toEqual([original.id, other.id]);

    const resent = await send({ baseOfferId: edited.id, offers: [choice, dateOption] });
    expect(resent.statusCode, resent.body).toBe(201);
    const resentOffer = resent.json().data.inquiry.proposals.find(({ id }: { id: string }) => id !== other.id);
    expect(resentOffer.links).toEqual(original.links);
    expect(emailJobs()).toEqual([original.id, other.id, resentOffer.id]);
    expect([...repositories.automation.deliveries.values()].find(({ offerVersionId, channel }) =>
      offerVersionId === other.id && channel === "email")?.state).toBe("scheduled");
  });

  it("keeps successfully sent messages with their own offer through a revision", async () => {
    const owner = await setup();
    const { inquiryId } = (await owner.intake("Please review my request")).json().data;
    const url = `/v1/inquiries/${inquiryId}`;
    const choice = { roomId: owner.roomId, planCode: "flexible", pricingMode: "automatic" };
    const send = (payload: object) => app.inject({ method: "POST", url: `${url}/offers`, headers: { ...owner.headers, "idempotency-key": randomUUID() }, payload });
    const first = await send({ baseOfferId: null, offers: [choice, { ...choice, planName: "Alternative" }] });
    const [original, otherOffer] = first.json().data.inquiry.offers.map(({ proposalVersionId }: { proposalVersionId: string }) => proposalVersionId);
    const originalEmail = [...repositories.automation.deliveries.values()].find((delivery) => delivery.offerVersionId === original && delivery.channel === "email")!;
    const sentAt = new Date();
    repositories.automation.deliveries.set(originalEmail.id, { ...originalEmail, state: "delivered", processedAt: sentAt });

    const saved = await send({ baseOfferId: original, language: "fr", sendNotifications: false, offers: [choice] });
    expect(saved.statusCode, saved.body).toBe(201);
    const currentOfferId = saved.json().data.inquiry.proposals.find(({ id }: { id: string }) => id !== otherOffer).id;
    const manual = await app.inject({ method: "POST", url: `${url}/manual-sent`, headers: { ...owner.headers, "idempotency-key": randomUUID() },
      payload: { offerId: currentOfferId, channel: "whatsapp", language: "fr" } });
    expect(manual.statusCode, manual.body).toBe(200);
    const proposals = manual.json().data.inquiry.proposals;
    expect(proposals.find(({ id }: { id: string }) => id === otherOffer).messageHistory).toEqual([]);
    expect(proposals.find(({ id }: { id: string }) => id === currentOfferId).messageHistory).toEqual([
      expect.objectContaining({ groupId: currentOfferId, recipient: "+393331234567", template: { kind: "stay_proposal", channel: "whatsapp", language: "fr" } }),
      expect.objectContaining({ groupId: original, sentAt: sentAt.toISOString(), recipient: "anna@example.com",
        template: { kind: "stay_proposal", channel: "email", language: "en" } }),
    ]);
  });

  it("previews extras, discounts and deposits and freezes all settings and prices when sent", async () => {
    const owner = await setup();
    const created = (await owner.intake("Please send two alternatives")).json().data;
    const choice = { roomId: owner.roomId, planCode: "flexible", pricingMode: "automatic", note: "As discussed", extraIds: [parking.id, shuttle.id], discountPercent: 10, depositPercent: 30 };
    const previewOffer = (payload: object) => app.inject({ method: "POST", url: `/v1/inquiries/${created.inquiryId}/offers/preview`, headers: owner.headers, payload });
    const preview = await previewOffer({ ...choice, cancellationPolicy: "" });
    expect(preview.statusCode, preview.body).toBe(200);
    expect(preview.json().data.offer).toMatchObject({ accommodationCents: 20000, extras: [{ quantity: 2, totalCents: 2800 }, { quantity: 1, totalCents: 2500 }], discountCents: 2530, totalCents: 22770, depositCents: 6831, cancellationPolicy: settings.cancellationPolicy });
    const sent = await app.inject({ method: "POST", url: `/v1/inquiries/${created.inquiryId}/offers`, headers: { ...owner.headers, "idempotency-key": "send-quoted" }, payload: { baseOfferId: null, offers: [{ ...choice, quotedTotalCents: 22770, totalCents: 1 }] } });
    expect(sent.statusCode, sent.body).toBe(201);
    const detail = sent.json().data.inquiry;
    expect(detail).toMatchObject({ id: created.inquiryId, reservationNumber: created.reservationNumber, offers: [{ totalCents: 22770, status: "available", checkIn: "2027-01-10", mealPlan: "BB", cancellationPolicy: settings.cancellationPolicy }] });
    const frozen = structuredClone(repositories.automation.offers.get(detail.currentOfferId)!.snapshot);
    const updatedPolicy = "Changed policy";
    expect((await owner.save({ ...settings, extras: [{ ...parking, unitPriceCents: 9900 }, shuttle], cancellationPolicy: updatedPolicy })).statusCode).toBe(200);
    for (const rate of repositories.inventory.rates.values()) rate.nightlyBaseCents = 90000;
    const updatedPreview = await previewOffer(choice);
    expect(updatedPreview.statusCode, updatedPreview.body).toBe(200);
    expect(updatedPreview.json().data.offer.cancellationPolicy).toBe(updatedPolicy);
    expect(repositories.automation.offers.get(detail.currentOfferId)!.snapshot).toEqual(frozen);
    const delivery = [...repositories.automation.deliveries.values()].find(({ offerVersionId }) => offerVersionId === detail.currentOfferId)!;
    const token = unsealPrivateValue(String(delivery.payload.proposalUrlCiphertext), env.AUTH_SECRET).split("/").at(-1)!;
    const page = await app.inject({ method: "GET", url: `/proposal/${token}` });
    for (const text of ["Covered parking", "Station transfer", "227.70", "68.31", settings.cancellationPolicy]) expect(page.body).toContain(text);
    expect(repositories.automation.inquiries.size).toBe(1);
  });

  it("applies room discounts across meal plans and preserves their notes on the frozen proposal", async () => {
    const owner = await setup();
    const roomUrl = `/v1/rooms/${owner.roomId}`;
    const update = (rateDiscounts: Array<{ reason?: string; percent: number; note?: string }>) =>
      app.inject({ method: "PATCH", url: roomUrl, headers: owner.headers, payload: { rateDiscounts } });
    const reason = "no_sea_view";
    const note = "For children ages 6 & up";
    expect((await update([{ percent: 5 }])).json().data.room.rateDiscounts).toEqual([{ percent: 5 }]);
    expect((await update([{ reason: "custom", percent: 10 }])).statusCode).toBe(400);
    expect((await update([{ reason, percent: 105 }])).statusCode).toBe(400);
    const discounts = [{ reason, percent: 20 }, { reason: "bunk_bed", percent: 5, note }];
    expect((await update(discounts)).json().data.room.rateDiscounts).toEqual(discounts);

    const preview = await app.inject({ method: "POST", url: `${roomUrl}/rates/preview`, headers: owner.headers,
      payload: { planCode: "flexible", mealPlan: "HB", checkIn: "2027-01-10", checkOut: "2027-01-12", occupancy: { adults: 2, childAges: [] } },
    });
    expect(preview.statusCode, preview.body).toBe(200);
    const previewPrice = preview.json().data.preview.price;
    expect(previewPrice).toMatchObject({ totalCents: 22800, roomDiscountLines: [
      { ...discounts[0], amountCents: 6000 }, { ...discounts[1], amountCents: 1200 },
    ], nights: [{ totalCents: 11400, roomDiscountCents: 3600 }, { totalCents: 11400, roomDiscountCents: 3600 }] });

    const created = (await owner.intake()).json().data;
    const offer = [...repositories.automation.offers.values()][0]!;
    expect(offer.snapshot.options).toMatchObject([{ accommodationCents: 20000, discountCents: 4800, totalCents: 18000 }]);
    expect((await update([])).json().data.room.rateDiscounts).toEqual([]);
    const path = new URL(created.proposalUrl).pathname;
    const english = await app.inject(`${path}?lang=en`);
    expect(english.body).toContain("No sea view special price (−20%)");
    expect(english.body).toContain("Special price for bunk bed (−5%)");
    const italian = await app.inject(`${path}?lang=it`);
    expect(italian.body).toContain("Prezzo speciale senza vista mare");
    expect(italian.body).toContain("Prezzo speciale per il letto a castello");
    expect(italian.body).toContain("For children ages 6 &amp; up");
    const mail = renderOfferDelivery({
      snapshot: offer.snapshot, hotel: repositories.hotels.hotels.get(owner.hotelId)!,
      proposalUrl: created.proposalUrl, channel: "email", settings: null,
    });
    expect(mail.text).toContain(created.proposalUrl);
    expect(mail.text).not.toContain("No sea view special price");
    expect(mail).toMatchObject({ channel: "email", html: expect.not.stringContaining("For children ages 6 &amp; up") });
  });

  it("keeps WhatsApp brief while showing the rate breakdown on the proposal and in staff details", async () => {
    const owner = await setup();
    const welcome = { ...shuttle, id: randomUUID(), name: "Welcome pack", unitPriceCents: 300, chargeMode: "per_guest" };
    const spa = { ...shuttle, id: randomUUID(), name: "Spa access", unitPriceCents: 200, chargeMode: "per_guest_per_night" };
    expect((await owner.save({ ...settings, extras: [...settings.extras, welcome, spa] })).statusCode).toBe(200);
    const [breakfast, halfBoard] = repositories.inventory.rates.values();
    Object.assign(breakfast!, { nightlyBaseCents: 11000, extraChildCents: 500 });
    Object.assign(halfBoard!, { endExclusive: "2027-01-11", maxChildAge: 12, boardAdultCents: 800, boardChildCents: 400 });
    const nextPeriod = { ...halfBoard!, id: randomUUID(), start: "2027-01-11", endExclusive: "2028-01-01",
      nightlyBaseCents: 18000, includedAdults: 3, includedChildren: 1, boardChildCents: 600 };
    repositories.inventory.rates.set(nextPeriod.id, nextPeriod);
    const { inquiryId } = (await owner.intake("Review options")).json().data;
    const choice = { roomId: owner.roomId, planCode: "flexible", pricingMode: "automatic" };
    const sent = await app.inject({ method: "POST", url: `/v1/inquiries/${inquiryId}/offers`, headers: { ...owner.headers, "idempotency-key": "breakdown" }, payload: {
      baseOfferId: null,
      offers: [
        { ...choice, checkOut: "2027-01-17", occupancy: { adults: 2, childAges: [4, 8] }, extraIds: [], depositPercent: 0 },
        { ...choice, mealPlan: "HB", occupancy: { adults: 2, childAges: [8, 14] }, extraIds: [parking.id, shuttle.id, welcome.id, spa.id],
          discountPercent: 10, depositPercent: 25, cancellationPolicy: "Free cancellation until 48 hours before arrival.",
          description: "Dinner included.", note: "Late arrival arranged." },
      ],
    } });
    expect(sent.statusCode, sent.body).toBe(201);
    const detail = sent.json().data.inquiry;
    expect(detail.offers).toMatchObject([
      { totalCents: 84000, cancellationPolicy: settings.cancellationPolicy, nights: Array.from({ length: 7 }, () => ({ baseCents: 11000, guestCharges: { extraChild: { guestCount: 2, unitPriceCents: 500 } } })) },
      { totalCents: 45810, depositCents: 11453, cancellationPolicy: settings.cancellationPolicy,
        nights: [{ baseCents: 15000 }, { baseCents: 18000 }] },
    ]);
    breakfast!.nightlyBaseCents = 99000;
    nextPeriod.nightlyBaseCents = 99000;
    const offerDetails = [
      ["€840.00"], ["€458.10", "ages 8, 14", "Deposit (25%): €114.53", "Pay at check in day: €343.57", "Late arrival arranged."],
    ];
    const customSettings = { templateLanguage: "en" as const, emailSubjectTemplate: "Your offer", emailBodyTemplate: "Hello {{guest_name}}",
      whatsappBodyTemplate: "Hello {{guest_name}}: {{check_in}} · {{check_out}} · {{meal_plan}} · {{total}}", translations: {}, hotelId: owner.hotelId, createdAt: new Date(), updatedAt: new Date() };
    repositories.channels.settings.set(owner.hotelId, customSettings);
    const whatsappText = (url: string) => [
      "Hello Anna,\nyour personalised stay proposal is ready.", url, "Composer Hotel",
    ].join("\n\n");
    const expectedHtml = [
      'class="price-breakdown"', "€840.00", "€770.00", "€110.00 per night × 7 nights", "€70.00", "€5.00 × 2 children × 7 nights",
      "Deposit (0%)", "€0.00", "Pay at check in day", "Half Board", "ages 8, 14", "€330.00", "€165.00 per night on average",
      "€30.00 × 1 adult × 1 night", "€10.00 × 1 child × 1 night", "€8.00 × 3 adults × 2 nights", "€10.00",
      "Covered parking", "2 × €14.00 · per night", "€28.00", "Station transfer", "1 × €25.00 · once per stay", "Welcome pack", "4 × €3.00 · per guest",
      "Spa access", "8 × €2.00 · per guest, per night", "Subtotal", "€509.00", "Discount (−10%)", "−€50.90", "€458.10", "Deposit (25%)", "€114.53",
      "€343.57", settings.cancellationPolicy, "Dinner included.", "Late arrival arranged.",
    ];
    for (const [index, choice] of detail.offers.entries()) {
      const offer = repositories.automation.offers.get(choice.proposalVersionId)!;
      const proposalUrl = unsealPrivateValue(offer.proposalUrlCiphertext!, env.AUTH_SECRET);
      const textFragments = offerDetails[index]!;
      const htmlFragments = index === 0 ? expectedHtml.slice(0, 8) : [expectedHtml[0], ...expectedHtml.slice(8)];
      for (const channel of ["email", "whatsapp"] as const) {
        for (const settings of [null, customSettings]) {
          const message = renderOfferDelivery({ snapshot: offer.snapshot, hotel: repositories.hotels.hotels.get(owner.hotelId)!, proposalUrl, channel, settings });
          if (message.channel === "email") {
            expect(message.html).toContain(`href="${proposalUrl}"`);
            expect(message.html).not.toContain('class="price-breakdown"');
            expect(message.text).toContain(proposalUrl);
            for (const line of textFragments) expect(message.text).not.toContain(line);
          } else {
            expect(message.text).toBe(whatsappText(proposalUrl));
          }
        }
        if (index === 1) {
          const share = await app.inject({ method: "GET", url: `/v1/inquiries/${inquiryId}/share-message?channel=${channel}`, headers: owner.headers });
          expect(share.statusCode, share.body).toBe(200);
          const { message } = share.json().data;
          if (message.channel === "email") {
            expect(message.text).toContain(`View your proposal: ${message.proposalUrl}`);
            expect(message.text).not.toContain("€458.10");
          } else {
            expect(message.text).toBe(whatsappText(message.proposalUrl));
          }
        }
      }
      const page = await app.inject({ method: "GET", url: new URL(proposalUrl).pathname });
      for (const fragment of htmlFragments) expect(page.body).toContain(fragment);
      expect(page.body).not.toMatch(/€(?:150|180)\.00 per night|€[46]\.00 × 1 child/);
      expect(page.body).toMatch(/<article class="option-card"[^>]*>.*?<details class="offer-section guest-rules cancellation-section".*?Cancellation policy<\/summary>.*?<\/article>/s);
    }
  });

  it("recalculates alternative dates, guests and board and applies the accepted stay to the same reservation", async () => {
    const owner = await setup();
    const created = (await owner.intake("Alternative dates please")).json().data;
    const sent = await app.inject({ method: "POST", url: `/v1/inquiries/${created.inquiryId}/offers`, headers: { ...owner.headers, "idempotency-key": "alternative" }, payload: { baseOfferId: null, offers: [{
      roomId: owner.roomId, planCode: "flexible", pricingMode: "automatic", checkIn: "2027-01-11", checkOut: "2027-01-14", occupancy: { adults: 3, childAges: [8] }, mealPlan: "HB", extraIds: [parking.id], depositPercent: 50,
    }] } });
    expect(sent.statusCode, sent.body).toBe(201);
    expect(sent.json().data.inquiry.offers[0]).toMatchObject({ accommodationCents: 57000, totalCents: 61200, depositCents: 30600 });
    const delivery = [...repositories.automation.deliveries.values()].find(({ kind }) => kind === "offer")!;
    const token = unsealPrivateValue(String(delivery.payload.proposalUrlCiphertext), env.AUTH_SECRET).split("/").at(-1)!;
    expect((await app.inject({ method: "POST", url: `/v1/public/offers/${token}/accept`, payload: { option: 0 } })).statusCode).toBe(200);
    const detail = (await app.inject({ method: "GET", url: `/v1/inquiries/${created.inquiryId}`, headers: owner.headers })).json().data.inquiry;
    expect(detail).toMatchObject({ id: created.inquiryId, reservationNumber: created.reservationNumber, checkIn: "2027-01-11", checkOut: "2027-01-14", occupancy: { adults: 3, childAges: [8] }, mealPlan: "HB", offers: [{ status: "accepted" }] });
    const page = await app.inject({ method: "GET", url: `/proposal/${token}` });
    expect(page.body).toContain("14 January 2027");
    expect(page.body).toContain("612.00");
    expect(page.body).toMatch(/Pay at check in day<\/th><td[^>]*>€306\.00<\/td>/);
    expect(repositories.automation.inquiries.size).toBe(1);
  });

  it("blocks changed quotes, unavailable extras and missing rates without sending or inventing prices", async () => {
    const owner = await setup();
    const created = (await owner.intake("Review please")).json().data;
    const choice = { roomId: owner.roomId, planCode: "flexible", pricingMode: "automatic", extraIds: [parking.id] };
    await owner.save({ ...settings, extras: [{ ...parking, unitPriceCents: 1500 }, shuttle] });
    const stale = await app.inject({ method: "POST", url: `/v1/inquiries/${created.inquiryId}/offers`, headers: { ...owner.headers, "idempotency-key": "stale" }, payload: { baseOfferId: null, offers: [{ ...choice, quotedTotalCents: 22800 }] } });
    expect(stale.statusCode).toBe(409);
    expect(stale.json().error.code).toBe("OFFER_PRICE_CHANGED");
    for (const patch of [{ extraIds: [randomUUID()] }, { mealPlan: "FB" }, { checkIn: "2028-01-10", checkOut: "2028-01-12" }]) {
      const response = await app.inject({ method: "POST", url: `/v1/inquiries/${created.inquiryId}/offers/preview`, headers: owner.headers, payload: { ...choice, ...patch } });
      expect(response.statusCode, response.body).toBe(422);
    }
    expect(repositories.automation.offers.size).toBe(0);
    expect([...repositories.automation.deliveries.values()]).toEqual([expect.objectContaining({ kind: "inquiry_confirmation" })]);
  });

  it("isolates the settings and composer by hotel and validates extra IDs and prices", async () => {
    const owner = await setup();
    const other = await setup();
    const created = (await owner.intake("Review please")).json().data;
    expect((await app.inject({ method: "GET", url: "/v1/offer-settings" })).statusCode).toBe(401);
    expect((await app.inject({ method: "GET", url: `/v1/inquiries/${created.inquiryId}/offer-editor`, headers: other.headers })).statusCode).toBe(404);
    await other.save({ ...settings, extras: [] });
    const result = await app.inject({ method: "GET", url: "/v1/offer-settings", headers: owner.headers });
    expect(result.json().data.settings.extras).toHaveLength(2);
    expect((await owner.save({ ...settings, extras: [parking, parking] })).statusCode).toBe(400);
    expect((await owner.save({ ...settings, extras: [{ ...parking, unitPriceCents: -1 }] })).statusCode).toBe(400);
  });
});
