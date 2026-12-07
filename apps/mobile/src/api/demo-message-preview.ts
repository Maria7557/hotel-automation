import { DEMO_OFFER_PATH, demoOfferSnapshot, formatDate, formatMoney, guestEmailTemplateDefaults, guestOfferBoardLabel, languageFor, renderEmailHtml, renderEmailText, renderMessageTemplate, renderOfferChoicesText, renderProposalSubjectTemplate, type OfferSnapshot } from "@hotel/templates";
import { resolveGuestEmailTemplates, resolveMessageTemplates, type TemplateLanguage } from "@hotel/contracts";
import type { MessageChannel, MessagePreview, MessageSettingsInput } from "./types";
import { mockProfile } from "./mock";

export const demoMessageSettings: MessageSettingsInput = {
  templateLanguage: "it",
  emailSubjectTemplate: guestEmailTemplateDefaults("it").emailSubjectTemplate,
  emailBodyTemplate: "Gentile {{guest_name}},\n\nLa sua offerta dal {{check_in}} al {{check_out}} è pronta.\nTotale: {{total}}\n\n{{offer_url}}",
  whatsappBodyTemplate: "Gentile {{guest_name}}, la sua offerta da {{hotel_name}} è pronta: {{offer_url}}",
  translations: {
    it: {
      emailSubjectTemplate: guestEmailTemplateDefaults("it").emailSubjectTemplate,
      emailBodyTemplate: "Gentile {{guest_name}},\n\nLa sua offerta dal {{check_in}} al {{check_out}} è pronta.\nTotale: {{total}}\n\n{{offer_url}}",
      whatsappBodyTemplate: "Gentile {{guest_name}}, la sua offerta da {{hotel_name}} è pronta: {{offer_url}}",
    },
    en: {
      emailSubjectTemplate: guestEmailTemplateDefaults("en").emailSubjectTemplate,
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
  const rooms = snapshot.options.map(({ roomId, roomName }) => ({ roomId, roomName }));
  const offer = { url: new URL(`${DEMO_OFFER_PATH}${offerLanguage === "it" ? "" : `?lang=${offerLanguage}`}`, origin).href, hotelName: snapshot.hotelSnapshot.name,
    checkIn: guest.checkIn, checkOut: guest.checkOut, roomNames: rooms.map(({ roomName }) => roomName), rooms };
  const date = (value: string) => channel === "email" ? formatDate(value, renderLanguage) : value;
  const values: Record<string, string> = { guest_name: guest.name, hotel_name: offer.hotelName, check_in: date(offer.checkIn), check_out: date(offer.checkOut),
    guest_count: String(guest.occupancy.adults + guest.occupancy.childAges.length),
    meal_plan: channel === "email" ? guestOfferBoardLabel(snapshot, renderLanguage) : guest.mealPlan,
    total: snapshot.options.length ? formatMoney(Math.min(...snapshot.options.map(({ totalCents }) => totalCents)), renderLanguage) : "", offer_url: offer.url };
  const body = renderMessageTemplate(channel === "email" ? email.emailBodyTemplate : whatsapp.templates.whatsappBodyTemplate, values);
  if (channel === "email") {
    const subject = renderProposalSubjectTemplate(email.emailSubjectTemplate, values, language);
    const context = { publicOfferUrl: offer.url, locale: language, hotel: { ...mockProfile, name: offer.hotelName } };
    return {
      channel, subject, offer,
      text: renderEmailText(snapshot, context, { body }),
      html: renderEmailHtml(snapshot, context, { subject, body }),
    };
  }
  const text = [body, renderOfferChoicesText(snapshot, renderLanguage)].filter(Boolean).join("\n\n");
  return { channel, text, offer };
}
