// The hosted relay for Sagebrush hosts (host/src/relay/relay.ts is the self-hosted program; this is the same protocol on
// Cloudflare, close to the person): one HostRelay Durable Object per host id, holding the host's control socket and the
// pipes to it. It splices a client's WebSocket and the host's accept socket together and forwards their messages as
// they are: Noise ciphertext (host/src/link/channel.mjs) it can't read, change or stand in for.  It stores nothing but
// what its sockets carry (their attachments), and meters each pipe's bytes to the host's account.
//
// The routes reach it only through the Worker (server.ts), which sets the x-hr-* headers (a client's are dropped):
//   /host     a host's control socket for this id. {"t":"challenge","nonce","origin"} first; the host answers
//             {"t":"register","pub","sig","token"}: its key (whose idOf must be this object's id), its signature over
//             registerText(origin, nonce) (host/src/relay/wire.ts), and its relay token (relay_tokens: the account),
//             and "signs":1 from one that signs as a client too (/connect).  The first host that registers with a token is
//             that token's host for good (tokens.ts bindHost). Another gets {"t":"refused","why":"other-host"}, then 4429.
//             One live registration: a newer one, proved again, replaces the older (4409); but while a registered one that named
//             another run of the host's program ("run") says that it's there, the new one is closed with 4410.
//             After that it's sent {"t":"open","pipe"} for each pipe, and, if it said "look":1 as it registered,
//             {"t":"look"} when its account's key chain has changed.
//   /accept   the host's side of one pipe: {"t":"accept","id","sig"} over acceptText(origin, pipe).
//   /connect  a client's side: {"t":"connect"[,"token"]}. A browser on the site is admitted by its session (the Worker
//             checked it: x-hr-account); a terminal or app client by a relay token; an agent outside by its key
//             (host/docs/outside.md): {"t":"connect","pub"}, then {"t":"challenge","nonce","origin"} from here, then
//             {"t":"connect","pub","sig"} over connectText(origin, host, nonce). Its key may register too, without a token:
//             that's how the person's page reaches it, once, to say who its person is. A client that is a host itself is
//             admitted by its token, and may name its key beside it as "key" (not "pub", which is an agent outside's):
//             {"t":"connect","token","key"}, the same challenge, then {"t":"connect","token","key","sig"} over
//             reachText(origin, host, nonce). It needn't wait for the challenge: its binary messages before the
//             signature are held (UNSIGNED_BYTES), and thrown away if it's wrong. A token that has its host admits no
//             other key, and nobody without a signature once that host has said it signs (tokens.ts notItsHost).
// Close codes as the self-hosted relay's: 4400, 4401, 4403, 4404, 4408, 4409, 4410, 4413, 4429, 4430; 1009 a frame over
// maxFrame.
//
// Hibernation: the sockets are accepted with ctx.acceptWebSocket, and every socket's state is in its attachment, so the
// object can be evicted while a host is registered and idle and come back with nothing lost.  A pipe's messages held
// before the host accepts are in the object's storage (h:<pipe>:<n>), not its memory; only a connecting client's
// messages while its admission is asked are in memory, and that's one event in progress (no eviction then), and the few
// sent before a signature (within registerMs: if they are lost, the client comes again).  Every
// deadline (register, connect, accept, a pipe the host must take, a pipe gone idle) is in an attachment and enforced
// by the object's alarm, so an eviction loses none.  The pipe-open token bucket is in storage too, and all of
// it goes once no socket is left.
// Sockets are counted by kind, and only while not closed: a client's pipe is only to a host of the same account; a
// connecting client's socket, before it's admitted, has a small cap of its own (connectsPending, refused past it); a
// host's control socket is never refused (past hostsPending the oldest unregistered one is closed instead); and an
// accept socket only opens for a pipe this object is waiting on.
// Not on Cloudflare, and why: a sender to a reader that stopped reading (host/src/relay/readers.ts) can't be
// measured, as a Worker's WebSocket has no bufferedAmount (the portable server's has one: forward() uses it). Such a client (admitted: the host's own account) can make this object
// buffer without limit, and objects may share an isolate's memory, so it isn't only this host's problem: README.md.
// It never logs a payload, a token or an address.
import { DurableObject } from "cloudflare:workers";
import { DEFAULTS } from "../../../host/src/defaults.ts";
import { answered, ask, dueAt, QUIET_BYTES, settled, share, told, windowOf, type Flow } from "../../../host/src/relay/marks.ts";
import { Readers } from "../../../host/src/relay/readers.ts";
import { acceptText, b64u, connectText, ID_RE, idOf, PIPE_RE, reachText, registerText, RUN_RE, TWICE, unb64u, UNSIGNED_BYTES, UNSIGNED_FRAMES, verifySig } from "../../../host/src/relay/wire.ts";
import { accountAllowed, bindHost, keyAccount, MAX_TOKEN_HOSTS, notItsHost, sessionLive, tokenAccount, tokenById, type Ending, type HostRelayEnv, type Token } from "./tokens.ts";
export type { HostRelayEnv };
type Limits = { -readonly [K in keyof typeof DEFAULTS.relay]: number } & { connectsPending: number; connectsPendingPerIp: number; hostsPending: number; heldFrames: number; recheckMs: number; unsureMs: number; hostRecheckMs: number };
export const HOST_RELAY_LIMITS: Limits = {
  ...DEFAULTS.relay,
  /** clients' sockets not yet admitted, at once (refused past it, 429; a same-site browser with a session isn't counted) */
  connectsPending: 32,
  /** …and from one IP address */
  connectsPendingPerIp: 8,
  /** hosts' control sockets not yet registered, at once (the oldest closed past it: a host's own is never refused) */
  hostsPending: 16,
  /** messages a pipe may hold before the host accepts (as well as heldBytes: an empty message counts here) */
  heldFrames: 256,
  /** what admitted an open pipe (the browser's session or the client's token, and the host's token) is looked at again
   *  this often at least: a pipe ends within it even if nobody told this object (recheck) */
  recheckMs: 180_000,
  /** …and a pipe whose admission couldn't be looked at for this long (the database away) ends */
  unsureMs: 600_000,
  /** a host's registration with no pipe open is looked at again this often: every pipe asked of it looks at its token
   *  first, so meanwhile it admits nothing it shouldn't */
  hostRecheckMs: 900_000,
  /** a host is told that its account's key chain has changed this often at most, the last change always */
  lookMs: 10_000,
};

// (`by`: the deadline of a socket that must say something (register, connect, accept) or of a pipe the host must take,
// in ms; the alarm enforces it)
type HostAtt = { k: "host"; state: "new" | "checking" | "registered" | "closed"; id: string; nonce: string; origin: string; by?: number; opened?: number; pub?: string; account?: string; tokenId?: string; seen?: number; tried?: number;
  /** when it was last told to look at its account's key chain, and when it's due to be told again */ looked?: number; look?: number; /** it said that it takes that word */ looks?: true; /** which run of the host's program it is (wire.ts RUN_RE) */ run?: string };
type ConnAtt = { k: "connect"; state: "new" | "checking" | "open" | "closed"; origin: string; /** for one that comes with its key: the host it asks for, and what it's to sign */ id?: string; nonce?: string; /** the key named beside a token */ key?: string; by?: number; ip?: string; session?: string; sid?: string; pipe?: string; account?: string; hostToken?: string; clientToken?: string; taken?: boolean; openedAt?: number; last?: number; seen?: number; tried?: number; up?: number; down?: number; held?: number; frames?: number; seq?: number; rest?: Rest; reads?: { client?: boolean; host?: boolean }; flow?: { up: Flow; down: Flow }; owed?: number };
type AcceptAtt = { k: "accept"; state: "new" | "taken" | "closed"; id: string; origin: string; by?: number; pipe: string; rest?: Rest; owed?: number };
// (`reads`: the sides that say what they've read, `flow`: how much each way (host/src/relay/marks.ts); `owed`: what a side
// hadn't said it read when this object closed it. A Worker's socket keeps that until its peer reads it or goes)
// (`rest`: the pipe is over and this side, state closed, still gets what waits for it; then it's closed with this. With
// what admitted the pipe, on whichever side it is: whatever ends an open pipe (a revoke, a sign-out, the session's end, a
// disabled account, idle) ends this too. `flow` and `sent`: when it says what it has read, it goes on doing so)
type Rest = Pick<ConnAtt, "account" | "session" | "sid" | "clientToken" | "hostToken" | "last"> & { code: number; reason: string; flow?: Flow; sent?: number };
type Att = HostAtt | ConnAtt | AcceptAtt;

