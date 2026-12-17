import { z } from "zod";
import { ProviderError, type ProviderFetch } from "./http.js";

export const paypalStandardCheckoutUrl = "https://www.paypal.com/cgi-bin/webscr";
export const paypalStandardReference = z.string().regex(/^wps-[0-9a-f-]{36}$/);
const ipnUrl = "https://ipnpb.paypal.com/cgi-bin/webscr";

export function paypalStandardPayee(approvalUrl: string | null) {
  const url = approvalUrl ? URL.parse(approvalUrl) : null;
  return url?.searchParams.get("business") ?? null;
}

export async function verifyPayPalIpn(request: ProviderFetch, raw: Buffer) {
  let response: Response;
  try {
    response = await request(ipnUrl, {
      method: "POST",
      redirect: "error",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new Uint8Array(Buffer.concat([Buffer.from("cmd=_notify-validate&"), raw])),
      signal: AbortSignal.timeout(8_000),
    });
  } catch {
    throw new ProviderError("PAYPAL_IPN_UNAVAILABLE", true);
  }
  if (!response.ok) throw new ProviderError("PAYPAL_IPN_UNAVAILABLE", true);
  const result = await response.text();
  return result.trim() === "VERIFIED";
}
