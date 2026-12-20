import { calendarQuerySchema, type ReservationSchedule } from "@hotel/contracts";
import type { FastifyInstance } from "fastify";
import type { ReservationScheduleRepository } from "../../repositories/reservation-schedule.js";
import type { AuthService } from "../../services/auth.js";
import type { HotelService } from "../../services/hotels.js";
import { requireAuthentication } from "../authenticate.js";

export async function registerReservationScheduleRoutes(
  app: FastifyInstance, auth: AuthService, hotels: HotelService, schedule: ReservationScheduleRepository,
) {
  app.get("/v1/reservation-schedule", { preHandler: requireAuthentication(auth) }, async (request, reply) => {
    const { near, ...range } = calendarQuerySchema.parse(request.query);
    const hotel = await hotels.get(request.currentUser!.id);
    reply.header("Cache-Control", "private, no-store");
    const [stays, roomCapacity, nearestDay] = await Promise.all([
      schedule.list(hotel.id, range), schedule.roomCapacity(hotel.id), near ? schedule.nearestDay(hotel.id, near) : undefined,
    ]);
    return { data: { stays, roomCapacity, ...(near ? { nearestDay: nearestDay ?? null } : {}) } satisfies ReservationSchedule };
  });
}
