// ci: web-runner order=472 runner=bun
// The S2 session (web/cocalc/session.js) against a fake hub, a fake host connection and a manual clock: landing (the
// fragment gone before any request), exchange and sliding renew, the token kept out of everything but memory and
// sessionStorage, the calls' refusals as the contract's codes, re-auth in place with its verifier, and sign-out.
import { openSession, readFragment, RENEW_LEAD_MS, CALL_TIMEOUT_MS } from "./session.js";

let failures = 0;
const ok = (c, msg, detail) => { console.log((c ? "ok   " : "FAIL ") + msg + (!c && detail !== undefined ? "  " + JSON.stringify(detail) : "")); if (!c) failures++; };
const code = async (p) => { try { await p; return "no error"; } catch (e) { return e.code; } };
const tick = () => new Promise((r) => setTimeout(r, 0));
const settle = async () => { for (let i = 0; i < 20; i++) await tick(); };
const sha = async (s) => Buffer.from(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s))).toString("base64url");

const PROJECT = "6a1d2c3b-0000-4000-8000-000000000001", ACCOUNT = "11111111-1111-4111-8111-111111111111";

/** A world: the hub, the host, the clock, the tab's storage and the channels. */
function world({ hash = `#code=C1&project=${PROJECT}&path=hw%2Flab1.ipynb`, saved } = {}) {
  let t = 1_800_000_000_000;
  const timers = new Map(); let tid = 0;
  const w = {
    log: [], requests: [], hosts: [], opened: [], replaced: [], answers: {}, wire: {},
    tokenN: 0, host: { id: "host-a", connect_url: "https://host-a.cocalc.test" },
    now: () => t,
    setTimer: (f, ms) => { timers.set(++tid, { f, at: t + ms }); return tid; },
    clearTimer: (id) => timers.delete(id),
    async advance(ms) { const end = t + ms;
      for (;;) { const due = [...timers].filter(([, x]) => x.at <= end).sort((a, b) => a[1].at - b[1].at)[0];
        if (!due) break; t = Math.max(t, due[1].at); timers.delete(due[0]); due[1].f(); await settle(); }
      t = end; },
    storage: new Map(saved ? [["sb-cocalc-session", saved]] : []),
    location: { hash, pathname: "/", search: "" },
    chans: new Map(),
  };
  w.history = { replaceState: (_s, _t, url) => { w.log.push("replaceState"); w.replaced.push(url); w.location.hash = ""; } };
  const answer = (path) => {
    const a = w.answers[path]?.shift?.();
    if (a) return a;
    w.tokenN++;
    return { status: 200, body: { token: `tok-${w.tokenN}`, exp: t + 900_000, sid: "sid-1", project: { id: PROJECT, title: "Lab" },
      account: { account_id: ACCOUNT, name: "Student" }, host: w.host, path: "hw/lab1.ipynb" } };
  };
  w.fetch = async (url, init) => {
    w.log.push(`fetch ${new URL(url).pathname}`);
    w.requests.push({ url, init, body: JSON.parse(init.body) });
    const a = answer(new URL(url).pathname);
    if (a === "offline") throw new TypeError("network");
    return { ok: a.status < 400, status: a.status, json: async () => a.body };
  };
  w.channel = (name) => {
    const ch = { name, onmessage: null, closed: false, postMessage(d) { for (const o of w.chans.get(name) ?? []) if (o !== ch && !o.closed) queueMicrotask(() => o.onmessage?.({ data: d })); }, close() { ch.closed = true; } };
    if (!w.chans.has(name)) w.chans.set(name, []);
    w.chans.get(name).push(ch);
    return ch;
  };
  // (the host's files.project-<id> service as connectProjectFiles gives it: w.wire[name] is the next answer(s) for a
  //  method: {hang}, {err}, or {ret} (a reply); else it echoes {name, args, token})
  w.connect = ({ host, token }) => {
    const c = { host, token, closed: false, close() { c.closed = true; } };
    for (const name of ["read", "versions", "writeIfUnchanged", "create", "list", "rename", "trash", "mkdir", "unlink"])
      c[name] = async (...args) => {
        const q = w.wire[name], x = Array.isArray(q) ? q.shift() : q;
        if (x?.hang) return new Promise(() => {});
        if (x?.err) throw x.err;
        if (x && "ret" in x) return x.ret;
        return { name, args, token: token(), host: host.id };
      };
    w.hosts.push(c);
    return c;
  };
  w.openWindow = (url) => { const win = { url, closed: false }; w.opened.push(win); return w.blockWindows ? null : win; };
  w.open = () => openSession({ hub: "https://cocalc.test", location: w.location, history: w.history,
    storage: { getItem: (k) => w.storage.get(k) ?? null, setItem: (k, v) => w.storage.set(k, v), removeItem: (k) => w.storage.delete(k) },
    fetch: w.fetch, channel: w.channel, connect: w.connect, openWindow: w.openWindow, now: w.now, setTimer: w.setTimer, clearTimer: w.clearTimer });
  return w;
}

