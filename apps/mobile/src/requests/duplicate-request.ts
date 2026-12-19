import { DEFAULT_GUEST_LANGUAGE, offerProposalId, type ManualInquiryInput } from "@hotel/contracts";
import type { HotelRequest } from "../api/types";

type RequestDraft = Omit<ManualInquiryInput, "guest" | "mealPlan" | "details"> & {
  guest: Omit<ManualInquiryInput["guest"], "email" | "phone"> & { email: string | null; phone: string | null };
  mealPlan: HotelRequest["mealPlan"];
  details?: HotelRequest["details"];
};

export function duplicateRequestDraft(request: HotelRequest): RequestDraft {
  const options = request.offers ?? [];
  const currentOption = options.find((option) => offerProposalId(option) === request.currentOfferId) ?? options[0];
  const currentOfferId = currentOption && offerProposalId(currentOption);
  const offers = options.filter((option) => offerProposalId(option) === currentOfferId)
    .map(({ roomId, planName, totalCents, note, checkIn, checkOut }) => ({
      roomId, planName, totalCents, note, ...(checkIn && checkOut ? { checkIn, checkOut } : {}),
    }));
  return {
    guest: {
      name: request.guestName,
      email: request.email.recipient ?? null,
      phone: request.whatsapp.recipient ?? request.details?.phoneWithoutCountryCode ?? null,
      language: request.locale ?? DEFAULT_GUEST_LANGUAGE,
    },
    checkIn: request.checkIn,
    checkOut: request.checkOut,
    occupancy: { adults: request.occupancy.adults, childAges: [...request.occupancy.childAges] },
    mealPlan: request.mealPlan,
    receivedVia: request.receivedVia ?? "other",
    note: request.note ?? "",
    ...(request.details ? { details: { ...request.details, consents: { privacy: false, marketing: false } } } : {}),
    sendOffer: false,
    ...(offers.length ? { offers } : {}),
  };
}
