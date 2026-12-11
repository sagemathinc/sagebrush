// ci: web-runner order=475 runner=bun
// S2's real connection (web/cocalc/fs-files.js) over a stand-in of CoCalc's fs API surface for page callers (plan v3.26
// section 2.6; web/cocalc/standin-fs.js): the page-contract suite (web/cocalc/project-files-contract.mjs) through the
// adapter over the stand-in (fs-calls level), the adapter's mapping rules one by one, then session.js + the adapter end to end against a
// fake hub and a manual clock: calls and conflicts, a renew's new token on a new client (the old one closed only once
// its calls settle), an expired token and a stale placement renewed and retried on the renewed host, and the host's
// refusals and the adapter's own as the contract's codes (sent, unknownOutcome, READ_ONLY, RATE_LIMITED's retryMs,
// DISK_FULL).
import * as sess from "./session.js";
const { openSession, RENEW_LEAD_MS } = sess;
import { makeConnect, mtimeNs, sha256Hex, TRASH } from "./fs-files.js";
import { standinFs } from "./standin-fs.js";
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
const deps = (s) => ({ connectWire: s.connectWire, fsCalls: s.fsCalls });
const connOf = (s, { token = "rw", write = true, host = HOST_A } = {}) => makeConnect(deps(s))({ host, token: () => token, caps: () => ({ write }), projectId: PROJECT });

// ---- the page-contract suite through the adapter over the stand-in
{
  const s = standinFs();
  await runProjectFilesContract({ connect: ({ write }) => connOf(s, { token: write ? "rw" : "ro", write }), ok });
  ok([...s.disk.keys()].length === 0, "the suite leaves nothing behind", [...s.disk.keys()]);
  ok(s.wires.length > 0 && s.wires.every((c) => c.closed), "…and every wire it opened is closed", s.wires.map((c) => c.closed));
  ok(s.wires.every((c) => c.opts.address === HOST_A.connect_url && c.projects.every((x) => x === PROJECT)), "every wire: the host's connect_url, fs calls for the session's project");
  const ALLOWED = new Set(["readFile", "stat", "lstat", "readdir", "exists", "writeFile", "move", "mkdir", "unlink", "rm"]);
  ok(s.calls.every((c) => ALLOWED.has(c.verb) && (c.verb !== "writeFile" || c.args[1]?.create === true || typeof c.args[1]?.sha256 === "string")), "the adapter calls only the allowlisted forms (writeFile only as CAS or create)", [...new Set(s.calls.map((c) => c.verb))]);
}

