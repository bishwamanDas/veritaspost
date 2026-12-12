"use client";
import { useCallback, useEffect, useState } from "react";
import { listBrands, saveBrand, errMsg, type Brand } from "@/lib/api";
import { Skeleton, EmptyState, Spinner } from "@/components/ui";

type ListFieldKey = "verifiedProducts" | "verifiedOffers" | "verifiedMetrics" | "verifiedCertifications" | "prohibitedPhrases";
const FIELDS: { key: ListFieldKey; label: string; help: string }[] = [
  { key: "verifiedProducts", label: "Verified products", help: "One per line. Only these products may be named in generated posts." },
  { key: "verifiedOffers", label: "Verified offers", help: "One per line. Exact offers the brand is currently running." },
  { key: "verifiedMetrics", label: "Verified metrics", help: "One per line. Numbers that may be quoted, with units and scope." },
  { key: "verifiedCertifications", label: "Verified certifications", help: "One per line. Certifications the brand actually holds." },
  { key: "prohibitedPhrases", label: "Prohibited phrases", help: "One per line. Phrases that must never appear in a post." },
];
type Form = Record<string, string>;
const EMPTY: Form = {
  id: "", name: "", industry: "", description: "", targetAudience: "", defaultTone: "Friendly", websiteUrl: "",
  verifiedProducts: "", verifiedOffers: "", verifiedMetrics: "", verifiedCertifications: "", prohibitedPhrases: "",
};
const lines = (t: string) => t.split("\n").map((s) => s.trim()).filter(Boolean);
function toForm(b: Brand): Form {
  const o = Object.fromEntries(FIELDS.map((f) => [f.key, ((b[f.key] as string[]) ?? []).join("\n")]));
  return {
    ...EMPTY, ...o, id: b.id, name: b.name ?? "", industry: String(b.industry ?? ""), description: String(b.description ?? ""),
    targetAudience: String(b.targetAudience ?? ""), defaultTone: String(b.defaultTone ?? "Friendly"), websiteUrl: String(b.websiteUrl ?? ""),
  };
}

