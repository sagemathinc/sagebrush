// ci: web-browser/board-unit.1 order=131 runner=bun
// One text written here while others write it too (web/board/shared-text.ts): what is typed was kept meanwhile, others
// had it, and still both are there at the end, each once, with no draft from in between. Cases, then random runs
// against models that know who typed which word: another writer who replaces, edits or adds to the text; several people
// with the same text open, who leave it and open it again, their pages ended too; and texts that hold one another by chance.
//   ROUNDS=20000 SEED=1 bun web/board/test-shared-text.mjs
import { SharedText, BOARD_TITLE } from "./shared-text.ts";
import { align } from "./words3.ts";
import { itemOf, joinLeft, joinOpen, leftOpen, stillLeft } from "./open.ts";
let checks = 0, bad = 0;
const is = (got, want, what) => { checks++; if (JSON.stringify(got) !== JSON.stringify(want) && ++bad <= 8) console.log("FAIL " + what + "\n   got  " + JSON.stringify(got) + "\n   want " + JSON.stringify(want)); };
const N = "a second note", M = N + " MINE", T = "by the other writer";
// [field, as opened, steps, what it says as it is left]: a string is typed and kept, [text] is written by another
for (const [what, field, was, steps, want] of [
  ["replaced", "text", N, [M, [T]], M + "\n\n" + T],
  ["replaced twice", "text", N, [M, [T], [T + " again"]], M + "\n\n" + T + " again"],
  ["replaced, typed on", "text", N, [M, [T], M + " MORE"], M + " MORE\n\n" + T],
  ["replaced before anything is typed", "text", N, [[T], M], M + "\n\n" + T],
  ["only looked at, replaced", "text", N, [[T]], T],
  ["typed and taken back, replaced", "text", N, [M, N, [T]], T],
  ["typed, replaced, taken back", "text", N, [M, [T], N], T],
  ["added to after what is typed", "text", N, [M, [M + " THEIRS"]], M + " THEIRS"],
  ["…and typed on", "text", N, [M, [M + " THEIRS"], M + " MORE"], M + " MORE THEIRS"],
  ["a paragraph added to it, typed on", "text", N, [M, [M + "\n\nX"], M + " MORE"], M + " MORE\n\nX"],
  ["…and taken back", "text", N, [M, [M + "\n\nX"], N], N + "\n\nX"],
  ["a word of its line changed, typed on", "text", N, [M, ["a nicer note MINE"], M + " MORE"], M + " MORE\n\na nicer note MINE"],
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
  // (one text in the other by chance)
  ["another text that holds this one, typed on", "text", N, ["10", ["Budget 100 USD"], "105"], "105\n\nBudget 100 USD"],
  ["…of whole words", "text", N, ["10", ["costs 10 USD"], "105"], "105\n\ncosts 10 USD"],
  ["…typed on by a word", "text", N, ["red", ["credit card"], "red paint"], "red paint\n\ncredit card"],
  ["…that begins with it", "text", "Buy", ["Buy tea", ["Buy teapot"], "Buy tea now"], "Buy tea now\n\nBuy teapot"],
  ["…code", "code", "x = 40", ["rate = 2", ["tax_rate = 20"]], "rate = 2\n\ntax_rate = 20"],
  ["both add, from before this was kept", "text", "Buy", ["Buy tea", ["Buy steak", "Buy"]], "Buy tea steak"],
  ["the same text written by both, then theirs another", "text", N, ["foo", ["foo"], ["bar"]], "foo\n\nbar"],
  ["a color chosen here, another there", "color", undefined, ["red", ["blue"]], "red"],
  ["a color only there", "color", undefined, [["blue"]], "blue"],
]) {
  const t = new SharedText(field, was, was);
  let typed = was;
  for (const x of steps) if (Array.isArray(x)) t.take(x.length > 1 ? x[1] : t.now, x[0]); else t.keep((typed = x));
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
    if (!p) { doc += (field === "label" || (field === "text" && rand(2)) ? " " : "\n") + w; all.push(w); }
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
// ---- two or three pages with one note, each as the page has it: opened, left, opened again within a moment (what was left is
// followed that long), and pages that end with something typed and not saved, to be taken up as the board is opened again
let twice = 0;
for (let k = 0; k < rounds; k++) {
  const rand = random(seed0 * 5e6 + k), was = "alpha beta", D = (text) => ({ nodes: [{ id: "b", kind: "text", text }] }), T = (d) => d.nodes[0].text, log = [];
  let file = D(was), rev = 0, n = 0, clock = 0;
  const all = Array.from({ length: 2 + (rand(4) === 0) }, (_, i) => ({ i, doc: file, base: file, rev: 0, open: null, typed: "", kept: "", lately: [] }));
  const opens = (p) => [...p.lately.map((x) => x.o), ...(p.open ? [p.open] : [])];
  const still = (p) => { const s = stillLeft(p.lately.map((x) => x.o), p.open ? [p.open] : [], p.doc); p.lately = p.lately.filter((x) => s.includes(x.o)); };
  const put = (p, d) => { file = p.doc = p.base = d; p.rev = ++rev; log.push([p.i, T(d)]); };
  const look = (p) => {
    if (p.rev === rev) return;
    still(p);
    const j = joinOpen(opens(p), p.doc, p.base, file, file, (d) => d), d = j?.doc ?? file;
    j?.shown(d);
    if (T(d) !== T(file)) put(p, d); else Object.assign(p, { doc: file, base: file, rev });
  };
  const save = (p) => { look(p); if (T(p.doc) !== T(file)) put(p, p.doc); };
  const keep = (p) => { if (p.open && p.kept !== p.typed) p.doc = D(p.open.texts.get("text").keep((p.kept = p.typed))); };
  const leave = (p) => { keep(p); p.lately.push({ o: p.open, till: clock + 5 + rand(3) }); p.open = null; };
  for (let i = 4 + rand(30); i > 0; i--, clock++) {
    for (const p of all) if (p.lately.some((x) => x.till <= clock)) { save(p); p.lately = p.lately.filter((x) => x.till > clock); }
    const p = all[rand(all.length)], op = rand(12);
    if (op < 5) {
      if (!p.open) {
        const t = (p.typed = p.kept = T(p.doc)), of = itemOf("b");
        p.open = { texts: new Map([["text", new SharedText("text", t, t, () => t !== was)]]), here: (d) => of(d, d), of, any: (d) => d.nodes, where: () => ({ item: "b" }) };
      }
      p.typed += " w" + n++;
      if (rand(2)) { keep(p); if (rand(3)) save(p); }
    } else if (op < 6) { if (p.open) { leave(p); if (rand(3)) save(p); } }
    else if (op < 7) keep(p);
    else if (op < 11) save(p);
    else {
      keep(p); still(p);
      const left = JSON.parse(JSON.stringify({ doc: p.doc, base: p.base, open: leftOpen(opens(p), p.doc, p.doc) }));
      Object.assign(p, { open: null, lately: [] });
      put(p, joinLeft(left, file));
      log.push(["ended", p.i]);
    }
  }
  for (const p of all) { if (p.open) leave(p); save(p); }
  for (let i = 0; i < 6; i++) for (const p of all) look(p);
  // (a page that ended keeps its last few texts alone: once in very many rounds both stand whole)
  const got = words(T(file)), want = Array.from({ length: n }, (_, i) => "w" + i).sort().join(" ");
  if (got !== want && log.some((x) => x[0] === "ended") && [...new Set(got.split(" "))].join(" ") === want) twice++;
  else is(got, want, `random ${k}: pages opened, left and ended: ${JSON.stringify(log)}`);
}
is(twice <= rounds / 1000, true, `both whole in few rounds (${twice} of ${rounds})`);
// ---- texts that hold one another by chance, of few short words: another writer writes one of their own, or adds to what is
// there. Whatever is in it: what is typed here is there in one piece as typed, or with theirs around and between it as they
// put it; so is theirs; no word is made of two; nothing is there more often than there were changes to tell apart
{
  const V = ["a", "aa", "ab", "b", "1", "10", "100", "tea", "steak", "Buy", "red", "credit"], split = (t) => (t ?? "").match(/\S+/g) ?? [];
  const within = (all, some) => { const a = split(all); let i = 0; for (const w of split(some)) { while (i < a.length && a[i] !== w) i++; if (i++ >= a.length) return false; } return true; };
  const piece = (all, one) => (" " + split(all).join(" ") + " ").includes(" " + split(one).join(" ") + " ");
  for (let k = 0; k < rounds; k++) {
    const rand = random(seed0 * 4e6 + k), field = ["text", "label", "code"][rand(3)], some = (n) => Array.from({ length: 1 + rand(n) }, () => V[rand(V.length)]).join(field === "text" && rand(4) === 0 ? "\n" : " ");
    const was = rand(6) ? some(3) : undefined, log = [was], sep = field === "label" ? " / " : "\n\n";
    let t = new SharedText(field, was, was, rand(2) ? () => true : undefined), typed = was, doc = was, at = was, theirs = null, words = new Set(split(was)), bad = "", n = 0;
    const say = (x) => { for (const w of split(x)) words.add(w); return x; };
    for (let i = 2 + rand(9); i > 0 && !bad; i--) {
      if (rand(5) < 3) {
        // (a word more, a character more, another text, one word another, back)
        const op = rand(6), ws = split(typed), j = rand(ws.length || 1);
        typed = say(op < 2 ? [typed, V[rand(V.length)]].filter(Boolean).join(" ") : op === 2 ? (typed ?? "") + "a015"[rand(4)] : op === 3 ? some(2) : op === 4 ? ws.map((w, i) => (i === j ? V[rand(V.length)] : w)).join(" ") || some(1) : was);
        log.push(typed);
        if (rand(4) === 0) continue; // (not kept before something else)
        doc = t.keep(typed);
      } else {
        // (theirs: over what is there now, or, if this page had not written it yet, over what was; a text of theirs, or more)
        const base = rand(3) ? doc : at, op = rand(4), ws = split(base), own = say(some(2));
        const next = op < 2 || !base ? own : op === 2 ? base + (rand(2) && field !== "label" ? "\n" : " ") + own : own + " " + base;
        // (what it said as it was opened, or what is typed here and no more: nothing of theirs)
        // (…and what begins or ends with what was there, by chance or not, is more put to it)
        const more = base && /^\s/.test(next.slice(base.length)) && next.startsWith(base) ? next.slice(base.length).trim() : base && next.endsWith(base) && /\s$/.test(next.slice(0, -base.length)) ? next.slice(0, -base.length).trim() : null;
        theirs = next === base ? theirs : next === was || next === t.said ? null : { own: more ?? (op < 2 || !base ? next.split("\n").filter((l) => op > 1 || !base || !split(base).length || !base.split("\n").includes(l) || !base.includes("\n")).join("\n") : own) };
        log.push([base, next]);
        doc = t.take(base, next);
        at = doc;
        if (t.other === was || !theirs?.own) theirs = null; // (…as much as they had it say)
      }
      if (theirs === null && rand(2)) at = doc;
      n++;
      const now = t.text(typed), mine = (typed ?? "") !== (was ?? "") && typed;
      // (each stretch of it that wasn't there as it was opened)
      const a = split(typed), old = new Set(align(split(was), a)), runs = a.map((w, i) => (old.has(i) ? "\n" : w)).join(" ").split("\n").filter((x) => x.trim());
      if (mine && !piece(now, typed) && !runs.every((x) => within(now, x))) bad = "not what is typed";
      if (theirs && !piece(now, theirs.own) && !(within(now, theirs.own) && split(theirs.own).length > 1)) bad = "not theirs";
      if (split(now).some((w) => w !== "/" && !words.has(w))) bad = "a word of two";
      if (split(now).length > (n + 1) * 24) bad = "it grows";
      // (a text of theirs that this page's hold by chance is told apart by how often it is there)
      if (!bad && theirs && mine && log.length === 3 && Array.isArray(log[2]) && log[2][0] === log[1] && !split(was).some((w) => split(typed).includes(w)) && typed !== log[2][1] && !piece(log[2][1], typed) && now !== typed + sep + log[2][1]) bad = "not both whole";
    }
    is(bad, "", `by chance ${k}, ${field}: ${JSON.stringify(log)} → ${JSON.stringify(t.text(typed))}`);
  }
}
console.log(bad ? `${bad} of ${checks} failed` : `ok: a text written by several is in it, each once (${checks} checks)`);
process.exit(bad ? 1 : 0);
