import type { Room } from "./entities.js";
import { z } from "zod";

export const paymentAvailabilitySettingsSchema = z.object({
  enabled: z.boolean().default(false),
  roomIds: z.unknown().optional(),
  checkInFrom: z.unknown().optional(),
  checkOutBy: z.unknown().optional(),
  minNights: z.unknown().optional(),
  maxNights: z.unknown().optional(),
  maxGuests: z.unknown().optional(),
  mealPlans: z.unknown().optional(),
}).strict().transform(({ enabled }) => ({
  enabled,
  // Keep the retired fields empty for older clients that still render them.
  roomIds: [], checkInFrom: null, checkOutBy: null,
  minNights: null, maxNights: null, maxGuests: null, mealPlans: [],
}));

export type PaymentAvailabilitySettings = z.infer<typeof paymentAvailabilitySettingsSchema>;
export type PaymentAvailabilityData = { rule: PaymentAvailabilitySettings; rooms: Array<Pick<Room, "id" | "name" | "nameTranslations">> };
