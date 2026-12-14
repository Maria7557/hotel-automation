import { and, asc, eq, gte, isNotNull, lt, sql } from "drizzle-orm";
import type { CalendarRange, ScheduledStay } from "@hotel/contracts";
import type { Database } from "../db/client.js";
import { inquiries, offerVersions } from "../db/schema.js";

export interface ReservationScheduleRepository {
  list(hotelId: string, range: CalendarRange): Promise<ScheduledStay[]>;
}

export class PostgresReservationScheduleRepository implements ReservationScheduleRepository {
  constructor(private readonly db: Database) {}

  async list(hotelId: string, { start, endExclusive }: CalendarRange) {
    // Include departures on the first day. Use the accepted option's historical
    // name even if the category has since been renamed or archived.
    return this.db.select({
      reservationNumber: sql<string>`${inquiries.reservationNumber}::text`,
      guestName: inquiries.guestName, checkIn: inquiries.checkIn, checkOut: inquiries.checkOut,
      roomName: sql<string | null>`${offerVersions.snapshot}->'options'->coalesce(${offerVersions.selectedOptionIndex}, 0)->>'roomName'`,
      confirmed: isNotNull(inquiries.bookingFinalisedAt).mapWith(Boolean),
    }).from(inquiries)
      .innerJoin(offerVersions, and(eq(offerVersions.id, inquiries.currentOfferId),
        eq(offerVersions.inquiryId, inquiries.id), eq(offerVersions.hotelId, hotelId)))
      .where(and(eq(inquiries.hotelId, hotelId), isNotNull(offerVersions.acceptedAt),
        lt(inquiries.checkIn, endExclusive), gte(inquiries.checkOut, start)))
      .orderBy(asc(inquiries.checkIn), asc(inquiries.reservationNumber));
  }
}