const day = (t: number) => new Date(t).toISOString().slice(0, 10);
const enc = new TextEncoder();
const size = (m: string | ArrayBuffer) => (typeof m === "string" ? enc.encode(m).byteLength : m.byteLength);
/** what's said to one whose token couldn't be looked at now (4408: it comes again) */
const UNSURE = "couldn't be checked: try again";
const jsonOf = (m: string | ArrayBuffer) => { if (typeof m !== "string" || m.length > 16_384) return null; try { const v = JSON.parse(m); return v && typeof v === "object" ? v : null; } catch { return null; } };
const close = (ws: WebSocket | undefined, code: number, reason: string) => { try { ws?.close(code, reason); } catch {} };
/** the answer to a socket's own close: its code and reason back, as the self-hosted relay's server does by itself (without
 *  one Cloudflare ends it with 1006, 20 s later). 1005, 1006: there was no code, and neither can be sent */
const answer = (ws: WebSocket, code: number, reason: string) => { try { if (code === 1005 || code === 1006) ws.close(); else ws.close(code, reason); } catch {} };
/** the bytes that wait for a socket's peer to read: only the portable server's sockets say (0 on Cloudflare) */
const waits = (ws: WebSocket) => (ws as { bufferedAmount?: number }).bufferedAmount ?? 0;
/** whether a socket says how much waits: if not (Cloudflare), what's unproven counts */
const says = (ws: WebSocket) => (ws as { bufferedAmount?: number }).bufferedAmount !== undefined;
/** what one way of a pipe has sent that its reader, if it takes part, hasn't said it read */
const unproven = (a: ConnAtt, dir: "up" | "down") => (a.reads?.[dir === "up" ? "host" : "client"] ? (a[dir] ?? 0) - (a.flow?.[dir].read ?? 0) : 0);
/** the browser's sign-in is due to be checked again: it connects again, and that request asks (server.ts signedIn) */
const DUE = "checking your sign-in again: connect again";
const SLOW = "too much waiting for a reader";
/** how often one that still gets the rest of an ended pipe is looked at */
const REST_MS = 500;
/** how long an object that starts again waits for the usage it is writing, and how long after it no pipe is opened */
const METER_MS = 2000, AGAIN_MS = 1000;
type Dir = "up" | "down";
const DIRS = ["up", "down"] as const;
/** both ends of an open pipe say what they've read, so each is told how much it may have on the way */
const paces = (a: ConnAtt) => a.state === "open" && !!a.taken && !!a.reads?.client && !!a.reads.host;

export class HostRelay extends DurableObject<HostRelayEnv> {
  L: Limits = HOST_RELAY_LIMITS;
  /** a connecting client's messages while its admission is asked (one event in progress: memory is enough) */
  pre = new Map<WebSocket, { msgs: (string | ArrayBuffer)[]; bytes: number }>();
  readers = new Readers<WebSocket>(() => this.L, waits);
  /** what waits for a registered host to say that it's there (memory is enough: the one that waits is in this object, and
   *  if the object starts again, that one's deadline ends it and it comes again) */
  asks = new Map<string, { of: WebSocket; end: (there: boolean) => void }>();
  /** Whether a registered host says that it's there, within thereMs */
  there(of: WebSocket) {
    return new Promise<boolean>((done) => {
      const q = b64u(crypto.getRandomValues(new Uint8Array(12))), t = setTimeout(() => end(false), this.L.thereMs);
      const end = (yes: boolean) => { clearTimeout(t); this.asks.delete(q); done(yes); };
      this.asks.set(q, { of, end });
      try { of.send(JSON.stringify({ t: "there", q })); } catch { end(false); }
    });
  }
  /** a registered host's socket is over: nothing waits for its word any more */
  silent(of: WebSocket) { for (const a of [...this.asks.values()]) if (a.of === of) a.end(false); }

  att(ws: WebSocket): Att { return ws.deserializeAttachment() as Att; }
  set(ws: WebSocket, a: Att) { ws.serializeAttachment(a); }
  live(k: Att["k"]) { return this.ctx.getWebSockets(k).filter((w) => this.att(w).state !== "closed"); }
  /** a socket of any kind that isn't closed */
  anyLive() { return this.ctx.getWebSockets().some((w) => this.att(w).state !== "closed"); }
  registered() { return this.live("host").find((w) => this.att(w).state === "registered"); }
  /** sides of ended pipes that still get what waits for them (never on Cloudflare: `waits`) */
  resting() { return this.ctx.getWebSockets().flatMap((w) => { const r = (this.att(w) as AcceptAtt).rest; return r ? [{ w, r }] : []; }); }
  /** …let go of without the rest */
  drop(w: WebSocket) { this.set(w, { ...(this.att(w) as ConnAtt), rest: undefined }); (w as unknown as { dropNow(): void }).dropNow(); }
  clientOf(pipe: string) { return this.live("connect").find((w) => (this.att(w) as ConnAtt).pipe === pipe); }
  hostSideOf(pipe: string) { return this.live("accept").find((w) => { const a = this.att(w) as AcceptAtt; return a.pipe === pipe && a.state === "taken"; }); }

  /** one pipe open to this host from its token bucket (in storage: an eviction doesn't refill it); false when empty */
  async take(): Promise<boolean> {
    const now = Date.now();
    // (nor just after the object started again: startAgain)
    if (now - ((await this.ctx.storage.get<number>("again")) ?? 0) < AGAIN_MS) return false;
    const b = (await this.ctx.storage.get<{ n: number; at: number }>("bucket")) ?? { n: this.L.pipeOpenBurst, at: now };
    b.n = Math.min(this.L.pipeOpenBurst, b.n + ((now - b.at) * this.L.pipeOpensPerMinute) / 60_000); b.at = now;
    const ok = b.n >= 1;
    if (ok) b.n -= 1;
    await this.ctx.storage.put("bucket", b);
    return ok;
  }
  /** a revoked token: its registration (also one whose token check is in flight) and every pipe to this host end, and
   *  so does every pipe admitted under it, as the host's token (hostToken), whether or not the registration that admitted
   *  it is still connected or was replaced since, or as the client's own (clientToken, also one being checked) */
  async revoked(tokenId: string, account?: string) {
    if (!tokenId) return;
    // A host id can be registered under a different account by the time a key removal is retried.
    const matches = (a: { account?: string }) => account === undefined || a.account === account;
    let any = false;
    for (const w of this.live("host")) { const a = this.att(w) as HostAtt; if (matches(a) && a.tokenId === tokenId) { any = true; this.set(w, { ...a, state: "closed" }); close(w, 4403, "not admitted: the token was revoked"); } }
    for (const c of this.live("connect")) { const a = this.att(c) as ConnAtt;
      if (!matches(a)) continue;
      if (a.clientToken === tokenId) { this.pre.delete(c); await this.fail(c, a, 4403, "not admitted: the token was revoked"); }
      else if (a.state === "open" && (any || a.hostToken === tokenId)) await this.endPipe(a.pipe!, 4403, "not admitted: the host's token was revoked");
    }
    for (const { w, r } of this.resting()) if (matches(r) && (any || r.clientToken === tokenId || r.hostToken === tokenId)) this.drop(w);
  }

  /** The account's key chain has changed (server.ts chainMoved): its host here, if it's registered, is told to ask for it,
   *  now or once lookMs have passed since it last was (the alarm). Nothing but that is said: what changed it reads for itself,
   *  and checks. Only a host that said it takes that */
  async chainMoved(account: string) {
    const now = Date.now();
    for (const w of this.live("host")) {
      const a = this.att(w) as HostAtt;
      if (!account || a.state !== "registered" || a.account !== account || !a.looks || a.look !== undefined) continue;
      const due = (a.looked ?? -Infinity) + this.L.lookMs;
      if (due <= now) this.tellLook(w, a, now);
      else {
        this.set(w, { ...a, look: due });
        // (an alarm that's running sets the next one as it ends: it goes by this)
        this.watched = Math.min(this.watched, due);
        await this.arm(due);
      }
    }
  }
  tellLook(w: WebSocket, a: HostAtt, now: number) {
    this.set(w, { ...a, looked: now, look: undefined });
    try { w.send(JSON.stringify({ t: "look" })); } catch {}
  }

