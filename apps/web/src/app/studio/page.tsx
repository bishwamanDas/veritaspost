"use client";
import { Suspense, useCallback, useEffect, useMemo, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import {
  listBrands, getPost, generatePost, regeneratePost, autoFixPost, updatePost, submitPost, errMsg,
  type Brand, type Platform, type Post, type ClaimAudit,
} from "@/lib/api";
import { Skeleton, EmptyState, StatusChip, SevChip, Spinner } from "@/components/ui";

const TONES = ["Friendly", "Professional", "Playful", "Urgent"];
const PLATFORMS: { value: Platform; label: string }[] = [
  { value: "FACEBOOK", label: "Facebook" },
  { value: "INSTAGRAM", label: "Instagram" },
];

function parseHashtags(text: string): string[] {
  return text.split(/[\s,]+/).map((s) => s.trim().replace(/^#/, "")).filter(Boolean);
}
function applyPost(p: Post, set: (fn: (s: StudioState) => StudioState) => void) {
  set((s) => ({
    ...s, postId: p.id, status: String(p.status ?? s.status),
    brandProfileId: p.brandProfileId ?? p.brandId ?? s.brandProfileId,
    topic: p.topic ?? s.topic, caption: p.caption ?? "", hashtagsText: (p.hashtags ?? []).join(" "),
    cta: p.cta ?? "", mediaUrl: p.mediaUrl ?? "", platforms: (p.platforms?.length ? p.platforms : s.platforms) as Platform[],
    tone: p.tone ?? s.tone, targetAudience: p.targetAudience ?? s.targetAudience, claimAudit: p.claimAudit ?? null,
  }));
}
type StudioState = {
  postId: string; status: string; brandProfileId: string; topic: string; caption: string;
  hashtagsText: string; cta: string; mediaUrl: string; platforms: Platform[]; tone: string;
  targetAudience: string; claimAudit: ClaimAudit | null;
};
const INIT: StudioState = {
  postId: "", status: "", brandProfileId: "", topic: "", caption: "", hashtagsText: "", cta: "",
  mediaUrl: "", platforms: ["FACEBOOK"], tone: "Friendly", targetAudience: "", claimAudit: null,
};

function Preview({ platform, brand, caption, hashtags, cta, mediaUrl }: {
  platform: Platform; brand?: Brand; caption: string; hashtags: string[]; cta: string; mediaUrl: string;
}) {
  const ig = platform === "INSTAGRAM";
  const name = brand?.name || "Your brand";
  return (
    <article className="card overflow-hidden" aria-label={`${platform} preview`}>
      <div className="flex items-center gap-3 px-4 py-3" style={{ borderBottom: "1px solid var(--line)" }}>
        <span aria-hidden className="flex items-center justify-center rounded-full text-white font-extrabold flex-none"
          style={{ width: 36, height: 36, background: ig ? "#C13584" : "#1877F2" }}>{name.charAt(0).toUpperCase()}</span>
        <div className="min-w-0">
          <p className="font-bold text-sm truncate">{name}</p>
          <p className="text-xs" style={{ color: "var(--muted)" }}>{ig ? "Instagram" : "Facebook"} · Mock Meta Mode</p>
        </div>
        <span className={`chip ml-auto ${ig ? "chip-ig" : "chip-fb"}`}>{ig ? "IG" : "FB"}</span>
      </div>
      {mediaUrl ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={mediaUrl} alt="" className="w-full object-cover" style={{ aspectRatio: ig ? "4 / 3" : "16 / 9", background: "#F3F4F6" }} onError={(e) => { (e.target as HTMLImageElement).style.display = "none"; }} />
      ) : (
        <div className="flex items-center justify-center text-xs font-bold" style={{ aspectRatio: ig ? "4 / 3" : "16 / 9", background: "#F3F4F6", color: "var(--muted)" }}>No media — add a media URL to preview</div>
      )}
      <div className="px-4 py-3.5">
        <p className="text-sm whitespace-pre-wrap leading-relaxed">{caption || <span style={{ color: "var(--muted)" }}>Your caption will appear here as you write or generate.</span>}</p>
        {hashtags.length ? <p className="mt-3 flex flex-wrap gap-1.5">{hashtags.map((h) => <span key={h} className="chip">#{h.replace(/^#/, "")}</span>)}</p> : null}
        {cta ? <p className="mt-3.5"><span className="btn btn-sm pointer-events-none" style={{ background: ig ? "#C13584" : "#1877F2", color: "#fff", borderColor: "transparent" }}>{cta}</span></p> : null}
      </div>
    </article>
  );
}

function AuditPanel({ audit, onAutoFix, busy, canFix }: { audit: ClaimAudit | null; onAutoFix: () => void; busy: boolean; canFix: boolean }) {
  if (!audit) {
    return (
      <section className="card p-5" aria-label="Claim audit">
        <p className="eyebrow">Claim audit</p>
        <p className="text-sm mt-2" style={{ color: "var(--muted)" }}>No audit yet. Generate or regenerate a post to audit every claim against the brand fact sheet.</p>
      </section>
    );
  }
  const flagged = audit.flaggedClaims ?? [];
  const verified = audit.verifiedClaims ?? [];
  return (
    <section className="card p-5" aria-label="Claim audit results">
      <div className="flex items-start justify-between gap-3 flex-wrap">
        <div>
          <p className="eyebrow">Claim audit</p>
          <h3 className="font-extrabold mt-1">{audit.isGrounded ? "Grounded in verified facts" : "Unsupported claims found"}</h3>
        </div>
        <span className={`chip ${audit.isGrounded ? "st-approved" : "st-rejected"}`}>{audit.isGrounded ? "Grounded" : `${flagged.length} flagged`}</span>
      </div>
      {audit.summary ? <p className="text-sm mt-2 leading-relaxed" style={{ color: "var(--muted)" }}>{audit.summary}</p> : null}

      <div className={`banner mt-4 ${audit.isGrounded ? "banner-ok" : "banner-error"}`} role="status">
        {audit.isGrounded
          ? "Every claim in this draft traces to a verified brand fact. It is clear to submit for approval."
          : "Blocking claims must be fixed before approval. Use Auto-Fix or regenerate with feedback."}
      </div>

      {flagged.length ? (
        <ul className="mt-4 flex flex-col gap-3">
          {flagged.map((f, i) => (
            <li key={i} className="rounded-[10px] p-3.5" style={{ border: `1px solid ${f.severity === "BLOCKING" ? "#FECACA" : "#FDE68A"}`, background: f.severity === "BLOCKING" ? "#FEF2F2" : "#FFFBEB" }}>
              <div className="flex items-center gap-2 flex-wrap">
                <SevChip severity={f.severity} />
                <code className="mono text-[13px] font-bold break-all">“{f.phrase}”</code>
              </div>
              <p className="text-sm mt-1.5">{f.reason}</p>
              {f.suggestion ? <p className="text-sm mt-1" style={{ color: "var(--muted)" }}>Suggestion: {f.suggestion}</p> : null}
            </li>))}
        </ul>
      ) : null}

      {verified.length ? (
        <div className="mt-4">
          <p className="label">Verified claims ({verified.length})</p>
          <ul className="flex flex-col gap-2 text-sm">
            {verified.map((v, i) => (
              <li key={i} className="flex gap-2"><span aria-hidden style={{ color: "var(--emerald)" }}>✓</span><span><strong>{v.claim}</strong> <span style={{ color: "var(--muted)" }}>— matched: {v.matchedFact}</span></span></li>
            ))}
          </ul>
        </div>
      ) : null}

      <button type="button" className="btn btn-secondary w-full mt-5" onClick={onAutoFix} disabled={busy || !canFix} title={!canFix ? "Generate a post first" : undefined}>
        {busy ? <><Spinner /> Auto-fixing…</> : "Auto-Fix Unsupported Claims"}
      </button>
    </section>
  );
}

function StudioInner() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const idParam = searchParams.get("id") ?? "";
  const [brands, setBrands] = useState<Brand[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [dirty, setDirty] = useState(false);
  const [feedback, setFeedback] = useState("");
  const [s, setS] = useState<StudioState>(INIT);

  const patch = useCallback((p: Partial<StudioState>) => { setS((cur) => ({ ...cur, ...p })); setDirty(true); }, []);
  const brand = useMemo(() => brands.find((b) => b.id === s.brandProfileId), [brands, s.brandProfileId]);
  const hashtags = useMemo(() => parseHashtags(s.hashtagsText), [s.hashtagsText]);

  const loadPost = useCallback(async (id: string) => {
    try { const p = await getPost(id); applyPost(p, setS); if (p.platforms?.length) setS((c) => ({ ...c, platforms: p.platforms as Platform[] })); setDirty(false); }
    catch (e) { setError(errMsg(e)); }
  }, []);

  useEffect(() => {
    let live = true;
    (async () => {
      try {
        const bs = await listBrands();
        if (!live) return;
        setBrands(bs);
        setS((cur) => ({ ...cur, brandProfileId: cur.brandProfileId || bs[0]?.id || "" }));
        if (idParam) await loadPost(idParam);
      } catch (e) { if (live) setError(errMsg(e)); } finally { if (live) setLoading(false); }
    })();
    return () => { live = false; };
  }, [idParam, loadPost]);

  async function guard(fn: () => Promise<void>, tag: string) {
    setBusy(tag); setError(""); setNotice("");
    try { await fn(); } catch (e) { setError(errMsg(e)); } finally { setBusy(""); }
  }

  async function doGenerate() {
    if (!s.brandProfileId) { setError("Select a brand fact sheet first. Create one under Brand Fact Sheets if none exists."); return; }
    if (!s.topic.trim()) { setError("Enter a topic for this post."); return; }
    await guard(async () => {
      const p = await generatePost({
        brandProfileId: s.brandProfileId, topic: s.topic.trim(),
        targetAudience: s.targetAudience || undefined, tone: s.tone || undefined,
        platforms: s.platforms, mediaUrl: s.mediaUrl || undefined,
      });
      applyPost(p, setS); setDirty(false);
      setNotice("Draft generated and audited. Review the claim audit, edit if needed, then submit.");
      if (p.id && !idParam) router.replace(`/studio?id=${p.id}`, { scroll: false });
    }, "generate");
  }

  async function doSave() {
    await guard(async () => {
      if (!s.postId) { await doGenerate(); return; }
      const p = await updatePost(s.postId, {
        caption: s.caption, hashtags, cta: s.cta || undefined, topic: s.topic || undefined,
        mediaUrl: s.mediaUrl || undefined, platforms: s.platforms,
      });
      applyPost(p, setS); setDirty(false); setNotice("Draft saved.");
    }, "save");
  }

  async function doSubmit() {
    if (!s.postId) { setError("Generate or save a draft before submitting."); return; }
    await guard(async () => {
      if (dirty) {
        await updatePost(s.postId, { caption: s.caption, hashtags, cta: s.cta || undefined, topic: s.topic || undefined, mediaUrl: s.mediaUrl || undefined, platforms: s.platforms });
      }
      const p = await submitPost(s.postId);
      applyPost(p, setS); setDirty(false);
      setNotice("Submitted for approval. An approver can now review it under Approvals.");
    }, "submit");
  }

  async function doAutoFix() {
    if (!s.postId) return;
    await guard(async () => {
      const p = await autoFixPost(s.postId);
      applyPost(p, setS); setDirty(false); setNotice("Unsupported claims auto-fixed. Re-check the audit panel.");
    }, "autofix");
  }

  async function doRegenerate() {
    if (!s.postId) { setError("Generate a post first, then regenerate it with feedback."); return; }
    await guard(async () => {
      const p = await regeneratePost(s.postId, { feedback: feedback.trim() || undefined, tone: s.tone || undefined, platforms: s.platforms });
      applyPost(p, setS); setDirty(false); setNotice("Regenerated with your feedback.");
    }, "regen");
  }

  function togglePlatform(p: Platform) {
    patch({ platforms: s.platforms.includes(p) ? s.platforms.filter((x) => x !== p) : [...s.platforms, p] });
  }

  if (loading) {
    return <div className="grid lg:grid-cols-2 gap-5"><Skeleton className="h-[480px] w-full" /><Skeleton className="h-[480px] w-full" /></div>;
  }

  return (
    <div>
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="eyebrow">Studio</p>
          <h1 className="text-[28px] font-extrabold tracking-tight mt-1">Create a grounded post</h1>
          <p className="text-sm mt-1" style={{ color: "var(--muted)" }}>Generate from verified facts, fix flagged claims, then submit for approval.</p>
        </div>
        <div className="flex items-center gap-2">
          {s.postId ? <StatusChip status={s.status || "DRAFT"} /> : <span className="chip">New draft</span>}
          {dirty ? <span className="chip st-scheduled">Unsaved changes</span> : null}
        </div>
      </div>

      {error ? <div role="alert" className="banner banner-error mt-5">{error}</div> : null}
      {notice ? <div role="status" className="banner banner-ok mt-5">{notice}</div> : null}
      {!brands.length ? <div className="mt-5"><EmptyState title="No brand fact sheets yet" hint={<>Create one first — generation only uses verified facts. <a className="font-bold underline" style={{ color: "var(--accent)" }} href="/brand">Open Brand Fact Sheets</a></>} /></div> : null}

      <div className="grid lg:grid-cols-2 gap-5 mt-6 items-start">
        <div className="flex flex-col gap-5">
          <section className="card p-5" aria-label="Brief">
            <h2 className="font-extrabold text-[16px]">Brief</h2>
            <div className="grid gap-4 mt-4">
              <div>
                <label className="label" htmlFor="brand">Brand fact sheet</label>
                <select id="brand" className="input" value={s.brandProfileId} onChange={(e) => patch({ brandProfileId: e.target.value })}>
                  {!brands.length ? <option value="">No brands available</option> : brands.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
                </select>
              </div>
              <div>
                <label className="label" htmlFor="topic">Topic</label>
                <input id="topic" className="input" value={s.topic} onChange={(e) => patch({ topic: e.target.value })} placeholder="e.g. Spring linen collection launch" />
              </div>
              <div className="grid sm:grid-cols-2 gap-4">
                <div>
                  <label className="label" htmlFor="audience">Target audience (optional)</label>
                  <input id="audience" className="input" value={s.targetAudience} onChange={(e) => patch({ targetAudience: e.target.value })} placeholder="e.g. Coastal homeowners, 30–45" />
                </div>
                <div>
                  <label className="label" htmlFor="tone">Tone</label>
                  <select id="tone" className="input" value={TONES.includes(s.tone) ? s.tone : "Friendly"} onChange={(e) => patch({ tone: e.target.value })}>
                    {TONES.map((t) => <option key={t}>{t}</option>)}
                    {!TONES.includes(s.tone) && s.tone ? <option>{s.tone}</option> : null}
                  </select>
                </div>
              </div>
              <fieldset>
                <legend className="label">Platforms</legend>
                <div className="flex gap-5">
                  {PLATFORMS.map((p) => (
                    <label key={p.value} className="flex items-center gap-2 text-sm font-semibold cursor-pointer">
                      <input type="checkbox" checked={s.platforms.includes(p.value)} onChange={() => togglePlatform(p.value)} style={{ width: 17, height: 17, accentColor: "var(--accent)" }} />
                      {p.label}
                    </label>))}
                </div>
                {!s.platforms.length ? <p className="hint" role="alert" style={{ color: "var(--crimson)" }}>Select at least one platform.</p> : null}
              </fieldset>
              <div>
                <label className="label" htmlFor="media">Media URL (optional)</label>
                <input id="media" className="input mono" value={s.mediaUrl} onChange={(e) => patch({ mediaUrl: e.target.value })} placeholder="https://…" />
              </div>
            </div>
            <div className="flex flex-wrap gap-2 mt-5">
              <button type="button" className="btn btn-primary" disabled={!!busy || !s.platforms.length} onClick={() => void doGenerate()}>
                {busy === "generate" ? <><Spinner /> Generating…</> : "Generate with AI"}
              </button>
              <button type="button" className="btn btn-secondary" disabled={!!busy} onClick={() => void doSave()}>{busy === "save" ? "Saving…" : "Save Draft"}</button>
              <button type="button" className="btn btn-secondary" disabled={!!busy || !s.postId} onClick={() => void doSubmit()} title={!s.postId ? "Generate or save first" : undefined}>
                {busy === "submit" ? "Submitting…" : "Submit for Approval"}
              </button>
            </div>
            {!s.postId ? <p className="hint">Save Draft generates a post when none exists yet. Submit unlocks after the first save.</p> : null}
          </section>

          <section className="card p-5" aria-label="Edit draft">
            <h2 className="font-extrabold text-[16px]">Draft copy</h2>
            <div className="grid gap-4 mt-4">
              <div>
                <label className="label" htmlFor="caption">Caption</label>
                <textarea id="caption" className="input" rows={6} value={s.caption} onChange={(e) => patch({ caption: e.target.value })} placeholder="Post caption…" />
                <p className="hint tnum">{s.caption.length} characters</p>
              </div>
              <div>
                <label className="label" htmlFor="hashtags">Hashtags</label>
                <input id="hashtags" className="input mono" value={s.hashtagsText} onChange={(e) => patch({ hashtagsText: e.target.value })} placeholder="linen spring home, separated by spaces or commas" />
                <p className="hint">Separate with spaces or commas. A leading # is optional.</p>
              </div>
              <div>
                <label className="label" htmlFor="cta">Call to action</label>
                <input id="cta" className="input" value={s.cta} onChange={(e) => patch({ cta: e.target.value })} placeholder="e.g. Shop the collection" />
              </div>
            </div>
          </section>

          <section className="card p-5" aria-label="Regenerate">
            <h2 className="font-extrabold text-[16px]">Regenerate with feedback</h2>
            <p className="text-sm mt-1" style={{ color: "var(--muted)" }}>Tell the model what to change. It re-audits against the same fact sheet.</p>
            <label className="label mt-4" htmlFor="feedback">Feedback</label>
            <textarea id="feedback" className="input" rows={3} value={feedback} onChange={(e) => setFeedback(e.target.value)} placeholder="e.g. Lead with the verified certification, drop the discount claim…" />
            <button type="button" className="btn btn-secondary mt-3" disabled={!!busy || !s.postId} onClick={() => void doRegenerate()} title={!s.postId ? "Generate a post first" : undefined}>
              {busy === "regen" ? <><Spinner /> Regenerating…</> : "Regenerate"}
            </button>
          </section>

          <AuditPanel audit={s.claimAudit} onAutoFix={() => void doAutoFix()} busy={busy === "autofix"} canFix={!!s.postId} />
        </div>

        <div className="flex flex-col gap-5 lg:sticky lg:top-24">
          <p className="eyebrow">Live preview</p>
          {s.platforms.includes("FACEBOOK") ? <Preview platform="FACEBOOK" brand={brand} caption={s.caption} hashtags={hashtags} cta={s.cta} mediaUrl={s.mediaUrl} /> : null}
          {s.platforms.includes("INSTAGRAM") ? <Preview platform="INSTAGRAM" brand={brand} caption={s.caption} hashtags={hashtags} cta={s.cta} mediaUrl={s.mediaUrl} /> : null}
          {!s.platforms.length ? <EmptyState title="No platform selected" hint="Tick Facebook or Instagram to see its preview." /> : null}
        </div>
      </div>
    </div>
  );
}

export default function StudioPage() {
  return (
    <Suspense fallback={<div className="grid lg:grid-cols-2 gap-5"><Skeleton className="h-[480px] w-full" /><Skeleton className="h-[480px] w-full" /></div>}>
      <StudioInner />
    </Suspense>
  );
}
