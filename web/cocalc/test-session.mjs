// ci: web-runner order=472 runner=bun
// The S2 session (web/cocalc/session.js) against a fake hub, a fake host connection and a manual clock: landing (the
// fragment gone before any request), exchange and sliding renew, the token kept out of everything but memory and
// sessionStorage, the calls' refusals as the contract's codes, re-auth in place with its verifier, and sign-out.
import { openSession, readFragment, sha256, RENEW_LEAD_MS, RENEW_MIN_MS, CALL_TIMEOUT_MS, REAUTH_WAIT_MS, REAUTH_QUEUE_MAX } from "./session.js";

let failures = 0;
const ok = (c, msg, detail) => { console.log((c ? "ok   " : "FAIL ") + msg + (!c && detail !== undefined ? "  " + JSON.stringify(detail) : "")); if (!c) failures++; };
const code = async (p) => { try { await p; return "no error"; } catch (e) { return e.code; } };
const tick = () => new Promise((r) => setTimeout(r, 0));
const settle = async () => { for (let i = 0; i < 20; i++) await tick(); };
const sha = async (s) => Buffer.from(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s))).toString("base64url");

const PROJECT = "6a1d2c3b-0000-4000-8000-000000000001", ACCOUNT = "11111111-1111-4111-8111-111111111111";

/** A world: the hub, the host, the clock, the tab's storage and the channels. */
function world({ hash = `#code=C1&project=${PROJECT}&path=hw%2Flab1.ipynb`, saved, account = ACCOUNT } = {}) {
  let t = 1_800_000_000_000;
  const timers = new Map(); let tid = 0;
  const w = {
    log: [], requests: [], hosts: [], opened: [], replaced: [], answers: {}, wire: {},
    skew: 0, // (the wall clock's step from the monotonic one: now() is t + skew, elapsed() is t)
    sessionFull: false, // (while true, every write to the session's own storage throws QuotaExceededError; not w.quota,
    //  which is the shared localStorage's character budget)
    tokenN: 0, exchangedN: 0, host: { id: "host-a", connect_url: "https://host-a.cocalc.test" },
    now: () => t + w.skew,
    elapsed: () => t,
    setTimer: (f, ms) => { timers.set(++tid, { f, at: t + ms }); return tid; },
    clearTimer: (id) => timers.delete(id),
    async advance(ms) { const end = t + ms;
      for (;;) { const due = [...timers].filter(([, x]) => x.at <= end).sort((a, b) => a[1].at - b[1].at)[0];
        if (!due) break; t = Math.max(t, due[1].at); timers.delete(due[0]); due[1].f(); await settle(); }
      t = end; },
    jump(ms) { t += ms; }, // (the clock moves on, the due timers not yet run: a timer that fires late)
    storage: new Map(saved ? [["sb-cocalc-session", saved]] : []),
    location: { hash, pathname: "/", search: "" },
    chans: new Map(),
    shared: new Map(), // (this origin's localStorage: shared by the tabs of a test that share it)
  };
  w.history = { replaceState: (_s, _t, url) => { w.log.push("replaceState"); w.replaced.push(url); w.location.hash = ""; } };
  const answer = (path, bearer) => {
    // (a renew carrying a token from before the last exchange: that sid is dead, as a re-auth leaves it, #6210)
    const k = /^Bearer tok-(\d+)$/.exec(bearer ?? "")?.[1];
    if (path.endsWith("/renew") && k && +k < w.exchangedN) return { status: 401, body: { code: "SID_DEAD" } };
    const a = w.answers[path]?.shift?.();
    if (a) return a;
    w.tokenN++;
    if (path.endsWith("/exchange")) w.exchangedN = w.tokenN;
    return { status: 200, body: { token: `tok-${w.tokenN}`, exp: t + 900_000, sid: "sid-1", project: { id: PROJECT, title: "Lab" },
      account: { account_id: account, name: "Student" }, host: w.host, path: "hw/lab1.ipynb" } };
  };
  w.fetch = async (url, init) => {
    w.log.push(`fetch ${new URL(url).pathname}`);
    w.requests.push({ url, init, body: JSON.parse(init.body) });
    const a = answer(new URL(url).pathname, init.headers?.authorization);
    if (a === "offline") throw new TypeError("network");
    if (a === "hang") return new Promise(() => {});
    if (a?.stallBody) return { ok: true, status: 200, json: () => new Promise(() => {}) };
    if (a?.defer) { await a.defer; return { ok: a.res.status < 400, status: a.res.status, json: async () => a.res.body }; }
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
        if (x?.after) { await x.after; throw x.err; }
        if (x?.err) throw x.err;
        if (x && "ret" in x) return x.ret;
        return { name, args, token: token(), host: host.id };
      };
    w.hosts.push(c);
    return c;
  };
  w.openWindow = (url) => { const win = { url, closed: false }; w.opened.push(win); return w.blockWindows ? null : win; };
  w.open = () => openSession({ hub: "https://cocalc.test", location: w.location, history: w.history,
    storage: { getItem: (k) => w.storage.get(k) ?? null, setItem: (k, v) => { if (w.sessionFull) throw new DOMException("full", "QuotaExceededError"); w.storage.set(k, v); }, removeItem: (k) => w.storage.delete(k) },
    fetch: (...a) => w.fetch(...a), channel: w.channel, connect: (...a) => w.connect(...a), openWindow: w.openWindow, now: w.now, elapsed: w.elapsed, setTimer: w.setTimer, clearTimer: w.clearTimer,
    // (localStorage as the page sees it (web/cocalc/entry-boot.js sharedStorage): a write over w.quota characters in all
    //  is refused, as a full quota's QuotaExceededError is, and said (false))
    shared: { getItem: (k) => w.shared.get(k) ?? null,
      setItem: (k, v) => {
        if (w.quota != null) { let n = 0; for (const [x, y] of w.shared) if (x !== k) n += x.length + y.length; if (n + k.length + String(v).length > w.quota) return false; }
        w.shared.set(k, v); return true;
      },
      removeItem: (k) => w.shared.delete(k) } });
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
// (a Codex review of #10113) a renew to another host whose storing hits a quota error: the move is still reported, by the
// next renew that stores, so a store hears of it; a move there and back before then is none
{
  const w = world();
  const { files, session } = await w.open();
  const moves = []; session.on("placementChanged", (h) => moves.push(h));
  w.host = { id: "host-b", connect_url: "https://host-b.cocalc.test" };
  w.sessionFull = true;
  await w.advance(900_000 - RENEW_LEAD_MS);
  ok(session.placementRevision() === "host-b" && moves.length === 0, "renew to host-b, storing refused (quota): no event yet", moves);
  w.sessionFull = false;
  await w.advance(60_000);
  ok(moves.length === 1 && moves[0] === "host-b" && w.hosts.at(-1).host.id === "host-b" && (await files.read("a.txt")).host === "host-b", "the next renew stores: placementChanged for host-b, once, and calls go to host-b", moves);
  await w.advance(900_000);
  ok(moves.length === 1, "a later renew on host-b reports nothing more", moves);
  w.host = { id: "host-c", connect_url: "https://host-c.cocalc.test" };
  w.sessionFull = true;
  await w.advance(900_000);
  w.host = { id: "host-b", connect_url: "https://host-b.cocalc.test" };
  w.sessionFull = false;
  await w.advance(60_000);
  ok(moves.length === 1 && session.placementRevision() === "host-b", "to host-c unstored, then back to host-b: no move reported", moves);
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
  // (an archived project: the refusal is the code ARCHIVED with no reason; the lapse is shown as ARCHIVED, so the trust
  //  bar offers its own way out (#6236), not Reconnect)
  const w3 = world({ hash: "", saved });
  w3.answers["/api/sagebrush/renew"] = [{ status: 409, body: { code: "ARCHIVED" } }];
  const r3 = await w3.open();
  ok(r3.session.lapsed && r3.session.lapseReason === "ARCHIVED", "reload of an archived project: lapsed, its reason ARCHIVED", r3.session.lapseReason);
}

// ---- the exchange's capabilities (#6244): kept through a renew, a reload and a re-auth
{
  const w = world();
  w.answers["/api/sagebrush/exchange"] = [{ status: 200, body: { token: "tok-x", exp: w.now() + 900_000, sid: "sid-1", project: { id: PROJECT, title: "Lab" },
    account: { account_id: ACCOUNT, name: "Student" }, host: w.host, path: "hw/lab1.ipynb", caps: { write: false } } }];
  const { session } = await w.open();
  ok(session.caps.write === false, "exchange answering caps {write: false}: session.caps.write false", session.caps);
  ok(JSON.parse(w.storage.get("sb-cocalc-session")).caps?.write === false, "…and stored with the session", w.storage.get("sb-cocalc-session"));
  await w.advance(900_000 - RENEW_LEAD_MS);
  ok(w.requests.at(-1).url.endsWith("/renew") && session.caps.write === false && JSON.parse(w.storage.get("sb-cocalc-session")).caps?.write === false, "a renew (no caps in its answer): still read-only");
  // (a reload of the tab: the stored caps, its renew answering none)
  const w2 = world({ hash: "", saved: w.storage.get("sb-cocalc-session") });
  const r2 = await w2.open();
  ok(w2.requests[0].url.endsWith("/renew") && !r2.session.lapsed && r2.session.caps.write === false, "reload: the stored caps {write: false} kept", r2.session.caps);
  // (a re-auth whose exchange answers write: true: the session is writable from then on)
  w2.answers["/api/sagebrush/renew"] = [{ status: 401, body: { code: "SID_DEAD" } }];
  await w2.advance(900_000);
  w2.answers["/api/sagebrush/exchange"] = [{ status: 200, body: { token: "tok-y", exp: w2.now() + 900_000, sid: "sid-2", project: { id: PROJECT, title: "Lab" },
    account: { account_id: ACCOUNT, name: "Student" }, host: w2.host, caps: { write: true } } }];
  const p = r2.session.reauth();
  w2.channel(`sb-cocalc:${PROJECT}`).postMessage({ kind: "reauth-code", code: "R1", project: PROJECT });
  await p;
  ok(!r2.session.lapsed && r2.session.caps.write === true, "re-auth answering caps {write: true}: writable", r2.session.caps);
  // (an exchange naming no caps, and a session stored before caps were kept: writable, as in the fake)
  ok((await world().open()).session.caps.write === true, "an exchange with no caps: writable");
  const old = JSON.stringify({ token: "old", exp_ms: 1, sid: "sid-1", project: { id: PROJECT, title: "Lab" }, account: { account_id: ACCOUNT, name: "Student" }, host: { id: "host-a" }, path: "x.ipynb" });
  ok((await world({ hash: "", saved: old }).open()).session.caps.write === true, "a reload of a session stored without caps: writable");
}

