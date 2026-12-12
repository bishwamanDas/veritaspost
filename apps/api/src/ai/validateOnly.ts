import {
  scanForUnsupportedClaims,
  type BrandFactSheet,
  type ClaimAudit,
} from "@veritaspost/shared";
import { AiNotConfiguredError, type LlmPort } from "./llm";
import { mergeClaimAudit } from "./graph";

export async function validateContent(
  brand: BrandFactSheet,
  caption: string,
  cta: string | null | undefined,
  hashtags: string[] | undefined,
  llmFactory: () => LlmPort,
): Promise<{ claimAudit: ClaimAudit; hasUnsupportedClaims: boolean }> {
  const tagList = hashtags ?? [];
  const text = [caption ?? "", cta ?? "", tagList.join(" ")].join(" ");
  const deterministicHits = scanForUnsupportedClaims(text, brand);

  try {
    const llm = llmFactory();
    const llmResult = await llm.validateClaims({
      brandProfile: brand,
      caption,
      cta: cta ?? null,
      hashtags: tagList,
    });
    const merged = mergeClaimAudit(llmResult, deterministicHits);
    return { claimAudit: merged.audit, hasUnsupportedClaims: merged.hasUnsupportedClaims };
  } catch (err) {
    if (err instanceof AiNotConfiguredError) {
      // Deterministic-only fallback: manual edits must still be auditable
      // when no AI provider is configured.
      const { audit, hasUnsupportedClaims } = mergeClaimAudit(
        { summary: "", verifiedClaims: [], flaggedClaims: [] },
        deterministicHits,
      );
      return {
        claimAudit: {
          ...audit,
          summary: `Deterministic scan only (AI provider not configured: ${err.missingVar}). ${audit.summary}`.trim(),
        },
        hasUnsupportedClaims,
      };
    }
    throw err;
  }
}
