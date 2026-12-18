import { renderAlternativeStayTemplate } from "./alternative-stay-message.js";
import { hotelEmailTemplateKinds, hotelWhatsAppTemplateKinds, type HotelEmailTemplate, type HotelEmailTemplateKind, type HotelWhatsAppTemplate, type MessageTemplateSettings, type TemplateLanguage } from "@hotel/contracts";
import { resolveLanguage, translate, type Language } from "@hotel/i18n";
import { renderBankTransferConfirmation } from "./bank-transfer-confirmation.js";
import { emailDisplayText } from "./email-display-text.js";
import { renderHotelEmailFooter, type HotelEmailProfile } from "./hotel-email-footer.js";
import { guestPaymentCopy } from "./guest-payment-copy.js";
import { renderGuestReminderTemplate } from "./guest-reminder.js";
import { renderInquiryConfirmation } from "./inquiry-confirmation.js";
import { renderOfferEmailTemplate, renderOfferWhatsAppTemplate } from "./messages.js";
import { renderPaymentLinkMessage } from "./payment-link-email.js";
import { escapeHtml, safeHeaderText } from "./security.js";

type TemplateHotel = HotelEmailProfile & { logoUrl: string | null; locale: string };
type TemplateContext = {
  hotel: TemplateHotel;
  settings: MessageTemplateSettings | null;
  language: TemplateLanguage;
  staffLanguage: Language;
};

function hotelMessage(hotel: HotelEmailProfile, language: Language, subject: string, message: string) {
  const footer = renderHotelEmailFooter(hotel, language);
  const text = emailDisplayText(message);
  return {
    subject: safeHeaderText(subject),
    text: `${text}\n\n${footer.text}`,
    html: `<p>${escapeHtml(text).replace(/\r\n?|\n/g, "<br>")}</p>${footer.html}`,
  };
}

export function renderMailConnectionConfirmation(hotel: HotelEmailProfile) {
  return hotelMessage(hotel, "en", "Your hotel mail connection is ready", "This test confirms that your hotel can send email.");
}

export function renderNewRequestNotification(hotel: HotelEmailProfile, language: Language, request?: {
  mealPlan: string | null;
  guestName: string;
  checkIn: string;
  checkOut: string;
  attentionReason: string | null;
}) {
  if (!request) return hotelMessage(hotel, language, translate(language, "New request"), "\n — ");
  const { mealPlan, guestName, checkIn, checkOut, attentionReason } = request;
  const board = mealPlan ?? translate(language, "Board needed");
  return hotelMessage(hotel, language,
    `${board} · ${translate(language, "New request: {{v0}}", { v0: guestName })}`,
    `${board} · ${guestName}\n${checkIn} — ${checkOut}${attentionReason ? `\n${translate(language, "Needs attention: {{v0}}", { v0: attentionReason })}` : ""}`,
  );
}

export function renderHotelPaymentRequest(hotel: HotelEmailProfile & { locale: string }, request?: {
  guestName: string;
  reservationNumber: string;
  amountCents: number;
  currency: string;
  method: "bank" | "nexi";
}) {
  const language = resolveLanguage(hotel.locale);
  const method = request && (request.method === "bank" ? guestPaymentCopy(language).bank : "Nexi");
  const amount = request ? new Intl.NumberFormat(language, { style: "currency", currency: request.currency }).format(request.amountCents / 100) : "";
  const title = language === "it" ? "Richiesta di pagamento" : "Payment request";
  const subject = request ? `${title} #${request.reservationNumber} · ${method}` : title;
  const message = language === "it"
    ? `${request?.guestName ?? ""} ha scelto ${method ?? ""} per l’acconto di ${amount}. Contatta l’ospite per fornire le istruzioni di pagamento.`
    : `${request?.guestName ?? ""} chose ${method ?? ""} for the ${amount} deposit. Contact the guest with payment instructions.`;
  return hotelMessage(hotel, language, subject, message);
}

const renderTemplate: Record<HotelEmailTemplateKind, (context: TemplateContext) => Omit<HotelEmailTemplate, "kind">> = {
  inquiry_confirmation: ({ hotel, language }) => renderInquiryConfirmation(hotel, null, language),
  alternative_stays: ({ hotel, language }) => renderAlternativeStayTemplate(hotel, language),
  stay_proposal: ({ hotel, language, settings }) => renderOfferEmailTemplate(hotel, language, settings),
  offer_review_reminder: ({ hotel, language }) => renderGuestReminderTemplate({ hotel, locale: language, payment: false }),
  payment_link: ({ hotel, language, settings }) => renderPaymentLinkMessage({
    hotel, locale: language, templates: settings?.translations?.[language]?.paymentLink,
  }),
  payment_reminder: ({ hotel, language }) => renderGuestReminderTemplate({ hotel, locale: language, payment: true }),
  bank_transfer_confirmation: ({ hotel, language }) => renderBankTransferConfirmation({ hotel, locale: language }),
  hotel_payment_request: ({ hotel }) => renderHotelPaymentRequest(hotel),
  new_request_notification: ({ hotel, staffLanguage }) => renderNewRequestNotification(hotel, staffLanguage),
};

export function renderHotelEmailTemplate(kind: HotelEmailTemplateKind, context: TemplateContext): HotelEmailTemplate {
  const { subject, html, text } = renderTemplate[kind](context);
  return { kind, subject, html, text };
}

export function renderHotelEmailTemplates(context: TemplateContext): HotelEmailTemplate[] {
  return hotelEmailTemplateKinds.map((kind) => renderHotelEmailTemplate(kind, context));
}

export function renderHotelMessageTemplates(context: TemplateContext) {
  const { hotel, language, settings } = context;
  const whatsappTemplates = hotelWhatsAppTemplateKinds.map((kind): HotelWhatsAppTemplate => {
    if (kind === "alternative_stays") {
      const message = renderAlternativeStayTemplate(hotel, language);
      return { kind, name: message.subject, text: message.whatsapp };
    }
    if (kind === "stay_proposal") return { kind, ...renderOfferWhatsAppTemplate(hotel, language, settings) };
    const message = kind === "payment_link"
      ? renderPaymentLinkMessage({ hotel, locale: language, templates: settings?.translations?.[language]?.paymentLink })
      : renderGuestReminderTemplate({ hotel, locale: language, payment: kind === "payment_reminder" });
    return { kind, name: message.whatsappTitle, text: message.whatsapp };
  });
  return { templates: renderHotelEmailTemplates(context), whatsappTemplates };
}
