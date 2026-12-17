import { guestEmailLanguageFor, hotelProfileFields, type HotelProfileApi, type Inquiry, type ReceivedEnquiryDetails, type TemplateLanguage } from "@hotel/contracts";
import { guestBoardLabel, guestMealPlanName } from "./board.js";
import { copyFor, formatDate } from "./content.js";
import { emailDisplayPhone } from "./email-display-text.js";
import { emailParagraphHtml, guestMessageSubject, renderGuestEmailLayout, renderGuestEmailText } from "./guest-email-layout.js";
import type { HotelEmailProfile } from "./hotel-email-footer.js";
import { confirmationCopyFor } from "./inquiry-confirmation-copy.js";
import { escapeHtml } from "./security.js";

type ConfirmationHotel = HotelEmailProfile & Pick<HotelProfileApi, "logoUrl">;
type ConfirmationInquiry = Pick<Inquiry, "guest" | "checkIn" | "checkOut" | "occupancy" | "note"> & {
  mealPlan: Inquiry["mealPlan"] | null;
  details?: ReceivedEnquiryDetails | undefined;
};

type SummaryRow = readonly [label: string, value: string];
type SummarySection = { heading?: string; rows: SummaryRow[] };
type ConfirmationRoom = Pick<ConfirmationInquiry, "occupancy" | "mealPlan"> & Pick<ReceivedEnquiryDetails, "requestedMealPlan">;

function summaryTable({ heading, rows }: SummarySection): string {
  const cellStyle = "padding:7px 0;vertical-align:top;text-align:left;overflow-wrap:anywhere";
  const roomHeading = heading ? `<h3 style="margin:12px 0 2px;padding-top:10px;border-top:1px solid #e3e9f1;color:#17233b;font-size:14px;line-height:20px">${escapeHtml(heading)}</h3>` : "";
  return `${roomHeading}<table width="100%" cellspacing="0" cellpadding="0" style="border-collapse:collapse;table-layout:fixed;font-size:14px;line-height:20px">
    ${rows.map(([label, value]) => `<tr><th scope="row" width="38%" style="${cellStyle};padding-right:12px;color:#536176;font-weight:400">${escapeHtml(label)}</th><td style="${cellStyle};color:#17233b;font-weight:500">${emailParagraphHtml(value)}</td></tr>`).join("\n")}
  </table>`;
}

function confirmationSummary(inquiry: ConfirmationInquiry | null, language: TemplateLanguage): SummarySection[] {
  if (!inquiry) return [];
  const { guest, details } = inquiry;
  const copy = confirmationCopyFor(language);
  const primary = { occupancy: inquiry.occupancy, mealPlan: inquiry.mealPlan, requestedMealPlan: details?.requestedMealPlan };
  const rooms = [primary, ...(details?.additionalRooms ?? [])];
  const multipleRooms = rooms.length > 1;
  const date = (value: string) => formatDate(value, language);
  const phone = guest.phone || details?.phoneWithoutCountryCode || "";
  const alternatives = details?.alternativeDates?.map(({ checkIn, checkOut }) => `${date(checkIn)} – ${date(checkOut)}`).join("\n");
  const totalChildren = rooms.reduce((total, { occupancy }) => total + occupancy.childAges.length, 0);
  const roomRows = ({ occupancy, mealPlan, requestedMealPlan }: ConfirmationRoom): SummaryRow[] => [
    [copy.treatment, mealPlan ? guestBoardLabel(mealPlan, language) : guestMealPlanName(requestedMealPlan, language) ?? requestedMealPlan ?? ""],
    [copy.adults, String(occupancy.adults)],
    [copy.children, occupancy.childAges.length ? String(occupancy.childAges.length) : ""],
    [copy.age, occupancy.childAges.join(", ")],
  ];
  const partyRows: SummaryRow[] = multipleRooms ? [
    [copy.totalAdults, String(rooms.reduce((total, { occupancy }) => total + occupancy.adults, 0))],
    [copy.totalChildren, totalChildren ? String(totalChildren) : ""],
  ] : roomRows(primary);
  const rows: SummaryRow[] = [
    [copy.arrival, date(inquiry.checkIn)],
    [copy.departure, date(inquiry.checkOut)],
    [copy.alternativeDates, alternatives ?? ""],
    [copy.name, details?.firstName || guest.name],
    [copy.surname, details?.lastName ?? ""],
    [copy.email, guest.email ?? ""],
    [copy.phone, emailDisplayPhone(phone)],
    ...partyRows,
    [copy.message, inquiry.note ?? ""],
  ];
  const sections: SummarySection[] = [{ rows }];
  if (multipleRooms) {
    for (const [index, room] of rooms.entries()) {
      sections.push({ heading: `${copyFor(language).room} ${index + 1}`, rows: roomRows(room) });
    }
  }
  return sections.map((section) => ({ ...section, rows: section.rows.filter(([, value]) => value.trim()) }));
}

export function renderInquiryConfirmation(hotel: ConfirmationHotel, inquiry: ConfirmationInquiry | null, language = guestEmailLanguageFor(inquiry?.guest.language)) {
  const copy = confirmationCopyFor(language);
  const contactEmail = hotelProfileFields.email.safeParse(hotel.email).data;
  const guestEmail = inquiry?.guest.email?.trim().toLowerCase();
  const replyTo = contactEmail?.toLowerCase() === guestEmail ? undefined : contactEmail ?? undefined;
  const actions = replyTo ? [{ email: replyTo, label: copy.reply }] : [];
  const sections = confirmationSummary(inquiry, language);
  const subject = guestMessageSubject(copy.title, hotel.name);

  return {
    subject,
    replyTo,
    text: renderGuestEmailText({
      language, hotel, introduction: `${copy.title}\n\n${copy.offer}`, actions,
      details: sections.length ? [copy.summary, ...sections.map(({ heading, rows }) =>
        [heading, ...rows.map(([label, value]) => `${label}: ${value}`)].filter(Boolean).join("\n"),
      )].join("\n\n") : "",
    }),
    html: renderGuestEmailLayout({
      language, title: subject, heading: copy.title, hotel, introductionHtml: escapeHtml(copy.offer), actions,
      detailsHtml: sections.length ? `        <div style="padding:16px 18px;background:#f7f9fc;border:1px solid #e3e9f1;border-radius:12px">
          <h2 style="margin:0 0 8px;color:#17233b;font-size:15px;line-height:22px;font-weight:600">${escapeHtml(copy.summary)}</h2>
          ${sections.map(summaryTable).join("\n")}
        </div>` : "",
    }),
  };
}
