import { guestEmailLanguageFor, type TemplateLanguage } from "@hotel/contracts";
import { copyFor, formatDate } from "./content.js";
import { emailParagraphHtml, guestMessageSubject, renderGuestEmailLayout, renderGuestEmailText } from "./guest-email-layout.js";
import { guestIntroduction, type GuestPaymentDetails } from "./guest-payment-details.js";
import type { HotelEmailProfile } from "./hotel-email-footer.js";
import { formatProposalWhatsAppText } from "./messages.js";
import { renderPaymentLinkMessage } from "./payment-link-email.js";
import { requirePublicOfferUrl } from "./security.js";

const copy: Record<TemplateLanguage, readonly [offerReminder: string, paymentExpired: string]> = {
  en: ["Reminder to review your offer", "This payment link has expired. Please contact the hotel for a new link."],
  it: ["Promemoria per la tua proposta", "Questo link di pagamento è scaduto. Contatta l’hotel per riceverne uno nuovo."],
  fr: ["Rappel concernant votre offre", "Ce lien de paiement a expiré. Contactez l’hôtel pour obtenir un nouveau lien."],
  de: ["Erinnerung an Ihr Angebot", "Dieser Zahlungslink ist abgelaufen. Bitte fordern Sie beim Hotel einen neuen Link an."],
  es: ["Recordatorio de tu oferta", "Este enlace de pago ha caducado. Ponte en contacto con el hotel para recibir uno nuevo."],
  pt: ["Lembrete sobre a sua proposta", "Este link de pagamento expirou. Contacte o hotel para obter um novo link."],
  nl: ["Herinnering aan uw aanbod", "Deze betaallink is verlopen. Neem contact op met het hotel voor een nieuwe link."],
  pl: ["Przypomnienie o ofercie", "Link do płatności wygasł. Skontaktuj się z hotelem, aby otrzymać nowy link."],
  uk: ["Нагадування про вашу пропозицію", "Термін дії посилання на оплату минув. Зверніться до готелю по нове посилання."],
  ru: ["Напоминание о вашем предложении", "Срок действия ссылки для оплаты истёк. Обратитесь в отель за новой ссылкой."],
  ro: ["Reamintire privind oferta", "Acest link de plată a expirat. Contactați hotelul pentru un link nou."],
  cs: ["Připomenutí nabídky", "Platnost odkazu k platbě vypršela. Požádejte hotel o nový odkaz."],
  el: ["Υπενθύμιση για την προσφορά σας", "Ο σύνδεσμος πληρωμής έληξε. Επικοινωνήστε με το ξενοδοχείο για νέο σύνδεσμο."],
  hu: ["Emlékeztető az ajánlatról", "A fizetési link lejárt. Kérjen új linket a szállodától."],
  sv: ["Påminnelse om ditt erbjudande", "Betalningslänken har gått ut. Kontakta hotellet för en ny länk."],
  da: ["Påmindelse om dit tilbud", "Betalingslinket er udløbet. Kontakt hotellet for et nyt link."],
  no: ["Påminnelse om tilbudet ditt", "Betalingslenken er utløpt. Kontakt hotellet for en ny lenke."],
  fi: ["Muistutus tarjouksestasi", "Maksulinkki on vanhentunut. Pyydä hotellilta uusi linkki."],
  bg: ["Напомняне за офертата ви", "Линкът за плащане е изтекъл. Поискайте нов линк от хотела."],
  hr: ["Podsjetnik na vašu ponudu", "Poveznica za plaćanje je istekla. Zatražite novu poveznicu od hotela."],
  sr: ["Подсетник на вашу понуду", "Линк за плаћање је истекао. Затражите нови линк од хотела."],
  sk: ["Pripomenutie ponuky", "Platnosť odkazu na platbu vypršala. Požiadajte hotel o nový odkaz."],
  sl: ["Opomnik o vaši ponudbi", "Povezava za plačilo je potekla. Prosite hotel za novo povezavo."],
  et: ["Meeldetuletus teie pakkumise kohta", "Makselink on aegunud. Uue lingi saamiseks võtke hotelliga ühendust."],
  lv: ["Atgādinājums par piedāvājumu", "Maksājuma saites derīguma termiņš ir beidzies. Sazinieties ar viesnīcu, lai saņemtu jaunu saiti."],
  lt: ["Priminimas apie pasiūlymą", "Mokėjimo nuoroda nebegalioja. Susisiekite su viešbučiu dėl naujos nuorodos."],
  be: ["Напамін пра вашу прапанову", "Тэрмін дзеяння спасылкі для аплаты скончыўся. Звярніцеся ў гатэль па новую спасылку."],
  tr: ["Teklif hatırlatması", "Ödeme bağlantısının süresi doldu. Yeni bir bağlantı için otelle iletişime geçin."],
};

export function expiredPaymentNotice(language: TemplateLanguage) {
  return copy[language][1];
}

type ReminderContext = {
  hotel: HotelEmailProfile & { logoUrl: string | null };
  locale: string;
  payment: boolean;
};

type ReminderDetails = GuestPaymentDetails & {
  guestName: string;
  checkIn: string;
  checkOut: string;
  url: string;
};

export function renderGuestReminder(input: ReminderContext & ReminderDetails) {
  return renderReminder(input, input);
}

export function renderGuestReminderTemplate(context: ReminderContext) {
  return renderReminder(context);
}

function renderReminder({ hotel, locale, payment }: ReminderContext, reminder?: ReminderDetails) {
  if (payment) return renderPaymentLinkMessage({ hotel, locale, ...reminder, reminder: true });
  const language = guestEmailLanguageFor(locale);
  const languageCopy = copyFor(language);
  const [title] = copy[language];
  const subject = guestMessageSubject(title, hotel.name);
  const introduction = guestIntroduction(language, reminder?.guestName ?? "", languageCopy.whatsappIntro);
  const details = reminder
    ? `${languageCopy.stay}: ${formatDate(reminder.checkIn, language)} – ${formatDate(reminder.checkOut, language)}`
    : "";
  const action = {
    label: languageCopy.emailCta,
    url: reminder ? requirePublicOfferUrl(reminder.url) : undefined,
  };
  return {
    subject,
    text: renderGuestEmailText({ language, hotel, introduction, actions: [action], details }),
    whatsappTitle: subject,
    whatsapp: formatProposalWhatsAppText(guestIntroduction(language, reminder?.guestName ?? "{{guest_name}}", title),
      action.url ?? "{{offer_url}}", hotel.name),
    html: renderGuestEmailLayout({
      language, title: subject, heading: title, hotel, introductionHtml: emailParagraphHtml(introduction), actions: [action],
      detailsHtml: details && `<p style="font-size:16px;line-height:24px">${emailParagraphHtml(details)}</p>`,
    }),
  };
}
