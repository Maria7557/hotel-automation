import { requestStatusLabels, templateLanguageFor } from "@hotel/contracts";
import { resolveLanguage, formatLocale, translate } from "@hotel/i18n";
import { additionalGuestOfferCopy } from "./guest-offer-copy.js";
import type { OfferSnapshot } from "./types.js";

type SupportedLanguage = "it" | "en";

export type Copy = ReturnType<typeof copyFor>;

export function languageFor(locale?: string): SupportedLanguage {
  return !locale?.trim() ? "it" : resolveLanguage(locale);
}

export function localeFor(locale?: string): string {
  const language = templateLanguageFor(locale);
  if (language && language !== "en" && language !== "it") return language;
  return formatLocale(languageFor(locale));
}

export function copyFor(locale?: string) {
  const language = templateLanguageFor(locale);
  const base = baseCopyFor(locale);
  return language && language !== "en" && language !== "it"
    ? { ...base, ...additionalGuestOfferCopy(language) }
    : base;
}

function baseCopyFor(locale?: string) {
  if (languageFor(locale) === "en") {
    return {
      greeting: (name: string) => `Hello ${name},`,
      emailIntro: "we have prepared your personalised stay proposal.",
      emailCta: "View your proposal",
      emailOutro: "We look forward to welcoming you.",
      whatsappIntro: "your personalised stay proposal is ready.",
      pageEyebrow: "Your stay proposal",
      emailTitle: "Stay proposal",
      stayOptions: "Stay options",
      testMode: "Test offer · No real booking will be created.",
      previewMode: "Offer preview · Read-only",
      stay: "Stay",
      lengthOfStay: "Length of stay",
      nights: (count: number) => `${count} ${count === 1 ? "night" : "nights"}`,
      guests: "Guests",
      adults: (count: number) => `${count} ${count === 1 ? "adult" : "adults"}`,
      children: (count: number) => `${count} ${count === 1 ? "child" : "children"}`,
      perStay: "Total stay",
      priceBreakdown: "Price breakdown", room: "Room", subtotal: "Subtotal", perNight: "per night",
      extraAdult: "Extra adults", extraChild: "Extra children", boardAdult: "Adult board supplement", boardChild: "Child board supplement",
      ages: (ages: string) => `ages ${ages}`,
      accommodation: "Accommodation & board", extras: "Extras", discount: "Discount", deposit: "Deposit", cancellationPolicy: "Cancellation policy",
      dueAtCheckIn: "Pay at check in day",
      extraChargeModes: { per_stay: "once per stay", per_night: "per night", per_guest: "per guest", per_guest_per_night: "per guest, per night" },
      roomOnly: "Room only",
      breakfast: "Breakfast included",
      board: "Board",
      boardNeedsConfirmation: "needs confirmation",
      boardNames: { BB: "Bed and breakfast", HB: "Half board", FB: "Full board" },
      upToGuests: (count: number) => `Up to ${count} ${count === 1 ? "guest" : "guests"}`,
      amenities: "Room amenities",
      photos: (count: number) => `${count} ${count === 1 ? "photo" : "photos"}`,
      openPhoto: (index: number, count: number) => `Open photo ${index} of ${count}`,
      closePhoto: "Close photo",
      previousPhoto: "Previous photo",
      nextPhoto: "Next photo",
      accept: "Accept proposal",
      expires: "Proposal expires",
      select: "Select this option",
      active: "Active",
      expiredTitle: "This reservation offer has expired",
      newBooking: "Make a new booking & check availability",
      expiredNext: "Visit our website to check current availability and make a new booking.",
      expired: "Expired",
      accepted: "Accepted",
      acceptedTitle: (guest: string) => `Dear ${guest},`,
      acceptedMessage: "Thank you for accepting our stay proposal.",
      selectedStay: "Selected stay",
      arrival: "Arrival",
      departure: "Departure",
      adultCount: "Adults",
      childCount: "Children",
      bookingPendingTitle: "Booking awaiting confirmation",
      bookingPending: "Please look out for the hotel’s confirmation email.",
      bookingConfirmed: requestStatusLabels.booked,
      revoked: "This proposal is no longer available.",
      noOptions: "No options are available.",
      title: (hotel: string) => `Stay proposal — ${hotel}`,
    };
  }

  return {
    greeting: (name: string) => `Gentile ${name},`,
    emailIntro: "abbiamo preparato la sua proposta di soggiorno personalizzata.",
    emailCta: "Vedi la proposta",
    emailOutro: "Saremo lieti di accoglierla.",
    whatsappIntro: "la sua proposta di soggiorno personalizzata è pronta.",
    pageEyebrow: "La sua proposta di soggiorno",
    emailTitle: "Proposta di soggiorno",
    stayOptions: "Opzioni di soggiorno",
    testMode: "Offerta di prova · Non verrà creata alcuna prenotazione reale.",
    previewMode: "Anteprima offerta · Sola lettura",
    stay: "Soggiorno",
    lengthOfStay: "Durata del soggiorno",
    nights: (count: number) => `${count} ${count === 1 ? "notte" : "notti"}`,
    guests: "Ospiti",
    adults: (count: number) => `${count} ${count === 1 ? "adulto" : "adulti"}`,
    children: (count: number) => `${count} ${count === 1 ? "bambino" : "bambini"}`,
    perStay: "Totale soggiorno",
    priceBreakdown: "Dettaglio del prezzo", room: "Camera", subtotal: "Subtotale", perNight: "a notte",
    extraAdult: "Adulti aggiuntivi", extraChild: "Bambini aggiuntivi", boardAdult: "Supplemento trattamento adulti", boardChild: "Supplemento trattamento bambini",
    ages: (ages: string) => `età ${ages}`,
    accommodation: "Soggiorno e trattamento", extras: "Servizi aggiuntivi", discount: "Sconto", deposit: "Caparra", cancellationPolicy: "Condizioni di cancellazione",
    dueAtCheckIn: "Da pagare il giorno del check-in",
    extraChargeModes: { per_stay: "una tantum", per_night: "a notte", per_guest: "a persona", per_guest_per_night: "a persona, a notte" },
    roomOnly: "Solo camera",
    breakfast: "Colazione inclusa",
    board: "Trattamento",
    boardNeedsConfirmation: "da confermare",
    boardNames: { BB: "Camera e colazione", HB: "Mezza pensione", FB: "Pensione completa" },
    upToGuests: (count: number) => `Fino a ${count} ${count === 1 ? "ospite" : "ospiti"}`,
    amenities: "Servizi in camera",
    photos: (count: number) => `${count} ${count === 1 ? "foto" : "foto"}`,
    openPhoto: (index: number, count: number) => `Apri la foto ${index} di ${count}`,
    closePhoto: "Chiudi la foto",
    previousPhoto: "Foto precedente",
    nextPhoto: "Foto successiva",
    accept: "Accetta la proposta",
    expires: "Scadenza della proposta",
    select: "Seleziona questa opzione",
    active: "Attiva",
    expiredTitle: "Questa offerta di prenotazione è scaduta",
    newBooking: "Nuova prenotazione e disponibilità",
    expiredNext: "Visiti il nostro sito per verificare la disponibilità attuale e fare una nuova prenotazione.",
    expired: "Scaduta",
    accepted: "Accettata",
    acceptedTitle: (guest: string) => `Gentile ${guest},`,
    acceptedMessage: "Grazie per aver accettato la nostra proposta di soggiorno.",
    selectedStay: "Soggiorno scelto",
    arrival: "Arrivo",
    departure: "Partenza",
    adultCount: "Adulti",
    childCount: "Bambini",
    bookingPendingTitle: "Prenotazione in attesa di conferma",
    bookingPending: "Le invieremo un’e-mail quando la prenotazione sarà confermata.",
    bookingConfirmed: translate("it", requestStatusLabels.booked),
    revoked: "Questa proposta non è più disponibile.",
    noOptions: "Nessuna opzione disponibile.",
    title: (hotel: string) => `Proposta di soggiorno — ${hotel}`,
  };
}

