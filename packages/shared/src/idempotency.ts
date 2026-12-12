import { createHash } from "crypto";

export function buildIdempotencyKey(
  postId: string,
  platform: string,
  revision: number,
  scheduledFor?: string | null,
): string {
  return createHash("sha256")
    .update(`${postId}:${platform}:rev${revision}:${scheduledFor || "immediate"}`)
    .digest("hex");
}

export function buildBullmqJobId(idempotencyKey: string): string {
  return `pub_${idempotencyKey}`;
}
