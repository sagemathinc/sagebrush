// ci: web-browser/notebook order=252
// An error found without running a cell, said over its saved output (web/notebook/notebook.js, sayProblem): whatever
// reads the cell has the error too: an agent's read_notebook, the PDF for Gradescope; and it goes from a second tab when
// the first tab mends the cell. Serve web/dist first (python3 web/serve.py 8765), then
//   node web/notebook/test-error-note.mjs
import { browser } from "../board/test-board-journal-lib.mjs";

const base = process.env.SB_URL ?? "http://127.0.0.1:8765/";
const J = JSON.stringify, NB = "sagebrush.notebook";
const fails = [];
const said = (ok, what) => { console.log((ok ? "ok   " : "FAIL ") + what); if (!ok) fails.push(what); };
const br = await browser();
try {
  const tab = async () => {
    const t = await br.tab();
    await t.send("Page.addScriptToEvaluateOnNewDocument", { source: "Object.defineProperty(navigator, 'modelContext', { configurable: true, value: { registerTool(x) { (window.__tools ??= {})[x.name] = x; } } });" });
    return t;
  };
  const t = await tab(), t2 = await tab();
  await t.go(base);
  await t.until("window.sagebrush?.notebook?.store && !!sagebrush.workspace", 60000);
  const cells = [
    { id: "h", type: "markdown", code: "# Exercise 1." },
    { id: "x", code: "x = (1 +", n: 1, outputs: [{ output_type: "stream", name: "stdout", text: "SAVED-x\n" }] },
    { id: "y", code: "y = )", n: 2, outputs: [{ output_type: "stream", name: "stdout", text: "SAVED-y\n" }] },
    // (it printed the error's own words, among others)
    { id: "v", code: "v = )", n: 4, outputs: [{ output_type: "stream", name: "stdout", text: "read: invalid syntax, unmatched ')', or another\n" }] },
    { id: "z", code: "print(1)", n: 3, outputs: [{ output_type: "stream", name: "stdout", text: "1\n" }] },
  ];
  const ref = await t.ev(`sagebrush.workspace.create("/note.ipynb", { mode: "python", content: { mode: "python", cells: ${J(cells)} } }).then((e) => e.ref)`);
  const open = async (t) => { await t.go(`${base}?nb=${encodeURIComponent(ref)}&reactive=1`); await t.until(`window.sagebrush?.notebook?.store?.id === ${J(ref)} && !!window.__tools && ${NB}.kernel?.reactive && !${NB}.kernel.reactive.busy && ${NB}.graph().find((c) => c.id === "x")?.state === "error"`, 60000); };
  const read = async (t) => JSON.parse(await t.ev(`window.__tools.read_notebook.execute({}).then((r) => r.content[0].text)`)).cells;
  const cell = (id) => `${NB}.cells().find((c) => c.id === ${J(id)})`;
  await open(t);
  await open(t2);

  const got = await read(t), x = got.find((c) => c.id === "x"), z = got.find((c) => c.id === "z");
  said(/SyntaxError/.test(x.error), `read_notebook gives the error: ${J(x)}`);
  said(/SAVED-x/.test(x.output) && !("error" in z), `...beside the saved output, and none for a cell without: ${J([x.output, z])}`);

  const v = got.find((c) => c.id === "v"), over = await t.ev(`${cell("v")}.el.querySelector(".problem")?.textContent ?? ""`);
  said(v.output.includes(String(v.error).replace(/^SyntaxError: /, "").trim()) && over.includes(String(v.error).trim()), `an output that only mentions the error's words: the error is said over it: ${J([v, over])}`);

  // (the PDF's pages, as they are given to print)
  const pdf = await t.ev(`(async () => {
    const m = await import(new URL("sagebrush-gradescope.js", location.href).href);
    let done; const text = new Promise((r) => (done = r));
    await m.openGradescope({ nb: ${NB}, title: "Homework", print: () => done(document.querySelector("#gs-print").textContent) });
    const labels = [...document.querySelectorAll("dialog.gs-dlg button")], save = labels.find((b) => /^(Save|Print)/.test(b.textContent));
    if (!save) return "no Save button: " + labels.map((b) => b.textContent).join(" | ");
    save.click();
    return Promise.race([text, new Promise((r) => setTimeout(r, 15000, "not printed"))]);
  })()`, 60000);
  said(/SAVED-x/.test(pdf) && /SyntaxError/.test(pdf), `the PDF for Gradescope has both: ${J(pdf)}`);

  // the first tab mends both cells: x's new output is another, y's the same as was saved
  const notes = `[...document.querySelectorAll("#cells .problem")].map((e) => e.textContent)`;
  said((await t2.ev(notes)).length === 3, `the second tab says the errors: ${J(await t2.ev(notes))}`);
  await t.until(`${NB}.kernel.ready === true`, 60000);
  for (const [id, code, want] of [["x", "print('NEW-x')", "NEW-x"], ["y", "print('SAVED-y')", "SAVED-y"]]) {
    await t.ev(`(async () => { const c = ${cell(id)}; ${NB}.setInput(c, ${J(code)}); await ${NB}.run(c); ${NB}.flush(); await ${NB}.saved(); })()`, 60000);
    await t2.until(`${cell(id)}.ta.value === ${J(code)} && ${cell(id)}.out.textContent.includes(${J(want)})`, 20000).catch(() => {});
    const c = (await read(t2)).find((c) => c.id === id);
    said(c.code === code && c.output.includes(want) && !c.error && !(await t2.ev(`!!${cell(id)}.el.querySelector(".problem")`)), `the second tab, ${id} mended and run in the first: no error said: ${J(c)}`);
  }
} finally { await br.close(); }
console.log(fails.length ? `${fails.length} FAILED` : "ok: an error said over an output is read with it, and goes when the cell is mended");
process.exit(fails.length ? 1 : 0);
