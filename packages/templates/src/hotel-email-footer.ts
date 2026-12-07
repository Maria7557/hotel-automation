import { guestEmailLanguageFor, hotelProfileFields, type HotelProfileApi, type TemplateLanguage } from "@hotel/contracts";
import { confirmationCopyFor } from "./inquiry-confirmation-copy.js";
import { emailLink, escapeHtml, safeWebsiteUrl } from "./security.js";

export type HotelEmailProfile = Pick<HotelProfileApi, "name"> &
  Partial<Pick<HotelProfileApi, "address" | "city" | "countryCode" | "phone" | "website" | "email">>;

const callLabels: Record<TemplateLanguage, string> = {
  en: "Call", it: "Chiama", fr: "Appeler", de: "Anrufen", es: "Llamar", pt: "Ligar",
  nl: "Bellen", pl: "Zadzwoń", uk: "Зателефонувати", ru: "Позвонить", ro: "Sună", cs: "Zavolat",
  el: "Καλέστε", hu: "Hívás", sv: "Ring", da: "Ring", no: "Ring", fi: "Soita",
  bg: "Обадете се", hr: "Nazovite", sr: "Позовите", sk: "Zavolať", sl: "Pokliči", et: "Helista",
  lv: "Zvanīt", lt: "Skambinti", be: "Патэлефанаваць", tr: "Ara",
};

export const guestPageFooterStyles = `
.hotel-contact-footer{
  margin:24px 0 0;padding:16px 0 0;border-top:1px solid var(--line,#dfe5ec);color:var(--muted,#445471);
  font-size:14px;line-height:1.5;overflow-wrap:anywhere;
}
.hotel-contact-content{display:flex;flex-wrap:wrap;align-items:center;gap:14px 20px}
.hotel-contact-details{flex:1 1 17rem;min-width:0}
.hotel-contact-name{margin:0;color:var(--text,#17233b);font-size:14px;line-height:1.5;font-weight:700}
.hotel-contact-rows{display:grid;gap:3px;margin-top:4px}
.hotel-contact-row{display:flex;align-items:baseline;gap:8px}
.hotel-contact-row>[aria-hidden]{flex:0 0 18px;text-align:center}
.hotel-contact-row a{color:#1758ad;text-underline-offset:2px}
.hotel-website-link{color:inherit;text-decoration:underline;text-decoration-color:#aebdd4;text-underline-offset:3px}
.hotel-website-link:hover{color:#1758ad;text-decoration-color:currentColor}
.hotel-contact-actions{display:flex;flex-wrap:wrap;gap:8px;min-width:0}
.hotel-contact-action{
  display:inline-flex;align-items:center;justify-content:center;gap:6px;min-height:44px;
  padding:8px 12px;border:1px solid var(--line,#dfe5ec);border-radius:10px;
  color:var(--text,#17233b);text-decoration:none;font-weight:600;
}
.hotel-contact-action>[aria-hidden]{flex:none}
@media(max-width:539px){.hotel-contact-actions{flex:1 1 100%}.hotel-contact-action{flex:1 1 100px}}
.hotel-contact-action:hover{border-color:#aebdd4;background:var(--primary-tint,#edf3fc)}
.hotel-contact-footer a:focus-visible,.hotel-website-link:focus-visible{outline:2px solid #1758ad;outline-offset:3px}
`;

export function renderGuestHotelName(hotel: HotelEmailProfile): string {
  const name = escapeHtml(hotel.name);
  const website = safeWebsiteUrl(hotel.website);
  return website ? `<a class="hotel-website-link" href="${escapeHtml(website)}" rel="noreferrer">${name}</a>` : name;
}

function hotelMailingAddress(hotel: HotelEmailProfile): string {
  return hotel.address?.trim() || [hotel.city, hotel.countryCode].filter(Boolean).join(", ");
}

function contactIcon(symbol: string): string {
  return `<span aria-hidden="true">${symbol}</span>`;
}

function contactRow(symbol: string, content: string): string {
  return `<div style="margin:0 0 4px">${contactIcon(symbol)}&nbsp; ${content}</div>`;
}

function guestContactRow(symbol: string, content: string): string {
  return `<div class="hotel-contact-row">${contactIcon(symbol)}<span>${content}</span></div>`;
}

function contactAction(url: string, label: string, symbol: string, external = false): string {
  return `<a class="hotel-contact-action" href="${escapeHtml(url)}"${external ? ' rel="noreferrer"' : ""}>${contactIcon(symbol)}<span>${escapeHtml(label)}</span></a>`;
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
  const website = safeWebsiteUrl(hotel.website);
  const email = hotelProfileFields.email.safeParse(hotel.email).data;
  const language = guestEmailLanguageFor(locale);
  const labels = confirmationCopyFor(language);
  const phoneLabel = whatsapp ? `${labels.phone} / WhatsApp` : labels.phone;
  const text = [
    hotel.name,
    address,
    phone && `${phoneLabel}: ${phone}`,
    website && `${labels.website}: ${hotel.website}`,
    email && `${labels.email}: ${email}`,
  ].filter(Boolean).join("\n");

  const addressHtml = escapeHtml(address).replace(/\r\n?|\n/g, "<br>");
  if (guestPage) {
    const rows = [
      address && guestContactRow("📍", addressHtml),
      phone && guestContactRow("☎︎", `${labels.phone}: ${telephone ? `<a href="${escapeHtml(telephone)}">${escapeHtml(phone)}</a>` : escapeHtml(phone)}`),
      website && guestContactRow("🌐", `${labels.website}: <a href="${escapeHtml(website)}" rel="noreferrer">${escapeHtml(hotel.website)}</a>`),
      email && guestContactRow("✉︎", `${labels.email}: ${emailLink(email)}`),
    ].filter(Boolean).join("");
    const actions = [
      telephone && contactAction(telephone, callLabels[language], "☎︎"),
      whatsapp && contactAction(whatsapp, "WhatsApp", "💬", true),
    ].filter(Boolean).join("");
    const details = `<div class="hotel-contact-details"><h2 class="hotel-contact-name">${renderGuestHotelName(hotel)}</h2>${rows ? `<div class="hotel-contact-rows">${rows}</div>` : ""}</div>`;
    const buttons = actions ? `<div class="hotel-contact-actions">${actions}</div>` : "";
    return {
      text,
      html: `<footer class="hotel-contact-footer"><div class="hotel-contact-content">${details}${buttons}</div>${afterContactHtml}</footer>`,
    };
  }

  const details = [
    `<div style="margin:0 0 8px;color:#202020;font-size:16px"><strong>${escapeHtml(hotel.name)}</strong></div>`,
    address && contactRow("📍", addressHtml),
    phone && contactRow("☎︎", `${phoneLabel}: ${escapeHtml(phone)}`),
    website && contactRow("🌐", `${labels.website}: ${escapeHtml(hotel.website)}`),
    email && contactRow("✉︎", `${labels.email}: ${escapeHtml(email)}`),
  ].filter(Boolean).join("");

  return {
    text,
    html: `<footer class="hotel-contact-footer" style="margin:24px 0 0;padding-top:16px;border-top:1px solid #dfe5ec;color:#4a4a4a;font-size:14px;line-height:1.55;overflow-wrap:anywhere">${details}${afterContactHtml}</footer>`,
  };
}
