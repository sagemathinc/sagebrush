// The hosted relay's routes (relay.ts is its Durable Object), on the site's own origin, so a browser on the site
// reaches it with its session and the page's CSP needs no other origin:
//   GET  /relay/v1/host?host=I              (WebSocket) a host's control socket, to HostRelay I
//   GET  /relay/v1/accept?pipe=P&host=I     (WebSocket) the host's side of pipe P
//   GET  /relay/v1/connect?host=I           (WebSocket) a client's side: a browser on this site by its session (same
//                                           origin, signed in), a terminal or app client by a relay token
//   POST /api/relay/v1/tokens               {label} -> {id, token}: a new relay token (the token shown only here)
//   GET  /api/relay/v1/tokens               -> {tokens: [{id, label, created, last_used, last_host, revoked, one_host, bound_host,
//        signed_in, browser}]} (the last two: by which sign-in it was made, when that began and what browser it said it was; null:
//        made before that was kept)
//   POST /api/relay/v1/tokens/revoke        {id} -> {ok}: it admits nothing from now on, and every host it admitted ends
//   POST /api/relay/v1/keys                 {account, pub, until, sig, label} -> {id}: this key, of an agent outside (host/docs/
//                                           outside.md), is let in as the account's, with no token. sig: the key's own, over
//                                           joinText(this relay's origin, until), from the link its program printed.
//                                           account: whom the page means; another one's session is refused
//                                           (both, a new token and a new key: only after a sign-in confirmed in the last
//                                           minutes, else 401 fresh_auth_required (../auth/fresh.ts), and nothing is made)
//   GET  /api/relay/v1/keys                 -> {account, keys: [{id, label, created, last_used, signed_in, browser}]}
//   POST /api/relay/v1/keys/remove          {id} -> {ok}: gone, and all it has open ends
//   POST /api/relay/v1/chain                {from, head?} -> {chain: 1, same: true} | {chain: 1, account, aud, base, from, entries,
//                                           head}: a host asks, with its relay token (Authorization: Bearer), for the key chain of
//                                           that token's account, from entry `from`, to see which browsers were removed
//                                           (host/src/link/account-chain.ts). The chain is signed by the account's browsers and has
//                                           no secret in it: names and public keys. 404 where there are no key chains. The host takes
//                                           no answer, and any but these, as "not known now", never as "nobody was removed"
// The token routes are the site's: signed in, same origin, an allowed account (HOST_RELAY_ACCOUNTS). Another one gets a 403,
// with "invitation": true where accounts are let in by being listed (the page then says so).
// A host's relay URL is this site's origin plus /relay (wss://dev.sagebrush.space/relay); hosts sign for the origin
// (host/src/relay/wire.ts relayOrigin), so a signature made for another relay fails here.
// Inert, 404, until bound: HOST_RELAY (the Durable Object), SHARE_DB and HOST_RELAY_ACCOUNTS; bound without migration
// 0023, the token routes answer 503 and no socket is admitted. Sockets
// are limited per IP (an IPv6 address by its /64) by HOST_RELAY_PREAUTH (opens per minute) and registrations by HOST_RELAY_REG, when bound.
// It logs nothing about a socket: no token, no address, no payload.
import { idOf, joinText, relayOrigin, ID_RE, PIPE_RE, unb64u, verifySig } from "../../../host/src/relay/wire.ts";
import { sourceOf } from "../share/source.ts";
import { freshCovers, freshRefusal } from "../auth/fresh.ts";
import { accountHash, sessionResult, type Ctx, type D1, type ShareEnv } from "../share/server.ts";
import { chainsOn, type MyFilesEnv } from "../sync/my-files-on.ts";
import type { Result } from "../../sync-protocol/protocol.ts";
import { accountAllowed, browserOf, byInvitation, KEY_ID, keyHash, keyId, MAX_KEYS, MAX_REVOKED, MAX_TOKENS, newToken, PRUNE_HOSTS, PRUNE_TOKENS, tokenAccount, tokenHash, type HostRelayEnv } from "./tokens.ts";

