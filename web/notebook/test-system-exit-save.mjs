// ci: web-browser/notebook order=63
// #2816: run real cells, then export their saved outputs. IPython 9.19.1 / ipykernel 7.4.0,
// nbclient with allow_errors: even 0 and None give an error. Keep the exception line
// without IPython's colours, %tb hint or once-per-session warning about leaving the shell.
import assert from "node:assert/strict";
import { browser } from "../agents/a14-cases.mjs";

import exits from "../../test/notebook-exits.cjs";

const B = await browser();
try {
  const page = await B.tab();
  await page.send("Page.navigate", { url: process.env.SB_URL ?? "http://127.0.0.1:8765/" });
  await page.until("window.sagebrush?.kernel?.ready", 60000);
  async function run(mode, codes) {
    const cells = codes.map((code, i) => ({ id: "exit" + i, code }));
    return page.ev(`(async () => {
      const { IdbStore, openDb, fromFile, toIpynb } = await import("/sagebrush-notebook.js");
      const nb = sagebrush.notebook;
      const store = new IdbStore(await openDb(), crypto.randomUUID(), ${JSON.stringify({ mode, cells })});
      await nb.attach(store);
      nb.setReactive(false);
      for (const cell of nb.cells()) await nb.run(cell);
      await nb.saved();
      const first = toIpynb(await store.load());
      const saved = JSON.parse(toIpynb(fromFile("x.ipynb", first)));
      return nb.cells().map((c, i) => ({ shown: c.out.textContent, outputs: saved.cells[i].outputs }));
    })()`, {}, 60000);
  }
  for (const mode of ["python", "sage"]) {
    // exit() and quit() give no output in ipykernel. Here only the Console installs them.
    const rows = await run(mode, ["import sys", ...exits.map(({ code }) => code), "exit()", "quit()", "print('after')"]);
    for (const [i, { code, error }] of exits.entries()) {
      assert.deepEqual(rows[i + 1], { shown: error.traceback.join("\n") + "\n", outputs: [error] }, mode + " " + code);
    }
    for (const row of rows.slice(-3, -1)) assert.equal(row.outputs[0].ename, "NameError");
    assert.equal(rows.at(-1).shown, "after\n");
  }
  const [magma] = await run("magma", ['error "no";']);
  const text = "Runtime error: no\n";
  assert.deepEqual(magma, { shown: text, outputs: [{ output_type: "stream", name: "stdout", text: [text] }] });
  console.log("ok: SystemExit saved in Python and Sage, Magma's error shown and saved once");
} finally {
  await B.close();
}
