import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import {
  ApprovePostSchema,
  GeneratePostSchema,
  RegenerateSchema,
  RejectPostSchema,
  SubmitPostSchema,
  UpdatePostSchema,
  canRejectPost,
  canSubmitPost,
  nextStatusAfterManualEdit,
  type BrandFactSheet,
  type FlaggedClaim,
  type Platform,
} from "@veritaspost/shared";
import { authenticate, requireRole } from "../plugins/auth";
import { ApiError, conflict, notFound, validationError } from "../lib/errors";
import { runContentPipeline } from "../ai/graph";
import { createLlmPortFromEnv, type LlmPort } from "../ai/llm";
import { validateContent } from "../ai/validateOnly";

export interface PostRouteDeps {
  llmPortFactory?: () => LlmPort;
}

function toFactSheet(b: {
  id: string;
  name: string;
  industry: string | null;
  description: string | null;
  targetAudience: string | null;
  defaultTone: string | null;
  verifiedProducts: string[];
  verifiedOffers: string[];
  verifiedMetrics: string[];
  verifiedCertifications: string[];
  prohibitedPhrases: string[];
  websiteUrl: string | null;
}): BrandFactSheet {
  return {
    id: b.id,
    name: b.name,
    industry: b.industry,
    description: b.description,
    targetAudience: b.targetAudience,
    defaultTone: b.defaultTone,
    verifiedProducts: b.verifiedProducts ?? [],
    verifiedOffers: b.verifiedOffers ?? [],
    verifiedMetrics: b.verifiedMetrics ?? [],
    verifiedCertifications: b.verifiedCertifications ?? [],
    prohibitedPhrases: b.prohibitedPhrases ?? [],
    websiteUrl: b.websiteUrl,
  };
}

async function loadPostOr404(app: FastifyInstance, id: string) {
  const post = await app.prisma.contentPost.findUnique({
    where: { id },
    include: { brandProfile: true },
  });
  if (!post) throw notFound("Post not found");
  return post;
}

async function nextVersionNumber(app: FastifyInstance, postId: string): Promise<number> {
  const latest = await app.prisma.postVersion.findFirst({
    where: { postId },
    orderBy: { versionNumber: "desc" },
    select: { versionNumber: true },
  });
  return (latest?.versionNumber ?? 0) + 1;
}

