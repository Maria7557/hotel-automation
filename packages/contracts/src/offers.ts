import { z } from "zod";
import type { RoomDiscountLine } from "./room-discounts.js";
import { isoDateSchema } from "./common.js";
import { templateLanguages } from "./languages.js";
import { MAX_ROOM_NUMBERS, roomCategories, mealPlanSchema, occupancySchema, roomNumberSchema, type OfferNight, type RateDiscountLine, type Room, type RoomNameTranslations } from "./entities.js";

export const MAX_RESERVATION_OFFERS = 10;
export const MAX_OFFER_OPTIONS = 10;
const HOUR_MS = 60 * 60 * 1_000;
export const DEFAULT_PROPOSAL_DEADLINE_HOURS = 7 * 24;
export const OFFER_VALIDITY_MS = DEFAULT_PROPOSAL_DEADLINE_HOURS * HOUR_MS;

export function proposalExpiresAt(createdAt: Date, deadlineHours: number): Date {
  return new Date(createdAt.getTime() + deadlineHours * HOUR_MS);
}

export const reservationOfferStatusSchema = z.enum(["available", "expired", "accepted", "revoked"]);
export type ReservationOfferStatus = z.infer<typeof reservationOfferStatusSchema>;
export type OfferReactivationDetails = { validityHours: number; revokedAt: string | null };
export const reactivateReservationOfferSchema = z.object({
  offerId: z.uuid(),
  revokedAt: z.iso.datetime({ offset: true }).nullable(),
  keepDeadline: z.boolean(),
  sendNotifications: z.boolean().optional(),
});
export type ReactivateReservationOfferInput = z.infer<typeof reactivateReservationOfferSchema>;
export const cancellationPolicySchema = z.string().trim().max(4_000);

const offerChoiceSchema = z.object({
  roomId: z.uuid(),
  planName: z.string().trim().min(1).max(160).optional(),
  planCode: z.string().trim().min(1).max(80).optional(),
  pricingMode: z.enum(["automatic", "manual"]).optional(),
  // Retained for older staff clients. The current editor always uses automatic pricing.
  totalCents: z.number().int().min(0).max(999_999_999).optional(),
  quotedTotalCents: z.number().int().min(0).max(999_999_999).optional(),
  checkIn: isoDateSchema.optional(),
  checkOut: isoDateSchema.optional(),
  occupancy: occupancySchema.optional(),
  mealPlan: mealPlanSchema.optional(),
  description: z.string().trim().max(2_000).optional(),
  extraIds: z.array(z.uuid()).max(50).refine((ids) => new Set(ids).size === ids.length, "Select each extra only once.").optional(),
  discountPercent: z.number().min(0).max(100).optional(),
  depositPercent: z.number().min(0).max(100).optional(),
  attachPayment: z.boolean().optional(),
  // Accept the field from older clients and discard it before pricing the offer.
  cancellationPolicy: cancellationPolicySchema.optional(),
  note: z.string().trim().max(2_000).default(""),
}).strict().refine(({ checkIn, checkOut }) => !checkIn || !checkOut || checkIn < checkOut, {
  message: "Check-out must be after check-in.", path: ["checkOut"],
});
export const reservationOfferInputSchema = offerChoiceSchema.transform(({ cancellationPolicy: _legacyPolicy, ...offer }) => offer);

