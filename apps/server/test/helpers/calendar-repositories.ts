import { randomUUID } from "node:crypto";
import { enumerateNights, roomAvailabilityForRange, type AvailabilityEntry } from "@hotel/domain";
import { AppError, errors } from "../../src/lib/errors.js";
import type { InquiryRecord, OfferRecord, Repositories, RoomProfile } from "../../src/repositories/types.js";

export function memoryRoomAvailability(rooms: Map<string, RoomProfile>): Repositories["roomAvailability"] {
  const entries = new Map<string, AvailabilityEntry>();
  const units = new Map<string, string>();
  function inventory(hotelId: string) {
    return [...rooms.values()].filter((room) => room.active && room.hotelId === hotelId)
      .map(({ id: roomId, name, roomCount, roomNumbers }) => ({
        roomId, name, roomCount,
        units: roomNumbers.map((number) => {
          const key = hotelId + number.toLowerCase();
          if (!units.has(key)) units.set(key, randomUUID());
          return { id: units.get(key)!, number };
        }),
      }));
  }
  return {
    async list(hotelId, range) {
      return roomAvailabilityForRange(inventory(hotelId), [...entries.values()], range);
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

export function memoryReservationSchedule(
  inquiries: Map<string, InquiryRecord>, offers: Map<string, OfferRecord>,
): Repositories["reservationSchedule"] {
  return {
    async list(hotelId, { start, endExclusive }) {
      return [...inquiries.values()].flatMap((inquiry) => {
        const { checkIn, checkOut, guestName, reservationNumber, currentOfferId } = inquiry;
        if (inquiry.hotelId !== hotelId || !currentOfferId || checkIn >= endExclusive || checkOut < start) return [];
        const offer = offers.get(currentOfferId);
        if (!offer?.acceptedAt || offer.hotelId !== hotelId || offer.inquiryId !== inquiry.id) return [];
        const options = offer.snapshot.options;
        const roomName = Array.isArray(options) ? options[offer.selectedOptionIndex ?? 0]?.roomName : null;
        return [{ reservationNumber, guestName, checkIn, checkOut, roomName: roomName ?? null, confirmed: !!inquiry.bookingFinalisedAt }];
      }).sort((a, b) => a.checkIn.localeCompare(b.checkIn) || Number(a.reservationNumber) - Number(b.reservationNumber));
    },
  };
}
