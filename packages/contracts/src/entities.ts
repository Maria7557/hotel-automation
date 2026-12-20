import { z } from "zod";
import { discountPercentSchema, roomDiscountLinesSchema, roomDiscountsSchema } from "./room-discounts.js";
import { DEFAULT_GUEST_LANGUAGE, templateLanguageFor, templateLanguages, type TemplateLanguage } from "./languages.js";
import {
  currencySchema,
  idSchema,
  isoDateSchema,
  isoDateTimeSchema,
  nonNegativeCentsSchema,
  nullableDateTimeSchema,
  photoSchema,
} from "./common.js";

export const hotelSchema = z.object({
  id: idSchema,
  ownerUserId: idSchema,
  name: z.string().trim().min(1).max(160),
  description: z.string().trim().max(3_000).default(""),
  currency: currencySchema,
  timezone: z.string().trim().min(1).default("Europe/Rome"),
  locale: z.string().trim().min(2).default("en-GB"),
  email: z.email().nullable().default(null),
  phone: z.string().trim().min(5).max(40).nullable().default(null),
  websiteUrl: z.url().nullable().default(null),
  logoUrl: z.url().nullable().default(null),
  photos: z.array(photoSchema).default([]),
  createdAt: isoDateTimeSchema,
  updatedAt: isoDateTimeSchema,
});
export type Hotel = z.infer<typeof hotelSchema>;

export const bedTypeSchema = z.enum([
  "single",
  "double",
  "queen",
  "king",
  "sofa_bed",
  "bunk",
  "crib",
]);

export type RoomNameTranslations = Partial<Record<TemplateLanguage, string>>;

const roomNameSchema = z.string().trim().min(1).max(160);
export const roomNameTranslationsSchema = z.partialRecord(z.enum(templateLanguages), roomNameSchema);
export const roomNameTranslationUpdateSchema = z.object({
  language: z.enum(templateLanguages),
  names: z.array(z.object({ roomId: z.uuid(), name: roomNameSchema.nullable() }).strict()).min(1).max(500),
}).strict().refine(({ names }) => new Set(names.map(({ roomId }) => roomId)).size === names.length,
  { path: ["names"], message: "Each room category must appear once." });
export type RoomNameTranslationUpdate = z.infer<typeof roomNameTranslationUpdateSchema>;

export function localizedRoomName(name: string, translations: Readonly<RoomNameTranslations> | undefined, locale?: string): string {
  const language = templateLanguageFor(locale) ?? DEFAULT_GUEST_LANGUAGE;
  return translations?.[language] ?? translations?.[DEFAULT_GUEST_LANGUAGE] ?? name;
}

export const DEFAULT_ROOM_COUNT = 1;
export const roomCountSchema = z.int32().positive();
export const roomCategories = ["standard", "superior", "deluxe", "premium"] as const;
export const roomCategorySchema = z.enum(roomCategories);
export type RoomCategory = z.infer<typeof roomCategorySchema>;
export const DEFAULT_ROOM_CATEGORY: RoomCategory = "standard";
export const DEFAULT_BOOKING_PREFERENCE = 0;
export const bookingPreferenceSchema = z.int32();
export const MAX_BOOKING_PREFERENCE_NOTE_LENGTH = 240;
export const MAX_ROOM_NUMBERS = 500;
export const roomNumberSchema = z.string().regex(/^[A-Za-z0-9]{1,24}$/, "Use 1–24 letters or digits per room number.");
export const roomNumbersSchema = z.array(roomNumberSchema).max(MAX_ROOM_NUMBERS)
  .refine((numbers) => new Set(numbers.map((number) => number.toLowerCase())).size === numbers.length, "Each room number must be unique.");

export const childAgeSchema = z.number().int().min(0).max(17);

