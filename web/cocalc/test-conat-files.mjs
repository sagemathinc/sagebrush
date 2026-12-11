// ci: web-runner order=475 runner=bun
// S2's real connection (web/cocalc/conat-files.js) over a stand-in of CoCalc's files client (contract v1.5,
// web/cocalc/standin-project-files.js): the conformance suite (web/cocalc/project-files-contract.mjs) against the
// stand-in, then session.js + the adapter end to end against a fake hub and a manual clock: calls and conflicts, a
// renew's new token on a new client (the old one closed only once its calls settle), an expired token and a stale
// placement renewed and retried on the renewed host, and the client's refusals as the contract's codes (sent,
// unknownOutcome, READ_ONLY, RATE_LIMITED's retryMs). onTokenNeeded is never passed.
import { openSession, RENEW_LEAD_MS } from "./session.js";
import { makeConnect, CLIENT_TIMEOUT_MS } from "./conat-files.js";
import { standinProjectFiles } from "./standin-project-files.js";
import { runProjectFilesContract } from "./project-files-contract.mjs";
import { contractError } from "./errors.js";

let failures = 0;
const ok = (c, msg, detail) => { console.log((c ? "ok   " : "FAIL ") + msg + (!c && detail !== undefined ? "  " + JSON.stringify(detail) : "")); if (!c) failures++; };
const errOf = async (p) => { try { await p; return null; } catch (e) { return e; } };
const tick = () => new Promise((r) => setTimeout(r, 0));
const settle = async () => { for (let i = 0; i < 20; i++) await tick(); };
const enc = new TextEncoder(), dec = new TextDecoder();
const PROJECT = "6a1d2c3b-0000-4000-8000-000000000001", ACCOUNT = "11111111-1111-4111-8111-111111111111";
const HOST_A = { id: "host-a", connect_url: "https://host-a.cocalc.test" }, HOST_B = { id: "host-b", connect_url: "https://host-b.cocalc.test" };

// ---- the conformance suite against the stand-in
{
  const s = standinProjectFiles({ caps: (t) => ({ write: !t.startsWith("ro") }) });
  await runProjectFilesContract({ connect: ({ write }) => s.connectProjectFiles({ connect_url: HOST_A.connect_url, project_id: PROJECT, token: write ? "rw" : "ro" }), ok });
  ok(s.disk.size === 0, "the suite leaves nothing behind", [...s.disk.keys()]);
}

