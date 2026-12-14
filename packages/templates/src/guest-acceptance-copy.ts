import type { TemplateLanguage } from "@hotel/contracts";
import { confirmationCopyFor } from "./inquiry-confirmation-copy.js";

type AdditionalLanguage = Exclude<TemplateLanguage, "en" | "it">;
export const bookingCancelled: Record<TemplateLanguage, string> = {
  en: "This booking has been cancelled.", it: "Questa prenotazione è stata annullata.",
  fr: "Cette réservation a été annulée.", de: "Diese Buchung wurde storniert.",
  es: "Esta reserva se ha cancelado.", pt: "Esta reserva foi cancelada.",
  nl: "Deze boeking is geannuleerd.", pl: "Ta rezerwacja została anulowana.",
  uk: "Це бронювання скасовано.", ru: "Это бронирование отменено.",
  ro: "Această rezervare a fost anulată.", cs: "Tato rezervace byla zrušena.",
  el: "Αυτή η κράτηση ακυρώθηκε.", hu: "Ezt a foglalást törölték.",
  sv: "Den här bokningen har avbokats.", da: "Denne reservation er blevet annulleret.",
  no: "Denne bestillingen er kansellert.", fi: "Tämä varaus on peruttu.",
  bg: "Тази резервация е анулирана.", hr: "Ova je rezervacija otkazana.",
  sr: "Ова резервација је отказана.", sk: "Táto rezervácia bola zrušená.",
  sl: "Ta rezervacija je bila preklicana.", et: "See broneering on tühistatud.",
  lv: "Šī rezervācija ir atcelta.", lt: "Ši rezervacija atšaukta.",
  be: "Гэта браніраванне скасавана.", tr: "Bu rezervasyon iptal edildi.",
};

type AcceptanceCopy = readonly [
  message: string, pendingTitle: string, pending: string, confirmed: string,
];