export const roomSchema = z
  .object({
    id: idSchema,
    hotelId: idSchema,
    name: roomNameSchema,
    nameTranslations: roomNameTranslationsSchema.optional(),
    description: z.string().trim().max(3_000).default(""),
    roomCount: roomCountSchema.default(DEFAULT_ROOM_COUNT),
    category: roomCategorySchema.default(DEFAULT_ROOM_CATEGORY),
    bookingPreference: bookingPreferenceSchema.default(DEFAULT_BOOKING_PREFERENCE),
    roomNumbers: roomNumbersSchema.optional(),
    rateDiscounts: roomDiscountsSchema.optional(),
    maxAdults: z.number().int().positive(),
    maxChildren: z.number().int().nonnegative(),
    maxChildAge: childAgeSchema.nullish(),
    maxGuests: z.number().int().positive(),
    beds: z
      .array(
        z.object({
          type: bedTypeSchema,
          count: z.number().int().positive(),
        }),
      )
      .default([]),
    amenities: z.array(z.string().trim().min(1).max(100)).default([]),
    photos: z.array(photoSchema).default([]),
    active: z.boolean().default(true),
    createdAt: isoDateTimeSchema,
    updatedAt: isoDateTimeSchema,
  })
  .refine(({ maxAdults, maxGuests }) => maxGuests >= maxAdults, {
    message: "maxGuests cannot be lower than maxAdults",
    path: ["maxGuests"],
  });
export type Room = z.infer<typeof roomSchema>;

export const mealPlanSchema = z.enum(["BB", "HB", "FB"]);
export type MealPlan = z.infer<typeof mealPlanSchema>;

// Array positions correspond to the number of guests used to calculate the price.
export const weeklyPricesSchema = z.array(z.object({
  listCents: nonNegativeCentsSchema.max(100_000_000),
  saleCents: nonNegativeCentsSchema.max(100_000_000),
}).strict().refine(({ listCents, saleCents }) => saleCents <= listCents, {
  message: "The amount after discount cannot exceed the price.",
  path: ["saleCents"],
})).min(1).max(40);
export type WeeklyPrices = z.infer<typeof weeklyPricesSchema>;

const roomCategoryImportSchema = z.object({
  name: z.string().trim().min(1).max(120),
  roomNumbers: roomNumbersSchema.refine((numbers) => numbers.length > 0, "Enter at least one room number."),
  maxGuests: z.number().int().min(1).max(20),
}).strict();

export const roomChartImportSchema = z.object({
  hotelName: z.string().trim().min(1).max(120),
  categories: z.array(roomCategoryImportSchema).min(1).max(40),
  maxChildAge: z.number().int().min(0).max(17),
  minNights: z.number().int().min(1).max(365),
  periods: z.array(z.object({
    mealPlan: mealPlanSchema,
    start: isoDateSchema,
    endInclusive: isoDateSchema,
    weeklyPrices: weeklyPricesSchema,
  }).strict()).min(1).max(100),
}).strict().superRefine(({ categories, periods }, context) => {
  const names = categories.map(({ name }) => name.toLowerCase());
  const numbers = categories.flatMap(({ roomNumbers }) => roomNumbers.map((number) => number.toLowerCase()));
  if (new Set(names).size !== names.length || new Set(numbers).size !== numbers.length) {
    context.addIssue({ code: "custom", path: ["categories"], message: "Use each category name and room number once." });
  }
  const highestCapacity = Math.max(...categories.map(({ maxGuests }) => maxGuests));
  for (const [index, period] of periods.entries()) {
    if (period.start > period.endInclusive || period.weeklyPrices.length < highestCapacity) {
      context.addIssue({ code: "custom", path: ["periods", index], message: "Each period needs valid dates and a price for every guest count." });
    }
    if (periods.slice(0, index).some((other) => other.mealPlan === period.mealPlan &&
      other.start <= period.endInclusive && period.start <= other.endInclusive)) {
      context.addIssue({ code: "custom", path: ["periods", index], message: "Periods for the same meal plan cannot overlap." });
    }
  }
});
export type RoomChartImport = z.infer<typeof roomChartImportSchema>;

const childSupplementSchema = z.object({
  fromAge: z.number().int().min(0).max(17),
  toAge: z.number().int().min(0).max(17),
  priceCents: nonNegativeCentsSchema.max(100_000_000),
}).strict();

const rateDiscountSchema = z.object({
  reason: z.string().trim().min(1).max(120),
  percent: discountPercentSchema,
}).strict();