export async function registerPostRoutes(app: FastifyInstance, deps: PostRouteDeps = {}): Promise<void> {
  const llmFactory = deps.llmPortFactory ?? (() => createLlmPortFromEnv());

  // GET /posts — list with optional filters
  app.get("/", { preHandler: authenticate }, async (req: FastifyRequest, reply: FastifyReply) => {
    const q = req.query as Record<string, string | undefined>;
    const where: Record<string, unknown> = {};
    if (q.status) where.status = q.status;
    if (q.brandProfileId) where.brandProfileId = q.brandProfileId;
    if (q.platform) where.platforms = { has: q.platform };
    if (q.search) {
      where.OR = [
        { topic: { contains: q.search, mode: "insensitive" } },
        { caption: { contains: q.search, mode: "insensitive" } },
      ];
    }
    const posts = await app.prisma.contentPost.findMany({
      where: where as never,
      include: {
        brandProfile: true,
        author: { select: { id: true, name: true, email: true } },
        publishJobs: { orderBy: { createdAt: "desc" }, take: 3, include: { receipt: true } },
        _count: { select: { versions: true, publishJobs: true } },
      },
      orderBy: { updatedAt: "desc" },
    });
    return reply.send({ posts });
  });

  // GET /posts/:id
  app.get("/:id", { preHandler: authenticate }, async (req: FastifyRequest, reply: FastifyReply) => {
    const { id } = req.params as { id: string };
    const post = await app.prisma.contentPost.findUnique({
      where: { id },
      include: {
        brandProfile: true,
        author: { select: { id: true, name: true, email: true } },
        versions: { orderBy: { versionNumber: "desc" } },
        approvalEvents: {
          orderBy: { createdAt: "desc" },
          include: { actor: { select: { id: true, name: true, email: true } } },
        },
        publishJobs: { orderBy: { createdAt: "desc" }, include: { receipt: true } },
        receipts: true,
      },
    });
    if (!post) throw notFound("Post not found");
    return reply.send({ post });
  });

  // POST /posts/generate
  app.post("/generate", { preHandler: authenticate }, async (req: FastifyRequest, reply: FastifyReply) => {
    const parsed = GeneratePostSchema.safeParse(req.body ?? {});
    if (!parsed.success) throw validationError("Request validation failed", parsed.error.issues);
    const data = parsed.data;

    const brand = await app.prisma.brandProfile.findUnique({ where: { id: data.brandProfileId } });
    if (!brand) throw new ApiError(404, "BRAND_NOT_FOUND", "Brand not found");

    const llm = llmFactory();
    const tone = data.tone ?? brand.defaultTone ?? null;
    const targetAudience = data.targetAudience ?? brand.targetAudience ?? null;
    const result = await runContentPipeline(
      {
        brandProfile: toFactSheet(brand),
        topic: data.topic,
        targetAudience,
        tone,
        platforms: data.platforms as Platform[],
        mode: "generate",
      },
      llm,
    );

    const post = await app.prisma.$transaction(async (tx) => {
      const created = await tx.contentPost.create({
        data: {
          brandProfileId: brand.id,
          authorId: req.user!.id,
          topic: data.topic,
          targetAudience,
          tone,
          platforms: data.platforms as Platform[],
          caption: result.caption,
          hashtags: result.hashtags,
          cta: result.cta,
          status: "DRAFT",
          revision: 1,
          claimAudit: result.claimAudit as never,
          hasUnsupportedClaims: result.hasUnsupportedClaims,
          mediaUrl: data.mediaUrl ?? null,
        },
      });
      await tx.postVersion.create({
        data: {
          postId: created.id,
          versionNumber: 1,
          caption: result.caption,
          hashtags: result.hashtags,
          cta: result.cta,
          claimAudit: result.claimAudit as never,
          source: "AI_GENERATED",
          editedById: req.user!.id,
        },
      });
      return created;
    });

    const full = await app.prisma.contentPost.findUnique({
      where: { id: post.id },
      include: { brandProfile: true, versions: true },
    });
    return reply.status(201).send({ post: full });
  });

  // POST /posts/:id/regenerate
  app.post("/:id/regenerate", { preHandler: authenticate }, async (req: FastifyRequest, reply: FastifyReply) => {
    const { id } = req.params as { id: string };
    const parsed = RegenerateSchema.safeParse(req.body ?? {});
    if (!parsed.success) throw validationError("Request validation failed", parsed.error.issues);
    const data = parsed.data;

    const post = await loadPostOr404(app, id);
    const llm = llmFactory();
    const platforms = ((data.platforms ?? post.platforms) as Platform[]) ?? [];
    const tone = data.tone ?? post.tone ?? post.brandProfile.defaultTone ?? null;

    const result = await runContentPipeline(
      {
        brandProfile: toFactSheet(post.brandProfile),
        topic: post.topic,
        targetAudience: post.targetAudience ?? post.brandProfile.targetAudience ?? null,
        tone,
        platforms,
        mode: "regenerate",
        feedback: data.feedback ?? null,
        autoFixUnsupportedClaims: data.autoFixUnsupportedClaims ?? false,
        previousCaption: post.caption,
        previousHashtags: post.hashtags ?? [],
        previousCta: post.cta ?? null,
      },
      llm,
    );

    const versionNumber = await nextVersionNumber(app, post.id);
    const updated = await app.prisma.$transaction(async (tx) => {
      const updatedPost = await tx.contentPost.update({
        where: { id: post.id },
        data: {
          caption: result.caption,
          hashtags: result.hashtags,
          cta: result.cta,
          tone,
          platforms,
          status: "DRAFT",
          claimAudit: result.claimAudit as never,
          hasUnsupportedClaims: result.hasUnsupportedClaims,
        },
      });
      await tx.postVersion.create({
        data: {
          postId: post.id,
          versionNumber,
          caption: result.caption,
          hashtags: result.hashtags,
          cta: result.cta,
          claimAudit: result.claimAudit as never,
          source: "AI_REGENERATED",
          editedById: req.user!.id,
        },
      });
      return updatedPost;
    });

    const full = await app.prisma.contentPost.findUnique({
      where: { id: updated.id },
      include: { brandProfile: true, versions: { orderBy: { versionNumber: "desc" } } },
    });
    return reply.send({ post: full });
  });

  // POST /posts/:id/auto-fix
  app.post("/:id/auto-fix", { preHandler: authenticate }, async (req: FastifyRequest, reply: FastifyReply) => {
    const { id } = req.params as { id: string };
    const body = (req.body ?? {}) as { autoFixUnsupportedClaims?: boolean };
    const post = await loadPostOr404(app, id);
    const llm = llmFactory();

    const currentAudit = (post.claimAudit ?? null) as { flaggedClaims?: FlaggedClaim[] } | null;
    const result = await runContentPipeline(
      {
        brandProfile: toFactSheet(post.brandProfile),
        topic: post.topic,
        targetAudience: post.targetAudience ?? post.brandProfile.targetAudience ?? null,
        tone: post.tone ?? post.brandProfile.defaultTone ?? null,
        platforms: (post.platforms ?? []) as Platform[],
        mode: "auto-fix",
        autoFixUnsupportedClaims: true,
        previousCaption: post.caption,
        previousHashtags: post.hashtags ?? [],
        previousCta: post.cta ?? null,
        currentFlaggedClaims: currentAudit?.flaggedClaims ?? [],
      },
      llm,
    );
    void body;

    const versionNumber = await nextVersionNumber(app, post.id);
    const updated = await app.prisma.$transaction(async (tx) => {
      const updatedPost = await tx.contentPost.update({
        where: { id: post.id },
        data: {
          caption: result.caption,
          hashtags: result.hashtags,
          cta: result.cta,
          claimAudit: result.claimAudit as never,
          hasUnsupportedClaims: result.hasUnsupportedClaims,
        },
      });
      await tx.postVersion.create({
        data: {
          postId: post.id,
          versionNumber,
          caption: result.caption,
          hashtags: result.hashtags,
          cta: result.cta,
          claimAudit: result.claimAudit as never,
          source: "AI_AUTO_FIXED",
          editedById: req.user!.id,
        },
      });
      return updatedPost;
    });

    const full = await app.prisma.contentPost.findUnique({
      where: { id: updated.id },
      include: { brandProfile: true, versions: { orderBy: { versionNumber: "desc" } } },
    });
    return reply.send({ post: full });
  });

  // PUT /posts/:id — manual edit
  app.put("/:id", { preHandler: authenticate }, async (req: FastifyRequest, reply: FastifyReply) => {
    const { id } = req.params as { id: string };
    const parsed = UpdatePostSchema.safeParse(req.body ?? {});
    if (!parsed.success) throw validationError("Request validation failed", parsed.error.issues);
    const data = parsed.data;

    const post = await loadPostOr404(app, id);
    const caption = data.caption ?? post.caption;
    const hashtags = data.hashtags ?? post.hashtags ?? [];
    const cta = data.cta !== undefined ? data.cta : (post.cta ?? null);

    const { claimAudit, hasUnsupportedClaims } = await validateContent(
      toFactSheet(post.brandProfile),
      caption,
      cta,
      hashtags,
      llmFactory,
    );

    const next = nextStatusAfterManualEdit({ status: post.status, revision: post.revision });
    const versionNumber = await nextVersionNumber(app, post.id);

    const updated = await app.prisma.$transaction(async (tx) => {
      const updatedPost = await tx.contentPost.update({
        where: { id: post.id },
        data: {
          caption,
          hashtags,
          cta,
          ...(data.topic !== undefined ? { topic: data.topic } : {}),
          ...(data.targetAudience !== undefined ? { targetAudience: data.targetAudience } : {}),
          ...(data.tone !== undefined ? { tone: data.tone } : {}),
          ...(data.mediaUrl !== undefined ? { mediaUrl: data.mediaUrl } : {}),
          status: next.status,
          revision: next.revision,
          claimAudit: claimAudit as never,
          hasUnsupportedClaims,
        },
      });
      await tx.postVersion.create({
        data: {
          postId: post.id,
          versionNumber,
          caption,
          hashtags,
          cta,
          claimAudit: claimAudit as never,
          source: "MANUAL_EDIT",
          editedById: req.user!.id,
        },
      });
      if (next.editedReset) {
        await tx.approvalEvent.create({
          data: {
            postId: post.id,
            actorId: req.user!.id,
            action: "EDITED_RESET",
            comment: `Manual edit after approval reset revision ${next.revision}`,
            postRevision: next.revision,
          },
        });
      }
      return updatedPost;
    });

    const full = await app.prisma.contentPost.findUnique({
      where: { id: updated.id },
      include: {
        brandProfile: true,
        versions: { orderBy: { versionNumber: "desc" } },
        approvalEvents: { orderBy: { createdAt: "desc" } },
      },
    });
    return reply.send({ post: full });
  });

  // POST /posts/:id/submit
  app.post("/:id/submit", { preHandler: authenticate }, async (req: FastifyRequest, reply: FastifyReply) => {
    const { id } = req.params as { id: string };
    const parsed = SubmitPostSchema.safeParse(req.body ?? {});
    if (!parsed.success) throw validationError("Request validation failed", parsed.error.issues);

    const post = await loadPostOr404(app, id);
    if (!canSubmitPost(post.status)) {
      throw conflict("Only DRAFT or REJECTED posts can be submitted");
    }
    const updated = await app.prisma.$transaction(async (tx) => {
      const u = await tx.contentPost.update({
        where: { id: post.id },
        data: { status: "PENDING_APPROVAL" },
      });
      await tx.approvalEvent.create({
        data: {
          postId: post.id,
          actorId: req.user!.id,
          action: "SUBMITTED",
          postRevision: post.revision,
        },
      });
      return u;
    });
    const full = await app.prisma.contentPost.findUnique({
      where: { id: updated.id },
      include: { brandProfile: true, approvalEvents: { orderBy: { createdAt: "desc" } } },
    });
    return reply.send({ post: full });
  });

  // POST /posts/:id/approve
  app.post(
    "/:id/approve",
    { preHandler: [authenticate, requireRole("APPROVER", "ADMIN")] },
    async (req: FastifyRequest, reply: FastifyReply) => {
      const { id } = req.params as { id: string };
      const parsed = ApprovePostSchema.safeParse(req.body ?? {});
      if (!parsed.success) throw validationError("Request validation failed", parsed.error.issues);

      const post = await loadPostOr404(app, id);
      if (post.status !== "PENDING_APPROVAL") {
        throw conflict("Only PENDING_APPROVAL posts can be approved");
      }
      if (post.hasUnsupportedClaims) {
        throw new ApiError(
          422,
          "UNSUPPORTED_CLAIMS_PRESENT",
          "Cannot approve a post with unsupported claims",
        );
      }
      const updated = await app.prisma.$transaction(async (tx) => {
        const u = await tx.contentPost.update({
          where: { id: post.id },
          data: { status: "APPROVED" },
        });
        await tx.approvalEvent.create({
          data: {
            postId: post.id,
            actorId: req.user!.id,
            action: "APPROVED",
            comment: parsed.data.comment ?? null,
            postRevision: post.revision,
          },
        });
        return u;
      });
      const full = await app.prisma.contentPost.findUnique({
        where: { id: updated.id },
        include: {
          brandProfile: true,
          approvalEvents: {
            orderBy: { createdAt: "desc" },
            include: { actor: { select: { id: true, name: true, email: true } } },
          },
        },
      });
      return reply.send({ post: full });
    },
  );

  // POST /posts/:id/reject
  app.post(
    "/:id/reject",
    { preHandler: [authenticate, requireRole("APPROVER", "ADMIN")] },
    async (req: FastifyRequest, reply: FastifyReply) => {
      const { id } = req.params as { id: string };
      const parsed = RejectPostSchema.safeParse(req.body ?? {});
      if (!parsed.success) throw validationError("Request validation failed", parsed.error.issues);

      const post = await loadPostOr404(app, id);
      if (!canRejectPost(post.status)) {
        throw conflict("Only PENDING_APPROVAL posts can be rejected");
      }
      const updated = await app.prisma.$transaction(async (tx) => {
        const u = await tx.contentPost.update({
          where: { id: post.id },
          data: { status: "REJECTED" },
        });
        await tx.approvalEvent.create({
          data: {
            postId: post.id,
            actorId: req.user!.id,
            action: "REJECTED",
            comment: parsed.data.comment ?? null,
            postRevision: post.revision,
          },
        });
        return u;
      });
      const full = await app.prisma.contentPost.findUnique({
        where: { id: updated.id },
        include: {
          brandProfile: true,
          approvalEvents: {
            orderBy: { createdAt: "desc" },
            include: { actor: { select: { id: true, name: true, email: true } } },
          },
        },
      });
      return reply.send({ post: full });
    },
  );
}
