import { createHash } from "crypto";
import { Prisma, PrismaClient } from "@prisma/client";
import { hashSync } from "bcryptjs";

const prisma = new PrismaClient();

const DEMO_PASSWORD = "DemoPass123!";
const passwordHash = hashSync(DEMO_PASSWORD, 12);

const ECO_BRAND_ID = "brand_eco_demo";
const SAAS_BRAND_ID = "brand_saas_demo";

const DRAFT_POST_ID = "post_seed_draft_eco";
const PENDING_POST_ID = "post_seed_pending_saas";
const APPROVED_POST_ID = "post_seed_approved_eco";
const REJECTED_POST_ID = "post_seed_rejected_saas";

const PUBLISHED_JOB_ID = "publish_seed_published";
const SCHEDULED_JOB_ID = "publish_seed_scheduled";
const FAILED_JOB_ID = "publish_seed_failed";

// Same formula as @veritaspost/shared buildIdempotencyKey (seed cannot reliably import workspace source).
function seedIdempotencyKey(
  postId: string,
  platform: string,
  revision: number,
  scheduledFor?: string | null,
): string {
  return createHash("sha256")
    .update(`${postId}:${platform}:rev${revision}:${scheduledFor || "immediate"}`)
    .digest("hex");
}

const ecoCleanAudit: Prisma.InputJsonValue = {
  isGrounded: true,
  summary: "All claims match verified brand facts.",
  verifiedClaims: [
    { claim: "Vitamin C Serum 30ml - $49", matchedFact: "Vitamin C Serum 30ml - $49" },
    { claim: "12,000+ happy customers", matchedFact: "12,000+ happy customers" },
  ],
  flaggedClaims: [],
};

const saasCleanAudit: Prisma.InputJsonValue = {
  isGrounded: true,
  summary: "All claims match verified brand facts.",
  verifiedClaims: [
    { claim: "FlowBoard Pro - $12/user/month", matchedFact: "FlowBoard Pro - $12/user/month" },
    { claim: "14-day free trial", matchedFact: "14-day free trial" },
    { claim: "99.9% uptime", matchedFact: "99.9% uptime" },
  ],
  flaggedClaims: [],
};

const approvedEcoAudit: Prisma.InputJsonValue = {
  isGrounded: true,
  summary: "All claims match verified brand facts.",
  verifiedClaims: [
    {
      claim: "Launch offer: $49 (was $65)",
      matchedFact: "Launch offer: $49 (was $65)",
    },
    { claim: "Free shipping over $35", matchedFact: "Free shipping over $35" },
    { claim: "Vitamin C Serum 30ml - $49", matchedFact: "Vitamin C Serum 30ml - $49" },
  ],
  flaggedClaims: [],
};

const rejectedSaasAudit: Prisma.InputJsonValue = {
  isGrounded: false,
  summary: "Contains prohibited phrases and unverified superlatives.",
  verifiedClaims: [],
  flaggedClaims: [
    {
      phrase: "miracle",
      reason: "Prohibited phrase for this brand",
      severity: "BLOCKING",
      suggestion: 'Remove "miracle" and rephrase using only verified brand facts.',
    },
    {
      phrase: "always works",
      reason: "Prohibited phrase for this brand",
      severity: "BLOCKING",
      suggestion: 'Remove "always works" and rephrase using only verified brand facts.',
    },
    {
      phrase: "#1",
      reason: "Unverified superlative or guarantee claim",
      severity: "WARNING",
      suggestion: "Remove the superlative or guarantee, or add supporting evidence to the brand's verified certifications or products.",
    },
  ],
};

const draftCaption =
  "Meet our Vitamin C Serum 30ml - $49. Cruelty-free certified and dermatologist tested. Join 12,000+ happy customers.";
const pendingCaption =
  "FlowBoard Pro - $12/user/month with a 14-day free trial. Built for productive teams with 99.9% uptime. SOC 2 Type II certified.";
