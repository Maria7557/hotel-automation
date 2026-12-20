import { and, asc, eq, gt, gte, inArray, isNotNull, isNull, lt, or, sql } from "drizzle-orm";
import type { AvailabilityRoom, AvailabilityUpdate, CalendarRange, CalendarRatePeriod } from "@hotel/contracts";
import { enumerateNights, firstAvailableDay, roomAvailabilityForRange, type AvailabilityInventory } from "@hotel/domain";
import type { Database } from "../db/client.js";
import { depositPayments, inquiries, offerVersions, ratePeriods, roomAvailability, rooms, roomUnits } from "../db/schema.js";
import { AppError, errors } from "../lib/errors.js";

export interface RoomAvailabilityRepository {
  list(hotelId: string, range: CalendarRange, purpose?: "calendar" | "automatic-offer"): Promise<AvailabilityRoom[]>;
  nearestDay(hotelId: string, day: string): Promise<string | null>;
  update(hotelId: string, input: AvailabilityUpdate): Promise<void>;
}

export function activeRooms(hotelId: string) {
  return and(eq(rooms.hotelId, hotelId), eq(rooms.active, true), isNull(rooms.deletedAt));
}

function activeCalendarRates(hotelId: string) {
  return and(activeRooms(hotelId), eq(ratePeriods.active, true), isNull(ratePeriods.deletedAt));
}

async function readAvailabilityInputs(
  tx: Pick<Database, "select">, hotelId: string, range: CalendarRange, purpose: "calendar" | "automatic-offer",
) {
  const inventory = new Map<string, AvailabilityInventory>();
  const rows = await tx.select({
    roomId: rooms.id, name: rooms.name, nameTranslations: rooms.nameTranslations, roomCount: rooms.roomCount, beds: rooms.beds, amenities: rooms.amenities,
    maxAdults: rooms.maxAdults, maxChildren: rooms.maxChildren, maxGuests: rooms.maxGuests, bookingPreference: rooms.bookingPreference,
    rateDiscounts: rooms.rateDiscounts, unit: { id: roomUnits.id, number: roomUnits.number },
  }).from(rooms)
    .leftJoin(roomUnits, and(eq(roomUnits.roomId, rooms.id), eq(roomUnits.hotelId, hotelId)))
    .where(activeRooms(hotelId)).orderBy(asc(rooms.name), asc(rooms.id), asc(roomUnits.number));
  for (const { unit, beds, rateDiscounts, ...category } of rows) {
    const room = inventory.get(category.roomId) ?? { ...category, beds: beds as AvailabilityRoom["beds"], units: [],
      ...(purpose === "calendar" ? { rateDiscounts } : {}) };
    if (unit) room.units.push(unit);
    inventory.set(category.roomId, room);
  }

  const entries = await tx.select({
    roomId: roomAvailability.roomId, roomUnitId: roomAvailability.roomUnitId,
    night: roomAvailability.night, availableCount: roomAvailability.availableCount,
  }).from(roomAvailability).where(and(
    gte(roomAvailability.night, range.start), lt(roomAvailability.night, range.endExclusive),
    or(
      inArray(roomAvailability.roomId, tx.select({ id: rooms.id }).from(rooms).where(activeRooms(hotelId))),
      inArray(roomAvailability.roomUnitId, tx.select({ id: roomUnits.id }).from(roomUnits)
        .innerJoin(rooms, eq(rooms.id, roomUnits.roomId)).where(and(eq(roomUnits.hotelId, hotelId), activeRooms(hotelId)))),
    ),
  ));
  const confirmed = isNotNull(inquiries.bookingFinalisedAt);
  // Automatic quoting also honors provisional holds and checks applicable
  // rates during pricing. The staff calendar follows the confirmed schedule.
  const stayStatus = purpose === "calendar" ? confirmed : or(confirmed, isNotNull(offerVersions.acceptedAt),
    isNotNull(depositPayments.paidAt), gt(depositPayments.expiresAt, new Date()));
  const option = sql`${offerVersions.snapshot}->'options'->coalesce(${offerVersions.selectedOptionIndex}, 0)`;
  const stayQuery = tx.select({
    roomId: sql<string | null>`${option}->>'roomId'`,
    roomUnitId: sql<string | null>`${option}->>'roomUnitId'`,
    checkIn: inquiries.checkIn, checkOut: inquiries.checkOut,
  }).from(inquiries)
    .innerJoin(offerVersions, and(eq(offerVersions.id, inquiries.currentOfferId),
      eq(offerVersions.inquiryId, inquiries.id), eq(offerVersions.hotelId, hotelId)));
  const stays = await (purpose === "calendar" ? stayQuery : stayQuery.leftJoin(depositPayments,
    and(eq(depositPayments.offerVersionId, offerVersions.id), eq(depositPayments.inquiryId, inquiries.id))))
    .where(and(eq(inquiries.hotelId, hotelId), isNull(inquiries.bookingCancelledAt),
      stayStatus, lt(inquiries.checkIn, range.endExclusive), gt(inquiries.checkOut, range.start)));
  const activeRates = purpose === "calendar" ? await tx.select({
    roomId: ratePeriods.roomId, start: ratePeriods.startDate, endExclusive: ratePeriods.endDateExclusive,
    nightlyBaseCents: ratePeriods.nightlyPriceCents, currency: ratePeriods.currency,
    mealPlan: ratePeriods.mealPlan, planCode: ratePeriods.planKey,
    weeklyPrices: ratePeriods.weeklyPrices, packagePricing: ratePeriods.packagePricing,
    includedAdults: ratePeriods.includedAdults, includedChildren: ratePeriods.includedChildren,
    extraAdultCents: ratePeriods.extraAdultCents, extraChildCents: ratePeriods.extraChildCents,
    boardAdultCents: ratePeriods.boardAdultCents, boardChildCents: ratePeriods.boardChildCents,
    maxChildAge: ratePeriods.childMaxAge,
  }).from(ratePeriods).innerJoin(rooms, eq(rooms.id, ratePeriods.roomId)).where(and(
    activeCalendarRates(hotelId),
    lt(ratePeriods.startDate, range.endExclusive), gt(ratePeriods.endDateExclusive, range.start),
  )) : undefined;
  return { inventory: [...inventory.values()], entries, stays, activeRates: activeRates?.map(
    ({ mealPlan, weeklyPrices, packagePricing, ...rate }): CalendarRatePeriod => ({
      ...rate, mealPlan: mealPlan as CalendarRatePeriod["mealPlan"],
      ...(weeklyPrices ? { weeklyPrices } : {}), ...(packagePricing ? { packagePricing } : {}),
    })) };
}

