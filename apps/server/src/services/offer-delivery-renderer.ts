import {
  escapeHtml,
  formatDate,
  formatMoney,
  languageFor,
  offerBoardLabel,
  renderOfferBoardBadge,
  renderEmailHtml,
  renderEmailSubject,
  renderEmailText,
  renderHotelEmailFooter,
  renderWhatsAppText,
  renderOfferChoicesText,
  requirePublicOfferUrl,
  safeHeaderText,
  type HotelEmailProfile,
  type OfferSnapshot,
} from "@hotel/templates";

import type { MessageSettings } from "../repositories/types.js";
import { DEFAULT_GUEST_LANGUAGE, guestEmailLanguageFor, resolveGuestEmailTemplates, resolveMessageTemplates, type TemplateLanguage } from "@hotel/contracts";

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
  if (input.channel === "whatsapp") {
    if (!input.settings) return { channel: "whatsapp", text: renderWhatsAppText(snapshot, { publicOfferUrl, locale }) };
    const { templates, language } = resolveMessageTemplates(input.settings, locale);
    const copyLocale = languageFor(language);
    const values = offerVariables(snapshot, publicOfferUrl, copyLocale);
    return {
      channel: "whatsapp",
      text: ensureBoard(renderText(templates.whatsappBodyTemplate, values), snapshot, copyLocale, publicOfferUrl),
    };
  }

  const language = guestEmailLanguageFor(locale);
  const selected = resolveGuestEmailTemplates(input.settings, language);
  if (!selected) {
    const context = { publicOfferUrl, locale: language, hotel: input.hotel };
    return {
      channel: "email",
      subject: renderEmailSubject(snapshot, context),
      text: renderEmailText(snapshot, context),
      html: renderEmailHtml(snapshot, context),
    };
  }
  const values = offerVariables(snapshot, publicOfferUrl, language);
  const subject = safeHeaderText(`${offerBoardLabel(snapshot, language)} · ${renderText(selected.emailSubjectTemplate, values)}`);
  const text = ensureBoard(renderText(selected.emailBodyTemplate, values), snapshot, language, publicOfferUrl);
  const footer = renderHotelEmailFooter(input.hotel, language);
  return {
    channel: "email",
    subject,
    text: `${text}\n\n${footer.text}`,
    html: safeEmailHtml(subject, text, renderOfferBoardBadge(snapshot, language), language, footer.html),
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

function renderText(template: string, values: Readonly<Record<string, string>>): string {
  return template.replace(
    /{{\s*([a-z_][a-z0-9_]*)\s*}}/g,
    (_match, variable: string) => values[variable] ?? "",
  );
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

function safeEmailHtml(subject: string, text: string, board: string, language: TemplateLanguage, footer: string): string {
  const safeBody = escapeHtml(text).replace(/\n/g, "<br>");
  return `<!doctype html><html lang="${language}"><head><meta charset="utf-8"><meta name="robots" content="noindex,nofollow"></head><body style="margin:0;background:#f1f1f1;color:#202020;font-family:Poppins,Inter,Arial,sans-serif"><main style="max-width:600px;margin:0 auto;padding:32px 20px"><section style="background:#fff;border-radius:20px;padding:24px">${board}<h1 style="font-size:22px;line-height:28px">${escapeHtml(subject)}</h1><p style="font-size:16px;line-height:24px">${safeBody}</p>${footer}</section></main></body></html>`;
}
