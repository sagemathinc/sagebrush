// ci: web-browser/board-unit.1 order=131 runner=bun
// One text written here while others write it too (web/board/shared-text.ts): what is typed was kept meanwhile, others
// had it, and still both are there at the end, each once, with no draft from in between. Cases, then two random runs
// against models that know who typed which word: another writer who replaces, edits or adds to the text; and several
// people with the same text open.   ROUNDS=20000 SEED=1 bun web/board/test-shared-text.mjs
import { SharedText, stretches, BOARD_TITLE } from "./shared-text.ts";
let checks = 0, bad = 0;
const is = (got, want, what) => { checks++; if (JSON.stringify(got) !== JSON.stringify(want) && ++bad <= 8) console.log("FAIL " + what + "\n   got  " + JSON.stringify(got) + "\n   want " + JSON.stringify(want)); };
const N = "a second note", M = N + " MINE", T = "by the other writer";
// [field, as opened, steps, what it says as it is left]: a string is typed and kept, [text] is written by another
for (const [what, field, was, steps, want] of [
  ["replaced", "text", N, [M, [T]], M + "\n\n" + T],
  ["replaced twice", "text", N, [M, [T], [T + " again"]], M + "\n\n" + T + " again"],
  ["replaced, typed on", "text", N, [M, [T], M + " MORE"], M + " MORE\n\n" + T],
  ["replaced before anything is kept", "text", N, [[T], M], M + "\n\n" + T],
  ["only looked at, replaced", "text", N, [[T]], T],
  ["typed and taken back, replaced", "text", N, [M, N, [T]], T],
  ["typed, replaced, taken back", "text", N, [M, [T], N], T],
  ["added to after what is typed", "text", N, [M, [M + " THEIRS"]], M + " THEIRS"],
  ["…and typed on", "text", N, [M, [M + " THEIRS"], M + " MORE"], M + " MORE THEIRS"],
  ["a paragraph added to it, typed on", "text", N, [M, [M + "\n\nX"], M + " MORE"], M + " MORE\n\nX"],
  ["…and taken back", "text", N, [M, [M + "\n\nX"], N], N + "\n\nX"],
  ["a word before it changed, typed on", "text", N, [M, ["a nicer note MINE"], M + " MORE"], "a nicer note MINE MORE"],
  ["another line changed", "text", "first\n\nlast", ["first\n\nlast MINE", ["FIRST\n\nlast MINE"], "first\n\nlast MINE MORE"], "FIRST\n\nlast MINE MORE"],
  ["what is typed taken out by them", "text", N, [M, [N]], M],
  ["cleared here, changed there", "text", N, [undefined, [T]], T],
  ["emptied there", "text", N, [M, [undefined]], M],
  ["an empty note, written in here and there", "text", undefined, ["foo", ["bar"], "foo 2"], "foo 2\n\nbar"],
  ["a label replaced", "label", "then", ["then MINE", ["THEIRS"]], "then MINE / THEIRS"],
  ["…and typed on", "label", "then", ["then Mine", ["replacement"], "then Mine MORE"], "then Mine MORE / replacement"],
  ["the title replaced, typed on", BOARD_TITLE, "Shared", ["Shared Mine", ["replacement"], "Shared Mine MORE"], "Shared Mine MORE"],
  ["the title only looked at, replaced", BOARD_TITLE, "Shared", [["replacement"]], "replacement"],
  ["the title cleared, replaced", BOARD_TITLE, "Shared", [undefined, ["replacement"]], undefined],
  ["a color chosen here, another there", "color", undefined, ["red", ["blue"]], "red"],
  ["a color only there", "color", undefined, [["blue"]], "blue"],
]) {
  const t = new SharedText(field, was, was);
  let typed = was;
  for (const x of steps) if (Array.isArray(x)) t.take(t.now, x[0]); else t.keep((typed = x));
  is(t.text(typed), want, what);
}
{
  // (two with it open, writing in turn, each told of the other's before the next word: each its own text, as if neither had
  //  been kept; at one moment: one after the other)
  for (const [turns, want] of [[true, N + " A0 A1\n\n" + N + " C0 C1"], [false, N + " C0 C1 A0 A1"]]) {
    const a = new SharedText("text", N, N), c = new SharedText("text", N, N);
    let doc = a.keep(N + " A0");
    if (turns) c.take(N, doc); else c.keep(N + " C0");
    if (turns) doc = c.keep(N + " C0"); else doc = c.take(N, doc);
    a.take(a.now, doc); doc = a.keep(N + " A0 A1");
    c.take(c.now, doc); doc = c.keep(N + " C0 C1");
    a.take(a.now, doc);
    is([a.keep(N + " A0 A1"), c.now].map((t) => t.split("\n\n").sort().join("\n\n")), [want, want], "two writing in it " + (turns ? "in turn" : "at one moment"));
  }
}
is(stretches("😀", "😁😀", "😀😁"), "😁😀😁", "a character of two halves is never cut");