  /** this host's row under a token being taken out (dropToken): a registration waits for it before it writes the row */
  dropping: Promise<unknown> | null = null;
  /** Take this host's row under a token out of its list (relay_token_hosts), unless something here still hangs on the
   *  token.  Only this object does it, and a registration writes the row only after its token is on its socket and no row
   *  is being taken out: so no registration is ever left without its row, which a revoke finds it by. */
  async dropToken(token: string, id: string) {
    const used = this.ctx.getWebSockets().some((w) => { const a = this.att(w) as { state: string; tokenId?: string; hostToken?: string; rest?: Rest }; return a.rest ? a.rest.hostToken === token : a.state !== "closed" && (a.tokenId === token || a.hostToken === token); });
    if (used || this.dropping) return;
    this.dropping = (async () => { await this.env.SHARE_DB!.prepare("DELETE FROM relay_token_hosts WHERE token_id = ?1 AND host = ?2").bind(token, id).run(); })();
    try { await this.dropping; } catch {} finally { this.dropping = null; }
  }
  /** A token's list of hosts is full: the listed hosts with nothing left under it take their rows out, 50 at a time: those
   *  after the row `after`. The last row asked about, or null: there are no more */
  async dropGone(token: string, id: string, after: number): Promise<number | null> {
    const rows = await this.env.SHARE_DB!.prepare("SELECT rowid AS n, host FROM relay_token_hosts WHERE token_id = ?1 AND host <> ?2 AND rowid > ?3 ORDER BY rowid LIMIT 50").bind(token, id, after).all<{ n: number; host: string }>();
    const ns = this.env.HOST_RELAY!, list = (rows as { results?: { n: number; host: string }[] }).results ?? [];
    await Promise.all(list.filter((r) => ID_RE.test(r.host)).map((r) =>
      ns.get(ns.idFromName(r.host)).fetch(`https://relay/drop-token?token=${token}`, { headers: { "x-hr-id": r.host } }).catch(() => {})));
    return list.at(-1)?.n ?? null;
  }

  /** What the site ends at once (server.ts endHostRelay, by /end; a self-hosted site itself, tokens.ts HostRelaySelf): the
   *  pipes a session admitted (it signed out), those of several (signed out everywhere), or of any session of an account
   *  (its password was reset), an account's registrations and pipes (it was disabled), or all (the relay was turned off) */
  async end(which: Ending, reason: string) {
    const its = (a: Partial<ConnAtt>) => which === "all" || ("session" in which ? a.sid === which.session : "sessions" in which ? a.sid !== undefined && which.sessions.includes(a.sid) : "sessionsOf" in which ? a.session === which.sessionsOf : (a.account ?? a.session) === which.account);
    for (const w of [...this.live("host"), ...this.live("connect")]) { const a = this.att(w) as HostAtt | ConnAtt; if (its(a.k === "connect" ? a : { account: a.account })) await this.fail(w, a, 4403, reason); }
    // (after the waits above: a side may have closed by itself during them)
    for (const { w, r } of this.resting()) if (its(r)) this.drop(w);
  }
  /** When what admitted an open pipe, or a host's registration, is next looked at (`seen`: when it last was; `tried`: when
   *  it last couldn't be); null: never (not admitted yet, or a self-hosted site, whose own process ends them: sessionEnd,
   *  end). A look that failed is made again soon, and once more just as unsureMs is over */
  lookAt(a: Att): number | null {
    if (this.env.HOST_RELAY_SELF || a.k === "accept" || a.state !== (a.k === "host" ? "registered" : "open")) return null;
    const seen = a.seen ?? 0, due = seen + (a.k === "host" ? this.L.hostRecheckMs : this.L.recheckMs);
    if ((a.tried ?? 0) <= seen) return due;
    const again = Math.max(due, a.tried! + this.L.recheckMs / 6), last = seen + this.L.unsureMs;
    return a.k === "connect" && a.tried! < last ? Math.min(again, Math.max(due, last)) : again;
  }
  /** Every open pipe's admission is looked at again when recheckMs have passed since it last was (the alarm calls this, so
   *  an object asleep, or a pipe that only receives, makes no difference): the exact session or token that admitted it, and
   *  the host's token; a host's registration with it, or by itself every hostRecheckMs. One that's gone ends it; a session
   *  whose sign-in is due to be checked ends its pipes with 4408, and the browser comes again; a pipe that can't be looked
   *  at ends after unsureMs */
  async recheck() {
    const t = Date.now(), all = () => [...this.live("connect"), ...this.live("host")], at = (w: WebSocket) => this.lookAt(this.att(w)) ?? Infinity;
    if (!all().some((w) => at(w) <= t)) return;
    // (all that are at least half way there at once, each session and token asked about once)
    const asked = new Map<string, Promise<unknown>>();
    const ask = <T>(key: string, f: () => Promise<T>) => { let p = asked.get(key) as Promise<T | null> | undefined; if (!p) asked.set(key, (p = f().catch(() => null))); return p; };
    const token = (id?: string) => ask<Token | false>(`t ${id}`, async () => (await tokenById(this.env, id)) ?? false);
    await Promise.all(all().filter((w) => at(w) <= t + this.L.recheckMs / 2).map(async (w) => {
      const a = this.att(w) as HostAtt | ConnAtt;
      if (a.k === "host") {
        const its = await token(a.tokenId), now = this.att(w) as HostAtt;
        if (now.state !== "registered") return;
        if (its === false) await this.revoked(a.tokenId ?? "");
        else this.set(w, { ...now, ...(its ? { seen: t } : { tried: t }) });
        return;
      }
      const [who, host] = await Promise.all([a.session ? ask<boolean | "due">(`s ${a.sid}`, async () => a.sid !== undefined && accountAllowed(this.env, a.session!) && (await sessionLive(this.env, a.sid, a.session!))) : token(a.clientToken), token(a.hostToken)]);
      if (this.att(w).state !== "open") return;
      if (host === false) await this.revoked(a.hostToken ?? "");
      const now = this.att(w) as ConnAtt;
      if (now.state !== "open") return;
      if (who === false) await this.endPipe(now.pipe!, 4403, a.session ? "not admitted: sign in" : "not admitted: the token was revoked");
      // (let in by the token alone, before the token's host said that it signs)
      else if (who && typeof who === "object" && notItsHost(who, now.key)) await this.endPipe(now.pipe!, 4403, notItsHost(who, now.key)!);
      else if (who === "due") await this.endPipe(now.pipe!, 4408, DUE);
      else if (who && host) this.set(w, { ...now, seen: t });
      else if (t - (now.seen ?? 0) >= this.L.unsureMs) await this.endPipe(now.pipe!, 4408, UNSURE);
      else this.set(w, { ...now, tried: t });
    }));
  }
  /** When the session behind a socket ends, in ms; null: it has ended; undefined: no session, or not a self-hosted site */
  sessionEnd(a: Pick<ConnAtt, "sid" | "session">): number | null | undefined { return a.sid === undefined ? undefined : this.env.HOST_RELAY_SELF?.sessionEnd(a.sid, a.session!); }