// ---- the suite itself: it catches faulty connections, never removes what it didn't make, reports a failed cleanup
const runSuite = async (s, wrap = (f) => f, o = {}) => {
  const rows = [];
  try {
    await runProjectFilesContract({ connect: ({ write }) => wrap(connOf(s, { token: write ? "rw" : "ro", write }), write), ok: (c, msg) => rows.push({ c: !!c, msg }), ...o });
  } catch (e) { rows.push({ c: false, msg: `the run stopped: ${e?.code ?? e?.message ?? e}` }); }
  return rows;
};
const failsOf = (rows) => rows.filter((r) => !r.c).map((r) => r.msg);
{
  const s = standinFs({ files: { "fixture/keep.txt": "keep" } });
  const rows = await runSuite(s, undefined, { parent: "fixture" });
  ok(failsOf(rows).length === 0 && dec.decode(s.disk.get("fixture/keep.txt")?.bytes ?? new Uint8Array()) === "keep", "suite under an existing folder: that folder and its file kept", failsOf(rows));
}
{
  const wrapAll = (f, fn) => Object.fromEntries(Object.entries(f).map(([k, v]) => [k, typeof v !== "function" || k === "close" ? v : fn(k, v)]));
  const faults = {
    "numeric mtime_ns and ino": (f) => ({ ...f, versions: async (ps) => (await f.versions(ps)).map((v) => (v.missing ? v : { ...v, mtime_ns: Number(v.mtime_ns), ino: Number(v.ino) })) }),
    "READ_ONLY marked sent": (f, write) => (write ? f : wrapAll(f, (k, v) => async (...a) => { try { return await v(...a); } catch (e) { if (e.code === "READ_ONLY") e.sent = true; throw e; } })),
    "a conditional trash always conflicts": (f) => ({ ...f, trash: async (p, o) => (o?.ifVersion !== undefined ? { ok: false, conflict: { version: o.ifVersion } } : f.trash(p, o)) }),
    "trash copies, leaving the source": (f) => ({ ...f, trash: async (p, o) => { const r = await f.read(p).catch(() => null); const t = await f.trash(p, o); if (t.ok && r) await f.create(p, r.bytes).catch(() => {}); return t; } }),
    "bytes through UTF-8": (f) => ({ ...f, read: async (p) => { const r = await f.read(p); return { ...r, bytes: enc.encode(dec.decode(r.bytes)) }; } }),
    "upper-case sha256": (f) => ({ ...f, create: async (...a) => { const r = await f.create(...a); return { ...r, sha256: r.sha256.toUpperCase() }; }, read: async (p) => { const r = await f.read(p); return { ...r, sha256: r.sha256.toUpperCase() }; } }),
    "a create retry with the same bytes refused": (f) => ({ ...f, create: async (p, b) => { const before = (await f.versions([p]))[0]; if (!before.missing) throw Object.assign(new Error("exists"), { code: "EEXIST", sent: true }); return f.create(p, b); } }),
    "large files truncated": (f) => ({ ...f, read: async (p) => { const r = await f.read(p); return r.bytes.length > 1 << 20 ? { ...r, bytes: r.bytes.slice(0, 1 << 20) } : r; } }),
  };
  for (const [name, wrap] of Object.entries(faults)) {
    const rows = await runSuite(standinFs(), wrap);
    ok(failsOf(rows).length > 0, `the suite fails a connection whose ${name}`, rows.length);
  }
}
{
  const s = standinFs();
  const rows = await runSuite(s, (f) => ({ ...f, trash: async (p, o) => { if (!p.includes("/")) throw Object.assign(new Error("offline"), { code: "OFFLINE", sent: false }); return f.trash(p, o); } }));
  ok(failsOf(rows).some((m) => m.startsWith("cleanup:")), "a cleanup that can't trash the test folder: a failed check, not a silent pass", failsOf(rows));
  ok(s.wires.every((c) => c.closed), "…and every wire closed", s.wires.map((c) => c.closed));
}

