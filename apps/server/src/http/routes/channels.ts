import type { FastifyInstance } from "fastify";

import { errors } from "../../lib/errors.js";
import type { AuthService } from "../../services/auth.js";
import type { ChannelService } from "../../services/channels.js";
import { requireAuthentication } from "../authenticate.js";
import {
  googleCallbackQuerySchema,
  hotelEmailTemplatesQuerySchema,
  previewInputSchema,
  testHotelEmailTemplateSchema,
  testSendInputSchema,
} from "../channel-schemas.js";
import { oauthFailureStatus, sendOAuthResultPage } from "../oauth-result-page.js";

export async function registerChannelRoutes(
  app: FastifyInstance,
  authService: AuthService,
  channelService: ChannelService,
): Promise<void> {
  const authenticate = requireAuthentication(authService);
  const userId = (request: { currentUser: { id: string } | null }) => {
    if (!request.currentUser) throw errors.unauthorized();
    return request.currentUser.id;
  };

  app.get("/v1/hotel/message-settings", { preHandler: authenticate }, async (request) => ({
    data: { settings: await channelService.getMessageSettings(userId(request)) },
  }));

  app.get("/v1/hotel/email-templates", { preHandler: authenticate }, async (request) => ({
    data: await channelService.listMessageTemplates(
      userId(request), hotelEmailTemplatesQuerySchema.parse(request.query).language, request.currentUser?.uiLanguage,
    ),
  }));

  app.post("/v1/hotel/email-templates/test-send", { preHandler: authenticate }, async (request, reply) =>
    reply.code(202).send({
      data: await channelService.testEmailTemplate(
        userId(request), testHotelEmailTemplateSchema.parse(request.body), request.currentUser?.uiLanguage,
      ),
    }),
  );

  app.post("/v1/hotel/message-settings/preview", { preHandler: authenticate }, async (request) => ({
    data: { preview: await channelService.preview(userId(request), previewInputSchema.parse(request.body)) },
  }));

  app.post("/v1/hotel/message-settings/test-send", { preHandler: authenticate }, async (request, reply) =>
    reply.code(202).send({
      data: await channelService.testSend(userId(request), testSendInputSchema.parse(request.body)),
    }),
  );

  app.get("/v1/connections", { preHandler: authenticate }, async (request) => ({
    data: { connections: await channelService.connectionStatuses(userId(request)) },
  }));

  app.get("/v1/connections/waha", { preHandler: authenticate }, async (request) => ({
    data: { connection: await channelService.wahaStatus(userId(request)) },
  }));

  app.post("/v1/connections/waha/connect", { preHandler: authenticate }, async (request) => ({
    data: await channelService.connectWaha(userId(request)),
  }));

  app.post("/v1/connections/waha/check", { preHandler: authenticate }, async (request) => ({
    data: { connection: await channelService.checkWaha(userId(request)) },
  }));

  app.delete("/v1/connections/waha", { preHandler: authenticate }, async (request) => ({
    data: { connection: await channelService.disconnectWaha(userId(request)) },
  }));

  app.get("/v1/connections/google/oauth/start", { preHandler: authenticate }, async (request) => ({
    data: await channelService.startGoogleOAuth(userId(request)),
  }));

  app.get(
    "/v1/connections/google/oauth/callback",
    { logLevel: "silent" },
    async (request, reply) => {
      try {
        const { state, code } = googleCallbackQuerySchema.parse(request.query);
        await channelService.completeGoogleOAuth(state, code);
        return sendOAuthResultPage(reply, { language: request.cookies.hotel_language ?? request.headers["accept-language"]?.split(",")[0], success: true, provider: "Google" });
      } catch (error) {
        return sendOAuthResultPage(reply, { language: request.cookies.hotel_language ?? request.headers["accept-language"]?.split(",")[0],
          success: false,
          provider: "Google",
          statusCode: oauthFailureStatus(error),
        });
      }
    },
  );
}
