// ci: web-runner order=597 runner=bun
// The edit history published with a notebook ("Include edit history": history.js publishedHistory), and the share
// page's reading of one (readBundle with the player's bounds, replayHistory):
//   - its versions are the original's, in order, each at its own time, each notebook exactly docAt's;
//   - one anonymous writer: no original client id anywhere in it, in any field, payloads included;
//   - a cell whose text holds a writer's id, or looks like a patch id, is published as it is;
//   - read back within the bounds: a file that unpacks past the bound, a history past its count, or one holding
//     files is refused before anything of it is used; a well-formed one replays.
//   bun web/notebook/test-published-history.mjs
import { MemoryPatchStore } from "patchflow";
import { NO_VERSIONS, NotebookHistory, publishedHistory, publishedBundle, replayHistory, readBundle, checkPublishedHistory, PUBLISHED_HISTORY_LIMITS } from "./history.js";
import { BUNDLE } from "./bundle.js";

let checks = 0;
const fails = [];
const check = (ok, what) => { checks++; if (!ok) fails.push(what); };
const J = JSON.stringify;
const memHistory = (envs = []) => { const s = new MemoryPatchStore(envs); s.clear = async () => {}; return new NotebookHistory(s); };
const view = (d) => J({ mode: d.mode, cells: d.cells.map((c) => ({ id: c.id, type: c.type ?? "code", code: c.code })) });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const gzip = async (text) => new Uint8Array(await new Response(new Blob([text]).stream().pipeThrough(new CompressionStream("gzip"))).arrayBuffer());

// ---- an original history: two writers (two sessions over one store), several versions
const store = new MemoryPatchStore();
store.clear = async () => {};
const a = new NotebookHistory(store), b = new NotebookHistory(store);
await a.init();
const docs = [];
// (each edit made from the version before it, as a page records it)
const put = async (h, cells) => { const d = { mode: "python", cells }; h.record(d, docs.at(-1) ?? NO_VERSIONS); docs.push(d); await sleep(3); };
await put(a, [{ id: "c1", code: "x = 1" }]);
await b.init();
const ids = new Set((await store.loadInitial()).patches.map((e) => e.time.slice(12)));
await put(b, [{ id: "c1", code: "x = 1" }, { id: "c2", code: "y = 2" }]);
const writerIds = [...new Set((await store.loadInitial()).patches.map((e) => e.time.slice(12)))];
// (a cell holding a writer's own id, and a string shaped like a patch id: content, kept as it is)
const tricky = `s = "${writerIds[0]}"  # 0000mwf7ifcx_${writerIds[writerIds.length - 1]}`;
await put(a, [{ id: "c1", code: tricky }, { id: "c2", code: "y = 2" }]);
await put(a, [{ id: "c1", code: tricky }, { id: "c2", code: "y = 3" }, { id: "c3", code: "print(x, y)", type: "code" }]);
const orig = memHistory((await store.loadInitial()).patches);
await orig.init();
const ov = orig.versions().filter((v) => v.time);
check(writerIds.length >= 1 && ov.length === 4, `the original: ${ov.length} versions, writers ${J(writerIds)} (${J([...ids])})`);

// ---- published
const pub = await publishedHistory(orig);
check(pub.versions === ov.length, `published: as many versions as the original (${pub.versions} of ${ov.length})`);
const text = J(pub.envs);
check(writerIds.every((w) => !pub.envs.some((e) => e.time.includes(w) || J(e.parents ?? []).includes(w))), "no original writer id in any patch id or parent");
check(pub.envs.every((e) => e.time.slice(12) === "S000000000000000" && e.userId === undefined && e.source === undefined), "one anonymous writer, no provenance fields");
check(!pub.envs.some((e) => e.meta?.journal), "no execution journal");
const replay = replayHistory(pub.envs);
await replay.init();
const rv = replay.versions().filter((v) => v.time);
check(rv.length === ov.length && rv.every((v, i) => v.ms === ov[i].ms), `each version at its own time: ${J(rv.map((v) => v.ms))} vs ${J(ov.map((v) => v.ms))}`);
check(rv.every((v, i) => view(replay.docAt(v.time)) === view(orig.docAt(ov[i].time))), "each version's notebook exactly the original's");
check(replay.docAt(rv[2].time).cells[0].code === tricky, "a cell holding a writer's id, or a patch-id-like string, published as it is: " + J(replay.docAt(rv[2].time).cells[0].code));
// (outside that cell's own text, no writer's id anywhere in the file: not in a payload, not in any field. Every string
// in it is looked at, with where it sits: one holding a writer's id passes only as cell-content diff text (inside a
// patch, under a cell's "input"), and only as a piece of that cell's text, which the diff cuts wherever the old and new
// text share characters; a bare id anywhere else (a patch id, parents, meta, any other field) fails, even though the
// cell's text holds both ids whole. Object keys are looked at too: an id-bearing key passes nowhere)
const found = [];
const walk = (v, path) => {
  if (typeof v === "string") found.push({ s: v, path });
  else if (v && typeof v === "object") for (const [k, x] of Object.entries(v)) { if (!Array.isArray(v)) found.push({ s: k, path, key: true }); walk(x, [...path, k]); }
};
walk(pub.envs, []);
const inCellText = ({ s, path, key }) => !key && path[1] === "patch" && path.includes("input") && tricky.includes(s);
const stray = found.filter((f) => writerIds.some((w) => f.s.includes(w)) && !inCellText(f)).map((f) => f.path.join(".") + (f.key ? " key " : "=") + f.s);
check(found.some((f) => f.s.includes(writerIds[0])) && !stray.length, "outside that cell's text, no writer's id anywhere in the published history: " + J(stray.slice(0, 3)));

