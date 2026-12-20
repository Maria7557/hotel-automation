import { hotelProposalMapEnabled, type TemplateLanguage } from "@hotel/contracts";
import { resolveLanguage, translate } from "@hotel/i18n";
import type { GuestPageHotel } from "./guest-page-header.js";
import { escapeHtml } from "./security.js";

export const guestProposalMapOrigin = "https://www.google.com";
export const guestProposalMapId = "hotel-map";

export const guestProposalMapStyles = `
.guest-proposal-map{margin:28px 0 0;scroll-margin-top:16px}
.guest-proposal-map p{margin:0 0 12px;color:var(--muted);overflow-wrap:anywhere}
/* A compact viewport keeps Google Maps from showing its business card and ratings. */
.guest-proposal-map iframe{display:block;width:100%;height:clamp(260px,55vw,280px);border:1px solid var(--line);border-radius:12px;background:var(--line)}
`;

export function renderGuestProposalMap(hotel: GuestPageHotel, language: TemplateLanguage): string {
  const streetAddress = hotel.address?.trim();
  if (!streetAddress || !hotelProposalMapEnabled(hotel.locationLink)) return "";

  const mapQuery = [streetAddress, hotel.city, hotel.countryCode].filter(Boolean).join(", ");
  const url = new URL("/maps", guestProposalMapOrigin);
  url.search = new URLSearchParams({ q: mapQuery, hl: language, output: "embed" }).toString();
  const heading = escapeHtml(translate(resolveLanguage(language), "Hotel address"));
  return `<section id="${guestProposalMapId}" class="guest-proposal-map" aria-labelledby="hotel-map-heading" tabindex="-1">
    <h2 id="hotel-map-heading">${heading}</h2>
    <p>${escapeHtml(streetAddress)}</p>
    <iframe src="${escapeHtml(url.href)}" title="${heading}" loading="lazy" referrerpolicy="no-referrer" sandbox="allow-scripts allow-same-origin"></iframe>
  </section>`;
}
