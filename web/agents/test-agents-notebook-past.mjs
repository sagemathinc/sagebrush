// ci: web-artifacts-files.1 order=57 runner=bun chrome
// The Agents page: the TimeTravel of a notebook of this browser's own, beside a chat (notebook-past.ts): the versions
// kept already, what was typed a moment ago among them; an older one shown, and made the notebook again, with what was
// there before kept as a version, also after a reload; one an agent's change made says whose it is; what is saved while it's
// shown joins it, another tab's too; and going back is refused, in words, when the notebook as it is can't be kept first.
//   SAGEBRUSH_AGENTS=1 bun web/build.ts && CHROME=google-chrome bun web/agents/test-agents-notebook-past.mjs
import { spawn } from "node:child_process";
import { join } from "node:path";
import { startServe } from "../test-port.mjs";
import { browser } from "./a14-cases.mjs";

const here = new URL(".", import.meta.url).pathname, JS = JSON.stringify, sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let failures = 0, n = 0, server;
const ok = (id, c, msg, detail) => { n++; if (!c) failures++; console.log(`${c ? "ok  " : "FAIL"} ${id}: ${msg}${!c && detail !== undefined ? "  " + JS(detail).slice(0, 900) : ""}`); };
const site = `http://127.0.0.1:${await startServe(() => (server = spawn("python3", [join(here, "..", "serve.py"), "0"], { stdio: ["ignore", "pipe", "pipe"] }))).port}`;
const B = await browser();
const until = async (P, x, ms = 15000) => { const t = Date.now(); for (;;) { if (await P.ev(x).catch(() => false)) return true; if (Date.now() - t > ms) return false; await sleep(40); } };
const PANE = `document.querySelector("#artifacts .pane-host:not([hidden])")`, TT = `${PANE}?.querySelector(".hnb-tt:not([hidden])")`, CELLS = `${PANE}.querySelector(":scope .file-body > .nb-artifact .nb-root")`;
const REG = `globalThis[Symbol.for("sagebrush.file-locations.v1")].registered.get("browser")`;
const shown = (root) => `[...${root}.querySelectorAll(".cell")].map((c) => c.querySelector("textarea")?.value ?? "")`;
const now = (P) => P.ev(shown(CELLS)), then = (P) => P.ev(`${TT} ? ${shown(TT)} : []`), info = (P) => P.ev(`${TT}?.querySelector(".hnb-ttinfo").textContent ?? ""`);
const press = (P, x) => P.ev(`(${x}.click(), true)`);
const button = (t) => `[...${TT}.querySelectorAll("button")].find((b) => b.textContent === ${JS(t)} || b.getAttribute("aria-label") === ${JS(t)})`;
const toggle = (P) => press(P, `[...document.querySelectorAll('[data-nb="timetravel"]')].at(-1)`);
const type = async (P, text) => {
  await P.ev(`(() => { const t = ${CELLS}.querySelector(".cell textarea"); t.focus(); t.setSelectionRange(t.value.length, t.value.length); return true; })()`);
  await P.send("Input.insertText", { text });
};
const saved = (P) => until(P, `${PANE}.querySelector(".hnb-saved")?.textContent === "Saved"`);
const open = async (P, file = "Past.ipynb") => {
  await until(P, `!!globalThis[Symbol.for("sagebrush.file-locations.v1")]?.registered.get("browser")`);
  return async () => {
    const row = `[...document.querySelectorAll("nav.side *")].find((e) => !e.children.length && e.textContent.trim() === ${JS(file)})`;
    await until(P, `!!${row}`);
    await press(P, row);
    await until(P, `!!${CELLS}?.querySelector(".cell textarea") && ${PANE}.querySelector(".hnb-saved")?.textContent === "Saved"`);
    await sleep(600); // (the page gives the message box its focus back once the notebook is drawn)
  };
};

