import { z } from "zod";
import { dateRangeSchema } from "./common.js";

const calendarRange = dateRangeSchema.strict().refine(({ start }) => start >= "0100-01-01");
const withinDays = (days: number) => ({ start, endExclusive }: CalendarRange) =>
  Date.parse(endExclusive) - Date.parse(start) <= days * 86_400_000;

export type CalendarRange = z.infer<typeof calendarRange>;
export const calendarQuerySchema = calendarRange.refine(withinDays(31));

// A null count removes a limit or releases the block on an individual room.
export const availabilityUpdateSchema = calendarRange.safeExtend({
  roomId: z.uuid(),
  roomUnitId: z.uuid().optional(),
  availableCount: z.int32().nonnegative().nullable(),
}).refine(withinDays(366)).refine(({ roomUnitId, availableCount }) =>
  !roomUnitId || availableCount === null || availableCount === 0);
export type AvailabilityUpdate = z.infer<typeof availabilityUpdateSchema>;

export type AvailabilityRoom = {
  roomId: string;
  name: string;
  roomCount: number;
  units: Array<{ id: string; number: string }>;
  nights: Array<{ date: string; available: number; limit: number | null; blockedUnitIds: string[] }>;
};

export type ScheduledStay = {
  reservationNumber: string;
  guestName: string;
  roomName: string | null;
  checkIn: string;
  checkOut: string;
  confirmed: boolean;
};
