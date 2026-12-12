import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { authenticate } from "../plugins/auth";

export async function registerDashboardRoutes(app: FastifyInstance): Promise<void> {
  app.get("/summary", { preHandler: authenticate }, async (_req: FastifyRequest, reply: FastifyReply) => {
    const [
      totalPosts,
      scheduledPosts,
      publishedPosts,
      failedJobs,
      queuedJobs,
      processingJobs,
      byStatus,
      recentJobs,
    ] = await Promise.all([
      app.prisma.contentPost.count(),
      app.prisma.publishJob.count({ where: { status: "SCHEDULED" } }),
      app.prisma.publishJob.count({ where: { status: "PUBLISHED" } }),
      app.prisma.publishJob.count({ where: { status: "FAILED" } }),
      app.prisma.publishJob.count({ where: { status: "QUEUED" } }),
      app.prisma.publishJob.count({ where: { status: "PROCESSING" } }),
      app.prisma.contentPost.groupBy({ by: ["status"] }),
      app.prisma.publishJob.findMany({
        orderBy: { createdAt: "desc" },
        take: 10,
        include: {
          receipt: true,
          post: { select: { id: true, topic: true, status: true, platforms: true } },
        },
      }),
    ]);

    const postsByStatus: Record<string, number> = {};
    for (const row of byStatus as { status: string; _count: number }[]) {
      postsByStatus[row.status] = row._count;
    }

    return reply.send({
      summary: {
        totalPosts,
        scheduledPosts,
        publishedPosts,
        failedJobs,
        queuedPosts: queuedJobs,
        processingPosts: processingJobs,
        postsByStatus,
        recentJobs,
      },
    });
  });
}
