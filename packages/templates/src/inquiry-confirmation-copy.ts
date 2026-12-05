import type { TemplateLanguage } from "@hotel/contracts";

type SummaryLabels = readonly [
  name: string, surname: string, email: string, phone: string, arrival: string, departure: string,
  alternativeDates: string, totalAdults: string, totalChildren: string, treatment: string,
  adults: string, children: string, age: string, message: string,
];

type ConfirmationCopy = readonly [
  reply: string, title: string, offer: string, inspiration: string, ourWebsite: string, summary: string,
  labels: SummaryLabels, website: string,
];

export const inquiryConfirmationCopy: Record<TemplateLanguage, ConfirmationCopy> = {
  en: [
    "Click here to answer", "Thank you for your request!",
    "As soon as possible you will receive our best offer based on the data you have communicated to us.",
    "In the meantime, let yourself be inspired by {website} to start imagining your next stay.",
    "our website", "Below is a summary of the data entered:",
    ["Name", "Surname", "Email", "Phone", "Arrival date", "Departure date", "Alternative dates", "Total Adults", "Total Children", "Treatment", "Adults", "Children", "Age", "Message"], "Website",
  ],
  it: [
    "Clicca qui per rispondere", "Grazie per la tua richiesta!",
    "Riceverai al più presto la nostra migliore offerta in base ai dati che ci hai comunicato.",
    "Nel frattempo, lasciati ispirare dal {website} e inizia a immaginare il tuo prossimo soggiorno.",
    "nostro sito", "Ecco un riepilogo dei dati inseriti:",
    ["Nome", "Cognome", "Email", "Telefono", "Data di arrivo", "Data di partenza", "Date alternative", "Totale adulti", "Totale bambini", "Trattamento", "Adulti", "Bambini", "Età", "Messaggio"], "Sito web",
  ],
  fr: [
    "Cliquez ici pour répondre", "Merci pour votre demande !",
    "Vous recevrez dès que possible notre meilleure offre sur la base des informations que vous nous avez communiquées.",
    "En attendant, laissez-vous inspirer par {website} et commencez à imaginer votre prochain séjour.",
    "notre site web", "Voici un récapitulatif des informations saisies :",
    ["Prénom", "Nom", "E-mail", "Téléphone", "Date d’arrivée", "Date de départ", "Dates alternatives", "Total adultes", "Total enfants", "Formule", "Adultes", "Enfants", "Âge", "Message"], "Site web",
  ],
  de: [
    "Hier klicken, um zu antworten", "Vielen Dank für Ihre Anfrage!",
    "Wir senden Ihnen so bald wie möglich unser bestes Angebot auf Grundlage Ihrer Angaben.",
    "Lassen Sie sich in der Zwischenzeit von {website} inspirieren und freuen Sie sich auf Ihren nächsten Aufenthalt.",
    "unserer Website", "Hier finden Sie eine Zusammenfassung Ihrer Angaben:",
    ["Vorname", "Nachname", "E-Mail", "Telefon", "Anreisedatum", "Abreisedatum", "Alternative Termine", "Erwachsene gesamt", "Kinder gesamt", "Verpflegung", "Erwachsene", "Kinder", "Alter", "Nachricht"], "Website",
  ],
  es: [
    "Haga clic aquí para responder", "¡Gracias por su solicitud!",
    "Le enviaremos lo antes posible nuestra mejor oferta según los datos que nos ha facilitado.",
    "Mientras tanto, inspírese en {website} y empiece a imaginar su próxima estancia.",
    "nuestro sitio web", "A continuación encontrará un resumen de los datos introducidos:",
    ["Nombre", "Apellidos", "Correo electrónico", "Teléfono", "Fecha de llegada", "Fecha de salida", "Fechas alternativas", "Total de adultos", "Total de niños", "Régimen", "Adultos", "Niños", "Edad", "Mensaje"], "Sitio web",
  ],
  pt: [
    "Clique aqui para responder", "Agradecemos o seu pedido!",
    "Enviaremos a nossa melhor proposta assim que possível, com base nos dados que nos forneceu.",
    "Entretanto, inspire-se no {website} e comece a imaginar a sua próxima estadia.",
    "nosso site", "Segue um resumo dos dados introduzidos:",
    ["Nome próprio", "Apelido", "E-mail", "Telefone", "Data de chegada", "Data de partida", "Datas alternativas", "Total de adultos", "Total de crianças", "Regime", "Adultos", "Crianças", "Idade", "Mensagem"], "Site",
  ],
  nl: [
    "Klik hier om te antwoorden", "Bedankt voor uw aanvraag!",
    "Op basis van uw gegevens sturen wij u zo snel mogelijk ons beste aanbod.",
    "Laat u ondertussen inspireren door {website} en verheug u alvast op uw volgende verblijf.",
    "onze website", "Hieronder vindt u een overzicht van de ingevulde gegevens:",
    ["Voornaam", "Achternaam", "E-mail", "Telefoon", "Aankomstdatum", "Vertrekdatum", "Alternatieve data", "Totaal volwassenen", "Totaal kinderen", "Verzorging", "Volwassenen", "Kinderen", "Leeftijd", "Bericht"], "Website",
  ],
  pl: [
    "Kliknij tutaj, aby odpowiedzieć", "Dziękujemy za zapytanie!",
    "Jak najszybciej prześlemy najlepszą ofertę przygotowaną na podstawie podanych informacji.",
    "W międzyczasie zapraszamy na {website}, gdzie można znaleźć inspiracje na kolejny pobyt.",
    "naszą stronę internetową", "Poniżej znajduje się podsumowanie podanych danych:",
    ["Imię", "Nazwisko", "E-mail", "Telefon", "Data przyjazdu", "Data wyjazdu", "Alternatywne terminy", "Łączna liczba dorosłych", "Łączna liczba dzieci", "Wyżywienie", "Dorośli", "Dzieci", "Wiek", "Wiadomość"], "Strona internetowa",
  ],
  uk: [
    "Натисніть тут, щоб відповісти", "Дякуємо за ваш запит!",
    "Ми якнайшвидше надішлемо вам найкращу пропозицію на основі наданих даних.",
    "А поки завітайте на {website}, щоб знайти натхнення для майбутнього відпочинку.",
    "наш сайт", "Нижче наведено підсумок введених даних:",
    ["Ім’я", "Прізвище", "Електронна пошта", "Телефон", "Дата заїзду", "Дата виїзду", "Альтернативні дати", "Дорослих усього", "Дітей усього", "Харчування", "Дорослі", "Діти", "Вік", "Повідомлення"], "Сайт",
  ],
  ru: [
    "Нажмите здесь, чтобы ответить", "Спасибо за ваш запрос!",
    "Мы как можно скорее отправим вам наше лучшее предложение на основе предоставленных данных.",
    "А пока загляните на {website}, чтобы вдохновиться идеями для предстоящего отдыха.",
    "наш сайт", "Ниже приведена сводка введённых данных:",
    ["Имя", "Фамилия", "Электронная почта", "Телефон", "Дата заезда", "Дата выезда", "Альтернативные даты", "Всего взрослых", "Всего детей", "Питание", "Взрослые", "Дети", "Возраст", "Сообщение"], "Сайт",
  ],
  ro: [
    "Faceți clic aici pentru a răspunde", "Vă mulțumim pentru solicitare!",
    "Vă vom trimite cât mai curând cea mai bună ofertă pe baza datelor furnizate.",
    "Între timp, inspirați-vă de pe {website} și imaginați-vă următorul sejur.",
    "site-ul nostru", "Mai jos găsiți un rezumat al datelor introduse:",
    ["Prenume", "Nume de familie", "E-mail", "Telefon", "Data sosirii", "Data plecării", "Date alternative", "Total adulți", "Total copii", "Regim de masă", "Adulți", "Copii", "Vârstă", "Mesaj"], "Site web",
  ],
  cs: [
    "Klikněte zde pro odpověď", "Děkujeme za váš dotaz!",
    "Na základě poskytnutých údajů vám co nejdříve zašleme naši nejlepší nabídku.",
    "Mezitím se nechte inspirovat na {website} a začněte si představovat svůj příští pobyt.",
    "našem webu", "Níže najdete souhrn zadaných údajů:",
    ["Jméno", "Příjmení", "E-mail", "Telefon", "Datum příjezdu", "Datum odjezdu", "Náhradní termíny", "Dospělí celkem", "Děti celkem", "Stravování", "Dospělí", "Děti", "Věk", "Zpráva"], "Web",
  ],
  el: [
    "Κάντε κλικ εδώ για να απαντήσετε", "Σας ευχαριστούμε για το αίτημά σας!",
    "Θα σας στείλουμε το συντομότερο δυνατό την καλύτερη προσφορά μας βάσει των στοιχείων που μας δώσατε.",
    "Στο μεταξύ, επισκεφθείτε {website} για να πάρετε ιδέες για την επόμενη διαμονή σας.",
    "τον ιστότοπό μας", "Ακολουθεί μια σύνοψη των στοιχείων που καταχωρίσατε:",
    ["Όνομα", "Επώνυμο", "Email", "Τηλέφωνο", "Ημερομηνία άφιξης", "Ημερομηνία αναχώρησης", "Εναλλακτικές ημερομηνίες", "Σύνολο ενηλίκων", "Σύνολο παιδιών", "Διατροφή", "Ενήλικες", "Παιδιά", "Ηλικία", "Μήνυμα"], "Ιστότοπος",
  ],
  hu: [
    "Válaszadáshoz kattintson ide", "Köszönjük érdeklődését!",
    "A megadott adatok alapján a lehető leghamarabb elküldjük Önnek a legjobb ajánlatunkat.",
    "Addig is merítsen ötleteket {website}, és képzelje el következő üdülését.",
    "weboldalunkról", "Az alábbiakban összefoglaljuk a megadott adatokat:",
    ["Keresztnév", "Vezetéknév", "E-mail", "Telefon", "Érkezés dátuma", "Távozás dátuma", "Alternatív időpontok", "Felnőttek összesen", "Gyermekek összesen", "Ellátás", "Felnőttek", "Gyermekek", "Életkor", "Üzenet"], "Weboldal",
  ],
  sv: [
    "Klicka här för att svara", "Tack för din förfrågan!",
    "Vi skickar vårt bästa erbjudande så snart som möjligt utifrån de uppgifter du har lämnat.",
    "Under tiden kan du inspireras av {website} och börja föreställa dig din nästa vistelse.",
    "vår webbplats", "Här är en sammanfattning av uppgifterna du angav:",
    ["Förnamn", "Efternamn", "E-post", "Telefon", "Ankomstdatum", "Avresedatum", "Alternativa datum", "Totalt antal vuxna", "Totalt antal barn", "Måltidsplan", "Vuxna", "Barn", "Ålder", "Meddelande"], "Webbplats",
  ],
  da: [
    "Klik her for at svare", "Tak for din forespørgsel!",
    "Vi sender dig vores bedste tilbud så hurtigt som muligt ud fra de oplysninger, du har givet os.",
    "I mellemtiden kan du finde inspiration på {website} og begynde at forestille dig dit næste ophold.",
    "vores hjemmeside", "Her er en oversigt over de indtastede oplysninger:",
    ["Fornavn", "Efternavn", "E-mail", "Telefon", "Ankomstdato", "Afrejsedato", "Alternative datoer", "Voksne i alt", "Børn i alt", "Forplejning", "Voksne", "Børn", "Alder", "Besked"], "Hjemmeside",
  ],
  no: [
    "Klikk her for å svare", "Takk for henvendelsen!",
    "Vi sender deg vårt beste tilbud så snart som mulig basert på opplysningene du har gitt oss.",
    "I mellomtiden kan du finne inspirasjon på {website} og begynne å se for deg ditt neste opphold.",
    "nettstedet vårt", "Her er et sammendrag av opplysningene du oppga:",
    ["Fornavn", "Etternavn", "E-post", "Telefon", "Ankomstdato", "Avreisedato", "Alternative datoer", "Antall voksne totalt", "Antall barn totalt", "Måltidsordning", "Voksne", "Barn", "Alder", "Melding"], "Nettsted",
  ],
  fi: [
    "Vastaa napsauttamalla tästä", "Kiitos tiedustelustasi!",
    "Lähetämme sinulle mahdollisimman pian parhaan tarjouksemme antamiesi tietojen perusteella.",
    "Sillä välin voit hakea inspiraatiota {website} ja suunnitella seuraavaa vierailuasi.",
    "verkkosivustoltamme", "Alla on yhteenveto antamistasi tiedoista:",
    ["Etunimi", "Sukunimi", "Sähköposti", "Puhelin", "Saapumispäivä", "Lähtöpäivä", "Vaihtoehtoiset päivät", "Aikuisia yhteensä", "Lapsia yhteensä", "Ateriapaketti", "Aikuiset", "Lapset", "Ikä", "Viesti"], "Verkkosivusto",
  ],
  bg: [
    "Щракнете тук, за да отговорите", "Благодарим Ви за запитването!",
    "Възможно най-скоро ще Ви изпратим най-добрата ни оферта въз основа на предоставените данни.",
    "Междувременно посетете {website} и почерпете вдъхновение за следващия си престой.",
    "нашия уебсайт", "Ето обобщение на въведените данни:",
    ["Име", "Фамилия", "Имейл", "Телефон", "Дата на пристигане", "Дата на заминаване", "Алтернативни дати", "Общо възрастни", "Общо деца", "Хранене", "Възрастни", "Деца", "Възраст", "Съобщение"], "Уебсайт",
  ],
  hr: [
    "Kliknite ovdje za odgovor", "Hvala vam na upitu!",
    "Poslat ćemo vam našu najbolju ponudu što je prije moguće na temelju podataka koje ste nam dostavili.",
    "U međuvremenu potražite nadahnuće na {website} i zamislite svoj sljedeći boravak.",
    "našoj web-stranici", "U nastavku je sažetak unesenih podataka:",
    ["Ime", "Prezime", "E-pošta", "Telefon", "Datum dolaska", "Datum odlaska", "Alternativni datumi", "Ukupno odraslih", "Ukupno djece", "Prehrana", "Odrasli", "Djeca", "Dob", "Poruka"], "Web-stranica",
  ],
  sr: [
    "Кликните овде да одговорите", "Хвала вам на упиту!",
    "Што пре ћемо вам послати најбољу понуду на основу података које сте нам доставили.",
    "У међувремену пронађите инспирацију на {website} и замислите свој следећи боравак.",
    "нашем веб-сајту", "У наставку је преглед унетих података:",
    ["Име", "Презиме", "Имејл", "Телефон", "Датум доласка", "Датум одласка", "Алтернативни датуми", "Укупно одраслих", "Укупно деце", "Исхрана", "Одрасли", "Деца", "Узраст", "Порука"], "Веб-сајт",
  ],
  sk: [
    "Kliknite sem a odpovedzte", "Ďakujeme za váš dopyt!",
    "Na základe poskytnutých údajov vám čo najskôr pošleme našu najlepšiu ponuku.",
    "Medzitým sa nechajte inšpirovať na {website} a predstavte si svoj ďalší pobyt.",
    "našej webovej stránke", "Nižšie nájdete súhrn zadaných údajov:",
    ["Meno", "Priezvisko", "E-mail", "Telefón", "Dátum príchodu", "Dátum odchodu", "Náhradné termíny", "Dospelí spolu", "Deti spolu", "Stravovanie", "Dospelí", "Deti", "Vek", "Správa"], "Webová stránka",
  ],
  sl: [
    "Kliknite tukaj za odgovor", "Hvala za vaše povpraševanje!",
    "Na podlagi posredovanih podatkov vam bomo čim prej poslali našo najboljšo ponudbo.",
    "Medtem poiščite navdih na {website} in si predstavljajte svoje naslednje bivanje.",
    "naši spletni strani", "Spodaj je povzetek vnesenih podatkov:",
    ["Ime", "Priimek", "E-pošta", "Telefon", "Datum prihoda", "Datum odhoda", "Nadomestni datumi", "Odrasli skupaj", "Otroci skupaj", "Prehrana", "Odrasli", "Otroci", "Starost", "Sporočilo"], "Spletna stran",
  ],
  et: [
    "Vastamiseks klõpsake siin", "Täname päringu eest!",
    "Saadame teile esimesel võimalusel teie esitatud andmete põhjal oma parima pakkumise.",
    "Seniks leidke inspiratsiooni {website} ja kujutage ette oma järgmist puhkust.",
    "meie veebisaidilt", "Allpool on esitatud andmete kokkuvõte:",
    ["Eesnimi", "Perekonnanimi", "E-post", "Telefon", "Saabumiskuupäev", "Lahkumiskuupäev", "Alternatiivsed kuupäevad", "Täiskasvanuid kokku", "Lapsi kokku", "Toitlustus", "Täiskasvanud", "Lapsed", "Vanus", "Sõnum"], "Veebisait",
  ],
  lv: [
    "Noklikšķiniet šeit, lai atbildētu", "Paldies par jūsu pieprasījumu!",
    "Pēc iespējas drīz nosūtīsim jums mūsu labāko piedāvājumu, pamatojoties uz sniegtajiem datiem.",
    "Tikmēr iedvesmojieties {website} un iztēlojieties savu nākamo uzturēšanos.",
    "mūsu tīmekļvietnē", "Tālāk ir ievadīto datu kopsavilkums:",
    ["Vārds", "Uzvārds", "E-pasts", "Tālrunis", "Ierašanās datums", "Izbraukšanas datums", "Alternatīvie datumi", "Pieaugušie kopā", "Bērni kopā", "Ēdināšana", "Pieaugušie", "Bērni", "Vecums", "Ziņojums"], "Tīmekļvietne",
  ],
  lt: [
    "Spustelėkite čia, jei norite atsakyti", "Dėkojame už jūsų užklausą!",
    "Pagal pateiktus duomenis kuo greičiau atsiųsime jums geriausią pasiūlymą.",
    "Kol kas pasisemkite įkvėpimo {website} ir įsivaizduokite kitą savo viešnagę.",
    "mūsų svetainėje", "Toliau pateikiama įvestų duomenų santrauka:",
    ["Vardas", "Pavardė", "El. paštas", "Telefonas", "Atvykimo data", "Išvykimo data", "Alternatyvios datos", "Iš viso suaugusiųjų", "Iš viso vaikų", "Maitinimas", "Suaugusieji", "Vaikai", "Amžius", "Žinutė"], "Svetainė",
  ],
  be: [
    "Націсніце тут, каб адказаць", "Дзякуем за ваш запыт!",
    "Мы як мага хутчэй дашлём вам найлепшую прапанову на падставе пададзеных звестак.",
    "А пакуль завітайце на {website}, каб знайсці натхненне для наступнага адпачынку.",
    "наш сайт", "Ніжэй прыведзены звод пададзеных звестак:",
    ["Імя", "Прозвішча", "Электронная пошта", "Тэлефон", "Дата заезду", "Дата выезду", "Альтэрнатыўныя даты", "Дарослых агулам", "Дзяцей агулам", "Харчаванне", "Дарослыя", "Дзеці", "Узрост", "Паведамленне"], "Сайт",
  ],
  tr: [
    "Yanıtlamak için buraya tıklayın", "Talebiniz için teşekkür ederiz!",
    "İlettiğiniz bilgilere göre hazırladığımız en iyi teklifi en kısa sürede size göndereceğiz.",
    "Bu arada {website} ziyaret edip bir sonraki konaklamanız için ilham alabilirsiniz.",
    "web sitemizi", "Girdiğiniz bilgilerin özeti aşağıdadır:",
    ["Ad", "Soyad", "E-posta", "Telefon", "Giriş tarihi", "Çıkış tarihi", "Alternatif tarihler", "Toplam yetişkin", "Toplam çocuk", "Yemek planı", "Yetişkinler", "Çocuklar", "Yaş", "Mesaj"], "Web sitesi",
  ],
};

export function confirmationCopyFor(language: TemplateLanguage) {
  const [reply, title, offer, inspiration, ourWebsite, summary, labels, website] = inquiryConfirmationCopy[language];
  const [name, surname, email, phone, arrival, departure, alternativeDates, totalAdults, totalChildren, treatment, adults, children, age, message] = labels;
  return {
    reply, title, offer, inspiration, ourWebsite, summary, name, surname, email, phone, arrival, departure,
    alternativeDates, totalAdults, totalChildren, treatment, adults, children, age, message, website,
  };
}
