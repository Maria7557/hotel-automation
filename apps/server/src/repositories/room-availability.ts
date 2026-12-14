import { and, asc, eq, gte, inArray, isNull, lt, or } from "drizzle-orm";
import type { AvailabilityRoom, AvailabilityUpdate, CalendarRange } from "@hotel/contracts";
import { enumerateNights, roomAvailabilityForRange, type AvailabilityInventory } from "@hotel/domain";
import type { Database } from "../db/client.js";
import { roomAvailability, rooms, roomUnits } from "../db/schema.js";
import { AppError, errors } from "../lib/errors.js";

export interface RoomAvailabilityRepository {
  list(hotelId: string, range: CalendarRange): Promise<AvailabilityRoom[]>;
  update(hotelId: string, input: AvailabilityUpdate): Promise<void>;
}

function activeRooms(hotelId: string) {
  return and(eq(rooms.hotelId, hotelId), eq(rooms.active, true), isNull(rooms.deletedAt));
}

export class PostgresRoomAvailabilityRepository implements RoomAvailabilityRepository {
  constructor(private readonly db: Database) {}

  async list(hotelId: string, range: CalendarRange) {
    return this.db.transaction(async (tx) => {
      const inventory = new Map<string, AvailabilityInventory>();
      const rows = await tx.select({
        roomId: rooms.id, name: rooms.name, roomCount: rooms.roomCount,
        unit: { id: roomUnits.id, number: roomUnits.number },
      }).from(rooms)
        .leftJoin(roomUnits, and(eq(roomUnits.roomId, rooms.id), eq(roomUnits.hotelId, hotelId)))
        .where(activeRooms(hotelId)).orderBy(asc(rooms.name), asc(rooms.id), asc(roomUnits.number));
      for (const { roomId, name, roomCount, unit } of rows) {
        const room = inventory.get(roomId) ?? { roomId, name, roomCount, units: [] };
        if (unit) room.units.push(unit);
        inventory.set(roomId, room);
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
      return roomAvailabilityForRange([...inventory.values()], entries, range);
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
