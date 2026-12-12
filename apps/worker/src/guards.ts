export type WorkerDecision =
  | { action: "process" }
  | { action: "skip-duplicate-receipt" }
  | { action: "fail-unrecoverable"; reason: string };

export function resolveWorkerDecision(args: {
  postStatus: string | null;
  hasUnsupportedClaims: boolean;
  receiptExists: boolean;
}): WorkerDecision {
  if (args.postStatus === null) {
    return { action: "fail-unrecoverable", reason: "Content post not found" };
  }
  if (args.postStatus !== "APPROVED") {
    return {
      action: "fail-unrecoverable",
      reason: `Post is not APPROVED (status: ${args.postStatus})`,
    };
  }
  if (args.hasUnsupportedClaims) {
    return { action: "fail-unrecoverable", reason: "Post has unsupported claims" };
  }
  if (args.receiptExists) {
    return { action: "skip-duplicate-receipt" };
  }
  return { action: "process" };
}
