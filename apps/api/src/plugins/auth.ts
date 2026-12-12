import type { FastifyInstance, FastifyReply, FastifyRequest, HookHandlerDoneFunction } from "fastify";
import type { Role } from "@veritaspost/shared";
import { COOKIE_NAME, hasRole, verifyToken, type AuthUser } from "../lib/auth";
import { ApiError } from "../lib/errors";

declare module "fastify" {
  interface FastifyRequest {
    user?: AuthUser;
  }
  interface FastifyInstance {
    prisma: import("@prisma/client").PrismaClient;
    publishQueue: import("../lib/queue").PublishQueueLike;
  }
}

export function authenticate(
  req: FastifyRequest,
  reply: FastifyReply,
  done?: HookHandlerDoneFunction,
): void {
  const token = req.cookies?.[COOKIE_NAME];
  if (!token) {
    const err = new ApiError(401, "UNAUTHORIZED", "Authentication required");
    reply.status(err.status).send({ error: { code: err.code, message: err.message } });
    done?.();
    return;
  }
  try {
    req.user = verifyToken(token);
  } catch (err) {
    const apiErr = err instanceof ApiError ? err : new ApiError(401, "UNAUTHORIZED", "Invalid or expired session token");
    reply.status(apiErr.status).send({ error: { code: apiErr.code, message: apiErr.message } });
    done?.();
    return;
  }
  done?.();
}

export function requireRole(...roles: Role[]) {
  return function requireRoleHandler(
    req: FastifyRequest,
    reply: FastifyReply,
    done?: HookHandlerDoneFunction,
  ): void {
    if (!req.user) {
      reply.status(401).send({ error: { code: "UNAUTHORIZED", message: "Authentication required" } });
      done?.();
      return;
    }
    if (!hasRole(req.user, roles)) {
      reply.status(403).send({ error: { code: "FORBIDDEN", message: "You do not have permission to perform this action" } });
      done?.();
      return;
    }
    done?.();
  };
}

export async function registerAuth(app: FastifyInstance): Promise<void> {
  app.decorateRequest("user", undefined);
  void app;
}
