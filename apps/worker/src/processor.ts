import { UnrecoverableError, type Job } from "bullmq";
import type { PrismaClient } from "@prisma/client";
import { resolveWorkerDecision } from "./guards.js";
import type { MockMetaPublishingProvider } from "./provider.js";

export interface PublishJobPayload {
  publishJobId: string;
  postId: string;
  platform: "FACEBOOK" | "INSTAGRAM";
  idempotencyKey: string;
  simulateMode: "NONE" | "FAIL_ONCE" | "FAIL_ALWAYS";
}

type AttemptLog = {
  attempt: number;
  at: string;
  event: string;
  message: string;
  [key: string]: unknown;
};

function appendLog(existing: unknown, entry: AttemptLog): AttemptLog[] {
  const logs = Array.isArray(existing) ? (existing as AttemptLog[]) : [];
  return [...logs, entry];
}

function isUniqueViolation(err: unknown): boolean {
  return (
    typeof err === "object" &&
    err !== null &&
    (err as { code?: unknown }).code === "P2002"
  );
}

export function createProcessor(deps: {
  prisma: PrismaClient;
  provider: MockMetaPublishingProvider;
}) {
  const { prisma, provider } = deps;
  // Loose alias: relation/Json shapes come from the API schema at runtime.
  const db = prisma as unknown as Record<string, any>;

  return async (job: Job<PublishJobPayload>) => {
    const { publishJobId, platform, idempotencyKey } = job.data;

    const jobRow: any = await db.publishJob.findUnique({
      where: { id: publishJobId },
      include: { post: true },
    });
    if (!jobRow) {
      throw new UnrecoverableError(`PublishJob not found: ${publishJobId}`);
    }

    const post: any = jobRow.post ?? null;

    const receipt: any = await db.publishReceipt.findUnique({
      where: { idempotencyKey },
    });

    const decision = resolveWorkerDecision({
      postStatus: post?.status ?? null,
      hasUnsupportedClaims: post?.hasUnsupportedClaims ?? false,
      receiptExists: Boolean(receipt),
    });

    if (decision.action === "skip-duplicate-receipt") {
      const attemptLogs = appendLog(jobRow.attemptLogs, {
        attempt: job.attemptsMade + 1,
        at: new Date().toISOString(),
        event: "DUPLICATE_SKIPPED",
        message: "Receipt already exists for idempotency key",
      });
      await db.publishJob.update({
        where: { id: jobRow.id },
        data: {
          status: "PUBLISHED",
          publishedAt: jobRow.publishedAt ?? receipt.publishedAt ?? new Date(),
          attemptLogs,
        },
      });
      return { skipped: true };
    }

    if (decision.action === "fail-unrecoverable") {
      const attemptLogs = appendLog(jobRow.attemptLogs, {
        attempt: job.attemptsMade + 1,
        at: new Date().toISOString(),
        event: "FAILED_UNRECOVERABLE",
        message: decision.reason,
      });
      await db.publishJob.update({
        where: { id: jobRow.id },
        data: { status: "FAILED", lastError: decision.reason, attemptLogs },
      });
      throw new UnrecoverableError(decision.reason);
    }

    const attemptNo = job.attemptsMade + 1;
    const processingLogs = appendLog(jobRow.attemptLogs, {
      attempt: attemptNo,
      at: new Date().toISOString(),
      event: "PROCESSING",
      message: `Attempt ${attemptNo} started`,
    });
    await db.publishJob.update({
      where: { id: jobRow.id },
      data: { status: "PROCESSING", attempts: attemptNo, attemptLogs: processingLogs },
    });

    let result;
    try {
      result = await provider.publish({
        platform,
        caption: post.caption ?? "",
        hashtags: (Array.isArray(post.hashtags) ? post.hashtags : []) as string[],
        cta: post.cta ?? "",
        simulateMode: (job.data.simulateMode ?? jobRow.simulateMode ?? "NONE") as PublishJobPayload["simulateMode"],
        attemptsMade: job.attemptsMade,
        postId: post.id ?? job.data.postId,
        topic: typeof post.topic === "string" ? post.topic : undefined,
      });
    } catch (err) {
      // The worker "failed" listener appends ATTEMPT_FAILED/FAILED_FINAL logs
      // and resets status to QUEUED/FAILED; here only record lastError, then
      // rethrow so BullMQ retries with backoff (no duplicate log append).
      const message = err instanceof Error ? err.message : String(err);
      await db.publishJob
        .update({ where: { id: jobRow.id }, data: { lastError: message } })
        .catch(() => undefined);
      throw err;
    }

    const publishedLogs = appendLog(processingLogs, {
      attempt: attemptNo,
      at: new Date().toISOString(),
      event: "PUBLISHED",
      message: "Mock Meta publish succeeded",
      externalPostId: result.externalPostId,
    });

    try {
      await db.$transaction(async (tx: any) => {
        await tx.publishReceipt.create({
          data: {
            publishJobId: jobRow.id,
            postId: post.id ?? job.data.postId,
            platform,
            idempotencyKey,
            provider: result.provider,
            externalPostId: result.externalPostId,
            permalink: result.permalink,
            payloadSnapshot: result.payloadSnapshot as any,
          },
        });
        await tx.publishJob.update({
          where: { id: jobRow.id },
          data: {
            status: "PUBLISHED",
            publishedAt: new Date(),
            lastError: null,
            attemptLogs: publishedLogs,
          },
        });
      });
    } catch (err) {
      if (isUniqueViolation(err)) {
        const attemptLogs = appendLog(processingLogs, {
          attempt: attemptNo,
          at: new Date().toISOString(),
          event: "DUPLICATE_SKIPPED",
          message: "Receipt already exists for idempotency key",
        });
        await db.publishJob.update({
          where: { id: jobRow.id },
          data: {
            status: "PUBLISHED",
            publishedAt: jobRow.publishedAt ?? new Date(),
            attemptLogs,
          },
        });
        return { skipped: true };
      }
      throw err;
    }

    return {
      published: true,
      externalPostId: result.externalPostId,
      permalink: result.permalink,
    };
  };
}
