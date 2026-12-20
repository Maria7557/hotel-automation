import type {
  AutomaticOfferRules,
  Hotel,
  Inquiry,
  OfferSettings,
  RateDiscountLine,
  RatePeriod,
  Room,
  RoomDiscountLine,
} from "@hotel/contracts";
import { calculateStayPrice, roomFitsOccupancy, type CalculatedNight, type RateIssue } from "./rates.js";
import { MAX_OFFER_OPTIONS } from "@hotel/contracts";
import { dateToEpochDay, isWholeWeekStay } from "./dates.js";

const DEFAULT_AUTOMATIC_OFFER_OPTIONS = 6;

type DeepReadonly<T> = T extends (...args: never[]) => unknown
  ? T
  : T extends readonly (infer Item)[]
    ? readonly DeepReadonly<Item>[]
    : T extends object
      ? { readonly [Key in keyof T]: DeepReadonly<T[Key]> }
      : T;

export type OfferDraftAttentionReason =
  | "no_matching_room"
  | "meal_plan_unavailable"
  | "missing_rate"
  | "ambiguous_rate"
  | "manual_review";

type OfferDraftIssue = RateIssue | { type: "rate_plan_conflict" | "room_capacity_rule" };

export type OfferDraftOption = {
  roomId: string;
  roomName: string;
  roomSnapshot: {
    nameTranslations?: NonNullable<Room["nameTranslations"]>;
    description: string;
    maxAdults: number;
    maxChildren: number;
    maxGuests: number;
    beds: Room["beds"];
    amenities: string[];
    photos: Room["photos"];
  };
  planCode: string;
  planName: string;
  mealPlan: RatePeriod["mealPlan"];
  currency: string;
  nights: CalculatedNight[];
  totalCents: number;
  rateDiscountCents?: number;
  roomDiscountLines?: RoomDiscountLine[];
  rateDiscountLines?: RateDiscountLine[];
};

export type OfferDraft = DeepReadonly<{
  inquiryId: string;
  hotelSnapshot: {
    id: string;
    name: string;
    description: string;
    currency: string;
    locale: string;
    timezone: string;
    logoUrl: string | null;
    websiteUrl: string | null;
    photos: Hotel["photos"];
  };
  guestSnapshot: {
    name: string;
    language: string;
    checkIn: string;
    checkOut: string;
    occupancy: Inquiry["occupancy"];
    mealPlan: Inquiry["mealPlan"];
  };
  options: OfferDraftOption[];
}>;

export type BuildOfferDraftResult =
  | { readonly ok: true; readonly draft: OfferDraft }
  | {
      readonly ok: false;
      readonly attentionReason: OfferDraftAttentionReason;
      readonly issues: readonly DeepReadonly<OfferDraftIssue>[];
    };

export type RoomCapacityPreference = { rule: AutomaticOfferRules["roomCapacity"]; requestDate: string };

function roomCapacityPriority(emptyPlaces: number, checkIn: string, preference: RoomCapacityPreference) {
  if (emptyPlaces < 0) return undefined;
  if (emptyPlaces === 0) return 1;
  const { rule, requestDate } = preference;
  if (!rule.enabled) return 2;
  const daysBeforeArrival = dateToEpochDay(checkIn) - dateToEpochDay(requestDate);
  if (daysBeforeArrival < rule.minDaysBeforeCheckIn) return undefined;

  let maxEmptyPlaces = rule.maxEmptyPlaces;
  let nearestCutoff = Infinity;
  for (const shortArrival of rule.shortArrivalRules) {
    if (shortArrival.daysBeforeArrival >= daysBeforeArrival && shortArrival.daysBeforeArrival < nearestCutoff) {
      nearestCutoff = shortArrival.daysBeforeArrival;
      maxEmptyPlaces = shortArrival.maxEmptyPlaces;
    }
  }
  return emptyPlaces <= maxEmptyPlaces ? 2 : undefined;
}

