import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import {
  PublishRequestSchema,
  buildBullmqJobId,
  buildIdempotencyKey,
  evaluatePublishGuard,
  type Platform,
  type SimulateMode,
} from "@veritaspost/shared";
import { authenticate } from "../plugins/auth";
import { conflict, notFound, validationError } from "../lib/errors";

export async function registerPublishRoutes(app: FastifyInstance): Promise<void> {
  // POST /posts/:id/publish
  app.post("/posts/:id/publish", { preHandler: authenticate }, async (req: FastifyRequest, reply: FastifyReply) => {
    const { id } = req.params as { id: string };
    const parsed = PublishRequestSchema.safeParse(req.body ?? {});
    if (!parsed.success) throw validationError("Request validation failed", parsed.error.issues);
    const data = parsed.data;

    const post = await app.prisma.contentPost.findUnique({ where: { id } });
    if (!post) throw notFound("Post not found");

    const guard = evaluatePublishGuard({
      status: post.status,
      hasUnsupportedClaims: post.hasUnsupportedClaims,
    });
    if (!guard.allowed) {
      throw conflict(guard.message);
    }

    let scheduledFor: Date | null = null;
    let scheduledIso: string | null = null;
    if (data.scheduledFor) {
      const d = new Date(data.scheduledFor);
      if (Number.isNaN(d.getTime())) {
        throw validationError("scheduledFor must be a valid ISO date-time");
      }
      scheduledFor = d;
      scheduledIso = d.toISOString();
    }

    const platforms = ((data.platforms ?? post.platforms) as Platform[]) ?? [];
    const simulateMode = (data.simulateMode ?? "NONE") as SimulateMode;
    const delayMs = scheduledFor ? Math.max(0, scheduledFor.getTime() - Date.now()) : 0;

    const results: Record<string, unknown>[] = [];

    for (const platform of platforms) {
      const idempotencyKey = buildIdempotencyKey(post.id, platform, post.revision, scheduledIso);
      const bullmqJobId = buildBullmqJobId(idempotencyKey);

      const existing = await app.prisma.publishJob.findUnique({ where: { idempotencyKey } });

      if (existing && existing.status !== "FAILED") {
        results.push({ ...existing, deduplicated: true });
        continue;
      }

      if (existing && existing.status === "FAILED") {
        const updated = await app.prisma.publishJob.update({
          where: { id: existing.id },
          data: {
            status: delayMs > 0 ? "SCHEDULED" : "QUEUED",
            lastError: null,
            scheduledFor,
            simulateMode,
            bullmqJobId,
          },
        });
        try {
          await app.publishQueue.requeue(
            {
              publishJobId: updated.id,
              postId: post.id,
              platform,
              idempotencyKey,
              simulateMode,
            },
            delayMs,
          );
        } catch (err) {
          const message = err instanceof Error ? err.message : String(err);
          const failed = await app.prisma.publishJob.update({
            where: { id: updated.id },
            data: { status: "FAILED", lastError: message },
          });
          results.push({ ...failed, deduplicated: true, enqueueError: message });
          continue;
        }
        results.push({ ...updated, deduplicated: true });
        continue;
      }

      const job = await app.prisma.publishJob.create({
        data: {
          postId: post.id,
          platform,
          postRevision: post.revision,
          idempotencyKey,
          bullmqJobId,
          scheduledFor,
          status: delayMs > 0 ? "SCHEDULED" : "QUEUED",
          simulateMode,
          maxAttempts: 3,
          attempts: 0,
          attemptLogs: [] as never,
          queuedById: req.user!.id,
        },
      });

      try {
        await app.publishQueue.enqueue(
          {
            publishJobId: job.id,
            postId: post.id,
            platform,
            idempotencyKey,
            simulateMode,
          },
          delayMs,
        );
        results.push({ ...job, deduplicated: false });
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        const failed = await app.prisma.publishJob.update({
          where: { id: job.id },
          data: { status: "FAILED", lastError: message },
        });
        results.push({ ...failed, deduplicated: false, enqueueError: message });
      }
    }

    return reply.status(201).send({ jobs: results });
  });

  // POST /jobs/:id/retry
  app.post("/jobs/:id/retry", { preHandler: authenticate }, async (req: FastifyRequest, reply: FastifyReply) => {
    const { id } = req.params as { id: string };
    const job = await app.prisma.publishJob.findUnique({
      where: { id },
      include: { post: true },
    });
    if (!job) throw notFound("Publish job not found");
    if (job.status !== "FAILED") {
      throw conflict("Only FAILED jobs can be retried");
    }
    if (job.post.status !== "APPROVED" || job.post.hasUnsupportedClaims) {
      throw conflict("Post must be APPROVED with no unsupported claims to retry publishing");
    }

    const delayMs = job.scheduledFor ? Math.max(0, job.scheduledFor.getTime() - Date.now()) : 0;
    const updated = await app.prisma.publishJob.update({
      where: { id: job.id },
      data: {
        status: delayMs > 0 ? "SCHEDULED" : "QUEUED",
        lastError: null,
      },
    });

    try {
      await app.publishQueue.requeue(
        {
          publishJobId: updated.id,
          postId: job.postId,
          platform: job.platform as Platform,
          idempotencyKey: job.idempotencyKey,
          simulateMode: job.simulateMode as SimulateMode,
        },
        delayMs,
      );
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      const failed = await app.prisma.publishJob.update({
        where: { id: job.id },
        data: { status: "FAILED", lastError: message },
      });
      return reply.send({ job: { ...failed, enqueueError: message } });
    }

    return reply.send({ job: updated });
  });

  // GET /jobs
  app.get("/jobs", { preHandler: authenticate }, async (req: FastifyRequest, reply: FastifyReply) => {
    const q = req.query as Record<string, string | undefined>;
    const where: Record<string, unknown> = {};
    if (q.status) where.status = q.status;
    if (q.platform) where.platform = q.platform;
    if (q.postId) where.postId = q.postId;
    const jobs = await app.prisma.publishJob.findMany({
      where: where as never,
      orderBy: { createdAt: "desc" },
      take: 100,
      include: {
        receipt: true,
        post: { select: { id: true, topic: true, status: true, platforms: true } },
      },
    });
    return reply.send({ jobs });
  });

  // GET /jobs/:id
  app.get("/jobs/:id", { preHandler: authenticate }, async (req: FastifyRequest, reply: FastifyReply) => {
    const { id } = req.params as { id: string };
    const job = await app.prisma.publishJob.findUnique({
      where: { id },
      include: {
        receipt: true,
        post: {
          include: { brandProfile: true },
        },
      },
    });
    if (!job) throw notFound("Publish job not found");
    return reply.send({ job });
  });
}
