import { hotelProfileFields, type HotelProfileApi, type TemplateLanguage } from "@hotel/contracts";
import { confirmationCopyFor } from "./inquiry-confirmation-copy.js";
import { emailLink, escapeHtml, safeWebsiteUrl } from "./security.js";

export type HotelEmailProfile = Pick<HotelProfileApi, "name"> &
  Partial<Pick<HotelProfileApi, "address" | "city" | "countryCode" | "phone" | "website" | "email">>;

export function hotelMailingAddress(hotel: Pick<HotelEmailProfile, "address" | "city" | "countryCode">): string {
  return hotel.address?.trim() || [hotel.city, hotel.countryCode].filter(Boolean).join(", ");
}

export function renderHotelEmailFooter(hotel: HotelEmailProfile, language?: TemplateLanguage) {
  const address = hotelMailingAddress(hotel);
  const phone = hotel.phone?.trim();
  const website = safeWebsiteUrl(hotel.website);
  const email = hotelProfileFields.email.safeParse(hotel.email).data;
  const labels = language && language !== "en" && language !== "it"
    ? confirmationCopyFor(language) : { phone: "Tel", website: "Web", email: "Email" };
  const text = [
    hotel.name,
    address,
    phone && `${labels.phone}: ${phone}`,
    website && `${labels.website}: ${hotel.website}`,
    email && `${labels.email}: ${email}`,
  ].filter(Boolean).join("\n");

  const html = [
    `<strong>${escapeHtml(hotel.name)}</strong>`,
    address && escapeHtml(address).replace(/\r\n?|\n/g, "<br>"),
    phone && `${labels.phone}: ${escapeHtml(phone)}`,
    website && `${labels.website}: <a href="${escapeHtml(website)}">${escapeHtml(hotel.website)}</a>`,
    email && `${labels.email}: ${emailLink(email)}`,
  ].filter(Boolean).join("<br>");

  return {
    text,
    html: `<p style="margin:24px 0 0;padding-top:16px;border-top:1px solid #dfe5ec;color:#4a4a4a;font-size:14px;line-height:20px;overflow-wrap:anywhere">${html}</p>`,
  };
}
