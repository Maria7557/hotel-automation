import type { HotelLocationLink, TemplateLanguage } from "@hotel/contracts";
import { resolveLanguage, translate } from "@hotel/i18n";
import { hotelMailingAddress, type HotelEmailProfile } from "./hotel-email-footer.js";
import { guestProposalMapId } from "./guest-proposal-map.js";
import { escapeHtml, safeImageUrl, safeWebsiteUrl } from "./security.js";

export type GuestPageHotel = HotelEmailProfile & {
  logoUrl?: string | null;
  locationDescription?: string | null;
  locationLink?: HotelLocationLink | null;
};

const languageLabels: Record<TemplateLanguage, string> = {
  en: "Change language", it: "Cambia lingua", fr: "Changer de langue", de: "Sprache ändern",
  es: "Cambiar idioma", pt: "Alterar idioma", nl: "Taal wijzigen", pl: "Zmień język",
  uk: "Змінити мову", ru: "Сменить язык", ro: "Schimbă limba", cs: "Změnit jazyk",
  el: "Αλλαγή γλώσσας", hu: "Nyelv módosítása", sv: "Byt språk", da: "Skift sprog",
  no: "Bytt språk", fi: "Vaihda kieltä", bg: "Смяна на езика", hr: "Promijeni jezik",
  sr: "Промени језик", sk: "Zmeniť jazyk", sl: "Spremeni jezik", et: "Vaheta keelt",
  lv: "Mainīt valodu", lt: "Keisti kalbą", be: "Змяніць мову", tr: "Dili değiştir",
};

export const guestPageHeaderStyles = `
.guest-page-header{display:flex;justify-content:space-between;align-items:flex-start;gap:12px;margin:0 0 24px;padding-bottom:12px;border-bottom:1px solid #dfe5ec}
.guest-page-identity{min-width:0}
.guest-page-brand{display:flex;align-items:center;gap:10px;min-width:0;min-height:44px;color:inherit;text-decoration:none;font-size:17px;font-weight:650;line-height:1.25;overflow-wrap:anywhere}
a.guest-page-brand:hover .guest-page-name{text-decoration:underline;text-underline-offset:3px}
.guest-page-logo{display:block;flex:none;width:auto;height:72px;max-width:min(144px,38vw);object-fit:contain;object-position:left center}
.guest-page-monogram{display:grid;place-items:center;flex:none;width:72px;height:72px;border-radius:15px;background:#edf3fc;color:#24518b;font-size:26px}
.guest-page-address,.guest-page-location{margin:4px 0 0;color:var(--muted,#445471);font-size:13px;line-height:1.45;overflow-wrap:anywhere;white-space:pre-line}
.guest-page-location-row{display:flex;align-items:flex-start;gap:6px;color:inherit}
.guest-page-location-pin{flex:none;margin-top:1px;color:#006ce4}
.guest-page-location-link{color:#006ce4;font-weight:700;text-decoration:underline;text-underline-offset:2px}
.guest-page-language{position:relative;flex:none;color:#4a4a4a}
.guest-page-language summary{display:grid;place-items:center;width:44px;height:44px;border:0;background:transparent;list-style:none;cursor:pointer}
.guest-page-language summary::-webkit-details-marker{display:none}
.guest-page-language summary:hover,.guest-page-language[open] summary{color:#202020}
.guest-page-language nav{
  position:absolute;z-index:10;inset-inline-end:0;top:calc(100% + 4px);
  min-width:134px;max-height:calc(100dvh - 100px);overflow:auto;
  padding:4px;border:1px solid #dfe5ec;border-radius:10px;background:#fff;box-shadow:0 8px 20px #19263a20;
}
.guest-page-language a{display:block;padding:9px 12px;border-radius:6px;color:#334155;text-decoration:none;font-size:14px;line-height:20px;white-space:nowrap}
.guest-page-language a:hover,.guest-page-language a[aria-current]{background:#edf3fc;color:#1758ad}
.guest-page-language a[aria-current]{font-weight:700}
.guest-page-brand:focus-visible,.guest-page-location-link:focus-visible,.guest-page-language :is(summary,a):focus-visible{outline:2px solid #1758ad;outline-offset:2px}
`;

