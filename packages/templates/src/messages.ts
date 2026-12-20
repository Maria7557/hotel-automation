import { guestEmailLanguageFor, localizedRoomName, resolveGuestEmailTemplates, resolveMessageTemplates, type MessageTemplateSettings, type TemplateLanguage } from "@hotel/contracts";
import { copyFor, formatMoney, formatStay, languageFor } from "./content.js";
import { escapeHtml, requirePublicOfferUrl, safeHeaderText, standaloneEmailSubject } from "./security.js";
import type { MessageRenderContext, OfferSnapshot } from "./types.js";
import { boardLabel, guestBoardLabel, offerBoardLabel } from "./board.js";
import { offerDetailsText, snapshotForOption } from "./offer-details.js";
import { emailParagraphHtml, renderGuestEmailLayout, renderGuestEmailText, splitTemplatedEmailBody, type WebAction } from "./guest-email-layout.js";
import type { HotelEmailProfile } from "./hotel-email-footer.js";

function offerContact(snapshot: OfferSnapshot, context: MessageRenderContext) {
  return context.hotel ?? { name: snapshot.hotelSnapshot.name, website: snapshot.hotelSnapshot.websiteUrl ?? null };
}

function requestedStayDetails(snapshot: OfferSnapshot | undefined, language: TemplateLanguage): string | undefined {
  if (!snapshot?.requestedStayOptions) return undefined;
  return snapshot.options.map((option) => [
    formatStay(snapshotForOption(snapshot, option), language),
    guestBoardLabel(option.mealPlan, language),
    formatMoney(option.totalCents, language, option.currency),
  ].join(" · ")).join("\n");
}

function lowestPrice(snapshot: OfferSnapshot): number | null {
  return snapshot.options.reduce<number | null>(
    (lowest, option) => (lowest === null || option.totalCents < lowest ? option.totalCents : lowest),
    null,
  );
}

export function renderOfferChoicesText(snapshot: OfferSnapshot, locale = snapshot.guestSnapshot.language, formatBoard = boardLabel): string {
  return snapshot.options.map((option, index) => [
    [`${index + 1}. ${localizedRoomName(option.roomName, option.roomSnapshot?.nameTranslations, locale)}`, option.planName,
      formatMoney(option.totalCents, locale, option.currency)].filter(Boolean).join(" · "),
    offerDetailsText(snapshot, option, formatBoard(option.mealPlan, locale), locale),
  ].filter(Boolean).join("\n")).join("\n\n");
}

export function renderEmailSubject(snapshot: OfferSnapshot, context: MessageRenderContext): string {
  const language = guestEmailLanguageFor(context.locale ?? snapshot.guestSnapshot.language);
  return safeHeaderText(copyFor(language).title(snapshot.hotelSnapshot.name));
}

export function guestEmailTemplateDefaults(language: TemplateLanguage) {
  const copy = copyFor(language);
  return {
    emailSubjectTemplate: copy.title("{{hotel_name}}"),
    emailBodyTemplate: `${copy.greeting("{{guest_name}}")}\n\n${copy.emailIntro}\n\n${copy.emailCta}: {{offer_url}}`,
  };
}

export function renderMessageTemplate(template: string, values: Readonly<Record<string, string>>): string {
  return template.replace(/{{\s*([a-z_][a-z0-9_]*)\s*}}/g, (_match, variable: string) => values[variable] ?? "");
}

export function renderProposalSubjectTemplate(template: string, values: Readonly<Record<string, string>>, language: TemplateLanguage): string {
  const subjectTemplate = template.trim().replace(
    /\s*[·|–—-]\s*{{\s*meal_plan\s*}}|{{\s*meal_plan\s*}}\s*[·|:–—-]\s*|{{\s*meal_plan\s*}}/g,
    "",
  ).trim();
  // Older subjects may have copied the board prefix as literal text.
  const separator = " · ";
  const boardPrefix = (["BB", "HB", "FB"] as const).map((plan) => boardLabel(plan, language))
    .find((label) => subjectTemplate === label || subjectTemplate.startsWith(label + separator));
  const subject = renderMessageTemplate(
    boardPrefix ? subjectTemplate.slice(boardPrefix.length + separator.length)
      : subjectTemplate.replace(/^(?:BB|HB|FB)(?:\s*[·|:–—-]\s*|$)/i, ""),
    values,
  );
  return standaloneEmailSubject(subject) || safeHeaderText(copyFor(language).title(values.hotel_name ?? ""));
}

export function renderEmailText(snapshot: OfferSnapshot, context: MessageRenderContext, custom?: { body: string }): string {
  const language = guestEmailLanguageFor(context.locale ?? snapshot.guestSnapshot.language);
  const action = { label: copyFor(language).emailCta, url: requirePublicOfferUrl(context.publicOfferUrl) };
  return offerEmailText(offerContact(snapshot, context), language, action, snapshot, custom);
}

