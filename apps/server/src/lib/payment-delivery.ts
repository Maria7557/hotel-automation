import { randomUUID } from "node:crypto";
import { sentMessagesForDelivery } from "./offer-message-history.js";
import { BANK_TRANSFER_CONFIRMATION_KIND, HOTEL_PAYMENT_NOTICE_KIND, PAYMENT_LINK_KIND } from "../repositories/types.js";
import type { DeliveryRecord, DepositPayment, DepositPaymentContext, InquiryRecord, ManualPaymentRequest } from "../repositories/types.js";

export function paymentLinkExpired(payment: Pick<DepositPayment, "expiresAt">, now: Date) {
  return payment.expiresAt !== null && payment.expiresAt <= now;
}

export function firstPaymentLinkSentAt(closedAt: Date | null, paymentLinks: readonly DeliveryRecord[]) {
  let first = closedAt;
  for (const delivery of paymentLinks) {
    for (const message of sentMessagesForDelivery(delivery)) {
      const sentAt = new Date(message.sentAt);
      if (!first || sentAt < first) first = sentAt;
    }
  }
  return first;
}

export function paymentLinkRecipients(inquiry: Pick<InquiryRecord, "guestEmail" | "guestPhone">) {
  return [
    ...(inquiry.guestEmail ? [{ channel: "email" as const, recipient: inquiry.guestEmail }] : []),
    ...(inquiry.guestPhone && /^\+[1-9]\d{7,14}$/.test(inquiry.guestPhone)
      ? [{ channel: "whatsapp" as const, recipient: inquiry.guestPhone }] : []),
  ];
}

export function paymentDelivery(input: Pick<DeliveryRecord, "hotelId" | "inquiryId" | "offerVersionId" | "kind" | "channel" | "idempotencyKey" | "recipient" | "payload">, now: Date): DeliveryRecord {
  return {
    ...input, id: randomUUID(), state: "scheduled", attemptCount: 0, nextAttemptAt: now,
    providerMessageId: null, lastErrorCode: null, lastErrorMessage: null, processedAt: null, createdAt: now, updatedAt: now,
  };
}


export function paymentLinkDeliveries(
  inquiry: Pick<InquiryRecord, "id" | "hotelId" | "guestEmail" | "guestPhone">,
  offerId: string,
  urlCiphertext: string,
  deposit: Pick<DepositPayment, "amountCents" | "currency">,
  now: Date,
  renewed = false,
) {
  return paymentLinkRecipients(inquiry).map(({ channel, recipient }) => paymentDelivery({
    hotelId: inquiry.hotelId, inquiryId: inquiry.id, offerVersionId: offerId, kind: PAYMENT_LINK_KIND, channel, recipient,
    idempotencyKey: `payment-link:${offerId}:${channel}`,
    payload: { urlCiphertext, amountCents: deposit.amountCents, currency: deposit.currency, ...(renewed ? { renewed: true } : {}) },
  }, now));
}

export function manualPaymentDeliveries(
  { hotel, inquiry, payment }: Pick<DepositPaymentContext, "hotel" | "inquiry" | "payment">,
  { method, paymentUrlCiphertext, now }: ManualPaymentRequest,
  offerUrlCiphertext?: string,
) {
  const deposit = { amountCents: payment.amountCents, currency: payment.currency };
  const shared = { hotelId: hotel.id, inquiryId: inquiry.id, offerVersionId: payment.offerVersionId, channel: "email" as const };
  const notice = paymentDelivery({
    ...shared, kind: HOTEL_PAYMENT_NOTICE_KIND, recipient: hotel.email || payment.staffEmail,
    idempotencyKey: `payment-request:${payment.id}:${method}`,
    payload: { method, ...deposit },
  }, now);
  if (method !== "bank" || !inquiry.guestEmail) return [notice];
  return [notice, paymentDelivery({
    ...shared, kind: BANK_TRANSFER_CONFIRMATION_KIND, recipient: inquiry.guestEmail,
    idempotencyKey: `bank-transfer-confirmation:${payment.id}`,
    payload: { ...deposit, paymentUrlCiphertext: offerUrlCiphertext ?? paymentUrlCiphertext, ...(offerUrlCiphertext ? { offerUrlCiphertext } : {}) },
  }, now)];
}
