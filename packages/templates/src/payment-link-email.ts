import { guestEmailLanguageFor, type PaymentLinkTemplates } from "@hotel/contracts";
import type { HotelEmailProfile } from "./hotel-email-footer.js";
import { standaloneEmailSubject } from "./security.js";
import { copyFor, formatDate } from "./content.js";
import { emailParagraphHtml, guestMessageSubject, renderGuestEmailLayout, renderGuestEmailText, splitTemplatedEmailBody } from "./guest-email-layout.js";
import { guestIntroduction, guestPaymentDetails, paymentDetailsText, paymentOptionsUrl, type GuestPaymentDetails } from "./guest-payment-details.js";
import { guestPaymentMessageCopy } from "./guest-payment-message-copy.js";
import { renderMessageTemplate } from "./messages.js";

type PaymentMessage = GuestPaymentDetails & {
  hotel: HotelEmailProfile & { logoUrl?: string | null };
  guestName?: string;
  locale?: string;
};

const paymentDetailPlaceholder = /\{\{\s*(?:deposit|stay|check_in|check_out|payment_link_expires_at)\s*\}\}/;

export function renderPaymentLinkEmailDraft(hotel: HotelEmailProfile, locale?: string, details?: GuestPaymentDetails & { guestName: string; url?: string; proposalAccepted?: boolean }) {
  const language = guestEmailLanguageFor(locale);
  const copy = guestPaymentMessageCopy(language);
  return {
    subject: guestMessageSubject(copy.title, hotel.name),
    text: renderGuestEmailText({
      language, hotel, introduction: guestIntroduction(language, details?.guestName ?? "", details?.proposalAccepted === false ? copy.reminderIntroduction : copy.introduction),
      actions: details?.url ? [{ label: copy.action, url: paymentOptionsUrl(details.url) }] : [],
      details: copy.help,
    }),
  };
}

export function renderPaymentLinkMessage(input: PaymentMessage & {
  url?: string;
  templates?: PaymentLinkTemplates | undefined;
  reminder?: boolean;
  proposalAccepted?: boolean;
}) {
  const { hotel, guestName = "", templates, reminder } = input;
  const language = guestEmailLanguageFor(input.locale);
  const copy = guestPaymentMessageCopy(language);
  const url = input.url === undefined ? undefined : paymentOptionsUrl(input.url);
  const title = reminder ? copy.reminderTitle : copy.title;
  const defaultIntroduction = guestIntroduction(language, guestName, reminder || input.proposalAccepted === false ? copy.reminderIntroduction : copy.introduction);
  const { deposit, stay, deadline, rows } = guestPaymentDetails(reminder ? input : {}, language);
  const values = {
    hotel_name: hotel.name, guest_name: guestName, deposit, stay, payment_url: url ?? "", payment_link_expires_at: deadline,
    check_in: reminder && input.checkIn ? formatDate(input.checkIn, language) : "",
    check_out: reminder && input.checkOut ? formatDate(input.checkOut, language) : "",
  };
  const subjectTemplate = templates?.emailSubjectTemplate;
  const subject = subjectTemplate && (reminder || !paymentDetailPlaceholder.test(subjectTemplate)) && standaloneEmailSubject(
    renderMessageTemplate(stripReservationReference(subjectTemplate, false), values),
  ) || guestMessageSubject(title, hotel.name);
  const action = { label: copy.action, url };
  const summaryAndHelp = (customCopy: string) => [
    customCopy, paymentDetailsText(rows.filter(({ value }) => !customCopy.includes(value))), copy.help,
  ].filter(Boolean).join("\n\n");
  const parts = (template?: string) => {
    if (!template) return { introduction: defaultIntroduction, details: summaryAndHelp("") };
    const bodyWithoutDetails = reminder ? template : template.split(/\r?\n/)
      .filter((line) => !paymentDetailPlaceholder.test(line)).join("\n");
    const bodyTemplate = stripReservationReference(bodyWithoutDetails)
      .replace(/^[^{}\r\n]+[:：][ \t]*\{\{\s*payment_url\s*\}\}[ \t]*$/gm, "");
    const body = renderMessageTemplate(bodyTemplate, values);
    const sections = splitTemplatedEmailBody(body, action);
    const startsWithDetails = [deposit, stay, deadline, values.check_in, values.check_out]
      .some((value) => value && sections.introduction.includes(value));
    const greeting = guestName && copyFor(language).greeting(guestName);
    const introduction = !startsWithDetails && sections.introduction && sections.introduction !== greeting
      ? sections.introduction : defaultIntroduction;
    const customCopy = [startsWithDetails && sections.introduction, sections.details].filter(Boolean).join("\n\n");
    return { introduction, details: summaryAndHelp(customCopy) };
  };
  const { introduction, details } = parts(templates?.emailBodyTemplate);
  const whatsapp = parts(templates?.whatsappBodyTemplate);
  const whatsappTitle = guestMessageSubject(title, hotel.name);
  return {
    subject,
    text: renderGuestEmailText({ language, hotel, introduction, actions: [action], details }),
    whatsappTitle,
    whatsapp: [
      whatsappTitle, whatsapp.introduction, url ? `${action.label}: ${url}` : action.label, whatsapp.details,
    ].join("\n\n"),
    html: renderGuestEmailLayout({
      language, title: subject, heading: templates?.emailSubjectTemplate ? subject : title,
      hotel, introductionHtml: emailParagraphHtml(introduction), actions: [action],
      detailsHtml: `        <p style="margin:0;font-size:16px;line-height:24px">${emailParagraphHtml(details)}</p>`,
    }),
  };
}

function stripReservationReference(template: string, removeReferenceLines = true) {
  // Retire the placeholder in saved templates as well as the built-in copy.
  const lines = removeReferenceLines ? template.split(/\r\n?|\n/) : [template];
  return lines.map((line) => {
    if (!/\{\{\s*reservation_number\s*\}\}/.test(line)) return line;
    if (removeReferenceLines && /^[^{}]*\{\{\s*reservation_number\s*\}\}[.:; \t]*$/.test(line)) return "";
    return line.replace(/(?:[ \t]*[·|–—-][ \t]*)?[ \t]*#?\{\{\s*reservation_number\s*\}\}(?:[ \t]*[·|–—-][ \t]*)?/g, (match, offset: number) =>
      offset > 0 && offset + match.length < line.length && /[·|–—-][ \t]*$/.test(match) ? " — " : "");
  }).join("\n").trim();
}