// ---- landing and exchange (2.2)
{
  const w = world();
  const { files, session } = await w.open();
  ok(w.log[0] === "replaceState" && w.log[1] === "fetch /api/sagebrush/exchange", "landing: the fragment is removed before the first request", w.log);
  ok(w.replaced[0] === "/" && !w.replaced[0].includes("C1"), "landing: the code is gone from the URL");
  const r = w.requests[0];
  ok(r.body.code === "C1" && r.init.credentials === "omit" && !r.url.includes("C1") && !r.init.headers.authorization, "exchange: the code in the body only, credentials omitted, no bearer", r);
  ok(session.projectId === PROJECT && session.project.title === "Lab" && session.account.name === "Student" && session.path === "hw/lab1.ipynb", "exchange: the project, account and path come from the answer");
  ok(w.hosts[0].host.id === "host-a" && w.hosts[0].token() === "tok-1", "connect: to the answer's host, with the token through a getter");
  ok(JSON.parse(w.storage.get("sb-cocalc-session")).token === "tok-1", "the token is kept in sessionStorage");
  ok(session.cocalcUrl("hw/lab 1.ipynb") === `https://cocalc.test/projects/${PROJECT}/files/hw/lab%201.ipynb`, "cocalcUrl: the hub's file page");
  const got = await files.read("hw/lab1.ipynb");
  ok(got.name === "read" && got.args[0] === "hw/lab1.ipynb", "files: a contract verb is a call to the host");
}
{
  ok(readFragment("#code=&project=x") === null && readFragment("") === null, "readFragment: no code, no landing");
  ok(readFragment(`#code=${"x".repeat(513)}`) === null, "readFragment: an overlong code is refused");
  const w = world();
  w.answers["/api/sagebrush/exchange"] = [{ status: 401, body: { code: "CODE_INVALID", error: "code used" } }];
  const e = await w.open().catch((x) => x);
  ok(e.code === "AUTH_LAPSED" && e.reason === "CODE_INVALID", "exchange refused (a used code): AUTH_LAPSED, reason CODE_INVALID, and no session", e);
  ok(w.location.hash === "", "…and the fragment is gone all the same");
}

