import { guestEmailLanguageFor, type TemplateLanguage } from "@hotel/contracts";
import { escapeHtml } from "./security.js";
import type { OfferSnapshot } from "./types.js";

const labels = {
  en: ["Guest terms", "Booking method"],
  it: ["Condizioni per l’ospite", "Modalità di prenotazione"],
  fr: ["Conditions de séjour", "Modalités de réservation"],
  de: ["Aufenthaltsbedingungen", "Buchungsablauf"],
  es: ["Condiciones de estancia", "Cómo reservar"],
  pt: ["Condições da estadia", "Como reservar"],
  nl: ["Verblijfsvoorwaarden", "Hoe te boeken"],
  pl: ["Warunki pobytu", "Sposób rezerwacji"],
  uk: ["Умови проживання", "Спосіб бронювання"],
  ru: ["Условия проживания", "Способ бронирования"],
  ro: ["Condiții de cazare", "Modalitate de rezervare"],
  cs: ["Podmínky pobytu", "Způsob rezervace"],
  el: ["Όροι διαμονής", "Τρόπος κράτησης"],
  hu: ["A tartózkodás feltételei", "Foglalás módja"],
  sv: ["Villkor för vistelsen", "Så bokar du"],
  da: ["Vilkår for opholdet", "Sådan booker du"],
  no: ["Vilkår for oppholdet", "Slik bestiller du"],
  fi: ["Majoitusehdot", "Varaustapa"],
  bg: ["Условия за престой", "Начин на резервация"],
  hr: ["Uvjeti boravka", "Način rezervacije"],
  sr: ["Услови боравка", "Начин резервације"],
  sk: ["Podmienky pobytu", "Spôsob rezervácie"],
  sl: ["Pogoji bivanja", "Način rezervacije"],
  et: ["Majutustingimused", "Broneerimisviis"],
  lv: ["Uzturēšanās noteikumi", "Rezervēšanas veids"],
  lt: ["Viešnagės sąlygos", "Rezervavimo būdas"],
  be: ["Умовы пражывання", "Спосаб браніравання"],
  tr: ["Konaklama koşulları", "Rezervasyon yöntemi"],
} satisfies Record<TemplateLanguage, [string, string]>;

export function renderOfferTerms({ termsText, bookingMethod }: OfferSnapshot["hotelSnapshot"], locale?: string): string {
  const [guestTermsLabel, bookingMethodLabel] = labels[guestEmailLanguageFor(locale)];
  const entries = [[guestTermsLabel, termsText], [bookingMethodLabel, bookingMethod]] as const;
  const rows = entries.map(([label, value]) => value?.trim()
    ? `<div><dt>${escapeHtml(label)}</dt><dd>${escapeHtml(value)}</dd></div>`
    : "").join("");
  return rows ? `<dl class="offer-terms">${rows}</dl>` : "";
}
