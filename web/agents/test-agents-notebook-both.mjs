// ci: web-artifacts.1 order=59 runner=bun chrome
// A notebook on a host whose file changes while it's open: typed in by another browser, or written by a program there. What
// changed is in TimeTravel's versions here too, so that each version is the notebook as it was, and going back to one never
// takes out what somebody else wrote before it.
//   (build web/dist first: SAGEBRUSH_AGENTS=1 bun web/build.ts)
//   CHROME=google-chrome bun web/agents/test-agents-notebook-both.mjs
import "../own-home.mjs";
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { VerbTable } from "../../host/src/verbs.ts";
import { CODE, file, H, notebook, ok, openPage, sleep, suite } from "./notebook-behind-rig.mjs";

const wait = async (f, ms = 20000) => { for (const t = Date.now(); Date.now() - t < ms; await sleep(100)) { const r = await Promise.resolve().then(f).catch(() => null); if (r) return r; } return null; };
const disk = (f = file) => JSON.parse(readFileSync(f, "utf8")).cells.map((c) => [].concat(c.source).join("")), inFile = (words, f = file) => wait(() => disk(f).join("\n").includes(words));
const cell = `[...document.querySelectorAll("#artifacts .nb-root .cell")].find((c) => c.offsetParent && /print\\("x is", x\\)/.test(c.querySelector("textarea")?.value))`;
const ttb = `[...document.querySelectorAll("#artifacts .pane-host:not([hidden]) [aria-controls]")].map((b) => document.getElementById(b.getAttribute("aria-controls"))?.querySelector('[data-nb="timetravel"]')).find(Boolean)`;
const tt = `document.querySelector("#artifacts .pane-host:not([hidden]) .hnb-tt:not([hidden])")`, info = `(${tt}?.querySelector(".hnb-ttinfo")?.textContent ?? "")`;
/** Typed at the top of the second cell, in place of its first `over` characters. */
const type = async (P, text, over = 0) => {
  await P.until(`!!${cell}`, 20000);
  await P.ev(`(() => { const t = ${cell}.querySelector("textarea"); t.focus(); t.setSelectionRange(0, ${over}); return true; })()`);
  await P.send("Input.insertText", { text });
};
const typed = async (P, words, f = file) => { await type(P, `# ${words}\n`); await inFile(words, f); };
const shows = (P, words) => wait(() => P.ev(`[...document.querySelectorAll("#artifacts .nb-root .cell textarea")].some((t) => t.offsetParent && t.value.includes(${JSON.stringify(words)}))`));
/** What TimeTravel shows, the newest version first: its line, and the cells' code. */
const versions = async (P) => {
  await P.ev(`(${ttb}.click(), true)`); await P.until(`/^Version/.test(${info})`, 10000); await sleep(400);
  const l = [];
  for (let i = await P.ev(`+(/ of (\\d+)/.exec(${info})?.[1] ?? 0)`); i > 0; i--) {
    l.push(await P.ev(`({ line: ${info}, code: [...${tt}.querySelectorAll("textarea")].map((t) => t.value).join("\\n") })`));
    if (i > 1) { await P.press(`${tt}.querySelector('[title="Older version"], [aria-label="Older version"]')`); await P.until(`${info}.startsWith("Version ${i - 1} of ")`, 5000); }
  }
  return l;
};
/** Back to the version `k` before the newest, from the newest. */
const back = async (P, k) => {
  await P.ev(`(${ttb}.click(), true)`); await P.until(`/^Version/.test(${info})`, 10000); await sleep(500);
  for (let i = 0; i < k; i++) { await P.press(`${tt}.querySelector('[title="Older version"], [aria-label="Older version"]')`); await sleep(300); }
  const code = await P.ev(`[...${tt}.querySelectorAll("textarea")].map((t) => t.value)`);
  await P.press(`[...${tt}.querySelectorAll("button")].find((x) => x.textContent === "Revert to this version")`);
  return code;
};
// (what the host is asked while `hold.of` has its name waits, till free())
const hold = { of: null, waits: [] }, free = () => { hold.of = null; for (const go of hold.waits.splice(0)) go(); }, call = VerbTable.prototype.call;
let slow = 0, any = null, lateRead = 0;
VerbTable.prototype.call = async function (name, ...a) {
  if (name === "fs.write" && slow) await sleep(slow);
  if (any && /^fs\.(read|write)$/.test(name)) await sleep(any() * LAG);
  if (name === hold.of) await new Promise((go) => hold.waits.push(go));
  const r = await call.call(this, name, ...a);
  // (…or the answer comes late: the file as it was)
  if (name === "fs.read" && (lateRead || any)) await sleep(lateRead || any() * LAG);
  return r;
};
/** A notebook of its own for a row, open in the pages; what's changed in it by a program. */
const other = (name) => join(dirname(file), `${name}.ipynb`), cells = (first, second = CODE.after) => [first, second];
const v4 = (codes, ids = ["first", "after"]) => JSON.stringify({ ...JSON.parse(notebook), ...(ids ? {} : { nbformat_minor: 4 }), cells: codes.map((source, i) => ({ cell_type: "code", ...(ids ? { id: ids[i] } : {}), metadata: {}, source, execution_count: null, outputs: [] })) });
const v3 = (codes) => JSON.stringify({ metadata: { name: "" }, nbformat: 3, nbformat_minor: 0, worksheets: [{ metadata: {}, cells: codes.map((input) => ({ cell_type: "code", collapsed: false, input, language: "python", metadata: {}, outputs: [] })) }] });
const shut = (P) => P.press(`${tt}.querySelector('[aria-label="Close TimeTravel"]')`);

