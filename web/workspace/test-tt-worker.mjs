// ci: web-runner order=403 runner=bun
// The TimeTravel panel with the native worker and the channel the pages use, including a delayed reply from a closed place.
//   bun web/workspace/test-tt-worker.mjs
import "./tt-on-suites.mjs";
import assert from "node:assert/strict";
import { createImmerDbCodec } from "patchflow";
import { Everywhere, sliderAt } from "../timetravel/everywhere";
import { answer, askOpen } from "./tt-ask";
import { envLine } from "./tt-history";
import { addTo, newId } from "./tt-logs";
import { Reader } from "./tt-reader";

const codec = createImmerDbCodec({ primaryKeys: ["type"], stringCols: ["text"] });
const ms = (i) => 1_700_000_000_000 + 1000 * i, id = (i) => ms(i).toString(36).padStart(11, "0") + "_one";
const doc = (i) => codec.fromString(i < 0 ? "" : JSON.stringify({ type: "text", text: "state " + i }));
const line = (i, parent = i - 1) => envLine({ time: id(i), wall: ms(i), parents: i ? [id(parent)] : [], userId: 0,
  patch: codec.makePatch(doc(parent), doc(i)), version: parent + 2 });
const versions = Array.from({ length: 20 }, (_, index) => ({ time: id(index), ms: ms(index), index }));
const log = newId(), part = async (n) => (await addTo(new Map(), log, versions.slice(0, n).map(({ index }) => line(index)))).write;
const files = await part(20);
const list = (m) => [...m].map(([name, b]) => ({ name, size: b.length, tag: name + b.length }));
function opened(parts, snaps = new Map()) {
  return { parts: list(parts), snaps: list(snaps), get: async (names) => new Map(names.map((n) => [n, parts.get(n) ?? snaps.get(n)])) };
}
const r = await Reader.open(opened(files), codec), snap = await r.snapshot();
r.close();
assert(snap?.bytes);
const snaps = new Map([[snap.name, snap.bytes]]);
const prefix = await Reader.open(opened(await part(10)), codec), older = await prefix.snapshot();
prefix.close();
assert(older?.bytes);
const late = (await addTo(new Map(), newId(), [line(10.5, 10)])).write;

