import { z } from "zod";
import { dateRangeSchema, isoDateSchema } from "./common.js";
import type { RatePeriod, Room, RoomNameTranslations } from "./entities.js";
import type { ReservationOffer } from "./offers.js";

const calendarRange = dateRangeSchema.strict().refine(({ start }) => start >= "0100-01-01");
const withinDays = (days: number) => ({ start, endExclusive }: CalendarRange) =>
  Date.parse(endExclusive) - Date.parse(start) <= days * 86_400_000;

export type CalendarRange = z.infer<typeof calendarRange>;
// Four consecutive calendar months can span up to 123 nights.
export const maxCalendarNights = 123;
export const calendarQuerySchema = calendarRange.safeExtend({
  near: isoDateSchema.refine((date) => date >= "0100-01-01" && date <= "9999-12-30").optional(),
}).refine(withinDays(maxCalendarNights));
export type CalendarQuery = z.infer<typeof calendarQuerySchema>;
export const availabilityQuerySchema = calendarQuerySchema;

// A null count removes a limit or releases the block on an individual room.
export const availabilityUpdateSchema = calendarRange.safeExtend({
  roomId: z.uuid(),
  roomUnitId: z.uuid().optional(),
  availableCount: z.int32().nonnegative().nullable(),
}).refine(withinDays(366)).refine(({ roomUnitId, availableCount }) =>
  !roomUnitId || availableCount === null || availableCount === 0);
export type AvailabilityUpdate = z.infer<typeof availabilityUpdateSchema>;

export type CalendarRatePeriod = Pick<RatePeriod,
  "roomId" | "planCode" | "mealPlan" | "start" | "endExclusive" | "currency" | "nightlyBaseCents" |
  "includedAdults" | "includedChildren" | "extraAdultCents" | "extraChildCents" | "boardAdultCents" |
  "boardChildCents" | "maxChildAge" | "weeklyPrices" | "packagePricing">;

export type AvailabilityRoom = Pick<Room, "name" | "nameTranslations" | "roomCount" | "maxAdults" | "maxChildren" | "maxGuests" | "beds" | "amenities"> & {
  roomId: string;
  bookingPreference?: Room["bookingPreference"];
  units: Array<{ id: string; number: string }>;
  ratePeriods?: CalendarRatePeriod[];
  rateDiscounts?: Room["rateDiscounts"];
  nights: Array<{
    date: string; available: number; reserved: number; limit: number | null; blockedUnitIds: string[];
    reservedUnitIds?: string[];
    hasRate?: boolean; nightlyRate?: { amountCents: number; currency: string };
  }>;
};

export type StayPricing = Pick<ReservationOffer, "totalCents" | "currency" | "nights" | "accommodationCents" |
  "extras" | "discountPercent" | "discountCents" | "rateDiscountCents" | "rateDiscountLines" | "roomDiscountLines" | "depositCents"> & {
  depositPaidCents: number | null;
  depositPaidAt: string | null;
  bankTransferRequestedAt: string | null;
  nexiRequestedAt: string | null;
};

export type ScheduledStay = {
  id: string;
  reservationNumber: string;
  guestName: string;
  roomId?: string | null;
  roomName: string | null;
  roomNameTranslations?: RoomNameTranslations;
  categoryRoomNumbers?: string[];
  assignedRoomNumber?: string;
  checkIn: string;
  checkOut: string;
  guestCounts?: { adults: number; children: number };
  pricing: StayPricing | null;
};

export type ReservationSchedule = {
  stays: ScheduledStay[];
  roomCapacity: number;
  nearestDay?: string | null;
};
