import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { BrandCreateSchema, BrandUpdateSchema } from "@veritaspost/shared";
import { authenticate } from "../plugins/auth";
import { notFound, validationError } from "../lib/errors";

export async function registerBrandRoutes(app: FastifyInstance): Promise<void> {
  app.get("/", { preHandler: authenticate }, async (_req: FastifyRequest, reply: FastifyReply) => {
    const brands = await app.prisma.brandProfile.findMany({ orderBy: { createdAt: "desc" } });
    return reply.send({ brands });
  });

  app.post("/", { preHandler: authenticate }, async (req: FastifyRequest, reply: FastifyReply) => {
    const parsed = BrandCreateSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      throw validationError("Request validation failed", parsed.error.issues);
    }
    const data = parsed.data;
    const brand = await app.prisma.brandProfile.create({
      data: {
        name: data.name,
        industry: data.industry ?? null,
        description: data.description ?? null,
        targetAudience: data.targetAudience ?? null,
        defaultTone: data.defaultTone ?? null,
        verifiedProducts: data.verifiedProducts,
        verifiedOffers: data.verifiedOffers,
        verifiedMetrics: data.verifiedMetrics,
        verifiedCertifications: data.verifiedCertifications,
        prohibitedPhrases: data.prohibitedPhrases,
        websiteUrl: data.websiteUrl ?? null,
        createdById: req.user!.id,
      },
    });
    return reply.status(201).send({ brand });
  });

  app.put("/:id", { preHandler: authenticate }, async (req: FastifyRequest, reply: FastifyReply) => {
    const { id } = req.params as { id: string };
    const parsed = BrandUpdateSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      throw validationError("Request validation failed", parsed.error.issues);
    }
    const existing = await app.prisma.brandProfile.findUnique({ where: { id } });
    if (!existing) throw notFound("Brand not found");

    const data = parsed.data;
    const brand = await app.prisma.brandProfile.update({
      where: { id },
      data: {
        ...(data.name !== undefined ? { name: data.name } : {}),
        ...(data.industry !== undefined ? { industry: data.industry } : {}),
        ...(data.description !== undefined ? { description: data.description } : {}),
        ...(data.targetAudience !== undefined ? { targetAudience: data.targetAudience } : {}),
        ...(data.defaultTone !== undefined ? { defaultTone: data.defaultTone } : {}),
        ...(data.verifiedProducts !== undefined ? { verifiedProducts: data.verifiedProducts } : {}),
        ...(data.verifiedOffers !== undefined ? { verifiedOffers: data.verifiedOffers } : {}),
        ...(data.verifiedMetrics !== undefined ? { verifiedMetrics: data.verifiedMetrics } : {}),
        ...(data.verifiedCertifications !== undefined ? { verifiedCertifications: data.verifiedCertifications } : {}),
        ...(data.prohibitedPhrases !== undefined ? { prohibitedPhrases: data.prohibitedPhrases } : {}),
        ...(data.websiteUrl !== undefined ? { websiteUrl: data.websiteUrl } : {}),
      },
    });
    return reply.send({ brand });
  });
}
