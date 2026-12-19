import type { AvailabilityRoom, CalendarRange, HotelWeekday, RatePeriod } from "@hotel/contracts";
import { dateToEpochDay, epochDayToDate } from "@hotel/domain";
import { MAX_OFFER_STAY_NIGHTS } from "./reservation-offer-pricing.js";

export type Stay = { checkIn: string; checkOut: string };
export type AlternativeRule = "weekdays" | "availability" | "duration";

export function availableRoomIds(availability: AvailabilityRoom[], offset: number, nights: number) {
  return new Set(availability.filter((room) => {
    const stay = room.nights.slice(offset, offset + nights);
    return stay.length === nights && stay.every((night) => night.available > 0);
  }).map((room) => room.roomId));
}

function weekday(day: number): HotelWeekday {
  return new Date(day * 86_400_000).getUTCDay() as HotelWeekday;
}

export function allowedStayWeekdays({ checkIn, checkOut }: Stay, days: readonly HotelWeekday[]) {
  return days.includes(weekday(dateToEpochDay(checkIn))) && days.includes(weekday(dateToEpochDay(checkOut)));
}

type DatePair = readonly [start: number, end: number];

function weekdayCandidates(start: number, end: number, days: readonly HotelWeekday[]): DatePair[] {
  const nearby = (day: number) => Array.from({ length: 15 }, (_, offset) => day + offset - 7)
    .filter((candidate) => days.includes(weekday(candidate)));
  return nearby(start).flatMap((arrival) => nearby(end).map((departure) => [arrival, departure] as const))
    .sort(([a, b], [c, d]) => Math.abs(a - start) + Math.abs(b - end) - Math.abs(c - start) - Math.abs(d - end) ||
      Math.abs(b - a - (end - start)) - Math.abs(d - c - (end - start)) || a - c || b - d);
}

function durationCandidates(start: number, end: number, rates: readonly RatePeriod[], weeklyOnly: boolean): DatePair[] {
  const nights = end - start;
  const lengths = new Set<number>();
  if (weeklyOnly) {
    lengths.add(7 * Math.floor(nights / 7));
    lengths.add(7 * Math.ceil(nights / 7));
  }
  for (const rate of rates) {
    const rateStart = dateToEpochDay(rate.start);
    const rateEnd = dateToEpochDay(rate.endExclusive);
    if (rateEnd <= start || rateStart >= start + MAX_OFFER_STAY_NIGHTS) continue;
    // Extending can satisfy a minimum. Shortening before a rate starts can avoid its minimum.
    lengths.add(weeklyOnly ? 7 * Math.ceil(rate.minNights / 7) : rate.minNights);
    if (rateStart > start && rateStart < end && nights < rate.minNights) {
      const beforeRate = rateStart - start;
      lengths.add(weeklyOnly ? 7 * Math.floor(beforeRate / 7) : beforeRate);
    }
  }
  lengths.delete(nights);
  return [...lengths]
    .sort((a, b) => Math.abs(a - nights) - Math.abs(b - nights) || b - a)
    .map((length) => [start, start + length] as const);
}

export async function findAlternativeStays<T>(
  requested: Stay,
  rule: AlternativeRule,
  { today, days, rates, weeklyOnly }: {
    today: string;
    days: readonly HotelWeekday[];
    rates: readonly RatePeriod[];
    weeklyOnly: boolean;
  },
  availabilityFor: (range: CalendarRange) => Promise<AvailabilityRoom[]>,
  quote: (stay: Stay, inventory: AvailabilityRoom[], offset: number, nights: number) => T | undefined,
): Promise<T[]> {
  const start = dateToEpochDay(requested.checkIn);
  const end = dateToEpochDay(requested.checkOut);
  const nights = end - start;
  const firstBookable = dateToEpochDay(today);
  const valid = ([arrival, departure]: DatePair) =>
    arrival >= firstBookable && departure > arrival && departure - arrival <= MAX_OFFER_STAY_NIGHTS &&
    (!weeklyOnly || (departure - arrival) % 7 === 0) &&
    days.includes(weekday(arrival)) && days.includes(weekday(departure));

  const evaluate = ([arrival, departure]: DatePair, inventory: AvailabilityRoom[], inventoryStart: number) =>
    quote({ checkIn: epochDayToDate(arrival), checkOut: epochDayToDate(departure) },
      inventory, arrival - inventoryStart, departure - arrival);

  if (rule !== "availability") {
    const candidates = (rule === "weekdays" ? weekdayCandidates(start, end, days) : durationCandidates(start, end, rates, weeklyOnly))
      .filter(valid);
    if (!candidates.length) return [];
    const first = Math.min(...candidates.map(([arrival]) => arrival));
    const last = Math.max(...candidates.map(([, departure]) => departure));
    const inventory = await availabilityFor({ start: epochDayToDate(first), endExclusive: epochDayToDate(last) });
    const matches: T[] = [];
    const limit = rule === "weekdays" ? 1 : 2;
    for (const candidate of candidates) {
      const match = evaluate(candidate, inventory, first);
      if (match !== undefined) matches.push(match);
      if (matches.length === limit) break;
    }
    return matches;
  }

  // Merge rate spans so each possible arrival is checked once, even across long gaps between seasons.
  const spans: Array<{ start: number; end: number }> = [];
  for (const rate of [...rates].sort((a, b) => a.start.localeCompare(b.start))) {
    const rateStart = dateToEpochDay(rate.start);
    const rateEnd = dateToEpochDay(rate.endExclusive);
    const last = spans.at(-1);
    if (last && rateStart <= last.end) last.end = Math.max(last.end, rateEnd);
    else spans.push({ start: rateStart, end: rateEnd });
  }

  async function closest(direction: -1 | 1) {
    for (const span of direction === -1 ? [...spans].reverse() : spans) {
      const first = Math.max(span.start, direction === 1 ? Math.max(firstBookable, end) : firstBookable);
      const last = Math.min(span.end, direction === -1 ? start : span.end) - nights;
      for (let day = direction === -1 ? last : first; day >= first && day <= last;) {
        const batchStart = direction === -1 ? Math.max(first, day - 59) : day;
        const batchEnd = direction === 1 ? Math.min(last, day + 59) : day;
        const inventory = await availabilityFor({ start: epochDayToDate(batchStart), endExclusive: epochDayToDate(batchEnd + nights) });
        for (; day >= batchStart && day <= batchEnd; day += direction) {
          const candidate = [day, day + nights] as const;
          if (!valid(candidate)) continue;
          const match = evaluate(candidate, inventory, batchStart);
          if (match !== undefined) return match;
        }
      }
    }
    return undefined;
  }

  if (!days.length) return [];
  const alternatives = await Promise.all([closest(-1), closest(1)]);
  return alternatives.flatMap((match) => match === undefined ? [] : [match]);
}
