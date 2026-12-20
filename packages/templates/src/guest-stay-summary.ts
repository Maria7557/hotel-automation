import { templateLanguageFor, type MealPlan } from "@hotel/contracts";
import { guestBoardLabel } from "./board.js";
import { copyFor, formatDate } from "./content.js";
import { additionalAcceptanceCopy } from "./guest-acceptance-copy.js";
import { stayLength } from "./proposal-details.js";
import { escapeHtml } from "./security.js";
import type { OfferSnapshot } from "./types.js";

export type GuestStay = Pick<OfferSnapshot["guestSnapshot"], "checkIn" | "checkOut" | "occupancy"> & {
  mealPlan: MealPlan | null;
};

export const guestStaySummaryStyles = `
.stay-summary{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));align-items:start;gap:16px 12px;margin:24px 0 16px;padding:20px;background:#fff;color:#202020;border:1px solid #e5e5e5;border-radius:16px;overflow-wrap:anywhere}
.stay-summary>div{display:grid;gap:2px}
.stay-summary dt{color:#4a4a4a;font-size:12px}
.stay-summary dd{margin:0;font-weight:600}
@media(min-width:540px){.stay-summary{grid-template-columns:repeat(3,minmax(0,1fr))}}
`;

export function renderGuestStaySummary(stay: GuestStay, locale?: string, weekday = false): string {
  const { checkIn, checkOut, mealPlan, occupancy } = stay;
  const language = templateLanguageFor(locale);
  const copy = copyFor(locale);
  const additionalLanguage = language && language !== "en" && language !== "it";
  const labels = additionalLanguage ? additionalAcceptanceCopy(language) : copy;
  const { adults, childAges } = occupancy;
  const rows = [
    [labels.arrival, formatDate(checkIn, locale, weekday)],
    [labels.departure, formatDate(checkOut, locale, weekday)],
    [additionalLanguage ? copy.stay : copy.lengthOfStay, copy.nights(stayLength(stay))],
    [copy.board, guestBoardLabel(mealPlan, locale)],
    [labels.adultCount, adults],
    [labels.childCount, childAges.length ? `${childAges.length} (${copy.ages(childAges.join(", "))})` : 0],
  ];
  return `<dl class="stay-summary">${rows.map(([label, value]) => `<div><dt>${escapeHtml(label)}</dt><dd>${escapeHtml(value)}</dd></div>`).join("")}</dl>`;
}