// ---- sliding renew (2.4)
{
  const w = world();
  const { files, session } = await w.open();
  const lapses = []; session.on("authLapse", () => lapses.push(1));
  await w.advance(900_000 - RENEW_LEAD_MS - 1);
  ok(w.requests.length === 1, "renew: not before exp - 60 s");
  await w.advance(1);
  const rn = w.requests[1];
  ok(rn?.url.endsWith("/api/sagebrush/renew") && rn.init.headers.authorization === "Bearer tok-1" && rn.init.credentials === "omit", "renew: at exp - 60 s, the current token as the bearer", rn);
  ok((await files.read("a.txt")).token === "tok-2" && JSON.parse(w.storage.get("sb-cocalc-session")).token === "tok-2", "renew: the next call and the stored session use the new token");
  // (no answer: retried, not lapsed)
  w.answers["/api/sagebrush/renew"] = ["offline", "offline"];
  await w.advance(900_000 - RENEW_LEAD_MS);
  await w.advance(1000 + 5000);
  ok(lapses.length === 0 && w.requests.filter((r) => r.url.endsWith("/renew")).length === 4, "renew with no answer: retried after 1 s and 5 s, no lapse");
  // (the host moved: reconnect, and say so)
  const moves = []; session.on("placementChanged", (h) => moves.push(h));
  w.host = { id: "host-b", connect_url: "https://host-b.cocalc.test" };
  await w.advance(900_000);
  ok(moves[0] === "host-b" && w.hosts.at(-1).host.id === "host-b" && w.hosts.at(-2).closed && session.placementRevision() === "host-b", "renew to another host: placementChanged, the old connection closed, a new one opened", moves);
  // (a dead sid: lapse once, calls refused, nothing renewed further)
  w.answers["/api/sagebrush/renew"] = [{ status: 401, body: { code: "SID_DEAD" } }];
  await w.advance(900_000);
  ok(lapses.length === 1 && session.lapsed && session.lapseReason === "SID_DEAD", "renew refused SID_DEAD: authLapse, once, with its reason");
  ok(await code(files.read("a.txt")) === "AUTH_LAPSED", "lapsed: calls refuse AUTH_LAPSED");
  const n = w.requests.length; await w.advance(3_600_000);
  ok(w.requests.length === n, "lapsed: no more renews");
}

// ---- a reload of the tab: the stored token renews, even expired
{
  const saved = JSON.stringify({ token: "old", exp_ms: 1, sid: "sid-1", project: { id: PROJECT, title: "Lab" }, account: { account_id: ACCOUNT, name: "Student" }, host: { id: "host-a" }, path: "x.ipynb" });
  const w = world({ hash: "", saved });
  const { session } = await w.open();
  ok(w.requests[0].url.endsWith("/renew") && w.requests[0].init.headers.authorization === "Bearer old" && !session.lapsed, "reload: no fragment, the stored (expired) token renews");
  const w2 = world({ hash: "", saved });
  w2.answers["/api/sagebrush/renew"] = [{ status: 401, body: { code: "SID_DEAD" } }];
  const r2 = await w2.open();
  ok(r2.session.lapsed && await code(r2.files.read("a")) === "AUTH_LAPSED", "reload with a dead sid: the session opens lapsed, ready for Reconnect");
  ok(await code(world({ hash: "" }).open()) === "AUTH_LAPSED", "no fragment and nothing stored: AUTH_LAPSED");
}

