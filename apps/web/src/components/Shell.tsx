"use client";
import { useEffect, useState, type ReactNode } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { getMe, logout, type User } from "@/lib/api";

const NAV = [
  { href: "/dashboard", label: "Dashboard" },
  { href: "/studio", label: "Studio" },
  { href: "/approvals", label: "Approvals" },
  { href: "/brand", label: "Brand Fact Sheets" },
  { href: "/calendar", label: "Calendar" },
];

export default function Shell({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const [user, setUser] = useState<User | null>(null);
  const [busy, setBusy] = useState(false);
  const isLogin = pathname === "/login";

  useEffect(() => {
    if (isLogin) return;
    let live = true;
    getMe().then((u) => { if (live) setUser(u); }).catch(() => { if (live) router.replace("/login"); });
    return () => { live = false; };
  }, [isLogin, router, pathname]);

  if (isLogin) return <>{children}</>;

  async function signOut() {
    setBusy(true);
    await logout();
    router.push("/login");
    router.refresh();
  }
  const initial = (user?.name?.trim()?.[0] || user?.email?.trim()?.[0] || "?").toUpperCase();

  return (
    <div style={{ minHeight: "100dvh" }}>
      <aside className="fixed left-0 top-0 h-[100dvh] flex flex-col justify-between p-5"
        style={{ width: 260, background: "var(--surface)", borderRight: "1px solid var(--line)", zIndex: 40 }}>
        <div>
          <Link href="/dashboard" className="wordmark block px-1 pb-1">Veritas<em>Post</em></Link>
          <p className="px-1 text-xs leading-snug" style={{ color: "var(--muted)" }}>Grounded social publishing, audited before it ships.</p>
          <nav aria-label="Primary" className="mt-7 flex flex-col gap-1">
            {NAV.map((n) => {
              const active = pathname === n.href || pathname?.startsWith(n.href + "/");
              return (
                <Link key={n.href} href={n.href} aria-current={active ? "page" : undefined}
                  className="px-3 py-2.5 rounded-[10px] text-sm font-semibold"
                  style={active
                    ? { background: "#FFF7ED", color: "var(--accent)", border: "1px solid #FED7AA" }
                    : { color: "var(--muted)", border: "1px solid transparent" }}>
                  {n.label}
                </Link>
              );
            })}
          </nav>
        </div>
        <div className="flex flex-col gap-3">
          <div className="card p-3">
            <p className="text-xs" style={{ color: "var(--muted)" }}>Publishing environment</p>
            <div className="mt-1.5"><span className="chip st-scheduled">Mock Meta Mode</span></div>
            <p className="text-xs mt-2 leading-snug" style={{ color: "var(--muted)" }}>No live Meta calls. Receipts are simulated end to end.</p>
          </div>
          <button type="button" className="btn btn-secondary w-full" onClick={signOut} disabled={busy}>{busy ? "Signing out…" : "Sign out"}</button>
        </div>
      </aside>

      <div style={{ marginLeft: 260 }}>
        <header className="sticky top-0 z-30 flex items-center justify-between gap-4 px-8 py-4"
          style={{ background: "rgba(250,249,246,.92)", borderBottom: "1px solid var(--line)", backdropFilter: "blur(8px)" }}>
          <p className="eyebrow" style={{ color: "var(--muted)" }}>Editorial studio</p>
          <div className="flex items-center gap-3 min-w-0">
            <span className="chip st-scheduled">Mock Meta Mode</span>
            {user ? (
              <>
                <span className="chip" title={user.email}>{user.role}</span>
                <span aria-hidden className="flex items-center justify-center rounded-full text-white font-bold text-sm flex-none"
                  style={{ width: 34, height: 34, background: "var(--accent)" }}>{initial}</span>
                <span className="text-sm font-semibold truncate max-w-[220px] hidden md:block">{user.email}</span>
              </>
            ) : <span className="text-sm" style={{ color: "var(--muted)" }}>Checking session…</span>}
          </div>
        </header>
        <main className="px-8 py-7 max-w-[1240px] mx-auto w-full">{children}</main>
      </div>
    </div>
  );
}
