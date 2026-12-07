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

function hotelMailingAddress(hotel: HotelEmailProfile): string {
  return hotel.address?.trim() || [hotel.city, hotel.countryCode].filter(Boolean).join(", ");
}

function contactIcon(symbol: string): string {
  return `<span aria-hidden="true">${symbol}</span>&nbsp; `;
}

function contactRow(symbol: string, content: string): string {
  return `<div style="margin:0 0 4px">${contactIcon(symbol)}${content}</div>`;
}

function contactAction(url: string, label: string, symbol: string, background: string, external = false): string {
  const style = `display:inline-block;margin:4px 8px 0 0;padding:12px 16px;border-radius:8px;background-color:${background};color:#ffffff;text-decoration:none;font-weight:600;line-height:20px`;
  return `<a href="${escapeHtml(url)}"${external ? ' rel="noreferrer"' : ""} style="${style}">${contactIcon(symbol)}${escapeHtml(label)}</a>`;
}

export function renderHotelEmailFooter(hotel: HotelEmailProfile, locale?: string, {
  afterContactHtml = "",
  guestPage = false,
}: { afterContactHtml?: string; guestPage?: boolean } = {}) {
  const address = hotelMailingAddress(hotel);
  const phone = hotel.phone?.trim();
  const dialNumber = phone?.replace(/[\s().-]/g, "").replace(/^00/, "+") ?? "";
  const telephone = /^\+?\d{3,15}$/.test(dialNumber) ? `tel:${dialNumber}` : null;
  const whatsapp = /^\+[1-9]\d{6,14}$/.test(dialNumber) ? `https://wa.me/${dialNumber.slice(1)}` : null;
  const website = safeWebsiteUrl(hotel.website);
  const email = hotelProfileFields.email.safeParse(hotel.email).data;
  const language = guestEmailLanguageFor(locale);
  const labels = confirmationCopyFor(language);
  const linkStyle = "color:#1758ad;text-decoration:underline";
  const text = [
    hotel.name,
    address,
    phone && `${labels.phone}: ${phone}`,
    website && `${labels.website}: ${hotel.website}`,
    email && `${labels.email}: ${email}`,
    whatsapp && `WhatsApp: ${whatsapp}`,
  ].filter(Boolean).join("\n");

  const details = [
    `<div style="margin:0 0 8px;color:#202020;font-size:16px"><strong>${escapeHtml(hotel.name)}</strong></div>`,
    address && contactRow("📍", escapeHtml(address).replace(/\r\n?|\n/g, "<br>")),
    phone && contactRow("☎︎", `${labels.phone}: ${telephone ? `<a href="${telephone}" style="${linkStyle}">${escapeHtml(phone)}</a>` : escapeHtml(phone)}`),
    website && contactRow("🌐", `${labels.website}: <a href="${escapeHtml(website)}" rel="noreferrer" style="${linkStyle}">${escapeHtml(hotel.website)}</a>`),
    email && contactRow("✉︎", `${labels.email}: ${emailLink(email, email, linkStyle)}`),
    !guestPage && whatsapp && contactRow("💬", `<a href="${whatsapp}" rel="noreferrer" style="${linkStyle}">WhatsApp</a>`),
  ].filter(Boolean).join("");
  const actions = guestPage ? [
    telephone && contactAction(telephone, callLabels[language], "☎︎", "#1758ad"),
    whatsapp && contactAction(whatsapp, "WhatsApp", "💬", "#166044", true),
  ].filter(Boolean).join("") : "";

  return {
    text,
    html: `<footer class="hotel-contact-footer" style="margin:24px 0 0;padding-top:16px;border-top:1px solid #dfe5ec;color:#4a4a4a;font-size:14px;line-height:1.55;overflow-wrap:anywhere">${details}${actions ? `<div style="margin-top:8px">${actions}</div>` : ""}${afterContactHtml}</footer>`,
  };
}
