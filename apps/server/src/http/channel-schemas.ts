import { z } from "zod";
import { DEFAULT_GUEST_LANGUAGE, hotelEmailTemplateKinds, mealPlanSchema, templateLanguages } from "@hotel/contracts";

export const allowedMessageVariables = [
  "guest_name",
  "hotel_name",
  "check_in",
  "check_out",
  "guest_count",
  "meal_plan",
  "total",
  "offer_url",
] as const;

export const hotelEmailTemplatesQuerySchema = z.object({
  language: z.enum(templateLanguages).default(DEFAULT_GUEST_LANGUAGE),
});

export const testHotelEmailTemplateSchema = z.strictObject({
  kind: z.enum(hotelEmailTemplateKinds),
  language: z.enum(templateLanguages),
  recipient: z.email().max(320),
});

export const previewSampleSchema = z.object({
  language: z.enum(templateLanguages).optional(),
  guestName: z.string().trim().min(1).max(160).default("Mario Rossi"),
  checkIn: z.iso.date().default("2027-06-10"),
  checkOut: z.iso.date().default("2027-06-12"),
  guestCount: z.number().int().min(1).max(20).default(2),
  mealPlan: mealPlanSchema.default("BB"),
  totalCents: z.number().int().nonnegative().max(100_000_000).default(24_000),
});

export const previewInputSchema = z.object({
  channel: z.enum(["email", "whatsapp"]),
  sample: previewSampleSchema.optional(),
});

export const testSendInputSchema = z.discriminatedUnion("channel", [
  z.object({
    channel: z.literal("email"),
    recipient: z.email().max(320),
    sample: previewSampleSchema.optional(),
  }),
  z.object({
    channel: z.literal("whatsapp"),
    recipient: z.string().trim().regex(/^\+[1-9]\d{7,14}$/, "Use an E.164 phone number."),
    sample: previewSampleSchema.optional(),
  }),
]);

export const googleCallbackQuerySchema = z.object({
  state: z.string().min(20).max(2_048),
  code: z.string().min(1).max(4_096),
});
