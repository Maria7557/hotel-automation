import { z } from "zod";
import { isoDateSchema } from "./common.js";
import { mealPlanSchema, occupancySchema } from "./entities.js";
import { internationalGuestPhoneSchema } from "./offers.js";

export const enquiryEmailSchema = z.union([z.email("Enter a valid email address.").max(320), z.literal("").transform(() => null)]).nullable().default(null);
export const enquiryPhoneSchema = z.string().trim().max(50)
  .refine((phone) => !phone || /^\+?(?=(?:\D*\d){5})[\d ().-]+$/.test(phone), "Enter a valid phone number.")
  .refine((phone) => !/^(?:\+|00)/.test(phone) || internationalGuestPhoneSchema.safeParse(phone).success,
    "Enter a valid phone number with country code.")
  .transform((phone) => phone || null).nullable().default(null);

export function enquiryHasContact({ email, phone }: { email: string | null; phone: string | null }): boolean {
  return !!email || internationalGuestPhoneSchema.safeParse(phone).success;
}

export const enquiryDateRangeSchema = z.object({ checkIn: isoDateSchema, checkOut: isoDateSchema })
  .refine(({ checkIn, checkOut }) => checkIn < checkOut, { message: "Check-out must be after check-in.", path: ["checkOut"] });
export const enquiryRoomSchema = z.object({
  mealPlan: mealPlanSchema,
  occupancy: occupancySchema.extend({ adults: z.number().int().min(1).max(50), childAges: z.array(z.number().int().min(0).max(17)).max(20).default([]) }),
});
export const enquiryDetailsSchema = z.object({
  firstName: z.string().trim().min(1, "Enter the guest’s first name.").max(80).optional(),
  lastName: z.string().trim().min(1, "Enter the guest’s last name.").max(80).optional(),
  alternativeDates: z.array(enquiryDateRangeSchema).max(3).optional(),
  additionalRooms: z.array(enquiryRoomSchema).max(5).optional(),
  consents: z.object({ privacy: z.boolean(), marketing: z.boolean() }).optional(),
});
export type EnquiryDetails = z.infer<typeof enquiryDetailsSchema>;

export const requestedMealPlanSchema = z.string().trim().min(1).max(80).regex(/^[^\x00-\x1f\x7f]+$/u);
export const receivedEnquiryDetailsSchema = enquiryDetailsSchema.extend({
  requestedMealPlan: requestedMealPlanSchema.optional(),
  phoneWithoutCountryCode: z.string().trim().min(5).max(50).optional(),
  additionalRooms: z.array(enquiryRoomSchema.extend({
    mealPlan: mealPlanSchema.nullable(),
    requestedMealPlan: requestedMealPlanSchema.optional(),
  })).max(5).optional(),
});
export type ReceivedEnquiryDetails = z.infer<typeof receivedEnquiryDetailsSchema>;

export function requestedDateRanges(primary: { checkIn: string; checkOut: string }, details?: Pick<ReceivedEnquiryDetails, "alternativeDates"> | null) {
  const ranges = [{ checkIn: primary.checkIn, checkOut: primary.checkOut }, ...(details?.alternativeDates ?? [])];
  return [...new Map(ranges.map((range) => [`${range.checkIn}:${range.checkOut}`, range])).values()];
}
