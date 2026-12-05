import { guestEmailLanguageFor, hotelProfileFields, type HotelProfileApi, type Inquiry, type ReceivedEnquiryDetails } from "@hotel/contracts";
import { boardLabel } from "./board.js";
import { formatDate } from "./content.js";
import { renderHotelEmailFooter, type HotelEmailProfile } from "./hotel-email-footer.js";
import { confirmationCopyFor } from "./inquiry-confirmation-copy.js";
import { emailLink, escapeHtml, safeHeaderText, safeImageUrl, safeWebsiteUrl } from "./security.js";

type ConfirmationHotel = HotelEmailProfile & Pick<HotelProfileApi, "logoUrl">;
type ConfirmationInquiry = Pick<Inquiry, "guest" | "checkIn" | "checkOut" | "occupancy" | "note"> & {
  mealPlan: Inquiry["mealPlan"] | null;
  details?: ReceivedEnquiryDetails | undefined;
};

const tableStyle = "width:100%;border-collapse:collapse;table-layout:fixed;margin:0 0 16px";
const cellStyle = "padding:8px 10px;border:1px solid #dfe5ec;overflow-wrap:anywhere;vertical-align:top;text-align:left";

function summaryRow(label: string, value: string): string {
  return `<tr><th scope="row" width="36%" style="${cellStyle};background:#f3f5f8">${label}</th><td style="${cellStyle}">${value || "—"}</td></tr>`;
}

export function renderInquiryConfirmation(hotel: ConfirmationHotel, inquiry: ConfirmationInquiry) {
  const { guest, details } = inquiry;
  const language = guestEmailLanguageFor(guest.language);
  const copy = confirmationCopyFor(language);
  const logoUrl = safeImageUrl(hotel.logoUrl);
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
    const cells = [
      [copy.treatment, mealPlan ? boardLabel(mealPlan, language) : requestedMealPlan ?? "—"],
      [copy.adults, occupancy.adults],
      ...(occupancy.childAges.length ? [[copy.children, occupancy.childAges.length], [copy.age, occupancy.childAges.join(", ")]] : []),
    ];
    return `<table role="presentation" width="100%" style="${tableStyle}"><tr>${cells.map(([label, value], index) =>
      `<td width="${index === 0 ? 40 : 60 / (cells.length - 1)}%" style="${cellStyle}"><strong>${label}</strong><br>${escapeHtml(value)}</td>`).join("")}</tr></table>`;
  }).join("\n");

  return {
    subject: safeHeaderText(`${copy.title} · ${hotel.name}`),
    replyTo,
    html: `<!doctype html>
<html lang="${language}">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${copy.title}</title></head>
<body style="margin:0;background:#f1f3f5;color:#202020;font:16px/1.5 Arial,sans-serif">
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0"><tr><td align="center" style="padding:20px 10px">
    <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:620px;background:#fff"><tr><td style="padding:24px">
      ${replyTo ? `<p style="margin:0 0 20px;font-size:14px">${emailLink(replyTo, `${copy.reply}:`)} ${emailLink(replyTo)}</p>` : ""}
      ${logoUrl ? `<img src="${escapeHtml(logoUrl)}" alt="${escapeHtml(hotel.name)}" width="128" style="display:block;max-width:100%;height:auto;margin-bottom:20px">` : ""}
      <h1 style="margin:0 0 16px;font-size:24px">${copy.title}</h1>
      <p>${copy.offer}<br>${copy.inspiration.replace("{website}", () => websiteLink(copy.ourWebsite))}</p>
      <p>${copy.summary}</p>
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
      <table width="100%" style="${tableStyle}">
        ${summaryRow(copy.message, escapeHtml(inquiry.note).replace(/\r\n?|\n/g, "<br>"))}
      </table>
      ${renderHotelEmailFooter(hotel, language).html}
    </td></tr></table>
  </td></tr></table>
</body>
</html>`,
  };
}
