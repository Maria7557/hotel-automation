import { guestEmailLanguageFor, type TemplateLanguage } from "@hotel/contracts";
import { roomFeatureSvg } from "@hotel/design";
import { normalizeRoomAmenities, roomAmenityLabel } from "@hotel/i18n";
import { copyFor, formatGuests, formatStay } from "./content.js";
import { offerPriceBreakdown, roomDescriptions, type OfferPriceRow } from "./offer-details.js";
import { guestRoomFactLabels, roomDetailsLabels } from "./guest-offer-copy.js";
import { guestTermsLabel, renderGuestTermsContent } from "./offer-terms.js";
import { escapeHtml } from "./security.js";
import type { OfferSnapshot } from "./types.js";

type Option = OfferSnapshot["options"][number];

function titleCase(value: string): string {
  return value
    .trim()
    .replace(/[_-]+/g, " ")
    .replace(/\b\w/g, (character) => character.toUpperCase());
}

export function stayLength({ checkIn, checkOut }: Pick<OfferSnapshot["guestSnapshot"], "checkIn" | "checkOut">): number {
  const arrival = new Date(`${checkIn}T00:00:00.000Z`).getTime();
  const departure = new Date(`${checkOut}T00:00:00.000Z`).getTime();
  const nights = (departure - arrival) / 86_400_000;
  if (!Number.isSafeInteger(nights) || nights < 1) throw new Error("Stay must contain at least one night");
  return nights;
}

function roomDetails(option: Option, locale?: string): string {
  const copy = copyFor(locale);
  const language = guestEmailLanguageFor(locale);
  const [capacity, single, double, queen, king, sofaBed, bunk, crib] = guestRoomFactLabels[language];
  const beds: Record<string, string> = { single, double, queen, king, sofa_bed: sofaBed, "sofa bed": sofaBed, bunk, crib };
  const snapshot = option.roomSnapshot;
  const details: string[] = [];

  if (snapshot?.maxGuests) {
    details.push(language === "en" || language === "it" ? copy.upToGuests(snapshot.maxGuests) : `${capacity}: ${snapshot.maxGuests}`);
  }
  for (const bed of snapshot?.beds ?? []) {
    details.push(`${Object.hasOwn(beds, bed.type) ? beds[bed.type] : titleCase(bed.type)} × ${bed.count}`);
  }

  const detailMarkup = details.length
    ? `<div class="room-facts">${details.map((detail) => `<span style="${chipStyle}">${escapeHtml(detail)}</span>`).join("")}</div>`
    : "";
  const features = snapshot?.amenities ?? [];
  const localized = language === "en" || language === "it";
  const amenities = localized ? normalizeRoomAmenities(features) : features;
  const amenityMarkup = amenities.length
    ? `<div class="amenities">${amenities.map((feature) => {
      const label = localized ? roomAmenityLabel(feature, language) : feature;
      const [iconKey] = normalizeRoomAmenities([feature]);
      const icon = iconKey && roomFeatureSvg(iconKey);
      const content = icon
        ? `<span aria-hidden="true" style="display:inline-block;vertical-align:middle;margin-right:4px;height:16px">${icon}</span><span>${escapeHtml(label)}</span>`
        : escapeHtml(label);
      return `<span style="${chipStyle}">${content}</span>`;
    }).join("")}</div>` : "";

  return `${detailMarkup}${amenityMarkup}`;
}

function detailHeading(tag: "h3" | "h4" | "summary", icon: string, label: string): string {
  return `<${tag} class="detail-heading" style="margin:${tag === "summary" ? "0" : "0 0 10px"};color:#202020;font-size:16px;line-height:24px"><span class="detail-icon" aria-hidden="true" style="display:inline-block;margin-right:8px;width:26px;border-radius:6px;background:#edf3fc;color:#24518b;text-align:center">${icon}</span>${escapeHtml(label)}</${tag}>`;
}

export function proposalStayFacts(snapshot: OfferSnapshot, locale?: string) {
  const copy = copyFor(locale);
  const { childAges } = snapshot.guestSnapshot.occupancy;
  const guests = `${formatGuests(snapshot, locale)}${childAges.length ? ` (${copy.ages(childAges.join(", "))})` : ""}`;
  return {
    stay: { label: copy.stay, value: escapeHtml(formatStay(snapshot, locale)) },
    guests: { label: copy.guests, value: escapeHtml(guests) },
    nights: { label: copy.lengthOfStay, value: escapeHtml(copy.nights(stayLength(snapshot.guestSnapshot))) },
  };
}

const chipStyle = "display:inline-block;margin:4px 6px 0 0;padding:4px 8px;border-radius:999px;background:#edf3fc;color:#24518b;font-size:12px";
const detailStyle = "margin:0 0 8px;color:#4a4a4a;font-size:14px;line-height:21px";

function renderCancellationPolicy(policy: string): string {
  return policy.split(/\r\n?|\n/).filter((line) => line.trim()).map((line) =>
    `<p class="detail-copy" style="${detailStyle}">${escapeHtml(line)}</p>`).join("");
}

