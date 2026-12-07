import { isoDateSchema, mealPlanSchema, occupancySchema } from "@hotel/contracts";
import { z } from "zod";

const staySchema = z.object({ checkIn: isoDateSchema, checkOut: isoDateSchema, occupancy: occupancySchema, mealPlan: mealPlanSchema })
  .refine(({ checkIn, checkOut }) => checkIn < checkOut);

export function acceptedStay(snapshot: Record<string, unknown>, index: number) {
  const option: unknown = Array.isArray(snapshot.options) ? snapshot.options[index] : null;
  const parsed = staySchema.safeParse(option);
  return parsed.success ? parsed.data : null;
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
