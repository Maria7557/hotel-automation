import type { CalendarRatePeriod, MealPlan, Occupancy, OfferNight, PackagePricing, RateDiscountLine, RatePeriod, Room, RoomDiscount, RoomDiscountLine } from "@hotel/contracts";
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
  rateDiscountLines?: RateDiscountLine[];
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
  const { maxChildAge } = room;
  return room.active &&
    roomFitsGuestCounts(room, occupancy.adults, occupancy.childAges.length) &&
    (maxChildAge == null || occupancy.childAges.every((age) => age <= maxChildAge));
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
  const roomCents = amounts.reduce((sum, cents) => sum + cents, 0);
  const balances = pricing.roundDiscountOnTotal ? [roomCents] : amounts;
  const discountLines = pricing.discounts.map((discount): RateDiscountLine => {
    let amountCents = 0;
    for (const [index, balance] of balances.entries()) {
      const remaining = discountedRateAmount(balance, discount.percent);
      balances[index] = remaining;
      amountCents += balance - remaining;
    }
    return { ...discount, amountCents };
  });
  const finalCents = balances.reduce((sum, cents) => sum + cents, 0);
  return { roomCents, discountLines, discountCents: roomCents - finalCents, finalCents };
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

export function applyRateDiscounts(cents: number, discounts: readonly { percent: number }[]): number {
  return discounts.reduce((balance, { percent }) => discountedRateAmount(balance, percent), cents);
}

export function discountedRateAmount(cents: number, percent: number): number {
  return cents - Math.round(cents * percent / 100);
}

function supplementAt(prices: readonly number[], index: number): number {
  return prices[Math.min(index, prices.length - 1)] ?? 0;
}

function billableAdults(rate: Pick<RatePeriod, "maxChildAge">, occupancy: Occupancy) {
  return occupancy.adults + occupancy.childAges.filter((age) => age > rate.maxChildAge).length;
}

function dailyRateAmounts(rate: CalendarRatePeriod, occupancy: Occupancy) {
  const adults = billableAdults(rate, occupancy);
  const children = occupancy.adults + occupancy.childAges.length - adults;
  const extraAdults = Math.max(0, adults - rate.includedAdults);
  const extraChildren = Math.max(0, children - rate.includedChildren);
  const extraAdultCents = extraAdults * rate.extraAdultCents;
  const extraChildCents = extraChildren * rate.extraChildCents;
  const boardCents = adults * rate.boardAdultCents + children * rate.boardChildCents;
  return {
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
  };
}

function calendarRateAmount(rate: CalendarRatePeriod, occupancy: Occupancy, discounts: readonly RoomDiscount[]) {
  const pricing = rate.packagePricing;
  if (pricing) {
    const nights = ratePackageNights(pricing.period);
    const cents = applyRateDiscounts(ratePackagePrice(pricing, occupancy).finalCents, discounts);
    return nights === 7 ? { cents, weekly: true } : { cents: Math.round(cents / nights), weekly: false };
  }
  if (rate.weeklyPrices) {
    const tier = rate.weeklyPrices[billableAdults(rate, occupancy) - 1];
    return { cents: tier && applyRateDiscounts(tier.saleCents, discounts), weekly: true };
  }
  return { cents: applyRateDiscounts(dailyRateAmounts(rate, occupancy).totalCents, discounts), weekly: false };
}

export type CalendarBoardPrice = { board: MealPlan; currency: string; cents: number | undefined; weekly: boolean };

function calendarRatesOnDate(
  date: string, rates: readonly CalendarRatePeriod[], mealPlans: readonly MealPlan[],
  occupancy: Occupancy, discounts: readonly RoomDiscount[],
): CalendarBoardPrice[] {
  const byBoard = new Map<MealPlan, CalendarRatePeriod>();
  for (const rate of rates) {
    if (date < rate.start || date >= rate.endExclusive) continue;
    const prior = byBoard.get(rate.mealPlan);
    if (!prior || (prior.planCode !== "standard" && (rate.planCode === "standard" || rate.planCode < prior.planCode))) {
      byBoard.set(rate.mealPlan, rate);
    }
  }
  return mealPlans.map((board) => {
    const rate = byBoard.get(board);
    const amount = rate ? calendarRateAmount(rate, occupancy, discounts) : { cents: undefined, weekly: false };
    return { board, currency: rate?.currency ?? "EUR", ...amount };
  });
}

