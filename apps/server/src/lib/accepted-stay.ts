import { currencySchema, isoDateSchema, mealPlanSchema, nonNegativeCentsSchema, occupancySchema, type StayPricing } from "@hotel/contracts";
import { z } from "zod";
import type { DepositPayment } from "../repositories/types.js";

const staySchema = z.object({ checkIn: isoDateSchema, checkOut: isoDateSchema, occupancy: occupancySchema, mealPlan: mealPlanSchema })
  .refine(({ checkIn, checkOut }) => checkIn < checkOut);

export function acceptedStay(snapshot: Record<string, unknown>, index: number) {
  const option: unknown = Array.isArray(snapshot.options) ? snapshot.options[index] : null;
  const parsed = staySchema.safeParse(option);
  return parsed.success ? parsed.data : null;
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

const priceSchema = z.object({ totalCents: nonNegativeCentsSchema, currency: currencySchema.unwrap() });

export function stayPricing(option: unknown, payment: StayDeposit | null | undefined): StayPricing | null {
  const price = priceSchema.safeParse(option);
  return price.success ? { ...price.data, ...depositSummary(payment, price.data.currency) } : null;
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
