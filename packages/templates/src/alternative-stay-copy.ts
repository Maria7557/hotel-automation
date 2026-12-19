import type { TemplateLanguage } from "@hotel/contracts";

const copy: Record<TemplateLanguage, readonly [string, string, string]> = {
  en: ["Alternative stay dates", "We’re sorry, no rooms are available for your requested dates.", "We’ve prepared alternative dates for your stay."],
  it: ["Date alternative per il soggiorno", "Ci dispiace, non ci sono camere disponibili per le date richieste.", "Abbiamo preparato date alternative per il suo soggiorno."],
  fr: ["Autres dates de séjour", "Nous sommes désolés, aucune chambre n’est disponible aux dates demandées.", "Nous avons préparé d’autres dates pour votre séjour."],
  de: ["Alternative Reisedaten", "Leider sind für Ihren gewünschten Zeitraum keine Zimmer verfügbar.", "Wir haben alternative Termine für Ihren Aufenthalt zusammengestellt."],
  es: ["Fechas alternativas para su estancia", "Lo sentimos, no hay habitaciones disponibles para las fechas solicitadas.", "Hemos preparado fechas alternativas para su estancia."],
  pt: ["Datas alternativas para a sua estadia", "Lamentamos, mas não há quartos disponíveis nas datas solicitadas.", "Preparámos datas alternativas para a sua estadia."],
  nl: ["Alternatieve verblijfsdata", "Het spijt ons, er zijn geen kamers beschikbaar op de door u gevraagde data.", "We hebben alternatieve data voor uw verblijf gevonden."],
  pl: ["Alternatywne terminy pobytu", "Przykro nam, w wybranym terminie nie ma wolnych pokoi.", "Przygotowaliśmy alternatywne terminy Państwa pobytu."],
  uk: ["Альтернативні дати проживання", "На жаль, на запитані дати немає вільних номерів.", "Ми підібрали альтернативні дати для вашого проживання."],
  ru: ["Альтернативные даты проживания", "К сожалению, на запрошенные даты нет свободных номеров.", "Мы подобрали альтернативные даты для вашего проживания."],
  ro: ["Date alternative pentru sejur", "Ne pare rău, nu sunt camere disponibile în perioada solicitată.", "Am pregătit date alternative pentru sejurul dumneavoastră."],
  cs: ["Náhradní termíny pobytu", "Je nám líto, v požadovaném termínu nejsou volné pokoje.", "Připravili jsme náhradní termíny vašeho pobytu."],
  el: ["Εναλλακτικές ημερομηνίες διαμονής", "Λυπούμαστε, δεν υπάρχουν διαθέσιμα δωμάτια για τις ημερομηνίες που ζητήσατε.", "Ετοιμάσαμε εναλλακτικές ημερομηνίες για τη διαμονή σας."],
  hu: ["Másik időpont a tartózkodáshoz", "Sajnáljuk, a kért időpontban nincs szabad szoba.", "Másik időpontokat ajánlunk a tartózkodásához."],
  sv: ["Alternativa datum för din vistelse", "Tyvärr finns det inga lediga rum under de datum du önskat.", "Vi har tagit fram alternativa datum för din vistelse."],
  da: ["Alternative datoer for dit ophold", "Vi beklager, men der er ingen ledige værelser på de ønskede datoer.", "Vi har fundet alternative datoer til dit ophold."],
  no: ["Alternative datoer for oppholdet", "Beklager, det er ingen ledige rom på datoene du har ønsket.", "Vi har funnet alternative datoer for oppholdet ditt."],
  fi: ["Vaihtoehtoiset majoituspäivät", "Pahoittelut, pyytämillesi päiville ei ole vapaita huoneita.", "Olemme löytäneet vaihtoehtoisia päiviä majoituksellesi."],
  bg: ["Алтернативни дати за престой", "Съжаляваме, няма свободни стаи за заявените дати.", "Подготвихме алтернативни дати за вашия престой."],
  hr: ["Alternativni datumi boravka", "Žao nam je, nema slobodnih soba za tražene datume.", "Pripremili smo alternativne datume za vaš boravak."],
  sr: ["Алтернативни датуми боравка", "Жао нам је, нема слободних соба за тражене датуме.", "Припремили смо алтернативне датуме за ваш боравак."],
  sk: ["Alternatívne termíny pobytu", "Je nám ľúto, na požadované dátumy nemáme voľné izby.", "Pripravili sme náhradné termíny vášho pobytu."],
  sl: ["Nadomestni datumi bivanja", "Žal za želene datume ni prostih sob.", "Pripravili smo nadomestne datume za vaše bivanje."],
  et: ["Alternatiivsed majutuskuupäevad", "Kahjuks pole soovitud kuupäevadel vabu tube.", "Leidsime teie majutuseks alternatiivsed kuupäevad."],
  lv: ["Alternatīvi uzturēšanās datumi", "Diemžēl jūsu izvēlētajos datumos nav brīvu numuru.", "Esam piemeklējuši citus datumus jūsu uzturēšanās laikam."],
  lt: ["Kitos viešnagės datos", "Apgailestaujame, bet jūsų pageidaujamomis datomis nėra laisvų kambarių.", "Parinkome kitas datas jūsų viešnagei."],
  be: ["Альтэрнатыўныя даты пражывання", "На жаль, на запытаныя даты няма вольных нумароў.", "Мы падабралі альтэрнатыўныя даты для вашага пражывання."],
  tr: ["Alternatif konaklama tarihleri", "Üzgünüz, talep ettiğiniz tarihlerde boş odamız yok.", "Konaklamanız için alternatif tarihler hazırladık."],
};

export function alternativeStayCopy(language: TemplateLanguage, forDateRules = false) {
  const [title, soldOut, adjusted] = copy[language];
  return { title, introduction: forDateRules ? adjusted : soldOut };
}
