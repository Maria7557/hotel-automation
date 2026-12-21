import { describe, expect, it } from "vitest";
import {
  calendarRatesByDate,
  calculateStayPrice,
  findRateIssues,
  selectRoomsByCapacity,
  ratePackagePrice,
  weeklyChartPricing,
} from "../src/index.js";
import { rate, room } from "./fixtures.js";

describe("staff calendar prices", () => {
  const occupancy = { adults: 1, childAges: [] };
  const weeklyPrices = [{ listCents: 90_000, saleCents: 72_401 }];
  const rates = [
    rate({ weeklyPrices }),
    rate({ mealPlan: "HB", packagePricing: {
      period: { type: "weekly" }, roomPriceCents: 84_001, guestsIncluded: 1, freeChildrenUnder: 0,
      extraAdults: [], extraChildren: [], discounts: [],
    } }),
    rate({ mealPlan: "FB" }),
  ];

  it("centers exact weekly totals in full and partial Sunday-start weeks alongside nightly rates", () => {
    const dates = Array.from({ length: 9 }, (_, index) => `2027-01-0${index + 1}`);
    const prices = calendarRatesByDate(dates, rates, ["BB", "HB", "FB"], occupancy);
    expect(dates.map((date) => prices.get(date)?.find(({ board }) => board === "FB")?.cents)).toEqual(dates.map(() => 10_000));
    expect([...prices].flatMap(([date, amounts]) => amounts.some(({ weekly }) => weekly)
      ? [[date, amounts.filter(({ weekly }) => weekly).map(({ cents }) => cents)]] : [])).toEqual([
      ["2027-01-01", [72_401, 84_001]],
      ["2027-01-06", [72_401, 84_001]],
    ]);
  });

  it("centers each price across its dates in a Monday-start week with a rate change", () => {
    const dates = ["2027-01-04", "2027-01-05", "2027-01-06", "2027-01-07", "2027-01-08", "2027-01-09", "2027-01-10"];
    const prices = calendarRatesByDate(dates, [
      rate({ endExclusive: "2027-01-07", weeklyPrices }),
      rate({ start: "2027-01-07", weeklyPrices: [{ listCents: 95_000, saleCents: 80_123 }] }),
    ], ["BB"], occupancy, [], 1);
    expect(dates.map((date) => prices.get(date)?.[0]?.cents)).toEqual([undefined, 72_401, undefined, undefined, 80_123, undefined, undefined]);
  });
});

describe("rate coverage", () => {
  it("uses [start, endExclusive) boundaries without overlap", () => {
    const periods = [
      rate({ id: "winter", start: "2027-01-01", endExclusive: "2027-02-01" }),
      rate({ id: "spring", start: "2027-02-01", endExclusive: "2027-03-01" }),
    ];

    expect(findRateIssues(periods, "2027-01-31", "2027-02-02")).toEqual([]);
  });

  it("reports every uncovered night", () => {
    const periods = [
      rate({ start: "2027-01-01", endExclusive: "2027-01-03" }),
      rate({ id: "rate-2", start: "2027-01-05", endExclusive: "2027-01-07" }),
    ];

    expect(findRateIssues(periods, "2027-01-02", "2027-01-06")).toEqual([
      { type: "gap", date: "2027-01-03" },
      { type: "gap", date: "2027-01-04" },
    ]);
  });

  it("reports overlapping rate ids deterministically", () => {
    const periods = [
      rate({ id: "b", start: "2027-01-01", endExclusive: "2027-01-04" }),
      rate({ id: "a", start: "2027-01-03", endExclusive: "2027-01-05" }),
    ];

    expect(findRateIssues(periods, "2027-01-03", "2027-01-04")).toEqual([
      { type: "overlap", date: "2027-01-03", ratePeriodIds: ["a", "b"] },
    ]);
  });
});

it("converts weekly chart prices into editable guest supplements without changing prices", () => {
  const weeklyPrices = [
    { listCents: 103_429, saleCents: 72_400 },
    { listCents: 136_714, saleCents: 95_700 },
    { listCents: 185_286, saleCents: 129_700 },
    { listCents: 219_571, saleCents: 153_700 },
    { listCents: 256_714, saleCents: 179_700 },
  ];
  const pricing = weeklyChartPricing(rate({ mealPlan: "BB", maxChildAge: 2, weeklyPrices }));
  expect(pricing).toMatchObject({ period: { type: "weekly" }, extraAdults: [33_285, 48_572, 34_285, 37_143] });
  for (const [index, amounts] of weeklyPrices.entries()) {
    for (const occupancy of [
      { adults: index + 1, childAges: [] },
      { adults: 1, childAges: [2, ...Array<number>(index).fill(3)] },
    ]) {
      expect(ratePackagePrice(pricing!, occupancy)).toMatchObject({
        roomCents: amounts.listCents, finalCents: amounts.saleCents, discountLines: [{ reason: "BB", percent: 30, amountCents: amounts.listCents - amounts.saleCents }],
      });
    }
  }
});

