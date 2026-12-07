import type { TemplateLanguage } from "@hotel/contracts";
import type { HotelEmailProfile } from "./hotel-email-footer.js";
import { escapeHtml, safeImageUrl, safeWebsiteUrl } from "./security.js";

export type GuestPageHotel = HotelEmailProfile & { logoUrl?: string | null };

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
.guest-page-header{
  --guest-language-size:44px;
  --guest-language-top:max(12px,env(safe-area-inset-top,0px));
  --guest-language-right:max(12px,env(safe-area-inset-right,0px));
  margin:0 0 24px;padding:0 calc(var(--guest-language-size) + var(--guest-language-right)) 12px 0;border-bottom:1px solid #dfe5ec;
}
.guest-page-brand{display:flex;align-items:center;gap:10px;min-width:0;min-height:44px;color:inherit;text-decoration:none;font-size:17px;font-weight:650;line-height:1.25;overflow-wrap:anywhere}
a.guest-page-brand:hover .guest-page-name{text-decoration:underline;text-underline-offset:3px}
.guest-page-logo{display:block;flex:none;width:42px;height:42px;object-fit:contain;border-radius:8px}
.guest-page-language button{
  position:fixed;z-index:2;top:var(--guest-language-top);right:var(--guest-language-right);
  display:grid;place-items:center;width:var(--guest-language-size);min-height:var(--guest-language-size);padding:0;
  border:1px solid #dfe5ec;border-radius:8px;background:#fff;color:#4a4a4a;cursor:pointer;
}
.guest-page-language button:hover,.guest-page-language:has(nav:popover-open) button{background:#edf3fc;color:#202020}
.guest-page-language nav{
  position:fixed;inset:calc(var(--guest-language-top) + var(--guest-language-size) + 4px) var(--guest-language-right) auto auto;
  margin:0;min-width:134px;max-height:calc(100dvh - var(--guest-language-top) - var(--guest-language-size) - 16px);overflow:auto;
  padding:4px;border:1px solid #dfe5ec;border-radius:10px;background:#fff;box-shadow:0 8px 20px #19263a20;
}
.guest-page-language a{display:block;padding:9px 12px;border-radius:6px;color:#334155;text-decoration:none;font-size:14px;line-height:20px;white-space:nowrap}
.guest-page-language a:hover,.guest-page-language a[aria-current]{background:#edf3fc;color:#1758ad}
.guest-page-language a[aria-current]{font-weight:700}
.guest-page-brand:focus-visible,.guest-page-language :is(button,a):focus-visible{outline:2px solid #1758ad;outline-offset:2px}
`;

export function renderGuestPageHeader({ hotel, language, guestLanguage, languageHref, mediaBaseUrl }: {
  hotel: GuestPageHotel;
  language: TemplateLanguage;
  guestLanguage?: TemplateLanguage | undefined;
  languageHref: (language: TemplateLanguage) => string;
  mediaBaseUrl?: string | undefined;
}): string {
  const logo = safeImageUrl(hotel.logoUrl, mediaBaseUrl);
  const website = safeWebsiteUrl(hotel.website);
  const brand = `${logo ? `<img class="guest-page-logo" src="${escapeHtml(logo)}" alt="" width="42" height="42">` : ""}<span class="guest-page-name">${escapeHtml(hotel.name)}</span>`;
  const languages = new Set(["en", "it", guestLanguage, language] as const);
  const choices = [...languages].filter((choice) => choice !== undefined).map((choice) => {
    const name = new Intl.DisplayNames([choice], { type: "language" }).of(choice) ?? choice;
    return `<a href="${escapeHtml(languageHref(choice))}" lang="${choice}" hreflang="${choice}"${choice === language ? ' aria-current="true"' : ""}>${escapeHtml(name.charAt(0).toLocaleUpperCase(choice) + name.slice(1))}</a>`;
  }).join("");
  const label = escapeHtml(languageLabels[language]);
  return `<header class="guest-page-header">
  ${website ? `<a class="guest-page-brand" href="${escapeHtml(website)}" rel="noreferrer">${brand}</a>` : `<span class="guest-page-brand">${brand}</span>`}
  <div class="guest-page-language">
    <button type="button" popovertarget="guest-page-language-choices" aria-label="${label}" title="${label}"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" aria-hidden="true"><circle cx="12" cy="12" r="9"/><ellipse cx="12" cy="12" rx="4" ry="9"/><path d="M3 12h18"/></svg></button>
    <nav id="guest-page-language-choices" popover="auto" aria-label="${label}">${choices}</nav>
  </div>
</header>`;
}
