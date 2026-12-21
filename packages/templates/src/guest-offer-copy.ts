import type { TemplateLanguage } from "@hotel/contracts";
import { confirmationCopyFor } from "./inquiry-confirmation-copy.js";

type AdditionalLanguage = Exclude<TemplateLanguage, "en" | "it">;
type OfferCopy = {
  message: readonly [title: string, greeting: string, intro: string, link: string, closing: string];
  stay: readonly [stay: string, nights: string, guests: string, total: string];
  prices: readonly [
    breakdown: string, room: string, subtotal: string, perNight: string, additionalAdults: string, additionalChildren: string,
    adultBoard: string, childBoard: string, accommodation: string, extras: string, discount: string, deposit: string, cancellation: string,
  ];
  dueAtCheckIn: string;
  board: readonly [breakfast: string, half: string, full: string, roomOnly: string, needsConfirmation: string];
  extras: readonly [perStay: string, perGuest: string, perGuestPerNight: string];
};

const translations: Record<AdditionalLanguage, OfferCopy> = {
  fr: {
    dueAtCheckIn: "À régler le jour de l’arrivée",
    message: ["Proposition de séjour", "Bonjour {name},", "Nous avons préparé votre proposition de séjour personnalisée.", "Voir votre proposition", "Nous serons ravis de vous accueillir."],
    stay: ["Séjour", "Nuits", "Voyageurs", "Total du séjour"],
    prices: ["Détail du prix", "Chambre", "Sous-total", "par nuit", "Adultes supplémentaires", "Enfants supplémentaires", "Supplément repas adultes", "Supplément repas enfants", "Hébergement et repas", "Suppléments", "Réduction", "Acompte", "Conditions d’annulation"],
    board: ["Nuit et petit-déjeuner", "Demi-pension", "Pension complète", "Chambre seule", "à confirmer"],
    extras: ["une fois par séjour", "par personne", "par personne et par nuit"],
  },
  de: {
    dueAtCheckIn: "Beim Check-in zu zahlen",
    message: ["Angebot für Ihren Aufenthalt", "Guten Tag {name},", "Wir haben ein persönliches Angebot für Ihren Aufenthalt vorbereitet.", "Ihr Angebot ansehen", "Wir freuen uns darauf, Sie bei uns zu begrüßen."],
    stay: ["Aufenthalt", "Nächte", "Gäste", "Gesamtpreis des Aufenthalts"],
    prices: ["Preisaufstellung", "Zimmer", "Zwischensumme", "pro Nacht", "Weitere Erwachsene", "Weitere Kinder", "Verpflegungszuschlag für Erwachsene", "Verpflegungszuschlag für Kinder", "Unterkunft und Verpflegung", "Zusatzleistungen", "Rabatt", "Anzahlung", "Stornierungsbedingungen"],
    board: ["Übernachtung mit Frühstück", "Halbpension", "Vollpension", "Nur Übernachtung", "noch zu bestätigen"],
    extras: ["einmal pro Aufenthalt", "pro Person", "pro Person und Nacht"],
  },
  es: {
    dueAtCheckIn: "A pagar al registrarse",
    message: ["Propuesta de estancia", "Hola, {name}:", "Hemos preparado una propuesta de estancia personalizada para usted.", "Ver su propuesta", "Esperamos darle la bienvenida."],
    stay: ["Estancia", "Noches", "Huéspedes", "Total de la estancia"],
    prices: ["Desglose del precio", "Habitación", "Subtotal", "por noche", "Adultos adicionales", "Niños adicionales", "Suplemento de comidas para adultos", "Suplemento de comidas para niños", "Alojamiento y comidas", "Extras", "Descuento", "Depósito", "Política de cancelación"],
    board: ["Alojamiento y desayuno", "Media pensión", "Pensión completa", "Solo alojamiento", "por confirmar"],
    extras: ["una vez por estancia", "por persona", "por persona y noche"],
  },
  pt: {
    dueAtCheckIn: "A pagar no check-in",
    message: ["Proposta de estadia", "Olá, {name},", "Preparámos uma proposta personalizada para a sua estadia.", "Ver a sua proposta", "Esperamos recebê-lo em breve."],
    stay: ["Estadia", "Noites", "Hóspedes", "Total da estadia"],
    prices: ["Discriminação do preço", "Quarto", "Subtotal", "por noite", "Adultos adicionais", "Crianças adicionais", "Suplemento de refeições para adultos", "Suplemento de refeições para crianças", "Alojamento e refeições", "Extras", "Desconto", "Sinal", "Política de cancelamento"],
    board: ["Alojamento e pequeno-almoço", "Meia pensão", "Pensão completa", "Apenas alojamento", "por confirmar"],
    extras: ["uma vez por estadia", "por pessoa", "por pessoa e por noite"],
  },
  nl: {
    dueAtCheckIn: "Te betalen bij het inchecken",
    message: ["Voorstel voor uw verblijf", "Beste {name},", "We hebben een persoonlijk voorstel voor uw verblijf opgesteld.", "Bekijk uw voorstel", "We verwelkomen u graag."],
    stay: ["Verblijf", "Nachten", "Gasten", "Totaal voor het verblijf"],
    prices: ["Prijsoverzicht", "Kamer", "Subtotaal", "per nacht", "Extra volwassenen", "Extra kinderen", "Maaltijdtoeslag voor volwassenen", "Maaltijdtoeslag voor kinderen", "Verblijf en maaltijden", "Extra’s", "Korting", "Aanbetaling", "Annuleringsvoorwaarden"],
    board: ["Logies en ontbijt", "Halfpension", "Volpension", "Alleen logies", "nog te bevestigen"],
    extras: ["eenmalig per verblijf", "per persoon", "per persoon per nacht"],
  },
  pl: {
    dueAtCheckIn: "Do zapłaty przy zameldowaniu",
    message: ["Oferta pobytu", "Dzień dobry, {name}!", "Przygotowaliśmy dla Państwa indywidualną ofertę pobytu.", "Zobacz ofertę", "Z przyjemnością Państwa ugościmy."],
    stay: ["Pobyt", "Noce", "Goście", "Łączna cena pobytu"],
    prices: ["Szczegóły ceny", "Pokój", "Suma częściowa", "za noc", "Dodatkowi dorośli", "Dodatkowe dzieci", "Dopłata za wyżywienie dorosłych", "Dopłata za wyżywienie dzieci", "Zakwaterowanie i wyżywienie", "Usługi dodatkowe", "Rabat", "Zaliczka", "Zasady anulowania"],
    board: ["Nocleg ze śniadaniem", "Śniadanie i obiadokolacja", "Pełne wyżywienie", "Sam nocleg", "do potwierdzenia"],
    extras: ["raz za pobyt", "za osobę", "za osobę za noc"],
  },
  uk: {
    dueAtCheckIn: "До сплати під час заселення",
    message: ["Пропозиція проживання", "Вітаємо, {name}!", "Ми підготували для вас індивідуальну пропозицію проживання.", "Переглянути пропозицію", "Будемо раді вітати вас у нашому готелі."],
    stay: ["Проживання", "Ночі", "Гості", "Загальна вартість проживання"],
    prices: ["Розрахунок вартості", "Номер", "Проміжний підсумок", "за ніч", "Додаткові дорослі", "Додаткові діти", "Доплата за харчування дорослих", "Доплата за харчування дітей", "Проживання та харчування", "Додаткові послуги", "Знижка", "Передоплата", "Умови скасування"],
    board: ["Проживання зі сніданком", "Напівпансіон", "Повний пансіон", "Лише проживання", "потребує підтвердження"],
    extras: ["одноразово за проживання", "з особи", "з особи за ніч"],
  },
  ru: {
    dueAtCheckIn: "К оплате при заселении",
    message: ["Предложение проживания", "Здравствуйте, {name}!", "Мы подготовили для вас индивидуальное предложение проживания.", "Посмотреть предложение", "Будем рады видеть вас в нашем отеле."],
    stay: ["Проживание", "Ночи", "Гости", "Общая стоимость проживания"],
    prices: ["Расчёт стоимости", "Номер", "Промежуточный итог", "за ночь", "Дополнительные взрослые", "Дополнительные дети", "Доплата за питание взрослых", "Доплата за питание детей", "Проживание и питание", "Дополнительные услуги", "Скидка", "Предоплата", "Условия отмены"],
    board: ["Проживание с завтраком", "Полупансион", "Полный пансион", "Только проживание", "требуется подтверждение"],
    extras: ["один раз за проживание", "с человека", "с человека за ночь"],
  },
  ro: {
    dueAtCheckIn: "De achitat la sosire",
    message: ["Ofertă de sejur", "Bună ziua, {name}!", "Am pregătit o ofertă personalizată pentru sejurul dumneavoastră.", "Vedeți oferta", "Așteptăm cu drag să vă întâmpinăm."],
    stay: ["Sejur", "Nopți", "Oaspeți", "Total sejur"],
    prices: ["Detalierea prețului", "Cameră", "Subtotal", "pe noapte", "Adulți suplimentari", "Copii suplimentari", "Supliment de masă pentru adulți", "Supliment de masă pentru copii", "Cazare și masă", "Servicii suplimentare", "Reducere", "Avans", "Condiții de anulare"],
    board: ["Cazare cu mic dejun", "Demipensiune", "Pensiune completă", "Doar cazare", "de confirmat"],
    extras: ["o dată pe sejur", "de persoană", "de persoană pe noapte"],
  },
  cs: {
    dueAtCheckIn: "K úhradě při příjezdu",
    message: ["Nabídka pobytu", "Dobrý den, {name},", "Připravili jsme pro vás nabídku pobytu na míru.", "Zobrazit nabídku", "Těšíme se na vaši návštěvu."],
    stay: ["Pobyt", "Noci", "Hosté", "Celková cena pobytu"],
    prices: ["Rozpis ceny", "Pokoj", "Mezisoučet", "za noc", "Další dospělí", "Další děti", "Příplatek za stravování dospělých", "Příplatek za stravování dětí", "Ubytování a stravování", "Doplňkové služby", "Sleva", "Záloha", "Storno podmínky"],
    board: ["Ubytování se snídaní", "Polopenze", "Plná penze", "Pouze ubytování", "k potvrzení"],
    extras: ["jednou za pobyt", "za osobu", "za osobu a noc"],
  },
  el: {
    dueAtCheckIn: "Πληρωτέο κατά το check-in",
    message: ["Προσφορά διαμονής", "Γεια σας, {name}!", "Ετοιμάσαμε μια εξατομικευμένη προσφορά για τη διαμονή σας.", "Δείτε την προσφορά σας", "Ανυπομονούμε να σας υποδεχτούμε."],
    stay: ["Διαμονή", "Διανυκτερεύσεις", "Επισκέπτες", "Συνολικό κόστος διαμονής"],
    prices: ["Ανάλυση τιμής", "Δωμάτιο", "Μερικό σύνολο", "ανά διανυκτέρευση", "Επιπλέον ενήλικες", "Επιπλέον παιδιά", "Επιβάρυνση γευμάτων ενηλίκων", "Επιβάρυνση γευμάτων παιδιών", "Διαμονή και γεύματα", "Πρόσθετες υπηρεσίες", "Έκπτωση", "Προκαταβολή", "Πολιτική ακύρωσης"],
    board: ["Διαμονή με πρωινό", "Ημιδιατροφή", "Πλήρης διατροφή", "Μόνο διαμονή", "προς επιβεβαίωση"],
    extras: ["μία φορά ανά διαμονή", "ανά άτομο", "ανά άτομο και διανυκτέρευση"],
  },
  hu: {
    dueAtCheckIn: "Érkezéskor fizetendő",
    message: ["Szállásajánlat", "Üdvözöljük, {name}!", "Elkészítettük személyre szabott szállásajánlatát.", "Az ajánlat megtekintése", "Örömmel várjuk vendégeink között."],
    stay: ["Tartózkodás", "Éjszakák", "Vendégek", "A tartózkodás teljes ára"],
    prices: ["Árrészletezés", "Szoba", "Részösszeg", "éjszakánként", "További felnőttek", "További gyermekek", "Étkezési felár felnőtteknek", "Étkezési felár gyermekeknek", "Szállás és ellátás", "Kiegészítő szolgáltatások", "Kedvezmény", "Előleg", "Lemondási feltételek"],
    board: ["Szállás reggelivel", "Félpanzió", "Teljes ellátás", "Csak szállás", "megerősítésre vár"],
    extras: ["egyszer a tartózkodás során", "személyenként", "személyenként és éjszakánként"],
  },
  sv: {
    dueAtCheckIn: "Betalas vid incheckning",
    message: ["Erbjudande för din vistelse", "Hej {name}!", "Vi har tagit fram ett personligt erbjudande för din vistelse.", "Visa ditt erbjudande", "Vi ser fram emot att välkomna dig."],
    stay: ["Vistelse", "Nätter", "Gäster", "Totalt för vistelsen"],
    prices: ["Prisspecifikation", "Rum", "Delsumma", "per natt", "Extra vuxna", "Extra barn", "Måltidstillägg för vuxna", "Måltidstillägg för barn", "Boende och måltider", "Tillval", "Rabatt", "Handpenning", "Avbokningsvillkor"],
    board: ["Boende med frukost", "Halvpension", "Helpension", "Endast boende", "bekräftas senare"],
    extras: ["en gång per vistelse", "per person", "per person och natt"],
  },
  da: {
    dueAtCheckIn: "Betales ved indtjekning",
    message: ["Tilbud på dit ophold", "Hej {name}!", "Vi har udarbejdet et personligt tilbud på dit ophold.", "Se dit tilbud", "Vi glæder os til at byde dig velkommen."],
    stay: ["Ophold", "Nætter", "Gæster", "Samlet pris for opholdet"],
    prices: ["Prisoversigt", "Værelse", "Subtotal", "pr. nat", "Ekstra voksne", "Ekstra børn", "Måltidstillæg for voksne", "Måltidstillæg for børn", "Ophold og måltider", "Tilvalg", "Rabat", "Depositum", "Afbestillingsvilkår"],
    board: ["Overnatning med morgenmad", "Halvpension", "Helpension", "Kun overnatning", "afventer bekræftelse"],
    extras: ["én gang pr. ophold", "pr. person", "pr. person pr. nat"],
  },
  no: {
    dueAtCheckIn: "Betales ved innsjekking",
    message: ["Tilbud på oppholdet ditt", "Hei {name}!", "Vi har satt sammen et personlig tilbud for oppholdet ditt.", "Se tilbudet ditt", "Vi gleder oss til å ønske deg velkommen."],
    stay: ["Opphold", "Netter", "Gjester", "Totalpris for oppholdet"],
    prices: ["Prisoversikt", "Rom", "Delsum", "per natt", "Ekstra voksne", "Ekstra barn", "Måltidstillegg for voksne", "Måltidstillegg for barn", "Overnatting og måltider", "Tilvalg", "Rabatt", "Forskudd", "Avbestillingsvilkår"],
    board: ["Overnatting med frokost", "Halvpensjon", "Helpensjon", "Kun overnatting", "må bekreftes"],
    extras: ["én gang per opphold", "per person", "per person per natt"],
  },
  fi: {
    dueAtCheckIn: "Maksettava sisäänkirjautumisen yhteydessä",
    message: ["Majoitustarjous", "Hei {name}!", "Olemme laatineet sinulle henkilökohtaisen majoitustarjouksen.", "Katso tarjouksesi", "Odotamme innolla vierailuasi."],
    stay: ["Majoitus", "Yöt", "Vieraat", "Majoituksen kokonaishinta"],
    prices: ["Hintaerittely", "Huone", "Välisumma", "yöltä", "Lisäaikuiset", "Lisälapset", "Aterialisä aikuisille", "Aterialisä lapsille", "Majoitus ja ateriat", "Lisäpalvelut", "Alennus", "Ennakkomaksu", "Peruutusehdot"],
    board: ["Majoitus ja aamiainen", "Puolihoito", "Täysihoito", "Pelkkä majoitus", "vahvistetaan myöhemmin"],
    extras: ["kerran majoituksen aikana", "henkilöltä", "henkilöltä ja yöltä"],
  },
  bg: {
    dueAtCheckIn: "За плащане при настаняване",
    message: ["Оферта за престой", "Здравейте, {name}!", "Подготвихме персонализирана оферта за Вашия престой.", "Вижте офертата си", "Ще се радваме да Ви посрещнем."],
    stay: ["Престой", "Нощувки", "Гости", "Обща цена на престоя"],
    prices: ["Разбивка на цената", "Стая", "Междинна сума", "за нощувка", "Допълнителни възрастни", "Допълнителни деца", "Доплащане за храна за възрастни", "Доплащане за храна за деца", "Настаняване и храна", "Допълнителни услуги", "Отстъпка", "Капаро", "Условия за анулиране"],
    board: ["Нощувка със закуска", "Полупансион", "Пълен пансион", "Само нощувка", "предстои потвърждение"],
    extras: ["еднократно за престоя", "на човек", "на човек за нощувка"],
  },
  hr: {
    dueAtCheckIn: "Za platiti pri prijavi",
    message: ["Ponuda za boravak", "Dobar dan, {name}!", "Pripremili smo personaliziranu ponudu za vaš boravak.", "Pogledajte ponudu", "Radujemo se vašem dolasku."],
    stay: ["Boravak", "Noćenja", "Gosti", "Ukupna cijena boravka"],
    prices: ["Raščlamba cijene", "Soba", "Međuzbroj", "po noćenju", "Dodatne odrasle osobe", "Dodatna djeca", "Doplata za obroke za odrasle", "Doplata za obroke za djecu", "Smještaj i obroci", "Dodatne usluge", "Popust", "Predujam", "Uvjeti otkazivanja"],
    board: ["Noćenje s doručkom", "Polupansion", "Puni pansion", "Samo noćenje", "čeka potvrdu"],
    extras: ["jednokratno po boravku", "po osobi", "po osobi po noćenju"],
  },
  sr: {
    dueAtCheckIn: "За плаћање при пријави",
    message: ["Понуда за боравак", "Добар дан, {name}!", "Припремили смо персонализовану понуду за ваш боравак.", "Погледајте понуду", "Радујемо се вашем доласку."],
    stay: ["Боравак", "Ноћења", "Гости", "Укупна цена боравка"],
    prices: ["Преглед цене", "Соба", "Међузбир", "по ноћењу", "Додатне одрасле особе", "Додатна деца", "Доплата за оброке за одрасле", "Доплата за оброке за децу", "Смештај и оброци", "Додатне услуге", "Попуст", "Аванс", "Услови отказивања"],
    board: ["Ноћење са доручком", "Полупансион", "Пун пансион", "Само ноћење", "чека потврду"],
    extras: ["једном по боравку", "по особи", "по особи по ноћењу"],
  },
  sk: {
    dueAtCheckIn: "Na úhradu pri príchode",
    message: ["Ponuka pobytu", "Dobrý deň, {name},", "Pripravili sme pre vás ponuku pobytu na mieru.", "Zobraziť ponuku", "Tešíme sa na vašu návštevu."],
    stay: ["Pobyt", "Noci", "Hostia", "Celková cena pobytu"],
    prices: ["Rozpis ceny", "Izba", "Medzisúčet", "za noc", "Ďalší dospelí", "Ďalšie deti", "Príplatok za stravu dospelých", "Príplatok za stravu detí", "Ubytovanie a stravovanie", "Doplnkové služby", "Zľava", "Záloha", "Podmienky zrušenia"],
    board: ["Ubytovanie s raňajkami", "Polpenzia", "Plná penzia", "Len ubytovanie", "čaká na potvrdenie"],
    extras: ["raz za pobyt", "za osobu", "za osobu a noc"],
  },
  sl: {
    dueAtCheckIn: "Za plačilo ob prijavi",
    message: ["Ponudba za bivanje", "Pozdravljeni, {name}!", "Pripravili smo ponudbo, prilagojeno vašemu bivanju.", "Oglejte si ponudbo", "Veselimo se vašega obiska."],
    stay: ["Bivanje", "Nočitve", "Gostje", "Skupna cena bivanja"],
    prices: ["Razčlenitev cene", "Soba", "Vmesni seštevek", "na noč", "Dodatni odrasli", "Dodatni otroci", "Doplačilo za prehrano odraslih", "Doplačilo za prehrano otrok", "Nastanitev in prehrana", "Dodatne storitve", "Popust", "Predplačilo", "Pogoji odpovedi"],
    board: ["Nočitev z zajtrkom", "Polpenzion", "Polni penzion", "Samo nočitev", "potrebna je potrditev"],
    extras: ["enkrat na bivanje", "na osebo", "na osebo na noč"],
  },
  et: {
    dueAtCheckIn: "Tasuda sisseregistreerimisel",
    message: ["Majutuspakkumine", "Tere, {name}!", "Koostasime teile personaalse majutuspakkumise.", "Vaadake oma pakkumist", "Ootame teid külla."],
    stay: ["Majutus", "Ööd", "Külalised", "Majutuse koguhind"],
    prices: ["Hinna jaotus", "Tuba", "Vahesumma", "öö kohta", "Lisanduvad täiskasvanud", "Lisanduvad lapsed", "Täiskasvanute toitlustuse lisatasu", "Laste toitlustuse lisatasu", "Majutus ja toitlustus", "Lisateenused", "Soodustus", "Ettemakse", "Tühistamistingimused"],
    board: ["Majutus koos hommikusöögiga", "Poolpansion", "Täispansion", "Ainult majutus", "ootab kinnitamist"],
    extras: ["üks kord majutuse jooksul", "inimese kohta", "inimese kohta öö eest"],
  },
  lv: {
    dueAtCheckIn: "Jāmaksā reģistrējoties",
    message: ["Uzturēšanās piedāvājums", "Labdien, {name}!", "Esam sagatavojuši personalizētu piedāvājumu jūsu uzturēšanās laikam.", "Skatīt piedāvājumu", "Priecāsimies jūs uzņemt."],
    stay: ["Uzturēšanās", "Naktis", "Viesi", "Uzturēšanās kopējā cena"],
    prices: ["Cenas sadalījums", "Numurs", "Starpsumma", "par nakti", "Papildu pieaugušie", "Papildu bērni", "Piemaksa par pieaugušo ēdināšanu", "Piemaksa par bērnu ēdināšanu", "Izmitināšana un ēdināšana", "Papildu pakalpojumi", "Atlaide", "Priekšapmaksa", "Atcelšanas noteikumi"],
    board: ["Nakšņošana ar brokastīm", "Puspansija", "Pilna pansija", "Tikai nakšņošana", "jāapstiprina"],
    extras: ["vienu reizi par uzturēšanos", "par personu", "par personu par nakti"],
  },
  lt: {
    dueAtCheckIn: "Mokėtina registruojantis",
    message: ["Viešnagės pasiūlymas", "Sveiki, {name}!", "Parengėme individualų jūsų viešnagės pasiūlymą.", "Peržiūrėti pasiūlymą", "Lauksime jūsų atvykstant."],
    stay: ["Viešnagė", "Naktys", "Svečiai", "Bendra viešnagės kaina"],
    prices: ["Kainos išklotinė", "Kambarys", "Tarpinė suma", "už naktį", "Papildomi suaugusieji", "Papildomi vaikai", "Priemoka už suaugusiųjų maitinimą", "Priemoka už vaikų maitinimą", "Apgyvendinimas ir maitinimas", "Papildomos paslaugos", "Nuolaida", "Avansas", "Atšaukimo sąlygos"],
    board: ["Nakvynė su pusryčiais", "Dalinis maitinimas", "Pilnas maitinimas", "Tik nakvynė", "laukiama patvirtinimo"],
    extras: ["vieną kartą už viešnagę", "asmeniui", "asmeniui už naktį"],
  },
  be: {
    dueAtCheckIn: "Да аплаты пры засяленні",
    message: ["Прапанова пражывання", "Вітаем, {name}!", "Мы падрыхтавалі для вас індывідуальную прапанову пражывання.", "Паглядзець прапанову", "Будзем рады вітаць вас у нашым гатэлі."],
    stay: ["Пражыванне", "Ночы", "Госці", "Агульны кошт пражывання"],
    prices: ["Разлік кошту", "Нумар", "Прамежкавая сума", "за ноч", "Дадатковыя дарослыя", "Дадатковыя дзеці", "Даплата за харчаванне дарослых", "Даплата за харчаванне дзяцей", "Пражыванне і харчаванне", "Дадатковыя паслугі", "Зніжка", "Перадаплата", "Умовы скасавання"],
    board: ["Пражыванне са сняданкам", "Паўпансіён", "Поўны пансіён", "Толькі пражыванне", "патрабуе пацвярджэння"],
    extras: ["адзін раз за пражыванне", "з чалавека", "з чалавека за ноч"],
  },
  tr: {
    dueAtCheckIn: "Girişte ödenecek tutar",
    message: ["Konaklama teklifi", "Merhaba {name},", "Konaklamanız için size özel bir teklif hazırladık.", "Teklifinizi görüntüleyin", "Sizi ağırlamayı sabırsızlıkla bekliyoruz."],
    stay: ["Konaklama", "Gece sayısı", "Misafirler", "Konaklama toplamı"],
    prices: ["Fiyat dökümü", "Oda", "Ara toplam", "gecelik", "İlave yetişkinler", "İlave çocuklar", "Yetişkin yemek farkı", "Çocuk yemek farkı", "Konaklama ve yemek", "Ek hizmetler", "İndirim", "Ön ödeme", "İptal koşulları"],
    board: ["Oda ve kahvaltı", "Yarım pansiyon", "Tam pansiyon", "Sadece oda", "onay bekliyor"],
    extras: ["konaklama başına bir kez", "kişi başı", "kişi ve gece başı"],
  },
};

