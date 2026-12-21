// The Worker that web/cloud/hostrelay/test-hostrelay.mjs runs in Miniflare: the share API (for /auth/dev's sessions),
// and the hosted relay's routes, plus test-only hooks: x-test-preauth / x-test-reg "deny" (the per-IP limiters refuse),
// x-test-limits (JSON: the object's limits for this test, merged in), x-test-unbound (the relay inert), /__held?host=
// (the held messages an object keeps) and /__purge?account= (the account's purge).
import { handleShare, type ShareEnv } from "../share/server.ts";
import { handleHostRelay, purgeHostRelay, type HostRelayServerEnv } from "./server.ts";
import { HostRelay, HOST_RELAY_LIMITS } from "./relay.ts";

export class TestHostRelay extends HostRelay {
  async fetch(req: Request): Promise<Response> {
    // (/__held: how many held messages the object keeps in its storage)
    if (new URL(req.url).pathname === "/__held") return new Response(String((await this.ctx.storage.list({ prefix: "h:" })).size));
    const l = req.headers.get("x-test-limits");
    if (l) this.L = { ...HOST_RELAY_LIMITS, ...JSON.parse(l) };
    return super.fetch(req);
  }
}

export default {
  async fetch(req: Request, env: HostRelayServerEnv, ctx: { waitUntil(p: Promise<unknown>): void }) {
    const url = new URL(req.url);
    if (url.pathname === "/__held") { const id = url.searchParams.get("host") ?? ""; return env.HOST_RELAY!.get(env.HOST_RELAY!.idFromName(id)).fetch("https://relay/__held", { headers: { "x-hr-id": id } }); }
    if (url.pathname === "/__purge") { await purgeHostRelay(env as ShareEnv, url.searchParams.get("account") ?? ""); return new Response("ok"); }
    let e: HostRelayServerEnv = {
      ...env,
      HOST_RELAY_PREAUTH: { limit: async () => ({ success: req.headers.get("x-test-preauth") !== "deny" }) },
      HOST_RELAY_REG: { limit: async () => ({ success: req.headers.get("x-test-reg") !== "deny" }) },
    };
    if (req.headers.get("x-test-unbound")) e = { ...e, HOST_RELAY: undefined };
    // (the limits for this test reach the object as a header the Worker passes on: wrap the namespace's fetch)
    const limits = req.headers.get("x-test-limits");
    if (limits && e.HOST_RELAY) {
      const ns = e.HOST_RELAY;
      e = { ...e, HOST_RELAY: { idFromName: (n: string) => ns.idFromName(n), get: (id: DurableObjectId) => { const stub = ns.get(id); return { fetch: (u: string, init?: RequestInit) => stub.fetch(u, { ...init, headers: { ...(init?.headers as Record<string, string>), "x-test-limits": limits } }) }; } } as unknown as DurableObjectNamespace };
    }
    const r = await handleHostRelay(req, e, ctx);
    if (r) return r;
    const s = await handleShare(req, e, ctx);
    return s ?? new Response("not found", { status: 404 });
  },
};