// ---- read back within the player's bounds
const LIMITS = PUBLISHED_HISTORY_LIMITS;
check(LIMITS.history === 5000 && LIMITS.unpacked === 32 * 2 ** 20 && LIMITS.blobs === 0 && Object.isFrozen(LIMITS), "the player's bounds: 32 MiB unpacked, 5,000 changes, no files");
const bundle = (history, extra = {}) => J({ format: BUNDLE, version: 1, notebook: { name: "t", mode: "python", cells: [] }, history, blobs: {}, ...extra });
const good = await readBundle(await gzip(bundle(pub.envs)), LIMITS);
check(good.history.length === pub.envs.length, "a well-formed history is read");
const refused = async (bytes, limits, re, what) => { try { await readBundle(bytes, limits); check(false, what + ": not refused"); } catch (e) { check(re.test(String(e?.message ?? e)), `${what}: refused (${String(e?.message ?? e).slice(0, 90)})`); } };
// (a bundle of a later format version is refused, not replayed as version 1; one without a version is version 1's)
await refused(await gzip(bundle(pub.envs, { version: 2 })), LIMITS, /of a version this page can't read \(2\)/, "a version-2 bundle");
await refused(await gzip(bundle(pub.envs, { version: "1" })), LIMITS, /of a version this page can't read/, "a bundle whose version is the text \"1\"");
{ const { version: _v, ...noVersion } = JSON.parse(bundle(pub.envs)); const b = await readBundle(await gzip(J(noVersion)), LIMITS); check(b.history.length === pub.envs.length, "a bundle without a version is read as version 1's"); }
// (a small gzip that unpacks past the bound: refused while unpacking, never all of it first)
await refused(await gzip(bundle(pub.envs) + " ".repeat(40 * 2 ** 20)), LIMITS, /at most 32 MiB unpacked/, "a file unpacking past 32 MiB");
await refused(await gzip(bundle(Array.from({ length: 60 }, () => pub.envs[0]))), { ...LIMITS, history: 50 }, /at most 50 changes/, "a history past its count");
await refused(await gzip(bundle(pub.envs, { blobs: { [ "a".repeat(64) ]: "AAAA" } })), LIMITS, /at most 0 files/, "a history holding files");
await refused(await gzip("not json at all"), LIMITS, /JSON|Unexpected|token/i, "a file that isn't a history");

// ---- well-formed before replay: malformed patches refused, saying which, before any is replayed
const malformed = (envs, re, what) => { try { checkPublishedHistory(envs); check(false, what + ": not refused"); } catch (e) { check(re.test(String(e?.message ?? e)), `${what}: refused (${String(e?.message ?? e).slice(0, 80)})`); } };
check(checkPublishedHistory(pub.envs) === pub.envs, "the published history is well formed");
malformed([...pub.envs, null], /change \d+: not an object/, "a null change");
malformed([{ ...pub.envs[0], time: "nope" }], /no patch id/, "a change without a patch id");
malformed([{ ...pub.envs[0], parents: Array.from({ length: 65 }, () => pub.envs[0].time) }], /its parents/, "a change with 65 parents");
malformed([{ ...pub.envs[0], parents: [{}] }], /its parents/, "a parent that isn't a patch id");
malformed([{ ...pub.envs[0], mergeParent: 7 }], /merge parent/, "a merge parent that isn't a patch id");
malformed({ length: 1 }, /not a history/, "not a list");
malformed([{ ...pub.envs[0], meta: { journal: true } }], /a journal change/, "a journal change (a published history is versions only)");
// (over 5,000 versions: refused while reading, so nothing of it ever reaches a replay: replayHistory is never called)
{
  let replayed = false;
  const watch = (envs) => { replayed = true; return replayHistory(envs); };
  const many = Array.from({ length: 5001 }, (_, i) => ({ ...pub.envs[0], time: String(i).padStart(11, "0") + "_S000000000000000", parents: [] }));
  try { const b = await readBundle(await gzip(bundle(many)), LIMITS); watch(checkPublishedHistory(b.history)); check(false, "5,001 versions: not refused"); }
  catch (e) { check(/at most 5000 changes/.test(String(e?.message ?? e)) && !replayed, `5,001 versions: refused before any replay (${String(e?.message ?? e).slice(0, 80)})`); }
}

// ---- two independent writers making the same edit from one version: TimeTravel shows both, and so does the published
// history, the second a version that changed nothing, at its own time
{
  const mk = (envs = []) => Object.assign(new MemoryPatchStore(envs), { clear: async () => {} });
  class Clocked extends NotebookHistory { sessionOptions() { return { ...super.sessionOptions(), clock: () => this.at }; } }
  const one = (code) => ({ mode: "python", cells: [{ id: "c1", code }] });
  const s0 = mk(), z = new Clocked(s0);
  await z.init();
  z.at = 1000;
  z.record(one("x = 0"), NO_VERSIONS);
  const p0 = (await s0.loadInitial()).patches;
  const sa = mk(p0.map((e) => ({ ...e }))), sb = mk(p0.map((e) => ({ ...e })));
  const wa = new Clocked(sa), wb = new Clocked(sb);
  await wa.init();
  await wb.init();
  wa.at = 5000;
  wa.record(one("x = 1"), one("x = 0"));
  wb.at = 6000;
  wb.record(one("x = 1"), one("x = 0"));
  const all = new Map();
  for (const st of [sa, sb]) for (const e of (await st.loadInitial()).patches) all.set(e.time, e);
  const o = memHistory([...all.values()]);
  await o.init();
  const ovs = o.versions().filter((v) => v.time);
  const p = await publishedHistory(o);
  const r = replayHistory(checkPublishedHistory(p.envs));
  await r.init();
  const rvs = r.versions().filter((v) => v.time);
  check(ovs.length === 3 && J(rvs.map((v) => v.ms)) === J(ovs.map((v) => v.ms)), `the same edit by two writers: both published, each at its own time (${J(rvs.map((v) => v.ms))} vs ${J(ovs.map((v) => v.ms))})`);
  check(rvs.every((v, i) => view(r.docAt(v.time)) === view(o.docAt(ovs[i].time))), "...each version's notebook the original's");
}

// ---- a version that changed nothing is kept only where that costs nothing: one in the same millisecond as the version
// before isn't (it would move the next edit a millisecond), and none is when keeping them would take the history past
// what the share page reads
{
  const mk = (envs = []) => Object.assign(new MemoryPatchStore(envs), { clear: async () => {} });
  class Clocked extends NotebookHistory { sessionOptions() { return { ...super.sessionOptions(), clock: () => this.at }; } }
  const one = (code) => ({ mode: "python", cells: [{ id: "c1", code }] });
  // (`before` versions x = 0, 1, ... from 1000 ms, then two writers' same edit x = done at msA and msB, then one more edit
  // by the first at msC if any)
  const twoWriters = async (before, msA, msB, msC) => {
    const s0 = mk(), z = new Clocked(s0);
    await z.init();
    let last = NO_VERSIONS;
    for (let i = 0; i < before; i++) { z.at = 1000 + i; const d = one(`x = ${i}`); z.record(d, last); last = d; }
    const p0 = (await s0.loadInitial()).patches;
    const sa = mk(p0.map((e) => ({ ...e }))), sb = mk(p0.map((e) => ({ ...e })));
    const wa = new Clocked(sa), wb = new Clocked(sb);
    await wa.init();
    await wb.init();
    wa.at = msA;
    wa.record(one("x = done"), last);
    wb.at = msB;
    wb.record(one("x = done"), last);
    if (msC !== undefined) { wa.at = msC; wa.record(one("x = after"), one("x = done")); }
    const all = new Map();
    for (const st of [sa, sb]) for (const e of (await st.loadInitial()).patches) all.set(e.time, e);
    const o = memHistory([...all.values()]);
    await o.init();
    const p = await publishedHistory(o);
    const r = replayHistory(checkPublishedHistory(p.envs));
    await r.init();
    return { o: o.versions().filter((v) => v.time), r, rv: r.versions().filter((v) => v.time), p, envsOrig: [...all.values()] };
  };
  const tie = await twoWriters(1, 5000, 5000, 5001);
  const at = (x, code) => x.rv.filter((v) => x.r.docAt(v.time).cells[0].code === code).map((v) => v.ms);
  check(J(tie.o.map((v) => v.ms)) === "[1000,5000,5000,5001]" && J(tie.rv.map((v) => v.ms)) === "[1000,5000,5001]" && J(at(tie, "x = after")) === "[5001]", `the same edit twice in one millisecond: published once, the next edit at its own time (${J(tie.rv.map((v) => v.ms))}, original ${J(tie.o.map((v) => v.ms))})`);
  // (and none when keeping it would take the bundle past the share page's unpacked bound: here a bound between the
  // bundle's size with it and without it)
  const pair = await twoWriters(1, 5000, 6000);
  const nbk = { name: "n", mode: "python", cells: [{ id: "c1", code: "x = done" }] };
  const orig = memHistory(pair.envsOrig);
  await orig.init();
  const big = await publishedBundle(orig, nbk), small = await publishedHistory(orig, { empties: false });
  const smallBytes = new TextEncoder().encode(JSON.stringify({ format: BUNDLE, version: 1, notebook: nbk, history: small.envs, blobs: {} })).length;
  const bigBytes = new TextEncoder().encode(big.json).length;
  const capped = await publishedBundle(orig, nbk, smallBytes);
  const back = await readBundle(await gzip(capped.json), { ...PUBLISHED_HISTORY_LIMITS, unpacked: smallBytes }).catch((e) => ({ history: [], refused: String(e?.message ?? e) }));
  check(big.versions === 3 && bigBytes > smallBytes && capped.versions === 2 && capped.json.length === smallBytes && back.history.length === 2, `past the bundle's bound, a version that changed nothing is left out: ${big.versions} versions in ${bigBytes} B, ${capped.versions} within ${smallBytes} B${back.refused ? `, refused: ${back.refused}` : ""}`);
  // (two writers' different edits in one millisecond, and one more edit a millisecond later: each published at its own
  // millisecond, the tied ones under two anonymous writer ids, in TimeTravel's order)
  {
    const two = (x, y) => ({ mode: "python", cells: [{ id: "c1", code: `x = ${x}; y = ${y}` }] });
    const s0 = mk(), z = new Clocked(s0);
    await z.init();
    z.at = 1000;
    z.record(two(0, 0), NO_VERSIONS);
    const p0 = (await s0.loadInitial()).patches;
    const sa = mk(p0.map((e) => ({ ...e }))), sb = mk(p0.map((e) => ({ ...e })));
    const wa = new Clocked(sa), wb = new Clocked(sb);
    await wa.init();
    await wb.init();
    wa.at = 5000;
    wa.record(two(1, 0), two(0, 0));
    wb.at = 5000;
    wb.record(two(0, 1), two(0, 0));
    wa.at = 5001;
    wa.record(two(2, 0), two(1, 0));
    const all = new Map();
    for (const st of [sa, sb]) for (const e of (await st.loadInitial()).patches) all.set(e.time, e);
    const o = memHistory([...all.values()]);
    await o.init();
    const ovs = o.versions().filter((v) => v.time);
    const p = await publishedHistory(o);
    const r = replayHistory(checkPublishedHistory(p.envs));
    await r.init();
    const rvs = r.versions().filter((v) => v.time);
    check(J(ovs.map((v) => v.ms)) === "[1000,5000,5000,5001]" && J(rvs.map((v) => v.ms)) === J(ovs.map((v) => v.ms)), `two writers' edits in one millisecond: each at its own time (${J(rvs.map((v) => v.ms))} vs ${J(ovs.map((v) => v.ms))})`);
    check(rvs.length === ovs.length && rvs.every((v, i) => view(r.docAt(v.time)) === view(o.docAt(ovs[i].time))), "...each version's notebook the original's");
    check(J([...new Set(p.envs.map((e) => e.time.slice(12)))].sort()) === J(["S000000000000000", "S000000000000001"]) && !Object.keys(Object.fromEntries(all)).some((t) => J(p.envs).includes(t.slice(12))), "...under anonymous writer ids only");
  }
  const full = await twoWriters(PUBLISHED_HISTORY_LIMITS.history - 1, 9000, 9500);
  check(full.o.length === PUBLISHED_HISTORY_LIMITS.history + 1 && full.p.versions === PUBLISHED_HISTORY_LIMITS.history && full.rv.length === PUBLISHED_HISTORY_LIMITS.history, `at the share page's limit, a version that changed nothing is left out: ${full.p.versions} published of ${full.o.length}`);
}

console.log(fails.length ? `FAIL ${fails.length} of ${checks}:\n  ` + fails.join("\n  ") : `ok: ${checks} checks`);
process.exit(fails.length ? 1 : 0);
