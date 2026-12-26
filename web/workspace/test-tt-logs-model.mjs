// ci: web-runner order=402 runner=bun
// TimeTravel in every browser (tt-logs.ts, tt-names.ts, tt-history.ts): random runs against a model. Three browsers with
// clocks days apart edit, rename, copy, delete and put back notebooks, two tabs at once, offline for long; other programs
// change, move, copy, remove and put back older files in the drive; histories are linked and forgotten; a browser's storage is wiped or
// copied to another machine; files of the logs are lost or cut short. Then everybody syncs, and:
//   - every browser shows the same files, the same history of each, version by version;
//   - every word typed anywhere is in some version (except what was forgotten, or was nowhere any more);
//   - each file is what its history's last versions say; and another round of syncing writes nothing.
// The sync here is the plainest there can be (the whole drive at once, one commit after another): what the logs are asked
// for is what the real one will ask.
//   bun web/workspace/test-tt-logs-model.mjs [first seed] [count] [steps]
import { Session, MemoryPatchStore } from "patchflow";
import { notebookCodec as codec } from "../notebook/history.js";
import { TT, HISTORY_FOLDER, docFolder, placeOf, newId, sha256, readLogs, unsent, addTo, stillMine, canon } from "./tt-logs";
import { Names, placed, foundAgain, give, renameFolder, forget, numbered } from "./tt-names";
import { historyOf, openHistory, valueAt, stepTo, mergeEdits, linesFor, markLine, envLine, versionsOf, headsOf, upTo, VALUES } from "./tt-history";

