import { DEFAULT_GUEST_LANGUAGE, localizedRoomName, templateLanguageFor, type TemplateLanguage } from "@hotel/contracts";
import { guestBoardLabel } from "./board.js";
import { copyFor, formatMoney } from "./content.js";
import { snapshotForOption } from "./offer-details.js";
import { stayLength } from "./proposal-details.js";
import { escapeHtml, safeImageUrl } from "./security.js";
import type { OfferSnapshot, PageRenderContext } from "./types.js";

const headings: Record<TemplateLanguage, string> = {
  en: "{count} options for your stay", it: "{count} opzioni per il suo soggiorno",
  fr: "{count} options pour votre séjour", de: "{count} Optionen für Ihren Aufenthalt",
  es: "{count} opciones para su estancia", pt: "{count} opções para a sua estadia",
  nl: "{count} opties voor uw verblijf", pl: "Opcje pobytu ({count})",
  uk: "Варіанти проживання ({count})", ru: "Варианты проживания ({count})",
  ro: "{count} opțiuni pentru sejurul dumneavoastră", cs: "Možnosti pobytu ({count})",
  el: "{count} επιλογές για τη διαμονή σας", hu: "Tartózkodási lehetőségek ({count})",
  sv: "{count} alternativ för din vistelse", da: "{count} muligheder for dit ophold",
  no: "{count} alternativer for oppholdet ditt", fi: "Majoitusvaihtoehdot ({count})",
  bg: "Варианти за престой ({count})", hr: "Mogućnosti boravka ({count})",
  sr: "Опције боравка ({count})", sk: "Možnosti pobytu ({count})",
  sl: "Možnosti bivanja ({count})", et: "Majutusvõimalused ({count})",
  lv: "Uzturēšanās iespējas ({count})", lt: "Viešnagės variantai ({count})",
  be: "Варыянты пражывання ({count})", tr: "Konaklamanız için {count} seçenek",
};

export const guestOfferOptionPreviewStyles = `
.offer-option-preview{margin:0 0 24px}
.offer-option-preview-heading{display:flex;flex-wrap:wrap;justify-content:space-between;align-items:baseline;gap:4px 12px;margin:0 0 8px}
.offer-option-preview-heading h2{margin:0;font-size:17px;line-height:1.3}
.offer-option-preview-heading span{color:var(--muted);font-size:12px}
.offer-option-preview-list{display:grid;grid-auto-rows:1fr;gap:8px;margin:0;padding:0;list-style:none}
.offer-option-preview-list li{display:grid;min-width:0}
.offer-option-preview-list a{display:grid;grid-template-columns:44px minmax(0,1fr) auto;align-items:center;gap:8px;min-height:60px;padding:7px 9px 7px 7px;border:1px solid #d6dfed;border-radius:12px;background:var(--surface);color:var(--text);text-decoration:none}
.offer-option-preview-list a:hover{border-color:var(--primary)}
.offer-option-preview-thumb{display:grid;place-items:center;width:44px;height:44px;border-radius:6px;object-fit:cover;background:var(--primary-tint);color:var(--muted)}
.offer-option-preview-name{display:grid;gap:2px;overflow-wrap:anywhere;line-height:1.3;font-size:13px}
.offer-option-preview-name strong{display:-webkit-box;overflow:hidden;-webkit-box-orient:vertical;-webkit-line-clamp:2}
.offer-option-preview-name small{font-size:12px;color:var(--muted)}
.offer-option-preview-price{display:flex;gap:5px;align-items:center;color:#244fcf;font-size:clamp(14px,2.4vw,16px);font-weight:750;font-variant-numeric:tabular-nums;white-space:nowrap}
@media(min-width:480px){.offer-option-preview-list{grid-template-columns:repeat(2,minmax(0,1fr))}}
@media(min-width:640px){.offer-option-preview-list:has(>li:nth-child(3)){grid-template-columns:repeat(3,minmax(0,1fr))}}
`;

export function renderGuestOfferOptionPreview(snapshot: OfferSnapshot, context: PageRenderContext, roomNameLanguage: TemplateLanguage): string {
  const options = snapshot.options
    .map((option, index) => ({ option, index }))
    .filter(({ index }) => context.selectableOptions?.[index] !== false);
  if (options.length < 2) return "";

  const { locale, mediaBaseUrl } = context;
  const language = templateLanguageFor(locale) ?? DEFAULT_GUEST_LANGUAGE;
  const copy = copyFor(locale);
  const durations = new Set(options.map(({ option }) => stayLength(snapshotForOption(snapshot, option).guestSnapshot)));
  const duration = durations.size === 1 ? durations.values().next().value : undefined;
  const totalsLabel = duration === undefined ? copy.perStay
    : language === "en" ? `Totals for ${copy.nights(duration)}`
    : `${copy.perStay} · ${copy.nights(duration)}`;
  const cards = options.map(({ option, index }) => {
    const roomName = localizedRoomName(option.roomName, option.roomSnapshot?.nameTranslations, roomNameLanguage);
    const photos = [...(option.roomSnapshot?.photos ?? [])].sort((a, b) => (a.sortOrder ?? 0) - (b.sortOrder ?? 0));
    const photo = photos.map(({ url }) => safeImageUrl(url, mediaBaseUrl)).find(Boolean);
    const thumbnail = photo
      ? `<img class="offer-option-preview-thumb" src="${escapeHtml(photo)}" alt="" width="44" height="44">`
      : `<span class="offer-option-preview-thumb" aria-hidden="true"><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M3 19v-8m18 8v-8M3 16h18M5 11V7h14v4M3 13a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2"/></svg></span>`;
    return `<li><a href="#option-${index}">${thumbnail}<span class="offer-option-preview-name"><strong>${escapeHtml(roomName)}</strong><small>${escapeHtml(guestBoardLabel(option.mealPlan, locale))}</small></span><span class="offer-option-preview-price">${escapeHtml(formatMoney(option.totalCents, locale, option.currency))}<span aria-hidden="true">›</span></span></a></li>`;
  }).join("");

  const heading = headings[language].replace("{count}", String(options.length));
  return `<section class="offer-option-preview" aria-labelledby="offer-option-preview-title">
    <div class="offer-option-preview-heading"><h2 id="offer-option-preview-title">${escapeHtml(heading)}</h2><span>${escapeHtml(totalsLabel)}</span></div>
    <ul class="offer-option-preview-list">${cards}</ul>
  </section>`;
}