// ---- the suite itself: it catches faulty clients, never removes what it didn't make, and reports a failed cleanup
const runSuite = async (s, wrap = (f) => f, o = {}) => {
  const rows = [];
  // (a run that stops on an error fails as surely as a failed check)
  try {
    await runProjectFilesContract({ connect: ({ write }) => wrap(s.connectProjectFiles({ connect_url: HOST_A.connect_url, project_id: PROJECT, token: write ? "rw" : "ro" }), write),
      ok: (c, msg) => rows.push({ c: !!c, msg }), ...o });
  } catch (e) { rows.push({ c: false, msg: `the run stopped: ${e?.code ?? e?.message ?? e}` }); }
  return rows;
};
const failsOf = (rows) => rows.filter((r) => !r.c).map((r) => r.msg);
const rw = () => standinProjectFiles({ caps: (t) => ({ write: !t.startsWith("ro") }) });
{
  const s = standinProjectFiles({ caps: (t) => ({ write: !t.startsWith("ro") }), files: { "fixture/keep.txt": "keep" } });
  const rows = await runSuite(s, undefined, { root: "fixture" });
  ok(failsOf(rows).length === 0 && dec.decode(s.disk.get("fixture/keep.txt")?.bytes ?? new Uint8Array()) === "keep", "suite under an existing folder: that folder and its file kept", failsOf(rows));
}
{
  // (a client that turns numbers into the version metadata, marks READ_ONLY as sent, always conflicts a conditional
  //  trash, copies into the trash instead of moving, corrupts binary bytes through UTF-8, or upper-cases sha256: each fails the suite)
  const faults = {
    "numeric mtime_ns and ino": (f) => ({ ...f, versions: async (ps) => (await f.versions(ps)).map((v) => (v.missing ? v : { ...v, mtime_ns: Number(v.mtime_ns), ino: Number(v.ino) })) }),
    "READ_ONLY marked sent": (f, write) => write ? f : Object.fromEntries(Object.entries(f).map(([k, v]) => [k, typeof v !== "function" || k === "caps" || k === "close" ? v : async (...a) => { try { return await v(...a); } catch (e) { if (e.code === "READ_ONLY") e.sent = true; throw e; } }])),
    "a conditional trash always conflicts": (f) => ({ ...f, trash: async (p, o) => (o?.ifVersion !== undefined ? { ok: false, conflict: { version: o.ifVersion } } : f.trash(p, o)) }),
    "trash copies, leaving the source": (f) => ({ ...f, trash: async (p, o) => { const r = await f.read(p).catch(() => null); const t = await f.trash(p, o); if (t.ok && r) await f.create(p, r.bytes).catch(() => {}); return t; } }),
    "bytes through UTF-8": (f) => ({ ...f, read: async (p) => { const r = await f.read(p); return { ...r, bytes: enc.encode(dec.decode(r.bytes)) }; } }),
    "upper-case sha256": (f) => ({ ...f, create: async (...a) => { const r = await f.create(...a); return { ...r, sha256: r.sha256.toUpperCase() }; }, read: async (p) => { const r = await f.read(p); return { ...r, sha256: r.sha256.toUpperCase() }; } }),
  };
  for (const [name, wrap] of Object.entries(faults)) {
    const rows = await runSuite(rw(), wrap);
    ok(failsOf(rows).length > 0, `the suite fails a client whose ${name}`, rows.length);
  }
}
{
  // (cleanup that fails is a failed check; every client opened is closed even when the run stops early)
  const s = rw();
  let trashes = 0;
  const rows = await runSuite(s, (f) => ({ ...f, trash: async (p, o) => { trashes++; if (!p.includes("/")) throw Object.assign(new Error("offline"), { code: "OFFLINE", sent: false }); return f.trash(p, o); } }));
  ok(failsOf(rows).some((m) => m.startsWith("cleanup:")), "a cleanup that can't trash the test folder: a failed check, not a silent pass", failsOf(rows));
  ok(s.clients.every((c) => c.closed), "…and every client closed", s.clients.map((c) => c.closed));
  const s2 = rw();
  let lists = 0;
  const err = await errOf(runSuite(s2, (f, write) => ({ ...f, list: async (d) => { if (write && ++lists === 6) throw Object.assign(new Error("offline"), { code: "OFFLINE", sent: false }); return f.list(d); } })));
  ok(s2.clients.every((c) => c.closed), "a run stopped by an error: every client still closed", { err: err?.code, closed: s2.clients.map((c) => c.closed) });
}

