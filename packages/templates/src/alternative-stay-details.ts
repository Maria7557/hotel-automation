import { guestEmailLanguageFor, type AlternativeStayReason } from "@hotel/contracts";
import { guestBoardLabel } from "./board.js";
import { copyFor, formatDate, localeFor } from "./content.js";
import type { GuestStay } from "./guest-stay-summary.js";
import { stayLength } from "./proposal-details.js";
import { escapeHtml } from "./security.js";
import { alternativeStayCopy } from "./alternative-stay-copy.js";
import { alternativeStayTranslations } from "./alternative-stay-translations.js";
import { additionalAcceptanceCopy } from "./guest-acceptance-copy.js";

export function alternativeStayLabels(locale?: string) {
  const language = guestEmailLanguageFor(locale);
  if (language !== "en" && language !== "it") {
    const [requested, unavailable, proposed, available, reason, accept] = alternativeStayTranslations[language];
    return { requested, unavailable, proposed, available, reason, accept };
  }
  return language === "it"
    ? { requested: "Le date che ha richiesto", unavailable: "Non disponibili", proposed: "Le date che le proponiamo",
      available: "Disponibili", reason: "Perché le proponiamo queste date", accept: "Accetta la proposta alternativa" }
    : { requested: "The dates you requested", unavailable: "Unavailable", proposed: "The dates we propose",
      available: "Available", reason: "Why we’re proposing these dates", accept: "Accept alternative proposal" };
}

export function defaultAlternativeStayReason(reason: AlternativeStayReason, locale?: string): string {
  const language = guestEmailLanguageFor(locale);
  const italian = language === "it";
  const weekdayFormatter = new Intl.DateTimeFormat(localeFor(locale), { weekday: "long", timeZone: "UTC" });
  const days = reason.weekdays?.map((day) => weekdayFormatter.format(new Date(Date.UTC(2026, 0, 4 + day))));
  const weekdayList = days?.length ? new Intl.ListFormat(localeFor(locale)).format(days) : "";
  if (reason.kind === "availability") return alternativeStayCopy(language).introduction;
  if (language !== "en" && language !== "it") {
    const [, , , , , , weekdayText, weekly, minimumText] = alternativeStayTranslations[language];
    const weekdays = weekdayList ? `${weekdayText.slice(0, -1)} (${weekdayList}).` : weekdayText;
    const minimum = reason.minimumNights ? `${minimumText.slice(0, -1)} (${copyFor(locale).nights(reason.minimumNights)}).` : minimumText;
    return reason.kind === "combined"
      ? [weekdays, ...(reason.wholeWeeks ? [weekly] : []), ...(reason.minimumNights ? [minimum] : [])].join(" ")
      : reason.kind === "weekdays" ? weekdays : reason.kind === "weekly" ? weekly : minimum;
  }
  const weekdays = weekdayList
    ? (italian ? `gli arrivi e le partenze sono previsti ${days?.length === 1 ? "il" : "nei seguenti giorni:"} ${weekdayList}`
      : `check-in and check-out are available on ${weekdayList}`)
    : (italian ? "le date richieste non coincidono con i giorni previsti per l’arrivo o la partenza" : "the requested dates fall outside our check-in or check-out days");
  const weekly = italian ? "accettiamo solo soggiorni di una o più settimane intere" : "stays are booked in whole weeks";
  const minimum = reason.minimumNights
    ? (italian ? `il soggiorno minimo è di ${copyFor("it").nights(reason.minimumNights)}` : `the minimum stay is ${copyFor("en").nights(reason.minimumNights)}`)
    : (italian ? "la durata richiesta è inferiore al soggiorno minimo" : "the requested stay is shorter than the minimum stay");
  const restrictions = reason.kind === "combined"
    ? [weekdays, ...(reason.wholeWeeks ? [weekly] : []), ...(reason.minimumNights ? [minimum] : [])]
    : [reason.kind === "weekdays" ? weekdays : reason.kind === "weekly" ? weekly : minimum];
  return `${italian ? "Ci dispiace, in questo periodo" : "We’re sorry, during this period"} ${new Intl.ListFormat(italian ? "it" : "en").format(restrictions)}.`;
}

