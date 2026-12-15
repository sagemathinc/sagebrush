// ci: web-runner order=476 runner=bun
// bun web/cocalc/test-history-recorder.mjs
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { gunzipSync, gzipSync } from "node:zlib";
import { fakeSession } from "./fake-session.js";
import { HistoryRecorder } from "./history-recorder.js";
import { CocalcProjectStore } from "./store.js";
import { ENTRY_WRITES } from "./entry-boot.js";

const path = "unit 2/lab: α.ipynb";
const sha = (x) => createHash("sha256").update(x).digest("hex");
const dir = ".local/share/sagebrush/history/v1/" + sha(path) + "/";
const envelope = (n, patch = "insert") => ({
  time: "id" + n, wall: 1700000000000 + n, patch, parents: n ? ["id" + (n - 1)] : [], userId: 0, version: n,
});
function noise(n) {
  const b = Buffer.alloc(n);
  let x = 42;
  for (let i = 0; i < n; i++) { x ^= x << 13; x ^= x >>> 17; x ^= x << 5; b[i] = x; }
  return b.toString("base64");
}

function clock() {
  let now = 1700000000000;
  const jobs = new Map(), events = new Map();
  return {
    jobs, events, now: () => now,
    setTimeout(f, ms) { jobs.set(f, now + ms); return f; },
    clearTimeout(f) { jobs.delete(f); },
    page: {
      addEventListener(k, f) { events.set(k, f); },
      removeEventListener(k, f) { if (events.get(k) === f) events.delete(k); },
    },
    async advance(ms) {
      const end = now + ms;
      for (;;) {
        const next = [...jobs].sort((a, b) => a[1] - b[1])[0];
        if (!next || next[1] > end) break;
        const [f, at] = next;
        jobs.delete(f); now = at; await f();
      }
      now = end;
    },
  };
}
function historyOf(...items) {
  const listeners = new Set();
  return {
    listeners, patches: () => items,
    on(f) { listeners.add(f); return () => listeners.delete(f); },
    add(...more) { items.push(...more); for (const f of listeners) f(); },
  };
}
function setup({ write = true, store, initial = [] } = {}) {
  const f = fakeSession({ write, account: { account_id: "a", name: "A", extra: 1 } });
  const env = clock(), history = historyOf(...initial), io = [];
  for (const verb of ["create", "writeIfUnchanged"]) {
    const send = f.files[verb];
    f.files[verb] = (p, b, base) => { io.push({ verb, p, base }); return send(p, b, base); };
  }
  const make = (h) => new HistoryRecorder({ ...f, env, history: h, store, path });
  const r = make(history);
  const files = (prefix) => [...f.disk].filter(([p]) => p.startsWith(dir + prefix)).map(([p, { bytes }]) =>
    ({ p, bytes, data: JSON.parse(gunzipSync(bytes).toString()) }));
  return { ...f, env, history, io, make, r, sealed: () => files("seg-"), open: () => files("open-")[0] };
}

let checks = 0, failed = 0;
async function row(label, run) {
  checks++;
  try { await run(); console.log("ok   " + label); }
  catch (e) { failed++; console.log("FAIL " + label, String(e).slice(0, 400)); }
}

await row("two minutes: open by create, new ids only by CAS, idle flush writes nothing", async () => {
  const t = setup({ initial: [envelope(1)] });
  await t.env.advance(119999);
  assert.equal(t.calls.mkdir, undefined);
  await t.env.advance(1);
  const a = t.open();
  assert.deepEqual(a.data.envs.map((e) => e.time), ["id1"]);
  assert.ok(!("seq" in a.data) && !("prev" in a.data));
  t.history.add(envelope(1), envelope(2));
  await t.env.advance(120000);
  await t.r.flush();
  assert.deepEqual(t.open().data.envs.map((e) => e.time), ["id1", "id2"]);
  assert.deepEqual(t.io, [{ verb: "create", p: a.p, base: undefined }, { verb: "writeIfUnchanged", p: a.p, base: sha(a.bytes) }]);
});

