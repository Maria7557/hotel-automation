import { DEFAULT_PROPOSAL_DEADLINE_HOURS, expirationSettingsSchema, guestEmailLanguageFor, hotelSchema, inquirySchema, offerSettingsSchema, paymentAvailabilitySettingsSchema, requestedDateRanges, proposalExpiresAt, ratePeriodSchema, roomSchema, type AvailabilityRoom, type CalendarRange, type ExpirationSettings, type OfferEditorData, type OfferMessageHistoryEntry, type OfferQuote, type OfferSettings, type OfferSettingsUpdate, type PaymentAvailabilitySettings, type SendReservationOffersInput } from "@hotel/contracts";
import { buildOfferDraft, calculateOfferTotal, matchCustomRoomSlots, matchingRoomCase, matchRequestedRooms, roomInventorySlots, type RoomCapacityPreference } from "@hotel/domain";
import type { AutomaticOfferRules } from "@hotel/contracts";
import { demoOfferSnapshot } from "@hotel/templates";
import { hasAcceptedOffer } from "../requests/status";
import type { HotelRequest, Room, RoomReference } from "./types";

let settings: OfferSettings = offerSettingsSchema.parse({ extras: [
  { id: "10000000-0000-4000-8000-000000000001", name: "Covered parking", description: "A reserved space for your stay", unitPriceCents: 1400, chargeMode: "per_night" },
  { id: "10000000-0000-4000-8000-000000000002", name: "Station transfer", description: "Return transfer to the train station", unitPriceCents: 2500, chargeMode: "per_stay" },
], cancellationPolicy: "Free cancellation up to 7 days before arrival. Later cancellations are charged the deposit." });
let expirations = expirationSettingsSchema.parse({});
let paymentAvailability = paymentAvailabilitySettingsSchema.parse({});
const timestamp = "2026-01-01T00:00:00Z";
const hotel = hotelSchema.parse({ id: "demo", ownerUserId: "demo", name: "Casa Aurelia", currency: "EUR", createdAt: timestamp, updatedAt: timestamp });
const rooms = [
  { name: "Deluxe Room", category: "deluxe", roomCount: 4, maxAdults: 2, maxChildren: 1, maxGuests: 3, amenities: ["Wi-Fi", "Air conditioning", "Balcony"] },
  { name: "Junior Suite", category: "premium", roomCount: 2, maxAdults: 3, maxChildren: 2, maxGuests: 4, amenities: ["Wi-Fi", "Minibar", "Balcony"] },
  { name: "Family Room", category: "superior", roomCount: 3, maxAdults: 4, maxChildren: 3, maxGuests: 6, amenities: ["Wi-Fi", "Air conditioning", "Kitchen"] },
  { name: "Classic Double", roomCount: 6, maxAdults: 2, maxChildren: 1, maxGuests: 3, amenities: ["Wi-Fi"] },
].map((room, index) => roomSchema.parse({
  id: `00000000-0000-4000-8000-00000000000${index + 1}`, hotelId: hotel.id, ...room,
  roomNumbers: index > 1 ? [] : Array.from({ length: room.roomCount }, (_, offset) => String((index + 1) * 100 + offset + 1)),
  beds: [{ type: "double", count: 1 }], createdAt: timestamp, updatedAt: timestamp,
}));
export { rooms as demoRooms };
export const demoRates = rooms.flatMap((room, index) => (["BB", "HB", "FB"] as const).map((mealPlan, boardIndex) => ratePeriodSchema.parse({
  id: `${room.id}:${mealPlan}`, hotelId: hotel.id, roomId: room.id, planCode: "standard", planName: "Flexible rate",
  mealPlan, start: "2026-01-01", endExclusive: "2032-01-01", nightlyBaseCents: [14000, 19000, 18000, 21000][index]! + boardIndex * 2000,
  includedAdults: 2, includedChildren: 0, extraAdultCents: 4000, extraChildCents: 1500,
  createdAt: timestamp, updatedAt: timestamp,
})));

export function demoRoomReference(name: string): RoomReference | undefined {
  const room = rooms.find((item) => item.name === name);
  return room && { roomId: room.id, roomName: room.name };
}

