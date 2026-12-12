"use client";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { getDashboardSummary, listJobs, listPosts, retryJob, errMsg, type DashboardSummary, type PublishJob, type Post } from "@/lib/api";
import { Skeleton, EmptyState, StatusChip, PlatformChip, fmtDate } from "@/components/ui";

const TABS = ["ALL", "QUEUED", "SCHEDULED", "PROCESSING", "PUBLISHED", "FAILED"] as const;
type Tab = (typeof TABS)[number];
const ACTIVE = new Set(["QUEUED", "SCHEDULED", "PROCESSING"]);

function logText(x: unknown, i: number): string {
  if (typeof x === "string") return x;
  if (x && typeof x === "object") {
    const o = x as Record<string, unknown>;
    const at = o.at ?? o.timestamp ?? o.createdAt ?? "";
    const msg = o.message ?? o.error ?? o.status ?? o.event ?? JSON.stringify(o);
    const att = o.attempt != null ? `Attempt ${o.attempt}: ` : "";
    return `${att}${String(msg)}${at ? ` · ${fmtDate(String(at))}` : ""}`;
  }
  return `Entry ${i + 1}: ${String(x)}`;
}

export default function DashboardPage() {
  const [summary, setSummary] = useState<DashboardSummary | null>(null);
  const [jobs, setJobs] = useState<PublishJob[]>([]);
  const [posts, setPosts] = useState<Post[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [tab, setTab] = useState<Tab>("ALL");
  const [search, setSearch] = useState("");
  const [debounced, setDebounced] = useState("");
  const [selected, setSelected] = useState<PublishJob | null>(null);
  const [retryBusy, setRetryBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const jobsRef = useRef<PublishJob[]>([]);
  jobsRef.current = jobs;

  const load = useCallback(async () => {
    try {
      const [s, j, p] = await Promise.all([getDashboardSummary(), listJobs(), listPosts().catch(() => [] as Post[])]);
      setSummary(s); setJobs(j); setPosts(p); setError("");
      setSelected((cur) => (cur ? j.find((x) => x.id === cur.id) ?? cur : cur));
    } catch (e) { setError(errMsg(e)); } finally { setLoading(false); }
  }, []);

  useEffect(() => { void load(); }, [load]);
  useEffect(() => { const t = setTimeout(() => setDebounced(search.trim().toLowerCase()), 300); return () => clearTimeout(t); }, [search]);

  const hasActive = jobs.some((j) => ACTIVE.has(String(j.status ?? "")));
  useEffect(() => {
    if (!hasActive) return;
    const id = setInterval(() => { if (jobsRef.current.some((j) => ACTIVE.has(String(j.status ?? "")))) void load(); }, 2500);
    return () => clearInterval(id);
  }, [hasActive, load]);

  useEffect(() => {
    if (!selected) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") setSelected(null); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [selected]);

  const postById = useMemo(() => new Map(posts.map((p) => [p.id, p])), [posts]);
  const visible = jobs.filter((j) => {
    if (tab !== "ALL" && j.status !== tab) return false;
    if (!debounced) return true;
    const p = j.postId ? postById.get(j.postId) : undefined;
    const hay = [p?.topic ?? "", j.platform ?? "", j.postId ?? "", j.idempotencyKey ?? "", j.id].join(" ").toLowerCase();
    return hay.includes(debounced);
  });

  async function doRetry(job: PublishJob) {
    setRetryBusy(true); setNotice(""); setError("");
    try { const r = await retryJob(job.id); setSelected(r); setNotice(`Retry queued for job ${r.id}.`); await load(); }
    catch (e) { setError(errMsg(e)); } finally { setRetryBusy(false); }
  }

  const kpis = [
    { label: "Total Posts", value: summary?.totalPosts ?? 0 },
    { label: "Scheduled", value: summary?.scheduledPosts ?? 0 },
    { label: "Published", value: summary?.publishedPosts ?? 0 },
    { label: "Failed Jobs", value: summary?.failedJobs ?? 0 },
  ];

  return (
    <div>
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="eyebrow">Operations</p>
          <h1 className="text-[28px] font-extrabold tracking-tight mt-1">Dashboard</h1>
          <p className="text-sm mt-1" style={{ color: "var(--muted)" }}>Publish jobs, failures and throughput at a glance. Active jobs refresh automatically.</p>
        </div>
        <div className="flex gap-2">
          <Link href="/studio" className="btn btn-primary">New post</Link>
          <button type="button" className="btn btn-secondary" onClick={() => void load()}>Refresh</button>
        </div>
      </div>

      {error ? <div role="alert" className="banner banner-error mt-5">{error}</div> : null}
      {notice ? <div role="status" className="banner banner-ok mt-5">{notice}</div> : null}

      <section aria-label="Key metrics" className="grid grid-cols-2 lg:grid-cols-4 gap-4 mt-6">
        {loading && !summary ? Array.from({ length: 4 }).map((_, i) => <div key={i} className="card p-5"><Skeleton className="h-3 w-24" /><Skeleton className="h-8 w-16 mt-3" /></div>)
          : kpis.map((k) => (
            <div key={k.label} className="card p-5">
              <p className="label" style={{ marginBottom: 8 }}>{k.label}</p>
              <p className="kpi-num tnum">{k.value}</p>
            </div>))}
      </section>

      {summary?.postsByStatus && Object.keys(summary.postsByStatus).length ? (
        <p className="text-sm mt-4" style={{ color: "var(--muted)" }}>
          By status: {Object.entries(summary.postsByStatus).map(([k, v]) => `${k.replace(/_/g, " ").toLowerCase()} ${v}`).join(" · ")}
          {summary.queuedPosts != null ? ` · queued ${summary.queuedPosts}` : ""}{summary.processingPosts != null ? ` · processing ${summary.processingPosts}` : ""}
        </p>
      ) : null}

      <section className="card mt-6 overflow-hidden" aria-label="Publish jobs">
        <div className="flex flex-wrap items-center gap-3 p-4" style={{ borderBottom: "1px solid var(--line)" }}>
          <div className="flex gap-1.5 flex-wrap" role="tablist" aria-label="Filter by status">
            {TABS.map((t) => (
              <button key={t} type="button" role="tab" aria-selected={tab === t} onClick={() => setTab(t)}
                className="chip" style={tab === t ? { background: "var(--ink)", color: "#fff", borderColor: "var(--ink)" } : undefined}>
                {t === "ALL" ? "All" : t.charAt(0) + t.slice(1).toLowerCase()}
              </button>
            ))}
          </div>
          <label className="sr-only" htmlFor="job-search">Search jobs</label>
          <input id="job-search" className="input ml-auto" style={{ maxWidth: 320 }} value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search topic, platform, idempotency key…" />
        </div>

        {loading ? (
          <div className="p-5 flex flex-col gap-3">{[0, 1, 2].map((i) => <Skeleton key={i} className="h-12 w-full" />)}</div>
        ) : visible.length === 0 ? (
          <div className="p-5"><EmptyState title="No publish jobs match" hint="Jobs appear here after an approved post is published from Approvals." /></div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm" style={{ borderCollapse: "collapse" }}>
              <thead>
                <tr className="text-left" style={{ color: "var(--muted)", borderBottom: "1px solid var(--line)" }}>
                  {["Platform", "Post", "Status", "Scheduled", "Attempts", "Created"].map((h) => <th key={h} className="px-4 py-3 font-bold text-xs uppercase tracking-wide">{h}</th>)}
                </tr>
              </thead>
              <tbody>
                {visible.map((j) => {
                  const p = j.postId ? postById.get(j.postId) : undefined;
                  return (
                    <tr key={j.id} tabIndex={0} role="button" aria-label={`Open job details for ${j.id}`}
                      className="cursor-pointer hover:bg-[#FAFAF8]"
                      style={{ borderBottom: "1px solid var(--line)" }}
                      onClick={() => setSelected(j)}
                      onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); setSelected(j); } }}>
                      <td className="px-4 py-3.5"><PlatformChip platform={j.platform} /></td>
                      <td className="px-4 py-3.5"><span className="font-semibold">{p?.topic || j.postId || "—"}</span>{p?.caption ? <span className="block text-xs truncate max-w-[340px]" style={{ color: "var(--muted)" }}>{p.caption}</span> : null}</td>
                      <td className="px-4 py-3.5"><StatusChip status={j.status} /></td>
                      <td className="px-4 py-3.5 tnum">{fmtDate(j.scheduledFor ?? j.publishedAt)}</td>
                      <td className="px-4 py-3.5 tnum">{j.attempts ?? 0}{j.maxAttempts != null ? ` / ${j.maxAttempts}` : ""}</td>
                      <td className="px-4 py-3.5 tnum">{fmtDate(j.createdAt)}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>)}
      </section>

      {selected ? (
        <>
          <div className="backdrop" onClick={() => setSelected(null)} aria-hidden />
          <aside className="drawer p-6" role="dialog" aria-modal="true" aria-labelledby="job-title" tabIndex={-1}>
            <div className="flex items-start justify-between gap-4">
              <div>
                <p className="eyebrow">Job &amp; audit details</p>
                <h2 id="job-title" className="text-xl font-extrabold mt-1 tnum">{selected.id}</h2>
              </div>
              <button type="button" className="btn btn-ghost btn-sm" onClick={() => setSelected(null)} autoFocus>Close ✕</button>
            </div>
            <div className="flex gap-2 mt-3 flex-wrap"><StatusChip status={selected.status} /><PlatformChip platform={selected.platform} /></div>

            <dl className="mt-6 grid grid-cols-2 gap-x-4 gap-y-4 text-sm">
              <div><dt className="label">BullMQ Job ID</dt><dd className="mono break-all tnum">{String(selected.bullmqJobId ?? selected.queueJobId ?? selected.jobId ?? selected.id)}</dd></div>
              <div><dt className="label">Post</dt><dd className="mono break-all">{selected.postId ?? "—"}</dd></div>
              <div className="col-span-2">
                <dt className="label">Idempotency Key</dt>
                <dd className="flex items-center gap-2">
                  <code className="mono text-[13px] break-all flex-1" style={{ background: "#F9FAFB", border: "1px solid var(--line)", borderRadius: 8, padding: "8px 10px" }}>{selected.idempotencyKey ?? "—"}</code>
                  {selected.idempotencyKey ? <button type="button" className="btn btn-secondary btn-sm" onClick={() => void navigator.clipboard?.writeText(selected.idempotencyKey ?? "")}>Copy</button> : null}
                </dd>
              </div>
              <div><dt className="label">Status</dt><dd><StatusChip status={selected.status} /></dd></div>
              <div><dt className="label">Attempts / Max</dt><dd className="tnum font-semibold">{selected.attempts ?? 0} / {selected.maxAttempts ?? "—"}</dd></div>
              <div><dt className="label">Simulator Mode</dt><dd className="mono text-[13px]">{selected.simulateMode ?? "NONE"}</dd></div>
              <div><dt className="label">Scheduled</dt><dd className="tnum">{fmtDate(selected.scheduledFor)}</dd></div>
            </dl>

            <div className="mt-6">
              <h3 className="font-bold text-sm">Last error</h3>
              {selected.lastError || selected.error
                ? <p className="banner banner-error mt-2 text-[13px]">{String(selected.lastError ?? selected.error)}</p>
                : <p className="text-sm mt-1" style={{ color: "var(--muted)" }}>No error recorded.</p>}
            </div>

            <div className="mt-6">
              <h3 className="font-bold text-sm">Attempt log</h3>
              {Array.isArray(selected.attemptLogs) && selected.attemptLogs.length ? (
                <ol className="mt-3 flex flex-col gap-2">
                  {selected.attemptLogs.map((x, i) => (
                    <li key={i} className="flex gap-3 text-sm">
                      <span aria-hidden className="flex-none rounded-full mt-1" style={{ width: 8, height: 8, background: i === selected.attemptLogs!.length - 1 ? "var(--accent)" : "#D1D5DB" }} />
                      <span>{logText(x, i)}</span>
                    </li>))}
                </ol>
              ) : <p className="text-sm mt-1" style={{ color: "var(--muted)" }}>No attempts logged yet.</p>}
            </div>

            <div className="mt-6 card p-4" style={{ boxShadow: "none" }}>
              <h3 className="font-bold text-sm">Receipt</h3>
              {selected.receipt ? (
                <dl className="mt-3 grid grid-cols-2 gap-3 text-sm">
                  <div><dt className="label">Provider</dt><dd>{String(selected.receipt.provider ?? "—")}</dd></div>
                  <div><dt className="label">External Post ID</dt><dd className="mono break-all">{String(selected.receipt.externalPostId ?? "—")}</dd></div>
                  <div className="col-span-2"><dt className="label">Permalink</dt><dd>{selected.receipt.permalink ? <a className="font-semibold underline" style={{ color: "var(--accent)" }} href={String(selected.receipt.permalink)} target="_blank" rel="noreferrer">{String(selected.receipt.permalink)}</a> : "—"}</dd></div>
                  <div><dt className="label">Published At</dt><dd className="tnum">{fmtDate(selected.receipt.publishedAt ?? selected.publishedAt)}</dd></div>
                </dl>
              ) : <p className="text-sm mt-1" style={{ color: "var(--muted)" }}>No receipt yet. A receipt appears after the job is published.</p>}
            </div>

            <div className="mt-6 pb-4">
              {selected.status === "FAILED" ? (
                <button type="button" className="btn btn-primary w-full" disabled={retryBusy} onClick={() => void doRetry(selected)}>{retryBusy ? "Retrying…" : "Retry Job"}</button>
              ) : (
                <>
                  <button type="button" className="btn btn-secondary w-full" disabled>Retry available only for failed jobs</button>
                  <p className="hint text-center">Retry unlocks when this job ends in FAILED.</p>
                </>
              )}
            </div>
          </aside>
        </>
      ) : null}
    </div>
  );
}