export async function readRoomAvailability(
  tx: Pick<Database, "select">, hotelId: string, range: CalendarRange, purpose: "calendar" | "automatic-offer",
) {
  const { inventory, entries, stays, activeRates } = await readAvailabilityInputs(tx, hotelId, range, purpose);
  return roomAvailabilityForRange(inventory, entries, range, stays, activeRates);
}

export class PostgresRoomAvailabilityRepository implements RoomAvailabilityRepository {
  constructor(private readonly db: Database) {}

  async list(hotelId: string, range: CalendarRange, purpose: "calendar" | "automatic-offer" = "calendar") {
    return this.db.transaction((tx) => readRoomAvailability(tx, hotelId, range, purpose),
      { isolationLevel: "repeatable read", accessMode: "read only" });
  }

  async nearestDay(hotelId: string, day: string) {
    return this.db.transaction(async (tx) => {
      const { inventory, entries, stays, activeRates } = await readAvailabilityInputs(tx, hotelId,
        { start: day, endExclusive: "9999-12-31" }, "calendar");
      return firstAvailableDay(day, inventory, entries, stays, activeRates ?? []);
    }, { isolationLevel: "repeatable read", accessMode: "read only" });
  }

  async update(hotelId: string, { roomId, roomUnitId, start, endExclusive, availableCount }: AvailabilityUpdate) {
    await this.db.transaction(async (tx) => {
      // Serialize overlapping range edits and inventory changes for this category.
      const [room] = await tx.select({ count: rooms.roomCount }).from(rooms)
        .where(and(activeRooms(hotelId), eq(rooms.id, roomId))).for("update");
      if (!room) throw errors.roomNotFound();
      if (roomUnitId) {
        const [unit] = await tx.select({ id: roomUnits.id }).from(roomUnits).where(and(
          eq(roomUnits.hotelId, hotelId), eq(roomUnits.roomId, roomId), eq(roomUnits.id, roomUnitId),
        )).for("update");
        if (!unit) throw errors.roomNotFound();
      }
      const target = roomUnitId ? roomAvailability.roomUnitId : roomAvailability.roomId;
      if (availableCount === null) {
        await tx.delete(roomAvailability).where(and(eq(target, roomUnitId ?? roomId),
          gte(roomAvailability.night, start), lt(roomAvailability.night, endExclusive)));
        return;
      }
      if (availableCount > room.count) {
        throw new AppError(422, "AVAILABILITY_EXCEEDS_CAPACITY", "Availability exceeds the room count. Refresh and try again.");
      }
      const values = enumerateNights(start, endExclusive).map((night) => ({
        roomId: roomUnitId ? null : roomId, roomUnitId: roomUnitId ?? null, night, availableCount,
      }));
      await tx.insert(roomAvailability).values(values).onConflictDoUpdate({
        target: [target, roomAvailability.night], set: { availableCount, updatedAt: new Date() },
      });
    });
  }
}