export function additionalGuestOfferCopy(language: AdditionalLanguage) {
  const { message, stay, prices, board, extras, dueAtCheckIn } = translations[language];
  const labels = confirmationCopyFor(language);
  const [title, greeting, emailIntro, emailCta, emailOutro] = message;
  const [stayLabel, nights, guests, perStay] = stay;
  const [priceBreakdown, room, subtotal, perNight, extraAdult, extraChild, boardAdult, boardChild, accommodation, extraServices, discount, deposit, cancellationPolicy] = prices;
  const [BB, HB, FB, roomOnly, boardNeedsConfirmation] = board;
  const [per_stay, per_guest, per_guest_per_night] = extras;
  const count = (label: string, value: number) => `${label}: ${value}`;

  return {
    title: (hotel: string) => `${title} — ${hotel}`,
    greeting: (name: string) => greeting.replace("{name}", () => name),
    emailIntro, whatsappIntro: emailIntro, emailCta, emailOutro, pageEyebrow: title, emailTitle: title,
    stay: stayLabel, lengthOfStay: nights, guests, perStay,
    nights: (value: number) => count(nights, value),
    adults: (value: number) => count(labels.adults, value),
    children: (value: number) => count(labels.children, value),
    ages: (value: string) => `${labels.age}: ${value}`,
    priceBreakdown, room, subtotal, perNight, extraAdult, extraChild, boardAdult, boardChild, accommodation,
    extras: extraServices, discount, deposit, dueAtCheckIn, cancellationPolicy,
    extraChargeModes: { per_stay, per_night: perNight, per_guest, per_guest_per_night },
    board: labels.treatment, boardNames: { BB, HB, FB }, roomOnly, boardNeedsConfirmation,
  };
}