function offerEmailText(hotel: HotelEmailProfile, language: TemplateLanguage, action: WebAction, snapshot?: OfferSnapshot, custom?: { body: string }): string {
  const copy = copyFor(language);
  const body = custom && splitTemplatedEmailBody(custom.body, action);
  const introduction = body ? body.introduction || copy.emailIntro
    : `${copy.greeting(snapshot?.guestSnapshot.name ?? "")}\n${copy.emailIntro}`;
  return renderGuestEmailText({
    language, hotel, introduction, actions: [action],
    details: [requestedStayDetails(snapshot, language), body ? body.details : copy.emailOutro].filter(Boolean).join("\n\n"),
  });
}

export function renderWhatsAppText(snapshot: OfferSnapshot, context: MessageRenderContext): string {
  context = { ...context, locale: languageFor(context.locale ?? snapshot.guestSnapshot.language) };
  const copy = copyFor(context.locale);
  const offerUrl = requirePublicOfferUrl(context.publicOfferUrl);
  const price = lowestPrice(snapshot);
  return [
    copy.greeting(snapshot.guestSnapshot.name),
    copy.whatsappIntro,
    offerBoardLabel(snapshot, context.locale),
    snapshot.requestedStayOptions ? null : `${copy.stay}: ${formatStay(snapshot, context.locale)}`,
    snapshot.requestedStayOptions || price === null ? null : `${copy.perStay}: ${formatMoney(price, context.locale)}`,
    requestedStayDetails(snapshot, guestEmailLanguageFor(context.locale)) ?? renderOfferChoicesText(snapshot, context.locale),
    offerUrl,
    snapshot.hotelSnapshot.name,
  ]
    .filter((line): line is string => line !== null)
    .join("\n");
}

export function renderOfferWhatsAppTemplate(hotel: HotelEmailProfile, language: TemplateLanguage, settings: MessageTemplateSettings | null) {
  const saved = settings ? resolveMessageTemplates(settings, language) : null;
  const copy = copyFor(saved?.language ?? languageFor(language));
  const detailsCopy = copyFor(languageFor(saved?.language ?? language));
  const details = [`${detailsCopy.board}:`, `${detailsCopy.stay}:`, `${detailsCopy.perStay}:`, `${detailsCopy.room}:`];
  const introduction = saved
    ? renderMessageTemplate(saved.templates.whatsappBodyTemplate, { hotel_name: hotel.name }).trim()
    : `${copy.greeting("")}\n${copy.whatsappIntro}`;
  return {
    name: safeHeaderText(copy.title(hotel.name)),
    text: [introduction, ...details, detailsCopy.emailCta, ...(!saved ? [hotel.name] : [])].filter(Boolean).join("\n"),
  };
}

export function renderEmailHtml(snapshot: OfferSnapshot, context: MessageRenderContext, custom?: { subject: string; body: string }): string {
  const language = guestEmailLanguageFor(context.locale ?? snapshot.guestSnapshot.language);
  const action = { label: copyFor(language).emailCta, url: requirePublicOfferUrl(context.publicOfferUrl) };
  const hotel = { ...offerContact(snapshot, context), logoUrl: snapshot.hotelSnapshot.logoUrl };
  return offerEmailHtml(hotel, language, action, snapshot, custom);
}

function offerEmailHtml(hotel: HotelEmailProfile & { logoUrl?: string | null | undefined }, language: TemplateLanguage, action: WebAction, snapshot?: OfferSnapshot, custom?: { subject: string; body: string }): string {
  const copy = copyFor(language);
  const customBody = custom && splitTemplatedEmailBody(custom.body, action);
  const introductionHtml = customBody
    ? escapeHtml(customBody.introduction || copy.emailIntro)
    : `<strong>${escapeHtml(copy.greeting(snapshot?.guestSnapshot.name ?? ""))}</strong><br>${escapeHtml(copy.emailIntro)}`;
  const details = [requestedStayDetails(snapshot, language), customBody ? customBody.details : copy.emailOutro].filter(Boolean).join("\n\n");
  return renderGuestEmailLayout({
    language,
    title: custom?.subject ?? copy.title(snapshot?.hotelSnapshot.name ?? hotel.name),
    heading: custom?.subject ?? copy.emailTitle,
    hotel,
    introductionHtml,
    actions: [action],
    detailsHtml: details ? `<p style="margin:0 0 24px;font-size:16px;line-height:24px">${emailParagraphHtml(details)}</p>` : "",
  });
}

export function renderOfferEmailTemplate(hotel: HotelEmailProfile & { logoUrl?: string | null }, language: TemplateLanguage, settings: MessageTemplateSettings | null) {
  const copy = copyFor(language);
  const selected = resolveGuestEmailTemplates(settings, language);
  const values = { hotel_name: hotel.name };
  const subject = selected ? renderProposalSubjectTemplate(selected.emailSubjectTemplate, values, language) : safeHeaderText(copy.title(hotel.name));
  const custom = selected && { subject, body: renderMessageTemplate(selected.emailBodyTemplate, values) };
  const action = { label: copy.emailCta };
  return {
    subject,
    text: offerEmailText(hotel, language, action, undefined, custom),
    html: offerEmailHtml(hotel, language, action, undefined, custom),
  };
}
