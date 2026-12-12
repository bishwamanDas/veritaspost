import { z } from "zod";
import { ChatGoogleGenerativeAI } from "@langchain/google-genai";
import { ChatOpenAI } from "@langchain/openai";
import { ChatGroq } from "@langchain/groq";
import type { BrandFactSheet, FlaggedClaim, Platform } from "@veritaspost/shared";

export interface LlmGenerateArgs {
  brandProfile: BrandFactSheet;
  topic: string;
  targetAudience?: string | null;
  tone?: string | null;
  platforms: Platform[];
  mode: "generate" | "regenerate" | "auto-fix";
  feedback?: string | null;
  flaggedClaims?: FlaggedClaim[];
  previousCaption?: string | null;
  previousHashtags?: string[];
  previousCta?: string | null;
}

export interface LlmValidateArgs {
  brandProfile: BrandFactSheet;
  caption: string;
  cta?: string | null;
  hashtags?: string[];
}

export interface LlmPort {
  generate(
    args: LlmGenerateArgs,
  ): Promise<{ caption: string; hashtags: string[]; cta: string }>;
  validateClaims(args: LlmValidateArgs): Promise<{
    summary: string;
    verifiedClaims: { claim: string; matchedFact: string }[];
    flaggedClaims: FlaggedClaim[];
  }>;
}

export class AiNotConfiguredError extends Error {
  readonly code = "AI_PROVIDER_NOT_CONFIGURED" as const;
  readonly missingVar: string;

  constructor(missingVar: string, provider?: string) {
    super(
      `AI provider${provider ? ` "${provider}"` : ""} is not configured: missing environment variable ${missingVar}`,
    );
    this.name = "AiNotConfiguredError";
    this.missingVar = missingVar;
  }
}

export type AiProviderId = "gemini" | "openai" | "groq" | "openrouter";

export interface ResolvedAIConfig {
  provider: AiProviderId;
  model: string;
  apiKey?: string;
  missingVar?: string;
}

const DEFAULT_MODELS: Record<AiProviderId, string> = {
  gemini: "gemini-3.5-flash-lite",
  openai: "gpt-4o-mini",
  groq: "llama-3.3-70b-versatile",
  openrouter: "openai/gpt-4o-mini",
};

const KEY_ENV: Record<AiProviderId, string> = {
  gemini: "GEMINI_API_KEY",
  openai: "OPENAI_API_KEY",
  groq: "GROQ_API_KEY",
  openrouter: "OPENROUTER_API_KEY",
};

/** Pure resolution (no throws) so it is unit-testable. */
export function resolveAIConfig(env: NodeJS.ProcessEnv = process.env): ResolvedAIConfig {
  const raw = (env.AI_PROVIDER || "gemini").toLowerCase();
  const provider: AiProviderId =
    raw === "openai" || raw === "groq" || raw === "openrouter" ? raw : "gemini";

  let model = DEFAULT_MODELS[provider];
  if (provider === "gemini") model = env.GEMINI_MODEL || model;
  if (provider === "openai") model = env.OPENAI_MODEL || model;
  if (provider === "groq") model = env.GROQ_MODEL || model;
  if (provider === "openrouter") model = env.OPENROUTER_MODEL || model;

  const keyVar = KEY_ENV[provider];
  const apiKey = env[keyVar] || env.GOOGLE_API_KEY || undefined;

  if (!apiKey) {
    return { provider, model, missingVar: keyVar };
  }
  if (provider === "openrouter" && !model) {
    return { provider, model, apiKey, missingVar: "OPENROUTER_MODEL" };
  }
  return { provider, model, apiKey };
}

// ---------------------------------------------------------------------------
// Structured-output schemas
// ---------------------------------------------------------------------------

const GenerateOutSchema = z.object({
  caption: z.string(),
  hashtags: z.array(z.string()),
  cta: z.string(),
});
type GenerateOut = z.infer<typeof GenerateOutSchema>;

const ClaimCheckOutSchema = z.object({
  summary: z.string(),
  verifiedClaims: z.array(
    z.object({ claim: z.string(), matchedFact: z.string() }),
  ),
  flaggedClaims: z.array(
    z.object({
      phrase: z.string(),
      reason: z.string(),
      severity: z.enum(["BLOCKING", "WARNING"]),
      suggestion: z.string(),
    }),
  ),
});
type ClaimCheckOut = z.infer<typeof ClaimCheckOutSchema>;

// ---------------------------------------------------------------------------
// Prompt builders
// ---------------------------------------------------------------------------

function brandFactsText(brand: BrandFactSheet): string {
  const lines: string[] = [
    `Brand: ${brand.name}`,
    brand.industry ? `Industry: ${brand.industry}` : "",
    brand.description ? `About: ${brand.description}` : "",
    brand.defaultTone ? `Default tone: ${brand.defaultTone}` : "",
    `Verified products: ${brand.verifiedProducts.join("; ") || "(none listed)"}`,
    `Verified offers: ${brand.verifiedOffers.join("; ") || "(none listed)"}`,
    `Verified metrics: ${brand.verifiedMetrics.join("; ") || "(none listed)"}`,
    `Verified certifications: ${brand.verifiedCertifications.join("; ") || "(none listed)"}`,
    `Prohibited phrases (never use): ${brand.prohibitedPhrases.join("; ") || "(none)"}`,
  ];
  return lines.filter(Boolean).join("\n");
}

function platformRules(platforms: Platform[]): string {
  const rules: string[] = [];
  if (platforms.includes("INSTAGRAM")) {
    rules.push(
      "Instagram: concise, visual-first caption; short paragraphs; include relevant hashtags (without # duplication issues) in the hashtags field.",
    );
  }
  if (platforms.includes("FACEBOOK")) {
    rules.push(
      "Facebook: conversational, community-friendly tone; a clear call to action (CTA) field is required; hashtags optional and minimal.",
    );
  }
  return rules.join("\n") || "No specific platform rules provided.";
}