// ---- a re-auth whose exchange names no caps: a new session, writable, not the old one's read-only (#6244)
{
  const w = world();
  w.answers["/api/sagebrush/exchange"] = [{ status: 200, body: { token: "tok-x", exp: w.now() + 900_000, sid: "sid-1", project: { id: PROJECT, title: "Lab" },
    account: { account_id: ACCOUNT, name: "Student" }, host: w.host, path: "hw/lab1.ipynb", caps: { write: false } } }];
  const { session } = await w.open();
  ok(session.caps.write === false, "read-only before the re-auth");
  w.answers["/api/sagebrush/renew"] = [{ status: 401, body: { code: "SID_DEAD" } }];
  await w.advance(900_000);
  w.answers["/api/sagebrush/exchange"] = [{ status: 200, body: { token: "tok-y", exp: w.now() + 900_000, sid: "sid-2", project: { id: PROJECT, title: "Lab" },
    account: { account_id: ACCOUNT, name: "Student" }, host: w.host } }];
  let inCallback = null; session.on("reconnected", () => { inCallback = session.caps.write; });
  const p = session.reauth();
  w.channel(`sb-cocalc:${PROJECT}`).postMessage({ kind: "reauth-code", code: "R1", project: PROJECT });
  await p;
  const stored = JSON.parse(w.storage.get("sb-cocalc-session"));
  ok(!session.lapsed && inCallback === true && session.caps.write === true, "re-auth exchange without caps: writable, in the reconnected callback and after", { inCallback, caps: session.caps });
  ok(stored.sid === "sid-2" && stored.caps?.write !== false, "…and the old read-only caps not stored under the new sid", stored);
  // (a reload of that tab: still writable)
  const w2 = world({ hash: "", saved: w.storage.get("sb-cocalc-session") });
  ok((await w2.open()).session.caps.write === true, "…and after a reload of the tab");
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
  // (a file being made that its caller has dropped meanwhile: not sent again)
  w.wire.create = [{ err: { code: "PLACEMENT_STALE" } }, { ret: { version: "1:2:3", sha256: "ab" } }];
  const made = await files.create("n", new Uint8Array([1]), { wanted: () => false }).catch((x) => x);
  ok(made.code === "OFFLINE" && w.wire.create.length === 1, "a create refused as stale and no longer wanted: not sent again", made);
  w.wire.create = [];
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
  // (after the re-auth, renews carry the re-auth's token, never the one from before it (#6210): a call's renew, then the
  //  timer's)
  const reauthTok = `tok-${w.tokenN}`;
  w.wire.read = [{ err: { code: "TOKEN_EXPIRED" } }];
  const rr = await files.read("a").catch((x) => x);
  const rb = w.requests.at(-1);
  ok(rb.url.endsWith("/renew") && rb.init.headers.authorization === `Bearer ${reauthTok}` && rr.token === `tok-${w.tokenN}` && !session.lapsed, "after a re-auth: a call's renew sends the re-auth's token as the bearer", rb.init.headers);
  const nr = w.requests.length;
  await w.advance(900_000 - RENEW_LEAD_MS);
  const tb = w.requests[nr];
  ok(w.requests.length === nr + 1 && tb.url.endsWith("/renew") && tb.init.headers.authorization === `Bearer tok-${w.tokenN - 1}` && !session.lapsed, "…and the timer's next renew, the token that renew gave", tb?.init.headers);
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
  // (a popup handle that says closed (COOP severs it) doesn't end the attempt: a code arriving later is accepted)
  const p3 = session.reauth();
  w.opened.at(-1).closed = true;
  await w.advance(4500);
  w.channel(`sb-cocalc:${PROJECT}`).postMessage({ kind: "reauth-code", code: "R4", project: PROJECT });
  const e3 = await p3.then(() => null, (x) => x);
  ok(e3 === null && !session.lapsed, "a popup reported closed, its code 4.5 s later: accepted", e3 && { code: e3.code, message: e3.message, reason: e3.reason });
  // (no code at all: given up after REAUTH_WAIT_MS)
  w.answers["/api/sagebrush/renew"] = [{ status: 401, body: { code: "SID_DEAD" } }];
  await w.advance(900_000);
  const p4 = code(session.reauth());
  await w.advance(REAUTH_WAIT_MS - 1);
  let early = "pending"; p4.then((x) => { early = x; }); await settle();
  ok(early === "pending", "no code: still waiting just before REAUTH_WAIT_MS");
  await w.advance(1);
  ok(await p4 === "AUTH_LAPSED", "no code by REAUTH_WAIT_MS: AUTH_LAPSED");
  w.blockWindows = true;
  const nOpened = w.opened.length;
  ok(await code(session.reauth()) === "AUTH_LAPSED", "a blocked window: reauth rejects at once");
  w.blockWindows = false;
  await settle();
  const p5 = code(session.reauth());
  const ccs = w.opened.slice(nOpened).map((x) => new URL(x.url).searchParams.get("cc"));
  ok(ccs.length === 2 && ccs[0] !== ccs[1], "a retry after a blocked window: a challenge of its own", ccs);
  await session.signOut(); await p5;
}

// ---- after a re-auth, the timer's renew (with no call before it) carries the re-auth's bearer (#6210)
{
  const w = world();
  const { files, session } = await w.open();
  w.answers["/api/sagebrush/renew"] = [{ status: 401, body: { code: "SID_DEAD" } }];
  await w.advance(900_000);
  const p = session.reauth();
  w.channel(`sb-cocalc:${PROJECT}`).postMessage({ kind: "reauth-code", code: "T1", project: PROJECT });
  await p;
  const reauthTok = `tok-${w.tokenN}`, lapses = []; session.on("authLapse", () => lapses.push(1));
  const n = w.requests.length;
  await w.advance(900_000 - RENEW_LEAD_MS - 1);
  ok(w.requests.length === n, "after a re-auth: no renew before the re-auth token's exp - 60 s");
  await w.advance(1);
  const rn = w.requests[n];
  ok(w.requests.length === n + 1 && rn.url.endsWith("/renew") && rn.init.headers.authorization === `Bearer ${reauthTok}`, "after a re-auth: the timer's first renew sends the re-auth's token as the bearer", rn?.init.headers);
  const r = await files.read("a").catch((x) => x);
  ok(lapses.length === 0 && !session.lapsed && r.token === `tok-${w.tokenN}` && JSON.parse(w.storage.get("sb-cocalc-session")).token === `tok-${w.tokenN}` && `tok-${w.tokenN}` !== reauthTok, "…and that renew succeeds: not lapsed, calls and storage use the token it gave", { lapses, reason: session.lapseReason, r });
}

// ---- the synchronous SHA-256 the challenge uses equals WebCrypto's
{
  let same = true;
  for (const n of [0, 1, 3, 55, 56, 63, 64, 65, 119, 120, 1000]) {
    const b = crypto.getRandomValues(new Uint8Array(n));
    const want = Buffer.from(await crypto.subtle.digest("SHA-256", b)).toString("hex");
    if (Buffer.from(sha256(b)).toString("hex") !== want) same = false;
  }
  ok(same && Buffer.from(sha256(new TextEncoder().encode("abc"))).toString("hex") === "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad", "sha256: FIPS 180-4's 'abc', and WebCrypto's digest at every padding edge");
}

