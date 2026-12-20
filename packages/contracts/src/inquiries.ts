import { z } from "zod";
import { isoDateSchema } from "./common.js";
import { DEFAULT_GUEST_LANGUAGE } from "./languages.js";
import { mealPlanSchema, occupancySchema } from "./entities.js";
import { MAX_OFFER_OPTIONS, reservationOfferInputSchema } from "./offers.js";
import { enquiryDetailsSchema, enquiryEmailSchema, enquiryHasContact, enquiryPhoneSchema } from "./enquiry-details.js";

export const manualRequestSourceSchema = z.enum(["phone", "walk_in", "website", "email", "whatsapp", "other"]);
export type ManualRequestSource = z.infer<typeof manualRequestSourceSchema>;

export const automaticOfferIssueSchema = z.union([
  z.object({ type: z.enum([
    "guest_note", "alternative_dates", "additional_rooms", "multi_room_offer_unavailable", "missing_phone_country_code", "missing_guest_contact",
    "meal_plan_needed", "staff_review_selected", "no_active_rooms", "room_capacity", "room_capacity_rule", "custom_room_case_unavailable", "rooms_unavailable",
    "weekly_stay_required", "stay_too_long", "rate_plan_conflict", "stay_weekdays", "alternative_proposition_failed",
  ]) }),
  z.object({ type: z.enum(["gap", "overlap", "calendar_blocked", "calendar_reserved"]), date: isoDateSchema }),
  z.object({ type: z.literal("min_stay"), requiredNights: z.number().int().positive() }),
]);
export type AutomaticOfferIssue = z.infer<typeof automaticOfferIssueSchema>;

export const manualInquiryInputSchema = z.object({
  guest: z.object({
    name: z.string().trim().min(1, "Enter the guest’s name.").max(160),
    email: enquiryEmailSchema,
    phone: enquiryPhoneSchema,
    language: z.string().trim().min(2).max(16).default(DEFAULT_GUEST_LANGUAGE),
  }).strict(),
  checkIn: isoDateSchema,
  checkOut: isoDateSchema,
  occupancy: occupancySchema.extend({
    adults: occupancySchema.shape.adults.max(50),
    childAges: occupancySchema.shape.childAges.unwrap().max(20).default([]),
  }),
  mealPlan: mealPlanSchema,
  note: z.string().trim().max(2_000).default(""),
  details: enquiryDetailsSchema.optional(),
  receivedVia: manualRequestSourceSchema.default("phone"),
  sendOffer: z.boolean().default(false),
  offers: z.array(reservationOfferInputSchema).min(1).max(MAX_OFFER_OPTIONS).optional(),
}).strict().refine(({ checkIn, checkOut }) => checkIn < checkOut, {
  message: "Check-out must be after check-in.", path: ["checkOut"],
}).refine(({ guest }) => enquiryHasContact(guest), {
  message: "Add an email or WhatsApp number.", path: ["guest", "email"],
});

export type ManualInquiryInput = z.infer<typeof manualInquiryInputSchema>;
export type ManualInquiryResult = {
  inquiryId: string;
  reservationNumber: string;
  automated: boolean;
  attentionReason: string | null;
  deliveriesScheduled: number;
  roomProposalCount?: number;
  replayed: boolean;
};
