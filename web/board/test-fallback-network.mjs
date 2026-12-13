// ci: none (network: Pyodide 314.0.8 and webR 0.6.1 from their CDNs)
// node web/board/test-fallback-network.mjs after bun web/build.ts
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { startServe } from "../test-port.mjs";
import { browser } from "./test-board-journal-lib.mjs";

const server = startServe(() => spawn("python3", [new URL("../serve.py", import.meta.url).pathname, "0"]));
let br;
try {
  const base = "http://127.0.0.1:" + await server.port;
  br = await browser();
  for (const [mode, code, version, sum] of [
    ["cpython", "import sys, numpy\nprint(sys.version)\nprint(numpy.arange(5).sum())", /^3\.14\.2\b/, "10"],
    ["gnur", "print(R.version.string)\nprint(sum(1:10))", /^\[1\] "R version 4\.6\.0\b/, "[1] 55"],
  ]) {
    const { go, ev, until, close } = await br.tab(mode);
    await go(base + "/board/?new=python&fallback-runtimes");
    await until("window.sagebrush?.board?.opened()");
    await ev(`window.B = sagebrush.board; document.querySelector("[data-sbb=menubtn]").click();
      document.querySelector("[data-sbb=lang] [data-mode=${mode}]").click()`);
    await until(`B.snapshot().doc.mode === "${mode}"`);
    await ev(`B.personEditForTests(d => { d.nodes = [{ id: "v", code: ${JSON.stringify(code)} }]; })`);
    const [item] = await ev("B.outputs()", 300000);
    assert.equal(item.state, "", item.output);
    const lines = item.output.trim().split("\n");
    assert.match(lines[0], version);
    assert.equal(lines.at(-1), sum);
    await until(`[...document.querySelectorAll(".board-code-out")].some(e => e.textContent.includes(${JSON.stringify(lines[0])}) && e.textContent.trim().endsWith("${sum}"))`);
    console.log("ok   " + mode + " " + lines[0].match(/\d+\.\d+\.\d+/)[0] + " | " + sum);
    await close();
  }
  assert.deepEqual(br.errors, []);
  console.log("PASS board Pyodide 314.0.8 and webR 0.6.1");
} finally { await br?.close(); server.child.kill(); }
