import type { BankTransferSettings, TemplateLanguage } from "@hotel/contracts";
import { copyFor, formatMoney } from "./content.js";
import { guestPaymentCopy } from "./guest-payment-copy.js";
import { formatDepositPercent } from "./guest-payment-details.js";
import { escapeHtml } from "./security.js";

type BankCopy = readonly [beneficiary: string, bank: string, reference: string, reservationNumber: string, prefix: string, deadline: string, confirmation: string, email: string];

const translations: Record<TemplateLanguage, BankCopy> = {
  en: ["Account holder", "Bank", "Transfer reference", "Reservation number", "Booking deposit", "Send the deposit within {days} business days. Copy the full reference into your bank transfer.", "Your booking is confirmed when the hotel sends your voucher.", "Open the stay proposal to view your bank transfer instructions."],
  it: ["Intestatario", "Banca", "Causale", "Numero di prenotazione", "Caparra confirmatoria preventivo", "Versi la caparra entro {days} giorni lavorativi. Copi la causale completa nel bonifico.", "La prenotazione è confermata quando riceve il voucher dell’hotel.", "Apra il preventivo per consultare le istruzioni per il bonifico."],
  fr: ["Titulaire", "Banque", "Motif du virement", "Numéro de réservation", "Acompte réservation", "Versez l’acompte sous {days} jours ouvrés. Copiez le motif complet dans votre virement.", "Votre réservation est confirmée à la réception du bon de l’hôtel.", "Ouvrez l’offre pour consulter les instructions de virement."],
  de: ["Kontoinhaber", "Bank", "Verwendungszweck", "Buchungsnummer", "Buchungsanzahlung", "Überweisen Sie die Anzahlung innerhalb von {days} Werktagen. Kopieren Sie den vollständigen Verwendungszweck.", "Ihre Buchung ist bestätigt, sobald das Hotel Ihnen den Voucher zusendet.", "Öffnen Sie das Angebot für die Überweisungsdetails."],
  es: ["Titular", "Banco", "Concepto", "Número de reserva", "Depósito de reserva", "Envíe el depósito en un plazo de {days} días hábiles. Copie el concepto completo en la transferencia.", "Su reserva se confirma al recibir el bono del hotel.", "Abra la oferta para ver las instrucciones de la transferencia."],
  pt: ["Titular", "Banco", "Referência da transferência", "Número da reserva", "Depósito da reserva", "Envie o depósito no prazo de {days} dias úteis. Copie a referência completa para a transferência.", "A reserva fica confirmada quando receber o voucher do hotel.", "Abra a proposta para consultar as instruções da transferência."],
  nl: ["Rekeninghouder", "Bank", "Betalingskenmerk", "Reserveringsnummer", "Aanbetaling reservering", "Maak de aanbetaling binnen {days} werkdagen over. Neem het volledige betalingskenmerk over.", "Uw reservering is bevestigd zodra u de voucher van het hotel ontvangt.", "Open de offerte voor de betaalinstructies."],
  pl: ["Odbiorca", "Bank", "Tytuł przelewu", "Numer rezerwacji", "Zadatek za rezerwację", "Wpłać zadatek w ciągu {days} dni roboczych. Skopiuj pełny tytuł do przelewu.", "Rezerwacja zostanie potwierdzona po otrzymaniu vouchera od hotelu.", "Otwórz ofertę, aby zobaczyć instrukcje przelewu."],
  uk: ["Одержувач", "Банк", "Призначення платежу", "Номер бронювання", "Завдаток за бронювання", "Внесіть завдаток протягом {days} робочих днів. Скопіюйте повне призначення платежу.", "Бронювання підтверджено після отримання ваучера від готелю.", "Відкрийте пропозицію, щоб переглянути реквізити переказу."],
  ru: ["Получатель", "Банк", "Назначение платежа", "Номер бронирования", "Задаток за бронирование", "Внесите задаток в течение {days} рабочих дней. Скопируйте полное назначение платежа.", "Бронирование подтверждается при получении ваучера от отеля.", "Откройте предложение, чтобы посмотреть реквизиты перевода."],
  ro: ["Beneficiar", "Bancă", "Referință transfer", "Număr rezervare", "Avans rezervare", "Achitați avansul în {days} zile lucrătoare. Copiați referința completă în ordinul de plată.", "Rezervarea este confirmată când primiți voucherul de la hotel.", "Deschideți oferta pentru instrucțiunile de transfer."],
  cs: ["Majitel účtu", "Banka", "Zpráva pro příjemce", "Číslo rezervace", "Záloha za rezervaci", "Zálohu odešlete do {days} pracovních dnů. Zkopírujte do převodu celou zprávu pro příjemce.", "Rezervace je potvrzena po doručení voucheru z hotelu.", "Otevřete nabídku a zobrazte pokyny k převodu."],
  el: ["Δικαιούχος", "Τράπεζα", "Αιτιολογία μεταφοράς", "Αριθμός κράτησης", "Προκαταβολή κράτησης", "Καταβάλετε την προκαταβολή εντός {days} εργάσιμων ημερών. Αντιγράψτε ολόκληρη την αιτιολογία.", "Η κράτηση επιβεβαιώνεται όταν λάβετε το voucher του ξενοδοχείου.", "Ανοίξτε την προσφορά για τις οδηγίες τραπεζικής μεταφοράς."],
  hu: ["Kedvezményezett", "Bank", "Közlemény", "Foglalási szám", "Foglalási előleg", "Utald el az előleget {days} munkanapon belül. Másold be a teljes közleményt az utalásba.", "A foglalás a szálloda utalványának megérkezésekor válik véglegessé.", "Nyisd meg az ajánlatot az utalási adatokért."],
  sv: ["Kontoinnehavare", "Bank", "Betalningsreferens", "Bokningsnummer", "Bokningsdeposition", "Betala depositionen inom {days} arbetsdagar. Kopiera hela betalningsreferensen.", "Bokningen bekräftas när du får hotellets voucher.", "Öppna erbjudandet för betalningsinstruktioner."],
  da: ["Kontohaver", "Bank", "Betalingsreference", "Reservationsnummer", "Reservationsdepositum", "Overfør depositummet inden for {days} hverdage. Kopiér hele betalingsreferencen.", "Reservationen bekræftes, når du modtager hotellets voucher.", "Åbn tilbuddet for at se betalingsoplysningerne."],
  no: ["Kontoinnehaver", "Bank", "Betalingsreferanse", "Bestillingsnummer", "Bestillingsdepositum", "Betal depositumet innen {days} virkedager. Kopier hele betalingsreferansen.", "Bestillingen bekreftes når du mottar hotellets voucher.", "Åpne tilbudet for å se betalingsinstruksjonene."],
  fi: ["Tilinhaltija", "Pankki", "Maksun viesti", "Varausnumero", "Varausennakko", "Maksa ennakko {days} arkipäivän kuluessa. Kopioi viesti kokonaisuudessaan tilisiirtoon.", "Varaus vahvistuu, kun saat hotellin varausvahvistuksen.", "Avaa tarjous nähdäksesi tilisiirto-ohjeet."],
  bg: ["Титуляр", "Банка", "Основание за превода", "Номер на резервация", "Капаро за резервация", "Преведете капарото до {days} работни дни. Копирайте пълното основание за превода.", "Резервацията се потвърждава при получаване на ваучера от хотела.", "Отворете офертата, за да видите инструкциите за превод."],
  hr: ["Vlasnik računa", "Banka", "Opis plaćanja", "Broj rezervacije", "Predujam za rezervaciju", "Uplatite predujam u roku od {days} radnih dana. Kopirajte cijeli opis plaćanja.", "Rezervacija je potvrđena kad primite vaučer hotela.", "Otvorite ponudu za upute za bankovni prijenos."],
  sr: ["Vlasnik računa", "Banka", "Svrha uplate", "Broj rezervacije", "Depozit za rezervaciju", "Uplatite depozit u roku od {days} radnih dana. Kopirajte celu svrhu uplate.", "Rezervacija je potvrđena kada primite vaučer hotela.", "Otvorite ponudu da biste videli uputstva za uplatu."],
  sk: ["Majiteľ účtu", "Banka", "Správa pre príjemcu", "Číslo rezervácie", "Záloha za rezerváciu", "Zálohu pošlite do {days} pracovných dní. Skopírujte celú správu pre príjemcu.", "Rezervácia je potvrdená po doručení poukazu od hotela.", "Otvorte ponuku a pozrite si pokyny k prevodu."],
  sl: ["Imetnik računa", "Banka", "Namen plačila", "Številka rezervacije", "Polog za rezervacijo", "Polog nakažite v {days} delovnih dneh. Kopirajte celoten namen plačila.", "Rezervacija je potrjena, ko prejmete hotelski vavčer.", "Odprite ponudbo za navodila za nakazilo."],
  et: ["Kontoomanik", "Pank", "Makse selgitus", "Broneeringu number", "Broneeringu ettemaks", "Tasuge ettemaks {days} tööpäeva jooksul. Kopeerige makse selgitus tervikuna.", "Broneering kinnitatakse, kui saate hotellilt vautšeri.", "Avage pakkumine, et näha maksejuhiseid."],
  lv: ["Konta īpašnieks", "Banka", "Maksājuma mērķis", "Rezervācijas numurs", "Rezervācijas depozīts", "Pārskaitiet depozītu {days} darbdienu laikā. Nokopējiet pilnu maksājuma mērķi.", "Rezervācija ir apstiprināta, kad saņemat viesnīcas kuponu.", "Atveriet piedāvājumu, lai skatītu pārskaitījuma norādes."],
  lt: ["Sąskaitos savininkas", "Bankas", "Mokėjimo paskirtis", "Rezervacijos numeris", "Rezervacijos avansas", "Perveskite avansą per {days} darbo dienas. Nukopijuokite visą mokėjimo paskirtį.", "Rezervacija patvirtinama gavus viešbučio kuponą.", "Atidarykite pasiūlymą, kad pamatytumėte pavedimo instrukcijas."],
  be: ["Атрымальнік", "Банк", "Прызначэнне плацяжу", "Нумар браніравання", "Задатак за браніраванне", "Унясіце задатак на працягу {days} працоўных дзён. Скапіруйце поўнае прызначэнне плацяжу.", "Браніраванне пацвярджаецца пасля атрымання ваўчара ад гатэля.", "Адкрыйце прапанову, каб паглядзець рэквізіты пераводу."],
  tr: ["Hesap sahibi", "Banka", "Havale açıklaması", "Rezervasyon numarası", "Rezervasyon kaporası", "Kaporayı {days} iş günü içinde gönderin. Açıklamanın tamamını havaleye kopyalayın.", "Otel rezervasyon belgenizi gönderdiğinde rezervasyonunuz kesinleşir.", "Havale talimatlarını görmek için teklifi açın."],
};