// ---- late answers, deadlines and lapses (Codex round 1)
{
  // (sign-out while a renew is in flight: its late answer restores nothing)
  const w = world();
  const { files, session } = await w.open();
  let release; w.answers["/api/sagebrush/renew"] = [{ defer: new Promise((r) => { release = r; }), res: { status: 200, body: { token: "late", exp: w.now() + 900_000, host: w.host } } }];
  w.wire.read = [{ err: { code: "TOKEN_EXPIRED" } }];
  const pr = code(files.read("a"));
  await settle();
  const conns = w.hosts.length;
  await session.signOut();
  release(); await settle();
  ok(!w.storage.has("sb-cocalc-session") && w.hosts.length === conns && await pr === "AUTH_LAPSED", "a renew answering after sign-out: nothing stored, no new connection, the call refused");
}
{
  // (one deadline over the whole call: a stale placement at 25 s, then a retry that never answers)
  const w = world();
  const { files } = await w.open();
  let fire; w.wire.read = [{ err: { code: "PLACEMENT_STALE" } }, { hang: true }];
  const orig = w.connect; let first = true;
  const p = code(files.read("a"));
  await w.advance(CALL_TIMEOUT_MS - 1);
  let st = "pending"; p.then((x) => { st = x; }); await settle();
  ok(st === "pending", "a stalled retry: still pending just before 30 s");
  await w.advance(1);
  ok(st === "OFFLINE", "…and OFFLINE at 30 s from the call's start, not per attempt", st);
  // (an expired token, then a renew that never answers: OFFLINE at 30 s too)
  w.wire.read = [{ err: { code: "TOKEN_EXPIRED" } }];
  w.answers["/api/sagebrush/renew"] = ["hang"];
  let st2 = "pending"; code(files.read("a")).then((x) => { st2 = x; });
  await w.advance(CALL_TIMEOUT_MS);
  ok(st2 === "OFFLINE", "an expired token and a renew that never answers: OFFLINE at 30 s", st2);
}
{
  // (a scheduled renew with no HTTP answer at all: timed out, then the backoff)
  const w = world();
  await w.open();
  w.answers["/api/sagebrush/renew"] = ["hang", "hang"];
  await w.advance(900_000 - RENEW_LEAD_MS);
  await w.advance(CALL_TIMEOUT_MS + 1000 + CALL_TIMEOUT_MS + 5000);
  ok(w.requests.filter((r) => r.url.endsWith("/renew")).length === 3, "a renew that never answers: timed out at 30 s, retried after 1 s, then after 5 s");
}
{
  // (the kill switch pauses both renew paths)
  const w = world();
  const { files } = await w.open();
  w.answers["/api/sagebrush/renew"] = [{ status: 503, body: { code: "SAGEBRUSH_OFF" } }];
  await w.advance(900_000 - RENEW_LEAD_MS);
  const n = w.requests.length;
  w.wire.read = [{ err: { code: "TOKEN_EXPIRED" } }];
  const e = await files.read("a").catch((x) => x);
  ok(w.requests.length === n && e.code === "OFFLINE" && e.reason === "SAGEBRUSH_OFF", "the kill switch seen by the timer: a call's renew 1 ms later isn't sent", e);
  const w2 = world();
  const r2 = await w2.open();
  await w2.advance(900_000 - RENEW_LEAD_MS - 1000); // (the timer's renew is due in 1 s)
  w2.wire.read = [{ err: { code: "TOKEN_EXPIRED" } }];
  w2.answers["/api/sagebrush/renew"] = [{ status: 503, body: { code: "SAGEBRUSH_OFF" } }];
  await r2.files.read("a").catch(() => {});
  const n2 = w2.requests.length;
  await w2.advance(5 * 60_000 - 1);
  ok(w2.requests.length === n2, "the kill switch seen by a call: the timer's renew, due 1 s later, isn't sent within 5 minutes");
  await w2.advance(1);
  ok(w2.requests.length === n2 + 1, "…and is sent at 5 minutes", w2.requests.slice(-3).map((r) => r.url.split("/").pop()));
}
{
  // (a stale placement during a scheduled renew that keeps the host: a fresh connection for the retry)
  const w = world();
  const { files } = await w.open();
  let release; w.answers["/api/sagebrush/renew"] = [{ defer: new Promise((r) => { release = r; }), res: { status: 200, body: { token: "t2", exp: w.now() + 1_800_000, host: w.host } } }];
  await w.advance(900_000 - RENEW_LEAD_MS); // (the timer's renew is now in flight)
  w.wire.read = [{ err: { code: "PLACEMENT_STALE" } }];
  const conns = w.hosts.length;
  const p = files.read("a");
  await settle(); release();
  const r = await p;
  ok(w.hosts.length === conns + 1 && w.hosts.at(-2).closed && r.token === "t2", "PLACEMENT_STALE joined to the timer's renew (same host): reconnected and retried", r);
}
{
  // (two expired-token refusals: PROJECT_MOVING with retryMs, the session not lapsed)
  const w = world();
  const { files, session } = await w.open();
  w.wire.read = [{ err: { code: "TOKEN_EXPIRED" } }, { err: { code: "TOKEN_EXPIRED" } }];
  const e = await files.read("a").catch((x) => x);
  ok(e.code === "PROJECT_MOVING" && Number.isFinite(e.retryMs) && !session.lapsed, "TOKEN_EXPIRED twice: PROJECT_MOVING with retryMs, not lapsed", e);
  // (a direct refusal that needs the person: one authLapse, later calls refused locally)
  const lapses = []; session.on("authLapse", (x) => lapses.push(x));
  w.wire.read = [{ err: { code: "NOT_COLLABORATOR" } }];
  const e2 = await files.read("a").catch((x) => x);
  const n = w.hosts.at(-1); let sent = false; const was = n.read; n.read = async (...a) => { sent = true; return was(...a); };
  const e3 = await files.read("a").catch((x) => x);
  ok(e2.code === "AUTH_LAPSED" && lapses.length === 1 && lapses[0].reason === "NOT_COLLABORATOR" && session.lapsed && e3.code === "AUTH_LAPSED" && !sent, "a file call refused NOT_COLLABORATOR: one authLapse with the reason; the next call refused without being sent");
}
{
  // (a renew begun before a re-auth, answering after it, doesn't overwrite the re-auth's session)
  const w = world();
  const { files, session } = await w.open();
  w.answers["/api/sagebrush/renew"] = [{ status: 401, body: { code: "SID_DEAD" } }];
  await w.advance(900_000);
  // (a call's renew in flight while the person re-authenticates onto host-b)
  session.reauth();
  const oldHost = { ...w.host };
  w.host = { id: "host-b", connect_url: "https://host-b.cocalc.test" };
  w.channel(`sb-cocalc:${PROJECT}`).postMessage({ kind: "reauth-code", code: "RA", project: PROJECT });
  await settle();
  ok(session.placementRevision() === "host-b", "re-auth onto host-b");
  // (now a stale renew from before lands: simulate by a deferred renew begun before the re-auth in a fresh world)
  const w2 = world();
  const r2 = await w2.open();
  let release; w2.answers["/api/sagebrush/renew"] = [{ defer: new Promise((r) => { release = r; }), res: { status: 200, body: { token: "old", exp: w2.now() + 900_000, host: { id: "host-a", connect_url: "https://host-a.cocalc.test" } } } }];
  w2.wire.read = [{ err: { code: "TOKEN_EXPIRED" } }];
  const pr = r2.files.read("a").catch((x) => x);
  await settle();
  // (meanwhile the session lapses and re-authenticates onto host-b)
  r2.session.reauth().catch(() => {});
  w2.host = { id: "host-b", connect_url: "https://host-b.cocalc.test" };
  w2.channel(`sb-cocalc:${PROJECT}`).postMessage({ kind: "reauth-code", code: "RB", project: PROJECT });
  await settle();
  const seen = []; r2.session.on("placementChanged", (h) => seen.push(h));
  release(); await settle(); await pr;
  ok(r2.session.placementRevision() === "host-b" && JSON.parse(w2.storage.get("sb-cocalc-session")).host.id === "host-b" && seen.length === 0, "a renew from before the re-auth, answering after it: dropped; host-b stays");
}
{
  // (#6134 review: the second renew is not sent for a session signed out in another tab, lapsed, or past the deadline,
  //  and the timer's renew, joined to an old one, keeps the schedule going)
  // (a call begun before the re-auth holds an old renew; `exp`: the re-auth's token's lifetime)
  const stale = async ({ renew, wire = [], exp } = {}) => {
    const w = world();
    const s = await w.open();
    let release; w.answers["/api/sagebrush/renew"] = [renew === "hang" ? "hang" : { defer: new Promise((r) => { release = r; }), res: renew }];
    w.wire.read = [{ err: { code: "PLACEMENT_STALE" } }, { err: { code: "PLACEMENT_STALE" } }, ...wire];
    s.files.read("a").catch(() => {});
    await settle();
    if (exp) w.answers["/api/sagebrush/exchange"] = [{ status: 200, body: { token: "ra", exp: w.now() + exp, project: { id: PROJECT, title: "Lab" }, account: { account_id: ACCOUNT }, host: w.host } }];
    const ra = s.session.reauth();
    w.channel(`sb-cocalc:${PROJECT}`).postMessage({ kind: "reauth-code", code: "RC", project: PROJECT });
    await ra;
    return { w, ...s, release: (...a) => release(...a), renews: () => w.requests.filter((r) => r.url.endsWith("/renew")) };
  };
  const tokenRes = (w, host = w.host) => ({ status: 200, body: { token: "old", exp: w.now() + 900_000, host } });
  {
    // (signed out in another tab, its broadcast missed: AUTH_LAPSED, the session cleared, no renew sent)
    const T = await stale({ renew: { status: 200, body: { token: "old", exp: 9e15 } } });
    const after = code(T.files.read("b")); await settle();
    const n = T.renews().length;
    T.w.shared.set(`sb-cocalc-signed-out:${PROJECT}`, String(T.w.now()));
    T.release(); await settle();
    ok(await after === "AUTH_LAPSED" && T.renews().length === n && !T.w.storage.has("sb-cocalc-session") && T.session.lapsed, "an old renew superseded after a sign-out recorded by another tab: AUTH_LAPSED, the session cleared, no second renew", { n, now: T.renews().length });
  }
  {
    // (the old renew times out at the call's own deadline, its timer first: OFFLINE, no second renew)
    const T = await stale({ renew: "hang" });
    let st = "pending"; code(T.files.read("b")).then((x) => { st = x; }); await settle();
    const n = T.renews().length;
    await T.w.advance(CALL_TIMEOUT_MS + 5000);
    ok(st === "OFFLINE" && T.renews().length === n, "an old renew timing out at the call's deadline: OFFLINE, no renew sent past it", { st, n, now: T.renews().length });
  }
  {
    // (the session lapsed meanwhile by another call: AUTH_LAPSED, no second renew, no new connection)
    const w0 = world(); // (only for the clock in the answer below; the stale world's clock starts at the same time)
    const T = await stale({ renew: tokenRes(w0, { id: "host-c", connect_url: "https://host-c.cocalc.test" }), wire: [{ err: { code: "NOT_COLLABORATOR" } }] });
    const after = code(T.files.read("b")); await settle();
    ok(await code(T.files.read("c")) === "AUTH_LAPSED" && T.session.lapsed, "a call lapses the re-authenticated session (NOT_COLLABORATOR)");
    const n = T.renews().length, conns = T.w.hosts.length;
    T.release(); await settle();
    ok(await after === "AUTH_LAPSED" && T.renews().length === n && T.w.hosts.length === conns && T.session.placementRevision() !== "host-c", "…then the old renew, superseded, answers a move: no second renew, no new connection while lapsed", { n, now: T.renews().length, conns, hosts: T.w.hosts.length });
  }
  for (const [old, res, wait] of [["a token", null, 0], ["no answer it knows", { status: 500, body: {} }, 0], ["SAGEBRUSH_OFF", { status: 503, body: { code: "SAGEBRUSH_OFF" } }, 5 * 60_000]]) {
    // (the re-auth's token is renewed 100 ms after it, while the old renew is still pending: the timer joins it)
    const w0 = world();
    const T = await stale({ renew: res ?? tokenRes(w0), exp: RENEW_LEAD_MS + 100 });
    await T.w.advance(100);
    const n = T.renews().length;
    T.release(); await settle();
    await T.w.advance(wait);
    const after = T.renews();
    ok(after.length === n + 1 && after.at(-1).init.headers.authorization === "Bearer ra" && !T.session.lapsed, `the timer's renew joined to an old one answering ${old}: renewed again for the current session${wait ? " after the kill switch's pause" : ""}`, after.map((r) => r.init.headers.authorization));
  }
  {
    // (round 2: the deadline is kept by the monotonic clock; a wall clock stepped back doesn't let a renew out past it)
    const T = await stale({ renew: "hang" });
    let st = "pending"; code(T.files.read("b")).then((x) => { st = x; }); await settle();
    const n = T.renews().length;
    T.w.skew = -60_000;
    await T.w.advance(CALL_TIMEOUT_MS + 5000);
    ok(st === "OFFLINE" && T.renews().length === n, "the wall clock stepped back 60 s: the old renew timing out at the deadline still sends no renew past it", { st, n, now: T.renews().length });
  }
  {
    // (…and one stepped forward doesn't end a call early: the renew answers 100 ms later and the call retries)
    const w = world();
    const { files } = await w.open();
    let release; w.answers["/api/sagebrush/renew"] = [{ defer: new Promise((r) => { release = r; }), res: { status: 200, body: { token: "t2", exp: w.now() + 900_000, host: w.host } } }];
    w.wire.unlink = [{ err: { code: "PLACEMENT_STALE" } }];
    const p = code(files.unlink("x"));
    await settle();
    w.skew = 60_000; await w.advance(100); release();
    ok(await p === "no error", "the wall clock stepped forward 60 s during a call's renew: the call still retries within its deadline");
    const T = await stale({ renew: tokenRes(w) });
    const after = T.files.read("b").catch((x) => x); await settle();
    T.w.skew = 60_000; await T.w.advance(100); T.release(); await settle();
    ok((await after)?.args?.[0] === "b", "…and a call after a re-auth whose old renew is superseded renews again and succeeds", await after);
  }
  {
    // (round 2: an old renew refused 429 with retry_after_ms: the timer waits that long; a call gets RATE_LIMITED)
    const T = await stale({ renew: { status: 429, body: { retry_after_ms: 12_000 } }, exp: RENEW_LEAD_MS + 100 });
    await T.w.advance(100);
    const after = T.files.read("b").catch((x) => x); await settle();
    const n = T.renews().length;
    T.release(); await settle();
    const e = await after;
    ok(e.code === "RATE_LIMITED" && e.retryMs === 12_000 && T.renews().length === n, "a call joined to an old renew refused 429: RATE_LIMITED with its retryMs, no renew at once", { e, n, now: T.renews().length });
    await T.w.advance(12_000 - 1);
    ok(T.renews().length === n && !T.session.lapsed, "…the timer joined to it sends no renew before retry_after_ms", T.renews().length - n);
    await T.w.advance(1);
    ok(T.renews().length === n + 1 && T.renews().at(-1).init.headers.authorization === "Bearer ra", "…and renews for the current session at 12 s", T.renews().map((r) => r.init.headers.authorization));
  }
}
{
  // (a re-auth that lands after a call's renew is queued but before that renew sends: the old renew sends nothing (not
  //  even with the re-auth's token, as a duplicate of the fresh call's own renew); swept over the window's microtasks)
  const bad = [];
  for (let hops = 0; hops < 24; hops++) {
    const w = world();
    const { files, session } = await w.open();
    let release; const D = new Promise((r) => { release = r; });
    let after = D; for (let i = 0; i < hops; i++) after = after.then((x) => x);
    w.answers["/api/sagebrush/exchange"] = [{ defer: D, res: { status: 200, body: { token: "fresh", exp: w.now() + 900_000, sid: "sid-2",
      project: { id: PROJECT, title: "Lab" }, account: { account_id: ACCOUNT, name: "Student" }, host: w.host, path: "hw/lab1.ipynb" } } }];
    w.wire.read = [{ after, err: { code: "TOKEN_EXPIRED" } }, { err: { code: "PLACEMENT_STALE" } }];
    const pa = files.read("a").catch((x) => x);
    session.reauth().catch(() => {});
    w.channel(`sb-cocalc:${PROJECT}`).postMessage({ kind: "reauth-code", code: "RA", project: PROJECT });
    await settle(); release(); await settle(); await pa;
    const rb = await files.read("b").catch((x) => x);
    const fresh = w.requests.filter((r) => r.url.endsWith("/renew") && r.init.headers.authorization === "Bearer fresh").length;
    if (fresh !== 1 || rb?.name !== "read" || session.lapsed) bad.push({ hops, fresh, rb });
  }
  ok(bad.length === 0, "a re-auth landing between a renew's queueing and its request: the old renew sends nothing; one renew with the fresh token, the fresh read succeeds", bad);
}
{
  // (a sign-out between a call's renew being queued and its request: no renew sent after it (it would go without a
  //  bearer); swept over the window's microtasks, a sign-out after the request sent is fine)
  const bad = [];
  for (let hops = 0; hops < 24; hops++) {
    const w = world();
    const { files, session } = await w.open();
    let release; const D = new Promise((r) => { release = r; });
    let out = D; for (let i = 0; i < hops; i++) out = out.then((x) => x);
    let at = -1; out.then(() => { at = w.requests.length; session.signOut(); });
    w.wire.read = [{ after: D, err: { code: "TOKEN_EXPIRED" } }];
    const pa = files.read("a").catch((x) => x);
    await settle(); release(); await settle();
    const e = await pa;
    const late = w.requests.slice(at).filter((r) => r.url.endsWith("/renew")).length;
    if (at < 0 || late !== 0) bad.push({ hops, at, late, e });
  }
  ok(bad.length === 0, "a sign-out between a renew's queueing and its request: no renew sent after it (it would go without a bearer)", bad);
}
{
  // (re-auth that moves the session: connected to the new host before placementChanged is heard)
  const w = world();
  const { files, session } = await w.open();
  w.answers["/api/sagebrush/renew"] = [{ status: 401, body: { code: "SID_DEAD" } }];
  await w.advance(900_000);
  let readHost = null;
  session.on("placementChanged", () => { files.read("a").then((r) => { readHost = r.host; }); });
  const p = session.reauth();
  w.host = { id: "host-c", connect_url: "https://host-c.cocalc.test" };
  w.channel(`sb-cocalc:${PROJECT}`).postMessage({ kind: "reauth-code", code: "RC", project: PROJECT });
  await p; await settle();
  ok(readHost === "host-c", "a read from a placementChanged listener after re-auth goes to the new host", readHost);
}
{
  // (two tabs re-authenticating at once: each finishes with its own code)
  const w = world();
  const A = await w.open();
  const wB = world(); wB.chans = w.chans; wB.channel = w.channel;
  const B = await wB.open();
  for (const x of [w, wB]) x.answers["/api/sagebrush/renew"] = [{ status: 401, body: { code: "SID_DEAD" } }];
  await w.advance(900_000); await wB.advance(900_000);
  const pa = A.session.reauth(), pb = B.session.reauth();
  const ccA = new URL(w.opened.at(-1).url).searchParams.get("cc"), ccB = new URL(wB.opened.at(-1).url).searchParams.get("cc");
  // (the hub: a code redeems only with its own verifier; a wrong verifier is CODE_INVALID and doesn't consume it)
  const codes = { CA: ccA, CB: ccB };
  for (const x of [w, wB]) {
    const base = x.fetch;
    x.fetch = async (url, init) => {
      const b = JSON.parse(init.body);
      if (url.endsWith("/exchange") && b.verifier && codes[b.code] && (await sha(b.verifier)) !== codes[b.code]) {
        x.requests.push({ url, init, body: b });
        return { ok: false, status: 401, json: async () => ({ code: "CODE_INVALID" }) };
      }
      return base(url, init);
    };
  }
  const ch = w.channel(`sb-cocalc:${PROJECT}`);
  ch.postMessage({ kind: "reauth-code", code: "CA", project: PROJECT });
  ch.postMessage({ kind: "reauth-code", code: "CB", project: PROJECT });
  const [ra, rb] = [await code(pa), await code(pb)];
  const invalid = [...w.requests, ...wB.requests].filter((r) => r.url.endsWith("/exchange") && r.body.verifier).length;
  ok(ra === "no error" && rb === "no error" && !A.session.lapsed && !B.session.lapsed && invalid >= 3, "two tabs: each completes with its own code; the other's fails its verifier and the tab keeps waiting", [ra, rb, invalid]);
}
{
  // (rename and trash pass ifVersion to the wire)
  const w = world();
  const { files } = await w.open();
  let seen = null; const c = w.hosts.at(-1); const was = c.rename;
  c.rename = async (...a) => { seen = a; return { ok: true }; };
  await files.rename("a", "b", { ifVersion: "1:2:3" });
  let seenT = null; c.trash = async (...a) => { seenT = a; return { ok: true, trashed_as: "t" }; };
  await files.trash("a", { ifVersion: "4:5:6" });
  ok(seen?.[2]?.ifVersion === "1:2:3" && seenT?.[1]?.ifVersion === "4:5:6", "rename and trash: ifVersion reaches the wire");
}