// ---- calls: one timeout, refusals as the contract's codes
{
  const w = world();
  const { files } = await w.open();
  w.wire.read = { err: { code: 429, retry_after_ms: 2500 } };
  const e = await files.read("a").catch((x) => x);
  ok(e.code === "RATE_LIMITED" && e.retryMs === 2500, "a 429 with retry_after_ms: RATE_LIMITED, retryMs", e);
  w.wire.read = { err: { code: "ENOENT" } };
  ok(await code(files.read("a")) === "NOT_FOUND", "ENOENT: NOT_FOUND");
  w.wire.list = { hang: true };
  const p = code(files.list(""));
  await w.advance(CALL_TIMEOUT_MS);
  ok(await p === "OFFLINE", "no answer in 30 s: OFFLINE");
  w.wire.read = { err: { code: "EACCES" } };
  ok(await code(files.read(".ssh/id")) === "NOT_FOUND", "EACCES (a path rule): NOT_FOUND, as the fake answers a dot path");
  w.wire.read = { err: { code: "SYMLINK" } };
  ok(await code(files.read("link")) === "SYMLINK", "SYMLINK: SYMLINK");
  // (an expired token: renew, reconnect, the call again, once)
  w.wire.read = [{ err: { code: "TOKEN_EXPIRED" } }];
  const before = w.requests.length, conns = w.hosts.length;
  const r = await files.read("a");
  ok(w.requests.length === before + 1 && w.requests.at(-1).url.endsWith("/renew") && w.hosts.length === conns + 1 && r.token === `tok-${w.tokenN}`, "TOKEN_EXPIRED: renewed, reconnected, retried once with the new token", r);
  // (a stale placement, and the host moved: the retry goes to the new host)
  w.host = { id: "host-c", connect_url: "https://host-c.cocalc.test" };
  w.wire.writeIfUnchanged = [{ err: { code: "PLACEMENT_STALE" } }];
  const wr = await files.writeIfUnchanged("a", new Uint8Array([1]), "s0").catch((x) => x);
  ok(w.hosts.at(-1).host.id === "host-c" && w.hosts.at(-2).closed, "PLACEMENT_STALE: renewed to the new host and reconnected", wr);
  // (twice stale: the retry's refusal goes to the caller, as PROJECT_MOVING)
  w.wire.read = [{ err: { code: "PLACEMENT_STALE" } }, { err: { code: "PLACEMENT_STALE", retry_after_ms: 3000 } }];
  const e2 = await files.read("a").catch((x) => x);
  ok(e2.code === "PROJECT_MOVING" && e2.retryMs === 3000, "stale again after the retry: PROJECT_MOVING with retryMs, no third try", e2);
  // (a renew that answers NOT_COLLABORATOR during the retry: lapse with that reason)
  w.wire.read = [{ err: { code: "TOKEN_EXPIRED" } }];
  w.answers["/api/sagebrush/renew"] = [{ status: 403, body: { code: "NOT_COLLABORATOR" } }];
  const e3 = await files.read("a").catch((x) => x);
  ok(e3.code === "AUTH_LAPSED" && e3.reason === "NOT_COLLABORATOR", "a renew refused NOT_COLLABORATOR: the call fails AUTH_LAPSED with that reason", e3);
}

// ---- the wire's shapes become the contract's
{
  const w = world();
  const { files } = await w.open();
  w.wire.writeIfUnchanged = { ret: { ok: false, conflict: { version: "3:99:7", sha256: "ab" } } };
  const c = await files.writeIfUnchanged("a", new Uint8Array([1]), "s0").catch((x) => x);
  ok(c.code === "CONFLICT" && c.version === "3:99:7", "writeIfUnchanged {ok:false, conflict}: thrown CONFLICT with the current version", c);
  w.wire.writeIfUnchanged = { ret: { ok: true, version: "1:2:3", sha256: "cd" } };
  const okw = await files.writeIfUnchanged("a", new Uint8Array([1]), "s0");
  ok(okw.version === "1:2:3" && okw.sha256 === "cd" && !("ok" in okw), "writeIfUnchanged {ok:true}: {version, sha256}");
  w.wire.list = { ret: { entries: [{ name: "a", isDir: false, isSymlink: false, size: 1, version: "1:2:3" }] } };
  const l = await files.list("");
  ok(Array.isArray(l) && l[0].name === "a" && l[0].isSymlink === false, "list {entries}: the entries");
  w.wire.trash = { ret: { ok: true, trashed_as: ".local/share/sagebrush/trash/a" } };
  ok((await files.trash("a")).trashedAs === ".local/share/sagebrush/trash/a", "trash {trashed_as}: {trashedAs}");
  w.wire.trash = { ret: { ok: false, conflict: { version: "9:9:9" } } };
  const tc = await files.trash("a", { ifVersion: "1:2:3" }).catch((x) => x);
  ok(tc.code === "CONFLICT" && tc.version === "9:9:9", "trash {ifVersion}, changed meanwhile: CONFLICT");
  w.wire.rename = { ret: { ok: false, conflict: { version: null } } };
  ok(await code(files.rename("a", "b", { ifVersion: "1:2:3" })) === "CONFLICT", "rename {ifVersion}, changed meanwhile: CONFLICT");
  delete w.wire.rename;
  const rn = await files.rename("a", "b");
  ok(rn === undefined, "rename: nothing returned");
  const echoed = await w.hosts.at(-1).rename("x", "y", {});
  ok(JSON.stringify(echoed.args) === JSON.stringify(["x", "y", {}]), "rename's wire args: from, to, {ifVersion?}");
}