export function bankTransferPageIntroduction(language: TemplateLanguage) {
  return translations[language][7];
}

const copyMessages: Record<TemplateLanguage, readonly [action: string, success: string, failure: string]> = {
  en: ["Copy {field}", "{field} copied successfully", "Copy this value manually."],
  it: ["Copia {field}", "{field} copiato correttamente", "Copia il valore manualmente."],
  fr: ["Copier {field}", "{field} copié avec succès", "Copiez cette valeur manuellement."],
  de: ["{field} kopieren", "{field} erfolgreich kopiert", "Kopieren Sie diesen Wert manuell."],
  es: ["Copiar {field}", "{field} copiado correctamente", "Copie este valor manualmente."],
  pt: ["Copiar {field}", "{field} copiado com sucesso", "Copie este valor manualmente."],
  nl: ["{field} kopiëren", "{field} is gekopieerd", "Kopieer deze waarde handmatig."],
  pl: ["Kopiuj: {field}", "Skopiowano: {field}", "Skopiuj tę wartość ręcznie."],
  uk: ["Копіювати: {field}", "Скопійовано: {field}", "Скопіюйте це значення вручну."],
  ru: ["Копировать: {field}", "Скопировано: {field}", "Скопируйте это значение вручную."],
  ro: ["Copiază: {field}", "{field} a fost copiat cu succes", "Copiază manual această valoare."],
  cs: ["Zkopírovat: {field}", "Zkopírováno: {field}", "Zkopírujte tuto hodnotu ručně."],
  el: ["Αντιγραφή: {field}", "Επιτυχής αντιγραφή: {field}", "Αντιγράψτε την τιμή χειροκίνητα."],
  hu: ["Másolás: {field}", "Sikeres másolás: {field}", "Másolja ki kézzel ezt az értéket."],
  sv: ["Kopiera {field}", "{field} har kopierats", "Kopiera värdet manuellt."],
  da: ["Kopiér {field}", "{field} er kopieret", "Kopiér værdien manuelt."],
  no: ["Kopier {field}", "{field} er kopiert", "Kopier verdien manuelt."],
  fi: ["Kopioi: {field}", "Kopioitu: {field}", "Kopioi arvo manuaalisesti."],
  bg: ["Копирай: {field}", "Копирано: {field}", "Копирайте стойността ръчно."],
  hr: ["Kopiraj: {field}", "Kopirano: {field}", "Kopirajte ovu vrijednost ručno."],
  sr: ["Kopiraj: {field}", "Kopirano: {field}", "Kopirajte ovu vrednost ručno."],
  sk: ["Kopírovať: {field}", "Skopírované: {field}", "Skopírujte túto hodnotu ručne."],
  sl: ["Kopiraj: {field}", "Kopirano: {field}", "Kopirajte to vrednost ročno."],
  et: ["Kopeeri: {field}", "Kopeeritud: {field}", "Kopeeri see väärtus käsitsi."],
  lv: ["Kopēt: {field}", "Nokopēts: {field}", "Nokopējiet šo vērtību manuāli."],
  lt: ["Kopijuoti: {field}", "Nukopijuota: {field}", "Nukopijuokite šią reikšmę rankiniu būdu."],
  be: ["Капіяваць: {field}", "Скапіявана: {field}", "Скапіруйце гэта значэнне ўручную."],
  tr: ["Kopyala: {field}", "{field} başarıyla kopyalandı", "Bu değeri elle kopyalayın."],
};

