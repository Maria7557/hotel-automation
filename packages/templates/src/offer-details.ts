import { copyFor, formatGuests, formatMoney, formatStay } from "./content.js";
import { boardLabel } from "./board.js";
import { escapeHtml } from "./security.js";
import type { OfferSnapshot } from "./types.js";

type Option = OfferSnapshot["options"][number];

export function offerAccommodationLines(
  option: Pick<Option, "accommodationCents" | "currency"> & Partial<Pick<Option, "nights">>,
  locale?: string,
): { label: string; cents: number; calculation?: string }[] {
  const copy = copyFor(locale);
  if (!option.nights?.length) {
    return option.accommodationCents === undefined ? [] : [{ label: copy.accommodation, cents: option.accommodationCents }];
  }

  const money = (cents: number) => formatMoney(cents, locale, option.currency);
  const categories = ["room", "extraAdult", "extraChild", "boardAdult", "boardChild", "board"] as const;
  type Charge = { unitCents: number; guests?: number };
  const charges = option.nights.map((night): Partial<Record<typeof categories[number], Charge>> => {
    const base = { room: { unitCents: night.baseCents } };
    const guestCharges = night.guestCharges;
    if (!guestCharges) return {
      ...base,
      extraAdult: { unitCents: night.extraAdultCents },
      extraChild: { unitCents: night.extraChildCents },
      board: { unitCents: night.boardCents ?? 0 },
    };
    const charge = ({ unitPriceCents, guestCount }: typeof guestCharges.extraAdult): Charge => ({ unitCents: unitPriceCents, guests: guestCount });
    return { ...base, extraAdult: charge(guestCharges.extraAdult), extraChild: charge(guestCharges.extraChild),
      boardAdult: charge(guestCharges.boardAdult), boardChild: charge(guestCharges.boardChild) };
  });

  return categories.flatMap((category) => {
    const groups = new Map<string, Charge & { nights: number }>();
    for (const night of charges) {
      const charge = night[category];
      if (!charge || (category !== "room" && (!charge.unitCents || charge.guests === 0))) continue;
      const key = `${charge.unitCents}:${charge.guests ?? ""}`;
      const group = groups.get(key);
      if (group) group.nights++;
      else groups.set(key, { ...charge, nights: 1 });
    }
    return [...groups.values()].map(({ unitCents, guests, nights }) => {
      const guestCount = category === "extraChild" || category === "boardChild" ? copy.children : copy.adults;
      const rate = guests === undefined ? `${money(unitCents)} ${copy.perNight}` : `${money(unitCents)} × ${guestCount(guests)}`;
      return { label: copy[category], cents: unitCents * (guests ?? 1) * nights, calculation: `${rate} × ${copy.nights(nights)}` };
    });
  });
}

export function snapshotForOption(snapshot: OfferSnapshot, option?: Option): OfferSnapshot {
  if (!option) return snapshot;
  return { ...snapshot, guestSnapshot: { ...snapshot.guestSnapshot,
    checkIn: option.checkIn ?? snapshot.guestSnapshot.checkIn, checkOut: option.checkOut ?? snapshot.guestSnapshot.checkOut,
    occupancy: option.occupancy ?? snapshot.guestSnapshot.occupancy, mealPlan: option.mealPlan } };
}
export function offerDetailsText(snapshot: OfferSnapshot, option: Option, locale?: string, includeOverview = true): string {
  const copy = copyFor(locale);
  const stay = snapshotForOption(snapshot, option);
  const money = (cents: number) => formatMoney(cents, locale, option.currency);
  const ages = stay.guestSnapshot.occupancy.childAges;
  const guests = `${formatGuests(stay, locale)}${ages.length ? ` (${copy.ages(ages.join(", "))})` : ""}`;
  const accommodation = offerAccommodationLines(option, locale);
  const extras = option.extras ?? [];
  const stayNights = (Date.parse(stay.guestSnapshot.checkOut) - Date.parse(stay.guestSnapshot.checkIn)) / 86_400_000;
  return [
    includeOverview && option.checkIn ? `${copy.stay}: ${formatStay(stay, locale)} · ${copy.nights(stayNights)} · ${guests} · ${boardLabel(option.mealPlan, locale)}` : null,
    includeOverview ? option.description || null : null,
    accommodation.length || extras.length || option.discountPercent ? copy.priceBreakdown : null,
    ...accommodation.map(({ label, cents, calculation }) => `${label}: ${money(cents)}${calculation ? ` (${calculation})` : ""}`),
    ...extras.map((extra) => `${copy.extras} · ${extra.name}: ${extra.quantity} × ${money(extra.unitPriceCents)} = ${money(extra.totalCents)} (${copy.extraChargeModes[extra.chargeMode]})${extra.description ? ` · ${extra.description}` : ""}`),
    option.discountPercent ? `${copy.subtotal}: ${money(option.totalCents + (option.discountCents ?? 0))}` : null,
    option.discountPercent ? `${copy.discount} (${option.discountPercent}%): −${money(option.discountCents ?? 0)}` : null,
    option.depositPercent === undefined ? null : `${copy.deposit} (${option.depositPercent}%): ${money(option.depositCents ?? 0)}`,
    option.cancellationPolicy ? `${copy.cancellationPolicy}: ${option.cancellationPolicy}` : null,
  ].filter((line): line is string => line !== null).join("\n");
}
export function renderOfferDetails(snapshot: OfferSnapshot, option: Option, locale?: string, includeOverview = true): string {
  const text = offerDetailsText(snapshot, option, locale, includeOverview);
  return text ? `<span class="offer-details">${text.split("\n").map((line) => `<span>${escapeHtml(line)}</span>`).join("")}</span>` : "";
}