// ---- the stand-in's own facade rules
{
  const s = standinProjectFiles({ files: { ".hidden": "h", visible: "v", "dir/sub/item": "i", "t.txt": "t" } });
  const f = s.connectProjectFiles({ connect_url: HOST_A.connect_url, project_id: PROJECT, token: "rw" });
  const names = (await f.list("")).entries.map((e) => e.name).sort();
  ok(!names.includes(".hidden") && names.includes("visible"), "stand-in: list of the top omits dot entries", names);
  const into = await errOf(f.rename("dir", "dir/sub/new"));
  ok(into?.code === "EACCES" && s.disk.has("dir/sub/item"), "stand-in: a folder into itself refused EACCES, the tree intact", into?.code);
  const big = new Uint8Array(7 * 1024 * 1024 + 1);
  const cb = await errOf(f.create("big.bin", big));
  ok(cb?.code === "TOO_LARGE" && cb.sent === false && !s.calls.some((c) => c.verb === "create" && c.args[0] === "big.bin"), "stand-in: create over 7 MiB is TOO_LARGE, refused before sending (v1.5.3)", cb);
  const r = await f.read("t.txt");
  const wb = await errOf(f.writeIfUnchanged("t.txt", big, r.sha256));
  ok(wb?.code === "TOO_LARGE" && wb.sent === false, "stand-in: writeIfUnchanged over 7 MiB is TOO_LARGE, not sent", wb);
  s.touch("huge.bin", big);
  const rb = await errOf(f.read("huge.bin"));
  ok(rb?.code === "TOO_LARGE" && rb.sent === true, "stand-in: a read of a file over 7 MiB is TOO_LARGE (sent)", rb);
  ok((await f.create("fits.bin", new Uint8Array(7 * 1024 * 1024))).sha256.length === 64, "stand-in: exactly 7 MiB fits");
  for (let i = 0; i <= 10_000; i++) s.touch(`many/f${i}`, "x");
  ok((await errOf(f.list("many")))?.code === "TOO_LARGE", "stand-in: a folder with more than 10,000 entries lists TOO_LARGE (v1.5.3)");
  const both = await Promise.all([f.writeIfUnchanged("t.txt", enc.encode("L"), r.sha256), f.writeIfUnchanged("t.txt", enc.encode("R"), r.sha256)]);
  ok(both.filter((x) => x.ok).length === 1, "stand-in: two writes from one base, one wins", both.map((x) => x.ok));
  s.touch(".local/share/sagebrush/trash/1-a.txt", "keep");
  await f.create("a.txt", enc.encode("new"));
  const t = await f.trash("a.txt");
  ok(dec.decode(s.disk.get(".local/share/sagebrush/trash/1-a.txt").bytes) === "keep" && t.trashed_as !== ".local/share/sagebrush/trash/1-a.txt", "stand-in: trash never overwrites an earlier trash entry", t.trashed_as);
  const v = (await f.versions(["visible"]))[0].version;
  await f.trash("visible");
  const rg = await f.rename("visible", "v2", { ifVersion: v }), tg = await f.trash("visible", { ifVersion: v });
  ok(rg.ok === false && rg.conflict.version === null && tg.ok === false && tg.conflict.version === null, "stand-in: a conditional rename or trash of a gone source is a null conflict", { rg, tg });
}

// ---- the adapter retires an old client once, even when making the new one keeps failing
{
  const s = standinProjectFiles();
  let tok = "tok-1", fail = false, closes = 0;
  const factory = (o) => { if (fail) throw Object.assign(new Error("can't connect"), { code: "OFFLINE", sent: false }); const c = s.connectProjectFiles(o); const close = c.close; c.close = () => { closes++; close(); }; return c; };
  const conn = makeConnect(factory)({ host: HOST_A, token: () => tok, projectId: PROJECT });
  await conn.list("");
  tok = "tok-2"; fail = true;
  for (let i = 0; i < 3; i++) await errOf(conn.list(""));
  ok(closes === 1, "a failing new client: the old one closed once, not once per failed call", closes);
}

