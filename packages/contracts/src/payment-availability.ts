import type { Room } from "./entities.js";
import { z } from "zod";
import { isoDateSchema } from "./common.js";
import { mealPlanSchema } from "./entities.js";

const nights = z.number().int().min(1).max(730).nullable().default(null);

export const paymentAvailabilitySettingsSchema = z.object({
  enabled: z.boolean().default(false),
  roomIds: z.array(z.uuid()).max(100).default([]),
  checkInFrom: isoDateSchema.nullable().default(null),
  checkOutBy: isoDateSchema.nullable().default(null),
  minNights: nights,
  maxNights: nights,
  maxGuests: z.number().int().positive().max(100).nullable().default(null),
  mealPlans: z.array(mealPlanSchema).max(3).default([]),
}).strict().superRefine((rule, context) => {
  const issue = (name: keyof typeof rule, message: string) => context.addIssue({ code: "custom", path: [name], message });
  if (new Set(rule.roomIds).size !== rule.roomIds.length) issue("roomIds", "Choose each room once.");
  if (new Set(rule.mealPlans).size !== rule.mealPlans.length) issue("mealPlans", "Choose each meal plan once.");
  if (rule.enabled && (!rule.roomIds.length || !rule.checkInFrom || !rule.checkOutBy)) {
    issue("enabled", "Choose available rooms and a stay date range.");
  }
  if (rule.checkInFrom && rule.checkOutBy && rule.checkInFrom >= rule.checkOutBy) {
    issue("checkOutBy", "Check-out must be after check-in.");
  }
  if (rule.minNights !== null && rule.maxNights !== null && rule.minNights > rule.maxNights) {
    issue("maxNights", "Maximum nights must be at least minimum nights.");
  }
});

export type PaymentAvailabilitySettings = z.infer<typeof paymentAvailabilitySettingsSchema>;
export type PaymentAvailabilityData = { rule: PaymentAvailabilitySettings; rooms: Array<Pick<Room, "id" | "name" | "nameTranslations">> };
