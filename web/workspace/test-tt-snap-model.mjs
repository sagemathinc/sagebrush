// ci: web-runner order=403 runner=bun
// Every prefix of a history, read through snapshots and by replaying the logs from the beginning.
//   bun web/workspace/test-tt-snap-model.mjs [first seed] [count]
import "./tt-on-suites.mjs";
import assert from "node:assert/strict";
import { notebookCodec as codec } from "../notebook/history.js";
import { envLine, historyOf, linesFor, openHistory, valueAt } from "./tt-history";
import { TT, addTo, readLogs, unpack } from "./tt-logs";
import { Names, placed } from "./tt-names";
import { Reader } from "./tt-reader";
import { SNAP, newestFirst, parseSnap } from "./tt-snap";
import { parted } from "./tt-store";

const main = "1".repeat(32), other = "2".repeat(32);
function drive(tagged = true) {
  const logs = new Map(), snaps = new Map(), tags = new Map();
  let revision = 0;
  const list = (files) => [...files].map(([name, bytes]) => ({ name, size: bytes.length, tag: tags.get(name) ?? "" }));
  const open = (limit) => Reader.open({
    parts: list(logs), snaps: list(snaps),
    get: async (names) => new Map(names.map((n) => [n, logs.get(n) ?? snaps.get(n)])),
  }, codec, limit);
  return {
    logs, open,
    async send(lines, log = main) {
      const plan = await addTo(logs, log, lines);
      assert.deepEqual(plan.tooLong, []);
      for (const name of plan.remove) logs.delete(name);
      for (const [name, bytes] of plan.write) {
        logs.set(name, bytes);
        if (tagged) tags.set(name, String(++revision));
      }
    },
    async snap() {
      const r = await open();
      try {
        const s = await r.snapshot();
        if (!s?.bytes) return null;
        snaps.set(s.name, s.bytes);
        return parseSnap(s.name);
      } finally { r.close(); }
    },
    newest: () => newestFirst(list(snaps))[0].is,
  };
}

// Two browsers assigned a history at the same path. After one or more folder moves,
// the browser returning to the original name should still find the winning history.
async function folder() {
  const index = new Map(), h = "b".repeat(32), first = "original/work.ipynb";
  let head = 0, dir = "original";
  const write = async (x) => {
    for (const { folder, line } of await placed({ ...x, by: main, at: ++head, k: 0 })) {
      index.set(folder, [...(index.get(folder) ?? []), line]);
    }
  };
  await write({ h: "a".repeat(32), path: first });
  await write({ h, path: first });
  return async () => {
    const to = "folder" + head;
    await write({ move: dir, to });
    dir = to;
    const names = new Names(async (bucket) => index.get(bucket) ?? [], head);
    const path = dir + "/work.ipynb";
    assert.equal(await names.at(path), h);
    assert.deepEqual(await names.was(first), { h, path });
    assert.equal((await names.life(first, 2)).h, h);
  };
}

// Real notebook patches, with gaps in the clock for edits from an offline browser.
async function edits(n, { runs = [], from = [], clientId = "one", start = 0 } = {}) {
  let now = 1_700_000_000_000 + start;
  const s = await openHistory({ envs: from }, codec, { clientId, clock: () => now });
  try {
    return Array.from({ length: n }, (_, i) => {
      now += 1000;
      const run = runs.includes(i);
      const record = run ? { type: "run", id: "session:" + i, cell: "c", n: i, kind: "code", at: s.getHeads()[0] }
        : { type: "cell", id: "c", pos: 0, cell_type: "code", input: `print("${clientId}", ${i})` };
      return envLine(s.commit(s.getCommittedDocument().set(record), { meta: run ? { journal: true } : {} }));
    });
  } finally { s.close(); }
}
const withoutParent = async (all, i) => (await linesFor(historyOf(all, codec), [all[i].at], codec, 0, new Set([all[i - 1].at.time]))).lines;

// A reader that has reached the first version has to observe the same limit as readLogs,
// even when several pieces share a file, or each piece fits on its own.
async function limits(p) {
  const sizes = await Promise.all([...p.logs.values()].map(async (b) => (await unpack(b)).size));
  const total = sizes.reduce((a, b) => a + b);
  const read = async (limit) => {
    const r = await p.open(limit);
    try { while (await r.back()); await r.settle(); } finally { r.close(); }
  };
  await readLogs(p.logs, { unpacked: total });
  await read(total);
  await assert.rejects(readLogs(p.logs, { unpacked: total - 1 }), /too long/);
  await assert.rejects(read(total - 1), /too long/);
}

