import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { LoginSchema } from "@veritaspost/shared";
import { COOKIE_NAME, signToken, verifyPassword } from "../lib/auth";
import { ApiError } from "../lib/errors";
import { authenticate } from "../plugins/auth";

const COOKIE_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;

function cookieOptions() {
  return {
    httpOnly: true,
    sameSite: "lax" as const,
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: COOKIE_MAX_AGE_MS / 1000,
  };
}

export async function registerAuthRoutes(app: FastifyInstance): Promise<void> {
  app.post(
    "/login",
    {
      config: { rateLimit: { max: 20, timeWindow: "1 minute" } },
    },
    async (req: FastifyRequest, reply: FastifyReply) => {
      const parsed = LoginSchema.safeParse(req.body ?? {});
      if (!parsed.success) {
        return reply.status(400).send({
          error: {
            code: "VALIDATION_ERROR",
            message: "Request validation failed",
            details: parsed.error.issues,
          },
        });
      }
      const { email, password } = parsed.data;
      const user = await app.prisma.user.findUnique({ where: { email } });
      if (!user) {
        req.log.warn({ event: "login-failed", reason: "unknown-email", email });
        return reply.status(401).send({
          error: { code: "INVALID_CREDENTIALS", message: "Invalid email or password" },
        });
      }
      const ok = await verifyPassword(user.passwordHash, password);
      if (!ok) {
        req.log.warn({ event: "login-failed", reason: "bad-password", userId: user.id });
        return reply.status(401).send({
          error: { code: "INVALID_CREDENTIALS", message: "Invalid email or password" },
        });
      }
      const token = signToken({ id: user.id, email: user.email, role: user.role });
      reply.setCookie(COOKIE_NAME, token, cookieOptions());
      req.log.info({ event: "login-success", userId: user.id });
      return reply.send({ user: { id: user.id, email: user.email, name: user.name, role: user.role } });
    },
  );

  app.post("/logout", async (_req: FastifyRequest, reply: FastifyReply) => {
    reply.clearCookie(COOKIE_NAME, {
      httpOnly: true,
      sameSite: "lax",
      secure: process.env.NODE_ENV === "production",
      path: "/",
    });
    return reply.send({ ok: true });
  });

  app.get("/me", { preHandler: authenticate }, async (req: FastifyRequest, reply: FastifyReply) => {
    if (!req.user) {
      throw new ApiError(401, "UNAUTHORIZED", "Authentication required");
    }
    const user = await app.prisma.user.findUnique({
      where: { id: req.user.id },
      select: { id: true, email: true, name: true, role: true },
    });
    if (!user) {
      throw new ApiError(401, "UNAUTHORIZED", "Authentication required");
    }
    return reply.send({ user });
  });
}