export function formatMoney(cents: number, locale?: string, currency = "EUR"): string {
  if (!Number.isSafeInteger(cents) || cents < 0) throw new Error("Price must be non-negative integer cents");
  return new Intl.NumberFormat(localeFor(locale), {
    style: "currency",
    currency,
  }).format(cents / 100);
}

export function formatDate(date: string, locale?: string, weekday = false): string {
  const value = new Date(`${date}T00:00:00.000Z`);
  if (Number.isNaN(value.getTime()) || value.toISOString().slice(0, 10) !== date) {
    throw new Error(`Invalid calendar date: ${date}`);
  }
  return new Intl.DateTimeFormat(localeFor(locale), {
    day: "numeric",
    month: weekday ? "short" : "long",
    ...(weekday ? { weekday: "short" } : {}),
    year: "numeric",
    timeZone: "UTC",
  }).format(value);
}

export function formatStay(snapshot: OfferSnapshot, locale?: string): string {
  return `${formatDate(snapshot.guestSnapshot.checkIn, locale)} – ${formatDate(snapshot.guestSnapshot.checkOut, locale)}`;
}

export function formatGuests(snapshot: OfferSnapshot, locale?: string): string {
  const copy = copyFor(locale);
  const children = snapshot.guestSnapshot.occupancy.childAges.length;
  return [
    copy.adults(snapshot.guestSnapshot.occupancy.adults),
    children > 0 ? copy.children(children) : null,
  ]
    .filter((value): value is string => value !== null)
    .join(", ");
}