export const extraChargeModeSchema = z.enum(["per_stay", "per_night", "per_guest", "per_guest_per_night"]);
export type ExtraChargeMode = z.infer<typeof extraChargeModeSchema>;
export const offerExtraSchema = z.object({
  id: z.uuid(),
  name: z.string().trim().min(1).max(160),
  description: z.string().trim().max(1_000).default(""),
  unitPriceCents: z.number().int().min(0).max(9_999_999),
  chargeMode: extraChargeModeSchema,
  active: z.boolean().default(true),
  defaultSelected: z.boolean().default(false),
}).strict();
export type OfferExtra = z.infer<typeof offerExtraSchema>;
export const proposalDeadlineHoursSchema = z.int32().positive();
export const DEFAULT_PAYMENT_DEADLINE_HOURS = 7 * 24;
export const expirationSettingsSchema = z.object({
  offerLinkHours: proposalDeadlineHoursSchema.default(DEFAULT_PROPOSAL_DEADLINE_HOURS),
  paymentLinkHours: proposalDeadlineHoursSchema.default(DEFAULT_PAYMENT_DEADLINE_HOURS),
  offerReminderHours: proposalDeadlineHoursSchema.nullable().default(null),
  paymentReminderHours: proposalDeadlineHoursSchema.nullable().default(null),
}).strict()
  .refine(({ offerReminderHours, offerLinkHours }) => offerReminderHours === null || offerReminderHours < offerLinkHours,
    { path: ["offerReminderHours"], message: "The offer reminder must come before the offer link expires." })
  .refine(({ paymentReminderHours, paymentLinkHours }) => paymentReminderHours === null || paymentReminderHours < paymentLinkHours,
    { path: ["paymentReminderHours"], message: "The payment reminder must come before the payment link expires." });
export type ExpirationSettings = z.infer<typeof expirationSettingsSchema>;
const emptyPlacesSchema = z.number().int().min(0).max(50);
const daysBeforeArrivalSchema = z.number().int().min(0).max(3650);
export const DEFAULT_SHORT_ARRIVAL_MAX_EMPTY_PLACES = 2;
const shortArrivalRulesSchema = z.array(z.object({
  daysBeforeArrival: daysBeforeArrivalSchema,
  maxEmptyPlaces: emptyPlacesSchema.default(DEFAULT_SHORT_ARRIVAL_MAX_EMPTY_PLACES),
}).strict()).refine((rules) => new Set(rules.map(({ daysBeforeArrival }) => daysBeforeArrival)).size === rules.length,
  { message: "Each short arrival rule must use a different number of days before arrival." });
const roomCapacityRuleSchema = z.object({
  enabled: z.boolean(),
  allowLowerPriorityRooms: z.boolean(),
  maxEmptyPlaces: emptyPlacesSchema,
  minDaysBeforeCheckIn: daysBeforeArrivalSchema,
  shortArrivalRules: shortArrivalRulesSchema,
}).strict();
export const roomCapacityRuleUpdateSchema = roomCapacityRuleSchema.partial();
export type RoomCapacityRuleUpdate = z.infer<typeof roomCapacityRuleUpdateSchema>;
export const automaticOfferRulesSchema = z.object({
  roomCapacity: roomCapacityRuleSchema.extend({
    enabled: roomCapacityRuleSchema.shape.enabled.default(true),
    allowLowerPriorityRooms: roomCapacityRuleSchema.shape.allowLowerPriorityRooms.default(true),
    maxEmptyPlaces: roomCapacityRuleSchema.shape.maxEmptyPlaces.default(1),
    minDaysBeforeCheckIn: roomCapacityRuleSchema.shape.minDaysBeforeCheckIn.default(0),
    shortArrivalRules: shortArrivalRulesSchema.default(() => []),
  }).prefault({}),
}).strict();
export type AutomaticOfferRules = z.infer<typeof automaticOfferRulesSchema>;
const rangeInOrder = ({ from, to }: { from: string | number; to: string | number }) => from <= to;
const nightCount = z.int().min(1).max(730);
const childAge = z.int().min(0).max(17);
const caseUnitSchema = z.object({ number: roomNumberSchema, excluded: z.boolean() }).strict();
const caseRoomSchema = z.object({
  roomId: z.uuid(),
  excluded: z.boolean(),
  units: z.array(caseUnitSchema).max(MAX_ROOM_NUMBERS).refine(
    (units) => new Set(units.map(({ number }) => number.toLowerCase())).size === units.length),
}).strict();
const MAX_CASE_ADULTS = 50;
const MAX_CASE_CHILDREN = 20;
export const customRoomCaseGuestLimits = {
  totalGuests: { min: 1, max: MAX_CASE_ADULTS + MAX_CASE_CHILDREN },
  adults: { min: 1, max: MAX_CASE_ADULTS },
  children: { min: 0, max: MAX_CASE_CHILDREN },
} as const;
export const customRoomCaseSchema = z.object({
  name: z.string().trim().max(100).default(""),
  nights: z.object({ from: nightCount, to: nightCount }).strict().refine(rangeInOrder).nullable(),
  dates: z.object({ from: isoDateSchema, to: isoDateSchema }).strict().refine(rangeInOrder).nullable(),
  // Saved cases without a total retain their original exact-count matching.
  totalGuests: z.int().min(customRoomCaseGuestLimits.totalGuests.min).max(customRoomCaseGuestLimits.totalGuests.max).optional(),
  adults: z.int().min(customRoomCaseGuestLimits.adults.min).max(customRoomCaseGuestLimits.adults.max),
  children: z.int().min(customRoomCaseGuestLimits.children.min).max(customRoomCaseGuestLimits.children.max),
  childAges: z.object({ from: childAge, to: childAge }).strict().refine(rangeInOrder).nullable(),
  mealPlans: z.array(mealPlanSchema).min(1).max(3).refine((plans) => new Set(plans).size === plans.length),
  rooms: z.array(caseRoomSchema).refine((rooms) => new Set(rooms.map(({ roomId }) => roomId)).size === rooms.length),
}).strict().refine(({ children, childAges }) => children > 0 || !childAges, { path: ["childAges"] });
export type CustomRoomCase = z.infer<typeof customRoomCaseSchema>;
export const MAX_CUSTOM_ROOM_CASES = 50;
export const alternativeStayReasons = ["weekdays", "availability", "minimum", "weekly", "combined"] as const;
export const alternativeStayReasonSchema = z.object({
  kind: z.enum(alternativeStayReasons),
  weekdays: z.array(z.number().int().min(0).max(6)).optional(),
  minimumNights: z.number().int().positive().optional(),
  wholeWeeks: z.boolean().optional(),
});
export type AlternativeStayReason = z.infer<typeof alternativeStayReasonSchema>;
const alternativeStayMessagesSchema = z.partialRecord(z.enum(templateLanguages),
  z.partialRecord(z.enum(alternativeStayReasons), z.string().trim().max(2_000)));
