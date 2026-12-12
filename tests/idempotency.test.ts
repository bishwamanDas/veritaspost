import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import { buildBullmqJobId, buildIdempotencyKey } from "@veritaspost/shared";
import { resolveWorkerDecision } from "../apps/worker/src/guards";
import { MockMetaPublishingProvider } from "../apps/worker/src/provider";

describe("buildIdempotencyKey", () => {
  it("is deterministic and produces a 64 character lowercase hex digest", () => {
    const first = buildIdempotencyKey("post1", "FACEBOOK", 2);
    const second = buildIdempotencyKey("post1", "FACEBOOK", 2);
    expect(first).toBe(second);
    expect(first).toMatch(/^[0-9a-f]{64}$/);
  });

  it("matches a manual sha256 of post1:FACEBOOK:rev2:immediate", () => {
    const expected = createHash("sha256").update("post1:FACEBOOK:rev2:immediate").digest("hex");
    expect(buildIdempotencyKey("post1", "FACEBOOK", 2)).toBe(expected);
  });

  it("treats a null scheduledFor the same as an omitted scheduledFor", () => {
    expect(buildIdempotencyKey("post1", "FACEBOOK", 2, null)).toBe(
      buildIdempotencyKey("post1", "FACEBOOK", 2),
    );
    expect(buildIdempotencyKey("post1", "FACEBOOK", 2, undefined)).toBe(
      buildIdempotencyKey("post1", "FACEBOOK", 2),
    );
  });

  it("differs by platform, revision, and scheduled time", () => {
    const base = buildIdempotencyKey("post1", "FACEBOOK", 2);
    expect(buildIdempotencyKey("post1", "INSTAGRAM", 2)).not.toBe(base);
    expect(buildIdempotencyKey("post1", "FACEBOOK", 3)).not.toBe(base);
    expect(buildIdempotencyKey("post1", "FACEBOOK", 2, "2026-12-25T10:00:00.000Z")).not.toBe(base);
    expect(buildIdempotencyKey("post2", "FACEBOOK", 2)).not.toBe(base);
  });
});

describe("buildBullmqJobId", () => {
  it("prefixes the key with pub_ and contains no colon", () => {
    const key = buildIdempotencyKey("post1", "FACEBOOK", 2);
    const jobId = buildBullmqJobId(key);
    expect(jobId.startsWith("pub_")).toBe(true);
    expect(jobId).not.toContain(":");
    expect(jobId).toContain(key);
  });
});

describe("resolveWorkerDecision", () => {
  it("skips an approved post that already has a receipt", () => {
    expect(
      resolveWorkerDecision({ postStatus: "APPROVED", hasUnsupportedClaims: false, receiptExists: true }),
    ).toEqual(expect.objectContaining({ action: "skip-duplicate-receipt" }));
  });

  it("processes a clean approved post with no receipt", () => {
    expect(
      resolveWorkerDecision({ postStatus: "APPROVED", hasUnsupportedClaims: false, receiptExists: false }),
    ).toEqual(expect.objectContaining({ action: "process" }));
  });

  it("fails unrecoverably for a draft post", () => {
    const decision = resolveWorkerDecision({
      postStatus: "DRAFT",
      hasUnsupportedClaims: false,
      receiptExists: false,
    });
    expect(decision.action).toBe("fail-unrecoverable");
  });

  it("fails unrecoverably for an approved post with unsupported claims", () => {
    const decision = resolveWorkerDecision({
      postStatus: "APPROVED",
      hasUnsupportedClaims: true,
      receiptExists: false,
    });
    expect(decision.action).toBe("fail-unrecoverable");
  });

  it("fails unrecoverably when the post is missing", () => {
    const decision = resolveWorkerDecision({
      postStatus: null as unknown as string,
      hasUnsupportedClaims: false,
      receiptExists: false,
    });
    expect(decision.action).toBe("fail-unrecoverable");
  });
});

async function publishWithProvider(args: Record<string, unknown>) {
  const providerObject = MockMetaPublishingProvider as unknown as {
    publish?: (input: Record<string, unknown>) => Promise<any>;
  };
  if (typeof providerObject.publish === "function") {
    return providerObject.publish(args);
  }
  const ProviderClass = MockMetaPublishingProvider as unknown as new () => {
    publish: (input: Record<string, unknown>) => Promise<any>;
  };
  return new ProviderClass().publish(args);
}

const basePublishArgs = {
  platform: "FACEBOOK",
  caption: "Gentle Vitamin C serum for busy mornings.",
  hashtags: ["#Skincare"],
  cta: "Shop now",
  postId: "post1",
} as const;

describe("MockMetaPublishingProvider", () => {
  it("rejects the first FAIL_ONCE attempt with a rate limit error and succeeds on retry", async () => {
    await expect(
      publishWithProvider({ ...basePublishArgs, simulateMode: "FAIL_ONCE", attemptsMade: 0 }),
    ).rejects.toThrow(/rate limit/i);

    const result = await publishWithProvider({
      ...basePublishArgs,
      simulateMode: "FAIL_ONCE",
      attemptsMade: 1,
    });
    expect(result.provider).toBe("MOCK_META");
    expect(result.externalPostId).toMatch(/^mock_fb_[0-9a-f]+$/);
    expect(result.permalink).toContain(result.externalPostId);
    expect(result.permalink.toLowerCase()).toContain("facebook");
  });

  it("always rejects under FAIL_ALWAYS", async () => {
    await expect(
      publishWithProvider({ ...basePublishArgs, simulateMode: "FAIL_ALWAYS", attemptsMade: 2 }),
    ).rejects.toThrow();
  });

  it("publishes to Instagram with a mock_ig_ id under NONE", async () => {
    const result = await publishWithProvider({
      ...basePublishArgs,
      platform: "INSTAGRAM",
      simulateMode: "NONE",
      attemptsMade: 0,
    });
    expect(result.provider).toBe("MOCK_META");
    expect(result.externalPostId).toMatch(/^mock_ig_[0-9a-f]+$/);
    expect(result.permalink.startsWith("https://mock.meta.local/")).toBe(true);
    expect(result.permalink).toContain(result.externalPostId);
    expect(result.permalink.toLowerCase()).toContain("instagram");
    expect(result.payloadSnapshot.provider).toBe("MOCK_META");
  });
});
