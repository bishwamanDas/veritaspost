export type Role = "CREATOR" | "APPROVER" | "ADMIN";
export type PostStatus = "DRAFT" | "PENDING_APPROVAL" | "APPROVED" | "REJECTED";
export type Platform = "FACEBOOK" | "INSTAGRAM";
export type PublishStatus = "QUEUED" | "SCHEDULED" | "PROCESSING" | "PUBLISHED" | "FAILED";
export type Severity = "BLOCKING" | "WARNING";

export interface User { id: string; email: string; name: string; role: Role }
export interface Brand {
  id: string; name: string; industry?: string; description?: string;
  targetAudience?: string; defaultTone?: string; websiteUrl?: string;
  verifiedProducts?: string[]; verifiedOffers?: string[]; verifiedMetrics?: string[];
  verifiedCertifications?: string[]; prohibitedPhrases?: string[];
  [k: string]: unknown;
}
export interface ClaimAudit {
  isGrounded: boolean; summary?: string;
  verifiedClaims?: { claim: string; matchedFact: string }[];
  flaggedClaims?: { phrase: string; reason: string; severity: Severity; suggestion?: string }[];
  [k: string]: unknown;
}
export interface PostVersion {
  id?: string; version?: number; caption?: string; hashtags?: string[]; cta?: string;
  topic?: string; createdAt?: string; claimAudit?: ClaimAudit; [k: string]: unknown;
}
export interface ApprovalEvent {
  id?: string; action?: string; status?: string; comment?: string; actorId?: string;
  actor?: User | string; createdAt?: string; [k: string]: unknown;
}
export interface PublishReceipt {
  provider?: string; externalPostId?: string; permalink?: string; publishedAt?: string; [k: string]: unknown;
}
export interface PublishJob {
  id: string; postId?: string; platform?: Platform | string; status?: PublishStatus | string;
  scheduledFor?: string | null; publishedAt?: string | null; attempts?: number; maxAttempts?: number;
  idempotencyKey?: string; clientRequestId?: string; simulateMode?: string;
  lastError?: string | null; error?: string | null;
  attemptLogs?: unknown[]; receipt?: PublishReceipt | null;
  bullmqJobId?: string; queueJobId?: string; jobId?: string;
  deduplicated?: boolean; createdAt?: string; updatedAt?: string; [k: string]: unknown;
}
export interface Post {
  id: string; brandProfileId?: string; brandId?: string; topic?: string; caption?: string;
  hashtags?: string[]; cta?: string; platforms?: Platform[]; mediaUrl?: string | null;
  status?: PostStatus | string; tone?: string; targetAudience?: string;
  claimAudit?: ClaimAudit | null; versions?: PostVersion[]; approvalEvents?: ApprovalEvent[];
  publishJobs?: PublishJob[]; brandProfile?: Brand; brand?: Brand; author?: User;
  createdAt?: string; updatedAt?: string; [k: string]: unknown;
}
export interface DashboardSummary {
  totalPosts: number; scheduledPosts: number; publishedPosts: number; failedJobs: number;
  queuedPosts?: number; processingPosts?: number;
  postsByStatus?: Record<string, number>; recentJobs?: PublishJob[]; [k: string]: unknown;
}

export class ApiError extends Error {
  status: number; code: string; details?: unknown;
  constructor(status: number, code: string, message: string, details?: unknown) {
    super(message); this.status = status; this.code = code; this.details = details;
  }
}

export function unwrapList<T>(data: unknown, ...keys: string[]): T[] {
  if (Array.isArray(data)) return data as T[];
  if (data && typeof data === "object") {
    const o = data as Record<string, unknown>;
    for (const k of keys) if (Array.isArray(o[k])) return o[k] as T[];
    if (Array.isArray(o.data)) return o.data as T[];
    if (Array.isArray(o.items)) return o.items as T[];
  }
  return [];
}
function unwrapOne<T>(data: unknown, key: string): T {
  if (data && typeof data === "object" && !Array.isArray(data)) {
    const o = data as Record<string, unknown>;
    if (o[key] && typeof o[key] === "object") return o[key] as T;
  }
  return data as T;
}

