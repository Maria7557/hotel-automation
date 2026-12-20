import { guestEmailLanguageFor, type TemplateLanguage } from "@hotel/contracts";
import { alternativeStayCopy } from "./alternative-stay-copy.js";
import { guestBoardLabel } from "./board.js";
import { copyFor, formatStay } from "./content.js";
import { emailParagraphHtml, guestMessageSubject, renderGuestEmailLayout, renderGuestEmailText } from "./guest-email-layout.js";
import type { HotelEmailProfile } from "./hotel-email-footer.js";
import { snapshotForOption } from "./offer-details.js";
import { requirePublicOfferUrl } from "./security.js";
import type { MessageRenderContext, OfferSnapshot } from "./types.js";

const italianDateRulesWhatsApp = "Le date che ci ha indicato non rientrano nelle condizioni di soggiorno previste per quel periodo. Ci farebbe piacere accoglierla e abbiamo preparato una proposta alternativa per lei.";
const italianDateRulesWhatsAppAction = "*Scopra la proposta*";

export function renderAlternativeStayMessage(snapshot: OfferSnapshot, context: MessageRenderContext) {
  const language = guestEmailLanguageFor(context.locale ?? snapshot.guestSnapshot.language);
  const hotel = context.hotel ?? { name: snapshot.hotelSnapshot.name, website: snapshot.hotelSnapshot.websiteUrl ?? null };
  const url = requirePublicOfferUrl(context.publicOfferUrl);
  const copy = copyFor(language);
  const greeting = copy.greeting(snapshot.guestSnapshot.name);
  const requested = `${copy.stay}: ${formatStay(snapshot, language)}`;
  const options = snapshot.options.map((option) =>
    `• ${formatStay(snapshotForOption(snapshot, option), language)} · ${guestBoardLabel(option.mealPlan, language)}`);
  const details = options.length ? `${requested}\n\n${options.join("\n")}` : requested;
  return alternativeStayMessage(hotel, language, greeting, details, snapshot.options.length > 0, url, snapshot.alternativeForDateRules);
}

export function renderAlternativeStayTemplate(hotel: HotelEmailProfile, language: TemplateLanguage) {
  return alternativeStayMessage(hotel, language, "", "", true);
}

function alternativeStayMessage(hotel: HotelEmailProfile, language: TemplateLanguage, greeting: string,
  details: string, hasOptions: boolean, url?: string, forDateRules?: boolean) {
  const { title, introduction: message } = alternativeStayCopy(language, forDateRules);
  const heading = hasOptions ? title : copyFor(language).stay;
  const subject = guestMessageSubject(hasOptions ? title : message, hotel.name);
  const introduction = [greeting, message].filter(Boolean).join("\n");
  const actions = hasOptions ? [{ label: copyFor(language).emailCta, url }] : [];
  const whatsapp = (language === "it" && forDateRules && hasOptions && url
    ? [greeting, italianDateRulesWhatsApp, `${italianDateRulesWhatsAppAction}\n${url}`, hotel.name]
    : [introduction, hasOptions ? url : undefined, hotel.name]).filter(Boolean).join("\n\n");
  return {
    subject,
    text: renderGuestEmailText({ language, hotel, introduction, actions, details }),
    html: renderGuestEmailLayout({ language, title: subject, heading, hotel, introductionHtml: emailParagraphHtml(introduction),
      actions, detailsHtml: details ? `<p>${emailParagraphHtml(details)}</p>` : "" }),
    whatsapp,
  };
}
