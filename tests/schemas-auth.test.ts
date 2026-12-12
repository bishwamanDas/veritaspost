import { beforeAll, describe, expect, it } from "vitest";
import {
  BrandCreateSchema,
  GeneratePostSchema,
  LoginSchema,
  PublishRequestSchema,
  RejectPostSchema,
} from "@veritaspost/shared";
import { resolveAIConfig } from "../apps/api/src/ai/llm";

describe("LoginSchema", () => {
  it("accepts a valid email and password", () => {
    const parsed = LoginSchema.parse({
      email: "approver@veritaspost.demo",
      password: "DemoPass123!",
    });
    expect(parsed.email).toBe("approver@veritaspost.demo");
  });

  it("rejects an invalid email", () => {
    expect(LoginSchema.safeParse({ email: "not-an-email", password: "DemoPass123!" }).success).toBe(false);
  });
});

describe("PublishRequestSchema", () => {
  it("defaults simulateMode to NONE", () => {
    const parsed = PublishRequestSchema.parse({ platforms: ["FACEBOOK"] });
    expect((parsed as { simulateMode?: string }).simulateMode).toBe("NONE");
  });

  it("rejects an unsupported platform", () => {
    expect(PublishRequestSchema.safeParse({ platforms: ["TWITTER"] }).success).toBe(false);
  });

  it("rejects an unsupported simulateMode", () => {
    expect(
      PublishRequestSchema.safeParse({ platforms: ["FACEBOOK"], simulateMode: "OCCASIONALLY" }).success,
    ).toBe(false);
  });
});

describe("BrandCreateSchema", () => {
  it("defaults fact sheet arrays to empty when omitted", () => {
    const parsed = BrandCreateSchema.parse({
      name: "Lumière Skin",
      description: "Gentle skincare for busy mornings.",
    }) as Record<string, unknown>;
    expect(parsed.verifiedProducts).toEqual([]);
    expect(parsed.verifiedOffers).toEqual([]);
    expect(parsed.verifiedMetrics).toEqual([]);
    expect(parsed.verifiedCertifications).toEqual([]);
    expect(parsed.prohibitedPhrases).toEqual([]);
  });

  it("rejects a missing brand name", () => {
    expect(BrandCreateSchema.safeParse({ description: "Gentle skincare." }).success).toBe(false);
  });
});

describe("GeneratePostSchema", () => {
  it("rejects an empty platforms array", () => {
    const result = GeneratePostSchema.safeParse({
      brandProfileId: "brand-1",
      topic: "Spring launch",
      platforms: [],
    });
    expect(result.success).toBe(false);
  });
});

describe("RejectPostSchema", () => {
  it("allows an omitted comment and accepts a supplied comment", () => {
    expect(RejectPostSchema.safeParse({}).success).toBe(true);
    expect(RejectPostSchema.safeParse({ comment: "Claims need sources." }).success).toBe(true);
  });
});

describe("auth helpers", () => {
  let auth: typeof import("../apps/api/src/lib/auth");

  beforeAll(async () => {
    process.env.JWT_SECRET = "test-secret-at-least-32-chars-long-123456";
    auth = await import("../apps/api/src/lib/auth");
  });

  const approver = { id: "user-approver", email: "approver@veritaspost.demo", role: "APPROVER" };
  const creator = { id: "user-creator", email: "creator@veritaspost.demo", role: "CREATOR" };

  it("signs and verifies a token preserving role, email, and id", () => {
    const token = auth.signToken(approver);
    const decoded = auth.verifyToken(token) as Record<string, unknown>;
    expect(decoded.role).toBe("APPROVER");
    expect(decoded.email).toBe("approver@veritaspost.demo");
    expect(decoded.id ?? decoded.sub).toBe("user-approver");
  });

  it("rejects a garbage token", () => {
    expect(() => auth.verifyToken("garbage")).toThrow();
  });

  it("checks roles for creator and approver users", () => {
    expect(auth.hasRole(creator, ["APPROVER", "ADMIN"])).toBe(false);
    expect(auth.hasRole(approver, ["APPROVER", "ADMIN"])).toBe(true);
  });

  it("hashes and verifies passwords, rejecting a wrong password", async () => {
    const hash = await auth.hashPassword("DemoPass123!");
    expect(typeof hash).toBe("string");
    expect(hash).not.toBe("DemoPass123!");
    await expect(auth.verifyPassword(hash, "DemoPass123!")).resolves.toBe(true);
    await expect(auth.verifyPassword(hash, "WrongPass123!")).resolves.toBe(false);
  });
});

describe("resolveAIConfig", () => {
  it("reports the missing Gemini key when no key is supplied", () => {
    const config = resolveAIConfig({ AI_PROVIDER: "gemini" }) as Record<string, unknown>;
    expect(config.missingVar).toBe("GEMINI_API_KEY");
  });

  it("uses the default Gemini model when a key is supplied", () => {
    const config = resolveAIConfig({
      AI_PROVIDER: "gemini",
      GEMINI_API_KEY: "test-gemini-key",
    }) as Record<string, unknown>;
    expect(config.model).toBe("gemini-3.5-flash-lite");
    expect(config.missingVar ?? null).toBeNull();
  });

  it("reports missing keys for OpenAI and Groq providers", () => {
    expect((resolveAIConfig({ AI_PROVIDER: "openai" }) as Record<string, unknown>).missingVar).toBe(
      "OPENAI_API_KEY",
    );
    expect((resolveAIConfig({ AI_PROVIDER: "groq" }) as Record<string, unknown>).missingVar).toBe(
      "GROQ_API_KEY",
    );
  });

  it("picks a custom OpenRouter model when supplied", () => {
    const config = resolveAIConfig({
      AI_PROVIDER: "openrouter",
      OPENROUTER_API_KEY: "test-openrouter-key",
      OPENROUTER_MODEL: "custom/model-1",
    }) as Record<string, unknown>;
    expect(config.model).toBe("custom/model-1");
  });

  it("falls back to a default OpenRouter model when none is supplied", () => {
    const config = resolveAIConfig({
      AI_PROVIDER: "openrouter",
      OPENROUTER_API_KEY: "test-openrouter-key",
    }) as Record<string, unknown>;
    expect(typeof config.model).toBe("string");
    expect((config.model as string).length).toBeGreaterThan(0);
    expect(config.missingVar ?? null).toBeNull();
  });

  it("reports the missing OpenRouter key", () => {
    const config = resolveAIConfig({ AI_PROVIDER: "openrouter" }) as Record<string, unknown>;
    expect(config.missingVar).toBe("OPENROUTER_API_KEY");
  });
});