const until = async (f) => {
  for (const start = Date.now(); !f(); ) {
    assert(Date.now() - start < 5000, "timed out waiting for " + f);
    await Bun.sleep(5);
  }
};
let failed = 0;
async function check(what, source, run, local = null, draw = () => {}) {
  let news, changes = 0;
  const place = answer({ id: "drive", ...source, watch(f) { news = f; return () => {}; } }, () => ({ path: "a", kind: "text" }));
  const panel = new Everywhere({ key: () => "key", kind: "text", local: () => local, doc: (l) => l[0].text, changed: () => { changes++; draw(panel); } });
  const refresh = async () => { const was = changes; news(null); await until(() => changes > was); };
  try { await run(panel, place, refresh); console.log("ok  ", what); }
  catch (e) { console.error("FAIL", what, e); failed++; }
  finally { panel.close(); place.off(); }
}
const loaded = (p) => until(() => p.looked);
const text = async (p, time) => { await until(() => p.docAt(time) !== undefined); return p.docAt(time); };
await check("the worker reads the list and a document", { read: async () => files }, async (p) => {
  await loaded(p);
  assert.deepEqual(p.versions().map((v) => v.time), versions.map((v) => v.time));
  assert.equal(await text(p, id(19)), "state 19");
});
await check("a seek resumes after the place evicts an unchanged listing", { open: async () => opened(files, snaps) }, async (p) => {
  await loaded(p);
  assert.equal(p.earlier, 19);
  for (let i = 0; i < 20; i++) await askOpen("other-" + i);
  assert.equal(p.goTo(3), null);
  let v;
  await until(() => (v = p.arrived()));
  assert.equal(v.time, id(3));
  assert.equal(await text(p, v.time), "state 3");
});
await check("an offline edit between 10 and 11 keeps 18 at position 19, before and after reading it",
  { open: async () => opened(new Map([...files, ...late]), snaps) }, async (p) => {
    await loaded(p);
    const v = p.goTo(19);
    assert.equal(v?.time, id(18));
    assert.equal(await text(p, v.time), "state 18");
    assert.equal(p.goTo(19)?.time, id(18));
  });
{
  // One browser recorded the same edit under a different id. It is inside the snapshot.
  const copy = envLine({ ...line(5.5, -1).at, parents: [], patch: codec.makePatch(doc(-1), doc(5)), meta: { elsewhere: true } });
  const both = new Map([...files, ...(await addTo(new Map(), newId(), [copy])).write]);
  const full = await Reader.open(opened(both), codec), s = await full.snapshot();
  full.close();
  assert(s?.bytes);
  const slider = {}, selected = [];
  let shown = null;
  const draw = (p) => {
    const v = sliderAt(slider, p.versions(), shown, p);
    if (!v) return;
    shown = { time: v.time, end: v.index === p.versions().length - 1 };
    selected.push(v.time);
  };
  await check("a seek waits for another browser's copy to collapse before selecting the version", {
    open: async () => opened(both, new Map([[s.name, s.bytes]])),
  }, async (p) => {
    await loaded(p);
    selected.length = 0;
    slider.value = "18";
    assert.equal(p.goTo(18), null);
    await until(() => slider.max === "19" && selected.length);
    assert.deepEqual([...new Set(selected)], [id(18)]);
    assert.equal(slider.value, "18");
    assert.equal(await text(p, id(18)), "state 18");
  }, null, draw);
  // A copy in a prefix shared by two snapshots changes the number of every later edit.
  const many = Array.from({ length: 2600 }, (_, i) => line(i)), copies = (await addTo(new Map(), newId(), [copy])).write;
  const snapshots = new Map();
  let parts;
  for (const count of [400, 800, 2600]) {
    parts = new Map([...(await addTo(new Map(), log, many.slice(0, count))).write, ...copies]);
    const reader = await Reader.open(opened(parts), codec), snapshot = await reader.snapshot();
    reader.close();
    assert(snapshot?.bytes);
    snapshots.set(snapshot.name, snapshot.bytes);
    if (count === 400) continue;
    shown = null;
    await check(`a copy before the preceding snapshot counts just once when seeking among ${count} edits`, {
      open: async () => opened(parts, snapshots),
    }, async (p) => {
      await loaded(p);
      assert(p.earlier > 600);
      selected.length = 0;
      slider.value = "600";
      assert.equal(p.goTo(600), null);
      await until(() => selected.length);
      assert.deepEqual([slider.value, slider.max, ...new Set(selected)], ["600", String(count - 1), id(600)]);
      assert.equal(await text(p, id(600)), "state 600");
    }, null, draw);
  }
}
{
  const many = Array.from({ length: 802 }, (_, i) => line(i)), snapshots = new Map();
  for (const count of [400, 800]) {
    const files = (await addTo(new Map(), log, many.slice(0, count))).write;
    const reader = await Reader.open(opened(files), codec), snapshot = await reader.snapshot();
    reader.close();
    snapshots.set(snapshot.name, snapshot.bytes);
  }
  const parts = (await addTo(new Map(), log, many)).write;
  const edits = [799.1, 799.2].map((i, index) => ({ time: id(i), ms: ms(799), index }));
  for (const copies of [true, false]) {
    const own = { versions: () => edits, metaOf: () => copies ? { elsewhere: true } : null,
      docAt: (t) => copies ? "state " + (t === id(799.1) ? 797 : 799) : "own edit " + t };
    await check(`one step back immediately shows the previous edit with two unsent ${copies ? "copies" : "edits"}`, {
      open: async () => opened(parts, snapshots),
    }, async (p) => {
      await loaded(p);
      const list = p.versions(), last = p.earlier + list.length - 1;
      const v = p.goTo(last - 1);
      assert.equal(v?.time, id(800));
      assert.equal(await text(p, v.time), "state 800");
      assert.equal(last, copies ? 801 : 803);
      assert.equal(p.goTo(last - 2)?.time, copies ? id(799) : id(799.2));
      assert(p.earlier > 0);
    }, own);
  }
}
{
  const many = Array.from({ length: 2600 }, (_, i) => line(i)), snapshots = new Map();
  let parts;
  for (const count of [400, 2600]) {
    parts = (await addTo(new Map(), log, many.slice(0, count))).write;
    const reader = await Reader.open(opened(parts), codec), snapshot = await reader.snapshot();
    reader.close();
    snapshots.set(snapshot.name, snapshot.bytes);
  }
  const copies = [450, 451, 452].map((i, index) => ({ time: id(i + .5), ms: ms(i), index }));
  const own = { versions: () => copies, metaOf: () => ({ elsewhere: true }),
    docAt: (t) => "state " + (450 + copies.findIndex(v => v.time === t)) };
  await check("unsent local copies in a long snapshot interval do not shift a seek", {
    open: async () => opened(parts, snapshots),
  }, async (p) => {
    await loaded(p);
    let v = p.goTo(800);
    if (!v) await until(() => (v = p.arrived()));
    assert.equal(await text(p, v.time), "state 800");
    assert.equal(p.earlier + p.versions().length, 2600);
    assert.equal(p.goTo(800)?.time, id(800));
  }, own);
}
{
  // The read to position 10 is still in flight when opening shared history asks for all of it.
  const listing = Promise.withResolvers(), page = Promise.withResolvers();
  let first = 15, reading, calls = 0;
  const own = { versions: () => versions.slice(first), docAt: (t) => "local " + t, earlier: () => first,
    back(n) {
      calls++;
      return reading ??= page.promise.then(() => { first = n; reading = null; });
    } };
  await check("a local page already on its way and a shared listing count the same edits once", {
    open: async () => { await listing.promise; return opened(files, snaps); },
  }, async (p, place, refresh) => {
    assert.equal(p.goTo(10), null);
    listing.resolve();
    await until(() => calls >= 2);
    page.resolve();
    await loaded(p);
    for (const step of ["first", "refresh"]) {
      const selected = p.arrived() ?? p.goTo(10);
      assert.deepEqual([p.earlier + p.versions().length, selected?.time, p.goTo(19)?.time], [20, id(10), id(19)], step);
      if (step === "first") await refresh();
    }
  }, own);
}
for (const [start, count] of [[0, 20], [0, 10], [15, 20]]) {
  let first = start;
  const own = { versions: () => versions.slice(first, count), docAt: (t) => "local " + t, earlier: () => first, back: async (n) => { first = n; } };
  await check(`local versions ${start}–${count - 1} and a shared snapshot count each version once`,
    { open: async () => opened(files, snaps) }, async (p) => {
      await loaded(p);
      const slider = {};
      sliderAt(slider, p.versions(), null, p);
      assert.deepEqual([slider.value, slider.max, p.goTo(19)?.time], ["19", "19", id(19)]);
      assert.equal(p.docAt(id(start)), "local " + id(start));
    }, own);
}
await check("a local copy of the last five versions reads only as far as the preceding snapshot",
  { open: async () => opened(files, new Map([...snaps, [older.name, older.bytes]])) }, async (p) => {
    await loaded(p);
    assert.deepEqual([p.earlier, p.versions().length, p.goTo(15)?.time], [9, 11, id(15)]);
  }, { versions: () => versions.slice(15), docAt: (t) => "local " + t });