export function offerSections(
  option: Option | undefined,
  locale?: string,
  { email = false, guestTerms, showPayments = true }: { email?: boolean; guestTerms?: string | undefined; showPayments?: boolean } = {},
): string {
  const copy = copyFor(locale);
  const { charges, total, payments } = option ? offerPriceBreakdown(option, locale, "guest") : { charges: [], total: { label: copy.perStay, amount: "" }, payments: [] };
  const descriptions = option ? roomDescriptions(option) : [];
  const facts = option ? roomDetails(option, locale) : "";
  const cancellationPolicy = option?.cancellationPolicy?.trim();
  const heading = email ? "h3" : "h4";
  const sectionSpacing = email ? 20 : 16;
  const sectionStyle = `margin-top:${sectionSpacing}px;padding-top:${sectionSpacing}px;border-top:1px solid #dfe5ec;overflow-wrap:anywhere`;
  const rules = (value: string, label: string, className: string) => `<details class="offer-section guest-rules ${className}" style="${sectionStyle}">
      ${detailHeading("summary", "ⓘ", label)}
      <div class="guest-rule-content">${renderGuestTermsContent(value)}</div>
    </details>`;
  const priceTableStyle = `width:100%;${email ? "border-collapse:separate;border-spacing:0" : "border-collapse:collapse"};font-size:14px;line-height:20px`;
  const row = ({ label, amount, calculation, description }: OfferPriceRow, total = false, showDivider = true) => {
    const subline = (value: string) => `<small style="display:block;color:#4a4a4a;font-size:13px;font-weight:400">${escapeHtml(value)}</small>`;
    const border = total ? "border-top:1px solid #ccd9ec;background:#edf3fc;" : showDivider ? "border-bottom:1px solid #edf0f4;" : "";
    const rowPadding = email ? 10 : 8;
    const labelStyle = email && total
      ? "padding:12px 8px 12px 14px;background:#edf3fc;border-radius:12px 0 0 12px;color:#17233b;text-align:left;vertical-align:middle;font-weight:700"
      : `${border}padding:${rowPadding}px 8px ${rowPadding}px ${total ? 8 : 0}px;text-align:left;vertical-align:${total ? "middle" : "top"};font-weight:600`;
    const amountStyle = email && total
      ? "padding:12px 14px 12px 0;background:#edf3fc;border-radius:0 12px 12px 0;color:#17233b;text-align:right;vertical-align:middle;white-space:nowrap;font-weight:700;font-size:20px;line-height:26px"
      : `${border}padding:${rowPadding}px ${total ? 8 : 0}px;text-align:right;vertical-align:top;white-space:nowrap;font-weight:700${total ? ";font-size:22px;font-size:clamp(18px,5vw,24px);line-height:28px" : ""}`;
    return `<tr><th scope="row" style="${labelStyle}">${escapeHtml(label)}${calculation ? subline(calculation) : ""}${description ? subline(description) : ""}</th><td style="${amountStyle}">${escapeHtml(amount)}</td></tr>`;
  };
  const rulesFollowPricing = !email && Boolean(cancellationPolicy || guestTerms?.trim());
  return `<div class="offer-sections">
    ${option?.note?.trim() ? `<p class="offer-note detail-copy" style="${detailStyle};${email ? "margin-top:16px;" : ""}white-space:pre-line">${escapeHtml(option.note).replace(/\r\n?|\n/g, "<br>")}</p>` : ""}
    ${descriptions.length || facts ? `<section class="offer-section room-details" style="${sectionStyle}">
      ${detailHeading(heading, "🛏︎", roomDetailsLabels[guestEmailLanguageFor(locale)])}
      ${descriptions.map((description) => `<p class="detail-copy" style="${detailStyle}">${escapeHtml(description).replace(/\r\n?|\n/g, "<br>")}</p>`).join("")}
      ${facts}
    </section>` : ""}
    <section class="offer-section pricing-section" style="${sectionStyle}">
      ${detailHeading(heading, "▤", copy.priceBreakdown)}
      <table class="price-breakdown" width="100%"${email ? ' cellspacing="0" cellpadding="0"' : ""} style="${priceTableStyle}">
        ${charges.length ? `<tbody>${charges.map((charge) => row(charge)).join("")}</tbody>` : ""}
        <tbody class="price-total">${row(total, true)}</tbody>
        ${showPayments && payments.length ? `<tbody class="payment-rows">${payments.map((payment, index) =>
          row(payment, false, !rulesFollowPricing || index < payments.length - 1)).join("")}</tbody>` : ""}
      </table>
    </section>
    ${cancellationPolicy ? email ? `<section class="offer-section cancellation-section" style="${sectionStyle}">
      ${detailHeading(heading, "ⓘ", copy.cancellationPolicy)}
      <div style="padding:12px 14px 4px;background:#f3f5f7;border-radius:10px">
        ${renderCancellationPolicy(cancellationPolicy)}
      </div>
    </section>` : rules(cancellationPolicy, copy.cancellationPolicy, "cancellation-section") : ""}
    ${guestTerms?.trim() && guestTerms.trim() !== cancellationPolicy ? rules(guestTerms.trim(), guestTermsLabel(locale), "guest-terms") : ""}
  </div>`;
}