export const rateDiscountLinesSchema = z.array(rateDiscountSchema.extend({ amountCents: nonNegativeCentsSchema }));
export type RateDiscountLine = z.infer<typeof rateDiscountLinesSchema>[number];

export const packagePricingSchema = z.object({
  period: z.discriminatedUnion("type", [
    z.object({ type: z.literal("daily") }).strict(),
    z.object({ type: z.literal("weekly") }).strict(),
    z.object({ type: z.literal("custom"), nights: z.number().int().min(2).max(365) }).strict(),
  ]),
  roomPriceCents: nonNegativeCentsSchema.max(100_000_000),
  roundDiscountOnTotal: z.literal(true).optional(),
  extraAdults: z.array(nonNegativeCentsSchema.max(100_000_000)).max(20),
  extraChildren: z.array(childSupplementSchema).max(40),
  guestsIncluded: z.number().int().min(1).max(40),
  freeChildrenUnder: z.number().int().min(0).max(18),
  discounts: z.array(rateDiscountSchema).max(20),
}).strict().superRefine(({ extraChildren }, context) => {
  for (const [index, row] of extraChildren.entries()) {
    if (row.fromAge > row.toAge || extraChildren.slice(0, index).some((other) =>
      row.fromAge <= other.toAge && other.fromAge <= row.toAge &&
      (row.fromAge !== other.fromAge || row.toAge !== other.toAge))) {
      context.addIssue({ code: "custom", path: ["extraChildren", index], message: "Use separate or identical child age ranges." });
    }
  }
});
export type PackagePricing = z.infer<typeof packagePricingSchema>;

export const ratePeriodSchema = z
  .object({
    id: idSchema,
    hotelId: idSchema,
    roomId: idSchema,
    planCode: z.string().trim().min(1).max(80),
    planName: z.string().trim().min(1).max(120),
    start: isoDateSchema,
    endExclusive: isoDateSchema,
    nightlyBaseCents: nonNegativeCentsSchema,
    weeklyPrices: weeklyPricesSchema.optional(),
    packagePricing: packagePricingSchema.optional(),
    currency: currencySchema,
    mealPlan: mealPlanSchema,
    includedAdults: z.number().int().nonnegative().default(2),
    includedChildren: z.number().int().nonnegative().default(0),
    extraAdultCents: nonNegativeCentsSchema.default(0),
    extraChildCents: nonNegativeCentsSchema.default(0),
    boardAdultCents: nonNegativeCentsSchema.default(0),
    boardChildCents: nonNegativeCentsSchema.default(0),
    maxChildAge: z.number().int().min(0).max(17).default(17),
    minNights: z.number().int().positive().default(1),
    active: z.boolean().default(true),
    createdAt: isoDateTimeSchema,
    updatedAt: isoDateTimeSchema,
  })
  .refine(({ start, endExclusive }) => start < endExclusive, {
    message: "endExclusive must be later than start",
    path: ["endExclusive"],
  });
export type RatePeriod = z.infer<typeof ratePeriodSchema>;

export const occupancySchema = z.object({
  adults: z.number().int().positive(),
  childAges: z.array(childAgeSchema).default([]),
});
export type Occupancy = z.infer<typeof occupancySchema>;

export const inquiryAttentionReasonSchema = z.enum([
  "no_matching_room",
  "meal_plan_unavailable",
  "missing_rate",
  "ambiguous_rate",
  "invalid_guest_data",
  "manual_review",
]);

export const inquirySchema = z
  .object({
    id: idSchema,
    hotelId: idSchema,
    externalKey: z.string().trim().min(1).max(200).nullable().default(null),
    guest: z.object({
      name: z.string().trim().min(1).max(160),
      email: z.email().nullable().default(null),
      phone: z.string().trim().min(5).max(40).nullable().default(null),
      language: z.string().trim().min(2).max(12).default(DEFAULT_GUEST_LANGUAGE),
    }),
    checkIn: isoDateSchema,
    checkOut: isoDateSchema,
    occupancy: occupancySchema,
    mealPlan: mealPlanSchema,
    note: z.string().trim().max(2_000).default(""),
    attentionReason: inquiryAttentionReasonSchema.nullable().default(null),
    createdAt: isoDateTimeSchema,
  })
  .refine(({ checkIn, checkOut }) => checkIn < checkOut, {
    message: "checkOut must be later than checkIn",
    path: ["checkOut"],
  })
  .refine(({ guest }) => guest.email !== null || guest.phone !== null, {
    message: "At least one guest contact is required",
    path: ["guest"],
  });
