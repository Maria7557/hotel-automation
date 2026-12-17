import type { TemplateLanguage } from "@hotel/contracts";
import { copyFor, formatDate, formatMoney, localeFor } from "./content.js";
import { guestPaymentMessageCopy } from "./guest-payment-message-copy.js";
import { requirePublicOfferUrl } from "./security.js";

export type GuestPaymentDetails = {
  checkIn?: string;
  checkOut?: string;
  amountCents?: number;
  currency?: string;
  expiresAt?: Date | null;
  timeZone?: string;
};

export function guestIntroduction(language: TemplateLanguage, guestName: string, introduction: string) {
  return [guestName && copyFor(language).greeting(guestName), introduction].filter(Boolean).join("\n");
}

export function guestPaymentDetails(input: GuestPaymentDetails, language: TemplateLanguage) {
  const copy = copyFor(language);
  const stay = input.checkIn && input.checkOut
    ? `${formatDate(input.checkIn, language)} – ${formatDate(input.checkOut, language)}` : "";
  const deposit = input.amountCents === undefined ? "" : formatMoney(input.amountCents, language, input.currency);
  const deadline = input.expiresAt ? formatPaymentDeadline(input.expiresAt, language, input.timeZone) : "";
  const rows = [
    { label: copy.stay, value: stay },
    { label: copy.deposit, value: deposit },
    { label: guestPaymentMessageCopy(language).linkExpiry, value: deadline },
  ].filter(({ value }) => value);
  return { stay, deposit, deadline, rows };
}

export function paymentDetailsText(rows: ReturnType<typeof guestPaymentDetails>["rows"]) {
  return rows.map(({ label, value }) => `${label}: ${value}`).join("\n");
}

export function formatDepositPercent(percent: number, language: TemplateLanguage) {
  return new Intl.NumberFormat(localeFor(language), { style: "percent", maximumFractionDigits: 2 }).format(percent / 100);
}

export function paymentOptionsUrl(value: string) {
  const url = new URL(requirePublicOfferUrl(value));
  if (/^\/proposal\/[A-Za-z0-9_-]+\/?$/.test(url.pathname)) {
    url.searchParams.set("payment", "1");
    url.hash = "payment-methods";
  }
  return url.href;
}

function formatPaymentDeadline(date: Date, language: TemplateLanguage, timeZone = "UTC") {
  const options = { day: "numeric", month: "long", year: "numeric", hour: "2-digit", minute: "2-digit", timeZoneName: "short" } as const;
  try {
    return new Intl.DateTimeFormat(localeFor(language), { ...options, timeZone }).format(date);
  } catch (error) {
    if (!(error instanceof RangeError)) throw error;
    return new Intl.DateTimeFormat(localeFor(language), { ...options, timeZone: "UTC" }).format(date);
  }
}