// Compare positions before asking for a document too. That request can itself fetch more history.
async function compare(p, position = 0) {
  const logs = await readLogs(p.logs), h = historyOf(parted(logs).versions, codec);
  const times = h.envs.filter((e) => !e.meta?.journal).map((e) => e.time);
  const r = await p.open(), s = await openHistory(h, codec);
  const check = (when) => {
    const list = r.list();
    assert.equal(r.earlier + list.length, times.length, `${when} count`);
    for (const [i, { env }] of list.entries()) {
      const time = times[r.earlier + i];
      assert.equal(env.time, time, `${when} position ${r.earlier + i}`);
      // Follow the actual parent links, even when historyOf had to use a saved document.
      let base = logs.lines.get("e " + time).at;
      while (base.parents?.length === 1) {
        const parent = logs.lines.get("e " + base.parents[0])?.at;
        if (!parent?.meta?.journal) break;
        base = parent;
      }
      assert.equal(r.base(time), base.parents?.length === 1 ? base.parents[0] : null, `${when} base of ${time}`);
    }
  };
  const doc = async (time) => assert.ok(valueAt(s, [time]).isEqual(await r.value(time)), `document at ${time}`);
  try {
    position %= times.length;
    if (r.short) await r.settle();
    if (h.whole) {
      check("open");
      while (r.more && r.earlier > position) { await r.back(position + 1); check("seek"); }
      await doc(times[position]);
      check("after document");
    }
    while (await r.back()) if (h.whole) check("back");
    await r.settle();
    assert.equal(r.earlier, 0);
    assert.equal(r.whole, h.whole, "complete after settling");
    check("settled");
    for (const time of times) await doc(time);
    return times.length;
  } finally { s.close(); r.close(); }
}

// Another browser branched from a run buried in a snapshot. Its later edit is readable
// by itself, but the preceding edit for comparison is known only by reading the run.
for (const runs of [[10], [10, 11, 12]]) {
  const p = drive(), a = await edits(20, { runs });
  await p.send(a);
  assert.ok(await p.snap());
  const b = await edits(1, { clientId: "other", start: 24000, from: a.slice(0, runs.at(-1) + 1).map((l) => l.at) });
  const sent = await linesFor(historyOf([...a, ...b], codec), [b[0].at], codec, null);
  assert.ok(sent.lines.some((l) => l.id.startsWith("v ")));
  await p.send(sent.lines, other);
  await compare(p, a.length - runs.length);
}
console.log("ok   an edit supplied whole after a hidden run compares with the edit before the run");

// Reduce the packing thresholds so even a short run crosses several piece boundaries.
// The order of delivery is independent of the notebook clock. An unsent edit might
// arrive by itself, or be followed by the whole document before it finally arrives.
async function model(seed) {
  let state = seed;
  const pick = (n) => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return Math.floor(n * (state / 2 ** 32));
  };
  Object.assign(TT, { tail: 450 + pick(600), fan: 3 + pick(3), most: 12_000 });
  SNAP.recent = 8;
  const p = drive(seed % 2 === 0), move = await folder(), pending = [], sent = [], trace = [];
  const all = await edits(90, { runs: Array.from({ length: 89 }, (_, i) => i + 1).filter(() => !pick(7)) });
  let next = 0, saved = 0;
  const step = async (name, lines, log = main) => {
    trace.push(name);
    await p.send(lines, log);
    const n = await compare(p, pick(next));
    const position = pick(n);
    if (!saved || pick(3)) {
      const s = await p.snap();
      if (s) {
        saved++;
        trace.push("snapshot");
        assert.equal(s.versions, n, "saved count");
        assert.equal(p.newest().versions, n, "newest after compaction");
        await compare(p, position);
      }
    }
    if (!pick(4)) await limits(p);
  };
  const batch = (size) => {
    const lines = all.slice(next, next + size);
    next += size;
    sent.push(...lines);
    return lines;
  };
  try {
    await step("first", batch(20));
    assert.ok(saved, "first snapshot");
    for (let k = 0; k < 12; k++) {
      if (!pick(5)) {
        trace.push("folder move");
        await move();
        await compare(p, pick(next));
      }
      const action = pick(6);
      if (action === 0) {
        const at = 1 + pick(15);
        const late = await edits(1 + pick(3), { clientId: "away" + k, start: 1000 * at - 500, from: all.slice(0, at).map((l) => l.at) });
        await step("offline at " + at, late, other);
      } else if (action === 1) {
        const l = sent[pick(sent.length)];
        await step("resend " + l.at.time, [l, ...batch(1 + pick(3))], pick(2) ? main : other);
      } else if (action === 2) {
        pending.push(all[next++]);
        const lines = pick(2) ? await withoutParent(all, next) : [all[next]];
        sent.push(all[next++]);
        await step(lines.length > 1 ? "whole document" : "child only", lines);
      } else if (action === 3 && pending.length) {
        await step("parent", pending.splice(pick(pending.length), 1));
      } else {
        const lines = batch(1 + pick(5));
        await step("append " + lines.length, lines);
      }
    }
    if (pending.length) await step("remaining parents", pending);
  } catch (e) {
    console.error(`seed ${seed}: ${trace.join(", ")}`);
    throw e;
  }
}
const first = Number(process.argv[2] ?? 1), many = Number(process.argv[3] ?? 6);
const tt = { ...TT }, snap = { ...SNAP };
try {
  for (let seed = first; seed < first + many; seed++) await model(seed);
  console.log(`ok   ${many} notebook histories read like a full replay after every write`);
} finally { Object.assign(TT, tt); Object.assign(SNAP, snap); }