// ---- errors.js: the client's v1.5 codes
{
  const m = (w) => { const e = contractError(w); return { code: e.code, reason: e.reason, sent: e.sent, unknownOutcome: e.unknownOutcome, retryMs: e.retryMs }; };
  ok(JSON.stringify(m({ code: "UNKNOWN_OUTCOME", sent: true })) === JSON.stringify({ code: "OFFLINE", reason: "UNKNOWN_OUTCOME", sent: true, unknownOutcome: true }), "errors.js: UNKNOWN_OUTCOME is OFFLINE, unknownOutcome, sent true", m({ code: "UNKNOWN_OUTCOME", sent: true }));
  ok(m({ code: "OFFLINE", sent: false }).sent === false && m({ code: "OFFLINE", sent: false }).code === "OFFLINE", "errors.js: OFFLINE keeps sent false");
  ok(m({ code: "READ_ONLY", sent: false }).code === "READ_ONLY", "errors.js: READ_ONLY is its own code");
  ok(m({ code: "PROTOCOL_MISMATCH", sent: true }).code === "OFFLINE" && m({ code: "PROTOCOL_MISMATCH" }).reason === "PROTOCOL_MISMATCH", "errors.js: PROTOCOL_MISMATCH is OFFLINE with its reason");
  ok(m({ code: "EACCES", sent: true }).code === "NOT_FOUND" && m({ code: "EACCES" }).reason === "EACCES" && m({ code: "EACCES", sent: true }).sent === true, "errors.js: EACCES is NOT_FOUND, its code kept as the reason, sent carried");
  ok(m({ code: "RATE_LIMITED", retry_after_ms: 1500, sent: true }).retryMs === 1500, "errors.js: RATE_LIMITED's retry_after_ms is retryMs");
  ok(m({ code: "ENOENT" }).sent === undefined, "errors.js: no sent on the wire, none on the error");
}

/** A world: the hub (exchange and renew), a manual clock, the stand-in behind makeConnect. */
function world({ token = (n) => `tok-${n}`, timeoutMs } = {}) {
  let t = 1_800_000_000_000, tid = 0, n = 0;
  const timers = new Map();
  const s = standinProjectFiles({ caps: (tk) => ({ write: !tk.startsWith("ro") }) });
  const w = {
    s, host: HOST_A, requests: [],
    now: () => t,
    setTimer: (f, ms) => { timers.set(++tid, { f, at: t + ms }); return tid; },
    clearTimer: (id) => timers.delete(id),
    async advance(ms) { const end = t + ms;
      for (;;) { const due = [...timers].filter(([, x]) => x.at <= end).sort((a, b) => a[1].at - b[1].at)[0];
        if (!due) break; t = Math.max(t, due[1].at); timers.delete(due[0]); due[1].f(); await settle(); }
      t = end; },
  };
  const store = new Map();
  w.fetch = async (url, init) => {
    w.requests.push(new URL(url).pathname);
    n++;
    const body = { token: token(n), exp: t + 900_000, sid: "sid-1", project: { id: PROJECT, title: "Lab" }, account: { account_id: ACCOUNT, name: "Student" }, host: w.host, path: "hw/lab1.ipynb" };
    return { ok: true, status: 200, json: async () => body };
  };
  const location = { hash: `#code=C1&project=${PROJECT}&path=hw%2Flab1.ipynb`, pathname: "/", search: "" };
  w.open = () => openSession({ hub: "https://cocalc.test", location, history: { replaceState: () => { location.hash = ""; } },
    storage: { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, v), removeItem: (k) => store.delete(k) },
    fetch: (...a) => w.fetch(...a), channel: () => ({ onmessage: null, postMessage() {}, close() {} }),
    connect: makeConnect(s.connectProjectFiles, timeoutMs ? { timeoutMs } : {}), openWindow: () => null,
    now: w.now, setTimer: w.setTimer, clearTimer: w.clearTimer });
  return w;
}

