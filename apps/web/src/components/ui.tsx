import type { ReactNode } from "react";

export function Skeleton({ className = "" }: { className?: string }) {
  return <div aria-hidden className={`skeleton ${className}`} />;
}
export function Spinner() { return <span className="spinner" aria-label="Loading" role="status" />; }

export function EmptyState({ title, hint }: { title: string; hint?: ReactNode }) {
  return (
    <div className="card p-8 text-center">
      <p className="font-bold text-[15px]">{title}</p>
      {hint ? <p className="text-sm mt-1" style={{ color: "var(--muted)" }}>{hint}</p> : null}
    </div>
  );
}

const LABEL: Record<string, string> = {
  DRAFT: "Draft", PENDING_APPROVAL: "Pending approval", APPROVED: "Approved", REJECTED: "Rejected",
  QUEUED: "Queued", SCHEDULED: "Scheduled", PROCESSING: "Processing", PUBLISHED: "Published", FAILED: "Failed",
};
function cls(s: string) { return `st-${s.toLowerCase()}`; }

export function StatusChip({ status }: { status?: string | null }) {
  if (!status) return <span className="chip">—</span>;
  return <span className={`chip ${cls(status)}`}>{LABEL[status] ?? status}</span>;
}
export function SevChip({ severity }: { severity?: string | null }) {
  if (!severity) return null;
  return <span className={`chip ${cls(String(severity))}`}>{severity === "BLOCKING" ? "Blocking" : "Warning"}</span>;
}
export function PlatformChip({ platform }: { platform?: string | null }) {
  if (!platform) return null;
  const ig = platform.toUpperCase() === "INSTAGRAM";
  return <span className={`chip ${ig ? "chip-ig" : "chip-fb"}`}>{ig ? "Instagram" : "Facebook"}</span>;
}
export function fmtDate(v?: string | null): string {
  if (!v) return "—";
  const d = new Date(v);
  return Number.isNaN(d.getTime()) ? String(v) : d.toLocaleString(undefined, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
}
export function fmtDay(v: Date): string { return v.toLocaleDateString(undefined, { weekday: "short", month: "short", day: "numeric" }); }
