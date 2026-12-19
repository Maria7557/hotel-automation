import { randomBytes } from "node:crypto";
import { DEFAULT_GUEST_LANGUAGE, enquiryDateRangeSchema, enquiryDetailsSchema, enquiryRoomSchema, requestedMealPlanSchema, templateLanguageFor, type MealPlan } from "@hotel/contracts";
import { resolveLanguage, translate } from "@hotel/i18n";
import { escapeHtml } from "@hotel/templates";
import { z } from "zod";
import { AppError, errors } from "../lib/errors.js";
import { clientIdentity } from "../services/client-identity.js";
import type { PublicInquiryInput } from "../services/automation.js";

const boardCodes: ReadonlyMap<string, MealPlan> = new Map([
  ["bb", "BB"], ["bed and breakfast", "BB"], ["bed & breakfast", "BB"], ["pernottamento e prima colazione", "BB"],
  ["hb", "HB"], ["half board", "HB"], ["mezza pensione", "HB"],
  ["fb", "FB"], ["full board", "FB"], ["pensione completa", "FB"], ["all inclusive", "FB"],
]);

const textFields = new Set([
  "nome", "cognome", "email", "telefono", "language", "lang_dizionario", "messaggio", "consenso",
  "data_arrivo", "data_partenza", "DataArrivo", "DataPartenza", "urlback", "idsito", "id_sito",
]);
const roomField = /^(?:TipoSoggiorno|NumAdulti|NumBambini|EtaB([1-9]\d?))_([1-9]\d?)$/;
const count = z.string().regex(/^\d{1,2}$/, "Enter a valid guest count.").transform(Number);
const roomSchema = z.object({
  requestedMealPlan: requestedMealPlanSchema,
  adults: count.pipe(enquiryRoomSchema.shape.occupancy.shape.adults),
  children: count.pipe(z.number().max(20)),
  childAges: z.array(count.pipe(z.number().max(17))),
}).refine(({ children, childAges }) => children === childAges.length, {
  message: "Enter an age for every child in the room.", path: ["childAges"],
});

const formSchema = z.object({
  firstName: enquiryDetailsSchema.shape.firstName.unwrap(),
  lastName: enquiryDetailsSchema.shape.lastName.unwrap(),
  email: z.email("Enter a valid email address.").max(320),
  phone: z.string().max(50).regex(/^\+?(?=(?:\D*\d){5})[\d ().-]+$/, "Enter a valid phone number."),
  dates: enquiryDateRangeSchema,
  rooms: z.array(roomSchema).min(1).max(6),
  note: z.string().max(2_000),
  privacy: z.string().refine((value) => ["on", "1", "true"].includes(value.toLowerCase()), "Confirm consent to data processing."),
});

function invalidForm(message: string) {
  return new AppError(400, "INVALID_MULTIPART_FORM", message);
}