export function renderGuestPageHeader({ hotel, language, guestLanguage, languageHref, mediaBaseUrl, showProposalMap }: {
  hotel: GuestPageHotel;
  language: TemplateLanguage;
  guestLanguage?: TemplateLanguage | undefined;
  languageHref: (language: TemplateLanguage) => string;
  mediaBaseUrl?: string | undefined;
  showProposalMap?: boolean;
}): string {
  const logo = safeImageUrl(hotel.logoUrl, mediaBaseUrl);
  const website = safeWebsiteUrl(hotel.website);
  const address = hotelMailingAddress(hotel);
  const locationDescription = hotel.locationDescription?.trim();
  const rating = hotel.locationLink?.label;
  const mapLink = (label: string) => `<a class="guest-page-location-link" href="#${guestProposalMapId}">${label}</a>`;
  const locationLabel = rating ? escapeHtml(translate(resolveLanguage(language), rating)) : "";
  const ratedLocation = rating || showProposalMap ? [
    address && (showProposalMap && !rating ? mapLink(escapeHtml(address)) : escapeHtml(address)),
    locationLabel && (showProposalMap ? mapLink(locationLabel) : `<strong>${locationLabel}</strong>`),
    locationDescription && escapeHtml(locationDescription),
  ].filter(Boolean).join(" – ") : null;
  const mark = logo ? `<img class="guest-page-logo" src="${escapeHtml(logo)}" alt="" width="72" height="72">`
    : `<span class="guest-page-monogram" aria-hidden="true">${escapeHtml(hotel.name.trim().split(/\s+/, 2).map((word) => [...word][0] ?? "").join("").toLocaleUpperCase(language))}</span>`;
  const brand = `${mark}<span class="guest-page-name">${escapeHtml(hotel.name)}</span>`;
  const languages = new Set(["en", "it", guestLanguage, language] as const);
  const choices = [...languages].filter((choice) => choice !== undefined).map((choice) => {
    const name = new Intl.DisplayNames([choice], { type: "language" }).of(choice) ?? choice;
    return `<a href="${escapeHtml(languageHref(choice))}" lang="${choice}" hreflang="${choice}"${choice === language ? ' aria-current="true"' : ""}>${escapeHtml(name.charAt(0).toLocaleUpperCase(choice) + name.slice(1))}</a>`;
  }).join("");
  const label = escapeHtml(languageLabels[language]);
  return `<header class="guest-page-header">
  <div class="guest-page-identity">
    ${website ? `<a class="guest-page-brand" href="${escapeHtml(website)}" rel="noreferrer">${brand}</a>` : `<span class="guest-page-brand">${brand}</span>`}
    ${ratedLocation ? `<p class="guest-page-location guest-page-location-row"><svg class="guest-page-location-pin" width="12" height="18" viewBox="0 0 12 18" aria-hidden="true"><path fill="currentColor" fill-rule="evenodd" d="M6 0a6 6 0 0 1 6 6c0 3.6-4 9.6-5.5 11.7a.6.6 0 0 1-1 0C4 15.6 0 9.6 0 6a6 6 0 0 1 6-6Zm0 3.2a2.8 2.8 0 1 0 0 5.6 2.8 2.8 0 0 0 0-5.6Z"/></svg><span>${ratedLocation}</span></p>` : [
      address && `<p class="guest-page-address">${escapeHtml(address)}</p>`,
      locationDescription && `<p class="guest-page-location">${escapeHtml(locationDescription)}</p>`,
    ].filter(Boolean).join("\n    ")}
  </div>
  <details class="guest-page-language">
    <summary aria-label="${label}" title="${label}"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" aria-hidden="true"><circle cx="12" cy="12" r="9"/><ellipse cx="12" cy="12" rx="4" ry="9"/><path d="M3 12h18"/></svg></summary>
    <nav aria-label="${label}">${choices}</nav>
  </details>
</header>`;
}