  async fetch(req: Request): Promise<Response> {
    const url = new URL(req.url);
    const id = req.headers.get("x-hr-id") ?? "";
    if (!ID_RE.test(id)) return new Response("not found", { status: 404 });
    // (nothing is stored for a request: anybody can name any id. The host's id is on the sockets that need it)
    if (url.pathname === "/revoke-token") {
      // (the host's registration ends, and with it every pipe to it and every pipe the token admitted: a revoke stops
      // what's open too, not only new pipes)
      await this.revoked(url.searchParams.get("token") ?? "", req.headers.get("x-hr-account") ?? undefined);
      return new Response("ok");
    }
    if (url.pathname === "/end") {
      const { which, reason } = (await req.json()) as { which: Ending; reason: string };
      await this.end(which, reason);
      return new Response("ok");
    }
    if (url.pathname === "/chain-moved") {
      await this.chainMoved(req.headers.get("x-hr-account") ?? "");
      return new Response("ok");
    }
    if (url.pathname === "/drop-token") {
      await this.dropToken(url.searchParams.get("token") ?? "", id);
      return new Response("ok");
    }
    if (req.headers.get("upgrade")?.toLowerCase() !== "websocket") return new Response("a WebSocket upgrade", { status: 426 });
    if (this.over) return new Response("starting again", { status: 503 });
    // (counts by kind, of sockets not closed: a host's control socket is never refused, and others can't fill its slots)
    if (url.pathname === "/connect" && !req.headers.get("x-hr-account")) {
      // (a same-site browser with a session (the Worker checked it) isn't counted: others can't fill its slots)
      const pending = this.live("connect").filter((w) => { const a = this.att(w) as ConnAtt; return a.state !== "open" && !a.session; });
      const ip = req.headers.get("x-hr-ip") ?? "?";
      if (pending.length >= this.L.connectsPending || pending.filter((w) => (this.att(w) as ConnAtt).ip === ip).length >= this.L.connectsPendingPerIp) return new Response("too many connections", { status: 429 });
    } else if (url.pathname === "/host") {
      const pending = this.live("host").filter((w) => this.att(w).state !== "registered").sort((x, y) => ((this.att(x) as HostAtt).opened ?? 0) - ((this.att(y) as HostAtt).opened ?? 0));
      for (const old of pending.slice(0, Math.max(0, pending.length - this.L.hostsPending + 1))) { this.set(old, { ...this.att(old), state: "closed" } as Att); close(old, 4408, "too many registrations at once"); }
    } else if (url.pathname === "/accept") {
      // (only for a pipe this object is waiting on, once: so accept sockets are never more than the pipes)
      const pipe = url.searchParams.get("pipe") ?? "";
      const c = PIPE_RE.test(pipe) ? this.clientOf(pipe) : undefined;
      const ca = c ? (this.att(c) as ConnAtt) : null;
      if (!ca || ca.state !== "open" || ca.taken || this.live("accept").some((w) => (this.att(w) as AcceptAtt).pipe === pipe)) {
        // (no socket opens, so none will close here: what an earlier release stored for this id goes by the alarm all the same)
        await this.gone();
        return new Response("no such pipe", { status: 404 });
      }
    }
    const origin = req.headers.get("x-hr-origin") ?? "";
    const pair = new WebSocketPair();
    const ws = pair[1];
    if (url.pathname === "/host") {
      const nonce = b64u(crypto.getRandomValues(new Uint8Array(24)));
      this.ctx.acceptWebSocket(ws, ["host"]);
      this.set(ws, { k: "host", state: "new", id, nonce, origin, opened: Date.now(), by: Date.now() + this.L.registerMs });
      ws.send(JSON.stringify({ t: "challenge", nonce, origin }));
    } else if (url.pathname === "/accept" && PIPE_RE.test(url.searchParams.get("pipe") ?? "")) {
      this.ctx.acceptWebSocket(ws, ["accept"]);
      this.set(ws, { k: "accept", state: "new", id, origin, pipe: url.searchParams.get("pipe")!, by: Date.now() + this.L.registerMs });
    } else if (url.pathname === "/connect") {
      const session = req.headers.get("x-hr-account") ?? undefined, sid = req.headers.get("x-hr-session") ?? undefined;
      this.ctx.acceptWebSocket(ws, ["connect"]);
      this.set(ws, { k: "connect", state: "new", origin, id, by: Date.now() + this.L.registerMs, ip: req.headers.get("x-hr-ip") ?? "?", ...(session ? { session, sid } : {}) });
    } else return new Response("not found", { status: 404 });
    await this.arm(Date.now() + this.L.registerMs);
    return new Response(null, { status: 101, webSocket: pair[0] });
  }

  async webSocketMessage(ws: WebSocket, m: string | ArrayBuffer) {
    const a = this.att(ws);
    if (a.state === "closed") { this.restProved(ws, m); return; }
    if (size(m) > this.L.maxFrame) { await this.fail(ws, a, 1009, "message too big"); return; }
    // (a deadline already passed whose alarm hasn't run yet: it's enforced here as the alarm would)
    if (a.by !== undefined && a.state === "new" && Date.now() > a.by) { await this.fail(ws, a, 4408, "too slow"); return; }
    if (a.k === "host") {
      if (a.state === "new") await this.register(ws, a, m);
      else if (a.state === "registered" && this.asks.size) { const r = jsonOf(m), k = r?.t === "here" && typeof r.q === "string" ? this.asks.get(r.q) : undefined; if (k?.of === ws) k.end(true); }
      return;
    }
    if (a.k === "accept") {
      if (a.state === "new") { await this.accept(ws, a, m); return; }
      const c = this.clientOf(a.pipe);
      if (c && !this.proved(c, ws, m, "up")) this.forward(c, m, false);
      return;
    }
    // (before the signature it was asked for, one with a token and a key: held, but only a little)
    const unsigned = a.state === "new" && a.key !== undefined && typeof m !== "string";
    if (a.state === "new" && !unsigned) { await this.connect(ws, a, m); return; }
    if (a.state === "checking" || unsigned) {
      const p = this.pre.get(ws) ?? { msgs: [], bytes: 0 };
      p.bytes += size(m);
      if (p.bytes > (unsigned ? Math.min(UNSIGNED_BYTES, this.L.heldBytes) : this.L.heldBytes) || p.msgs.length >= (unsigned ? UNSIGNED_FRAMES : this.L.heldFrames)) { await this.fail(ws, a, 4413, "too much before the host answered"); return; }
      p.msgs.push(m); this.pre.set(ws, p);
      return;
    }
    // (open: to the host's side once it accepted; before that, held within heldBytes)
    if (this.proved(ws, ws, m, "down")) return;
    const h = this.hostSideOf(a.pipe!);
    if (h) { this.forward(ws, m, true, h); return; }
    await this.hold(ws, a, [m]);
  }

  /** Keep a pipe's messages until the host accepts, in storage, within heldBytes. */
  async hold(ws: WebSocket, a: ConnAtt, msgs: (string | ArrayBuffer)[]) {
    let held = a.held ?? 0, frames = a.frames ?? 0, seq = a.seq ?? 0;
    const put: Record<string, string | ArrayBuffer> = {};
    for (const m of msgs) {
      held += size(m); frames++;
      if (held > this.L.heldBytes || frames > this.L.heldFrames) { await this.endPipe(a.pipe!, 4413, "too much before the host answered"); return; }
      put[`h:${a.pipe}:${String(seq++).padStart(8, "0")}`] = m;
    }
    this.set(ws, { ...a, held, frames, seq });
    if (Object.keys(put).length) await this.ctx.storage.put(put);
  }

  async fail(ws: WebSocket, a: Att, code: number, reason: string) {
    if (a.k === "connect" && a.pipe) { await this.endPipe(a.pipe, code, reason, ws); return; }
    if (a.k === "accept" && a.state === "taken") { await this.endPipe(a.pipe, code, reason, ws); return; }
    this.pre.delete(ws);
    this.set(ws, { ...a, state: "closed" } as Att);
    close(ws, code, reason);
  }