const translations: Record<AdditionalLanguage, AcceptanceCopy> = {
  fr: [
    "Merci d’avoir accepté notre proposition de séjour.", "Réservation en attente de confirmation",
    "Vous avez accepté la proposition de séjour. Votre réservation est en attente de confirmation. Veuillez attendre l’e-mail de confirmation de l’hôtel.",
    "Réservation confirmée",
  ],
  de: [
    "Vielen Dank, dass Sie unser Angebot für Ihren Aufenthalt angenommen haben.", "Buchung wartet auf Bestätigung",
    "Sie haben das Angebot für Ihren Aufenthalt angenommen. Ihre Buchung wartet noch auf Bestätigung. Bitte warten Sie auf die Bestätigungs-E-Mail des Hotels.",
    "Buchung bestätigt",
  ],
  es: [
    "Gracias por aceptar nuestra propuesta de estancia.", "Reserva pendiente de confirmación",
    "Ha aceptado la propuesta de estancia. Su reserva está pendiente de confirmación. Espere el correo electrónico de confirmación del hotel.",
    "Reserva confirmada",
  ],
  pt: [
    "Agradecemos por ter aceitado a nossa proposta de estadia.", "Reserva a aguardar confirmação",
    "Aceitou a proposta de estadia. A sua reserva aguarda confirmação. Por favor, aguarde pelo e-mail de confirmação do hotel.",
    "Reserva confirmada",
  ],
  nl: [
    "Bedankt dat u ons voorstel voor uw verblijf hebt aanvaard.", "Boeking wacht op bevestiging",
    "U hebt het voorstel voor uw verblijf aanvaard. Uw boeking wacht nog op bevestiging. Wacht op de bevestigingsmail van het hotel.",
    "Boeking bevestigd",
  ],
  pl: [
    "Dziękujemy za przyjęcie naszej oferty pobytu.", "Rezerwacja oczekuje na potwierdzenie",
    "Oferta pobytu została zaakceptowana. Rezerwacja nadal oczekuje na potwierdzenie. Prosimy poczekać na wiadomość e-mail z potwierdzeniem od hotelu.",
    "Rezerwacja potwierdzona",
  ],
  uk: [
    "Дякуємо, що прийняли нашу пропозицію проживання.", "Бронювання очікує на підтвердження",
    "Ви прийняли пропозицію проживання. Ваше бронювання ще очікує на підтвердження. Будь ласка, дочекайтеся листа з підтвердженням від готелю.",
    "Бронювання підтверджено",
  ],
  ru: [
    "Благодарим вас за то, что вы приняли наше предложение проживания.", "Бронирование ожидает подтверждения",
    "Вы приняли предложение проживания. Ваше бронирование ожидает подтверждения. Пожалуйста, дождитесь письма с подтверждением от отеля.",
    "Бронирование подтверждено",
  ],
  ro: [
    "Vă mulțumim că ați acceptat oferta noastră de sejur.", "Rezervarea așteaptă confirmarea",
    "Ați acceptat oferta de sejur. Rezervarea dumneavoastră așteaptă confirmarea. Vă rugăm să așteptați e-mailul de confirmare de la hotel.",
    "Rezervare confirmată",
  ],
  cs: [
    "Děkujeme, že jste přijali naši nabídku pobytu.", "Rezervace čeká na potvrzení",
    "Přijali jste nabídku pobytu. Vaše rezervace ještě čeká na potvrzení. Vyčkejte prosím na potvrzovací e-mail od hotelu.",
    "Rezervace potvrzena",
  ],
  el: [
    "Σας ευχαριστούμε που αποδεχτήκατε την προσφορά μας για τη διαμονή σας.", "Η κράτηση αναμένει επιβεβαίωση",
    "Αποδεχτήκατε την προσφορά διαμονής. Η κράτησή σας εκκρεμεί μέχρι να επιβεβαιωθεί. Περιμένετε το e-mail επιβεβαίωσης από το ξενοδοχείο.",
    "Η κράτηση επιβεβαιώθηκε",
  ],
  hu: [
    "Köszönjük, hogy elfogadta szállásajánlatunkat.", "A foglalás visszaigazolásra vár",
    "Elfogadta a szállásajánlatot. A foglalása még visszaigazolásra vár. Kérjük, várja meg a szálloda visszaigazoló e-mailjét.",
    "Foglalás visszaigazolva",
  ],
  sv: [
    "Tack för att du har tackat ja till vårt erbjudande för din vistelse.", "Bokningen väntar på bekräftelse",
    "Du har tackat ja till erbjudandet. Din bokning väntar fortfarande på bekräftelse. Vänta på bekräftelsemejlet från hotellet.",
    "Bokningen är bekräftad",
  ],
  da: [
    "Tak, fordi du har accepteret vores tilbud på dit ophold.", "Reservationen afventer bekræftelse",
    "Du har accepteret tilbuddet om et ophold. Din reservation afventer stadig bekræftelse. Vent venligst på hotellets bekræftelse på e-mail.",
    "Reservation bekræftet",
  ],
  no: [
    "Takk for at du takket ja til tilbudet vårt på oppholdet ditt.", "Bestillingen venter på bekreftelse",
    "Du har takket ja til tilbudet om et opphold. Bestillingen din venter fortsatt på bekreftelse. Vent på bekreftelsen fra hotellet på e-post.",
    "Bestillingen er bekreftet",
  ],
  fi: [
    "Kiitos, että hyväksyit majoitustarjouksemme.", "Varaus odottaa vahvistusta",
    "Olet hyväksynyt majoitustarjouksen. Varauksesi odottaa vielä vahvistusta. Odota hotellin vahvistusviestiä sähköpostitse.",
    "Varaus on vahvistettu",
  ],
  bg: [
    "Благодарим Ви, че приехте нашата оферта за престой.", "Резервацията очаква потвърждение",
    "Приехте офертата за престой. Резервацията Ви все още очаква потвърждение. Моля, изчакайте имейл за потвърждение от хотела.",
    "Резервацията е потвърдена",
  ],
  hr: [
    "Hvala što ste prihvatili našu ponudu za boravak.", "Rezervacija čeka potvrdu",
    "Prihvatili ste ponudu za boravak. Vaša rezervacija još čeka potvrdu. Pričekajte potvrdu hotela e-poštom.",
    "Rezervacija je potvrđena",
  ],
  sr: [
    "Хвала вам што сте прихватили нашу понуду за боравак.", "Резервација чека потврду",
    "Прихватили сте понуду за боравак. Ваша резервација још чека потврду. Сачекајте потврду хотела имејлом.",
    "Резервација је потврђена",
  ],
  sk: [
    "Ďakujeme, že ste prijali našu ponuku pobytu.", "Rezervácia čaká na potvrdenie",
    "Prijali ste ponuku pobytu. Vaša rezervácia ešte čaká na potvrdenie. Počkajte, prosím, na potvrdzovací e-mail od hotela.",
    "Rezervácia potvrdená",
  ],
  sl: [
    "Hvala, ker ste sprejeli našo ponudbo za bivanje.", "Rezervacija čaka na potrditev",
    "Sprejeli ste ponudbo za bivanje. Vaša rezervacija še čaka na potrditev. Počakajte na potrditveno e-pošto hotela.",
    "Rezervacija je potrjena",
  ],
  et: [
    "Täname, et võtsite meie majutuspakkumise vastu.", "Broneering ootab kinnitamist",
    "Olete majutuspakkumise vastu võtnud. Teie broneering ootab veel kinnitamist. Palun oodake hotelli kinnituskirja.",
    "Broneering kinnitatud",
  ],
  lv: [
    "Paldies, ka pieņēmāt mūsu uzturēšanās piedāvājumu.", "Rezervācija gaida apstiprinājumu",
    "Jūs pieņēmāt uzturēšanās piedāvājumu. Jūsu rezervācija vēl gaida apstiprinājumu. Lūdzu, sagaidiet apstiprinājuma e-pastu no viesnīcas.",
    "Rezervācija apstiprināta",
  ],
  lt: [
    "Dėkojame, kad priėmėte mūsų viešnagės pasiūlymą.", "Rezervacija laukia patvirtinimo",
    "Priėmėte viešnagės pasiūlymą. Jūsų rezervacija dar laukia patvirtinimo. Palaukite viešbučio patvirtinimo el. paštu.",
    "Rezervacija patvirtinta",
  ],
  be: [
    "Дзякуем, што прынялі нашу прапанову пражывання.", "Браніраванне чакае пацвярджэння",
    "Вы прынялі прапанову пражывання. Ваша браніраванне яшчэ чакае пацвярджэння. Калі ласка, дачакайцеся ліста з пацвярджэннем ад гатэля.",
    "Браніраванне пацверджана",
  ],
  tr: [
    "Konaklama teklifimizi kabul ettiğiniz için teşekkür ederiz.", "Rezervasyon onay bekliyor",
    "Konaklama teklifini kabul ettiniz. Rezervasyonunuz hâlâ onay bekliyor. Lütfen otelin onay e-postasını bekleyin.",
    "Rezervasyon onaylandı",
  ],
};

export function additionalAcceptanceCopy(language: AdditionalLanguage) {
  const [acceptedMessage, bookingPendingTitle, bookingPending, bookingConfirmed] = translations[language];
  const { arrival, departure, adults, children, phone, email } = confirmationCopyFor(language);
  return {
    acceptedMessage, bookingPendingTitle, bookingPending, bookingConfirmed,
    arrival, departure, adultCount: adults, childCount: children, phone, email,
  };
}