// ---- the host the token is sent to: https, under the hub's domain
{
  for (const [url, what] of [["http://host-a.cocalc.test", "http"], ["https://evil.example", "another domain"], ["https://cocalc.test.evil.example", "a look-alike suffix"], ["https://evilcocalc.test", "a name ending in the hub's without a dot"], ["not a url", "not a URL"]]) {
    const w = world();
    w.host = { id: "h", connect_url: url };
    const e = await w.open().catch((x) => x);
    ok(e.code === "OFFLINE" && e.reason === "HOST_REFUSED" && w.hosts.length === 0, `exchange naming ${what}: refused, nothing connects`, e);
  }
  const w = world();
  const { files, session } = await w.open();
  w.host = { id: "h2", connect_url: "https://evil.example" };
  await w.advance(900_000 - RENEW_LEAD_MS);
  ok(w.hosts.length === 1 && !w.hosts[0].closed && session.placementRevision() === "host-a", "a renew naming another domain: not adopted, the connection kept");
}

// ---- two quick re-auth codes: only the first is exchanged
{
  const w = world();
  const { session } = await w.open();
  w.answers["/api/sagebrush/renew"] = [{ status: 401, body: { code: "SID_DEAD" } }];
  await w.advance(900_000);
  const p = session.reauth();
  const ch = w.channel(`sb-cocalc:${PROJECT}`);
  ch.postMessage({ kind: "reauth-code", code: "Q1", project: PROJECT });
  ch.postMessage({ kind: "reauth-code", code: "Q2", project: PROJECT });
  await p;
  ok(w.requests.filter((r) => r.body.code === "Q1").length === 1 && !w.requests.some((r) => r.body.code === "Q2"), "two codes in quick succession: the first exchanged, the second not");
}

// ---- the kill switch: renew paused for 5 minutes, not lapsed
{
  const w = world();
  const { session } = await w.open();
  w.answers["/api/sagebrush/renew"] = [{ status: 503, body: { code: "SAGEBRUSH_OFF" } }];
  await w.advance(900_000 - RENEW_LEAD_MS);
  const n = w.requests.length;
  await w.advance(5 * 60_000 - 1);
  ok(w.requests.length === n && !session.lapsed, "SAGEBRUSH_OFF: no renew for 5 minutes, not lapsed");
  await w.advance(1);
  ok(w.requests.length === n + 1, "…then renewed again");
}

