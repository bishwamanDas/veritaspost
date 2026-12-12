"use client";
import { useCallback, useEffect, useMemo, useState } from "react";
import { listJobs, listPosts, errMsg, type PublishJob, type Post } from "@/lib/api";
import { Skeleton, EmptyState, StatusChip, fmtDay } from "@/components/ui";

function startOfWeek(d: Date): Date {
  const x = new Date(d); x.setHours(0, 0, 0, 0);
  const day = (x.getDay() + 6) % 7; // Monday = 0
  x.setDate(x.getDate() - day);
  return x;
}
function sameDay(a: Date, b: Date) { return a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate(); }

type Placed = { job: PublishJob; post?: Post };

export default function CalendarPage() {
  const [jobs, setJobs] = useState<PublishJob[]>([]);
  const [posts, setPosts] = useState<Post[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [offset, setOffset] = useState(0);

  const load = useCallback(async () => {
    try {
      const [j, p] = await Promise.all([listJobs(), listPosts().catch(() => [] as Post[])]);
      setJobs(j); setPosts(p); setError("");
    } catch (e) { setError(errMsg(e)); } finally { setLoading(false); }
  }, []);
  useEffect(() => { void load(); }, [load]);

  const postById = useMemo(() => new Map(posts.map((p) => [p.id, p])), [posts]);
  const week = useMemo(() => {
    const base = startOfWeek(new Date());
    base.setDate(base.getDate() + offset * 7);
    return Array.from({ length: 7 }, (_, i) => { const d = new Date(base); d.setDate(base.getDate() + i); return d; });
  }, [offset]);

  const byDay = useMemo(() => {
    const map = new Map<number, Placed[]>();
    week.forEach((d, i) => map.set(i, []));
    for (const job of jobs) {
      const raw = job.scheduledFor ?? job.publishedAt ?? job.createdAt;
      if (!raw) continue;
      const d = new Date(raw);
      if (Number.isNaN(d.getTime())) continue;
      const idx = week.findIndex((w) => sameDay(w, d));
      if (idx >= 0) map.get(idx)!.push({ job, post: job.postId ? postById.get(job.postId) : undefined });
    }
    return map;
  }, [jobs, week, postById]);

  const today = new Date();
  const rangeLabel = `${fmtDay(week[0])} — ${fmtDay(week[6])}`;

  return (
    <div>
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="eyebrow">Calendar</p>
          <h1 className="text-[28px] font-extrabold tracking-tight mt-1">Publishing week</h1>
          <p className="text-sm mt-1" style={{ color: "var(--muted)" }}>Jobs placed by scheduled time, falling back to publish time.</p>
        </div>
        <div className="flex items-center gap-2">
          <button type="button" className="btn btn-secondary btn-sm" onClick={() => setOffset((o) => o - 1)} aria-label="Previous week">← Prev</button>
          <button type="button" className="btn btn-secondary btn-sm" onClick={() => setOffset(0)}>Today</button>
          <button type="button" className="btn btn-secondary btn-sm" onClick={() => setOffset((o) => o + 1)} aria-label="Next week">Next →</button>
        </div>
      </div>
      {error ? <div role="alert" className="banner banner-error mt-5">{error}</div> : null}

      <div className="flex flex-wrap items-center gap-2 mt-5">
        <span className="font-extrabold tnum">{rangeLabel}</span>
        <span className="ml-auto flex gap-2 items-center text-sm" style={{ color: "var(--muted)" }}>
          <span className="chip chip-fb">Facebook</span><span className="chip chip-ig">Instagram</span>
          <span className="tnum">{[...byDay.values()].flat().length} jobs this week</span>
        </span>
      </div>

      {loading ? (
        <div className="grid md:grid-cols-7 gap-3 mt-4">{Array.from({ length: 7 }).map((_, i) => <Skeleton key={i} className="h-[220px] w-full" />)}</div>
      ) : !jobs.length ? (
        <div className="mt-4"><EmptyState title="No publish jobs scheduled" hint="Publish an approved post from Approvals and it will land on its day here." /></div>
      ) : (
        <div className="grid sm:grid-cols-2 lg:grid-cols-7 gap-3 mt-4">
          {week.map((d, i) => {
            const items = byDay.get(i) ?? [];
            const isToday = sameDay(d, today);
            return (
              <section key={d.toISOString()} aria-label={fmtDay(d)} className="card p-3 min-h-[180px] flex flex-col"
                style={isToday ? { borderColor: "var(--accent)", boxShadow: "0 0 0 3px rgba(194,65,12,.12)" } : undefined}>
                <header className="pb-2" style={{ borderBottom: "1px solid var(--line)" }}>
                  <p className="text-xs font-extrabold uppercase tracking-wide" style={{ color: isToday ? "var(--accent)" : "var(--muted)" }}>
                    {d.toLocaleDateString(undefined, { weekday: "short" })}{isToday ? " · Today" : ""}
                  </p>
                  <p className="font-extrabold tnum mt-0.5">{d.getDate()} <span className="text-xs font-semibold" style={{ color: "var(--muted)" }}>{d.toLocaleDateString(undefined, { month: "short" })}</span></p>
                </header>
                <div className="flex flex-col gap-2 mt-2.5 flex-1">
                  {items.length ? items.map(({ job, post }) => {
                    const ig = String(job.platform ?? "").toUpperCase() === "INSTAGRAM";
                    return (
                      <div key={job.id} className={`chip ${ig ? "chip-ig" : "chip-fb"}`} style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 3, whiteSpace: "normal", borderRadius: 10, padding: "8px 10px" }}>
                        <span className="font-extrabold">{ig ? "Instagram" : "Facebook"}</span>
                        <span className="font-semibold" style={{ color: "var(--ink)" }}>{post?.topic || job.postId || "Post"}</span>
                        <StatusChip status={job.status} />
                        <span className="tnum text-[11px]" style={{ color: "var(--muted)" }}>{job.scheduledFor ? `Scheduled ${new Date(job.scheduledFor).toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" })}` : job.publishedAt ? `Published ${new Date(job.publishedAt).toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" })}` : ""}</span>
                      </div>
                    );
                  }) : <p className="text-xs py-2" style={{ color: "var(--muted)" }}>Nothing scheduled</p>}
                </div>
              </section>
            );
          })}
        </div>
      )}
    </div>
  );
}