// ---- the adapter's mapping, one rule at a time
{
  const s = standinFs({ files: { "a.txt": "one", ".hidden": "h", "d/x.txt": "x", ".local/share/sagebrush/keep": "k" } });
  const f = connOf(s);
  const r = await f.read("a.txt");
  const st = s.disk.get("a.txt");
  ok(r.version === `${st.bytes.length}-${st.mtimeMs}-${st.ino}` && r.sha256 === await sha256Hex(enc.encode("one")) && /^[0-9a-f]{64}$/.test(r.sha256), "read: version size-mtimeMs-ino, sha256 the bytes' lowercase hex", r);
  {
    const flip = standinFs({ files: { "b.txt": "1" } });
    const k = makeConnect({ connectWire: flip.connectWire, fsCalls: (w, id) => { const fs = flip.fsCalls(w, id); return { ...fs, readFile: async (p) => { const b = await fs.readFile(p); flip.touch(p, `${Math.random()}`); return b; } }; } })({ host: HOST_A, token: () => "rw", projectId: PROJECT });
    const e = await errOf(k.read("b.txt"));
    ok(e?.code === "OFFLINE" && e.sent === false && /changing/.test(e.message), "read of a file changing under it (twice): refused, not torn", e);
  }
  const [v] = await f.versions(["a.txt"]);
  ok(v.mtime_ns === mtimeNs(st.mtimeMs) && /^[0-9]+$/.test(v.ino) && v.version === r.version, "versions: mtime_ns and ino decimal strings, version as read", v);
  ok(mtimeNs(1_765_400_000_123.5) === "1765400000123500000" && mtimeNs(1) === "1000000" && mtimeNs(1_765_400_000_123.25) === "1765400000123250000", "mtimeNs: whole ns from a float of ms, no float above 2^53", mtimeNs(1_765_400_000_123.5));
  const top = (await f.list("")).entries.map((e) => e.name).sort();
  ok(!top.includes(".hidden") && !top.includes(".local") && top.includes("a.txt") && top.includes("d"), "list of the top: no dot entries", top);
  const inside = (await f.list(".local/share/sagebrush")).entries.map((e) => e.name);
  ok(inside.includes("keep"), "list inside .local/share/sagebrush/: its entries shown", inside);
  ok((await f.list("")).entries.find((e) => e.name === "d").size === 0, "list: a folder's size is 0");
  const w = await f.writeIfUnchanged("a.txt", enc.encode("two"), "0".repeat(64));
  ok(w.ok === false && w.conflict.version === r.version && w.conflict.sha256 === null, "writeIfUnchanged with a stale sha: ETAG_MISMATCH as a conflict with the current version", w);
  const g = await f.writeIfUnchanged("gone.txt", enc.encode("x"), r.sha256);
  ok(g.ok === false && g.conflict.version === null, "writeIfUnchanged on a missing file: a null conflict", g);
  const before = s.calls.length;
  await f.create("new.txt", enc.encode("n"));
  const used = s.calls.slice(before);
  ok(used.some((c) => c.verb === "writeFile" && c.args[1]?.create === true) && !used.some((c) => c.verb === "move"), "create: one writeFile {data, create: true}, no tmp+move", used.map((c) => c.verb));
  const cas = s.calls.filter((c) => c.verb === "writeFile" && typeof c.args[1]?.sha256 === "string");
  ok(cas.length >= 1 && cas.every((c) => c.args[1].data instanceof Uint8Array && /^[0-9a-f]{64}$/.test(c.args[1].sha256)), "writeIfUnchanged: writeFile {data, sha256} with the base's lowercase hex", cas.length);
  const n0 = s.calls.length;
  const into = await errOf(f.rename("d", "d/inner"));
  ok(into?.code === "EACCES" && into.sent === false && s.calls.length === n0, "rename of a folder into itself: EACCES before anything is sent", into);
  const t = await f.trash("new.txt");
  ok(t.ok && t.trashed_as.startsWith(TRASH) && !s.disk.has("new.txt") && s.disk.has(t.trashed_as), "trash: moved to a fresh name under the trash", t);
  // (purging a trashed FOLDER: rm recursive under the trash; a trashed file: unlink)
  const td = await f.trash("d");
  const nRm = s.calls.length;
  const pu = await errOf(f.unlink(td.trashed_as));
  ok(!pu && ![...s.disk.keys()].some((k) => k.startsWith(`${td.trashed_as}/`)) && s.calls.slice(nRm).some((c) => c.verb === "rm" && c.args[1]?.recursive === true && c.args[0] === td.trashed_as), "unlink of a trashed folder: rm recursive, gone", pu);
  const nUn = s.calls.length;
  await f.unlink(t.trashed_as);
  ok(!s.disk.has(t.trashed_as) && s.calls.slice(nUn).some((c) => c.verb === "unlink") && !s.calls.slice(nUn).some((c) => c.verb === "rm"), "unlink of a trashed file: unlink, not rm");
}

