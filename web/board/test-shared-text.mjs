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
  // (another text typed over what there was, others put theirs around it, and it is corrected: no earlier wording of it is left)
  ["all of it another, a paragraph after it, corrected", "text", N, ["Meeting at 9", ["Meeting at 9\n\nRoom A"], "Meeting at 10"], "Meeting at 10\n\nRoom A"],
  ["…three times", "text", N, ["Meeting at 9", ["Meeting at 9\n\nRoom A"], "Meeting at 10", "Meeting at 11", "Lunch at 12"], "Lunch at 12\n\nRoom A"],
  ["…a paragraph before it", "text", N, ["Meeting at 9", ["Room A\n\nMeeting at 9"], "Meeting at 10"], "Room A\n\nMeeting at 10"],
  ["…three times", "text", N, ["Meeting at 9", ["Room A\n\nMeeting at 9"], "Meeting at 10", "Meeting at 11", "Lunch at 12"], "Room A\n\nLunch at 12"],
  ["…their paragraph changed", "text", N, ["Meeting at 9", ["Meeting at 9\n\nRoom A"], ["Meeting at 9\n\nRoom B"], "Meeting at 10"], "Meeting at 10\n\nRoom B"],
  ["…each time", "text", N, ["Meeting at 9", ["Meeting at 9\n\nRoom A"], "Meeting at 10", ["Meeting at 10\n\nRoom B"], "Meeting at 11", ["Meeting at 11\n\nRoom C and D"], "Lunch at 12"], "Lunch at 12\n\nRoom C and D"],
  ["…another paragraph typed here changed by them", "text", N, ["Meeting at 9\n\nBring cake", ["Meeting at 9\n\nBring cakes"], "Meeting at 10\n\nBring cake"], "Meeting at 10\n\nBring cake\n\nBring cakes"],
  ["…one between two typed here", "text", N, ["Meeting at 9\n\nBring cake", ["Meeting at 9\n\nRoom A\n\nBring cake"], "Meeting at 10\n\nBring cake"], "Meeting at 10\n\nRoom A\n\nBring cake"],
  ["…a word after it", "text", N, ["Meeting at 9", ["Meeting at 9 sharp"], "Meeting at 10"], "Meeting at 10 sharp"],
  ["…a label", "label", "then", ["Mine 9", ["Mine 9 / Room A"], "Mine 10"], "Mine 10 / Room A"],
  ["…code", "code", "x = 1", ["y = 2", ["y = 2\nz = 3"], "y = 4"], "y = 4\nz = 3"],
  // (what is typed here corrected by them, again and again: theirs once, as they had it last; what both have, once)
  ["corrected there", "text", "Plan", ["Plan\nWe shoud meet", ["Plan\nWe should meet"]], "Plan\nWe shoud meet\n\nWe should meet"],
  ["…three times", "text", "Plan", ["Plan\nWe shoud meet", ...Array(3).fill([(t) => t.replace("shoud", "should")])], "Plan\nWe shoud meet\n\nWe should meet"],
  ["…each time another way", "text", "Plan", ["Plan\nWe shoud meet", ...["should", "shall", "could"].map((w) => [(t) => t.replace("shoud", w)])], "Plan\nWe shoud meet\n\nWe could meet"],
  ["…all of it written anew", "text", "Plan", ["Plan\nWe shoud meet", ...Array(3).fill(["Plan\nWe should meet"])], "Plan\nWe shoud meet\n\nWe should meet"],
  ["…and typed on", "text", "Plan", ["Plan\nWe shoud meet", ["Plan\nWe should meet"], "Plan\nWe shoud meet at 9", [(t) => t.replace("shoud", "should")]], "Plan\nWe shoud meet at 9\n\nWe should meet at 9"],
  ["…both corrected", "text", "Plan", ["Plan\nWe shoud meet", ["Plan\nWe should meet"], [(t) => t.replaceAll("meet", "eat")]], "Plan\nWe shoud meet\n\nWe should eat"],
  // (…and corrected here to the very same: once, until one of them goes on)
  ["corrected there, then here to the same", "text", N, ["We shoud meet", ["We should meet"], "We should meet"], "We should meet"],
  ["…in an empty note", "text", undefined, ["We shoud meet", ["We should meet"], "We should meet"], "We should meet"],
  ["…one line of two", "text", "Plan", ["Plan\nWe shoud meet", ["Plan\nWe should meet"], "Plan\nWe should meet"], "Plan\nWe should meet"],
  ["…a label", "label", "then", ["We shoud meet", ["We should meet"], "We should meet"], "We should meet"],
  ["…code", "code", "x = 1", ["rate = 2", ["rate = 3"], "rate = 3"], "rate = 3"],
  ["…a letter at a time", "text", N, ["We shoud meet", ["We should meet"], "We shou meet", "We shoul meet", "We should meet"], "We should meet"],
  ["…typed on", "text", N, ["We shoud meet", ["We should meet"], "We should meet", "We should meet at 9"], "We should meet at 9\n\nWe should meet"],
  ["…changed there again", "text", N, ["We shoud meet", ["We should meet"], "We should meet", ["We should eat"]], "We should meet\n\nWe should eat"],
  ["…taken back", "text", N, ["We shoud meet", ["We should meet"], "We should meet", N], "We should meet"],
  // (…and written once more over that, before this page's own was saved)
  ["…written again as they have it", "text", N, ["We shoud", ["We should"], ["We should\n\nWe should"], ["We should\n\nWe should", "We should\n\nWe should"]], "We shoud\n\nWe should"],
  ["…with more", "text", N, ["We shoud", ["We should"], ["We should\n\nWe should"], ["We should\n\nWe should\n\nat 9", "We should\n\nWe should"]], "We shoud\n\nWe should\n\nat 9"],
  // (spaces typed here next to theirs)
  ["a space typed next to theirs", "text", "card\ncre", ["a cre", ["100 a cre"], " red a cre", " red a cre\nba Budget"], "100  red a cre\nba Budget"],
  ["…and their line after it", "text", "tea\nmilk", ["tea at \nmilk", ["tea at  or juice\nfor Eve milk"], "tea at noon \nmilk or so"], "tea at  noon or juice\nfor Eve milk or so"],
  ["…on a label", "label", "tea", ["tea please ", ["steak tea"], "tea please now "], "tea please now / steak tea"],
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
  for (const x of steps) if (Array.isArray(x)) t.take(x.length > 1 ? x[1] : t.now, typeof x[0] === "function" ? x[0](t.now) : x[0]); else t.keep((typed = x));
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
{
  // (long texts; and what is known of one as its page ends: each text once, what is typed again after it as if it had stayed)
  for (const field of ["text", "code"]) {
    const long = Array.from({ length: 3000 }, (_, i) => `line ${i} of a long text, with some words in it: ${i * 7}`).join("\n");
    // (the processor's time, the best of five: another process may have it for a while)
    const best = (f) => Math.min(...[1, 2, 3, 4, 5].map(() => { const at = process.cpuUsage(); f(); return process.cpuUsage(at).user / 1000; }));
    let t = null;
    const took = { open: best(() => { t = new SharedText(field, long, long); }) };
    let typed = long;
    for (let i = 0; i < 20; i++) t.keep((typed += "\nmore " + i));
    took.keep = best(() => t.keep((typed += "\nand more")));
    took.take = best(() => t.take(t.now, "above\n" + t.now));
    is(Object.entries(took).filter(([, ms]) => ms >= 200), [], `a ${field} of 3,000 lines, in ms`);
    const s = JSON.stringify(t.state), u = SharedText.from(JSON.parse(s));
    is(s.length < 2 * long.length, true, `a ${field} of 3,000 lines, kept as its page ends (${s.length} of ${long.length})`);
    is([u.now === t.now, u.other === t.other, u.keep(typed + "\nlast") === t.keep(typed + "\nlast")], [true, true, true], "…and as it was");
  }
  // (kept, and nothing typed for a while: a text as any)
  const t = new SharedText("text", N, N);
  t.keep(M);
  is([t.settled(M), t.settled(N)], [false, false], "just typed");
  t.since -= 3000;
  is([t.settled(M), t.settled(N)], [true, false], "typed a while ago");
  const x = t.stand(T);
  is([x.now, x.mine, x.stood], [T, false, true], "theirs stands");
  t.keep(M + " MORE");
  is(t.settled(M + " MORE"), false, "typed on");
  // (what a page left as it ended: `saved` is what the board had of it, `now` what it says)
  const D = (text) => ({ nodes: [{ id: "b", kind: "text", text }] }), of = itemOf("b");
  const left = (was, typed, saved = was) => {
    const t = new SharedText("text", was, was);
    for (const x of typed) t.keep(x);
    const d = D(typed.at(-1));
    return JSON.parse(JSON.stringify({ doc: d, base: D(saved), open: leftOpen([{ texts: new Map([["text", t]]), here: (d) => of(d, d), of, any: (d) => d.nodes, where: () => ({ item: "b" }) }], d, d) }));
  };
  // (there already, word for word: once)
  for (const [was, typed] of [["N", "N MINE"], ["a list\n- one", "a list\n- one\n- two"], ["x", "x y x y"], ["at 9", "at 10"], ["N MINE", "N"]]) {
    const l = left(was, [typed]);
    let d = D(typed);
    for (let i = 0; i < 3; i++) d = joinLeft(l, d);
    is(d.nodes[0].text, typed, `left: ${typed}, there already, three times`);
  }
  // (typed twice, the second time words that are in it: there, whoever else has written them)
  for (const [was, first, typed, now, want] of [
    [N, "MY " + N, "MY " + N + "\nnote"], [N, "MY " + N, "MY " + N + " note"], ["call Bob", "please call Bob", "please call Bob\nBob"], ["call Bob", "please call Bob", "please call Bob\ncall Bob"],
    ["milk ok", "yes milk ok", "yes milk ok\nok"], ["- milk\n- eggs", "- bread\n- milk\n- eggs", "- bread\n- milk\n- eggs\n- eggs"], ["very good", "It is very good", "It is very very good"],
    ["call Bob", "please call Bob", "please call Bob\nBob", "Bob asks\n\nplease call Bob", "Bob asks\n\nplease call Bob\nBob"],
    ["call Bob", "please call Bob", "please call Bob\nBob", "please call Bob\n\nBob asks", "please call Bob\nBob\n\nBob asks"],
  ]) is(joinLeft(left(was, [first, typed], first), D(now ?? first)).nodes[0].text, want ?? typed, `left: ${JSON.stringify(typed)}, ${JSON.stringify(now ?? first)} saved`);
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
// ---- one who corrects their own words, a text of their own mostly, between others' additions and changes to those: each word is
// there as it was written last, and no earlier wording of it
for (let k = 0; k < rounds; k++) {
  const rand = random(seed0 * 7e6 + k), field = ["text", "text", "label", "code"][rand(4)], sep = field === "label" ? " / " : field === "code" ? "\n" : "\n\n", gap = field === "code" ? "_" : " ", log = [];
  let n = 0;
  const word = (who) => ({ who, id: n++, v: 0 }), says = (w) => `${w.who}${w.id}v${w.v}`;
  const mine = Array.from({ length: 1 + (field !== "label" && rand(2)) }, () => Array.from({ length: 1 + rand(3) }, () => word("m"))), was = rand(3) ? "a second note" : undefined;
  const text = (l) => l.map((p) => p.map(says).join(gap)).join(sep), t = new SharedText(field, was, was);
  // (the board's paragraphs: this person's, as they are now, and others' around and between them)
  let typed = text(mine), all = mine.map((_, i) => i), theirs = new Map();
  t.keep(typed);
  for (let i = 2 + rand(10); i > 0; i--) {
    if (rand(2)) {
      const p = mine[rand(mine.length)], op = rand(4);
      if (op) p[rand(p.length)].v++; else p.push(word("m"));
      typed = text(mine);
      log.push(typed);
      t.keep(typed);
    } else {
      const keys = [...theirs.keys()], op = keys.length ? rand(3) : 1;
      if (op) { const id = "t" + n; theirs.set(id, [word("t"), ...(rand(2) ? [word("t")] : [])]); all.splice([0, all.length, rand(all.length + 1)][rand(3)], 0, id); }
      else { const p = theirs.get(keys[rand(keys.length)]); p[rand(p.length)].v++; }
      const next = all.map((x) => (typeof x === "string" ? theirs.get(x) : mine[x]).map(says).join(gap)).join(sep);
      log.push([next]);
      t.take(t.now, next);
    }
  }
  const got = t.text(typed), want = all.map((x) => (typeof x === "string" ? theirs.get(x) : mine[x]).map(says).join(gap)).join(sep);
  is(got.split(sep).sort(), want.split(sep).sort(), `own words corrected ${k}, ${field}: ${JSON.stringify(log)} → ${JSON.stringify(got)}`);
}
// ---- one who writes at two or three places and pauses anywhere, within a word too; and another who adds words before or after a
// line, or a line: each word is there, and none that was only begun (once in very many rounds one stays in what they wrote)
let begun = 0;
for (let k = 0; k < rounds; k++) {
  const rand = random(seed0 * 8e6 + k), pick = (l) => l[rand(l.length)], field = pick(["text", "text", "label"]), split = (t) => t.split(/\s+/).filter(Boolean);
  const was = field === "label" ? "Buy tea" : pick(["Buy tea", "Buy tea ", "Buy tea\nCall Bob", "List: \nBuy tea\nCall Bob", "Buy tea and milk"]), t = new SharedText(field, was, was), log = [was], words = split(was);
  let doc = was, typed = was;
  const other = () => {
    const w = pick(["steak", "or juice", "for Eve"]), at = rand(field === "label" ? 2 : 3), l = doc.split("\n"), q = rand(l.length);
    if (at === 0) l[q] = w + " " + l[q]; else if (at === 1) l[q] += (l[q].endsWith(" ") ? "" : " ") + w; else l.push(w);
    words.push(...split(w));
    log.push([l.join("\n")]);
    doc = t.take(doc, l.join("\n"));
  };
  for (let i = 2 + rand(2); i > 0; i--) {
    const spots = [...typed].flatMap((c, i) => (!i || /\s/.test(c) ? [i] : [])).concat(typed.length), at = pick(spots), w = pick(["honey", "two eggs", "please", "at noon today"]), was = typed;
    const more = (field !== "label" && at === was.length && !rand(3) ? "\n" : at && !/\s/.test(was[at - 1]) ? " " : "") + w + (at < was.length ? (/\s/.test(was[at]) ? "" : " ") : rand(3) ? "" : " ");
    words.push(...split(w));
    for (const n of [1 + rand(more.length), 1 + rand(more.length), more.length].sort((a, b) => a - b)) {
      log.push((typed = was.slice(0, at) + more.slice(0, n) + was.slice(at)));
      if (n === more.length || rand(2)) doc = t.keep(typed);
      if (!rand(5)) other();
    }
  }
  const got = new Set(split(doc)), want = new Set(words);
  const more = [...got].filter((w) => w !== "/" && !want.has(w));
  if (more.length) begun++;
  is([[...want].filter((w) => !got.has(w)), more.filter((w) => !log.flat().some((t) => split(t).includes(w)))], [[], []], `paused anywhere ${k}, ${field}: ${JSON.stringify(log)} → ${JSON.stringify(doc)}`);
}
is(begun <= rounds / 1000, true, `a word begun left in few rounds (${begun} of ${rounds})`);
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
// ---- a page that ended, some of what was typed on it saved, others' additions to that: each word is there as often as it was typed
for (let k = 0; k < rounds; k++) {
  const rand = random(seed0 * 8e6 + k), V = "tea milk ok ok ok yes a the tea bread".split(" "), some = () => Array.from({ length: 1 + rand(3) }, () => V[rand(V.length)]).join(" "), D = (text) => ({ nodes: [{ id: "b", kind: "text", text }] }), of = itemOf("b");
  const more = (t) => { const L = t.split("\n"), i = rand(L.length), op = rand(4); if (op === 0) L.splice(i + 1, 0, some()); else if (op === 1) L[i] += " " + some(); else if (op === 2) L[i] = some() + " " + L[i]; else L.push("", some()); return L.join("\n"); };
  const was = [some(), some()].slice(rand(2)).join("\n"), t = new SharedText("text", was, was), log = [was];
  let typed = was, saved = was;
  for (let i = 1 + rand(3); i > 0; i--) { t.keep((typed = more(typed))); if (rand(2)) saved = typed; log.push(typed); }
  let there = saved;
  for (let i = rand(3); i > 0; i--) there = more(there);
  const l = JSON.parse(JSON.stringify({ doc: D(typed), base: D(saved), open: leftOpen([{ texts: new Map([["text", t]]), here: (d) => of(d, d), of, any: (d) => d.nodes, where: () => ({ item: "b" }) }], D(typed), D(typed)) }));
  const got = joinLeft(l, D(there)).nodes[0].text, count = (t) => { const m = {}; for (const w of t.split(/\s+/)) if (w) m[w] = (m[w] ?? 0) + 1; return m; }, [T, W, G] = [typed, was, got].map(count);
  is(Object.keys(T).filter((w) => T[w] > (W[w] ?? 0) && (G[w] ?? 0) < T[w]), [], `random ${k}: left as its page ended: ${JSON.stringify(log)}, saved ${JSON.stringify(saved)}, there ${JSON.stringify(there)} → ${JSON.stringify(got)}`);
}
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
        theirs = next === base ? theirs : next === was || next === t.said || next === t.other || (base !== next && split(next).length && log.includes(next) && piece(base, next)) || (base ?? "").split(sep).includes(next) || [t.said, base].some((x) => split(next).join(" ") === split(x).join(" ")) ? null : { own: more ?? (op < 2 || !base ? next.split("\n").filter((l) => op > 1 || !base || !split(base).length || !base.split("\n").includes(l) || !base.includes("\n"))
              .filter((l) => ![typed, ...log].some((x) => typeof x === "string" && x.includes("\n") && x.split("\n").includes(l))).join("\n") : own) };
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
      // (…and what begins or ends with what this person had typed by then: that with more put to it)
      const put = () => log.some((m) => typeof m === "string" && ((theirs.own.startsWith(m + " ") && piece(now, theirs.own.slice(m.length))) || (theirs.own.endsWith(" " + m) && piece(now, theirs.own.slice(0, -m.length)))));
      if (theirs && !piece(now, theirs.own) && !put() && !(within(now, theirs.own) && split(theirs.own).length > 1)) bad = "not theirs";
      if (split(now).some((w) => w !== "/" && !words.has(w))) bad = "a word of two";
      if (split(now).length > (n + 1) * 24) bad = "it grows";
      // (a text of theirs that this page's hold by chance is told apart by how often it is there)
      if (!bad && theirs && mine && log.length === 3 && Array.isArray(log[2]) && log[2][0] === log[1] && !split(was).some((w) => split(typed).includes(w)) && typed !== log[2][1] && !piece(log[2][1], typed) && !log[2][1].split("\n").some((l) => l && typed.split("\n").includes(l)) && now !== typed + sep + log[2][1]) bad = "not both whole";
    }
    is(bad, "", `by chance ${k}, ${field}: ${JSON.stringify(log)} → ${JSON.stringify(t.text(typed))}`);
  }
}
console.log(bad ? `${bad} of ${checks} failed` : `ok: a text written by several is in it, each once (${checks} checks)`);
process.exit(bad ? 1 : 0);