const copyIcon = '<svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2"/></svg>';

export function renderBankTransferDetails(settings: BankTransferSettings, details: {
  reservationNumber?: string; amountCents: number; currency: string; depositPercent?: number | undefined; readOnly?: boolean;
  proposal?: { option: number };
}, language: TemplateLanguage) {
  const [beneficiary, bank, reference, number, prefix, deadline, confirmation] = translations[language];
  const [copyAction, copySuccess, copyFailure] = copyMessages[language];
  const { reservationNumber } = details;
  const suffix = details.proposal ? `-${details.proposal.option}` : "";
  const amount = formatMoney(details.amountCents, language, details.currency);
  const percent = details.depositPercent === undefined ? "" : ` (${formatDepositPercent(details.depositPercent, language)})`;
  const rows = [
    [copyFor(language).deposit, reservationNumber && amount + percent],
    [beneficiary, settings.beneficiary],
    ["IBAN", settings.iban.replace(/.{4}(?=.)/g, "$& ")],
    ["BIC / SWIFT", settings.bic],
    [bank, settings.bank],
    [number, reservationNumber],
    [reference, reservationNumber && `${settings.referencePrefix || prefix} ${reservationNumber}`],
  ] as const;
  return `<section class="bank-transfer-details" aria-labelledby="bank-transfer-title${suffix}">
    <h3 id="bank-transfer-title${suffix}">${escapeHtml(guestPaymentCopy(language).bank)}</h3>
    ${reservationNumber ? `<p>${escapeHtml(deadline.replace("{days}", String(settings.businessDays)))}</p>` : ""}
    <dl>${rows.flatMap(([label, value], index) => {
      if (!value) return [];
      const displayedValue = escapeHtml(value);
      const valueId = `bank-transfer-value-${index}${suffix}`;
      const copyButton = `<button class="bank-transfer-copy" type="button" aria-label="${escapeHtml(copyAction.replace("{field}", label))}" aria-describedby="${valueId}" data-copy-success="${escapeHtml(copySuccess.replace("{field}", label))}"><span id="${valueId}" data-bank-value>${displayedValue}</span>${copyIcon}</button>`;
      return [`<div><dt>${escapeHtml(label)}</dt><dd>${details.readOnly ? displayedValue : copyButton}</dd></div>`];
    }).join("")}</dl>
    ${reservationNumber ? `<p>${escapeHtml(confirmation)}</p>` : ""}
    ${details.readOnly ? "" : `<p class="bank-transfer-toast" role="status" aria-atomic="true" data-copy-failure="${escapeHtml(copyFailure)}"></p>`}
  </section>`;
}
