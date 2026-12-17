import type { TemplateLanguage } from "@hotel/contracts";
import { emailDisplayHtml, emailDisplayText } from "./email-display-text.js";
import { renderHotelEmailFooter, type HotelEmailProfile } from "./hotel-email-footer.js";
import { emailLink, escapeHtml, safeHeaderText, safeImageUrl, safeWebsiteUrl } from "./security.js";

export const guestEmailStyles = {
  summary: "padding:20px;background:#edf3fc;border-radius:16px",
};

export type WebAction = { label: string; url?: string | undefined };
type EmailAction = WebAction | { label: string; email: string };

export function guestMessageSubject(title: string, hotelName: string) {
  return safeHeaderText([title, hotelName].filter(Boolean).join(" — "));
}

export function emailParagraphHtml(text: string) {
  return escapeHtml(text).replace(/\r\n?|\n/g, "<br>");
}

const actionStyle = "display:inline-block;padding:12px 18px;border-radius:8px;background:#183c73;color:#ffffff;text-decoration:none;font-size:14px;line-height:20px;font-weight:600";

function renderAction(action: EmailAction): string {
  if ("email" in action) return emailLink(action.email, action.label, actionStyle);
  const url = safeWebsiteUrl(action.url);
  if (url) return `<a href="${escapeHtml(url)}" style="${actionStyle}">${escapeHtml(action.label)}</a>`;
  return action.url === undefined ? `<span style="${actionStyle}">${escapeHtml(action.label)}</span>` : "";
}

function emailActions(actions: readonly EmailAction[]): EmailAction[] {
  return actions.filter((action) => "email" in action || action.url === undefined || safeWebsiteUrl(action.url)).slice(0, 3);
}

export function splitTemplatedEmailBody(body: string, { label, url }: WebAction) {
  const lines = body.split(/\r\n?|\n/).map((line) => {
    const text = (url ? line.replaceAll(url, "") : line).trimEnd();
    return (!url || text !== line.trimEnd()) && text.replace(/[:：]$/, "").trim() === label ? "" : text;
  });
  const [introduction = "", ...details] = lines.join("\n").trim().split("\n");
  return { introduction: introduction.trimEnd(), details: details.join("\n").trim() };
}

export function renderGuestEmailText({ language, hotel, introduction, actions, details }: {
  language: TemplateLanguage;
  hotel: HotelEmailProfile;
  introduction: string;
  actions: readonly EmailAction[];
  details: string;
}): string {
  const actionText = emailActions(actions).map((action) => {
    const destination = "email" in action ? action.email : action.url;
    return destination ? `${action.label}: ${destination}` : action.label;
  });
  return [emailDisplayText(introduction), ...actionText, emailDisplayText(details), renderHotelEmailFooter(hotel, language).text]
    .filter(Boolean).join("\n\n");
}

export function renderGuestEmailLayout({ language, title, heading = title, hotel, introductionHtml, actions = [], detailsHtml }: {
  language: TemplateLanguage;
  title: string;
  heading?: string;
  hotel: HotelEmailProfile & { logoUrl?: string | null | undefined };
  introductionHtml: string;
  actions?: readonly EmailAction[];
  detailsHtml: string;
}): string {
  const logoUrl = safeImageUrl(hotel.logoUrl);
  const buttons = emailActions(actions).map((action) => `<p style="margin:0 0 24px">${renderAction(action)}</p>`);
  return `<!doctype html>
<html lang="${language}">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex,nofollow"><meta name="format-detection" content="telephone=no,address=no,email=no,date=no,url=no"><title>${escapeHtml(title)}</title></head>
<body style="margin:0;background:#f1f1f1;color:#202020;font-family:Poppins,Inter,Arial,sans-serif">
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background:#f1f1f1"><tr><td align="center" style="padding:24px 12px">
    <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:600px;background:#ffffff;border-radius:20px;overflow:hidden">
      <tr><td style="padding:32px 24px">
        ${logoUrl ? `<img src="${escapeHtml(logoUrl)}" alt="${escapeHtml(hotel.name)}" width="64" style="display:block;max-width:64px;height:auto;margin-bottom:24px">` : ""}
        <h1 style="margin:0 0 16px;font-size:24px;line-height:32px">${escapeHtml(emailDisplayText(heading))}</h1>
        <p style="margin:0 0 24px;font-size:16px;line-height:24px">${emailDisplayHtml(introductionHtml)}</p>
${buttons.map((button) => `        ${button}\n`).join("")}${emailDisplayHtml(detailsHtml)}
        ${renderHotelEmailFooter(hotel, language).html}
      </td></tr>
    </table>
  </td></tr></table>
</body></html>`;
}
