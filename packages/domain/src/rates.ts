import type { MealPlan, Occupancy, OfferNight, PackagePricing, RatePeriod, Room, RoomDiscount, RoomDiscountLine } from "@hotel/contracts";
import { dateToEpochDay, enumerateNights, isWholeWeekStay } from "./dates.js";

export type RateIssue =
  | { type: "overlap"; date: string; ratePeriodIds: string[] }
  | { type: "gap"; date: string }
  | { type: "weekly_stay_required" }
  | { type: "min_stay"; ratePeriodId: string; requiredNights: number };

export type CalculatedNight = OfferNight;

export type StayPrice = {
  roomId: string;
  planCode: string;
  mealPlan: MealPlan;
  currency: string;
  nights: CalculatedNight[];
  totalCents: number;
  rateDiscountCents?: number;
  roomDiscountLines?: RoomDiscountLine[];
};

export type PriceFailure = {
  ok: false;
  issues: RateIssue[];
};

export type PriceSuccess = {
  ok: true;
  price: StayPrice;
};

export function roomFitsGuestCounts(
  room: Pick<Room, "maxAdults" | "maxChildren" | "maxGuests">, adults: number, children: number,
): boolean {
  return adults <= room.maxAdults && children <= room.maxChildren && adults + children <= room.maxGuests;
}

export function roomFitsOccupancy(room: Room, occupancy: Occupancy): boolean {
  return room.active && roomFitsGuestCounts(room, occupancy.adults, occupancy.childAges.length);
}

export function selectRoomsByCapacity(
  rooms: readonly Room[],
  occupancy: Occupancy,
): Room[] {
  return rooms.filter((room) => roomFitsOccupancy(room, occupancy));
}

export function ratePackageNights(period: PackagePricing["period"]): number {
  return period.type === "custom" ? period.nights : period.type === "weekly" ? 7 : 1;
}

export function ratePackagePrice(pricing: PackagePricing, occupancy?: Occupancy) {
  const amounts = [pricing.roomPriceCents];
  if (occupancy) {
    const children = occupancy.childAges.filter((age) => age >= pricing.freeChildrenUnder).sort((a, b) => a - b);
    const extraAdults = Math.max(0, occupancy.adults - pricing.guestsIncluded);
    const extraChildren = children.slice(Math.max(0, pricing.guestsIncluded - occupancy.adults));
    let adultIndex = extraAdults;
    for (let index = 0; index < extraAdults; index++) amounts.push(supplementAt(pricing.extraAdults, index));
    const childCounts = new Map<number, number>();
    for (const age of extraChildren) {
      const prices = pricing.extraChildren.filter(({ fromAge, toAge }) => fromAge <= age && age <= toAge);
      const range = prices[0];
      if (!range) {
        amounts.push(supplementAt(pricing.extraAdults, adultIndex++));
        continue;
      }
      const index = childCounts.get(range.fromAge) ?? 0;
      amounts.push((prices[Math.min(index, prices.length - 1)] ?? range).priceCents);
      childCounts.set(range.fromAge, index + 1);
    }
  }
  const discountPercent = rateDiscountPercent(pricing.discounts);
  const roomCents = amounts.reduce((sum, cents) => sum + cents, 0);
  const finalCents = pricing.roundDiscountOnTotal
    ? discountedRateAmount(roomCents, discountPercent)
    : amounts.reduce((sum, cents) => sum + discountedRateAmount(cents, discountPercent), 0);
  return { roomCents, discountPercent, discountCents: roomCents - finalCents, finalCents };
}

const weeklyChartDiscounts: Record<MealPlan, number> = { BB: 30, HB: 25, FB: 20 };

