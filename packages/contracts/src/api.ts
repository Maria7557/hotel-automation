import { z } from "zod";
import { cancellationPolicySchema } from "./offers.js";

export const registerInputSchema = z.object({
  email: z.email().max(320),
  password: z.string().min(10).max(128),
  displayName: z.string().trim().min(1).max(120).nullable().default(null),
});

export const loginInputSchema = z.object({
  email: z.email().max(320),
  password: z.string().min(1).max(128),
});

export const forgotPasswordInputSchema = z.object({
  email: z.email().max(320),
});

export const resetPasswordInputSchema = z.object({
  token: z.string().regex(/^[A-Za-z0-9_-]{43}$/),
  password: registerInputSchema.shape.password,
});

export const resetPasswordAsAdminInputSchema = z.object({
  email: forgotPasswordInputSchema.shape.email,
  password: registerInputSchema.shape.password,
  adminPassword: loginInputSchema.shape.password,
});

export const publicUserSchema = z.object({
  id: z.uuid(),
  email: z.email(),
  displayName: z.string().nullable(),
});

export const authResultSchema = z.object({
  accessToken: z.string().min(32),
  expiresAt: z.iso.datetime({ offset: true }),
  user: publicUserSchema,
});

const nullableUrl = z.url().max(2_048).nullable();
const nullableEmail = z.email().max(320).nullable();

export const hotelLocationLabels = ["Excellent location", "Good location"] as const;
export const hotelLocationLinkUrlSchema = z.string().trim().max(2_048)
  .refine((value) => {
    try {
      const url = new URL(value);
      return ["https:", "http:"].includes(url.protocol) && !url.username && !url.password;
    } catch {
      return false;
    }
  }, "Enter a complete URL starting with http:// or https://");
export const hotelLocationLinkSchema = z.object({
  label: z.enum(hotelLocationLabels).optional(),
  showMap: z.boolean().optional(),
  url: hotelLocationLinkUrlSchema.optional(),
  title: z.string().trim().min(1).max(200).optional(),
});
export type HotelLocationLink = z.infer<typeof hotelLocationLinkSchema>;

export function hotelProposalMapEnabled(location?: HotelLocationLink | null): boolean {
  return location?.showMap ?? Boolean(location?.url);
}

// Weekday numbers follow Date.getUTCDay(), starting with Sunday.
export const hotelWeekdays = [0, 1, 2, 3, 4, 5, 6] as const;
export type HotelWeekday = (typeof hotelWeekdays)[number];

const allowedCheckInDaysSchema = z.array(z.literal(hotelWeekdays)).max(hotelWeekdays.length)
  .refine((days) => new Set(days).size === days.length, "Choose each check-in day once.");

export const MAX_SERVICE_PHOTOS = 20;

export const hotelProfileFields = {
  allowedCheckInDays: allowedCheckInDaysSchema,
  name: z.string().trim().min(2).max(120),
  city: z.string().trim().min(2).max(120),
  address: z.string().trim().min(1).max(300).nullable(),
  locationDescription: z.string().trim().min(1).max(200).nullable(),
  locationLink: hotelLocationLinkSchema.nullable(),
  countryCode: z.string().trim().length(2).transform((value) => value.toUpperCase()),
  locale: z.string().trim().min(2).max(16),
  description: z.string().trim().max(3_000).nullable(),
  currency: z.literal("EUR"),
  timezone: z.string().trim().max(64),
  email: nullableEmail,
  phone: z.string().trim().min(3).max(50).nullable(),
  website: nullableUrl,
  logoUrl: nullableUrl,
  photoUrls: z.array(z.url().max(2_048)).max(20),
  servicePhotoUrls: z.array(z.url({ protocol: /^https?$/ }).max(2_048)).max(MAX_SERVICE_PHOTOS),
  termsText: z.string().trim().max(5_000).nullable(),
  bookingMethod: z.string().trim().max(5_000).nullable(),
  cancellationPolicy: cancellationPolicySchema,
};

export const createHotelInputSchema = z.object({
  name: hotelProfileFields.name,
  city: hotelProfileFields.city,
  address: hotelProfileFields.address.default(null),
  locationDescription: hotelProfileFields.locationDescription.default(null),
  locationLink: hotelProfileFields.locationLink.default(null),
  countryCode: hotelProfileFields.countryCode.default("IT"),
  locale: hotelProfileFields.locale.default("en-GB"),
  description: hotelProfileFields.description.default(null),
  currency: hotelProfileFields.currency.default("EUR"),
  timezone: hotelProfileFields.timezone.default("Europe/Rome"),
  email: hotelProfileFields.email.default(null),
  phone: hotelProfileFields.phone.default(null),
  website: hotelProfileFields.website.default(null),
  logoUrl: hotelProfileFields.logoUrl.default(null),
  photoUrls: hotelProfileFields.photoUrls.default([]),
  servicePhotoUrls: hotelProfileFields.servicePhotoUrls.default([]),
  termsText: hotelProfileFields.termsText.default(null),
  bookingMethod: hotelProfileFields.bookingMethod.default(null),
  cancellationPolicy: hotelProfileFields.cancellationPolicy.default(""),
  allowedCheckInDays: allowedCheckInDaysSchema.default(() => [...hotelWeekdays]),
});

export const updateHotelInputSchema = z
  .object(hotelProfileFields)
  .partial()
  .refine((value) => Object.keys(value).length > 0, "At least one field must be provided.");

export const deleteHotelInputSchema = z.object({
  confirmName: z.string().min(1).max(120),
});

export const hotelProfileApiSchema = z.object({
  id: z.uuid(),
  ...hotelProfileFields,
  servicePhotoUrls: hotelProfileFields.servicePhotoUrls.default([]),
  senderEmail: hotelProfileFields.email.optional(),
  address: hotelProfileFields.address.default(null),
  locationDescription: hotelProfileFields.locationDescription.default(null),
  locationLink: hotelProfileFields.locationLink.default(null),
  bookingMethod: hotelProfileFields.bookingMethod.default(null),
  cancellationPolicy: hotelProfileFields.cancellationPolicy.default(""),
  allowedCheckInDays: allowedCheckInDaysSchema.default(() => [...hotelWeekdays]),
  createdAt: z.iso.datetime({ offset: true }),
  updatedAt: z.iso.datetime({ offset: true }),
});

export type RegisterInput = z.infer<typeof registerInputSchema>;
export type LoginInput = z.infer<typeof loginInputSchema>;
export type AuthResult = z.infer<typeof authResultSchema>;
export type CreateHotelInput = z.infer<typeof createHotelInputSchema>;
export type UpdateHotelInput = z.infer<typeof updateHotelInputSchema>;
export type HotelProfileApi = z.infer<typeof hotelProfileApiSchema>;
