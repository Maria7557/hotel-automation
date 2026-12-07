import { guestEmailLanguageFor, type TemplateLanguage } from "@hotel/contracts";

type Copy = readonly [
  bank: string, followUp: string, requested: string, paid: string, pending: string, paypalUnavailable: string,
];

const copy: Record<TemplateLanguage, Copy> = {
  en: ["Bank transfer", "The hotel will contact you with payment instructions.", "Request sent to the hotel.", "Deposit paid", "PayPal is confirming your payment. Check back shortly.", "PayPal is unavailable. Try again or choose another method."],
  it: ["Bonifico bancario", "L’hotel ti contatterà con le istruzioni per il pagamento.", "Richiesta inviata all’hotel.", "Acconto pagato", "PayPal sta confermando il pagamento. Riprova tra poco.", "PayPal non è disponibile. Riprova o scegli un altro metodo."],
  fr: ["Virement bancaire", "L’hôtel vous contactera avec les instructions de paiement.", "Demande envoyée à l’hôtel.", "Acompte payé", "PayPal confirme votre paiement. Revenez dans un instant.", "PayPal est indisponible. Réessayez ou choisissez un autre moyen."],
  de: ["Banküberweisung", "Das Hotel meldet sich mit den Zahlungsanweisungen bei Ihnen.", "Anfrage an das Hotel gesendet.", "Anzahlung bezahlt", "PayPal bestätigt gerade Ihre Zahlung. Schauen Sie in Kürze erneut nach.", "PayPal ist nicht verfügbar. Versuchen Sie es erneut oder wählen Sie eine andere Zahlungsart."],
  es: ["Transferencia bancaria", "El hotel le enviará las instrucciones de pago.", "Solicitud enviada al hotel.", "Depósito pagado", "PayPal está confirmando el pago. Vuelva a consultar en breve.", "PayPal no está disponible. Inténtelo de nuevo o elija otro método."],
  pt: ["Transferência bancária", "O hotel entrará em contacto para enviar as instruções de pagamento.", "Pedido enviado ao hotel.", "Depósito pago", "O PayPal está a confirmar o pagamento. Volte a consultar dentro de instantes.", "O PayPal está indisponível. Tente novamente ou escolha outro método."],
  nl: ["Bankoverschrijving", "Het hotel stuurt u de betaalinstructies.", "Verzoek verzonden naar het hotel.", "Aanbetaling betaald", "PayPal bevestigt uw betaling. Kijk over enkele ogenblikken opnieuw.", "PayPal is niet beschikbaar. Probeer het opnieuw of kies een andere methode."],
  pl: ["Przelew bankowy", "Hotel skontaktuje się z Państwem i przekaże instrukcje płatności.", "Prośba wysłana do hotelu.", "Zaliczka opłacona", "PayPal potwierdza płatność. Prosimy sprawdzić ponownie za chwilę.", "PayPal jest niedostępny. Spróbuj ponownie lub wybierz inną metodę."],
  uk: ["Банківський переказ", "Готель зв’яжеться з вами та надасть інструкції з оплати.", "Запит надіслано готелю.", "Завдаток сплачено", "PayPal підтверджує оплату. Перевірте трохи пізніше.", "PayPal недоступний. Спробуйте ще раз або оберіть інший спосіб."],
  ru: ["Банковский перевод", "Отель свяжется с вами и пришлёт инструкции по оплате.", "Запрос отправлен в отель.", "Предоплата внесена", "PayPal подтверждает оплату. Проверьте немного позже.", "PayPal недоступен. Повторите попытку или выберите другой способ."],
  ro: ["Transfer bancar", "Hotelul vă va contacta pentru a vă transmite instrucțiunile de plată.", "Solicitare trimisă hotelului.", "Avans achitat", "PayPal confirmă plata. Verificați din nou în scurt timp.", "PayPal nu este disponibil. Încercați din nou sau alegeți altă metodă."],
  cs: ["Bankovní převod", "Hotel vás bude kontaktovat s pokyny k platbě.", "Žádost byla odeslána hotelu.", "Záloha zaplacena", "PayPal potvrzuje platbu. Zkuste to znovu za chvíli.", "PayPal není k dispozici. Zkuste to znovu nebo zvolte jiný způsob."],
  el: ["Τραπεζική μεταφορά", "Το ξενοδοχείο θα επικοινωνήσει μαζί σας με οδηγίες πληρωμής.", "Το αίτημα στάλθηκε στο ξενοδοχείο.", "Η προκαταβολή πληρώθηκε", "Το PayPal επιβεβαιώνει την πληρωμή. Ελέγξτε ξανά σε λίγο.", "Το PayPal δεν είναι διαθέσιμο. Δοκιμάστε ξανά ή επιλέξτε άλλη μέθοδο."],
  hu: ["Banki átutalás", "A szálloda felveszi Önnel a kapcsolatot a fizetési útmutatóval.", "A kérést elküldtük a szállodának.", "Előleg befizetve", "A PayPal megerősíti a fizetést. Nézzen vissza hamarosan.", "A PayPal nem érhető el. Próbálkozzon újra, vagy válasszon másik fizetési módot."],
  sv: ["Banköverföring", "Hotellet kontaktar dig med betalningsinstruktioner.", "Förfrågan har skickats till hotellet.", "Handpenningen är betald", "PayPal bekräftar din betalning. Försök igen om en stund.", "PayPal är inte tillgängligt. Försök igen eller välj en annan metod."],
  da: ["Bankoverførsel", "Hotellet kontakter dig med betalingsoplysninger.", "Anmodningen er sendt til hotellet.", "Depositum betalt", "PayPal er ved at bekræfte din betaling. Prøv igen om lidt.", "PayPal er ikke tilgængelig. Prøv igen eller vælg en anden metode."],
  no: ["Bankoverføring", "Hotellet kontakter deg med betalingsinstruksjoner.", "Forespørselen er sendt til hotellet.", "Depositum betalt", "PayPal bekrefter betalingen din. Sjekk igjen om litt.", "PayPal er utilgjengelig. Prøv igjen eller velg en annen metode."],
  fi: ["Pankkisiirto", "Hotelli ottaa sinuun yhteyttä ja lähettää maksuohjeet.", "Pyyntö lähetettiin hotellille.", "Ennakkomaksu maksettu", "PayPal vahvistaa maksuasi. Tarkista tilanne hetken kuluttua.", "PayPal ei ole käytettävissä. Yritä uudelleen tai valitse toinen maksutapa."],
  bg: ["Банков превод", "Хотелът ще се свърже с вас с инструкции за плащане.", "Заявката е изпратена до хотела.", "Депозитът е платен", "PayPal потвърждава плащането. Проверете отново след малко.", "PayPal не е наличен. Опитайте отново или изберете друг метод."],
  hr: ["Bankovna doznaka", "Hotel će vas kontaktirati s uputama za plaćanje.", "Zahtjev je poslan hotelu.", "Predujam je plaćen", "PayPal potvrđuje uplatu. Provjerite ponovno uskoro.", "PayPal nije dostupan. Pokušajte ponovno ili odaberite drugi način."],
  sr: ["Bankovni transfer", "Hotel će vas kontaktirati sa uputstvima za plaćanje.", "Zahtev je poslat hotelu.", "Avans je uplaćen", "PayPal potvrđuje uplatu. Proverite ponovo uskoro.", "PayPal nije dostupan. Pokušajte ponovo ili izaberite drugi način."],
  sk: ["Bankový prevod", "Hotel vás bude kontaktovať s pokynmi k platbe.", "Žiadosť bola odoslaná hotelu.", "Záloha bola zaplatená", "PayPal potvrdzuje platbu. Skontrolujte ju o chvíľu.", "PayPal nie je k dispozícii. Skúste znova alebo zvoľte iný spôsob."],
  sl: ["Bančno nakazilo", "Hotel vam bo poslal navodila za plačilo.", "Zahteva je bila poslana hotelu.", "Polog je plačan", "PayPal potrjuje plačilo. Preverite znova čez trenutek.", "PayPal ni na voljo. Poskusite znova ali izberite drug način."],
  et: ["Pangaülekanne", "Hotell võtab teiega ühendust ja saadab maksejuhised.", "Taotlus saadeti hotellile.", "Ettemaks tasutud", "PayPal kinnitab makset. Vaadake veidi hiljem uuesti.", "PayPal pole saadaval. Proovige uuesti või valige muu viis."],
  lv: ["Bankas pārskaitījums", "Viesnīca ar jums sazināsies un nosūtīs maksājuma norādījumus.", "Pieprasījums nosūtīts viesnīcai.", "Depozīts samaksāts", "PayPal apstiprina maksājumu. Pārbaudiet vēlreiz pēc brīža.", "PayPal nav pieejams. Mēģiniet vēlreiz vai izvēlieties citu metodi."],
  lt: ["Banko pavedimas", "Viešbutis susisieks su jumis ir pateiks mokėjimo nurodymus.", "Prašymas išsiųstas viešbučiui.", "Avansas sumokėtas", "PayPal patvirtina mokėjimą. Patikrinkite po kurio laiko.", "PayPal nepasiekiama. Bandykite dar kartą arba pasirinkite kitą būdą."],
  be: ["Банкаўскі перавод", "Гатэль звяжацца з вамі і дашле інструкцыі па аплаце.", "Запыт адпраўлены ў гатэль.", "Перадаплата ўнесена", "PayPal пацвярджае аплату. Праверце пазней.", "PayPal недаступны. Паспрабуйце зноў або выберыце іншы спосаб."],
  tr: ["Banka havalesi", "Otel ödeme talimatları için sizinle iletişime geçecek.", "Talep otele gönderildi.", "Depozito ödendi", "PayPal ödemenizi onaylıyor. Biraz sonra tekrar kontrol edin.", "PayPal kullanılamıyor. Tekrar deneyin veya başka bir yöntem seçin."],
};