for (const n of ["late", "ids", "once", "mine", "counts", "typing", "closed", "theirs", "back", "backclosed", "onway", "onwayclosed", "alone", "results", "closing", "quick"]) writeFileSync(other(n), v4(cells(CODE.first)));
const SEEDS = (process.env.SEEDS ?? "1,2,3").split(",").map(Number), [STEPS, GAP, LAG] = (process.env.ANY ?? "14,400,600").split(",").map(Number);
for (const n of SEEDS) writeFileSync(other(`any${n}`), v4(cells("a = 1", "b = 2")));
writeFileSync(other("opened"), v4(cells(CODE.first), null));
for (const n of ["old", "old2"]) writeFileSync(other(n), v3(cells(CODE.first)));
await suite(async (A) => {
  const B = await openPage(true), start = readFileSync(file, "utf8");
  await A.show(); await B.show();
  await typed(A, "typed in A"); ok("NB-comes", await shows(B, "typed in A"), "what one browser types comes into the notebook in the other");
  await typed(B, "typed in B"); await shows(A, "typed in B");
  const both = /# typed in B\n# typed in A\n/, b = await versions(B);
  ok("NB-both", both.test(b[0].code), "the version made there next has it too: it's the notebook as it was", b[0]);
  ok("NB-each", b.length === 3 && !/typed in/.test(b[2].code) && /typed in A/.test(b[1].code) && !/typed in B/.test(b[1].code) && /changed elsewhere/.test(b[1].line), "…after a version with only that, said to be changed elsewhere", b);
  await shut(B);

  // ---- a program on the host (an agent, say)
  const nb = JSON.parse(readFileSync(file, "utf8")); nb.cells.find((c) => c.id === "first").source = "x = 41  # an agent's\nprint(\"made x\")";
  writeFileSync(file, JSON.stringify(nb)); await shows(B, "an agent's"); await sleep(500);
  await typed(B, "after the agent");
  const c = await versions(B);
  ok("NB-agent", /an agent's/.test(c[0].code) && /after the agent/.test(c[0].code) && both.test(c[0].code), "a program changes the notebook, then one types: the version has both", c[0]);
  // back to the one before that, and to this one again
  const revert = `[...${tt}.querySelectorAll("button")].find((x) => x.textContent === "Revert to this version")`;
  await P0(B); await B.press(revert); await wait(() => !disk().join().includes("an agent's"));
  await B.ev(`(${ttb}.click(), true)`); await B.until(`/^Version/.test(${info})`, 10000); await sleep(500);
  await B.press(`${tt}.querySelector('[title="Older version"], [aria-label="Older version"]')`); await sleep(300); await B.press(revert);
  ok("NB-revert", await inFile("an agent's") && /after the agent/.test(disk().join("\n")) && both.test(disk().join("\n")), "going back to that version keeps what the others had written", disk());

  // ---- changed there and here in the same cell, and the file's taken: the version is the notebook then
  await sleep(1500);
  await B.ev(`(() => { const t = ${cell}.querySelector("textarea"); t.focus(); t.setSelectionRange(0, 0); return true; })()`);
  await B.send("Input.insertText", { text: "# given up\n" });
  const g = JSON.parse(readFileSync(file, "utf8")), x = g.cells.find((c) => /x is/.test([].concat(c.source).join("")));
  Object.assign(x, { execution_count: 78, outputs: [{ output_type: "stream", name: "stdout", text: ["x is theirs\n"] }] }); g.cells.find((c) => c.id === "first").source = "x = 42";
  writeFileSync(file, JSON.stringify(g));
  const reload = `[...document.querySelectorAll("#artifacts button")].find((b) => b.textContent === "Reload theirs" && b.offsetParent)`;
  const asked = await B.seen(`!!${reload}`, 10000); await sleep(1500); if (asked) await B.press(reload);
  await shows(B, "x = 42"); await sleep(800);
  const d = await versions(B); await shut(B);
  ok("NB-reload", asked && /^x = 42$/m.test(d[0].code) && !/given up/.test(d[0].code), "the file's taken in place of what was typed: the version is what the file has", { asked, v: d.slice(0, 2) });

  // ---- another tab of the same browser: both have one history
  writeFileSync(file, start); await wait(() => B.ev(`![...document.querySelectorAll("#artifacts .nb-root .cell textarea")].some((t) => /x = 42/.test(t.value))`)); await sleep(800);
  const C = await openPage("tab"); await C.show();
  const many = (await versions(C)).length; await shut(C);
  await typed(C, "typed in C"); await shows(A, "typed in C"); await typed(A, "typed after C"); await shows(C, "typed after C"); await sleep(1000);
  const e = await versions(C), f = await versions(A), once = (v, w) => v.code.split(w).length === 2;
  ok("NB-tabs", [e, f].every((l) => once(l[0], "# typed in C\n") && once(l[0], "# typed after C\n")) && e.length === many + 2 && f.length === many + 2, "two tabs of one browser: what's typed in one is one version, in both", { many, e: e.map((v) => v.line), f: f.map((v) => v.line), top: e[0].code });
  // (…also while what's typed in one is on its way to the file, and a program changes that meanwhile)
  await shut(C); await shut(A);
  hold.of = "fs.write";
  await type(A, "# on its way\n"); await wait(() => hold.waits.length); await sleep(500);
  const k = JSON.parse(readFileSync(file, "utf8")); k.cells.find((c) => c.id === "first").source = "x = 43"; writeFileSync(file, JSON.stringify(k));
  await shows(C, "x = 43"); await sleep(500);
  free();
  await inFile("on its way"); await shows(C, "on its way"); await sleep(1000);
  const w = await versions(C), way = (v) => once(v, "# on its way\n"), new43 = (v) => /^x = 43$/m.test(v.code);
  ok("NB-on-its-way", way(w[0]) && new43(w[0]) && /# typed in C\n/.test(w[0].code) && new43(w[1]) && !way(w[1]) && way(w[2]) && !new43(w[2]) && w.length === e.length + 3, "…and while what's typed is on its way to the file, a program changes that: a version of each, then one with both", w.slice(0, 4));
  await shut(C);

  // ---- each version is a notebook that was somewhere: the file as it was read, or what was typed; once
  const codes = (l) => l.map((v) => v.code).reverse(), whole = (first, second = CODE.after) => cells(first, second).join("\n"), same = (l, ...want) => JSON.stringify(codes(l)) === JSON.stringify(want);
  const mine = `[...document.querySelectorAll("#artifacts button")].find((b) => /^Keep mine/.test(b.textContent) && b.offsetParent)`;
  const both2 = async (name) => { await A.show(`${name}.ipynb`); await C.show(`${name}.ipynb`); await sleep(1000); return other(name); };
  let f2 = await both2("late");
  hold.of = "fs.read"; await type(A, "# one\n"); await inFile("# one", f2); await wait(() => hold.waits.length); await sleep(500);
  const reads = hold.waits.splice(0); hold.of = "fs.write"; await type(A, "# two\n", 6); await wait(() => hold.waits.length); for (const go of reads) go();
  await shows(C, "# one"); await sleep(500); free(); await shows(C, "# two"); await sleep(1000);
  const late = await versions(C); await shut(C);
  ok("NB-late", same(late, whole(CODE.first), whole(CODE.first, `# one\n${CODE.after}`), whole(CODE.first, `# two\n${CODE.after}`)), "what another tab typed, read here only once it's typed over there: no version but what was typed", codes(late));

  f2 = other("old"); await A.show("old.ipynb"); await sleep(1000);
  writeFileSync(f2, v3(cells("x = 49"))); await shows(A, "x = 49"); await sleep(800); await typed(A, "local", f2); await sleep(500);
  const old = await versions(A); await shut(A); const was = await back(A, 1); await wait(() => !disk(f2).join().includes("# local")); await sleep(500);
  ok("NB-old-format", same(old, whole(CODE.first), whole("x = 49"), whole("x = 49", `# local\n${CODE.after}`)) && JSON.stringify(was) === JSON.stringify(cells("x = 49")) && JSON.stringify(disk(f2)) === JSON.stringify(was), "a notebook of the oldest format changed by a program: going back to that writes its two cells", { old: codes(old), disk: disk(f2) });

  // (that page writes ids now; another one that opens the same, the same ones)
  const idsIn = (f) => JSON.parse(readFileSync(f, "utf8")).cells.map((c) => c.id).join();
  await C.show("old2.ipynb"); await sleep(500); await typed(C, "local", other("old2")); writeFileSync(f2, v3(cells("x = 49", "print(x)"))); await wait(() => A.ev(`![...document.querySelectorAll("#artifacts .nb-root .cell textarea")].some((t) => t.offsetParent && /x is/.test(t.value))`)); await sleep(500);
  writeFileSync(f2, v3(cells(CODE.first))); await A.until(`!!${cell}`, 10000); await sleep(500); await typed(A, "local", f2);
  ok("NB-same-ids", idsIn(f2) === idsIn(other("old2")), "cells without ids get the same ones in every tab", [idsIn(f2), idsIn(other("old2"))]);

  f2 = await both2("ids"); writeFileSync(f2, v4(cells("x = 45"), null)); await shows(A, "x = 45"); await shows(C, "x = 45"); await sleep(1000);
  // (the second cell ran again in each tab, which may ask whose results to keep)
  await type(A, "# new note\n"); if (await A.seen(`!!${mine}`, 2000)) await A.press(mine);
  await inFile("# new note", f2); await shows(C, "# new note"); await sleep(1000);
  const ids = [await versions(A), await versions(C)]; await shut(A); await shut(C);
  ok("NB-no-ids", ids.every((l) => same(l, whole(CODE.first), whole("x = 45"), whole("x = 45", `# new note\n${CODE.after}`))), "a program wrote the notebook without ids for its cells, open in two tabs: each cell once", ids.map(codes));

  f2 = await both2("once");
  for (const x of [42, 43, 44, 43]) { writeFileSync(f2, v4(cells(`x = ${x}`))); await shows(A, `x = ${x}`); await shows(C, `x = ${x}`); await sleep(400); }
  const once2 = [await versions(A), await versions(C)]; await shut(A); await shut(C);
  ok("NB-once", once2.every((l) => same(l, whole(CODE.first), whole("x = 42"), whole("x = 43"), whole("x = 44"), whole("x = 43"))), "what a program writes is one version, however many tabs read it; also what it had written before", once2.map(codes));

  f2 = await both2("mine"); hold.of = "fs.write"; await type(A, "# local\n"); await wait(() => hold.waits.length); await sleep(500);
  writeFileSync(f2, v4(cells(CODE.first, `# external\n${CODE.after}`))); await shows(C, "# external"); await sleep(500); free();
  const askedMine = await A.seen(`!!${mine}`, 10000);
  if (askedMine) await A.press(mine); await shows(C, "# local"); await sleep(1000);
  const [L, E] = ["local", "external"].map((w) => whole(CODE.first, `# ${w}\n${CODE.after}`)), kept = [await versions(A), await versions(C)]; await shut(A); await shut(C);
  ok("NB-keep-mine", askedMine && kept.every((l) => same(l, whole(CODE.first), L, E, L)), "changed in one place here and there, and mine kept: a version of each, none with both", kept.map(codes));

  f2 = await both2("theirs"); hold.of = "fs.write"; await type(A, "# local\n"); await wait(() => hold.waits.length); await sleep(500);
  writeFileSync(f2, v4(cells(CODE.first, `# external\n${CODE.after}`))); await shows(C, "# external"); await sleep(500); await type(A, "# more\n"); await sleep(1000); free();
  const askedTheirs = await A.seen(`!!${reload}`, 10000); if (askedTheirs) await A.press(reload); await sleep(1500);
  const its = [await versions(A), await versions(C)]; await shut(A); await shut(C);
  ok("NB-theirs", askedTheirs && its.every((l) => same(l, whole(CODE.first), L, E, whole(CODE.first, `# more\n# local\n${CODE.after}`), E)), "…and theirs taken, which another tab had read before: it's the newest version again", its.map(codes));

  // (the last words typed while the question is there: Reload theirs pressed before the notebook reports the edit)
  f2 = await both2("quick"); hold.of = "fs.write"; await type(A, "# local\n"); await wait(() => hold.waits.length);
  writeFileSync(f2, v4(cells(CODE.first, `# external\n${CODE.after}`))); await shows(C, "# external"); free();
  await A.until(`!!${reload}`, 10000);
  await type(A, "# last\n"); await A.press(reload); const loaded = await shows(A, "# external");
  const quick = [await versions(A), await versions(C)]; await shut(A); await shut(C);
  ok("NB-quick", loaded && quick.every((l) => same(l, whole(CODE.first), L, E, whole(CODE.first, `# last\n# local\n${CODE.after}`), E)), "Reload theirs pressed right after a key: what was typed last is a version in both tabs, before the file's", quick.map(codes));

  f2 = other("counts"); await A.show("counts.ipynb"); await sleep(1000); await type(A, "# local\n");
  const ran = JSON.parse(v4(cells(CODE.first))); Object.assign(ran.cells[0], { execution_count: 7, outputs: [{ output_type: "stream", name: "stdout", text: ["made x\n"] }] }); writeFileSync(f2, JSON.stringify(ran));
  await inFile("# local", f2); await wait(() => JSON.parse(readFileSync(f2, "utf8")).cells[0].outputs.length); await sleep(1500);
  const counts = await versions(A); await shut(A);
  ok("NB-counts", same(counts, whole(CODE.first), L) && !counts.some((v) => /elsewhere/.test(v.line)), "only results changed there as something is typed here: that is what was typed here", counts);

  // (…and results of the very cell typed in, and theirs taken: the text is as it was before)
  await type(A, "# given up\n"); await sleep(50); const ran2 = JSON.parse(readFileSync(f2, "utf8")); Object.assign(ran2.cells[1], { execution_count: 9, outputs: [{ output_type: "stream", name: "stdout", text: ["x is 41\n"] }] }); writeFileSync(f2, JSON.stringify(ran2));
  const askedAgain = await A.seen(`!!${reload}`, 10000); await sleep(1500); if (askedAgain) await A.press(reload); await sleep(1500);
  const taken = await versions(A); await shut(A);
  ok("NB-taken", askedAgain && same(taken, whole(CODE.first), L, whole(CODE.first, `# given up\n# local\n${CODE.after}`), L), "…theirs taken in place of what was typed: the newest version is the notebook as it is again", codes(taken));

  // ---- a line typed as a person types it, each save slow
  f2 = await both2("typing"); slow = 700; await A.send("Page.bringToFront");
  const LINE = "# the quick brown fox jumps over the lazy dog and runs home again";
  await type(A, "\n"); await A.ev(`(() => { const t = ${cell}.querySelector("textarea"); t.setSelectionRange(0, 0); return true; })()`);
  for (const word of LINE.split(" ")) { for (const ch of (word === "#" ? "" : " ") + word) { await A.send("Input.insertText", { text: ch }); await sleep(50); } await sleep(600); }
  await inFile(LINE, f2); await shows(C, LINE); await sleep(1500); slow = 0;
  const asTyped = (l) => l.every((v, i) => { const line = v.code.split("\n")[2]; return v.code === (i === l.length - 1 ? whole(CODE.first) : whole(CODE.first, `${line}\n${CODE.after}`)) && (i === l.length - 1 || LINE.startsWith(line)); });
  await C.send("Page.bringToFront"); const inC = await versions(C); await shut(C); const to = await back(C, 4); await wait(() => !disk(f2).join().includes("again")); await sleep(1000);
  const after = disk(f2); await A.send("Page.bringToFront"); const inA = await versions(A); await shut(A);
  ok("NB-typing", asTyped(inC) && inC.length > 5 && inC[0].code.includes(LINE), "a line typed in one of two tabs while each save takes its time: each version is the line as far as it was typed", codes(inC));
  ok("NB-exactly", JSON.stringify(after) === JSON.stringify(to) && inA[0].code === to.join("\n") && asTyped(inA.slice(1)), "…and going back to one writes exactly that", { to, after, inA: codes(inA).slice(-2) });

  f2 = await both2("closed"); hold.of = "fs.write"; await type(A, "# local\n"); await wait(() => hold.waits.length); await sleep(500); hold.of = null;
  await typed(C, "external", f2); await sleep(500); await C.send("Page.navigate", { url: "about:blank" }); await sleep(500); free();
  const askedToo = await A.seen(`!!${mine}`, 10000); if (askedToo) await A.press(mine); await inFile("# local", f2); await sleep(1000);
  const closed = await versions(A); await shut(A);
  ok("NB-kept", askedToo && same(closed, whole(CODE.first), L, E, L), "mine kept over what another tab wrote, closed since: the newest version is the notebook", codes(closed));

  // ---- a tab opened later: it knows nothing of the cells' ids in the first
  f2 = other("opened"); await A.show("opened.ipynb"); await sleep(800); writeFileSync(f2, v4(["# new", CODE.first, CODE.after], null)); await shows(A, "# new"); await sleep(1500);
  const D = await openPage("tab"); await D.show("opened.ipynb"); await sleep(1000);
  const opened = [await versions(A), await versions(D)]; await shut(A); await shut(D);
  ok("NB-opened", opened.every((l) => same(l, whole(CODE.first), ["# new", CODE.first, CODE.after].join("\n"))), "a notebook without ids for its cells, opened in one more tab: no version of its own", opened.map(codes));

  // ---- a text that comes back: put in and taken out again in one tab, while the other still reads it with the first; each
  // version once, and nothing "changed elsewhere", for nobody else wrote anything
  const [O, ONE, LOCAL] = [whole(CODE.first), whole(CODE.first, `# one\n${CODE.after}`), L], ours = (l) => !l.some((v) => /elsewhere/.test(v.line));
  const leave = async (P) => { await P.send("Page.navigate", { url: "about:blank" }); await sleep(500); };
  for (const name of ["back", "backclosed"]) {
    const T = name === "back" ? D : await openPage("tab"), f = other(name);
    await A.show(`${name}.ipynb`); await T.show(`${name}.ipynb`); await sleep(1000);
    lateRead = 900; slow = 1400; await type(A, "# one\n"); await inFile("# one", f); await type(A, "", 6);
    const had = await shows(T, "# one"); if (T !== D) await leave(T);
    await wait(() => !disk(f).join().includes("# one")); await sleep(2500); lateRead = slow = 0;
    const l = [await versions(A), ...(T === D ? [await versions(D)] : [])]; await shut(A); if (T === D) await shut(D);
    ok(`NB-${name}`, had && l.every((v) => same(v, O, ONE, O) && ours(v)), `a line put in and taken out again, which the other tab${T === D ? "" : ", closed then,"} reads late: three versions, all typed here`, l.map((v) => v.map((x) => [x.line, x.code.split("\n")[2]])));
  }
  // ---- a tab opened while what's typed in the first is on its way to the file: that is no change made elsewhere
  for (const name of ["onway", "onwayclosed"]) {
    const T = name === "onway" ? D : await openPage("tab"), f = other(name);
    await A.show(`${name}.ipynb`); await sleep(1000);
    hold.of = "fs.write"; await type(A, "# local\n"); await wait(() => hold.waits.length); await sleep(500);
    await T.show(`${name}.ipynb`); await sleep(1500); if (T !== D) await leave(T);
    free(); await inFile("# local", f); if (T === D) await shows(D, "# local"); await sleep(1500);
    const l = [await versions(A), ...(T === D ? [await versions(D)] : [])]; await shut(A); if (T === D) await shut(D);
    ok(`NB-${name}`, l.every((v) => same(v, O, LOCAL) && ours(v)), `another tab opened${T === D ? "" : ", and closed again,"} while a save is on its way: what was typed is one version, the newest`, l.map((v) => v.map((x) => [x.line, x.code.split("\n")[2]])));
  }
  // ---- one tab: a program writes in the cell typed in before that is saved
  f2 = other("alone"); await A.show("alone.ipynb"); await sleep(1000);
  hold.of = "fs.write"; await type(A, "# local\n"); await wait(() => hold.waits.length); writeFileSync(f2, v4(cells(CODE.first, `# external\n${CODE.after}`))); free();
  const askedAlone = await A.seen(`!!${mine}`, 10000); if (askedAlone) await A.press(mine); await inFile("# local", f2); await sleep(1500);
  const alone = await versions(A); await shut(A);
  ok("NB-alone", askedAlone && same(alone, O, L, E, L) && /elsewhere/.test(alone[1].line), "one tab, and mine kept over what a program wrote: that is a version too", alone.map((x) => [x.line, x.code.split("\n")[2]]));
  // ---- closed as what was typed last still waits for its turn: another tab is at the notebook's history, and the save before it waits
  f2 = other("closing"); await A.show("closing.ipynb"); await sleep(1000);
  // (under the name its history is kept by, which says whose it is too)
  const place = `place:machine:${H.transport.keys.id}:${await A.ev(`${A.row("closing.ipynb")}.dataset.path`)}`;
  const keptBy = await A.ev(`new Promise((ok) => { const r = indexedDB.open("sagebrush-history"); r.onsuccess = () => { const q = r.result.transaction("history").objectStore("history").getAllKeys();
    q.onsuccess = () => { r.result.close(); ok(q.result.map(([nb]) => nb).find((nb) => /^of:/.test(nb) && nb.endsWith(${JSON.stringify(place)})) ?? null); }; }; })`);
  const lock = JSON.stringify(`sagebrush-history-read:${keptBy}`), waits = (what) => `navigator.locks.query().then((l) => l.${what}.some((x) => x.name === ${lock}))`;
  await D.ev(`(void navigator.locks.request(${lock}, () => new Promise((go) => { window.__leave = go; })), true)`); await D.until(waits("held"), 5000);
  await type(A, "# local\n"); const queued = await wait(() => D.ev(waits("pending")), 5000);
  await type(A, "# more\n"); await sleep(300); await A.press(`document.querySelector("#artifacts .tab-wrap.on [data-close]")`); await inFile("# more", f2); await sleep(1000); await D.ev(`(__leave(), true)`);
  await A.show("closing.ipynb"); await A.until(`!!${cell}`, 10000); await sleep(1000);
  const closing = await versions(A); await shut(A);
  ok("NB-closing", queued && same(closing, O, LOCAL, whole(CODE.first, `# more\n# local\n${CODE.after}`)) && ours(closing), "a notebook closed as what was typed waits to be kept: it's kept, as typed here", { queued, v: closing.map((x) => [x.line, x.code.split("\n")[2]]) });
  // ---- only results change, more than once
  f2 = other("results"); await A.show("results.ipynb"); await sleep(1000);
  for (const n of [1, 2, 3]) { const x = JSON.parse(v4(cells(CODE.first))); Object.assign(x.cells[0], { execution_count: n, outputs: [{ output_type: "stream", name: "stdout", text: [`${n}\n`] }] }); writeFileSync(f2, JSON.stringify(x)); await sleep(700); }
  const results = await versions(A); await shut(A);
  ok("NB-results", same(results, O), "a program writes other results, and the same cells: no version", codes(results));

  // ---- anything, anywhere: lines typed and taken out in two tabs and another browser, and a program's, up to 0.4 s apart,
  // few different ones, so that what was comes back, and each read, its answer, and each write of the file taking its time: every version is a notebook that was somewhere, and the newest one,
  // 2.5 s after the last of it, the notebook
  for (const seed of SEEDS) {
    let r = seed * 7919; const rnd = () => ((r = (r * 48271) % 2147483647) / 2147483647), pick = (l) => l[Math.floor(rnd() * l.length)];
    const pages = { A, B, D }, f = other(`any${seed}`), was = new Set(), log = [], text = (l) => l.join("\n");
    const area = `[...document.querySelectorAll("#artifacts .nb-root .cell textarea")].filter((t) => t.offsetParent)`;
    for (const P of Object.values(pages)) {
      await P.show(`any${seed}.ipynb`, "a = 1");
      await P.ev(`(() => { const all = (window.__was ??= new Set()), look = () => all.add(${area}.map((t) => t.value).join("\\n")); look(); addEventListener("input", look); new MutationObserver(look).observe(document.querySelector("#artifacts"), { subtree: true, childList: true, characterData: true, attributes: true }); return true; })()`);
    }
    await sleep(1000); let n = 0; r = seed; any = Math.random;
    const step = async (k) => {
      const [name, P] = pick(Object.entries(pages)), at = rnd(), i = pick([0, 1]), what = rnd(), line = `# ${name}${pick([1, 2, 3])}`; n++;
      log.push(`${k}: ${what < 0.12 ? "program" : what < 0.27 ? `${name} takes out` : `${name} types`} ${n}`);
      if (what < 0.12) { const d = JSON.parse(readFileSync(f, "utf8")), c = d.cells[i]; c.source = `${[].concat(c.source).join("")}\n# p${n}`; writeFileSync(f, JSON.stringify(d)); was.add(text(disk(f))); return; }
      await P.ev(`(() => { const t = ${area}[${i}]; if (!t) return; const l = t.value.split("\\n"), to = Math.floor(${at} * (l.length + 1)), pos = l.slice(0, to).join("\\n").length + (to && to <= l.length ? 1 : 0); t.focus(); if (${what} < 0.27 && to < l.length) t.setSelectionRange(pos, Math.min(t.value.length, pos + l[to].length + 1)); else t.setSelectionRange(Math.min(pos, t.value.length), Math.min(pos, t.value.length)); return true; })()`);
      await P.send("Input.insertText", { text: what < 0.27 ? "" : `${line}\n` });
    };
    for (let k = 0; k < STEPS; k++) { await step(k); await sleep(rnd() * GAP); }
    // (asked: one of the two)
    const asks = async () => { for (const [name, P] of Object.entries(pages)) { const b = `[...document.querySelectorAll("#artifacts button")].filter((b) => b.offsetParent && /^(Keep mine|Reload theirs)/.test(b.textContent))`; if (await P.ev(`${b}.length`)) { const w = pick([0, 1]); log.push(`${name} chooses ${w}`); await P.ev(`(${b}[${w}]?.click(), true)`); return true; } } };
    for (let k = 0; k < 8; k++) { await sleep(Math.max(2500, 4 * LAG)); if (!(await asks())) break; }
    any = null; const shown = {}, l = {};
    for (const [name, P] of Object.entries(pages)) { for (const x of JSON.parse(await P.ev(`JSON.stringify([...__was])`))) was.add(x); shown[name] = await P.ev(`${area}.map((t) => t.value).join("\\n")`); l[name] = codes(await versions(P)); await shut(P); }
    const now = text(disk(f)), late = Object.keys(pages).filter((x) => shown[x] !== now || l[x].at(-1) !== now), never = Object.values(l).flat().filter((x) => !was.has(x)), twice = Object.values(l).some((v) => v.some((x, i) => i && x === v[i - 1]));
    ok(`NB-any-${seed}`, !late.length && !never.length && !twice, `at random (${seed}): the newest version is the notebook, and each was one (${l.A.length} here, ${l.B.length} there)`, { late: late.map((x) => [x, shown[x] === now, l[x].at(-1)]), now, never, twice, log });
    if (process.env.DUMP && (late.length || never.length)) console.log(JSON.stringify({ now, late, never, log, l }, null, 1));
  }
  ok("NB-quiet", ![A, B, C, D].flatMap((P) => P.exceptions).length, "nothing thrown in the pages", [A, B, C, D].map((P) => P.exceptions));
});
/** (the version shown is the oldest now) */
async function P0(P) { await P.until(`/^Version 1 of /.test(${info})`, 5000); }