await row("UTF-8 path with spaces and colon: exact SHA-256 folder and writer name", async () => {
  const t = setup({ initial: [envelope(0)] });
  await t.r.flush();
  assert.match(t.r.writer, /^[a-zA-Z0-9]{8}$/);
  assert.equal(t.open().p, dir + "open-" + t.r.writer + ".json.gz");
  assert.equal(t.open().data.path, path);
});

for (const trigger of ["64 KiB gzip", "five minutes", "pagehide", "seal()"]) {
  await row(trigger + " seals exactly once and clears the open file", async () => {
    const t = setup({ initial: [envelope(1)] });
    await t.r.flush();
    if (trigger === "64 KiB gzip") {
      t.history.add(envelope(2, noise(60000)));
      await t.env.advance(0);
      assert.equal(t.sealed().length, 0);
      t.history.add(envelope(3, noise(10000)));
      await t.env.advance(0);
    } else if (trigger === "five minutes") {
      await t.env.advance(299999);
      assert.equal(t.sealed().length, 0);
      await t.env.advance(1);
    } else if (trigger === "pagehide") await t.env.events.get("pagehide")();
    else await t.r.seal();
    const files = t.sealed();
    assert.equal(files.length, 1);
    assert.equal(files[0].data.envs.length, t.history.patches().length);
    assert.deepEqual(t.open().data.envs, []);
    await t.r.seal();
    assert.equal(t.sealed().length, 1);
  });
}