export type BuildOfferDraftInput = {
  readonly hotel: Hotel;
  readonly rooms: readonly Room[];
  readonly ratePeriods: readonly RatePeriod[];
  readonly inquiry: Inquiry;
  readonly maxOptions?: number;
  readonly selectPreferredRoom?: boolean;
  readonly multiCategoryOffer?: OfferSettings["multiCategoryOffer"];
  readonly weeklyStaysOnly?: boolean;
  readonly capacityRule?: RoomCapacityPreference | undefined;
};

type Candidate = {
  option: OfferDraftOption;
  capacityPriority: number;
  spareCapacity: number;
  bookingPreference: number;
  category: Room["category"];
};

function deepFreeze<T>(value: T): DeepReadonly<T> {
  if (value !== null && typeof value === "object" && !Object.isFrozen(value)) {
    Object.freeze(value);
    for (const child of Object.values(value)) deepFreeze(child);
  }
  return value as DeepReadonly<T>;
}

function compareText(left: string, right: string): number {
  return left < right ? -1 : left > right ? 1 : 0;
}

function candidateOrder(left: Candidate, right: Candidate): number {
  return (
    left.spareCapacity - right.spareCapacity ||
    left.option.totalCents - right.option.totalCents ||
    compareText(left.option.roomName, right.option.roomName) ||
    compareText(left.option.roomId, right.option.roomId) ||
    compareText(left.option.planCode, right.option.planCode)
  );
}