export type AlternativeStayMessages = z.infer<typeof alternativeStayMessagesSchema>;
const offerExtrasSchema = z.array(offerExtraSchema).max(50);
const defaultDepositPercentSchema = z.number().min(0).max(100);
export const multiCategoryOfferSchema = z.object({
  enabled: z.boolean(),
  maxOptions: z.number().int().min(2).max(roomCategories.length),
}).strict();
export const offerSettingsUpdateSchema = z.object({
  extras: offerExtrasSchema.optional(),
  defaultDepositPercent: defaultDepositPercentSchema.optional(),
  cancellationPolicy: cancellationPolicySchema.optional(),
  weeklyStaysOnly: z.boolean().optional(),
  multiCategoryOffer: multiCategoryOfferSchema.optional(),
  proposalDeadlineHours: proposalDeadlineHoursSchema.optional(),
  automaticRules: automaticOfferRulesSchema.optional(),
  customRoomCases: z.array(customRoomCaseSchema).max(MAX_CUSTOM_ROOM_CASES).optional(),
  alternativeStayMessages: alternativeStayMessagesSchema.optional(),
}).strict().refine(({ extras = [] }) => new Set(extras.map(({ id }) => id)).size === extras.length, {
  message: "Each extra must have a unique ID.", path: ["extras"],
});
export type OfferSettingsUpdate = z.infer<typeof offerSettingsUpdateSchema>;
export const offerSettingsSchema = offerSettingsUpdateSchema.safeExtend({
  extras: offerExtrasSchema.default([]),
  defaultDepositPercent: defaultDepositPercentSchema.default(30),
  cancellationPolicy: cancellationPolicySchema.default(""),
  proposalDeadlineHours: proposalDeadlineHoursSchema.default(DEFAULT_PROPOSAL_DEADLINE_HOURS),
  weeklyStaysOnly: z.boolean().default(false),
  multiCategoryOffer: multiCategoryOfferSchema.default(() => ({ enabled: false, maxOptions: 2 })),
  automaticRules: automaticOfferRulesSchema.prefault({}),
  customRoomCases: z.array(customRoomCaseSchema).max(MAX_CUSTOM_ROOM_CASES).default(() => []),
});
export type OfferSettings = z.infer<typeof offerSettingsSchema>;
export const offerExtraLineSchema = z.object({
  id: z.uuid(), name: z.string(), description: z.string(),
  unitPriceCents: z.number().int().nonnegative(), chargeMode: extraChargeModeSchema,
  quantity: z.number().int().positive(), totalCents: z.number().int().nonnegative(),
});
export type OfferExtraLine = z.infer<typeof offerExtraLineSchema>;
export type OfferQuote = {
  roomId: string; roomName: string; planCode: string; planName: string;
  assignedRoomNumber?: string;
  checkIn: string; checkOut: string; occupancy: { adults: number; childAges: number[] };
  mealPlan: "BB" | "HB" | "FB"; currency: string; description: string; note: string;
  pricingSource: "rates" | "staff";
  nights?: readonly OfferNight[];
  accommodationCents: number; extras: OfferExtraLine[]; discountPercent: number;
  discountCents: number; totalCents: number; depositPercent: number; depositCents: number;
  rateDiscountCents?: number;
  roomDiscountLines?: readonly RoomDiscountLine[];
  rateDiscountLines?: readonly RateDiscountLine[];
  cancellationPolicy: string;
  attachPayment?: boolean;
};
export type OfferEditorData = {
  settings: OfferSettings;
  rooms: Array<Pick<Room, "id" | "name" | "nameTranslations" | "maxAdults" | "maxChildren" | "maxGuests">>;
  plans: Array<{ roomId: string; planCode: string; planName: string; mealPlan: "BB" | "HB" | "FB" }>;
  suggestions: OfferQuote[];
};