// ---- calls and conflicts through session.files
{
  const w = world();
  const { files } = await w.open();
  await files.mkdir("hw");
  const c = await files.create("hw/a.txt", enc.encode("one"));
  const r = await files.read("hw/a.txt");
  ok(dec.decode(r.bytes) === "one" && r.sha256 === c.sha256, "session.files: create then read, over the adapter");
  const wr = await files.writeIfUnchanged("hw/a.txt", enc.encode("two"), r.sha256);
  ok(typeof wr.version === "string" && wr.version !== c.version, "session.files: writeIfUnchanged with the current sha");
  const e = await errOf(files.writeIfUnchanged("hw/a.txt", enc.encode("three"), r.sha256));
  ok(e?.code === "CONFLICT" && e.version === wr.version, "session.files: a stale sha is CONFLICT {version}", { code: e?.code, version: e?.version });
  ok((await files.list("hw")).some((x) => x.name === "a.txt"), "session.files: list gives the entries");
  const tr = await files.trash("hw/a.txt");
  ok(tr.trashedAs.startsWith(".local/share/sagebrush/trash/"), "session.files: trash gives trashedAs");
  ok(w.s.clients.length >= 1 && w.s.clients.every((x) => !("onTokenNeeded" in x.opts) && x.opts.timeout_ms === CLIENT_TIMEOUT_MS && x.opts.connect_url === HOST_A.connect_url && x.opts.project_id === PROJECT),
    "every client: no onTokenNeeded, timeout_ms 25 s, the host's connect_url and the project", w.s.clients.map((x) => Object.keys(x.opts)));
}

// ---- a renew's new token: a new client for the next call; the old one closed only once its call in flight settles
{
  const w = world();
  const { files } = await w.open();
  await files.mkdir("d");
  await w.advance(900_000 - RENEW_LEAD_MS - 1);
  w.s.hold({ verbs: ["list"] });
  const held = files.list("d");
  await settle();
  ok(w.s.calls.at(-1).token === "tok-1", "the held call went with tok-1");
  await w.advance(1); // (the sliding renew: tok-2, the host kept, no reconnect)
  ok(w.requests.at(-1) === "/api/sagebrush/renew", "renewed", w.requests);
  await files.versions(["d"].map(() => "x.txt"));
  ok(w.s.calls.at(-1).token === "tok-2" && w.s.clients.length === 2, "after the renew: the next call on a new client with tok-2", { token: w.s.calls.at(-1).token, clients: w.s.clients.length });
  ok(w.s.clients[0].closed === false, "…the old client kept open while its call is in flight");
  w.s.release();
  ok(Array.isArray(await held), "…the held call answered, not cut off");
  await settle();
  ok(w.s.clients[0].closed === true && w.s.clients[1].closed === false, "…then the old client closed", w.s.clients.map((x) => x.closed));
}

// ---- an expired token: session.js renews, reconnects and retries once, with the new token
{
  const w = world();
  const { files } = await w.open();
  w.s.expire("tok-1");
  const v = await files.versions(["a.txt"]);
  ok(v[0].missing === true && w.s.calls.at(-1).token === "tok-2" && w.requests.at(-1) === "/api/sagebrush/renew", "TOKEN_EXPIRED: renewed, retried once with tok-2", w.s.calls.map((c) => c.token));
  ok(w.s.calls.filter((c) => c.token === "tok-1").length === 1, "…the expired token's call sent once, not retried by the client");
}

// ---- a stale placement: the renew names another host, and the retry goes there
{
  const w = world();
  const { files, session } = await w.open();
  w.s.stale(HOST_A.connect_url);
  w.host = HOST_B;
  const v = await files.versions(["a.txt"]);
  ok(v[0].missing === true && w.s.calls.at(-1).connect_url === HOST_B.connect_url && session.placementRevision() === "host-b", "PLACEMENT_STALE: renewed to host-b, the retry on host-b", w.s.calls.map((c) => c.connect_url));
  ok(w.s.clients.find((c) => c.opts.connect_url === HOST_A.connect_url).closed, "…the old host's client closed");
}

