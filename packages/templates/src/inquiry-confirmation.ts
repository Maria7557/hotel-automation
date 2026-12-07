import { guestEmailLanguageFor, hotelProfileFields, type HotelProfileApi, type Inquiry, type ReceivedEnquiryDetails } from "@hotel/contracts";
import { guestBoardLabel, guestMealPlanName } from "./board.js";
import { formatDate } from "./content.js";
import { guestEmailStyles, renderGuestEmailLayout } from "./guest-email-layout.js";
import type { HotelEmailProfile } from "./hotel-email-footer.js";
import { confirmationCopyFor } from "./inquiry-confirmation-copy.js";
import { emailLink, escapeHtml, safeHeaderText, safeWebsiteUrl } from "./security.js";

type ConfirmationHotel = HotelEmailProfile & Pick<HotelProfileApi, "logoUrl">;
type ConfirmationInquiry = Pick<Inquiry, "guest" | "checkIn" | "checkOut" | "occupancy" | "note"> & {
  mealPlan: Inquiry["mealPlan"] | null;
  details?: ReceivedEnquiryDetails | undefined;
};

const tableStyle = "width:100%;border-collapse:collapse;table-layout:fixed;font-size:14px;line-height:20px";
const cellStyle = "padding:8px 4px;border-bottom:1px solid #d6e2f5;overflow-wrap:anywhere;vertical-align:top;text-align:left";

function summaryRow(label: string, value: string): string {
  return `<tr><th scope="row" width="36%" style="${cellStyle}">${label}</th><td style="${cellStyle}">${value || "—"}</td></tr>`;
}

export function renderInquiryConfirmation(hotel: ConfirmationHotel, inquiry: ConfirmationInquiry) {
  const { guest, details } = inquiry;
  const language = guestEmailLanguageFor(guest.language);
  const copy = confirmationCopyFor(language);
  const websiteUrl = safeWebsiteUrl(hotel.website);
  const replyTo = hotelProfileFields.email.safeParse(hotel.email).data ?? undefined;
  const websiteLink = (label: string) => websiteUrl
    ? `<a href="${escapeHtml(websiteUrl)}">${escapeHtml(label)}</a>` : escapeHtml(label);
  const rooms = [
    { occupancy: inquiry.occupancy, mealPlan: inquiry.mealPlan, requestedMealPlan: details?.requestedMealPlan },
    ...(details?.additionalRooms ?? []),
  ];
  const totalAdults = rooms.reduce((total, { occupancy }) => total + occupancy.adults, 0);
  const totalChildren = rooms.reduce((total, { occupancy }) => total + occupancy.childAges.length, 0);
  const date = (value: string) => escapeHtml(formatDate(value, language));
  const alternatives = details?.alternativeDates?.map(({ checkIn, checkOut }) => `${date(checkIn)} – ${date(checkOut)}`).join("<br>");
  const roomTables = rooms.map(({ occupancy, mealPlan, requestedMealPlan }) => {
    const treatment = mealPlan ? guestBoardLabel(mealPlan, language) : guestMealPlanName(requestedMealPlan, language) ?? requestedMealPlan ?? "—";
    const cells = [
      [copy.adults, occupancy.adults],
      ...(occupancy.childAges.length ? [[copy.children, occupancy.childAges.length], [copy.age, occupancy.childAges.join(", ")]] : []),
    ];
    return `<table role="presentation" width="100%" style="${tableStyle};margin-top:12px">
            <tr><td colspan="${cells.length}" style="${cellStyle}"><strong>${copy.treatment}</strong><br>${escapeHtml(treatment)}</td></tr>
            <tr>${cells.map(([label, value]) => `<td style="${cellStyle}"><strong>${label}</strong><br>${escapeHtml(value)}</td>`).join("")}</tr>
          </table>`;
  }).join("\n");

  return {
    subject: safeHeaderText(`${copy.title} · ${hotel.name}`),
    replyTo,
    html: renderGuestEmailLayout({
      language,
      title: copy.title,
      hotel,
      introductionHtml: `${escapeHtml(copy.offer)}<br>${escapeHtml(copy.inspiration).replace("{website}", () => websiteLink(copy.ourWebsite))}`,
      actions: replyTo ? [{ email: replyTo, label: copy.reply }] : [],
      detailsHtml: `        <div style="${guestEmailStyles.summary}">
          <p style="margin:0 0 12px"><strong>${escapeHtml(copy.summary)}</strong></p>
          <table width="100%" style="${tableStyle}">
            ${summaryRow(copy.name, escapeHtml(details?.firstName ?? guest.name))}
            ${summaryRow(copy.surname, escapeHtml(details?.lastName ?? ""))}
            ${summaryRow(copy.email, guest.email ? emailLink(guest.email) : "")}
            ${summaryRow(copy.phone, escapeHtml(guest.phone ?? details?.phoneWithoutCountryCode ?? ""))}
            ${summaryRow(copy.arrival, date(inquiry.checkIn))}
            ${summaryRow(copy.departure, date(inquiry.checkOut))}
            ${alternatives ? summaryRow(copy.alternativeDates, alternatives) : ""}
            ${summaryRow(copy.totalAdults, String(totalAdults))}
            ${summaryRow(copy.totalChildren, String(totalChildren))}
          </table>
          ${roomTables}
          <table width="100%" style="${tableStyle};margin-top:12px">
            ${summaryRow(copy.message, escapeHtml(inquiry.note).replace(/\r\n?|\n/g, "<br>"))}
          </table>
        </div>`,
    }),
  };
}
