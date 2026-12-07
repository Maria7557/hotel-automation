import { guestEmailLanguageFor, type TemplateLanguage } from "@hotel/contracts";
import { copyFor, formatMoney } from "./content.js";
import { renderGuestEmailLayout, renderGuestEmailText } from "./guest-email-layout.js";
import type { HotelEmailProfile } from "./hotel-email-footer.js";
import { escapeHtml, requirePublicOfferUrl, safeHeaderText } from "./security.js";

type ConfirmationCopy = readonly [
  heading: string, method: string, voucher: string, offerAction: string, paymentAction: string,
];

const confirmations: Record<TemplateLanguage, ConfirmationCopy> = {
  en: ["Payment method chosen successfully!", "Payment method chosen", "An email will be sent to you with the confirmation voucher.", "See my offer", "See payment methods"],
  it: ["Metodo di pagamento selezionato con successo!", "Metodo di pagamento scelto", "Riceverai il voucher di conferma via email.", "Vedi la mia offerta", "Vedi i metodi di pagamento"],
  fr: ["Mode de paiement sélectionné avec succès !", "Mode de paiement choisi", "Vous recevrez votre bon de confirmation par e-mail.", "Voir mon offre", "Voir les modes de paiement"],
  de: ["Zahlungsart erfolgreich ausgewählt!", "Gewählte Zahlungsart", "Sie erhalten Ihren Bestätigungsgutschein per E-Mail.", "Mein Angebot ansehen", "Zahlungsarten ansehen"],
  es: ["¡Método de pago seleccionado correctamente!", "Método de pago elegido", "Recibirá el bono de confirmación por correo electrónico.", "Ver mi oferta", "Ver métodos de pago"],
  pt: ["Método de pagamento selecionado com sucesso!", "Método de pagamento escolhido", "Receberá o voucher de confirmação por e-mail.", "Ver a minha oferta", "Ver métodos de pagamento"],
  nl: ["Betaalmethode succesvol gekozen!", "Gekozen betaalmethode", "U ontvangt uw bevestigingsvoucher per e-mail.", "Mijn aanbod bekijken", "Betaalmethoden bekijken"],
  pl: ["Metoda płatności została wybrana!", "Wybrana metoda płatności", "Voucher potwierdzający otrzymają Państwo e-mailem.", "Zobacz moją ofertę", "Zobacz metody płatności"],
  uk: ["Спосіб оплати успішно вибрано!", "Вибраний спосіб оплати", "Ви отримаєте ваучер-підтвердження електронною поштою.", "Переглянути мою пропозицію", "Переглянути способи оплати"],
  ru: ["Способ оплаты успешно выбран!", "Выбранный способ оплаты", "Ваучер с подтверждением будет отправлен вам по электронной почте.", "Посмотреть моё предложение", "Посмотреть способы оплаты"],
  ro: ["Metoda de plată a fost selectată cu succes!", "Metoda de plată aleasă", "Veți primi voucherul de confirmare prin e-mail.", "Vezi oferta mea", "Vezi metodele de plată"],
  cs: ["Způsob platby byl úspěšně vybrán!", "Vybraný způsob platby", "Potvrzovací poukaz vám zašleme e-mailem.", "Zobrazit mou nabídku", "Zobrazit způsoby platby"],
  el: ["Ο τρόπος πληρωμής επιλέχθηκε επιτυχώς!", "Επιλεγμένος τρόπος πληρωμής", "Θα λάβετε το κουπόνι επιβεβαίωσης μέσω e-mail.", "Δείτε την προσφορά μου", "Δείτε τους τρόπους πληρωμής"],
  hu: ["A fizetési mód kiválasztása sikeres!", "Kiválasztott fizetési mód", "A visszaigazoló vouchert e-mailben kapja meg.", "Ajánlatom megtekintése", "Fizetési módok megtekintése"],
  sv: ["Betalningsmetoden har valts!", "Vald betalningsmetod", "Du får din bekräftelsevoucher via e-post.", "Visa mitt erbjudande", "Visa betalningsmetoder"],
  da: ["Betalingsmetoden er valgt!", "Valgt betalingsmetode", "Du modtager din bekræftelsesvoucher via e-mail.", "Se mit tilbud", "Se betalingsmetoder"],
  no: ["Betalingsmåten er valgt!", "Valgt betalingsmåte", "Du får en bekreftelsesvoucher på e-post.", "Se mitt tilbud", "Se betalingsmåter"],
  fi: ["Maksutapa valittu onnistuneesti!", "Valittu maksutapa", "Saat vahvistuskupongin sähköpostitse.", "Katso tarjoukseni", "Katso maksutavat"],
  bg: ["Начинът на плащане е избран успешно!", "Избран начин на плащане", "Ще получите ваучера за потвърждение по имейл.", "Вижте моята оферта", "Вижте начините за плащане"],
  hr: ["Način plaćanja uspješno je odabran!", "Odabrani način plaćanja", "Potvrdni vaučer primit ćete e-poštom.", "Pogledajte moju ponudu", "Pogledajte načine plaćanja"],
  sr: ["Način plaćanja je uspešno izabran!", "Izabrani način plaćanja", "Potvrdni vaučer dobićete imejlom.", "Pogledajte moju ponudu", "Pogledajte načine plaćanja"],
  sk: ["Spôsob platby bol úspešne vybraný!", "Vybraný spôsob platby", "Potvrdzujúci poukaz dostanete e-mailom.", "Zobraziť moju ponuku", "Zobraziť spôsoby platby"],
  sl: ["Način plačila je bil uspešno izbran!", "Izbrani način plačila", "Potrditveni kupon boste prejeli po e-pošti.", "Oglejte si mojo ponudbo", "Oglejte si načine plačila"],
  et: ["Makseviis on valitud!", "Valitud makseviis", "Saate kinnituskupongi e-postiga.", "Vaata minu pakkumist", "Vaata makseviise"],
  lv: ["Maksājuma veids ir veiksmīgi izvēlēts!", "Izvēlētais maksājuma veids", "Apstiprinājuma kuponu saņemsiet e-pastā.", "Skatīt manu piedāvājumu", "Skatīt maksājuma veidus"],
  lt: ["Mokėjimo būdas sėkmingai pasirinktas!", "Pasirinktas mokėjimo būdas", "Patvirtinimo kuponą gausite el. paštu.", "Peržiūrėti mano pasiūlymą", "Peržiūrėti mokėjimo būdus"],
  be: ["Спосаб аплаты паспяхова выбраны!", "Выбраны спосаб аплаты", "Ваучар з пацвярджэннем прыйдзе вам па электроннай пошце.", "Паглядзець маю прапанову", "Паглядзець спосабы аплаты"],
  tr: ["Ödeme yöntemi başarıyla seçildi!", "Seçilen ödeme yöntemi", "Onay belgeniz size e-postayla gönderilecektir.", "Teklifimi gör", "Ödeme yöntemlerini gör"],
};

