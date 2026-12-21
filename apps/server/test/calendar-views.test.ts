import { roomTitleFeaturesByRoom } from "@hotel/templates";
import { describe, expect, it, vi } from "vitest";
import { availabilityQuerySchema, calendarQuerySchema, type AvailabilityRoom } from "@hotel/contracts";
import { enumerateNights, sortRoomsByPriority } from "@hotel/domain";
import { availabilityFeatures, defaultAvailabilityFilters, filterAvailability, summarizeAvailability } from "../../mobile/src/calendar/availability.js";
import { periodLabel } from "../../mobile/src/calendar/date-label.js";
import { adjacentPeriod, availabilityPeriod, calendarMonths, firstDay, lastDay, monthRows, periodFor, rollingMonthPeriod } from "../../mobile/src/calendar/period.js";
import { i18n } from "../../mobile/src/i18n/index.js";
import { scheduledRoomName, scheduleForDay, searchScheduledStays, toggleType } from "../../mobile/src/calendar/schedule.js";
import { formatSchedulePricing, formatStayPricing } from "../../mobile/src/calendar/stay-pricing.js";
import { stayPricing } from "../src/lib/accepted-stay.js";

vi.mock("react-native", () => ({ Platform: { OS: "web" } }));
vi.mock("expo-secure-store", () => ({}));
vi.mock("../../mobile/src/monitoring", () => ({ monitor: null }));