// ---- re-auth in place (2.5)
{
  const w = world();
  const { files, session } = await w.open();
  w.answers["/api/sagebrush/renew"] = [{ status: 401, body: { code: "SID_DEAD" } }];
  await w.advance(900_000);
  const reconnects = []; session.on("reconnected", () => reconnects.push(1));
  const p = session.reauth();
  const win = w.opened[0];
  ok(win && win.url.startsWith(`https://cocalc.test/sagebrush/open?project=${PROJECT}&path=hw%2Flab1.ipynb&reauth=1&cc=`), "reauth: the window opens at once, inside the click", win?.url);
  const cc = new URL(win.url).searchParams.get("cc");
  // (another tab's landing for another project: ignored)
  const other = world({ hash: `#code=X9&project=other&reauth=1` });
  other.chans = w.chans; other.channel = w.channel;
  await w.channel("sb-cocalc:other").postMessage({ kind: "reauth-code", code: "X9", project: "other" });
  await settle();
  ok(!w.requests.some((r) => r.body.code === "X9"), "a code for another project: not exchanged");
  // (the landing tab hands its code over the channel and does nothing else)
  const land = world({ hash: `#code=R1&project=${PROJECT}&reauth=1` });
  land.chans = w.chans; land.channel = w.channel;
  const lr = await land.open();
  ok(lr.handedOff === true && land.requests.length === 0 && land.location.hash === "", "the re-auth landing: hands the code over, no request, fragment gone");
  await settle();
  const ex = w.requests.find((r) => r.body.code === "R1");
  ok(ex && typeof ex.body.verifier === "string" && (await sha(ex.body.verifier)) === cc, "the waiting tab exchanges the code WITH the verifier whose sha256 is the window's cc", ex?.body);
  await p;
  ok(reconnects.length === 1 && !session.lapsed && (await files.read("a")).token === `tok-${w.tokenN}`, "reauth: resolves, reconnected, calls work with the new token");
  ok(!JSON.stringify([...w.storage.values()]).includes(ex.body.verifier), "the verifier is never stored");
  // (the next re-auth uses a fresh verifier)
  w.answers["/api/sagebrush/renew"] = [{ status: 401, body: { code: "SID_DEAD" } }];
  await w.advance(900_000);
  const p2 = session.reauth();
  ok(new URL(w.opened[1].url).searchParams.get("cc") !== cc, "a second re-auth: a fresh challenge");
  // (another account's code: refused, the session stays lapsed)
  w.answers["/api/sagebrush/exchange"] = [{ status: 200, body: { token: "t-x", exp: 9e9, project: { id: PROJECT }, account: { account_id: "22222222-2222-4222-8222-222222222222" }, host: w.host } }];
  w.channel(`sb-cocalc:${PROJECT}`).postMessage({ kind: "reauth-code", code: "R2", project: PROJECT });
  ok(await code(p2) === "AUTH_LAPSED" && session.lapsed, "a code that answers for another account: rejected, still lapsed");
  // (an answer with no account id: refused too)
  const p2b = code(session.reauth());
  w.answers["/api/sagebrush/exchange"] = [{ status: 200, body: { token: "t-y", exp: 9e12, project: { id: PROJECT }, account: { name: "Student" }, host: w.host } }];
  w.channel(`sb-cocalc:${PROJECT}`).postMessage({ kind: "reauth-code", code: "R3", project: PROJECT });
  ok(await p2b === "AUTH_LAPSED" && session.lapsed, "a code that answers with no account id: rejected, still lapsed");
  // (the window closed with no code)
  const p3 = code(session.reauth());
  w.opened.at(-1).closed = true;
  await w.advance(3000);
  ok(await p3 === "AUTH_LAPSED", "the window closed without a code: reauth rejects AUTH_LAPSED");
  w.blockWindows = true;
  ok(await code(session.reauth()) === "AUTH_LAPSED", "a blocked window: reauth rejects at once");
}

// ---- sign out
{
  const w = world();
  const { files, session } = await w.open();
  w.answers["/api/sagebrush/renew"] = [{ status: 401, body: { code: "SID_DEAD" } }];
  await w.advance(900_000);
  const pending = session.reauth();
  await session.signOut();
  ok(!w.storage.has("sb-cocalc-session") && w.hosts.at(-1).closed, "signOut: the stored session gone, the connection closed");
  ok(await code(files.read("a")) === "AUTH_LAPSED" && await code(pending) === "AUTH_LAPSED", "signOut: calls and a pending re-auth refuse AUTH_LAPSED");
  const n = w.requests.length; await w.advance(3_600_000);
  ok(w.requests.length === n, "signOut: nothing renews after");
}

console.log(failures ? `FAIL: ${failures}` : "all passed");
if (failures) process.exit(1);
