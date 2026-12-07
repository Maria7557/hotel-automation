import { guestEmailLanguageFor, type TemplateLanguage } from "@hotel/contracts";
import { copyFor, formatGuests, formatMoney, formatStay, languageFor } from "./content.js";
import { escapeHtml, requirePublicOfferUrl, safeHeaderText } from "./security.js";
import type { MessageRenderContext, OfferSnapshot } from "./types.js";
import { boardLabel, guestBoardLabel, guestOfferBoardLabel, offerBoardLabel, renderBoardBadge } from "./board.js";
import { hasAlternativeStay, offerDetailsText, snapshotForOption } from "./offer-details.js";
import { guestEmailStyles, renderGuestEmailLayout, renderGuestEmailText, splitTemplatedEmailBody } from "./guest-email-layout.js";
import { offerSections, proposalStayFacts, stayLength } from "./proposal-details.js";

function offerContact(snapshot: OfferSnapshot, context: MessageRenderContext) {
  return context.hotel ?? { name: snapshot.hotelSnapshot.name, website: snapshot.hotelSnapshot.websiteUrl ?? null };
}

function lowestPrice(snapshot: OfferSnapshot): number | null {
  return snapshot.options.reduce<number | null>(
    (lowest, option) => (lowest === null || option.totalCents < lowest ? option.totalCents : lowest),
    null,
  );
}

export function renderOfferChoicesText(snapshot: OfferSnapshot, locale = snapshot.guestSnapshot.language, formatBoard = boardLabel): string {
  return snapshot.options.map((option, index) => [
    `${index + 1}. ${option.roomName} · ${option.planName}`,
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
  return safeHeaderText(subject) || safeHeaderText(copyFor(language).title(values.hotel_name ?? ""));
}

export function renderEmailText(snapshot: OfferSnapshot, context: MessageRenderContext, custom?: { body: string }): string {
  const language = guestEmailLanguageFor(context.locale ?? snapshot.guestSnapshot.language);
  const copy = copyFor(language);
  const action = { label: copy.emailCta, url: requirePublicOfferUrl(context.publicOfferUrl) };
  const hotel = offerContact(snapshot, context);
  const choices = renderOfferChoicesText(snapshot, language, guestBoardLabel);
  const board = guestOfferBoardLabel(snapshot, language);
  const body = custom && splitTemplatedEmailBody(custom.body, action);
  const introduction = body ? body.introduction || copy.emailIntro
    : `${copy.greeting(snapshot.guestSnapshot.name)}\n${copy.emailIntro}`;
  return renderGuestEmailText({
    language, hotel, introduction, actions: [action],
    details: [
      ...(body?.details ? [body.details, ""] : []),
      `${copy.stay}: ${formatStay(snapshot, language)}`,
      `${copy.guests}: ${formatGuests(snapshot, language)}`,
      `${copy.lengthOfStay}: ${copy.nights(stayLength(snapshot))}`,
      `${copy.board}: ${board}`,
      "",
      choices,
      "",
      custom ? "" : copy.emailOutro,
    ].join("\n").trimEnd(),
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
    `${copy.stay}: ${formatStay(snapshot, context.locale)}`,
    price === null ? null : `${copy.perStay}: ${formatMoney(price, context.locale)}`,
    renderOfferChoicesText(snapshot, context.locale),
    offerUrl,
    snapshot.hotelSnapshot.name,
  ]
    .filter((line): line is string => line !== null)
    .join("\n");
}

function emailStaySummary(stay: OfferSnapshot, language: TemplateLanguage, includeBoard = true): string {
  const { stay: dates, guests, nights, board } = proposalStayFacts(stay, language);
  const row = ({ label, value }: typeof dates) => `<tr><th scope="row" style="padding:4px 12px 4px 0;text-align:left;vertical-align:middle;font-weight:400;color:#4a4a4a">${escapeHtml(label)}</th><td style="padding:4px 0;vertical-align:middle;font-weight:600">${value}</td></tr>`;
  const facts = [dates, guests, nights, ...(includeBoard ? [board] : [])];
  return `<table width="100%" style="width:100%;border-collapse:collapse;font-size:14px;line-height:20px">${facts.map(row).join("")}</table>`;
}

export function renderEmailHtml(snapshot: OfferSnapshot, context: MessageRenderContext, custom?: { subject: string; body: string }): string {
  const language = guestEmailLanguageFor(context.locale ?? snapshot.guestSnapshot.language);
  const copy = copyFor(language);
  const action = { label: copy.emailCta, url: requirePublicOfferUrl(context.publicOfferUrl) };
  const customBody = custom && splitTemplatedEmailBody(custom.body, action);
  const introductionHtml = customBody
    ? escapeHtml(customBody.introduction || copy.emailIntro)
    : `<strong>${escapeHtml(copy.greeting(snapshot.guestSnapshot.name))}</strong><br>${escapeHtml(copy.emailIntro)}`;
  const options = snapshot.options.map((option) => `<div style="margin:20px 0 0;padding:16px;border:1px solid #dfe5ec;border-radius:12px;overflow-wrap:anywhere">
    <h2 style="margin:0;font-size:20px;line-height:24px">${escapeHtml(option.roomName)}</h2>
    <p style="margin:4px 0 8px;color:#4a4a4a;font-size:14px">${escapeHtml(option.planName)}</p>
    ${renderBoardBadge(option.mealPlan, language)}
    ${hasAlternativeStay(snapshot, option) ? `<div style="padding-top:8px">${emailStaySummary(snapshotForOption(snapshot, option), language, false)}</div>` : ""}
    ${offerSections(option, language, "h3")}
  </div>`).join("");
  return renderGuestEmailLayout({
    language,
    title: custom?.subject ?? copy.title(snapshot.hotelSnapshot.name),
    heading: custom?.subject ?? copy.pageEyebrow,
    hotel: { ...offerContact(snapshot, context), logoUrl: snapshot.hotelSnapshot.logoUrl },
    introductionHtml,
    actions: [action],
    detailsHtml: `${customBody?.details ? `        <p style="margin:0 0 24px;font-size:16px;line-height:24px">${escapeHtml(customBody.details).replaceAll("\n", "<br>")}</p>\n` : ""}        <div style="${guestEmailStyles.summary}">
          ${emailStaySummary(snapshot, language)}
        </div>
        ${options}
        ${custom ? "" : `<p style="margin:0;color:#4a4a4a;font-size:14px;line-height:20px">${escapeHtml(copy.emailOutro)}</p>`}`,
  });
}
