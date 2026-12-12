import Fastify, { type FastifyInstance } from "fastify";
import cors from "@fastify/cors";
import helmet from "@fastify/helmet";
import rateLimit from "@fastify/rate-limit";
import cookie from "@fastify/cookie";
import type { PrismaClient } from "@prisma/client";
import { prisma as defaultPrisma } from "./lib/prisma";
import { PublishQueue, type PublishQueueLike } from "./lib/queue";
import { ApiError, sendApiError } from "./lib/errors";
import { getJwtSecret } from "./lib/auth";
import { registerAuth } from "./plugins/auth";
import { registerAuthRoutes } from "./routes/auth";
import { registerBrandRoutes } from "./routes/brands";
import { registerPostRoutes } from "./routes/posts";
import { registerPublishRoutes } from "./routes/publish";
import { registerDashboardRoutes } from "./routes/dashboard";
import { AiNotConfiguredError, type LlmPort } from "./ai/llm";

export interface BuildAppDeps {
  prisma?: PrismaClient;
  publishQueue?: PublishQueueLike;
  llmPortFactory?: () => LlmPort;
}

export async function buildApp(deps: BuildAppDeps = {}): Promise<FastifyInstance> {
  // Fail fast in production when JWT_SECRET is missing; no-op in dev.
  getJwtSecret();

  const app = Fastify({ logger: true, trustProxy: true });

  const prisma = deps.prisma ?? defaultPrisma;
  const publishQueue = deps.publishQueue ?? new PublishQueue();

  app.decorate("prisma", prisma);
  app.decorate("publishQueue", publishQueue);

  await app.register(helmet, {
    contentSecurityPolicy: false,
    hsts: { maxAge: 31536000, includeSubDomains: true },
  });

  const allowedOrigin = process.env.WEB_ORIGIN || "http://localhost:3000";
  await app.register(cors, {
    origin: (origin, cb) => {
      if (!origin || origin === allowedOrigin) return cb(null, true);
      return cb(null, false);
    },
    credentials: true,
  });

  await app.register(rateLimit, { max: 300, timeWindow: "1 minute" });
  await app.register(cookie);

  await registerAuth(app);

  app.setErrorHandler((err, req, reply) => {
    if (err instanceof AiNotConfiguredError) {
      req.log.error({ event: "ai-not-configured", missingVar: err.missingVar });
      return reply.status(503).send({
        error: { code: "AI_PROVIDER_NOT_CONFIGURED", message: err.message },
      });
    }
    if (err instanceof ApiError) {
      return sendApiError(reply, err);
    }
    // Rate-limit / 404 plumbing from Fastify keeps its own status codes.
    const statusCode = (err as { statusCode?: number }).statusCode;
    if (statusCode && statusCode >= 400 && statusCode < 500) {
      const code = statusCode === 429 ? "RATE_LIMITED" : "BAD_REQUEST";
      return reply.status(statusCode).send({
        error: { code, message: err.message || "Request error" },
      });
    }
    req.log.error({ event: "unhandled-error", err });
    return sendApiError(reply, err);
  });

  app.setNotFoundHandler((req, reply) => {
    return reply.status(404).send({
      error: { code: "NOT_FOUND", message: `Route ${req.method} ${req.url} not found` },
    });
  });

  app.get("/health", async () => ({ status: "ok" }));

  app.addHook("onClose", async () => {
    await publishQueue.close().catch(() => undefined);
  });

  await app.register(
    async (instance) => {
      await instance.register(registerAuthRoutes, { prefix: "/auth" });
      await instance.register(registerBrandRoutes, { prefix: "/brands" });
      await instance.register(
        async (postsInstance) => {
          await registerPostRoutes(postsInstance, { llmPortFactory: deps.llmPortFactory });
        },
        { prefix: "/posts" },
      );
      // Publish routes define absolute paths (/posts/:id/publish, /jobs/*)
      // and are mounted directly under /api/v1.
      await registerPublishRoutes(instance);
      await instance.register(registerDashboardRoutes, { prefix: "/dashboard" });
    },
    { prefix: "/api/v1" },
  );

  return app;
}
