// The Worker that web/cloud/hostrelay/test-hostrelay.mjs runs in Miniflare: the share API (for /auth/dev's sessions),
// and the hosted relay's routes, plus test-only hooks: x-test-preauth / x-test-reg "deny" or a key (the per-IP limiters refuse everyone, or that key),
// x-test-limits (JSON: the object's limits for this test, merged in; with meterMs, writing a pipe's usage takes that long), x-test-accounts (HOST_RELAY_ACCOUNTS changed, for
// the Worker and the object), x-test-unbound (the relay inert), x-test-purge-before-host-insert ("admin|self ACCOUNT
// RID": the account's deletion, run to its end just before the object's next relay_token_hosts write), /__held?host=
// (the held messages an object keeps), /__stored?host= (the names of all it keeps, and "alarm" with &alarm=1), /__old?host= (stores what a release before this one did), /__sids?host= (its sockets whose attachment names a session), /__looks?host= (what each alarm of its left behind),
// /__again?host=&ms= (its last start is made that long ago), x-test-revoke-client
// ("first|second TOKENID": that token revoked, to its end at this object, while the object's first or second look at a
// connecting client's token is on its way) and /__purge?account= (the account's purge).
import { handleShare, bindPurge, disableAccount, scheduled, type D1, type ShareEnv } from "../share/server.ts";
import { handleHostRelay, purgeHostRelay, type HostRelayServerEnv } from "./server.ts";
import { HostRelay, HOST_RELAY_LIMITS } from "./relay.ts";

