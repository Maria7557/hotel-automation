import { guestEmailLanguageFor, hotelProfileFields, type HotelProfileApi, type TemplateLanguage } from "@hotel/contracts";
import { emailDisplayPhone, emailDisplayText } from "./email-display-text.js";
import { confirmationCopyFor } from "./inquiry-confirmation-copy.js";
import { emailLink, escapeHtml, safeWebsiteUrl } from "./security.js";

export type HotelEmailProfile = Pick<HotelProfileApi, "name"> &
  Partial<Pick<HotelProfileApi, "address" | "city" | "countryCode" | "phone" | "website" | "email" | "description">>;

const callLabels: Record<TemplateLanguage, string> = {
  en: "Call", it: "Chiama", fr: "Appeler", de: "Anrufen", es: "Llamar", pt: "Ligar",
  nl: "Bellen", pl: "Zadzwoń", uk: "Зателефонувати", ru: "Позвонить", ro: "Sună", cs: "Zavolat",
  el: "Καλέστε", hu: "Hívás", sv: "Ring", da: "Ring", no: "Ring", fi: "Soita",
  bg: "Обадете се", hr: "Nazovite", sr: "Позовите", sk: "Zavolať", sl: "Pokliči", et: "Helista",
  lv: "Zvanīt", lt: "Skambinti", be: "Патэлефанаваць", tr: "Ara",
};

const callIcon = `<svg class="hotel-call-icon" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M8 3H5a2 2 0 0 0-2 2c0 8.84 7.16 16 16 16a2 2 0 0 0 2-2v-3l-5-2-2 2c-2.8-1.3-4.7-3.2-6-6l2-2-2-5Z"/></svg>`;

// Digital_Glyph_Green_RGB_2026.svg from Meta's WhatsApp Brand Resource Center.
const whatsAppIcon = `<svg class="hotel-whatsapp-icon" width="16" height="16" viewBox="0 0 720 720" fill="#25d366" aria-hidden="true"><path d="M360,0C161.18,0,0,161.18,0,360c0,65.41,17.45,126.75,47.94,179.61L0,720l187.02-44.21c51.34,28.18,110.28,44.21,172.98,44.21,198.82,0,360-161.18,360-360S558.82,0,360,0ZM360,655.52c-60.17,0-116.13-17.98-162.82-48.87l-110.49,28.14,30.99-105.61c-33.53-47.93-53.2-106.26-53.2-169.19,0-163.21,132.31-295.52,295.52-295.52s295.52,132.31,295.52,295.52-132.31,295.52-295.52,295.52Z"/><path d="M444.35,407.52l87.1,41.06c4,1.88,6.56,5.94,6.2,10.34-.94,11.46-5.54,34.43-26.13,55.02-58.12,58.12-162.49-7.64-166.74-10.18-25.67-13.79-50.06-32.24-73.19-55.36-23.12-23.12-41.58-47.52-55.37-73.19-2.55-4.24-68.31-108.61-10.18-166.74,20.59-20.59,43.56-25.19,55.02-26.13,4.41-.36,8.46,2.2,10.34,6.2l41.07,87.1c1.94,4.12,1.09,9.02-2.13,12.24l-30.61,30.61c-6.62,6.62-8.56,16.93-4,25.11,11.17,20.03,26.19,39.32,43.59,57.07,17.75,17.4,37.04,32.43,57.07,43.59,8.18,4.56,18.48,2.62,25.11-4l30.61-30.61c3.22-3.22,8.12-4.08,12.24-2.13Z"/></svg>`;

export const guestPageFooterStyles = `
.hotel-contact-footer{
  margin:24px 0 0;padding:16px 0 0;border-top:1px solid var(--line,#dfe5ec);color:var(--muted,#445471);
  font-size:14px;line-height:1.5;overflow-wrap:anywhere;
}
.hotel-contact-name{margin:0;color:var(--text,#17233b);font-size:14px;line-height:1.5;font-weight:700}
.hotel-contact-description{max-width:60ch;margin:4px 0 0;white-space:pre-line}
.hotel-contact-rows{display:grid;gap:3px;margin-top:14px}
.hotel-contact-row a{color:#1758ad;text-underline-offset:2px}
.hotel-website-link{color:inherit;text-decoration:none;text-underline-offset:3px}
.hotel-website-link:hover{color:#1758ad;text-decoration:underline}
.hotel-contact-actions{display:flex;flex-wrap:wrap;gap:6px;margin-top:14px}
.hotel-contact-action{
  display:inline-flex;align-items:center;gap:6px;min-height:36px;
  padding:5px 9px;border:1px solid #d5d9de;border-radius:8px;
  color:var(--text,#17233b);text-decoration:none;font-size:13px;font-weight:600;
}
.hotel-contact-action>svg{display:block;flex:none}
.hotel-contact-action:hover{border-color:#aebdd4;background:var(--primary-tint,#edf3fc)}
.hotel-contact-footer a:focus-visible,.hotel-website-link:focus-visible{outline:2px solid #1758ad;outline-offset:3px}
`;

