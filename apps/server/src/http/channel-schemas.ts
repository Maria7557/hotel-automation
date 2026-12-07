import { z } from "zod";
import { DEFAULT_GUEST_LANGUAGE, templateLanguages } from "@hotel/contracts";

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

export const googleCallbackQuerySchema = z.object({
  state: z.string().min(20).max(2_048),
  code: z.string().min(1).max(4_096),
});