// ---- a flood of codes: at most REAUTH_QUEUE_MAX wait in one attempt
{
  const w = world();
  const { session } = await w.open();
  w.answers["/api/sagebrush/renew"] = [{ status: 401, body: { code: "SID_DEAD" } }];
  await w.advance(900_000);
  let release; const gate = new Promise((r) => { release = r; });
  w.answers["/api/sagebrush/exchange"] = [{ defer: gate, res: { status: 401, body: { code: "CODE_INVALID" } } }, ...Array(40).fill({ status: 401, body: { code: "CODE_INVALID" } })];
  const p = code(session.reauth());
  const ch = w.channel(`sb-cocalc:${PROJECT}`);
  for (let i = 0; i < 30; i++) ch.postMessage({ kind: "reauth-code", code: `F${i}`, project: PROJECT });
  await settle(); release(); await settle();
  const tried = w.requests.filter((r) => r.url.endsWith("/exchange") && r.body.verifier).length;
  ok(tried === 1 + REAUTH_QUEUE_MAX, "30 codes while one is being exchanged: that one plus REAUTH_QUEUE_MAX tried, the rest dropped", tried);
  await session.signOut(); await p;
}

// ---- Codex final round: nothing sent past a call's deadline; a stalled body times out; the re-auth limit holds
{
  // (unlink: PLACEMENT_STALE at 25 s, the renew answers at 35 s: OFFLINE at 30 s and no second unlink)
  const w = world();
  const { files } = await w.open();
  let stale; const staleAt = new Promise((r) => { stale = r; });
  let renewGo; w.answers["/api/sagebrush/renew"] = [{ defer: new Promise((r) => { renewGo = r; }), res: { status: 200, body: { token: "t2", exp: w.now() + 1_800_000, host: w.host } } }];
  w.wire.unlink = [{ after: staleAt, err: { code: "PLACEMENT_STALE" } }];
  let sent = 0; const c0 = w.hosts.at(-1); const was = c0.unlink; c0.unlink = (...a) => { sent++; return was(...a); };
  const orig = w.connect; w.connect = (o) => { const c = orig(o); const u = c.unlink; c.unlink = (...a) => { sent++; return u(...a); }; return c; };
  let st = "pending"; code(files.unlink(".local/share/sagebrush/trash/x")).then((x) => { st = x; });
  await w.advance(25_000); stale(); await settle();
  await w.advance(5000);
  ok(st === "OFFLINE", "unlink: OFFLINE at 30 s", st);
  await w.advance(5000); renewGo(); await settle();
  ok(sent === 1, "…and no second unlink when the renew answers at 35 s", sent);
}
for (const reason of ["PLACEMENT_STALE", "TOKEN_EXPIRED"]) {
  // (a read refused at 35 s, after the caller saw OFFLINE at 30 s: no renew, no second read, #6209)
  const w = world();
  const { files } = await w.open();
  let refuse; const refusedAt = new Promise((r) => { refuse = r; });
  w.wire.read = [{ after: refusedAt, err: { code: reason } }];
  let st = "pending"; code(files.read("a.txt")).then((x) => { st = x; });
  const renews = () => w.requests.filter((r) => r.url.endsWith("/renew")).length;
  const hosts = w.hosts.length;
  await w.advance(CALL_TIMEOUT_MS); await settle();
  ok(st === "OFFLINE" && renews() === 0, `read: OFFLINE at 30 s, no renew yet (${reason})`, { st, renews: renews() });
  await w.advance(5000); refuse(); await settle();
  ok(renews() === 0 && w.hosts.length === hosts, `…and ${reason} landing at 35 s sends no renew and opens no connection`, { renews: renews(), hosts: w.hosts.length - hosts });
}
for (const reason of ["PLACEMENT_STALE", "TOKEN_EXPIRED"]) {
  // (the same with the timeout's callback still pending when the refusal lands at 35 s, as a late native timer
  //  leaves it: OFFLINE, no renew, one unlink, #6209)
  const w = world();
  const { files } = await w.open();
  let refuse; const refusedAt = new Promise((r) => { refuse = r; });
  w.wire.unlink = [{ after: refusedAt, err: { code: reason } }, { ret: {} }];
  let st = "pending"; code(files.unlink("x")).then((x) => { st = x; });
  const renews = () => w.requests.filter((r) => r.url.endsWith("/renew")).length;
  await settle(); w.jump(35_000); refuse(); await settle();
  ok(st === "OFFLINE" && renews() === 0 && w.wire.unlink.length === 1, `unlink: ${reason} at 35 s with the timeout not yet run: OFFLINE, no renew, one unlink`, { st, renews: renews(), left: w.wire.unlink.length });
  await w.advance(0);
}
{
  // (a renew begun at 25 s answering at 35 s, the timeout's callback still pending: OFFLINE and no second unlink)
  const w = world();
  const { files } = await w.open();
  let stale; const staleAt = new Promise((r) => { stale = r; });
  let renewGo; w.answers["/api/sagebrush/renew"] = [{ defer: new Promise((r) => { renewGo = r; }), res: { status: 200, body: { token: "t2", exp: w.now() + 1_800_000, host: w.host } } }];
  w.wire.unlink = [{ after: staleAt, err: { code: "PLACEMENT_STALE" } }, { ret: {} }];
  let st = "pending"; code(files.unlink("x")).then((x) => { st = x; });
  await w.advance(25_000); stale(); await settle();
  ok(w.requests.filter((r) => r.url.endsWith("/renew")).length === 1, "unlink: PLACEMENT_STALE at 25 s renews");
  w.jump(10_000); renewGo(); await settle();
  ok(st === "OFFLINE" && w.wire.unlink.length === 1, "…and the renew answering at 35 s, the timeout not yet run: OFFLINE, no second unlink", { st, left: w.wire.unlink.length });
  await w.advance(0);
}
for (const reason of ["PLACEMENT_STALE", "TOKEN_EXPIRED"]) for (const during of [false, true]) {
  // (the wall clock stepping 60 s forward at 1 s, before the refusal or while its renew is out, doesn't end the call:
  //  its deadline is on the monotonic clock, so it renews and reads again)
  const w = world();
  const { files } = await w.open();
  let refuse; const refusedAt = new Promise((r) => { refuse = r; });
  let renewGo; w.answers["/api/sagebrush/renew"] = [{ defer: new Promise((r) => { renewGo = r; }), res: { status: 200, body: { token: "t2", exp: w.now() + 1_800_000, host: w.host } } }];
  w.wire.read = [{ after: refusedAt, err: { code: reason } }, { ret: "the contents" }];
  let st = "pending"; files.read("sample.txt").then((x) => { st = x; }, (e) => { st = e.code; });
  await w.advance(1000);
  if (!during) w.skew = 60_000;
  refuse(); await settle();
  if (during) w.skew = 60_000;
  await w.advance(1000); renewGo(); await settle();
  const renews = w.requests.filter((r) => r.url.endsWith("/renew")).length;
  ok(st === "the contents" && renews === 1 && w.wire.read.length === 0, `read: ${reason} with the wall clock 60 s ahead ${during ? "during the renew" : "before the refusal"}: renewed once and read again`, { st, renews, left: w.wire.read.length });
}
{
  // (a renew whose body stalls after the headers: timed out at 30 s, retried 1 s later)
  const w = world();
  await w.open();
  w.answers["/api/sagebrush/renew"] = [{ stallBody: true }];
  await w.advance(900_000 - RENEW_LEAD_MS);
  await w.advance(CALL_TIMEOUT_MS + 1000);
  ok(w.requests.filter((r) => r.url.endsWith("/renew")).length === 2, "a renew body that stalls: timed out, then retried after 1 s");
}
{
  // (another tab's code at 9:59, CODE_INVALID at 10:01, none of its own: the attempt ends then)
  const w = world();
  const { session } = await w.open();
  w.answers["/api/sagebrush/renew"] = [{ status: 401, body: { code: "SID_DEAD" } }];
  await w.advance(900_000);
  let st = "pending"; code(session.reauth()).then((x) => { st = x; });
  await w.advance(REAUTH_WAIT_MS - 1000);
  let go; w.answers["/api/sagebrush/exchange"] = [{ defer: new Promise((r) => { go = r; }), res: { status: 401, body: { code: "CODE_INVALID" } } }];
  w.channel(`sb-cocalc:${PROJECT}`).postMessage({ kind: "reauth-code", code: "OTHER", project: PROJECT });
  await settle();
  await w.advance(2000); go(); await settle();
  ok(st === "AUTH_LAPSED", "a foreign code across the 10-minute limit: the attempt ends AUTH_LAPSED when its exchange fails", st);
}
{
  // (a read refused TOKEN_EXPIRED after sign-out: no renew is sent)
  const w = world();
  const { files, session } = await w.open();
  let go; w.wire.read = [{ after: new Promise((r) => { go = r; }), err: { code: "TOKEN_EXPIRED" } }];
  const p = code(files.read("a"));
  await settle();
  await session.signOut();
  const n = w.requests.length;
  go(); await settle();
  ok(await p === "AUTH_LAPSED" && w.requests.length === n, "TOKEN_EXPIRED arriving after sign-out: AUTH_LAPSED, no renew sent");
}

