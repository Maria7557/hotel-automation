import type { MealPlan, Occupancy } from "@hotel/contracts";
import { calculateStayPrice, ratePackageNights, ratePackagePrice, roomFitsOccupancy } from "@hotel/domain";

import { toDomainRatePeriod, toDomainRoom } from "../adapters/domain.js";
import { errors } from "../lib/errors.js";
import type {
  AutomationRepository,
  InventoryRepository,
  RatePeriodCreate,
  RatePeriodProfile,
  RatePeriodUpdate,
  RoomCreate,
  RoomProfile,
  RoomUpdate,
} from "../repositories/types.js";

export class InventoryService {
  constructor(
    private readonly repository: InventoryRepository,
    private readonly settings: Pick<AutomationRepository, "findOfferSettingsForHotel">,
  ) {}

  async createRoom(userId: string, input: RoomCreate): Promise<RoomProfile> {
    assertRoomCapacity(input);
    const room = await this.repository.createRoomForUser(userId, input);
    if (!room) throw errors.hotelNotFound();
    return room;
  }

  async copyRoom(userId: string, roomId: string, name: string): Promise<RoomProfile> {
    const room = await this.repository.copyRoomForUser(userId, roomId, name);
    if (!room) throw errors.roomNotFound();
    return room;
  }

  listRooms(userId: string): Promise<RoomProfile[]> {
    return this.repository.listRoomsForUser(userId);
  }

  async getRoom(userId: string, roomId: string, includeArchived = false): Promise<RoomProfile> {
    const room = await this.repository.findRoomForUser(userId, roomId, includeArchived);
    if (!room) throw errors.roomNotFound();
    return room;
  }

  async updateRoom(userId: string, roomId: string, input: RoomUpdate): Promise<RoomProfile> {
    const current = await this.getRoom(userId, roomId);
    assertRoomCapacity({ ...current, ...input });
    const room = await this.repository.updateRoomForUser(userId, roomId, input);
    if (!room) throw errors.roomNotFound();
    return room;
  }

  async deleteRoom(userId: string, roomId: string): Promise<void> {
    if (!(await this.repository.softDeleteRoomForUser(userId, roomId))) throw errors.roomNotFound();
  }

  async createRatePeriod(
    userId: string,
    roomId: string,
    input: RatePeriodCreate,
  ): Promise<RatePeriodProfile> {
    const room = await this.getRoom(userId, roomId);
    assertRateOccupancy(room, input);
    if (input.active) await this.assertNoRateOverlap(userId, roomId, input);
    try {
      const rate = await this.repository.createRatePeriodForUser(userId, roomId, withPackageNightlyPrice(input));
      if (!rate) throw errors.roomNotFound();
      return rate;
    } catch (error) {
      if (isRateOverlapError(error)) throw errors.rateOverlap();
      throw error;
    }
  }

  async listRatePeriods(userId: string, roomId: string): Promise<RatePeriodProfile[]> {
    const rates = await this.repository.listRatePeriodsForUser(userId, roomId);
    if (!rates) throw errors.roomNotFound();
    return rates;
  }

  async createRatePeriods(userId: string, roomId: string, inputs: RatePeriodCreate[]): Promise<RatePeriodProfile[]> {
    const room = await this.getRoom(userId, roomId);
    for (const input of inputs) assertRateOccupancy(room, input);
    try {
      const rates = await this.repository.createRatePeriodsForUser(userId, roomId, inputs);
      if (!rates) throw errors.roomNotFound();
      return rates;
    } catch (error) {
      if (isRateOverlapError(error)) throw errors.rateOverlap();
      throw error;
    }
  }

  async getRatePeriod(userId: string, roomId: string, ratePeriodId: string): Promise<RatePeriodProfile> {
    const rate = await this.repository.findRatePeriodForUser(userId, roomId, ratePeriodId);
    if (!rate) throw errors.ratePeriodNotFound();
    return rate;
  }