export function buildOfferDraft(input: BuildOfferDraftInput): BuildOfferDraftResult {
  if (input.weeklyStaysOnly && !isWholeWeekStay(input.inquiry.checkIn, input.inquiry.checkOut)) {
    return deepFreeze({ ok: false as const, attentionReason: "manual_review" as const, issues: [{ type: "weekly_stay_required" as const }] });
  }
  const categoryLimit = input.selectPreferredRoom && input.multiCategoryOffer?.enabled ? input.multiCategoryOffer.maxOptions : undefined;
  const optionLimit = input.selectPreferredRoom ? categoryLimit ?? 1
    : Math.max(1, Math.min(MAX_OFFER_OPTIONS, input.maxOptions ?? DEFAULT_AUTOMATIC_OFFER_OPTIONS));
  const guestCount =
    input.inquiry.occupancy.adults + input.inquiry.occupancy.childAges.length;
  const fittingRooms = input.rooms.filter(
    (room) =>
      room.hotelId === input.hotel.id &&
      input.inquiry.hotelId === input.hotel.id &&
      roomFitsOccupancy(room, input.inquiry.occupancy),
  );

  if (fittingRooms.length === 0) {
    return deepFreeze({
      ok: false as const,
      attentionReason: "no_matching_room" as const,
      issues: [],
    });
  }

  const suitableRooms = fittingRooms.flatMap((room) => {
    const capacityPriority = input.capacityRule
      ? roomCapacityPriority(room.maxGuests - guestCount, input.inquiry.checkIn, input.capacityRule) : 1;
    return capacityPriority === undefined ? [] : [{ room, capacityPriority }];
  });
  if (!suitableRooms.length) {
    return deepFreeze({
      ok: false as const, attentionReason: "no_matching_room" as const, issues: [{ type: "room_capacity_rule" as const }],
    });
  }

  if (!input.ratePeriods.some((period) => period.active && period.hotelId === input.hotel.id &&
    period.mealPlan === input.inquiry.mealPlan && suitableRooms.some(({ room }) => room.id === period.roomId))) {
    return deepFreeze({ ok: false as const, attentionReason: "meal_plan_unavailable" as const, issues: [] });
  }

  const candidates: Candidate[] = [];
  const failedIssues: OfferDraftIssue[] = [];

  for (const { room, capacityPriority } of suitableRooms) {
    const roomRates = input.ratePeriods.filter(
      (period) =>
        period.active &&
        period.hotelId === input.hotel.id &&
        period.roomId === room.id &&
        period.mealPlan === input.inquiry.mealPlan &&
        period.start < input.inquiry.checkOut &&
        input.inquiry.checkIn < period.endExclusive,
    );
    const planCodes = [...new Set(roomRates.map(({ planCode }) => planCode))].sort(
      compareText,
    );

    for (const planCode of planCodes) {
      const stayRates = roomRates
        .filter((period) => period.planCode === planCode)
        .sort(
          (left, right) =>
            compareText(left.start, right.start) || compareText(left.id, right.id),
        );
      // The inventory API saves rates in EUR. Protect quotes against legacy currency mismatches.
      if (stayRates.some(({ currency }) => currency !== input.hotel.currency)) {
        failedIssues.push({ type: "rate_plan_conflict" });
        continue;
      }

      const calculation = calculateStayPrice({
        roomId: room.id,
        planCode,
        mealPlan: input.inquiry.mealPlan,
        checkIn: input.inquiry.checkIn,
        checkOut: input.inquiry.checkOut,
        occupancy: input.inquiry.occupancy,
        periods: stayRates,
        roomDiscounts: room.rateDiscounts ?? [],
      });
      if (!calculation.ok) {
        failedIssues.push(...calculation.issues);
        continue;
      }

      const metadata = stayRates[0];
      if (!metadata) continue;
      candidates.push({
        capacityPriority,
        spareCapacity: room.maxGuests - guestCount,
        bookingPreference: room.bookingPreference,
        category: room.category,
        option: {
          roomId: room.id,
          roomName: room.name,
          roomSnapshot: {
            ...(room.nameTranslations ? { nameTranslations: { ...room.nameTranslations } } : {}),
            description: room.description,
            maxAdults: room.maxAdults,
            maxChildren: room.maxChildren,
            maxGuests: room.maxGuests,
            beds: room.beds.map((bed) => ({ ...bed })),
            amenities: [...room.amenities],
            photos: room.photos.map((photo) => ({ ...photo })),
          },
          planCode,
          planName: metadata.planName,
          mealPlan: metadata.mealPlan,
          currency: calculation.price.currency,
          nights: calculation.price.nights.map((night) => ({ ...night })),
          totalCents: calculation.price.totalCents,
          ...(calculation.price.rateDiscountLines ? { rateDiscountLines: calculation.price.rateDiscountLines } : {}),
          ...(calculation.price.roomDiscountLines ? { roomDiscountLines: calculation.price.roomDiscountLines } : {}),
          ...(calculation.price.rateDiscountCents === undefined ? {} : { rateDiscountCents: calculation.price.rateDiscountCents }),
        },
      });
    }
  }

  if (candidates.length === 0) {
    const hasRateConflict = failedIssues.some(({ type }) => type === "overlap" || type === "rate_plan_conflict");
    return deepFreeze({
      ok: false as const,
      attentionReason:
        hasRateConflict
          ? ("ambiguous_rate" as const)
          : ("missing_rate" as const),
      issues: failedIssues,
    });
  }

  candidates.sort((left, right) => left.capacityPriority - right.capacityPriority ||
    (input.selectPreferredRoom ? right.bookingPreference - left.bookingPreference : 0) || candidateOrder(left, right));
  const categories = new Set<Room["category"]>();
  const options = candidates
    .filter(({ capacityPriority, category }) => {
      if (capacityPriority !== candidates[0]!.capacityPriority) return false;
      if (categoryLimit === undefined) return true;
      if (categories.has(category)) return false;
      categories.add(category);
      return true;
    })
    .slice(0, optionLimit)
    .map(({ option }) => option);

  return deepFreeze({
    ok: true as const,
    draft: {
      inquiryId: input.inquiry.id,
      hotelSnapshot: {
        id: input.hotel.id,
        name: input.hotel.name,
        description: input.hotel.description,
        currency: input.hotel.currency,
        locale: input.hotel.locale,
        timezone: input.hotel.timezone,
        logoUrl: input.hotel.logoUrl,
        websiteUrl: input.hotel.websiteUrl,
        photos: input.hotel.photos.map((photo) => ({ ...photo })),
      },
      guestSnapshot: {
        name: input.inquiry.guest.name,
        language: input.inquiry.guest.language,
        checkIn: input.inquiry.checkIn,
        checkOut: input.inquiry.checkOut,
        occupancy: {
          adults: input.inquiry.occupancy.adults,
          childAges: [...input.inquiry.occupancy.childAges],
        },
        mealPlan: input.inquiry.mealPlan,
      },
      options,
    },
  });
}