// ---- a renew begun before a re-auth, joined by a read after it: renewed again for the fresh session, never a lapse
for (const [what, old] of [["SID_DEAD", { status: 401, body: { code: "SID_DEAD" } }], ["a success", { status: 200, body: { token: "old-tok", exp: 9e12, host: { id: "host-a", connect_url: "https://host-a.cocalc.test" } } }]]) {
  const w = world();
  const { files, session } = await w.open();
  let release; w.answers["/api/sagebrush/renew"] = [{ defer: new Promise((r) => { release = r; }), res: old }];
  await w.advance(900_000 - RENEW_LEAD_MS); // (the timer's renew, for the first session, is now in flight)
  const p = session.reauth();
  w.channel(`sb-cocalc:${PROJECT}`).postMessage({ kind: "reauth-code", code: "FRESH", project: PROJECT });
  await p;
  const lapses = []; session.on("authLapse", (x) => lapses.push(x));
  w.wire.read = [{ err: { code: "PLACEMENT_STALE" } }];
  const before = w.requests.filter((r) => r.url.endsWith("/renew")).length;
  const pr = files.read("a").then((r) => r, (e) => e);
  await settle(); release(); await settle();
  const r = await pr;
  const renews = w.requests.filter((x) => x.url.endsWith("/renew")).length - before;
  ok(r?.name === "read" && !session.lapsed && lapses.length === 0 && renews === 1, `the old renew answering ${what} after a re-auth: the read renews for the fresh session and succeeds, not lapsed`, { r: r?.code ?? r?.name, lapsed: session.lapsed, renews });
}

// ---- Codex round 1 on #6204: the kill switch, a lapsed session, the fresh session's timer, the bearer used
const freshExchange = (w, exp) => ({ status: 200, body: { token: "fresh-tok", exp, sid: "sid-2", project: { id: PROJECT, title: "Lab" }, account: { account_id: ACCOUNT, name: "Student" }, host: w.host } });
const reauthWhileRenewPending = async (w, session, oldAnswer, exp) => {
  let release; w.answers["/api/sagebrush/renew"] = [{ defer: new Promise((r) => { release = r; }), res: oldAnswer }];
  await w.advance(900_000 - RENEW_LEAD_MS); // (the first session's timer renew is in flight)
  w.answers["/api/sagebrush/exchange"] = [freshExchange(w, exp ?? w.now() + 900_000)];
  const p = session.reauth();
  w.channel(`sb-cocalc:${PROJECT}`).postMessage({ kind: "reauth-code", code: "FRESH", project: PROJECT });
  await p;
  return release;
};
{
  // (1: the old renew answers SAGEBRUSH_OFF: the reads get OFFLINE for 5 minutes and no fresh renew is sent)
  const w = world();
  const { files, session } = await w.open();
  const release = await reauthWhileRenewPending(w, session, { status: 503, body: { code: "SAGEBRUSH_OFF" } });
  w.wire.read = [{ err: { code: "PLACEMENT_STALE" } }, { err: { code: "TOKEN_EXPIRED" } }];
  const n = w.requests.filter((r) => r.url.endsWith("/renew")).length;
  const ps = [files.read("a").catch((e) => e), files.read("b").catch((e) => e)];
  await settle(); release(); const [e1, e2] = await Promise.all(ps);
  const sent = w.requests.filter((r) => r.url.endsWith("/renew")).length - n;
  ok(e1.code === "OFFLINE" && e1.retryMs > 290_000 && e2.code === "OFFLINE" && sent === 0, "the old renew answering SAGEBRUSH_OFF: both reads OFFLINE for ~5 min, no fresh renew sent", { e1: e1.code, r1: e1.retryMs, sent });
}
{
  // (2: the session lapses meanwhile (another read refused NOT_COLLABORATOR): no recovery renew, nothing stored)
  const w = world();
  const { files, session } = await w.open();
  const release = await reauthWhileRenewPending(w, session, { status: 200, body: { token: "old-success", exp: 9e12, host: w.host } });
  w.wire.read = [{ err: { code: "PLACEMENT_STALE" } }, { err: { code: "NOT_COLLABORATOR" } }];
  const n = w.requests.filter((r) => r.url.endsWith("/renew")).length;
  const p1 = files.read("a").catch((e) => e);
  await settle();
  const e2 = await files.read("b").catch((e) => e);
  const stored = w.storage.get("sb-cocalc-session");
  release(); const e1 = await p1;
  const sent = w.requests.filter((r) => r.url.endsWith("/renew")).length - n;
  ok(e2.reason === "NOT_COLLABORATOR" && e1.code === "AUTH_LAPSED" && sent === 0 && w.storage.get("sb-cocalc-session") === stored && session.lapsed, "the session lapsing while a read waits on the old renew: no recovery renew, nothing stored, the read AUTH_LAPSED", { e1: e1.code, sent });
}
{
  // (3: the fresh session's timer fires while the old renew is pending and joins it; the old one fails: the fresh
  //  session renews at once, with its own token)
  const w = world();
  const { session } = await w.open();
  const release = await reauthWhileRenewPending(w, session, { status: 409, body: { code: "PLACEMENT_STALE" } }, w.now() + 900_000 - RENEW_LEAD_MS + 60_010 - (900_000 - RENEW_LEAD_MS));
  const n = w.requests.filter((r) => r.url.endsWith("/renew")).length;
  await w.advance(10); // (the fresh timer fires, joining the old renew)
  release(); await settle(); await w.advance(0);
  const after = w.requests.filter((r) => r.url.endsWith("/renew")).slice(n);
  ok(after.length === 1 && after[0].init.headers.authorization === "Bearer fresh-tok" && !session.lapsed, "the fresh session's timer joined to a failing old renew: it renews again at once, with the fresh token", after.map((r) => r.init.headers.authorization));
}
{
  // (backlog: a post-re-auth recovery renew carries the fresh token, never the superseded one)
  const w = world();
  const { files, session } = await w.open();
  const release = await reauthWhileRenewPending(w, session, { status: 401, body: { code: "SID_DEAD" } });
  w.wire.read = [{ err: { code: "PLACEMENT_STALE" } }];
  const n = w.requests.filter((r) => r.url.endsWith("/renew")).length;
  const p = files.read("a"); await settle(); release(); await p;
  const after = w.requests.filter((r) => r.url.endsWith("/renew")).slice(n);
  ok(after.length === 1 && after[0].init.headers.authorization === "Bearer fresh-tok", "the recovery renew after a re-auth uses the fresh token", after.map((r) => r.init.headers.authorization));
}
{
  // (backlog: a read whose PLACEMENT_STALE arrives after its deadline sends no renew)
  const w = world();
  const { files } = await w.open();
  let go; w.wire.read = [{ after: new Promise((r) => { go = r; }), err: { code: "PLACEMENT_STALE" } }];
  let st = "pending"; code(files.read("a")).then((x) => { st = x; });
  await w.advance(CALL_TIMEOUT_MS);
  const n = w.requests.length;
  go(); await settle();
  ok(st === "OFFLINE" && w.requests.length === n, "PLACEMENT_STALE arriving after the call's deadline: no renew sent", { st, sent: w.requests.length - n });
}

// ---- Codex final round on #6204: a rate limit's delay, and the kill switch, hold across a re-auth on the timer path
for (const [what, old, wait] of [["a 429 with retry_after_ms 8000", { status: 429, body: { code: 429, retry_after_ms: 8000 } }, 8000],
  ["a plain 503", { status: 503, body: {} }, null]]) {
  const w = world();
  const { session } = await w.open();
  const release = await reauthWhileRenewPending(w, session, old, w.now() + 60_010);
  const n = w.requests.filter((r) => r.url.endsWith("/renew")).length;
  await w.advance(10); // (the fresh timer fires, joining the old renew)
  release(); await settle(); await w.advance(0);
  const sentAtOnce = w.requests.filter((r) => r.url.endsWith("/renew")).length - n;
  const delay = wait ?? 1000; // (no retry_after_ms: the contract's default retryMs)
  await w.advance(delay - 1);
  const early = w.requests.filter((r) => r.url.endsWith("/renew")).length - n;
  await w.advance(1);
  const after = w.requests.filter((r) => r.url.endsWith("/renew")).slice(n);
  ok(sentAtOnce === 0 && early === 0 && after.length === 1 && after[0].init.headers.authorization === "Bearer fresh-tok", `the old renew answering ${what} after a re-auth: no renew at once, one at the retry delay, with the fresh token`, { sentAtOnce, early, after: after.length });
}
{
  // (backlog: the kill switch from an old renew pauses a read's renew 1 ms later, after a re-auth)
  const w = world();
  const { files, session } = await w.open();
  const release = await reauthWhileRenewPending(w, session, { status: 503, body: { code: "SAGEBRUSH_OFF" } });
  release(); await settle();
  await w.advance(1);
  const n = w.requests.filter((r) => r.url.endsWith("/renew")).length;
  w.wire.read = [{ err: { code: "TOKEN_EXPIRED" } }];
  const e = await files.read("a").catch((x) => x);
  ok(e.code === "OFFLINE" && e.reason === "SAGEBRUSH_OFF" && e.retryMs >= 299_000 && w.requests.filter((r) => r.url.endsWith("/renew")).length === n, "the kill switch heard by an old renew pauses a fresh read's renew 1 ms later, after a re-auth", { code: e.code, retryMs: e.retryMs });
}