export const internationalGuestPhoneSchema = z.string().trim().max(50)
  .transform((phone) => phone.replace(/[\s().-]/g, "").replace(/^00/, "+"))
  .pipe(z.e164({ message: "Include the country code, e.g. +39." }));

export const sendReservationOffersSchema = z.object({
  // Null creates new proposals. A revision ID edits only the proposal it belongs to.
  baseOfferId: z.uuid().nullable(),
  // New offers can share one guest link. Older clients send each choice separately.
  groupOptions: z.boolean().optional(),
  sendNotifications: z.boolean().optional(),
  whatsappPhone: internationalGuestPhoneSchema.optional(),
  language: z.string().trim().min(2).max(16).optional(),
  offers: z.array(offerChoiceSchema.safeExtend({ validityHours: proposalDeadlineHoursSchema.optional() })
    .transform(({ cancellationPolicy: _legacyPolicy, ...offer }) => offer)).min(1).max(MAX_OFFER_OPTIONS),
}).strict().refine(({ baseOfferId, sendNotifications }) => baseOfferId !== null || sendNotifications !== false, {
  message: "Create and send an offer before saving without resending.", path: ["sendNotifications"],
}).refine(({ whatsappPhone, sendNotifications }) => !whatsappPhone || sendNotifications !== false, {
  message: "Send the offer to save the phone number.", path: ["whatsappPhone"],
});
export type SendReservationOffersInput = z.infer<typeof sendReservationOffersSchema>;
export type ProposalLinks = { guestUrl: string; previewUrl: string };
export type ReservationProposal = {
  kind?: "alternative_stays";
  id: string;
  links: ProposalLinks | null;
  reactivation: OfferReactivationDetails | null;
  validityHours: number;
  messageHistory?: import("./messages.js").OfferMessageHistoryEntry[];
};

export type ReservationOffer = Partial<Omit<OfferQuote, "mealPlan">> & {
  id: string;
  proposalVersionId?: string;
  roomNameTranslations?: RoomNameTranslations;
  roomId: string;
  roomName: string;
  planName: string;
  totalCents: number;
  note: string;
  mealPlan: "BB" | "HB" | "FB" | null;
  currency: string;
  status: ReservationOfferStatus;
  expiresAt: string;
};

export function offerProposalId(offer: ReservationOffer) {
  return offer.proposalVersionId ?? offer.id.split(":")[0]!;
}