describe("availability search", () => {
  it("includes every stay night across a month boundary without including checkout", () => {
    const arrival = "2028-02-28";
    const { start, endExclusive } = availabilityPeriod(periodFor("month", arrival), arrival, 4);
    expect(endExclusive).toBe("2028-03-03");
    expect(enumerateNights(start, endExclusive).slice(-4)).toEqual(["2028-02-28", "2028-02-29", "2028-03-01", "2028-03-02"]);
  });

  it("fits long stays inside the calendar query limit and clamps at the last date", () => {
    const day = "2028-02-28";
    const longStay = availabilityPeriod(periodFor("month", day), day, 123);
    expect(longStay.start).toBe(day);
    expect(calendarQuerySchema.safeParse(longStay).success).toBe(true);
    const finalStay = availabilityPeriod(periodFor("month", lastDay), lastDay, 7);
    expect(finalStay.endExclusive).toBe("9999-12-31");
  });

  const suite: AvailabilityRoom = {
    roomId: "suite", name: "Suite", maxAdults: 3, maxChildren: 2, maxGuests: 4, roomCount: 2,
    beds: [], amenities: ["wifi", "Balcone", "Balcony", "Piano"], units: [],
    nights: [{ date: "2027-01-10", available: 0, reserved: 2, limit: null, blockedUnitIds: [] }],
  };
  const double = { ...suite, roomId: "double", maxAdults: 2, maxChildren: 0, maxGuests: 2, amenities: ["Wi-Fi", "Balcony"] };
  const family = { ...suite, roomId: "family", maxAdults: 2, maxChildren: 3, maxGuests: 5, amenities: ["Wi-Fi", "Piano"] };
  const rooms = [suite, double, family];

  it("sorts by higher booking priority, then smaller maximum guest capacity", () => {
    const preferredFamily = { ...family, bookingPreference: 10, roomCount: 1 };
    const preferredSuite = { ...suite, bookingPreference: 10, roomCount: 20 };
    const standardSuite = { ...suite, roomId: "standard-suite", bookingPreference: 0 };
    const input = [preferredFamily, standardSuite, double, preferredSuite];
    expect(sortRoomsByPriority(input)).toEqual([preferredSuite, preferredFamily, double, standardSuite]);
    expect(input[0]).toBe(preferredFamily);
  });

  it("distinguishes days with no rate from rated days with zero available rooms", () => {
    const nights = [{ ...suite.nights[0]!, available: 0, reserved: 0, hasRate: false }];
    const unrated = { ...suite, nights };
    const soldOut = { ...double, nights: [{ ...double.nights[0]!, hasRate: true }] };
    const available = { ...family, nights: [{ ...family.nights[0]!, available: 2, reserved: 0, hasRate: true }] };
    expect(summarizeAvailability([unrated], 0)).toEqual({ count: 0, noRate: true });
    expect(summarizeAvailability([unrated, soldOut], 0)).toEqual({ count: 0, noRate: false });
    expect(summarizeAvailability([unrated, available], 0)).toEqual({ count: 2, noRate: false });
  });

  it("requires a single category to fit the adults, children and combined party", () => {
    const search = (adults: number, children: number) => filterAvailability(rooms, {
      ...defaultAvailabilityFilters, adults, childAges: Array<number>(children).fill(0),
    });
    expect(filterAvailability(rooms, defaultAvailabilityFilters)).toEqual(rooms);
    expect(search(1, 1)).toEqual([suite, family]);
    expect(search(3, 1)).toEqual([suite]);
    expect(search(2, 3)).toEqual([family]);
    expect(search(3, 2)).toEqual([]);
    expect(search(4, 0)).toEqual([]);
  });

  it("applies offer capacity and lead-time limits by default and retains physical capacity when disabled", () => {
    const filters = { ...defaultAvailabilityFilters, adults: 2 };
    const capacity = {
      requestDate: "2027-01-01",
      checkIn: "2027-01-06",
      rule: {
        enabled: true, allowLowerPriorityRooms: true, maxEmptyPlaces: 1, minDaysBeforeCheckIn: 3,
        shortArrivalRules: [{ daysBeforeArrival: 7, maxEmptyPlaces: 2 }],
      },
    };
    expect(filterAvailability(rooms, filters, capacity)).toEqual([suite, double]);
    expect(filterAvailability(rooms, filters, { ...capacity, checkIn: "2027-01-03" })).toEqual([double]);
    expect(filterAvailability(rooms, filters, { ...capacity, checkIn: "2027-01-10" })).toEqual([double]);
    expect(filterAvailability(rooms, { ...filters, applyOfferRules: false }, capacity)).toEqual(rooms);
    expect(filterAvailability(rooms, { ...filters, childAges: [8], applyOfferRules: false }, capacity)).toEqual([suite, family]);
  });

  it("matches all required features together, including translated names and custom features", () => {
    const filters = { ...defaultAvailabilityFilters, features: ["Balcony", "Piano"] };
    expect(filterAvailability(rooms, filters)).toEqual([suite]);
    expect(filterAvailability(rooms, { ...filters, category: "double" })).toEqual([]);
    expect(filterAvailability(rooms, { ...filters, childAges: [0, 0, 0] })).toEqual([]);
    expect(filterAvailability(rooms, { ...filters, category: "suite" })[0]!.nights).toBe(suite.nights);
  });

  it("limits the icon grids to features that vary across the full catalogue, including icon aliases", () => {
    const common = ["Air conditioning", "Private bathroom"];
    const catalogue = [
      { roomId: "suite", amenities: [...common, "Free Wi-Fi", "Accessible", "City view", "Balcony", "Minibar", "Sea view"] },
      { roomId: "double", amenities: [...common, "wifi", "Vista mare"] },
      { roomId: "family", amenities: [...common, "Wi-Fi"] },
    ];
    expect([...roomTitleFeaturesByRoom(catalogue.map(({ roomId, amenities }) => ({ id: roomId, amenities })))]).toEqual([
      ["suite", ["Accessible", "Balcony", "City view", "Minibar"]],
      ["double", ["Sea view"]],
      ["family", []],
    ]);
    expect(roomTitleFeaturesByRoom([{ id: "suite", amenities: catalogue[0]!.amenities }]).get("suite")).toEqual([]);
  });

  it("offers each feature once when it belongs to some active categories and ignores obsolete selections", () => {
    expect(availabilityFeatures(rooms)).toEqual(["Balcony", "Piano"]);
    expect(availabilityFeatures([double])).toEqual([]);
    expect(availabilityFeatures([])).toEqual([]);
    const filters = { ...defaultAvailabilityFilters, features: ["Wi-Fi", "Piano"] };
    expect(filterAvailability(rooms, filters)).toEqual([suite, family]);
    expect(filterAvailability([double], filters)).toEqual([double]);
  });
});

