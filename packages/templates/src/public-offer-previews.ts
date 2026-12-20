import type { BankTransferSettings, TemplateLanguage } from "@hotel/contracts";
import { demoHotelContact, demoOfferSnapshot } from "./demo.js";
import type { GuestPageHotel } from "./guest-page-header.js";
import { renderPublicOfferPage } from "./page.js";
import type { OfferPaymentControls } from "./payment-page.js";
import type { OfferPageState, OfferSnapshot } from "./types.js";

export const PUBLIC_OFFER_PREVIEW_PATH = "/proposal/examples";

export const publicOfferPreviewPages = [
  "offer", "alternative-stays", "offer-with-payment", "approved-offer", "approved-offer-with-payment",
  "expired", "revoked", "staff-preview",
] as const;
export const publicOfferPreviewPaymentStates = [
  "awaiting-payment", "paid", "expired",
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
  cancellationPolicy: string;
  bankTransfer?: BankTransferSettings | null;
  paypalAvailable?: boolean;
  photoUrls?: readonly string[];
};

export const demoPublicOfferPreviewHotel: PublicOfferPreviewHotel = {
  ...demoHotelContact,
  currency: "EUR",
  timezone: "Europe/Rome",
  cancellationPolicy: "Free cancellation up to 7 days before arrival. Later cancellations are charged the deposit.",
  paypalAvailable: true,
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
  const alternative = page === "alternative-stays";
  const approved = page === "approved-offer" || page === "approved-offer-with-payment";
  const hasDeposit = page === "offer-with-payment" || page === "approved-offer-with-payment";
  const depositPercent = 30;
  const depositAmount = (total: number) => Math.round(total * depositPercent / 100);
  const cancellationPolicy = hotel.cancellationPolicy.trim();
  const actionPath = `${PUBLIC_OFFER_PREVIEW_PATH}/sample-action`;
  const payment: OfferPaymentControls | undefined = hasDeposit ? {
    amountCents: depositAmount(demoOfferSnapshot.options[0]!.totalCents),
    currency: hotel.currency,
    actionPath,
    readOnly: true,
    paypalAvailable: hotel.paypalAvailable ?? false,
    bankTransferAvailable: Boolean(hotel.bankTransfer),
    reservationNumber: "12345",
    nexiRequested: false,
    outcome: null,
    paid: paymentState === "paid",
    expired: paymentState === "expired",
    expiresAt: new Date(now.getTime() + day * (paymentState === "expired" ? -1 : 3)),
    timeZone: hotel.timezone,
    cancellationPolicy,
    focus: true,
  } : undefined;
  const media = mediaBaseUrl === undefined ? {} : { mediaBaseUrl };
  const stay = { ...demoOfferSnapshot.guestSnapshot, language, checkIn, checkOut };
  const state: OfferPageState = page === "expired" || page === "revoked" ? page : approved ? "accepted" : "active";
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
    ...(alternative ? { kind: "alternative_stays", alternativeReason: { kind: "availability" } } : {}),
    options: (alternative ? [demoOfferSnapshot.options[0]!, demoOfferSnapshot.options[0]!] : demoOfferSnapshot.options).map((option, index) => {
      const arrival = alternative ? (index === 0 ? 28 : 32) : 30;
      return {
        ...option,
        planName: language === "it" ? option.planName : "Flexible rate",
        currency: hotel.currency,
        nights: option.nights.map((night, index) => ({ ...night, date: stayDate(arrival + index) })),
        ...(alternative ? { checkIn: stayDate(arrival), checkOut: stayDate(arrival + 2) } : {}),
        ...(hasDeposit ? { depositPercent, depositCents: depositAmount(option.totalCents), attachPayment: true } : {}),
        ...(cancellationPolicy ? { cancellationPolicy } : {}),
      };
    }),
  };
  return renderPublicOfferPage(snapshot, {
    ...media, hotel, websiteUrl, state, locale: language,
    acceptActionPath: actionPath,
    expiresAt: new Date(now.getTime() + day),
    readOnly: true,
    previewMode: page === "staff-preview",
    bookingFinalised: approved && selection.bookingFinalised,
    ...(payment ? { payment } : {}),
  });
}
