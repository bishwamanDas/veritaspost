"use client";
import { useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { login, errMsg } from "@/lib/api";

const DEMO = {
  approver: { email: "approver@veritaspost.demo", password: "DemoPass123!", label: "Demo Approver/Admin" },
  creator: { email: "creator@veritaspost.demo", password: "DemoPass123!", label: "Demo Creator" },
} as const;

function CopyBtn({ value, label }: { value: string; label: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <button type="button" className="btn btn-ghost btn-sm" aria-label={`Copy ${label}`}
      onClick={async () => { try { await navigator.clipboard.writeText(value); setCopied(true); setTimeout(() => setCopied(false), 1400); } catch { /* clipboard unavailable */ } }}>
      {copied ? "Copied" : "Copy"}
    </button>
  );
}
function CredRow({ name, creds }: { name: string; creds: { email: string; password: string } }) {
  return (
    <div className="flex items-start justify-between gap-3 py-2">
      <div className="min-w-0">
        <p className="text-[13px] font-bold">{name}</p>
        <p className="mono text-[12px] break-all" style={{ color: "var(--muted)" }}>{creds.email}<br />{creds.password}</p>
      </div>
      <div className="flex flex-none flex-col">
        <CopyBtn value={creds.email} label={`${name} email`} />
        <CopyBtn value={creds.password} label={`${name} password`} />
      </div>
    </div>
  );
}

export default function LoginPage() {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState("");

  async function doLogin(e?: string, p?: string, tag?: string) {
    setError(""); setBusy(tag ?? "manual");
    try {
      const em = e ?? email; const pw = p ?? password;
      if (!em.trim() || !pw) { setError("Enter your email and password."); return; }
      await login(em.trim(), pw);
      router.push("/dashboard"); router.refresh();
    } catch (err) { setError(errMsg(err)); } finally { setBusy(""); }
  }
  function onSubmit(ev: FormEvent) { ev.preventDefault(); void doLogin(); }

  return (
    <main className="min-h-[100dvh] flex items-center justify-center px-4 py-10" style={{ background: "var(--canvas)" }}>
      <div className="w-full max-w-[980px] grid md:grid-cols-[1.05fr_.95fr] gap-6 items-stretch">
        <section className="hidden md:flex flex-col justify-between p-8" style={{ color: "var(--ink)" }}>
          <div>
            <p className="wordmark">Veritas<em>Post</em></p>
            <h1 className="mt-10 text-[40px] leading-[1.05] font-extrabold tracking-tight">Every claim checked<br />before it ships.</h1>
            <p className="mt-4 text-[15px] leading-relaxed max-w-[420px]" style={{ color: "var(--muted)" }}>
              Draft social posts from verified brand fact sheets, audit them for unsupported claims, route them for approval, then publish with idempotent, retry-safe jobs.
            </p>
          </div>
          <div className="flex gap-2 flex-wrap mt-10">
            <span className="chip st-approved">Grounded drafts</span>
            <span className="chip st-scheduled">Human approval</span>
            <span className="chip">Mock Meta Mode</span>
          </div>
        </section>

        <section className="card p-7 md:p-8" aria-labelledby="login-title">
          <p className="eyebrow">Sign in</p>
          <h2 id="login-title" className="text-[24px] font-extrabold tracking-tight mt-2">Welcome back</h2>
          <p className="text-sm mt-1" style={{ color: "var(--muted)" }}>Use a demo account below or your own credentials.</p>

          {error ? <div role="alert" className="banner banner-error mt-5">{error}</div> : null}

          <form onSubmit={onSubmit} className="mt-6 flex flex-col gap-4" noValidate={false}>
            <div>
              <label className="label" htmlFor="email">Email</label>
              <input id="email" className="input" type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@brand.com" required />
            </div>
            <div>
              <label className="label" htmlFor="password">Password</label>
              <input id="password" className="input" type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} placeholder="••••••••••" required />
            </div>
            <button type="submit" className="btn btn-primary w-full" disabled={!!busy}>{busy === "manual" ? "Signing in…" : "Sign in"}</button>
          </form>

          <div className="flex items-center gap-3 my-6" aria-hidden><hr className="rule flex-1" /><span className="text-xs font-bold" style={{ color: "var(--muted)" }}>ONE-CLICK DEMO</span><hr className="rule flex-1" /></div>

          <div className="grid gap-2">
            <button type="button" className="btn btn-secondary w-full justify-between" disabled={!!busy}
              onClick={() => { setEmail(DEMO.approver.email); setPassword(DEMO.approver.password); void doLogin(DEMO.approver.email, DEMO.approver.password, "approver"); }}>
              <span>Sign in as {DEMO.approver.label}</span><span className="chip st-approved">Approver</span>
            </button>
            <button type="button" className="btn btn-secondary w-full justify-between" disabled={!!busy}
              onClick={() => { setEmail(DEMO.creator.email); setPassword(DEMO.creator.password); void doLogin(DEMO.creator.email, DEMO.creator.password, "creator"); }}>
              <span>Sign in as {DEMO.creator.label}</span><span className="chip">Creator</span>
            </button>
            {busy === "approver" || busy === "creator" ? <p className="text-xs" style={{ color: "var(--muted)" }}>Signing you in…</p> : null}
          </div>

          <div className="mt-6 pt-4" style={{ borderTop: "1px solid var(--line)" }}>
            <p className="label">Demo credentials</p>
            <CredRow name="Approver / Admin" creds={DEMO.approver} />
            <CredRow name="Creator" creds={DEMO.creator} />
          </div>
        </section>
      </div>
    </main>
  );
}