export class TestHostRelay extends HostRelay {
  /** when this object came to memory: another number, and it was put to sleep in between */
  born = Date.now();
  // lateOpen runs this object's first two accept alarms by hand. The system can deliver one while the
  // host is still accepting. Remember it, but don't run it until the test has seen a message through.
  stepAlarms = false;
  rang = false;
  firstPipe?: string;
  async acceptAlarm(gap: number) {
    const at = await this.ctx.storage.getAlarm();
    const clients = this.live("connect").map((w) => ({ w, a: this.att(w) }));
    const latest = clients.find(({ a }) => a.k === "connect" && a.pipe !== this.firstPipe)?.a;
    if (!this.stepAlarms || clients.length !== (gap ? 2 : 1) || latest?.k !== "connect" || !latest.taken || latest.openedAt === undefined)
      return new Response("expected a newly accepted pipe", { status: 409 });
    if (!this.rang && (at === null || at > latest.openedAt + this.L.acceptMs))
      return new Response("no alarm by the accept deadline", { status: 409 });
    await this.ctx.storage.deleteAlarm();
    this.rang = false;
    // Set the ages at the instant of the alarm. From the second alarm on, the relay schedules and
    // performs the recheck itself, on the ordinary clock. No other object's clock changes.
    const seen = Date.now() - this.L.acceptMs;
    for (const { w, a } of clients) if (a.k === "connect") this.set(w, { ...a, seen: a.pipe === this.firstPipe ? seen - gap : seen });
    this.firstPipe ??= latest.pipe;
    if (gap) this.stepAlarms = false;
    await super.alarm();
    await this.looked();
    if (this.looks.at(-1)?.seen !== seen - gap) return new Response("the older pipe did not stay open until its check", { status: 409 });
    return new Response("ok");
  }
  /** (the limits kept over a sleep, by x-test-keep: an alarm that wakes the object has them too) */
  async alarm() {
    if (this.stepAlarms) { this.rang = true; return; }
    const l = await this.ctx.storage.get<object>("test-limits");
    if (l) this.L = { ...HOST_RELAY_LIMITS, ...l };
    await super.alarm();
    await this.looked();
  }
  /** after each alarm: the time then, the next alarm, and when the open pipe looked at longest ago was (/__looks) */
  looks: { now: number; alarm: number | null; seen: number | null }[] = [];
  async looked() {
    const seen = this.live("connect").flatMap((w) => { const a = this.att(w) as { state: string; seen?: number }; return a.state === "open" ? [a.seen ?? 0] : []; });
    this.looks.push({ now: Date.now(), alarm: await this.ctx.storage.getAlarm(), seen: seen.length ? Math.min(...seen) : null });
  }
  meter(account: string, up: number, down: number) {
    super.meter(account, up, down);
    const ms = (this.L as { meterMs?: number }).meterMs;
    if (ms) this.metering.add(new Promise((r) => setTimeout(r, ms)));
  }
  async fetch(req: Request): Promise<Response> {
    if (new URL(req.url).pathname === "/__acceptAlarm") return this.acceptAlarm(Number(req.headers.get("x-ms")));
    // (/__held: how many held messages the object keeps in its storage)
    if (new URL(req.url).pathname === "/__held") return new Response(String((await this.ctx.storage.list({ prefix: "h:" })).size));
    // (/__stored: the names of all it keeps in its storage)
    if (new URL(req.url).pathname === "/__stored") return new Response([...(await this.ctx.storage.list()).keys(), ...(req.headers.get("x-alarm") && (await this.ctx.storage.getAlarm()) !== null ? ["alarm"] : [])].join());
    if (new URL(req.url).pathname === "/__old") { await this.ctx.storage.put("id", req.headers.get("x-hr-id")); return new Response("ok"); }
    if (new URL(req.url).pathname === "/__sids") return new Response(String(this.ctx.getWebSockets().filter((w) => (this.att(w) as { sid?: string }).sid !== undefined).length));
    if (new URL(req.url).pathname === "/__born") return new Response(String(this.born));
    if (new URL(req.url).pathname === "/__looks") return Response.json(this.looks);
    // (/__again: when this object last started again is `ms` ago from now on; "no" if it isn't stored)
    if (new URL(req.url).pathname === "/__again") {
      if ((await this.ctx.storage.get("again")) === undefined) return new Response("no");
      await this.ctx.storage.put("again", Date.now() - Number(req.headers.get("x-ms")));
      return new Response("ok");
    }
    // (x-test-sign-out: a browser's session gone between the Worker's look at it and the object's last one)
    const so = req.headers.get("x-test-sign-out");
    if (so) await (this.env as unknown as { SHARE_DB: D1 }).SHARE_DB.prepare("DELETE FROM sessions WHERE token_hash = ?1").bind(so).run();
    const rc = req.headers.get("x-test-revoke-client");
    if (rc) {
      const [when, token] = rc.split(" ");
      const env = this.env as unknown as ShareEnv & { SHARE_DB: D1 };
      const db = env.SHARE_DB;
      const self = this as unknown as { env: object };
      const sees = (sql: string, a: unknown[]) => (when === "first" ? /FROM relay_tokens WHERE hash = /.test(sql) : /FROM relay_tokens WHERE id = /.test(sql) && a[0] === token);
      self.env = { ...env, SHARE_DB: { batch: (st: Parameters<D1["batch"]>[0]) => db.batch(st), prepare(sql: string) {
        const st = db.prepare(sql);
        return { bind: (...a: unknown[]) => { const b = st.bind(...a); return { all: () => b.all(), run: () => b.run(), first: async () => {
          const r = await b.first();
          if (!sees(sql, a)) return r;
          self.env = env;
          await db.prepare("UPDATE relay_tokens SET revoked = 1 WHERE id = ?1").bind(token).run();
          await hook.revoked(token);
          return r;
        } }; } } as unknown as ReturnType<D1["prepare"]>;
      } } };
      const hook = this;
    }
    const l = req.headers.get("x-test-limits");
    if (l) {
      const { stepAlarms, ...limits } = JSON.parse(l);
      this.stepAlarms = !!stepAlarms;
      this.L = { ...HOST_RELAY_LIMITS, ...limits };
    }
    if (l && req.headers.get("x-test-keep")) await this.ctx.storage.put("test-limits", JSON.parse(l));
    // (x-test-accounts: HOST_RELAY_ACCOUNTS as changed by a deploy, for this object from now on)
    const acc = req.headers.get("x-test-accounts");
    if (acc !== null) (this as unknown as { env: object }).env = { ...this.env, HOST_RELAY_ACCOUNTS: acc };
    // (x-test-purge-before-host-insert: a registration paused between its admission lookup and its relay_token_hosts
    // write, while the account's deletion (an admin's or its own) runs to its end; then the write goes on, once)
    const purge = req.headers.get("x-test-purge-before-host-insert");
    if (purge) {
      const [kind, account, rid] = purge.split(" ");
      const env = this.env as unknown as ShareEnv & { SHARE_DB: D1 };
      const db = env.SHARE_DB;
      const self = this as unknown as { env: object };
      self.env = { ...env, SHARE_DB: { batch: (st: Parameters<D1["batch"]>[0]) => db.batch(st), prepare(sql: string) {
        const st = db.prepare(sql);
        if (!sql.includes("INTO relay_token_hosts")) return st;
        return { bind: (...a: unknown[]) => { const b = st.bind(...a); return { first: () => b.first(), all: () => b.all(), run: async () => {
          self.env = env;
          await bindPurge(env, account, rid, kind === "self" ? "self" : "admin");
          await scheduled(env);
          return b.run();
        } }; } } as unknown as ReturnType<D1["prepare"]>;
      } } };
    }
    return super.fetch(req);
  }
}

let arrived = 0;
const waiting: (() => void)[] = [];

