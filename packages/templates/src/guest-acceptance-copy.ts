import type { TemplateLanguage } from "@hotel/contracts";
import { confirmationCopyFor } from "./inquiry-confirmation-copy.js";

type AdditionalLanguage = Exclude<TemplateLanguage, "en" | "it">;
type AcceptanceCopy = readonly [
  message: string, signOff: string, warning: string, pending: string, confirmed: string,
];

const translations: Record<AdditionalLanguage, AcceptanceCopy> = {
  fr: [
    "Nous souhaitons accepter votre proposition de séjour.", "Cordialement,", "Attention !",
    "Vous avez accepté la proposition de séjour. Votre réservation est en attente de confirmation. Veuillez attendre l’e-mail de confirmation de l’hôtel.",
    "Réservation confirmée",
  ],
  de: [
    "Wir möchten Ihr Angebot für unseren Aufenthalt annehmen.", "Mit freundlichen Grüßen", "Wichtiger Hinweis!",
    "Sie haben das Angebot für Ihren Aufenthalt angenommen. Ihre Buchung wartet noch auf Bestätigung. Bitte warten Sie auf die Bestätigungs-E-Mail des Hotels.",
    "Buchung bestätigt",
  ],
  es: [
    "Deseamos aceptar su propuesta de estancia.", "Atentamente,", "¡Atención!",
    "Ha aceptado la propuesta de estancia. Su reserva está pendiente de confirmación. Espere el correo electrónico de confirmación del hotel.",
    "Reserva confirmada",
  ],
  pt: [
    "Gostaríamos de aceitar a sua proposta de estadia.", "Com os melhores cumprimentos,", "Atenção!",
    "Aceitou a proposta de estadia. A sua reserva aguarda confirmação. Por favor, aguarde pelo e-mail de confirmação do hotel.",
    "Reserva confirmada",
  ],
  nl: [
    "Wij willen uw voorstel voor ons verblijf graag aanvaarden.", "Met vriendelijke groet,", "Let op!",
    "U hebt het voorstel voor uw verblijf aanvaard. Uw boeking wacht nog op bevestiging. Wacht op de bevestigingsmail van het hotel.",
    "Boeking bevestigd",
  ],
  pl: [
    "Chcielibyśmy zaakceptować Państwa ofertę pobytu.", "Z poważaniem,", "Uwaga!",
    "Oferta pobytu została zaakceptowana. Rezerwacja nadal oczekuje na potwierdzenie. Prosimy poczekać na wiadomość e-mail z potwierdzeniem od hotelu.",
    "Rezerwacja potwierdzona",
  ],
  uk: [
    "Ми хотіли б прийняти вашу пропозицію проживання.", "З повагою,", "Увага!",
    "Ви прийняли пропозицію проживання. Ваше бронювання ще очікує на підтвердження. Будь ласка, дочекайтеся листа з підтвердженням від готелю.",
    "Бронювання підтверджено",
  ],
  ru: [
    "Мы хотели бы принять ваше предложение проживания.", "С уважением,", "Внимание!",
    "Вы приняли предложение проживания. Ваше бронирование ожидает подтверждения. Пожалуйста, дождитесь письма с подтверждением от отеля.",
    "Бронирование подтверждено",
  ],
  ro: [
    "Dorim să acceptăm oferta dumneavoastră de sejur.", "Cu stimă,", "Atenție!",
    "Ați acceptat oferta de sejur. Rezervarea dumneavoastră așteaptă confirmarea. Vă rugăm să așteptați e-mailul de confirmare de la hotel.",
    "Rezervare confirmată",
  ],
  cs: [
    "Rádi bychom přijali vaši nabídku pobytu.", "S pozdravem", "Upozornění!",
    "Přijali jste nabídku pobytu. Vaše rezervace ještě čeká na potvrzení. Vyčkejte prosím na potvrzovací e-mail od hotelu.",
    "Rezervace potvrzena",
  ],
  el: [
    "Θα θέλαμε να αποδεχτούμε την προσφορά σας για τη διαμονή μας.", "Με εκτίμηση,", "Προσοχή!",
    "Αποδεχτήκατε την προσφορά διαμονής. Η κράτησή σας εκκρεμεί μέχρι να επιβεβαιωθεί. Περιμένετε το e-mail επιβεβαίωσης από το ξενοδοχείο.",
    "Η κράτηση επιβεβαιώθηκε",
  ],
  hu: [
    "Szeretnénk elfogadni a szállásajánlatukat.", "Üdvözlettel:", "Figyelem!",
    "Elfogadta a szállásajánlatot. A foglalása még visszaigazolásra vár. Kérjük, várja meg a szálloda visszaigazoló e-mailjét.",
    "Foglalás visszaigazolva",
  ],
  sv: [
    "Vi vill gärna tacka ja till ert erbjudande om vistelse.", "Med vänliga hälsningar", "Observera!",
    "Du har tackat ja till erbjudandet. Din bokning väntar fortfarande på bekräftelse. Vänta på bekräftelsemejlet från hotellet.",
    "Bokningen är bekräftad",
  ],
  da: [
    "Vi vil gerne acceptere jeres tilbud om et ophold.", "Med venlig hilsen", "Bemærk!",
    "Du har accepteret tilbuddet om et ophold. Din reservation afventer stadig bekræftelse. Vent venligst på hotellets bekræftelse på e-mail.",
    "Reservation bekræftet",
  ],
  no: [
    "Vi ønsker å takke ja til tilbudet deres om et opphold.", "Med vennlig hilsen", "Merk!",
    "Du har takket ja til tilbudet om et opphold. Bestillingen din venter fortsatt på bekreftelse. Vent på bekreftelsen fra hotellet på e-post.",
    "Bestillingen er bekreftet",
  ],
  fi: [
    "Haluaisimme hyväksyä majoitustarjouksenne.", "Ystävällisin terveisin", "Huomio!",
    "Olet hyväksynyt majoitustarjouksen. Varauksesi odottaa vielä vahvistusta. Odota hotellin vahvistusviestiä sähköpostitse.",
    "Varaus on vahvistettu",
  ],
  bg: [
    "Бихме искали да приемем Вашата оферта за престой.", "С уважение,", "Внимание!",
    "Приехте офертата за престой. Резервацията Ви все още очаква потвърждение. Моля, изчакайте имейл за потвърждение от хотела.",
    "Резервацията е потвърдена",
  ],
  hr: [
    "Željeli bismo prihvatiti vašu ponudu za boravak.", "Srdačan pozdrav,", "Pozor!",
    "Prihvatili ste ponudu za boravak. Vaša rezervacija još čeka potvrdu. Pričekajte potvrdu hotela e-poštom.",
    "Rezervacija je potvrđena",
  ],
  sr: [
    "Желели бисмо да прихватимо вашу понуду за боравак.", "Срдачан поздрав,", "Пажња!",
    "Прихватили сте понуду за боравак. Ваша резервација још чека потврду. Сачекајте потврду хотела имејлом.",
    "Резервација је потврђена",
  ],
  sk: [
    "Radi by sme prijali vašu ponuku pobytu.", "S pozdravom", "Upozornenie!",
    "Prijali ste ponuku pobytu. Vaša rezervácia ešte čaká na potvrdenie. Počkajte, prosím, na potvrdzovací e-mail od hotela.",
    "Rezervácia potvrdená",
  ],
  sl: [
    "Želeli bi sprejeti vašo ponudbo za bivanje.", "Lep pozdrav,", "Pozor!",
    "Sprejeli ste ponudbo za bivanje. Vaša rezervacija še čaka na potrditev. Počakajte na potrditveno e-pošto hotela.",
    "Rezervacija je potrjena",
  ],
  et: [
    "Soovime teie majutuspakkumise vastu võtta.", "Lugupidamisega", "Tähelepanu!",
    "Olete majutuspakkumise vastu võtnud. Teie broneering ootab veel kinnitamist. Palun oodake hotelli kinnituskirja.",
    "Broneering kinnitatud",
  ],
  lv: [
    "Vēlamies pieņemt jūsu uzturēšanās piedāvājumu.", "Ar cieņu,", "Uzmanību!",
    "Jūs pieņēmāt uzturēšanās piedāvājumu. Jūsu rezervācija vēl gaida apstiprinājumu. Lūdzu, sagaidiet apstiprinājuma e-pastu no viesnīcas.",
    "Rezervācija apstiprināta",
  ],
  lt: [
    "Norėtume priimti jūsų viešnagės pasiūlymą.", "Pagarbiai", "Dėmesio!",
    "Priėmėte viešnagės pasiūlymą. Jūsų rezervacija dar laukia patvirtinimo. Palaukite viešbučio patvirtinimo el. paštu.",
    "Rezervacija patvirtinta",
  ],
  be: [
    "Мы хацелі б прыняць вашу прапанову пражывання.", "З павагай,", "Увага!",
    "Вы прынялі прапанову пражывання. Ваша браніраванне яшчэ чакае пацвярджэння. Калі ласка, дачакайцеся ліста з пацвярджэннем ад гатэля.",
    "Браніраванне пацверджана",
  ],
  tr: [
    "Konaklama teklifinizi kabul etmek istiyoruz.", "Saygılarımızla,", "Dikkat!",
    "Konaklama teklifini kabul ettiniz. Rezervasyonunuz hâlâ onay bekliyor. Lütfen otelin onay e-postasını bekleyin.",
    "Rezervasyon onaylandı",
  ],
};

export function additionalAcceptanceCopy(language: AdditionalLanguage) {
  const [acceptedMessage, acceptedSignOff, warning, bookingPending, bookingConfirmed] = translations[language];
  const { arrival, departure, adults, children, phone } = confirmationCopyFor(language);
  return {
    acceptedMessage, acceptedSignOff, warning, bookingPending, bookingConfirmed,
    arrival, departure, adultCount: adults, childCount: children, phone,
  };
}
