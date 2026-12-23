// The Worker that web/cloud/site/src/test-active.mjs runs in Miniflare (active-users plan r2 §5.2, r3 §F): /api/active, the
// admin page and the share API, as the site Worker routes them, plus test-only routes under /__test/ (this entry
// only; the production entry, ./index.ts, has none of them).
import { handleActive, type ActiveEnv } from "./active.ts";
import { handleAdmin, setAdminClock } from "./admin/server.ts";
import { handleShare, holdTouch, scheduled, setTouchClock, type ShareEnv } from "../../share/server.ts";

// (T-B4: every console call in this isolate, by method; the handler must make none)
const logged: string[] = [];
for (const m of ["log", "info", "warn", "error", "debug", "trace"] as const) {
  (console as unknown as Record<string, unknown>)[m] = (...a: unknown[]) => { logged.push(m + ": " + a.map(String).join(" ").slice(0, 200)); };
}
// (T-B5: the endpoint's D1, failing or slowed on batch(), as told; T-B7: "readfail", every statement failing at prepare(),
// so the session read itself fails)
let d1Mode: "ok" | "fail" | "delay" | "readfail" = "ok";
// (T-B1.stream: the bytes the handler pulled from /api/active's body, counted here, in the Worker)
let pulled = 0;
// (T-V1.audit, r1h G-2: the view's audit rows when the page is about to render)
let beforeRender: { view: string; rows: number } | null = null;
function wrapD1(db: NonNullable<ShareEnv["SHARE_DB"]>): NonNullable<ShareEnv["SHARE_DB"]> {
  return new Proxy(db, {
    get(target, prop, recv) {
      if (d1Mode === "readfail" && (prop === "prepare" || prop === "batch" || prop === "exec")) return () => { throw new Error("D1 failed (test, every statement)"); };
      if (prop === "batch") return async (stmts: unknown[]) => {
        if (d1Mode === "fail") throw new Error("D1 failed (test)");
        if (d1Mode === "delay") await new Promise((r) => setTimeout(r, 1500));
        return (target as unknown as { batch(s: unknown[]): Promise<unknown> }).batch(stmts);
      };
      const v = Reflect.get(target, prop, recv);
      return typeof v === "function" ? v.bind(target) : v;
    },
  });
}

export default {
  async fetch(req: Request, env: ActiveEnv, ctx: { waitUntil(p: Promise<unknown>): void }) {
    const url = new URL(req.url);
    if (url.pathname.startsWith("/__test/")) {
      const what = url.pathname.slice(8);
      if (what === "clock") {
        const t = url.searchParams.get("t");
        // (the review's pitfall 29: a pinned instant only; "real" is refused, so no case can read the real clock)
        if (t === "real" || !Number.isFinite(Number(t))) return Response.json({ ok: false }, { status: 400 });
        { const s = Number(t); setAdminClock(() => s); setTouchClock(() => s * 1000); }
        return Response.json({ ok: true });
      }
      if (what === "hold") { holdTouch(url.searchParams.get("on") === "1"); return Response.json({ ok: true }); }
      if (what === "d1") { d1Mode = (url.searchParams.get("mode") as typeof d1Mode) ?? "ok"; return Response.json({ ok: true }); }
      if (what === "pulled") { const n = pulled; pulled = 0; return Response.json({ pulled: n }); }
      if (what === "render") { const b = beforeRender; beforeRender = null; return Response.json(b); }
      if (what === "console") return Response.json(logged.splice(0));
      if (what === "scheduled") { await scheduled(env); return Response.json({ ok: true }); }
      return new Response("no such test route", { status: 404 });
    }
    let areq = req;
    if (url.pathname === "/api/active" && req.body) {
      const src = req.body.getReader();
      const counted = new ReadableStream<Uint8Array>({
        async pull(ctl) { const { done, value } = await src.read(); if (done) return ctl.close(); pulled += value.byteLength; ctl.enqueue(value); },
        cancel(r) { return src.cancel(r); },
      });
      areq = new Request(req.url, { method: req.method, headers: req.headers, body: counted, duplex: "half", cf: (req as { cf?: unknown }).cf } as RequestInit);
    }
    // (work the handler leaves for after its answer is done before the answer goes out here, so a case that reads the
    // rows next never races it, whatever a control moved there (K-12).  Not with D1 delayed: T-B5 checks just that order)
    const later: Promise<unknown>[] = [], hold = d1Mode !== "delay";
    const active = await handleActive(areq, env.SHARE_DB ? { ...env, SHARE_DB: wrapD1(env.SHARE_DB) } : env, { waitUntil(p: Promise<unknown>) { later.push(p); ctx.waitUntil(p); } });
    if (active) { if (hold) await Promise.allSettled(later); return active; }
    const admin = await handleAdmin(req, env, ctx, {
      build: "test-build",
      hooks: { beforeRender: async (view) => { const r = await env.SHARE_DB!.prepare("SELECT COUNT(*) AS n FROM admin_views WHERE view = ?1").bind(view).first<{ n: number }>().catch(() => null); beforeRender = { view, rows: r?.n ?? -1 }; } },
    });
    if (admin) return admin;
    return (await handleShare(req, env, ctx)) ?? new Response("not the API", { status: 404 });
  },
  async scheduled(_e: unknown, env: ShareEnv) {
    await scheduled(env);
  },
};