export const roomDetailsLabels = {
  en: "Room details", it: "Dettagli della camera", fr: "Détails de la chambre", de: "Zimmerdetails",
  es: "Detalles de la habitación", pt: "Detalhes do quarto", nl: "Kamerinformatie", pl: "Szczegóły pokoju",
  uk: "Інформація про номер", ru: "Информация о номере", ro: "Detalii despre cameră", cs: "Informace o pokoji",
  el: "Λεπτομέρειες δωματίου", hu: "A szoba adatai", sv: "Rumsinformation", da: "Værelsesoplysninger",
  no: "Rominformasjon", fi: "Huoneen tiedot", bg: "Информация за стаята", hr: "Podaci o sobi",
  sr: "Подаци о соби", sk: "Informácie o izbe", sl: "Podrobnosti o sobi", et: "Toa andmed",
  lv: "Numura informācija", lt: "Kambario informacija", be: "Інфармацыя пра нумар", tr: "Oda bilgileri",
} satisfies Record<TemplateLanguage, string>;

export const averagePerNightLabels = {
  en: "per night on average", it: "in media a notte", fr: "par nuit en moyenne", de: "durchschnittlich pro Nacht",
  es: "de media por noche", pt: "em média por noite", nl: "gemiddeld per nacht", pl: "średnio za noc",
  uk: "у середньому за ніч", ru: "в среднем за ночь", ro: "în medie pe noapte", cs: "v průměru za noc",
  el: "κατά μέσο όρο ανά διανυκτέρευση", hu: "átlagosan éjszakánként", sv: "i genomsnitt per natt", da: "i gennemsnit pr. nat",
  no: "i gjennomsnitt per natt", fi: "keskimäärin yöltä", bg: "средно на нощувка", hr: "prosječno po noćenju",
  sr: "просечно по ноћењу", sk: "v priemere za noc", sl: "v povprečju na noč", et: "keskmiselt öö kohta",
  lv: "vidēji par nakti", lt: "vidutiniškai už naktį", be: "у сярэднім за ноч", tr: "gecelik ortalama",
} satisfies Record<TemplateLanguage, string>;