export function findDemoRoom(roomId: string): Room | undefined {
  const sample = demoOfferSnapshot.options.find((item) => item.roomId === roomId);
  const room = rooms.find((item) => item.id === roomId || item.name === sample?.roomName);
  if (!room) return undefined;
  const photo = (sample ?? demoOfferSnapshot.options.find((item) => item.roomName === room.name))?.roomSnapshot;
  return { ...room, maxChildAge: room.maxChildAge ?? null, photoUrls: (photo?.photos ?? room.photos).map(({ url }) => url) };
}

export function getDemoPaymentAvailability() {
  return { rule: paymentAvailability, rooms: [] };
}

export function saveDemoPaymentAvailability(rule: Pick<PaymentAvailabilitySettings, "enabled">) {
  paymentAvailability = paymentAvailabilitySettingsSchema.parse(rule);
  return getDemoPaymentAvailability();
}

export function getDemoExpirationSettings() { return { ...expirations }; }
export function saveDemoExpirationSettings(value: ExpirationSettings) {
  expirations = expirationSettingsSchema.parse(value);
  return getDemoExpirationSettings();
}

export function getDemoOfferSettings(): OfferSettings { return { ...structuredClone(settings), proposalDeadlineHours: expirations.offerLinkHours }; }
export function saveDemoOfferSettings(value: OfferSettingsUpdate | { automaticRules: AutomaticOfferRules }): OfferSettings {
  settings = offerSettingsSchema.parse({ ...settings, ...value,
    ...("alternativeStayMessages" in value && value.alternativeStayMessages
      ? { alternativeStayMessages: { ...settings.alternativeStayMessages, ...value.alternativeStayMessages } } : {}),
  });
  return getDemoOfferSettings();
}

export function newDemoProposalExpiry(): string {
  return proposalExpiresAt(new Date(), expirations.offerLinkHours).toISOString();
}

type RequestStay = Pick<HotelRequest, "id" | "guestName" | "checkIn" | "checkOut" | "occupancy" | "mealPlan" | "details">;
function demoCapacityRule() {
  return { rule: settings.automaticRules.roomCapacity,
    requestDate: new Intl.DateTimeFormat("en-CA", { timeZone: hotel.timezone }).format(new Date()) };
}

