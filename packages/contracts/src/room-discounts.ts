import { z } from "zod";
import { guestEmailLanguageFor, type TemplateLanguage } from "./languages.js";

export const roomDiscountReasonSchema = z.enum(["no_sea_view", "bunk_bed"]);
export const MAX_ROOM_DISCOUNTS = 20;
export const MAX_ROOM_DISCOUNT_NOTE_LENGTH = 2_000;

export const discountPercentSchema = z.number().positive().max(100).multipleOf(0.01);

const roomDiscountSchema = z.object({
  reason: roomDiscountReasonSchema.optional(),
  percent: discountPercentSchema,
  note: z.string().trim().max(MAX_ROOM_DISCOUNT_NOTE_LENGTH).optional(),
}).strict();

export const roomDiscountsSchema = z.array(roomDiscountSchema).max(MAX_ROOM_DISCOUNTS);

export type RoomDiscount = z.infer<typeof roomDiscountsSchema>[number];
export const roomDiscountLinesSchema = z.array(roomDiscountSchema.extend({ amountCents: z.number().int().nonnegative() })).max(MAX_ROOM_DISCOUNTS);
export type RoomDiscountLine = z.infer<typeof roomDiscountLinesSchema>[number];

const reasonLabels: Record<NonNullable<RoomDiscount["reason"]>, Record<TemplateLanguage, string>> = {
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
  bunk_bed: {
    en: "Special price for bunk bed",
    it: "Prezzo speciale per il letto a castello",
    fr: "Tarif spécial pour le lit superposé",
    de: "Sonderpreis für das Etagenbett",
    es: "Precio especial para la litera",
    pt: "Preço especial para o beliche",
    nl: "Speciale prijs voor het stapelbed",
    pl: "Cena specjalna za łóżko piętrowe",
    uk: "Спеціальна ціна за двоярусне ліжко",
    ru: "Специальная цена за двухъярусную кровать",
    ro: "Preț special pentru patul supraetajat",
    cs: "Speciální cena za patrovou postel",
    el: "Ειδική τιμή για την κουκέτα",
    hu: "Különleges ár az emeletes ágyért",
    sv: "Specialpris för våningssäng",
    da: "Specialpris for køjeseng",
    no: "Spesialpris for køyeseng",
    fi: "Erikoishinta kerrossängystä",
    bg: "Специална цена за двуетажно легло",
    hr: "Posebna cijena za krevet na kat",
    sr: "Посебна цена за кревет на спрат",
    sk: "Špeciálna cena za poschodovú posteľ",
    sl: "Posebna cena za pograd",
    et: "Narivoodi erihind",
    lv: "Īpaša cena par divstāvu gultu",
    lt: "Speciali kaina už dviaukštę lovą",
    be: "Спецыяльная цана за двух'ярусны ложак",
    tr: "Ranza için özel fiyat",
  },
};

export function roomDiscountReasonLabel(reason: NonNullable<RoomDiscount["reason"]>, locale?: string | null): string {
  return reasonLabels[reason][guestEmailLanguageFor(locale)];
}
