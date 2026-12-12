import { Queue } from "bullmq";
import { buildBullmqJobId } from "@veritaspost/shared";
import { createRedisConnection } from "./redis";

export interface PublishJobPayload {
  publishJobId: string;
  postId: string;
  platform: "FACEBOOK" | "INSTAGRAM";
  idempotencyKey: string;
  simulateMode: "NONE" | "FAIL_ONCE" | "FAIL_ALWAYS";
}

/** Minimal queue surface so tests can inject a fake. */
export interface PublishQueueLike {
  enqueue(payload: PublishJobPayload, delayMs?: number): Promise<unknown>;
  requeue(payload: PublishJobPayload, delayMs?: number): Promise<unknown>;
  close(): Promise<void>;
}

export class PublishQueue implements PublishQueueLike {
  readonly queue: Queue<PublishJobPayload>;

  constructor(queue?: Queue<PublishJobPayload>) {
    this.queue =
      queue ??
      new Queue<PublishJobPayload>("social-publish", {
        connection: createRedisConnection(),
      });
  }

  async enqueue(payload: PublishJobPayload, delayMs = 0): Promise<unknown> {
    const jobId = buildBullmqJobId(payload.idempotencyKey);
    return this.queue.add("publish", payload, {
      jobId,
      attempts: 3,
      backoff: { type: "exponential", delay: 3000 },
      ...(delayMs > 0 ? { delay: delayMs } : {}),
      removeOnComplete: { count: 1000 },
      removeOnFail: { count: 1000 },
    });
  }

  async requeue(payload: PublishJobPayload, delayMs = 0): Promise<unknown> {
    const jobId = buildBullmqJobId(payload.idempotencyKey);
    const existing = await this.queue.getJob(jobId);
    if (existing) {
      await existing.remove().catch(() => undefined);
    }
    return this.enqueue(payload, delayMs);
  }

  async close(): Promise<void> {
    await this.queue.close();
  }
}
