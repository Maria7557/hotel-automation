import { guestEmailLanguageFor, roomDiscountReasonLabel } from "@hotel/contracts";
import { copyFor, formatGuests, formatMoney, formatStay } from "./content.js";
import { averagePerNightLabels, roomDetailsLabels } from "./guest-offer-copy.js";
import type { OfferSnapshot } from "./types.js";

type Option = OfferSnapshot["options"][number];
type PricingOption = Pick<Option, "currency" | "totalCents" | "accommodationCents" | "extras" |
  "discountPercent" | "discountCents" | "rateDiscountCents" | "rateDiscountLines" | "roomDiscountLines" | "depositPercent" | "depositCents"> & Partial<Pick<Option, "nights">>;
type RateDisplay = number | "guest";

export type OfferPriceRow = { label: string; amount: string; calculation?: string | undefined; description?: string };

export function roomDescriptions(option: Option): string[] {
  return [...new Set([option.roomSnapshot?.description?.trim(), option.description?.trim()].filter((value): value is string => Boolean(value)))];
}

export function offerAccommodationLines(
  option: Pick<Option, "accommodationCents" | "currency"> & Partial<Pick<Option, "nights">>,
  locale?: string,
  rateDisplay?: RateDisplay,
): { label: string; cents: number; calculation?: string }[] {
  const copy = copyFor(locale);
  if (!option.nights?.length) {
    return option.accommodationCents === undefined ? [] : [{ label: copy.accommodation, cents: option.accommodationCents }];
  }

  const money = (cents: number) => formatMoney(cents, locale, option.currency);
  const categories = ["room", "extraAdult", "extraChild", "boardAdult", "boardChild", "board"] as const;
  type Charge = { unitCents: number; guests?: number };
  const charges = option.nights.map((night): Partial<Record<typeof categories[number], Charge>> => {
    const base = { room: { unitCents: night.baseCents + (night.rateDiscountCents ?? 0) } };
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
    if (rateDisplay === "guest" && groups.size > 1) {
      const cents = [...groups.values()].reduce((total, { unitCents, guests, nights }) => total + unitCents * (guests ?? 1) * nights, 0);
      const average = category === "room"
        ? `${money(Math.round(cents / charges.length))} ${averagePerNightLabels[guestEmailLanguageFor(locale)]}`
        : undefined;
      return [{ label: copy[category], cents, ...(average ? { calculation: average } : {}) }];
    }
    return [...groups.values()].map(({ unitCents, guests, nights }) => {
      const guestCount = category === "extraChild" || category === "boardChild" ? copy.children : copy.adults;
      const allNightsShown = nights === rateDisplay;
      const rate = guests === undefined || allNightsShown ? `${money(unitCents)} ${copy.perNight}` : money(unitCents);
      const calculation = allNightsShown && nights === 1 && guests === undefined ? undefined
        : [rate, guests === undefined ? null : guestCount(guests), allNightsShown ? null : copy.nights(nights)].filter(Boolean).join(" × ");
      return { label: copy[category], cents: unitCents * (guests ?? 1) * nights, ...(calculation ? { calculation } : {}) };
    });
  });
}

export function snapshotForOption(snapshot: OfferSnapshot, option?: Option): OfferSnapshot {
  if (!option) return snapshot;
  return { ...snapshot, guestSnapshot: { ...snapshot.guestSnapshot,
    checkIn: option.checkIn ?? snapshot.guestSnapshot.checkIn, checkOut: option.checkOut ?? snapshot.guestSnapshot.checkOut,
    occupancy: option.occupancy ?? snapshot.guestSnapshot.occupancy, mealPlan: option.mealPlan } };
}

export function hasAlternativeStay(snapshot: OfferSnapshot, option: Option): boolean {
  const requested = snapshot.guestSnapshot;
  const offered = snapshotForOption(snapshot, option).guestSnapshot;
  return offered.checkIn !== requested.checkIn || offered.checkOut !== requested.checkOut
    || offered.occupancy.adults !== requested.occupancy.adults
    || offered.occupancy.childAges.join(",") !== requested.occupancy.childAges.join(",");
}

