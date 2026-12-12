import { describe, expect, it } from "vitest";
import { runContentPipeline } from "../apps/api/src/ai/graph";
import type { LlmPort } from "../apps/api/src/ai/graph";

const brandProfile = {
  id: "brand-lumiere",
  name: "Lumière Skin",
  description: "Gentle skincare for busy mornings.",
  verifiedProducts: ["Vitamin C Serum 30ml - $49"],
  verifiedOffers: ["Launch offer: $49 (was $65)", "Free shipping over $35"],
  verifiedMetrics: ["12,000+ happy customers"],
  verifiedCertifications: ["Cruelty-free certified", "Dermatologist tested"],
  prohibitedPhrases: ["miracle", "100% guaranteed"],
};

type GenerateResult = { caption: string; hashtags: string[]; cta: string };

function findCaption(value: unknown): string {
  if (typeof value === "string") {
    return value;
  }
  if (value && typeof value === "object") {
    const record = value as Record<string, unknown>;
    if (typeof record.caption === "string") {
      return record.caption;
    }
    for (const nested of Object.values(record)) {
      const found = findCaption(nested);
      if (found) {
        return found;
      }
    }
  }
  return "";
}

class FakeLlm implements LlmPort {
  generateCalls = 0;
  validateCalls = 0;
  private readonly generateQueue: GenerateResult[];

  constructor(generateQueue: GenerateResult[]) {
    this.generateQueue = [...generateQueue];
  }

  async generate(_args: unknown): Promise<GenerateResult> {
    this.generateCalls += 1;
    const next = this.generateQueue.shift();
    if (!next) {
      throw new Error("FakeLlm generate queue exhausted");
    }
    return next;
  }

  async validateClaims(args: unknown) {
    this.validateCalls += 1;
    const caption = findCaption(args);
    if (/% off|guaranteed/i.test(caption)) {
      return {
        summary: "Unsupported discount and guarantee claims were found.",
        verifiedClaims: [] as { claim: string; matchedFact: string }[],
        flaggedClaims: [
          {
            phrase: "50% off",
            claim: "50% off",
            reason: "Discount is not present in the verified offers.",
            severity: "BLOCKING",
            suggestion: "Use only verified offer wording.",
            source: "llm",
          },
          {
            phrase: "100% guaranteed",
            claim: "100% guaranteed",
            reason: "Guaranteed results are a prohibited phrase for this brand.",
            severity: "BLOCKING",
            suggestion: "Remove guarantee language.",
            source: "llm",
          },
        ],
      };
    }
    return {
      summary: "All claims are grounded in the brand fact sheet.",
      verifiedClaims: [{ claim: "Vitamin C Serum", matchedFact: "verifiedProducts" }],
      flaggedClaims: [] as { phrase: string; severity: string }[],
    };
  }
}

const flaggedCaption = "50% off, 100% guaranteed!";
const cleanCaption = "Gentle Vitamin C serum for busy mornings.";

describe("runContentPipeline", () => {
  it("passes through a clean generated caption with a grounded audit", async () => {
    const llm = new FakeLlm([{ caption: cleanCaption, hashtags: ["#Skincare"], cta: "Shop now" }]);

    const result = await runContentPipeline(
      {
        brandProfile,
        topic: "Morning skincare routine",
        platforms: ["FACEBOOK"],
        autoFixUnsupportedClaims: false,
      },
      llm,
    );

    expect(result.caption).toBe(cleanCaption);
    expect(result.hasUnsupportedClaims).toBe(false);
    expect(result.claimAudit.isGrounded).toBe(true);
    expect(result.claimAudit.flaggedClaims ?? []).toEqual([]);
    expect(llm.generateCalls).toBe(1);
    expect(llm.validateCalls).toBe(1);
  });

  it("keeps unsupported claims flagged when auto-fix is disabled", async () => {
    const llm = new FakeLlm([{ caption: flaggedCaption, hashtags: ["#Sale"], cta: "Shop now" }]);

    const result = await runContentPipeline(
      {
        brandProfile,
        topic: "Spring sale",
        platforms: ["FACEBOOK"],
        autoFixUnsupportedClaims: false,
      },
      llm,
    );

    expect(result.caption).toBe(flaggedCaption);
    expect(result.hasUnsupportedClaims).toBe(true);
    expect(result.claimAudit.flaggedClaims?.length ?? 0).toBeGreaterThan(0);
    expect(result.claimAudit.flaggedClaims?.some((claim) => claim.severity === "BLOCKING")).toBe(true);
    expect(llm.generateCalls).toBe(1);
  });

  it("regenerates a clean caption when auto-fix repairs unsupported claims", async () => {
    const llm = new FakeLlm([
      { caption: flaggedCaption, hashtags: ["#Sale"], cta: "Shop now" },
      { caption: "Gentle serum for busy mornings.", hashtags: ["#GentleSkincare"], cta: "Shop now" },
    ]);

    const result = await runContentPipeline(
      {
        brandProfile,
        topic: "Spring sale",
        platforms: ["FACEBOOK"],
        autoFixUnsupportedClaims: true,
      },
      llm,
    );

    expect(result.caption).toBe("Gentle serum for busy mornings.");
    expect(result.hashtags).toEqual(["#GentleSkincare"]);
    expect(result.hasUnsupportedClaims).toBe(false);
    expect(llm.generateCalls).toBe(2);
    expect(llm.validateCalls).toBe(2);
  });
});