function chain(files, writer, project_id) {
  let prev = null;
  for (const [seq, { p, bytes, data }] of files.entries()) {
    const from = data.envs[0].wall, to = data.envs.at(-1).wall;
    assert.equal(p, dir + "seg-" + from + "-" + writer + "-" + seq + ".json.gz");
    assert.deepEqual(data, { format: "sagebrush-history-segment", v: 1, project_id, path, writer, seq, prev, from, to, envs: data.envs });
    prev = sha(bytes);
  }
}
await row("sealed schema, seq 0/1/2 and prev of the exact gzip bytes", async () => {
  const t = setup();
  for (let i = 0; i < 3; i++) { t.history.add(envelope(2 * i), envelope(2 * i + 1)); await t.r.seal(); }
  assert.equal(t.sealed().length, 3);
  chain(t.sealed(), t.r.writer, t.session.projectId);
});
await row("two writers with overlapping histories: independent chains and one copy per id", async () => {
  const t = setup(), other = historyOf(), b = t.make(other);
  assert.notEqual(t.r.writer, b.writer);
  for (let i = 0; i < 4; i += 2) {
    t.history.add(envelope(i));
    other.add(envelope(i), envelope(i + 1));
    await Promise.all([t.r.seal(), b.seal()]);
  }
  for (const r of [t.r, b]) {
    const files = t.sealed().filter((f) => f.data.writer === r.writer);
    assert.equal(files.length, 2);
    chain(files, r.writer, t.session.projectId);
  }
  assert.deepEqual(t.sealed().flatMap((f) => f.data.envs.map((e) => e.time)).sort(), ["id0", "id1", "id2", "id3"]);
});
await row("sealed names only ever see exclusive create", async () => {
  const t = setup({ initial: [envelope(0)] });
  await t.r.flush();
  await t.r.seal();
  await t.r.flush();
  assert.deepEqual(t.io.filter(({ p }) => p.startsWith(dir + "seg-")).map(({ verb }) => verb), ["create"]);
});
await row("version author and client time, journal unchanged, source unchanged", async () => {
  const source = [envelope(0), { ...envelope(1), meta: { journal: true } }];
  const before = structuredClone(source);
  const t = setup({ initial: source });
  await t.r.seal();
  assert.deepEqual(t.sealed()[0].data.envs, [
    { ...before[0], author: { account_id: "a", name: "A" }, at: before[0].wall }, before[1],
  ]);
  assert.deepEqual(source, before);
});
for (const state of ["readOnly", "refused", "missing", "caps.write false"]) {
  await row(state + " makes no project calls", async () => {
    const t = setup({ write: state !== "caps.write false", store: { state }, initial: [envelope(0)] });
    await t.r.flush(); await t.r.seal(); await t.env.advance(300000);
    assert.deepEqual(t.calls, {});
  });
}
await row("ENTRY_WRITES off: no recorder or project writes even with a writable session", async () => {
  const f = fakeSession(), env = clock(), history = historyOf(envelope(0));
  const store = new CocalcProjectStore({ ...f, env, path, writes: ENTRY_WRITES });
  store.attachHistory(Promise.resolve(history));
  await store.sealHistory(); await env.advance(300000);
  assert.equal(history.listeners.size, 0);
  assert.deepEqual(f.calls, {});
});
for (const code of ["ENOSPC", "EDQUOT", "DISK_FULL"]) {
  await row(code + ": notice, next flush retries the same ids", async () => {
    const t = setup({ initial: [envelope(0)] });
    t.fail(code, { verbs: ["create"] });
    await t.r.flush();
    assert.equal(t.r.notice, "Edit history isn't being saved to the project: disk full");
    assert.equal(t.disk.size, 0);
    await t.r.flush();
    assert.equal(t.r.notice, null);
    assert.equal(t.open().data.envs.length, 1);
  });
}
await row("a failed explicit seal stays due until the next flush", async () => {
  const t = setup({ initial: [envelope(0)] });
  await t.r.flush();
  t.fail("EDQUOT", { verbs: ["create"] });
  await t.r.seal();
  assert.ok(t.r.notice);
  await t.r.flush();
  assert.equal(t.sealed().length, 1);
  assert.equal(t.r.notice, null);
});
await row("a changed open file is never overwritten on conflict", async () => {
  const t = setup({ initial: [envelope(0)] });
  await t.r.flush();
  const name = t.open().p;
  t.touch(name, "outside");
  t.history.add(envelope(1));
  await t.r.flush();
  assert.ok(t.r.notice);
  assert.equal(new TextDecoder().decode(t.disk.get(name).bytes), "outside");
});
await row("cleanup CAS fails after seal: retry cleanup without another seal", async () => {
  const t = setup({ initial: [envelope(0)] });
  await t.r.flush();
  t.fail("DISK_FULL", { verbs: ["writeIfUnchanged"] });
  await t.r.seal();
  assert.ok(t.r.notice);
  await t.r.flush();
  assert.equal(t.sealed().length, 1);
  assert.deepEqual(t.open().data.envs, []);
});
await row("an edit during a seal is the only one left in the open file", async () => {
  const t = setup({ initial: [envelope(0)] });
  await t.r.flush();
  const create = t.files.create;
  t.files.create = (...args) => { t.history.add(envelope(1)); return create(...args); };
  await t.r.seal();
  assert.deepEqual(t.sealed()[0].data.envs.map((e) => e.time), ["id0"]);
  assert.deepEqual(t.open().data.envs.map((e) => e.time), ["id1"]);
});
await row("lost seal reply: recognize the exact bytes before advancing the chain", async () => {
  const t = setup({ initial: [envelope(0)] });
  const create = t.files.create;
  t.files.create = async (...args) => {
    await create(...args);
    t.files.create = create;
    throw { code: "OFFLINE" };
  };
  await t.r.seal();
  t.history.add(envelope(1));
  await t.r.seal();
  assert.equal(t.sealed().length, 2);
  assert.deepEqual(t.sealed().flatMap((f) => f.data.envs.map((e) => e.time)), ["id0", "id1"]);
  chain(t.sealed(), t.r.writer, t.session.projectId);
});
await row("close removes timers, history and pagehide listeners and cancels queued work", async () => {
  const t = setup({ initial: [envelope(0)] });
  const work = t.r.seal();
  t.r.close(); await work;
  assert.equal(t.history.listeners.size + t.env.events.size + t.env.jobs.size, 0);
  assert.deepEqual(t.calls, {});
});
await row("a queued notebook save goes first", async () => {
  const store = { pending: {} }, t = setup({ initial: [envelope(0)], store });
  await t.r.flush();
  assert.deepEqual(t.calls, {});
  store.pending = null;
  await t.r.flush();
  assert.equal(t.open().data.envs.length, 1);
});
await row("a size seal deferred for a notebook write resumes when the save lands", async () => {
  const listeners = new Set();
  const store = { inflight: {}, onState(f) { listeners.add(f); return () => listeners.delete(f); } };
  const t = setup({ initial: [envelope(0, noise(70000))], store });
  await t.env.advance(0);
  assert.equal(t.disk.size, 0);
  store.inflight = null;
  for (const f of listeners) f();
  await t.env.advance(0);
  assert.equal(listeners.size, 0);
  assert.equal(t.sealed().length, 1);
});
const MiB = 1024 * 1024;
for (const gzip of [true, false]) {
  await row(gzip ? "split before 4 MiB compressed" : "split before 32 MiB unpacked", async () => {
    const patch = gzip ? noise(2200000) : "x".repeat(16 * MiB);
    const t = setup({ initial: [envelope(0, patch), envelope(1, patch)] });
    await t.r.seal();
    const files = t.sealed();
    assert.equal(files.length, 2);
    assert.deepEqual(files.map(({ data }) => data.envs[0].time), ["id0", "id1"]);
    assert.ok(files.every(({ bytes }) => bytes.length <= 4 * MiB && gunzipSync(bytes).length <= 32 * MiB));
  });
}
await row("an indivisible oversized envelope pauses without a partial file", async () => {
  const t = setup({ initial: [envelope(0, "α".repeat(16 * MiB))] });
  await t.r.seal();
  assert.match(t.r.notice, /segment limit/);
  assert.deepEqual(t.io, []);
});
for (const files of [true, false]) {
  await row(files ? "pause at 256 files" : "pause at 20 MiB", async () => {
    const t = setup({ initial: [envelope(0)] });
    if (files) for (let i = 0; i < 256; i++) t.touch(dir + i, "");
    else t.touch(dir + "other", new Uint8Array(20 * MiB));
    await t.r.flush(); await t.r.seal();
    assert.match(t.r.notice, /folder limit/);
    assert.deepEqual(t.io, []);
  });
}
await row("OFFLINE before create: resend the exact segment before batching the next edit", async () => {
  const t = setup({ initial: [envelope(0)] });
  await t.r.seal();
  const attempts = [], create = t.files.create;
  t.files.create = (p, bytes) => { attempts.push({ p, bytes }); return create(p, bytes); };
  t.history.add(envelope(1));
  t.fail("OFFLINE", { verbs: ["create"] });
  await t.r.seal();
  assert.equal(t.sealed().length, 1);
  assert.equal(t.r.seq, 1);
  assert.equal(t.r.prev, sha(t.sealed()[0].bytes));
  assert.deepEqual(t.r.fresh().map((e) => e.time), ["id1"]);
  t.history.add(envelope(2));
  await t.r.flush();
  assert.deepEqual(attempts[1], attempts[0]);
  assert.deepEqual(t.sealed().map((f) => f.data.envs.map((e) => e.time)), [["id0"], ["id1"], ["id2"]]);
  chain(t.sealed(), t.r.writer, t.session.projectId);
});