const approvedCaption =
  "Launch offer: $49 (was $65). Free shipping over $35. Try our Vitamin C Serum 30ml - $49 today.";
const rejectedCaption = "This miracle tool always works — it is #1! Switch today.";

async function main() {
  // Demo users (idempotent by email).
  const approver = await prisma.user.upsert({
    where: { email: "approver@veritaspost.demo" },
    create: {
      email: "approver@veritaspost.demo",
      name: "Demo Approver",
      passwordHash,
      role: "APPROVER",
    },
    update: { name: "Demo Approver", passwordHash, role: "APPROVER" },
  });

  const creator = await prisma.user.upsert({
    where: { email: "creator@veritaspost.demo" },
    create: {
      email: "creator@veritaspost.demo",
      name: "Demo Creator",
      passwordHash,
      role: "CREATOR",
    },
    update: { name: "Demo Creator", passwordHash, role: "CREATOR" },
  });

  // Brand profiles (idempotent by fixed id).
  await prisma.brandProfile.upsert({
    where: { id: ECO_BRAND_ID },
    create: {
      id: ECO_BRAND_ID,
      name: "EcoGlow Skincare",
      industry: "Skincare",
      description:
        "Direct-to-consumer skincare brand focused on gentle, cruelty-free daily essentials.",
      targetAudience: "Skincare-conscious millennials and Gen Z shoppers",
      defaultTone: "Warm, friendly, and trustworthy",
      verifiedProducts: ["Vitamin C Serum 30ml - $49"],
      verifiedOffers: ["Launch offer: $49 (was $65)", "Free shipping over $35"],
      verifiedMetrics: ["12,000+ happy customers"],
      verifiedCertifications: ["Cruelty-free certified", "Dermatologist tested"],
      prohibitedPhrases: ["miracle", "100% guaranteed", "clinically proven"],
      websiteUrl: "https://www.ecoglow.example.com",
      createdById: creator.id,
    },
    update: {
      name: "EcoGlow Skincare",
      industry: "Skincare",
      description:
        "Direct-to-consumer skincare brand focused on gentle, cruelty-free daily essentials.",
      targetAudience: "Skincare-conscious millennials and Gen Z shoppers",
      defaultTone: "Warm, friendly, and trustworthy",
      verifiedProducts: ["Vitamin C Serum 30ml - $49"],
      verifiedOffers: ["Launch offer: $49 (was $65)", "Free shipping over $35"],
      verifiedMetrics: ["12,000+ happy customers"],
      verifiedCertifications: ["Cruelty-free certified", "Dermatologist tested"],
      prohibitedPhrases: ["miracle", "100% guaranteed", "clinically proven"],
      websiteUrl: "https://www.ecoglow.example.com",
      createdById: creator.id,
    },
  });

  await prisma.brandProfile.upsert({
    where: { id: SAAS_BRAND_ID },
    create: {
      id: SAAS_BRAND_ID,
      name: "FlowBoard",
      industry: "B2B Software / Productivity",
      description:
        "B2B SaaS productivity platform for team project planning and workflow tracking.",
      targetAudience: "Operations and product teams at growing companies",
      defaultTone: "Clear, professional, and helpful",
      verifiedProducts: ["FlowBoard Pro - $12/user/month"],
      verifiedOffers: ["14-day free trial"],
      verifiedMetrics: ["99.9% uptime"],
      verifiedCertifications: ["SOC 2 Type II"],
      prohibitedPhrases: ["miracle", "always works", "#1"],
      websiteUrl: "https://www.flowboard.example.com",
      createdById: creator.id,
    },
    update: {
      name: "FlowBoard",
      industry: "B2B Software / Productivity",
      description:
        "B2B SaaS productivity platform for team project planning and workflow tracking.",
      targetAudience: "Operations and product teams at growing companies",
      defaultTone: "Clear, professional, and helpful",
      verifiedProducts: ["FlowBoard Pro - $12/user/month"],
      verifiedOffers: ["14-day free trial"],
      verifiedMetrics: ["99.9% uptime"],
      verifiedCertifications: ["SOC 2 Type II"],
      prohibitedPhrases: ["miracle", "always works", "#1"],
      websiteUrl: "https://www.flowboard.example.com",
      createdById: creator.id,
    },
  });

  // Posts (idempotent by fixed id).
  await prisma.contentPost.upsert({
    where: { id: DRAFT_POST_ID },
    create: {
      id: DRAFT_POST_ID,
      brandProfileId: ECO_BRAND_ID,
      authorId: creator.id,
      topic: "Vitamin C Serum launch",
      targetAudience: "Skincare-conscious millennials and Gen Z shoppers",
      tone: "Warm and friendly",
      platforms: ["INSTAGRAM"],
      caption: draftCaption,
      hashtags: ["skincare", "VitaminC"],
      cta: "Shop now",
      status: "DRAFT",
      revision: 1,
      claimAudit: ecoCleanAudit,
      hasUnsupportedClaims: false,
      mediaUrl: null,
    },
    update: {
      brandProfileId: ECO_BRAND_ID,
      authorId: creator.id,
      topic: "Vitamin C Serum launch",
      targetAudience: "Skincare-conscious millennials and Gen Z shoppers",
      tone: "Warm and friendly",
      platforms: ["INSTAGRAM"],
      caption: draftCaption,
      hashtags: ["skincare", "VitaminC"],
      cta: "Shop now",
      status: "DRAFT",
      revision: 1,
      claimAudit: ecoCleanAudit,
      hasUnsupportedClaims: false,
      mediaUrl: null,
    },
  });

  await prisma.contentPost.upsert({
    where: { id: PENDING_POST_ID },
    create: {
      id: PENDING_POST_ID,
      brandProfileId: SAAS_BRAND_ID,
      authorId: creator.id,
      topic: "FlowBoard Pro launch",
      targetAudience: "Operations and product teams at growing companies",
      tone: "Professional",
      platforms: ["FACEBOOK"],
      caption: pendingCaption,
      hashtags: ["productivity", "SaaS"],
      cta: "Start your trial",
      status: "PENDING_APPROVAL",
      revision: 1,
      claimAudit: saasCleanAudit,
      hasUnsupportedClaims: false,
      mediaUrl: null,
    },
    update: {
      brandProfileId: SAAS_BRAND_ID,
      authorId: creator.id,
      topic: "FlowBoard Pro launch",
      targetAudience: "Operations and product teams at growing companies",
      tone: "Professional",
      platforms: ["FACEBOOK"],
      caption: pendingCaption,
      hashtags: ["productivity", "SaaS"],
      cta: "Start your trial",
      status: "PENDING_APPROVAL",
      revision: 1,
      claimAudit: saasCleanAudit,
      hasUnsupportedClaims: false,
      mediaUrl: null,
    },
  });

  await prisma.contentPost.upsert({
    where: { id: APPROVED_POST_ID },
    create: {
      id: APPROVED_POST_ID,
      brandProfileId: ECO_BRAND_ID,
      authorId: creator.id,
      topic: "Launch offer announcement",
      targetAudience: "Skincare-conscious millennials and Gen Z shoppers",
      tone: "Warm and friendly",
      platforms: ["FACEBOOK", "INSTAGRAM"],
      caption: approvedCaption,
      hashtags: ["skincare", "offer"],
      cta: "Shop now",
      status: "APPROVED",
      revision: 1,
      claimAudit: approvedEcoAudit,
      hasUnsupportedClaims: false,
      mediaUrl: null,
    },
    update: {
      brandProfileId: ECO_BRAND_ID,
      authorId: creator.id,
      topic: "Launch offer announcement",
      targetAudience: "Skincare-conscious millennials and Gen Z shoppers",
      tone: "Warm and friendly",
      platforms: ["FACEBOOK", "INSTAGRAM"],
      caption: approvedCaption,
      hashtags: ["skincare", "offer"],
      cta: "Shop now",
      status: "APPROVED",
      revision: 1,
      claimAudit: approvedEcoAudit,
      hasUnsupportedClaims: false,
      mediaUrl: null,
    },
  });

  await prisma.contentPost.upsert({
    where: { id: REJECTED_POST_ID },
    create: {
      id: REJECTED_POST_ID,
      brandProfileId: SAAS_BRAND_ID,
      authorId: creator.id,
      topic: "Productivity claim post",
      targetAudience: "Operations and product teams at growing companies",
      tone: "Bold",
      platforms: ["FACEBOOK"],
      caption: rejectedCaption,
      hashtags: ["productivity"],
      cta: "Try it now",
      status: "REJECTED",
      revision: 1,
      claimAudit: rejectedSaasAudit,
      hasUnsupportedClaims: true,
      mediaUrl: null,
    },
    update: {
      brandProfileId: SAAS_BRAND_ID,
      authorId: creator.id,
      topic: "Productivity claim post",
      targetAudience: "Operations and product teams at growing companies",
      tone: "Bold",
      platforms: ["FACEBOOK"],
      caption: rejectedCaption,
      hashtags: ["productivity"],
      cta: "Try it now",
      status: "REJECTED",
      revision: 1,
      claimAudit: rejectedSaasAudit,
      hasUnsupportedClaims: true,
      mediaUrl: null,
    },
  });

  // Post versions v1 for every sample post (idempotent by fixed id).
  const versions: Array<{
    id: string;
    postId: string;
    caption: string;
    hashtags: string[];
    cta: string;
    claimAudit: Prisma.InputJsonValue;
  }> = [
    {
      id: "version_seed_draft_v1",
      postId: DRAFT_POST_ID,
      caption: draftCaption,
      hashtags: ["skincare", "VitaminC"],
      cta: "Shop now",
      claimAudit: ecoCleanAudit,
    },
    {
      id: "version_seed_pending_v1",
      postId: PENDING_POST_ID,
      caption: pendingCaption,
      hashtags: ["productivity", "SaaS"],
      cta: "Start your trial",
      claimAudit: saasCleanAudit,
    },
    {
      id: "version_seed_approved_v1",
      postId: APPROVED_POST_ID,
      caption: approvedCaption,
      hashtags: ["skincare", "offer"],
      cta: "Shop now",
      claimAudit: approvedEcoAudit,
    },
    {
      id: "version_seed_rejected_v1",
      postId: REJECTED_POST_ID,
      caption: rejectedCaption,
      hashtags: ["productivity"],
      cta: "Try it now",
      claimAudit: rejectedSaasAudit,
    },
  ];

  for (const version of versions) {
    await prisma.postVersion.upsert({
      where: { id: version.id },
      create: {
        id: version.id,
        postId: version.postId,
        versionNumber: 1,
        caption: version.caption,
        hashtags: version.hashtags,
        cta: version.cta,
        claimAudit: version.claimAudit,
        source: "AI_GENERATED",
        editedById: creator.id,
      },
      update: {
        postId: version.postId,
        versionNumber: 1,
        caption: version.caption,
        hashtags: version.hashtags,
        cta: version.cta,
        claimAudit: version.claimAudit,
        source: "AI_GENERATED",
        editedById: creator.id,
      },
    });
  }

  // Approval events (idempotent by fixed id).
  const approvalEvents: Array<{
    id: string;
    postId: string;
    actorId: string;
    action: Prisma.ApprovalEventCreateInput["action"];
    comment: string | null;
    postRevision: number;
  }> = [
    {
      id: "approval_seed_pending_submitted",
      postId: PENDING_POST_ID,
      actorId: creator.id,
      action: "SUBMITTED",
      comment: "Submitted for approval",
      postRevision: 1,
    },
    {
      id: "approval_seed_approved_submitted",
      postId: APPROVED_POST_ID,
      actorId: creator.id,
      action: "SUBMITTED",
      comment: "Submitted for approval",
      postRevision: 1,
    },
    {
      id: "approval_seed_approved_approved",
      postId: APPROVED_POST_ID,
      actorId: approver.id,
      action: "APPROVED",
      comment: "Approved — claims are grounded in verified facts.",
      postRevision: 1,
    },
    {
      id: "approval_seed_rejected_submitted",
      postId: REJECTED_POST_ID,
      actorId: creator.id,
      action: "SUBMITTED",
      comment: "Submitted for approval",
      postRevision: 1,
    },
    {
      id: "approval_seed_rejected_rejected",
      postId: REJECTED_POST_ID,
      actorId: approver.id,
      action: "REJECTED",
      comment: "Please remove unverified superlative claims before resubmitting.",
      postRevision: 1,
    },
  ];

  for (const event of approvalEvents) {
    await prisma.approvalEvent.upsert({
      where: { id: event.id },
      create: {
        id: event.id,
        postId: event.postId,
        actorId: event.actorId,
        action: event.action,
        comment: event.comment,
        postRevision: event.postRevision,
      },
      update: {
        postId: event.postId,
        actorId: event.actorId,
        action: event.action,
        comment: event.comment,
        postRevision: event.postRevision,
      },
    });
  }

  // Publish jobs (idempotent by fixed id + fixed idempotency keys).
  const publishedAt = new Date("2026-12-10T10:00:00.000Z");
  const scheduledFor = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);

  const publishedKey = seedIdempotencyKey(APPROVED_POST_ID, "FACEBOOK", 1, null);
  const scheduledKey = seedIdempotencyKey(
    APPROVED_POST_ID,
    "FACEBOOK",
    1,
    scheduledFor.toISOString(),
  );
  const failedKey = seedIdempotencyKey(APPROVED_POST_ID, "INSTAGRAM", 1, null);

  const publishedAttemptLogs: Prisma.InputJsonValue = [
    {
      attempt: 1,
      status: "PUBLISHED",
      externalPostId: "mock_fb_seed123",
      at: publishedAt.toISOString(),
    },
  ];

  const failedAttemptLogs: Prisma.InputJsonValue = [
    {
      attempt: 1,
      status: "FAILED",
      error: "Simulated publish failure (FAIL_ALWAYS)",
      at: "2026-12-10T09:00:00.000Z",
    },
    {
      attempt: 2,
      status: "FAILED",
      error: "Simulated publish failure (FAIL_ALWAYS)",
      at: "2026-12-10T09:01:00.000Z",
    },
    {
      attempt: 3,
      status: "FAILED",
      error: "Simulated publish failure (FAIL_ALWAYS)",
      at: "2026-12-10T09:05:00.000Z",
    },
  ];

  await prisma.publishJob.upsert({
    where: { id: PUBLISHED_JOB_ID },
    create: {
      id: PUBLISHED_JOB_ID,
      postId: APPROVED_POST_ID,
      platform: "FACEBOOK",
      postRevision: 1,
      idempotencyKey: publishedKey,
      bullmqJobId: `pub_${publishedKey}`,
      status: "PUBLISHED",
      scheduledFor: null,
      attempts: 1,
      maxAttempts: 3,
      simulateMode: "NONE",
      lastError: null,
      attemptLogs: publishedAttemptLogs,
      queuedById: approver.id,
      publishedAt,
    },
    update: {
      postId: APPROVED_POST_ID,
      platform: "FACEBOOK",
      postRevision: 1,
      idempotencyKey: publishedKey,
      bullmqJobId: `pub_${publishedKey}`,
      status: "PUBLISHED",
      scheduledFor: null,
      attempts: 1,
      maxAttempts: 3,
      simulateMode: "NONE",
      lastError: null,
      attemptLogs: publishedAttemptLogs,
      queuedById: approver.id,
      publishedAt,
    },
  });

  await prisma.publishJob.upsert({
    where: { id: SCHEDULED_JOB_ID },
    create: {
      id: SCHEDULED_JOB_ID,
      postId: APPROVED_POST_ID,
      platform: "FACEBOOK",
      postRevision: 1,
      idempotencyKey: scheduledKey,
      bullmqJobId: `pub_${scheduledKey}`,
      status: "SCHEDULED",
      scheduledFor,
      attempts: 0,
      maxAttempts: 3,
      simulateMode: "NONE",
      lastError: null,
      attemptLogs: [],
      queuedById: approver.id,
      publishedAt: null,
    },
    update: {
      postId: APPROVED_POST_ID,
      platform: "FACEBOOK",
      postRevision: 1,
      idempotencyKey: scheduledKey,
      bullmqJobId: `pub_${scheduledKey}`,
      status: "SCHEDULED",
      scheduledFor,
      attempts: 0,
      maxAttempts: 3,
      simulateMode: "NONE",
      lastError: null,
      attemptLogs: [],
      queuedById: approver.id,
      publishedAt: null,
    },
  });

  await prisma.publishJob.upsert({
    where: { id: FAILED_JOB_ID },
    create: {
      id: FAILED_JOB_ID,
      postId: APPROVED_POST_ID,
      platform: "INSTAGRAM",
      postRevision: 1,
      idempotencyKey: failedKey,
      bullmqJobId: `pub_${failedKey}`,
      status: "FAILED",
      scheduledFor: null,
      attempts: 3,
      maxAttempts: 3,
      simulateMode: "FAIL_ALWAYS",
      lastError: "Simulated publish failure (FAIL_ALWAYS)",
      attemptLogs: failedAttemptLogs,
      queuedById: approver.id,
      publishedAt: null,
    },
    update: {
      postId: APPROVED_POST_ID,
      platform: "INSTAGRAM",
      postRevision: 1,
      idempotencyKey: failedKey,
      bullmqJobId: `pub_${failedKey}`,
      status: "FAILED",
      scheduledFor: null,
      attempts: 3,
      maxAttempts: 3,
      simulateMode: "FAIL_ALWAYS",
      lastError: "Simulated publish failure (FAIL_ALWAYS)",
      attemptLogs: failedAttemptLogs,
      queuedById: approver.id,
      publishedAt: null,
    },
  });

  // Receipt for the published job (idempotent by publishJobId).
  const payloadSnapshot: Prisma.InputJsonValue = {
    postId: APPROVED_POST_ID,
    platform: "FACEBOOK",
    caption: approvedCaption,
    hashtags: ["skincare", "offer"],
    cta: "Shop now",
    mediaUrl: null,
  };

  await prisma.publishReceipt.upsert({
    where: { publishJobId: PUBLISHED_JOB_ID },
    create: {
      id: "receipt_seed_published",
      publishJobId: PUBLISHED_JOB_ID,
      postId: APPROVED_POST_ID,
      platform: "FACEBOOK",
      idempotencyKey: publishedKey,
      provider: "MOCK_META",
      externalPostId: "mock_fb_seed123",
      permalink: "https://mock.meta.local/FACEBOOK/mock_fb_seed123",
      payloadSnapshot,
      publishedAt,
    },
    update: {
      postId: APPROVED_POST_ID,
      platform: "FACEBOOK",
      idempotencyKey: publishedKey,
      provider: "MOCK_META",
      externalPostId: "mock_fb_seed123",
      permalink: "https://mock.meta.local/FACEBOOK/mock_fb_seed123",
      payloadSnapshot,
      publishedAt,
    },
  });

  console.log(
    `Seed complete: approver=${approver.email} creator=${creator.email} brands=2 posts=4 publishJobs=3`,
  );
}

main()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
