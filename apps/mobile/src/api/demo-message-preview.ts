import { DEMO_OFFER_PATH, demoOfferSnapshot, formatDate, formatMoney, guestEmailTemplateDefaults, languageFor, renderHotelEmailFooter, renderOfferChoicesText, type OfferSnapshot } from "@hotel/templates";
import { resolveGuestEmailTemplates, resolveMessageTemplates, type TemplateLanguage } from "@hotel/contracts";
import type { MessageChannel, MessagePreview, MessageSettingsInput } from "./types";
import { mockProfile } from "./mock";

export const demoMessageSettings: MessageSettingsInput = {
  templateLanguage: "it",
  emailSubjectTemplate: "La sua offerta da {{hotel_name}}",
  emailBodyTemplate: "Gentile {{guest_name}},\n\nLa sua offerta dal {{check_in}} al {{check_out}} è pronta.\nTotale: {{total}}\n\n{{offer_url}}",
  whatsappBodyTemplate: "Gentile {{guest_name}}, la sua offerta da {{hotel_name}} è pronta: {{offer_url}}",
  translations: {
    it: {
      emailSubjectTemplate: "La sua offerta da {{hotel_name}}",
      emailBodyTemplate: "Gentile {{guest_name}},\n\nLa sua offerta dal {{check_in}} al {{check_out}} è pronta.\nTotale: {{total}}\n\n{{offer_url}}",
      whatsappBodyTemplate: "Gentile {{guest_name}}, la sua offerta da {{hotel_name}} è pronta: {{offer_url}}",
    },
    en: {
      emailSubjectTemplate: "Your offer from {{hotel_name}}",
      emailBodyTemplate: "Dear {{guest_name}},\n\nYour offer from {{check_in}} to {{check_out}} is ready.\nTotal: {{total}}\n\n{{offer_url}}",
      whatsappBodyTemplate: "Dear {{guest_name}}, your offer from {{hotel_name}} is ready: {{offer_url}}",
    },
  },
};

export function renderDemoMessagePreview(channel: MessageChannel, settings: MessageSettingsInput, origin: string, language: TemplateLanguage = settings.templateLanguage ?? "it", snapshot: OfferSnapshot = demoOfferSnapshot): MessagePreview {
  const whatsapp = resolveMessageTemplates(settings, language);
  const renderLanguage = channel === "email" ? language : languageFor(whatsapp.language);
  const email = resolveGuestEmailTemplates(settings, language) ?? guestEmailTemplateDefaults(language);
  const offerLanguage = languageFor(language);
  const guest = { ...snapshot.guestSnapshot, language };
  const offer = { url: new URL(`${DEMO_OFFER_PATH}${offerLanguage === "it" ? "" : `?lang=${offerLanguage}`}`, origin).href, hotelName: snapshot.hotelSnapshot.name,
    checkIn: guest.checkIn, checkOut: guest.checkOut, roomNames: snapshot.options.map(({ roomName }) => roomName) };
  const date = (value: string) => channel === "email" ? formatDate(value, renderLanguage) : value;
  const values: Record<string, string> = { guest_name: guest.name, hotel_name: offer.hotelName, check_in: date(offer.checkIn), check_out: date(offer.checkOut),
    guest_count: String(guest.occupancy.adults + guest.occupancy.childAges.length), meal_plan: guest.mealPlan,
    total: snapshot.options.length ? formatMoney(Math.min(...snapshot.options.map(({ totalCents }) => totalCents)), renderLanguage) : "", offer_url: offer.url };
  const render = (value: string) => value.replace(/{{\s*([a-z_][a-z0-9_]*)\s*}}/g, (_, key: string) => values[key] ?? "");
  const body = render(channel === "email" ? email.emailBodyTemplate : whatsapp.templates.whatsappBodyTemplate);
  const footer = channel === "email" ? renderHotelEmailFooter({ ...mockProfile, name: offer.hotelName }, language).text : "";
  const text = [body, renderOfferChoicesText(snapshot, renderLanguage), footer].filter(Boolean).join("\n\n");
  return channel === "email" ? { channel, subject: render(email.emailSubjectTemplate), text, html: "", offer }
    : { channel, text, offer };
}