  async register(ws: WebSocket, a: HostAtt, m: string | ArrayBuffer) {
    this.set(ws, { ...a, state: "checking" });
    const r = jsonOf(m);
    const pub = unb64u(r?.pub, 32);
    const id = a.id;
    if (r?.t !== "register" || !pub || idOf(pub) !== id || !verifySig(pub, registerText(a.origin, a.nonce), r.sig)) { await this.fail(ws, a, 4401, "bad registration"); return; }
    // (a check that fails (the database busy, or away) says nothing about the token: not admitted now, and told to come
    // again, never that it isn't allowed, and nothing it has is taken away)
    let who: Token | null = null, unsure = false, itsOwn = true;
    // (with no token: by the key itself, just proved, when the person put it under their account)
    try { who = await (r.token === undefined ? keyAccount(this.env, id) : tokenAccount(this.env, r.token)); if (who) itsOwn = await bindHost(this.env, who, id, r.signs === 1); } catch { unsure = true; }
    const now = this.att(ws);
    if (now.state !== "checking") return; // (closed, or out of time, while admission was asked)
    if (unsure) { await this.fail(ws, now, 4408, UNSURE); return; }
    if (!who) { await this.fail(ws, now, 4403, "not admitted: sign in"); return; }
    // (4429: the code whose reason every host shows as it is; the message before it is for one that then asks less often)
    if (!itsOwn) { try { ws.send(JSON.stringify({ t: "refused", why: "other-host" })); } catch {} await this.fail(ws, now, 4429, "this relay token belongs to another computer: make a new one for this one"); return; }
    // (the token's id goes on the socket, and this host into the token's list of hosts, before it's checked once more
    // and acknowledged: a revoke then either finds it (revoke-token, sent to every host in the list) or has already
    // marked the token revoked, which the second check sees)
    // (the row only while the token is live and its account isn't being deleted, in the one statement: a purge or a
    // revoke that completes before it leaves no row, and this registration ends; and only while the token has fewer than
    // MAX_TOKEN_HOSTS hosts, or this one is among its first MAX_TOKEN_HOSTS already: a token from before the limit can
    // have more rows than that, and those after them wait for one of the first to be gone)
    this.set(ws, { ...(now as HostAtt), account: who.account, tokenId: who.id });
    const token = who;
    const add = async () => {
      while (this.dropping) await this.dropping.catch(() => {});
      // (an existing row, this host registered with it before, is written again: so a change means the check passed)
      const ins = await this.env.SHARE_DB!.prepare(`INSERT INTO relay_token_hosts (token_id, host, account_id) SELECT ?1, ?2, ?3
        WHERE EXISTS (SELECT 1 FROM relay_tokens WHERE id = ?1 AND account_id = ?3 AND revoked IS NULL)
          AND NOT EXISTS (SELECT 1 FROM accounts WHERE account_id = ?3 AND (deleting IS NOT NULL OR disabled IS NOT NULL))
          AND (SELECT COUNT(*) FROM relay_token_hosts WHERE token_id = ?1
            AND rowid < COALESCE((SELECT rowid FROM relay_token_hosts WHERE token_id = ?1 AND host = ?2), 9223372036854775807)) < ?4
        ON CONFLICT (token_id, host) DO UPDATE SET account_id = excluded.account_id`).bind(token.id, id, token.account, MAX_TOKEN_HOSTS).run();
      return !!(ins as { meta?: { changes?: number } }).meta?.changes;
    };
    let wrote = false, full = false;
    try {
      wrote = await add();
      if (!wrote && (await tokenById(this.env, who.id))) {
        // (a token from before the limit can have any number of rows: on until this host has a place, or all were asked)
        for (let at: number | null = -1; !wrote && (at = await this.dropGone(who.id, id, at)) !== null; ) wrote = await add();
        full = !wrote && !!(await tokenById(this.env, who.id));
      }
    }
    catch { if (this.att(ws).state === "checking") await this.fail(ws, this.att(ws), 4408, UNSURE); return; }
    if (full) { if (this.att(ws).state === "checking") await this.fail(ws, this.att(ws), 4429, `this token has ${MAX_TOKEN_HOSTS} computers already: make another token for this one`); return; }
    if (!wrote) { if (this.att(ws).state === "checking") await this.fail(ws, this.att(ws), 4403, "not admitted: the token was revoked"); return; }
    // (another run of this host is registered: a restart, whose old line nobody ended yet, or a second computer. If it answers
    //  it's the second, and the first stays; one that doesn't is over)
    const run = typeof r.run === "string" && RUN_RE.test(r.run) ? r.run : undefined, gone = new Set<WebSocket>();
    const other = () => { const w = run ? this.registered() : undefined, its = w && (this.att(w) as HostAtt).run; return its && its !== run && !gone.has(w!) ? w! : null; };
    for (let w = other(); w; w = other()) {
      const c = this.att(ws) as HostAtt;
      if (c.state !== "checking") return;
      this.set(ws, { ...c, by: Date.now() + this.L.thereMs + this.L.registerMs });
      const yes = await this.there(w);
      gone.add(w);
      if (yes) { if (this.att(ws).state === "checking") await this.fail(ws, this.att(ws), 4410, TWICE); return; }
    }
    let still = false;
    try { still = !!(await tokenById(this.env, who.id)); } catch { unsure = true; }
    const now2 = this.att(ws);
    if (now2.state !== "checking") return;
    if (unsure) { await this.fail(ws, now2, 4408, UNSURE); return; }
    if (!still) { await this.fail(ws, now2, 4403, "not admitted: the token was revoked"); return; }
    // (one more registered since: it's asked when this one comes again)
    if (other()) { await this.fail(ws, now2, 4408, UNSURE); return; }
    // (one that came while this one waited, and that nobody asks (an older host, or this same run again), is the newest)
    const newer = gone.size ? this.registered() : undefined;
    if (newer && !gone.has(newer)) { await this.fail(ws, now2, 4409, "replaced by a newer registration"); return; }
    for (const old of this.live("host")) if (old !== ws && this.att(old).state === "registered") { this.set(old, { ...(this.att(old) as HostAtt), state: "closed" }); close(old, 4409, "replaced by a newer registration"); }
    this.set(ws, { ...a, state: "registered", by: undefined, pub: b64u(pub), account: who.account, tokenId: who.id, seen: Date.now(), ...(r.look === 1 ? { looks: true as const } : {}), ...(run ? { run } : {}) });
    ws.send(JSON.stringify({ t: "ok", id }));
    const t = Math.floor(Date.now() / 1000);
    this.ctx.waitUntil(this.env.SHARE_DB!.prepare("UPDATE relay_tokens SET last_used = ?1, last_host = ?2 WHERE id = ?3").bind(t, id, who.id).run().catch(() => {}));
  }

