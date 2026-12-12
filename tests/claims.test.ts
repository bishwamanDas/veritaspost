import { describe, expect, it } from "vitest";
import { scanForUnsupportedClaims } from "@veritaspost/shared";
import type { BrandFactSheet } from "@veritaspost/shared";

const brand: BrandFactSheet = {
  id: "brand-lumiere",
  name: "Lumière Skin",
  description: "Gentle skincare for busy mornings.",
  verifiedProducts: ["Vitamin C Serum 30ml - $49"],
  verifiedOffers: ["Launch offer: $49 (was $65)", "Free shipping over $35"],
  verifiedMetrics: ["12,000+ happy customers"],
  verifiedCertifications: ["Cruelty-free certified", "Dermatologist tested"],
  prohibitedPhrases: ["miracle", "100% guaranteed"],
} as BrandFactSheet;

function expectHitShape(hit: { phrase: string; reason: string; severity: string; suggestion: string; source: string }) {
  expect(typeof hit.phrase).toBe("string");
  expect(hit.phrase.length).toBeGreaterThan(0);
  expect(typeof hit.reason).toBe("string");
  expect(hit.reason.length).toBeGreaterThan(0);
  expect(typeof hit.severity).toBe("string");
  expect(hit.severity.length).toBeGreaterThan(0);
  expect(typeof hit.suggestion).toBe("string");
  expect(hit.suggestion.length).toBeGreaterThan(0);
  expect(typeof hit.source).toBe("string");
  expect(hit.source.length).toBeGreaterThan(0);
}

describe("scanForUnsupportedClaims", () => {
  it("flags an unverified percentage discount as BLOCKING", () => {
    const hits = scanForUnsupportedClaims("Get 50% off today!", brand);
    const hit = hits.find((h) => h.phrase.toLowerCase().includes("50% off"));
    expect(hit).toBeDefined();
    expectHitShape(hit!);
    expect(hit!.severity).toBe("BLOCKING");
    expect(hit!.source).toBe("deterministic");
  });

  it("does not flag money that matches a verified product or offer", () => {
    const hits = scanForUnsupportedClaims("Vitamin C Serum 30ml - $49, launch offer $49", brand);
    const moneyOrDiscountHits = hits.filter((h) =>
      /money|discount|price|offer|percent/i.test(`${h.reason} ${h.phrase}`),
    );
    expect(moneyOrDiscountHits).toEqual([]);
    expect(hits.filter((h) => h.phrase.includes("$49"))).toEqual([]);
  });

  it("flags unsupported money as BLOCKING and flags a prohibited phrase", () => {
    const hits = scanForUnsupportedClaims("$199 miracle cream", brand);

    const moneyHit = hits.find((h) => h.phrase.includes("$199"));
    expect(moneyHit).toBeDefined();
    expectHitShape(moneyHit!);
    expect(moneyHit!.severity).toBe("BLOCKING");
    expect(moneyHit!.source).toBe("deterministic");

    const prohibitedHit = hits.find((h) => h.phrase.toLowerCase().includes("miracle"));
    expect(prohibitedHit).toBeDefined();
    expectHitShape(prohibitedHit!);
  });

  it("flags a guaranteed-results claim", () => {
    const hits = scanForUnsupportedClaims("100% guaranteed results", brand);
    expect(hits.length).toBeGreaterThan(0);
    const hit = hits.find((h) => /guaranteed/i.test(h.phrase));
    expect(hit).toBeDefined();
    expectHitShape(hit!);
  });

  it("flags an unverified clinically proven claim", () => {
    const hits = scanForUnsupportedClaims("clinically proven to transform your skin overnight", brand);
    const hit = hits.find((h) => h.phrase.toLowerCase().includes("clinically proven"));
    expect(hit).toBeDefined();
    expectHitShape(hit!);
  });

  it("returns no hits for clean copy grounded in verified offers", () => {
    const hits = scanForUnsupportedClaims(
      "Gentle Vitamin C serum for busy mornings. Free shipping over $35.",
      brand,
    );
    expect(hits).toEqual([]);
  });
});
