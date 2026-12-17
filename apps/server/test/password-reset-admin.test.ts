import { describe, expect, it, vi } from "vitest";

import { createApp } from "../src/app.js";
import { hashPassword } from "../src/lib/password.js";
import { createMemoryRepositories } from "./helpers/memory-repositories.js";

describe("password reset administration", () => {
  it("limits resets to the configured administrator and revokes the target's sessions and reset links without email", async () => {
    const repositories = createMemoryRepositories();
    const adminPassword = "administrator-password";
    const admin = await repositories.auth.createUser({
      email: "admin@example.com", displayName: "Admin", passwordHash: await hashPassword(adminPassword),
    });
    const send = vi.fn();
    const app = await createApp({
      env: {
        AUTH_SECRET: "password-admin-test-secret-at-least-32-characters",
        SESSION_TTL_DAYS: 30,
        corsOrigins: [],
        PASSWORD_RESET_ADMIN_USER_ID: admin.id,
      },
      repositories,
      passwordResetMailer: { configured: false, send },
    });

    try {
      const email = "staff@example.com";
      const oldPassword = "original-staff-password";
      const password = "replacement-staff-password";
      const registration = await app.inject({ method: "POST", url: "/v1/auth/register", payload: { email, password: oldPassword } });
      expect(registration.statusCode).toBe(201);
      const target = registration.json().data;
      const login = (email: string, password: string) => app.inject({
        method: "POST", url: "/v1/auth/login", payload: { email, password },
      });
      const authorization = (accessToken: string) => ({ authorization: `Bearer ${accessToken}` });
      const adminLogin = await login(admin.email, adminPassword);
      expect(adminLogin.statusCode).toBe(200);
      const adminHeaders = authorization(adminLogin.json().data.accessToken);
      const targetHeaders = authorization(target.accessToken);
      const url = "/v1/platform-admin/passwords/reset";
      const payload = { email: email.toUpperCase(), password, adminPassword };
      const session = (headers: Record<string, string>) => app.inject({ method: "GET", url: "/v1/auth/session", headers });
      const access = (headers: Record<string, string>) => app.inject({ method: "GET", url: "/v1/platform-admin/passwords/access", headers });
      const now = new Date();
      await repositories.auth.issuePasswordReset({
        userId: target.user.id, tokenHash: "old-reset-token", requestedAt: now,
        expiresAt: new Date(now.getTime() + 60_000), resendBefore: now,
      });

      expect((await app.inject({ method: "POST", url, payload })).statusCode).toBe(401);
      expect((await access(targetHeaders)).json().data.enabled).toBe(false);
      expect((await app.inject({ method: "POST", url, headers: targetHeaders, payload })).statusCode).toBe(403);
      expect((await access(adminHeaders)).json().data.enabled).toBe(true);
      expect((await app.inject({ method: "POST", url, headers: adminHeaders, payload: { ...payload, adminPassword: "wrong" } })).json().error.code)
        .toBe("ADMIN_PASSWORD_INCORRECT");
      expect((await app.inject({ method: "POST", url, headers: adminHeaders, payload: { ...payload, email: admin.email } })).statusCode).toBe(404);
      expect((await session(targetHeaders)).statusCode).toBe(200);

      expect((await app.inject({ method: "POST", url, headers: adminHeaders, payload })).statusCode).toBe(204);
      expect((await login(email, oldPassword)).statusCode).toBe(401);
      expect((await login(email, password)).statusCode).toBe(200);
      expect((await session(targetHeaders)).statusCode).toBe(401);
      expect((await session(adminHeaders)).statusCode).toBe(200);
      expect(repositories.auth.passwordResets.get(target.user.id)?.consumedAt).toBeInstanceOf(Date);
      expect(send).not.toHaveBeenCalled();
    } finally {
      await app.close();
    }
  });
});
