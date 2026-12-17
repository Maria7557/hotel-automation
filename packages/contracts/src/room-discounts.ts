import { z } from "zod";
import { guestEmailLanguageFor, type TemplateLanguage } from "./languages.js";

export const roomDiscountReasonSchema = z.enum(["no_sea_view"]);
export const MAX_ROOM_DISCOUNTS = 20;

const roomDiscountSchema = z.object({
  reason: roomDiscountReasonSchema,
  percent: z.number().positive().max(100).multipleOf(0.01),
}).strict();

export const roomDiscountsSchema = z.array(roomDiscountSchema).max(MAX_ROOM_DISCOUNTS).refine(
  (discounts) => discounts.reduce((sum, { percent }) => sum + Math.round(percent * 100), 0) <= 10_000,
  "Discounts cannot add up to more than 100%.",
);

export type RoomDiscount = z.infer<typeof roomDiscountsSchema>[number];
export const roomDiscountLinesSchema = z.array(roomDiscountSchema.extend({ amountCents: z.number().int().nonnegative() })).max(MAX_ROOM_DISCOUNTS);
export type RoomDiscountLine = z.infer<typeof roomDiscountLinesSchema>[number];

const reasonLabels: Record<RoomDiscount["reason"], Record<TemplateLanguage, string>> = {
  no_sea_view: {
    en: "No sea view special price",
    it: "Prezzo speciale senza vista mare",
    fr: "Tarif spécial sans vue sur la mer",
    de: "Sonderpreis ohne Meerblick",
    es: "Precio especial sin vistas al mar",
    pt: "Preço especial sem vista para o mar",
    nl: "Speciale prijs zonder zeezicht",
    pl: "Cena specjalna bez widoku na morze",
    uk: "Спеціальна ціна без виду на море",
    ru: "Специальная цена без вида на море",
    ro: "Preț special fără vedere la mare",
    cs: "Speciální cena bez výhledu na moře",
    el: "Ειδική τιμή χωρίς θέα στη θάλασσα",
    hu: "Különleges ár tengerre néző kilátás nélkül",
    sv: "Specialpris utan havsutsikt",
    da: "Specialpris uden havudsigt",
    no: "Spesialpris uten havutsikt",
    fi: "Erikoishinta ilman merinäköalaa",
    bg: "Специална цена без изглед към морето",
    hr: "Posebna cijena bez pogleda na more",
    sr: "Посебна цена без погледа на море",
    sk: "Špeciálna cena bez výhľadu na more",
    sl: "Posebna cena brez pogleda na morje",
    et: "Erihind ilma merevaateta",
    lv: "Īpaša cena bez skata uz jūru",
    lt: "Speciali kaina be vaizdo į jūrą",
    be: "Спецыяльная цана без віду на мора",
    tr: "Deniz manzarasız özel fiyat",
  },
};

export function roomDiscountReasonLabel(reason: RoomDiscount["reason"], locale?: string | null): string {
  return reasonLabels[reason][guestEmailLanguageFor(locale)];
}