describe("stay calculator", () => {
  it("preserves the weekly price when it cannot be divided evenly into cents per night", () => {
    const result = calculateStayPrice({
      roomId: "room-1",
      planCode: "BB",
      mealPlan: "BB",
      checkIn: "2027-01-10",
      checkOut: "2027-01-17",
      occupancy: { adults: 2, childAges: [] },
      periods: [rate({ weeklyPrices: [
        { listCents: 200_000, saleCents: 200_000 },
        { listCents: 224_625, saleCents: 224_625 },
      ] })],
    });

    expect(result).toMatchObject({ ok: true, price: { totalCents: 224_625 } });
    if (!result.ok) return;
    expect(result.price.nights.map(({ baseCents }) => baseCents).sort((a, b) => a - b))
      .toEqual([32_089, 32_089, 32_089, 32_089, 32_089, 32_090, 32_090]);
  });

  it("calculates each night across rate boundaries", () => {
    const result = calculateStayPrice({
      roomId: "room-1",
      planCode: "BB",
      mealPlan: "BB",
      checkIn: "2027-01-31",
      checkOut: "2027-02-02",
      occupancy: { adults: 2, childAges: [] },
      periods: [
        rate({ id: "winter", start: "2027-01-01", endExclusive: "2027-02-01" }),
        rate({
          id: "spring",
          start: "2027-02-01",
          endExclusive: "2027-03-01",
          nightlyBaseCents: 13_000,
        }),
      ],
    });

    expect(result).toMatchObject({
      ok: true,
      price: {
        currency: "EUR",
        totalCents: 23_000,
        nights: [
          { date: "2027-01-31", ratePeriodId: "winter", totalCents: 10_000 },
          { date: "2027-02-01", ratePeriodId: "spring", totalCents: 13_000 },
        ],
      },
    });
  });

  it("adds supplements only above included occupancy", () => {
    const result = calculateStayPrice({
      roomId: "room-1",
      planCode: "BB",
      mealPlan: "BB",
      checkIn: "2027-01-10",
      checkOut: "2027-01-11",
      occupancy: { adults: 3, childAges: [8, 14] },
      periods: [rate()],
    });

    expect(result).toMatchObject({
      ok: true,
      price: {
        totalCents: 15_000,
        nights: [{ extraAdultCents: 4_000, extraChildCents: 1_000 }],
      },
    });
  });

  it("adds board charges per guest and never prices a different board", () => {
    const breakfast = calculateStayPrice({
      roomId: "room-1",
      planCode: "BB",
      mealPlan: "BB",
      checkIn: "2027-01-10",
      checkOut: "2027-01-11",
      occupancy: { adults: 2, childAges: [8] },
      periods: [rate({
        includedChildren: 1,
        boardAdultCents: 1_200,
        boardChildCents: 600,
      })],
    });

    expect(breakfast).toMatchObject({
      ok: true,
      price: {
        totalCents: 13_000,
        nights: [{ boardCents: 3_000, totalCents: 13_000 }],
      },
    });

    const mismatch = calculateStayPrice({
      roomId: "room-1",
      planCode: "BB",
      mealPlan: "BB",
      checkIn: "2027-01-10",
      checkOut: "2027-01-11",
      occupancy: { adults: 2, childAges: [8] },
      periods: [rate({
        mealPlan: "HB",
        includedChildren: 1,
        boardAdultCents: 1_200,
        boardChildCents: 600,
      })],
    });

    expect(mismatch).toEqual({ ok: false, issues: [{ type: "gap", date: "2027-01-10" }] });
  });

  it.each(["BB", "HB", "FB"] as const)("prices %s across date and child-age boundaries without mixing boards", (mealPlan) => {
    const result = calculateStayPrice({
      roomId: "room-1", planCode: "standard", mealPlan,
      checkIn: "2027-01-31", checkOut: "2027-02-02",
      occupancy: { adults: 2, childAges: [8, 14] },
      periods: [
        rate({ id: "jan", planCode: "standard", mealPlan, endExclusive: "2027-02-01", boardAdultCents: 1_000, boardChildCents: 500 }),
        rate({ id: "feb", planCode: "standard", mealPlan, start: "2027-02-01", endExclusive: "2027-03-01", nightlyBaseCents: 15_000, boardAdultCents: 1_200, boardChildCents: 600 }),
        rate({ id: "other", planCode: "standard", mealPlan: mealPlan === "BB" ? "FB" : "BB", nightlyBaseCents: 1 }),
      ],
    });
    expect(result).toMatchObject({ ok: true, price: { mealPlan, totalCents: 38_700, nights: [
      { boardCents: 3_500, totalCents: 16_500 }, { boardCents: 4_200, totalCents: 22_200 },
    ] } });
  });

  it("blocks calculation when a night has no tariff", () => {
    const result = calculateStayPrice({
      roomId: "room-1",
      planCode: "BB",
      mealPlan: "BB",
      checkIn: "2027-01-31",
      checkOut: "2027-02-02",
      occupancy: { adults: 2, childAges: [] },
      periods: [rate({ endExclusive: "2027-02-01" })],
    });

    expect(result).toEqual({
      ok: false,
      issues: [{ type: "gap", date: "2027-02-01" }],
    });
  });

  it("reports a minimum-stay violation explicitly", () => {
    const result = calculateStayPrice({
      roomId: "room-1",
      planCode: "BB",
      mealPlan: "BB",
      checkIn: "2027-01-10",
      checkOut: "2027-01-12",
      occupancy: { adults: 2, childAges: [] },
      periods: [rate({ minNights: 3 })],
    });

    expect(result).toEqual({
      ok: false,
      issues: [
        { type: "min_stay", ratePeriodId: "rate-1", requiredNights: 3 },
      ],
    });
  });
});

describe("room capacity", () => {
  it("filters inactive rooms and every capacity dimension", () => {
    const rooms = [
      room({ id: "fit" }),
      room({ id: "too-small", maxChildren: 0, maxGuests: 2 }),
      room({ id: "inactive", active: false }),
    ];

    expect(
      selectRoomsByCapacity(rooms, { adults: 2, childAges: [6] }).map(({ id }) => id),
    ).toEqual(["fit"]);
  });
});