const payDeposit: Record<TemplateLanguage, string> = {
  en: "Pay deposit", it: "Paga la caparra", fr: "Payer l’acompte", de: "Anzahlung leisten",
  es: "Pagar el depósito", pt: "Pagar o depósito", nl: "Aanbetaling betalen", pl: "Opłać zaliczkę",
  uk: "Сплатити завдаток", ru: "Внести предоплату", ro: "Plătește avansul", cs: "Zaplatit zálohu",
  el: "Πληρώστε την προκαταβολή", hu: "Előleg befizetése", sv: "Betala handpenningen", da: "Betal depositum",
  no: "Betal depositum", fi: "Maksa ennakkomaksu", bg: "Платете депозита", hr: "Plati predujam",
  sr: "Uplati avans", sk: "Zaplatiť zálohu", sl: "Plačaj polog", et: "Tasu ettemaks",
  lv: "Samaksāt depozītu", lt: "Sumokėti avansą", be: "Унесці перадаплату", tr: "Depozitoyu öde",
};

export function guestPaymentCopy(locale?: string) {
  const language = guestEmailLanguageFor(locale);
  const [bank, followUp, requested, paid, pending, paypalUnavailable] = copy[language];
  return { language, bank, followUp, requested, paid, pending, paypalUnavailable, payDeposit: payDeposit[language] };
}