// ---- refusals: definite (sent true), indeterminate (unknown outcome on writes, OFFLINE on reads), read-only, quota
{
  const s = standinFs({ files: { "a.txt": "one" } });
  const f = connOf(s);
  s.fail("ENOENT", { verbs: ["stat"] });
  const nf = await errOf(f.read("a.txt"));
  ok(nf?.code === "ENOENT" && nf.sent === true, "a host refusal (ENOENT): sent true", nf);
  s.fail(429, { retry_after_ms: 1500 });
  const rl = await errOf(f.versions(["a.txt"]));
  ok(rl?.code === 429 && rl.retry_after_ms === 1500 && rl.sent === false, "429 (admission: the call did not run): kept with retry_after_ms, sent false", rl);
  s.fail(429, { verbs: ["writeFile"] });
  const rlw = await errOf(f.create("w.txt", enc.encode("w")));
  ok(rlw?.code === 429 && rlw.sent === false && !s.disk.has("w.txt"), "429 on a write: not run, sent false (not an unknown outcome)", rlw);
  s.quota(4);
  const q = await errOf(f.create("big.txt", enc.encode("too much")));
  ok(q?.code === "EDQUOT" && q.sent === true && contractError(q).code === "DISK_FULL", "the project's quota: EDQUOT, DISK_FULL for the page", q);
  s.quota(Infinity);
  s.disconnect();
  const ro = await errOf(f.read("a.txt"));
  ok(ro?.code === "OFFLINE" && ro.sent === false, "disconnected: a read is OFFLINE, sent false", ro);
  const wo = await errOf(f.create("c.txt", enc.encode("c")));
  ok(wo?.code === "UNKNOWN_OUTCOME" && wo.sent === true && contractError(wo).unknownOutcome === true, "disconnected: a create is UNKNOWN_OUTCOME (it may have acted), sent true", wo);
  const pre = await errOf(f.rename("a.txt", "b.txt", { ifVersion: "x" }));
  ok(pre?.code === "OFFLINE" && pre.sent === false, "a rename whose version check never answered: nothing moved, OFFLINE sent false", pre);
  s.reconnect();
  const ros = connOf(s, { token: "ro", write: false });
  const n0 = s.calls.length;
  const e = await errOf(ros.create("x.txt", enc.encode("x")));
  ok(e?.code === "READ_ONLY" && e.sent === false && s.calls.length === n0, "a read-only session: create refused READ_ONLY, never sent", e);
  const hostRo = connOf(s, { token: "ro", write: true });
  const h = await errOf(hostRo.mkdir("m"));
  ok(h?.code === "READ_ONLY" && h.sent === false, "a read-only token the page didn't know: the host refuses READ_ONLY, before touching anything (sent false)", h);
  await f.create("same.txt", enc.encode("s"));
  const again = await f.create("same.txt", enc.encode("s")).catch((e) => ({ error: e?.code }));
  ok(again.sha256 === await sha256Hex(enc.encode("s")), "create again with the same bytes (a lost answer's retry): success", again);
  ok((await errOf(f.create("same.txt", enc.encode("other"))))?.code === "EEXIST", "create with other bytes over it: EEXIST");
}

// ---- the stand-in's own trash rules: unlink is files only; rm recursive only strictly under the trash
{
  const s = standinFs({ files: { ".local/share/sagebrush/trash/9-dir/x": "x", "keep/y": "y" } });
  const w = s.connectWire({ address: HOST_A.connect_url, token: "rw" });
  const fs = s.fsCalls(w, PROJECT);
  ok((await errOf(fs.unlink(".local/share/sagebrush/trash/9-dir")))?.code === "EISDIR", "stand-in: unlink of a folder is EISDIR");
  ok((await errOf(fs.rm("keep", { recursive: true })))?.code === "EACCES" && s.disk.has("keep/y"), "stand-in: rm outside the trash is EACCES, nothing removed");
  ok((await errOf(fs.rm(".local/share/sagebrush/trash", { recursive: true })))?.code === "EACCES", "stand-in: rm of the trash folder itself is EACCES");
  const ro = s.fsCalls(s.connectWire({ address: HOST_A.connect_url, token: "ro" }), PROJECT);
  ok((await errOf(ro.rm(".local/share/sagebrush/trash/9-dir", { recursive: true })))?.code === "READ_ONLY" && s.disk.has(".local/share/sagebrush/trash/9-dir/x"), "stand-in: rm on a read-only token is READ_ONLY, nothing removed");
  ok((await fs.rm(".local/share/sagebrush/trash/9-dir", { recursive: true })) === null && !s.disk.has(".local/share/sagebrush/trash/9-dir/x"), "stand-in: rm recursive under the trash removes the folder");
}

