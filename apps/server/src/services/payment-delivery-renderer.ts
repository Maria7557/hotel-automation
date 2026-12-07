import { escapeHtml, guestPaymentCopy, renderBankTransferConfirmation, renderHotelEmailFooter, renderPaymentLinkMessage } from "@hotel/templates";
import { guestEmailLanguageFor } from "@hotel/contracts";
import { z } from "zod";
import { unsealPrivateValue } from "../lib/public-token.js";
import type { DeliveryRecord, HotelProfile, InquiryRecord, MessageSettings } from "../repositories/types.js";

const amount = z.object({ amountCents: z.number().int().positive(), currency: z.string().regex(/^[A-Z]{3}$/) });
const paymentLinkPayload = amount.extend({ urlCiphertext: z.string() });
const bankConfirmationPayload = amount.extend({ paymentUrlCiphertext: z.string(), offerUrlCiphertext: z.string().optional() });
const hotelNoticePayload = amount.extend({ method: z.enum(["bank", "nexi"]) });

export function renderPaymentLinkDelivery(hotel: HotelProfile, inquiry: InquiryRecord, delivery: DeliveryRecord, settings: MessageSettings | null, secret: string) {
  const { urlCiphertext, ...deposit } = paymentLinkPayload.parse(delivery.payload);
  const language = guestEmailLanguageFor(inquiry.locale);
  const message = renderPaymentLinkMessage({
    hotel, guestName: inquiry.guestName, reservationNumber: inquiry.reservationNumber, locale: language,
    ...deposit, url: unsealPrivateValue(urlCiphertext, secret), templates: settings?.translations?.[language]?.paymentLink,
  });
  return delivery.channel === "email" ? { channel: "email" as const, ...message }
    : { channel: "whatsapp" as const, text: message.whatsapp };
}

export function renderHotelPaymentNotice(hotel: HotelProfile, inquiry: InquiryRecord, delivery: DeliveryRecord) {
  const { amountCents, currency, method } = hotelNoticePayload.parse(delivery.payload);
  const language = guestEmailLanguageFor(hotel.locale) === "it" ? "it" : "en";
  const methodLabel = method === "bank" ? guestPaymentCopy(language).bank : "Nexi";
  const amount = new Intl.NumberFormat(language, { style: "currency", currency }).format(amountCents / 100);
  const subject = language === "it" ? `Richiesta di pagamento #${inquiry.reservationNumber} · ${methodLabel}`
    : `Payment request #${inquiry.reservationNumber} · ${methodLabel}`;
  const message = language === "it"
    ? `${inquiry.guestName} ha scelto ${methodLabel} per l’acconto di ${amount}. Contatta l’ospite per fornire le istruzioni di pagamento.`
    : `${inquiry.guestName} chose ${methodLabel} for the ${amount} deposit. Contact the guest with payment instructions.`;
  return {
    channel: "email" as const, subject, replyTo: inquiry.guestEmail,
    html: `<p>${escapeHtml(message)}</p>${renderHotelEmailFooter(hotel, language).html}`,
  };
}


export function renderBankTransferDelivery(hotel: HotelProfile, inquiry: InquiryRecord, delivery: DeliveryRecord, secret: string) {
  const { paymentUrlCiphertext, offerUrlCiphertext, ...deposit } = bankConfirmationPayload.parse(delivery.payload);
  return {
    channel: "email" as const,
    ...renderBankTransferConfirmation({
      hotel, guestName: inquiry.guestName, reservationNumber: inquiry.reservationNumber, locale: inquiry.locale, ...deposit,
      paymentUrl: unsealPrivateValue(paymentUrlCiphertext, secret),
      offerUrl: offerUrlCiphertext ? unsealPrivateValue(offerUrlCiphertext, secret) : undefined,
    }),
  };
}
