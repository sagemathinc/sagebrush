// ci: web-runner order=476 runner=bun
// bun web/cocalc/test-history-recorder.mjs
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { gunzipSync, gzipSync } from "node:zlib";
import { fakeSession } from "./fake-session.js";
import { HistoryRecorder, historyId, holdHistories, sealHistories } from "./history-recorder.js";
import { toIpynb } from "../notebook/ipynb.js";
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
  const env = clock();
  const f = fakeSession({ now: env.now, write, account: { account_id: "a", name: "A", extra: 1 } });
  const history = historyOf(...initial), io = [];
  for (const verb of ["create", "writeIfUnchanged"]) {
    const send = f.files[verb];
    f.files[verb] = (p, b, base) => { io.push({ verb, p, base: verb === "create" ? undefined : base }); return send(p, b, base); };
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

await row("#16381 waitForSave waits for a save queued behind another, through the gap between them", async () => {
  const listeners = new Set();
  const store = { pending: null, inflight: {}, queuedDoc: null, onState(f) { listeners.add(f); return () => listeners.delete(f); } };
  const notify = () => { for (const f of [...listeners]) f(); };
  const t = setup({ store, initial: [envelope(0)] });
  let settled = false;
  t.r.waitForSave(new Promise(() => {})).then(() => { settled = true; });
  store.queuedDoc = {}; // save B queued behind A (the notebook's queueSave -> noteQueued)
  store.inflight = null; notify(); // A lands; B hasn't started
  for (let i = 0; i < 3; i++) await Promise.resolve();
  assert.equal(settled, false);
  store.queuedDoc = null; store.pending = {}; notify(); // B starts
  for (let i = 0; i < 3; i++) await Promise.resolve();
  assert.equal(settled, false);
  store.pending = null; notify(); // B lands
  for (let i = 0; i < 3; i++) await Promise.resolve();
  assert.equal(settled, true);
});
await row("#16381 retire waits for a queued save before its final seal", async () => {
  const listeners = new Set();
  const store = { pending: null, inflight: null, queuedDoc: {}, onState(f) { listeners.add(f); return () => listeners.delete(f); } };
  const t = setup({ store, initial: [envelope(0)] });
  let seals = 0;
  const seal = t.r.seal.bind(t.r);
  t.r.seal = () => { seals++; return seal(); };
  const done = t.r.retire();
  await t.env.advance(10);
  assert.equal(seals, 0);
  store.queuedDoc = null; for (const f of [...listeners]) f();
  await done;
  assert.equal(seals, 1);
});
await row("#16381 a confirmed discard never seals ahead of a save still queued", async () => {
  const f = fakeSession(), env = clock();
  env.historyDiscardMs = 50;
  const store = new CocalcProjectStore({ ...f, env, path, writes: true });
  store.attachHistory(Promise.resolve(historyOf(envelope(0))));
  await store.historyReady;
  await env.advance(0);
  const r = store.recorder;
  let seals = 0;
  const seal = r.seal.bind(r);
  r.seal = () => { seals++; return seal(); };
  store.noteQueued({ name: "a", mode: "python", cells: [{ id: "c1", type: "code", code: "x = 1" }] }, store.stamp());
  assert.ok(store.queuedDoc != null);
  let done = false;
  store.sealHistory().then(() => { done = true; });
  await env.advance(49);
  assert.equal(seals, 0);
  await env.advance(1);
  for (let i = 0; i < 5; i++) await Promise.resolve();
  assert.equal(done, true);
  assert.equal(seals, 0);
  store.close();
});
// (the real store: a queued duplicate answered with nothing to send still tells its listeners, a Codex review)
await row("#16381 a queued save answered with nothing to send settles waitForSave", async () => {
  const f = fakeSession(), env = clock();
  const store = new CocalcProjectStore({ ...f, env, path, writes: true });
  store.attachHistory(Promise.resolve(historyOf(envelope(0))));
  await store.historyReady;
  await env.advance(0);
  const r = store.recorder;
  const doc = { name: "a", mode: "python", cells: [{ id: "c1", type: "code", code: "x = 1" }] };
  store.noteQueued(doc, store.stamp());
  let settled = false;
  r.waitForSave(new Promise(() => {})).then(() => { settled = true; });
  assert.equal(await store.save(doc), "saved");
  for (let i = 0; i < 5; i++) await Promise.resolve();
  assert.equal(store.queuedDoc, null);
  assert.equal(settled, true);
  store.close();
});
// (a disk conflict outstanding: the state stays the question's, and the queued duplicate's answer is still heard, so a
//  confirmed discard seals before it lets history go, a Codex review)
await row("#16381 a confirmed discard during a disk conflict seals once a queued duplicate is answered", async () => {
  const f = fakeSession(), env = clock();
  env.historyDiscardMs = 50;
  const store = new CocalcProjectStore({ ...f, env, path, writes: true });
  store.attachHistory(Promise.resolve(historyOf(envelope(0))));
  await store.historyReady;
  await env.advance(0);
  const r = store.recorder;
  let seals = 0;
  const seal = r.seal.bind(r);
  r.seal = () => { seals++; return seal(); };
  store.ask("diskChanged", "This file changed on disk.", { doc: null });
  const doc = { name: "a", mode: "python", cells: [{ id: "c1", type: "code", code: "x = 1" }] };
  store.noteQueued(doc, store.stamp());
  let done = false;
  const sealing = store.sealHistory().then(() => { done = true; });
  // (the discard is waiting on the queued save before it is answered)
  for (let i = 0; i < 10; i++) await Promise.resolve();
  await env.advance(10);
  assert.equal(seals, 0);
  assert.equal(await store.save(doc), "saved");
  assert.equal(store.state, "diskChanged");
  for (let i = 0; i < 10; i++) await Promise.resolve();
  assert.equal(seals, 1);
  await sealing; await r.queue.done;
  assert.equal(done, true);
  store.close();
});
// (the page's order: detachHistory, then the notebook's detach, whose flush queues the last edit behind a save still
//  out: the final seal waits for it, a Codex review)
await row("#16381 a switch seals after the edit the notebook's detach queues", async () => {
  const f = fakeSession(), env = clock();
  const store = new CocalcProjectStore({ ...f, env, path, writes: true });
  store.attachHistory(Promise.resolve(historyOf(envelope(0))));
  await store.historyReady;
  await env.advance(0);
  const r = store.recorder;
  let seals = 0;
  const seal = r.seal.bind(r);
  r.seal = () => { seals++; return seal(); };
  const doc = { name: "a", mode: "python", cells: [{ id: "c1", type: "code", code: "x = 1" }] };
  store.detachHistory();
  store.noteQueued(doc, store.stamp()); // (the notebook's detach: flush -> queueSave -> noteQueued)
  for (let i = 0; i < 5; i++) await Promise.resolve();
  await env.advance(10);
  assert.equal(seals, 0);
  await store.save(doc); // (the queued save, answered)
  for (let i = 0; i < 5; i++) await Promise.resolve();
  assert.equal(seals, 1);
  store.close();
});
// (the real store with its file open; `order` is what reached the project, a save or a segment, as each landed)
async function opened(...items) {
  const env = Object.assign(clock(), { hidden: () => false, onVisibility: () => () => {} });
  const docOf = (code) => ({ name: "lab: α", mode: "python", cells: [{ id: "c1", type: "code", code }] });
  const f = fakeSession({ now: env.now, files: { [path]: toIpynb(docOf("x = 0")) } }), order = [];
  const wire = { held: null }, { create, writeIfUnchanged } = f.files;
  f.files.create = async (p, b) => { const v = await create(p, b); if (p.startsWith(dir + "seg-")) order.push("segment"); return v; };
  f.files.writeIfUnchanged = async (p, b, base) => {
    if (p === path) await wire.held;
    const v = await writeIfUnchanged(p, b, base);
    if (p === path) order.push("save");
    return v;
  };
  const store = new CocalcProjectStore({ ...f, env, path, writes: true }), history = historyOf(...items);
  await store.load();
  store.attachHistory(Promise.resolve(history));
  await store.historyReady;
  await env.advance(0);
  const r = store.recorder;
  await r.queue.done;
  const ids = () => [...f.disk].filter(([p]) => p.startsWith(dir + "seg-")).map(([, { bytes }]) => JSON.parse(gunzipSync(bytes)).envs.map((e) => e.time));
  return { ...f, env, store, history, r, order, wire, docOf, ids };
}
// (the page's order: detachHistory, then the notebook's detach, whose flush makes the last edit's version and starts
//  its save, with no other out)
for (const sealed of [false, true]) await row("#18293 a switch within the autosave delay seals the last edit after its save" + (sealed ? ", all before it sealed" : ""), async () => {
  const t = await opened(envelope(0));
  if (sealed) await t.r.seal();
  t.order.length = 0;
  t.store.detachHistory();
  t.history.add(envelope(1)); t.store.markEdited(); // (the notebook's "change")
  const saved = t.store.save(t.docOf("x = 1"));
  await Promise.resolve(); await Promise.resolve();
  t.history.add(envelope(2)); // (after the switch: not this recorder's)
  assert.equal(await saved, "saved");
  await t.r.queue.done;
  assert.deepEqual(t.order, ["save", "segment"]);
  assert.deepEqual(t.ids(), sealed ? [["id0"], ["id1"]] : [["id0", "id1"]]);
  t.store.close();
});
// (waiting loses nothing: a seal takes several replies from the project, which a page that is going never gets, and the
//  history stays in this browser, where the next opening seals it)
for (const gone of [false, true]) await row("#18292 a pagehide seal waits for a queued save" + (gone ? "; the page gone, the next opening seals" : ""), async () => {
  const t = await opened(envelope(0)), held = Promise.withResolvers();
  t.wire.held = held.promise;
  t.store.markEdited();
  const first = t.store.save(t.docOf("x = 1"));
  t.store.markEdited(); t.store.noteQueued(t.docOf("x = 2"));
  t.store.sealHistory();
  await t.env.events.get("pagehide")();
  held.resolve(); await first;
  await t.env.advance(0); await t.r.queue.done;
  assert.ok(t.store.queuedDoc != null);
  assert.deepEqual(t.order, ["save"]);
  if (gone) {
    t.store.close();
    const next = new HistoryRecorder({ files: { ...t.files }, session: t.session, env: t.env, path, history: t.history });
    await next.seal(); next.close();
    assert.deepEqual(t.order, ["save", "segment"]);
  } else {
    const second = t.store.save(t.store.queuedDoc);
    await t.env.advance(5000); await second;
    await t.env.advance(0); await t.r.queue.done;
    assert.deepEqual(t.order, ["save", "save", "segment"]);
    t.store.close();
  }
  assert.deepEqual(t.ids(), [["id0"]]);
});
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
const minute = 60_000;
async function abandoned({ age = 11 * minute, asleep = false } = {}) {
  const t = setup();
  for (let i = 0; i < 2; i++) { t.history.add(envelope(i)); await t.r.seal(); }
  t.history.add(envelope(2), { ...envelope(3), meta: { journal: true } });
  await t.r.flush();
  if (asleep) t.env.jobs.clear();
  else t.r.close(); // no pagehide
  await t.env.advance(age);
  return t;
}
function checkIds(t, count) {
  const ids = [...t.disk.values()].flatMap(({ bytes }) => JSON.parse(gunzipSync(bytes)).envs.map((e) => e.time));
  assert.deepEqual(ids.sort(), Array.from({ length: count }, (_, i) => "id" + i).sort());
  assert.ok(t.io.every(({ verb, p }) => verb === "create" || p.startsWith(dir + "open-")));
}

await row("H-34: after its first successful write B continues A's chain and empties A's open file", async () => {
  const t = await abandoned(), a = t.open(), before = t.sealed();
  const b = reopen(t, historyOf(...t.history.patches(), envelope(4)));
  await t.env.advance(0); // seed and size check alone cannot seal an orphan
  t.fail("ENOSPC", { verbs: ["create"] });
  await b.flush();
  assert.equal(t.sealed().length, 2);
  assert.equal(sha(t.open().bytes), sha(a.bytes));
  await b.flush();
  assert.equal(b.notice, null);
  assert.equal(t.sealed().length, 3);
  const late = t.sealed()[2];
  assert.equal(late.p, dir + "seg-1700000000002-" + t.r.writer + "-2.json.gz");
  assert.deepEqual(late.data, { ...a.data, seq: 2, prev: sha(before[1].bytes),
    sealedLate: { by: b.writer, at: "2023-11-14T22:24:20Z" } });
  assert.deepEqual(t.open().data, { ...a.data, envs: [], from: null, to: null });
  assert.deepEqual(t.io.at(-1), { verb: "writeIfUnchanged", p: a.p, base: sha(a.bytes) });
  checkIds(t, 5);
});
await row("H-34: a third writer's higher-seq chain beside the orphan: the late seal continues the orphan's own chain", async () => {
  const t = await abandoned(), before = t.sealed(), other = "cccccccc";
  // (another writer's sealed segment, with a higher seq than A's tip, in the same folder)
  const c = gzipSync(JSON.stringify({ format: "sagebrush-history-segment", v: 1, project_id: t.session.projectId, path,
    writer: other, seq: 5, prev: null, from: 1700000000009, to: 1700000000009, envs: [envelope(9)] }));
  await t.files.create(dir + "seg-1700000000009-" + other + "-5.json.gz", c);
  const b = reopen(t, historyOf(...t.history.patches(), envelope(4)));
  await b.flush();
  const late = t.sealed().filter(({ data }) => data.sealedLate);
  assert.equal(late.length, 1);
  assert.equal(late[0].p, dir + "seg-1700000000002-" + t.r.writer + "-2.json.gz");
  assert.deepEqual([late[0].data.writer, late[0].data.seq, late[0].data.prev], [t.r.writer, 2, sha(before[1].bytes)]);
  assert.ok(t.sealed().every(({ data }) => data.writer !== other || data.seq === 5), "the other writer's chain untouched");
});
for (const [label, delta, seals] of [["exactly 10 minutes old: not sealed", 0n, 2], ["1 ns older than 10 minutes: sealed", -1n, 3]]) {
  await row("H-34: the age cutoff is strict, " + label, async () => {
    const t = await abandoned();
    // (the orphan's mtime set exactly, in ns: the fake's own stamps add a tick, so "10 minutes" is otherwise younger)
    t.disk.get(t.open().p).mtime_ns = BigInt(t.env.now() - 10 * minute) * 1_000_000n + delta;
    const b = reopen(t, historyOf(...t.history.patches(), envelope(4)));
    await b.flush();
    assert.equal(t.sealed().length, seals);
  });
}
for (const age of [9 * minute, 10 * minute, 10 * minute + 1]) {
  await row("H-34: strict age threshold at " + age + " ms, checked once", async () => {
    const t = await abandoned({ age });
    const b = reopen(t, historyOf(envelope(4)));
    await b.flush();
    assert.equal(t.sealed().length, age > 10 * minute ? 3 : 2);
    b.history.add(envelope(5));
    await t.env.advance(2 * minute);
    assert.equal(t.sealed().length, age > 10 * minute ? 3 : 2);
    checkIds(t, 6);
  });
}
await row("H-34: even a stale mtime cannot make this writer its own orphan", async () => {
  const t = setup({ initial: [envelope(0)] });
  const versions = t.files.versions;
  t.files.versions = async (paths) => (await versions(paths)).map((v) => ({ ...v, mtime_ns: "0" }));
  await t.r.flush();
  assert.equal(t.sealed().length, 0);
  assert.equal(t.io.length, 1);
  checkIds(t, 1);
});
await row("H-34: two independent sealers race at create, one EEXIST and one cleanup", async () => {
  const t = await abandoned(), gate = Promise.withResolvers(), attempts = [];
  const snapshots = Promise.withResolvers();
  let conflicts = 0, cleanups = 0, ready = 0;
  const tab = (i) => reopen(t, historyOf(envelope(i)), { ...t.files, async create(p, bytes) {
    if (!p.startsWith(dir + "seg-")) return t.files.create(p, bytes);
    attempts.push(p);
    if (attempts.length === 2) gate.resolve();
    await gate.promise;
    try { return await t.files.create(p, bytes); }
    catch (e) { if (e.code === "EEXIST") conflicts++; throw e; }
  }, async writeIfUnchanged(p, bytes, base) {
    if (!JSON.parse(gunzipSync(bytes)).envs.length) cleanups++;
    else {
      if (++ready === 2) snapshots.resolve();
      await snapshots.promise; // both observed the old mtime
    }
    return t.files.writeIfUnchanged(p, bytes, base);
  } });
  const b = tab(4), c = tab(5);
  await Promise.all([b.flush(), c.flush()]);
  assert.equal(conflicts, 1);
  assert.deepEqual(attempts, [t.sealed()[2].p, t.sealed()[2].p]);
  assert.equal(t.sealed().length, 3);
  assert.equal(b.notice ?? c.notice, null);
  assert.equal(cleanups, 1);
  checkIds(t, 6);
});
for (const mode of ["seal", "flush"]) {
  await row("H-34: waking writer re-reads the late seal after " + (mode === "seal" ? "EEXIST" : "CONFLICT"), async () => {
    const t = await abandoned({ asleep: true });
    await reopen(t, historyOf(envelope(4))).flush();
    const late = t.sealed()[2], reads = [], errors = [];
    const read = t.files.read, lists = t.calls.list;
    t.files.read = (p) => { reads.push(p); return read(p); };
    for (const verb of ["create", "writeIfUnchanged"]) {
      const send = t.files[verb];
      t.files[verb] = async (...args) => {
        try { return await send(...args); }
        catch (e) { errors.push(e.code); throw e; }
      };
    }
    if (mode === "flush") t.r.reset(); // resume without a seal deadline
    t.history.add(envelope(5));
    await t.r[mode]();
    assert.equal(t.r.notice, null);
    assert.deepEqual(errors, [mode === "seal" ? "EEXIST" : "CONFLICT"]);
    assert.ok(t.calls.list > lists && reads.includes(late.p));
    await t.r.seal();
    const next = t.sealed()[3];
    assert.equal(next.p, dir + "seg-1700000000005-" + t.r.writer + "-3.json.gz");
    assert.equal(next.data.prev, sha(late.bytes));
    assert.deepEqual(next.data.envs.map((e) => e.time), ["id5"]);
    assert.equal(t.r.hasUnsealed(), false);
    checkIds(t, 6);
  });
}
await row("H-34: the first open landed but its reply was lost before sleep", async () => {
  const t = setup({ initial: [envelope(0)] }), create = t.files.create;
  t.files.create = async (...args) => {
    await create(...args);
    t.files.create = create;
    throw { code: "OFFLINE" };
  };
  await t.r.flush();
  assert.ok(t.r.notice);
  t.env.jobs.clear();
  await t.env.advance(11 * minute);
  await reopen(t, historyOf(envelope(1))).flush();
  t.history.add(envelope(2));
  await t.r.seal();
  assert.equal(t.r.notice, null);
  assert.equal(t.sealed()[1].data.prev, sha(t.sealed()[0].bytes));
  checkIds(t, 3);
});
await row("H-34: a corrupt chain tip cannot be skipped to start a new chain", async () => {
  const t = await abandoned(), a = t.open();
  t.touch(t.sealed()[1].p, "bad");
  const b = reopen(t, historyOf(envelope(4)));
  const before = t.io.length;
  await b.flush();
  assert.match(b.notice, /history/i);
  assert.equal(t.io.length, before + 1);
  assert.equal(sha(t.open().bytes), sha(a.bytes));
});
await row("H-34: a concurrent flush before the seal wins without a notice", async () => {
  const t = await abandoned(), a = t.open();
  const changed = await t.r.pack([...a.data.envs, envelope(5)], false);
  let raced = false;
  const b = reopen(t, historyOf(envelope(4)), { ...t.files, writeIfUnchanged(p, bytes, base) {
    if (p === a.p && !raced) { raced = true; t.touch(p, changed); }
    return t.files.writeIfUnchanged(p, bytes, base);
  } });
  await b.flush();
  assert.ok(raced);
  assert.equal(t.sealed().length, 2);
  assert.equal(sha(t.open().bytes), sha(changed));
  assert.equal(b.notice, null);
  checkIds(t, 6);
});
await row("H-34: a flush during create keeps the appended ids for the waking writer", async () => {
  const t = await abandoned({ asleep: true });
  t.r.reset();
  const b = reopen(t, historyOf(envelope(4)), { ...t.files, async create(p, bytes) {
    if (p.startsWith(dir + "seg-")) {
      t.history.add(envelope(5));
      await t.r.flush();
    }
    return t.files.create(p, bytes);
  } });
  await b.flush();
  assert.equal(b.notice, null);
  assert.deepEqual(t.open().data.envs.map((e) => e.time), ["id5"]);
  checkIds(t, 6);
  await t.r.seal();
  assert.equal(t.r.notice, null);
  assert.equal(t.sealed()[3].data.prev, sha(t.sealed()[2].bytes));
  checkIds(t, 6);
});
await row("H-34: the late sealer finishes cleanup while the waking writer is clearing the same file", async () => {
  const t = await abandoned({ asleep: true }), a = t.open();
  const reached = Promise.withResolvers(), release = Promise.withResolvers();
  const b = reopen(t, historyOf(envelope(4)), { ...t.files, async create(p, bytes) {
    const result = await t.files.create(p, bytes);
    if (p.startsWith(dir + "seg-")) { reached.resolve(); await release.promise; }
    return result;
  } });
  const sealing = b.flush();
  await Promise.race([reached.promise, sealing]);
  assert.equal(t.sealed().length, 3);
  const write = t.files.writeIfUnchanged;
  t.files.writeIfUnchanged = async (...args) => {
    release.resolve();
    await sealing;
    return write(...args);
  };
  t.history.add(envelope(5));
  await t.r.seal();
  assert.equal(t.r.notice, null);
  assert.equal(b.notice, null);
  assert.equal(t.open().p, a.p);
  assert.deepEqual(t.open().data.envs, []);
  t.history.add(envelope(6));
  await t.r.flush();
  assert.equal(t.r.notice, null);
  checkIds(t, 7);
});
await row("H-34: failed cleanup is repaired on a later open without a second seal", async () => {
  const t = await abandoned();
  const b = reopen(t, historyOf(envelope(4)), { ...t.files, writeIfUnchanged(p, bytes, base) {
    if (!JSON.parse(gunzipSync(bytes)).envs.length) throw { code: "EDQUOT" };
    return t.files.writeIfUnchanged(p, bytes, base);
  } });
  await b.seal();
  assert.match(b.notice, /disk full/);
  assert.equal(t.sealed().length, 4);
  b.close();
  await t.env.advance(11 * minute);
  const c = reopen(t, historyOf(envelope(5)));
  await c.flush();
  assert.equal(c.notice, null);
  assert.equal(t.sealed().length, 4);
  assert.deepEqual(t.open().data.envs, []);
  checkIds(t, 6);
});
await row("H-34: a version stamp without an opaque token, numeric order across seq 9 and 10", async () => {
  const t = setup();
  for (let i = 10; i >= 0; i--) { t.history.add(envelope(i)); await t.r.seal(); }
  t.history.add(envelope(11)); await t.r.flush();
  t.r.close();
  await t.env.advance(11 * minute);
  const b = reopen(t, historyOf(envelope(12)), { ...t.files, async versions(paths) {
    return (await t.files.versions(paths)).map(({ version, ...stamp }) => stamp);
  } });
  await b.flush();
  assert.equal(t.sealed()[11].data.seq, 11);
  assert.equal(t.sealed()[11].data.prev, sha(t.sealed()[10].bytes));
  checkIds(t, 13);
});
await row("H-34: oldest eight only, starting at seq zero, even after another write", async () => {
  const t = setup();
  const writers = [];
  for (let i = 0; i < 10; i++) {
    const writer = String(10 - i).padStart(8, "0");
    writers.push(writer);
    const from = envelope(i).wall;
    t.touch(dir + "open-" + writer + ".json.gz", gzipSync(JSON.stringify({
      format: "sagebrush-history-segment", v: 1, path, writer, project_id: t.session.projectId,
      from, to: from, envs: [envelope(i)],
    })));
  }
  t.r.close();
  await t.env.advance(11 * minute);
  const b = reopen(t, historyOf(envelope(10)));
  await b.flush();
  b.history.add(envelope(11)); await b.flush();
  assert.deepEqual(t.sealed().map(({ data }) => [data.writer, data.seq, data.prev]),
    writers.slice(0, 8).map((w) => [w, 0, null]));
  checkIds(t, 12);
});
for (const bad of ["gzip", "JSON", "compressed limit", "unpacked limit"]) {
  await row("H-34: bad orphan left untouched with notice for " + bad, async () => {
    const t = setup(), p = dir + "open-deadbeef.json.gz";
    const bytes = bad === "gzip" ? Buffer.from("bad") : bad === "JSON" ? gzipSync("{") :
      bad === "compressed limit" ? new Uint8Array(4 * MiB + 1) : gzipSync(" ".repeat(32 * MiB) + "{}");
    t.touch(p, bytes);
    await t.env.advance(11 * minute);
    const b = reopen(t, historyOf(envelope(0)));
    const notices = [];
    b.onNotice = (message) => notices.push(message);
    await b.seal();
    assert.match(b.notice, /history/i);
    assert.deepEqual(notices, [b.notice]);
    assert.equal(t.disk.get(p).bytes, bytes);
    assert.equal(t.io.length, 1);
  });
}
for (const code of ["ENOSPC", "EDQUOT"]) {
  await row("H-34: " + code + " on late create leaves the original envelopes", async () => {
    const t = await abandoned(), a = t.open();
    const b = reopen(t, historyOf(envelope(4)), { ...t.files, create(p, bytes) {
      if (p.startsWith(dir + "seg-")) throw { code };
      return t.files.create(p, bytes);
    } });
    await b.flush();
    assert.equal(b.notice, "Edit history isn't being saved to the project: disk full");
    assert.equal(sha(t.open().bytes), sha(a.bytes));
    checkIds(t, 5);
  });
}

// Recovery must leave one copy across all writers, with the digest of the
// actual preceding gzip file at every step, even after a retry.
function recovered(t, groups, count) {
  const mine = t.sealed().filter(({ data }) => data.writer === t.r.writer);
  assert.deepEqual(mine.map(({ data }) => data.envs.map((e) => e.time)), groups);
  const heads = new Map();
  for (const { data, bytes, p } of t.sealed()) {
    const last = heads.get(data.writer);
    assert.equal(data.seq, last ? last.seq + 1 : 0);
    assert.equal(data.prev, last?.digest ?? null);
    assert.ok(Number.isSafeInteger(data.from));
    assert.equal(p, dir + `seg-${data.from}-${data.writer}-${data.seq}.json.gz`);
    heads.set(data.writer, { seq: data.seq, digest: sha(bytes) });
  }
  assert.deepEqual(t.open().data.envs, []);
  checkIds(t, count);
}

async function sleepWriter(t) {
  t.env.jobs.clear();
  await t.env.advance(11 * minute);
  t.r.reset();
}

await row("H-34 1: two failed cleanups leave an open older than the tip", async () => {
  const t = setup({ initial: [envelope(0)] });
  await t.r.flush();
  t.fail("EDQUOT", { verbs: ["writeIfUnchanged"], times: 2 });
  await t.r.seal();
  t.history.add(envelope(1));
  await t.r.seal();
  assert.match(t.r.notice, /disk full/);
  t.r.close();
  await sleepWriter(t);
  const b = reopen(t, historyOf(envelope(2)));
  await b.seal();
  assert.equal(b.notice, null);
  recovered(t, [["id0"], ["id1"]], 3);
});

// A version from NotebookHistory with the optional wall time omitted.
const imported = { time: "000mxp1clhe_FECbkxcyRdmqounc", patch: [1, [{ type: "settings", kernel: "python3" }]],
  parents: [], userId: 0, version: 1, hash: "d1:1:8fea2b01f0634120" };
for (const [label, first, shared] of [
  ["2: shared client", envelope(0), true], ["3: imported version without wall", imported, false],
]) {
  await row("H-34 " + label + " after lost first open reply", async () => {
    const t = setup({ initial: [first] }), create = t.files.create;
    t.files.create = async (...args) => {
      await create(...args);
      t.files.create = create;
      throw { code: "OFFLINE" };
    };
    await t.r.flush();
    assert.ok(t.r.notice);
    const original = t.open().data.envs;
    await sleepWriter(t);
    const b = reopen(t, historyOf(envelope(2)), shared ? t.files : { ...t.files });
    await b.flush();
    t.history.add(envelope(1));
    await t.r.seal();
    assert.equal(t.r.notice, null);
    assert.deepEqual(t.sealed()[0].data.envs, original);
    assert.equal(t.sealed()[1].data.writer, t.r.writer);
    assert.equal(t.sealed()[1].data.prev, sha(t.sealed()[0].bytes));
    assert.equal(t.sealed()[1].data.seq, 1);
    assert.deepEqual(t.sealed()[1].data.envs.map((e) => e.time), ["id1"]);
    assert.deepEqual(t.open().data.envs, []);
    assert.equal(t.r.hasUnsealed(), false);
    assert.equal(t.sealed().length, 2);
    assert.deepEqual([...t.disk.values()].flatMap(({ bytes }) =>
      JSON.parse(gunzipSync(bytes)).envs.map((e) => e.time)).sort(), [first.time, "id1", "id2"].sort());
  });
}

for (const alone of [false, true]) {
  await row("H-34 4: undated journal " + (alone ? "sealed first" : "between versions"), async () => {
    const journal = { ...envelope(alone ? 0 : 1), meta: { journal: true } };
    delete journal.wall;
    const t = setup({ initial: alone ? [journal] : [envelope(0), journal] });
    if (alone) await t.r.seal();
    t.history.add(envelope(alone ? 1 : 2));
    await t.r.flush();
    const before = t.open().data.envs;
    assert.ok(!("wall" in journal));
    t.r.close();
    await sleepWriter(t);
    const b = reopen(t, historyOf(envelope(alone ? 2 : 3)));
    await b.seal();
    assert.equal(b.notice, null);
    assert.deepEqual(t.sealed().at(-1).data.envs, before);
    assert.equal(t.sealed().at(-1).data.seq, alone ? 1 : 0);
    recovered(t, alone ? [["id0"], ["id1"]] : [["id0", "id1", "id2"]], alone ? 3 : 4);
  });
}

// The earlier recorder wrote null range endpoints for an undated journal.
for (const sealed of [false, true]) {
  await row("H-34 4: legacy undated " + (sealed ? "segment" : "open"), async () => {
    const t = setup(), writer = t.r.writer, journal = { ...envelope(0), meta: { journal: true } };
    delete journal.wall;
    const data = { format: "sagebrush-history-segment", v: 1, path, writer, project_id: t.session.projectId };
    const put = (name, e, fields = {}) => t.touch(dir + name + ".json.gz", gzipSync(JSON.stringify({
      ...data, from: e.wall ?? null, to: e.wall ?? null, envs: [e], ...fields,
    })));
    if (sealed) put("seg-null-" + writer + "-0", journal, { seq: 0, prev: null });
    put("open-" + writer, sealed ? envelope(1) : journal);
    await sleepWriter(t);
    const b = reopen(t, historyOf(envelope(sealed ? 2 : 1)));
    await b.flush();
    assert.equal(b.notice, null);
    const last = t.sealed().at(-1);
    assert.equal(last.data.seq, sealed ? 1 : 0);
    assert.equal(last.data.prev, sealed ? sha(t.sealed()[0].bytes) : null);
    assert.equal(last.data.from, sealed ? envelope(1).wall : 1700000000000);
    assert.deepEqual(last.data.envs, [sealed ? envelope(1) : journal]);
    assert.deepEqual(t.open().data.envs, []);
    checkIds(t, sealed ? 3 : 2);
  });
}

// Suspend the append before dispatch. Let it land after validation and
// before the exclusive create. B can also stop just before its cleanup.
async function appendDuringSeal({ lost, hold, full } = {}) {
  const t = setup({ initial: [envelope(0)] });
  await t.r.flush();
  await sleepWriter(t);
  const ready = Promise.withResolvers(), send = Promise.withResolvers();
  const created = Promise.withResolvers(), release = Promise.withResolvers();
  const write = t.files.writeIfUnchanged;
  t.files.writeIfUnchanged = async (...args) => {
    t.files.writeIfUnchanged = write;
    ready.resolve();
    await send.promise;
    const result = await write(...args);
    if (lost) throw { code: "OFFLINE" };
    return result;
  };
  t.history.add(envelope(1));
  const append = t.r.flush();
  await Promise.race([ready.promise, append]);
  const b = reopen(t, historyOf(envelope(3)), { ...t.files, async create(p, bytes) {
    if (!p.startsWith(dir + "seg-")) return t.files.create(p, bytes);
    send.resolve();
    await append;
    const result = await t.files.create(p, bytes);
    created.resolve();
    if (hold) await release.promise;
    if (full) t.fail("EDQUOT", { verbs: ["writeIfUnchanged"] });
    return result;
  } });
  const sealing = b.flush();
  await (hold ? Promise.race([created.promise, sealing]) : sealing);
  assert.equal(t.sealed().length, 1);
  assert.equal(!!t.r.notice, !!lost);
  return { t, b, release, sealing };
}

await row("H-34 5: lost concurrent append reply retains the unsealed suffix", async () => {
  const { t } = await appendDuringSeal({ lost: true });
  assert.deepEqual(t.open().data.envs.map((e) => e.time), ["id1"]);
  t.history.add(envelope(2));
  await t.r.seal();
  assert.equal(t.r.notice, null);
  recovered(t, [["id0"], ["id1", "id2"]], 4);
});
for (const full of [false, true]) {
  await row(full ? "H-34 8: recover the suffix on the first open after failed trim" :
    "H-34 6: wake after two late seals", async () => {
    const { t, b } = await appendDuringSeal({ full });
    if (full) { assert.match(b.notice, /disk full/); t.r.close(); }
    b.close();
    await sleepWriter(t);
    const c = reopen(t, historyOf(envelope(2)));
    await c.flush();
    assert.equal(c.notice, null);
    recovered(t, [["id0"], ["id1"]], 4);
    const next = full ? c : t.r;
    next.history.add(envelope(4));
    await next.seal();
    assert.equal(next.notice, null);
    recovered(t, full ? [["id0"], ["id1"]] : [["id0"], ["id1"], ["id4"]], 5);
  });
}
await row("H-34 7: late trim wins the race with writer cleanup", async () => {
  const { t, b, release, sealing } = await appendDuringSeal({ hold: true });
  const write = t.files.writeIfUnchanged;
  t.files.writeIfUnchanged = async (...args) => {
    release.resolve();
    await sealing;
    return write(...args);
  };
  await t.r.seal();
  release.resolve();
  await sealing;
  assert.equal(b.notice, null);
  t.history.add(envelope(2));
  await t.r.seal();
  assert.equal(t.r.notice, null);
  recovered(t, [["id0"], ["id1"], ["id2"]], 4);
});

for (const step of ["versions", "validation", "create"]) {
  await row("H-34 9: notebook save interrupts orphan " + step, async () => {
    const t = await abandoned(), listeners = new Set();
    const store = { onState(f) { listeners.add(f); return () => listeners.delete(f); } };
    const b = reopen(t, historyOf(envelope(4)));
    b.store = store;
    const verb = step === "validation" ? "writeIfUnchanged" : step;
    b.files[verb] = async (...args) => {
      const result = await t.files[verb](...args);
      if (b.wrote && !store.pending) store.pending = {};
      return result;
    };
    await b.flush();
    assert.ok(store.pending);
    assert.equal(t.sealed().length, step === "create" ? 3 : 2);
    assert.equal(t.open().data.envs.length, 2);
    b.files[verb] = t.files[verb];
    store.pending = null;
    for (const f of listeners) f();
    b.history.add(envelope(5));
    await t.env.advance(6 * minute);
    assert.equal(b.notice, null);
    recovered(t, [["id0"], ["id1"], ["id2", "id3"]], 6);
  });
}

await row("H-34 10: refuse a changed late prefix even with the same id", async () => {
  const t = await abandoned({ asleep: true });
  await reopen(t, historyOf(envelope(4))).flush();
  const late = t.sealed()[2];
  late.data.envs[0].patch = "different";
  t.touch(late.p, gzipSync(JSON.stringify(late.data)));
  t.history.add(envelope(5));
  await t.r.seal();
  assert.match(t.r.notice, /history/i);
  assert.equal(t.r.hasUnsealed(), true);
  assert.equal(t.r.seq, 2);
  assert.equal(t.sealed().length, 3);
});

for (const late of [true, false]) {
  await row("H-34 11: reload reads the open after a concurrent " + (late ? "late" : "ordinary") + " seal", async () => {
    const t = setup({ initial: [envelope(0)] });
    await t.r.flush();
    await sleepWriter(t);
    const a = t.open().p, b = reopen(t, historyOf(envelope(1)));
    const c = reopen(t, historyOf(envelope(0), envelope(late ? 2 : 1)), { ...t.files, async read(p) {
      if (p === a) {
        if (late) await b.flush();
        else await t.r.seal();
      }
      return t.files.read(p);
    } });
    await c.seal();
    assert.equal(c.notice, null);
    recovered(t, [["id0"]], late ? 3 : 2);
  });
}

await row("H-34 1: one failed cleanup after a size split", async () => {
  const t = setup({ initial: [envelope(0)] });
  await t.r.flush();
  t.history.add(envelope(1, noise(2200000)), envelope(2, noise(2200000)));
  t.fail("EDQUOT", { verbs: ["writeIfUnchanged"] });
  await t.r.seal();
  assert.match(t.r.notice, /disk full/);
  t.r.close();
  await sleepWriter(t);
  await reopen(t, historyOf(envelope(3))).flush();
  recovered(t, [["id0"], ["id1"], ["id2"]], 4);
});

await row("H-34 5: offline before dispatch leaves the append fresh", async () => {
  const t = setup({ initial: [envelope(0)] });
  await t.r.flush();
  t.history.add(envelope(1));
  t.fail("OFFLINE", { verbs: ["writeIfUnchanged"] });
  await t.r.flush();
  assert.ok(t.r.notice);
  await sleepWriter(t);
  await reopen(t, historyOf(envelope(2))).flush();
  await t.r.seal();
  assert.equal(t.r.notice, null);
  recovered(t, [["id0"], ["id1"]], 3);
});

await row("H-34 9: an append during a paused cleanup survives the resumed trim", async () => {
  const t = setup({ initial: [envelope(0)] });
  await t.r.flush();
  await sleepWriter(t);
  const b = reopen(t, historyOf(envelope(2)));
  b.store = {};
  b.files.create = async (p, bytes) => {
    const result = await t.files.create(p, bytes);
    if (p.startsWith(dir + "seg-")) b.store.pending = {};
    return result;
  };
  await b.flush();
  assert.ok(b.store.pending);
  t.history.add(envelope(1));
  await t.r.flush();
  b.store.pending = null;
  await b.flush();
  assert.deepEqual(t.open().data.envs.map((e) => e.time), ["id1"]);
  await t.r.seal();
  recovered(t, [["id0"], ["id1"]], 3);
});

await row("H-34 10: refuse a changed open suffix with the same id", async () => {
  const { t } = await appendDuringSeal();
  const a = t.open();
  a.data.envs[0].patch = "different";
  t.touch(a.p, gzipSync(JSON.stringify(a.data)));
  await t.r.seal();
  assert.match(t.r.notice, /history/i);
  assert.equal(t.r.seq, 0);
  assert.deepEqual(t.open().data, a.data);
  assert.equal(t.sealed().length, 1);
});

await row("H-34: broken previous digest leaves the orphan untouched", async () => {
  const t = await abandoned(), a = t.open(), first = t.sealed()[0];
  t.touch(first.p, gzipSync(JSON.stringify({ ...first.data, prev: "broken" })));
  const b = reopen(t, historyOf(envelope(4)));
  await b.flush();
  assert.match(b.notice, /history/i);
  assert.equal(sha(t.open().bytes), sha(a.bytes));
  assert.equal(t.sealed().length, 2);
  checkIds(t, 5);
});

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
// (another tab's sign-out deletes this browser's history: holdHistories)
const holding = (t) => {
  const store = { env: t.env, recorder: t.r, historyReady: Promise.resolve(t.history), closed: false, path, sealHistory: () => t.r.seal() }, said = [];
  return { store, said, hold: () => { holdHistories(t.session, store, (saved) => said.push(saved)); } };
};
const real = async (done) => { for (let i = 0; i < 400 && !done(); i++) await new Promise((r) => setTimeout(r, 5)); return done(); };
await row("history held while a write is under way: the write goes on in the notebook's own folder", async () => {
  const t = setup({ initial: [envelope(1)] }), h = holding(t), { list } = t.files;
  t.touch("null/x", "x"); // (a project folder of that name)
  let release, at;
  const held = new Promise((r) => { release = r; }), reached = new Promise((r) => { at = r; });
  t.files.list = async (d) => { const e = await list(d); if (t.calls.mkdir) { at(); await held; } return e; };
  const seal = t.r.seal();
  await reached;
  h.hold();
  release(); await seal;
  assert.ok(await real(() => h.said.at(-1) === true));
  assert.deepEqual([...t.disk.keys()].filter((p) => /(seg|open)-/.test(p) && !p.startsWith(dir)), []);
  assert.deepEqual(t.sealed().flatMap((f) => f.data.envs.map((e) => e.time)), ["id1"]);
  h.store.closed = true;
});
await row("history held: another account's versions, found by an earlier sign-out here, are not waited for", async () => {
  const t = setup(), h = holding(t);
  const local = async () => [{ id: "cocalc:other.ipynb", envs: [{ time: "b", wall: 1 }], marks: [{ time: "b", owner: { project: t.session.projectId, account: "b" } }] }];
  await assert.rejects(sealHistories(t.session, h.store, { strict: true, files: t.files, local }), /kept by another account/);
  h.hold();
  assert.deepEqual(h.said, [true]);
  await assert.rejects(sealHistories(t.session, h.store, { strict: true, files: t.files, local }), /kept by another account/);
});
await row("history held and the project refusing it: tried again after 5 s, 10 s, 20 s …, at most a minute apart", async () => {
  const t = setup({ initial: [envelope(1)] }), h = holding(t), waits = [], { setTimeout: set } = t.env;
  t.env.setTimeout = (f, ms) => { if (ms >= 5000 && ms <= 60_000) waits.push(ms); return set.call(t.env, f, ms); };
  t.r.seal = t.r.flush = async () => {}; // (nothing lands)
  h.hold();
  for (let i = 0; i < 7; i++) { await real(() => waits.length > i); await t.env.advance(waits[i] ?? 0); }
  h.store.closed = true;
  assert.deepEqual(waits.slice(0, 6), [5000, 10_000, 20_000, 40_000, 60_000, 60_000]);
});
// (TimeTravel's Clear in another tab, as the browser tells of it)
const clearing = new BroadcastChannel("sagebrush-history");
const cleared = async (t) => {
  clearing.postMessage({ from: "another tab", id: historyId(t.session, path), clear: true });
  for (let i = 0; i < 200 && !t.r.cleared.size; i++) await new Promise((r) => setTimeout(r, 5));
  assert.ok(t.r.cleared.size, "told of the clearing");
};
const timesIn = (t) => [...t.sealed(), ...(t.open() ? [t.open()] : [])].flatMap((f) => f.data.envs.map((e) => e.time));
for (const how of ["seal", "flush"]) for (const [hold, empty] of [[false, false], [false, true], [true, false]]) {
  await row(`a history cleared while a ${how} of it is under way${hold ? ", its versions held" : empty ? ", and empty before the recorder is told" : ""}: none of it is written, and what comes later is`, async () => {
    const t = setup({ initial: [envelope(1), envelope(2)] }), list = t.files.list.bind(t.files);
    let go; const held = new Promise((r) => { go = r; }); let asked = 0;
    await t.r.queue.done;
    if (hold) t.r.hold();
    t.files.list = async (d) => { if (++asked === 2) await held; return list(d); };
    const saving = t.r[how]();
    for (let i = 0; i < 200 && asked < 2; i++) await new Promise((r) => setTimeout(r, 5));
    assert.equal(asked, 2);
    if (empty) t.history.patches().splice(0);
    await cleared(t); go(); await saving;
    assert.deepEqual(timesIn(t), []);
    await t.r.seal();
    assert.deepEqual(timesIn(t), []); // (…though its history still has them)
    if (hold) return;
    t.history.patches().splice(0);
    t.history.add(envelope(3));
    await t.r.seal();
    assert.deepEqual(timesIn(t), ["id3"]);
    assert.ok(!t.r.hasUnsealed());
  });
}
await row("a history cleared of which the project has a part already: that part is sealed as ever", async () => {
  const t = setup({ initial: [envelope(1)] });
  await t.r.flush();
  t.history.add(envelope(2));
  await cleared(t);
  await t.r.seal();
  assert.deepEqual(t.sealed().map((f) => f.data.envs.map((e) => e.time)), [["id1"]]);
  assert.ok(!t.r.hasUnsealed());
});
await row("a history cleared after a save that got no answer: it isn't sent again, and what comes later is saved", async () => {
  const t = setup({ initial: [envelope(1)] });
  t.fail("OFFLINE", { verbs: ["create"] });
  await t.r.seal();
  assert.ok(t.r.uncertain);
  await cleared(t);
  t.history.patches().splice(0);
  t.history.add(envelope(3));
  await t.r.seal(); // (at the first try: a sign-out asks for one)
  assert.deepEqual(timesIn(t), ["id3"]);
  assert.ok(!t.r.hasUnsealed());
});
for (const how of ["seal", "flush"]) for (const part of [false, true]) {
  await row(`a history cleared while a ${how} the project refused waits to be sent again${part ? ", with a part of it in the project" : ""}: it isn't, and what comes later is`, async () => {
    const t = setup({ initial: [envelope(1)] });
    if (part) { await t.r.flush(); t.history.add(envelope(2)); }
    const verb = part && how === "flush" ? "writeIfUnchanged" : "create", send = t.files[verb];
    // (as session.js does it: refused, a renewal, and asked whether it's still wanted)
    t.files[verb] = async (...args) => {
      t.files[verb] = send;
      await cleared(t);
      t.history.patches().splice(0);
      t.history.add(envelope(3));
      if (!args.at(-1).wanted()) throw { code: "OFFLINE" };
      return send(...args);
    };
    await t.r[how]();
    assert.deepEqual(timesIn(t), part ? ["id1", "id3"] : ["id3"]);
    await t.r.seal();
    assert.deepEqual(timesIn(t), part ? ["id1", "id3"] : ["id3"]);
    assert.ok(!t.r.hasUnsealed());
  });
}
await row("cleared twice in a row: a version made from the start of the first is forgotten too, though its time is later and its parent isn't known here", async () => {
  const at = (time, parents) => ({ ...envelope(1), time, parents }), t = setup({ initial: [at("id6", ["id3"]), at("id7", ["id6"])] });
  clearing.postMessage({ from: "another tab", id: historyId(t.session, path), clear: true, at: "id5" });
  for (let i = 0; i < 200 && !t.r.cleared.size; i++) await new Promise((r) => setTimeout(r, 5));
  t.history.add(at("id8", ["id5"]));
  await t.r.seal();
  assert.deepEqual(timesIn(t), ["id8"]);
});
clearing.close();
console.log((checks - failed) + "/" + checks + " passed");
if (failed) process.exit(1);
