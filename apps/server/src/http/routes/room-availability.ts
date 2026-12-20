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
    const rooms = await availability.list(hotel.id, range);
    if (!near) return { data: { rooms } };
    let nearestDay: string | null = null;
    if (near >= range.start && near < range.endExclusive) {
      for (const room of rooms) {
        const date = room.nights.find((night) => night.date >= near && night.available > 0)?.date;
        if (date && (!nearestDay || date < nearestDay)) nearestDay = date;
      }
    }
    return { data: { rooms, nearestDay: nearestDay ?? await availability.nearestDay(hotel.id, near) } };
  });
  app.put("/v1/room-availability", { preHandler }, async (request, reply) => {
    const input = availabilityUpdateSchema.parse(request.body);
    const hotel = await hotels.get(request.currentUser!.id);
    await availability.update(hotel.id, input);
    return reply.code(204).send();
  });
}
