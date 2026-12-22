// The Worker that web/cloud/site/src/admin/test-admin.mjs runs in Miniflare (admin-visibility-plan r1h §7): the admin page,
// then the share API, as the site Worker routes them, plus test-only routes under /__test/ (this entry only; the
// production entry, ../index.ts, has none of them).
import { handleAdmin, setAdminClock } from "./server.ts";
import { handleShare, holdTouch, scheduled, sessionOf, setTouchClock, touchStats, type ShareEnv } from "../../../share/server.ts";

let beforeRender: { view: string; rows: number } | null = null;

export default {
  async fetch(req: Request, env: ShareEnv, ctx: { waitUntil(p: Promise<unknown>): void }) {
    const url = new URL(req.url);
    if (url.pathname.startsWith("/__test/")) {
      const what = url.pathname.slice(8);
      // (one clock for both: the admin page's seconds and last_active's milliseconds; "real" puts both back)
      if (what === "clock") {
        const t = url.searchParams.get("t");
        if (t === "real") { setAdminClock(() => Math.floor(Date.now() / 1000)); setTouchClock(() => Date.now()); }
        else { const s = Number(t); setAdminClock(() => s); setTouchClock(() => s * 1000); }
        return Response.json({ ok: true });
      }
      if (what === "hold") { holdTouch(url.searchParams.get("on") === "1"); return Response.json({ ok: true }); }
      if (what === "stats") return Response.json({ ...touchStats, beforeRender });
      if (what === "reset") { touchStats.changes = 0; touchStats.failed = 0; beforeRender = null; return Response.json({ ok: true }); }
      // (the sync path's authentication, sessionOf with ctx, as handleSync calls it: T6's second write path)
      if (what === "sessionOf") return Response.json(await sessionOf(req, env, ctx));
      if (what === "scheduled") { await scheduled(env); return Response.json({ ok: true }); }
      return new Response("no such test route", { status: 404 });
    }
    const admin = await handleAdmin(req, env, ctx, {
      build: "test-build",
      hooks: {
        // (T4, G-2: what admin_views holds when the page is about to render)
        beforeRender: async (view) => {
          // (a failing read here, admin_views renamed away by T4, is the test's to see, not the page's)
          const r = await env.SHARE_DB!.prepare("SELECT COUNT(*) AS n FROM admin_views WHERE view = ?1").bind(view).first<{ n: number }>().catch(() => null);
          beforeRender = { view, rows: r?.n ?? -1 };
        },
      },
    });
    if (admin) return admin;
    return (await handleShare(req, env, ctx)) ?? new Response("not the API", { status: 404 });
  },
  async scheduled(_e: unknown, env: ShareEnv) {
    await scheduled(env);
  },
};
