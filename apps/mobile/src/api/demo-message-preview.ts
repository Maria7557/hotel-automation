import { DEMO_OFFER_PATH, demoOfferSnapshot, formatDate, formatMoney, guestEmailTemplateDefaults, guestOfferBoardLabel, languageFor, renderAlternativeStayMessage, renderEmailHtml, renderEmailText, renderMessageTemplate, renderProposalSubjectTemplate, renderWhatsAppText, type OfferSnapshot } from "@hotel/templates";
import { resolveGuestEmailTemplates, type TemplateLanguage } from "@hotel/contracts";
import type { MessageChannel, MessagePreview, MessageSettingsInput } from "./types";
import { mockProfile } from "./mock";

export const demoMessageSettings: MessageSettingsInput = {
  templateLanguage: "it",
  ...guestEmailTemplateDefaults("it"),
  whatsappBodyTemplate: "Gentile {{guest_name}}, la sua offerta da {{hotel_name}} è pronta: {{offer_url}}",
  translations: {
    it: {
      ...guestEmailTemplateDefaults("it"),
      whatsappBodyTemplate: "Gentile {{guest_name}}, la sua offerta da {{hotel_name}} è pronta: {{offer_url}}",
    },
    en: {
      ...guestEmailTemplateDefaults("en"),
      whatsappBodyTemplate: "Dear {{guest_name}}, your offer from {{hotel_name}} is ready: {{offer_url}}",
    },
  },
};

export function renderDemoMessagePreview(channel: MessageChannel, settings: MessageSettingsInput, origin: string, language: TemplateLanguage = settings.templateLanguage ?? "it", snapshot: OfferSnapshot = demoOfferSnapshot): MessagePreview {
  const offerLanguage = languageFor(language);
  const guest = { ...snapshot.guestSnapshot, language };
  const rooms = snapshot.options.map(({ roomId, roomName }) => ({ roomId, roomName }));
  const offer = { url: new URL(`${DEMO_OFFER_PATH}${offerLanguage === "it" ? "" : `?lang=${offerLanguage}`}`, origin).href, hotelName: snapshot.hotelSnapshot.name,
    checkIn: guest.checkIn, checkOut: guest.checkOut, roomNames: rooms.map(({ roomName }) => roomName), rooms };
  const context = { publicOfferUrl: offer.url, locale: language, hotel: { ...mockProfile, name: offer.hotelName } };
  if (channel === "whatsapp") {
    const text = snapshot.kind === "alternative_stays"
      ? renderAlternativeStayMessage(snapshot, context).whatsapp
      : renderWhatsAppText(snapshot, context);
    return { channel, text, offer };
  }
  const email = resolveGuestEmailTemplates(settings, language) ?? guestEmailTemplateDefaults(language);
  const values: Record<string, string> = { guest_name: guest.name, hotel_name: offer.hotelName,
    check_in: formatDate(offer.checkIn, language), check_out: formatDate(offer.checkOut, language),
    guest_count: String(guest.occupancy.adults + guest.occupancy.childAges.length),
    meal_plan: guestOfferBoardLabel(snapshot, language),
    total: snapshot.options.length ? formatMoney(Math.min(...snapshot.options.map(({ totalCents }) => totalCents)), language) : "",
    offer_url: offer.url };
  const body = renderMessageTemplate(email.emailBodyTemplate, values);
  const subject = renderProposalSubjectTemplate(email.emailSubjectTemplate, values, language);
  return {
    channel, subject, offer,
    text: renderEmailText(snapshot, context, { body }),
    html: renderEmailHtml(snapshot, context, { subject, body }),
  };
}
