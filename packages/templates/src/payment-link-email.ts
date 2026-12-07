import { guestEmailLanguageFor, type PaymentLinkTemplates, type TemplateLanguage } from "@hotel/contracts";
import { renderHotelEmailFooter, type HotelEmailProfile } from "./hotel-email-footer.js";
import { escapeHtml, requirePublicOfferUrl, safeHeaderText } from "./security.js";
import { copyFor, formatMoney } from "./content.js";
import { renderGuestEmailLayout, renderGuestEmailText, splitTemplatedEmailBody } from "./guest-email-layout.js";
import { renderMessageTemplate } from "./messages.js";

export const paymentLinkSubjects: Record<TemplateLanguage, string> = {
  en: "Payment link",
  it: "Link per il pagamento",
  fr: "Lien de paiement",
  de: "Zahlungslink",
  es: "Enlace de pago",
  pt: "Link de pagamento",
  nl: "Betaallink",
  pl: "Link do płatności",
  uk: "Посилання для оплати",
  ru: "Ссылка для оплаты",
  ro: "Link de plată",
  cs: "Odkaz k platbě",
  el: "Σύνδεσμος πληρωμής",
  hu: "Fizetési link",
  sv: "Betalningslänk",
  da: "Betalingslink",
  no: "Betalingslenke",
  fi: "Maksulinkki",
  bg: "Линк за плащане",
  hr: "Poveznica za plaćanje",
  sr: "Линк за плаћање",
  sk: "Odkaz na platbu",
  sl: "Povezava za plačilo",
  et: "Makselink",
  lv: "Maksājuma saite",
  lt: "Mokėjimo nuoroda",
  be: "Спасылка для аплаты",
  tr: "Ödeme bağlantısı",
};

export function renderPaymentLinkEmailDraft(hotel: HotelEmailProfile, locale?: string) {
  const language = guestEmailLanguageFor(locale);
  return {
    subject: safeHeaderText(`${paymentLinkSubjects[language]} — ${hotel.name}`),
    text: `\n\n${renderHotelEmailFooter(hotel, language).text}`,
  };
}


export function renderPaymentLinkMessage(input: {
  hotel: HotelEmailProfile & { logoUrl?: string | null };
  guestName?: string;
  reservationNumber?: string;
  locale?: string;
  amountCents?: number;
  currency?: string;
  url?: string;
  templates?: PaymentLinkTemplates | undefined;
}) {
  const { hotel, locale, guestName = "", reservationNumber = "", amountCents, currency, templates } = input;
  const language = guestEmailLanguageFor(locale);
  const copy = copyFor(language);
  const url = input.url === undefined ? undefined : requirePublicOfferUrl(input.url);
  const title = paymentLinkSubjects[language];
  const deposit = amountCents === undefined ? "" : formatMoney(amountCents, language, currency);
  const values = { hotel_name: hotel.name, guest_name: guestName, reservation_number: reservationNumber, deposit, payment_url: url ?? "" };
  const summary = `${copy.deposit}: ${deposit}${reservationNumber ? ` · #${reservationNumber}` : ""}`.trimEnd();
  const greeting = copy.greeting(guestName);
  const defaultBody = `${greeting}\n\n${summary}`;
  const subject = templates?.emailSubjectTemplate && safeHeaderText(renderMessageTemplate(templates.emailSubjectTemplate, values))
    || safeHeaderText(`${title} — ${hotel.name}`);
  const withRequiredSummary = (text: string) =>
    deposit && reservationNumber && text.includes(deposit) && text.includes(reservationNumber) ? text : `${text}\n\n${summary}`.trim();
  const action = { label: title, url };
  const body = templates?.emailBodyTemplate ? renderMessageTemplate(templates.emailBodyTemplate, values) : greeting;
  const sections = splitTemplatedEmailBody(body, action);
  const startsWithDetails = (deposit && sections.introduction.includes(deposit)) || (reservationNumber && sections.introduction.includes(reservationNumber));
  const introduction = startsWithDetails ? greeting : sections.introduction || greeting;
  const details = withRequiredSummary(startsWithDetails
    ? [sections.introduction, sections.details].filter(Boolean).join("\n\n")
    : sections.details);
  const cta = url ? `${title}: ${url}` : title;
  const withRequiredLink = (text: string) => text.includes(url ?? cta) ? text : `${text}\n\n${cta}`;
  const whatsapp = templates?.whatsappBodyTemplate
    ? withRequiredSummary(renderMessageTemplate(templates.whatsappBodyTemplate, values).trim())
    : `${defaultBody}\n\n${cta}\n${hotel.name}`;
  return {
    subject,
    text: renderGuestEmailText({ language, hotel, introduction, actions: [action], details }),
    whatsapp: withRequiredLink(whatsapp),
    html: renderGuestEmailLayout({
      language, title, hotel, introductionHtml: escapeHtml(introduction), actions: [action],
      detailsHtml: `        <p style="margin:0;font-size:16px;line-height:24px">${escapeHtml(details).replaceAll("\n", "<br>")}</p>`,
    }),
  };
}