  async connect(ws: WebSocket, a: ConnAtt, m: string | ArrayBuffer) {
    const r = jsonOf(m);
    // (by its key: what it's to sign, once; nothing is looked up before the signature is right)
    // (or by its token, with its key named beside it)
    if (r?.t === "connect" && (r.pub !== undefined || r.key !== undefined) && !a.session && !a.nonce) {
      const key = r.pub === undefined ? r.key : undefined;
      if (key !== undefined && !unb64u(key, 32)) { await this.fail(ws, a, 4401, "bad key"); return; }
      const nonce = b64u(crypto.getRandomValues(new Uint8Array(24)));
      this.set(ws, { ...a, nonce, ...(key === undefined ? {} : { key }) });
      ws.send(JSON.stringify({ t: "challenge", nonce, origin: a.origin }));
      return;
    }
    this.set(ws, { ...a, state: "checking" });
    const signs = a.nonce ? unb64u(a.key === undefined ? r?.pub : r?.key === a.key ? a.key : undefined, 32) : null;
    if (a.nonce && (r?.t !== "connect" || !signs || !verifySig(signs, (a.key === undefined ? connectText : reachText)(a.origin, a.id!, a.nonce), r.sig))) { await this.fail(ws, a, 4401, "bad signature"); return; }
    if (r?.t !== "connect") { await this.fail(ws, a, 4400, "say connect first"); return; }
    // (an agent outside's key admits it by itself; one named beside a token doesn't)
    const pub = a.key === undefined ? signs : null;
    // (the host's token first, checked again at each pipe asked for, whoever asks: a token revoked, or an account no
    // longer allowed, since the host registered ends its registration here, and every pipe to it)
    // (one that can't be looked at now ends nothing; no pipe is opened on it either)
    const h0 = this.registered();
    let unsure = false;
    if (h0) {
      const ha0 = this.att(h0) as HostAtt;
      let still = false;
      try { still = !!(await tokenById(this.env, ha0.tokenId)); } catch { unsure = true; }
      if (!still && !unsure) await this.revoked(ha0.tokenId ?? "");
    }
    // (then the client's account: its session's, or its token's)
    let who: { account: string; id?: string } | Token | null = null;
    try { who = a.session ? (accountAllowed(this.env, a.session) ? { account: a.session } : null) : await (pub ? keyAccount(this.env, idOf(pub)) : tokenAccount(this.env, r.token)); } catch { unsure = true; }
    let now = this.att(ws) as ConnAtt;
    if (now.state !== "checking") { this.pre.delete(ws); return; }
    const no = (code: number, why: string) => { this.pre.delete(ws); return this.fail(ws, this.att(ws), code, why); };
    if (unsure) return no(4408, UNSURE);
    if (!who) return no(4403, pub ? "not admitted: the person hasn't let this key in" : "not admitted: sign in");
    const notIts = "one" in who ? notItsHost(who, a.key) : null;
    if (notIts) return no(4403, notIts);
    // (the client's own token goes on the socket before it's checked once more, below: a revoke then either finds it
    // here or has already marked the token revoked, which that check sees)
    if (who.id) this.set(ws, { ...now, account: who.account, clientToken: who.id });
    // (after the awaits: the host now registered; a pipe only to a host of the client's own account: another account's
    // hosts aren't reachable, nor billed)
    const h = this.registered();
    if (!h) return no(4404, "host not connected");
    const account = (this.att(h) as HostAtt).account!;
    if (account !== who.account) return no(4403, "not admitted: not your host");
    const open = this.live("connect").filter((w) => (this.att(w) as ConnAtt).state === "open").length;
    if (open >= this.L.pipesPerId) return no(4429, "too many pipes");
    if (!(await this.take())) return no(4430, "pipes opened too fast: try again shortly");
    // (the last wait before the pipe is open.  The host was registered before it, so it's in its token's list of hosts, and
    // a revoke of the client's token, or the end of its session, which asks every host its account's tokens list, reaches
    // this object: either it finds the socket, or it came before this look, which then sees it)
    let live = true, notNow: string | null = null;
    // (a socket the Worker opened without saying which session, during a deploy: it comes again)
    if (a.session && !this.env.HOST_RELAY_SELF) { try { if (a.sid === undefined) unsure = true; else live = !!(await sessionLive(this.env, a.sid, a.session)); } catch { unsure = true; } }
    if (who.id) { try { const t = await tokenById(this.env, who.id); live = !!t; notNow = t && notItsHost(t, a.key); } catch { unsure = true; } }
    now = this.att(ws) as ConnAtt;
    if (now.state !== "checking") { this.pre.delete(ws); return; }
    if (unsure) return no(4408, UNSURE);
    if (!live) return no(4403, who.id ? "not admitted: the token was revoked" : "not admitted: sign in");
    if (notNow) return no(4403, notNow);
    if (this.registered() !== h) return no(4404, "host not connected");
    // (on a self-hosted site: the session still live now, whatever happened since the Worker checked it)
    const end = this.sessionEnd(now);
    if (end === null) return no(4403, "not admitted: sign in");
    const pipe = b64u(crypto.getRandomValues(new Uint8Array(16)));
    const t = Date.now();
    // (hostToken: the token of the registration it's admitted under, so that token's revoke ends it, whatever becomes of
    // that registration)
    this.set(ws, { ...now, state: "open", by: t + this.L.acceptMs, pipe, account, hostToken: (this.att(h) as HostAtt).tokenId, taken: false, openedAt: t, last: t, seen: t, up: 0, down: 0, reads: { client: r.reads === 1 }, flow: { up: { read: 0 }, down: { read: 0 } } });
    const pre = this.pre.get(ws);
    this.pre.delete(ws);
    if (pre?.msgs.length) await this.hold(ws, this.att(ws) as ConnAtt, pre.msgs);
    if (this.att(ws).state !== "open") return;
    h.send(JSON.stringify({ t: "open", pipe }));
    // (a client's token is used by the pipe it opens, as a host's by its registration: written once a minute at most)
    if (who.id) { const s = Math.floor(t / 1000); this.ctx.waitUntil(this.env.SHARE_DB!.prepare("UPDATE relay_tokens SET last_used = ?1 WHERE id = ?2 AND (last_used IS NULL OR last_used <= ?1 - 60)").bind(s, who.id).run().catch(() => {})); }
    await this.arm(Math.min(t + this.L.acceptMs, t + this.L.recheckMs, end ?? Infinity));
  }

  async accept(ws: WebSocket, a: AcceptAtt, m: string | ArrayBuffer) {
    const r = jsonOf(m);
    const c = this.clientOf(a.pipe);
    const ca = c ? (this.att(c) as ConnAtt) : null;
    const h = this.registered();
    const id = a.id;
    const pub = h ? unb64u((this.att(h) as HostAtt).pub, 32) : null;
    if (r?.t !== "accept" || r.id !== id || !c || !ca || ca.state !== "open" || ca.taken || !pub || !verifySig(pub, acceptText(a.origin, a.pipe), r.sig)) { await this.fail(ws, a, 4401, "bad accept"); return; }
    this.set(ws, { ...a, state: "taken", by: undefined });
    const reads = { ...ca.reads, host: r.reads === 1 };
    this.set(c, { ...ca, taken: true, by: undefined, last: Date.now(), reads });
    if (reads.client && reads.host) this.shareOut(c);
    await this.arm(Date.now() + this.L.pipeIdleMs);
    const held = await this.ctx.storage.list<string | ArrayBuffer>({ prefix: `h:${a.pipe}:` });
    if (held.size) await this.ctx.storage.delete([...held.keys()]);
    for (const x of held.values()) this.forward(c, x, true, ws);
  }

