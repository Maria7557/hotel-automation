import { currencySchema, isoDateSchema, mealPlanSchema, nonNegativeCentsSchema, occupancySchema, offerExtraLineSchema, offerNightSchema, rateDiscountLinesSchema, roomDiscountLinesSchema, type StayPricing } from "@hotel/contracts";
import { z } from "zod";
import { AppError } from "./errors.js";
import type { DepositPayment } from "../repositories/types.js";

const staySchema = z.object({ roomId: z.string().optional(), roomUnitId: z.uuid().optional(),
  checkIn: isoDateSchema, checkOut: isoDateSchema, occupancy: occupancySchema, mealPlan: mealPlanSchema })
  .refine(({ checkIn, checkOut }) => checkIn < checkOut);

export function acceptedStay(snapshot: Record<string, unknown>, index: number) {
  const option: unknown = Array.isArray(snapshot.options) ? snapshot.options[index] : null;
  const parsed = staySchema.safeParse(option);
  return parsed.success ? parsed.data : null;
}

const bookingOptionSchema = z.object({
  roomId: z.uuid(), roomUnitId: z.uuid().optional(), checkIn: isoDateSchema.optional(), checkOut: isoDateSchema.optional(),
  occupancy: occupancySchema.optional(), mealPlan: mealPlanSchema.or(z.literal("breakfast").transform(() => "BB" as const)).optional(),
});

export function staffBookingStay(snapshot: Record<string, unknown>, index: number) {
  const option = bookingOptionSchema.safeParse(Array.isArray(snapshot.options) ? snapshot.options[index] : null);
  if (!option.success) return null;
  const guest = bookingOptionSchema.omit({ roomId: true, roomUnitId: true }).safeParse(snapshot.guestSnapshot).data;
  const stay = staySchema.safeParse({ ...guest, ...option.data }).data;
  return stay ? { ...stay, roomId: option.data.roomId } : null;
}

type StayDeposit = Pick<DepositPayment, "amountCents" | "currency" | "paidAt" | "bankRequestedAt" | "nexiRequestedAt">;

export function depositSummary(payment: StayDeposit | null | undefined, currency: string | undefined) {
  return {
    depositPaidCents: payment?.paidAt && payment.currency === currency ? payment.amountCents : null,
    depositPaidAt: payment?.paidAt?.toISOString() ?? null,
    bankTransferRequestedAt: payment?.bankRequestedAt?.toISOString() ?? null,
    nexiRequestedAt: payment?.nexiRequestedAt?.toISOString() ?? null,
  };
}

const offerNightsSchema = z.array(offerNightSchema);

// Keep the schedule and reservation details on the same saved charges. Only
// project pricing fields from the accepted option, never the whole snapshot.
export function offerPriceFields(option: Record<string, unknown>, totalCents: number) {
  const nights = offerNightsSchema.safeParse(option.nights);
  const rateDiscountLines = rateDiscountLinesSchema.safeParse(option.rateDiscountLines);
  const roomDiscountLines = roomDiscountLinesSchema.safeParse(option.roomDiscountLines);
  const extras = Array.isArray(option.extras) ? option.extras.flatMap((extra) => {
    const parsed = offerExtraLineSchema.safeParse(extra);
    return parsed.success ? [parsed.data] : [];
  }) : [];
  return {
    ...(nights.success ? { nights: nights.data } : {}),
    ...(rateDiscountLines.success ? { rateDiscountLines: rateDiscountLines.data } : {}),
    ...(roomDiscountLines.success ? { roomDiscountLines: roomDiscountLines.data } : {}),
    accommodationCents: typeof option.accommodationCents === "number" ? option.accommodationCents : totalCents,
    extras, discountPercent: typeof option.discountPercent === "number" ? option.discountPercent : 0,
    discountCents: typeof option.discountCents === "number" ? option.discountCents : 0,
    ...(typeof option.rateDiscountCents === "number" ? { rateDiscountCents: option.rateDiscountCents } : {}),
    ...(typeof option.depositCents === "number" ? { depositCents: option.depositCents } : {}),
  };
}

const priceSchema = z.looseObject({ totalCents: nonNegativeCentsSchema, currency: currencySchema.unwrap() });

export function stayPricing(option: unknown, payment: StayDeposit | null | undefined): StayPricing | null {
  const price = priceSchema.safeParse(option);
  if (!price.success) return null;
  const { totalCents, currency } = price.data;
  return { totalCents, currency, ...offerPriceFields(price.data, totalCents), ...depositSummary(payment, currency) };
}

const depositSchema = z.object({
  depositCents: z.number().int().positive().max(2_147_483_647),
  currency: z.string().regex(/^[A-Z]{3}$/),
  attachPayment: z.boolean().optional().catch(undefined),
});

export function acceptedDeposit(snapshot: Record<string, unknown>, index: number | null, attachedOnly = false) {
  const options = Array.isArray(snapshot.options) ? snapshot.options : [];
  const selected = index ?? (options.length === 1 ? 0 : -1);
  const option: unknown = options[selected];
  const parsed = depositSchema.safeParse(option);
  return parsed.success && (!attachedOnly || parsed.data.attachPayment)
    ? { amountCents: parsed.data.depositCents, currency: parsed.data.currency } : null;
}

const cancellationSchema = z.object({ cancellationPolicy: z.string().trim().optional() });
const guestTermsSchema = z.object({ termsText: z.string().trim().optional() });

export function acceptedCancellationPolicy(snapshot: Record<string, unknown>, index: number | null) {
  const option: unknown = Array.isArray(snapshot.options) ? snapshot.options[index ?? 0] : null;
  return cancellationSchema.safeParse(option).data?.cancellationPolicy
    || guestTermsSchema.safeParse(snapshot.hotelSnapshot).data?.termsText
    || "";
}

export function requireCancellationPolicyAcceptance(policy: string, accepted: boolean) {
  if (!policy) throw new AppError(409, "CANCELLATION_POLICY_UNAVAILABLE", "Contact the hotel for cancellation terms before paying.");
  if (!accepted) throw new AppError(400, "CANCELLATION_POLICY_NOT_ACCEPTED", "Accept the cancellation policy before choosing a payment method.");
}

export function checksStayAvailability(snapshot: Record<string, unknown>): boolean {
  return snapshot.kind === "alternative_stays" || snapshot.requestedStayOptions === true || snapshot.customRoomCaseApplied === true;
}
