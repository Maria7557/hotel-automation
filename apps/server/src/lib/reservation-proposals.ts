import { MAX_RESERVATION_OFFERS } from "@hotel/contracts";
import type { OfferRecord, ReservationOffersCreate } from "../repositories/types.js";
import { errors } from "./errors.js";

export function proposalHeads(offers: OfferRecord[]) {
  const heads = new Map<string, OfferRecord>();
  for (const offer of [...offers].sort((a, b) => b.version - a.version)) {
    const proposalId = offer.proposalId ?? offer.id;
    if (!heads.has(proposalId)) heads.set(proposalId, offer);
  }
  return [...heads.values()];
}

export function offerIsActive(offer: OfferRecord, now: Date) {
  return offer.state === "active" && offer.selectedOptionIndex === null && !offer.revokedAt && offer.expiresAt > now;
}

export function primaryProposal(heads: OfferRecord[], now: Date) {
  return heads.find((offer) => offer.acceptedAt || (offer.state === "active" && offer.selectedOptionIndex !== null))
    ?? heads.find((offer) => offerIsActive(offer, now)) ?? heads[0];
}

function optionCount({ snapshot }: Pick<OfferRecord, "snapshot">) {
  return Array.isArray(snapshot.options) ? snapshot.options.length : 0;
}

export function validateOfferWrite(existing: OfferRecord[], input: ReservationOffersCreate) {
  const heads = proposalHeads(existing);
  const base = heads.find(({ id }) => id === input.baseOfferId);
  if (input.baseOfferId && !base) throw errors.offersChanged();
  if (base && (base.state === "revoked" || base.revokedAt)) throw errors.offerRevoked();
  const count = heads.reduce((sum, offer) => sum + optionCount(offer), 0);
  const added = input.offers.reduce((sum, offer) => sum + optionCount(offer), 0);
  const replaced = base ? optionCount(base) : 0;
  if (count + added - replaced > MAX_RESERVATION_OFFERS && added > replaced) throw errors.offerLimit();
  // Independent proposals keep one choice. Legacy proposals may retain their grouped choices.
  if (base && added > Math.max(1, replaced)) throw errors.offersChanged();
  return base;
}
