import { Annotation, END, START, StateGraph } from "@langchain/langgraph";
import {
  scanForUnsupportedClaims,
  type BrandFactSheet,
  type ClaimAudit,
  type DeterministicHit,
  type FlaggedClaim,
  type Platform,
} from "@veritaspost/shared";
import type { LlmPort } from "./llm";

/** Pure merge: union of flagged claims (dedupe by lowercase phrase), LLM verified claims. */
export function mergeClaimAudit(
  llmResult: { summary: string; verifiedClaims: { claim: string; matchedFact: string }[]; flaggedClaims: FlaggedClaim[] },
  deterministicHits: DeterministicHit[],
): { audit: ClaimAudit; hasUnsupportedClaims: boolean } {
  const flaggedByPhrase = new Map<string, FlaggedClaim>();

  const add = (claim: FlaggedClaim) => {
    const key = claim.phrase.toLowerCase().trim();
    if (!key) return;
    const existing = flaggedByPhrase.get(key);
    // Keep the stronger severity when the same phrase appears twice.
    if (!existing || (existing.severity === "WARNING" && claim.severity === "BLOCKING")) {
      flaggedByPhrase.set(key, claim);
    }
  };

  for (const f of llmResult.flaggedClaims ?? []) add(f);
  for (const h of deterministicHits) {
    add({ phrase: h.phrase, reason: h.reason, severity: h.severity, suggestion: h.suggestion });
  }

  const flaggedClaims = [...flaggedByPhrase.values()];
  const hasUnsupportedClaims =
    flaggedClaims.some((f) => f.severity === "BLOCKING") || deterministicHits.length > 0;

  const summaryParts = [llmResult.summary].filter(Boolean);
  if (deterministicHits.length > 0) {
    summaryParts.push(
      `Deterministic scan flagged ${deterministicHits.length} unsupported phrase(s).`,
    );
  }
  if (hasUnsupportedClaims) {
    summaryParts.push("Post contains unsupported claims and must not be published as-is.");
  }

  return {
    audit: {
      isGrounded: flaggedClaims.length === 0,
      summary: summaryParts.join(" ") || "All claims are grounded in verified brand facts.",
      verifiedClaims: llmResult.verifiedClaims ?? [],
      flaggedClaims,
    },
    hasUnsupportedClaims,
  };
}

function brandToFactSheet(brand: BrandFactSheet): BrandFactSheet {
  return {
    id: brand.id,
    name: brand.name,
    industry: brand.industry ?? null,
    description: brand.description ?? null,
    targetAudience: brand.targetAudience ?? null,
    defaultTone: brand.defaultTone ?? null,
    verifiedProducts: brand.verifiedProducts ?? [],
    verifiedOffers: brand.verifiedOffers ?? [],
    verifiedMetrics: brand.verifiedMetrics ?? [],
    verifiedCertifications: brand.verifiedCertifications ?? [],
    prohibitedPhrases: brand.prohibitedPhrases ?? [],
    websiteUrl: brand.websiteUrl ?? null,
  };
}

const GraphState = Annotation.Root({
  brandProfile: Annotation<BrandFactSheet>,
  topic: Annotation<string>,
  targetAudience: Annotation<string | null | undefined>,
  tone: Annotation<string | null | undefined>,
  platforms: Annotation<Platform[]>,
  feedback: Annotation<string | null | undefined>,
  autoFixUnsupportedClaims: Annotation<boolean>,
  mode: Annotation<"generate" | "regenerate" | "auto-fix">,
  previousCaption: Annotation<string | null | undefined>,
  previousHashtags: Annotation<string[] | undefined>,
  previousCta: Annotation<string | null | undefined>,
  currentFlaggedClaims: Annotation<FlaggedClaim[] | undefined>,
  caption: Annotation<string>,
  hashtags: Annotation<string[]>,
  cta: Annotation<string>,
  claimAudit: Annotation<ClaimAudit | undefined>,
  hasUnsupportedClaims: Annotation<boolean>,
  revisionPass: Annotation<number>,
});

type GraphStateType = typeof GraphState.State;