  /** Forward one message across a pipe; `client` is the pipe's client socket (whose attachment keeps the counts). */
  forward(client: WebSocket, m: string | ArrayBuffer, up: boolean, hostSide?: WebSocket) {
    const ca = this.att(client) as ConnAtt;
    const to = up ? hostSide ?? this.hostSideOf(ca.pipe!) : client;
    // (an end that takes part gets no text but the relay's own: marks.ts)
    if (!to || (typeof m === "string" && ca.reads?.[up ? "host" : "client"])) return;
    try { to.send(m); } catch { void this.endPipe(ca.pipe!, 1011, "send failed"); return; }
    const n = size(m), dir = up ? "up" : "down";
    const now: ConnAtt = { ...ca, last: Date.now(), up: (ca.up ?? 0) + (up ? n : 0), down: (ca.down ?? 0) + (up ? 0 : n) };
    this.mark(now, dir, to);
    this.set(client, now);
    const much = unproven(now, dir);
    // (too much waiting for a reader, or for this host's readers in all: what its socket says waits, the portable
    // server's, as host/src/relay/relay.ts does; elsewhere what's unproven)
    if (this.readers.sent(to, n) || (!says(to) && much > this.L.bufferedBytes)) { void this.endPipe(ca.pipe!, 4413, SLOW); return; }
    if (says(to)) { if (waits(to)) this.tooMuch(this.L.bufferedBytesPerId); }
    else if (much && (this.sum = this.sum === undefined ? this.unprovenInAll() : this.sum + n) > this.L.unprovenBytesPerId) this.tooMuch(this.L.unprovenBytesPerId);
    // (one that takes nothing, or doesn't answer, is given up by the alarm)
    this.watch(now, dir, to);
  }
  /** The alarm set for a reader that may have stopped, or that's asked about the little it hasn't said it read once it's quiet */
  watch(a: ConnAtt, dir: Dir, to: WebSocket) {
    const at = this.dueOf(a, dir, to) !== null ? this.look() : this.littleOf(a, dir, to) ? Date.now() + this.L.quietMs : null;
    if (at !== null && at < this.watched) { this.watched = at; void this.arm(at); }
  }
  /** Whether a little is unproven one way with no mark on its way: it counts for this host, though it was read long ago */
  littleOf(a: ConnAtt, dir: Dir, to: WebSocket) { return !says(to) && !a.flow?.[dir].mark && unproven(a, dir) >= QUIET_BYTES; }
  /** what's unproven of all this host's open pipes, kept along with each message and answer; undefined: to be added up again
   *  (a pipe ended, or the object was evicted) */
  sum: number | undefined;
  unprovenInAll() { return this.live("connect").reduce((t, w) => { const a = this.att(w) as ConnAtt; return t + unproven(a, "up") + unproven(a, "down"); }, 0); }
  /** Past what may wait for this host's readers in all: the pipe with the most waiting ends */
  tooMuch(limit: number) {
    const all = this.pipesWaiting();
    if (all.reduce((t, x) => t + x.w, 0) > limit) void this.endPipe(all.reduce((a, b) => (b.w > a.w ? b : a)).pipe, 4413, SLOW);
  }
  /** A mark after what was sent one way, when it's time for one (on `a`, the client's attachment, which the caller keeps) */
  mark(a: ConnAtt, dir: "up" | "down", to: WebSocket, quiet = false): boolean {
    const k = a.reads?.[dir === "up" ? "host" : "client"] && a.flow ? ask(a.flow[dir], a[dir] ?? 0, this.L, Date.now(), quiet) : null;
    if (!k) return false;
    a.flow = { ...a.flow!, [dir]: k.flow };
    try { to.send(k.text); } catch {}
    return true;
  }
  /** A text frame from the reader of one way: whether it's its answer to a mark, as a reader or as the other way's sender, and so not for the other side */
  proved(client: WebSocket, from: WebSocket, m: string | ArrayBuffer, dir: "up" | "down"): boolean {
    if (typeof m !== "string") return false;
    const a = this.att(client) as ConnAtt, f = a.reads?.[dir === "up" ? "host" : "client"] && a.flow ? answered(a.flow[dir], m) : null;
    if (!f) {
      const mine = dir === "up" ? "down" : "up", g = a.reads?.[dir === "up" ? "host" : "client"] && a.flow ? settled(a.flow[mine], m) : null;
      if (g) this.set(client, { ...a, flow: { ...a.flow!, [mine]: g } });
      return !!g;
    }
    const now: ConnAtt = { ...a, flow: { ...a.flow!, [dir]: f } };
    if (paces(a)) this.tell(now, dir, dir === "up" ? client : this.hostSideOf(a.pipe!), windowOf(this.ways(a.pipe!, dir), this.pacing().length, this.total(client), this.L));
    this.mark(now, dir, from);
    this.set(client, now);
    this.watch(now, dir, from);
    if (this.sum !== undefined) this.sum -= f.read - a.flow![dir].read;
    return true;
  }
  /** what may be unproven, or wait, for this host's readers in all */
  total(ws: WebSocket) { return says(ws) ? this.L.bufferedBytesPerId : this.L.unprovenBytesPerId; }
  pacing() { return this.live("connect").filter((w) => paces(this.att(w) as ConnAtt)); }
  /** the directions of this host's open pipes whose reader says what it has read, but not `pipe`'s `dir` */
  ways(pipe: string, dir: Dir) {
    return this.live("connect").map((w) => this.att(w) as ConnAtt).filter((a) => a.state === "open" && a.flow)
      .flatMap((a) => DIRS.filter((d) => a.reads?.[d === "up" ? "host" : "client"] && !(a.pipe === pipe && d === dir)).map((d) => ({ f: a.flow![d], sent: a[d] ?? 0 })));
  }
  /** The sender of one way told how much it may have on the way (on `a`, which the caller keeps) */
  tell(a: ConnAtt, dir: Dir, sender: WebSocket | undefined, max: number) {
    const k = told(a.flow![dir], max);
    a.flow = { ...a.flow!, [dir]: k.flow };
    try { for (const t of k.texts) sender?.send(t); } catch {}
  }
  /** A pipe whose two ends say what they've read opened (`c`, its client's side): the others' windows shrink to what each
   *  gets now, and it gets its own */
  shareOut(c: WebSocket) {
    const all = this.pacing(), total = this.total(c), most = share(all.length, total, this.L);
    for (const w of all) {
      const a = this.att(w) as ConnAtt, dirs = DIRS.filter((d) => a.flow![d].may! - a.flow![d].read > most);
      if (w === c || !dirs.length) continue;
      const h = this.hostSideOf(a.pipe!);
      for (const d of dirs) { this.tell(a, d, d === "up" ? w : h, most); const to = d === "up" ? h : w; if (to) { this.mark(a, d, to); this.watch(a, d, to); } }
      this.set(w, a);
    }
    for (const d of DIRS) { const a = this.att(c) as ConnAtt; this.tell(a, d, d === "up" ? c : this.hostSideOf(a.pipe!), windowOf(this.ways(a.pipe!, d), all.length, total, this.L)); this.set(c, a); }
  }
  /** The same from a side that still gets the rest of an ended pipe: its answers keep it from being given up */
  restProved(ws: WebSocket, m: string | ArrayBuffer) {
    const a = this.att(ws) as AcceptAtt, r = a.rest, f = r?.flow && typeof m === "string" ? answered(r.flow, m) : null;
    if (!r || !f) return;
    const k = ask(f, r.sent!, this.L);
    this.set(ws, { ...a, rest: { ...r, flow: k?.flow ?? f } });
    if (k) try { ws.send(k.text); } catch {}
  }
  /** when the reader of one way is given up: by what it said it read, or by what its socket still holds */
  dueOf(a: ConnAtt, dir: "up" | "down", to: WebSocket, now = Date.now()) {
    return a.reads?.[dir === "up" ? "host" : "client"] && a.flow ? dueAt(a.flow[dir], a[dir] ?? 0, this.L) : this.readers.due(to, now);
  }
  /** when a reader is looked at next: often enough that one that stopped is given up soon after its time */
  look(now = Date.now()) { return now + this.L.stalledMs / 4; }
  /** the alarm looks at the readers at this time at the latest */
  watched = Infinity;
  /** the pipes with something waiting for either side */
  pipesWaiting(): { pipe: string; w: number }[] {
    const by = new Map<string, number>();
    for (const c of this.live("connect")) { const a = this.att(c) as ConnAtt, w = says(c) ? 0 : unproven(a, "up") + unproven(a, "down"); if (a.pipe && w) by.set(a.pipe, w); }
    for (const s of [...this.live("connect"), ...this.live("accept"), ...this.resting().map((x) => x.w)]) { const p = (this.att(s) as ConnAtt | AcceptAtt).pipe, w = p ? waits(s) : 0; if (p && w) by.set(p, (by.get(p) ?? 0) + w); }
    return [...by].map(([pipe, w]) => ({ pipe, w }));
  }

  /** End a pipe: both its sides (every accept socket for it, taken or pending) closed with `code` when it's one a peer
   *  may see (4000-4999), else 1000; `from`, the side that caused it, gets `code` itself (1009 for its own frame).
   *  `left`: the side that closed by itself, if one did: the other gets what still waits for it first. It counts in this host's limit
   *  until then, and is given up as ever when it takes nothing (alarm). */
  async endPipe(pipe: string, code: number, reason: string, from?: WebSocket, left?: WebSocket) {
    for (const { w } of this.resting()) if ((this.att(w) as AcceptAtt).pipe === pipe) this.drop(w);
    const c = this.clientOf(pipe);
    const hs = this.live("accept").filter((w) => (this.att(w) as AcceptAtt).pipe === pipe);
    const ca = c ? (this.att(c) as ConnAtt) : null;
    const cc = code >= 4000 && code < 5000 ? code : 1000;
    this.sum = undefined;
    // (a side with much waiting is let go of at once, without the code: a close would first wait for it to read it all)
    let more = false;
    const end = (w: WebSocket, k: number) => {
      if (waits(w) <= this.L.stalledBytes) close(w, k, reason);
      else if (left && w !== left) { this.set(w, { ...(this.att(w) as AcceptAtt), rest: { code: k, reason, account: ca?.account, session: ca?.session, sid: ca?.sid, clientToken: ca?.clientToken, hostToken: ca?.hostToken, last: ca?.last, ...(ca?.reads?.[w === c ? "client" : "host"] && ca.flow ? { flow: ca.flow[w === c ? "down" : "up"], sent: ca[w === c ? "down" : "up"] } : {}) } }); more = true; }
      else this.drop(w);
    };
    // (what a side that is still there hadn't said it read: startAgain)
    const owed = (w: WebSocket, dir: Dir) => (w === left || says(w) || !ca ? undefined : unproven(ca, dir) || undefined);
    if (c && ca) { this.set(c, { ...ca, state: "closed", owed: owed(c, "down") }); end(c, c === from ? code : cc); }
    for (const h of hs) { const ha = this.att(h) as AcceptAtt; this.set(h, { ...ha, state: "closed", owed: ha.state === "taken" ? owed(h, "up") : undefined }); end(h, h === from ? code : ha.state === "taken" ? cc : 4408); }
    if (more) await this.arm(Date.now() + REST_MS);
    if (ca?.account && ca.openedAt) this.meter(ca.account, ca.up ?? 0, ca.down ?? 0);
    // (always by prefix: a pipe's held messages go with it, whatever its counts say)
    const held = await this.ctx.storage.list({ prefix: `h:${pipe}:` });
    if (held.size) await this.ctx.storage.delete([...held.keys()]);
    if (this.owed() > this.L.closedBytesPerId) await this.startAgain();
  }
  /** what the readers of ended pipes hadn't said they read, of those whose sockets are still there */
  owed() { return this.ctx.getWebSockets().reduce((t, w) => { const a = this.att(w) as ConnAtt; return t + (a.state === "closed" ? a.owed ?? 0 : 0); }, 0); }
  /** this object is about to start again: it takes nothing more */
  over = false;
  /** The last resort: a closed socket keeps what waits in it for as long as its peer neither reads nor goes, and nothing but
   *  the object's end takes it back.  So every connection of this host ends (the ends connect again), its usage written
   *  first. Never on the portable server, whose sockets are let go of (drop). */
  async startAgain() {
    if (this.over) return;
    this.over = true;
    try {
      for (const w of this.ctx.getWebSockets()) {
        const a = this.att(w);
        if (a.state === "closed") continue;
        this.set(w, { ...a, state: "closed" } as Att);
        if (a.k === "connect" && a.state === "open" && a.account && a.openedAt) this.meter(a.account, a.up ?? 0, a.down ?? 0);
      }
      await Promise.race([Promise.all([...this.metering]), new Promise((r) => setTimeout(r, METER_MS))]);
      // (no pipe is left to take what was held for it. A few at a time: a list brings them into memory)
      for (let h; (h = await this.ctx.storage.list({ prefix: "h:", limit: 32 })).size; ) await this.ctx.storage.delete([...h.keys()]);
      await this.ctx.storage.put("again", Date.now());
      await this.ctx.storage.setAlarm(Date.now() + this.L.registerMs);
      await this.ctx.storage.sync();
    } finally { this.ctx.abort("too much waiting in closed connections"); }
  }