// ---- the per-call deadline scales with size: 30 s + 10 s per 8 MiB, capped at the host's 5 min
{
  const d = sess.deadlineFor;
  ok(typeof d === "function" && d(0) === 30_000 && d(1) === 40_000 && d(8 * 1024 * 1024) === 40_000 && d(8 * 1024 * 1024 + 1) === 50_000 && d(5e9) === 300_000 && d(undefined) === 30_000,
    "deadlineFor: 30 s, +10 s per 8 MiB started, capped at 5 min", typeof d === "function" ? [d(0), d(1), d(8 * 1024 * 1024 + 1), d(5e9)] : "missing");
}

// ---- the adapter retires an old client once, even when making the new one keeps failing
{
  const s = standinFs();
  let tok = "tok-1", fail = false, closes = 0;
  const connectWire = (o) => { if (fail) throw Object.assign(new Error("can't connect"), { code: "OFFLINE", sent: false }); const c = s.connectWire(o); const close = c.close; c.close = () => { closes++; close(); }; return c; };
  const conn = makeConnect({ connectWire, fsCalls: s.fsCalls })({ host: HOST_A, token: () => tok, projectId: PROJECT });
  await conn.list("");
  tok = "tok-2"; fail = true;
  for (let i = 0; i < 3; i++) await errOf(conn.list(""));
  ok(closes === 1, "a failing new wire: the old one closed once, not once per failed call", closes);
}

// ---- errors.js on the fs surface's codes
{
  const m = (w) => { const e = contractError(w); return { code: e.code, reason: e.reason, sent: e.sent, unknownOutcome: e.unknownOutcome, retryMs: e.retryMs }; };
  ok(m({ code: "UNKNOWN_OUTCOME", sent: true }).unknownOutcome === true && m({ code: "UNKNOWN_OUTCOME", sent: true }).code === "OFFLINE", "errors.js: UNKNOWN_OUTCOME is OFFLINE, unknownOutcome");
  ok(m({ code: "EDQUOT", sent: true }).code === "DISK_FULL" && m({ code: "ENOSPC" }).code === "DISK_FULL", "errors.js: EDQUOT and ENOSPC are DISK_FULL");
  ok(m({ code: 429, retry_after_ms: 1500 }).retryMs === 1500 && m({ code: 429 }).code === "RATE_LIMITED", "errors.js: 429 is RATE_LIMITED with retryMs");
  ok(m({ code: "READ_ONLY", sent: false }).code === "READ_ONLY", "errors.js: READ_ONLY is its own code");
  ok(m({ code: "EACCES", sent: true }).code === "NOT_FOUND" && m({ code: "EACCES" }).reason === "EACCES", "errors.js: EACCES is NOT_FOUND, its code kept as the reason");
  ok(m({ code: "EXAM_MODE", sent: true }).code === "AUTH_LAPSED" && m({ code: "EXAM_MODE" }).reason === "EXAM_MODE", "errors.js: EXAM_MODE lapses the session, its reason kept");
}

