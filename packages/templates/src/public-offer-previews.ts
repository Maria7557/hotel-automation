import type { TemplateLanguage } from "@hotel/contracts";
import { demoHotelContact, demoOfferSnapshot } from "./demo.js";
import type { GuestPageHotel } from "./guest-page-header.js";
import { renderPublicOfferPage } from "./page.js";
import { renderPaymentPage, type OfferPaymentControls } from "./payment-page.js";
import type { OfferPageState, OfferSnapshot } from "./types.js";

export const PUBLIC_OFFER_PREVIEW_PATH = "/proposal/examples";

export const publicOfferPreviewPages = [
  "offer", "offer-with-payment", "approved-offer", "approved-offer-with-payment",
  "expired", "revoked", "test-offer", "approved-test-offer", "staff-preview", "payment-page",
] as const;
export const publicOfferPreviewPaymentStates = [
  "awaiting-payment", "paypal-disabled", "bank-requested", "nexi-requested", "bank-and-nexi-requested",
  "paypal-pending", "paypal-unavailable", "paid", "expired",
] as const;
export type PublicOfferPreviewPage = typeof publicOfferPreviewPages[number];
export type PublicOfferPreviewPaymentState = typeof publicOfferPreviewPaymentStates[number];
export type PublicOfferPreviewSelection = {
  page: PublicOfferPreviewPage;
  language: TemplateLanguage;
  paymentState: PublicOfferPreviewPaymentState;
  bookingFinalised: boolean;
};

export type PublicOfferPreviewHotel = GuestPageHotel & {
  currency: string;
  timezone: string;
  allowedOrigins?: readonly string[];
  termsText?: string | null;
  bookingMethod?: string | null;
  cancellationPolicy?: string;
};

export const demoPublicOfferPreviewHotel: PublicOfferPreviewHotel = {
  ...demoHotelContact,
  currency: "EUR",
  timezone: "Europe/Rome",
};

export function renderPublicOfferPreview(
  selection: PublicOfferPreviewSelection,
  hotel: PublicOfferPreviewHotel,
  mediaBaseUrl?: string,
  now = new Date(),
): string {
  const { page, language, paymentState } = selection;
  const day = 86_400_000;
  const stayDate = (offset: number) => new Date(now.getTime() + offset * day).toISOString().slice(0, 10);
  const checkIn = stayDate(30);
  const checkOut = stayDate(32);
  const hasDeposit = page === "offer-with-payment" || page === "approved-offer-with-payment";
  const depositPercent = 30;
  const depositAmount = (total: number) => Math.round(total * depositPercent / 100);
  const cancellationPolicy = hotel.cancellationPolicy || (language === "it"
    ? "Cancellazione gratuita fino a 7 giorni prima dell’arrivo."
    : "Free cancellation up to 7 days before arrival.");
  const actionPath = `${PUBLIC_OFFER_PREVIEW_PATH}/sample-action`;
  const payment: OfferPaymentControls = {
    amountCents: depositAmount(demoOfferSnapshot.options[0]!.totalCents),
    currency: hotel.currency,
    actionPath,
    readOnly: true,
    paypalAvailable: paymentState !== "paypal-disabled",
    bankRequested: paymentState === "bank-requested" || paymentState === "bank-and-nexi-requested",
    nexiRequested: paymentState === "nexi-requested" || paymentState === "bank-and-nexi-requested",
    outcome: paymentState === "paypal-pending" ? "pending" : paymentState === "paypal-unavailable" ? "unavailable" : null,
    paid: paymentState === "paid",
    expired: paymentState === "expired",
    expiresAt: new Date(now.getTime() + day * (paymentState === "expired" ? -1 : 3)),
    timeZone: hotel.timezone,
    cancellationPolicy,
  };
  const media = mediaBaseUrl === undefined ? {} : { mediaBaseUrl };
  const stay = { ...demoOfferSnapshot.guestSnapshot, language, checkIn, checkOut };
  if (page === "payment-page") {
    return renderPaymentPage({ ...payment, ...media, hotel, stay, locale: language, requestedLanguage: language });
  }

  const state: OfferPageState = page === "expired" || page === "revoked" ? page : page.startsWith("approved-") ? "accepted" : "active";
  const websiteUrl = hotel.website || hotel.allowedOrigins?.[0] || null;
  const snapshot: OfferSnapshot = {
    ...demoOfferSnapshot,
    hotelSnapshot: {
      name: hotel.name, currency: hotel.currency, timezone: hotel.timezone,
      logoUrl: hotel.logoUrl ?? null, websiteUrl,
      ...(hotel.termsText ? { termsText: hotel.termsText } : {}),
      ...(hotel.bookingMethod ? { bookingMethod: hotel.bookingMethod } : {}),
    },
    guestSnapshot: stay,
    options: demoOfferSnapshot.options.map((option) => ({
      ...option,
      planName: language === "it" ? option.planName : "Flexible rate",
      currency: hotel.currency,
      nights: option.nights.map((night, index) => ({ ...night, date: stayDate(30 + index) })),
      ...(hasDeposit ? { depositPercent, depositCents: depositAmount(option.totalCents), attachPayment: true, cancellationPolicy }
        : hotel.cancellationPolicy ? { cancellationPolicy: hotel.cancellationPolicy } : {}),
    })),
  };
  return renderPublicOfferPage(snapshot, {
    ...media, hotel, websiteUrl, state, locale: language,
    acceptActionPath: actionPath,
    expiresAt: new Date(now.getTime() + day),
    readOnly: true,
    testMode: page === "test-offer" || page === "approved-test-offer",
    previewMode: page === "staff-preview",
    bookingFinalised: selection.bookingFinalised && (page === "approved-offer" || page === "approved-offer-with-payment"),
    ...(page === "approved-offer-with-payment" ? { payment: { ...payment, focus: true } } : {}),
  });
}