for (const method of ["read", "open"]) {
  const resume = Promise.withResolvers();
  let began = false;
  await check(`a late ${method} reply after shut cannot reopen a place`, {
    [method]: async () => { began = true; await resume.promise; return method === "open" ? opened(files, snaps) : files; },
  }, async (p, place, refresh) => {
    await until(() => began);
    place.shut();
    resume.resolve();
    await loaded(p);
    assert.match(p.words, /aren't shown now/);
    assert.equal(p.versions().length, 0);
    await refresh();
    assert.equal(p.goTo(19)?.time, id(19));
  });
}
{
  let current = opened(files, snaps);
  await check("a confirmed deletion clears the list and cached document, keeping this browser's own version",
    { open: async () => current }, async (p, place, refresh) => {
      await loaded(p);
      assert.equal(await text(p, id(19)), "state 19");
      current = null;
      await refresh();
      assert.deepEqual([p.earlier, p.versions().map((v) => v.time), p.words], [0, [id(20)], ""]);
      assert.equal(p.docAt(id(19)), null);
      assert.equal(p.docAt(id(20)), "mine");
      current = opened(files, snaps);
      await refresh();
      assert.equal(await text(p, id(19)), "state 19");
    }, { versions: () => [{ time: id(20), ms: ms(20), index: 0 }], docAt: () => "mine" });
}
process.exit(failed ? 1 : 0);