function offerPricing(option: PricingOption, locale?: string, rateDisplay?: RateDisplay) {
  const copy = copyFor(locale);
  const money = (cents: number) => formatMoney(cents, locale, option.currency);
  const deposit = option.depositCents ?? 0;
  const discount = option.discountCents ?? 0;
  const rateDiscount = option.rateDiscountCents ?? 0;
  const roomDiscounts = option.roomDiscountLines ?? [];
  const tariffDiscounts = option.rateDiscountLines ?? [];
  const legacyRateDiscount = rateDiscount - [...roomDiscounts, ...tariffDiscounts].reduce((sum, { amountCents }) => sum + amountCents, 0);
  const percentFormat = new Intl.NumberFormat(guestEmailLanguageFor(locale), { style: "percent", maximumFractionDigits: 2 });
  const discountLabel = (label: string, percent: number) => `${label} (−${percentFormat.format(percent / 100)})`;
  const adjustments: OfferPriceRow[] = option.discountPercent || rateDiscount || roomDiscounts.length || tariffDiscounts.length ? [
    { label: copy.subtotal, amount: money(option.totalCents + discount) },
    ...(legacyRateDiscount > 0 ? [{ label: copy.discount, amount: `−${money(legacyRateDiscount)}` }] : []),
    ...tariffDiscounts.map(({ percent, amountCents }) => ({
      label: discountLabel(copy.discount, percent),
      amount: `−${money(amountCents)}`,
    })),
    ...roomDiscounts.map(({ reason, percent, note, amountCents }) => ({
      label: discountLabel(reason ? roomDiscountReasonLabel(reason, locale) : copy.discount, percent),
      amount: `−${money(amountCents)}`,
      ...(note ? { description: note } : {}),
    })),
    ...(option.discountPercent ? [{ label: discountLabel(copy.discount, option.discountPercent), amount: `−${money(discount - rateDiscount)}` }] : []),
  ] : [];
  return {
    accommodation: offerAccommodationLines(option, locale, rateDisplay)
      .map(({ label, cents, calculation }) => ({ label, amount: money(cents), calculation })),
    extras: (option.extras ?? []).map((extra) => ({
      label: extra.name,
      amount: money(extra.totalCents),
      calculation: typeof rateDisplay === "number" && extra.quantity === 1 && extra.unitPriceCents === extra.totalCents
        ? null : `${extra.quantity} × ${money(extra.unitPriceCents)}`,
      chargeMode: copy.extraChargeModes[extra.chargeMode],
      description: extra.description,
    })),
    adjustments,
    total: money(option.totalCents),
    payments: option.depositPercent === undefined ? [] : [
      { label: `${copy.deposit} (${option.depositPercent}%)`, amount: money(deposit) },
      { label: copy.dueAtCheckIn, amount: money(option.totalCents - deposit) },
    ],
  };
}

export function offerPriceBreakdown(option: PricingOption, locale?: string, rateDisplay?: RateDisplay) {
  const copy = copyFor(locale);
  const { accommodation, extras, adjustments, total, payments } = offerPricing(option, locale, rateDisplay);
  const charges: OfferPriceRow[] = [
    ...accommodation,
    ...extras.map(({ chargeMode, ...extra }) => ({ ...extra, label: `${copy.extras} · ${extra.label}`,
      calculation: extra.calculation ? `${extra.calculation} · ${chargeMode}` : chargeMode })),
    ...adjustments,
  ];
  return { charges, total: { label: copy.perStay, amount: total }, payments };
}

export function offerDetailsText(snapshot: OfferSnapshot, option: Option, board: string, locale?: string): string {
  const copy = copyFor(locale);
  const stay = snapshotForOption(snapshot, option);
  const ages = stay.guestSnapshot.occupancy.childAges;
  const guests = `${formatGuests(stay, locale)}${ages.length ? ` (${copy.ages(ages.join(", "))})` : ""}`;
  const { accommodation, extras, adjustments, payments, total } = offerPricing(option, locale, "guest");
  const descriptions = roomDescriptions(option);
  const stayNights = (Date.parse(stay.guestSnapshot.checkOut) - Date.parse(stay.guestSnapshot.checkIn)) / 86_400_000;
  return [
    snapshot.requestedStayOptions || hasAlternativeStay(snapshot, option) ? `${copy.stay}: ${formatStay(stay, locale)} · ${copy.nights(stayNights)} · ${guests} · ${board}\n` : `${board}\n`,
    option.note ? `${option.note}\n` : null,
    ...(descriptions.length ? [roomDetailsLabels[guestEmailLanguageFor(locale)], ...descriptions, ""] : []),
    copy.priceBreakdown,
    ...accommodation.map(({ label, amount, calculation }) => `${label}: ${amount}${calculation ? ` (${calculation})` : ""}`),
    ...extras.map(({ label, amount, calculation, chargeMode, description }) => `${copy.extras} · ${label}: ${calculation} = ${amount} (${chargeMode})${description ? ` · ${description}` : ""}`),
    ...adjustments.map(({ label, amount, description }) => `${label}: ${amount}${description ? ` · ${description}` : ""}`),
    `${copy.perStay}: ${total}`,
    ...payments.map(({ label, amount }) => `${label}: ${amount}`),
    option.cancellationPolicy ? `\n${copy.cancellationPolicy}\n${option.cancellationPolicy}` : null,
  ].filter((line): line is string => line !== null).join("\n");
}
