// ci: web-artifacts.1 order=59 runner=bun chrome
// A notebook on a host whose file changes while it's open: typed in by another browser, or written by a program there. What
// changed is in TimeTravel's versions here too, so that each version is the notebook as it was, and going back to one never
// takes out what somebody else wrote before it.
//   (build web/dist first: SAGEBRUSH_AGENTS=1 bun web/build.ts)
//   CHROME=google-chrome bun web/agents/test-agents-notebook-both.mjs
import "../own-home.mjs";
import { readFileSync, writeFileSync } from "node:fs";
import { VerbTable } from "../../host/src/verbs.ts";
import { file, ok, openPage, sleep, suite } from "./notebook-behind-rig.mjs";

const wait = async (f, ms = 20000) => { for (const t = Date.now(); Date.now() - t < ms; await sleep(100)) { const r = await Promise.resolve().then(f).catch(() => null); if (r) return r; } return null; };
const disk = () => JSON.parse(readFileSync(file, "utf8")).cells.map((c) => [].concat(c.source).join("")), inFile = (words) => wait(() => disk().join("\n").includes(words));
const cell = `[...document.querySelectorAll("#artifacts .nb-root .cell")].find((c) => c.offsetParent && /print\\("x is", x\\)/.test(c.querySelector("textarea")?.value))`;
const tt = `document.querySelector("#artifacts .pane-host:not([hidden]) .hnb-tt:not([hidden])")`, info = `(${tt}?.querySelector(".hnb-ttinfo")?.textContent ?? "")`;
const typed = async (P, words) => {
  await P.until(`!!${cell}`, 20000);
  await P.ev(`(() => { const t = ${cell}.querySelector("textarea"); t.focus(); t.setSelectionRange(0, 0); return true; })()`);
  await P.send("Input.insertText", { text: `# ${words}\n` }); await inFile(words);
};
const shows = (P, words) => wait(() => P.ev(`[...document.querySelectorAll("#artifacts .nb-root .cell textarea")].some((t) => t.value.includes(${JSON.stringify(words)}))`));
/** What TimeTravel shows, the newest version first: its line, and the cells' code. */
const versions = async (P) => {
  await P.ev(`(document.querySelector('[data-nb="timetravel"]').click(), true)`); await P.until(`/^Version/.test(${info})`, 10000); await sleep(1000);
  const l = [];
  for (let i = await P.ev(`+(/ of (\\d+)/.exec(${info})?.[1] ?? 0)`); i > 0; i--) {
    l.push(await P.ev(`({ line: ${info}, code: [...${tt}.querySelectorAll("textarea")].map((t) => t.value).join("\\n") })`));
    if (i > 1) { await P.press(`${tt}.querySelector('[title="Older version"], [aria-label="Older version"]')`); await sleep(300); }
  }
  return l;
};
const shut = (P) => P.press(`${tt}.querySelector('[aria-label="Close TimeTravel"]')`);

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
  await B.ev(`(document.querySelector('[data-nb="timetravel"]').click(), true)`); await B.until(`/^Version/.test(${info})`, 10000); await sleep(500);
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
  const call = VerbTable.prototype.call, held = [];
  VerbTable.prototype.call = async function (name, ...a) { if (name === "fs.write") await new Promise((go) => held.push(go)); return call.call(this, name, ...a); };
  await A.ev(`(() => { const t = ${cell}.querySelector("textarea"); t.focus(); t.setSelectionRange(0, 0); return true; })()`);
  await A.send("Input.insertText", { text: "# on its way\n" }); await wait(() => held.length); await sleep(500);
  const k = JSON.parse(readFileSync(file, "utf8")); k.cells.find((c) => c.id === "first").source = "x = 43"; writeFileSync(file, JSON.stringify(k));
  await shows(C, "x = 43"); await sleep(500);
  VerbTable.prototype.call = call; for (const go of held.splice(0)) go();
  await inFile("on its way"); await shows(C, "on its way"); await sleep(1000);
  const w = await versions(C), i = w.findLastIndex((v) => /on its way/.test(v.code));
  ok("NB-on-its-way", i >= 0 && w.slice(0, i + 1).every((v) => once(v, "# on its way\n")) && /^x = 43$/m.test(w[0].code) && /# typed in C\n/.test(w[0].code), "…and what's on its way to the file as a program changes that stays in every version from then on", w.map((v) => [v.line, v.code.slice(0, 90)]));
  ok("NB-quiet", ![A, B, C].flatMap((P) => P.exceptions).length, "nothing thrown in the pages", [A, B, C].map((P) => P.exceptions));
});
/** (the version shown is the oldest now) */
async function P0(P) { await P.until(`/^Version 1 of /.test(${info})`, 5000); }
