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

export type InquiryDeletionCandidate = { id: string; block: InquiryDeletionBlock; roomRemoved: boolean };

export function canArchiveRequest({ block, roomRemoved }: InquiryDeletionCandidate) {
  return roomRemoved && (block === "accepted" || block === "payment");
}

export function requestDeletionPlan(rows: InquiryDeletionCandidate[]) {
  const ids = rows.filter(({ block }) => block === null).map(({ id }) => id).sort();
  const archiveIds = rows.filter(canArchiveRequest).map(({ id }) => id).sort();
  const count = ids.length + archiveIds.length;
  const skipped = rows.length - count;
  const preview: RequestDeletionPreview = {
    count, archived: archiveIds.length, skipped,
    revision: createHash("sha256").update(JSON.stringify([ids, archiveIds, skipped])).digest("hex"),
  };
  return { ids, archiveIds, preview };
}

export function selectedRequestDeletionPlan(rows: InquiryDeletionCandidate[], ids: string[], archiveIds: string[]) {
  if (rows.length !== new Set(ids).size) throw errors.requestDeletionChanged();
  const toArchive = new Set(archiveIds);
  for (const row of rows) {
    if (toArchive.has(row.id)) {
      if (!canArchiveRequest(row)) throw errors.requestDeletionChanged();
    } else {
      assertInquiryDeletable(row.block);
    }
  }
  return requestDeletionPlan(rows);
}