export async function apiFetch<T>(path: string, init: RequestInit = {}): Promise<T> {
  const headers: Record<string, string> = { ...(init.headers as Record<string, string> | undefined) };
  const hasBody = init.body != null;
  if (hasBody && !Object.keys(headers).some((h) => h.toLowerCase() === "content-type") && !(init.body instanceof FormData)) {
    headers["Content-Type"] = "application/json";
  }
  const res = await fetch(`/api/v1${path}`, { credentials: "include", ...init, headers });
  const text = await res.text();
  let data: unknown = null;
  if (text) { try { data = JSON.parse(text); } catch { data = text; } }
  if (!res.ok) {
    const err = (data as { error?: { code?: string; message?: string; details?: unknown } } | null)?.error;
    throw new ApiError(res.status, err?.code ?? `HTTP_${res.status}`, err?.message ?? (typeof data === "string" ? data : res.statusText), err?.details);
  }
  return data as T;
}
const post = (path: string, body?: unknown) => apiFetch<unknown>(path, { method: "POST", body: body === undefined ? undefined : JSON.stringify(body) });
const put = (path: string, body: unknown) => apiFetch<unknown>(path, { method: "PUT", body: JSON.stringify(body) });

export async function getMe(): Promise<User> { return unwrapOne<User>(await apiFetch("/auth/me"), "user"); }
export async function login(email: string, password: string): Promise<User> {
  return unwrapOne<User>(await post("/auth/login", { email, password }), "user");
}
export async function logout(): Promise<void> { try { await post("/auth/logout", {}); } catch { /* cookie cleared server-side best effort */ } }

export async function listBrands(): Promise<Brand[]> { return unwrapList<Brand>(await apiFetch("/brands"), "brands", "data"); }
export async function saveBrand(input: Partial<Brand>): Promise<Brand> {
  return unwrapOne<Brand>(input.id ? await put(`/brands/${input.id}`, input) : await post("/brands", input), "brand");
}

export async function listPosts(params: { status?: string; platform?: string; search?: string } = {}): Promise<Post[]> {
  const q = new URLSearchParams();
  if (params.status) q.set("status", params.status);
  if (params.platform) q.set("platform", params.platform);
  if (params.search) q.set("search", params.search);
  const qs = q.toString();
  return unwrapList<Post>(await apiFetch(`/posts${qs ? `?${qs}` : ""}`), "posts", "data");
}
export async function getPost(id: string): Promise<Post> { return unwrapOne<Post>(await apiFetch(`/posts/${id}`), "post"); }
export async function generatePost(input: {
  brandProfileId: string; topic: string; targetAudience?: string; tone?: string; platforms: Platform[]; mediaUrl?: string;
}): Promise<Post> { return unwrapOne<Post>(await post("/posts/generate", input), "post"); }
export async function regeneratePost(id: string, input: { feedback?: string; tone?: string; platforms?: Platform[]; autoFixUnsupportedClaims?: boolean }): Promise<Post> {
  return unwrapOne<Post>(await post(`/posts/${id}/regenerate`, input), "post");
}
export async function autoFixPost(id: string): Promise<Post> { return unwrapOne<Post>(await post(`/posts/${id}/auto-fix`, {}), "post"); }
export async function updatePost(id: string, input: Partial<Post>): Promise<Post> { return unwrapOne<Post>(await put(`/posts/${id}`, input), "post"); }
export async function submitPost(id: string): Promise<Post> { return unwrapOne<Post>(await post(`/posts/${id}/submit`, {}), "post"); }
export async function approvePost(id: string, comment?: string): Promise<Post> { return unwrapOne<Post>(await post(`/posts/${id}/approve`, { comment }), "post"); }
export async function rejectPost(id: string, comment?: string): Promise<Post> { return unwrapOne<Post>(await post(`/posts/${id}/reject`, { comment }), "post"); }
export async function publishPost(id: string, input: { platforms?: Platform[]; scheduledFor?: string | null; simulateMode?: string; clientRequestId?: string } = {}): Promise<{ jobs: PublishJob[] }> {
  const data = await post(`/posts/${id}/publish`, input) as Record<string, unknown>;
  return { jobs: unwrapList<PublishJob>(data, "jobs", "data") };
}
export async function listJobs(): Promise<PublishJob[]> { return unwrapList<PublishJob>(await apiFetch("/jobs"), "jobs", "data"); }
export async function getJob(id: string): Promise<PublishJob> { return unwrapOne<PublishJob>(await apiFetch(`/jobs/${id}`), "job"); }
export async function retryJob(id: string): Promise<PublishJob> { return unwrapOne<PublishJob>(await post(`/jobs/${id}/retry`, {}), "job"); }
export async function getDashboardSummary(): Promise<DashboardSummary> {
  return unwrapOne<DashboardSummary>(await apiFetch("/dashboard/summary"), "summary");
}
export function errMsg(e: unknown): string { return e instanceof ApiError ? `${e.message}${e.code && e.code.startsWith("HTTP_") ? "" : ""}` : e instanceof Error ? e.message : "Something went wrong."; }
