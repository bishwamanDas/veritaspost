"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import {
  listPosts, getPost, approvePost, rejectPost, publishPost, errMsg,
  type Post, type Platform, type PublishJob,
} from "@/lib/api";
import { Skeleton, EmptyState, StatusChip, SevChip, PlatformChip, fmtDate, Spinner } from "@/components/ui";

type ModalState = { post: Post } | null;

function AuditMini({ post }: { post: Post }) {
  const a = post.claimAudit;
  if (!a) return <span className="chip">No audit</span>;
  const flagged = a.flaggedClaims ?? [];
  const blocking = flagged.filter((f) => f.severity === "BLOCKING").length;
  if (a.isGrounded) return <span className="chip st-approved">Grounded</span>;
  return (
    <span className="flex gap-1.5 flex-wrap">
      <span className="chip st-rejected">{flagged.length} flagged</span>
      {blocking ? <SevChip severity="BLOCKING" /> : null}
    </span>
  );
}
function platformsOf(p: Post): Platform[] { return (p.platforms?.length ? p.platforms : ["FACEBOOK"]) as Platform[]; }

export default function ApprovalsPage() {
  const router = useRouter();
  const [pending, setPending] = useState<Post[]>([]);
  const [approved, setApproved] = useState<Post[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busyId, setBusyId] = useState("");
  const [comments, setComments] = useState<Record<string, string>>({});
  const [history, setHistory] = useState<Record<string, Post>>({});
  const [openHistory, setOpenHistory] = useState<string | null>(null);
  const [modal, setModal] = useState<ModalState>(null);

  const load = useCallback(async () => {
    try {
      const [p, a] = await Promise.all([listPosts({ status: "PENDING_APPROVAL" }), listPosts({ status: "APPROVED" })]);
      setPending(p); setApproved(a); setError("");
    } catch (e) { setError(errMsg(e)); } finally { setLoading(false); }
  }, []);
  useEffect(() => { void load(); }, [load]);

  async function act(id: string, fn: () => Promise<unknown>, ok: string, tag: string) {
    setBusyId(tag); setError(""); setNotice("");
    try { await fn(); setNotice(ok); await load(); }
    catch (e) { setError(errMsg(e)); } finally { setBusyId(""); }
  }
  async function toggleHistory(p: Post) {
    if (openHistory === p.id) { setOpenHistory(null); return; }
    setOpenHistory(p.id);
    if (!history[p.id]) {
      try { const full = await getPost(p.id); setHistory((h) => ({ ...h, [p.id]: full })); }
      catch (e) { setError(errMsg(e)); }
    }
  }

  return (
    <div>
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="eyebrow">Approvals</p>
          <h1 className="text-[28px] font-extrabold tracking-tight mt-1">Review queue</h1>
          <p className="text-sm mt-1" style={{ color: "var(--muted)" }}>Approve only grounded drafts. Flagged claims block approval until fixed in Studio.</p>
        </div>
        <button type="button" className="btn btn-secondary" onClick={() => void load()}>Refresh</button>
      </div>
      {error ? <div role="alert" className="banner banner-error mt-5">{error}</div> : null}
      {notice ? <div role="status" className="banner banner-ok mt-5">{notice}</div> : null}

      <h2 className="text-lg font-extrabold mt-8 mb-3">Pending approval <span className="tnum" style={{ color: "var(--muted)" }}>({pending.length})</span></h2>
      {loading ? <div className="flex flex-col gap-3">{[0, 1].map((i) => <Skeleton key={i} className="h-36 w-full" />)}</div>
        : !pending.length ? <EmptyState title="Queue is clear" hint="Submitted drafts will appear here for review." />
        : (
          <div className="flex flex-col gap-4">
            {pending.map((p) => (
              <article key={p.id} className="card p-5">
                <div className="flex items-start justify-between gap-3 flex-wrap">
                  <div className="min-w-0">
                    <h3 className="font-extrabold text-[16px]">{p.topic || "Untitled post"}</h3>
                    <p className="text-sm mt-0.5" style={{ color: "var(--muted)" }}>
                      {p.brandProfile?.name || p.brand?.name || "Brand"} · {fmtDate(p.createdAt)}
                    </p>
                  </div>
                  <div className="flex gap-1.5 flex-wrap items-center">
                    <StatusChip status={p.status} /><AuditMini post={p} />
                    {(p.platforms ?? []).map((pl) => <PlatformChip key={pl} platform={pl} />)}
                  </div>
                </div>
                <p className="text-sm leading-relaxed mt-3 whitespace-pre-wrap">{p.caption}</p>
                {(p.hashtags ?? []).length ? <p className="mt-2 flex gap-1.5 flex-wrap">{(p.hashtags ?? []).map((h) => <span key={h} className="chip">#{h.replace(/^#/, "")}</span>)}</p> : null}
                {p.claimAudit?.flaggedClaims?.length ? (
                  <ul className="mt-3 flex flex-col gap-1.5 text-sm">
                    {p.claimAudit.flaggedClaims.map((f, i) => (
                      <li key={i} className="flex gap-2 items-start flex-wrap"><SevChip severity={f.severity} /><span><code className="mono text-[13px] font-bold">“{f.phrase}”</code> — {f.reason}</span></li>
                    ))}
                  </ul>
                ) : null}

                <div className="flex flex-wrap items-center gap-2 mt-4">
                  <button type="button" className="btn btn-primary btn-sm" disabled={!!busyId}
                    onClick={() => void act(p.id, () => approvePost(p.id, comments[p.id]?.trim() || undefined), "Post approved — it is now ready to publish.", `approve-${p.id}`)}>
                    {busyId === `approve-${p.id}` ? "Approving…" : "Approve"}
                  </button>
                  <button type="button" className="btn btn-ghost btn-sm" disabled title="Publishing unlocks after approval">🔒 Publish</button>
                  <span className="text-xs" style={{ color: "var(--muted)" }}>Publishing unlocks after approval</span>
                  <button type="button" className="btn btn-secondary btn-sm" onClick={() => router.push(`/studio?id=${p.id}`)}>Edit</button>
                  <button type="button" className="btn btn-ghost btn-sm" aria-expanded={openHistory === p.id} onClick={() => void toggleHistory(p)}>
                    {openHistory === p.id ? "Hide history" : "View history"}
                  </button>
                </div>
                <div className="flex flex-wrap items-center gap-2 mt-3">
                  <label className="sr-only" htmlFor={`comment-${p.id}`}>Approval or rejection comment</label>
                  <input id={`comment-${p.id}`} className="input" style={{ maxWidth: 420 }} value={comments[p.id] ?? ""}
                    onChange={(e) => setComments((c) => ({ ...c, [p.id]: e.target.value }))} placeholder="Comment (optional) — used for approve or reject" />
                  <button type="button" className="btn btn-danger btn-sm" disabled={!!busyId}
                    onClick={() => void act(p.id, () => rejectPost(p.id, comments[p.id]?.trim() || undefined), "Post rejected and returned to the creator.", `reject-${p.id}`)}>
                    {busyId === `reject-${p.id}` ? "Rejecting…" : "Reject"}
                  </button>
                </div>

                {openHistory === p.id ? <HistoryPanel post={history[p.id] ?? p} /> : null}
              </article>
            ))}
          </div>
        )}

      <h2 className="text-lg font-extrabold mt-10 mb-3">Approved — ready to publish <span className="tnum" style={{ color: "var(--muted)" }}>({approved.length})</span></h2>
      {loading ? <Skeleton className="h-28 w-full" />
        : !approved.length ? <EmptyState title="Nothing approved yet" hint="Approved posts move here, ready to publish now or schedule for later." />
        : (
          <div className="grid md:grid-cols-2 gap-4">
            {approved.map((p) => (
              <article key={p.id} className="card p-5 flex flex-col">
                <div className="flex items-start justify-between gap-2">
                  <h3 className="font-extrabold">{p.topic || "Untitled post"}</h3>
                  <StatusChip status={p.status} />
                </div>
                <p className="text-sm mt-0.5" style={{ color: "var(--muted)" }}>{p.brandProfile?.name || p.brand?.name || "Brand"}</p>
                <p className="text-sm leading-relaxed mt-2 whitespace-pre-wrap flex-1">{p.caption}</p>
                <div className="flex gap-1.5 mt-3 flex-wrap">{(p.platforms ?? []).map((pl) => <PlatformChip key={pl} platform={pl} />)}<AuditMini post={p} /></div>
                <div className="flex flex-wrap gap-2 mt-4">
                  <button type="button" className="btn btn-primary btn-sm" onClick={() => setModal({ post: p })}>Publish Now / Schedule</button>
                  <button type="button" className="btn btn-secondary btn-sm" onClick={() => router.push(`/studio?id=${p.id}`)}>Edit</button>
                  <button type="button" className="btn btn-ghost btn-sm" aria-expanded={openHistory === p.id} onClick={() => void toggleHistory(p)}>{openHistory === p.id ? "Hide history" : "View history"}</button>
                </div>
                {openHistory === p.id ? <HistoryPanel post={history[p.id] ?? p} /> : null}
              </article>
            ))}
          </div>
        )}

      {modal ? <PublishModal post={modal.post} onClose={() => setModal(null)} onDone={() => { setModal(null); void load(); }} /> : null}
    </div>
  );
}

function HistoryPanel({ post }: { post: Post }) {
  const versions = post.versions ?? [];
  const events = post.approvalEvents ?? [];
  return (
    <div className="mt-4 pt-4" style={{ borderTop: "1px solid var(--line)" }}>
      <div className="grid md:grid-cols-2 gap-5">
        <div>
          <p className="label">Versions ({versions.length})</p>
          {versions.length ? (
            <ol className="flex flex-col gap-2 text-sm">
              {versions.map((v, i) => (
                <li key={v.id ?? i} className="rounded-[8px] p-3" style={{ border: "1px solid var(--line)" }}>
                  <p className="font-bold">v{v.version ?? i + 1} <span className="font-normal tnum" style={{ color: "var(--muted)" }}>{fmtDate(v.createdAt)}</span></p>
                  {v.caption ? <p className="mt-1 whitespace-pre-wrap">{v.caption}</p> : null}
                  {v.topic ? <p className="mt-1" style={{ color: "var(--muted)" }}>{v.topic}</p> : null}
                </li>))}
            </ol>
          ) : <p className="text-sm" style={{ color: "var(--muted)" }}>No versions recorded.</p>}
        </div>
        <div>
          <p className="label">Approval events ({events.length})</p>
          {events.length ? (
            <ol className="flex flex-col gap-2 text-sm">
              {events.map((e, i) => (
                <li key={e.id ?? i}>
                  <p className="font-semibold">{e.action || e.status || "Event"} <span className="font-normal tnum" style={{ color: "var(--muted)" }}>{fmtDate(e.createdAt)}</span></p>
                  {e.comment ? <p style={{ color: "var(--muted)" }}>“{e.comment}”</p> : null}
                  {e.actor && typeof e.actor === "object" ? <p style={{ color: "var(--muted)" }}>{(e.actor as { email?: string }).email ?? ""}</p> : null}
                </li>))}
            </ol>
          ) : <p className="text-sm" style={{ color: "var(--muted)" }}>No approval events yet.</p>}
        </div>
      </div>
      {(post.publishJobs ?? []).length ? (
        <p className="text-sm mt-3" style={{ color: "var(--muted)" }}>Publish jobs: {(post.publishJobs ?? []).map((j) => `${j.platform ?? ""} ${j.status ?? ""}`).join(" · ")}</p>
      ) : null}
    </div>
  );
}

function PublishModal({ post, onClose, onDone }: { post: Post; onClose: () => void; onDone: () => void }) {
  const [platforms, setPlatforms] = useState<Platform[]>(platformsOf(post));
  const [when, setWhen] = useState("");
  const [sim, setSim] = useState<"NONE" | "FAIL_ONCE" | "FAIL_ALWAYS">("NONE");
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [results, setResults] = useState<{ label: string; jobs: PublishJob[] }[]>([]);
  const closeRef = useRef<HTMLButtonElement>(null);

  useEffect(() => { closeRef.current?.focus(); }, []);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  function payload(clientRequestId?: string) {
    return {
      platforms, scheduledFor: when ? new Date(when).toISOString() : null,
      simulateMode: sim, ...(clientRequestId ? { clientRequestId } : {}),
    };
  }
  async function fire(vector: "single" | "duplicate") {
    setError(""); setBusy(vector);
    try {
      if (vector === "single") {
        const r = await publishPost(post.id, payload());
        setResults([{ label: "Publish request", jobs: r.jobs }]);
      } else {
        const id = typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID() : `dup-${Date.now()}`;
        const first = await publishPost(post.id, payload(id)).catch((e) => { throw e; });
        const second = await publishPost(post.id, payload(id));
        setResults([
          { label: "First request", jobs: first.jobs },
          { label: "Duplicate request (same clientRequestId)", jobs: second.jobs },
        ]);
      }
    } catch (e) { setError(errMsg(e)); } finally { setBusy(""); }
  }
  const toggle = (p: Platform) => setPlatforms((cur) => (cur.includes(p) ? cur.filter((x) => x !== p) : [...cur, p]));

  return (
    <>
      <div className="backdrop" onClick={onClose} aria-hidden />
      <div className="fixed inset-0 z-[70] flex items-center justify-center p-4 pointer-events-none">
        <section role="dialog" aria-modal="true" aria-labelledby="publish-title" className="card pointer-events-auto w-full max-w-[560px] p-6 max-h-[92dvh] overflow-y-auto">
          <div className="flex items-start justify-between gap-3">
            <div>
              <p className="eyebrow">Publish</p>
              <h2 id="publish-title" className="text-xl font-extrabold mt-1">{post.topic || "Publish post"}</h2>
              <p className="text-sm mt-1" style={{ color: "var(--muted)" }}>{post.brandProfile?.name || post.brand?.name || "Brand"} · <StatusChip status={post.status} /></p>
            </div>
            <button ref={closeRef} type="button" className="btn btn-ghost btn-sm" onClick={onClose}>Close ✕</button>
          </div>

          {error ? <div role="alert" className="banner banner-error mt-4">{error}</div> : null}
          {results.length ? (
            <div role="status" className="banner banner-ok mt-4">
              <p className="font-bold">Publish accepted</p>
              {results.map((r, i) => (
                <div key={i} className="mt-2 text-[13px]">
                  <p className="font-semibold">{r.label}</p>
                  {r.jobs.length ? r.jobs.map((j) => (
                    <p key={j.id} className="mono break-all tnum">{j.platform ?? ""} · {j.id} · {j.status ?? ""}{j.deduplicated ? " · deduplicated ✓" : ""}</p>
                  )) : <p>No jobs returned.</p>}
                </div>))}
              <p className="mt-3"><a className="font-bold underline" href="/dashboard">Track jobs on Dashboard →</a></p>
            </div>
          ) : null}

          <div className="grid gap-4 mt-5">
            <fieldset>
              <legend className="label">Platforms</legend>
              <div className="flex gap-5">
                {(["FACEBOOK", "INSTAGRAM"] as Platform[]).map((p) => (
                  <label key={p} className="flex items-center gap-2 text-sm font-semibold cursor-pointer">
                    <input type="checkbox" checked={platforms.includes(p)} onChange={() => toggle(p)} style={{ width: 17, height: 17, accentColor: "var(--accent)" }} />
                    {p === "FACEBOOK" ? "Facebook" : "Instagram"}
                  </label>))}
              </div>
              {!platforms.length ? <p className="hint" role="alert" style={{ color: "var(--crimson)" }}>Select at least one platform.</p> : null}
            </fieldset>
            <div>
              <label className="label" htmlFor="when">Schedule (optional)</label>
              <input id="when" type="datetime-local" className="input tnum" value={when} onChange={(e) => setWhen(e.target.value)} />
              <p className="hint">Leave empty to publish now. Job status follows the schedule.</p>
            </div>
            <div>
              <label className="label" htmlFor="sim">Evaluator Reliability Simulator</label>
              <select id="sim" className="input" value={sim} onChange={(e) => setSim(e.target.value as typeof sim)}>
                <option value="NONE">Normal Publish</option>
                <option value="FAIL_ONCE">Simulate 1st-Attempt Failure → Auto-Retry</option>
                <option value="FAIL_ALWAYS">Simulate Permanent Failure</option>
              </select>
              <p className="hint">Mock Meta Mode only — exercises queue retries and failure handling.</p>
            </div>
          </div>

          <div className="flex flex-wrap gap-2 mt-6">
            <button type="button" className="btn btn-primary" disabled={!!busy || !platforms.length} onClick={() => void fire("single")}>
              {busy === "single" ? <><Spinner /> Publishing…</> : "Publish"}
            </button>
            <button type="button" className="btn btn-secondary" disabled={!!busy || !platforms.length} onClick={() => void fire("duplicate")} title="Sends the same clientRequestId twice to prove deduplication">
              {busy === "duplicate" ? <><Spinner /> Firing twice…</> : "Fire Duplicate Publish Request"}
            </button>
            <button type="button" className="btn btn-ghost" onClick={onDone}>Done</button>
          </div>
          <p className="hint mt-3">Duplicate test reuses one clientRequestId: the second response should report deduplicated jobs and create no new work.</p>
        </section>
      </div>
    </>
  );
}
