import type { AvailabilityRoom, CalendarRange } from "@hotel/contracts";
import { buildOfferDraft, dateToEpochDay, epochDayToDate, type BuildOfferDraftInput, type OfferDraft } from "@hotel/domain";

export function availableRoomIds(availability: AvailabilityRoom[], offset: number, nights: number) {
  return new Set(availability.filter((room) => {
    const stay = room.nights.slice(offset, offset + nights);
    return stay.length === nights && stay.every((night) => night.available > 0);
  }).map((room) => room.roomId));
}

export async function closestAlternativeStays(
  input: BuildOfferDraftInput,
  today: string,
  availabilityFor: (range: CalendarRange) => Promise<AvailabilityRoom[]>,
): Promise<OfferDraft[]> {
  const requestedStart = dateToEpochDay(input.inquiry.checkIn);
  const requestedEnd = dateToEpochDay(input.inquiry.checkOut);
  const nights = requestedEnd - requestedStart;
  const firstBookable = dateToEpochDay(today);
  const roomIds = new Set(input.rooms.map(({ id }) => id));
  // Only check arrivals covered by a relevant rate. Merge overlapping spans so
  // each arrival is visited once, including hotels with long gaps between seasons.
  const spans: Array<{ start: number; end: number }> = [];
  for (const rate of input.ratePeriods.filter((rate) => rate.active && roomIds.has(rate.roomId) &&
    rate.mealPlan === input.inquiry.mealPlan && rate.currency === input.hotel.currency).sort((a, b) => a.start.localeCompare(b.start))) {
    const start = dateToEpochDay(rate.start);
    const end = dateToEpochDay(rate.endExclusive);
    const last = spans.at(-1);
    if (last && start <= last.end) last.end = Math.max(last.end, end);
    else spans.push({ start, end });
  }

  async function closest(direction: -1 | 1) {
    for (const { start, end } of direction === -1 ? [...spans].reverse() : spans) {
      const first = Math.max(start, direction === 1 ? Math.max(firstBookable, requestedEnd) : firstBookable);
      const last = direction === -1 ? Math.min(end - 1, requestedStart - nights) : end - 1;
      for (let day = direction === -1 ? last : first; day >= first && day <= last;) {
        const batchStart = direction === -1 ? Math.max(first, day - 59) : day;
        const batchEnd = direction === 1 ? Math.min(last, day + 59) : day;
        const inventory = await availabilityFor({ start: epochDayToDate(batchStart), endExclusive: epochDayToDate(batchEnd + nights) });
        for (; day >= batchStart && day <= batchEnd; day += direction) {
          const ids = availableRoomIds(inventory, day - batchStart, nights);
          if (!ids.size) continue;
          const result = buildOfferDraft({ ...input, selectPreferredRoom: true,
            rooms: input.rooms.filter(({ id }) => ids.has(id)),
            inquiry: { ...input.inquiry, checkIn: epochDayToDate(day), checkOut: epochDayToDate(day + nights) },
          });
          if (result.ok) return result.draft;
        }
      }
    }
    return null;
  }

  const alternatives = await Promise.all([closest(-1), closest(1)]);
  return alternatives.filter((draft) => draft !== null);
}