type Limiter = { limit(o: { key: string }): Promise<{ success: boolean }> };
export interface HostRelayServerEnv extends ShareEnv, HostRelayEnv {
  /** the HostRelay Durable Object (relay.ts), one per host id */
  HOST_RELAY?: DurableObjectNamespace;
  /** WebSocket opens per IP per minute */
  HOST_RELAY_PREAUTH?: Limiter;
  /** host registrations per IP per minute */
  HOST_RELAY_REG?: Limiter;
}

const NOSNIFF = { "x-content-type-options": "nosniff" } as const;
const json = (v: unknown, status = 200) => new Response(JSON.stringify(v), { status, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", ...NOSNIFF } });
const err = (status: number, error: string) => json({ error }, status);
const sameSite = (req: Request) => req.headers.get("origin") === new URL(req.url).origin;
const isUpgrade = (req: Request) => req.headers.get("upgrade")?.toLowerCase() === "websocket";

const bound = (env: HostRelayServerEnv) => !!(env.HOST_RELAY && env.SHARE_DB && env.HOST_RELAY_ACCOUNTS !== undefined && env.HOST_RELAY_SELF?.on !== false);

async function signedIn(req: Request, env: HostRelayServerEnv, ctx: Ctx) {
  const r = await sessionResult(req, env, ctx);
  return r.kind === "ok" ? r : r.kind === "unavailable" ? "unavailable" : null;
}

/** The hosted relay's and its tokens' routes, or null when the request isn't one of them (or they aren't bound). */
export async function handleHostRelay(req: Request, env: HostRelayServerEnv, ctx: Ctx): Promise<Response | null> {
  const url = new URL(req.url);
  const p = url.pathname;
  if (!p.startsWith("/relay/v1/") && !p.startsWith("/api/relay/v1/")) return null;
  if (!bound(env)) return null;
  if (p.startsWith("/relay/v1/")) return socket(req, env, ctx, url);
  try { return p === "/api/relay/v1/chain" ? await chain(req, env) : await tokens(req, env, ctx, url); }
  // (the relay is bound, but its tables aren't there yet: migration 0023 or 0031 not applied to this site's database.  The
  // sockets need no such line: relay.ts admits nobody when a token can't be looked up)
  catch (e) { if (/no such table: relay_|(no such column|has no column named):? (one_host|bound_host|signs)/i.test(String((e as Error)?.message))) return err(503, "the relay isn't ready on this site yet"); throw e; }
}

async function socket(req: Request, env: HostRelayServerEnv, ctx: Ctx, url: URL): Promise<Response> {
  if (!isUpgrade(req)) return err(426, "a WebSocket upgrade");
  const leg = url.pathname.slice("/relay/v1/".length);
  const id = url.searchParams.get("host") ?? "";
  if (!["host", "accept", "connect"].includes(leg) || !ID_RE.test(id)) return err(404, "not found");
  if (leg === "accept" && !PIPE_RE.test(url.searchParams.get("pipe") ?? "")) return err(404, "not found");
  // (an IPv6 client by its /64, as one connection is given: it can use any address in it)
  const ip = sourceOf(req.headers.get("cf-connecting-ip"));
  if (env.HOST_RELAY_PREAUTH && !(await env.HOST_RELAY_PREAUTH.limit({ key: ip })).success) return err(429, "too many connections");
  if (leg === "host" && env.HOST_RELAY_REG && !(await env.HOST_RELAY_REG.limit({ key: ip })).success) return err(429, "too many registrations");
  // (only headers set here reach the object: a client's own x-hr-* are never copied)
  const headers: Record<string, string> = { upgrade: "websocket", "x-hr-id": id, "x-hr-origin": relayOrigin(url.origin), "x-hr-ip": ip };
  if (leg === "connect" && sameSite(req)) {
    // (a browser on this site: its session, when it has one; one without, or another site's page, says connect
    // with a relay token like any other client)
    const s = await signedIn(req, env, ctx);
    if (s === "unavailable") return err(503, "sign-in can't be checked right now; try again soon");
    if (s && accountAllowed(env, s.id)) {
      headers["x-hr-account"] = s.id;
      // (which session it was, by its token's hash: the pipe ends with it)
      headers["x-hr-session"] = s.session;
    }
  }
  const q = leg === "accept" ? `?pipe=${url.searchParams.get("pipe")}` : "";
  return env.HOST_RELAY!.get(env.HOST_RELAY!.idFromName(id)).fetch(`https://relay/${leg}${q}`, { headers });
}

type Chain = { account: string; aud: string; base: number; from: number; entries: string[]; head: { seq: number; hash: string } | null };
async function chain(req: Request, env: HostRelayServerEnv): Promise<Response> {
  const ns = env.SYNC_ACCOUNT as unknown as { idFromName(n: string): unknown; get(id: unknown): { e2eChain(a: { account: string; from: number }): Promise<Result<Chain>> } } | undefined;
  if (!ns || !chainsOn(env as unknown as MyFilesEnv)) return err(404, "not found");
  if (req.method !== "POST") return err(405, "method not allowed");
  // (counted apart from the registrations: a host that asks doesn't use up what it registers with. A good token by itself, and
  // only one that isn't by the address: a neighbour behind the same one can't keep a host from its answer)
  const token = /^Bearer (\S+)$/.exec(req.headers.get("authorization") ?? "")?.[1], who = await tokenAccount(env, token);
  const by = who ? `chain token ${await tokenHash(token!)}` : `chain ${sourceOf(req.headers.get("cf-connecting-ip"))}`;
  if (env.HOST_RELAY_REG && !(await env.HOST_RELAY_REG.limit({ key: by })).success) return err(429, "too many requests");
  if (!who) return err(401, "not a relay token that's good here");
  let b: { from?: unknown; head?: unknown };
  try { b = await req.json(); } catch { return err(400, "invalid_request"); }
  const from = b?.from, head = b?.head;
  if (typeof from !== "number" || !Number.isSafeInteger(from) || from < 0 || (head !== undefined && typeof head !== "string")) return err(400, "invalid_request");
  const its = ns.get(ns.idFromName("acct:" + (await accountHash(who.account))));
  const ask = async (from: number) => {
    const r = await its.e2eChain({ account: who.account, from });
    if (!("error" in r)) return r.ok;
    // (an account that can have no key chain here is as a site without them; anything else is no answer)
    return err(r.error.code === "forbidden" || r.error.code === "conflict" ? 404 : 503, "not now");
  };
  if (head !== undefined) {
    // (from past its end: the head alone)
    const end = await ask(Number.MAX_SAFE_INTEGER);
    if (end instanceof Response) return end;
    if (end.head?.hash === head) return json({ chain: 1, same: true });
  }
  const c = await ask(from);
  return c instanceof Response ? c : json({ chain: 1, account: c.account, aud: c.aud, base: c.base, from: c.from, entries: c.entries, head: c.head });
}

async function tokens(req: Request, env: HostRelayServerEnv, ctx: Ctx, url: URL): Promise<Response> {
  const db = env.SHARE_DB!;
  const s = await signedIn(req, env, ctx);
  if (s === "unavailable") return err(503, "sign-in can't be checked right now; try again soon");
  if (!s) {
    // The sign-in prompt can describe the site's invitation policy before someone creates an account.
    if (req.method === "GET" && url.pathname === "/api/relay/v1/tokens" && byInvitation(env)) return json({ error: "not signed in", invitation: true }, 401);
    return err(401, "not signed in");
  }
  if (!accountAllowed(env, s.id)) return json({ error: "the relay isn't enabled for this account", ...(byInvitation(env) ? { invitation: true } : {}) }, 403);
  const now = Math.floor(Date.now() / 1000);
  if (url.pathname === "/api/relay/v1/tokens" && req.method === "GET") {
    const rows = await db.prepare("SELECT id, label, created, last_used, last_host, revoked, one_host, bound_host, signed_in, browser FROM relay_tokens WHERE account_id = ?1 AND id NOT LIKE 'rk%' ORDER BY created DESC").bind(s.id).all();
    return json({ tokens: (rows as { results?: unknown[] }).results ?? [] });
  }
  if (url.pathname === "/api/relay/v1/keys" && req.method === "GET") {
    const rows = await db.prepare("SELECT substr(id, 3) AS id, label, created, last_used, signed_in, browser FROM relay_tokens WHERE account_id = ?1 AND id LIKE 'rk%' ORDER BY created DESC").bind(s.id).all();
    return json({ account: s.id, keys: (rows as { results?: unknown[] }).results ?? [] });
  }
  if (req.method !== "POST") return err(405, "method not allowed");
  if (!sameSite(req)) return err(403, "cross-site request");
  let b: { label?: unknown; id?: unknown; pub?: unknown; until?: unknown; sig?: unknown; account?: unknown };
  try { b = await req.json(); } catch { return err(400, "invalid_request"); }
  const label = typeof b?.label === "string" ? b.label.trim() : "", noLabel = !label || label.length > 100 || /[\u0000-\u001f\u007f]/.test(label) ? err(400, "a label is 1 to 100 printable characters") : null;
  const browser = browserOf(req.headers.get("user-agent"));
  if (url.pathname === "/api/relay/v1/keys") {
    if (noLabel) return noLabel;
    // (its record is that account's: somebody else may have signed in in another tab since the page asked who is)
    if (b.account !== s.id) return err(409, "other account");
    const pub = unb64u(b?.pub, 32), until = b?.until;
    if (!pub || typeof until !== "number" || !Number.isSafeInteger(until) || !verifySig(pub, joinText(relayOrigin(url.origin), until), b.sig)) return err(400, "bad signature");
    // (its link is good for a quarter of an hour; an hour allows for a clock that's off)
    if (until <= Date.now() || until > Date.now() + 3_600_000) return err(410, "this link is too old");
    if (!freshCovers(s.reauthMs)) return freshRefusal();
    const id = idOf(pub);
    // (one statement, as for a token: under the cap, and only while the session is live and its account isn't being deleted.
    // A key is one account's: another's is never taken over)
    const ins = await db.prepare(`INSERT INTO relay_tokens (id, hash, account_id, label, created, signed_in, browser)
      SELECT ?1, ?2, ?3, ?4, ?5, (SELECT created FROM sessions WHERE token_hash = ?7), ?8
      WHERE (SELECT COUNT(*) FROM relay_tokens WHERE account_id = ?3 AND id LIKE 'rk%' AND id <> ?1) < ?6
        AND EXISTS (SELECT 1 FROM sessions s JOIN accounts a ON a.account_id = s.account_id WHERE s.token_hash = ?7 AND s.account_id = ?3 AND a.deleting IS NULL)
      ON CONFLICT (id) DO UPDATE SET label = excluded.label WHERE relay_tokens.account_id = excluded.account_id`)
      .bind(keyId(id), keyHash(id), s.id, label, now, MAX_KEYS, s.session, browser).run();
    if ((ins as { meta?: { changes?: number } }).meta?.changes) return json({ id });
    const has = await db.prepare("SELECT account_id FROM relay_tokens WHERE id = ?1").bind(keyId(id)).first<{ account_id: string }>();
    return has && has.account_id !== s.id ? err(409, "taken") : (await live(db, s)) ? err(409, "full") : err(401, "not signed in");
  }
  if (url.pathname === "/api/relay/v1/keys/remove") {
    if (typeof b?.id !== "string" || !KEY_ID.test(keyId(b.id))) return err(400, "invalid_request");
    const id = keyId(b.id);
    // (the row first, and the hosts read after: a host the key registers just now is either among them, or finds it gone
    // as it looks once more)
    await db.prepare("DELETE FROM relay_tokens WHERE id = ?1 AND account_id = ?2").bind(id, s.id).run();
    // A retry may find neither row: a key used only by a client never registered a host.
    // Ask the account's hosts again, limiting the cleanup to this account's sockets.
    await endToken(env, id, await hostsUnder(db, id, s.id), s.id);
    await db.prepare("DELETE FROM relay_token_hosts WHERE token_id = ?1 AND account_id = ?2").bind(id, s.id).run();
    return json({ ok: true });
  }
  if (url.pathname === "/api/relay/v1/tokens") {
    if (noLabel) return noLabel;
    // (what it makes outlives the session: an open browser alone isn't enough)
    if (!freshCovers(s.reauthMs)) return freshRefusal();
    // (revoked tokens' rows stay for the person's list, but not without end: the oldest past MAX_REVOKED go now, and
    // their hosts' rows with them, in the same batch)
    await db.batch([
      db.prepare(PRUNE_TOKENS).bind(s.id, MAX_REVOKED),
      db.prepare(PRUNE_HOSTS).bind(s.id),
    ]);
    const { id, token } = newToken();
    // (one statement, so it's atomic: under the cap of active tokens, and only while the session is live and its account
    // isn't being deleted, so a creation that overlaps a purge can't leave a row after it)
    const ins = await db.prepare(`INSERT INTO relay_tokens (id, hash, account_id, label, created, signed_in, browser, one_host)
      SELECT ?1, ?2, ?3, ?4, ?5, (SELECT created FROM sessions WHERE token_hash = ?7), ?8, 1
      WHERE (SELECT COUNT(*) FROM relay_tokens WHERE account_id = ?3 AND revoked IS NULL AND id NOT LIKE 'rk%') < ?6
        AND EXISTS (SELECT 1 FROM sessions s JOIN accounts a ON a.account_id = s.account_id WHERE s.token_hash = ?7 AND s.account_id = ?3 AND a.deleting IS NULL)`)
      .bind(id, await tokenHash(token), s.id, label, now, MAX_TOKENS, s.session, browser).run();
    if (!((ins as { meta?: { changes?: number } }).meta?.changes)) {
      return (await live(db, s)) ? err(409, `at most ${MAX_TOKENS} tokens: revoke one first`) : err(401, "not signed in");
    }
    return json({ id, token });
  }
  if (url.pathname === "/api/relay/v1/tokens/revoke") {
    if (typeof b?.id !== "string" || !/^rt[A-Za-z0-9_-]{16}$/.test(b.id)) return err(400, "invalid_request");
    const row = await db.prepare("UPDATE relay_tokens SET revoked = ?1 WHERE id = ?2 AND account_id = ?3 AND revoked IS NULL RETURNING id").bind(now, b.id, s.id).first<{ id: string }>();
    if (!row) return err(404, "no such token");
    // (every host it admitted ends now, not at its next reconnect: each wrote its id here before it was acknowledged.  And
    // every pipe a client opened with it: that can be to any host of this account, registered with any of its live tokens,
    // so each of those is asked too, after the token's own)
    await endToken(env, b.id, await hostsUnder(db, b.id, s.id));
    return json({ ok: true });
  }
  return err(404, "not found");
}

const live = (db: D1, s: { id: string; session: string }) => db.prepare("SELECT 1 AS x FROM sessions s JOIN accounts a ON a.account_id = s.account_id WHERE s.token_hash = ?1 AND s.account_id = ?2 AND a.deleting IS NULL").bind(s.session, s.id).first();
/** The hosts where a token, or a key, may have something open: all of its account's, those it registered first. */
async function hostsUnder(db: D1, id: string, account: string): Promise<string[]> {
  const hosts = await db.prepare(`SELECT host FROM relay_token_hosts WHERE account_id = ?2
    AND (token_id = ?1 OR token_id IN (SELECT id FROM relay_tokens WHERE account_id = ?2 AND revoked IS NULL)) GROUP BY host ORDER BY MAX(token_id = ?1) DESC`).bind(id, account).all<{ host: string }>();
  return ((hosts as { results?: { host: string }[] }).results ?? []).map((h) => h.host).filter((h) => ID_RE.test(h));
}
const endToken = (env: HostRelayServerEnv, id: string, hosts: string[], account?: string) => Promise.all(hosts.map((h) =>
  env.HOST_RELAY!.get(env.HOST_RELAY!.idFromName(h)).fetch(`https://relay/revoke-token?token=${id}`, { headers: { "x-hr-id": h, ...(account ? { "x-hr-account": account } : {}) } }).catch(() => {})));

/** What an account has open at the hosted relay ends now: the pipes these sessions of it admitted (signed out), or, without
 *  `sessions`, all its hosts' registrations and all its pipes (disabled, deleted). Every host its tokens list is asked.
 *  Best effort, a few seconds at most: one that isn't reached ends by itself, a pipe within recheckMs, a host's link with
 *  no pipe within hostRecheckMs (relay.ts). A self-hosted site ends its own (HOST_RELAY_SELF). */
export async function endHostRelay(env: ShareEnv, account: string, reason: string, sessions?: string[]): Promise<void> {
  const { HOST_RELAY: ns, HOST_RELAY_SELF: self, SHARE_DB: db } = env as HostRelayServerEnv;
  if (!ns || !db || self || sessions?.length === 0) return;
  let failed = 0;
  try {
    const rows = await db.prepare("SELECT DISTINCT host FROM relay_token_hosts WHERE account_id = ?1").bind(account).all<{ host: string }>();
    const body = JSON.stringify({ which: sessions ? { sessions } : { account }, reason });
    await Promise.all(((rows as { results?: { host: string }[] }).results ?? []).filter((h) => ID_RE.test(h.host)).map((h) =>
      ns.get(ns.idFromName(h.host)).fetch("https://relay/end", { method: "POST", body, headers: { "x-hr-id": h.host }, signal: AbortSignal.timeout(5000) }).then((r) => { if (!r.ok) failed++; }, () => { failed++; })));
  } catch (e) { if (!/no such table/i.test(String((e as Error)?.message))) failed++; }
  if (failed) console.log(JSON.stringify({ code: "host_relay_end_failed", count: failed }));
}

/** An account's key chain has changed (sync's server): each host its tokens list that is connected is told to ask for it now,
 *  not at its next look. Best effort: a host that isn't reached asks by itself. */
export async function chainMoved(env: ShareEnv, account: string): Promise<void> {
  const { HOST_RELAY: ns, SHARE_DB: db } = env as HostRelayServerEnv;
  if (!ns || !db) return;
  try {
    const rows = await db.prepare("SELECT DISTINCT host FROM relay_token_hosts WHERE account_id = ?1").bind(account).all<{ host: string }>();
    await Promise.all(((rows as { results?: { host: string }[] }).results ?? []).filter((h) => ID_RE.test(h.host)).map((h) =>
      ns.get(ns.idFromName(h.host)).fetch("https://relay/chain-moved", { headers: { "x-hr-id": h.host, "x-hr-account": account }, signal: AbortSignal.timeout(5000) }).catch(() => {})));
  } catch (e) { if (!/no such table/i.test(String((e as Error)?.message))) console.log(JSON.stringify({ code: "host_relay_look_failed" })); }
}

/** An account's relay rows, for its deletion (share/server.ts's purge); nothing where migration 0023 isn't applied. */
export async function purgeHostRelay(env: ShareEnv, account: string): Promise<void> {
  const db = env.SHARE_DB;
  if (!db) return;
  // (what it has open first, while its hosts are still listed; the account is marked as being deleted, so none comes back)
  await endHostRelay(env, account, "this account's data was deleted");
  try {
    await db.batch([
      db.prepare("DELETE FROM relay_tokens WHERE account_id = ?1").bind(account),
      db.prepare("DELETE FROM relay_usage WHERE account_id = ?1").bind(account),
      db.prepare("DELETE FROM relay_token_hosts WHERE account_id = ?1").bind(account),
    ]);
  } catch (e) {
    if (!/no such table/i.test(String((e as Error)?.message))) throw e;
  }
  // (a self-hosted site ends what the account has open too)
  await (env as HostRelayEnv).HOST_RELAY_SELF?.end({ account }, "this account's data was deleted");
}
