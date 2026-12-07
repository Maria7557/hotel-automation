import { guestEmailLanguageFor, type TemplateLanguage } from "@hotel/contracts";
import { parseGuestTerms, type GuestTermsRun } from "./guest-terms-format.js";
import { escapeHtml } from "./security.js";
import type { OfferSnapshot } from "./types.js";

const labels = {
  en: ["Offer terms", "Guest terms", "Booking method"],
  it: ["Condizioni dell’offerta", "Condizioni per l’ospite", "Modalità di prenotazione"],
  fr: ["Conditions de l’offre", "Conditions de séjour", "Modalités de réservation"],
  de: ["Angebotsbedingungen", "Aufenthaltsbedingungen", "Buchungsablauf"],
  es: ["Condiciones de la oferta", "Condiciones de estancia", "Cómo reservar"],
  pt: ["Condições da proposta", "Condições da estadia", "Como reservar"],
  nl: ["Voorwaarden van het aanbod", "Verblijfsvoorwaarden", "Hoe te boeken"],
  pl: ["Warunki oferty", "Warunki pobytu", "Sposób rezerwacji"],
  uk: ["Умови пропозиції", "Умови проживання", "Спосіб бронювання"],
  ru: ["Условия предложения", "Условия проживания", "Способ бронирования"],
  ro: ["Condițiile ofertei", "Condiții de cazare", "Modalitate de rezervare"],
  cs: ["Podmínky nabídky", "Podmínky pobytu", "Způsob rezervace"],
  el: ["Όροι προσφοράς", "Όροι διαμονής", "Τρόπος κράτησης"],
  hu: ["Az ajánlat feltételei", "A tartózkodás feltételei", "Foglalás módja"],
  sv: ["Erbjudandets villkor", "Villkor för vistelsen", "Så bokar du"],
  da: ["Tilbuddets vilkår", "Vilkår for opholdet", "Sådan booker du"],
  no: ["Tilbudsvilkår", "Vilkår for oppholdet", "Slik bestiller du"],
  fi: ["Tarjouksen ehdot", "Majoitusehdot", "Varaustapa"],
  bg: ["Условия на офертата", "Условия за престой", "Начин на резервация"],
  hr: ["Uvjeti ponude", "Uvjeti boravka", "Način rezervacije"],
  sr: ["Услови понуде", "Услови боравка", "Начин резервације"],
  sk: ["Podmienky ponuky", "Podmienky pobytu", "Spôsob rezervácie"],
  sl: ["Pogoji ponudbe", "Pogoji bivanja", "Način rezervacije"],
  et: ["Pakkumise tingimused", "Majutustingimused", "Broneerimisviis"],
  lv: ["Piedāvājuma noteikumi", "Uzturēšanās noteikumi", "Rezervēšanas veids"],
  lt: ["Pasiūlymo sąlygos", "Viešnagės sąlygos", "Rezervavimo būdas"],
  be: ["Умовы прапановы", "Умовы пражывання", "Спосаб браніравання"],
  tr: ["Teklif koşulları", "Konaklama koşulları", "Rezervasyon yöntemi"],
} satisfies Record<TemplateLanguage, [string, string, string]>;

function renderRuns(runs: GuestTermsRun[]): string {
  return runs.map(({ text, bold, italic }) => {
    const content = escapeHtml(text);
    const emphasized = italic ? `<em>${content}</em>` : content;
    return bold ? `<strong>${emphasized}</strong>` : emphasized;
  }).join("");
}

function renderGuestTermsList(itemsHtml: string[]): string {
  return `<ul class="guest-terms-list">${itemsHtml.map((html) => `<li>${html}</li>`).join("")}</ul>`;
}

export function renderGuestTermsContent(value: string): string {
  // Recover clause boundaries in cancellation notices saved on one line.
  const clauseHeading = String.raw`(?:Cancellation (?:within|from)|Early departure)\b[^:\r\n]{0,80}:`;
  const text = !/[\r\n]/.test(value) && new RegExp(`^${clauseHeading}`).test(value)
    ? value.replace(new RegExp(String.raw`\s+(?=${clauseHeading})`, "g"), "\n")
    : value;
  const blocks = parseGuestTerms(text);
  return blocks.map(({ kind, lines }) => {
    if (kind === "number") return `<ol class="guest-terms-list">${lines.map(({ number, runs }) => `<li value="${number}">${renderRuns(runs)}</li>`).join("")}</ol>`;
    const items = lines.map(({ runs }) => renderRuns(runs));
    if (kind === "bullet") return renderGuestTermsList(items);

    const prose = items.join("\n");
    if (blocks.length > 1) return prose;
    const paragraphs = prose.split(/\n(?:[^\S\n]*\n)+/);
    const entries = paragraphs.length > 1 ? paragraphs : items;
    return entries.length > 1 ? renderGuestTermsList(entries) : prose;
  }).join("");
}

export function renderGuestTerms(value: string | undefined, locale?: string): string {
  const terms = value?.trim();
  if (!terms) return "";
  const [, label] = labels[guestEmailLanguageFor(locale)];
  return `<details class="guest-terms"><summary>${escapeHtml(label)}</summary><div class="guest-terms-content">${renderGuestTermsContent(terms)}</div></details>`;
}

export function renderOfferTerms(snapshot: OfferSnapshot, locale?: string): string {
  const { bookingMethod } = snapshot.hotelSnapshot;
  if (!bookingMethod?.trim()) return "";
  const [title, , bookingMethodLabel] = labels[guestEmailLanguageFor(locale)];
  return `<section class="offer-terms" aria-labelledby="offer-terms-title"><h2 id="offer-terms-title">${escapeHtml(title)}</h2><dl><div><dt>${escapeHtml(bookingMethodLabel)}</dt><dd>${escapeHtml(bookingMethod)}</dd></div></dl></section>`;
}
