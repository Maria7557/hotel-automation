import { locale as uiLocale } from "../i18n";
import { offerProposalId, type ExtraChargeMode, type ReservationOffer } from "@hotel/contracts";
import type { HotelRequest } from "../api/types";

export function groupOfferOptions(request: Pick<HotelRequest, "offers" | "proposals">) {
  const groups = new Map<string, ReservationOffer[]>();
  for (const option of request.offers ?? []) {
    const id = offerProposalId(option);
    const group = groups.get(id);
    if (group) group.push(option);
    else groups.set(id, [option]);
  }
  for (const proposal of request.proposals ?? []) {
    if (!groups.has(proposal.id)) groups.set(proposal.id, []);
  }
  return groups;
}

export const extraChargeLabels: Record<ExtraChargeMode, string> = {
  per_stay: "Once per stay", per_night: "Per night", per_guest: "Per guest", per_guest_per_night: "Per guest, per night",
};
export function offerMoney(cents: number, currency = "EUR"): string {
  return new Intl.NumberFormat(uiLocale(), { style: "currency", currency }).format(cents / 100);
}
export function newOfferKey(): string {
  return "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, (character) => {
    const value = Math.floor(Math.random() * 16);
    return (character === "x" ? value : (value & 3) | 8).toString(16);
  });
}