export function calendarRatesByDate(
  dates: readonly string[], rates: readonly CalendarRatePeriod[], mealPlans: readonly MealPlan[],
  occupancy: Occupancy, discounts: readonly RoomDiscount[] = [], weekStartsOn: 0 | 1 = 0,
) {
  const weeklyDates = new Map<string, string[]>();
  const pricedDates = dates.map((date) => {
    const day = dateToEpochDay(date);
    const weekday = new Date(date + "T00:00:00Z").getUTCDay();
    const week = day - (weekday + 7 - weekStartsOn) % 7;
    const prices = calendarRatesOnDate(date, rates, mealPlans, occupancy, discounts).map((price) => {
      const { board, currency, cents, weekly } = price;
      if (!weekly || cents === undefined) return { price };
      const key = `${week}:${board}:${currency}:${cents}`;
      const matches = weeklyDates.get(key);
      if (matches) matches.push(date);
      else weeklyDates.set(key, [date]);
      return { price, key };
    });
    return { date, prices };
  });
  const weeklyMidpoints = new Map([...weeklyDates].map(([key, matches]) =>
    [key, matches[Math.floor((matches.length - 1) / 2)]]));
  return new Map(pricedDates.map(({ date, prices }) => [date,
    prices.filter(({ key }) => key === undefined || weeklyMidpoints.get(key) === date).map(({ price }) => price),
  ]));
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
  const rateDiscountGroups = new Map<string, RateDiscountLine[]>();
  for (const date of enumerateNights(input.checkIn, input.checkOut)) {
    const rate = relevant.find((period) => period.start <= date && date < period.endExclusive);
    if (!rate) throw new Error(`Invariant failed: no rate for ${date}`);

    if (rate.packagePricing || rate.weeklyPrices) {
      const pricing = rate.packagePricing;
      const tier = rate.weeklyPrices?.[billableAdults(rate, input.occupancy) - 1];
      const chartPercent = weeklyChartDiscounts[rate.mealPlan];
      const amounts = pricing ? ratePackagePrice(pricing, input.occupancy) : tier && {
        finalCents: tier.saleCents,
        discountCents: tier.listCents - tier.saleCents,
        discountLines: discountedRateAmount(tier.listCents, chartPercent) === tier.saleCents
          ? [{ reason: rate.mealPlan, percent: chartPercent, amountCents: tier.listCents - tier.saleCents }] : [],
      };
      if (!amounts) return { ok: false, issues: [{ type: "gap", date }] };
      const unitNights = pricing ? ratePackageNights(pricing.period) : 7;
      const segmentStart = rate.start > input.checkIn ? rate.start : input.checkIn;
      const offset = dateToEpochDay(date) - dateToEpochDay(segmentStart);
      const baseCents = proratedNight(amounts.finalCents, unitNights, offset);
      const { discountLines } = amounts;
      let rateDiscountCents = 0;
      if (discountLines.length > 0) {
        const definitions = discountLines.map(({ reason, percent }) => ({ reason, percent }));
        const key = JSON.stringify(definitions);
        const lines = rateDiscountGroups.get(key) ?? definitions.map((discount) => ({ ...discount, amountCents: 0 }));
        for (const [index, { amountCents }] of discountLines.entries()) {
          const prorated = proratedNight(amountCents, unitNights, offset);
          lines[index]!.amountCents += prorated;
          rateDiscountCents += prorated;
        }
        rateDiscountGroups.set(key, lines);
      } else {
        rateDiscountCents = proratedNight(amounts.discountCents, unitNights, offset);
      }
      nights.push({ date, ratePeriodId: rate.id, baseCents, extraAdultCents: 0, extraChildCents: 0,
        boardCents: 0, totalCents: baseCents, rateDiscountCents });
      continue;
    }

    nights.push({ date, ratePeriodId: rate.id, ...dailyRateAmounts(rate, input.occupancy) });
  }

  const subtotalCents = nights.reduce((sum, night) => sum + night.totalCents, 0);
  let remainingCents = subtotalCents;
  const roomDiscountLines = (input.roomDiscounts ?? []).map((discount) => {
    const nextCents = discountedRateAmount(remainingCents, discount.percent);
    const amountCents = remainingCents - nextCents;
    remainingCents = nextCents;
    return { ...discount, amountCents };
  });
  const roomDiscountCents = subtotalCents - remainingCents;
  const rateDiscountLines = [...rateDiscountGroups.values()].flat();
  const rateDiscountCents = nights.reduce((sum, night) => sum + (night.rateDiscountCents ?? 0), roomDiscountCents);
  if (roomDiscountCents > 0) {
    // Apportion the stay discount so nightly totals reconcile with the quoted total.
    let cumulativeCents = 0;
    let allocatedCents = 0;
    for (const night of nights) {
      cumulativeCents += night.totalCents;
      const cumulativeDiscount = Math.round(cumulativeCents / subtotalCents * roomDiscountCents);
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
      totalCents: remainingCents,
      ...(rateDiscountLines.length ? { rateDiscountLines } : {}),
      ...(roomDiscountLines.length ? { roomDiscountLines } : {}),
      ...(rateDiscountCents > 0 ? { rateDiscountCents } : {}),
    },
  };
}

function proratedNight(cents: number, unitNights: number, offset: number): number {
  return Math.round(cents * (offset + 1) / unitNights) - Math.round(cents * offset / unitNights);
}
