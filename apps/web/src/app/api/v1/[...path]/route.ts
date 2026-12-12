import { NextResponse } from "next/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const BASE = (process.env.API_INTERNAL_URL || "http://localhost:4000").replace(/\/$/, "");

async function proxy(req: Request, ctx: { params: { path: string[] } }) {
  const url = new URL(req.url);
  const path = ctx.params.path.map(decodeURIComponent).join("/");
  const qs = url.search;
  const headers = new Headers();
  const ct = req.headers.get("content-type");
  if (ct) headers.set("content-type", ct);
  const cookie = req.headers.get("cookie");
  if (cookie) headers.set("cookie", cookie);
  const accept = req.headers.get("accept");
  if (accept) headers.set("accept", accept);

  let body: string | undefined;
  if (!["GET", "HEAD"].includes(req.method)) {
    body = await req.text();
    if (!body) body = undefined;
  }
  let upstream: Response;
  try {
    upstream = await fetch(`${BASE}/api/v1/${path}${qs}`, {
      method: req.method, headers, body, redirect: "manual",
    });
  } catch {
    return NextResponse.json(
      { error: { code: "UPSTREAM_UNREACHABLE", message: `API unreachable at ${BASE}. Is the API running?` } },
      { status: 502 },
    );
  }
  const text = await upstream.text();
  const outHeaders = new Headers();
  const upCt = upstream.headers.get("content-type");
  if (upCt) outHeaders.set("content-type", upCt);
  const getSetCookie = (upstream.headers as unknown as { getSetCookie?: () => string[] }).getSetCookie;
  const setCookies = getSetCookie ? getSetCookie.call(upstream.headers) : [];
  if (setCookies.length) setCookies.forEach((c) => outHeaders.append("set-cookie", c));
  else { const sc = upstream.headers.get("set-cookie"); if (sc) outHeaders.set("set-cookie", sc); }
  return new NextResponse(text || null, { status: upstream.status, headers: outHeaders });
}

export const GET = proxy;
export const POST = proxy;
export const PUT = proxy;
export const PATCH = proxy;
export const DELETE = proxy;
