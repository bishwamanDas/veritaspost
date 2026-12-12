import type { FastifyReply } from "fastify";
import { ZodError } from "zod";

export class ApiError extends Error {
  readonly status: number;
  readonly code: string;
  readonly details?: unknown;

  constructor(status: number, code: string, message: string, details?: unknown) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

export function sendApiError(reply: FastifyReply, err: unknown): FastifyReply {
  if (err instanceof ApiError) {
    const body: Record<string, unknown> = {
      error: { code: err.code, message: err.message, ...(err.details !== undefined ? { details: err.details } : {}) },
    };
    return reply.status(err.status).send(body);
  }
  if (err instanceof ZodError) {
    return reply.status(400).send({
      error: {
        code: "VALIDATION_ERROR",
        message: "Request validation failed",
        details: err.issues,
      },
    });
  }
  const friendly = friendlyForKnownError(err);
  if (friendly) {
    return reply.status(friendly.status).send({
      error: { code: friendly.code, message: friendly.message },
    });
  }
  return reply.status(500).send({
    error: { code: "INTERNAL_ERROR", message: "Internal server error" },
  });
}

/** Duck-typed so errors.ts stays free of ai/llm imports (no cycle). */
function friendlyForKnownError(err: unknown): { status: number; code: string; message: string } | null {
  if (typeof err === "object" && err !== null) {
    const code = (err as { code?: unknown }).code;
    const message = err instanceof Error ? err.message : String((err as { message?: unknown }).message ?? "");
    if (code === "AI_PROVIDER_NOT_CONFIGURED") {
      return { status: 503, code: "AI_PROVIDER_NOT_CONFIGURED", message };
    }
    if (code === "P2002") {
      return { status: 409, code: "CONFLICT", message: "A conflicting record already exists" };
    }
  }
  return null;
}

export function notFound(message = "Resource not found"): ApiError {
  return new ApiError(404, "NOT_FOUND", message);
}

export function conflict(message: string, code = "CONFLICT", details?: unknown): ApiError {
  return new ApiError(409, code, message, details);
}

export function validationError(message: string, details?: unknown): ApiError {
  return new ApiError(400, "VALIDATION_ERROR", message, details);
}