export type Inquiry = z.infer<typeof inquirySchema>;

const nightlyGuestChargeSchema = z.object({
  guestCount: z.number().int().nonnegative(),
  unitPriceCents: nonNegativeCentsSchema,
});

export const offerNightSchema = z.object({
  date: isoDateSchema,
  ratePeriodId: idSchema,
  baseCents: nonNegativeCentsSchema,
  extraAdultCents: nonNegativeCentsSchema,
  extraChildCents: nonNegativeCentsSchema,
  boardCents: nonNegativeCentsSchema.default(0),
  totalCents: nonNegativeCentsSchema,
  rateDiscountCents: nonNegativeCentsSchema.optional(),
  roomDiscountCents: nonNegativeCentsSchema.optional(),
  guestCharges: z.object({
    extraAdult: nightlyGuestChargeSchema,
    extraChild: nightlyGuestChargeSchema,
    boardAdult: nightlyGuestChargeSchema,
    boardChild: nightlyGuestChargeSchema,
  }).optional(),
});
export type OfferNight = z.infer<typeof offerNightSchema>;

export const offerOptionSchema = z.object({
  roomId: idSchema,
  roomName: z.string().trim().min(1).max(160),
  planCode: z.string().trim().min(1).max(80),
  planName: z.string().trim().min(1).max(120),
  mealPlan: mealPlanSchema,
  currency: currencySchema,
  nights: z.array(offerNightSchema).min(1),
  rateDiscountCents: nonNegativeCentsSchema.optional(),
  roomDiscountLines: roomDiscountLinesSchema.optional(),
  rateDiscountLines: rateDiscountLinesSchema.optional(),
  totalCents: nonNegativeCentsSchema,
});

export const offerVersionSchema = z.object({
  id: idSchema,
  inquiryId: idSchema,
  version: z.number().int().positive(),
  publicTokenHash: z.string().trim().min(32),
  hotelSnapshot: z.object({
    name: z.string().trim().min(1).max(160),
    logoUrl: z.url().nullable().default(null),
  }),
  guestSnapshot: z.object({
    name: z.string().trim().min(1).max(160),
    language: z.string().trim().min(2).max(16).default(DEFAULT_GUEST_LANGUAGE),
    checkIn: isoDateSchema,
    checkOut: isoDateSchema,
    occupancy: occupancySchema,
    mealPlan: mealPlanSchema,
  }),
  options: z.array(offerOptionSchema).min(1),
  expiresAt: isoDateTimeSchema,
  acceptedAt: nullableDateTimeSchema,
  revokedAt: nullableDateTimeSchema,
  createdAt: isoDateTimeSchema,
});
export type OfferVersion = z.infer<typeof offerVersionSchema>;

export const deliveryChannelSchema = z.enum(["email", "whatsapp", "push"]);
export const deliveryPurposeSchema = z.enum([
  "offer",
  "test",
  "acceptance_notification",
]);
export const deliveryStatusSchema = z.enum([
  "queued",
  "sending",
  "sent",
  "failed",
]);

export const deliverySchema = z.object({
  id: idSchema,
  hotelId: idSchema,
  offerVersionId: idSchema.nullable().default(null),
  channel: deliveryChannelSchema,
  purpose: deliveryPurposeSchema,
  recipient: z.string().trim().min(1).max(320),
  status: deliveryStatusSchema,
  attempts: z.number().int().nonnegative().default(0),
  nextAttemptAt: nullableDateTimeSchema,
  sentAt: nullableDateTimeSchema,
  lastErrorCode: z.string().trim().max(120).nullable().default(null),
  createdAt: isoDateTimeSchema,
  updatedAt: isoDateTimeSchema,
});
export type Delivery = z.infer<typeof deliverySchema>;