  /** usage being written */
  metering = new Set<Promise<unknown>>();
  meter(account: string, up: number, down: number) {
    const db = this.env.SHARE_DB;
    if (!db) return;
    // (only while the account has relay tokens: a pipe that outlives its account's purge (which deletes them) leaves no row)
    const p: Promise<unknown> = db.prepare("INSERT INTO relay_usage (account_id, day, pipes, bytes_up, bytes_down) SELECT ?1, ?2, 1, ?3, ?4 WHERE EXISTS (SELECT 1 FROM relay_tokens WHERE account_id = ?1) ON CONFLICT (account_id, day) DO UPDATE SET pipes = pipes + 1, bytes_up = bytes_up + ?3, bytes_down = bytes_down + ?4")
      .bind(account, day(Date.now()), up, down).run().catch(() => {}).finally(() => this.metering.delete(p));
    this.metering.add(p);
    this.ctx.waitUntil(p);
  }

  // (a socket that went without a close has no reason of its own: Cloudflare's words for it aren't passed on)
  async webSocketClose(ws: WebSocket, code: number, reason: string, clean: boolean) { answer(ws, code, reason); await this.closed(ws, code, clean ? reason : ""); await this.gone(); }
  async webSocketError(ws: WebSocket) { await this.closed(ws, 1011, "error"); await this.gone(); }
  /** After the last socket closed: the alarm takes out what's stored (a host that comes right back finds it still). */
  async gone() { if (!this.anyLive()) await this.arm(Date.now() + this.L.registerMs); }
  async closed(ws: WebSocket, code: number, reason: string) {
    const a = this.att(ws);
    this.pre.delete(ws);
    if (a.state === "closed") return;
    if (a.k === "host") { this.set(ws, { ...a, state: "closed" }); this.silent(ws); return; }
    if (a.k === "accept" && a.state !== "taken") { this.set(ws, { ...a, state: "closed" }); return; }
    const pipe = a.k === "accept" ? a.pipe : a.pipe;
    if (pipe) await this.endPipe(pipe, code, String(reason ?? "").slice(0, 120), undefined, ws);
    else this.set(ws, { ...a, state: "closed" } as Att);
  }

  /** the alarm at `at` at the latest (an earlier one stays) */
  async arm(at: number) {
    const cur = await this.ctx.storage.getAlarm();
    if (cur === null || cur > at) await this.ctx.storage.setAlarm(at);
  }
  /** Deadlines and idle pipes: what's due is closed, and the alarm is set for the next one due. */
  async alarm() {
    await this.recheck();
    const now = Date.now();
    let next = Infinity;
    this.watched = Infinity;
    for (const w of this.ctx.getWebSockets()) {
      const a = this.att(w);
      if (a.state === "closed") {
        const r = (a as AcceptAtt).rest;
        if (!r) continue;
        // (so little waits that an ordinary close can bring it; or it stopped reading)
        if (waits(w) <= this.L.stalledBytes) { this.set(w, { ...(a as AcceptAtt), rest: undefined }); close(w, r.code, r.reason); }
        else if (this.sessionEnd(r) === null || (r.last ?? 0) + this.L.pipeIdleMs <= now || ((r.flow ? dueAt(r.flow, r.sent!, this.L) : this.readers.due(w, now)) ?? Infinity) <= now) this.drop(w);
        else next = Math.min(next, now + REST_MS);
        continue;
      }
      // (on a self-hosted site, a pipe ends with the session that admitted it, looked at again when it's due to end)
      const end = a.k === "connect" && a.state === "open" ? this.sessionEnd(a) : undefined;
      if (end === null) { await this.endPipe((a as ConnAtt).pipe!, 4403, "not admitted: the session ended"); continue; }
      if (end !== undefined) next = Math.min(next, end);
      // (when its admission is looked at again)
      next = Math.min(next, this.lookAt(a) ?? Infinity);
      if (a.k === "connect" && a.state === "open" && a.taken) {
        const due = (a.last ?? now) + this.L.pipeIdleMs;
        if (due <= now) { await this.endPipe(a.pipe!, 4408, "idle"); continue; }
        next = Math.min(next, due);
        // (a side that stopped reading: on Cloudflare one is known only when it says what it read)
        const h = this.hostSideOf(a.pipe!);
        // (a little that wasn't asked about: now it is)
        for (const [d, to] of [["down", w], ["up", h]] as const) if (to && this.littleOf(a, d, to) && this.mark(a, d, to, true)) this.set(w, a);
        const stop = Math.min(this.dueOf(a, "down", w, now) ?? Infinity, (h && this.dueOf(a, "up", h, now)) ?? Infinity);
        if (stop <= now) await this.endPipe(a.pipe!, 4413, SLOW);
        else if (stop !== Infinity) next = Math.min(next, stop, this.look(now));
        continue;
      }
      if (a.k === "host" && a.look !== undefined) { if (a.look <= now) this.tellLook(w, a, now); else next = Math.min(next, a.look); }
      if (a.by === undefined) continue;
      if (a.by > now) { next = Math.min(next, a.by); continue; }
      if (a.k === "connect" && a.state === "open") await this.endPipe(a.pipe!, 4408, "the host didn't answer");
      else { this.pre.delete(w); this.set(w, { ...a, state: "closed" } as Att); close(w, 4408, a.k === "host" ? "too slow to register" : a.k === "accept" ? "too slow to accept" : "too slow to connect"); }
    }
    // (a message that came meanwhile may want it sooner)
    this.watched = next = Math.min(next, this.watched);
    if (next !== Infinity) { await this.ctx.storage.setAlarm(Math.max(next, now + 10)); return; }
    // (nobody is here: nothing stays stored, so an id that was only ever asked for leaves nothing. The pipe-open bucket
    // stays until it would be full again anyway. No await between the look at the sockets and the write: one that opens
    // meanwhile sets its own alarm after it)
    const b = await this.ctx.storage.get<{ n: number; at: number }>("bucket");
    const full = b ? b.at + ((this.L.pipeOpenBurst - b.n) * 60_000) / this.L.pipeOpensPerMinute : 0;
    // (an awaited write ends the handler, so the closes above are sent now: without one, a close made in an alarm
    // with nothing after it waited for the object's next event)
    if (this.anyLive()) await this.ctx.storage.put("swept", now);
    else await (full > now ? this.ctx.storage.setAlarm(Math.ceil(full)) : this.ctx.storage.deleteAll());
  }
}
