import type { BankTransferSettings, TemplateLanguage } from "@hotel/contracts";
import { copyFor, formatMoney, localeFor } from "./content.js";
import { guestPaymentCopy } from "./guest-payment-copy.js";
import { escapeHtml } from "./security.js";

type BankCopy = readonly [beneficiary: string, bank: string, reference: string, reservationNumber: string, prefix: string, deadline: string, confirmation: string, email: string];

const translations: Record<TemplateLanguage, BankCopy> = {
  en: ["Account holder", "Bank", "Transfer reference", "Reservation number", "Booking deposit", "Send the deposit within {days} business days. Copy the full reference into your bank transfer.", "Your booking is confirmed when the hotel sends your voucher.", "Open the accepted offer to view your bank transfer instructions."],
  it: ["Intestatario", "Banca", "Causale", "Numero di prenotazione", "Caparra confirmatoria preventivo", "Versi la caparra entro {days} giorni lavorativi. Copi la causale completa nel bonifico.", "La prenotazione è confermata quando riceve il voucher dell’hotel.", "Apra il preventivo accettato per consultare le istruzioni per il bonifico."],
  fr: ["Titulaire", "Banque", "Motif du virement", "Numéro de réservation", "Acompte réservation", "Versez l’acompte sous {days} jours ouvrés. Copiez le motif complet dans votre virement.", "Votre réservation est confirmée à la réception du bon de l’hôtel.", "Ouvrez l’offre acceptée pour consulter les instructions de virement."],
  de: ["Kontoinhaber", "Bank", "Verwendungszweck", "Buchungsnummer", "Buchungsanzahlung", "Überweisen Sie die Anzahlung innerhalb von {days} Werktagen. Kopieren Sie den vollständigen Verwendungszweck.", "Ihre Buchung ist bestätigt, sobald das Hotel Ihnen den Voucher zusendet.", "Öffnen Sie das angenommene Angebot für die Überweisungsdetails."],
  es: ["Titular", "Banco", "Concepto", "Número de reserva", "Depósito de reserva", "Envíe el depósito en un plazo de {days} días hábiles. Copie el concepto completo en la transferencia.", "Su reserva se confirma al recibir el bono del hotel.", "Abra la oferta aceptada para ver las instrucciones de la transferencia."],
  pt: ["Titular", "Banco", "Referência da transferência", "Número da reserva", "Depósito da reserva", "Envie o depósito no prazo de {days} dias úteis. Copie a referência completa para a transferência.", "A reserva fica confirmada quando receber o voucher do hotel.", "Abra a proposta aceite para consultar as instruções da transferência."],
  nl: ["Rekeninghouder", "Bank", "Betalingskenmerk", "Reserveringsnummer", "Aanbetaling reservering", "Maak de aanbetaling binnen {days} werkdagen over. Neem het volledige betalingskenmerk over.", "Uw reservering is bevestigd zodra u de voucher van het hotel ontvangt.", "Open de geaccepteerde offerte voor de betaalinstructies."],
  pl: ["Odbiorca", "Bank", "Tytuł przelewu", "Numer rezerwacji", "Zadatek za rezerwację", "Wpłać zadatek w ciągu {days} dni roboczych. Skopiuj pełny tytuł do przelewu.", "Rezerwacja zostanie potwierdzona po otrzymaniu vouchera od hotelu.", "Otwórz zaakceptowaną ofertę, aby zobaczyć instrukcje przelewu."],
  uk: ["Одержувач", "Банк", "Призначення платежу", "Номер бронювання", "Завдаток за бронювання", "Внесіть завдаток протягом {days} робочих днів. Скопіюйте повне призначення платежу.", "Бронювання підтверджено після отримання ваучера від готелю.", "Відкрийте прийняту пропозицію, щоб переглянути реквізити переказу."],
  ru: ["Получатель", "Банк", "Назначение платежа", "Номер бронирования", "Задаток за бронирование", "Внесите задаток в течение {days} рабочих дней. Скопируйте полное назначение платежа.", "Бронирование подтверждается при получении ваучера от отеля.", "Откройте принятое предложение, чтобы посмотреть реквизиты перевода."],
  ro: ["Beneficiar", "Bancă", "Referință transfer", "Număr rezervare", "Avans rezervare", "Achitați avansul în {days} zile lucrătoare. Copiați referința completă în ordinul de plată.", "Rezervarea este confirmată când primiți voucherul de la hotel.", "Deschideți oferta acceptată pentru instrucțiunile de transfer."],
  cs: ["Majitel účtu", "Banka", "Zpráva pro příjemce", "Číslo rezervace", "Záloha za rezervaci", "Zálohu odešlete do {days} pracovních dnů. Zkopírujte do převodu celou zprávu pro příjemce.", "Rezervace je potvrzena po doručení voucheru z hotelu.", "Otevřete přijatou nabídku a zobrazte pokyny k převodu."],
  el: ["Δικαιούχος", "Τράπεζα", "Αιτιολογία μεταφοράς", "Αριθμός κράτησης", "Προκαταβολή κράτησης", "Καταβάλετε την προκαταβολή εντός {days} εργάσιμων ημερών. Αντιγράψτε ολόκληρη την αιτιολογία.", "Η κράτηση επιβεβαιώνεται όταν λάβετε το voucher του ξενοδοχείου.", "Ανοίξτε την αποδεκτή προσφορά για τις οδηγίες τραπεζικής μεταφοράς."],
  hu: ["Kedvezményezett", "Bank", "Közlemény", "Foglalási szám", "Foglalási előleg", "Utald el az előleget {days} munkanapon belül. Másold be a teljes közleményt az utalásba.", "A foglalás a szálloda utalványának megérkezésekor válik véglegessé.", "Nyisd meg az elfogadott ajánlatot az utalási adatokért."],
  sv: ["Kontoinnehavare", "Bank", "Betalningsreferens", "Bokningsnummer", "Bokningsdeposition", "Betala depositionen inom {days} arbetsdagar. Kopiera hela betalningsreferensen.", "Bokningen bekräftas när du får hotellets voucher.", "Öppna det accepterade erbjudandet för betalningsinstruktioner."],
  da: ["Kontohaver", "Bank", "Betalingsreference", "Reservationsnummer", "Reservationsdepositum", "Overfør depositummet inden for {days} hverdage. Kopiér hele betalingsreferencen.", "Reservationen bekræftes, når du modtager hotellets voucher.", "Åbn det accepterede tilbud for at se betalingsoplysningerne."],
  no: ["Kontoinnehaver", "Bank", "Betalingsreferanse", "Bestillingsnummer", "Bestillingsdepositum", "Betal depositumet innen {days} virkedager. Kopier hele betalingsreferansen.", "Bestillingen bekreftes når du mottar hotellets voucher.", "Åpne det aksepterte tilbudet for å se betalingsinstruksjonene."],
  fi: ["Tilinhaltija", "Pankki", "Maksun viesti", "Varausnumero", "Varausennakko", "Maksa ennakko {days} arkipäivän kuluessa. Kopioi viesti kokonaisuudessaan tilisiirtoon.", "Varaus vahvistuu, kun saat hotellin varausvahvistuksen.", "Avaa hyväksytty tarjous nähdäksesi tilisiirto-ohjeet."],
  bg: ["Титуляр", "Банка", "Основание за превода", "Номер на резервация", "Капаро за резервация", "Преведете капарото до {days} работни дни. Копирайте пълното основание за превода.", "Резервацията се потвърждава при получаване на ваучера от хотела.", "Отворете приетата оферта, за да видите инструкциите за превод."],
  hr: ["Vlasnik računa", "Banka", "Opis plaćanja", "Broj rezervacije", "Predujam za rezervaciju", "Uplatite predujam u roku od {days} radnih dana. Kopirajte cijeli opis plaćanja.", "Rezervacija je potvrđena kad primite vaučer hotela.", "Otvorite prihvaćenu ponudu za upute za bankovni prijenos."],
  sr: ["Vlasnik računa", "Banka", "Svrha uplate", "Broj rezervacije", "Depozit za rezervaciju", "Uplatite depozit u roku od {days} radnih dana. Kopirajte celu svrhu uplate.", "Rezervacija je potvrđena kada primite vaučer hotela.", "Otvorite prihvaćenu ponudu da biste videli uputstva za uplatu."],
  sk: ["Majiteľ účtu", "Banka", "Správa pre príjemcu", "Číslo rezervácie", "Záloha za rezerváciu", "Zálohu pošlite do {days} pracovných dní. Skopírujte celú správu pre príjemcu.", "Rezervácia je potvrdená po doručení poukazu od hotela.", "Otvorte prijatú ponuku a pozrite si pokyny k prevodu."],
  sl: ["Imetnik računa", "Banka", "Namen plačila", "Številka rezervacije", "Polog za rezervacijo", "Polog nakažite v {days} delovnih dneh. Kopirajte celoten namen plačila.", "Rezervacija je potrjena, ko prejmete hotelski vavčer.", "Odprite sprejeto ponudbo za navodila za nakazilo."],
  et: ["Kontoomanik", "Pank", "Makse selgitus", "Broneeringu number", "Broneeringu ettemaks", "Tasuge ettemaks {days} tööpäeva jooksul. Kopeerige makse selgitus tervikuna.", "Broneering kinnitatakse, kui saate hotellilt vautšeri.", "Avage vastu võetud pakkumine, et näha maksejuhiseid."],
  lv: ["Konta īpašnieks", "Banka", "Maksājuma mērķis", "Rezervācijas numurs", "Rezervācijas depozīts", "Pārskaitiet depozītu {days} darbdienu laikā. Nokopējiet pilnu maksājuma mērķi.", "Rezervācija ir apstiprināta, kad saņemat viesnīcas kuponu.", "Atveriet pieņemto piedāvājumu, lai skatītu pārskaitījuma norādes."],
  lt: ["Sąskaitos savininkas", "Bankas", "Mokėjimo paskirtis", "Rezervacijos numeris", "Rezervacijos avansas", "Perveskite avansą per {days} darbo dienas. Nukopijuokite visą mokėjimo paskirtį.", "Rezervacija patvirtinama gavus viešbučio kuponą.", "Atidarykite priimtą pasiūlymą, kad pamatytumėte pavedimo instrukcijas."],
  be: ["Атрымальнік", "Банк", "Прызначэнне плацяжу", "Нумар браніравання", "Задатак за браніраванне", "Унясіце задатак на працягу {days} працоўных дзён. Скапіруйце поўнае прызначэнне плацяжу.", "Браніраванне пацвярджаецца пасля атрымання ваўчара ад гатэля.", "Адкрыйце прынятую прапанову, каб паглядзець рэквізіты пераводу."],
  tr: ["Hesap sahibi", "Banka", "Havale açıklaması", "Rezervasyon numarası", "Rezervasyon kaporası", "Kaporayı {days} iş günü içinde gönderin. Açıklamanın tamamını havaleye kopyalayın.", "Otel rezervasyon belgenizi gönderdiğinde rezervasyonunuz kesinleşir.", "Havale talimatlarını görmek için kabul edilen teklifi açın."],
};

