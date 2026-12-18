import { proposalExpiresAt, type ExpirationSettings } from "@hotel/contracts";
import { offerIsActive } from "./reservation-proposals.js";
import { paymentDelivery, paymentLinkExpired } from "./payment-delivery.js";
import { OFFER_REMINDER_KIND, PAYMENT_LINK_KIND, PAYMENT_REMINDER_KIND } from "../repositories/types.js";
import type { DeliveryRecord, DepositPayment, InquiryRecord, OfferRecord } from "../repositories/types.js";

export function isGuestReminder(kind: string) {
  return kind === OFFER_REMINDER_KIND || kind === PAYMENT_REMINDER_KIND;
}

export function paymentAwaitingGuest(payment: DepositPayment, now: Date) {
  return !payment.paidAt && !payment.bankRequestedAt && !payment.nexiRequestedAt
    && !payment.paypalOrderId && payment.paypalAttempt === 1 && !paymentLinkExpired(payment, now);
}

export function guestReminderDelivery(
  source: DeliveryRecord, settings: ExpirationSettings, now: Date,
  { offer, payment, urlCiphertext }: { offer?: OfferRecord; payment?: DepositPayment; urlCiphertext: unknown },
) {
  const isPayment = source.kind === PAYMENT_LINK_KIND;
  if (!isPayment && offer?.snapshot.kind === "alternative_stays" && Array.isArray(offer.snapshot.options) && !offer.snapshot.options.length) return null;
  const delay = isPayment ? settings.paymentReminderHours : settings.offerReminderHours;
  const expiration = isPayment ? payment?.expiresAt : offer?.expiresAt;
  if (delay === null || !expiration || typeof urlCiphertext !== "string") return null;
  const nextAttemptAt = proposalExpiresAt(now, delay);
  if (nextAttemptAt >= expiration) return null;
  const kind = isPayment ? PAYMENT_REMINDER_KIND : OFFER_REMINDER_KIND;
  const period = isPayment ? `${payment!.id}:${expiration.getTime()}` : source.offerVersionId;
  return {
    ...paymentDelivery({
      hotelId: source.hotelId, inquiryId: source.inquiryId, offerVersionId: source.offerVersionId, kind,
      channel: source.channel, recipient: source.recipient,
      idempotencyKey: `${kind}:${period}:${source.channel}`,
      payload: { urlCiphertext, expiresAt: expiration.getTime(), language: source.payload.language },
    }, now),
    nextAttemptAt,
  };
}

export function reminderSuppressed(
  delivery: DeliveryRecord, settings: ExpirationSettings, inquiry: InquiryRecord | null,
  offer: OfferRecord | null, payment: DepositPayment | null, now: Date,
) {
  if (!inquiry || inquiry.bookingFinalisedAt) return true;
  if (delivery.kind === PAYMENT_REMINDER_KIND) {
    return settings.paymentReminderHours === null || offer?.state !== "accepted" || !offer.acceptedAt
      || !payment || payment.offerVersionId !== offer.id || !paymentAwaitingGuest(payment, now)
      || payment.expiresAt?.getTime() !== delivery.payload.expiresAt;
  }
  return settings.offerReminderHours === null || inquiry.closedAt !== null || !offer || !offerIsActive(offer, now)
    || offer.expiresAt.getTime() !== delivery.payload.expiresAt;
}