export default {
  async fetch(req: Request, env: HostRelayServerEnv, ctx: { waitUntil(p: Promise<unknown>): void }) {
    const url = new URL(req.url);
    if (["/__held", "/__sids", "/__stored", "/__old", "/__born", "/__looks", "/__acceptAlarm", "/__again"].includes(url.pathname)) { const id = url.searchParams.get("host") ?? ""; return env.HOST_RELAY!.get(env.HOST_RELAY!.idFromName(id)).fetch(`https://relay${url.pathname}`, { headers: { "x-hr-id": id, ...(url.searchParams.get("alarm") ? { "x-alarm": "1" } : {}), "x-ms": url.searchParams.get("ms") ?? "0" } }); }
    if (url.pathname === "/__purge") { await purgeHostRelay(env as ShareEnv, url.searchParams.get("account") ?? ""); return new Response("ok"); }
    if (url.pathname === "/__disable") { await disableAccount(env as ShareEnv, url.searchParams.get("account") ?? ""); return new Response("ok"); }
    let e: HostRelayServerEnv = {
      ...env,
      HOST_RELAY_PREAUTH: { limit: async ({ key }) => ({ success: !["deny", key].includes(req.headers.get("x-test-preauth") ?? "") }) },
      HOST_RELAY_REG: { limit: async ({ key }) => ({ success: !["deny", key].includes(req.headers.get("x-test-reg") ?? "") }) },
    };
    // (x-test-workos: the site's sign-in as deployed, whose "sign out everywhere" this is; /auth/dev's sessions count too)
    // ("keys": with its settings, and keys that open no refresh token here, so a session due for a check is refused; else
    // WorkOS can't be asked)
    if (req.headers.get("x-test-workos")) e = { ...e, AUTH_PROVIDER: "workos", ...(req.headers.get("x-test-workos") === "keys" ? { AUTH_ENV: "test", AUTH_ORIGIN: "https://site.test", WORKOS_CLIENT_ID: "client", WORKOS_ISSUER: "https://issuer.test", WORKOS_API_KEY: "key", WORKOS_API: "https://workos.test", REFRESH_KEYS: `v1:${btoa("k".repeat(32))}` } : {}) };
    if (req.headers.get("x-test-unbound")) e = { ...e, HOST_RELAY: undefined };
    // (x-test-purge-before-insert: ACCOUNT: the account's deletion completes (its sessions gone, its relay rows purged)
    // just before a relay token's insert runs, as a create overlapping a purge would see it)
    // (x-test-insert-barrier: N: a relay token's insert waits until N requests have reached theirs, so two creates'
    // checks both run before either inserts)
    const purgeFor = req.headers.get("x-test-purge-before-insert");
    const barrier = Number(req.headers.get("x-test-insert-barrier") ?? "0");
    if ((purgeFor || barrier) && env.SHARE_DB) {
      const db = env.SHARE_DB;
      const hook = async () => {
        if (barrier) { arrived++; if (arrived >= barrier) { for (const w of waiting.splice(0)) w(); } else await new Promise<void>((r) => waiting.push(r)); }
        if (purgeFor) { await db.prepare("DELETE FROM sessions WHERE account_id = ?1").bind(purgeFor).run(); await purgeHostRelay(env as ShareEnv, purgeFor); }
      };
      e = { ...e, SHARE_DB: { batch: (st: unknown[]) => db.batch(st as never), prepare(sql: string) {
        const st = db.prepare(sql);
        if (!sql.trimStart().startsWith("INSERT INTO relay_tokens")) return st;
        return { bind: (...a: unknown[]) => { const b = st.bind(...a); return { run: async () => { await hook(); return b.run(); }, first: (...x: unknown[]) => (b.first as (...y: unknown[]) => unknown)(...x), all: () => b.all() }; } } as unknown as ReturnType<typeof db.prepare>;
      } } as typeof db };
    }
    const accounts = req.headers.get("x-test-accounts");
    if (accounts !== null) e = { ...e, HOST_RELAY_ACCOUNTS: accounts };
    // (the limits and accounts for this test reach the object as headers the Worker passes on: wrap the namespace's fetch)
    const limits = req.headers.get("x-test-limits");
    const purgeAt = req.headers.get("x-test-purge-before-host-insert");
    const revokeAt = req.headers.get("x-test-revoke-client");
    const kept = Object.fromEntries(["x-test-keep", "x-test-sign-out"].flatMap((k) => { const v = req.headers.get(k); return v ? [[k, v]] : []; }));
    const pass: Record<string, string> = { ...kept, ...(limits ? { "x-test-limits": limits } : {}), ...(accounts !== null ? { "x-test-accounts": accounts } : {}), ...(purgeAt ? { "x-test-purge-before-host-insert": purgeAt } : {}), ...(revokeAt ? { "x-test-revoke-client": revokeAt } : {}) };
    if (Object.keys(pass).length && e.HOST_RELAY) {
      const ns = e.HOST_RELAY;
      e = { ...e, HOST_RELAY: { idFromName: (n: string) => ns.idFromName(n), get: (id: DurableObjectId) => { const stub = ns.get(id); return { fetch: (u: string, init?: RequestInit) => stub.fetch(u, { ...init, headers: { ...(init?.headers as Record<string, string>), ...pass } }) }; } } as unknown as DurableObjectNamespace };
    }
    const r = await handleHostRelay(req, e, ctx);
    if (r) return r;
    const s = await handleShare(req, e, ctx);
    return s ?? new Response("not found", { status: 404 });
  },
};
