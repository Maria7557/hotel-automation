import { z } from "zod";
import { isoDateSchema } from "./common.js";
import { DEFAULT_GUEST_LANGUAGE } from "./languages.js";
import { mealPlanSchema, occupancySchema } from "./entities.js";
import { enquiryDetailsSchema, enquiryEmailSchema, enquiryHasContact, enquiryPhoneSchema } from "./enquiry-details.js";

export const inquiryFormInputSchema = z.object({
  guest: z.object({
    name: z.string().trim().min(1, "Enter the guest’s name.").max(160),
    email: enquiryEmailSchema,
    phone: enquiryPhoneSchema,
    language: z.string().trim().min(2).max(16).default(DEFAULT_GUEST_LANGUAGE),
  }),
  checkIn: isoDateSchema,
  checkOut: isoDateSchema,
  occupancy: occupancySchema.extend({ adults: z.number().int().min(1).max(50), childAges: z.array(z.number().int().min(0).max(17)).max(20).default([]) }),
  mealPlan: mealPlanSchema,
  note: z.string().trim().max(2_000).default(""),
  details: enquiryDetailsSchema.optional(),
}).strict().refine(({ checkIn, checkOut }) => checkIn < checkOut, {
  message: "Check-out must be after check-in.", path: ["checkOut"],
}).refine(({ guest }) => enquiryHasContact(guest), {
  message: "Add an email or WhatsApp number.", path: ["guest", "email"],
}).refine(({ details }) => !details?.consents || details.consents.privacy, { message: "Confirm consent to data processing.", path: ["details", "consents", "privacy"] });

export type InquiryFormInput = z.infer<typeof inquiryFormInputSchema>;

// The website widget and the in-app form validate the same guest and stay details.
export const publicInquirySchema = inquiryFormInputSchema.safeExtend({
  website: z.string().max(200).default(""),
  source: z.record(z.string(), z.unknown()).default({}),
});