function generatePrompt(args: LlmGenerateArgs): string {
  const parts: string[] = [
    `You are a social media copywriter for the brand below.`,
    ``,
    `=== VERIFIED BRAND FACTS (the ONLY facts you may state) ===`,
    brandFactsText(args.brandProfile),
    ``,
    `=== TASK ===`,
    `Topic: ${args.topic}`,
    args.targetAudience ? `Target audience: ${args.targetAudience}` : "",
    args.tone ? `Tone: ${args.tone}` : "",
    `Platforms: ${args.platforms.join(", ")}`,
    platformRules(args.platforms),
    ``,
    `Hard rules:`,
    `- Use ONLY the verified facts above. Never invent prices, discounts, metrics, certifications, guarantees, or product features not listed.`,
    `- Never use any prohibited phrase.`,
    `- If the topic cannot be covered with verified facts alone, write a generic, factual post tied to the verified facts instead of inventing claims.`,
  ];

  if (args.mode === "regenerate") {
    parts.push(
      ``,
      `Regenerate a fresh version.`,
      args.previousCaption ? `Previous caption: ${args.previousCaption}` : "",
      args.previousCta ? `Previous CTA: ${args.previousCta}` : "",
      args.feedback ? `User feedback to apply: ${args.feedback}` : "",
    );
  }

  if (args.mode === "auto-fix") {
    const flagged = (args.flaggedClaims ?? [])
      .map((f) => `- "${f.phrase}" (${f.severity}): ${f.reason} -> ${f.suggestion}`)
      .join("\n");
    parts.push(
      ``,
      `AUTO-FIX MODE: Rewrite ONLY the flagged phrases below using verified facts. Keep everything else about the original post as close as possible. Do not introduce new claims.`,
      `Original caption: ${args.previousCaption ?? ""}`,
      `Original CTA: ${args.previousCta ?? ""}`,
      `Original hashtags: ${(args.previousHashtags ?? []).join(" ")}`,
      `Flagged claims to fix:`,
      flagged || "(none provided)",
    );
  }

  parts.push(
    ``,
    `Return: caption (string), hashtags (array of strings, each starting with # or plain tag), cta (short call-to-action string).`,
  );
  return parts.filter((p) => p !== "").join("\n");
}

function validatePrompt(args: LlmValidateArgs): string {
  return [
    `You are a strict claim auditor. Check the draft post against ONLY the verified brand facts.`,
    ``,
    `=== VERIFIED BRAND FACTS ===`,
    brandFactsText(args.brandProfile),
    ``,
    `=== DRAFT TO AUDIT ===`,
    `Caption: ${args.caption}`,
    `CTA: ${args.cta ?? ""}`,
    `Hashtags: ${(args.hashtags ?? []).join(" ")}`,
    ``,
    `Rules:`,
    `- A claim is "verified" only if it is directly supported by a verified fact listed above. Record the exact matched fact.`,
    `- Flag every unsupported claim: invented prices/discounts/metrics/certifications/guarantees/superlatives, prohibited phrases, or facts not in the verified lists.`,
    `- severity BLOCKING for fabricated specifics (price, discount, metric, certification, guarantee); WARNING for vague exaggeration.`,
    `- suggestion must tell the author how to fix it using verified facts.`,
    `- summary: one-sentence overall verdict.`,
  ].join("\n");
}

// ---------------------------------------------------------------------------
// Factory
// ---------------------------------------------------------------------------

export function createLlmPortFromEnv(env: NodeJS.ProcessEnv = process.env): LlmPort {
  const cfg = resolveAIConfig(env);
  if (cfg.missingVar) {
    throw new AiNotConfiguredError(cfg.missingVar, cfg.provider);
  }
  if (!cfg.apiKey) {
    throw new AiNotConfiguredError(KEY_ENV[cfg.provider], cfg.provider);
  }

  let model: ChatGoogleGenerativeAI | ChatOpenAI | ChatGroq;

  switch (cfg.provider) {
    case "gemini":
      model = new ChatGoogleGenerativeAI({
        model: cfg.model,
        apiKey: cfg.apiKey,
        temperature: 0.4,
      });
      break;
    case "openai":
      model = new ChatOpenAI({ model: cfg.model, apiKey: cfg.apiKey, temperature: 0.4 });
      break;
    case "groq":
      model = new ChatGroq({ model: cfg.model, apiKey: cfg.apiKey, temperature: 0.4 });
      break;
    case "openrouter":
      model = new ChatOpenAI({
        model: cfg.model,
        apiKey: cfg.apiKey,
        temperature: 0.4,
        configuration: { baseURL: "https://openrouter.ai/api/v1" },
      });
      break;
  }

  const generateStructured = (model as any).withStructuredOutput(GenerateOutSchema);
  const claimStructured = (model as any).withStructuredOutput(ClaimCheckOutSchema);

  return {
    async generate(args: LlmGenerateArgs) {
      const out = (await generateStructured.invoke(generatePrompt(args))) as GenerateOut;
      return {
        caption: out.caption,
        hashtags: out.hashtags ?? [],
        cta: out.cta ?? "",
      };
    },
    async validateClaims(args: LlmValidateArgs) {
      const out = (await claimStructured.invoke(validatePrompt(args))) as ClaimCheckOut;
      return {
        summary: out.summary,
        verifiedClaims: out.verifiedClaims ?? [],
        flaggedClaims: (out.flaggedClaims ?? []) as FlaggedClaim[],
      };
    },
  };
}
