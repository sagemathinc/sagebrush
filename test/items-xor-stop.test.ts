import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";

// A Stop during a large dict_items XOR stops it: the loop over the second view polls, as before its stored-hash
// rewrite. The Stop is asked for deterministically, just before the XOR, never by a timer; that the XOR itself took
// it shows in its result never being assigned.
test("a Stop during dict_items ^ dict_items stops the XOR itself", () => {
  const prog = [
    "import builtins",
    "d = dict.fromkeys(range(5000))",
    "r = None",
    "try:",
    "    builtins._stop()",
    "    r = d.items() ^ d.items()",
    "    out = 'finished %d' % len(r)",
    "except KeyboardInterrupt:",
    "    out = 'stopped, r is %r' % (r,)",
    "builtins._result = out",
  ].join("\\n");
  const code = [
    `const C = require(${JSON.stringify(__dirname + "/../src/compile.js")});`,
    `const I = require(${JSON.stringify(__dirname + "/../src/runtime/interrupt.js")});`,
    "Promise.resolve(C.initParser && C.initParser()).then(() => {",
    "  const B = C.R.importModule('builtins');",
    "  B._stop = () => { I.requestCtrlC(); return null; };",
    `  C.execModule("${prog}\\n", '<xor>', '__main__');`,
    "  console.log(B._result);",
    "});",
  ].join("\n");
  assert.equal(execFileSync(process.execPath, ["-e", code], { encoding: "utf8" }).trim(), "stopped, r is None");
});
