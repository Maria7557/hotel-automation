import type { AvailabilityRoom } from "@hotel/contracts";
import { roomCapacityPriority, roomFitsGuestCounts, type RoomCapacityPreference } from "@hotel/domain";
import { normalizeRoomAmenities, rankRoomFeatures } from "@hotel/i18n";

export type AvailabilityFilters = {
  category: string;
  adults: number;
  childAges: number[];
  nights: number;
  features: string[];
  applyOfferRules: boolean;
};

export const defaultAvailabilityFilters: AvailabilityFilters = { category: "", adults: 1, childAges: [], nights: 1, features: [], applyOfferRules: true };

export const availabilityFeatures = rankRoomFeatures;

export function summarizeAvailability(rooms: AvailabilityRoom[], nightIndex: number) {
  let count = 0;
  let noRate = rooms.length > 0;
  for (const { nights } of rooms) {
    const night = nights[nightIndex]!;
    if (night.hasRate === false) continue;
    noRate = false;
    count += night.available;
  }
  return { count, noRate };
}

export function filterAvailability(
  rooms: AvailabilityRoom[],
  { category, adults, childAges, features, applyOfferRules }: AvailabilityFilters,
  offerCapacity?: RoomCapacityPreference & { checkIn: string },
) {
  const selected = rooms.find((room) => room.roomId === category);
  const options = features.length ? availabilityFeatures(rooms) : [];
  const required = features.filter((feature) => options.includes(feature));
  return (selected ? [selected] : rooms).filter((room) => {
    if (!roomFitsGuestCounts(room, adults, childAges.length)) return false;
    if (applyOfferRules && offerCapacity &&
      roomCapacityPriority(room.maxGuests - adults - childAges.length, offerCapacity.checkIn, offerCapacity) === undefined) return false;
    if (!required.length) return true;
    const amenities = normalizeRoomAmenities(room.amenities);
    return required.every((feature) => amenities.includes(feature));
  });
}
