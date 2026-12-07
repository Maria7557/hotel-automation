import { guestEmailLanguageFor, type TemplateLanguage } from "@hotel/contracts";
import { copyFor, formatDate } from "./content.js";
import { renderGuestEmailLayout, renderGuestEmailText } from "./guest-email-layout.js";
import type { HotelEmailProfile } from "./hotel-email-footer.js";
import { paymentLinkSubjects } from "./payment-link-email.js";
import { escapeHtml, requirePublicOfferUrl, safeHeaderText } from "./security.js";

const copy: Record<TemplateLanguage, readonly [offerReminder: string, paymentReminder: string, paymentExpired: string]> = {
  en: ["Reminder to review your offer", "Payment reminder", "This payment link has expired. Please contact the hotel for a new link."],
  it: ["Promemoria per la tua proposta", "Promemoria di pagamento", "Questo link di pagamento è scaduto. Contatta l’hotel per riceverne uno nuovo."],
  fr: ["Rappel concernant votre offre", "Rappel de paiement", "Ce lien de paiement a expiré. Contactez l’hôtel pour obtenir un nouveau lien."],
  de: ["Erinnerung an Ihr Angebot", "Zahlungserinnerung", "Dieser Zahlungslink ist abgelaufen. Bitte fordern Sie beim Hotel einen neuen Link an."],
  es: ["Recordatorio de tu oferta", "Recordatorio de pago", "Este enlace de pago ha caducado. Ponte en contacto con el hotel para recibir uno nuevo."],
  pt: ["Lembrete sobre a sua proposta", "Lembrete de pagamento", "Este link de pagamento expirou. Contacte o hotel para obter um novo link."],
  nl: ["Herinnering aan uw aanbod", "Betalingsherinnering", "Deze betaallink is verlopen. Neem contact op met het hotel voor een nieuwe link."],
  pl: ["Przypomnienie o ofercie", "Przypomnienie o płatności", "Link do płatności wygasł. Skontaktuj się z hotelem, aby otrzymać nowy link."],
  uk: ["Нагадування про вашу пропозицію", "Нагадування про оплату", "Термін дії посилання на оплату минув. Зверніться до готелю по нове посилання."],
  ru: ["Напоминание о вашем предложении", "Напоминание об оплате", "Срок действия ссылки для оплаты истёк. Обратитесь в отель за новой ссылкой."],
  ro: ["Reamintire privind oferta", "Reamintire de plată", "Acest link de plată a expirat. Contactați hotelul pentru un link nou."],
  cs: ["Připomenutí nabídky", "Připomenutí platby", "Platnost odkazu k platbě vypršela. Požádejte hotel o nový odkaz."],
  el: ["Υπενθύμιση για την προσφορά σας", "Υπενθύμιση πληρωμής", "Ο σύνδεσμος πληρωμής έληξε. Επικοινωνήστε με το ξενοδοχείο για νέο σύνδεσμο."],
  hu: ["Emlékeztető az ajánlatról", "Fizetési emlékeztető", "A fizetési link lejárt. Kérjen új linket a szállodától."],
  sv: ["Påminnelse om ditt erbjudande", "Betalningspåminnelse", "Betalningslänken har gått ut. Kontakta hotellet för en ny länk."],
  da: ["Påmindelse om dit tilbud", "Betalingspåmindelse", "Betalingslinket er udløbet. Kontakt hotellet for et nyt link."],
  no: ["Påminnelse om tilbudet ditt", "Betalingspåminnelse", "Betalingslenken er utløpt. Kontakt hotellet for en ny lenke."],
  fi: ["Muistutus tarjouksestasi", "Maksumuistutus", "Maksulinkki on vanhentunut. Pyydä hotellilta uusi linkki."],
  bg: ["Напомняне за офертата ви", "Напомняне за плащане", "Линкът за плащане е изтекъл. Поискайте нов линк от хотела."],
  hr: ["Podsjetnik na vašu ponudu", "Podsjetnik za plaćanje", "Poveznica za plaćanje je istekla. Zatražite novu poveznicu od hotela."],
  sr: ["Подсетник на вашу понуду", "Подсетник за плаћање", "Линк за плаћање је истекао. Затражите нови линк од хотела."],
  sk: ["Pripomenutie ponuky", "Pripomenutie platby", "Platnosť odkazu na platbu vypršala. Požiadajte hotel o nový odkaz."],
  sl: ["Opomnik o vaši ponudbi", "Opomnik za plačilo", "Povezava za plačilo je potekla. Prosite hotel za novo povezavo."],
  et: ["Meeldetuletus teie pakkumise kohta", "Maksmise meeldetuletus", "Makselink on aegunud. Uue lingi saamiseks võtke hotelliga ühendust."],
  lv: ["Atgādinājums par piedāvājumu", "Atgādinājums par maksājumu", "Maksājuma saites derīguma termiņš ir beidzies. Sazinieties ar viesnīcu, lai saņemtu jaunu saiti."],
  lt: ["Priminimas apie pasiūlymą", "Mokėjimo priminimas", "Mokėjimo nuoroda nebegalioja. Susisiekite su viešbučiu dėl naujos nuorodos."],
  be: ["Напамін пра вашу прапанову", "Напамін пра аплату", "Тэрмін дзеяння спасылкі для аплаты скончыўся. Звярніцеся ў гатэль па новую спасылку."],
  tr: ["Teklif hatırlatması", "Ödeme hatırlatması", "Ödeme bağlantısının süresi doldu. Yeni bir bağlantı için otelle iletişime geçin."],
};

export function expiredPaymentNotice(language: TemplateLanguage) {
  return copy[language][2];
}

type ReminderContext = {
  hotel: HotelEmailProfile & { logoUrl: string | null };
  locale: string;
  payment: boolean;
};

type ReminderDetails = {
  guestName: string;
  reservationNumber: string;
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
  const language = guestEmailLanguageFor(locale);
  const languageCopy = copyFor(language);
  const title = copy[language][payment ? 1 : 0];
  const introduction = languageCopy.greeting(reminder?.guestName ?? "");
  const details = reminder
    ? `#${reminder.reservationNumber} · ${formatDate(reminder.checkIn, language)} – ${formatDate(reminder.checkOut, language)}`
    : `${languageCopy.stay}:`;
  const action = {
    label: payment ? paymentLinkSubjects[language] : languageCopy.emailCta,
    url: reminder ? requirePublicOfferUrl(reminder.url) : undefined,
  };
  const actionText = action.url ? `${action.label}: ${action.url}` : action.label;
  return {
    subject: safeHeaderText(`${title} — ${hotel.name}`),
    text: renderGuestEmailText({ language, hotel, introduction, actions: [action], details }),
    whatsapp: `${title}\n${introduction}\n\n${actionText}\n\n${details}\n${hotel.name}`,
    html: renderGuestEmailLayout({
      language, title, hotel, introductionHtml: escapeHtml(introduction), actions: [action],
      detailsHtml: `<p style="font-size:16px;line-height:24px">${escapeHtml(details)}</p>`,
    }),
  };
}
