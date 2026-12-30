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
    // Item r, SHA-256 of the board seed and ":r". The reference values
    // use random.seed with the full hash and set.seed(740815392) in GNU R.
    const rng = mode === "cpython" ? "import random\nprint(random.random())" : "print(runif(1))";
    const expected = mode === "cpython" ? "0.25180626215935453" : "[1] 0.5300693";
    await ev(`B.personEditForTests(d => { d.seed = "a".repeat(64); d.nodes = [{ id: "r", code: ${JSON.stringify(rng)} }]; })`);
    for (const run of ["B.outputs()", "B.run()"]) assert.equal((await ev(run))[0].output.trim(), expected);
    console.log("ok   " + mode + " draws " + expected + " twice");
    await close();
  }
  // An external write (edit, not personEditForTests) must wait for Run.
  // Distinct seeds keep one row's approvals from authorizing another's.
  const changes = [
    ["delete", "gnur", "y <- 6", "d.nodes.shift()"],
    ["switch", "gnur", "y <- 6", 'd.nodes[0].mode = "cpython"; d.nodes[0].code = "y = 6"'],
    ["rename", "gnur", "y <- 6", 'd.nodes[0].code = "z <- 1"', "stale"],
    ["indirect R", "gnur", 'assign("y", 6)', "d.nodes.shift()"],
    ["indirect Python", "cpython", 'globals()["y"] = 6', 'd.nodes[0].code = "z = 1"', "stale"],
    ["mode only", "gnur", "y = 6\nprint(y)", 'd.nodes[0].mode = "cpython"'],
  ];
  for (const [i, [name, mode, code, change, heldState = ""]] of changes.entries()) {
    const { go, ev, until, close } = await br.tab(name);
    await go(base + "/board/?new=python&fallback-runtimes");
    await until("window.sagebrush?.board?.opened()");
    const doc = { mode, seed: String(i + 1).repeat(64), nodes: [{ id: "a", code }, { id: "b", code: "print(y * 7)" }] };
    await ev(`window.B = sagebrush.board; window.approve = document.querySelector("[data-sbb=runpaused]"); B.load(${JSON.stringify(doc)})`);
    const reader = async () => (await ev("B.outputs()", 300000)).find(x => x.id === "b");
    const run = async () => {
      assert.equal(await ev("approve.hidden"), false, name + " needs approval");
      await ev("approve.click()");
      await until("approve.hidden");
      return reader();
    };
    assert.equal((await reader()).output, "");
    const first = await run();
    assert.equal(first.output.trim(), mode === "gnur" ? "[1] 42" : "42");
    await ev(`B.edit(d => { ${change}; })`);
    // Editing a in the same runtime marks b's previous output stale. Removing a or moving it to another runtime leaves b alone.
    assert.deepEqual(await reader(), { ...first, state: heldState }, name + " keeps b while held");
    if (name === "mode only") {
      const [held] = await ev("B.outputs()");
      assert.equal(held.output.trim(), "[1] 6");
      assert.equal(held.state, "stale");
    }
    const after = await run();
    if (name === "mode only") {
      const [moved] = await ev("B.outputs()");
      assert.equal(moved.output.trim(), "6");
      assert.equal(moved.state, "");
    }
    await ev('B.edit(d => { d.nodes.at(-1).code = "print(y * 8)"; })');
    assert.equal((await reader()).output, after.output);
    const edited = await run();
    const expected = mode === "gnur" ? "Error: object 'y' not found" : "NameError: name 'y' is not defined";
    for (const item of [edited, after]) {
      assert.equal(item.output.trim().split("\n").at(-1), expected, name + " " + item.code);
      assert.equal(item.state, "failed");
    }
    console.log("ok   " + name + " both before and after editing b: " + expected);
    await close();
  }
  assert.deepEqual(br.errors, []);
  console.log("PASS board Pyodide 314.0.8 and webR 0.6.1");
} finally { await br?.close(); server.child.kill(); }
