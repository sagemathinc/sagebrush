// ci: web-browser/notebook order=250
// GNU Octave in the built notebook page, at every way in: the language menu (with ?fallback-runtimes), a notebook saved
// in that language, a reload, a new notebook. In a build without the runtime (CI's), the menu doesn't offer it, and a
// saved notebook keeps its language and says "GNU Octave isn't available in this build", loading nothing, and no way to run it touches its saved outputs. In a build with
// it (scripts/vendor-octave.mjs), the menu offers it, and with one of its files missing the cell names the file.
// Either way, a Python notebook opened next still runs; a Python file opened from a notebook in another language is a
// Python notebook; a board made from one says it is in Python; and the Console, which has only Sagebrush's interpreter,
// refuses the code of GNU Octave, GNU R and CPython notebooks (it ran it as Python).
// Serve web/dist first (python3 web/serve.py 8765), then
//   node web/notebook/test-octave-build.mjs
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { browser } from "../board/test-board-journal-lib.mjs";

const base = process.env.SB_URL ?? "http://127.0.0.1:8765/";
const pin = JSON.parse(readFileSync(new URL("../vendor/octave/manifest.json", import.meta.url), "utf8"));
const [file, { wire }] = Object.entries(pin.files)[0];
const path = `/vendor/octave/${pin.version}/${wire}.bin`;
const page = await fetch(new URL(path, base), { method: "HEAD" });
const built = page.ok && !/^text\/html/.test(page.headers.get("content-type") ?? "");
console.log(`(a build ${built ? "with" : "without"} GNU Octave)`);

const J = JSON.stringify;
const UNAVAILABLE = "GNU Octave isn't available in this build";
const expected = built ? `MATLAB (GNU Octave) couldn't start: its runtime file ${file} couldn't be downloaded` : UNAVAILABLE + ".";
const REFUSED = UNAVAILABLE + ", so nothing was run. Saved outputs are unchanged.";
// (the bar that says it, and whether a person sees it: shown, inside the window, nothing over it)
const BAR = `(() => { const e = document.querySelector("#octave-refused"), b = e.getBoundingClientRect(), over = document.elementFromPoint(b.left + 20, b.top + b.height / 2);
  return { text: e.hidden ? null : e.textContent, seen: !e.hidden && b.height > 0 && b.top >= 0 && b.bottom <= innerHeight && over === e, scrolled: scrollY }; })()`;
