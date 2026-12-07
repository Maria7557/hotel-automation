import { guestEmailLanguageFor, hotelProfileFields, type HotelProfileApi } from "@hotel/contracts";
import { confirmationCopyFor } from "./inquiry-confirmation-copy.js";
import { emailLink, escapeHtml, safeWebsiteUrl } from "./security.js";

export type HotelEmailProfile = Pick<HotelProfileApi, "name"> &
  Partial<Pick<HotelProfileApi, "address" | "city" | "countryCode" | "phone" | "website" | "email">>;

function hotelMailingAddress(hotel: HotelEmailProfile): string {
  return hotel.address?.trim() || [hotel.city, hotel.countryCode].filter(Boolean).join(", ");
}

export function renderHotelEmailFooter(hotel: HotelEmailProfile, locale?: string, afterContactHtml = "") {
  const address = hotelMailingAddress(hotel);
  const phone = hotel.phone?.trim();
  const dialNumber = phone?.replace(/[\s().-]/g, "").replace(/^00/, "+") ?? "";
  const telephone = /^\+?\d{3,15}$/.test(dialNumber) ? `tel:${dialNumber}` : null;
  const whatsapp = /^\+[1-9]\d{6,14}$/.test(dialNumber) ? `https://wa.me/${dialNumber.slice(1)}` : null;
  const website = safeWebsiteUrl(hotel.website);
  const email = hotelProfileFields.email.safeParse(hotel.email).data;
  const labels = confirmationCopyFor(guestEmailLanguageFor(locale));
  const linkStyle = "color:#1758ad;text-decoration:underline";
  const text = [
    hotel.name,
    address,
    phone && `${labels.phone}: ${phone}`,
    website && `${labels.website}: ${hotel.website}`,
    email && `${labels.email}: ${email}`,
    whatsapp && `WhatsApp: ${whatsapp}`,
  ].filter(Boolean).join("\n");

  const html = [
    `<strong>${escapeHtml(hotel.name)}</strong>`,
    address && escapeHtml(address).replace(/\r\n?|\n/g, "<br>"),
    phone && `${labels.phone}: ${telephone ? `<a href="${telephone}" style="${linkStyle}">${escapeHtml(phone)}</a>` : escapeHtml(phone)}`,
    website && `${labels.website}: <a href="${escapeHtml(website)}" rel="noreferrer" style="${linkStyle}">${escapeHtml(hotel.website)}</a>`,
    email && `${labels.email}: ${emailLink(email, email, linkStyle)}`,
    whatsapp && `<a href="${whatsapp}" rel="noreferrer" style="${linkStyle}">WhatsApp</a>`,
  ].filter(Boolean).join("<br>");

  return {
    text,
    html: `<footer class="hotel-contact-footer" style="margin:24px 0 0;padding-top:16px;border-top:1px solid #dfe5ec;color:#4a4a4a;font-size:14px;line-height:1.55;overflow-wrap:anywhere">${html}${afterContactHtml}</footer>`,
  };
}
