export interface BrandFactSheet {
  id: string;
  name: string;
  industry?: string | null;
  description?: string | null;
  targetAudience?: string | null;
  defaultTone?: string | null;
  verifiedProducts: string[];
  verifiedOffers: string[];
  verifiedMetrics: string[];
  verifiedCertifications: string[];
  prohibitedPhrases: string[];
  websiteUrl?: string | null;
}

export interface DeterministicHit {
  phrase: string;
  reason: string;
  severity: "BLOCKING" | "WARNING";
  suggestion: string;
  source: "deterministic";
}

const SUPERLATIVES = [
  "100% guaranteed",
  "risk-free",
  "clinically proven",
  "#1",
  "miracle",
  "always works",
];

function normalize(value: string): string {
  return value.toLowerCase().replace(/\s+/g, " ").trim();
}

function joined(parts: string[] | undefined): string {
  return normalize((parts ?? []).join(" "));
}

export function scanForUnsupportedClaims(
  text: string,
  brand: BrandFactSheet,
): DeterministicHit[] {
  const hits: DeterministicHit[] = [];
  const seen = new Set<string>();

  const push = (hit: DeterministicHit) => {
    const key = normalize(hit.phrase);
    if (!key || seen.has(key)) return;
    seen.add(key);
    hits.push(hit);
  };

  const lowerText = normalize(text);
  const verifiedOfferText = joined([
    ...(brand.verifiedOffers ?? []),
    ...(brand.verifiedProducts ?? []),
    ...(brand.verifiedMetrics ?? []),
  ]);
  const verifiedMoneyText = joined([
    ...(brand.verifiedOffers ?? []),
    ...(brand.verifiedProducts ?? []),
    ...(brand.verifiedMetrics ?? []),
    ...(brand.verifiedCertifications ?? []),
  ]);
  const verifiedSuperlativeText = joined([
    ...(brand.verifiedCertifications ?? []),
    ...(brand.verifiedProducts ?? []),
  ]);

  // Prohibited phrases first so they win de-duplication as BLOCKING.
  for (const prohibited of brand.prohibitedPhrases ?? []) {
    const phrase = prohibited.trim();
    if (!phrase) continue;
    if (lowerText.includes(normalize(phrase))) {
      push({
        phrase,
        reason: "Prohibited phrase for this brand",
        severity: "BLOCKING",
        suggestion: `Remove "${phrase}" and rephrase using only verified brand facts.`,
        source: "deterministic",
      });
    }
  }

  // Unverified discounts, e.g. "25% off".
  const discountPattern = /\b\d+%\s*(off|discount|save|cheaper)/gi;
  for (const match of text.matchAll(discountPattern)) {
    const phrase = match[0];
    if (verifiedOfferText.includes(normalize(phrase))) continue;
    push({
      phrase,
      reason: "Unverified discount claim",
      severity: "BLOCKING",
      suggestion:
        "Remove the discount percentage or confirm it in the brand's verified offers before publishing.",
      source: "deterministic",
    });
  }

  // Unverified money amounts.
  const moneyPattern = /\$\d+(?:,\d{3})*|₹\d+(?:,\d{3})*/g;
  for (const match of text.matchAll(moneyPattern)) {
    const phrase = match[0];
    if (verifiedMoneyText.includes(normalize(phrase))) continue;
    push({
      phrase,
      reason: "Unverified price or money claim",
      severity: "BLOCKING",
      suggestion:
        "Remove the amount or replace it with a price listed in the brand's verified products or offers.",
      source: "deterministic",
    });
  }

  // Superlatives and guarantees.
  for (const phrase of SUPERLATIVES) {
    if (!lowerText.includes(normalize(phrase))) continue;
    if (verifiedSuperlativeText.includes(normalize(phrase))) continue;
    push({
      phrase,
      reason: "Unverified superlative or guarantee claim",
      severity: "WARNING",
      suggestion:
        "Remove the superlative or guarantee, or add supporting evidence to the brand's verified certifications or products.",
      source: "deterministic",
    });
  }

  return hits;
}
