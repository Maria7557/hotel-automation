import { availabilityQuerySchema, availabilityUpdateSchema } from "@hotel/contracts";
import type { FastifyInstance } from "fastify";
import type { RoomAvailabilityRepository } from "../../repositories/room-availability.js";
import type { AuthService } from "../../services/auth.js";
import type { HotelService } from "../../services/hotels.js";
import { requireAuthentication } from "../authenticate.js";

export async function registerRoomAvailabilityRoutes(
  app: FastifyInstance, auth: AuthService, hotels: HotelService, availability: RoomAvailabilityRepository,
) {
  const preHandler = requireAuthentication(auth);
  app.get("/v1/room-availability", { preHandler }, async (request, reply) => {
    const { near, ...range } = availabilityQuerySchema.parse(request.query);
    const hotel = await hotels.get(request.currentUser!.id);
    reply.header("Cache-Control", "private, no-store");
    const [rooms, nearestDay] = await Promise.all([
      availability.list(hotel.id, range), near ? availability.nearestDay(hotel.id, near) : undefined,
    ]);
    return { data: { rooms, ...(near ? { nearestDay } : {}) } };
  });
  app.put("/v1/room-availability", { preHandler }, async (request, reply) => {
    const input = availabilityUpdateSchema.parse(request.body);
    const hotel = await hotels.get(request.currentUser!.id);
    await availability.update(hotel.id, input);
    return reply.code(204).send();
  });
}