// ---- the TESTS lane's four recommended checks (#5926)
{
  // (backoff grows 1 s, 5 s, 15 s, then 60 s, and resets after a success)
  const w = world();
  await w.open();
  const renews = () => w.requests.filter((r) => r.url.endsWith("/renew")).length;
  w.answers["/api/sagebrush/renew"] = ["offline", "offline", "offline", "offline", "offline"];
  await w.advance(900_000 - RENEW_LEAD_MS);
  const at = [];
  for (const gap of [1000, 5000, 15_000, 60_000, 60_000]) { const n = renews(); await w.advance(gap - 1); const early = renews() === n; await w.advance(1); at.push(early && renews() === n + 1); }
  ok(at.every(Boolean), "renew backoff grows: 1 s, 5 s, 15 s, 60 s, 60 s, none sent early", at);
  // (the next renew succeeds: the following failure starts again at 1 s)
  await w.advance(900_000 - RENEW_LEAD_MS);
  w.answers["/api/sagebrush/renew"] = ["offline"];
  await w.advance(900_000 - RENEW_LEAD_MS);
  const n = renews(); await w.advance(999); const still = renews() === n; await w.advance(1);
  ok(still && renews() === n + 1, "after a success, the next failure backs off from 1 s again");
}
{
  // (a reload whose renew answers PROJECT_ARCHIVED: the session opens lapsed, with that reason)
  const saved = JSON.stringify({ token: "old", exp_ms: 1, sid: "sid-1", project: { id: PROJECT, title: "Lab" }, account: { account_id: ACCOUNT, name: "Student" }, host: { id: "host-a", connect_url: "https://host-a.cocalc.test" }, path: "x.ipynb" });
  const w = world({ hash: "", saved });
  w.answers["/api/sagebrush/renew"] = [{ status: 409, body: { code: "PROJECT_ARCHIVED" } }];
  const { files, session } = await w.open();
  ok(session.lapsed && session.lapseReason === "PROJECT_ARCHIVED" && await code(files.read("a")) === "AUTH_LAPSED", "reload into an archived project: opens lapsed, reason PROJECT_ARCHIVED, calls refused");
}
{
  // (a second reauth() while the first attempt's exchange is in flight: the same promise, no second window)
  const w = world();
  const { session } = await w.open();
  w.answers["/api/sagebrush/renew"] = [{ status: 401, body: { code: "SID_DEAD" } }];
  await w.advance(900_000);
  let go; w.answers["/api/sagebrush/exchange"] = [{ defer: new Promise((r) => { go = r; }), res: { status: 200, body: { token: "t-n", exp: 9e12, project: { id: PROJECT }, account: { account_id: ACCOUNT }, host: w.host } } }];
  const p1 = session.reauth();
  const windows = w.opened.length;
  w.channel(`sb-cocalc:${PROJECT}`).postMessage({ kind: "reauth-code", code: "IN", project: PROJECT });
  await settle();
  const p2 = session.reauth();
  ok(p2 === p1 && w.opened.length === windows, "reauth() during an in-flight exchange: the same promise, no new window");
  go(); await p1;
  ok(!session.lapsed, "…and it resolves when that exchange answers");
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

// (a Codex review: on a shared browser, one account's sign-out never ends another account's session of the project,
//  by the broadcast or by the record; the same account's other tabs still go, and an earlier version's message (no
//  account named) or project-wide record still signs every tab out)
{
  const OTHER = "33333333-3333-4333-8333-333333333333";
  const a = world(), b = world({ hash: `#code=C2&project=${PROJECT}&path=hw%2Flab1.ipynb`, account: OTHER });
  b.chans = a.chans; b.channel = a.channel; b.shared = a.shared;
  const A = await a.open(), B = await b.open();
  const events = [];
  B.session.on("signedOut", (e) => events.push(e));
  await A.session.signOut(); await settle();
  const code = await B.files.read("hw/lab1.ipynb").then(() => "read", (e) => e.code);
  ok(A.session.lapsed && !B.session.lapsed && events.length === 0 && code === "read" && b.storage.has("sb-cocalc-session"), "account A signs out: account B's tab of the project stays signed in and reads the file");
  await b.advance(1_000_000);
  ok(!B.session.lapsed && (await B.files.read("hw/lab1.ipynb").then(() => "read", (e) => e.code)) === "read", "…and A's record doesn't end B's session at its renewals either");
  // (B's tab reloaded after A's sign-out: its saved session isn't refused by A's record)
  const r = world({ hash: "", saved: b.storage.get("sb-cocalc-session"), account: OTHER }); r.shared = a.shared;
  const R = await r.open().then((x) => x, (e) => e);
  ok(!(R instanceof Error) && !R.session.lapsed, "…and B's tab reloaded after it opens as before");
  // (an earlier version's message, no account named: every tab goes)
  a.channel(`sb-cocalc:${PROJECT}`).postMessage({ kind: "signed-out", project: PROJECT }); await settle();
  ok(B.session.lapsed && events.length === 1, "a \"signed-out\" message naming no account (an earlier version's): B's tab signed out too");
}
{
  // (an earlier version's project-wide record: a session that began before it is signed out, whatever its account)
  const OTHER = "44444444-4444-4444-8444-444444444444";
  const b = world({ account: OTHER });
  const B = await b.open();
  b.shared.set(`sb-cocalc-signed-out:${PROJECT}`, String(b.now() + 1));
  await b.advance(1);
  const code = await B.files.read("hw/lab1.ipynb").then(() => "read", (e) => e.code);
  ok(code === "AUTH_LAPSED" && B.session.lapsed, "an earlier version's project-wide sign-out record still signs out a session begun before it");
}
{
  // (a SEC review: a session with no account id ends on any account's sign-out, by the broadcast and by the record)
  const a = world(), b = world({ hash: `#code=C2&project=${PROJECT}&path=hw%2Flab1.ipynb`, account: null });
  b.chans = a.chans; b.channel = a.channel; b.shared = a.shared;
  const A = await a.open(), B = await b.open();
  await A.session.signOut(); await settle();
  ok(B.session.lapsed && Number(a.shared.get(`sb-cocalc-signed-out-any:${PROJECT}`)) === a.now(), "account A signs out: a tab whose session has no account id is signed out too (the broadcast), and the project-level record is written");
  const c = world({ account: null }); c.shared = a.shared;
  const C = await c.open();
  // (as this version's sign-out writes them: the any-account and project-wide records with one time)
  a.shared.set(`sb-cocalc-signed-out-any:${PROJECT}`, String(c.now() + 1)); a.shared.set(`sb-cocalc-signed-out:${PROJECT}`, String(c.now() + 1));
  await c.advance(1);
  ok((await C.files.read("hw/lab1.ipynb").then(() => "read", (e) => e.code)) === "AUTH_LAPSED", "…and one that missed the broadcast, at its next call (the project-level record)");
  const OTHER = "55555555-5555-4555-8555-555555555555";
  const d = world({ account: OTHER }); d.shared = a.shared;
  const D = await d.open();
  await d.advance(1);
  ok((await D.files.read("hw/lab1.ipynb").then(() => "read", (e) => e.code)) === "read", "…while a named account's tab ignores that project-level record");
}
{
  // (an earlier version's tab of the same account that missed the broadcast: it reads only the project-wide record,
  //  which this version's sign-out writes too, so it ends at its next call as before; modelled by that record's check)
  const a = world();
  const A = await a.open();
  const before = a.now();
  await A.session.signOut(); await settle();
  const legacy = Number(a.shared.get(`sb-cocalc-signed-out:${PROJECT}`));
  ok(legacy >= before && legacy > 0, "a sign-out writes the project-wide record an earlier version's tab reads (so it ends too)");
  // (and a later earlier-version sign-out (project-wide record newer than the any-account one) is honored by every tab)
  const OTHER = "66666666-6666-4666-8666-666666666666";
  const b = world({ account: OTHER }); b.shared = a.shared;
  const B = await b.open();
  await b.advance(1);
  ok((await B.files.read("hw/lab1.ipynb").then(() => "read", (e) => e.code)) === "read", "…while another account's new tab ignores this version's project-wide record (its time is the any-account record's)");
  a.shared.set(`sb-cocalc-signed-out:${PROJECT}`, String(b.now() + 1));
  await b.advance(1);
  ok((await B.files.read("hw/lab1.ipynb").then(() => "read", (e) => e.code)) === "AUTH_LAPSED", "…and an earlier version's later sign-out (a project-wide record of its own) ends it");
}
{
  // (a coordinator check: storage nearly full. A sign-out is never lost: the project-wide record (the one an earlier
  //  version reads) goes first, and a record refused makes it a sign-out of every tab of the project)
  const size = (m) => [...m].reduce((n, [k, v]) => n + k.length + v.length, 0);
  // 1. room for one small record only: an earlier version's tab (it reads only the project-wide record) and a
  //    same-account tab of this version that missed the broadcast both end
  {
    const a = world(), c = world({ hash: `#code=C2&project=${PROJECT}&path=hw%2Flab1.ipynb` }); c.shared = a.shared;
    const A = await a.open(), C = await c.open();
    c.chans = new Map(); // (C missed the broadcast: its channel isn't A's)
    a.quota = size(a.shared) + `sb-cocalc-signed-out:${PROJECT}`.length + 20;
    const posted = [];
    a.channel(`sb-cocalc:${PROJECT}`).onmessage = (m) => posted.push(m.data);
    const before = a.now();
    await A.session.signOut(); await settle();
    ok(Number(a.shared.get(`sb-cocalc-signed-out:${PROJECT}`)) >= before && !a.shared.has(`sb-cocalc-signed-out-any:${PROJECT}`), "storage nearly full: the project-wide record is written (an earlier version's tab ends), the any-account record cleared");
    await c.advance(1);
    ok((await C.files.read("hw/lab1.ipynb").then(() => "read", (e) => e.code)) === "AUTH_LAPSED", "…and a same-account tab of this version that missed the broadcast ends at its next call");
    ok(posted.length === 1 && !("account" in posted[0]), "…and the broadcast names no account (every tab, of either version, ends)");
  }
  // 2. storage full after B's earlier sign-out (project-wide and any-account records equal): A's new per-account record
  //    is refused, and A's other tab that missed the broadcast still ends
  {
    const OTHER = "77777777-7777-4777-8777-777777777777";
    const b = world({ account: OTHER }), a = world({ hash: `#code=C2&project=${PROJECT}&path=hw%2Flab1.ipynb` }), a2 = world({ hash: `#code=C3&project=${PROJECT}&path=hw%2Flab1.ipynb` });
    a.shared = b.shared; a2.shared = b.shared; a.chans = b.chans; a.channel = b.channel;
    const B = await b.open();
    await B.session.signOut(); await settle();
    const A = await a.open(), A2 = await a2.open();
    await a.advance(1);
    a.quota = size(a.shared) + 4; // (full: the existing records can be rewritten (same length), no new key fits)
    await A.session.signOut(); await settle();
    await a2.advance(1);
    ok(!a.shared.has(`sb-cocalc-signed-out:${PROJECT}:${encodeURIComponent(ACCOUNT)}`) && (await A2.files.read("hw/lab1.ipynb").then(() => "read", (e) => e.code)) === "AUTH_LAPSED", "storage full: A's per-account record refused, so A's sign-out signs out every tab; A's other tab that missed the broadcast ends at its next call");
  }
  // 4. #12902: A's sign-out falls back (storage nearly full) while A's other tab sleeps; then, room freed, account B
  //    signs out (the project-wide and any-account times equal again): A's sleeping tab still ends at its next call,
  //    and a later sign-out of B again doesn't hide it
  // (headroom 180: both fallback records fit; 100: only the project-wide one, carried into the every-tab record by B's
  //  sign-out before B overwrites it (a Codex review))
  for (const [twice, room] of [[false, 180], [true, 180], [false, 100], [true, 100]]) {
    const OTHER = "88888888-8888-4888-8888-888888888888";
    const a = world(), a2 = world({ hash: `#code=C2&project=${PROJECT}&path=hw%2Flab1.ipynb` }), b = world({ hash: `#code=C3&project=${PROJECT}&path=hw%2Flab1.ipynb`, account: OTHER });
    a2.shared = a.shared; b.shared = a.shared;
    const A = await a.open(), A2 = await a2.open();
    a.quota = size(a.shared) + room;
    await A.session.signOut(); await settle();
    a.quota = null; // (room freed)
    await b.advance(1);
    const B = await b.open();
    await b.advance(1);
    await B.session.signOut(); await settle();
    if (twice) { const b2 = world({ hash: `#code=C4&project=${PROJECT}&path=hw%2Flab1.ipynb`, account: OTHER }); b2.shared = a.shared; await b2.advance(1); const B2 = await b2.open(); await b2.advance(1); await B2.session.signOut(); await settle(); }
    await a2.advance(1);
    const saved = a2.storage.get("sb-cocalc-session");
    ok((await A2.files.read("hw/lab1.ipynb").then(() => "read", (e) => e.code)) === "AUTH_LAPSED", `#12902: A's sign-out fell back to every tab (headroom ${room}), then B signed out${twice ? " twice" : ""}: A's sleeping tab still ends`);
    const r = world({ hash: "", saved }); r.shared = a.shared;
    ok((await r.open().then(() => "opened", (e) => e.code)) === "AUTH_LAPSED", `…and that tab reloaded is refused (headroom ${room}${twice ? ", B twice" : ""})`);
  }
  // (and a session begun after that every-tab sign-out isn't ended by its record)
  {
    const a = world(); const A = await a.open();
    a.shared.set(`sb-cocalc-signed-out-all:${PROJECT}`, String(a.now() - 10));
    await a.advance(1);
    ok((await A.files.read("hw/lab1.ipynb").then(() => "read", (e) => e.code)) === "read", "…while a session begun after an every-tab sign-out reads as usual");
  }
  // 3. storage full with no project-wide record yet, but an earlier any-account or per-account record: the project-wide
  //    record fits only once those are cleared, and it's written then (a sign-out of every tab)
  for (const leftover of ["any", "account"]) {
    const a = world(), a2 = world({ hash: `#code=C2&project=${PROJECT}&path=hw%2Flab1.ipynb` }); a2.shared = a.shared;
    const A = await a.open(), A2 = await a2.open();
    const key = leftover === "any" ? `sb-cocalc-signed-out-any:${PROJECT}` : `sb-cocalc-signed-out:${PROJECT}:${encodeURIComponent(ACCOUNT)}`;
    a.shared.set(key, String(a.now() - 5)); // (an earlier record, a time as every record holds)
    a.quota = size(a.shared) + 4;
    await A.session.signOut(); await settle();
    await a2.advance(1);
    ok(Number(a.shared.get(`sb-cocalc-signed-out:${PROJECT}`)) === a.now() && (await A2.files.read("hw/lab1.ipynb").then(() => "read", (e) => e.code)) === "AUTH_LAPSED", `storage full, a leftover ${leftover} record: cleared to make room, the project-wide record written, A's other tab ends`);
  }
}
{
  // (ordinary sign-outs one after another, by A then C, with room: B's tab, opened before both, stays signed in (an
  //  ordinary sign-out is never carried into the every-tab record))
  const C = "99999999-9999-4999-8999-999999999999", OTHER = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
  const b = world({ account: OTHER }), a = world({ hash: `#code=C2&project=${PROJECT}&path=hw%2Flab1.ipynb` }), c = world({ hash: `#code=C3&project=${PROJECT}&path=hw%2Flab1.ipynb`, account: C });
  a.shared = b.shared; c.shared = b.shared;
  const B = await b.open(), A = await a.open(), Cs = await c.open();
  await A.session.signOut(); await settle();
  await c.advance(1);
  await Cs.session.signOut(); await settle();
  await b.advance(1);
  ok(!b.shared.has(`sb-cocalc-signed-out-all:${PROJECT}`) && (await B.files.read("hw/lab1.ipynb").then(() => "read", (e) => e.code)) === "read", "A then C sign out (room to spare): no every-tab record, and B's tab reads as usual");
}
// #6318: a sign-out in one tab signs every tab of the project out: broadcast, and recorded for tabs that missed it
{
  const a = world(), b = world({ hash: `#code=C2&project=${PROJECT}&path=hw%2Flab1.ipynb` });
  b.chans = a.chans; b.channel = a.channel; b.shared = a.shared;
  const A = await a.open(), B = await b.open();
  const events = [];
  B.session.on("signedOut", (e) => events.push(e));
  const lapses = [];
  B.session.on("authLapse", (e) => lapses.push(e));
  await A.session.signOut(); await settle();
  // (by the broadcast alone, before this tab calls anything)
  const byBroadcast = B.session.lapsed && events.length === 1 && !b.storage.has("sb-cocalc-session");
  const code = await B.files.read("hw/lab1.ipynb").then(() => "read", (e) => e.code);
  ok(byBroadcast && B.session.lapsed && events.length === 1 && events[0].elsewhere === true && lapses.length === 0 && code === "AUTH_LAPSED" && !b.storage.has("sb-cocalc-session") && b.hosts.at(-1).closed, `another tab's sign-out: this one signed out too (signedOut, once), its token gone, its calls refused (${code})`);
  ok(Number(a.shared.get(`sb-cocalc-signed-out:${PROJECT}:${encodeURIComponent(ACCOUNT)}`)) === a.now() && a.shared.get(`sb-cocalc-signed-out:${PROJECT}`) === a.shared.get(`sb-cocalc-signed-out-any:${PROJECT}`), "…and the sign-out recorded in the origin's shared storage, under this account, and in the project-wide record an earlier version reads (the same time as the any-account record)");
  const n = b.requests.length; await b.advance(3_600_000);
  ok(b.requests.length === n, "…and the signed-out tab renews nothing after");
}
{
  // (a tab that missed the broadcast (its channel gone: asleep, discarded): signed out at its next call or renewal)
  const a = world(), b = world({ hash: `#code=C2&project=${PROJECT}&path=hw%2Flab1.ipynb` });
  b.shared = a.shared;
  const A = await a.open(), B = await b.open();
  let ev = 0;
  B.session.on("signedOut", () => ev++);
  await A.session.signOut(); await settle();
  ok(!B.session.lapsed, "a tab that missed the broadcast: not yet signed out");
  const code = await B.files.read("hw/lab1.ipynb").then(() => "read", (e) => e.code);
  ok(code === "AUTH_LAPSED" && B.session.lapsed && ev === 1 && !b.storage.has("sb-cocalc-session"), `…its next call finds the recorded sign-out: refused, signed out, said once (${code})`);
  const c = world({ hash: `#code=C3&project=${PROJECT}&path=hw%2Flab1.ipynb` }); c.shared = a.shared;
  const C = await c.open(); let cev = 0; C.session.on("signedOut", () => cev++);
  c.shared.set(`sb-cocalc-signed-out:${PROJECT}`, String(c.now() + 1));
  const n = c.requests.length;
  await c.advance(900_000);
  ok(C.session.lapsed && cev === 1 && c.requests.length === n, "…and a scheduled renewal finds it too: nothing sent, signed out");
}
{
  // (this tab reloaded with a session begun before the recorded sign-out: not opened, the stored session removed; a
  //  session begun after it opens)
  const a = world(); const A = await a.open();
  const saved = a.storage.get("sb-cocalc-session");
  const r = world({ hash: "", saved }); r.shared.set(`sb-cocalc-signed-out:${PROJECT}`, String(JSON.parse(saved).since + 5));
  const e = await r.open().then(() => null, (x) => x);
  ok(e?.code === "AUTH_LAPSED" && e.reason === "SIGNED_OUT" && !r.storage.has("sb-cocalc-session") && r.requests.length === 0, `a reload with a session begun before the sign-out: not opened, nothing sent, the stored session gone (${e?.code} ${e?.reason})`);
  const r2 = world({ hash: "", saved }); r2.shared.set(`sb-cocalc-signed-out:${PROJECT}`, String(JSON.parse(saved).since - 5));
  const S = await r2.open();
  ok(!S.session.lapsed && S.session.since === JSON.parse(saved).since, "…a session begun after the sign-out reopens, its start kept through the renewal");
  A.session.signOut();
}
{
  // (a fresh landing after a sign-out opens; a reauth code on the channel never signs anyone out)
  const a = world(); a.shared.set(`sb-cocalc-signed-out:${PROJECT}`, String(a.now() - 1000));
  const A = await a.open();
  let ev = 0; A.session.on("signedOut", () => ev++);
  await a.channel(`sb-cocalc:${PROJECT}`).postMessage({ kind: "reauth-code", code: "X", project: PROJECT }); await settle();
  await a.channel(`sb-cocalc:${PROJECT}`).postMessage({ kind: "signed-out", project: "another" }); await settle();
  const code = await A.files.read("hw/lab1.ipynb").then(() => "read", (e) => e.code);
  ok(!A.session.lapsed && ev === 0 && code === "read" && A.session.since === a.now(), "a landing after an earlier sign-out opens; a reauth code or another project's sign-out on the channel changes nothing");
}

// #6461 (the TESTS review of #6351): a renewal keeps `since`; a restore at the sign-out's own millisecond stays out;
// the token is gone after either kind of sign-out
{
  const a = world(); const A = await a.open();
  const since = A.session.since;
  const n = a.requests.length;
  await a.advance(900_000); // (a scheduled renewal)
  ok(a.requests.length > n && a.now() > since && A.session.since === since, `a renewal keeps the session's start (${A.session.since} === ${since})`);
  // (and the stored copy, which a reload restores from: a tab that slept through a sign-out made after its session
  //  began, then reloaded, stays out)
  const stored = JSON.parse(a.storage.get("sb-cocalc-session"));
  ok(stored.since === since, `…in the stored session too (${stored.since} === ${since})`);
  const r = world({ hash: "", saved: a.storage.get("sb-cocalc-session") }); r.shared.set(`sb-cocalc-signed-out:${PROJECT}`, String(since + 5));
  const e = await r.open().then(() => null, (x) => x);
  ok(e?.code === "AUTH_LAPSED" && e.reason === "SIGNED_OUT" && r.requests.length === 0, `…so a reload after a renewal, of a session begun before the sign-out: not opened, nothing sent (${e?.code} ${e?.reason})`);
  A.session.signOut();
}
{
  const a = world(); const A = await a.open();
  const saved = a.storage.get("sb-cocalc-session");
  const r = world({ hash: "", saved }); r.shared.set(`sb-cocalc-signed-out:${PROJECT}`, String(JSON.parse(saved).since));
  const e = await r.open().then(() => null, (x) => x);
  ok(e?.code === "AUTH_LAPSED" && e.reason === "SIGNED_OUT" && !r.storage.has("sb-cocalc-session"), "a reload whose session began at the sign-out's own millisecond: not opened (the boundary counts as before)");
  A.session.signOut();
}
{
  // (own sign-out, and another tab's: the connection's token reads null after either)
  const a = world(), b = world({ hash: `#code=C2&project=${PROJECT}&path=hw%2Flab1.ipynb` });
  b.chans = a.chans; b.channel = a.channel; b.shared = a.shared;
  const A = await a.open(), B = await b.open();
  const ta = a.hosts.at(-1), tb = b.hosts.at(-1);
  ok(ta.token() !== null && tb.token() !== null, "signed in: each connection has its token");
  await A.session.signOut(); await settle();
  ok(ta.token() === null && tb.token() === null, "after a sign-out here and its broadcast there: both connections' tokens read null");
}

// ---- #17691: a refusal that arrives after a renew was answered during its attempt
const heldRefusal = (reason) => { let go; const x = { after: new Promise((r) => { go = r; }), err: { code: reason } }; return { x, go: async () => { go(); await settle(); } }; };
const renewsOf = (w) => w.requests.filter((r) => r.url.endsWith("/renew")).length;
// (opened, up to a second before the timer's renew; `calls()`: how often the host was asked for `name`)
async function beforeRenew(caps) {
  const w = world();
  if (caps) w.answers["/api/sagebrush/exchange"] = [{ status: 200, body: { token: "tok-x", exp: w.now() + 900_000, project: { id: PROJECT, title: "Lab" }, account: { account_id: ACCOUNT }, host: w.host, path: "a", caps } }];
  const asked = [], connect = w.connect;
  w.connect = (a) => { const c = connect(a); for (const n of ["read", "versions", "writeIfUnchanged", "create"]) { const f = c[n]; c[n] = (...x) => { asked.push(n); return f(...x); }; } return c; };
  const r = await w.open(), lapses = [];
  r.session.on("authLapse", (x) => lapses.push(x.reason));
  await w.advance(900_000 - RENEW_LEAD_MS - 1000);
  return { w, ...r, lapses, calls: (n) => asked.filter((x) => x === n).length };
}
const outcome = (p) => p.then((r) => ({ r }), (e) => ({ code: e.code, reason: e.reason, message: e.message }));
for (const verb of ["read", "versions", "writeIfUnchanged", "create"]) for (const caps of [undefined, { write: true }, { write: false }]) {
  // (the renew names no caps, as documented: session.caps stays as the exchange gave it)
  const t = await beforeRenew(caps), { w } = t, h = heldRefusal("NOT_COLLABORATOR");
  w.wire[verb] = [h.x];
  const p = outcome(t.files[verb]("a", new Uint8Array(), "s")); await settle();
  await w.advance(1000); await h.go();
  const got = await p, reads = verb === "read" || verb === "versions", ro = caps?.write === false;
  ok(renewsOf(w) === 1 && t.session.caps.write === !ro && (ro
    ? got.code === "AUTH_LAPSED" && got.reason === "NOT_COLLABORATOR" && t.lapses.join() === "NOT_COLLABORATOR" && t.calls(verb) === 1
    : !t.lapses.length && !t.session.lapsed && (reads ? got.r?.name === verb && t.calls(verb) === 2 : got.code === "OFFLINE" && /try again$/.test(got.message) && t.calls(verb) === 1)),
  `stale refusal of ${verb}, the renew naming no caps, the exchange ${JSON.stringify(caps)}: ${ro ? "read-only, lapsed" : reads ? "asked once more" : "OFFLINE, not sent again"}`, { got, lapses: t.lapses, n: t.calls(verb) });
}
{
  // (a renew sent before the attempt, answered after it began)
  const t = await beforeRenew(), { w } = t, h = heldRefusal("ARCHIVED");
  let answer; w.answers["/api/sagebrush/renew"] = [{ defer: new Promise((r) => { answer = r; }), res: { status: 200, body: { token: "t2", exp: w.now() + 1_800_000, host: w.host } } }];
  await w.advance(1000);
  const sent = renewsOf(w);
  w.wire.writeIfUnchanged = [h.x];
  const p = outcome(t.files.writeIfUnchanged("a", new Uint8Array(), "s")); await settle();
  answer(); await settle(); await h.go();
  ok(sent === 1 && renewsOf(w) === 1 && (await p).code === "OFFLINE" && !t.session.lapsed, "a renew sent before a call and answered during it: the call's refusal is stale");
}
{
  // (a renew sent, not answered yet, when the refusal arrives: nothing newer is known, so the refusal is current)
  const t = await beforeRenew(), { w } = t, h = heldRefusal("ARCHIVED");
  w.wire.writeIfUnchanged = [h.x];
  const p = outcome(t.files.writeIfUnchanged("a", new Uint8Array(), "s")); await settle();
  w.answers["/api/sagebrush/renew"] = ["hang"];
  await w.advance(1000); await h.go();
  ok(renewsOf(w) === 1 && (await p).code === "ARCHIVED" && t.lapses.join() === "ARCHIVED", "a renew sent during a call but not answered when it is refused: the refusal is current");
}
for (const first of ["stale", "current"]) {
  // (two writes sent before the renew, one after it: only the later one's refusal lapses; a stale one after that is
  //  refused as any call of a lapsed session)
  const t = await beforeRenew(), { w } = t, a = heldRefusal("ARCHIVED"), b = heldRefusal("ARCHIVED"), now = heldRefusal("NOT_COLLABORATOR"), rd = heldRefusal("ARCHIVED");
  w.wire.writeIfUnchanged = [a.x, b.x, now.x]; w.wire.read = [rd.x];
  const write = () => outcome(t.files.writeIfUnchanged("a", new Uint8Array(), "s"));
  const pa = write(), pb = write(), pr = outcome(t.files.read("a")); await settle();
  await w.advance(1000);
  const pn = write(); await settle();
  if (first === "stale") await a.go();
  const before = t.lapses.length;
  await now.go(); await b.go(); await rd.go();
  if (first === "current") await a.go();
  const [ra, rb, rn, rr] = await Promise.all([pa, pb, pn, pr]);
  ok(before === 0 && t.lapses.join() === "NOT_COLLABORATOR" && t.session.lapseReason === "NOT_COLLABORATOR" && rn.reason === "NOT_COLLABORATOR" &&
    ra.code === (first === "stale" ? "OFFLINE" : "ARCHIVED") && rb.code === "ARCHIVED" && rr.code === "ARCHIVED" && t.calls("read") === 1,
  `calls in flight together, the ${first} refusal first: only the current one lapses, once, with its reason`, { ra, rb, rn, rr, lapses: t.lapses });
}
// #22263: a connection whose sign-in was refused answers every call with that refusal (conat-wire.js, `signIn`), so the
// next call is made on a new one; a refusal of the call alone keeps the connection, and the others in flight on it
{
  const t = await beforeRenew(), { w } = t, h = heldRefusal("EXAM_MODE"); h.x.err.signIn = true;
  w.wire.read = [h.x];
  const p = outcome(t.files.read("a")); await settle();
  const old = w.hosts.at(-1); old.read = async () => { throw h.x.err; };
  await w.advance(1000); await h.go();
  const got = await p;
  ok(got.r?.name === "read" && !t.session.lapsed && old.closed && w.hosts.length === 2, "#22263 a sign-in refused before access came back: the read is asked again on a new connection", { got, hosts: w.hosts.length, lapses: t.lapses });
  w.hosts.at(-1).versions = async () => { throw Object.assign(new Error("busy"), { code: 429, retry_after_ms: 50, signIn: true }); };
  const [one, two] = await Promise.all([outcome(t.files.versions(["a"])), outcome(t.files.versions(["a"]))]);
  const n = w.hosts.length, next = await Promise.all([outcome(t.files.versions(["a"])), outcome(t.files.versions(["a"]))]);
  ok(one.code === "RATE_LIMITED" && two.code === "RATE_LIMITED" && n === 2 && w.hosts.length === 3 && next.every((x) => x.r?.name === "versions"), "…a busy one: the next calls share one new connection", { one, two, n, hosts: w.hosts.length, next });
  w.wire.read = [{ err: { code: 429, retry_after_ms: 50 } }];
  const alone = await outcome(t.files.read("a")), after = await outcome(t.files.read("a"));
  ok(alone.code === "RATE_LIMITED" && after.r?.name === "read" && w.hosts.length === 3 && !w.hosts.at(-1).closed, "…a refusal of one call keeps the connection");
  w.hosts.at(-1).read = async () => { throw Object.assign(new Error("exam"), { code: "EXAM_MODE", signIn: true }); };
  const last = await outcome(t.files.read("a"));
  await outcome(t.files.read("a"));
  ok(last.code === "AUTH_LAPSED" && t.lapses.join() === "EXAM_MODE" && w.hosts.length === 3, "…and one with no renew since lapses the session, no new connection", { last, lapses: t.lapses, hosts: w.hosts.length });
}
{
  // (a call begun on a refused connection is made on a new one; if that one finds the token expired, the retry after the
  //  renew gets a newer one still. A refusal of an old connection arriving late leaves the new one alone)
  const t = await beforeRenew(), { w } = t, fail = (x) => async () => { throw Object.assign(new Error("x"), x); };
  const make = w.connect; let next = null;
  w.connect = (a) => { const c = make(a); if (next) { c.read = next; next = null; } return c; };
  w.hosts.at(-1).read = fail({ code: 429, signIn: true });
  await outcome(t.files.read("a"));
  next = fail({ code: "TOKEN_EXPIRED" });
  const got = await outcome(t.files.read("a"));
  ok(got.r?.name === "read" && w.hosts.length === 3 && w.hosts[1].closed, "#22263 …a new connection whose token has expired is replaced after the renew too", { got, hosts: w.hosts.length });
  const old = w.hosts.at(-1); let go; const late = new Promise((r) => { go = r; });
  old.versions = async () => { await late; throw Object.assign(new Error("x"), { code: 429, signIn: true }); };
  const p = outcome(t.files.versions(["a"])); await settle();
  w.wire.read = [{ err: { code: "TOKEN_EXPIRED" } }];
  await outcome(t.files.read("a"));
  const n = w.hosts.length;
  go(); await p; await outcome(t.files.read("a"));
  ok(n === 4 && w.hosts.length === 4, "…an old connection's late refusal doesn't replace the new one", { n, hosts: w.hosts.length });
  // (#22267: the connection gets the caller's check too)
  const wanted = () => true;
  let given;
  w.hosts.at(-1).writeIfUnchanged = async (...x) => { given = x; return { ok: true, version: "1", sha256: "s" }; };
  await t.files.writeIfUnchanged("a", new Uint8Array(), "s", { wanted });
  ok(given?.[3]?.wanted === wanted, "#22267 a write's own check reaches the connection");
}
for (const where of ["here", "in another tab", "in another tab, its message missed"]) for (const verb of ["read", "writeIfUnchanged"]) {
  const t = await beforeRenew(), { w } = t, h = heldRefusal("NOT_COLLABORATOR"), outs = [];
  t.session.on("signedOut", (x) => outs.push(x));
  w.wire[verb] = [h.x];
  const p = outcome(t.files[verb]("a", new Uint8Array(), "s")); await settle();
  await w.advance(1000);
  const n = renewsOf(w);
  if (where === "here") await t.session.signOut();
  else if (where === "in another tab") w.channel(`sb-cocalc:${PROJECT}`).postMessage({ kind: "signed-out", project: PROJECT, account: ACCOUNT });
  else w.shared.set(`sb-cocalc-signed-out:${PROJECT}:${ACCOUNT}`, String(w.now()));
  await settle(); await h.go();
  const got = await p;
  // (a write whose tab hasn't heard is answered OFFLINE; the next call finds the sign-out)
  const unheard = where.endsWith("missed") && verb === "writeIfUnchanged";
  const next = await code(t.files.read("a"));
  await w.advance(3_600_000);
  ok(n === 1 && got.code === (unheard ? "OFFLINE" : "AUTH_LAPSED") && next === "AUTH_LAPSED" && t.calls(verb) === 1 && !t.lapses.length && t.session.lapsed &&
    outs.length === (where === "here" ? 0 : 1) && renewsOf(w) === 1 && !w.storage.has("sb-cocalc-session"),
  `signed out ${where} while a ${verb} spans a renew: refused, not sent again, nothing renewed`, { got, next, outs, n: t.calls(verb) });
}
for (const [what, wire, want] of [["then an expired token", ["TOKEN_EXPIRED"], "read"], ["then another held past a renew", "held", "OFFLINE"], ["then an expired token and another held past a renew", "expired, held", "OFFLINE"], ["past the call's deadline", null, "OFFLINE"]]) {
  const t = await beforeRenew(), { w } = t, h = heldRefusal("ARCHIVED"), h2 = heldRefusal("ARCHIVED");
  const held = typeof wire === "string", expired = { err: { code: "TOKEN_EXPIRED" } };
  w.wire.read = [h.x, ...(wire === "held" ? [h2.x] : wire ? [expired, ...(held ? [h2.x] : [])] : [])];
  const p = outcome(t.files.read("a")); await settle();
  await w.advance(1000);
  if (!wire) w.jump(CALL_TIMEOUT_MS);
  await h.go();
  if (held) { w.wire.versions = [{ err: { code: "TOKEN_EXPIRED" } }]; await t.files.versions(["a"]); await h2.go(); }
  const got = await p;
  ok((got.r?.name ?? got.code) === want && !t.session.lapsed && t.calls("read") === (wire ? wire === "held" ? 2 : 3 : 1) && t.calls("versions") === (held ? 2 : 0),
    `a stale read ${what}: ${want}, asked again at most once for staleness`, { got, n: t.calls("read") });
}

// ---- a floor between the timer's renews: this computer's clock an hour ahead of the hub's
// (each renew takes 100 ms; past 200 the hub can't be reached, so a loop with no floor fails here instead of never ending)
const slowRenews = (w, max = 200) => { const f = w.fetch; w.fetch = async (url, init) => {
  if (!url.endsWith("/renew")) return f(url, init);
  if (renewsOf(w) >= max) throw new TypeError("network");
  const res = await f(url, init);
  await new Promise((r) => { w.setTimer(r, 100); });
  return res;
}; };
{
  const w = world(); w.skew = 3_600_000; slowRenews(w);
  const { files, session } = await w.open();
  await w.advance(0);
  const first = renewsOf(w);
  await w.advance(10 * 60_000);
  const n = renewsOf(w);
  ok(first === 1 && n >= 19 && n <= 1 + (10 * 60_000) / RENEW_MIN_MS && !session.lapsed, `the clock an hour ahead: the first renew at once, then one per ${RENEW_MIN_MS / 1000} s (${n} in 10 minutes)`);
  w.wire.versions = [{ err: { code: "TOKEN_EXPIRED" } }];
  await w.advance(1000);
  const p = outcome(files.versions(["a"])); await settle();
  await w.advance(100);
  ok((await p).r?.name === "versions" && renewsOf(w) === n + 1, "…and a call's TOKEN_EXPIRED renews at once, inside the floor");
}
for (const verb of ["read", "writeIfUnchanged"]) {
  // (a host that takes a second to refuse, every time)
  const w = world(); w.skew = 3_600_000; slowRenews(w);
  const { files, session } = await w.open();
  w.wire[verb] = { get after() { return new Promise((r) => { w.setTimer(r, 1000); }); }, err: { code: "NOT_COLLABORATOR" } };
  let tries = 0;
  while (!session.lapsed && tries < 5) { tries++; void files[verb]("a", new Uint8Array(), "s").catch(() => {}); await w.advance(2000); }
  ok(session.lapsed && session.lapseReason === "NOT_COLLABORATOR" && tries <= 2, `the clock an hour ahead, a host that keeps refusing ${verb}: lapsed, with its reason (${tries} calls)`);
}
for (const [life, gap] of [[20_000, RENEW_MIN_MS], [80_000, RENEW_MIN_MS], [120_000, 60_000]]) {
  // (a short token life, the clocks agreeing: at most a renew per floor; a token that ends before it renews by its call)
  const w = world(); slowRenews(w);
  const f = w.fetch;
  w.fetch = async (...a) => { const r = await f(...a); return { ...r, json: async () => ({ ...(await r.json()), exp: w.now() + life }) }; };
  const { files, session } = await w.open();
  await w.advance(Math.max(0, life - RENEW_LEAD_MS) + 100);
  const n = renewsOf(w);
  await w.advance(gap - 1);
  const early = renewsOf(w) - n;
  if (life < gap) { w.wire.read = [{ err: { code: "TOKEN_EXPIRED" } }]; const p = outcome(files.read("a")); await settle(); await w.advance(100); ok((await p).r?.name === "read" && renewsOf(w) === n + 1, "a token shorter than the floor: the call that finds it expired renews and succeeds"); }
  else { await w.advance(1); ok(n === 1 && early === 0 && renewsOf(w) === 2 && !session.lapsed, `a token of ${life / 1000} s: renewed every ${gap / 1000} s`); }
}

console.log(failures ? `FAIL: ${failures}` : "all passed");
if (failures) process.exit(1);
