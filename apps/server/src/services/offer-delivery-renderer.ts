import {
  formatDate,
  formatMoney,
  guestOfferBoardLabel,
  languageFor,
  offerBoardLabel,
  renderAlternativeStayMessage,
  renderEmailHtml,
  renderEmailSubject,
  renderEmailText,
  renderMessageTemplate,
  renderProposalSubjectTemplate,
  renderWhatsAppText,
  renderOfferChoicesText,
  requirePublicOfferUrl,
  type HotelEmailProfile,
  type OfferSnapshot,
} from "@hotel/templates";

import type { MessageSettings } from "../repositories/types.js";
import { DEFAULT_GUEST_LANGUAGE, guestEmailLanguageFor, resolveGuestEmailTemplates, resolveMessageTemplates } from "@hotel/contracts";

export type RenderedOfferDelivery =
  | { channel: "email"; subject: string; text: string; html: string }
  | { channel: "whatsapp"; text: string };

export function renderOfferDelivery(input: {
  snapshot: Record<string, unknown>;
  hotel: HotelEmailProfile;
  proposalUrl: string;
  channel: "email" | "whatsapp";
  settings: MessageSettings | null;
}): RenderedOfferDelivery {
  const snapshot = requireOfferSnapshot(input.snapshot);
  const locale = snapshot.guestSnapshot.language ?? DEFAULT_GUEST_LANGUAGE;
  const publicOfferUrl = requirePublicOfferUrl(input.proposalUrl);
  if (snapshot.kind === "alternative_stays") {
    const { subject, text, html, whatsapp } = renderAlternativeStayMessage(snapshot, { publicOfferUrl, locale, hotel: input.hotel });
    return input.channel === "email" ? { channel: "email", subject, text, html } : { channel: "whatsapp", text: whatsapp };
  }
  if (input.channel === "whatsapp") {
    if (!input.settings) return { channel: "whatsapp", text: renderWhatsAppText(snapshot, { publicOfferUrl, locale }) };
    const { templates, language } = resolveMessageTemplates(input.settings, locale);
    const copyLocale = languageFor(language);
    const values = offerVariables(snapshot, publicOfferUrl, copyLocale);
    return {
      channel: "whatsapp",
      text: ensureBoard(renderMessageTemplate(templates.whatsappBodyTemplate, values), snapshot, copyLocale, publicOfferUrl),
    };
  }

  const language = guestEmailLanguageFor(locale);
  const selected = resolveGuestEmailTemplates(input.settings, language);
  const context = { publicOfferUrl, locale: language, hotel: input.hotel };
  if (!selected) {
    return {
      channel: "email",
      subject: renderEmailSubject(snapshot, context),
      text: renderEmailText(snapshot, context),
      html: renderEmailHtml(snapshot, context),
    };
  }
  const values = { ...offerVariables(snapshot, publicOfferUrl, language), meal_plan: guestOfferBoardLabel(snapshot, language) };
  const subject = renderProposalSubjectTemplate(selected.emailSubjectTemplate, values, language);
  const body = renderMessageTemplate(selected.emailBodyTemplate, values);
  return {
    channel: "email",
    subject,
    text: renderEmailText(snapshot, context, { body }),
    html: renderEmailHtml(snapshot, context, { subject, body }),
  };
}

function requireOfferSnapshot(value: Record<string, unknown>): OfferSnapshot {
  const hotel = value.hotelSnapshot;
  const guest = value.guestSnapshot;
  const options = value.options;
  if (
    typeof value.inquiryId !== "string" ||
    typeof hotel !== "object" ||
    hotel === null ||
    typeof guest !== "object" ||
    guest === null ||
    !Array.isArray(options)
  ) {
    throw new Error("Invalid offer snapshot.");
  }
  return value as unknown as OfferSnapshot;
}

function offerVariables(
  snapshot: OfferSnapshot,
  proposalUrl: string,
  locale: string,
): Record<string, string> {
  const lowestTotal = snapshot.options.reduce<number | null>(
    (lowest, option) =>
      lowest === null || option.totalCents < lowest ? option.totalCents : lowest,
    null,
  );
  return {
    guest_name: snapshot.guestSnapshot.name,
    meal_plan: snapshot.guestSnapshot.mealPlan ?? "",
    hotel_name: snapshot.hotelSnapshot.name,
    check_in: formatDate(snapshot.guestSnapshot.checkIn, locale),
    check_out: formatDate(snapshot.guestSnapshot.checkOut, locale),
    guest_count: String(
      snapshot.guestSnapshot.occupancy.adults +
        snapshot.guestSnapshot.occupancy.childAges.length,
    ),
    total: lowestTotal === null ? "" : formatMoney(lowestTotal, locale),
    offer_url: proposalUrl,
  };
}

function ensureOfferUrl(text: string, publicOfferUrl: string): string {
  return text.includes(publicOfferUrl) ? text : `${text.trim()}\n\n${publicOfferUrl}`;
}

function ensureBoard(text: string, snapshot: OfferSnapshot, locale: string, url: string): string {
  const label = offerBoardLabel(snapshot, locale);
  const choices = renderOfferChoicesText(snapshot, locale);
  const withChoices = choices && !text.includes(choices) ? `${text.trim()}\n\n${choices}` : text;
  return ensureOfferUrl(withChoices.includes(label) ? withChoices : `${label}\n\n${withChoices}`, url);
}