/** A world: the hub (exchange and renew), a manual clock, the stand-in behind makeConnect. */
function world({ token = (n) => `tok-${n}`, caps } = {}) {
  let t = 1_800_000_000_000, tid = 0, n = 0;
  const timers = new Map();
  const s = standinFs({ setTimer: (f, ms) => w.setTimer(f, ms), clearTimer: (id) => w.clearTimer(id) });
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
  w.fetch = async (url) => {
    w.requests.push(new URL(url).pathname);
    n++;
    const body = { token: token(n), exp: t + 900_000, sid: "sid-1", project: { id: PROJECT, title: "Lab" }, account: { account_id: ACCOUNT, name: "Student" }, host: w.host, path: "hw/lab1.ipynb", ...(caps ? { caps } : {}) };
    return { ok: true, status: 200, json: async () => body };
  };
  const location = { hash: `#code=C1&project=${PROJECT}&path=hw%2Flab1.ipynb`, pathname: "/", search: "" };
  w.open = () => openSession({ hub: "https://cocalc.test", location, history: { replaceState: () => { location.hash = ""; } },
    storage: { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, v), removeItem: (k) => store.delete(k) },
    fetch: (...a) => w.fetch(...a), channel: () => ({ onmessage: null, postMessage() {}, close() {} }),
    connect: makeConnect(deps(s)), openWindow: () => null,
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
  ok(tr.trashedAs.startsWith(TRASH), "session.files: trash gives trashedAs");
  ok(w.s.wires.length >= 1 && w.s.wires.every((x) => x.opts.address === HOST_A.connect_url && x.opts.token === "tok-1"), "every wire: the host's connect_url, the session's token", w.s.wires.map((x) => x.opts.token));
}

// ---- a renew's new token: a new client for the next call; the old one closed only once its call in flight settles
{
  const w = world();
  const { files } = await w.open();
  await files.mkdir("d");
  await w.advance(900_000 - RENEW_LEAD_MS - 1);
  w.s.hold({ verbs: ["readdir"] });
  const held = files.list("d");
  await settle();
  ok(w.s.calls.at(-1).token === "tok-1", "the held call went with tok-1");
  await w.advance(1);
  ok(w.requests.at(-1) === "/api/sagebrush/renew", "renewed", w.requests);
  await files.versions(["x.txt"]);
  ok(w.s.calls.at(-1).token === "tok-2" && w.s.wires.length === 2, "after the renew: the next call on a new wire with tok-2", { token: w.s.calls.at(-1).token, wires: w.s.wires.length });
  ok(w.s.wires[0].closed === false, "…the old wire kept open while its call is in flight");
  w.s.release();
  ok(Array.isArray(await held), "…the held call answered, not cut off");
  await settle();
  ok(w.s.wires[0].closed === true && w.s.wires[1].closed === false, "…then the old wire closed", w.s.wires.map((x) => x.closed));
}

// ---- an expired token: session.js renews, reconnects and retries once, with the new token
{
  const w = world();
  const { files } = await w.open();
  w.s.expire("tok-1");
  const v = await files.versions(["a.txt"]);
  ok(v[0].missing === true && w.s.calls.at(-1).token === "tok-2" && w.requests.at(-1) === "/api/sagebrush/renew", "TOKEN_EXPIRED: renewed, retried once with tok-2", w.s.calls.map((c) => c.token));
  ok(w.s.calls.filter((c) => c.token === "tok-1").length === 1, "…the expired token's call sent once");
}

// ---- a stale placement: the renew names another host, and the retry goes there
{
  const w = world();
  const { files, session } = await w.open();
  w.s.stale(HOST_A.connect_url);
  w.host = HOST_B;
  const v = await files.versions(["a.txt"]);
  ok(v[0].missing === true && w.s.calls.at(-1).address === HOST_B.connect_url && session.placementRevision() === "host-b", "PLACEMENT_STALE: renewed to host-b, the retry on host-b", w.s.calls.map((c) => c.address));
  ok(w.s.wires.find((c) => c.opts.address === HOST_A.connect_url).closed, "…the old host's wire closed");
}

// ---- refusals through the session
{
  const w = world();
  const { files } = await w.open();
  w.s.fail(429, { retry_after_ms: 1500 });
  const rl = await errOf(files.read("x.txt"));
  ok(rl?.code === "RATE_LIMITED" && rl.retryMs === 1500 && rl.sent === false, "429: RATE_LIMITED with retryMs, sent false (it didn't run)", { code: rl?.code, retryMs: rl?.retryMs });
  const nf = await errOf(files.read("y.txt"));
  ok(nf?.code === "NOT_FOUND" && nf.sent === true, "ENOENT: NOT_FOUND, sent true");
  w.s.quota(1);
  const q = await errOf(files.create("big.txt", enc.encode("xx")));
  ok(q?.code === "DISK_FULL", "the quota: DISK_FULL", q?.code);
  w.s.quota(Infinity);
  w.s.disconnect();
  const o = await errOf(files.read("x.txt"));
  ok(o?.code === "OFFLINE" && o.sent === false && !o.unknownOutcome, "not connected, a read: OFFLINE, sent false", { code: o?.code, sent: o?.sent });
  const u = await errOf(files.create("x.txt", enc.encode("x")));
  ok(u?.code === "OFFLINE" && u.unknownOutcome === true && u.sent === true, "not connected, a create: OFFLINE, unknownOutcome, sent true", { code: u?.code, u: u?.unknownOutcome });
  w.s.reconnect();
}
{
  const w = world({ token: (n) => `ro-${n}`, caps: { write: false } });
  const { files } = await w.open();
  const e = await errOf(files.create("x.txt", enc.encode("x")));
  ok(e?.code === "READ_ONLY", "a read-only token: create refused READ_ONLY (by the page if it knows its caps, else by the host)", { code: e?.code, sent: e?.sent });
  ok(Array.isArray(await files.list("")), "…and reads still answer");
}

// ---- session.js's deadline (a 1-byte create: 30 s + 10 s): a request in flight says unknownOutcome and sent
{
  const w = world();
  const { files } = await w.open();
  w.s.hang({ verbs: ["writeFile"] });
  const p = errOf(files.create("x.txt", enc.encode("x")));
  await settle();
  await w.advance(40_000);
  const e = await p;
  ok(e?.code === "OFFLINE" && e.unknownOutcome === true && e.sent === true, "the call's deadline with its request in flight: OFFLINE, unknownOutcome, sent true", { code: e?.code, u: e?.unknownOutcome, sent: e?.sent });
}

// ---- the deadline by size: a 20 MB create gets 30 + 30 s (not refused at 30 s); the client's own timeout 2 s inside it
{
  const w = world();
  const { files } = await w.open();
  w.s.hang({ verbs: ["writeFile"] });
  let done = null;
  const p = errOf(files.create("big.bin", new Uint8Array(20 * 1024 * 1024))).then((e) => { done = e; return e; });
  await settle();
  await w.advance(31_000);
  ok(done === null, "a 20 MB create: still running past 30 s (its deadline is 60 s)", done?.code);
  await w.advance(30_000);
  const e = await p;
  ok(e?.code === "OFFLINE" && e.unknownOutcome === true, "…refused by 60 s as an unknown outcome", { code: e?.code, u: e?.unknownOutcome });
  ok(w.s.timeouts.includes(58_000), "…the client's own timeout was the deadline minus 2 s (58 s)", w.s.timeouts);
}
{
  const w = world();
  const { files } = await w.open();
  await files.mkdir("hw");
  await files.create("hw/big.bin", new Uint8Array(17 * 1024 * 1024));
  const n0 = w.s.calls.length;
  const r = await files.read("hw/big.bin");
  const calls = w.s.calls.slice(n0).map((c) => c.verb);
  ok(r.bytes.length === 17 * 1024 * 1024 && calls[0] === "stat" && w.s.timeouts.at(-1) === 60_000 - 2_000, "a read: one stat first, then its deadline from the size (17 MB: 60 s, the client's 58 s)", { first: calls[0], t: w.s.timeouts.at(-1) });
  await files.versions(["hw/big.bin"]);
  ok(w.s.timeouts.at(-1) === 28_000, "other calls keep 30 s (the client's 28 s)", w.s.timeouts.at(-1));
}

// ---- the connection closed: calls refused OFFLINE, sent false; a call in flight is not cut off
{
  const s = standinFs();
  const conn = connOf(s, { token: "tok-1" });
  s.hold({ verbs: ["readdir"] });
  const held = conn.list("");
  await settle();
  conn.close();
  const e = await errOf(conn.read("a.txt"));
  ok(e?.code === "OFFLINE" && e.sent === false, "after close(): OFFLINE, sent false", e);
  ok(s.wires[0].closed === false, "close() with a call in flight: the wire kept until it settles");
  s.release();
  ok(Array.isArray((await held).entries), "…the call answered");
  await settle();
  ok(s.wires[0].closed === true, "…then the wire closed");
}

console.log(failures ? `${failures} failed` : "all passed");
process.exit(failures ? 1 : 0);
