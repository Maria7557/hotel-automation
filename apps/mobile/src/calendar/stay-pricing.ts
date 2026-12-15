import type { StayPricing } from "@hotel/contracts";
import type { HotelRequest } from "../api/types";
import { t } from "../i18n";
import { offerMoney } from "../requests/offer-format";
import { formatTimestamp } from "../requests/presentation";

export function stayPricingForRequest(request: HotelRequest): StayPricing | null {
  if (request.totalLabel === "—") return null;
  return {
    totalCents: request.totalCents, currency: request.currency,
    depositPaidCents: request.depositPaidCents ?? null, depositPaidAt: request.depositPaidAt ?? null,
    bankTransferRequestedAt: request.bankTransferRequestedAt ?? null, nexiRequestedAt: request.nexiRequestedAt ?? null,
  };
}

export function formatStayPricing(price: StayPricing) {
  const { totalCents, currency, depositPaidAt, bankTransferRequestedAt, nexiRequestedAt } = price;
  // A quoted deposit or a request for payment doesn't confirm receipt.
  const paidCents = depositPaidAt ? price.depositPaidCents : 0;
  const details = depositPaidAt ? [`${t("PayPal deposit paid")} · ${formatTimestamp(depositPaidAt)}`] : [
    bankTransferRequestedAt && `${t("Bank transfer requested")} · ${formatTimestamp(bankTransferRequestedAt)}`,
    nexiRequestedAt && `${t("Nexi payment requested")} · ${formatTimestamp(nexiRequestedAt)}`,
  ].filter(Boolean);
  return {
    total: { label: t("Final price"), amount: offerMoney(totalCents, currency) },
    paid: { label: t("Paid"), amount: paidCents == null ? "—" : offerMoney(paidCents, currency), description: details.join("\n") },
    due: { label: t("Pay at check-in"), amount: paidCents == null ? "—" : offerMoney(Math.max(0, totalCents - paidCents), currency) },
  };
}
