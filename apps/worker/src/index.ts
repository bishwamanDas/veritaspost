import { UnrecoverableError, Worker } from "bullmq";
import { prisma, disconnectPrisma } from "./lib/prisma.js";
import { createRedisConnection } from "./lib/redis.js";
import { MockMetaPublishingProvider } from "./provider.js";
import { createProcessor, type PublishJobPayload } from "./processor.js";

const worker = new Worker<PublishJobPayload>(
  "social-publish",
  createProcessor({ prisma, provider: new MockMetaPublishingProvider() }),
  { connection: createRedisConnection(), concurrency: 5 },
);

worker.on("failed", async (job, err) => {
  if (!job) return;
  const payload = job.data;
  const message = err instanceof Error ? err.message : String(err ?? "");
  try {
    const row: any = await (prisma as unknown as Record<string, any>).publishJob
      .findUnique({ where: { id: payload.publishJobId } })
      .catch(() => null);

    // UnrecoverableError jobs were already marked FAILED by the processor.
    const isUnrecoverable = err instanceof UnrecoverableError;
    let exhausted: boolean | undefined;

    if (row && !isUnrecoverable) {
      exhausted = job.attemptsMade >= (row.maxAttempts ?? 3);
      const status = exhausted ? "FAILED" : "QUEUED";
      const existing = Array.isArray(row.attemptLogs) ? row.attemptLogs : [];
      const attemptLogs = [
        ...existing,
        {
          attempt: job.attemptsMade,
          at: new Date().toISOString(),
          event: exhausted ? "FAILED_FINAL" : "ATTEMPT_FAILED",
          message,
        },
      ];
      await (prisma as unknown as Record<string, any>).publishJob.update({
        where: { id: payload.publishJobId },
        data: { status, lastError: message, attemptLogs },
      });
    }

    console.log(
      JSON.stringify({
        event: "job-failed",
        publishJobId: payload.publishJobId,
        postId: payload.postId,
        platform: payload.platform,
        attemptsMade: job.attemptsMade,
        exhausted,
        error: message,
      }),
    );
  } catch (listenerErr) {
    console.error(
      JSON.stringify({
        event: "job-failed-log-error",
        publishJobId: payload.publishJobId,
        error: listenerErr instanceof Error ? listenerErr.message : String(listenerErr),
      }),
    );
  }
});

worker.on("completed", (job, result) => {
  console.log(
    JSON.stringify({
      event: "job-completed",
      jobId: job?.id,
      publishJobId: job?.data.publishJobId,
      postId: job?.data.postId,
      platform: job?.data.platform,
      result,
    }),
  );
});

worker.on("error", (err) => {
  console.error(
    JSON.stringify({
      event: "worker-error",
      error: err instanceof Error ? err.message : String(err),
    }),
  );
});

console.log("VeritasPost worker listening on queue social-publish (MockMetaPublishingProvider)");

let shuttingDown = false;
async function shutdown(signal: string): Promise<void> {
  if (shuttingDown) return;
  shuttingDown = true;
  console.log(JSON.stringify({ event: "worker-shutdown", signal }));
  try {
    await worker.close();
  } finally {
    await disconnectPrisma();
  }
  process.exit(0);
}

process.on("SIGINT", () => void shutdown("SIGINT"));
process.on("SIGTERM", () => void shutdown("SIGTERM"));