export default function BrandPage() {
  const [brands, setBrands] = useState<Brand[]>([]);
  const [loading, setLoading] = useState(true);
  const [form, setForm] = useState<Form>(EMPTY);
  const [selectedId, setSelectedId] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try { const bs = await listBrands(); setBrands(bs); setError(""); return bs; }
    catch (e) { setError(errMsg(e)); return [] as Brand[]; } finally { setLoading(false); }
  }, []);
  useEffect(() => { void load(); }, [load]);

  function select(b: Brand) { setSelectedId(b.id); setForm(toForm(b)); setError(""); setNotice(""); }
  function resetNew() { setSelectedId(""); setForm(EMPTY); setError(""); setNotice(""); }
  const set = (k: string, v: string) => setForm((f) => ({ ...f, [k]: v }));

  async function save(ev: React.FormEvent) {
    ev.preventDefault();
    if (!form.name.trim()) { setError("Brand name is required."); return; }
    setBusy(true); setError(""); setNotice("");
    try {
      const saved = await saveBrand({
        ...(form.id ? { id: form.id } : {}), name: form.name.trim(), industry: form.industry.trim() || undefined,
        description: form.description.trim() || undefined, targetAudience: form.targetAudience.trim() || undefined,
        defaultTone: form.defaultTone.trim() || undefined, websiteUrl: form.websiteUrl.trim() || undefined,
        verifiedProducts: lines(form.verifiedProducts), verifiedOffers: lines(form.verifiedOffers),
        verifiedMetrics: lines(form.verifiedMetrics), verifiedCertifications: lines(form.verifiedCertifications),
        prohibitedPhrases: lines(form.prohibitedPhrases),
      });
      setNotice(`Fact sheet saved for ${saved.name}. Generation and audits now use these verified facts.`);
      const bs = await load();
      const fresh = bs.find((x) => x.id === saved.id) ?? saved;
      select(fresh);
    } catch (e) { setError(errMsg(e)); } finally { setBusy(false); }
  }

  return (
    <div>
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="eyebrow">Brand fact sheets</p>
          <h1 className="text-[28px] font-extrabold tracking-tight mt-1">Verified facts</h1>
          <p className="text-sm mt-1 max-w-[640px]" style={{ color: "var(--muted)" }}>The single source of truth for generation and claim audits. Anything not listed here is treated as unsupported.</p>
        </div>
        <button type="button" className="btn btn-primary" onClick={resetNew}>New Brand</button>
      </div>
      {error ? <div role="alert" className="banner banner-error mt-5">{error}</div> : null}
      {notice ? <div role="status" className="banner banner-ok mt-5">{notice}</div> : null}

      <div className="grid lg:grid-cols-[340px_1fr] gap-5 mt-6 items-start">
        <section aria-label="Brands">
          {loading ? <div className="flex flex-col gap-3">{[0, 1, 2].map((i) => <Skeleton key={i} className="h-24 w-full" />)}</div>
            : !brands.length ? <EmptyState title="No brands yet" hint="Create your first fact sheet with the form." />
            : (
              <ul className="flex flex-col gap-2">
                {brands.map((b) => {
                  const active = b.id === selectedId;
                  return (
                    <li key={b.id}>
                      <button type="button" onClick={() => select(b)} aria-pressed={active}
                        className="card w-full text-left p-4"
                        style={active ? { borderColor: "var(--accent)", boxShadow: "0 0 0 3px rgba(194,65,12,.12)" } : undefined}>
                        <span className="flex items-center gap-3">
                          <span aria-hidden className="flex items-center justify-center rounded-full text-white font-extrabold flex-none" style={{ width: 38, height: 38, background: "var(--accent)" }}>{(b.name || "?").charAt(0).toUpperCase()}</span>
                          <span className="min-w-0">
                            <span className="block font-extrabold truncate">{b.name}</span>
                            <span className="block text-xs truncate" style={{ color: "var(--muted)" }}>{b.industry || b.websiteUrl || "—"}</span>
                          </span>
                        </span>
                        <span className="flex gap-1.5 flex-wrap mt-3">
                          <span className="chip tnum">{(b.verifiedProducts ?? []).length} products</span>
                          <span className="chip tnum">{(b.verifiedOffers ?? []).length} offers</span>
                          <span className="chip tnum">{(b.verifiedMetrics ?? []).length} metrics</span>
                          <span className="chip tnum">{(b.verifiedCertifications ?? []).length} certs</span>
                          <span className="chip tnum">{(b.prohibitedPhrases ?? []).length} prohibited</span>
                        </span>
                      </button>
                    </li>
                  );
                })}
              </ul>)}
        </section>

        <form onSubmit={save} className="card p-6" aria-label="Brand fact sheet form">
          <div className="flex items-center justify-between gap-3 flex-wrap">
            <h2 className="font-extrabold text-[17px]">{form.id ? `Editing ${form.name || "brand"}` : "New brand fact sheet"}</h2>
            <span className="chip tnum">{lines(form.verifiedProducts).length} products · {lines(form.verifiedOffers).length} offers</span>
          </div>
          <div className="grid sm:grid-cols-2 gap-4 mt-5">
            <div>
              <label className="label" htmlFor="bname">Name *</label>
              <input id="bname" className="input" value={form.name} onChange={(e) => set("name", e.target.value)} placeholder="e.g. Northline Home" required />
            </div>
            <div>
              <label className="label" htmlFor="bindustry">Industry</label>
              <input id="bindustry" className="input" value={form.industry} onChange={(e) => set("industry", e.target.value)} placeholder="e.g. Home textiles" />
            </div>
            <div className="sm:col-span-2">
              <label className="label" htmlFor="bdesc">Description</label>
              <textarea id="bdesc" className="input" rows={3} value={form.description} onChange={(e) => set("description", e.target.value)} placeholder="What the brand does, in its own words…" />
            </div>
            <div>
              <label className="label" htmlFor="baudience">Target audience</label>
              <input id="baudience" className="input" value={form.targetAudience} onChange={(e) => set("targetAudience", e.target.value)} placeholder="e.g. Coastal homeowners, 30–45" />
            </div>
            <div>
              <label className="label" htmlFor="btone">Default tone</label>
              <select id="btone" className="input" value={form.defaultTone} onChange={(e) => set("defaultTone", e.target.value)}>
                {["Friendly", "Professional", "Playful", "Urgent"].map((t) => <option key={t}>{t}</option>)}
                {form.defaultTone && !["Friendly", "Professional", "Playful", "Urgent"].includes(form.defaultTone) ? <option>{form.defaultTone}</option> : null}
              </select>
            </div>
            <div className="sm:col-span-2">
              <label className="label" htmlFor="burl">Website URL</label>
              <input id="burl" className="input mono" value={form.websiteUrl} onChange={(e) => set("websiteUrl", e.target.value)} placeholder="https://…" />
            </div>
          </div>

          <div className="grid md:grid-cols-2 gap-4 mt-6">
            {FIELDS.map((f) => (
              <div key={f.key} className={f.key === "prohibitedPhrases" ? "md:col-span-2" : ""}>
                <label className="label" htmlFor={`f-${f.key}`}>{f.label} <span className="tnum normal-case tracking-normal">({lines(form[f.key]).length})</span></label>
                <textarea id={`f-${f.key}`} className="input mono" style={{ fontSize: 13 }} rows={4} value={form[f.key]}
                  onChange={(e) => set(f.key, e.target.value)} placeholder={"One per line…"} />
                <p className="hint">{f.help}</p>
              </div>
            ))}
          </div>

          <div className="flex flex-wrap gap-2 mt-6">
            <button type="submit" className="btn btn-primary" disabled={busy}>{busy ? <><Spinner /> Saving…</> : form.id ? "Save Changes" : "Create Brand"}</button>
            <button type="button" className="btn btn-secondary" onClick={resetNew}>New Brand</button>
          </div>
          <p className="hint mt-3">Saving updates the fact sheet used for new generations and audits. Existing drafts keep their recorded audit until regenerated or auto-fixed.</p>
        </form>
      </div>
    </div>
  );
}