function draftFor(request: RequestStay, choice?: SendReservationOffersInput["offers"][number], selectPreferredRoom = false, capacityRule?: RoomCapacityPreference, multiCategoryOffer?: OfferSettings["multiCategoryOffer"]) {
  return buildOfferDraft({ hotel, rooms: choice ? rooms.filter(({ id }) => id === choice.roomId) : rooms, ratePeriods: demoRates, weeklyStaysOnly: settings.weeklyStaysOnly, selectPreferredRoom, capacityRule, ...(multiCategoryOffer && { multiCategoryOffer }),
    inquiry: inquirySchema.parse({ id: request.id, hotelId: hotel.id, guest: { name: request.guestName, email: "guest@example.com" },
      checkIn: choice?.checkIn ?? request.checkIn, checkOut: choice?.checkOut ?? request.checkOut,
      occupancy: choice?.occupancy ?? request.occupancy, mealPlan: choice?.mealPlan ?? request.mealPlan, createdAt: timestamp }) });
}
export function quoteDemoOffer(request: RequestStay, choice: SendReservationOffersInput["offers"][number]): OfferQuote {
  const result = draftFor(request, choice);
  if (!result.ok && result.issues.some(({ type }) => type === "weekly_stay_required")) {
    throw new Error("Choose a stay of 7, 14, 21 nights or another multiple of 7.");
  }
  const option = result.ok ? result.draft.options.find((item) => !choice.planCode || item.planCode === choice.planCode) : null;
  if (!option) throw new Error("No matching rate. Check the room, dates, guests and board.");
  const checkIn = choice.checkIn ?? request.checkIn;
  const checkOut = choice.checkOut ?? request.checkOut;
  const occupancy = choice.occupancy ?? request.occupancy;
  const extraIds = choice.extraIds ?? settings.extras.filter((extra) => extra.active && extra.defaultSelected).map(({ id }) => id);
  const extras = extraIds.map((id) => {
    const extra = settings.extras.find((extra) => extra.id === id && extra.active);
    if (!extra) throw new Error("A selected extra is no longer available.");
    return extra;
  });
  const rateDiscountCents = option.rateDiscountCents ?? 0;
  const pricing = calculateOfferTotal({ accommodationCents: option.totalCents + rateDiscountCents, rateDiscountCents, nights: (Date.parse(checkOut) - Date.parse(checkIn)) / 86400000,
    guests: occupancy.adults + occupancy.childAges.length, extras, discountPercent: choice.discountPercent ?? 0, depositPercent: choice.depositPercent ?? settings.defaultDepositPercent });
  if (choice.attachPayment && pricing.depositCents <= 0) throw new Error("Set a positive deposit before attaching payment.");
  return { roomId: option.roomId, roomName: option.roomName, planCode: option.planCode, planName: choice.planName ?? option.planName,
    checkIn, checkOut, occupancy, mealPlan: option.mealPlan, currency: "EUR", description: choice.description ?? "", note: choice.note,
    pricingSource: "rates", nights: option.nights, cancellationPolicy: settings.cancellationPolicy,
    ...(option.rateDiscountLines ? { rateDiscountLines: option.rateDiscountLines } : {}),
    ...(option.roomDiscountLines ? { roomDiscountLines: option.roomDiscountLines } : {}),
    ...(choice.attachPayment ? { attachPayment: true } : {}), ...pricing };
}
export function demoOfferEditor(request: RequestStay, selectPreferredRoom = false): OfferEditorData {
  const alternativeDates = !!request.details?.alternativeDates?.length;
  const capacityRule = selectPreferredRoom ? demoCapacityRule() : undefined;
  const suggestions = requestedDateRanges(request, request.details).flatMap((range) => {
    const stay = { ...request, ...range };
    const result = draftFor(stay, undefined, selectPreferredRoom || alternativeDates, capacityRule,
      selectPreferredRoom && !alternativeDates ? settings.multiCategoryOffer : undefined);
    return result.ok ? result.draft.options.map(({ roomId, planCode }) => quoteDemoOffer(stay, { roomId, planCode, note: "" })) : [];
  });
  return { settings: getDemoOfferSettings(), rooms, plans: demoRates.map(({ roomId, planCode, planName, mealPlan }) => ({ roomId, planCode, planName, mealPlan })), suggestions };
}
export function demoHasCustomRoomCase(request: RequestStay) {
  const parties = [request, ...(request.details?.additionalRooms ?? [])];
  return requestedDateRanges(request, request.details).some((stay) =>
    parties.some((party) => matchingRoomCase(settings.customRoomCases, { ...party, ...stay })));
}

