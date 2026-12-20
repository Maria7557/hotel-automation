import { randomUUID } from "node:crypto";
import { enumerateNights, firstAvailableDay, nearestCalendarDay, roomAvailabilityForRange, type AvailabilityEntry } from "@hotel/domain";
import { snapshotRoomNameTranslations } from "../../src/lib/room-name-translations.js";
import { stayPricing } from "../../src/lib/accepted-stay.js";
import { AppError, errors } from "../../src/lib/errors.js";
import { paymentLinkExpired } from "../../src/lib/payment-delivery.js";
import type { DepositPayment, InquiryRecord, OfferRecord, RatePeriodProfile, Repositories, RoomProfile } from "../../src/repositories/types.js";

type Reservations = { inquiries: Map<string, InquiryRecord>; offers: Map<string, OfferRecord>; payments: Map<string, DepositPayment> };

function heldStays({ inquiries, offers, payments }: Reservations, hotelId: string) {
  return [...inquiries.values()].flatMap((inquiry) => {
    if (inquiry.hotelId !== hotelId || !inquiry.currentOfferId || inquiry.bookingCancelledAt) return [];
    const offer = offers.get(inquiry.currentOfferId);
    if (!offer || offer.hotelId !== hotelId || offer.inquiryId !== inquiry.id) return [];
    const payment = [...payments.values()].find((row) => row.offerVersionId === offer.id);
    if (!offer.acceptedAt && !inquiry.bookingFinalisedAt && (!payment || (!payment.paidAt && paymentLinkExpired(payment, new Date())))) return [];
    const options = offer.snapshot.options;
    const selected = Array.isArray(options) ? options[offer.selectedOptionIndex ?? 0] : null;
    return [{ inquiry, selected, roomId: selected?.roomId ?? null, roomName: selected?.roomName ?? null }];
  });
}

export function memoryRoomAvailability(rooms: Map<string, RoomProfile>, reservations: Reservations,
  ratePeriods: Map<string, RatePeriodProfile>,
): Repositories["roomAvailability"] {
  const entries = new Map<string, AvailabilityEntry>();
  const units = new Map<string, string>();
  function inventory(hotelId: string) {
    return [...rooms.values()].filter((room) => room.active && room.hotelId === hotelId)
      .map(({ id: roomId, name, nameTranslations, roomCount, maxAdults, maxChildren, maxGuests, bookingPreference, beds, amenities, roomNumbers, rateDiscounts }) => ({
        roomId, name, ...(nameTranslations ? { nameTranslations } : {}), roomCount, maxAdults, maxChildren, maxGuests, bookingPreference, beds, amenities, rateDiscounts,
        units: roomNumbers.map((number) => {
          const key = hotelId + number.toLowerCase();
          if (!units.has(key)) units.set(key, randomUUID());
          return { id: units.get(key)!, number };
        }),
      }));
  }
  function staysFor(hotelId: string, purpose: "calendar" | "automatic-offer") {
    return heldStays(reservations, hotelId)
      .filter(({ inquiry }) => purpose === "automatic-offer" || inquiry.bookingFinalisedAt)
      .map(({ inquiry: { checkIn, checkOut }, roomId, selected }) => ({ checkIn, checkOut, roomId, roomUnitId: selected?.roomUnitId }));
  }
  function ratesFor(hotelId: string) {
    return [...ratePeriods.values()].filter((rate) => rate.hotelId === hotelId && rate.active);
  }
  return {
    async list(hotelId, range, purpose = "calendar") {
      const rates = purpose === "calendar" ? ratesFor(hotelId) : undefined;
      return roomAvailabilityForRange(inventory(hotelId), [...entries.values()], range, staysFor(hotelId, purpose), rates);
    },
    async nearestDay(hotelId, day) {
      return firstAvailableDay(day, inventory(hotelId), [...entries.values()], staysFor(hotelId, "calendar"), ratesFor(hotelId));
    },
    async update(hotelId, { roomId, roomUnitId, start, endExclusive, availableCount }) {
      const room = inventory(hotelId).find((row) => row.roomId === roomId);
      if (!room || (roomUnitId && !room.units.some(({ id }) => id === roomUnitId))) throw errors.roomNotFound();
      if (availableCount !== null && availableCount > room.roomCount) {
        throw new AppError(422, "AVAILABILITY_EXCEEDS_CAPACITY", "Availability exceeds the room count. Refresh and try again.");
      }
      for (const night of enumerateNights(start, endExclusive)) {
        const key = (roomUnitId ?? roomId) + night;
        if (availableCount === null) entries.delete(key);
        else entries.set(key, { night, roomId: roomUnitId ? null : roomId, roomUnitId: roomUnitId ?? null, availableCount });
      }
    },
  };
}

export function memoryReservationSchedule(rooms: Map<string, RoomProfile>, reservations: Reservations): Repositories["reservationSchedule"] {
  return {
    async nearestDay(hotelId, day) {
      const stays = heldStays(reservations, hotelId).filter(({ inquiry }) => inquiry.bookingFinalisedAt);
      return nearestCalendarDay(day, stays.map(({ inquiry }) => ({ start: inquiry.checkIn, endInclusive: inquiry.checkOut })));
    },
    async roomCapacity(hotelId) {
      return [...rooms.values()].filter((room) => room.active && room.hotelId === hotelId)
        .reduce((total, room) => total + room.roomCount, 0);
    },
    async list(hotelId, { start, endExclusive }) {
      return heldStays(reservations, hotelId)
        .filter(({ inquiry }) => inquiry.bookingFinalisedAt && inquiry.checkIn < endExclusive && inquiry.checkOut >= start)
        .map(({ inquiry: { id, checkIn, checkOut, guestName, reservationNumber, currentOfferId, occupancy }, roomId, roomName, selected }) => {
          const payment = [...reservations.payments.values()].find((row) => row.inquiryId === id && row.offerVersionId === currentOfferId);
          const room = roomId ? rooms.get(roomId) : undefined;
          const categoryRoomNumbers = room?.hotelId === hotelId && !room.archived ? room.roomNumbers : [];
          const translations = room?.hotelId === hotelId && !room.archived
            ? room.nameTranslations ?? {}
            : snapshotRoomNameTranslations(selected?.roomSnapshot);
          return { id, reservationNumber, guestName, checkIn, checkOut, roomId, roomName,
            guestCounts: { adults: occupancy.adults, children: occupancy.childAges.length },
            ...(translations && Object.keys(translations).length ? { roomNameTranslations: translations } : {}),
            categoryRoomNumbers, ...(selected?.assignedRoomNumber ? { assignedRoomNumber: selected.assignedRoomNumber } : {}),
            pricing: stayPricing(selected, payment) };
        })
        .sort((a, b) => a.checkIn.localeCompare(b.checkIn) || Number(a.reservationNumber) - Number(b.reservationNumber));
    },
  };
}