await row("history readiness has a deadline and unwritable sessions never wait", async () => {
  for (const mode of ["deadline", "lapsed", "read-only", "off"]) {
    const f = fakeSession(), env = clock();
    env.historyReadyMs = 17;
    const store = new CocalcProjectStore({ ...f, env, path, writes: mode !== "off" });
    store.attachHistory(new Promise(() => {}));
    if (mode === "lapsed") f.lapse("EXAM_MODE");
    if (mode === "read-only") f.session.caps.write = false;
    let result = null;
    store.sealHistory({ strict: true }).then(() => result = "done", (e) => result = e.code);
    await env.advance(0); await Promise.resolve();
    if (mode === "deadline") {
      assert.equal(result, null);
      await env.advance(17); await Promise.resolve();
      assert.equal(result, "HISTORY_UNSAVED");
    } else assert.equal(result, "done");
    assert.equal(env.jobs.size, 0);
    store.close();
  }
});

for (const mode of ["lapsed", "read-only"]) {
  await row("strict seal refuses unsealed history when " + mode, async () => {
    const f = fakeSession(), env = clock();
    const store = new CocalcProjectStore({ ...f, env, path, writes: true });
    store.attachHistory(Promise.resolve(historyOf(envelope(0))));
    await store.historyReady;
    if (mode === "lapsed") f.lapse("EXAM_MODE");
    else f.session.caps.write = false;
    await assert.rejects(store.sealHistory({ strict: true }), { code: "HISTORY_UNSAVED" });
    store.close();
    assert.deepEqual(f.calls, {});
    assert.equal(env.jobs.size, 0);
  });
}

