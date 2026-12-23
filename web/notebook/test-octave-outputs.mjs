// ci: web-browser/notebook order=251
// Saved outputs in a build without GNU Octave: in a reactive notebook in that language nothing can run, so no edit, move,
// deletion or refused run, by a person or an agent, may change a cell's saved output, nor may an error Sagebrush's parser
// finds in a cell (it doesn't read all of Octave) be put in its place, then or by anything later: a language switch, a
// reload. A cell a person changed says so (graph()'s edited) until its code is registered: by an agent's edit of that cell,
// a language switch or a reload. Two scripted sequences, then random ones, each step checked on the page and in the
// workspace's saved notebook against a simple model.
// Serve web/dist first (python3 web/serve.py 8765), then
//   node web/notebook/test-octave-outputs.mjs            (SEEDS=1,2,3 STEPS=40 for others)
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { browser } from "../board/test-board-journal-lib.mjs";

const base = process.env.SB_URL ?? "http://127.0.0.1:8765/";
const pin = JSON.parse(readFileSync(new URL("../vendor/octave/manifest.json", import.meta.url), "utf8"));
const page = await fetch(new URL(`/vendor/octave/${pin.version}/${Object.values(pin.files)[0].wire}.bin`, base), { method: "HEAD" });
if (page.ok && !/^text\/html/.test(page.headers.get("content-type") ?? "")) { console.log("ok: a build with GNU Octave, which runs its cells: nothing to check here"); process.exit(0); }

