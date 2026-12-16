import type { StayPricing } from "@hotel/contracts";
import { copyFor, offerPriceBreakdown } from "@hotel/templates";
import type { HotelRequest } from "../api/types";
import { locale, t } from "../i18n";
import { offerMoney } from "../requests/offer-format";
import { formatTimestamp } from "../requests/presentation";

export function stayPricingForRequest(request: HotelRequest): StayPricing | null {
  if (request.totalLabel === "—") return null;
  const accepted = request.offers?.find(({ status }) => status === "accepted");
  return {
    ...accepted,
    totalCents: request.totalCents, currency: request.currency,
    depositPaidCents: request.depositPaidCents ?? null, depositPaidAt: request.depositPaidAt ?? null,
    bankTransferRequestedAt: request.bankTransferRequestedAt ?? null, nexiRequestedAt: request.nexiRequestedAt ?? null,
  };
}

export function formatStayPricing(price: StayPricing, stayNightsAlreadyShown?: number) {
  const { totalCents, currency, depositPaidAt, bankTransferRequestedAt, nexiRequestedAt } = price;
  // A quoted deposit or a request for payment doesn't confirm receipt.
  const paidCents = depositPaidAt ? price.depositPaidCents : 0;
  const details = depositPaidAt ? [`${t("PayPal deposit paid")} · ${formatTimestamp(depositPaidAt)}`] : [
    bankTransferRequestedAt && `${t("Bank transfer requested")} · ${formatTimestamp(bankTransferRequestedAt)}`,
    nexiRequestedAt && `${t("Nexi payment requested")} · ${formatTimestamp(nexiRequestedAt)}`,
  ].filter(Boolean);
  return {
    heading: copyFor(locale()).priceBreakdown,
    charges: offerPriceBreakdown(price, locale(), stayNightsAlreadyShown).charges,
    quotedDeposit: !depositPaidAt && price.depositCents
      ? `${t("Quoted deposit")} · ${offerMoney(price.depositCents, currency)}` : null,
    total: { label: t("Final price"), amount: offerMoney(totalCents, currency) },
    paid: { label: t("Paid"), amount: paidCents == null ? "—" : offerMoney(paidCents, currency), description: details.join("\n") },
    due: { label: t("Pay at check-in"), amount: paidCents == null ? "—" : offerMoney(Math.max(0, totalCents - paidCents), currency) },
  };
}

export function formatSchedulePricing(pricing: StayPricing, nights: number) {
  const { charges, total, paid, due, quotedDeposit } = formatStayPricing(pricing, nights);
  const amounts = new Map<string, { labels: string[]; amount: string; due: boolean }>();
  for (const row of [total, paid, due]) {
    const sameAmount = amounts.get(row.amount);
    if (sameAmount) {
      sameAmount.labels.push(row.label);
      sameAmount.due ||= row === due;
    } else {
      amounts.set(row.amount, { labels: [row.label], amount: row.amount, due: row === due });
    }
  }
  const details = charges.map(({ label, amount, calculation, description }) =>
    charges.length === 1 && !pricing.extras?.length && amount === total.amount
      ? calculation
      : [label, amount, calculation, description].filter(Boolean).join(" · "));
  return {
    amounts: [...amounts.values()].map(({ labels, amount, due }) => ({ label: labels.join(" · "), amount, due })),
    details: [...details, quotedDeposit, paid.description].filter(Boolean),
  };
}