export function renderGuestHotelName(hotel: HotelEmailProfile): string {
  const name = escapeHtml(hotel.name);
  const website = safeWebsiteUrl(hotel.website);
  return website ? `<a class="hotel-website-link" href="${escapeHtml(website)}" rel="noreferrer">${name}</a>` : name;
}

export function hotelMailingAddress(hotel: HotelEmailProfile): string {
  return hotel.address?.trim() || [hotel.city, hotel.countryCode].filter(Boolean).join(", ");
}

function contactIcon(symbol: string): string {
  return `<span aria-hidden="true">${symbol}</span>`;
}

function contactRow(symbol: string, content: string): string {
  return `<div style="margin:0 0 4px;color:#536176">${contactIcon(symbol)}&nbsp; ${content}</div>`;
}

function guestContactRow(content: string): string {
  return `<div class="hotel-contact-row">${content}</div>`;
}

function contactAction(url: string, label: string, icon: string, external = false): string {
  return `<a class="hotel-contact-action" href="${escapeHtml(url)}"${external ? ' rel="noreferrer"' : ""}>${icon}<span>${escapeHtml(label)}</span></a>`;
}

export function renderHotelEmailFooter(hotel: HotelEmailProfile, locale?: string, {
  guestPage = false,
  afterContactHtml = "",
}: { guestPage?: boolean; afterContactHtml?: string } = {}) {
  const address = hotelMailingAddress(hotel);
  const phone = hotel.phone?.trim();
  const dialNumber = phone?.replace(/[\s().-]/g, "").replace(/^00/, "+") ?? "";
  const telephone = /^\+?\d{3,15}$/.test(dialNumber) ? `tel:${dialNumber}` : null;
  const whatsapp = /^\+[1-9]\d{6,14}$/.test(dialNumber) ? `https://wa.me/${dialNumber.slice(1)}` : null;
  const website = safeWebsiteUrl(hotel.website) ? hotel.website : null;
  const email = hotelProfileFields.email.safeParse(hotel.email).data;
  const language = guestEmailLanguageFor(locale);
  const labels = confirmationCopyFor(language);
  const phoneLabel = whatsapp ? `${labels.phone} / WhatsApp` : labels.phone;
  const displayPhone = phone && (guestPage ? phone : emailDisplayPhone(phone));
  const text = [
    hotel.name,
    address,
    displayPhone && `${phoneLabel}: ${displayPhone}`,
    website && `${labels.website}: ${website}`,
    email && `${labels.email}: ${email}`,
  ].filter((line): line is string => Boolean(line)).map((line) => guestPage ? line : emailDisplayText(line)).join("\n");

  const addressHtml = escapeHtml(address).replace(/\r\n?|\n/g, "<br>");
  if (guestPage) {
    const description = hotel.description?.trim();
    const rows = [
      address && guestContactRow(addressHtml),
      email && guestContactRow(`${labels.email}: ${emailLink(email)}`),
    ].filter(Boolean).join("");
    const actions = [
      telephone && contactAction(telephone, `${callLabels[language]} ${phone}`, callIcon),
      whatsapp && contactAction(whatsapp, "WhatsApp", whatsAppIcon, true),
    ].filter(Boolean).join("");
    const details = `<h2 class="hotel-contact-name">${renderGuestHotelName(hotel)}</h2>${description ? `<p class="hotel-contact-description">${escapeHtml(description)}</p>` : ""}${rows ? `<div class="hotel-contact-rows">${rows}</div>` : ""}`;
    const buttons = actions ? `<div class="hotel-contact-actions">${actions}</div>` : "";
    return {
      text,
      html: `<footer class="hotel-contact-footer">${details}${buttons}${afterContactHtml}</footer>`,
    };
  }

  const details = [
    `<div style="margin:0 0 8px;color:#17233b;font-size:15px"><strong>${escapeHtml(emailDisplayText(hotel.name))}</strong></div>`,
    address && contactRow("📍︎", escapeHtml(emailDisplayText(address)).replace(/\r\n?|\n/g, "<br>")),
    displayPhone && contactRow("☎︎", `${phoneLabel}: ${escapeHtml(displayPhone)}`),
    website && contactRow("🌐︎", `${labels.website}: ${escapeHtml(emailDisplayText(website))}`),
    email && contactRow("✉︎", `${labels.email}: ${escapeHtml(emailDisplayText(email))}`),
  ].filter(Boolean).join("");

  return {
    text,
    html: `<footer class="hotel-contact-footer" style="margin:24px 0 0;padding-top:16px;border-top:1px solid #e3e9f1;color:#536176;font-size:13px;line-height:1.6;overflow-wrap:anywhere">${details}${afterContactHtml}</footer>`,
  };
}