for (const mode of ["strict seal", "retire"]) {
  await row(mode + " stops waiting for a hung create at the deadline", async () => {
    const f = fakeSession(), env = clock(), started = Promise.withResolvers();
    env.historySealMs = 19;
    f.files.create = () => { started.resolve(); return new Promise(() => {}); };
    const store = new CocalcProjectStore({ ...f, env, path, writes: true });
    const history = historyOf(envelope(0));
    store.attachHistory(Promise.resolve(history));
    await store.historyReady;
    await env.advance(0); // finish the size check before blocking the folder queue
    const r = store.recorder;
    let result;
    const work = mode === "strict seal" ? store.sealHistory({ strict: true }) : r.retire();
    work.then(() => result = "done", (e) => result = e.code);
    await started.promise;
    await env.advance(18);
    assert.equal(result, undefined);
    await env.advance(1); await Promise.resolve();
    assert.equal(result, mode === "strict seal" ? "HISTORY_UNSAVED" : "done");
    store.close();
    assert.ok(r.closed);
    assert.equal(history.listeners.size + env.jobs.size + env.events.size, 0);
  });
}

await row("retire gives up a stuck pending save and releases its listener", async () => {
  const listeners = new Set();
  const store = { pending: {}, onState(f) { listeners.add(f); return () => listeners.delete(f); } };
  const t = setup({ store, initial: [envelope(0)] });
  t.env.retireWaitMs = 25;
  let seals = 0;
  const seal = t.r.seal.bind(t.r);
  t.r.seal = () => { seals++; return seal(); };
  const done = t.r.retire();
  await t.env.advance(24);
  assert.equal(t.r.closed, false);
  await t.env.advance(1);
  await done;
  assert.ok(t.r.closed);
  assert.equal(seals, 0, "never queue a seal behind a pending notebook save");
  assert.equal(listeners.size + t.env.jobs.size + t.io.length, 0);
});