const br = await browser();
const check = (ok, name, detail) => { assert.ok(ok, name + (detail === undefined ? "" : " " + J(detail))); console.log("ok   " + name); };
try {
  const t = await br.tab();
  await t.send("Network.enable");
  if (built) await t.send("Network.setBlockedURLs", { urls: ["*" + path] });
  const open = async (query) => {
    await t.go(base + query);
    await t.until('window.sagebrush?.notebook?.store && !!document.querySelector("#cells textarea:not([readonly])")', 60000);
  };
  const menu = () => t.ev(`(() => {
    const m = document.querySelector("#mode"), o = m.querySelector("option[value=octave]"), shown = (id) => !document.querySelector(id).hidden;
    return { value: m.value, title: m.title, offered: !!o, label: o?.label, text: o?.textContent, info: shown("#octave-info"), missing: shown("#octave-missing") };
  })()`);
  const requests = () => t.ev('performance.getEntriesByType("resource").map((e) => new URL(e.name).pathname).filter((p) => /^\\/(vendor\\/octave|fallback)\\//.test(p))');
  const run = (i = 0) => t.ev(`(async () => {
    const nb = sagebrush.notebook, c = nb.cells()[${i}];
    await nb.run(c);
    return { out: c.out.textContent.trim(), state: nb.graph()[${i}].state };
  })()`, 60000);

  // 1. the language menu
  await open("?fallback-runtimes");
  const offered = await menu();
  check(offered.offered === built, built ? "the menu offers GNU Octave" : "the menu doesn't offer GNU Octave", offered);
  check(await t.ev('!!document.querySelector("#mode option[value=cpython]") && !!document.querySelector("#mode option[value=gnur]")'), "the menu offers the other runtimes");

  // 2. a notebook saved in that language, and 3. its reload
  const ref = await t.ev(`sagebrush.workspace.create("/octave.ipynb", { mode: "octave", content: { mode: "octave", cells: [{ id: "a", code: "disp(6 * 7)" }, { id: "b", code: "disp(8)" }] } }).then((e) => e.ref)`);
  for (const how of ["saved notebook", "reload"]) {
    await open("?nb=" + encodeURIComponent(ref));
    await t.until(`sagebrush.notebook.store.id === ${J(ref)}`);
    const m = await menu();
    check(m.value === "octave" && m.text === "MATLAB (GNU Octave)", how + ": its language is kept", m);
    check(built ? m.info && !m.missing : m.missing && !m.info && m.title === UNAVAILABLE && /not available/.test(m.label), how + ": the menu and About say whether it can run", m);
    if (built) {
      const r = await run();
      check(r.out.startsWith(expected) && r.state === "failed", how + ": running a cell says why it can't", r);
    } else {
      await run();
      check((await t.ev(BAR)).text === REFUSED, how + ": running a cell says why it can't, in the page's bar", await t.ev(BAR));
    }
    if (!built) check((await requests()).length === 0, how + ": nothing is loaded for it", await requests());
  }

  // 3b. a build without Octave: whatever asks for a run, the saved outputs stay, byte for byte, and the person sees why;
  // an agent gets an error (the kernel said it only in place of each cell's outputs, which were then saved)
  if (!built) for (const flags of ["", "&reactive=0"]) {
    await t.send("Page.enable");
    const tools = await t.send("Page.addScriptToEvaluateOnNewDocument", { source: "Object.defineProperty(navigator, 'modelContext', { configurable: true, value: { registerTool(x) { (window.__tools ??= {})[x.name] = x; } } });" });
    const path = `/kept${flags ? "-plain" : ""}.ipynb`;
    const kept = await t.ev(`sagebrush.workspace.create(${J(path)}, { mode: "octave", content: { mode: "octave", cells: Array.from({ length: 40 }, (_, i) => ({ id: "k" + i, code: i ? "x" + i + " = x" + (i - 1) + " + 1" : "x0 = 1", n: i + 1, outputs: [{ output_type: "stream", name: "stdout", text: "SAVED-" + i + "\\n" }] })) } }).then((e) => e.ref)`);
    await open("?nb=" + encodeURIComponent(kept) + flags);
    await t.until(`sagebrush.notebook.store.id === ${J(kept)} && document.querySelector("#cells").textContent.includes("SAVED-39")`);
    const kind = flags ? "a plain notebook" : "a reactive notebook";
    check(await t.ev("!!sagebrush.notebook.reactiveOn") === !flags, `(${kind})`);
    const saved = () => t.ev(`(async () => { const nb = sagebrush.notebook; nb.flush(); await nb.saved(); const r = await sagebrush.workspace.read(${J(path)}); return JSON.stringify([r.rev, r.content]); })()`);
    const shown = () => t.ev('sagebrush.notebook.cells().map((c) => c.out.textContent).join("|")');
    const last = 'sagebrush.notebook.cells().at(-1)';
    const key = (o) => async () => {
      // (not the last cell: Shift+Enter there also adds a new one)
      await t.ev(`(sagebrush.notebook.cells().at(-2).ta.focus(), 1)`);
      for (const type of ["keyDown", "keyUp"]) await t.send("Input.dispatchKeyEvent", { type, key: "Enter", code: "Enter", windowsVirtualKeyCode: 13, ...o });
    };
    const click = (sel) => () => t.ev(`(${sel}.click(), 1)`);
    const before = await saved(), outs = await shown();
    for (const [how, go] of [
      ["Run", click(last + '.el.querySelector(".runb")')], ["Shift+Enter", key({ modifiers: 8 })], ["Ctrl+Enter", key({ modifiers: 2 })],
      ["Run all", click('document.querySelector("#runall")')],
      ["Run stale", () => t.ev('sagebrush.notebook.runCells(["k0", "k39"], { budget: Infinity }).then(() => 1)')],
      ["Restart, then Run all", async () => { await click('document.querySelector("#restart")')(); await t.until("sagebrush.kernel?.ready !== false", 60000); await click('document.querySelector("#runall")')(); }],
    ]) {
      await t.ev(`(document.querySelector("#octave-refused").hidden = true, ${last}.el.scrollIntoView({ block: "end" }), 1)`);
      await go();
      await new Promise((r) => setTimeout(r, 1200)); // (past the save that follows a change)
      const bar = await t.ev(BAR), now = await saved(), o = await shown();
      check(bar.text === REFUSED && bar.seen && bar.scrolled > 500, `${kind}, ${how}: the page says why nothing ran, in view far down the notebook`, bar);
      check(now === before && o === outs, `${kind}, ${how}: the saved notebook and its outputs are unchanged`, { now: now.slice(0, 600), o: o.slice(0, 200) });
    }
    const tool = (name, args) => t.ev(`window.__tools[${J(name)}].execute(${J(args)}).then((r) => ({ error: !!r.isError, text: r.content.map((c) => c.text).join("") }))`, 60000);
    for (const [name, args] of [["run_python", { code: "disp(1)" }], ["verify_notebook", {}]]) {
      const r = await tool(name, args), now = await saved();
      check(r.error && r.text.includes(REFUSED) && now === before, `${kind}, an agent's ${name}: an error naming GNU Octave, the notebook unchanged`, r);
    }
    // (an edit that takes away what the other cells use: made, said to have run nothing, and no cell rerun by itself)
    const r = await tool("edit_notebook", { remove: ["k0"] });
    check(r.error && r.text.startsWith("The edits were made") && r.text.includes(REFUSED), `${kind}, an agent's edit_notebook: made, and an error says nothing ran`, r);
    await t.ev('(sagebrush.notebook.cells()[0].el.querySelector("[data-a=del]").click(), 1)');
    await new Promise((r) => setTimeout(r, 2500));
    const left = JSON.parse(await saved())[1].cells;
    check(left.length >= 38 && left.every((c) => c.outputs?.[0]?.text === `SAVED-${c.id.slice(1)}\n`), `${kind}, cells removed: the others keep their outputs`, left.slice(0, 3));
    await t.ev('(document.querySelector("#runall").click(), sagebrush.notebook.setMode("matlab"), 1)');
    check((await t.ev(BAR)).text === null, `${kind}, another language chosen: the bar goes`);
    await t.send("Page.removeScriptToEvaluateOnNewDocument", { identifier: tools.identifier });
  }

  // 3c. ...and an edit that ran nothing leaves the notebook's graph as a reload finds it, the other cells' saved outputs kept
  // (deleted cells stayed in it, and new or changed ones weren't in it, until the reload)
  if (!built) {
    await t.send("Page.enable");
    const tools = await t.send("Page.addScriptToEvaluateOnNewDocument", { source: "Object.defineProperty(navigator, 'modelContext', { configurable: true, value: { registerTool(x) { (window.__tools ??= {})[x.name] = x; } } });" });
    const codes = { a: "a = 1", b: "b = a + 1", c: "c = b + 1", p: "q = 1", q: "q = 2", r: "r = q + 1" };
    const at = await t.ev(`sagebrush.workspace.create("/graph.ipynb", { mode: "octave", content: { mode: "octave", cells: ${J(Object.entries(codes).map(([id, code]) => ({ id, code, n: 1, outputs: [{ output_type: "stream", name: "stdout", text: `SAVED-${id}\n` }] })))} } }).then((e) => e.ref)`);
    const settled = "sagebrush.notebook.kernel?.reactive && !sagebrush.notebook.kernel.reactive.busy";
    const show = async () => { await open("?nb=" + encodeURIComponent(at) + "&reactive=1"); await t.until(`sagebrush.notebook.store.id === ${J(at)} && ${settled}`); };
    const graph = async () => { await t.until(settled); return JSON.parse(await t.ev('window.__tools.notebook_graph.execute({}).then((r) => r.content[0].text)')); };
    const edges = (g) => J(g.map((c) => [c.id, c.defines, c.reads, c.parents, c.children, c.errors ?? null]));
    const edit = (args) => () => t.ev(`window.__tools.edit_notebook.execute(${J(args)}).then(() => 1)`, 60000);
    await show();
    for (const [how, go, id, reads, parents] of [
      ["an added cell", edit({ insert: [{ id: "d", code: "d = a + c" }] }), "d", ["a", "c"], ["a", "c"]],
      ["a changed cell", edit({ set: [{ id: "c", code: "c = a + 5" }] }), "c", ["a"], ["a"]],
      ["a removed cell", edit({ remove: ["a"] }), "b", [], []],
      ["a cell moved up", () => t.ev('(sagebrush.notebook.cells().find((c) => c.id === "q").el.querySelector("[data-a=up]").click(), 1)'), "r", ["q"], ["p"]],
      ["a cell moved by an edit", edit({ remove: ["p"], insert: [{ id: "p2", code: "q = 1", after: null }] }), "r", ["q"], ["q"]],
      ["a syntax error", edit({ set: [{ id: "b", code: "b = (" }] }), "b", [], []],
    ]) {
      await go();
      const now = await graph(), cell = now.find((c) => c.id === id);
      check(J(cell.reads.toSorted()) === J(reads) && J(cell.parents.toSorted()) === J(parents), `nothing run, ${how}: the graph has it`, cell);
      const left = await t.ev(`(async () => { const nb = sagebrush.notebook; nb.flush(); await nb.saved(); return (await sagebrush.workspace.read("/graph.ipynb")).content.cells; })()`);
      check(left.every((c) => !codes[c.id] || c.outputs?.[0]?.text === `SAVED-${c.id}\n`), `nothing run, ${how}: the saved outputs are kept`, left);
      await show();
      const after = await graph();
      check(edges(now) === edges(after), `nothing run, ${how}: the graph is as after a reload`, { now: edges(now), after: edges(after) });
    }
    await t.send("Page.removeScriptToEvaluateOnNewDocument", { identifier: tools.identifier });
  }

  // 4. a new notebook made from there, and a Python one beside it
  await t.ev(`document.querySelector("#filemenu [data-f=new]").click()`);
  await t.until(`sagebrush.notebook.store.id !== ${J(ref)} && sagebrush.notebook.cells().length === 1`);
  check(await t.ev("sagebrush.notebook.mode") === (built ? "octave" : "matlab"), built ? "a new notebook keeps the language" : "a new notebook starts in Sagebrush's own MATLAB");
  const py = await t.ev(`sagebrush.workspace.create("/python.ipynb", { mode: "python", content: { mode: "python", cells: [{ id: "p", code: "print(6 * 7)" }] } }).then((e) => e.ref)`);
  await open("?nb=" + encodeURIComponent(py));
  await t.until(`sagebrush.notebook.store.id === ${J(py)}`);
  const p = await run();
  check(p.out === "42", "a Python notebook still runs", p);

  // 5. the Console of each runtime's notebook: an error naming the language, never Python's answer (3^2 is 1 there)
  const screen = () => t.ev(`[...document.querySelectorAll("#term .xterm-rows > div")].map((d) => d.textContent).join("").replace(/\\s+/g, " ")`);
  const typed = async (text) => {
    await t.ev('(document.querySelector("#term textarea").focus(), 1)');
    await t.send("Input.insertText", { text });
    for (const type of ["keyDown", "keyUp"]) await t.send("Input.dispatchKeyEvent", { type, key: "Enter", code: "Enter", windowsVirtualKeyCode: 13, ...(type === "keyDown" ? { text: "\r" } : {}) });
  };
  for (const [mode, name, answer] of [["octave", "MATLAB (GNU Octave)", null], ["gnur", "R (GNU R)", null], ["cpython", "Python (CPython)", null], ["python", "Python", "print(700 + 7)"]]) {
    const at = await t.ev(`sagebrush.workspace.create("/console-${mode}.ipynb", { mode: ${J(mode)}, content: { mode: ${J(mode)}, cells: [{ id: "k", code: "" }] } }).then((e) => e.ref)`);
    await open("?nb=" + encodeURIComponent(at));
    await t.until(`sagebrush.notebook.store.id === ${J(at)}`);
    await t.ev('(document.querySelector("#consolebtn").click(), 1)');
    await t.until('sagebrush.consoleKernel?.ready && !!document.querySelector("#term textarea")', 60000);
    await typed(answer ?? "print(3^2 + 700)");
    const want = answer ? "707" : "can't run here";
    await t.until(`document.querySelector("#term").textContent.replace(/\\s+/g, " ").includes(${J(want)}) || /70[0-9]/.test(document.querySelector("#term .xterm-rows").textContent.replace(/print\\([^)]*\\)/g, ""))`, 60000);
    const s = await screen();
    check(answer ? s.includes("707") : s.includes(name + " can't run here") && !/\b70\d\b(?!\))/.test(s.replace(/print\([^)]*\)/g, "")), answer ? "the Console of a Python notebook still runs" : `the Console of a ${name} notebook says it can't run it`, s);
  }

  // 6. a Python file opened by the installed app while a notebook in each language is shown: Python, unless that one is
  // another Python (Sage, CPython), and its answer Python's (3^2 is 1 there, 9 in the others and in Sage)
  await t.send("Page.enable");
  const hook = await t.send("Page.addScriptToEvaluateOnNewDocument", { source: "Object.defineProperty(window, 'launchQueue', { value: { setConsumer(f) { window.__launch = f; } } });" });
  for (const [from, to, answer] of [["matlab", "python", "1"], ["octave", "python", "1"], ["magma", "python", "1"], ["r", "python", "1"], ["gnur", "python", "1"], ["python", "python", "1"], ["sage", "sage", "9"], ["cpython", "cpython", null]]) {
    const at = await t.ev(`sagebrush.workspace.create("/from-${from}.ipynb", { mode: ${J(from)}, content: { mode: ${J(from)}, cells: [{ id: "f", code: "" }] } }).then((e) => e.ref)`);
    await open("?nb=" + encodeURIComponent(at));
    await t.until(`sagebrush.notebook.store.id === ${J(at)} && sagebrush.notebook.mode === ${J(from)} && typeof window.__launch === "function"`);
    await t.ev('window.__launch({ files: [{ getFile: async () => new File(["x = 3^2\\nprint(x)\\n"], "foo.py") }] })', 60000);
    await t.until(`sagebrush.notebook.store.id !== ${J(at)} && sagebrush.notebook.cells()[0]?.ta.value.includes("3^2")`);
    const mode = await t.ev("sagebrush.notebook.mode"), out = answer && (await run()).out;
    check(mode === to && out === answer, `foo.py opened from a notebook in ${from} is in ${to}${answer ? `: 3^2 is ${answer}` : ""}`, { mode, out });
  }
  {
    await open("?nb=" + encodeURIComponent(ref));
    await t.until(`sagebrush.notebook.store.id === ${J(ref)} && typeof window.__launch === "function"`);
    await t.ev('window.__launch({ files: [{ getFile: async () => new File(["x=1\\n# %%\\ny=2"], "notes.txt") }] })', 60000);
    await t.until(`sagebrush.notebook.store.id !== ${J(ref)} && sagebrush.notebook.cells()[0]?.ta.value.includes("x=1")`);
    const got = await t.ev("({ mode: sagebrush.notebook.mode, codes: sagebrush.notebook.cells().map((c) => c.ta.value) })");
    check(got.mode === "octave" && J(got.codes) === J(["x=1", "y=2"]), "notes.txt opened from a notebook in octave is in octave, its cells kept", got);
  }
  await t.send("Page.removeScriptToEvaluateOnNewDocument", { identifier: hook.identifier });
  // (a file by link, in the language this browser used last: a file that doesn't say its language is in that one, cells
  //  kept, though a new notebook wouldn't be; a .py in the desktop app is never in CPython, which doesn't run there)
  const TAURI = 'window.__TAURI__ = { core: { invoke: async (c) => (c === "startup_files" ? [] : null) }, event: { listen: async () => () => {} }, window: { getCurrentWindow: () => ({ setTitle: async () => {} }) }, fs: {}, dialog: {} };';
  for (const [name, text, last, to, codes, app] of [
    ["notes.txt", "x=1\n# %%\ny=2", "octave", "octave", ["x=1", "y=2"], false], ["notes.txt", "x=1\n# %%\ny=2", "octave", "octave", ["x=1", "y=2"], true],
    ["foo.py", "print(3^2)", "octave", "python", ["print(3^2)"], false], ["foo.py", "print(3^2)", "cpython", "cpython", ["print(3^2)"], false],
    ["foo.py", "print(3^2)", "cpython", "python", ["print(3^2)"], true], ["foo.py", "print(3^2)", "sage", "sage", ["print(3^2)"], true]]) {
    await open("");
    const page = await t.send("Page.addScriptToEvaluateOnNewDocument", { source: `localStorage.setItem("sagebrush-mode", ${J(last)}); { const get = window.fetch; window.fetch = (u, o) => (String(u).endsWith("/linked/${name}") ? Promise.resolve(new Response(${J(text)})) : get(u, o)); } ${app ? TAURI : ""}` });
    await t.go(base + "?open=" + encodeURIComponent("/linked/" + name));
    const shown = `(() => { const nb = window.sagebrush?.notebook; return nb?.store && { mode: nb.mode, codes: nb.cells().map((c) => c.ta.value) }; })()`;
    await t.until(`${shown}?.codes.join("").includes(${J(codes[0])})`, 60000);
    const got = await t.ev(shown);
    check(got.mode === to && J(got.codes) === J(codes), `${name} opened by a link${app ? " in the desktop app" : ""}, ${last} used last: in ${to}, its cells kept`, got);
    await t.send("Page.removeScriptToEvaluateOnNewDocument", { identifier: page.identifier });
  }
  await t.ev(`(localStorage.setItem("sagebrush-mode", "python"), 1)`);
  const src = readFileSync(new URL("../index.html", import.meta.url), "utf8");
  check(!/fromFile\([^\n]*(newMode\(|(?<!\(name), (nb\.)?mode\))|convertCopy\([^\n]*mode: (nb\.mode|newMode)/.test(src) && src.split(/fileMode\((?:f\.)?name\)\)|fileMode\(name, mode\)\)|mode: fileMode\(e\.path\)/).length === 6, "...and so do the page's other ways to open one");

  // 7. a new board from a notebook in a language boards don't have: Python's, and it says so; one they have keeps it
  for (const [mode, name] of [["octave", "MATLAB (GNU Octave)"], ["r", "R"], ["matlab", null]]) {
    await t.go(base + "board/?new=" + mode);
    await t.until("window.sagebrush?.board?.opened()", 60000);
    if (name) await t.until(`document.body.textContent.includes("Boards don't run")`, 15000).catch(() => {});
    const b = await t.ev(`({ said: document.body.innerText.includes(${J(`Boards don't run ${name}. This board is in Python`)}), any: document.body.innerText.includes("Boards don't run") })`);
    check(name ? b.said : !b.any, name ? `a board from a ${name} notebook says it is in Python` : "a board from a MATLAB notebook says nothing", b);
  }
} finally { await br.close(); }
console.log("ok: GNU Octave's availability said at every way in");