describe("staff calendar views", () => {
  it("shows the arrival totals and charge amounts without nightly rates", () => {
    const nights = Array.from({ length: 10 }, (_, index) => ({
      date: `2026-12-${14 + index}`, ratePeriodId: "winter", baseCents: 12000, extraAdultCents: 0, extraChildCents: 0,
      boardCents: 0, totalCents: 12000,
    }));
    const pricing = stayPricing({ nights, accommodationCents: 120000, totalCents: 120000, depositCents: 24000, currency: "EUR" }, null)!;
    expect(formatSchedulePricing(pricing)).toEqual({
      amounts: [
        { label: "Final price · Pay at check-in", amount: "€1,200.00", due: true },
        { label: "Paid", amount: "€0.00", due: false },
      ],
      details: ["Quoted deposit · €240.00"],
    });
    const splitNights = nights.map((night, index) => index < 8 ? night : { ...night, baseCents: 15000, totalCents: 15000 });
    expect(formatSchedulePricing({ ...pricing, nights: splitNights, totalCents: 126000 }).details).toEqual([
      "Room · €960.00",
      "Room · €300.00",
      "Quoted deposit · €240.00",
    ]);
  });

  it("shows confirmed receipts separately from payment requests and computes the check-in balance in cents", () => {
    const option = { totalCents: 32005, currency: "EUR", depositCents: 9602 };
    const now = new Date("2026-12-01T10:00:00Z");
    const payment = { amountCents: 9602, currency: "EUR", bankRequestedAt: now, nexiRequestedAt: null, paidAt: null };
    const pending = formatStayPricing(stayPricing(option, payment)!);
    expect(pending.total.amount).toBe("€320.05");
    expect(pending.paid.amount).toBe("€0.00");
    expect(pending.paid.description).toBe("");
    expect(pending.quotedDeposit).toBe("Quoted deposit · €96.02");
    expect(pending.due.amount).toBe("€320.05");
    const captured = { ...payment, paidAt: now };
    const partial = formatStayPricing(stayPricing(option, captured)!);
    expect(partial.paid.amount).toBe("€96.02");
    expect(partial.quotedDeposit).toBeNull();
    expect(partial.paid.description).toContain("PayPal deposit paid");
    expect(partial.paid.description).not.toContain("Bank transfer requested");
    expect(partial.due.amount).toBe("€224.03");
    expect(formatStayPricing(stayPricing(option, { ...captured, amountCents: 32005 })!).due.amount).toBe("€0.00");
    expect(formatStayPricing(stayPricing(option, { ...captured, currency: "USD" })!).due.amount).toBe("—");
    expect(stayPricing({ roomName: "Legacy room" }, null)).toBeNull();
  });

  it("keeps the accepted charges and balance on arrivals, stay overs and departures", () => {
    const nights = Array.from({ length: 10 }, (_, index) => ({
      date: `2026-12-${14 + index}`, ratePeriodId: "winter", baseCents: 12000, extraAdultCents: 0, extraChildCents: 0, totalCents: 12000,
    }));
    const extras = [{ id: "00000000-0000-4000-8000-000000000001", name: "Parking", description: "Garage",
      quantity: 1, unitPriceCents: 5000, totalCents: 5000, chargeMode: "per_stay" }];
    const pricing = stayPricing({ nights, extras, accommodationCents: 120000, discountPercent: 4, discountCents: 5000,
      totalCents: 120000, depositCents: 24000, currency: "EUR" }, null);
    const stay = { id: "one", reservationNumber: "10", guestName: "Guest", checkIn: "2026-12-14", checkOut: "2026-12-24",
      roomName: "Quadruple", pricing };
    for (const [day, group] of [["14", "Arrivals"], ["15", "Stay over"], ["24", "Departures"]] as const) {
      const { groups } = scheduleForDay([stay], `2026-12-${day}`, []);
      const price = formatStayPricing(groups[group][0]!.pricing!);
      expect(price.charges).toMatchObject([
        { label: "Room", calculation: "€120.00 per night × 10 nights", amount: "€1,200.00" },
        { label: "Extras · Parking", amount: "€50.00", description: "Garage" },
        { label: "Subtotal", amount: "€1,250.00" },
        { label: "Discount (−4%)", amount: "−€50.00" },
      ]);
      expect(price.quotedDeposit).toBe("Quoted deposit · €240.00");
      expect([price.total.amount, price.paid.amount, price.due.amount]).toEqual(["€1,200.00", "€0.00", "€1,200.00"]);
    }
  });

  it("adds a demo stay only on manual confirmation and removes it on cancellation", async () => {
    const modulePath = new URL("../../mobile/src/api/client.ts", import.meta.url).pathname;
    const { apiClient } = await import(modulePath);
    const demo = { demo: true };
    const request = await apiClient.getRequest("req_1008", demo);
    const schedule = () => apiClient.getReservationSchedule({ start: request.checkIn, endExclusive: request.checkOut }, true);
    expect(await schedule()).toEqual({ stays: [], roomCapacity: 15 });
    await apiClient.markPaymentLinkSent(request.id, demo);
    expect((await schedule()).stays).toEqual([]);
    await apiClient.finaliseBooking(request.id, { ...demo, note: " Payment verified. " });
    await apiClient.finaliseBooking(request.id, demo);
    expect(await apiClient.getRequest(request.id, demo)).toMatchObject({ bookingConfirmationNote: "Payment verified." });
    expect((await schedule()).stays).toMatchObject([{
      id: request.id, guestCounts: { adults: 2, children: 1 }, categoryRoomNumbers: ["101", "102", "103", "104"],
      pricing: { accommodationCents: 64000, depositCents: 19200 },
    }]);
    await expect(apiClient.cancelBooking(request.id, "  ", demo)).rejects.toThrow();
    await apiClient.cancelBooking(request.id, " Guest called ", demo);
    expect((await schedule()).stays).toEqual([]);
    expect(await apiClient.getRequest(request.id, demo)).toMatchObject({ status: "cancelled", bookingCancellationNote: "Guest called" });
    await expect(apiClient.finaliseBooking(request.id, demo)).rejects.toMatchObject({ code: "BOOKING_UNAVAILABLE" });
  });

  it.each([
    ["2026-02-20", 28, 0], ["2028-02-29", 29, 2], ["2026-05-01", 31, 5], ["2026-12-31", 31, 2],
  ] as const)("shows exactly the calendar month for %s with Sunday first", (day, length, offset) => {
    const { start, endExclusive } = periodFor("month", day);
    expect(calendarQuerySchema.safeParse({ start, endExclusive }).success).toBe(true);
    const dates = enumerateNights(start, endExclusive);
    expect(dates).toHaveLength(length);
    const rows = monthRows(dates);
    expect(rows[0]![offset]).toBe(start);
    expect(rows.flat().filter(Boolean)).toEqual(dates);
    expect(rows.every((row) => row.length === 7)).toBe(true);
  });

  it("matches the four month grids to their room nights across New Year and leap day", () => {
    const period = periodFor("fourMonths", "2027-12-16");
    const { start, endExclusive } = period;
    expect({ start, endExclusive }).toEqual({ start: "2027-12-01", endExclusive: "2028-04-01" });
    const nights = enumerateNights(start, endExclusive);
    const months = calendarMonths(nights);
    expect(months.map(({ dates }) => dates.length)).toEqual([31, 31, 29, 31]);
    for (const { offset, dates } of months) {
      expect(monthRows(dates).flat().filter(Boolean)).toEqual(dates);
      dates.forEach((date, index) => expect(nights[offset + index]).toBe(date));
    }
    const selected = { ...period, day: "2028-02-29" };
    expect(adjacentPeriod(selected, 1)).toMatchObject({ start: "2028-01-01", endExclusive: "2028-05-01", day: "2028-03-29" });
    expect(adjacentPeriod(selected, -1)).toMatchObject({ start: "2027-11-01", endExclusive: "2028-03-01", day: "2028-01-29" });
    expect(adjacentPeriod(periodFor("fourMonths", "2028-01-31"), 1)?.day).toBe("2028-02-29");
  });

  it("shows a rolling schedule month from the selected start date", () => {
    const period = rollingMonthPeriod("2026-12-20");
    expect(period).toMatchObject({ start: "2026-12-20", endExclusive: "2027-01-20", day: "2026-12-20" });
    expect(periodLabel("month", period.start, "2027-01-19", period.day, true)).toBe("20 Dec 2026 – 19 Jan 2027");
    expect(adjacentPeriod(period, -1)).toMatchObject({ start: "2026-11-20", endExclusive: period.start });
  });

  it("pages rolling schedule months without gaps or drift at month ends", () => {
    const january = rollingMonthPeriod("2028-01-31");
    const february = adjacentPeriod(january, 1)!;
    expect(february).toMatchObject({ start: "2028-02-29", endExclusive: "2028-03-31", day: "2028-02-29" });
    expect(adjacentPeriod(february, -1)).toEqual(january);
    expect(adjacentPeriod(rollingMonthPeriod(firstDay), -1)).toBeNull();
    const last = rollingMonthPeriod(lastDay);
    expect(enumerateNights(last.start, last.endExclusive)).toEqual([lastDay]);
    expect(adjacentPeriod(last, 1)).toBeNull();
  });

  it("keeps all four calendars inside the selectable date range", () => {
    for (const day of [firstDay, lastDay]) {
      const period = periodFor("fourMonths", day);
      const { start, endExclusive } = period;
      expect(availabilityQuerySchema.safeParse({ start, endExclusive }).success).toBe(true);
      const dates = enumerateNights(start, endExclusive);
      expect(dates).toContain(day);
      expect(calendarMonths(dates)).toHaveLength(4);
      expect(adjacentPeriod(period, day === firstDay ? -1 : 1)).toBeNull();
    }
  });

  it("keeps the selected day in a Sunday to Saturday week, including at the date limits", () => {
    for (const day of ["2026-12-13", "2026-12-15", "2026-12-19"]) {
      expect(periodFor("week", day)).toMatchObject({ day, start: "2026-12-13", endExclusive: "2026-12-20" });
    }
    for (const day of [firstDay, lastDay]) {
      const direction = day === firstDay ? -1 : 1;
      const boundary = periodFor("week", day);
      expect(adjacentPeriod(boundary, direction)).toBeNull();
      const next = adjacentPeriod(boundary, direction === 1 ? -1 : 1)!;
      expect(adjacentPeriod(next, direction)).toEqual(boundary);
    }
  });

  it("shows two Sunday-to-Saturday weeks and moves by one week across New Year", () => {
    const period = periodFor("twoWeeks", "2026-12-29");
    const { start, endExclusive } = period;
    expect({ start, endExclusive }).toEqual({ start: "2026-12-27", endExclusive: "2027-01-10" });
    expect(enumerateNights(start, endExclusive)).toHaveLength(14);
    expect(availabilityQuerySchema.safeParse({ start, endExclusive }).success).toBe(true);
    expect(calendarQuerySchema.safeParse({ start, endExclusive }).success).toBe(true);
    const next = adjacentPeriod(period, 1)!;
    expect(next).toEqual({ view: "twoWeeks", start: "2027-01-03", endExclusive: "2027-01-17", day: "2027-01-05" });
    expect(enumerateNights(next.start, next.endExclusive).slice(0, 7)).toEqual(enumerateNights(start, endExclusive).slice(7));
    expect(adjacentPeriod(next, -1)).toEqual(period);
    const selected = { ...period, day: "2027-01-04" };
    expect(adjacentPeriod(selected, 1)).toEqual({ ...next, day: "2027-01-11" });
    expect(adjacentPeriod(selected, -1)).toEqual({ view: "twoWeeks", start: "2026-12-20", endExclusive: "2027-01-03", day: "2026-12-28" });
  });

  it("keeps overlapping two-week windows inside the supported date range", () => {
    const first = periodFor("twoWeeks", firstDay);
    const last = periodFor("twoWeeks", lastDay);
    expect(adjacentPeriod(first, -1)).toBeNull();
    expect(adjacentPeriod(first, 1)?.start).toBe("0100-01-03");
    expect(adjacentPeriod(last, 1)).toBeNull();
    const beforeLast = adjacentPeriod(last, -1)!;
    expect(beforeLast.endExclusive).toBe(last.endExclusive);
    expect(adjacentPeriod(beforeLast, 1)).toEqual(last);
    expect(adjacentPeriod(periodFor("twoWeeks", "0100-01-03"), -1)).toEqual(first);
  });

  it("compacts calendar titles and shows both years for ranges across New Year", () => {
    const today = "2026-12-15";
    expect(periodLabel("day", today, today, today)).toBe("15 Dec");
    expect(periodLabel("month", "2026-12-01", "2026-12-31", today)).toBe("December");
    expect(periodLabel("week", "2026-12-01", "2026-12-01", today)).toBe("1 Dec");
    expect(periodLabel("week", "2026-12-13", "2026-12-19", today)).toBe("13 – 19 Dec");
    expect(periodLabel("twoWeeks", "2026-11-29", "2026-12-12", today)).toBe("29 Nov – 12 Dec");
    expect(periodLabel("week", "2026-12-27", "2027-01-02", today)).toBe("27 Dec 2026 – 2 Jan 2027");
    expect(periodLabel("week", "2026-12-27", "2027-01-02", "2027-01-01")).toBe("27 Dec 2026 – 2 Jan 2027");
    expect(periodLabel("week", "2027-01-10", "2027-01-16", today)).toBe("10 – 16 Jan 2027");
    expect(periodLabel("fourMonths", "2026-11-01", "2027-02-28", today)).toBe("Nov 2026 – Feb 2027");
  });

  it("preserves the selected date, clamps short months and crosses years", () => {
    const jan = periodFor("month", "2028-01-31");
    expect(adjacentPeriod(jan, 1)).toMatchObject({ day: "2028-02-29", endExclusive: "2028-03-01" });
    expect(adjacentPeriod(jan, -1)).toMatchObject({ day: "2027-12-31", start: "2027-12-01" });
    const week = periodFor("week", "2026-12-31");
    expect(adjacentPeriod(week, 1)).toMatchObject({ start: "2027-01-03", day: "2027-01-07" });
    const day = periodFor("day", week.day);
    expect(day).toMatchObject({ start: "2026-12-31", endExclusive: "2027-01-01" });
    expect(adjacentPeriod(day, 1)?.day).toBe("2027-01-01");
    expect(adjacentPeriod(day, -1)?.day).toBe("2026-12-30");
  });

  it("searches guest names, category room numbers, category names and booking references", () => {
    const first = { id: "one", reservationNumber: "123", guestName: "Élodie Rossi", roomName: "Garden Suite",
      categoryRoomNumbers: ["001", "4A"], checkIn: "2026-12-14", checkOut: "2026-12-16", pricing: null };
    const second = { id: "two", reservationNumber: "91", guestName: "Luca Rossi", roomName: null,
      checkIn: "2026-12-15", checkOut: "2026-12-17", pricing: null };
    const stays = [first, second];
    expect(searchScheduledStays(stays, "  ")).toEqual(stays);
    expect(searchScheduledStays(stays, "rossi")).toEqual(stays);
    for (const query of ["ELODIE", "4a", "001", "garden", "#123", "123", " suite  rossi 001 "]) {
      expect(searchScheduledStays(stays, query)).toEqual([first]);
    }
    expect(searchScheduledStays(stays, "01")).toEqual([]);
    expect(searchScheduledStays(stays, "rossi #91")).toEqual([second]);
    expect(scheduleForDay(searchScheduledStays(stays, "4A"), "2026-12-15", ["Arrivals"]).count).toBe(0);
    expect(scheduleForDay(searchScheduledStays(stays, "4A"), "2026-12-15", ["Stay over"]).groups["Stay over"]).toEqual([first]);
  });

  it("displays and searches room names in the current staff language", async () => {
    const stay = { id: "stay", reservationNumber: "123", guestName: "Ada", roomName: "Camera",
      roomNameTranslations: { en: "Garden Suite", it: "Suite con giardino" },
      checkIn: "2026-12-14", checkOut: "2026-12-16", pricing: null };
    const language = i18n.language;
    try {
      await i18n.changeLanguage("en");
      expect(scheduledRoomName(stay)).toBe("Garden Suite");
      expect(searchScheduledStays([stay], "garden")).toEqual([stay]);
      expect(searchScheduledStays([stay], "camera")).toEqual([stay]);
      await i18n.changeLanguage("it");
      expect(scheduledRoomName(stay)).toBe("Suite con giardino");
      expect(searchScheduledStays([stay], "giardino")).toEqual([stay]);
    } finally {
      await i18n.changeLanguage(language);
    }
  });

  it("counts the same stay types in the grid and the daily list", () => {
    const stay = (id: string, from: string, to: string) => ({
      id, reservationNumber: id, guestName: id, roomName: null, pricing: null, checkIn: "2026-12-" + from, checkOut: "2026-12-" + to,
    });
    const stays = [stay("a", "07", "14"), stay("b", "14", "24"), stay("c", "13", "15"), stay("d", "15", "16")];
    const day = "2026-12-14";
    expect(scheduleForDay(stays, day, []).count).toBe(3);
    const types = toggleType(["Arrivals"], "Departures");
    expect(scheduleForDay(stays, day, types)).toEqual({
      count: 2, groups: { Arrivals: [stays[1]], Departures: [stays[0]], "Stay over": [] },
    });
    expect(scheduleForDay(stays, day, ["Stay over"]).groups["Stay over"]).toEqual([stays[2]]);
    expect(scheduleForDay(stays, "2026-12-24", ["Stay over"]).count).toBe(0);
    expect(toggleType(types, "Arrivals")).toEqual(["Departures"]);
    expect(toggleType(types, "All")).toEqual([]);
    expect(toggleType(types, "Stay over")).toEqual([]);
    expect(toggleType(["Departures"], "Departures")).toEqual([]);
  });
});