try {
  const P = await B.tab();
  await P.navigate(`${site}/agents/?ui=next&speed=20&setup=0`);
  await until(P, `document.readyState === "complete" && !!document.querySelector("#editor textarea, #editor .mb-block")`);
  const show = await open(P);
  const doc = JS({ cells: [{ cell_type: "code", execution_count: 1, id: "c1", metadata: {}, outputs: [], source: ["a = 1"] }, { cell_type: "code", execution_count: 2, id: "c2", metadata: {}, outputs: [{ output_type: "stream", name: "stdout", text: ["kept output\n"] }], source: ["print('kept output')"] }], metadata: { kernelspec: { name: "python3", display_name: "Python 3", language: "python" } }, nbformat: 4, nbformat_minor: 5 });
  await P.ev(`${REG}.createByPerson("/Past.ipynb", new TextEncoder().encode(${JS(doc)})).then(() => true)`);
  await show();
  ok("NP-offered", await P.ev(`!!document.querySelector('[data-nb="timetravel"]')`), "⋯ has TimeTravel for a notebook of this browser's");
  await type(P, "\nb = 2"); await sleep(700); await saved(P);
  await type(P, "\nc = 3"); // (and not saved yet as it's opened)
  await toggle(P);
  await until(P, `/^Version (\\d+) of \\1 /.test(${TT}?.querySelector(".hnb-ttinfo").textContent ?? "")`);
  const i1 = await info(P), v1 = await then(P);
  ok("NP-newest", v1[0] === "a = 1\nb = 2\nc = 3", "opened: the newest version, with what was typed a moment before", { i1, v1 });
  ok("NP-newest-no-revert", await P.ev(`${button("Revert to this version")}.disabled`), "…which there is nothing to go back to");
  await press(P, button("Older version"));
  const v2 = await then(P), i2 = await info(P);
  ok("NP-older", v2[0] === "a = 1\nb = 2" && /^Version \d+ of /.test(i2), "the one before it, as it was", { v2, i2 });
  ok("NP-untouched", (await now(P))[0] === "a = 1\nb = 2\nc = 3", "looking changes nothing in the notebook");
  await press(P, button("Revert to this version"));
  ok("NP-revert", (await until(P, `!${TT} && ${shown(CELLS)}[0] === "a = 1\\nb = 2"`)) && /kept output/.test(await P.ev(`${CELLS}.innerText`)), "Revert: it is the notebook again, a cell that didn't change with its output", await now(P));
  await sleep(700); await saved(P);
  await toggle(P);
  await until(P, `/^Version (\\d+) of \\1 /.test(${TT}?.querySelector(".hnb-ttinfo").textContent ?? "")`);
  const v3 = await then(P); await press(P, button("Older version")); const v4 = await then(P);
  ok("NP-nothing-lost", v3[0] === "a = 1\nb = 2" && v4[0] === "a = 1\nb = 2\nc = 3", "the notebook from before is the version before", { v3, v4 });
  await press(P, button("Close TimeTravel"));
  ok("NP-close", (await until(P, `!${TT}`)) && await P.ev(`${CELLS}.getClientRects().length > 0`), "closed: the notebook again");

  // ---- saved while it's shown
  await toggle(P);
  await until(P, `/^Version (\\d+) of \\1 /.test(${TT}?.querySelector(".hnb-ttinfo").textContent ?? "")`);
  // (the notebook is hidden meanwhile: as an agent's change, or another tab's, would come into it)
  await P.ev(`(() => { const t = ${CELLS}.querySelector(".cell textarea"); t.value += "\\nd = 4"; t.dispatchEvent(new InputEvent("input", { bubbles: true })); return true; })()`);
  ok("NP-joins", await until(P, `${shown(TT)}[0] === "a = 1\\nb = 2\\nd = 4"`, 8000), "what is saved while it's shown is the newest version there", [await info(P), await then(P)]);
  await press(P, button("Close TimeTravel"));

  // ---- saved in another tab while it's shown
  const Q = await B.tab();
  await Q.navigate(`${site}/agents/?ui=next&speed=20&setup=0`);
  await until(Q, `document.readyState === "complete" && !!document.querySelector("#editor textarea, #editor .mb-block")`);
  await (await open(Q))();
  await P.send("Page.bringToFront");
  await toggle(P);
  await until(P, `/^Version (\\d+) of \\1 /.test(${TT}?.querySelector(".hnb-ttinfo").textContent ?? "")`);
  await Q.send("Page.bringToFront");
  await type(Q, "\ne = 5"); await sleep(700); await saved(Q);
  await P.send("Page.bringToFront");
  ok("NP-other-tab", await until(P, `${shown(TT)}[0] === "a = 1\\nb = 2\\nd = 4\\ne = 5"`, 8000), "…and so is what another tab saved", [await info(P), await then(P)]);
  await press(P, button("Close TimeTravel"));
  await Q.close?.();

  // ---- after a reload
  await P.navigate(`${site}/agents/?ui=next&speed=20&setup=0`);
  await until(P, `document.readyState === "complete" && !!document.querySelector("#editor textarea, #editor .mb-block")`);
  await (await open(P))();
  await toggle(P);
  await until(P, `/^Version (\\d+) of \\1 /.test(${TT}?.querySelector(".hnb-ttinfo").textContent ?? "")`);
  const all = [];
  for (let i = 0; i < 12; i++) { all.unshift((await then(P))[0]); if (await P.ev(`${button("Older version")}.disabled`)) break; await press(P, button("Older version")); }
  ok("NP-reload", JS(all) === JS(["a = 1", "a = 1\nb = 2", "a = 1\nb = 2\nc = 3", "a = 1\nb = 2", "a = 1\nb = 2\nd = 4", "a = 1\nb = 2\nd = 4\ne = 5"]), "the page loaded again: every version is there, each once", all);
  await press(P, button("Close TimeTravel"));

  // ---- it can't be kept: no going back
  await P.ev(`(() => { const p = IDBDatabase.prototype, T = p.transaction; window.__ok = () => { p.transaction = T; }; p.transaction = function (s, m, ...a) { if (m === "readwrite") throw new DOMException("full", "QuotaExceededError"); return T.call(this, s, m, ...a); }; return true; })()`);
  await type(P, "\nonly here");
  await toggle(P);
  await until(P, `/^Version \\d+ of /.test(${TT}?.querySelector(".hnb-ttinfo").textContent ?? "")`);
  await press(P, button("Older version")); await press(P, button("Older version"));
  await press(P, button("Revert to this version"));
  ok("NP-refused", (await until(P, `/Not reverted: the notebook as it is now couldn't be kept as a version first/.test(document.body.innerText)`, 12000)) && /only here/.test((await now(P))[0]), "it can't be saved now: not gone back, said, and what was typed is still there", await now(P));
  await P.ev(`(window.__ok(), true)`);

  // ---- a cell moved, one put between; the language; a pasted picture
  const PNG = "iVBORw0KGgoAAAANSUhEUgAAACAAAAAgCAIAAAD8GO2jAAAAKklEQVR42mM4EaBBU8QwasGoBaMWjFowasGoBaMWjFowasGoBaMWDBULAFMMAEyIPdnoAAAAAElFTkSuQmCC";
  const cell = (id, source) => ({ cell_type: "code", execution_count: null, id, metadata: {}, outputs: [], source: [source] });
  const more = JS({ cells: [cell("m1", "one = 1"), cell("m2", "two = 2")], metadata: { kernelspec: { name: "python3", display_name: "Python 3", language: "python" } }, nbformat: 4, nbformat_minor: 5 });
  await P.ev(`${REG}.createByPerson("/More.ipynb", new TextEncoder().encode(${JS(more)})).then(() => true)`);
  await (await open(P, "More.ipynb"))();
  const at = (i) => `[...${CELLS}.querySelectorAll(".cell")][${i}]`, tool = (d) => `${PANE}.querySelector('[data-nb="${d}"]')`;
  const settled = async () => { await sleep(700); await saved(P); };
  const looked = async () => { await toggle(P); await until(P, `/^Version (\\d+) of \\1 /.test(${TT}?.querySelector(".hnb-ttinfo").textContent ?? "")`); };
  const revert = async (want) => { await press(P, button("Revert to this version")); const done = await until(P, `!${TT} && ${JS(JS(want))} === JSON.stringify(${shown(CELLS)})`, 6000); if (!done) await P.ev(`(${button("Close TimeTravel")}?.click(), true)`).catch(() => {}); return done; };
  await press(P, `${at(0)}.querySelector('[data-a="down"]')`); await settled();
  await looked(); await press(P, button("Older version"));
  ok("NP-moved", JS(await then(P)) === JS(["one = 1", "two = 2"]) && await revert(["one = 1", "two = 2"]), "a cell moved down: gone back to before it was", [await now(P), await info(P), await then(P).catch(() => null), await P.ev(`/Not reverted.*/.exec(document.body.innerText)?.[0] ?? ""`)]);
  await settled();
  await press(P, `${at(0)}.querySelector('[data-a="addcode"]')`); await sleep(100);
  await P.send("Input.insertText", { text: "between = 1.5" }); await settled();
  await looked(); await press(P, button("Older version"));
  // (while it shows, nothing acts on the notebook that's hidden)
  const live = `[${tool("runall")}, ${tool("add")}].map((b) => b.disabled)`, n0 = (await now(P)).length;
  const offNow = await P.ev(live);
  await press(P, tool("runall")); await press(P, tool("add")); await sleep(200);
  ok("NP-live-off", JS(offNow) === "[true,true]" && (await now(P)).length === n0 && !(await P.ev(`!!${CELLS}.querySelector(".running, .queued")`)), "an earlier version shows: Run all and + Code are off", [offNow, await now(P)]);
  await press(P, button("Close TimeTravel"));
  ok("NP-live-on", JS(await P.ev(live)) === "[false,false]", "…and on again once it's closed", await P.ev(live));
  await looked(); await press(P, button("Older version"));
  ok("NP-inserted", await revert(["one = 1", "two = 2"]) && JS(await P.ev(live)) === "[false,false]", "a cell put between two others: gone back to before it was, and they are on", [await now(P), await P.ev(live)]);
  await settled();
  await P.ev(`(window.confirm = () => true, true)`); // (another language is asked about first)
  const lang = `${PANE}.querySelector('[data-nb="mode"]')`;
  await P.ev(`(() => { const s = ${lang}; s.value = "sage"; s.dispatchEvent(new Event("change", { bubbles: true })); return true; })()`); await settled();
  await looked(); await press(P, button("Older version")); await press(P, button("Revert to this version"));
  ok("NP-language", await until(P, `!${TT} && ${lang}.value === "python"`, 6000), "gone back to before the language was another: the toolbar says the one it's in", await P.ev(`${lang}.value`));
  await settled();
  await press(P, `${at(0)}.querySelector('[data-a="addmd"]')`); await sleep(150);
  await P.ev(`(() => { const dt = new DataTransfer(), c = ${at(1)}; dt.items.add(new File([Uint8Array.from(atob(${JS(PNG)}), (x) => x.charCodeAt(0))], "p.png", { type: "image/png" })); (c.querySelector(".me-c") ?? c.querySelector("textarea")).dispatchEvent(new ClipboardEvent("paste", { clipboardData: dt, bubbles: true, cancelable: true })); return true; })()`);
  await until(P, `/attachment:/.test(${at(1)}.querySelector("textarea").value)`); await settled();
  await looked();
  ok("NP-picture", await until(P, `[...${TT}.querySelectorAll(".mdout img")].some((x) => x.naturalWidth === 32)`, 6000), "a pasted picture is in the version too", await P.ev(`[...(${TT}?.querySelectorAll(".mdout") ?? [])].map((x) => x.innerHTML.slice(0, 200))`));
  // ---- an agent's changes while it's shown
  const by = { kind: "agent", actor: "agent:claude", label: "Claude", place: "this browser", person: null };
  for (const k of [1, 2, 3]) await P.ev(`(async () => { const w = window.__pageFiles.w.asAgent(${JS(by)}), c = (await w.read("/More.ipynb")).content; c.cells[0].code = "one = 1" + "  # by an agent ${k}"; const r = c.rev; delete c.historyAutosaveId; await w.write("/More.ipynb", c, { base: r, author: ${JS(by)} }); return true; })()`);
  const whose = async () => { const l = []; for (let i = 0; i < 3; i++) { l.unshift([(await then(P))[0], await info(P)]); await press(P, button("Older version")); } return l; };
  await until(P, `/agent 3/.test(${shown(TT)}[0])`, 8000); await sleep(500);
  const w1 = await whose();
  ok("NP-agent", w1.every(([c, i], k) => c.endsWith(`agent ${k + 1}`) && / · .*Claude/.test(i)), "an agent's changes, made while it's shown, say whose they are", w1);
  await press(P, button("Close TimeTravel")); await looked();
  const w2 = await whose();
  ok("NP-agent-after", w2.every(([c, i], k) => c.endsWith(`agent ${k + 1}`) && / · .*Claude/.test(i)), "…also when it's opened again", w2);
  await press(P, button("Close TimeTravel"));
  // ---- its language changed in another tab: the toolbar says so here too, and in both directions
  await settled();
  const R = await B.tab();
  await R.navigate(`${site}/agents/?ui=next&speed=20&setup=0`);
  await until(R, `document.readyState === "complete" && !!document.querySelector("#editor textarea, #editor .mb-block")`);
  await (await open(R, "More.ipynb"))();
  await R.ev(`(window.confirm = () => true, true)`);
  const choose = (T, m) => T.ev(`(() => { const s = ${lang}; s.value = ${JS(m)}; s.dispatchEvent(new Event("change", { bubbles: true })); return true; })()`), says = (T) => T.ev(`${lang}.value`);
  const langs = [await says(P), await says(R)];
  await choose(R, "sage");
  await until(P, `${lang}.value === "sage"`, 8000); langs.push(await says(P));
  await P.send("Page.bringToFront"); await choose(P, "python");
  await until(R, `${lang}.value === "python"`, 8000); langs.push(await says(R));
  ok("NP-language-tabs", JS(langs) === '["python","python","sage","python"]', "the language changed in another tab: this one's toolbar says the new one", langs);
  // (a version looked at says its own, whatever the notebook's becomes meanwhile)
  await looked(); const count = async () => +(/ of (\d+) /.exec(await info(P))?.[1] ?? 0), had = await count(), seen = [];
  for (let i = 0; i < 9 && (await says(P)) !== "sage"; i++) { await press(P, button("Older version")); await sleep(100); }
  seen.push(await says(P)); // (Sage's, from a moment ago)
  await press(P, button("Older version")); seen.push(await says(P)); // (Python's, from before that)
  await choose(R, "sage");
  const grew = await until(P, `+(/ of (\\d+) /.exec(${TT}.querySelector(".hnb-ttinfo").textContent)?.[1] ?? 0) > ${had}`, 8000); seen.push(await says(P));
  await press(P, button("Close TimeTravel")); seen.push(await says(P));
  ok("NP-language-looked", grew && JS(seen) === '["sage","python","python","sage"]', "TimeTravel: the toolbar says the language of the version shown, not one that another tab chooses meanwhile; closed, the notebook's", seen);
  await R.close?.();
  // ---- an earlier version in a language that the menu doesn't offer (Python (CPython), as files of before may have): there
  // while that version shows, and choosing it changes nothing; closed, it's gone
  await P.send("Page.bringToFront");
  const older = JS({ cells: [cell("o1", "one = 1")], metadata: { kernelspec: { name: "python3", display_name: "Python 3", language: "python" }, sagebrush: { mode: "cpython" } }, nbformat: 4, nbformat_minor: 5 });
  await P.ev(`${REG}.createByPerson("/Older.ipynb", new TextEncoder().encode(${JS(older)})).then(() => true)`);
  await (await open(P, "Older.ipynb"))();
  const offered = () => P.ev(`[...${lang}.options].map((x) => x.value).join()`), kept = () => P.ev(`window.__pageFiles.w.read("/Older.ipynb").then((r) => r.content.mode)`), was = await says(P);
  await choose(P, "python"); await settled();
  const chosen = [await says(P), await offered(), await kept()];
  await looked(); await press(P, button("Older version"));
  const old = [await says(P), await offered()];
  await choose(P, "cpython"); await sleep(700);
  const still = [await says(P), await kept()];
  await press(P, button("Close TimeTravel"));
  const closed = [await says(P), await offered()];
  // (as a person can: only what the list has)
  if (closed[1].includes("cpython")) await choose(P, "cpython");
  await settled();
  ok("NP-language-old", was === "cpython" && JS(chosen) === '["python","python,sage,magma,matlab,r","python"]' && JS(old) === '["cpython","python,sage,magma,matlab,r,cpython"]' && JS(still) === '["cpython","python"]' && JS(closed) === '["python","python,sage,magma,matlab,r"]' && (await kept()) === "python", "an older version in a language no longer offered: the menu has it only while that version shows, and choosing it changes nothing", { was, chosen, old, still, closed, kept: await kept() });
  ok("NP-errors", !P.errors.length, "no error in the page", P.errors);
} finally { await B.close(); server?.kill(); }
console.log(failures ? `notebook-past: ${failures} of ${n} FAILED` : `notebook-past: all ${n} passed`);
process.exit(failures ? 1 : 0);
