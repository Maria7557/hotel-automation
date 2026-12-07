import { guestEmailLanguageFor, type MealPlan, type TemplateLanguage } from "@hotel/contracts";
import { boardAppearance } from "@hotel/design";
import { copyFor } from "./content.js";
import { escapeHtml } from "./security.js";
import type { OfferSnapshot } from "./types.js";

const allInclusiveNames: Record<TemplateLanguage, string> = {
  en: "All Inclusive", it: "All Inclusive", fr: "Tout compris", de: "All-inclusive",
  es: "Todo incluido", pt: "Tudo incluído", nl: "All-inclusive", pl: "Wszystko w cenie",
  uk: "Усе включено", ru: "Всё включено", ro: "Totul inclus", cs: "Vše v ceně",
  el: "Όλα συμπεριλαμβάνονται", hu: "Minden benne van az árban", sv: "All inclusive", da: "Alt inklusive",
  no: "Alt inkludert", fi: "Kaikki sisältyy hintaan", bg: "Всичко включено", hr: "Sve uključeno",
  sr: "Све укључено", sk: "Všetko v cene", sl: "Vse vključeno", et: "Kõik hinnas",
  lv: "Viss iekļauts", lt: "Viskas įskaičiuota", be: "Усё ўключана", tr: "Her şey dâhil",
};

function boardCode(value: unknown): MealPlan | undefined {
  if (value === "breakfast") return "BB";
  return value === "BB" || value === "HB" || value === "FB" ? value : undefined;
}

export function boardLabel(value: unknown, locale?: string): string {
  const copy = copyFor(locale);
  const code = boardCode(value);
  if (code) return `${code} · ${copy.boardNames[code]}`;
  // Historical snapshots are immutable and must not acquire meals they never included.
  if (value === "room_only") return copy.roomOnly;
  return `${copy.board}: ${copy.boardNeedsConfirmation}`;
}

export function guestMealPlanName(value: unknown, locale?: string): string | undefined {
  const code = boardCode(value);
  if (!code) return undefined;
  const language = guestEmailLanguageFor(locale);
  if (code === "FB") return allInclusiveNames[language];
  if (language === "en") return code === "BB" ? "Bed & Breakfast" : "Half Board";
  return copyFor(language).boardNames[code];
}

export function guestBoardLabel(value: unknown, locale?: string): string {
  return guestMealPlanName(value, locale) ?? boardLabel(value, locale);
}

function offerBoard(snapshot: OfferSnapshot) {
  if (snapshot.guestSnapshot.mealPlan) return snapshot.guestSnapshot.mealPlan;
  const plans = [...new Set(snapshot.options.map((option) => option.mealPlan))];
  return plans.length === 1 ? plans[0] : undefined;
}

export function offerBoardLabel(snapshot: OfferSnapshot, locale?: string): string {
  return boardLabel(offerBoard(snapshot), locale);
}

export function guestOfferBoardLabel(snapshot: OfferSnapshot, locale?: string): string {
  return guestBoardLabel(offerBoard(snapshot), locale);
}

export function renderBoardBadge(value: unknown, locale?: string): string {
  const code = boardCode(value);
  const label = escapeHtml(guestBoardLabel(value, locale));
  if (!code) return label;
  const appearance = boardAppearance[code];
  const coverage = appearance.segments / 3 * 100;
  return `<span class="board-badge" data-board="${code}" style="display:inline-block;vertical-align:middle;background:${appearance.background};color:${appearance.text}"><strong style="display:block;padding:0 8px;font-size:14px;line-height:23px">${label}</strong><span aria-hidden="true" data-coverage="${appearance.segments}/3" style="display:block;height:3px;line-height:0;font-size:0;background:${appearance.track}"><span style="display:block;width:${coverage}%;height:3px;background:${appearance.fill}"></span></span></span>`;
}

export function renderOfferBoardBadge(snapshot: OfferSnapshot, locale?: string): string {
  return renderBoardBadge(offerBoard(snapshot), locale);
}
