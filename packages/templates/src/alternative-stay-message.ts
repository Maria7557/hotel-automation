import { guestEmailLanguageFor, type TemplateLanguage } from "@hotel/contracts";
import { alternativeStayCopy } from "./alternative-stay-copy.js";
import { copyFor } from "./content.js";
import { emailParagraphHtml, guestMessageSubject, renderGuestEmailLayout, renderGuestEmailText } from "./guest-email-layout.js";
import type { HotelEmailProfile } from "./hotel-email-footer.js";
import { formatProposalWhatsAppText } from "./messages.js";
import { requirePublicOfferUrl } from "./security.js";
import type { MessageRenderContext, OfferSnapshot } from "./types.js";

const italianDateRulesIntroduction = "Le date che ci ha indicato non rientrano nelle condizioni di soggiorno previste per quel periodo. Ci farebbe piacere accoglierla e abbiamo preparato una proposta alternativa per lei.";
const italianDateRulesAction = "Scopra la proposta";
const previewGuestName = "{{guest_name}}";
const previewOfferUrl = "{{offer_url}}";

export function renderAlternativeStayMessage(snapshot: OfferSnapshot, context: MessageRenderContext) {
  const language = guestEmailLanguageFor(context.locale ?? snapshot.guestSnapshot.language);
  const hotel = context.hotel ?? { name: snapshot.hotelSnapshot.name, website: snapshot.hotelSnapshot.websiteUrl ?? null };
  const url = requirePublicOfferUrl(context.publicOfferUrl);
  const greeting = copyFor(language).greeting(snapshot.guestSnapshot.name);
  const forDateRules = snapshot.alternativeReason
    ? snapshot.alternativeReason.kind !== "availability"
    : snapshot.alternativeForDateRules;
  return alternativeStayMessage(hotel, language, greeting, snapshot.options.length > 0, url, forDateRules);
}

export function renderAlternativeStayTemplate(hotel: HotelEmailProfile, language: TemplateLanguage) {
  return alternativeStayMessage(hotel, language, copyFor(language).greeting(previewGuestName), true, undefined, true);
}

function alternativeStayMessage(hotel: HotelEmailProfile, language: TemplateLanguage, greeting: string,
  hasOptions: boolean, url?: string, forDateRules?: boolean) {
  const { title, introduction: message } = alternativeStayCopy(language, forDateRules);
  const copy = copyFor(language);
  const heading = hasOptions ? title : copy.stay;
  const subject = guestMessageSubject(hasOptions ? title : message, hotel.name);
  const italianDateRules = language === "it" && forDateRules && hasOptions;
  const introduction = [greeting, italianDateRules ? italianDateRulesIntroduction : message]
    .join(italianDateRules ? "\n\n" : "\n");
  const actionLabel = italianDateRules ? italianDateRulesAction : copy.emailCta;
  const actions = hasOptions ? [{ label: actionLabel, url }] : [];
  const whatsappUrl = url ?? previewOfferUrl;
  const whatsappAction = italianDateRules ? `*${actionLabel}*\n${whatsappUrl}` : whatsappUrl;
  return {
    subject,
    text: renderGuestEmailText({ language, hotel, introduction, actions, details: "" }),
    html: renderGuestEmailLayout({ language, title: subject, heading, hotel, introductionHtml: emailParagraphHtml(introduction),
      actions, detailsHtml: "" }),
    whatsapp: formatProposalWhatsAppText(introduction, hasOptions ? whatsappAction : undefined, hotel.name),
  };
}
