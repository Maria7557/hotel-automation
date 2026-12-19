import { hotelProfileFields } from "@hotel/contracts";
import nodemailer from "nodemailer";
import { asRecord, type ProviderFetch, ProviderError, providerJson } from "./http.js";

export const googleMailScope = "openid email https://www.googleapis.com/auth/gmail.send";
const mimeTransport = nodemailer.createTransport({ streamTransport: true, buffer: true, newline: "windows" });

export type GoogleOAuthConfig = {
  clientId: string;
  clientSecret: string;
  redirectUri: string;
};

export type GoogleCredentials = {
  accessToken: string;
  refreshToken: string;
  accessTokenExpiresAt: string;
  scope: string | null;
  tokenType: string;
};

export type GmailMessage = {
  to: string;
  replyTo?: string;
  subject: string;
  html: string;
  text?: string;
};

export class GoogleProvider {
  constructor(private readonly fetchClient: ProviderFetch) {}

  async verifiedEmail(credentials: GoogleCredentials, signal?: AbortSignal): Promise<string> {
    const { response, body } = await providerJson(
      this.fetchClient,
      "https://openidconnect.googleapis.com/v1/userinfo",
      {
        headers: { Authorization: `Bearer ${credentials.accessToken}` },
        ...(signal ? { signal: AbortSignal.any([signal, AbortSignal.timeout(10_000)]) } : {}),
      },
      "GOOGLE_MAIL_IDENTITY",
    );
    const profile = asRecord(body);
    const email = hotelProfileFields.email.safeParse(profile?.email).data;
    if (!response.ok || profile?.email_verified !== true || !email) {
      throw new ProviderError("GOOGLE_MAIL_IDENTITY_UNVERIFIED", response.status === 429 || response.status >= 500);
    }
    return email.toLowerCase();
  }

  async exchangeAuthorizationCode(code: string, config: GoogleOAuthConfig): Promise<GoogleCredentials> {
    const body = new URLSearchParams({
      client_id: config.clientId,
      client_secret: config.clientSecret,
      code,
      grant_type: "authorization_code",
      redirect_uri: config.redirectUri,
    });
    const result = await providerJson(
      this.fetchClient,
      "https://oauth2.googleapis.com/token",
      {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body,
      },
      "GOOGLE_TOKEN",
    );
    if (!result.response.ok) {
      throw new ProviderError(`GOOGLE_TOKEN_HTTP_${result.response.status}`, result.response.status >= 500);
    }
    return parseTokenResponse(result.body, null);
  }

  async refreshAccessToken(credentials: GoogleCredentials, config: GoogleOAuthConfig, signal?: AbortSignal): Promise<GoogleCredentials> {
    const body = new URLSearchParams({
      client_id: config.clientId,
      client_secret: config.clientSecret,
      refresh_token: credentials.refreshToken,
      grant_type: "refresh_token",
    });
    const result = await providerJson(
      this.fetchClient,
      "https://oauth2.googleapis.com/token",
      {
        method: "POST",
        ...(signal ? { signal: AbortSignal.any([signal, AbortSignal.timeout(10_000)]) } : {}),
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body,
      },
      "GOOGLE_REFRESH",
    );
    if (!result.response.ok) {
      throw new ProviderError(`GOOGLE_REFRESH_HTTP_${result.response.status}`, result.response.status >= 500);
    }
    return parseTokenResponse(result.body, credentials.refreshToken);
  }

  async send(
    credentials: GoogleCredentials,
    config: GoogleOAuthConfig,
    message: GmailMessage & { from?: string | undefined },
    onRefresh?: (credentials: GoogleCredentials) => Promise<void>,
    signal?: AbortSignal,
  ): Promise<{ credentials: GoogleCredentials; providerMessageId: string | null }> {
    let current = credentials;
    if (new Date(current.accessTokenExpiresAt).getTime() <= Date.now() + 60_000) {
      current = await this.refreshAccessToken(current, config, signal);
      await onRefresh?.(current);
    }
    const raw = await buildRfc2822Base64Url(message);
    let result = await this.sendWithAccessToken(current.accessToken, raw, signal);
    if (result.response.status === 401) {
      current = await this.refreshAccessToken(current, config, signal);
      await onRefresh?.(current);
      result = await this.sendWithAccessToken(current.accessToken, raw, signal);
    }
    if (!result.response.ok) {
      throw new ProviderError(`GMAIL_SEND_HTTP_${result.response.status}`, result.response.status === 429 || result.response.status >= 500);
    }
    const responseBody = asRecord(result.body);
    return {
      credentials: current,
      providerMessageId: typeof responseBody?.id === "string" ? responseBody.id : null,
    };
  }

  private sendWithAccessToken(accessToken: string, raw: string, signal?: AbortSignal) {
    return providerJson(
      this.fetchClient,
      "https://gmail.googleapis.com/gmail/v1/users/me/messages/send",
      {
        method: "POST",
        ...(signal ? { signal: AbortSignal.any([signal, AbortSignal.timeout(10_000)]) } : {}),
        headers: {
          Authorization: `Bearer ${accessToken}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ raw }),
      },
      "GMAIL_SEND",
    );
  }
}

async function buildRfc2822Base64Url({ from, to, replyTo, subject, html, text }: GmailMessage & { from?: string | undefined }) {
  const { message } = await mimeTransport.sendMail({
    // Gmail supplies the account identity for legacy connections without a stored sender.
    from, to, replyTo, subject, html, text, textEncoding: "base64",
  });
  return message.toString("base64url");
}

export function parseGoogleCredentials(value: unknown): GoogleCredentials {
  const record = asRecord(value);
  if (
    !record ||
    typeof record.accessToken !== "string" ||
    typeof record.refreshToken !== "string" ||
    typeof record.accessTokenExpiresAt !== "string"
  ) {
    throw new ProviderError("GOOGLE_CREDENTIALS_INVALID", false);
  }
  return {
    accessToken: record.accessToken,
    refreshToken: record.refreshToken,
    accessTokenExpiresAt: record.accessTokenExpiresAt,
    scope: typeof record.scope === "string" ? record.scope : null,
    tokenType: typeof record.tokenType === "string" ? record.tokenType : "Bearer",
  };
}

function parseTokenResponse(value: unknown, existingRefreshToken: string | null): GoogleCredentials {
  const record = asRecord(value);
  const refreshToken = typeof record?.refresh_token === "string" ? record.refresh_token : existingRefreshToken;
  if (
    !record ||
    typeof record.access_token !== "string" ||
    typeof record.expires_in !== "number" ||
    !refreshToken
  ) {
    throw new ProviderError("GOOGLE_TOKEN_RESPONSE_INVALID", false);
  }
  return {
    accessToken: record.access_token,
    refreshToken,
    accessTokenExpiresAt: new Date(Date.now() + record.expires_in * 1_000).toISOString(),
    scope: typeof record.scope === "string" ? record.scope : null,
    tokenType: typeof record.token_type === "string" ? record.token_type : "Bearer",
  };
}
