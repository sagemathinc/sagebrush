// A self-hosted site's own relay (../sync-server.ts `relay`, web/cloud/hostrelay) on the whole site's server, over real
// connections: off unless asked for, and refused without its limits or a site origin; what the page is told; who gets a
// pipe; and everything that ends one: a revoked token, a sign-out, a disabled or deleted account, a reader that stopped
// reading, the relay turned off, a restart (with a real host's link, host/src/link/relaylink.ts, connected).
// (The relay's protocol, held messages and deadlines: relay-suite.ts runs the hosted relay's own suite here.)
//   bun web/cloud/portable/test/relay.ts <run dir>
import { existsSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { connect as tcp, type Socket } from "node:net";
import { join } from "node:path";
import { RELAY_FRAME, RELAY_WAITING, RELAY_WAITING_PER, startSyncServer, type SyncServerOptions } from "../sync-server";
import { PortableWebSocket, type PortableActor } from "../actor";
import { PortableDiskBucket } from "../r2-disk";
import { portableEnv } from "../workers-shim";
import { PortableAssets } from "../assets";
import { buildAssetManifest } from "../asset-manifest";
import { insertAccount, issueSession, SESSION, sha256Hex } from "../auth/store";
import { change } from "../auth/machine";
import { runCommand } from "../auth/control";
import { relaySelf } from "../../hostrelay/tokens.ts";
import { loadKeys } from "../../../../host/src/link/keys.ts";
import { relayLink } from "../../../../host/src/link/relaylink.ts";
import { acceptText, b64u, idOf, joinText, registerText, signer } from "../../../../host/src/relay/wire.ts";
import { slowLine } from "../../../../host/test/slow-line.mjs";
import { freePort } from "./free-port.ts";

const dir = process.argv[2];
if (!dir) throw new Error("usage: relay.ts <run dir>");
rmSync(dir, { recursive: true, force: true });
for (const d of ["assets", "data", "state"]) mkdirSync(join(dir, d), { recursive: true });
let failures = 0, count = 0;
const ok = (c: unknown, what: string, detail?: unknown) => {
  count++;
  if (!c) failures++;
  console.log(c ? "ok  " : "FAIL", what, c || detail === undefined ? "" : JSON.stringify(detail));
};
const until = async (f: () => unknown, ms = 5000) => {
  for (const end = Date.now() + ms; Date.now() < end; await Bun.sleep(20)) if (await f()) return true;
  return false;
};
setTimeout(() => { console.log("FAIL the suite finished within 120 s"); process.exit(1); }, 120_000).unref();

writeFileSync(join(dir, "assets/index.html"), "<h1>home</h1>");
writeFileSync(join(dir, "assets/404.html"), "<p>404</p>");
const assets = new PortableAssets(join(dir, "assets"), await buildAssetManifest(join(dir, "assets")));
const port = freePort();
const origin = `http://site.localhost:${port}`, wsOrigin = `ws://site.localhost:${port}`, host = `site.localhost:${port}`;
type Server = Awaited<ReturnType<typeof startSyncServer>>;
// (a server fills the Workers' one env and freezes it, once a process; here several start in turn, each filling it anew)
const freeze = Object.freeze;
Object.freeze = (<T>(o: T) => (o === portableEnv ? o : freeze(o))) as typeof Object.freeze;
const siteAt = (origin: string): NonNullable<SyncServerOptions["site"]> => ({ origin, filesOrigin: "http://files.localhost:1", assets, engines: new PortableDiskBucket(join(dir, "engines")), filesPort: 0, dailyHourUtc: 24 });
const start = (relay: SyncServerOptions["relay"], more: Partial<SyncServerOptions> = {}): Promise<Server> => startSyncServer({
  port, dataDir: join(dir, "data"), stateDir: join(dir, "state"), bucket: new PortableDiskBucket(join(dir, "bucket")),
  auth: { mode: "builtin", origin }, site: siteAt(origin),
  vars: { SESSION_KEY: "relay", SYNC_URL_KEY: "u", DEFAULT_LIMITS: JSON.stringify({ storage_bytes: 5 * 2 ** 30, max_file_bytes: 50 * 2 ** 20 }) },
  relay, ...more,
});
const stop = (s: Server) => { for (const k of Object.keys(portableEnv)) delete portableEnv[k]; s.server.stop(true); s.filesServer?.stop(true); s.runtime.closeAll(); s.d1.db.close(); };
const refusal = async (relay: SyncServerOptions["relay"], more: Partial<SyncServerOptions> = {}) => {
  try { stop(await start(relay, more)); return "started"; } catch (e) { return (e as Error).message; }
};
const at = (p: string, init: RequestInit = {}) => fetch(`http://127.0.0.1:${port}${p}`, { redirect: "manual", ...init, headers: { host, ...(init.headers as Record<string, string>) } });
const post = (p: string, body: unknown, cookie: string) => at(p, { method: "POST", headers: { origin, cookie, "content-type": "application/json" }, body: JSON.stringify(body) });

/** A socket: its messages in order, its close code, and whether it opened */
function sock(path: string, headers: Record<string, string> = {}) {
  const ws = new WebSocket(`ws://127.0.0.1:${port}${path}`, { headers: { host, ...headers } } as never);
  ws.binaryType = "arraybuffer";
  const got: (string | Uint8Array)[] = [];
  const L = {
    ws, got, code: null as number | null, reason: "",
    opened: new Promise<boolean>((r) => { ws.onopen = () => r(true); ws.addEventListener("close", () => r(false)); }),
    async next() { await until(() => got.length || L.code !== null); return got.shift() ?? null; },
    async json() { const m = await L.next(); return typeof m === "string" ? JSON.parse(m) : null; },
    async closed(ms = 5000) { await until(() => L.code !== null, ms); return L.code; },
  };
  ws.onmessage = (e) => got.push(typeof e.data === "string" ? e.data : new Uint8Array(e.data as ArrayBuffer));
  ws.addEventListener("close", (e) => { L.code = e.code; L.reason = e.reason; });
  return L;
}
type Sock = ReturnType<typeof sock>;
const newHost = () => signer(crypto.getRandomValues(new Uint8Array(32)));
type Key = ReturnType<typeof newHost>;
async function register(k: Key, token?: string, signs?: 1) {
  const c = sock(`/relay/v1/host?host=${idOf(k.pub)}`);
  const ch = await c.json();
  c.ws.send(JSON.stringify({ t: "register", pub: b64u(k.pub), sig: k.sign(registerText(ch?.origin, ch?.nonce)), token, signs }));
  return { c, ch, ok: (await c.json())?.t === "ok" };
}
async function client(id: string, o: { cookie?: string; token?: string; origin?: string } = {}) {
  const c = sock(`/relay/v1/connect?host=${id}`, { origin: o.origin ?? origin, ...(o.cookie ? { cookie: o.cookie } : {}) });
  if (await c.opened) c.ws.send(JSON.stringify({ t: "connect", ...(o.token ? { token: o.token } : {}) }));
  return c;
}
async function accept(k: Key, pipe: string) {
  const a = sock(`/relay/v1/accept?pipe=${pipe}&host=${idOf(k.pub)}`);
  await a.opened;
  a.ws.send(JSON.stringify({ t: "accept", id: idOf(k.pub), sig: k.sign(acceptText(wsOrigin, pipe)) }));
  return a;
}
/** A pipe, open both ways */
async function pipe(k: Key, control: Sock, o: Parameters<typeof client>[1]) {
  const c = await client(idOf(k.pub), o);
  const a = await accept(k, (await control.json())?.pipe);
  c.ws.send("hello");
  return { c, a, open: (await a.next()) === "hello" };
}

// ---- off by default, and refused where it couldn't be safe
let s = await start(undefined);
const person = (email: string) => {
  const id = insertAccount(s.d1.db, { email, role: "user", actor: "host", v: null });
  return { id, email, signIn: () => {
    const { credential_generation } = s.d1.db.query("SELECT credential_generation FROM selfhost_accounts WHERE account_id = ?").get(id) as { credential_generation: number };
    return `${SESSION}=${(issueSession(s.d1.db, { account_id: id, credential_generation }) as { token: string }).token}`;
  } };
};
const ann = person("ann@example.org"), bob = person("bob@example.org");
let annC = ann.signIn();
const bobC = bob.signIn();
const me = async (cookie: string) => { const r = await at("/api/share/me", { headers: { cookie } }); return { status: r.status, type: r.headers.get("content-type"), cache: r.headers.get("cache-control"), body: await r.json() }; };
const upgrade = { connection: "Upgrade", upgrade: "websocket", "sec-websocket-version": "13", "sec-websocket-key": "dGhlIHNhbXBsZSBub25jZQ==" };
const unrouted = async () => [(await at(`/relay/v1/connect?host=${"a".repeat(26)}`, { headers: upgrade })).status, (await at("/api/relay/v1/tokens", { headers: { cookie: annC } })).status].join();
ok((await unrouted()) === "404,404", "off unless asked for: the relay's sockets and tokens are 404", await unrouted());
{ const m = await me(annC); ok(m.status === 200 && !("relay" in m.body), "…and the page isn't told of a relay", m); }
stop(s);
ok(/HOST_RELAY_PREAUTH/.test(await refusal({ accounts: "*", limits: { HOST_RELAY_PREAUTH: null } })), "relay on without the limit on sockets: refused at start");
ok(/HOST_RELAY_REG/.test(await refusal({ accounts: "*", limits: { HOST_RELAY_REG: null } })), "…and without the limit on registrations");
ok(/own origin/.test(await refusal({ accounts: "*" }, { site: undefined })), "relay on without a site origin: refused at start");
const warned: string[] = [];
console.warn = (...a: unknown[]) => void warned.push(a.join(" "));
{
  const on = async (o: string, trustedProxy?: string) => { warned.length = 0; await refusal({ accounts: "*" }, { trustedProxy, auth: { mode: "builtin", origin: o }, site: { ...siteAt(o) } }); return warned.filter((w) => /no trusted_proxy is set/.test(w)).length; };
  ok((await on("https://math.example.edu")) === 1 && (await on("https://math.example.edu", "127.0.0.1")) === 0 && (await on(origin)) === 0, "an https site with the relay on and no trusted_proxy: a warning at start; none with one, nor on http");
  warned.length = 0;
}

{
  // (a Worker's binding is text or JSON: none makes a hosted site say it)
  const said = ["self", "1", true, 1, {}, { on: true }, { on: "true", allows: "*" }].filter((v) => { try { return relaySelf({ HOST_RELAY_SELF: v } as never, "a"); } catch { return false; } });
  ok(said.length === 0, "no text or JSON binding of this server's name makes a site say it serves its own relay", said);
}

// ---- on: what the page is told, and tokens
// (all of this file comes from one address: more sockets a minute than one may open)
s = await start({ accounts: "*", limits: { HOST_RELAY_PREAUTH: [1000, 60] } });
{
  const m = await me(annC);
  ok(m.body.relay === "self" && /^application\/json/.test(m.type ?? "") && m.cache === "no-store", "on: GET /api/share/me says relay \"self\", as JSON, not to be stored", m);
  ok((await at("/api/share/me")).status === 401, "…to a signed-in account only");
  // (the same server's relay, and a site whose sign-in isn't its own, as a hosted one's: its answer never has the field)
  const { handleShare } = await import("../../share/server.ts");
  const hosted = { ...portableEnv, AUTH_PROVIDER: undefined, SHARE_DEV: "1", DEV_AUTH_TOKEN: "dev" } as never, ctx = { waitUntil: (p: Promise<unknown>) => void p.catch(() => {}) } as never;
  const dev = await handleShare(new Request(`${origin}/auth/dev`, { method: "POST", headers: { origin, "content-type": "application/json" }, body: JSON.stringify({ token: "dev", account_id: ann.id }) }), hosted, ctx);
  const cookie = (dev?.headers.getSetCookie() ?? []).map((c) => c.split(";")[0]).join("; ");
  const h = await handleShare(new Request(`${origin}/api/share/me`, { headers: { cookie } }), hosted, ctx), hb = (await h?.json()) as object;
  ok(h?.status === 200 && !("relay" in hb), "…and never by a site whose sign-in isn't its own, even with this relay bound", hb);
}
const newToken = async (cookie: string) => (await (await post("/api/relay/v1/tokens", { label: "box" }, cookie)).json()) as { id: string; token: string };
const annT = await newToken(annC), bobT = await newToken(bobC);
// (each is used for many hosts here, as only a token made before migration 0036 may be)
s.d1.db.query("UPDATE relay_tokens SET one_host = NULL WHERE id IN (?1, ?2)").run(annT.id, bobT.id);
const K = newHost(), id = idOf(K.pub);
let H = await register(K, annT.token);
ok(H.ok && H.ch.origin === wsOrigin, "a host registers with its token, signing for the site's own origin", H.ch);

// ---- who gets a pipe
{
  const p = await pipe(K, H.c, { cookie: annC });
  ok(p.open, "a browser signed in on the site: a pipe to its own account's host");
  // (messages on both sides of the accept: every one, in order, though those before it went through storage)
  const c = await client(id, { cookie: annC });
  const o = await H.c.json();
  for (let i = 0; i < 100; i++) c.ws.send(`m${i}`);
  const taking = accept(K, o.pipe);
  for (let i = 100; i < 400; i++) { c.ws.send(`m${i}`); if (i % 10 === 0) await Bun.sleep(0); }
  const a = await taking;
  await until(() => a.got.length === 400);
  ok(a.got.join() === Array.from({ length: 400 }, (_, i) => `m${i}`).join(), "messages sent before, during and after the host's accept arrive once each, in order", a.got.length);
  ok((await (await client(id, { cookie: bobC })).closed()) === 4403, "another account's browser: 4403");
  ok((await (await client(id, { token: bobT.token })).closed()) === 4403, "another account's token: 4403");
  const wrong = await client(id, { cookie: annC, origin: "http://evil.example" });
  ok((await wrong.opened) && (await wrong.closed()) === 4403, "a wrong Origin counts as no session: not refused at the upgrade, then 4403");
  ok((await pipe(K, H.c, { cookie: bobC, origin: "http://evil.example", token: annT.token })).open, "…and with a relay token, that token's account");
  p.c.ws.send(new Uint8Array(65_536));
  ok((await p.c.closed()) === 1009 && (await p.a.closed()) === 1000, "a frame over 65,535 bytes: 1009 to its sender, the pipe ended");
}

// ---- a reader that stopped reading
/** A WebSocket client by hand, so it can stop reading: its socket, once upgraded */
const byHand = (path: string, headers: Record<string, string>, first: string | null, allowHalfOpen = false) => new Promise<Socket>((resolve, reject) => {
  const t = tcp({ port, host: "127.0.0.1", allowHalfOpen }, () => t.write(`GET ${path} HTTP/1.1\r\n${Object.entries({ host, ...upgrade, ...headers }).map(([k, v]) => `${k}: ${v}\r\n`).join("")}\r\n`));
  t.once("error", reject);
  t.once("data", (b) => {
    if (!String(b).startsWith("HTTP/1.1 101")) return reject(new Error(String(b)));
    t.pause();
    if (first === null) return resolve(t);
    const m = Buffer.from(first), mask = Buffer.alloc(4);
    t.write(Buffer.concat([m.length < 126 ? Buffer.from([0x81, 0x80 | m.length]) : Buffer.from([0x81, 0xfe, m.length >> 8, m.length & 255]), mask, m]));
    resolve(t);
  });
});
/** `from` sends until its pipe is closed, or 128 MiB went */
const flood = async (from: Sock) => {
  const m = new Uint8Array(65_000);
  let sent = 0;
  for (; from.code === null && sent < 128 * 2 ** 20; sent += m.length) { from.ws.send(m); if (sent % (m.length * 8) === 0) await Bun.sleep(1); }
  return { code: await from.closed(), sent };
};
// (the objects there are, each with its sockets: looked at, never asked for by name, which would make one)
const objects = async () => (await s.runtime.health()).actors as { name: string; sockets: number }[];
const socketsOf = async (hostId = id) => (await objects()).find((o) => o.name === hostId)?.sockets ?? 0;
{
  const before = await socketsOf();
  const t = await byHand(`/relay/v1/connect?host=${id}`, { origin, cookie: annC }, JSON.stringify({ t: "connect" }));
  const a = await accept(K, (await H.c.json()).pipe);
  const r = await flood(a);
  ok(r.code === 4413 && r.sent < 64 * 2 ** 20, "a client that stops reading, its host sending on: the pipe ends with 4413 at the limit", r);
  ok(await until(async () => (await socketsOf()) === before), "…and the relay holds neither of its sockets after");
  t.destroy();
  const c = await client(id, { cookie: annC });
  const o = await H.c.json();
  const h = await byHand(`/relay/v1/accept?pipe=${o.pipe}&host=${id}`, {}, JSON.stringify({ t: "accept", id, sig: K.sign(acceptText(wsOrigin, o.pipe)) }));
  await Bun.sleep(100);
  const r2 = await flood(c);
  ok(r2.code === 4413 && r2.sent < 64 * 2 ** 20, "a host that stops reading: the same", r2);
  h.destroy();
  // (the transport dropping a message: 0 from Bun's send; what is sent waits on a commit first)
  const raw = { send: () => false as const, close() {} };
  const w = new PortableWebSocket({ generation: 0, output: (f: () => void) => f() } as unknown as PortableActor, raw);
  w.send("x");
  ok(w.bufferedAmount === Infinity, "a message the transport dropped counts as too much waiting");
}
{
  // (the same limits as the self-hosted relay's: host/test/test-relay-readers.mjs. A shorter time to take nothing, here)
  // (imported here: it needs the server's stand-in for cloudflare:workers)
  const { HOST_RELAY_LIMITS } = await import("../../hostrelay/relay.ts");
  const MiB = 2 ** 20, was = HOST_RELAY_LIMITS.stalledMs, K = newHost(), H = await register(K, annT.token), line = (rate: number) => slowLine(port, `/relay/v1/connect?host=${idOf(K.pub)}`, JSON.stringify({ t: "connect" }), { rate, host, headers: { origin, cookie: annC } });
  const send = (a: Sock, bytes: number) => { let n = 0; for (; n < bytes; n += 60_000) a.ws.send(new Uint8Array(60_000)); return n; };
  const open = async (rate: number) => { const c = await line(rate); return { c, a: await accept(K, (await H.c.json()).pipe) }; };
  HOST_RELAY_LIMITS.stalledMs = 1500;
  const slow = await open(4 * MiB), stopped = await open(0), t0 = Date.now(), n = send(slow.a, 16 * MiB);
  send(stopped.a, 16 * MiB);
  // (well before the 10 s after which another alarm would find it)
  ok((await stopped.a.closed(15_000)) === 4413 && Date.now() - t0 >= 1400 && Date.now() - t0 < 6000, "a client that takes nothing: its pipe ends after stalledMs, 4413", [stopped.a.code, Date.now() - t0]);
  stopped.c.rate = 64 * MiB;
  ok(await until(() => stopped.c.gone, 5000) && stopped.c.bytes < n, "…and what waited for it is let go of", stopped.c.bytes);
  ok(await until(() => slow.c.bytes >= n || slow.c.gone, 30_000) && slow.c.bytes === n && slow.a.code === null && Date.now() - t0 > 2500, "a message of 16 MiB to a slow client arrives whole, though it takes longer than that", [slow.c.bytes, n, slow.a.code, Date.now() - t0]);
  slow.c.end();
  // (one that read a while, then stopped: its time starts then, and is up soon after)
  HOST_RELAY_LIMITS.stalledMs = 2400;
  const later = await open(4 * MiB);
  send(later.a, 18 * MiB); await Bun.sleep(600); later.c.rate = 0; const t1 = Date.now();
  ok((await later.a.closed(15_000)) === 4413 && Date.now() - t1 < 1.25 * 2400 + 700, "a client that stops after a while: its pipe ends within a quarter more than stalledMs", [later.a.code, Date.now() - t1]);
  later.c.end();
  HOST_RELAY_LIMITS.stalledMs = 1500;
  // (the sender is done and closes: the reader gets the rest, then the close)
  const rest = await open(4 * MiB), m = send(rest.a, 16 * MiB);
  await Bun.sleep(300); rest.a.ws.close(4001, "done");
  ok(await until(() => rest.c.gone, 20_000) && rest.c.bytes === m && rest.c.code === 4001, "a sender closes while much waits: the reader gets the whole message, then the close", [rest.c.bytes, m, rest.c.code]);
  const left = await open(0), k = send(left.a, 16 * MiB);
  await Bun.sleep(300); left.a.ws.close(4001, "done"); const t2 = Date.now();
  await Bun.sleep(4000); left.c.rate = 64 * MiB;
  ok(await until(() => left.c.gone, 5000) && left.c.bytes < k, "…and one that takes nothing is given up, though the sender is gone", [left.c.bytes, k, Date.now() - t2]);
  // (one that says what it has read goes on saying so: so slow that nothing leaves this machine's buffers for longer than
  // stalledMs, it gets the rest all the same)
  {
    const slowest = HOST_RELAY_LIMITS.slowestBytesPerS;
    HOST_RELAY_LIMITS.stalledMs = 400; HOST_RELAY_LIMITS.slowestBytesPerS = 100_000;
    // (`reader`: the side that reads slowly, the client or the host's)
    const says = async (K: ReturnType<typeof newHost>, H: Awaited<ReturnType<typeof register>>, reader: "client" | "host", answers: boolean) => {
      const opts = { rate: 0, host };
      let c: Awaited<ReturnType<typeof slowLine>>, a: Sock;
      if (reader === "client") {
        c = await slowLine(port, `/relay/v1/connect?host=${idOf(K.pub)}`, JSON.stringify({ t: "connect", reads: 1 }), { ...opts, headers: { origin, cookie: annC } });
        a = await accept(K, (await H.c.json()).pipe);
      } else {
        a = await client(idOf(K.pub), { cookie: annC });
        const pipe = (await H.c.json()).pipe;
        c = await slowLine(port, `/relay/v1/accept?pipe=${pipe}&host=${idOf(K.pub)}`, JSON.stringify({ t: "accept", id: idOf(K.pub), sig: K.sign(acceptText(wsOrigin, pipe)), reads: 1 }), opts);
      }
      await Bun.sleep(100);
      return { answers, a, c };
    };
    const run = async ({ answers, a, c }: Awaited<ReturnType<typeof says>>) => {
      let marks = 0;
      c.onText = (t: string) => { if (t.startsWith('{"t":"mark"')) { marks++; if (answers) c.say(t); } };
      // (as much as may wait for one reader: a machine's own buffers take 7 MB of it, or 14 MB and more, and with 1 MiB or
      // less left here it's an ordinary close)
      const n = send(a, HOST_RELAY_LIMITS.bufferedBytes - MiB / 8);
      // (it reads nothing before the sender is gone: how much a first read takes is up to the machine)
      await Bun.sleep(300); a.ws.close(4001, "done"); await Bun.sleep(100); const early = marks; c.rate = MiB / 4;
      // (its first mark is due after 0.4 s, and 3 s for the 300 kB before it)
      await Bun.sleep(6900); c.rate = 64 * MiB;
      await until(() => c.gone, 15_000);
      return { n, bytes: c.bytes, code: c.code, early, marks };
    };
    // (the two readers of a pair at one host, whose alarm then has both to look at; the pairs at a host each, as what may
    // wait for one host is 64 MiB in all)
    const pair = async (reader: "client" | "host") => {
      const K = newHost(), H = await register(K, annT.token), both = [await says(K, H, reader, true), await says(K, H, reader, false)];
      return { H, both };
    };
    const pairs = [await pair("client"), await pair("host")];
    const [yes, no, hostYes, hostNo] = await Promise.all(pairs.flatMap((p) => p.both).map(run));
    for (const { H } of pairs) H.c.ws.close();
    ok(yes.bytes === yes.n && yes.code === 4001, "a sender closes while much waits for a very slow reader that answers its marks: it gets the whole message, then the close", yes);
    ok(yes.early === 0 && yes.marks > 1, "…asked again about the rest after its first answer", yes);
    ok(no.bytes < no.n && no.code !== 4001, "…and one that doesn't answer them is given up", no);
    ok(hostYes.bytes === hostYes.n && hostYes.code === 4001, "…the same with the host's side as the slow reader", hostYes);
    ok(hostNo.bytes < hostNo.n && hostNo.code !== 4001, "…and given up when it doesn't answer", hostNo);
    HOST_RELAY_LIMITS.stalledMs = 1500; HOST_RELAY_LIMITS.slowestBytesPerS = slowest;
  }
  // (clients that read nothing, one after another until the 64 MiB of one host are passed; the first has the most.)
  HOST_RELAY_LIMITS.stalledMs = 60_000;
  const many = [await open(0)];
  send(many[0].a, 19 * MiB); await Bun.sleep(300);
  while (many.length < 12 && !many.some((p) => p.a.code !== null)) { const p = await open(0); many.push(p); send(p.a, 15 * MiB); await Bun.sleep(300); }
  const codes = many.map((p) => p.a.code);
  ok(codes.length > 4 && codes[0] === 4413 && codes.slice(1).every((c) => c === null), "over what may wait for one host: the pipe with the most waiting ends, and only that one", codes);
  for (const p of many) p.c.end();
  H.c.ws.close();
  HOST_RELAY_LIMITS.stalledMs = was;
}

// ---- a revoked token
{
  const t = await newToken(annC), k = newHost(), h = await register(k, t.token);
  const p = await pipe(k, h.c, { cookie: annC });
  ok(p.open && (await post("/api/relay/v1/tokens/revoke", { id: t.id }, annC)).status === 200, "(a pipe to a host, whose token is then revoked)");
  ok((await p.c.closed()) === 4403 && (await p.a.closed()) === 4403 && (await h.c.closed()) === 4403, "a revoked token ends the host's registration and its open pipes");
}
// ---- the same from the command line, which makes tokens for a person
{
  const cmd = (c: Parameters<typeof runCommand>[2]) => runCommand(s.d1.db, s.revoke, c, "builtin", s.relay) as Promise<{ ok: boolean; error?: string; relay_token?: string; relay_tokens?: { id: string; label: string; revoked: number | null }[] }>;
  const made = await cmd({ op: "relay-token", email: ann.email, label: "cli box" });
  const k = newHost(), h = await register(k, made.relay_token!);
  const p = await pipe(k, h.c, { cookie: annC });
  ok(/^sbr_[A-Za-z0-9_-]{43}$/.test(made.relay_token ?? "") && h.ok && p.open, "admin relay-token: a token that registers a host as that account's", made);
  const listed = (await cmd({ op: "relay-tokens", email: ann.email })).relay_tokens!.find((x) => x.label === "cli box")!;
  ok(listed && !JSON.stringify(listed).includes(made.relay_token!) && !s.d1.db.query("SELECT 1 FROM relay_tokens WHERE hash = ?").get(made.relay_token!), "relay-tokens lists it by id and label; the token itself isn't kept", listed);
  {
    // (its host is k now, for good)
    const q = await pipe(k, h.c, { token: made.relay_token! });
    const X = newHost(), other = await register(X, made.relay_token!), no = await other.c.closed();
    const again = await register(k, made.relay_token!, 1), bare = await client(idOf(k.pub), { token: made.relay_token! }), said = await bare.closed();
    ok(!other.ok && no === 4429 && /belongs to another host/.test(other.c.reason) && again.ok && said === 4403 && /needs an update/.test(bare.reason), "…that host's alone: another is refused in words, and once its host has said that it signs the token alone opens nothing", [no, other.c.reason, again.ok, said, bare.reason]);
    ok(q.open && (await q.c.closed()) === 4403 && p.c.code === null, "…and what the token alone had opened before that ends; the browser's stays", [q.open, q.c.code, p.c.code]);
    h.c = again.c;
  }
  ok((await cmd({ op: "relay-revoke", email: bob.email, id: listed.id })).ok === false && p.c.code === null, "relay-revoke under another account: refused");
  ok((await cmd({ op: "relay-revoke", email: ann.email, id: listed.id })).ok && (await p.c.closed()) === 4403 && (await h.c.closed()) === 4403, "relay-revoke: the host and its open pipe end");
  ok((await cmd({ op: "relay-token", email: "nobody@example.org" })).ok === false, "a token for an email with no account: refused");
  // (revoked tokens' rows: the 50 newest stay, as on the site)
  const acc = (s.d1.db.query("SELECT account_id AS a FROM relay_tokens WHERE id = ?").get(listed.id) as { a: string }).a;
  const row = (tid: string) => [s.d1.db.query("SELECT COUNT(*) AS n FROM relay_tokens WHERE id = ?").get(tid), s.d1.db.query("SELECT COUNT(*) AS n FROM relay_token_hosts WHERE token_id = ?").get(tid)].map((x) => (x as { n: number }).n).join();
  s.d1.db.query("UPDATE relay_tokens SET revoked = 1 WHERE id = ?").run(listed.id);
  for (let i = 0; i < 50; i++) s.d1.db.query("INSERT INTO relay_tokens (id, hash, account_id, label, created, revoked) VALUES (?1, ?2, ?3, 'newer', 2, 2)").run(`rtcli${String(i).padStart(11, "0")}`, `cli ${i}`, acc);
  const was = row(listed.id), after = await cmd({ op: "relay-token", email: ann.email, label: "one more" });
  ok(was === "1,1" && after.ok && row(listed.id) === "0,0" && row("rtcli00000000000") === "1,0", "relay-token: the oldest revoked token past 50 goes, with its host's row; the 50 newest stay", { was, now: row(listed.id) });
  s.d1.db.query("DELETE FROM relay_tokens WHERE id LIKE 'rtcli%'").run();
}

// ---- the portable token commands share a table with keys, but not their quota or their list
{
  const owner = person("keys@example.org"), cookie = owner.signIn(), key = newHost();
  const enroll = () => {
    const until = Date.now() + 60_000;
    return post("/api/relay/v1/keys", { account: owner.id, label: "agent", pub: b64u(key.pub), until, sig: key.sign(joinText(wsOrigin, until)) }, cookie);
  };
  const admin = (op: string, id?: string) => runCommand(s.d1.db, s.revoke, { op, email: owner.email, id }, "builtin", s.relay);
  const enrolled = await enroll();
  let made = 0;
  for (let i = 0; i < 50; i++) if ((await admin("relay-token")).ok) made++;
  const listed = await admin("relay-tokens");
  ok(enrolled.ok && made === 50 && !(await admin("relay-token")).ok && listed.ok && listed.relay_tokens?.length === 50 && listed.relay_tokens.every(t => t.id.startsWith("rt")),
    "admin relay-token: all 50 tokens beside a key, and only those tokens listed", { enrolled: enrolled.status, made });
  const first = await register(key);
  const revoked = await admin("relay-revoke", "rk" + idOf(key.pub));
  const again = await enroll(), second = await register(key);
  ok(first.ok && !revoked.ok && again.ok && second.ok, "admin relay-revoke accepts only tokens and leaves a key usable on re-enrollment");
  first.c.ws.close(); second.c.ws.close();
}

// ---- a client's own token revoked, from the command line and on the site: the pipe it opened ends
{
  const cmd = (c: Parameters<typeof runCommand>[2]) => runCommand(s.d1.db, s.revoke, c, "builtin", s.relay) as Promise<{ ok: boolean; relay_token?: string; relay_tokens?: { id: string; label: string }[] }>;
  for (const how of ["relay-revoke", "the site's route"]) {
    const token = (await cmd({ op: "relay-token", email: ann.email, label: how })).relay_token!;
    const tid = (await cmd({ op: "relay-tokens", email: ann.email })).relay_tokens!.find((x) => x.label === how)!.id;
    const p = await pipe(K, H.c, { token }), other = await pipe(K, H.c, { token: annT.token });
    const done = how === "relay-revoke" ? (await cmd({ op: "relay-revoke", email: ann.email, id: tid })).ok : (await post("/api/relay/v1/tokens/revoke", { id: tid }, annC)).status === 200;
    ok(p.open && done && (await p.c.closed()) === 4403 && (await p.a.closed()) === 4403, `a client's token revoked (${how}): the pipe it opened ends, both sides`, p.c.code);
    ok(other.open && other.c.code === null && H.c.code === null, "…the host's registration and another token's pipe stay");
    other.c.ws.close(); await other.a.closed();
  }
}

// ---- signing out, with a pipe open
{
  const other = ann.signIn();
  const gone = await pipe(K, H.c, { cookie: annC }), stays = await pipe(K, H.c, { cookie: other }), byToken = await pipe(K, H.c, { token: annT.token });
  ok(gone.open && stays.open && byToken.open, "(three pipes: two sessions of one account, and a client with a token)");
  ok((await at("/auth/logout", { method: "POST", headers: { origin: "http://evil.example", cookie: annC } })).status === 403 && gone.c.code === null, "a sign-out from another origin: refused, nothing ends");
  ok((await post("/auth/logout", {}, annC)).status === 200, "(signed out in one browser)");
  ok((await gone.c.closed()) === 4403 && (await gone.a.closed()) === 4403, "signing out ends the pipes that session opened, both sides");
  await Bun.sleep(100);
  ok(stays.c.code === null && byToken.c.code === null && H.c.code === null, "…and only those: the other browser's, the token's and the host's registration stay");
  ok((await (await client(id, { cookie: annC })).closed()) === 4403, "…and the ended session opens no other");
  annC = other;
}

// ---- a sign-out while a connect is on its way: held between the session's check and the relay's object, until the sign-out
// has answered
{
  const c1 = ann.signIn(), get = s.runtime.get.bind(s.runtime);
  let held = false, go!: () => void;
  const gate = new Promise<void>((r) => (go = r));
  (s.runtime as { get: unknown }).get = (cls: string, name: string) => (cls === "HostRelay" && !held ? ((held = true), gate.then(() => get(cls, name))) : get(cls, name));
  const c = sock(`/relay/v1/connect?host=${id}`, { origin, cookie: c1 });
  await until(() => held);
  const out = (await post("/auth/logout", {}, c1)).status;
  go();
  delete (s.runtime as { get?: unknown }).get;
  if (await c.opened) c.ws.send(JSON.stringify({ t: "connect" }));
  ok(held && out === 200 && (await c.closed()) === 4403, "a sign-out that answers while a connect is on its way: no pipe opens under the ended session", { out, code: c.code });
}

// ---- sessions that expired with a pipe open: every account-wide change ends those pipes too, and so does a sign-out with
// a pending cookie; and on its own, a pipe ends when its session does
{
  const expire = (cookie: string, inS: number) => s.d1.db.query("UPDATE sessions SET expires = ?1 WHERE token_hash = ?2").run(Math.floor(Date.now() / 1000) + inS, sha256Hex(cookie.split("=")[1]));
  const cmd = (op: string, email: string) => runCommand(s.d1.db, s.revoke, { op, email }, "builtin", s.relay);
  const how: Record<string, (p: ReturnType<typeof person>) => Promise<unknown>> = {
    "a password reset": (p) => cmd("reset", p.email),
    "a demotion": (p) => cmd("demote", p.email),
    "a relink": (p) => change(s.d1.db, p.id, "relink", { kind: "host" }, s.revoke),
    "a password change": (p) => change(s.d1.db, p.id, "password", { kind: "host" }, s.revoke),
  };
  let n = 0;
  for (const [what, f] of Object.entries(how)) {
    const p = person(`wide${n++}@example.org`), live = p.signIn(), old = p.signIn(), t = await newToken(live), k = newHost(), h = await register(k, t.token);
    const a = await pipe(k, h.c, { cookie: live }), b = await pipe(k, h.c, { cookie: old }), byToken = await pipe(k, h.c, { token: t.token });
    expire(old, -5);
    await f(p);
    ok(a.open && b.open && (await a.c.closed()) === 4403 && (await b.c.closed()) === 4403, `${what}: every pipe the account's sessions opened ends, one whose session had expired too`, [a.c.code, b.c.code]);
    ok(byToken.open && byToken.c.code === null && h.c.code === null, "…a token's pipe and the host's registration stay");
    h.c.ws.close(); byToken.c.ws.close();
  }
  const e = ann.signIn(), p = await pipe(K, H.c, { cookie: e });
  expire(e, -5);
  await post("/auth/logout", {}, `${e}; __Host-sb_pending=gone`);
  ok(p.open && (await p.c.closed()) === 4403, "a sign-out with an expired session and an old pending cookie: that session's pipe ends", p.c.code);
  const e2 = ann.signIn(), kept = ann.signIn(), p2 = await (expire(e2, 3), expire(kept, 3), pipe(K, H.c, { cookie: e2 })), p3 = await pipe(K, H.c, { cookie: kept });
  expire(kept, 3600); // (used meanwhile, as any request moves its end)
  ok(p2.open && p3.open && (await p2.c.closed(8000)) === 4403, "a session that ends by itself: its pipe ends then", p2.c.code);
  await Bun.sleep(500);
  ok(p3.c.code === null, "…and one used meanwhile, whose end has moved, keeps its pipe");
  p3.c.ws.close(); await p3.a.closed();
}

// ---- an account disabled, and one that deletes its data, with a pipe open
{
  const cat = person("cat@example.org"), catC = cat.signIn(), t = await newToken(catC), k = newHost();
  let h = await register(k, t.token);
  const byToken = await pipe(k, h.c, { token: t.token });
  const cmd = (op: string) => runCommand(s.d1.db, s.revoke, { op, email: cat.email }, "builtin", s.relay);
  // (no session at all: only the token and the host are there to end)
  s.d1.db.query("DELETE FROM sessions WHERE account_id = ?").run(cat.id);
  ok(byToken.open && (await cmd("disable")).ok, "(an account with a host and a pipe is disabled)");
  ok((await byToken.c.closed()) === 4403 && (await h.c.closed()) === 4403, "a disabled account's pipes and its hosts' registrations end");
  ok(!(await register(k, t.token)).ok, "…its token registers nothing");
  ok(H.c.code === null, "…and another account's host stays");
  await cmd("enable");
  h = await register(k, t.token);
  const c2 = cat.signIn(), p = await pipe(k, h.c, { cookie: c2 });
  const del = await post("/api/share/delete-everything", { confirm: "delete" }, c2);
  ok(p.open && del.status === 200, "(enabled again; then it deletes everything it has)", { open: p.open, status: del.status, body: await del.text() });
  ok((await p.c.closed()) === 4403 && (await h.c.closed()) === 4403, "an account that deletes its data: its pipes and registrations end");
}

// ---- what an unauthenticated visitor can leave behind: nothing
{
  const open = async () => (await objects()).length;
  // (the deleted account's object goes a moment after its sockets: counted once it has)
  ok(await until(async () => (await objects()).every((o) => o.sockets > 0)), "(only objects something is connected to are left)", await objects());
  const n = await open();
  for (let i = 0; i < 10; i++) (await client(idOf(newHost().pub))).ws.close();
  // (an upgrade without a WebSocket key: the relay has made its socket by the time the connection is refused)
  const badId = idOf(newHost().pub);
  const bad = await at(`/relay/v1/connect?host=${badId}`, { headers: { connection: "Upgrade", upgrade: "websocket" } });
  ok(bad.status === 400, "(an upgrade that can't be made: 400)", bad.status);
  ok(await until(async () => (await open()) <= n), "objects made by asking for hosts that don't exist are let go", { n, now: await open() });
  ok((await socketsOf(badId)) === 0, "…and one whose connection was never made holds no socket for it");
  // (an object asked something without a socket: a revoke, for a host long gone)
  const t = await newToken(annC), k = newHost(), h = await register(k, t.token);
  h.c.ws.close();
  await until(async () => (await open()) <= n);
  await post("/api/relay/v1/tokens/revoke", { id: t.id }, annC);
  ok(await until(async () => (await open()) <= n), "…and so is one a revoke asked, whose host is gone", { n, now: await open() });
  ok(!existsSync(join(dir, "data/objects/HostRelay")), "…and the relay keeps no file");
}

// ---- a proxy that isn't trusted
ok(!warned.some((w) => /X-Forwarded-For/.test(w)), "(no warning so far)");
for (let i = 0; i < 2; i++) await at("/", { headers: { "x-forwarded-for": "203.0.113.9" } });
ok(warned.filter((w) => /X-Forwarded-For/.test(w) && !w.includes("203.0.113.9")).length === 1, "X-Forwarded-For from a peer that isn't trusted_proxy: one warning, without the address", warned);

// ---- two whole hosts, each with a token of its own, that work together through this relay with no client there
{
  const [a, b, c] = [await newToken(annC), await newToken(annC), await newToken(annC)];
  const p = Bun.spawn([process.execPath, join(import.meta.dir, "../../../../host/test/hostrelay-e2e-host.mjs")], { env: { ...process.env, RELAY: `${origin}/relay`, HOST_TOKEN: a.token, CLIENT_TOKEN: b.token, ONE_TOKEN: c.token }, stdout: "pipe", stderr: "inherit" });
  const text = await new Response(p.stdout).text(), o = JSON.parse(text.trim().split("\n").at(-1) || "{}") as { paired?: string; together?: boolean; crossed?: boolean; lines?: string[] };
  ok(o.paired === "new" && o.together === true && o.crossed === true, "two hosts of one account: connected with each other through this relay, and a note crosses each way", o.lines?.slice(-12));
}

// ---- a restart, with a real host's link connected
{
  const lines: string[] = [];
  const keys = loadKeys(join(dir, "host"));
  const link = relayLink({ relay: `${origin}/relay`, keys, token: annT.token, log: (l) => lines.push(l), accept: (raw) => ({ message: (m) => raw.send(m as Uint8Array), closed() {} }) });
  ok(await until(() => link.up), "a real host's link comes up, by the site's .localhost name", lines);
  const c = await client(keys.id, { cookie: annC });
  c.ws.send(new Uint8Array([7]));
  ok(((await c.next()) as Uint8Array | null)?.[0] === 7, "(and a pipe to it answers)");
  // (one more pipe, with a message held for a host that never takes it)
  const hc = await client(id, { cookie: annC });
  await H.c.json();
  hc.ws.send("held");
  await Bun.sleep(50);
  stop(s);
  ok((await c.closed()) !== null && (await H.c.closed()) !== null && (await until(() => !link.up)), "the server stops: every pipe and registration ends", { c: c.code, h: H.c.code });
  s = await start({ accounts: "*" });
  ok(await until(() => link.up, 15_000), "started again: the host registers by itself, with the token it had", lines);
  const again = await client(keys.id, { cookie: annC });
  again.ws.send(new Uint8Array([8]));
  ok(((await again.next()) as Uint8Array | null)?.[0] === 8, "…and the browser, still signed in, gets a pipe");
  H = await register(K, annT.token);
  const p = await pipe(K, H.c, { cookie: annC });
  ok(p.open && p.a.got.length === 0, "…and nothing held before the restart reaches a pipe after it");

  // ---- the sender closed by itself and the reader still gets the rest: whatever ends an open pipe ends that too
  {
    const { HOST_RELAY_LIMITS } = await import("../../hostrelay/relay.ts");
    const wasIdle = HOST_RELAY_LIMITS.pipeIdleMs, cmd = (op: string, email: string) => runCommand(s.d1.db, s.revoke, { op, email }, "builtin", s.relay);
    const fill = (ws: WebSocket) => { let n = 0; for (; n < 16 * 2 ** 20; n += 60_000) ws.send(new Uint8Array(60_000)); return n; };
    type Case = { t: { id: string; token: string }; h: Awaited<ReturnType<typeof register>>; id: string; p: ReturnType<typeof person>; cookie: string };
    /** `reader` stops; the other side sends 16 MiB and closes; then `then`, and the reader reads on: what it got of it */
    const rest = async (email: string, reader: "host" | "client", as: "token" | "cookie", then: (c: Case) => unknown, rate = 0) => {
      const p = person(email), cookie = p.signIn(), hostT = await newToken(cookie), t = await newToken(cookie), k = newHost(), h = await register(k, hostT.token), id = idOf(k.pub);
      let slow: Awaited<ReturnType<typeof slowLine>>, from: Sock;
      if (reader === "host") {
        from = await client(id, as === "token" ? { token: t.token } : { cookie });
        const pipe = (await h.c.json())?.pipe;
        slow = await slowLine(port, `/relay/v1/accept?pipe=${pipe}&host=${id}`, JSON.stringify({ t: "accept", id, sig: k.sign(acceptText(wsOrigin, pipe)) }), { rate, host });
        await Bun.sleep(100);
      } else {
        slow = await slowLine(port, `/relay/v1/connect?host=${id}`, JSON.stringify({ t: "connect" }), { rate, host, headers: { origin, cookie } });
        from = await accept(k, (await h.c.json())?.pipe);
      }
      const n = fill(from.ws);
      await Bun.sleep(300); from.ws.close(4001, "done"); await from.closed();
      await Bun.sleep(200);
      const stayed = !slow.gone;
      await then({ t: as === "token" ? t : hostT, h, id, p, cookie });
      slow.rate = 64 * 2 ** 20;
      await until(() => slow.gone, 10_000);
      const r = { stayed, gone: slow.gone === true, all: slow.bytes === n, bytes: slow.bytes, n };
      slow.end(); h.c.ws.close();
      return r;
    };
    const revoke = (c: Case) => post("/api/relay/v1/tokens/revoke", { id: c.t.id }, c.cookie);
    const end = async (c: Case) => { s.d1.db.query("UPDATE sessions SET expires = ?1 WHERE account_id = ?2").run(Math.floor(Date.now() / 1000) + 1, c.p.id); await Bun.sleep(3000); };
    const rows = (c: Case) => (s.d1.db.query("SELECT COUNT(*) AS n FROM relay_token_hosts WHERE token_id = ? AND host = ?").get(c.t.id, c.id) as { n: number }).n;
    const drop = (c: Case) => { const ns = portableEnv.HOST_RELAY as { idFromName(n: string): never; get(i: never): { fetch(u: string, i: RequestInit): Promise<Response> } }; return ns.get(ns.idFromName(c.id)).fetch(`https://relay/drop-token?token=${c.t.id}`, { headers: { "x-hr-id": c.id } }); };
    let kept = -1;
    const [nothing, token, out, session, off, row] = await Promise.all([
      rest("rest0@example.org", "host", "cookie", () => {}),
      rest("rest1@example.org", "host", "token", revoke),
      rest("rest2@example.org", "host", "cookie", (c) => post("/auth/logout", {}, c.cookie)),
      rest("rest3@example.org", "client", "cookie", end),
      rest("rest4@example.org", "host", "cookie", (c) => cmd("disable", c.p.email)),
      // (the host is gone too: the row of its token stays while the pipe it admitted isn't done, so a revoke finds it)
      rest("rest5@example.org", "client", "cookie", async (c) => { c.h.c.ws.close(); await c.h.c.closed(); await Bun.sleep(100); await drop(c); kept = rows(c); await revoke(c); }),
    ]);
    ok(nothing.stayed && nothing.all, "a client sends much and closes: the host gets all of it", nothing);
    const cut = (r: typeof token) => r.stayed && r.gone && !r.all;
    ok(cut(token), "…unless the client's token is revoked: the rest is let go of", token);
    ok(cut(out), "…or it signs out", out);
    ok(cut(session), "…or, a host's message to a client, the client's session ends", session);
    ok(cut(off), "…or the account is disabled", off);
    ok(kept === 1 && cut(row), "…or the host's token is revoked, after the host itself has gone", { kept, ...row });
    HOST_RELAY_LIMITS.pipeIdleMs = 1500;
    const idle = await rest("rest6@example.org", "client", "cookie", () => Bun.sleep(2500), 2 ** 20);
    HOST_RELAY_LIMITS.pipeIdleMs = wasIdle;
    ok(cut(idle), "…or it isn't done within pipeIdleMs, though it reads", idle);
    // (what waits for a pipe whose sender has closed counts in the 64 MiB of its host, too: here it has the most)
    const p = person("rest7@example.org"), cookie = p.signIn(), k = newHost(), h = await register(k, (await newToken(cookie)).token);
    const stuck = async (bytes: number) => { const c = await slowLine(port, `/relay/v1/connect?host=${idOf(k.pub)}`, JSON.stringify({ t: "connect" }), { rate: 0, host, headers: { origin, cookie } }), a = await accept(k, (await h.c.json())?.pipe); let n = 0; for (; n < bytes; n += 60_000) a.ws.send(new Uint8Array(60_000)); await Bun.sleep(300); return { c, a, n }; };
    const shut = await stuck(19 * 2 ** 20);
    shut.a.ws.close(4001, "done"); await shut.a.closed();
    const others = [];
    for (let i = 0; i < 5; i++) others.push(await stuck(14 * 2 ** 20));
    shut.c.rate = 64 * 2 ** 20;
    ok(await until(() => shut.c.gone, 10_000) && shut.c.bytes < shut.n && others.every((o) => o.a.code === null), "…or what waits for its host's pipes is too much, and it has the most", [shut.c.bytes, shut.n, others.map((o) => o.a.code)]);
    for (const o of others) o.c.end();
    h.c.ws.close();
  }

  // ---- relay off, with a host and pipes connected
  // (with pipes of its own: those above may have ended as idle while pipeIdleMs was short)
  const last = await client(keys.id, { cookie: annC }), p2 = await pipe(K, H.c, { cookie: annC });
  last.ws.send(new Uint8Array([9])); await last.next();
  await s.relay!.off();
  const codes = [await last.closed(), await p2.c.closed(), await p2.a.closed(), await H.c.closed()];
  ok(codes.every((x) => x === 4403) && (await until(() => !link.up)), "relay off ends every open pipe and every registration", codes);
  ok((await unrouted()) === "404,404" && !("relay" in (await me(annC)).body), "…its routes are 404, and the page isn't told of it any more", await unrouted());
  link.stop();
  stop(s);
}

// ---- only the accounts the admin names; the limits per address
s = await start({ accounts: [bob.email], limits: { HOST_RELAY_PREAUTH: [6, 60], HOST_RELAY_REG: [2, 60] } });
{
  ok((await me(bobC)).body.relay === "self" && !("relay" in (await me(annC)).body), "accounts named: only theirs are told of the relay");
  const not = await post("/api/relay/v1/tokens", { label: "x" }, annC);
  ok(not.status === 403 && !("invitation" in (await not.json())), "…another account makes no token, and no invitation is spoken of");
  ok(!(await register(newHost(), annT.token)).ok, "…and the token it has registers nothing");
  const k = newHost(), h = await register(k, bobT.token);
  ok(h.ok && (await pipe(k, h.c, { cookie: bobC })).open, "…a named one's host and browser work");
  ok((await at(`/relay/v1/host?host=${id}`, { headers: upgrade })).status === 429, "past the registrations an address may make a minute: 429");
  const more = [await client(id), await client(id), await client(id)];
  ok((await more[0].opened) === true && (await more[2].opened) === false, "past the sockets an address may open a minute: refused");
}
stop(s);

// ---- the sockets not admitted, from many addresses: a cap in all, and whoever has the most gives way
s = await start({ accounts: "*", limits: { HOST_RELAY_PREAUTH: [1e6, 60], HOST_RELAY_REG: [1e6, 60] } }, { trustedProxy: "127.0.0.1" });
{
  const from = async (ip: string) => { const c = sock(`/relay/v1/connect?host=${idOf(newHost().pub)}`, { "x-forwarded-for": ip }); await c.opened; return c; };
  const one = await from("203.0.113.1"), rest: Sock[] = [];
  for (let i = 0; i < 90; i++) rest.push(await from(`198.51.100.${i % 3}`));
  await until(() => rest.filter((c) => c.code !== null).length >= 91 - RELAY_WAITING);
  ok(rest.filter((c) => c.code === null).length === RELAY_WAITING - 1 && one.code === null, `at most ${RELAY_WAITING} from all addresses, and one with a single socket keeps it`, { left: rest.filter((c) => c.code === null).length, one: one.code });
  for (const c of [one, ...rest]) c.ws.close();
  await Bun.sleep(300);
  const each: Sock[] = [];
  for (let i = 0; i < RELAY_WAITING + 26; i++) each.push(await from(`203.0.113.${i + 10}`));
  await until(() => each.filter((c) => c.code !== null).length >= 26);
  ok(each.slice(0, 26).every((c) => c.code !== null) && each.slice(26).every((c) => c.code === null), `one from each of ${each.length} addresses: still at most ${RELAY_WAITING}, the oldest go`, { left: each.filter((c) => c.code === null).length });
  for (const c of each) c.ws.close();
  await Bun.sleep(300);
  // (an IPv6 client is one address however many of its /64 it uses; the next /64 is another)
  const other = await from("2001:db8:1:3::1"), v6: Sock[] = [];
  for (let i = 1; i <= RELAY_WAITING_PER + 5; i++) v6.push(await from(`2001:db8:1:2:${i.toString(16)}::1`));
  await until(() => v6.filter((c) => c.code !== null).length >= 5);
  ok(v6.slice(0, 5).every((c) => c.code !== null) && v6.slice(5).every((c) => c.code === null) && other.code === null, `one IPv6 /64, each socket from another address in it: at most ${RELAY_WAITING_PER}, the oldest go`, { left: v6.filter((c) => c.code === null).length, other: other.code });
  for (const c of [other, ...v6]) c.ws.close();
}

// ---- how much a visitor without an account can have the server hold: sockets waiting, and one message's bytes
{
  const waitingNow = async () => { let m = 0; for (const [k, p] of (s.runtime as unknown as { actors: Map<string, Promise<PortableActor>> }).actors) if (k.startsWith("HostRelay")) for (const w of (await p).sockets) if (w.readyState === 1 && (w.deserializeAttachment() as { state: string }).state === "new") m++; return m; };
  const silent: Sock[] = [];
  for (let i = 0; i < RELAY_WAITING_PER + 8; i++) { const c = sock(`/relay/v1/${i % 2 ? "host" : "connect"}?host=${idOf(newHost().pub)}`); await c.opened; silent.push(c); }
  await until(() => silent.filter((c) => c.code !== null).length === 8);
  ok((await waitingNow()) === RELAY_WAITING_PER && silent.slice(0, 8).every((c) => c.code === 1006) && silent.slice(8).every((c) => c.code === null), `one address holds at most ${RELAY_WAITING_PER} sockets not admitted: the oldest go`, silent.map((c) => c.code));
  // (one that never answers a close, and leaves its own half open: gone at once all the same, so what it sent is let go)
  const deaf = await byHand(`/relay/v1/connect?host=${idOf(newHost().pub)}`, {}, null, true);
  let reset = false, over = false;
  deaf.on("end", () => (over = true)); deaf.on("error", () => (reset = true)); deaf.resume();
  for (let i = 0; i < RELAY_WAITING_PER; i++) { const c = sock(`/relay/v1/connect?host=${idOf(newHost().pub)}`); await c.opened; silent.push(c); }
  ok(await until(() => { if (over && !reset) deaf.write(Buffer.from([0])); return reset; }, 1500), "one let go for the cap that ignores it: its connection is over at once, not only closing", { over, reset });
  deaf.destroy();
  const k = newHost(), h = await register(k, annT.token), mine = sock(`/relay/v1/connect?host=${idOf(k.pub)}`, { origin, cookie: annC });
  await mine.opened;
  for (let i = 0; i < RELAY_WAITING_PER; i++) { const c = sock(`/relay/v1/connect?host=${idOf(newHost().pub)}`); await c.opened; silent.push(c); }
  mine.ws.send(JSON.stringify({ t: "connect" }));
  ok(h.ok && (await h.c.json())?.t === "open" && mine.code === null, "…while a host at that same address registers, and a signed-in browser's waiting socket isn't let go for them");
  for (const c of [...silent, h.c, mine]) c.ws.close();
  // (those that name a key beside a token and never sign: closed in time, and what they sent before it let go)
  {
    const many: Sock[] = [], id = idOf(newHost().pub), key = Buffer.from(newHost().pub).toString("base64url");
    const held = async () => { let n = 0; for (const [k, p] of (s.runtime as unknown as { actors: Map<string, Promise<PortableActor>> }).actors) if (k.startsWith("HostRelay")) for (const x of ((await p).instance as unknown as { pre?: Map<unknown, { bytes: number }> } | null)?.pre?.values() ?? []) n += x.bytes; return n; };
    for (let i = 0; i < 8; i++) { const c = sock(`/relay/v1/connect?host=${id}`); await c.opened; c.ws.send(JSON.stringify({ t: "connect", token: "x".repeat(40), key })); c.ws.send(new Uint8Array(1000)); many.push(c); }
    let most = 0; await until(async () => (most = Math.max(most, await held())) === 8000, 3000);
    const bad = many[0]; bad.ws.send(JSON.stringify({ t: "connect", token: "x".repeat(40), key, sig: "A".repeat(86) }));
    ok(most === 8000 && (await until(() => bad.code === 4401, 3000)) && (await held()) === 7000, "a wrong signature: refused (4401), and what it sent before is thrown away at once", { most, code: bad.code, held: await held() });
    ok((await until(() => many.slice(1).every((c) => c.code === 4408), 15_000)) && (await held()) === 0, "seven that never sign what they are asked to: closed in time (4408), and nothing of what they sent is held any more", { most, codes: many.map((c) => c.code), held: await held() });
  }
  // (a message longer than any here may be: cut off at its first bytes, not when it's complete or out of time)
  for (const [bytes, cut] of [[RELAY_FRAME + 1, true], [RELAY_FRAME - 1000, false]] as const) {
    const t = await byHand(`/relay/v1/connect?host=${idOf(newHost().pub)}`, {}, null);
    let ended = false;
    t.on("end", () => (ended = true)); t.on("close", () => (ended = true)); t.resume();
    const head = Buffer.alloc(14); head[0] = 0x82; head[1] = 0xff; head.writeBigUInt64BE(BigInt(bytes), 2);
    t.write(head);
    ok((await until(() => ended, 1500)) === cut, `a message of ${bytes} bytes announced: ${cut ? "cut off at once" : "waited for (sync's longest fits)"}`);
    t.destroy();
  }
}
stop(s);
console.log(failures ? `relay: ${failures} of ${count} failed` : `relay: all ${count} passed`);
process.exit(failures ? 1 : 0);
