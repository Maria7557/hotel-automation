import type { MigrationTestingSettings } from "@hotel/contracts";
import { errors } from "../lib/errors.js";
import type { HotelCreate, HotelIntakeUpdate, HotelRepository, HotelUpdate } from "../repositories/types.js";

export class HotelService {
  constructor(private readonly repository: HotelRepository) {}

  async create(userId: string, input: HotelCreate) {
    if (await this.repository.findForUser(userId)) throw errors.hotelExists();
    try {
      return await this.repository.createForUser(userId, input);
    } catch (error) {
      if (error instanceof Error && error.name === "HotelMembershipConflictError") throw errors.hotelExists();
      throw error;
    }
  }

  async get(userId: string) {
    const hotel = await this.repository.findForUser(userId);
    if (!hotel) throw errors.hotelNotFound();
    return hotel;
  }

  async update(userId: string, input: HotelUpdate) {
    const hotel = await this.repository.updateForUser(userId, input);
    if (!hotel) throw errors.hotelNotFound();
    return hotel;
  }

  async updateIntakeSettings(userId: string, settings: HotelIntakeUpdate) {
    const hotel = await this.repository.updateIntakeSettingsForUser(userId, settings);
    if (!hotel) throw errors.hotelNotFound();
    return hotel;
  }

  async getMigrationTesting(userId: string) {
    const settings = await this.repository.findMigrationTestingForUser(userId);
    if (!settings) throw errors.hotelNotFound();
    return settings;
  }

  async updateMigrationTesting(userId: string, settings: MigrationTestingSettings) {
    const updated = await this.repository.updateMigrationTestingForUser(userId, settings);
    if (!updated) throw errors.hotelNotFound();
    return updated;
  }

  async remove(userId: string): Promise<void> {
    if (!(await this.repository.softDeleteForUser(userId))) throw errors.hotelNotFound();
  }
}