export function createContentGraph(llm: LlmPort) {
  async function generateOrReviseNode(state: GraphStateType): Promise<Partial<GraphStateType>> {
    const brand = brandToFactSheet(state.brandProfile);
    const isAutoFix = state.mode === "auto-fix";
    const out = await llm.generate({
      brandProfile: brand,
      topic: state.topic,
      targetAudience: state.targetAudience ?? null,
      tone: state.tone ?? null,
      platforms: state.platforms,
      mode: state.mode,
      feedback: state.feedback ?? null,
      flaggedClaims: isAutoFix ? (state.currentFlaggedClaims ?? []) : undefined,
      previousCaption: state.mode === "regenerate" || isAutoFix ? (state.previousCaption ?? null) : null,
      previousHashtags: state.mode === "regenerate" || isAutoFix ? (state.previousHashtags ?? []) : [],
      previousCta: state.mode === "regenerate" || isAutoFix ? (state.previousCta ?? null) : null,
    });
    return { caption: out.caption, hashtags: out.hashtags, cta: out.cta };
  }

  async function claimValidatorNode(state: GraphStateType): Promise<Partial<GraphStateType>> {
    const brand = brandToFactSheet(state.brandProfile);
    const text = [state.caption ?? "", state.cta ?? "", (state.hashtags ?? []).join(" ")].join(" ");
    const deterministicHits = scanForUnsupportedClaims(text, brand);

    let llmResult: { summary: string; verifiedClaims: { claim: string; matchedFact: string }[]; flaggedClaims: FlaggedClaim[] };
    try {
      llmResult = await llm.validateClaims({
        brandProfile: brand,
        caption: state.caption ?? "",
        cta: state.cta ?? null,
        hashtags: state.hashtags ?? [],
      });
    } catch {
      // Validator failure must not lose the deterministic result.
      llmResult = { summary: "", verifiedClaims: [], flaggedClaims: [] };
    }

    const { audit, hasUnsupportedClaims } = mergeClaimAudit(llmResult, deterministicHits);
    return { claimAudit: audit, hasUnsupportedClaims };
  }

  async function autoFixNode(state: GraphStateType): Promise<Partial<GraphStateType>> {
    const brand = brandToFactSheet(state.brandProfile);
    const flagged = state.claimAudit?.flaggedClaims ?? [];
    const out = await llm.generate({
      brandProfile: brand,
      topic: state.topic,
      targetAudience: state.targetAudience ?? null,
      tone: state.tone ?? null,
      platforms: state.platforms,
      mode: "auto-fix",
      feedback: state.feedback ?? null,
      flaggedClaims: flagged,
      previousCaption: state.caption ?? null,
      previousHashtags: state.hashtags ?? [],
      previousCta: state.cta ?? null,
    });
    return {
      caption: out.caption,
      hashtags: out.hashtags,
      cta: out.cta,
      revisionPass: (state.revisionPass ?? 0) + 1,
    };
  }

  const graph = new StateGraph(GraphState)
    .addNode("generateOrReviseNode", generateOrReviseNode)
    .addNode("claimValidatorNode", claimValidatorNode)
    .addNode("autoFixNode", autoFixNode)
    .addEdge(START, "generateOrReviseNode")
    .addEdge("generateOrReviseNode", "claimValidatorNode")
    .addConditionalEdges("claimValidatorNode", (state: GraphStateType) => {
      if (state.autoFixUnsupportedClaims && state.hasUnsupportedClaims && (state.revisionPass ?? 0) < 1) {
        return "autoFixNode";
      }
      return END;
    })
    .addEdge("autoFixNode", "claimValidatorNode");

  return graph.compile();
}

export interface RunContentPipelineInput {
  brandProfile: BrandFactSheet;
  topic: string;
  targetAudience?: string | null;
  tone?: string | null;
  platforms: Platform[];
  autoFixUnsupportedClaims?: boolean;
  feedback?: string | null;
  mode?: "generate" | "regenerate" | "auto-fix";
  previousCaption?: string | null;
  previousHashtags?: string[];
  previousCta?: string | null;
  currentFlaggedClaims?: FlaggedClaim[];
}

export async function runContentPipeline(
  input: RunContentPipelineInput,
  llm: LlmPort,
): Promise<{
  caption: string;
  hashtags: string[];
  cta: string;
  claimAudit: ClaimAudit;
  hasUnsupportedClaims: boolean;
}> {
  const graph = createContentGraph(llm);
  const mode = input.mode ?? (input.previousCaption ? "regenerate" : "generate");
  const result = (await graph.invoke({
    brandProfile: input.brandProfile,
    topic: input.topic,
    targetAudience: input.targetAudience ?? null,
    tone: input.tone ?? null,
    platforms: input.platforms,
    feedback: input.feedback ?? null,
    autoFixUnsupportedClaims: input.autoFixUnsupportedClaims ?? false,
    mode,
    previousCaption: input.previousCaption ?? null,
    previousHashtags: input.previousHashtags ?? [],
    previousCta: input.previousCta ?? null,
    currentFlaggedClaims: input.currentFlaggedClaims ?? [],
    caption: "",
    hashtags: [],
    cta: "",
    claimAudit: { isGrounded: true, summary: "", verifiedClaims: [], flaggedClaims: [] },
    hasUnsupportedClaims: false,
    revisionPass: 0,
  })) as GraphStateType;

  return {
    caption: result.caption ?? "",
    hashtags: result.hashtags ?? [],
    cta: result.cta ?? "",
    claimAudit: result.claimAudit ?? {
      isGrounded: true,
      summary: "No audit produced.",
      verifiedClaims: [],
      flaggedClaims: [],
    },
    hasUnsupportedClaims: result.hasUnsupportedClaims ?? false,
  };
}