export async function readWebsiteForm(body: Buffer, contentType: string) {
  let form: FormData;
  try {
    form = await new Response(new Uint8Array(body), { headers: { "content-type": contentType } }).formData();
  } catch {
    throw invalidForm("The multipart form could not be read.");
  }

  const fields = new Map<string, string>();
  const slots = new Set<number>();
  for (const [name, value] of form.entries()) {
    if (typeof value !== "string") throw invalidForm("This enquiry form accepts text fields only.");
    const room = roomField.exec(name);
    if (!room && !textFields.has(name)) continue;
    if (fields.has(name)) throw invalidForm("The enquiry contains a repeated field.");
    const text = value.trim();
    fields.set(name, text);
    if (room && text) slots.add(Number(room[2]));
  }

  const read = (name: string) => fields.get(name) ?? "";
  const rooms = [...slots].sort((a, b) => a - b).map((slot) => {
    const children = read(`NumBambini_${slot}`) || "0";
    const childAges = [...fields].flatMap(([key, value]) => {
      const match = roomField.exec(key);
      return match?.[1] && Number(match[2]) === slot && value ? [[Number(match[1]), value] as const] : [];
    }).sort(([a], [b]) => a - b).map(([index, age], offset) => index === offset + 1 ? age : "");
    return { requestedMealPlan: read(`TipoSoggiorno_${slot}`), adults: read(`NumAdulti_${slot}`), children, childAges };
  });

  const input = formSchema.parse({
    firstName: read("nome"), lastName: read("cognome"), email: read("email"), phone: read("telefono"),
    dates: { checkIn: read("data_arrivo") || read("DataArrivo"), checkOut: read("data_partenza") || read("DataPartenza") },
    rooms, note: read("messaggio"), privacy: read("consenso"),
  });
  const [primary, ...additionalRooms] = input.rooms.map(({ requestedMealPlan, adults, childAges }) => ({
    mealPlan: boardCodes.get(requestedMealPlan.toLowerCase().replace(/\s+/g, " ")) ?? null,
    requestedMealPlan,
    occupancy: { adults, childAges },
  }));
  const phone = clientIdentity({ email: null, phone: input.phone }).normalizedPhone;
  if (!phone && /^(?:\+|00)/.test(input.phone)) throw invalidForm("Enter a valid phone number with country code.");

  const inquiry: PublicInquiryInput = {
    guest: { name: `${input.firstName} ${input.lastName}`, email: input.email, phone,
      language: templateLanguageFor(read("language")) ?? templateLanguageFor(read("lang_dizionario")) ?? DEFAULT_GUEST_LANGUAGE },
    ...input.dates,
    occupancy: primary!.occupancy,
    mealPlan: primary!.mealPlan,
    note: input.note,
    details: {
      firstName: input.firstName, lastName: input.lastName, requestedMealPlan: primary!.requestedMealPlan,
      additionalRooms, consents: { privacy: true, marketing: false },
      ...(!phone ? { phoneWithoutCountryCode: input.phone } : {}),
    },
    source: { type: "existing_form", adapter: "multipart" },
  };
  return { inquiry, returnAddress: read("urlback"), siteId: read("idsito") || read("id_sito") };
}

const encodedNumberField = Buffer.from("NumeroPrenotazione").toString("base64");

export function websiteFormReturnUrl(address: string, origin: string | undefined) {
  if (!origin || origin === "null") throw errors.originNotAllowed();
  const url = URL.parse(address);
  if (!url || !["http:", "https:"].includes(url.protocol) || url.origin !== origin || url.username || url.password) {
    throw new AppError(400, "INVALID_FORM_RETURN_URL", "The form's return URL must be on the submitting website.");
  }
  return url;
}

export function websiteFormConfirmation(url: URL, reservationNumber: string, siteId: string, guestLanguage: string) {
  const language = resolveLanguage(guestLanguage);
  const title = escapeHtml(translate(language, "Request received"));
  const continueLabel = escapeHtml(translate(language, "Continue"));
  const nonce = randomBytes(18).toString("base64");
  url.searchParams.delete("res");
  url.searchParams.delete(encodedNumberField);
  const remainingQuery = url.searchParams.toString();
  const encodedNumber = Buffer.from(reservationNumber).toString("base64");
  // The legacy confirmation script reads these first two query fields and calls atob on the number.
  url.search = `res=sent&${encodedNumberField}=${encodedNumber}${remainingQuery ? `&${remainingQuery}` : ""}`;

  return {
    policy: `default-src 'none'; script-src 'nonce-${nonce}'; form-action ${url.origin}; base-uri 'none'; frame-ancestors 'none'`,
    html: `<!doctype html>
<html lang="${language}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${title}</title></head>
<body><main><h1>${title}</h1>
<form id="confirmation" action="${escapeHtml(url.href)}" method="post">
  <input type="hidden" name="NumeroPrenotazione" value="${escapeHtml(reservationNumber)}">
  <input type="hidden" name="idsito" value="${escapeHtml(siteId.slice(0, 80))}">
  <button type="submit">${continueLabel}</button>
</form></main>
<script nonce="${nonce}">document.getElementById("confirmation").submit();</script>
</body></html>`,
  };
}