export function quoteDemoRoomStays(request: RequestStay, availabilityFor: (range: CalendarRange) => AvailabilityRoom[]): OfferQuote[][] {
  const capacityRule = demoCapacityRule();
  const requestedRooms = [request, ...(request.details?.additionalRooms ?? [])];
  const capacities = new Map(rooms.map(({ id, maxGuests }) => [id, maxGuests]));
  const preferences = new Map(rooms.map(({ id, bookingPreference }) => [id, bookingPreference]));
  const partySizes = requestedRooms.map(({ occupancy }) => occupancy.adults + occupancy.childAges.length);
  const primaryCases = requestedRooms.map((party) =>
    matchingRoomCase(settings.customRoomCases, { ...party, checkIn: request.checkIn, checkOut: request.checkOut }));
  const primaryCustom = primaryCases.some(Boolean);
  const dates = requestedDateRanges(request, request.details).filter((stay) => !primaryCustom ||
    primaryCases.every((rule, index) => !rule || matchingRoomCase([rule], { ...requestedRooms[index]!, ...stay })));
  const matches = dates.flatMap(({ checkIn, checkOut }) => {
    const inventory = availabilityFor({ start: checkIn, endExclusive: checkOut });
    const nights = (Date.parse(checkOut) - Date.parse(checkIn)) / 86_400_000;
    const slots = roomInventorySlots(inventory, nights, requestedRooms.length)
      .sort((left, right) => (preferences.get(right) ?? 0) - (preferences.get(left) ?? 0));
    const stays = requestedRooms.map(({ occupancy, mealPlan }) => ({ ...request, checkIn, checkOut, occupancy, mealPlan }));
    const cases = primaryCustom ? primaryCases : stays.map((stay) => matchingRoomCase(settings.customRoomCases, stay));
    const candidates = stays.map((stay, index) => new Map(rooms.flatMap(({ id: roomId }) => {
      if (cases[index]?.rooms.some((room) => room.roomId === roomId && room.excluded)) return [];
      const result = draftFor(stay, { roomId, note: "" }, false, cases[index] ? undefined : capacityRule);
      const option = result.ok && result.draft.options[0];
      return option ? [[roomId, option.planCode] as const] : [];
    })));
    const assigned = cases.some(Boolean) ? matchCustomRoomSlots(inventory, 0, nights, candidates.map((options, index) => ({
      roomIds: [...options.keys()].sort((a, b) => cases[index] ? 0
        : Number(capacities.get(b) === partySizes[index]) - Number(capacities.get(a) === partySizes[index]) ||
          (preferences.get(b) ?? 0) - (preferences.get(a) ?? 0)),
      rule: cases[index],
    }))) : matchRequestedRooms(slots, candidates, partySizes, capacities)?.map((roomId) => ({ roomId, unit: undefined }));
    return assigned ? [stays.map((stay, index) => {
      const { roomId, unit } = assigned[index]!;
      return { ...quoteDemoOffer(stay, { roomId, planCode: candidates[index]!.get(roomId)!, note: "" }),
        ...(unit ? { assignedRoomNumber: unit.number } : {}) };
    })] : [];
  });
  return matches.length ? requestedRooms.map((_, index) => matches.map((match) => match[index]!)) : [];
}

export function prefillDemoOffers(request: HotelRequest): HotelRequest {
  if (request.offers !== undefined || request.totalCents <= 0 || request.attentionReason === "manual_review") return request;
  const room = rooms.find(({ name }) => name === request.roomLabel) ?? rooms[0]!;
  const offerId = `00000000-0000-4000-9000-${request.reservationNumber.padStart(12, "0")}`;
  const expiresAt = request.offerExpiresAt ?? newDemoProposalExpiry();
  request.currentOfferId = offerId;
  request.offerExpiresAt = expiresAt;
  request.offers = [{ id: `${offerId}:0`, roomId: room.id, roomName: room.name, planCode: "standard", planName: "Flexible rate",
    checkIn: request.checkIn, checkOut: request.checkOut, occupancy: request.occupancy, mealPlan: request.mealPlan, currency: "EUR",
    accommodationCents: request.totalCents, totalCents: request.totalCents, extras: [], discountPercent: 0, discountCents: 0,
    depositPercent: 30, depositCents: Math.round(request.totalCents * 0.3), cancellationPolicy: settings.cancellationPolicy,
    note: "", description: "", pricingSource: "rates", expiresAt, status: hasAcceptedOffer(request) ? "accepted" : "available" }];
  const messageHistory = (["email", "whatsapp"] as const).flatMap((channel): OfferMessageHistoryEntry[] => {
    const delivery = request[channel];
    if (delivery.status !== "sent" || !delivery.recipient) return [];
    return [{
      id: `${offerId}:${channel}`,
      groupId: offerId,
      template: { channel, kind: "stay_proposal", language: guestEmailLanguageFor(request.locale) },
      sentAt: delivery.processedAt ?? request.offerSentAt ?? request.receivedAt,
      recipient: delivery.recipient,
    }];
  }).sort((a, b) => b.sentAt.localeCompare(a.sentAt));
  request.proposals = [{ id: offerId, links: null, reactivation: null, validityHours: DEFAULT_PROPOSAL_DEADLINE_HOURS, messageHistory }];
  return request;
}