// ---- refusals as the contract's codes
{
  const w = world({ timeoutMs: 20 });
  const { files } = await w.open();
  w.s.hang({ verbs: ["create"] });
  const e = await errOf(files.create("x.txt", enc.encode("x")));
  ok(e?.code === "OFFLINE" && e.unknownOutcome === true && e.sent === true && e.reason === "UNKNOWN_OUTCOME", "no answer within the client's deadline: OFFLINE, unknownOutcome, sent true", { code: e?.code, u: e?.unknownOutcome, sent: e?.sent });
  w.s.disconnect();
  const o = await errOf(files.read("x.txt"));
  ok(o?.code === "OFFLINE" && o.sent === false && !o.unknownOutcome, "not connected: OFFLINE, sent false", { code: o?.code, sent: o?.sent });
  w.s.reconnect();
  w.s.fail("RATE_LIMITED", { retry_after_ms: 1500 });
  const rl = await errOf(files.read("x.txt"));
  ok(rl?.code === "RATE_LIMITED" && rl.retryMs === 1500 && rl.sent === true, "RATE_LIMITED: retryMs from retry_after_ms, not retried", { code: rl?.code, retryMs: rl?.retryMs });
  w.s.fail("ENOENT");
  const nf = await errOf(files.read("y.txt"));
  ok(nf?.code === "NOT_FOUND" && nf.sent === true, "ENOENT: NOT_FOUND, sent true");
  w.s.protocol = "sagebrush-files-v0";
  const pm = await errOf(files.read("y.txt"));
  ok(pm?.code === "OFFLINE" && pm.reason === "PROTOCOL_MISMATCH", "PROTOCOL_MISMATCH: OFFLINE with its reason");
}
{
  const w = world({ token: (n) => `ro-${n}` });
  const { files } = await w.open();
  const e = await errOf(files.create("x.txt", enc.encode("x")));
  ok(e?.code === "READ_ONLY" && e.sent === false, "a read-only token: create refused READ_ONLY, never sent", { code: e?.code, sent: e?.sent });
  ok(w.s.calls.length === 0, "…nothing reached the facade");
  ok(Array.isArray(await files.list("")), "…and reads still answer");
}

// ---- session.js's 30 s deadline: a request in flight says unknownOutcome and sent; none in flight says sent false
{
  const w = world({ timeoutMs: 120_000 });
  const { files } = await w.open();
  w.s.hold({ verbs: ["create"] });
  const p = errOf(files.create("x.txt", enc.encode("x")));
  await settle();
  await w.advance(30_000);
  const e = await p;
  ok(e?.code === "OFFLINE" && e.unknownOutcome === true && e.sent === true, "the call's deadline with its request in flight: OFFLINE, unknownOutcome, sent true", { code: e?.code, u: e?.unknownOutcome, sent: e?.sent });
  w.s.release();
}
{
  const w = world({ timeoutMs: 120_000 });
  const { files } = await w.open();
  w.s.expire("tok-1");
  const real = w.fetch;
  w.fetch = (url, init) => (new URL(url).pathname === "/api/sagebrush/renew" ? new Promise(() => {}) : real(url, init));
  const p = errOf(files.create("x.txt", enc.encode("x")));
  await settle();
  await w.advance(30_000);
  const e = await p;
  ok(e?.code === "OFFLINE" && e.sent === false && !e.unknownOutcome, "the call's deadline while its renew is pending (nothing in flight): OFFLINE, sent false", { code: e?.code, u: e?.unknownOutcome, sent: e?.sent });
}

// ---- the connection closed: calls refused OFFLINE, sent false; a call in flight is not cut off
{
  const s = standinProjectFiles();
  const conn = makeConnect(s.connectProjectFiles)({ host: HOST_A, token: () => "tok-1", projectId: PROJECT });
  s.hold({ verbs: ["list"] });
  const held = conn.list("");
  await settle();
  conn.close();
  const e = await errOf(conn.read("a.txt"));
  ok(e?.code === "OFFLINE" && e.sent === false, "after close(): OFFLINE, sent false", e);
  ok(s.clients[0].closed === false, "close() with a call in flight: the client kept until it settles");
  s.release();
  ok(Array.isArray((await held).entries), "…the call answered");
  await settle();
  ok(s.clients[0].closed === true, "…then the client closed");
}

console.log(failures ? `${failures} failed` : "all passed");
process.exit(failures ? 1 : 0);
