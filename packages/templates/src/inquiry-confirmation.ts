import { guestEmailLanguageFor, hotelProfileFields, type HotelProfileApi, type Inquiry, type ReceivedEnquiryDetails } from "@hotel/contracts";
import { guestBoardLabel, guestMealPlanName } from "./board.js";
import { formatDate } from "./content.js";
import { guestEmailStyles, renderGuestEmailLayout } from "./guest-email-layout.js";
import { renderHotelEmailFooter, type HotelEmailProfile } from "./hotel-email-footer.js";
import { confirmationCopyFor } from "./inquiry-confirmation-copy.js";
import { emailLink, escapeHtml, safeHeaderText, safeWebsiteUrl } from "./security.js";

type ConfirmationHotel = HotelEmailProfile & Pick<HotelProfileApi, "logoUrl">;
type ConfirmationInquiry = Pick<Inquiry, "guest" | "checkIn" | "checkOut" | "occupancy" | "note"> & {
  mealPlan: Inquiry["mealPlan"] | null;
  details?: ReceivedEnquiryDetails | undefined;
};

const tableStyle = "width:100%;border-collapse:collapse;table-layout:fixed;font-size:14px;line-height:20px";
const cellStyle = "padding:8px 4px;border-bottom:1px solid #d6e2f5;overflow-wrap:anywhere;vertical-align:top;text-align:left";

function summaryRow(label: string, value: string, fallback: string): string {
  return `<tr><th scope="row" width="36%" style="${cellStyle}">${label}</th><td style="${cellStyle}">${value || fallback}</td></tr>`;
}

export function renderInquiryConfirmation(hotel: ConfirmationHotel, inquiry: ConfirmationInquiry | null, language = guestEmailLanguageFor(inquiry?.guest.language)) {
  const { guest, details } = inquiry ?? {};
  const copy = confirmationCopyFor(language);
  const websiteUrl = safeWebsiteUrl(hotel.website);
  const replyTo = hotelProfileFields.email.safeParse(hotel.email).data ?? undefined;
  const websiteLink = (label: string) => websiteUrl
    ? `<a href="${escapeHtml(websiteUrl)}">${escapeHtml(label)}</a>` : escapeHtml(label);
  const rooms = inquiry ? [
    { occupancy: inquiry.occupancy, mealPlan: inquiry.mealPlan, requestedMealPlan: details?.requestedMealPlan },
    ...(details?.additionalRooms ?? []),
  ] : [];
  const totalAdults = inquiry ? String(rooms.reduce((total, { occupancy }) => total + occupancy.adults, 0)) : "";
  const totalChildren = inquiry ? String(rooms.reduce((total, { occupancy }) => total + occupancy.childAges.length, 0)) : "";
  const date = (value?: string) => value ? formatDate(value, language) : "";
  const alternatives = details?.alternativeDates?.map(({ checkIn, checkOut }) => `${date(checkIn)} – ${date(checkOut)}`);
  const rows = [
    { label: copy.name, text: details?.firstName ?? guest?.name ?? "" },
    { label: copy.surname, text: details?.lastName ?? "" },
    { label: copy.email, text: guest?.email ?? "", html: guest?.email ? emailLink(guest.email) : "" },
    { label: copy.phone, text: guest?.phone ?? details?.phoneWithoutCountryCode ?? "" },
    { label: copy.arrival, text: date(inquiry?.checkIn) },
    { label: copy.departure, text: date(inquiry?.checkOut) },
    ...(alternatives?.length ? [{ label: copy.alternativeDates, text: alternatives.join("\n"), html: alternatives.map(escapeHtml).join("<br>") }] : []),
    { label: copy.totalAdults, text: totalAdults },
    { label: copy.totalChildren, text: totalChildren },
  ];
  const fallback = inquiry ? "—" : "";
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
  const blankRoom = inquiry ? "" : `<table role="presentation" width="100%" style="${tableStyle};margin-top:12px">
    ${[copy.treatment, copy.adults, copy.children, copy.age].map((label) => summaryRow(label, "", "")).join("")}
  </table>`;
  const note = inquiry?.note ?? "";

  return {
    subject: safeHeaderText(`${copy.title} · ${hotel.name}`),
    replyTo,
    text: [
      copy.title,
      `${copy.offer}\n${copy.inspiration.replace("{website}", () => copy.ourWebsite)}`,
      replyTo && `${copy.reply}: ${replyTo}`,
      [copy.summary, ...rows.map(({ label, text }) => `${label}: ${text}`.trimEnd()),
        ...(!inquiry ? [copy.treatment, copy.adults, copy.children, copy.age].map((label) => `${label}:`) : []),
        `${copy.message}: ${note}`.trimEnd()].join("\n"),
      renderHotelEmailFooter(hotel, language).text,
    ].filter(Boolean).join("\n\n"),
    html: renderGuestEmailLayout({
      language,
      title: copy.title,
      hotel,
      introductionHtml: `${escapeHtml(copy.offer)}<br>${escapeHtml(copy.inspiration).replace("{website}", () => websiteLink(copy.ourWebsite))}`,
      actions: replyTo ? [{ email: replyTo, label: copy.reply }] : [],
      detailsHtml: `        <div style="${guestEmailStyles.summary}">
          <p style="margin:0 0 12px"><strong>${escapeHtml(copy.summary)}</strong></p>
          <table width="100%" style="${tableStyle}">
            ${rows.map(({ label, text, html }) => summaryRow(label, html ?? escapeHtml(text), fallback)).join("\n            ")}
          </table>
          ${roomTables || blankRoom}
          <table width="100%" style="${tableStyle};margin-top:12px">
            ${summaryRow(copy.message, escapeHtml(note).replace(/\r\n?|\n/g, "<br>"), fallback)}
          </table>
        </div>`,
    }),
  };
}
