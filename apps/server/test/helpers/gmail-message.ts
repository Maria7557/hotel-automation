export function decodeGmailMessage(raw: string) {
  const mime = Buffer.from(raw, "base64url").toString("utf8");
  const [headers = "", ...parts] = mime.split("\r\n\r\n");
  const body = parts.join("\r\n\r\n");
  const html = headers.includes("Content-Transfer-Encoding: base64") ? Buffer.from(body, "base64").toString("utf8") : body;
  return { headers, html };
}