// Same project, separate file client and folder queue, as on reload or in another tab.
function reopen(t, history, files = { ...t.files }) {
  return new HistoryRecorder({ files, env: t.env, path, history,
    session: { ...t.session, account: { account_id: "b", name: "B" } } });
}
await row("fresh client skips both sealed and open ids and preserves authorship", async () => {
  const t = setup({ initial: [envelope(0)] });
  await t.r.seal();
  t.history.add(envelope(1)); await t.r.flush();
  const original = [...t.disk].map(([p, f]) => [p, sha(f.bytes)]);
  const b = reopen(t, historyOf(envelope(0), envelope(1), envelope(2)));
  await b.seal();
  assert.deepEqual([...t.disk].slice(0, 2).map(([p, f]) => [p, sha(f.bytes)]), original);
  assert.deepEqual([...t.sealed(), t.open()].flatMap((f) => f.data.envs.map((e) => [e.time, e.author.name])),
    [["id0", "A"], ["id2", "B"], ["id1", "A"]]);
  await reopen(t, historyOf(envelope(0), envelope(1), envelope(2))).seal();
  assert.equal(t.disk.size, 3);
});
await row("seed bounds version checks before sorting by mtime, keeping open and newest names", async () => {
  const t = setup(), checked = [], bytes = gzipSync("{}");
  const seg = (n) => dir + "seg-" + n + "-other-0.json.gz";
  for (let i = 0; i < 2000; i++) t.touch(seg(i), bytes);
  t.touch(dir + "open-other.json.gz", bytes);
  const versions = t.files.versions;
  t.files.versions = (paths) => { checked.push(...paths); return versions(paths); };
  await t.r.seed();
  assert.ok(checked.length >= 256 && checked.length <= 4 * 256, checked.length + " version checks");
  assert.ok(checked.includes(dir + "open-other.json.gz"));
  assert.ok(checked.includes(seg(1999)) && !checked.includes(seg(99)));
  assert.equal(t.calls.read, 256);
});
await row("seed newest first, skipping corrupt, oversized and unrelated files", async () => {
  const t = setup({ initial: [envelope(0)] });
  await t.r.seal();
  const first = t.sealed()[0], data = first.data;
  const put = (i, fields) => t.touch(dir + "seg-" + i + "-other-0.json.gz",
    gzipSync(JSON.stringify({ ...data, envs: [envelope(i)], ...fields })));
  put(1, { path: "other.ipynb" });
  put(2, { project_id: "elsewhere" });
  put(3, { padding: "x".repeat(32 * MiB) });
  t.touch(dir + "open-bad.json.gz", "bad");
  t.touch(dir + "open-large.json.gz", new Uint8Array(4 * MiB + 1));
  const reads = [];
  const b = reopen(t, historyOf(...[0, 1, 2, 3].map((i) => envelope(i))),
    { ...t.files, read(p) { reads.push(p); return t.files.read(p); } });
  await b.seal();
  assert.equal(reads.length, 5);
  assert.equal(reads[0], dir + "open-bad.json.gz");
  assert.equal(reads.at(-1), first.p);
  assert.deepEqual(t.sealed().at(-1).data.envs.map((e) => e.time), ["id1", "id2", "id3"]);
});
for (const [limit, count] of [["256 files", 256], ["20 MiB compressed", 5], ["64 MiB unpacked", 2]]) {
  await row("seed reads at most " + limit + " even with invalid files", async () => {
    const t = setup();
    const bytes = count === 256 ? gzipSync("{}") : count === 5 ? new Uint8Array(4 * MiB) :
      gzipSync(" ".repeat(32 * MiB - 2) + "{}");
    for (let i = 0; i <= count; i++) t.touch(dir + "open-" + i + ".json.gz", bytes);
    const b = reopen(t, historyOf(envelope(0)));
    await b.seal();
    assert.equal(t.calls.read, count);
    if (count !== 2) assert.match(b.notice, /folder limit/);
    else assert.equal(b.seq, 1);
  });
}
for (const compressed of [false, true]) {
  await row("seed rejects the file crossing " + (compressed ? "20 MiB compressed" : "64 MiB unpacked") + " and stops", async () => {
    const t = setup({ initial: [envelope(0)] });
    const crossing = dir + "open-crossing.json.gz";
    t.touch(dir + "open-older.json.gz", gzipSync("{}"));
    t.touch(crossing, await t.r.pack(t.r.fresh(), false));
    // Newer files leave too little room for this otherwise valid envelope.
    if (compressed) {
      for (let i = 0; i < 5; i++) t.touch(dir + "open-" + i + ".json.gz", new Uint8Array(4 * MiB - 1));
      // The file grew between versions and read.
      const versions = t.files.versions;
      t.files.versions = async (paths) => (await versions(paths)).map((v) => v.path === crossing ? { ...v, size: 1 } : v);
    } else {
      const bytes = gzipSync(" ".repeat(32 * MiB - 3) + "{}");
      for (let i = 0; i < 2; i++) t.touch(dir + "open-" + i + ".json.gz", bytes);
    }
    const reads = [], read = t.files.read;
    t.files.read = (p) => { reads.push(p); return read(p); };
    await t.r.seed();
    assert.equal(reads.length, compressed ? 6 : 3);
    assert.equal(reads.at(-1), crossing);
    assert.deepEqual(t.r.fresh().map((e) => e.time), ["id0"]);
  });
}
for (const count of [true, false]) {
  await row("concurrent creates recheck " + (count ? "256 files" : "20 MiB") + " and stop without deleting", async () => {
    const t = setup({ initial: [envelope(0)] });
    // Let both preflights pass. Both creates then land before either writer lists again.
    let release;
    const gate = new Promise((r) => { release = r; });
    const create = t.files.create;
    let n = 0;
    t.files.create = async (...args) => {
      if (++n === 2) release();
      await gate;
      return create(...args);
    };
    if (count) for (let i = 0; i < 255; i++) t.touch(dir + i, "");
    else {
      const size = (await t.r.pack(t.r.fresh(), true)).length;
      t.touch(dir + "other", new Uint8Array(20 * MiB - size - 32));
    }
    const b = reopen(t, historyOf(envelope(1)));
    await Promise.all([t.r.seal(), b.seal()]);
    assert.equal(t.disk.size, count ? 257 : 3);
    for (const r of [t.r, b]) assert.match(r.notice, /folder limit/);
    t.history.add(envelope(2));
    await t.r.seal();
    assert.equal(t.sealed().length, 2);
    assert.equal(t.io.length, 2);
  });
}
for (const lost of [false, true]) {
  await row(lost ? "lost create reply: stop at 257 on verification" : "post-create check accepts exactly 256 files", async () => {
    const t = setup({ initial: [envelope(0)] });
    for (let i = 0; i < 255; i++) t.touch(dir + i, "");
    if (lost) {
      const create = t.files.create;
      t.files.create = async (...args) => {
        await create(...args);
        t.files.create = create;
        t.touch(dir + "concurrent", "");
        throw { code: "OFFLINE" };
      };
    }
    await t.r.seal();
    if (lost) {
      assert.equal(t.r.seq, 0);
      await t.r.seal();
      assert.match(t.r.notice, /folder limit/);
    } else assert.equal(t.r.notice, null);
    assert.equal(t.r.seq, 1);
    assert.equal(t.disk.size, lost ? 257 : 256);
    t.disk.delete(dir + "0");
    t.disk.delete(dir + "1");
    t.history.add(envelope(1));
    await t.r.seal();
    assert.equal(t.sealed().length, lost ? 1 : 2);
  });
}
await row("retire (a switch): the open segment is sealed into the chain before the writer closes", async () => {
  const t = setup({ initial: [envelope(1)] });
  await t.env.advance(120000);
  assert.ok(t.open() && t.sealed().length === 0, "open segment written, nothing sealed yet");
  await t.r.retire();
  const sealed = t.sealed();
  assert.equal(sealed.length, 1);
  assert.deepEqual(sealed[0].data.envs.map((e) => e.time), ["id1"]);
  assert.equal(sealed[0].data.seq, 0);
});
await row("retire when the seal can't land: the next writer preserves the existing open ids", async () => {
  const t = setup({ initial: [envelope(1)] });
  await t.env.advance(120000);
  t.fail("OFFLINE", { verbs: ["create", "versions", "read"], times: 50 });
  await t.r.retire();
  assert.equal(t.sealed().length, 0, "nothing sealed while offline");
  t.fail("OFFLINE", { verbs: ["create"], times: 0 });
  const r2 = t.make(t.history);
  await r2.seal();
  const ids = t.sealed().flatMap((f) => f.data.envs.map((e) => e.time));
  assert.deepEqual(ids, []);
  assert.deepEqual(t.open().data.envs.map((e) => e.time), ["id1"]);
  r2.close();
});
console.log((checks - failed) + "/" + checks + " passed");
if (failed) process.exit(1);
