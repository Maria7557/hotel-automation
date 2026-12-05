import { isoDateSchema, mealPlanSchema, occupancySchema, receivedEnquiryDetailsSchema } from "@hotel/contracts";
import { renderInquiryConfirmation } from "@hotel/templates";
import { z } from "zod";
import type { DeliveryRecord, HotelProfile, InquiryRecord } from "../repositories/types.js";

// Staff can alter the language and stay when sending or accepting a later offer.
const requestedStaySchema = z.object({
  locale: z.string(),
  checkIn: isoDateSchema,
  checkOut: isoDateSchema,
  occupancy: occupancySchema,
  mealPlan: mealPlanSchema.nullable(),
});

export function snapshotRequestedStay({ locale, checkIn, checkOut, occupancy, mealPlan }: z.infer<typeof requestedStaySchema>) {
  return { locale, checkIn, checkOut, occupancy, mealPlan };
}

export function renderInquiryConfirmationDelivery(hotel: HotelProfile, inquiry: InquiryRecord, delivery: DeliveryRecord) {
  const { locale, ...stay } = requestedStaySchema.parse(delivery.payload.requestedStay);
  return {
    channel: "email" as const,
    ...renderInquiryConfirmation(hotel, {
      ...stay,
      guest: { name: inquiry.guestName, email: delivery.recipient, phone: inquiry.guestPhone, language: locale },
      note: inquiry.note,
      details: receivedEnquiryDetailsSchema.safeParse(inquiry.source.enquiryDetails).data,
    }),
  };
}
