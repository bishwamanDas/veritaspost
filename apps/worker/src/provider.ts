import { randomBytes } from "node:crypto";

export interface MockPublishArgs {
  platform: "FACEBOOK" | "INSTAGRAM";
  caption: string;
  hashtags: string[];
  cta: string;
  simulateMode: "NONE" | "FAIL_ONCE" | "FAIL_ALWAYS";
  attemptsMade: number;
  postId: string;
  topic?: string;
}

export interface MockPublishResult {
  provider: "MOCK_META";
  externalPostId: string;
  permalink: string;
  payloadSnapshot: Record<string, unknown>;
}

const SIMULATED_FAILURE_MESSAGE =
  "Simulated Meta Graph API 503 rate limit — automatic retry scheduled";

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function simulatedFailure(): Error {
  const err = new Error(SIMULATED_FAILURE_MESSAGE) as Error & { transient: boolean };
  err.transient = true;
  return err;
}

export class MockMetaPublishingProvider {
  readonly providerName = "MOCK_META" as const;

  async publish(args: MockPublishArgs): Promise<MockPublishResult> {
    await sleep(500 + Math.floor(Math.random() * 400));

    if (args.simulateMode === "FAIL_ALWAYS") {
      throw simulatedFailure();
    }
    if (args.simulateMode === "FAIL_ONCE" && args.attemptsMade === 0) {
      throw simulatedFailure();
    }

    const prefix = args.platform === "FACEBOOK" ? "mock_fb_" : "mock_ig_";
    const externalPostId = `${prefix}${randomBytes(5).toString("hex")}`;
    const permalink = `https://mock.meta.local/${args.platform.toLowerCase()}/${externalPostId}`;

    return {
      provider: "MOCK_META",
      externalPostId,
      permalink,
      payloadSnapshot: {
        provider: "MOCK_META",
        platform: args.platform,
        caption: args.caption,
        hashtags: args.hashtags,
        cta: args.cta,
        postId: args.postId,
        publishedVia: "mock",
      },
    };
  }
}
