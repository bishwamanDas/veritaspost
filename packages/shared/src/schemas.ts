import { z } from "zod";

export const PlatformSchema = z.enum(["FACEBOOK", "INSTAGRAM"]);
export type Platform = z.infer<typeof PlatformSchema>;

export const PostStatusSchema = z.enum([
  "DRAFT",
  "PENDING_APPROVAL",
  "APPROVED",
  "REJECTED",
]);
export type PostStatus = z.infer<typeof PostStatusSchema>;

export const RoleSchema = z.enum(["CREATOR", "APPROVER", "ADMIN"]);
export type Role = z.infer<typeof RoleSchema>;

export const SimulateModeSchema = z.enum(["NONE", "FAIL_ONCE", "FAIL_ALWAYS"]);
export type SimulateMode = z.infer<typeof SimulateModeSchema>;

export const PublishStatusSchema = z.enum([
  "QUEUED",
  "SCHEDULED",
  "PROCESSING",
  "PUBLISHED",
  "FAILED",
]);
export type PublishStatus = z.infer<typeof PublishStatusSchema>;

export const ClaimSeveritySchema = z.enum(["BLOCKING", "WARNING"]);
export type ClaimSeverity = z.infer<typeof ClaimSeveritySchema>;

export const VerifiedClaimSchema = z.object({
  claim: z.string(),
  matchedFact: z.string(),
});
export type VerifiedClaim = z.infer<typeof VerifiedClaimSchema>;

export const FlaggedClaimSchema = z.object({
  phrase: z.string(),
  reason: z.string(),
  severity: ClaimSeveritySchema,
  suggestion: z.string(),
});
export type FlaggedClaim = z.infer<typeof FlaggedClaimSchema>;

export const ClaimAuditSchema = z.object({
  isGrounded: z.boolean(),
  summary: z.string(),
  verifiedClaims: z.array(VerifiedClaimSchema),
  flaggedClaims: z.array(FlaggedClaimSchema),
});
export type ClaimAudit = z.infer<typeof ClaimAuditSchema>;

export const LoginSchema = z.object({
  email: z.string().email(),
  password: z.string().min(1),
});
export type LoginInput = z.infer<typeof LoginSchema>;

const stringArray = z.array(z.string());

export const BrandCreateSchema = z.object({
  name: z.string().min(1),
  industry: z.string().optional(),
  description: z.string().optional(),
  targetAudience: z.string().optional(),
  defaultTone: z.string().optional(),
  verifiedProducts: stringArray.default([]),
  verifiedOffers: stringArray.default([]),
  verifiedMetrics: stringArray.default([]),
  verifiedCertifications: stringArray.default([]),
  prohibitedPhrases: stringArray.default([]),
  websiteUrl: z.string().nullable().optional(),
});
export type BrandCreateInput = z.infer<typeof BrandCreateSchema>;

export const BrandUpdateSchema = BrandCreateSchema.partial();
export type BrandUpdateInput = z.infer<typeof BrandUpdateSchema>;

export const GeneratePostSchema = z.object({
  brandProfileId: z.string().min(1),
  topic: z.string().min(1),
  targetAudience: z.string().optional(),
  tone: z.string().optional(),
  platforms: z.array(PlatformSchema).min(1),
  mediaUrl: z.string().nullable().optional(),
});
export type GeneratePostInput = z.infer<typeof GeneratePostSchema>;

export const RegenerateSchema = z.object({
  feedback: z.string().optional(),
  tone: z.string().optional(),
  platforms: z.array(PlatformSchema).min(1).optional(),
  autoFixUnsupportedClaims: z.boolean().default(false),
});
export type RegenerateInput = z.infer<typeof RegenerateSchema>;

export const UpdatePostSchema = z.object({
  caption: z.string().optional(),
  hashtags: stringArray.optional(),
  cta: z.string().optional(),
  topic: z.string().optional(),
  targetAudience: z.string().optional(),
  tone: z.string().optional(),
  mediaUrl: z.string().nullable().optional(),
});
export type UpdatePostInput = z.infer<typeof UpdatePostSchema>;

export const PublishRequestSchema = z.object({
  platforms: z.array(PlatformSchema).min(1).optional(),
  scheduledFor: z.string().nullable().optional(),
  simulateMode: SimulateModeSchema.default("NONE"),
  clientRequestId: z.string().optional(),
});
export type PublishRequestInput = z.infer<typeof PublishRequestSchema>;

export const RejectPostSchema = z.object({
  comment: z.string().optional(),
});
export type RejectPostInput = z.infer<typeof RejectPostSchema>;

export const ApprovePostSchema = z.object({
  comment: z.string().optional(),
});
export type ApprovePostInput = z.infer<typeof ApprovePostSchema>;

export const SubmitPostSchema = z.object({});
export type SubmitPostInput = z.infer<typeof SubmitPostSchema>;