  async updateRatePeriod(
    userId: string,
    roomId: string,
    ratePeriodId: string,
    input: RatePeriodUpdate,
  ): Promise<RatePeriodProfile> {
    const current = await this.getRatePeriod(userId, roomId, ratePeriodId);
    const next = { ...current, ...input };
    // Staff can archive a rate even if its tiers no longer fit the room.
    if (input.active !== false || Object.keys(input).length > 1) {
      const room = await this.getRoom(userId, roomId);
      assertRateOccupancy(room, next);
    }
    if (next.start >= next.endExclusive) {
      throw errors.invalidRateRange();
    }
    if (next.active) {
      await this.assertNoRateOverlap(userId, roomId, next, ratePeriodId);
    }
    try {
      const rate = await this.repository.updateRatePeriodForUser(userId, roomId, ratePeriodId, withPackageNightlyPrice(input));
      if (!rate) throw errors.ratePeriodNotFound();
      return rate;
    } catch (error) {
      if (isRateOverlapError(error)) throw errors.rateOverlap();
      throw error;
    }
  }

  async deleteRatePeriod(userId: string, roomId: string, ratePeriodId: string): Promise<void> {
    if (!(await this.repository.softDeleteRatePeriodForUser(userId, roomId, ratePeriodId))) {
      throw errors.ratePeriodNotFound();
    }
  }

  async preview(input: {
    userId: string;
    roomId: string;
    planCode: string;
    mealPlan: MealPlan;
    checkIn: string;
    checkOut: string;
    occupancy: Occupancy;
  }) {
    const room = await this.getRoom(input.userId, input.roomId);
    if (!roomFitsOccupancy(toDomainRoom(room), input.occupancy)) throw errors.roomCapacityExceeded();
    const [rates, settings] = await Promise.all([
      this.listRatePeriods(input.userId, input.roomId),
      this.settings.findOfferSettingsForHotel(room.hotelId),
    ]);
    return calculateStayPrice({
      roomId: room.id,
      planCode: input.planCode,
      mealPlan: input.mealPlan,
      checkIn: input.checkIn,
      checkOut: input.checkOut,
      occupancy: input.occupancy,
      periods: rates.map(toDomainRatePeriod),
      weeklyStaysOnly: settings?.weeklyStaysOnly ?? false,
    });
  }

  private async assertNoRateOverlap(
    userId: string,
    roomId: string,
    input: Pick<RatePeriodCreate, "planCode" | "mealPlan" | "start" | "endExclusive">,
    excludeRatePeriodId?: string,
  ): Promise<void> {
    const overlaps = await this.repository.findRateOverlapsForUser({
      userId,
      roomId,
      planCode: input.planCode,
      mealPlan: input.mealPlan,
      start: input.start,
      endExclusive: input.endExclusive,
      ...(excludeRatePeriodId ? { excludeRatePeriodId } : {}),
    });
    if (overlaps === null) throw errors.roomNotFound();
    if (overlaps.length > 0) throw errors.rateOverlap({ conflicts: overlaps });
  }
}

function assertRoomCapacity(input: Pick<RoomCreate, "maxAdults" | "maxChildren" | "maxGuests">): void {
  if (input.maxGuests < input.maxAdults || input.maxGuests > input.maxAdults + input.maxChildren) {
    throw errors.invalidRoomCapacity();
  }
}

function assertRateOccupancy(
  room: Pick<RoomProfile, "maxAdults" | "maxChildren" | "maxGuests">,
  rate: Pick<RatePeriodCreate, "includedAdults" | "includedChildren" | "weeklyPrices" | "packagePricing">,
): void {
  if (rate.packagePricing) {
    if (rate.packagePricing.guestsIncluded > room.maxGuests) throw errors.invalidRateOccupancy();
    return;
  }
  if (
    rate.includedAdults > room.maxAdults ||
    rate.includedChildren > room.maxChildren ||
    rate.includedAdults + rate.includedChildren > room.maxGuests ||
    (rate.weeklyPrices !== undefined && rate.weeklyPrices.length !== room.maxGuests)
  ) {
    throw errors.invalidRateOccupancy();
  }
}

function withPackageNightlyPrice<T extends RatePeriodUpdate>(input: T): T {
  const pricing = input.packagePricing;
  return pricing ? { ...input, nightlyBaseCents: Math.round(ratePackagePrice(pricing).finalCents / ratePackageNights(pricing.period)) } : input;
}

function isRateOverlapError(error: unknown): boolean {
  return error instanceof Error && error.name === "RateOverlapConflictError";
}