const FIRST = Number(process.argv[2] ?? 1), COUNT = Number(process.argv[3] ?? 60), STEPS = Number(process.argv[4] ?? 60), BUDGET_MS = 55_000;
// (small, so that every run packs parts, sends whole documents and files of long texts)
Object.assign(TT, { tail: 700, fan: 2, most: 20_000, big: 400 });
Object.assign(VALUES, { every: 2500, times: 1 });
const rng = (seed) => () => { seed |= 0; seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
const enc = new TextEncoder(), dec = new TextDecoder();
const DAY = 86_400_000;

// ---- a notebook's file: its records, and an output, which no history has
const recordsOf = (d) => codec.toString(d).split("\n").filter(Boolean).map((l) => JSON.parse(l)).sort((a, b) => (canon(a) < canon(b) ? -1 : 1));
const fileOf = (doc, out) => JSON.stringify({ out, cells: recordsOf(doc) });
const docOf = (text) => codec.fromString(JSON.parse(text).cells.map((r) => JSON.stringify(r)).join("\n"));
const outOf = (text) => JSON.parse(text).out;
const shas = new Map();
const shaOf = async (text) => { let s = shas.get(text); if (!s) shas.set(text, (s = await sha256(text))); return s; };

/** The words typed that are in a text (whole ones: w1_1 isn't in "w1_10"; before one there may be the n of a line's end in JSON). */
const wordsOf = (text) => new Set(text.match(/w\d+_\d+/g));

if (wordsOf("w1_10").has("w1_1") || !wordsOf('"a\\nw1_1 b"').has("w1_1")) throw new Error("words aren't told apart");

const stats = { syncs: 0, merges: 0, conflicts: 0, outside: 0, moves: 0, versions: 0, words: 0, gaps: 0, aside: 0, runs: 0, packed: 0, bigs: 0, newLogs: 0, healed: 0 };

async function run(seed) {
  // (every name too: a seed is one run, always)
  const names = rng(seed ^ 0x5bd1e995);
  crypto.getRandomValues = (a) => { for (let i = 0; i < a.length; i++) a[i] = names() * 256; return a; };
  const r = rng(seed), int = (n) => Math.floor(r() * n), pick = (l) => l[int(l.length)], chance = (p) => r() < p;
  let now = 1_800_000_000_000, words = 0;
  const trouble = seed % 3 === 0; // (storage wiped or copied, log files lost: a third of the runs)
  const expected = new Set();
  const drive = { gen: 1, files: new Map(), old: [] }; // path -> text (the person's) or bytes (the logs')
  const isLog = (p) => p.startsWith(HISTORY_FOLDER + "/");
  const person = (m) => new Map([...m].filter(([p]) => !isLog(p)));
  // (a history's logs in the drive, read again only when a file of it changed)
  const cache = new Map();
  const read = async (files, dir) => {
    const l = logsOf(files, dir), c = cache.get(dir);
    if (c && c.files.size === l.size && [...l].every(([k, v]) => c.files.get(k) === v)) return c.read;
    const got = await readLogs(l);
    cache.set(dir, { files: l, read: got });
    return got;
  };
  const logsOf = (files, dir) => new Map([...files].filter(([p]) => p.startsWith(dir + "/")).map(([p, b]) => [p.slice(dir.length + 1), b]));
  const foldersOf = (files) => [...new Set([...files.keys()].map((p) => placeOf(p)?.folder).filter(Boolean))].sort();
  const isDoc = (dir) => dir.startsWith(HISTORY_FOLDER + "/doc/"), idOf = (dir) => dir.slice(-32);

  // `lines`: what it has of each folder of logs; `say`: what it says of names, not sent yet; `head`: the drive's commit it has
  // read; `at`: the one it last had the files of
  const browser = (i) => ({ i, log: newId(), skew: (i - 1) * 9 * DAY, tabs: ["tabA" + i + newId().slice(0, 8), "tabB" + i + newId().slice(0, 8)], files: new Map(), base: new Map(), baseAt: new Map(), lines: new Map(), say: [], mine: new Map(), since: new Map(), head: 0, at: 0 });
  let bs = [0, 1, 2].map(browser);
  const linesAt = (b, dir) => { let m = b.lines.get(dir); if (!m) b.lines.set(dir, (m = new Map())); return m; };
  const doc = (b, h) => linesAt(b, docFolder(h));
  const add = (m, ls) => { for (const l of ls) if (!m.has(l.id)) m.set(l.id, l); };
  const namesOf = (b) => new Names(async (dir) => b.lines.get(dir)?.values() ?? [], b.head, b.say);
  const holder = (b, path) => namesOf(b).at(path);
  const say = async (b, h, path, from) => void b.say.push(await give(namesOf(b), b.say, b.log, h, path, from));
  const histories = async (b) => { const out = [], n = namesOf(b); for (const dir of new Set([...b.lines.keys()].filter((d) => d.includes("/names/h/")))) for (const e of await n.page(dir.slice(-4).replace("/", ""))) out.push(e); return out.sort((x, y) => (x.h < y.h ? -1 : 1)); };
  // (each word typed, and the history it was typed into)
  const typedIn = new Map(), into = new Map(), lostInMerge = [];
  const word = () => { const w = `w${seed}_${++words}`; expected.add(w); typedIn.set(w, into.get("now")); return w; };

  // ---- a browser's own history of a file
  const historyAt = async (b, path) => { const id = await holder(b, path); return { id, h: historyOf(id ? doc(b, id).values() : [], codec) }; };
  // (the file as the history's last versions, a step made where it isn't: what opening TimeTravel, or an edit, does)
  async function known(b, path) {
    const text = b.files.get(path), now1 = docOf(text);
    let { id, h } = await historyAt(b, path);
    if (!id) await say(b, (id = newId()), path, b.copies?.get(path));
    const step = await stepTo(h, now1, codec, 1000, { outside: true });
    if (step) { add(doc(b, id), (await linesFor({ ...h, envs: [...h.envs, step] }, [step], codec, 0)).lines); stats.outside++; }
    // (which versions the file both sides had is, before anything is changed on top of it)
    if (b.base.get(path) === text && !b.baseAt.has(path)) { const s = await openHistory((await historyAt(b, path)).h, codec); b.baseAt.set(path, [...s.getHeads()].sort()); s.close(); }
    return id;
  }
  async function edit(b, path) {
    const id = await known(b, path), text = b.files.get(path);
    into.set("now", id);
    const change = (doc) => {
      const cells = doc.get({ type: "cell" }), k = r();
      if (k < 0.2 || !cells.length) return doc.set({ type: "cell", id: "c" + word(), pos: int(9), input: word() + "\n" + "x".repeat(chance(0.1) ? 500 : 3), cell_type: "code" });
      const c = pick(cells);
      if (k < 0.28 && cells.length > 1) return doc.delete({ type: "cell", id: c.id });
      if (k < 0.36) return doc.set({ type: "cell", id: c.id, pos: int(9) });
      const ls = c.input.split("\n");
      if (chance(0.5)) ls.splice(int(ls.length + 1), 0, word()); else { const j = int(ls.length); ls[j] = ls[j] + " " + word(); }
      return doc.set({ type: "cell", id: c.id, input: ls.join("\n") });
    };
    const h0 = (await historyAt(b, path)).h, two = chance(0.15), made = [];
    // (two tabs at once: each on what it saw)
    for (const tab of two ? b.tabs : [pick(b.tabs)]) {
      const s = await openHistory(h0, codec, { clientId: tab + words, clock: () => now + b.skew });
      const next = change(s.getCommittedDocument());
      if (!next.isEqual(s.getCommittedDocument())) made.push(s.commit(next));
      s.close();
    }
    add(doc(b, id), made.map(envLine));
    const h = (await historyAt(b, path)).h, s = await openHistory(h, codec), now1 = s.getCommittedDocument();
    s.close();
    b.files.set(path, fileOf(now1, chance(0.5) ? int(1e6) : outOf(text)));
    now += int(5000);
  }

  // ---- one sync: the drive as it is, both sides' changes, one commit
  async function sync(b, all = false) {
    stats.syncs++;
    const head = new Map(drive.files), theirs = person(head), out = new Map(), gone = new Set();
    // (whose history each file here had, before the drive's names are heard; and what isn't sent of names is said again after)
    const mineOf = new Map(), before = namesOf(b), known0 = new Set();
    for (const p of b.files.keys()) mineOf.set(p, await before.at(p));
    b.head = drive.gen;
    for (const dir of foldersOf(head)) add(linesAt(b, dir), (await read(head, dir)).lines.values());
    const inHead = new Names(async (dir) => (await read(head, dir)).lines.values(), drive.gen);
    // (forgotten: here too, and never sent)
    for (const e of await histories(b)) {
      if (!b.say.some((x) => x.h === e.h && x.path) || (await inHead.entry(e.h))) known0.add(e.h);
      if (e.forgotten) { b.lines.delete(docFolder(e.h)); for (const p of head.keys()) if (p.startsWith(docFolder(e.h) + "/")) gone.add(p); }
    }
    b.say = (await Promise.all(b.say.map(async (x) => ("path" in x && (await namesOf(b).entry(x.h))?.forgotten ? null : x)))).filter(Boolean);
    const dead = async (h) => !!(await namesOf(b).entry(h))?.forgotten;
    // (files removed by another program: whose histories lost them, by what they last had; and the files that are new)
    const has = (p) => theirs.has(p), lines0 = [];
    for (const [p, t] of b.base) if (!has(p)) {
      const h = await inHead.at(p);
      if (h) for (const { folder, line } of await placed({ lost: await shaOf(t), h, at: b.at })) { add(linesAt(b, folder), [line]); lines0.push(folder); }
    }
    const added = new Map();
    for (const [p, t] of theirs) if (!b.base.has(p) && !(await inHead.at(p))) added.set(p, await shaOf(t));
    const withLost = new Names(async (dir) => [...(await read(head, dir)).lines.values(), ...[...(b.lines.get(dir)?.values() ?? [])].filter((l) => l.id.startsWith("l "))], drive.gen);
    for (const f of await foundAgain(withLost, added, has)) {
      if ((await holder(b, f.path)) || (b.files.has(f.path) && b.files.get(f.path) !== theirs.get(f.path))) continue;
      const e = await namesOf(b).entry(f.h);
      if (e.path !== (await inHead.entry(f.h)).path) continue;
      stats.moves++;
      await say(b, f.h, f.path);
    }
    const dhOf = async (p) => { const h = await inHead.at(p); return h && !(await dead(h)) ? h : undefined; };
    // (a history begun here for a file that has one there by now: one, the drive's)
    const join = async (p) => {
      const m = mineOf.get(p), d = await dhOf(p);
      if (!m || !d || m === d || known0.has(m) || (await namesOf(b).entry(d))?.path !== p) return;
      add(doc(b, d), doc(b, m).values());
      into.set(m, d);
      b.lines.delete(docFolder(m));
      b.say = b.say.filter((x) => x.h !== m);
    };
    for (const p of new Set([...b.base.keys(), ...b.files.keys(), ...theirs.keys()])) {
      const was = b.base.get(p), mine = b.files.get(p), there = theirs.get(p);
      if (mine === there) { await join(p); continue; }
      if (mine === was) { await join(p); if (there === undefined) b.files.delete(p); else b.files.set(p, there); continue; }
      if (there === was) { await join(p); if (mine === undefined) out.set(p, null); else out.set(p, mine); continue; }
      if (there === undefined) { out.set(p, mine); continue; }
      if (mine === undefined) { b.files.set(p, there); continue; }
      // both changed it: by the history, if it's one
      const mh = mineOf.get(p), dh = await dhOf(p), one = was !== undefined && mh && (mh === dh || !known0.has(mh)), at = b.baseAt.get(p);
      let merged = null, lines = [], tookOut = "", why = !was ? "new on both sides" : mh && !at ? "base not known" : !mh ? "no history here" : !one ? "another history" : "";
      if (one && at) {
        // (the drive's versions of it; a file with none there was changed from what both sides had)
        const own0 = historyOf(doc(b, mh).values(), codec), d = dh ? historyOf((await read(head, docFolder(dh))).lines.values(), codec) : upTo(own0, at), step = await stepTo(d, docOf(there), codec, 1000, { outside: true });
        lines = [...(dh ? doc(b, dh).values() : []), ...doc(b, mh).values(), ...(step ? [envLine(step)] : [])];
        // (what is here since: the versions no log there has)
        const u = historyOf({ damaged: [], unread: [], ...(dh ? await read(head, docFolder(dh)) : {}), lines: new Map(lines.map((l) => [l.id, l])) }, codec), s = await openHistory(u, codec), all = u.envs.map((e) => e.time);
        const dt = new Set(d.envs.map((e) => e.time)), own = all.filter((t) => !dt.has(t) && t !== step?.time);
        const m = headsOf(s, own), th = step ? [step.time] : headsOf(s, all.filter((t) => dt.has(t)));
        // (a word that both sides had by their histories, and one of them then took out, isn't lost)
        const had = new Set(upTo(u, m).envs.map((e) => e.time)), from = valueAt(s, headsOf(s, upTo(u, th).envs.map((e) => e.time).filter((t) => had.has(t))));
        if (from) tookOut += canon(recordsOf(from));
        for (const e of u.envs) if (e.meta?.outside && e.parents.length) tookOut += canon(recordsOf(valueAt(s, e.parents)));
        s.close();
        if (own.length) merged = await mergeEdits(u, at, { at: m, doc: docOf(mine) }, { at: th, doc: docOf(there) }, codec);
        if (!merged) why = !u.whole ? "not whole" : !own.length ? "no version of it here" : "one place, or nothing in common";
      }
      if (merged) {
        stats.merges++;
        if (merged.both.length) stats.same = (stats.same ?? 0) + 1;
        add(doc(b, dh ?? mh), [...lines, ...merged.steps.map(envLine)]);
        await join(p);
        const text = fileOf(merged.doc, outOf(there));
        // (all that either typed since is in the file, whatever the other did to it; but what the drive had already, and
        //  another program then took out of its file, is out)
        const [w0, w1, w2] = [was, text, tookOut].map(wordsOf);
        for (const side of [mine, there]) for (const w of wordsOf(side)) if (!w0.has(w) && !w1.has(w) && !w2.has(w)) lostInMerge.push(w);
        b.files.set(p, text);
        out.set(p, text);
      } else {
        // (this one's own history goes with it; one both have stays with the drive's)
        stats.conflicts++;
        (stats.why ??= {})[why] = (stats.why[why] ?? 0) + 1;
        const q = p.replace(/\.ipynb$/, ` (conflict ${b.i} ${words}${int(1e6)}).ipynb`);
        if (mh && mh !== dh && !(await dead(mh)) && (await holder(b, p)) === mh) await say(b, mh, q); else await say(b, newId(), q, mh);
        if (dh && (await namesOf(b).entry(dh)).path === p && (await holder(b, p)) !== dh) await say(b, dh, p);
        b.files.set(q, mine);
        out.set(q, mine);
        b.files.set(p, there);
      }
    }
    if (!out.size && !all) { b.base = theirs; b.at = drive.gen; await agreed(b, theirs); return false; }
    for (const [p, t] of out) if (t === null) theirs.delete(p); else theirs.set(p, t);
    // each file sent says which versions it is
    for (const [p, t] of theirs) {
      const { id, h } = await historyAt(b, p);
      if (!id || (!out.has(p) && !all)) continue;
      const s = await openHistory(h, codec), at = [...s.getHeads()].sort(), v = valueAt(s, at);
      s.close();
      if (v?.isEqual(docOf(t))) add(doc(b, id), [markLine({ sha: await shaOf(t), at })]);
    }
    // (what is said of names, with this commit's number)
    const keep = b.lines, told = [];
    b.lines = new Map([...keep].map(([d, m]) => [d, new Map(m)]));
    b.head = drive.gen + 1;
    for (const x of numbered(b.say, b.head, b.log)) for (const { folder, line } of await placed(x)) { add(linesAt(b, folder), [line]); told.push(folder); }
    const w = new Map(), rm = new Set(gone), owns = new Map();
    for (const [dir, m] of b.lines) {
      // (a damaged part of its own log it writes anew: it has every line it ever wrote)
      const fs = logsOf(head, dir), got0 = await read(head, dir), fresh = unsent(m.values(), got0.lines), torn = got0.damaged.filter((n) => n.startsWith(b.log + "."));
      if (!fresh.length && !torn.length) continue;
      const again = fresh.filter((l) => b.sent?.has(dir + " " + l.id));
      stats.healed += again.length;
      if (again.length && !trouble) throw new Error(`sent again: ${again[0].id} in ${dir}`);
      if (!(await stillMine(fs, b.log, b.mine.get(dir) ?? new Map(), torn))) { b.lines = keep; b.head = drive.gen; return void anew(b); }
      stats.mended = (stats.mended ?? 0) + torn.length;
      let ls = fresh;
      if (isDoc(dir)) {
        const envs = fresh.filter((l) => l.id.startsWith("e ")).map((l) => l.at), rest = fresh.filter((l) => !l.id.startsWith("e "));
        const got = await linesFor(historyOf(m.values(), codec), envs, codec, b.since.has(dir) ? b.since.get(dir) : null);
        b.since.set(dir, got.since);
        ls = [...rest.filter((l) => !got.lines.some((x) => x.id === l.id)), ...got.lines];
        add(m, ls);
      }
      const plan = await addTo(fs, b.log, ls, torn);
      if (plan.tooLong.length) throw new Error("too long");
      const now1 = new Map(fs);
      for (const [n, x] of plan.write) { w.set(dir + "/" + n, x); now1.set(n, x); if (n.includes(".big.")) stats.bigs++; }
      for (const n of plan.remove) { rm.add(dir + "/" + n); now1.delete(n); stats.packed++; }
      const own = new Map();
      for (const [n, x] of now1) if (n.startsWith(b.log + ".")) own.set(n, await sha256(x));
      owns.set(dir, own);
      b.sent ??= new Set();
      for (const l of ls) b.sent.add(dir + " " + l.id);
    }
    for (const [d, own] of owns) b.mine.set(d, own);
    b.say = [];
    if (!out.size && !w.size && !rm.size) { b.base = theirs; b.at = drive.gen; await agreed(b, theirs); return false; }
    // (no log of this browser's is another's file)
    for (const p of w.keys()) if (!p.includes(".big.") && !p.includes("/" + b.log + ".")) throw new Error("wrote another's log");
    drive.gen++;
    for (const p of rm) drive.files.delete(p);
    for (const [p, x] of w) drive.files.set(p, x);
    for (const [p, t] of out) if (t === null) drive.files.delete(p); else drive.files.set(p, t);
    b.base = theirs;
    b.at = drive.gen;
    await agreed(b, theirs);
    return true;
  }
  // (which versions the files both sides have now are)
  async function agreed(b, files) {
    b.baseAt = new Map();
    for (const [p, t] of files) {
      const { h } = await historyAt(b, p), at = versionsOf(h, await shaOf(t));
      if (at) b.baseAt.set(p, at);
    }
  }
  const anew = (b) => { b.log = newId(); b.mine = new Map(); b.since = new Map(); stats.newLogs++; };

  // ---- the model's troubles: what is nowhere any more isn't asked for
  const everywhere = async () => {
    const all = [];
    for (const b of bs) for (const m of b.lines.values()) for (const l of m.values()) all.push(JSON.stringify(l.at));
    for (const d of foldersOf(drive.files)) for (const l of (await read(drive.files, d)).lines.values()) all.push(JSON.stringify(l.at));
    return wordsOf(all.join("\n"));
  };
  // (nor what is left in a file alone, its line lost: another program may delete that file)
  const forgive = async () => { const t = await everywhere(); for (const w of [...expected]) if (!t.has(w)) expected.delete(w); };

  const other = (t) => { const d = docOf(t), c = pick(d.get({ type: "cell" }) ?? []); return fileOf(c ? d.set({ type: "cell", id: c.id, input: c.input + "\nout" + ++words }) : d.set({ type: "cell", id: "o" + ++words, pos: 1, input: "out", cell_type: "code" }), int(1e6)); };
  const fresh = () => fileOf(codec.fromString("").set({ type: "settings", kernel: "python3" }).set({ type: "cell", id: "c0", pos: 0, input: "first" + ++words, cell_type: "code" }), 0);
  for (let i = 0; i < 2; i++) drive.files.set(`old${i}.ipynb`, fresh());
  drive.files.set("same1.ipynb", fresh());
  drive.files.set("same2.ipynb", drive.files.get("same1.ipynb"));
  for (const b of bs) await sync(b);

  for (let step = 0; step < STEPS; step++) {
    now += int(60_000);
    const b = pick(bs), mine = [...b.files.keys()].sort(), theirs = [...person(drive.files).keys()].sort(), k = int(100);
    if (k < 45) { if (mine.length) await edit(b, pick(mine)); }
    else if (k < 65) await sync(b);
    else if (k < 69) { const p = `d${int(3) ? "/" : ""}n${int(6)}.ipynb`; if (!b.files.has(p)) { b.files.set(p, fresh()); await say(b, newId(), p); } }
    else if (k < 73) { // renamed here
      const p = pick(mine), q = `r${int(8)}.ipynb`;
      if (p && !b.files.has(q)) {
        const h = await holder(b, p); if (h) await say(b, h, q);
        b.files.set(q, b.files.get(p)); b.files.delete(p);
      }
    }
    else if (k < 75) { const p = pick(mine); if (p && mine.length > 2) { (b.trash ??= []).push([p, b.files.get(p), await holder(b, p)]); b.files.delete(p); } }
    else if (k < 76) { const x = b.trash?.pop(); if (x && !b.files.has(x[0])) { b.files.set(x[0], x[1]); if (x[2] && (await namesOf(b).entry(x[2]))?.path && (await holder(b, x[0])) !== x[2]) await say(b, x[2], x[0]); } }
    else if (k < 78) { const p = pick(mine); if (p) b.files.set(`copy${int(1e6)}.ipynb`, b.files.get(p)); }
    // another program, in the drive
    else if (k < 85) { const p = pick(theirs); if (p) { drive.old.push(drive.files.get(p)); drive.files.set(p, other(drive.files.get(p))); } }
    else if (k < 88) { const p = pick(theirs), q = `moved${int(1e6)}.ipynb`; if (p) { drive.files.set(q, drive.files.get(p)); drive.files.delete(p); } }
    else if (k < 90) { const p = pick(theirs), q = `cp${int(1e6)}.ipynb`; if (p) drive.files.set(q, drive.files.get(p)); }
    else if (k < 91) { const p = pick(theirs); if (p && theirs.length > 2) { drive.old.push(drive.files.get(p)); drive.files.delete(p); } }
    else if (k < 93) { const p = pick(theirs); if (p && drive.old.length) { const t = pick(drive.old); drive.old.push(drive.files.get(p)); drive.files.set(p, t); } }
    else if (k < 94) { const h = pick((await histories(b)).filter((e) => !e.forgotten))?.h, p = pick(mine); if (h && p && (await holder(b, p)) !== h) await say(b, h, p); }
    else if (k < 95) {
      const h = pick((await histories(b)).filter((e) => !e.forgotten))?.h;
      // (what other browsers type into it until they hear of it goes too)
      if (h) { b.say.push(forget(b.say, b.log, h)); (bs.dead ??= new Set()).add(h); }
    }
    else if (k < 97 && !trouble) { // a folder renamed here
      const d = pick([...new Set(mine.filter((p) => p.includes("/")).map((p) => p.split("/")[0]))]), to = pick(["d", "e", "f"]);
      if (d && d !== to && !mine.some((p) => p.startsWith(to + "/"))) {
        stats.folders = (stats.folders ?? 0) + 1;
        b.say.push(renameFolder(b.say, b.log, d, to));
        for (const p of mine) if (p.startsWith(d + "/")) { b.files.set(to + p.slice(d.length), b.files.get(p)); b.files.delete(p); }
      }
    }
    else if (trouble && k < 97) { // storage wiped, or copied to another machine
      const i = int(3);
      if (chance(0.5)) bs[i] = Object.assign(browser(i), {}); else { const c = structuredClone(bs[(i + 1) % 3]); bs[i] = { ...c, i, skew: bs[i].skew, tabs: browser(i).tabs }; }
      await forgive();
    } else if (trouble) { // a file of the logs lost, cut short, or with other bytes
      const p = pick([...drive.files.keys()].filter(isLog).sort());
      if (p) { const x = drive.files.get(p), t = int(3); if (t === 0) drive.files.delete(p); else if (t === 1) drive.files.set(p, x.slice(0, int(x.length))); else { const y = x.slice(); y[int(y.length)] ^= 1 << int(8); drive.files.set(p, y); } await forgive(); }
    }
  }

  // ---- everybody back online: until nobody has anything to say
  let quiet = 0;
  for (let i = 0; i < 40 && quiet < 3; i++) {
    let wrote = false;
    for (const b of bs) { for (const p of [...b.files.keys()].sort()) if (b.base.get(p) === b.files.get(p) && i > 3 && (await holder(b, p))) await known(b, p); wrote = (await sync(b, i > 3)) || wrote; }
    quiet = wrote || i < 5 ? 0 : quiet + 1;
  }
  const fails = [], no = (ok, what) => { if (!ok && fails.length < 8) fails.push(what); };
  no(quiet >= 3, "never at rest: every sync writes again");
  no(!lostInMerge.length, `typed, and not in the merged file: ${lostInMerge}`);

  // ---- what each browser shows
  const show = async (b) => {
    const out = [], texts = [];
    for (const p of [...b.files.keys()].sort()) {
      const { id, h } = await historyAt(b, p), s = await openHistory(h, codec), vs = s.versions();
      out.push([p, await shaOf(b.files.get(p)), id ?? null, vs, h.aside, h.whole]);
      if (id) no(s.getCommittedDocument().isEqual(docOf(b.files.get(p))), `browser ${b.i}: ${p} isn't what its history says it is`);
      s.close();
    }
    for (const e of await histories(b)) {
      if (e.forgotten) { out.push([e.h, "forgotten"]); no(!b.lines.has(docFolder(e.h)) && !foldersOf(drive.files).includes(docFolder(e.h)), "a history forgotten is still somewhere"); continue; }
      const h = historyOf(doc(b, e.h).values(), codec), s = await openHistory(h, codec), vals = [];
      s.on("inconsistency", (x) => no(false, `a version isn't what its maker saw: ${JSON.stringify(x)}`));
      for (const t of s.versions()) { const v = valueAt(s, [t]); no(v, `no document at ${t}`); no(s.verifyValue(t) !== "mismatch", `another document at ${t}`); const x = canon(v && recordsOf(v)); vals.push(await sha256(x)); texts.push(x); }
      stats.versions += h.envs.length; stats.aside += h.aside.length; if (!h.whole) stats.gaps++;
      no(trouble || h.whole, `a history isn't whole, with nothing ever lost: ${e.h}`);
      out.push([e.h, e.path, s.versions(), vals]);
      s.close();
    }
    for (const t of b.files.values()) texts.push(t);
    return { out: canon(out), text: texts.join("\n") };
  };
  const shown = [];
  for (const b of bs) shown.push(await show(b));
  no(shown.every((s) => s.out === shown[0].out), "the browsers don't show the same");
  // (the words that were only in histories the person forgot)
  const aside = trouble ? await everywhere() : new Set(), inShown = wordsOf(shown[0].text);
  for (const w of expected) {
    stats.words++;
    if (inShown.has(w)) continue;
    let h = typedIn.get(w);
    while (into.has(h)) h = into.get(h);
    if (bs.dead?.has(h)) { stats.forgotten = (stats.forgotten ?? 0) + 1; continue; }
    no(trouble && aside.has(w), `"${w}" was typed and is in no version`);
  }
  stats.runs++;
  return fails;
}

const t0 = Date.now(), bad = [];
for (let seed = FIRST; seed < FIRST + COUNT; seed++) {
  if (Date.now() - t0 > BUDGET_MS) break;
  let fails;
  try { fails = await run(seed); } catch (e) { fails = [String(e?.stack ?? e).slice(0, 700)]; }
  if (fails.length) { bad.push(seed); console.log(`seed ${seed}:\n  ` + fails.join("\n  ")); if (bad.length > 5) break; }
}
console.log(`${stats.runs} runs, ${bad.length} failed (${((Date.now() - t0) / 1000).toFixed(0)} s): ${JSON.stringify(stats)}`);
process.exit(bad.length || !stats.runs ? 1 : 0);