export function renderAlternativeStayDates(stay: GuestStay, comparison: readonly GuestStay[], locale: string | undefined, requested = false): string {
  const labels = alternativeStayLabels(locale);
  const copy = copyFor(locale);
  const language = guestEmailLanguageFor(locale);
  const stayLabels = language === "en" || language === "it" ? copy : additionalAcceptanceCopy(language);
  const nights = stayLength(stay);
  const fields = [
    [stayLabels.arrival, formatDate(stay.checkIn, locale, true), comparison.some((option) => option.checkIn !== stay.checkIn)],
    [stayLabels.departure, formatDate(stay.checkOut, locale, true), comparison.some((option) => option.checkOut !== stay.checkOut)],
    [language === "en" || language === "it" ? copy.lengthOfStay : copy.stay, copy.nights(nights), comparison.some((option) => stayLength(option) !== nights)],
  ] as const;
  const guests = [copy.adults(stay.occupancy.adults), stay.occupancy.childAges.length ? copy.children(stay.occupancy.childAges.length) : "",
    guestBoardLabel(stay.mealPlan, locale)].filter(Boolean).join(" · ");
  return `<section class="alternative-stay ${requested ? "alternative-requested" : "alternative-proposed"}">
    <div class="alternative-stay-heading"><h2>${escapeHtml(requested ? labels.requested : labels.proposed)}</h2>
      <strong><span aria-hidden="true">${requested ? "⊘" : "✓"}</span> ${escapeHtml(requested ? labels.unavailable : labels.available)}</strong></div>
    <dl>${fields.map(([label, value, changed]) => `<div><dt>${escapeHtml(label)}</dt><dd${changed ? ' class="alternative-changed"' : ""}>${changed && requested ? `<s>${escapeHtml(value)}</s>` : escapeHtml(value)}</dd></div>`).join("")}</dl>
    ${requested ? "" : `<p>${escapeHtml(guests)}</p>`}
  </section>`;
}

export const alternativeStayStyles = `
  .alternative-stay,.alternative-reason{margin:12px 0;padding:clamp(14px,4vw,20px);border:1px solid;border-radius:12px;overflow-wrap:anywhere}
  .alternative-requested{background:#ecefed;border-color:#d7e1db;color:#192722}
  .alternative-proposed{background:#e6f3eb;border-color:#9ac8ad;color:#192722}
  .alternative-stay-heading{display:flex;align-items:baseline;justify-content:space-between;gap:6px 12px;flex-wrap:wrap}
  .alternative-stay h2,.alternative-reason h2{margin:0;font-size:17px;line-height:1.3}
  .alternative-stay-heading strong{font-size:13px}
  .alternative-stay dl{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:12px;margin:12px 0 0}
  .alternative-stay dt{font-size:13px;color:#4d5d56}
  .alternative-stay dd{margin:3px 0 0;font-weight:700}
  .alternative-requested s{color:#4d5d56}
  .alternative-proposed :is(.alternative-changed,.alternative-stay-heading strong){color:#15543f}
  .alternative-proposed p{border-top:1px solid #9ac8ad;margin:14px 0 0;padding-top:10px}
  .alternative-reason{display:flex;align-items:flex-start;gap:11px;background:#fff5e4;color:#664721;border-color:#e8c58e}
  .alternative-reason p{margin:4px 0 0;white-space:pre-line}
  .alternative-reason-icon{display:grid;place-items:center;flex:none;width:22px;height:22px;border:1px solid currentColor;border-radius:50%;font-weight:750}
  .alternative-accept button{background:#165e46}
  @media(min-width:540px){.alternative-stay dl{grid-template-columns:repeat(3,minmax(0,1fr))}}
`;