type RoomFactLabels = readonly [capacity: string, single: string, double: string, queen: string, king: string, sofaBed: string, bunk: string, crib: string];

export const guestRoomFactLabels: Record<TemplateLanguage, RoomFactLabels> = {
  en: ["Maximum occupancy", "Single bed", "Double bed", "Queen bed", "King bed", "Sofa bed", "Bunk bed", "Cot"],
  it: ["Capienza massima", "Letto singolo", "Letto matrimoniale", "Letto queen size", "Letto king size", "Divano letto", "Letto a castello", "Culla"],
  fr: ["Capacité maximale", "Lit simple", "Lit double", "Lit queen size", "Lit king size", "Canapé-lit", "Lit superposé", "Lit bébé"],
  de: ["Maximale Belegung", "Einzelbett", "Doppelbett", "Queensize-Bett", "Kingsize-Bett", "Schlafsofa", "Etagenbett", "Babybett"],
  es: ["Capacidad máxima", "Cama individual", "Cama doble", "Cama queen size", "Cama king size", "Sofá cama", "Litera", "Cuna"],
  pt: ["Capacidade máxima", "Cama individual", "Cama de casal", "Cama queen size", "Cama king size", "Sofá-cama", "Beliche", "Berço"],
  nl: ["Maximale bezetting", "Eenpersoonsbed", "Tweepersoonsbed", "Queensizebed", "Kingsizebed", "Slaapbank", "Stapelbed", "Babybedje"],
  pl: ["Maksymalna liczba gości", "Łóżko pojedyncze", "Łóżko podwójne", "Łóżko queen size", "Łóżko king size", "Rozkładana sofa", "Łóżko piętrowe", "Łóżeczko dziecięce"],
  uk: ["Максимальна кількість гостей", "Односпальне ліжко", "Двоспальне ліжко", "Ліжко queen size", "Ліжко king size", "Диван-ліжко", "Двоярусне ліжко", "Дитяче ліжечко"],
  ru: ["Максимальное число гостей", "Односпальная кровать", "Двуспальная кровать", "Кровать queen size", "Кровать king size", "Диван-кровать", "Двухъярусная кровать", "Детская кроватка"],
  ro: ["Capacitate maximă", "Pat de o persoană", "Pat dublu", "Pat queen size", "Pat king size", "Canapea extensibilă", "Pat supraetajat", "Pătuț pentru copii"],
  cs: ["Maximální obsazenost", "Jednolůžko", "Dvoulůžko", "Postel queen size", "Postel king size", "Rozkládací pohovka", "Patrová postel", "Dětská postýlka"],
  el: ["Μέγιστη χωρητικότητα", "Μονό κρεβάτι", "Διπλό κρεβάτι", "Κρεβάτι queen size", "Κρεβάτι king size", "Καναπές-κρεβάτι", "Κουκέτα", "Βρεφική κούνια"],
  hu: ["Maximális létszám", "Egyszemélyes ágy", "Kétszemélyes ágy", "Queen size ágy", "King size ágy", "Kanapéágy", "Emeletes ágy", "Babaágy"],
  sv: ["Högsta antal gäster", "Enkelsäng", "Dubbelsäng", "Queen size-säng", "King size-säng", "Bäddsoffa", "Våningssäng", "Spjälsäng"],
  da: ["Maksimalt antal gæster", "Enkeltseng", "Dobbeltseng", "Queen size-seng", "King size-seng", "Sovesofa", "Køjeseng", "Tremmeseng"],
  no: ["Maksimalt antall gjester", "Enkeltseng", "Dobbeltseng", "Queen size-seng", "King size-seng", "Sovesofa", "Køyeseng", "Sprinkelseng"],
  fi: ["Vieraiden enimmäismäärä", "Yhden hengen vuode", "Parivuode", "Queen size -vuode", "King size -vuode", "Vuodesohva", "Kerrossänky", "Pinnasänky"],
  bg: ["Максимален брой гости", "Единично легло", "Двойно легло", "Легло queen size", "Легло king size", "Разтегателен диван", "Двуетажно легло", "Бебешка кошара"],
  hr: ["Najveći broj gostiju", "Jednokrevetni ležaj", "Bračni krevet", "Krevet queen size", "Krevet king size", "Kauč na razvlačenje", "Krevet na kat", "Dječji krevetić"],
  sr: ["Највећи број гостију", "Кревет за једну особу", "Брачни кревет", "Кревет queen size", "Кревет king size", "Кауч на развлачење", "Кревет на спрат", "Дечји креветац"],
  sk: ["Maximálna obsadenosť", "Jednolôžko", "Dvojlôžko", "Posteľ queen size", "Posteľ king size", "Rozkladacia pohovka", "Poschodová posteľ", "Detská postieľka"],
  sl: ["Največje število gostov", "Enojna postelja", "Zakonska postelja", "Postelja queen size", "Postelja king size", "Raztegljiv kavč", "Pograd", "Otroška posteljica"],
  et: ["Külaliste suurim arv", "Üheinimesevoodi", "Kaheinimesevoodi", "Queen-size-voodi", "King-size-voodi", "Diivanvoodi", "Narivoodi", "Beebivoodi"],
  lv: ["Maksimālais viesu skaits", "Vienguļamā gulta", "Divguļamā gulta", "Queen izmēra gulta", "King izmēra gulta", "Izvelkamais dīvāns", "Divstāvu gulta", "Bērnu gultiņa"],
  lt: ["Didžiausias svečių skaičius", "Viengulė lova", "Dvigulė lova", "Queen dydžio lova", "King dydžio lova", "Išskleidžiama sofa", "Dviaukštė lova", "Kūdikio lovelė"],
  be: ["Максімальная колькасць гасцей", "Адноспальны ложак", "Двухспальны ложак", "Ложак queen size", "Ложак king size", "Канапа-ложак", "Двух’ярусны ложак", "Дзіцячы ложачак"],
  tr: ["En fazla misafir sayısı", "Tek kişilik yatak", "Çift kişilik yatak", "Queen boy yatak", "King boy yatak", "Çekyat", "Ranza", "Bebek yatağı"],
};