export function weeklyChartPricing(rate: Pick<RatePeriod, "mealPlan" | "weeklyPrices" | "maxChildAge">): PackagePricing | undefined {
  const tiers = rate.weeklyPrices;
  const first = tiers?.[0];
  if (!first || !tiers || tiers.length > 21) return;
  const percent = weeklyChartDiscounts[rate.mealPlan];
  const extraAdults = tiers.slice(1).map(({ listCents }, index) => listCents - tiers[index]!.listCents);
  if (extraAdults.some((cents) => cents < 0) || tiers.some(({ listCents, saleCents }) =>
    discountedRateAmount(listCents, percent) !== saleCents)) return;
  return {
    period: { type: "weekly" },
    roomPriceCents: first.listCents,
    guestsIncluded: 1,
    freeChildrenUnder: rate.maxChildAge + 1,
    extraAdults,
    extraChildren: [],
    discounts: [{ reason: rate.mealPlan, percent }],
    roundDiscountOnTotal: true,
  };
}

export function rateDiscountPercent(discounts: readonly { percent: number }[]): number {
  return discounts.reduce((sum, { percent }) => sum + Math.round(percent * 100), 0) / 100;
}

export function discountedRateAmount(cents: number, percent: number): number {
  return cents - Math.round(cents * percent / 100);
}

function supplementAt(prices: readonly number[], index: number): number {
  return prices[Math.min(index, prices.length - 1)] ?? 0;
}

export function findRateIssues(
  periods: readonly RatePeriod[],
  start: string,
  endExclusive: string,
): RateIssue[] {
  const active = periods.filter((period) => period.active);
  const issues: RateIssue[] = [];

  for (const date of enumerateNights(start, endExclusive)) {
    const matches = active.filter(
      (period) => period.start <= date && date < period.endExclusive,
    );
    if (matches.length === 0) issues.push({ type: "gap", date });
    if (matches.length > 1) {
      issues.push({
        type: "overlap",
        date,
        ratePeriodIds: matches.map(({ id }) => id).sort(),
      });
    }
  }

  return issues;
}

