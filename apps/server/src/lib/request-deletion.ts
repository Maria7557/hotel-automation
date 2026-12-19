import { createHash } from "node:crypto";
import type { RequestDeletionPreview } from "@hotel/contracts";
import type { DashboardFacts, InquiryRecord, OfferRecord } from "../repositories/types.js";
import { errors } from "./errors.js";

export type InquiryDeletionBlock = "accepted" | "payment" | "sending" | null;

export function inquiryDeletionBlock(inquiry: InquiryRecord, offers: OfferRecord[], facts: Pick<DashboardFacts, "deliveries" | "depositPayments">): InquiryDeletionBlock {
  if (inquiry.closedAt || inquiry.bookingFinalisedAt || inquiry.bookingCancelledAt ||
    offers.some((offer) => offer.state === "accepted" || offer.acceptedAt || offer.selectedOptionIndex !== null)) return "accepted";
  if (facts.depositPayments?.some(({ inquiryId }) => inquiryId === inquiry.id)) return "payment";
  if (facts.deliveries.some(({ inquiryId, state }) => inquiryId === inquiry.id && state === "processing")) return "sending";
  return null;
}

export function assertInquiryDeletable(block: InquiryDeletionBlock) {
  if (block === "accepted") throw errors.reservationAccepted();
  if (block === "payment") throw errors.paymentStarted();
  if (block === "sending") throw errors.inquiryDeliveryInProgress();
}

export function requestDeletionPlan(rows: { id: string; block: InquiryDeletionBlock }[]): { ids: string[]; preview: RequestDeletionPreview } {
  const ids = rows.filter(({ block }) => block === null).map(({ id }) => id).sort();
  const skipped = rows.length - ids.length;
  return { ids, preview: {
    count: ids.length,
    skipped,
    revision: createHash("sha256").update(JSON.stringify([ids, skipped])).digest("hex"),
  } };
}
