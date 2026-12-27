// The Worker that web/cloud/remote/test-remote.mjs runs in Miniflare: the site's order (the old routes, then the share
// API), plus test-only hooks: /__purge (purgeRemotes), /__bindpurge and /__scheduled (web/share's own purge, to its
// end), /__relay/<op>?remote= and /__account/<op>?account= (one object), and x-test-fail: "schema" (the database without
// the remotes' tables), "operational" (their DELETEs fail) or "relay" (a computer's object can't be reached).
import { handleShare, bindPurge, scheduled, type ShareEnv } from "../share/server.ts";
import { handleRemote, purgeRemotes, type RemoteEnv } from "./server.ts";
import { RemoteRelay } from "./relay.ts";
import { RemoteAccount } from "./account.ts";
export { RemoteAccount };

/** The relay, plus what an earlier version left in an object: /__open (a connection it accepted), /__store (its stored
 * state and an alarm), /__alarm (run now) and /__state. */
export class TestRemoteRelay extends RemoteRelay {
  async fetch(req: Request): Promise<Response> {
    const p = new URL(req.url).pathname, s = this.ctx.storage;
    if (p === "/__open") {
      const { 0: client, 1: server } = new WebSocketPair();
      this.ctx.acceptWebSocket(server);
      return new Response(null, { status: 101, webSocket: client });
    }
    if (p === "/__store") {
      await s.put("lease:runner", { left: 5 });
      await s.setAlarm(Date.now() + 3600e3);
      return Response.json({ ok: true });
    }
    if (p === "/__alarm") return Response.json({ ok: (await this.alarm()) === undefined });
    if (p === "/__state") return Response.json({ stored: Object.fromEntries(await s.list()), alarm: await s.getAlarm() });
    return super.fetch(req);
  }
}

type Env = RemoteEnv & { REMOTE_ACCOUNT: DurableObjectNamespace };
type DB = NonNullable<ShareEnv["SHARE_DB"]>;
function failingDb(db: DB, fail: string): DB {
  const failing = { failing: true };
  return new Proxy(db, {
    get(target, prop) {
      if (prop === "prepare")
        return (sql: string) => {
          if (sql.startsWith("DELETE FROM remotes ")) return { bind: () => failing };
          if (fail === "schema" && sql.includes("FROM sqlite_master")) return { first: async () => null, bind: () => ({ first: async () => null }) };
          return target.prepare(sql);
        };
      if (prop === "batch")
        return async (stmts: unknown[]) => {
          if (stmts.includes(failing))
            throw new Error(fail === "schema" ? "D1_ERROR: no such table: remotes: SQLITE_ERROR" : "D1_ERROR: Network connection lost.");
          return target.batch(stmts as Parameters<DB["batch"]>[0]);
        };
      const v = (target as unknown as Record<string | symbol, unknown>)[prop];
      return typeof v === "function" ? v.bind(target) : v;
    },
  });
}

export default {
  async fetch(req: Request, env: Env, ctx: { waitUntil(p: Promise<unknown>): void }) {
    const url = new URL(req.url), q = url.searchParams, fail = req.headers.get("x-test-fail");
    let e: ShareEnv = env;
    if (fail === "schema" || fail === "operational") e = { ...env, SHARE_DB: failingDb(env.SHARE_DB!, fail) };
    if (fail === "relay") e = { ...env, REMOTE_RELAY: { idFromName: (n: string) => n, get: () => ({ fetch: async () => new Response("down", { status: 503 }) }) } } as unknown as ShareEnv;
    const m = /^\/__(relay|account)(\/\w+)$/.exec(url.pathname);
    if (m) {
      const ns = m[1] === "relay" ? env.REMOTE_RELAY! : env.REMOTE_ACCOUNT;
      return ns.get(ns.idFromName(q.get(m[1] === "relay" ? "remote" : "account")!)).fetch(new Request("https://object" + m[2], req));
    }
    if (url.pathname === "/__purge") {
      try {
        await purgeRemotes(e, q.get("account")!);
        return Response.json({ ok: true });
      } catch (x) {
        return Response.json({ ok: false, error: String((x as Error).message) }, { status: 500 });
      }
    }
    if (url.pathname === "/__bindpurge") return Response.json({ r: await bindPurge(e, q.get("account")!, q.get("rid")!, "admin") });
    if (url.pathname === "/__scheduled") return await scheduled(e), Response.json({ ok: true });
    return handleRemote(req) ?? (await handleShare(req, e, ctx)) ?? new Response("not found", { status: 404 });
  },
};