export function bankTransferPageIntroduction(language: TemplateLanguage) {
  return translations[language][7];
}

export function renderBankTransferDetails(settings: BankTransferSettings, details: {
  reservationNumber: string; amountCents: number; currency: string; depositPercent?: number | undefined;
}, language: TemplateLanguage) {
  const [beneficiary, bank, reference, number, prefix, deadline, confirmation] = translations[language];
  const reservationNumber = details.reservationNumber.padStart(6, "0");
  const amount = formatMoney(details.amountCents, language, details.currency);
  const percent = details.depositPercent === undefined ? "" : ` (${new Intl.NumberFormat(localeFor(language), { style: "percent", maximumFractionDigits: 2 }).format(details.depositPercent / 100)})`;
  const rows = [
    [copyFor(language).deposit, amount + percent],
    [beneficiary, settings.beneficiary],
    ["IBAN", settings.iban.replace(/.{4}(?=.)/g, "$& ")],
    ["BIC / SWIFT", settings.bic],
    [bank, settings.bank],
    [number, reservationNumber],
    [reference, `${settings.referencePrefix || prefix} ${reservationNumber}`],
  ].filter(([, value]) => value);
  return `<section class="bank-transfer-details" aria-labelledby="bank-transfer-title">
    <h3 id="bank-transfer-title">${escapeHtml(guestPaymentCopy(language).bank)}</h3>
    <p>${escapeHtml(deadline.replace("{days}", String(settings.businessDays)))}</p>
    <dl>${rows.map(([label, value]) => `<div><dt>${escapeHtml(label!)}</dt><dd>${escapeHtml(value!)}</dd></div>`).join("")}</dl>
    <p>${escapeHtml(confirmation)}</p>
  </section>`;
}
