import type { TemplateLanguage } from "@hotel/contracts";

const copy: Record<TemplateLanguage, readonly [string, string]> = {
  en: ["Alternative stay dates", "We’re sorry, no rooms are available for your requested dates."],
  it: ["Date alternative per il soggiorno", "Ci dispiace, non ci sono camere disponibili per le date richieste."],
  fr: ["Autres dates de séjour", "Nous sommes désolés, aucune chambre n’est disponible aux dates demandées."],
  de: ["Alternative Reisedaten", "Leider sind für Ihren gewünschten Zeitraum keine Zimmer verfügbar."],
  es: ["Fechas alternativas para su estancia", "Lo sentimos, no hay habitaciones disponibles para las fechas solicitadas."],
  pt: ["Datas alternativas para a sua estadia", "Lamentamos, mas não há quartos disponíveis nas datas solicitadas."],
  nl: ["Alternatieve verblijfsdata", "Het spijt ons, er zijn geen kamers beschikbaar op de door u gevraagde data."],
  pl: ["Alternatywne terminy pobytu", "Przykro nam, w wybranym terminie nie ma wolnych pokoi."],
  uk: ["Альтернативні дати проживання", "На жаль, на запитані дати немає вільних номерів."],
  ru: ["Альтернативные даты проживания", "К сожалению, на запрошенные даты нет свободных номеров."],
  ro: ["Date alternative pentru sejur", "Ne pare rău, nu sunt camere disponibile în perioada solicitată."],
  cs: ["Náhradní termíny pobytu", "Je nám líto, v požadovaném termínu nejsou volné pokoje."],
  el: ["Εναλλακτικές ημερομηνίες διαμονής", "Λυπούμαστε, δεν υπάρχουν διαθέσιμα δωμάτια για τις ημερομηνίες που ζητήσατε."],
  hu: ["Másik időpont a tartózkodáshoz", "Sajnáljuk, a kért időpontban nincs szabad szoba."],
  sv: ["Alternativa datum för din vistelse", "Tyvärr finns det inga lediga rum under de datum du önskat."],
  da: ["Alternative datoer for dit ophold", "Vi beklager, men der er ingen ledige værelser på de ønskede datoer."],
  no: ["Alternative datoer for oppholdet", "Beklager, det er ingen ledige rom på datoene du har ønsket."],
  fi: ["Vaihtoehtoiset majoituspäivät", "Pahoittelut, pyytämillesi päiville ei ole vapaita huoneita."],
  bg: ["Алтернативни дати за престой", "Съжаляваме, няма свободни стаи за заявените дати."],
  hr: ["Alternativni datumi boravka", "Žao nam je, nema slobodnih soba za tražene datume."],
  sr: ["Алтернативни датуми боравка", "Жао нам је, нема слободних соба за тражене датуме."],
  sk: ["Alternatívne termíny pobytu", "Je nám ľúto, na požadované dátumy nemáme voľné izby."],
  sl: ["Nadomestni datumi bivanja", "Žal za želene datume ni prostih sob."],
  et: ["Alternatiivsed majutuskuupäevad", "Kahjuks pole soovitud kuupäevadel vabu tube."],
  lv: ["Alternatīvi uzturēšanās datumi", "Diemžēl jūsu izvēlētajos datumos nav brīvu numuru."],
  lt: ["Kitos viešnagės datos", "Apgailestaujame, bet jūsų pageidaujamomis datomis nėra laisvų kambarių."],
  be: ["Альтэрнатыўныя даты пражывання", "На жаль, на запытаныя даты няма вольных нумароў."],
  tr: ["Alternatif konaklama tarihleri", "Üzgünüz, talep ettiğiniz tarihlerde boş odamız yok."],
};

export function alternativeStayCopy(language: TemplateLanguage) {
  const [title, unavailable] = copy[language];
  return { title, unavailable };
}
