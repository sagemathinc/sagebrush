// The network relay for Linux in a browser tab (unkernel): a Wisp v1 server
// (https://github.com/MercuryWorkshop/wisp-protocol) that opens TCP connections only to listed hosts, by name and port,
// and only to public addresses. The guest's TLS is end to end: the relay copies bytes and never sees inside them.
// It speaks plain HTTP: whatever is in front of it (Caddy on a VM, a Worker before a container) holds the certificate.
// One source for both; README.md has the settings and how each is run.
//
// Who may connect: a page of ours (its Origin) with a token our signed-in site minted for an allowed account:
//   account.expiry.signature    signature = base64url(HMAC-SHA256(key, RELAY_NAME + "\n" + "account.expiry")), expiry in Unix seconds,
//                               at most 15 minutes ahead; the key: 32 random bytes, base64 (KEY_FILE, or RELAY_KEY)
// The token is checked once, when the WebSocket opens; a connection then lives at most 6 hours.
//
// Wisp v1 packets over one WebSocket: [type u8][stream id u32 LE][payload], little-endian.
//   0x01 CONNECT  stream type u8 (1 = TCP), port u16, host name   client -> server
//   0x02 DATA     bytes                                           both ways
//   0x03 CONTINUE buffer remaining u32 (packets)                  server -> client (stream 0 first: the credit)
//   0x04 CLOSE    reason u8                                       both ways
//
// Logs: one JSON line per connection (account, bytes each way, seconds, streams, refusals, hosts, why it ended) and one
// per refusal at the door. Never a payload, a token, a URL or a client address.
//
// Memory: every byte the relay holds is bounded.
//   - Upload (client -> TCP): a stream's credit is CREDIT packets of at most MAX_PACKET, granted again only once what
//     it sent has been written out (socket.write returned true, or its one drain listener fired), never while DNS or
//     the connect is pending. A client that sends past its credit, or holds more than PENDING.stream bytes in one
//     stream or PENDING.connection in all of them, is closed at once.
//   - Download (TCP -> client): a connection's sockets pause once its WebSocket has more than 4 MiB unsent (less when many
//     clients don't read: HELD), until it has less than 1 MiB, and the connection is closed if it ever has more than PENDING.wsOut (a client that doesn't read).
//   - At most LIMITS.connections connections in all, and LIMITS.connectionsPerAccount per account, counted from the
//     upgrade until the TCP socket has closed; a resource failure destroys the socket at once; DNS and connect each time out after TIMEOUTS.
//
// Settings (environment): README.md. The TEST_* ones and *_EXTRA work only with RELAY_TEST=1, never in production.
import { createServer } from "node:http";
import { createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { readFileSync, realpathSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { lookup } from "node:dns/promises";
import net from "node:net";
import { WebSocketServer } from "ws";
import * as counts from "./usage.mjs";
import { asker } from "./asks.mjs";

const env = process.env;
const log = (o) => console.log(JSON.stringify({ t: new Date().toISOString(), ...o }));
// (a whole number from min to max, or the default when unset: a typing error must not start a relay without a limit)
const int = (name, dflt, min, max) => {
  const v = env[name];
  if (v === undefined || v === "") return dflt;
  const n = /^\d+$/.test(v) ? Number(v) : NaN;
  if (!(n >= min && n <= max)) throw new Error(`${name} must be a whole number from ${min} to ${max}`);
  return n;
};
// (PRODUCTION=1: no setting that is for tests, for DEV or for a guest that installs things may even be there)
if (env.PRODUCTION) {
  const bad = Object.keys(env).filter((k) => /^(PROTO_|TEST_|RELAY_TEST$|INSTALL_HOSTS$|TOKEN_IN_URL$|LOG_BLOCKED$|ALLOW_EXTRA$|RELAY_KEY$)/.test(k) || (k === "ACCOUNTS" && env[k] !== "site"));
  if (bad.length) throw new Error("not in production: " + bad.join(", "));
  for (const k of ["RELAY_NAME", "KEY_FILE", ...(env.ACCOUNTS === "site" ? [] : ["ACCOUNTS_FILE"]), "USAGE_FILE"]) if (!env[k]) throw new Error(`production needs ${k}`);
  if ((env.ORIGINS ?? "").split(",").some((o) => !/^https:\/\//.test(o.trim()) || /localhost|127\.|\bdev\b|\[/.test(o))) throw new Error("ORIGINS has one that isn't production's");
}
const TEST = env.RELAY_TEST === "1";
const test = (name, dflt) => JSON.parse((TEST && env[name]) || dflt);
const PORT = int("PORT", 8787, 0, 65535);
const PROTOCOL = "sagebrush-wisp.v1";
// (this relay's own name, which its tokens are signed for; without it, DEV's older form)
const RELAY_NAME = env.RELAY_NAME || "";
if (RELAY_NAME && !/^[a-z0-9.-]{1,253}$/.test(RELAY_NAME)) throw new Error("RELAY_NAME must be a host name");
const TOKEN_IN_URL = int("TOKEN_IN_URL", 0, 0, 1) === 1;
// (a socket systemd holds and hands over as descriptor 3: nothing else on the machine can take its place)
const FD = env.LISTEN_FDS === "1" && env.LISTEN_PID === String(process.pid) ? 3 : null;
if (env.PRODUCTION && FD === null) throw new Error("production listens on systemd's socket only");
const HOST = env.HOST || "127.0.0.1";
// (for finding out what a guest's programs ask for: the names refused as unlisted, in the connection's log line)
const LOG_BLOCKED = int("LOG_BLOCKED", 0, 0, 1) === 1;
const DRAIN_S = int("DRAIN_S", 0, 0, 24 * 3600);
// (the key: from a file, or from the environment where there is no file to mount; never both, so that it's plain which
//  one is in force)
if (env.KEY_FILE && env.RELAY_KEY) throw new Error("set KEY_FILE or RELAY_KEY, not both");
const KEY = Buffer.from((env.RELAY_KEY || readFileSync(env.KEY_FILE || "/etc/sagebrush-relay/hmac.key", "utf8")).trim(), "base64");
delete env.RELAY_KEY;
if (KEY.length < 32) throw new Error("the key must be 32 bytes or more (base64)");
// (whose pages may connect: required, so no deployment admits another one's pages by default)
const ORIGINS = new Set((env.ORIGINS ?? "").split(",").map((s) => s.trim()).filter(Boolean));
if (!ORIGINS.size || [...ORIGINS].some((o) => !/^https?:\/\/[^/\s,]+$/.test(o))) throw new Error("ORIGINS must be one or more comma-separated origins");

// (an optional second key, for one prototype page: a token signed with it is accepted only for the account
//  PROTO_ACCOUNT, only from exactly one of the PROTO_ORIGIN origins (each compared whole, byte for byte), only until PROTO_EXPIRES (Unix seconds, required: a forgotten key dies
//  by itself), and only for PROTO_ALLOW below. The main key never admits PROTO_ACCOUNT, and this key admits no other
//  account. Revoke early by deleting PROTO_KEY_FILE and restarting.)
const PROTO_ACCOUNT = "proto";
const PROTO = (() => {
  const file = env.PROTO_KEY_FILE, origin = env.PROTO_ORIGIN, expires = Number(env.PROTO_EXPIRES);
  if (!file) return null;
  const origins = new Set((origin ?? "").split(",").map((s) => s.trim()).filter(Boolean));
  if (!origins.size || origins.size > 4 || [...origins].some((o) => !/^https?:\/\/[^/\s,]+$/.test(o))) throw new Error("PROTO_ORIGIN must be 1 to 4 comma-separated origins");
  if (!Number.isSafeInteger(expires) || expires <= 0) throw new Error("PROTO_EXPIRES must be Unix seconds");
  // (at most 7 days: the key is replaced by a new one at each weekly renewal, so no proto key works longer than that)
  if (expires * 1000 > Date.now() + 168 * 3600 * 1000) throw new Error("PROTO_EXPIRES may be at most 168 hours (7 days) ahead");
  let key;
  try { key = Buffer.from(readFileSync(file, "utf8").trim(), "base64"); } catch { return null; }
  if (key.length < 32) throw new Error("the prototype key must be 32 bytes or more (base64)");
  if (key.equals(KEY)) throw new Error("the prototype key must differ from the main key");
  return { key, origins, expiresMs: expires * 1000 };
})();

// Who may connect: the account ids in ACCOUNTS_FILE, one a line, read again at every new connection and every 2 s; a good
// token alone is not enough.  It is the off switch, on this machine: an account taken out loses its open connections too,
// and an empty, missing or unreadable file, or one with a line that is no account id, means nobody, at a restart as well.
// ACCOUNTS=any (DEV) lets in whoever the site signed a token for.
// ACCOUNTS=site: whoever the site says may, asked at the door and again while a connection is open (ask below), with a
// key that isn't the tokens': who has only the tokens' key still gets in only as an account that may.  The file on this
// machine is then BLOCKED_FILE, the accounts shut out whatever the site says, or the one word "everybody"; and it fails
// the same way: missing, unreadable or with a bad line, nobody.
// Its first line may be `# list N` (switch.mjs): once a list with a number was read, one with a lower number isn't taken, the
// higher one stays; and one without a number means nobody.
const SITE = env.ACCOUNTS === "site";
if (!!env.ACCOUNTS_FILE === (env.ACCOUNTS === "any" || SITE) || (env.ACCOUNTS && env.ACCOUNTS !== "any" && !SITE)) throw new Error("set ACCOUNTS_FILE, or ACCOUNTS=any, or ACCOUNTS=site");
let listWas = null, numbered = { n: 0, set: null, mark: "" };
function listed() {
  const path = SITE ? env.BLOCKED_FILE : env.ACCOUNTS_FILE;
  if (!path) return { has: () => true };
  let ids = [], why = "read", n = 0, text = "";
  try {
    text = readFileSync(path, "utf8");
    n = SITE ? Number(/^# list (\d{1,15})\n/.exec(text)?.[1] ?? 0) : 0;
    ids = text.split("\n").map((l) => l.replace(/#.*/, "").trim()).filter(Boolean);
    if (ids.some((id) => !/^[A-Za-z0-9_-]{1,64}$/.test(id))) { ids = []; why = "a line is no account id"; }
    else if (!n && numbered.n) { ids = []; why = "no number"; }
  } catch (e) { why = e.code ?? "error"; }
  const older = why === "read" && n < numbered.n;
  if (why === "read" && n > numbered.n) numbered = { n, set: new Set(ids), mark: `${n} ${createHash("sha256").update(text).digest("hex")}` };
  const set = why === "read" && n ? numbered.set : new Set(ids);
  const now = `${set.size} ${why} ${n}`;
  if (now !== listWas) { listWas = now; log({ [SITE ? "blocked" : "accounts"]: set.size, list: older ? "an older one, not taken" : why, ...(n ? { number: n } : {}) }); }
  return SITE ? { mark: why === "read" ? numbered.mark : "", has: (id) => why === "read" && !set.has("everybody") && !set.has(id) } : set;
}

// (the site's own answer: {may: true, false, or null when there is none, at: when it came}.  One question at a time for an
//  account, and its answer good for ASK.keepMs, so that dialling again and again asks the site no more often than that.
//  Whoever asked, a new answer counts for all of the account's connections: learn below)
const ASK = SITE ? { url: env.ASK_URL ?? "", timeoutMs: 3000, keepMs: test("TEST_KEEP_MS", "10000"), againMs: test("TEST_AGAIN_MS", "300000"), trustMs: test("TEST_TRUST_MS", "3600000") } : null;
if (SITE) {
  if (!/^https:\/\/[^/\s]+$/.test(ASK.url) && !(TEST && /^http:\/\/127\.0\.0\.1:\d+$/.test(ASK.url))) throw new Error("ACCOUNTS=site needs ASK_URL, the site's https origin");
  for (const k of ["ASK_KEY_FILE", "BLOCKED_FILE"]) if (!env[k]) throw new Error(`ACCOUNTS=site needs ${k}`);
  if (!int("MIB_PER_DAY", 0, 0, 2 ** 30)) throw new Error("ACCOUNTS=site needs MIB_PER_DAY, a limit for all accounts together");
  ASK.key = Buffer.from(readFileSync(env.ASK_KEY_FILE, "utf8").trim(), "base64");
  if (ASK.key.length < 32 || ASK.key.length > 1024) throw new Error("the key in ASK_KEY_FILE must be 32 to 1,024 bytes (base64)");
  if (ASK.key.equals(KEY)) throw new Error("the key in ASK_KEY_FILE must differ from the tokens' key");
}
const asked = new Map();
let askWas = "ok", askedAt = 0;
async function askSite(account) {
  let may = null, why = "ok";
  try {
    const r = await fetch(ASK.url + "/api/relay/may", { method: "POST", redirect: "error", signal: AbortSignal.timeout(ASK.timeoutMs), headers: { "content-type": "application/json", authorization: "Bearer " + ASK.key.toString("base64") }, body: JSON.stringify({ account }) });
    // (its answer is a few bytes: more than 1 KiB isn't read)
    let text = "";
    if (r.status === 200) for await (const b of r.body) if ((text += Buffer.from(b).toString("latin1")).length > 1024) throw new Error("a long answer");
    const a = r.status === 200 ? JSON.parse(text) : (await r.body?.cancel(), null);
    if (typeof a?.may === "boolean") may = a.may;
    else why = r.status === 200 ? "no answer in it" : String(r.status);
  } catch (e) { why = e.name ?? "error"; }
  askedAt = Date.now();
  if (why !== askWas) { askWas = why; log({ asksTheSite: why }); }
  return may;
}
function ask(account) {
  const now = Date.now(), a = asked.get(account);
  if (a && (!a.at || now - a.at < ASK.keepMs)) return a.answer;
  for (const [k, v] of asked) if (v.at && now - v.at >= ASK.keepMs) asked.delete(k);
  const entry = { at: 0, answer: askSite(account).then((may) => {
    const at = Date.now();
    if (may === null) asked.delete(account); else entry.at = at;
    learn(account, may, at);
    return { may, at };
  }) };
  asked.set(account, entry);
  return entry.answer;
}

// (host -> the ports it may be reached on: 443 and nothing else.  What the agents' programs need to sign in and to work;
//  their tools run in the page, so the guest installs nothing)
const ALLOW = new Map(Object.entries({
  "api.anthropic.com": [443], "console.anthropic.com": [443], "claude.ai": [443], "platform.claude.com": [443],
  "api.openai.com": [443], "auth.openai.com": [443], "chatgpt.com": [443],
  // (for installing software in the guest, only where a deployment asks for it, and never in production: the Debian and
  //  PyPI hosts are on Fastly, whose front serves any of its customers' sites to a guest that names them (README.md))
  ...(int("INSTALL_HOSTS", 0, 0, 1) ? {
    "statsig.anthropic.com": [443], "downloads.claude.ai": [443], "registry.npmjs.org": [443], "nodejs.org": [443],
    "github.com": [443], "api.github.com": [443], "codeload.github.com": [443],
    "objects.githubusercontent.com": [443], "raw.githubusercontent.com": [443], "release-assets.githubusercontent.com": [443],
    "pypi.org": [443], "files.pythonhosted.org": [443], "deb.debian.org": [443], "security.debian.org": [443],
  } : {}),
  ...test("ALLOW_EXTRA", "{}"),
}));
// (a prototype token's hosts, on 443 only: what Claude Code needs (its official installer and downloads, sign-in, the
//  API), and, approved Dec 13 2026 10:34 PM PST for the localhost prototype ("Claude may install software"): Debian
//  packages over HTTPS, pip, npm and git clones from GitHub. Tests may add to it with PROTO_ALLOW_EXTRA (RELAY_TEST=1).)
const PROTO_ALLOW = new Map(Object.entries({
  "claude.ai": [443], "downloads.claude.ai": [443],
  "api.anthropic.com": [443], "console.anthropic.com": [443], "platform.claude.com": [443],
  "deb.debian.org": [443], "security.debian.org": [443],
  "pypi.org": [443], "files.pythonhosted.org": [443],
  "registry.npmjs.org": [443],
  "github.com": [443], "codeload.github.com": [443],
  // (Codex in the tab: ChatGPT sign-in and the API, approved Dec 13 2026 11:22 PM PST, confirmed
  //  11:29 PM PST; the CLI itself comes from
  //  registry.npmjs.org, above)
  "chatgpt.com": [443], "auth.openai.com": [443], "api.openai.com": [443],
  ...test("PROTO_ALLOW_EXTRA", "{}"),
}));
// (8 packets of at most 64 KiB, the unkernel client's packet size: with the in-flight allowance below, at most 12 packets,
//  768 KiB, inside PENDING.stream)
const CREDIT = 8;
const MAX_PACKET = 64 * 1024;
const PENDING = { stream: 1 << 20, connection: 4 << 20, wsOut: 8 << 20 };
// (a packet of a few bytes costs the relay hundreds while it waits, so packets are counted too: with this many answers
//  unsent, the relay reads nothing more from this client or its streams until half of them are out)
const UNSENT = 1024;
// (a client's turn: with this many packets and pings in one turn of the event loop, the relay reads nothing more from it for
//  REST_MS, and the others have theirs.  A client that keeps to its credit can't get there: 32 streams of at most 12 packets)
const TURN = 512, REST_MS = 50;
// (a client also rests when this many more bytes have come in than its packets account for: twice the largest packet, which may
//  still be on its way)
const FRAMING = 2 * (5 + MAX_PACKET);
// (the most bytes one unfinished packet can take: each byte of the largest in a piece of its own, with the longest header of 14,
//  and the start of a ping.  Only pieces without content go beyond it)
const UNFINISHED = 15 * (5 + MAX_PACKET) + 131;
const TIMEOUTS = { dnsMs: test("TEST_DNS_TIMEOUT_MS", "10000"), connectMs: 10_000 };
// What waits for all clients together, unsent, is bounded too (HELD_MIB): each connection may have as much waiting as there is
// room left, 4 MiB at most.  So the more clients don't read, the less waits for each, nobody is closed for it, and there
// is always some room for one that reads.  LEAST is allowed in any case, so that everybody gets on
const HELD = { all: int("HELD_MIB", 512, 16, 2 ** 20) * 2 ** 20, one: 4 << 20, least: 64 << 10, now: 0, most: 0, tight: false };
const mayWait = () => Math.min(HELD.one, Math.max(HELD.least, HELD.all - HELD.now));
const weighed = (more) => {
  HELD.now += more;
  HELD.most = Math.max(HELD.most, HELD.now);
  // (one line when it gets tight, and none again until there was room for everybody)
  const m = mayWait();
  if (!HELD.tight && m < HELD.one / 4) { HELD.tight = true; log({ manyDontRead: conns.size, waitingMiB: Math.round(HELD.now / 2 ** 20) }); }
  else if (m === HELD.one) HELD.tight = false;
};
// Hosts are read in turns.  Node takes sockets 1,024 at a time and, while that many are ready, begins again up to 48 times before
// it does anything else.  So after 1,024 reads in one turn of the event
// loop, each further stream that is read waits for the next turn
const READS = { most: 1024, now: 0, later: new Set() };
const nextTurn = () => {
  READS.now = 0;
  const all = [...READS.later];
  READS.later.clear();
  // (paused: its client has too much waiting, and flow() goes on with it)
  for (const s of all) if (!s.paused) s.socket.resume();
};
const hadItsRead = (s) => {
  if (!READS.now++) setImmediate(nextTurn);
  if (READS.now <= READS.most) return;
  READS.later.add(s);
  s.socket.pause();
};
// A stream that is closed while its host may still be reading: the host gets every byte, and then the end.  The relay lets go of
// the socket when the host has closed too, or else
//   idleMs  after the system last took a byte, while the relay still has some for it (long: it takes a slow host's in lumps)
//   endMs   after it took the last one
// Nothing the host sends moves either.  It is thrown away: `fast` bytes at once, then `slow` bytes every slowMs.  The host isn't cut
// off for it, since that would also take what it hasn't read, unless it was never sent anything.
// gone: the times from when the client itself has gone.  most: such streams for one connection
const LEAVING = { ...(test("TEST_LEAVING", "null") ?? { idleMs: 300_000, endMs: 300_000, gone: { idleMs: 60_000, endMs: 10_000 } }), fast: 256 << 10, slow: 64 << 10, slowMs: 250, lookMs: 500, most: 32 };
// (tests: STALL, lookups that never settle; FAIL, ones that fail after FAIL_MS; PIN, a host's address, not checked, for a local sink, known after PIN_MS; DNS, a host's lookup
//  result, checked like a real one)
const STALL = new Set(test("TEST_STALL_DNS", "[]"));
const PIN = new Map(Object.entries(test("TEST_RESOLVE", "{}"))), PIN_MS = test("TEST_RESOLVE_MS", "0");
const DNS = new Map(Object.entries(test("TEST_DNS", "{}")));
const FAIL = new Set(test("TEST_FAIL_DNS", "[]")), FAIL_MS = test("TEST_FAIL_DNS_MS", "0");
const resolve4 = (host) => STALL.has(host) ? new Promise(() => {})
  : FAIL.has(host) ? new Promise((_, no) => setTimeout(() => no(new Error("no such name")), FAIL_MS))
  : PIN.has(host) ? new Promise((yes) => { const a = [{ address: PIN.get(host) }]; PIN_MS ? setTimeout(yes, PIN_MS, a) : yes(a); })
  : DNS.has(host) ? Promise.resolve(DNS.get(host).map((address) => ({ address })))
  : lookup(host, { all: true, family: 4 });
const LIMITS = {
  // (100 at most; tests may have more)
  connections: int("CONNECTIONS", 32, 1, TEST ? 10_000 : 100),
  connectionsPerAccount: int("CONNECTIONS_PER_ACCOUNT", 4, 1, 100),
  bytesPerAccountPerDay: int("MIB_PER_ACCOUNT_PER_DAY", 2048, 1, 2 ** 30) * 2 ** 20,
  // (every account together; 0: no such limit)
  bytesPerDay: int("MIB_PER_DAY", 0, 0, 2 ** 30) * 2 ** 20 || Infinity,
  streams: 32, bytes: 4 * 2 ** 30, seconds: 6 * 3600, idleSeconds: test("TEST_IDLE_S", String(15 * 60)), tokenAheadSeconds: 15 * 60,
};
const REASON = { voluntary: 0x02, network: 0x03, invalid: 0x41, unreachable: 0x42, refused: 0x44, timeout: 0x47, blocked: 0x48, throttled: 0x49 };


// (an address the relay may connect to: public IPv4 only; never loopback, private, link-local (the metadata server
//  169.254.169.254), CGNAT, documentation, benchmarking, multicast or reserved ranges)
const DENY4 = [["0.0.0.0", 8], ["10.0.0.0", 8], ["100.64.0.0", 10], ["127.0.0.0", 8], ["169.254.0.0", 16], ["172.16.0.0", 12],
  ["192.0.0.0", 24], ["192.0.2.0", 24], ["192.88.99.0", 24], ["192.168.0.0", 16], ["198.18.0.0", 15], ["198.51.100.0", 24],
  ["203.0.113.0", 24], ["224.0.0.0", 4], ["240.0.0.0", 4]];
const v4 = (s) => s.split(".").reduce((a, b) => ((a << 8) | Number(b)) >>> 0, 0);
export function publicV4(ip) {
  if (net.isIPv4(ip) !== true) return false;
  const x = v4(ip);
  return !DENY4.some(([base, bits]) => ((x ^ v4(base)) >>> (32 - bits)) === 0);
}

// (the token: account.expiry.signature; returns the account, or null)
export function accountOf(token, now = Date.now(), key = KEY, name = RELAY_NAME) {
  const m = /^([A-Za-z0-9_-]{1,64})\.(\d{10})\.([A-Za-z0-9_-]{43})$/.exec(token ?? "");
  if (!m) return null;
  const exp = Number(m[2]) * 1000;
  if (exp < now || exp > now + LIMITS.tokenAheadSeconds * 1000 + 5000) return null;
  const want = createHmac("sha256", key).update(`${name ? name + "\n" : ""}${m[1]}.${m[2]}`).digest();
  const got = Buffer.from(m[3], "base64url");
  return got.length === want.length && timingSafeEqual(got, want) ? m[1] : null;
}

// (who a connection is, and what it may reach: the main key for our pages' accounts (never PROTO_ACCOUNT), else the
//  prototype key for PROTO_ACCOUNT from exactly its origin before its expiry; null otherwise, with why)
export function admit(token, origin, now = Date.now()) {
  if (ORIGINS.has(origin ?? "")) {
    const acct = accountOf(token, now);
    if (acct && acct !== PROTO_ACCOUNT) return { acct, allow: ALLOW };
    return { why: "token" };
  }
  if (PROTO && PROTO.origins.has(origin ?? "")) {
    if (now >= PROTO.expiresMs) return { why: "token" };
    const acct = accountOf(token, now, PROTO.key, "");
    return acct === PROTO_ACCOUNT ? { acct, allow: PROTO_ALLOW } : { why: "token" };
  }
  return { why: "origin" };
}

// (connections open now, per account; and the bytes of today, kept over a restart with USAGE_FILE)
const open = new Map();
const usage = env.USAGE_FILE ? counts.file(env.USAGE_FILE, { failed: (why) => log({ usageFile: why }) }) : counts.memory();

// (the limits over several instances together: asks.mjs.  This instance's own, above, hold as well.  Without LEDGER_URL it
//  counts alone.  Tests may name a ledger on this machine that asks for no key)
const LEDGER = env.LEDGER_URL ? { url: env.LEDGER_URL, relay: env.LEDGER_NAME, times: test("TEST_LEDGER_TIMES", "{}") } : test("TEST_LEDGER", "null");
if (env.LEDGER_URL) {
  if (!/^https:\/\/[^/\s?#@]+$/.test(LEDGER.url) && !(TEST && /^http:\/\/127\.0\.0\.1:\d+$/.test(LEDGER.url))) throw new Error("LEDGER_URL must be the ledger's https origin");
  // (another instance's name would free that one's places)
  if (!/^[A-Za-z0-9_-]{1,64}$/.test(LEDGER.relay ?? "")) throw new Error("LEDGER_URL needs LEDGER_NAME, this instance's own: at most 64 letters, digits, - and _");
  if (!env.LEDGER_KEY_FILE) throw new Error("LEDGER_URL needs LEDGER_KEY_FILE");
  LEDGER.key = Buffer.from(readFileSync(env.LEDGER_KEY_FILE, "utf8").trim(), "base64");
  if (LEDGER.key.length < 32 || LEDGER.key.length > 1024) throw new Error("the key in LEDGER_KEY_FILE must be 32 to 1,024 bytes (base64)");
  if ([KEY, ASK?.key, PROTO?.key].some((k) => k?.equals(LEDGER.key))) throw new Error("the key in LEDGER_KEY_FILE must differ from every other key");
} else if (env.LEDGER_KEY_FILE || env.LEDGER_NAME) throw new Error("LEDGER_KEY_FILE and LEDGER_NAME need LEDGER_URL");
else if (LEDGER && !/^http:\/\/127\.0\.0\.1:\d+$/.test(LEDGER.url)) throw new Error("TEST_LEDGER is on this machine");
// (its answer has a few dozen bytes for each connection: more than this isn't read)
const LEDGER_ANSWER = 1 << 20;
const ledger = LEDGER && asker({ relay: LEDGER.relay, place: () => randomBytes(16).toString("base64url"), log, ...LEDGER.times,
  tell: async (message) => {
    const r = await fetch(LEDGER.url, { method: "POST", redirect: "error", signal: AbortSignal.timeout(3000), headers: { "content-type": "application/json", ...(LEDGER.key ? { authorization: "Bearer " + LEDGER.key.toString("base64") } : {}) }, body: JSON.stringify(message) });
    if (r.status !== 200) { await r.body?.cancel(); throw new Error(String(r.status)); }
    const parts = [];
    let n = 0;
    for await (const b of r.body) { if ((n += b.length) > LEDGER_ANSWER) throw new Error("a long answer"); parts.push(b); }
    // (not the parser's own words: they quote the answer)
    try { return JSON.parse(Buffer.concat(parts).toString("utf8")); } catch { throw new Error("no answer in it"); }
  } });

// (draining: no new connections, and /health says so, while the open ones go on; see stop() below.  A page can't see the
//  status of a refused WebSocket, so a caller with a good token is let in and closed at once with RESTARTING, as the
//  connections open at the end are: "dial again", which no refusal ever says)
let draining = false;
const RESTARTING = 4503;

// (switched off: this account, or everybody)
const OFF = 4403;
// (the site says this account may not, or no longer: a plan that ended, not somebody switched off here)
const NO_PLAN = 4402;
const conns = new Set();
const holdTheList = () => {
  const on = listed();
  for (const c of [...conns]) if (c.allow === ALLOW && !on.has(c.acct)) c.end("switched off", false, OFF);
  return on;
};
if (env.ACCOUNTS_FILE || SITE) setInterval(holdTheList, 2000).unref();
// (an account that may no longer: its open connections end.  Without an answer they go on, until the last yes is
//  ASK.trustMs old: relay's trust)
function learn(acct, may, at) {
  if (may !== null) for (const c of [...conns]) if (c.allow === ALLOW && c.acct === acct) may ? c.trust(at) : c.end("the site says no longer", false, NO_PLAN);
}
if (SITE) setInterval(() => {
  for (const acct of new Set([...conns].filter((c) => c.allow === ALLOW).map((c) => c.acct))) ask(acct);
}, ASK.againMs).unref();

// (the ledger's no to everybody, all relays counted together, and when it said it)
let ledgerNo = { why: null, at: 0 };
const ledgerSaid = (no) => { if (no === undefined || no === "full" || no === "daily bytes of all accounts") ledgerNo = { why: no ?? null, at: Date.now() }; };
/** Why nobody new gets in now, or null.  (An account's own limits aren't the relay's state.) */
const shut = () => {
  if (draining) return "draining";
  // (an id that no account has: shut out only when everybody is, or when the list can't be read)
  const list = listed();
  if (SITE ? !list.has("") : list.size === 0) return "switched off";
  if (ledger && !ledger.well()) return "no answer from the ledger";
  // (their no counts for a minute only: with nobody connected they are asked again only when somebody dials, and nobody would,
  //  if whoever reads this sent nobody here)
  const lately = (at) => Date.now() - at < test("TEST_ASKED_MS", "60000");
  if (ledgerNo.why && lately(ledgerNo.at)) return ledgerNo.why;
  if (SITE && askWas !== "ok" && lately(askedAt)) return "no answer from the site";
  if (live >= LIMITS.connections) return "busy";
  if (usage.read("").all >= LIMITS.bytesPerDay) return "daily bytes of all accounts";
  return null;
};
// (/ready says only whether somebody new gets in.  The log says why, once for each change)
let shutWas = null;
const isShut = () => {
  const why = shut();
  if (why !== shutWas) { shutWas = why; log({ ready: why ?? "ok" }); }
  return why !== null;
};
const server = createServer((req, res) => {
  // (200 also while the ledger is away: starting this instance again wouldn't help, and would end the open connections)
  if (req.url === "/health") { res.writeHead(draining ? 503 : 200, { "content-type": "text/plain" }); return res.end(draining ? "draining\n" : "ok\n"); }
  if (req.url === "/ready") { const no = isShut(); res.writeHead(no ? 503 : 200, { "content-type": "text/plain", "cache-control": "no-store" }); return res.end(no ? "not ready\n" : "ok\n"); }
  // (the list that is in force, its number and its file's SHA-256, once every open connection it shuts out has ended)
  if (req.url === "/list") { const mark = SITE && holdTheList().mark; res.writeHead(mark ? 200 : 503, { "content-type": "text/plain", "cache-control": "no-store" }); return res.end((mark || "no list with a number") + "\n"); }
  res.writeHead(426, { "content-type": "text/plain" }); res.end("a Wisp relay: connect with a WebSocket\n");
});
// (a WebSocket message is one Wisp packet: a DATA packet's payload is at most MAX_PACKET)
// (pings are answered in relay(), where the answers are counted)
const wss = new WebSocketServer({ noServer: true, maxPayload: 5 + MAX_PACKET, perMessageDeflate: false, autoPong: false,
  // (the answer names the protocol, never the token)
  handleProtocols: (offered) => (offered.has(PROTOCOL) ? PROTOCOL : false) });
let live = 0;
server.on("upgrade", (req, socket, head) => {
  // (Node leaves an upgraded socket without an error listener: a client that resets it must not end the process)
  socket.on("error", () => socket.destroy());
  // (a client that never closes its side would keep the socket: it is destroyed after a second)
  const refuse = (code, why) => {
    log({ refused: why });
    socket.end(`HTTP/1.1 ${code} ${why}\r\nConnection: close\r\nContent-Length: 0\r\n\r\n`);
    setTimeout(() => socket.destroy(), 1000).unref();
  };
  // (the token comes as a WebSocket subprotocol beside PROTOCOL, "t.<token>": an address is logged in many places, a
  //  header in few.  TOKEN_IN_URL=1, DEV's older page: as ?t=; the query alone, since new URL() throws on some request
  //  targets, "//" for one)
  // (exactly one, and nothing overlong is taken apart: the longest token is 64 + 1 + 10 + 1 + 43 letters)
  const header = String(req.headers["sec-websocket-protocol"] ?? "");
  if (header.length > 256) return refuse(401, "token");
  const offered = header.split(",").map((p) => p.trim()), tokens = offered.filter((p) => p.startsWith("t."));
  const token = header ? (offered.includes(PROTOCOL) && tokens.length === 1 ? tokens[0].slice(2) : null)
    : TOKEN_IN_URL ? new URLSearchParams(/\?(.*)$/s.exec(req.url)?.[1] ?? "").get("t") : null;
  const turnAway = (code, why) => {
    log({ refused: why });
    wss.handleUpgrade(req, socket, head, (ws) => { ws.on("error", () => {}); ws.close(code, why); setTimeout(() => ws.terminate(), 1000).unref(); });
  };
  const who = admit(token, req.headers.origin);
  if (who.why === "origin") return refuse(403, "origin");
  if (!who.acct) return refuse(401, "token");
  // (a caller whose token is good but whose account is off is told so, as an open connection is when it is switched off)
  if (who.allow === ALLOW && !listed().has(who.acct)) return turnAway(OFF, "off for this account");
  if (draining) return turnAway(RESTARTING, "the relay is restarting");
  const acct = who.acct, allow = who.allow;
  if ((open.get(acct) ?? 0) >= LIMITS.connectionsPerAccount) return refuse(429, "connections");
  if (live >= LIMITS.connections) return refuse(503, "busy");
  const day = usage.read(acct);
  if (day.account >= LIMITS.bytesPerAccountPerDay) return refuse(429, "daily bytes");
  if (day.all >= LIMITS.bytesPerDay) return refuse(503, "daily bytes of all accounts");
  // (admission: the slots are taken now and given back only when this TCP socket has really closed, so a connection
  //  that is ending, or a client that never answers the close, still holds its slots while its memory exists)
  open.set(acct, (open.get(acct) ?? 0) + 1);
  live++;
  // (rest: calls back once no bytes of this connection wait for a host any more, since those take memory as well)
  let rest = (f) => f();
  socket.once("close", () => rest(() => { open.set(acct, Math.max(0, (open.get(acct) ?? 1) - 1)); live--; }));
  const upgrade = (yes, share) => wss.handleUpgrade(req, socket, head, (ws) => {
    // (a prototype connection ends when its key expires, even if it opened just before)
    if (allow === PROTO_ALLOW) {
      const t = setTimeout(() => { log({ closed: "proto key expired" }); ws.terminate(); }, Math.max(0, PROTO.expiresMs - Date.now()));
      ws.once("close", () => clearTimeout(t));
    }
    rest = relay(ws, socket, acct, allow, yes, share);
  });
  // (what changed while it waited for an answer)
  const changed = () => (allow === ALLOW && !listed().has(acct) ? [OFF, "off for this account"] : draining ? [RESTARTING, "the relay is restarting"] : null);
  const letIn = (yes) => {
    if (!ledger) return upgrade(yes);
    ledger.open(acct).then((place) => {
      if (place) ledgerSaid(place.no);
      if (place?.no === undefined) socket.once("close", () => place?.close());
      if (socket.destroyed) return place?.close?.();
      const now = changed();
      if (now) return turnAway(...now);
      if (!place) return refuse(503, "no answer from the ledger");
      if (place.no !== undefined) return refuse(place.no === "connections" || place.no === "daily bytes" ? 429 : 503, place.no);
      upgrade(yes, place);
    });
  };
  if (!SITE || allow !== ALLOW) return letIn();
  // (the slots are held meanwhile, so what waits for the site is bounded too)
  ask(acct).then(({ may, at }) => {
    if (socket.destroyed) return;
    if (may === null) return refuse(503, "no answer from the site");
    if (!listed().has(acct)) return turnAway(OFF, "off for this account");
    if (may !== true) return turnAway(NO_PLAN, "the site says no");
    if (draining) return turnAway(RESTARTING, "the relay is restarting");
    letIn(at);
  });
});

function relay(ws, socket, acct, allow, yes, place) {
  const t0 = Date.now(), use = { account: acct, up: 0, down: 0, streams: 0, blocked: 0, hosts: {} };
  const streams = new Map(), names = LOG_BLOCKED ? new Set() : null;
  let ended = false, last = Date.now(), unsent = 0, full = false, lookups = 0;
  // (what may not move before the ledger answers: {id, s, dir, b}, in order; dry: nothing more is read until it has moved)
  const waits = [];
  let dry = false;
  // (closed streams whose hosts still get their last bytes: LEAVING.  Their numbers may be other streams' by now)
  const leaving = new Set();
  // (heavy: more waits than may, so its streams aren't read; mine: this connection's part of HELD.now)
  let heavy = false, mine = 0, gone = false;
  const weigh = () => { const n = gone ? 0 : ws.bufferedAmount; if (n !== mine) { weighed(n - mine); mine = n; } };
  ws.once("close", () => { gone = true; weigh(); });
  // (what waits to go out to the client, in packets and in bytes; see UNSENT)
  const out = () => {
    unsent--;
    weigh();
    if (heavy) flow();
    if (full && unsent < UNSENT / 2) { full = false; read(); flow(); }
  };
  const queued = () => {
    if (++unsent < UNSENT || full) return;
    full = true;
    stopReading();
  };
  const read = () => { if (!full && !dry && !resting) ws.resume(); };
  // (what this client has sent in this turn of the event loop)
  let sentNow = 0, resting = null, framing = 0, unfinished = 0;
  const rest = () => {
    framing = 0;
    if (resting || ended) return;
    ws.pause();
    resting = setTimeout(() => { resting = null; read(); }, REST_MS);
  };
  // (counted before `ws` hands out the packets of these bytes, and looked at after it has)
  socket.prependListener("data", (b) => { framing += b.length; unfinished += b.length; });
  socket.on("data", () => {
    if (unfinished > UNFINISHED) end("frames without content", true);
    else if (framing > FRAMING) rest();
  });
  const turn = (data) => {
    // (128: this packet's own header, and a few more if it came in pieces)
    framing = Math.max(0, framing - data.length - 128);
    if (!sentNow++) setImmediate(() => { sentNow = 0; });
    if (sentNow >= TURN) rest();
  };
  // (a ping or pong may come between the pieces of a packet, and isn't part of it: 6, its header)
  const control = (data) => { unfinished = Math.max(0, unfinished - data.length - 6); turn(data); };
  const stopReading = () => {
    ws.pause();
    pauseStreams();
  };
  const pauseStreams = () => { for (const s of streams.values()) { s.paused = true; s.socket?.pause(); } };
  const flow = () => {
    if (full || dry || ws.bufferedAmount >= Math.min(1 << 20, mayWait() / 2)) return;
    heavy = false;
    for (const s of streams.values()) if (s.paused) { s.paused = false; s.socket?.resume(); }
  };
  // (small answers: all that one read from the client asks for go out in one write)
  let gathering = false;
  const gather = () => {
    if (gathering) return;
    gathering = true;
    socket.cork();
    process.nextTick(() => { gathering = false; socket.uncork(); });
  };
  const send = (type, id, payload) => {
    if (ended || ws.readyState !== 1) return;
    const b = Buffer.allocUnsafe(5 + (payload?.length ?? 0));
    b[0] = type; b.writeUInt32LE(id, 1);
    if (payload) b.set(payload, 5);
    queued();
    if (type !== 0x02) gather();
    ws.send(b, out);
    weigh();
  };
  const u32 = (n) => { const b = Buffer.alloc(4); b.writeUInt32LE(n); return b; };
  // (of: the stream it is about, since the client may have closed it and given its number to another)
  const closeStream = (id, reason, of = streams.get(id), letGo = drop) => {
    const s = streams.get(id);
    if (!s || s !== of) return;
    streams.delete(id);
    letGo(s);
    send(0x04, id, Buffer.from([reason]));
  };
  // (a stream's bytes held here: waiting for the ledger, queued before its socket exists, and written but not yet out of the socket)
  const held = (s) => s.waits + s.queued + (s.socket?.writableLength ?? 0);
  // (bytes for the host that are lost: it sees a reset, never an end that looks like the real one)
  const drop = (s) => {
    const lost = held(s) > 0;
    clearTimeout(s.timer);
    s.queue = []; s.queued = 0;
    if (lost && s.socket && !s.socket.connecting) s.socket.resetAndDestroy(); else s.socket?.destroy();
    left(s);
  };
  let emptied = null;
  const left = (s) => { clearInterval(s.look); if (leaving.delete(s) && !leaving.size && emptied) { emptied(); emptied = null; } };
  const leave = (s) => {
    const { socket } = s;
    if (socket ? socket.destroyed || (socket.connecting && !held(s)) : !held(s)) return drop(s);
    leaving.add(s);
    s.thrown = 0;
    // (without a socket yet: once its host's name is known; and what waits for the ledger goes out first: answered)
    if (socket && !s.waits) finish(s);
    if (leaving.size > LEAVING.most) drop([...leaving].find((t) => !held(t)) ?? leaving.values().next().value);
  };
  let goneAt = 0;
  const finish = (s) => {
    const { socket } = s;
    if (!socket.connecting) clearTimeout(s.timer);
    s.finishing = true;
    s.thrown = 0;
    // (the relay's own idle limit would count what the host sends; this looks at what the system still has to take)
    socket.setTimeout(0);
    socket.end(() => { s.ended = Date.now(); });
    const toTake = () => socket.writableLength + (socket._handle?.writeQueueSize ?? 0);
    let was = toTake(), moved = Date.now();
    s.look = setInterval(() => {
      const n = toTake(), now = Date.now(), t = goneAt ? LEAVING.gone : LEAVING;
      if (n !== was) { was = n; moved = now; }
      if (now - Math.max(s.ended ?? moved, goneAt) > (s.ended ? t.endMs : t.idleMs)) drop(s);
    }, LEAVING.lookMs).unref();
    socket.resume();
  };
  const throwAway = (s, n) => {
    if ((s.thrown += n) <= LEAVING.fast) return;
    // (one whose bytes wait for the ledger doesn't come here: its socket is paused meanwhile)
    if (!s.wrote) return drop(s);
    s.thrown -= LEAVING.slow;
    s.socket.pause();
    clearTimeout(s.timer);
    s.timer = setTimeout(() => s.socket.resume(), LEAVING.slowMs);
  };
  const count = (n, dir) => {
    use[dir] += n; if (place) place.used += n; usage.add(acct, n); last = Date.now();
    const day = usage.read(acct);
    // (these bytes passed half of the day's limit: one line, and none again after a restart, as the counts are kept)
    if (day.all > LIMITS.bytesPerDay / 2 && day.all - n <= LIMITS.bytesPerDay / 2) log({ halfOfTheDaysBytes: day.all });
    if (use.up + use.down > LIMITS.bytes) end("over the connection's byte limit", true);
    else if (day.account > LIMITS.bytesPerAccountPerDay) end("over the account's daily byte limit", true);
    else if (day.all > LIMITS.bytesPerDay) end("over the daily byte limit of all accounts", true);
  };
  const wait = (id, s, dir, b) => {
    if (dir === "up") s.waits += b.length;
    waits.push({ id, s, dir, b });
    if (!dry) { dry = true; stopReading(); }
    place.more();
  };
  /** b from or to stream s, as much of it as may; the rest waits.  Counted when it moves */
  const move = (id, s, dir, b) => {
    // (while anything waits there is no room, and an answer moves that first: so nothing overtakes)
    const n = place ? Math.min(b.length, place.room()) : b.length;
    // (an empty packet needs no room, and its credit is given back like any other's)
    if (n || !b.length) {
      count(n, dir);
      if (ended) return;
      pass(id, s, dir, n < b.length ? b.subarray(0, n) : b);
      if (place && place.used >= place.low) place.more();
    }
    if (n < b.length) wait(id, s, dir, b.subarray(n));
  };
  // (its host has closed, which Node says even of a paused socket: the client hears of it after the bytes that wait)
  const waiting = (s) => waits.some((w) => w.s === s && w.dir === "down");
  const over = (id, s, reason) => { if (streams.get(id) === s && waiting(s)) s.over ??= reason; else closeStream(id, reason, s, leave); };
  const pass = (id, s, dir, b) => {
    if (dir === "down") {
      send(0x02, id, b);
      if (!heavy && ws.bufferedAmount > mayWait()) { heavy = true; pauseStreams(); }
    } else if (!s.socket) { s.queue.push(b); s.queued += b.length; }
    else { write(id, s, b); grant(id, s); }
  };
  // (the ledger has answered)
  const answered = (a) => {
    if (ended) return;
    if (a.no !== undefined) { ledgerSaid(a.no); return end("the ledger: " + a.no, true); }
    for (const w of waits.splice(0)) {
      // (its stream has closed meanwhile; what the client sent before it closed still goes out)
      if (streams.get(w.id) !== w.s && !(w.dir === "up" && leaving.has(w.s))) continue;
      if (w.dir === "up") w.s.waits -= w.b.length;
      move(w.id, w.s, w.dir, w.b);
      if (ended) return;
    }
    for (const s of leaving) if (s.socket && !s.waits && !s.finishing) finish(s);
    for (const [id, s] of streams) if (s.over && !waiting(s)) closeStream(id, s.over, s, leave);
    if (!dry || waits.length) return;
    dry = false;
    read();
    flow();
  };
  if (place) place.on = answered;
  // (hard: a resource failure; the socket is destroyed at once. Otherwise a close, and the socket destroyed if the client
  //  hasn't finished it within 5 s)
  const end = (why, hard = false, code = 1000, itself = false) => {
    if (ended) return;
    conns.delete(conn);
    for (const id of [...streams.keys()]) closeStream(id, REASON.voluntary);
    ended = true;
    // (itself: the client has gone of its own accord, so what it sent still goes out, but for what the ledger
    //  hasn't allowed; else it was let go, and nothing does)
    for (const s of leaving) if (!itself || s.waits) drop(s); else goneAt = Date.now();
    clearTimeout(resting);
    if (full || dry || resting) ws.resume();
    waits.length = 0;
    clearInterval(timer);
    clearTimeout(trusted);
    if (hard) ws.terminate();
    else {
      try { ws.close(code, why.slice(0, 100)); } catch {}
      setTimeout(() => ws.terminate(), 5000).unref();
    }
    log({ relay: "use", ...use, ...(names ? { blockedNames: [...names] } : {}), seconds: Math.round((Date.now() - t0) / 1000), why });
  };
  // (with ACCOUNTS=site: the site said yes at `at`, and without another yes this ends ASK.trustMs later)
  let trusted;
  const trust = (at) => {
    clearTimeout(trusted);
    trusted = setTimeout(() => end("no answer from the site for too long", false, RESTARTING), Math.max(0, at + ASK.trustMs - Date.now()));
  };
  if (yes !== undefined) trust(yes);
  const conn = { acct, allow, end, trust };
  conns.add(conn);
  const timer = setInterval(() => {
    if (Date.now() - t0 > LIMITS.seconds * 1000) end("open too long");
    else if (Date.now() - last > LIMITS.idleSeconds * 1000) end("idle");
    else if (ws.bufferedAmount > PENDING.wsOut) end("the client isn't reading", true);
    // (backpressure from the browser: streams wait while the WebSocket has much unsent)
    flow();
  }, 250);
  send(0x03, 0, u32(CREDIT));
  // (more credit, once a stream's data is written out and half its credit is used. The client sets its credit to the
  //  CONTINUE's number, so packets it sent before seeing it still arrive: the relay allows those as well, at most
  //  CREDIT / 2 more)
  const grant = (id, s) => {
    if (!s.socket || s.waiting || s.queued || s.waits || s.writes > CREDIT / 2 || s.credit > CREDIT / 2 || streams.get(id) !== s || ended) return;
    s.credit += CREDIT;
    send(0x03, id, u32(CREDIT));
  };

  // (to the host; writes: packets not yet out, so that empty or tiny ones can't pile up without counting)
  const write = (id, s, b) => {
    s.writes++;
    s.wrote ||= b.length > 0;
    if (!s.socket.write(b, () => { s.writes--; grant(id, s); })) s.waiting = true;
  };

  ws.on("pong", control);
  ws.on("ping", (data) => { control(data); if (!ended && ws.readyState === 1) { queued(); gather(); ws.pong(data, false, out); weigh(); } });
  ws.on("message", (data, isBinary) => {
    unfinished = 0;
    turn(data);
    if (!isBinary) return end("text frames aren't Wisp", true);
    const m = Buffer.isBuffer(data) ? data : Buffer.concat(data);
    if (m.length < 5 || ended) return;
    const type = m[0], id = m.readUInt32LE(1);
    if (type === 0x01) {
      if (m.length < 8 || m[5] !== 1) return send(0x04, id, Buffer.from([REASON.invalid]));
      if (streams.has(id)) return;
      const port = m.readUInt16LE(6), host = m.subarray(8).toString("utf8").toLowerCase().replace(/\.$/, "");
      // (only listed hosts, by name, on their ports: never an address, never anything else)
      if (!allow.get(host)?.includes(port)) { use.blocked++; if (names && names.size < 50 && /^[a-z0-9.-]{1,253}$/.test(host)) names.add(host); return send(0x04, id, Buffer.from([REASON.blocked])); }
      // (a lookup goes on after its stream is closed, so those are counted as well)
      if (streams.size >= LIMITS.streams || lookups >= LIMITS.streams) return send(0x04, id, Buffer.from([REASON.throttled]));
      // (credit: the packets the client may still send on this stream; waiting: a write returned false, until drain)
      const s = { socket: null, queue: [], queued: 0, waits: 0, credit: CREDIT, writes: 0, wrote: false, waiting: false, paused: full || dry || heavy, timer: null };
      streams.set(id, s);
      use.streams++;
      use.hosts[host] = (use.hosts[host] ?? 0) + 1;
      // (the relay resolves the name itself and connects to that address: public addresses only, all of them checked)
      // (its client may have closed it meanwhile: then its bytes still go out, or there is nobody left to tell)
      const fail = (reason) => { if (leaving.has(s)) drop(s); else closeStream(id, reason, s); };
      s.timer = setTimeout(() => fail(REASON.unreachable), TIMEOUTS.dnsMs);
      lookups++;
      resolve4(host).finally(() => lookups--).then((addrs) => {
        if (streams.get(id) !== s && !leaving.has(s)) return;
        clearTimeout(s.timer);
        if (!addrs.length || (!PIN.has(host) && !addrs.every((a) => publicV4(a.address)))) { use.blocked++; return fail(REASON.blocked); }
        // (allowHalfOpen: a host may end its own side while bytes for it still wait for the ledger. The relay ends the other itself: finish)
        const socket = net.connect({ host: addrs[0].address, port, allowHalfOpen: true });
        s.socket = socket;
        socket.setNoDelay(true);
        s.timer = setTimeout(() => fail(REASON.unreachable), TIMEOUTS.connectMs);
        socket.once("connect", () => clearTimeout(s.timer));
        // (the one drain listener: writing may go on, and the client may have more credit)
        socket.on("drain", () => { s.waiting = false; grant(id, s); });
        const q = s.queue;
        s.queue = []; s.queued = 0;
        for (const b of q) write(id, s, b);
        if (s.paused) socket.pause();
        grant(id, s);
        socket.on("data", (b) => {
          if (leaving.has(s)) return throwAway(s, b.length);
          if (streams.get(id) !== s) return;
          hadItsRead(s);
          move(id, s, "down", b);
        });
        socket.on("end", () => over(id, s, REASON.voluntary));
        socket.on("error", (e) => over(id, s, e.code === "ECONNREFUSED" ? REASON.refused : REASON.network));
        socket.setTimeout(LIMITS.idleSeconds * 1000, () => closeStream(id, REASON.timeout, s));
        socket.on("close", () => { clearTimeout(s.timer); left(s); });
        if (leaving.has(s) && !s.waits) finish(s);
      }, () => fail(REASON.unreachable));
      return;
    }
    if (type === 0x02) {
      const s = streams.get(id);
      if (!s) return;
      const b = Buffer.from(m.subarray(5));
      // (a client that ignores its credit, or would make the relay hold too much, is closed before anything is kept)
      if (--s.credit < 0) return end("the client ignored its credit", true);
      if (held(s) + b.length > PENDING.stream) return end("too much pending in one stream", true);
      let all = b.length;
      for (const t of [...streams.values(), ...leaving]) all += held(t);
      // (first the closed ones go, the oldest first, and their hosts see a reset)
      for (const t of leaving) if (all > PENDING.connection) { all -= held(t); drop(t); }
      if (all > PENDING.connection) return end("too much pending in the connection", true);
      move(id, s, "up", b);
      return;
    }
    if (type === 0x04) {
      const s = streams.get(id);
      if (s) { streams.delete(id); leave(s); }
    }
  });
  ws.on("close", () => end("the client closed", false, 1000, true));
  ws.on("error", () => end("the WebSocket failed", true));
  return (f) => { if (leaving.size) emptied = f; else f(); };
}

// (run as the program, through a symbolic link too: a deployment's "current")
if (process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  server.listen(FD === null ? { port: PORT, host: HOST } : { fd: FD }, () => log({ listening: FD === null ? server.address().port : "systemd's socket", host: FD === null ? HOST : null, origins: [...ORIGINS], hosts: ALLOW.size, connections: LIMITS.connections, drainSeconds: DRAIN_S, accounts: env.ACCOUNTS_FILE ? "listed" : SITE ? "the site's" : "any", proto: PROTO ? { origins: [...PROTO.origins], expires: new Date(PROTO.expiresMs).toISOString(), hosts: PROTO_ALLOW.size } : null }));
  // (stopping: with DRAIN_S, first take no new connections and wait, that long at most, until the open ones have ended;
  //  then say goodbye to those left, so each one's meter line is written. A second signal ends the wait)
  let leaving = false;
  const leave = () => {
    if (leaving) return;
    leaving = true;
    for (const c of [...conns]) c.end("the relay is restarting", false, RESTARTING);
    log({ mostWaitingMiB: +(HELD.most / 2 ** 20).toFixed(1), of: HELD.all / 2 ** 20 });
    setTimeout(() => { usage.save(); process.exit(0); }, 500);
  };
  const stop = () => {
    const again = draining;
    draining = true;
    if (again || !DRAIN_S) return leave();
    log({ draining: live, seconds: DRAIN_S });
    const t0 = Date.now();
    setInterval(() => { if (!live || Date.now() - t0 >= DRAIN_S * 1000) leave(); }, 100);
  };
  for (const sig of ["SIGTERM", "SIGINT"]) process.on(sig, stop);
}
export { server };
