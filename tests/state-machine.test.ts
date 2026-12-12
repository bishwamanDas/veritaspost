import { describe, expect, it } from "vitest";
import {
  allowedPostTransition,
  canApprovePost,
  canRejectPost,
  canSubmitPost,
  evaluatePublishGuard,
  nextStatusAfterManualEdit,
} from "@veritaspost/shared";

describe("evaluatePublishGuard", () => {
  it("allows publishing an approved post with clean claims", () => {
    const result = evaluatePublishGuard({ status: "APPROVED", hasUnsupportedClaims: false });
    expect(result).toEqual(expect.objectContaining({ allowed: true }));
  });

  it.each(["DRAFT", "PENDING_APPROVAL", "REJECTED"] as const)(
    "denies publishing a post in %s",
    (status) => {
      const result = evaluatePublishGuard({ status, hasUnsupportedClaims: false });
      expect(result.allowed).toBe(false);
      if (!result.allowed) {
        expect(typeof result.code).toBe("string");
        expect(result.code.length).toBeGreaterThan(0);
        expect(typeof result.message).toBe("string");
        expect(result.message.length).toBeGreaterThan(0);
      }
    },
  );

  it("denies publishing an approved post that has unsupported claims", () => {
    const result = evaluatePublishGuard({ status: "APPROVED", hasUnsupportedClaims: true });
    expect(result.allowed).toBe(false);
    if (!result.allowed) {
      expect(result.message.toLowerCase()).toContain("approval");
    }
  });
});

describe("canSubmitPost", () => {
  it("allows submission from DRAFT and REJECTED only", () => {
    expect(canSubmitPost("DRAFT")).toBe(true);
    expect(canSubmitPost("REJECTED")).toBe(true);
    expect(canSubmitPost("APPROVED")).toBe(false);
    expect(canSubmitPost("PENDING_APPROVAL")).toBe(false);
  });
});

describe("canApprovePost", () => {
  it("allows approval only for a clean post pending approval", () => {
    expect(canApprovePost("PENDING_APPROVAL", false)).toBe(true);
    expect(canApprovePost("PENDING_APPROVAL", true)).toBe(false);
    expect(canApprovePost("DRAFT", false)).toBe(false);
  });
});

describe("canRejectPost", () => {
  it("allows rejection of a post pending approval", () => {
    expect(canRejectPost("PENDING_APPROVAL")).toBe(true);
    expect(canRejectPost("DRAFT")).toBe(false);
    expect(canRejectPost("APPROVED")).toBe(false);
  });
});

describe("nextStatusAfterManualEdit", () => {
  it("resets an approved post to pending approval and bumps revision", () => {
    const result = nextStatusAfterManualEdit({ status: "APPROVED", revision: 2 });
    expect(result.status).toBe("PENDING_APPROVAL");
    expect(result.revision).toBe(3);
    expect(result.editedReset).toBe(true);
  });

  it("leaves a draft unchanged on manual edit", () => {
    const result = nextStatusAfterManualEdit({ status: "DRAFT", revision: 1 });
    expect(result.status).toBe("DRAFT");
    expect(result.revision).toBe(1);
    expect(result.editedReset).toBe(false);
  });
});

describe("allowedPostTransition", () => {
  it("allows DRAFT to PENDING_APPROVAL", () => {
    expect(allowedPostTransition("DRAFT", "PENDING_APPROVAL")).toBe(true);
  });

  it("rejects DRAFT directly to APPROVED", () => {
    expect(allowedPostTransition("DRAFT", "APPROVED")).toBe(false);
  });

  it("allows APPROVED back to PENDING_APPROVAL after a manual edit", () => {
    expect(allowedPostTransition("APPROVED", "PENDING_APPROVAL")).toBe(true);
  });
});
