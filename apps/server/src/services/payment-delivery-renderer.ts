import { renderBankTransferConfirmation, renderHotelPaymentRequest, renderPaymentLinkMessage } from "@hotel/templates";
import { guestEmailLanguageFor } from "@hotel/contracts";
import { z } from "zod";
import { unsealPrivateValue } from "../lib/public-token.js";
import type { DeliveryRecord, DepositPayment, HotelProfile, InquiryRecord, MessageSettings } from "../repositories/types.js";

const amount = z.object({ amountCents: z.number().int().positive(), currency: z.string().regex(/^[A-Z]{3}$/) });
const paymentLinkPayload = amount.extend({ urlCiphertext: z.string() });
const bankConfirmationPayload = amount.extend({ paymentUrlCiphertext: z.string(), offerUrlCiphertext: z.string().optional() });
const hotelNoticePayload = amount.extend({ method: z.enum(["bank", "nexi"]) });

export function renderPaymentLinkDelivery(hotel: HotelProfile, inquiry: InquiryRecord, delivery: DeliveryRecord, settings: MessageSettings | null, secret: string, payment: DepositPayment | null, proposalAccepted: boolean) {
  const { urlCiphertext, ...deposit } = paymentLinkPayload.parse(delivery.payload);
  const language = guestEmailLanguageFor(inquiry.locale);
  const message = renderPaymentLinkMessage({
    hotel, guestName: inquiry.guestName, checkIn: inquiry.checkIn, checkOut: inquiry.checkOut, locale: language,
    ...deposit, expiresAt: payment?.expiresAt ?? null, timeZone: hotel.timezone,
    url: unsealPrivateValue(urlCiphertext, secret), templates: settings?.translations?.[language]?.paymentLink, proposalAccepted,
  });
  return delivery.channel === "email" ? { channel: "email" as const, ...message }
    : { channel: "whatsapp" as const, text: message.whatsapp };
}

export function renderHotelPaymentNotice(hotel: HotelProfile, inquiry: InquiryRecord, delivery: DeliveryRecord) {
  return {
    channel: "email" as const, replyTo: inquiry.guestEmail,
    ...renderHotelPaymentRequest(hotel, {
      ...hotelNoticePayload.parse(delivery.payload), guestName: inquiry.guestName, reservationNumber: inquiry.reservationNumber,
    }),
  };
}


export function renderBankTransferDelivery(hotel: HotelProfile, inquiry: InquiryRecord, delivery: DeliveryRecord, secret: string) {
  const { paymentUrlCiphertext, offerUrlCiphertext, ...deposit } = bankConfirmationPayload.parse(delivery.payload);
  return {
    channel: "email" as const,
    ...renderBankTransferConfirmation({
      hotel, guestName: inquiry.guestName, checkIn: inquiry.checkIn, checkOut: inquiry.checkOut, locale: inquiry.locale, ...deposit,
      instructionsOnPage: Boolean(hotel.bankTransfer),
      ...(offerUrlCiphertext ? { offerUrl: unsealPrivateValue(offerUrlCiphertext, secret) }
        : { paymentUrl: unsealPrivateValue(paymentUrlCiphertext, secret) }),
    }),
  };
}