const rounds = Number(process.env.ROUNDS ?? 3000), seed0 = Number(process.env.SEED ?? 1);
const random = (seed) => { let s = seed | 0; return (n) => { s = (s + 0x6d2b79f5) | 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) % n; }; };
const words = (t) => (t ?? "").split(/[^A-Za-z0-9]+/).filter((w) => /\d/.test(w)).sort().join(" ");
// ---- one person here, another writer elsewhere, who sometimes writes over a version some keeps old
for (let k = 0; k < rounds; k++) {
  const rand = random(seed0 * 1e6 + k), field = ["text", "label"][rand(2)], lines = field === "text" && rand(2);
  const was = lines ? "alpha beta\n\ngamma delta" : "alpha beta", t = new SharedText(field, was, was), log = [];
  let typed = was, n = 0, mine = [], doc = was, theirs = [], old = [was];
  for (let i = 2 + rand(9); i > 0; i--) {
    if (rand(2)) { const w = "m" + n++; typed += " " + w; mine.push(w); if (rand(3)) { doc = t.keep(typed); old.push(doc); } log.push(typed); continue; }
    const w = "t" + n++, op = rand(3), base = doc;
    // (all of it theirs; or a word at its end, or before its start)
    const next = op === 0 ? "new " + w : op === 1 ? base + " " + w : w + " " + base;
    if (op === 0) theirs = [w]; else theirs.push(w);
    doc = t.take(base, next); log.push([next]);
  }
  is(words(t.text(typed)), [...mine, ...theirs].sort().join(" "), `random ${k}: ${JSON.stringify(log)} → ${JSON.stringify(t.text(typed))}`);
}
// ---- two or three with one text open: each keeps over what it last saw, and takes in first what was written since
for (let k = 0; k < rounds; k++) {
  const rand = random(seed0 * 2e6 + k), was = "alpha beta", field = ["text", "label"][rand(2)];
  const all = Array.from({ length: 2 + rand(2) }, (_, i) => ({ i, t: new SharedText(field, was, was), typed: was, saw: was, n: 0, open: true }));
  let doc = was, writes = 0; const log = [];
  const look = (p) => { if (p.saw !== doc) { p.t.keep(p.typed); const x = p.t.take(p.saw, doc); p.saw = doc; if (x !== doc) { doc = p.saw = x; writes++; } log.push(["look", p.i, doc]); } };
  const keep = (p) => { look(p); const x = p.t.keep(p.typed); if (x !== doc) { doc = p.saw = x; writes++; log.push(["keep", p.i, doc]); } };
  for (let i = 3 + rand(16); i > 0; i--) {
    const p = all[rand(all.length)];
    if (rand(3)) p.typed += ` w${p.i}x${p.n++}`;
    if (rand(3)) keep(p);
    if (rand(3) === 0) look(all[rand(all.length)]);
  }
  // (nobody writes for ever: once each has looked at it a few times, nothing is written any more)
  for (let i = 0; i < 12; i++) for (const p of all) look(p);
  const settled = writes;
  for (const p of all) look(p);
  is(writes, settled, `random ${k}: it settles`);
  for (const p of all.sort(() => rand(3) - 1)) keep(p);
  is(words(doc), all.map((p) => words(p.typed)).filter(Boolean).join(" ").split(" ").sort().join(" "), `random ${k}: ${all.length} writers: ${JSON.stringify(log)}`);
}
// ---- the same, each opening it when they like, as it is then, and leaving it, to open it again; and a writer (an agent)
// who adds a line or a word to it as it is
for (let k = 0; k < rounds; k++) {
  const rand = random(seed0 * 3e6 + k), field = ["text", "label", "code"][rand(3)], log = [], all = [];
  let doc = "alpha beta", n = 0;
  const people = Array.from({ length: 2 + rand(2) }, () => ({ t: null, typed: "", saw: "" }));
  const look = (p) => { if (p.t && p.saw !== doc) { p.t.keep(p.typed); doc = p.saw = p.t.take(p.saw, doc); } };
  const keep = (p) => { look(p); doc = p.saw = p.t.keep(p.typed); };
  for (let i = 4 + rand(16); i > 0; i--) {
    const j = rand(people.length + 1), p = people[j], w = `w${j}x${n++}`;
    if (!p) { doc += (field === "label" || rand(2) ? " " : "\n") + w; all.push(w); }
    else {
      if (!p.t) { p.t = new SharedText(field, doc, doc, () => true); p.typed = p.saw = doc; }
      if (rand(4)) { p.typed += (field === "code" ? "\n" : " ") + w; all.push(w); }
      if (rand(3) === 0) { keep(p); p.t = null; } else if (rand(3)) keep(p);
    }
    log.push([j, doc]);
    for (const q of people) if (rand(2)) look(q);
  }
  for (const p of people) if (p.t) keep(p);
  is(words(doc), all.sort().join(" "), `random ${k}: opened and left at any time, ${field}: ${JSON.stringify(log)}`);
}
console.log(bad ? `${bad} of ${checks} failed` : `ok: a text written by several is in it, each once (${checks} checks)`);
process.exit(bad ? 1 : 0);
