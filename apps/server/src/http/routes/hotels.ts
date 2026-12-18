import { migrationTestingSettingsSchema } from "@hotel/contracts";
import type { FastifyInstance } from "fastify";

import { AppError, errors } from "../../lib/errors.js";
import { hotelSenderEmail } from "../../lib/hotel-guest-contact.js";
import type { ChannelRepository, HotelUpdate } from "../../repositories/types.js";
import type { AuthService } from "../../services/auth.js";
import type { HotelService } from "../../services/hotels.js";
import { requireAuthentication } from "../authenticate.js";
import { intakeSettingsSchema } from "../public-schemas.js";
import { createHotelSchema, deleteHotelSchema, updateHotelSchema } from "../schemas.js";
import { authenticatedHotelContext } from "../../monitoring/index.js";

export async function registerHotelRoutes(
  app: FastifyInstance,
  authService: AuthService,
  hotelService: HotelService,
  channels: ChannelRepository,
): Promise<void> {
  const authenticate = requireAuthentication(authService);

  app.post("/v1/hotel", { preHandler: authenticate }, async (request, reply) => {
    const user = request.currentUser;
    if (!user) throw errors.unauthorized();
    const hotel = await hotelService.create(user.id, createHotelSchema.parse(request.body));
    authenticatedHotelContext(request, hotel);
    return reply.code(201).send({ data: { hotel } });
  });

  app.get("/v1/hotel", { preHandler: authenticate }, async (request) => {
    const user = request.currentUser;
    if (!user) throw errors.unauthorized();
    const hotel = await hotelService.get(user.id);
    authenticatedHotelContext(request, hotel);
    const senderEmail = await hotelSenderEmail(hotel.id, channels);
    return { data: { hotel: { ...hotel, senderEmail } } };
  });

  app.patch("/v1/hotel", { preHandler: authenticate }, async (request) => {
    const user = request.currentUser;
    if (!user) throw errors.unauthorized();
    const parsed = updateHotelSchema.parse(request.body);
    const update = Object.fromEntries(
      Object.entries(parsed).filter((entry) => entry[1] !== undefined),
    ) as HotelUpdate;
    const hotel = await hotelService.update(user.id, update);
    authenticatedHotelContext(request, hotel);
    return { data: { hotel } };
  });

  app.put("/v1/hotel/intake-settings", { preHandler: authenticate }, async (request) => {
    const user = request.currentUser;
    if (!user) throw errors.unauthorized();
    const parsed = intakeSettingsSchema.parse(request.body);
    const settings = Object.fromEntries(Object.entries(parsed).filter(([, value]) => value !== undefined));
    const hotel = await hotelService.updateIntakeSettings(user.id, settings);
    return { data: { publicKey: hotel.publicKey, allowedOrigins: hotel.allowedOrigins, widgetCss: hotel.widgetCss } };
  });

  app.get("/v1/hotel/migration-testing", { preHandler: authenticate }, async (request, reply) => {
    const settings = await hotelService.getMigrationTesting(request.currentUser!.id);
    return reply.header("Cache-Control", "private, no-store").send({ data: { settings } });
  });

  app.put("/v1/hotel/migration-testing", { preHandler: authenticate }, async (request, reply) => {
    const input = migrationTestingSettingsSchema.parse(request.body);
    const settings = await hotelService.updateMigrationTesting(request.currentUser!.id, input);
    return reply.header("Cache-Control", "private, no-store").send({ data: { settings } });
  });

  app.delete("/v1/hotel", { preHandler: authenticate }, async (request, reply) => {
    const user = request.currentUser;
    if (!user) throw errors.unauthorized();
    const { confirmName } = deleteHotelSchema.parse(request.body);
    const hotel = await hotelService.get(user.id);
    if (confirmName !== hotel.name) {
      throw new AppError(409, "HOTEL_NAME_MISMATCH", "Hotel name confirmation does not match.");
    }
    await hotelService.remove(user.id);
    authenticatedHotelContext(request, null);
    return reply.code(204).send();
  });
}