export function renderBankTransferConfirmation(input: {
  hotel: HotelEmailProfile & { logoUrl?: string | null };
  guestName?: string;
  reservationNumber?: string;
  locale?: string;
  amountCents?: number;
  currency?: string;
  offerUrl?: string | undefined;
  paymentUrl?: string;
}) {
  const language = guestEmailLanguageFor(input.locale);
  const [heading, method, voucher, offerAction, paymentAction] = confirmations[language];
  const copy = copyFor(language);
  const greeting = language === "en" ? (name: string) => `Dear ${name},` : copy.greeting;
  const namePlaceholder = "{{guest_name}}";
  const methodName = "Bonifico";
  const introduction = `${greeting(input.guestName ?? "")}\n${method}: ${methodName}\n\n${voucher}`;
  const greetingHtml = escapeHtml(greeting(namePlaceholder)).replace(namePlaceholder, () => `<strong>${escapeHtml(input.guestName ?? "")}</strong>`);
  const introductionHtml = `${greetingHtml}<br>${escapeHtml(method)}: <strong>${methodName}</strong><br><br>${escapeHtml(voucher)}`;
  const offerUrl = input.offerUrl === undefined ? undefined : requirePublicOfferUrl(input.offerUrl);
  const paymentUrl = offerUrl ?? (input.paymentUrl === undefined ? undefined : requirePublicOfferUrl(input.paymentUrl));
  const actions = [
    ...(offerUrl ? [{ label: offerAction, url: offerUrl }]
      : input.paymentUrl === undefined ? [{ label: offerAction }] : []),
    { label: paymentAction, url: paymentUrl },
  ];
  const deposit = input.amountCents === undefined ? "" : formatMoney(input.amountCents, language, input.currency);
  const details = `${copy.deposit}: ${deposit}${input.reservationNumber ? ` · #${input.reservationNumber}` : ""}`.trimEnd();
  const subject = safeHeaderText(`${heading} — ${input.hotel.name}`);
  return {
    subject,
    text: renderGuestEmailText({ language, hotel: input.hotel, introduction, actions, details }),
    html: renderGuestEmailLayout({
      language, title: subject, heading, hotel: input.hotel, introductionHtml, actions,
      detailsHtml: `        <p style="margin:0;font-size:16px;line-height:24px">${escapeHtml(details)}</p>`,
    }),
  };
}
