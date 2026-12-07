import { paymentAvailabilitySettingsSchema, type OfferQuote, type PaymentAvailabilitySettings } from "@hotel/contracts";

export function paymentAvailabilityFromStorage(settings: { paymentAvailability?: unknown } | null | undefined) {
  const parsed = paymentAvailabilitySettingsSchema.safeParse(settings?.paymentAvailability ?? {});
  return parsed.success ? parsed.data : paymentAvailabilitySettingsSchema.parse({});
}

export function matchesPaymentAvailability(rule: PaymentAvailabilitySettings, offer: OfferQuote, today: string) {
  if (!rule.enabled || !rule.checkInFrom || !rule.checkOutBy || !rule.roomIds.includes(offer.roomId)) return false;
  if (offer.checkIn < today || offer.checkIn < rule.checkInFrom || offer.checkOut > rule.checkOutBy) return false;
  const nights = (Date.parse(offer.checkOut) - Date.parse(offer.checkIn)) / 86_400_000;
  const guests = offer.occupancy.adults + offer.occupancy.childAges.length;
  return offer.pricingSource === "rates" && offer.depositCents > 0
    && (rule.minNights === null || nights >= rule.minNights)
    && (rule.maxNights === null || nights <= rule.maxNights)
    && (rule.maxGuests === null || guests <= rule.maxGuests)
    && (!rule.mealPlans.length || rule.mealPlans.includes(offer.mealPlan));
}

export function hotelDate(now: Date, timeZone: string) {
  const parts = new Intl.DateTimeFormat("en-US", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(now);
  return ["year", "month", "day"].map((kind) => parts.find(({ type }) => type === kind)?.value).join("-");
}
