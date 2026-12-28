// A host's notes for every host beside the records of them (host/src/global/memory.ts): those from before there were
// records, as it starts once, again, or stopped in the middle; a disk that takes no more; one that can't be a record; a
// handoff; and an upload with both kinds undone.
//   bun host/test/test-global-start.mjs
// ci: checks.1 order=63 runner=bun
import { chmodSync, cpSync, existsSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { bridgeMemory } from "../src/global/memory.ts";
import { openGlobal } from "../src/global/store.ts";
import { startHost } from "../src/main.ts";
import { openMemory } from "../src/memory/store.ts";
import { ownEntries } from "../src/release/own.ts";
import { check, tempHome } from "./kit.mjs";

const { ok, done } = check("global-start");
const home = tempHome(), macKey = new Uint8Array(32).fill(3), P = { by: "person" }, a = { by: "agent", conversation: "a".repeat(16) }, b = { by: "agent", conversation: "b".repeat(16) };
/** The host's memory with its records, as main.ts opens them; `spoil` is given the records first. */
function start(dir, spoil) {
  const logs = [], log = (s) => logs.push(s);
  let bridge;
  const memory = openMemory({ dir: join(dir, "memory"), host: "lite", macKey, log, place: (id) => global.place(id), shared: (id) => bridge?.shared(id) ?? true, handleExists: () => true, mayHandOff: () => true }), global = openGlobal({ dir: join(dir, "global"), macKey, signers: () => [], log });
  spoil?.(global);
  bridge = bridgeMemory({ global, memory, me: () => ({ host: "hosth000", name: "lite" }), log });
  return { memory, global, bridge, logs };
}
const state = (s) => JSON.stringify([...s.memory.all()].sort((x, y) => (x.id < y.id ? -1 : 1)).map((n) => [n.id, n.description, n.body, n.provenance, n.author.by, !!n.pinned, !!n.approved, !!n.archived, n.superseded_by ?? null, n.scope]));
const copied = (from, name) => { cpSync(from, join(home, name), { recursive: true }); return join(home, name); };
const full = () => { throw Object.assign(new Error("ENOSPC: no space left on device"), { code: "ENOSPC" }); };

// ================= from before there were records
const base = join(home, "base"), N = {};
{
  // (without records, a host said itself what replaces what)
  const M = openMemory({ dir: join(base, "memory"), host: "lite", macKey, shared: () => false }), w = (x, who) => { const r = M.write({ scope: "global", body: "", ...x }, who); if (!r.ok) throw new Error(r.why); return r.note.id; }, c = (id, x) => { const r = M.change(id, x, P); if (!r.ok) throw new Error(r.why); };
  N.pinned = w({ kind: "decision", description: "Pinned by the person", body: "Use blue." }, P); c(N.pinned, { pinned: true });
  N.large = w({ kind: "decision", description: "Too large to share", body: "\u0001".repeat(9000) }, P); c(N.large, { pinned: true });
  N.task = w({ kind: "task", description: "Mend the door", pr: { repo: "a/b", number: 3 } }, a);
  N.first = w({ kind: "decision", description: "Tabs" }, P); N.second = w({ kind: "decision", description: "Spaces", replaces: N.first }, P);
  N.guide = w({ kind: "brief", name: "guide", description: "A guide", body: "original" }, a); c(N.guide, { approve: true });
  N.newer = w({ kind: "brief", name: "guide", description: "A guide", body: "replacement", replaces: N.guide }, P);
  N.hidden = w({ kind: "fact", description: "Hidden" }, a); c(N.hidden, { archived: true });
  N.here = M.write({ kind: "decision", scope: "host", description: "This host only", body: "" }, P).note.id; c(N.here, { pinned: true });
  for (let i = 0; i < 20; i++) w({ kind: "fact", description: `Fact ${i}` }, i % 2 ? P : a);
}
const one = start(copied(base, "one")), want = state(one), s = new Set(["global", "host"]);
{
  const n = (k) => one.memory.get(N[k]);
  const away = (k) => !!(n(k).archived || n(k).superseded_by);
  ok(away("first") && !away("second") && away("guide") && !away("newer") && away("hidden") && !one.memory.index(s, a).includes("Tabs"), "one that was replaced on this host stays away: its agents aren't given both", [["first", "second", "guide", "newer", "hidden"].map(away), one.memory.index(s, a)]);
  ok(!n("pinned").pinned && n("pinned").provenance === "relayed" && !one.memory.standing(s).includes("Pinned by the person") && one.memory.standing(s).includes("This host only") && n("here").pinned, "one pinned here is no pin on every host till they say so there; this host's own stays pinned");
  ok(!n("large").pinned && n("large").provenance === "relayed" && !one.global.of(N.large).length && n("task").pr?.number === 3, "…nor is one too large for a record; and a task keeps its pull request, which no record says", [n("large").pinned, n("task")]);
  ok([1, 2].every(() => state(start(join(home, "one"))) === want), "started again, twice: the same");
  const differs = [];
  for (let stop = 0; stop < 29; stop += 2) {
    const d = copied(base, `stop${stop}`);
    let i = 0;
    const make = (mk) => (...x) => { if (i++ >= stop) throw Object.assign(new Error("stopped"), { stop: true }); return mk(...x); };
    start(d, (g) => { g.make = make(g.make); });
    if (state(start(d)) !== want) differs.push(stop);
  }
  ok(!differs.length, "stopped at any note of them: the next start ends the same", differs);
}

// ================= what it keeps of a clock put back is a file of its own
{
  let t = Date.UTC(2026, 11, 26);
  const dir = join(home, "put-back"), G = openGlobal({ dir: join(dir, "global"), macKey, signers: () => [], now: () => t });
  G.make("note", "mfqz1234-00000001", { kind: "fact", description: "d", body: "" }, { host: "hosth000", name: "lite" }); t -= 86_400_000; G.count(); G.rev();
  ok(readdirSync(join(dir, "global")).includes("clock.json") && !ownEntries(dir).other.length, "a host whose clock was put back: every file in its folder is one uninstall knows for its own", ownEntries(dir));
}

// ================= a disk that takes no more
{
  const d = copied(base, "full"), S = start(d, (g) => { g.make = full; });
  ok(S.memory.all().length === one.memory.all().length && /28 notes for every host are on that one only/.test(S.bridge.trouble()) && S.logs.filter((x) => /until its disk takes them/.test(x)).length === 1, "a full disk: the host starts with all its notes, says it once in its log, and in the page", [S.memory.all().length, S.bridge.trouble(), S.logs]);
  ok(state(start(d)) === want, "…and the next start with room ends as if there had been");
  if (process.getuid?.() !== 0) {
    const r = copied(base, "locked"), L = start(r, () => chmodSync(join(r, "global", "records"), 0o500));
    ok(L.memory.all().length === one.memory.all().length && L.bridge.trouble(), "a folder that can't be written: it starts too", L.logs);
    chmodSync(join(r, "global", "records"), 0o700);
    ok(state(start(r)) === want, "…and the next start puts it right");
  }
  let no = false;
  const R = start(copied(base, "while"), (g) => { const mk = g.make; g.make = (...x) => (no ? full() : mk(...x)); });
  no = true; const w1 = R.memory.write({ kind: "fact", scope: "global", description: "Written with no room", body: "" }, a), was = R.bridge.trouble(), none = R.global.of(w1.note.id).length;
  no = false; R.memory.write({ kind: "fact", scope: "global", description: "Written with room again", body: "" }, a);
  ok(w1.ok && /it couldn't be saved/.test(w1.warn) && /a note for every host is on that one only/.test(was) && !none && R.global.of(w1.note.id).length === 1 && R.bridge.trouble() === null, "written while there's no room: kept, with a word of it; and shared with the next one there is room for", [w1.warn, was, none, R.bridge.trouble()]);
}

// ================= the notes' folder can't be written, the records' can
if (process.getuid?.() !== 0) {
  const start1 = (name) => { const d = copied(base, name), notes = join(d, "memory", "notes"); chmodSync(notes, 0o500); const S = start(d); return { d, S, was: S.memory.get(N.pinned), back: () => chmodSync(notes, 0o700) }; };
  const A = start1("notes-shut"), said = A.S.logs.filter((x) => /stay as they were in this one's memory, what the person said of them too/.test(x)).length;
  A.back(); A.S.memory.write({ kind: "fact", scope: "host", description: "One more here", body: "" }, a);
  const B = start1("notes-shut2"); B.back();
  const less = (x) => JSON.stringify(JSON.parse(state(x)).filter((n) => n[1] !== "One more here"));
  ok(A.was.pinned && said === 1 && !A.S.memory.get(N.pinned).pinned && less(A.S) === want && less(start(A.d)) === want, "started while no note can be written: a pin from before there were records stays till then, which the log says once; the next note that can be written, a host's own too, ends it for all of them", [said, A.S.memory.get(N.pinned)]);
  ok(state(start(B.d)) === want, "…and so does the next start");
  const C = start1("both-shut"), rec = join(C.d, "global", "records");
  C.back(); rmSync(join(C.d, "global"), { recursive: true }); const D1 = (() => { chmodSync(join(C.d, "memory", "notes"), 0o500); return start(C.d, (g) => { const mk = g.make; g.make = (...x) => (shut ? full() : mk(...x)); }); }); let shut = true; const E = D1();
  shut = false; C.back(); E.memory.write({ kind: "fact", scope: "host", description: "One more here", body: "" }, a);
  ok(less(E) === want && readdirSync(rec).length > 20, "…and with neither to be written at first", E.logs);
}

// ================= the host whole, where a folder isn't there yet and can't be made (one a newer host has, say)
if (process.getuid?.() !== 0) {
  // (without the folder "state" a host has no lock, and so no keepers: main.ts)
  const dir = join(home, "whole"), logs = [], open = (gone) => startHost({ dir, name: "lite", work: join(home, "whole-w"), port: 0, origins: [], site: "https://sagebrush.space/", given: { claude: null, codex: null }, log: (x) => logs.push(String(x)), ...(process.env.KEEPER && gone !== "state" ? { keepers: { program: process.env.KEEPER } } : {}) });
  const H = open(); H.memory.write({ kind: "fact", scope: "host", description: "Kept", body: "" }, a); await H.stop();
  const bad = [], made = readdirSync(dir, { withFileTypes: true }).filter((x) => x.isDirectory()).map((x) => x.name);
  for (const f of made) {
    renameSync(join(dir, f), join(home, "aside")); chmodSync(dir, 0o500); logs.length = 0;
    try { const S = open(f); const n = S.memory.all().length; if (n !== (f === "memory" ? 0 : 1)) bad.push([f, `${n} notes`]); if (f === "global") { const w = S.memory.write({ kind: "fact", scope: "global", description: "Later", body: "" }, a); if (!w.ok || !/couldn't be saved/.test(w.warn)) bad.push([f, w]); chmodSync(dir, 0o700); S.memory.write({ kind: "fact", scope: "global", description: "Now", body: "" }, a); if (S.global.of(w.note.id).length !== 1) bad.push([f, "not shared once there was room"]); } await S.stop(); } catch (e) { bad.push([f, e.stack.split("\n").slice(0, 4).join(" ")]); }
    chmodSync(dir, 0o700); rmSync(join(dir, f), { recursive: true, force: true }); renameSync(join(home, "aside"), join(dir, f));
    if (f === "global") for (const x of readdirSync(join(dir, "memory", "notes"))) if (/Later|Now/.test(readFileSync(join(dir, "memory", "notes", x), "utf8"))) rmSync(join(dir, "memory", "notes", x));
  }
  ok(made.length > 8 && !bad.length, "a host with a folder it can't make starts all the same, whichever it is, and makes it once it can", [made, bad]);
}

// ================= a folder that was there and is gone while the host runs (its disk is away)
{
  const d = copied(base, "away"), S = start(d), was = state(S), records = readdirSync(join(d, "global", "records")).length, bad = [], w = (x) => S.memory.write({ kind: "fact", body: "", ...x }, a), here = N.here;
  for (const f of ["memory", "global", "memory/notes", "global/records"]) {
    const at = join(d, f), aside = join(home, "aside");
    renameSync(at, aside);
    const got = f.startsWith("memory") ? [() => w({ scope: "host", description: "Nowhere" }), () => S.memory.change(here, { archived: true }, P)].map((g) => { try { return g().ok; } catch { return false; } }) : [/couldn't be saved/.test(w({ scope: "global", description: `Without ${f}` }).warn ?? "") ? false : "no word of it"];
    if (got.some((x) => x !== false)) bad.push([f, "written", got]);
    if (existsSync(at)) { bad.push([f, "begun anew"]); rmSync(at, { recursive: true }); }
    renameSync(aside, at);
  }
  ok(!bad.length, "a folder gone while the host runs: what would be written there is refused or said, and nothing is begun anew in its place", bad);
  w({ scope: "global", description: "Back" });
  const after = start(d), extra = (n) => /^(Without|Back)/.test(n.description);
  ok(JSON.stringify(JSON.parse(state(after)).filter((n) => !/^(Without|Back|Nowhere)/.test(n[1]))) === was && after.memory.all().filter(extra).length === 3 && !after.memory.all().some((n) => n.description === "Nowhere") && readdirSync(join(d, "global", "records")).length === records + 3, "…and once it's back everything is there, with what waited for it", [after.memory.all().filter(extra).map((n) => n.description), readdirSync(join(d, "global", "records")).length - records]);
}

// ================= what isn't in a record
{
  const S = start(join(home, "own")), M = S.memory, conv = "c".repeat(16), ant = { ...a, handle: "ant" }, given = (m) => m.forTurn(conv, "ship", s, { handle: "bee" });
  const one1 = M.write({ kind: "handoff", scope: "global", to: "bee", description: "Ship Monday", body: "" }, ant), two = M.write({ kind: "handoff", scope: "global", to: "bee", description: "Ship Tuesday", body: "", replaces: one1.note?.id }, ant);
  ok(two.ok && !two.warn && given(M).includes("Ship Tuesday") && !given(M).includes("Ship Monday") && !given(start(join(home, "own")).memory).includes("Ship Monday"), "a handoff written anew: only the newer one is given, after a start too", [one1, two]);
  // (as large as a note may be, but not as a record: this host's alone)
  const large = { kind: "lesson", scope: "global", body: "\u4e2d".repeat(15_900), triggers: Array.from({ length: 10 }, (_, i) => `${i}${"\u4e2d".repeat(59)}`) };
  const big = M.write({ ...large, description: "Too large, one" }, a), small = M.write({ kind: "lesson", scope: "global", description: "Smaller", body: "", triggers: ["x"], replaces: big.note.id }, a);
  ok(/the others don't get it/.test(big.warn) && !S.global.of(big.note.id).length && small.ok && !small.warn && M.get(big.note.id).superseded_by === small.note.id, "one too large for the others, written anew by its agent: replaced here, as no record can say it", [big.warn, small.warn]);
  const big2 = M.write({ ...large, description: "Too large, two", triggers: large.triggers.map((x) => `b${x.slice(0, 58)}`) }, a), other = M.write({ kind: "lesson", scope: "global", description: "Smaller two", body: "", triggers: ["y"], replaces: big2.note.id }, b);
  ok(other.ok && /is on this host only/.test(other.warn) && /ask them to hide it/.test(other.warn) && !/once the person confirms/.test(other.warn), "…by another agent: it's told what the person can do, not of a confirmation there is none for", other.warn);
  const T = start(join(home, "own")).memory;
  ok([1, 2].every(() => { const m = start(join(home, "own")).memory; return m.get(big.note.id).archived && !m.get(big2.note.id).archived && !m.get(small.note.id).superseded_by; }), "…and so after a start, and another", [T.get(big.note.id), T.get(big2.note.id)].map((x) => [x.archived, x.superseded_by]));
}

// ================= an upload from before, with notes of both kinds
{
  const d = join(home, "upload"), M = openMemory({ dir: join(d, "memory"), host: "lite", macKey }), r = await M.importNotes([{ kind: "fact", scope: "host", description: "For this host", body: "" }], {}), h = r.made[0];
  // (such an upload can't be made any more: the log's entry as it was then)
  const g = M.write({ kind: "fact", scope: "global", description: "For every host", body: "" }, P).note.id, log = join(d, "memory", "changes.json"), was = JSON.parse(readFileSync(log, "utf8")), of = (x) => (Array.isArray(x) ? x : Object.values(x).find(Array.isArray));
  of(was).find((e) => e.id === r.entry).changes.push({ id: g, before: null, after: M.get(g) });
  writeFileSync(log, JSON.stringify(was));
  const S = start(d), u = await S.memory.undoImport(r.entry);
  ok(u.ok && S.memory.get(h).archived && !S.memory.get(g).archived && /1 of its notes is for every host/.test(u.warn), "undone: this host's is put away, and it says that the other is hidden under Every host", u);
  of(was).find((e) => e.id === r.entry).changes.shift();
  writeFileSync(log, JSON.stringify(was));
  const v = await start(d).memory.undoImport(r.entry);
  ok(!v.ok && /under Every host/.test(v.why), "…with none of this host's left in it: refused, with where to do it", v);
}
done();
