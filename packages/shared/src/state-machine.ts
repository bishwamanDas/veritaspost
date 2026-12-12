import type { PostStatus } from "./schemas";

const ALLOWED_TRANSITIONS: Record<PostStatus, PostStatus[]> = {
  DRAFT: ["PENDING_APPROVAL"],
  REJECTED: ["PENDING_APPROVAL"],
  PENDING_APPROVAL: ["APPROVED", "REJECTED", "DRAFT"],
  APPROVED: ["PENDING_APPROVAL"],
};

export function allowedPostTransition(from: PostStatus, to: PostStatus): boolean {
  return ALLOWED_TRANSITIONS[from]?.includes(to) ?? false;
}

export function canSubmitPost(status: PostStatus): boolean {
  return status === "DRAFT" || status === "REJECTED";
}

export function canApprovePost(status: PostStatus, hasUnsupported: boolean): boolean {
  return status === "PENDING_APPROVAL" && !hasUnsupported;
}

export function canRejectPost(status: PostStatus): boolean {
  return status === "PENDING_APPROVAL";
}

export type PublishGuardResult =
  | { allowed: true }
  | { allowed: false; code: "CONFLICT"; message: string };

export function evaluatePublishGuard(post: {
  status: PostStatus;
  hasUnsupportedClaims: boolean;
}): PublishGuardResult {
  if (post.status === "APPROVED" && !post.hasUnsupportedClaims) {
    return { allowed: true };
  }
  return {
    allowed: false,
    code: "CONFLICT",
    message: "Explicit approval required before publishing",
  };
}

export function nextStatusAfterManualEdit(post: {
  status: PostStatus;
  revision: number;
}): { status: PostStatus; revision: number; editedReset: boolean } {
  if (post.status === "APPROVED") {
    return {
      status: "PENDING_APPROVAL",
      revision: post.revision + 1,
      editedReset: true,
    };
  }
  return {
    status: post.status,
    revision: post.revision,
    editedReset: false,
  };
}
