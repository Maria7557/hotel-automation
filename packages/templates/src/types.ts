import type { AlternativeStayMessages, AlternativeStayReason, OfferExtraLine, OfferNight, RateDiscountLine, RoomDiscountLine, RoomNameTranslations } from "@hotel/contracts";
import type { HotelEmailProfile } from "./hotel-email-footer.js";
import type { GuestPageHotel } from "./guest-page-header.js";
export type OfferPageState = "active" | "expired" | "accepted" | "revoked" | "cancelled";
type SnapshotNight = Omit<OfferNight, "boardCents"> & { boardCents?: number };

export type OfferSnapshot = Readonly<{
  kind?: "alternative_stays";
  alternativeForDateRules?: boolean;
  alternativeReason?: AlternativeStayReason;
  requestedStayOptions?: boolean;
  inquiryId: string;
  hotelSnapshot: Readonly<{
    id?: string;
    name: string;
    description?: string;
    currency?: string;
    locale?: string;
    timezone?: string;
    logoUrl: string | null;
    websiteUrl?: string | null;
    termsText?: string;
    bookingMethod?: string;
    photos?: readonly Readonly<{
      url: string;
      alt: string;
      sortOrder?: number;
    }>[];
  }>;
  guestSnapshot: Readonly<{
    name: string;
    language?: string;
    checkIn: string;
    checkOut: string;
    mealPlan: "BB" | "HB" | "FB";
    occupancy: Readonly<{
      adults: number;
      childAges: readonly number[];
    }>;
  }>;
  options: readonly Readonly<{
    roomId: string;
    roomName: string;
    roomSnapshot?: Readonly<{
      nameTranslations?: Readonly<RoomNameTranslations>;
      description?: string;
      maxAdults?: number;
      maxChildren?: number;
      maxGuests?: number;
      beds?: readonly Readonly<{ type: string; count: number }>[];
      amenities?: readonly string[];
      featureIcons?: readonly string[];
      photos?: readonly Readonly<{
        url: string;
        alt: string;
        sortOrder?: number;
      }>[];
    }>;
    planCode: string;
    planName: string;
    mealPlan: "BB" | "HB" | "FB";
    currency: string;
    nights: readonly Readonly<SnapshotNight>[];
    totalCents: number;
    note?: string;
    description?: string;
    checkIn?: string;
    checkOut?: string;
    occupancy?: Readonly<{ adults: number; childAges: readonly number[] }>;
    accommodationCents?: number;
    extras?: readonly Readonly<OfferExtraLine>[];
    discountPercent?: number;
    discountCents?: number;
    rateDiscountCents?: number;
    roomDiscountLines?: readonly RoomDiscountLine[];
    rateDiscountLines?: readonly RateDiscountLine[];
    depositPercent?: number;
    depositCents?: number;
    attachPayment?: boolean;
    cancellationPolicy?: string;
  }>[];
}>;

export type MessageRenderContext = Readonly<{
  publicOfferUrl: string;
  locale?: string;
  hotel?: HotelEmailProfile;
}>;

export type PageRenderContext = Readonly<{
  state: OfferPageState;
  acceptActionPath: string;
  offerId?: string;
  locale?: string;
  expiresAt?: Date;
  mediaBaseUrl?: string;
  selectedOptionIndex?: number;
  selectableOptions?: readonly boolean[];
  testMode?: boolean;
  previewMode?: boolean;
  readOnly?: boolean;
  websiteUrl?: string | null;
  alternativeStayMessages?: AlternativeStayMessages;
  hotel?: (GuestPageHotel & { timezone?: string; photoUrls?: readonly string[]; servicePhotoUrls?: readonly string[] }) | null;
  bookingFinalised?: boolean;
  payment?: import("./payment-page.js").OfferPaymentControls;
  directPayments?: readonly (import("./payment-page.js").OfferPaymentControls | null)[];
  monitoring?: { collectorOrigin: string };
}>;