const J = JSON.stringify;
const random = (seed) => () => { seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
// (some Octave that Sagebrush's parser refuses, a name with two definitions, two cells that need each other)
const CODES = ["a = 1", "b = a + 1", "a = 3 ** 2", "c = (", "a = 7", "d = e + 1", "e = d + 1", "f = b + d", "x += 1", "y = !a"];
let made = 0;
const saved = (id) => [{ output_type: "stream", name: "stdout", text: `SAVED-${id}\n` }];
const br = await browser();
try {
  const t = await br.tab();
  await t.send("Page.addScriptToEvaluateOnNewDocument", { source: "Object.defineProperty(navigator, 'modelContext', { configurable: true, value: { registerTool(x) { (window.__tools ??= {})[x.name] = x; } } });" });
  const NB = "sagebrush.notebook", settled = `${NB}.kernel?.reactive && !${NB}.kernel.reactive.busy`;
  const cellJs = (id) => `${NB}.cells().find((c) => c.id === ${J(id)})`;
  const click = (id, sel) => t.ev(`(${cellJs(id)}.el.querySelector(${J(sel)}).click(), 1)`);
  await t.go(base);
  await t.until("window.sagebrush?.notebook?.store && !!sagebrush.workspace", 60000);

  // One notebook and its model: each cell's code, its code as registered (undefined: none), its saved output (null: none;
  // undefined: not checked). `loose`: its kind changed, and its edited mark isn't drawn again until all are registered
  async function notebook(codes) {
    const path = `/held-${++made}.ipynb`;
    const cells = codes.map((code, i) => (code.startsWith("#md") ? { id: "m" + i, type: "markdown", code } : { id: "c" + i, code, n: i + 1, outputs: saved("c" + i) }));
    const ref = await t.ev(`sagebrush.workspace.create(${J(path)}, { mode: "octave", content: { mode: "octave", cells: ${J(cells)} } }).then((e) => e.ref)`);
    const M = { path, trash: [], cells: cells.map((c) => ({ id: c.id, type: c.type ?? "code", code: c.code, reg: c.code, out: c.type ? null : `SAVED-${c.id}\n` })) };
    const open = async () => { await t.go(`${base}?nb=${encodeURIComponent(ref)}&reactive=1`); await t.until(`window.sagebrush?.notebook?.store?.id === ${J(ref)} && !!window.__tools && ${settled}`, 60000); };
    const at = (id) => M.cells.findIndex((c) => c.id === id);
    const all = () => { for (const c of M.cells) { c.reg = c.type === "code" ? c.code : undefined; c.loose = false; } };
    const acted = () => { for (const c of M.cells) if (c.type !== "code") c.reg = undefined; }; // (the scheduler saw the page)
    const agent = async (edits) => { const r = await t.ev(`window.__tools.edit_notebook.execute(${J(edits)}).then((r) => r.content[0].text)`, 60000); const id = /new cells: ([^)]*)\)/.exec(r)?.[1] ?? JSON.parse(r).ids[0]; assert.ok(id || !edits.insert, r); return id; };
    const act = {
      type: async (id, code) => { await t.ev(`(() => { const ta = ${cellJs(id)}.ta; ta.focus(); ta.select(); document.execCommand("insertText", false, ${J(code)}); })()`); M.cells[at(id)].code = code; },
      move: async (id, d) => {
        await click(id, d < 0 ? "[data-a=up]" : "[data-a=down]");
        const i = at(id), k = i + d;
        if (k >= 0 && k < M.cells.length) { M.cells.splice(k, 0, ...M.cells.splice(i, 1)); acted(); }
      },
      delete: async (id) => { await click(id, "[data-a=del]"); const [c] = M.cells.splice(at(id), 1); M.trash.push([c, M.cells[at(id)]]); if (c.type === "code") acted(); c.reg = undefined; },
      undo: async () => {
        await t.ev(`(${NB}.select(${NB}.cells()[0]), 1)`);
        for (const type of ["keyDown", "keyUp"]) await t.send("Input.dispatchKeyEvent", { type, key: "z", code: "KeyZ", windowsVirtualKeyCode: 90, ...(type === "keyDown" ? { text: "z" } : {}) });
        const [c] = M.trash.pop(), order = await t.ev(`${NB}.cells().map((c) => c.id)`);
        M.cells.push(c); M.cells.sort((x, y) => order.indexOf(x.id) - order.indexOf(y.id)); acted(); c.reg = undefined;
      },
      insert: async (type, code) => { const id = await agent({ insert: [{ type, code }] }); acted(); M.cells.push({ id, type, code, reg: type === "code" ? code : undefined, out: null }); },
      set: async (id, code) => { await agent({ set: [{ id, code }] }); acted(); Object.assign(M.cells[at(id)], { code, ...(M.cells[at(id)].type === "code" ? { reg: code, loose: false } : {}) }); },
      remove: async (id) => { await agent({ remove: [id] }); M.cells.splice(at(id), 1); acted(); },
      run: (id) => click(id, ".runb"),
      runAll: () => t.ev('(document.querySelector("#runall").click(), 1)'),
      runCells: () => t.ev(`${NB}.runCells(${NB}.cells().map((c) => c.id), { budget: Infinity }).then(() => 1)`),
      kind: async (id) => {
        const c = M.cells[at(id)], to = c.type === "code" ? "markdown" : "code";
        await t.ev(`(() => { const s = ${cellJs(id)}.typeSel; s.value = ${J(to)}; s.dispatchEvent(new Event("change")); })()`);
        Object.assign(c, { type: to, out: null, loose: true });
      },
      // (a cell with no output, in a language that runs here: its error is drawn in it, as ever)
      matlab: async () => { await t.ev(`(${NB}.setMode("matlab"), 1)`); all(); for (const c of M.cells) c.out ??= undefined; },
      octave: async () => { await t.ev(`(${NB}.setMode("octave"), 1)`); all(); },
      reload: async () => { await open(); M.trash = []; all(); },
    };
    const wrong = async () => {
      await t.until(settled);
      const s = await t.ev(`(async () => { const nb = ${NB}; nb.flush(); await nb.saved(); const g = new Map(nb.graph().map((c) => [c.id, c.edited]));
        const text = (o) => (o ?? []).map((x) => (Array.isArray(x.text) ? x.text.join("") : x.text ?? "?")).join("");
        return { page: nb.cells().map((c) => [c.id, c.out.textContent, g.get(c.id)]), stored: (await sagebrush.workspace.read(${J(path)})).content.cells.map((c) => [c.id, text(c.outputs), c.code]) }; })()`, 60000);
      const bad = [];
      if (J(s.page.map((x) => x[0])) !== J(M.cells.map((c) => c.id))) return [`the cells are ${J(s.page.map((x) => x[0]))}, not ${J(M.cells.map((c) => c.id))}`];
      M.cells.forEach((c, i) => {
        const [, shown, edited] = s.page[i], [id, kept, code] = s.stored[i] ?? [], want = c.out ?? "";
        if (id !== c.id || code !== c.code) bad.push(`${c.id}: stored as ${J([id, code])}, not ${J(c.code)}`);
        if (c.type !== "code") return;
        if (c.out !== undefined && shown.trim() !== want.trim()) bad.push(`${c.id} (${c.code}): its output on the page is ${J(shown)}, not ${J(want)}`);
        if (c.out !== undefined && kept !== want) bad.push(`${c.id} (${c.code}): its saved output is ${J(kept)}, not ${J(want)}`);
        const e = c.reg === undefined ? c.code.trim() !== "" : c.reg !== c.code;
        if (!c.loose && edited !== e) bad.push(`${c.id} (${c.code}): edited is ${edited}, not ${e}`);
      });
      return bad;
    };
    await open();
    return { M, act, wrong };
  }
  const fails = [];
  const said = (ok, what) => { console.log((ok ? "ok   " : "FAIL ") + what); if (!ok) fails.push(what); };

  // 1. an error registered for no one's run: a cell changed by hand, an agent's edit elsewhere, a move
  {
    const { act, M, wrong } = await notebook(["a = 1"]);
    await act.type("c0", "a = 3 ** 2");
    await act.insert("markdown", "Notes");
    const flags = await wrong();
    said(!flags.length, `an agent's Markdown cell leaves a cell changed by hand as it was, edited: ${J(flags)}`);
    await act.move(M.cells.at(-1).id, -1);
    const kept = await wrong();
    said(!kept.length, `...and moving that cell leaves the saved output: ${J(kept)}`);
  }
  // 2. a saved cell the parser can't read: opened, then the notebook saved by an edit elsewhere; the error is said under it
  {
    const { act, wrong } = await notebook(["a = 3 ** 2", "b = 1"]);
    await act.type("c1", "b = 2");
    const kept = await wrong();
    said(!kept.length, `opened with code the parser can't read: ${J(kept)}`);
    said(await t.ev(`/SyntaxError/.test(${cellJs("c0")}.el.textContent)`), "...the error said beside the output");
  }

  // 2b. an output computed here, in MATLAB, then a language that can't run, code the parser can't read, and back
  {
    const { act } = await notebook(["a = 1"]);
    await t.ev(`(${NB}.setMode("matlab"), 1)`);
    await t.until(settled);
    await t.ev(`(async () => { const c = ${cellJs("c0")}; ${NB}.setInput(c, "disp(41 + 1)"); await ${NB}.run(c); })()`, 60000);
    const out = () => t.ev(`${cellJs("c0")}.out.textContent.trim()`), ran = await out();
    await t.ev(`(${NB}.setMode("octave"), ${NB}.setInput(${cellJs("c0")}, "a = 3 ** 2"), ${NB}.setMode("matlab"), 1)`);
    await t.until(settled);
    const after = await out();
    said(ran === "42" && after === ran, `an output computed here survives the languages switched, its code unreadable: ${J([ran, after])}`);
    await t.ev(`(async () => { const c = ${cellJs("c0")}; await ${NB}.run(c); })()`, 60000);
    await t.until(`/unexpected/.test(${cellJs("c0")}.out.textContent)`, 20000).catch(() => {});
    said(/unexpected/.test(await out()) && await t.ev(`!${cellJs("c0")}.el.querySelector(".out.note")`), `...until that cell runs: its own error, once: ${J(await out())}`);
    const own = await out();
    await t.ev(`(async () => { const nb = ${NB}; nb.flush(); await nb.saved(); })()`, 60000);
    await act.reload();
    await t.until(settled);
    said(await out() === own && await t.ev(`!${cellJs("c0")}.el.querySelector(".out.note")`), `...and opened again, still once: ${J(await t.ev(`${cellJs("c0")}.el.innerText`))}`);
  }

  // 3. random sequences
  const seeds = (process.env.SEEDS ?? "1,2,3,4,5,6").split(",").map(Number), steps = Number(process.env.STEPS ?? 30);
  for (const seed of seeds) {
    const rnd = random(seed), pick = (a) => a[Math.floor(rnd() * a.length)];
    const { M, act, wrong } = await notebook([...Array.from({ length: 6 }, () => pick(CODES)), "#md Notes"].sort(() => rnd() - 0.5));
    const log = [];
    let bad = await wrong(), done = 0;
    for (; !bad.length && done < steps; done++) {
      const c = pick(M.cells), code = pick(CODES), codes = M.cells.filter((x) => x.type === "code");
      const what = pick(["type", "type", "type", "up", "up", "down", "down", "delete", "undo", "undo", "insert", "insertmd", "insertmd", "set", "remove", "run", "runAll", "runCells", "kind", "language", "reload"]);
      log.push(`${what} ${c.id} ${code}`);
      if (what === "type") { if (codes.length) await act.type(pick(codes).id, code); }
      else if (what === "up" || what === "down") await act.move(c.id, what === "up" ? -1 : 1);
      else if (what === "delete" || what === "remove") { if (M.cells.length > 3) await act[what](c.id); }
      else if (what === "undo") { if (M.trash.length) await act.undo(); }
      else if (what === "insert") await act.insert("code", code);
      else if (what === "insertmd") await act.insert("markdown", "Notes");
      else if (what === "set") await act.set(c.id, c.type === "code" ? code : "More notes");
      else if (what === "run") { if (codes.length) await act.run(pick(codes).id); }
      // (into a language that runs here, where only the switch and a reload run nothing, and back)
      else if (what === "language") {
        await act.matlab(); bad = await wrong();
        if (!bad.length && rnd() < 0.5) { log.push("(reload in MATLAB)"); await act.reload(); bad = await wrong(); }
        if (bad.length) break;
        await act.octave();
      } else await act[what](c.id);
      bad = await wrong();
    }
    said(!bad.length, `seed ${seed}: ${done} steps, outputs and edited marks as the model's${bad.length ? `; after ${J(log.slice(-6))}: ${J(bad)}` : ""}`);
  }
  if (fails.length) { console.log(`${fails.length} FAILED`); process.exitCode = 1; }
  else console.log("ok: saved outputs kept where nothing runs");
} finally { await br.close(); }
