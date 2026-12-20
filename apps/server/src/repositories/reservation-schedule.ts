import { and, asc, eq, gte, isNotNull, isNull, lt, lte, sql } from "drizzle-orm";
import type { CalendarRange, ScheduledStay } from "@hotel/contracts";
import type { Database } from "../db/client.js";
import { depositPayments, inquiries, offerVersions, rooms } from "../db/schema.js";
import { stayPricing } from "../lib/accepted-stay.js";
import { snapshotRoomNameTranslations } from "../lib/room-name-translations.js";
import { activeRooms } from "./room-availability.js";

export interface ReservationScheduleRepository {
  list(hotelId: string, range: CalendarRange): Promise<ScheduledStay[]>;
  nearestDay(hotelId: string, day: string): Promise<string | null>;
  roomCapacity(hotelId: string): Promise<number>;
}

function confirmedStay(hotelId: string) {
  return and(eq(inquiries.hotelId, hotelId), isNotNull(inquiries.bookingFinalisedAt), isNull(inquiries.bookingCancelledAt));
}

function currentScheduleOffer(hotelId: string) {
  return and(eq(offerVersions.id, inquiries.currentOfferId),
    eq(offerVersions.inquiryId, inquiries.id), eq(offerVersions.hotelId, hotelId));
}

export class PostgresReservationScheduleRepository implements ReservationScheduleRepository {
  constructor(private readonly db: Database) {}

  async roomCapacity(hotelId: string) {
    const [row] = await this.db.select({ total: sql`sum(${rooms.roomCount})`.mapWith(Number) })
      .from(rooms).where(activeRooms(hotelId));
    return row?.total ?? 0;
  }

  async nearestDay(hotelId: string, day: string) {
    const anchor = sql`${day}::date`;
    const candidate = sql`greatest(${inquiries.checkIn}, least(${anchor}, ${inquiries.checkOut}))`;
    const [row] = await this.db.select({ day: sql<string>`to_char(${candidate}, 'YYYY-MM-DD')` })
      .from(inquiries).innerJoin(offerVersions, currentScheduleOffer(hotelId))
      .where(and(confirmedStay(hotelId), gte(inquiries.checkOut, "0100-01-01"), lte(inquiries.checkIn, "9999-12-30")))
      .orderBy(sql`abs(${candidate} - ${anchor})`, sql`${candidate} desc`).limit(1);
    return row?.day ?? null;
  }

  async list(hotelId: string, { start, endExclusive }: CalendarRange) {
    // Include departures on the first day. Use the accepted option's historical
    // name even if the category has since been renamed or archived.
    const option = sql`${offerVersions.snapshot}->'options'->coalesce(${offerVersions.selectedOptionIndex}, 0)`;
    const rows = await this.db.select({
      id: inquiries.id,
      reservationNumber: sql<string>`${inquiries.reservationNumber}::text`,
      guestName: inquiries.guestName, checkIn: inquiries.checkIn, checkOut: inquiries.checkOut,
      occupancies: inquiries.occupancies,
      roomId: sql<string | null>`${option}->>'roomId'`,
      roomName: sql<string | null>`${option}->>'roomName'`,
      assignedRoomNumber: sql<string | null>`${option}->>'assignedRoomNumber'`,
      categoryRoomNumbers: rooms.roomNumbers,
      currentTranslations: rooms.nameTranslations,
      roomSnapshot: sql<unknown>`${option}->'roomSnapshot'`,
      selected: option,
      payment: {
        amountCents: depositPayments.amountCents, currency: depositPayments.currency, paidAt: depositPayments.paidAt,
        bankRequestedAt: depositPayments.bankRequestedAt, nexiRequestedAt: depositPayments.nexiRequestedAt,
      },
    }).from(inquiries)
      .innerJoin(offerVersions, currentScheduleOffer(hotelId))
      .leftJoin(depositPayments, and(eq(depositPayments.inquiryId, inquiries.id), eq(depositPayments.offerVersionId, offerVersions.id)))
      .leftJoin(rooms, and(eq(rooms.hotelId, hotelId), isNull(rooms.deletedAt),
        sql`${rooms.id}::text = ${option}->>'roomId'`))
      .where(and(confirmedStay(hotelId), lt(inquiries.checkIn, endExclusive), gte(inquiries.checkOut, start)))
      .orderBy(asc(inquiries.checkIn), asc(inquiries.reservationNumber));
    return rows.map(({ selected, payment, assignedRoomNumber, categoryRoomNumbers, currentTranslations, roomSnapshot, occupancies, ...stay }) => {
      const translations = currentTranslations ?? snapshotRoomNameTranslations(roomSnapshot);
      const guestCounts = occupancies.reduce((counts, occupancy) => ({
        adults: counts.adults + occupancy.adults,
        children: counts.children + occupancy.childrenAges.length,
      }), { adults: 0, children: 0 });
      return { ...stay, ...(translations && Object.keys(translations).length ? { roomNameTranslations: translations } : {}),
        ...(occupancies.length ? { guestCounts } : {}), categoryRoomNumbers: categoryRoomNumbers ?? [],
        ...(assignedRoomNumber ? { assignedRoomNumber } : {}),
        pricing: stayPricing(selected, payment) };
    });
  }
}
