import type { DeliveryRecord, OfferRecord } from "../repositories/types.js";

export function proposalUrlCiphertext(
  offer: Pick<OfferRecord, "id" | "deliveryVersionId" | "proposalUrlCiphertext">,
  deliveries: ReadonlyArray<Pick<DeliveryRecord, "offerVersionId" | "kind" | "payload">>,
) {
  return offer.proposalUrlCiphertext ?? deliveries
    .filter((delivery) => delivery.kind === "offer"
      && (delivery.offerVersionId === offer.id || delivery.offerVersionId === (offer.deliveryVersionId ?? offer.id)))
    .map((delivery) => delivery.payload.proposalUrlCiphertext)
    .find((value): value is string => typeof value === "string");
}