export function calculateStayPrice(input: {
  roomId: string;
  planCode: string;
  mealPlan: MealPlan;
  checkIn: string;
  checkOut: string;
  occupancy: Occupancy;
  periods: readonly RatePeriod[];
  roomDiscounts?: readonly RoomDiscount[];
  weeklyStaysOnly?: boolean;
}): PriceSuccess | PriceFailure {
  if (input.weeklyStaysOnly && !isWholeWeekStay(input.checkIn, input.checkOut)) {
    return { ok: false, issues: [{ type: "weekly_stay_required" }] };
  }
  const relevant = input.periods.filter(
    (period) =>
      period.active &&
      period.roomId === input.roomId &&
      period.planCode === input.planCode &&
      period.mealPlan === input.mealPlan &&
      period.start < input.checkOut &&
      input.checkIn < period.endExclusive,
  );
  const issues = findRateIssues(relevant, input.checkIn, input.checkOut);
  if (issues.length > 0) return { ok: false, issues };

  const nightsCount = enumerateNights(input.checkIn, input.checkOut).length;
  const minimumStayViolations = relevant.filter(
    (period) =>
      period.start < input.checkOut &&
      input.checkIn < period.endExclusive &&
      nightsCount < period.minNights,
  );
  if (minimumStayViolations.length > 0) {
    return {
      ok: false,
      issues: minimumStayViolations.map((period) => ({
        type: "min_stay" as const,
        ratePeriodId: period.id,
        requiredNights: period.minNights,
      })),
    };
  }

  const currencies = new Set(relevant.map(({ currency }) => currency));
  if (currencies.size !== 1) {
    throw new Error("A room and plan must use one currency for the whole stay");
  }

  const nights: CalculatedNight[] = [];
  for (const date of enumerateNights(input.checkIn, input.checkOut)) {
    const rate = relevant.find((period) => period.start <= date && date < period.endExclusive);
    if (!rate) throw new Error(`Invariant failed: no rate for ${date}`);

    if (rate.packagePricing || rate.weeklyPrices) {
      const pricing = rate.packagePricing;
      const guests = input.occupancy.adults + input.occupancy.childAges.filter((age) => age > rate.maxChildAge).length;
      const tier = rate.weeklyPrices?.[guests - 1];
      const amounts = pricing
        ? ratePackagePrice(pricing, input.occupancy)
        : tier && { finalCents: tier.saleCents, discountCents: tier.listCents - tier.saleCents };
      if (!amounts) return { ok: false, issues: [{ type: "gap", date }] };
      const unitNights = pricing ? ratePackageNights(pricing.period) : 7;
      const segmentStart = rate.start > input.checkIn ? rate.start : input.checkIn;
      const offset = dateToEpochDay(date) - dateToEpochDay(segmentStart);
      const baseCents = proratedNight(amounts.finalCents, unitNights, offset);
      const rateDiscountCents = proratedNight(amounts.discountCents, unitNights, offset);
      nights.push({ date, ratePeriodId: rate.id, baseCents, extraAdultCents: 0, extraChildCents: 0,
        boardCents: 0, totalCents: baseCents, rateDiscountCents });
      continue;
    }

    const childrenCountedAsAdults = input.occupancy.childAges.filter((age) => age > rate.maxChildAge).length;
    const adults = input.occupancy.adults + childrenCountedAsAdults;
    const children = input.occupancy.childAges.length - childrenCountedAsAdults;
    const extraAdults = Math.max(0, adults - rate.includedAdults);
    const extraChildren = Math.max(
      0,
      children - rate.includedChildren,
    );
    const extraAdultCents = extraAdults * rate.extraAdultCents;
    const extraChildCents = extraChildren * rate.extraChildCents;
    const boardCents =
      adults * rate.boardAdultCents + children * rate.boardChildCents;

    nights.push({
      date,
      ratePeriodId: rate.id,
      baseCents: rate.nightlyBaseCents,
      extraAdultCents,
      extraChildCents,
      boardCents,
      totalCents: rate.nightlyBaseCents + extraAdultCents + extraChildCents + boardCents,
      guestCharges: {
        extraAdult: { guestCount: extraAdults, unitPriceCents: rate.extraAdultCents },
        extraChild: { guestCount: extraChildren, unitPriceCents: rate.extraChildCents },
        boardAdult: { guestCount: adults, unitPriceCents: rate.boardAdultCents },
        boardChild: { guestCount: children, unitPriceCents: rate.boardChildCents },
      },
    });
  }

  const subtotalCents = nights.reduce((sum, night) => sum + night.totalCents, 0);
  // Sum room discounts on the stay price after any tariff-specific discounts.
  let basisPoints = 0;
  let roomDiscountCents = 0;
  const roomDiscountLines = (input.roomDiscounts ?? []).map((discount) => {
    basisPoints += Math.round(discount.percent * 100);
    const cumulativeDiscount = Math.round(subtotalCents * basisPoints / 10_000);
    const amountCents = cumulativeDiscount - roomDiscountCents;
    roomDiscountCents = cumulativeDiscount;
    return { ...discount, amountCents };
  });
  const rateDiscountCents = nights.reduce((sum, night) => sum + (night.rateDiscountCents ?? 0), roomDiscountCents);
  if (roomDiscountCents > 0) {
    // Apportion the stay discount so nightly totals reconcile with the quoted total.
    let cumulativeCents = 0;
    let allocatedCents = 0;
    for (const night of nights) {
      cumulativeCents += night.totalCents;
      const cumulativeDiscount = Math.round(cumulativeCents * basisPoints / 10_000);
      const amountCents = cumulativeDiscount - allocatedCents;
      if (amountCents > 0) {
        night.roomDiscountCents = amountCents;
        night.totalCents -= amountCents;
      }
      allocatedCents = cumulativeDiscount;
    }
  }
  return {
    ok: true,
    price: {
      roomId: input.roomId,
      planCode: input.planCode,
      mealPlan: input.mealPlan,
      currency: relevant[0]?.currency ?? "EUR",
      nights,
      totalCents: subtotalCents - roomDiscountCents,
      ...(roomDiscountLines.length ? { roomDiscountLines } : {}),
      ...(rateDiscountCents > 0 ? { rateDiscountCents } : {}),
    },
  };
}

function proratedNight(cents: number, unitNights: number, offset: number): number {
  return Math.round(cents * (offset + 1) / unitNights) - Math.round(cents * offset / unitNights);
}
