import type { HotelEmailTemplateKind } from "@hotel/contracts";
import { t } from "./index";

const titles: Record<HotelEmailTemplateKind, string> = {
  inquiry_confirmation: "Inquiry confirmation",
  alternative_stays: "Alternative stay dates",
  stay_proposal: "Stay proposal",
  offer_review_reminder: "Proposal reminder",
  payment_link: "Payment link",
  payment_reminder: "Payment reminder",
  bank_transfer_confirmation: "Bank transfer selection",
  hotel_payment_request: "Payment request",
  new_request_notification: "New request notification",
};

export function messageTemplateTitle(kind: HotelEmailTemplateKind) {
  return t(titles[kind]);
}
