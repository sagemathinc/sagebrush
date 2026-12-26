import test from "node:test";
import assert from "node:assert/strict";
import { textSites } from "../src/runtime/index";

// Stacks as text (src/runtime/index.ts textSites): the engines without V8's call sites.
const read = (s: string) => textSites(s).map((c) => [c.getFunctionName(), c.getFileName(), c.getLineNumber()]);

test("Firefox's stack lines: the function, the script and the line", () => {
  // (as Firefox 162 gives them in the site's worker)
  assert.deepEqual(read("raise@http://x/sagebrush-worker.js:9:4\nf$$@py:<cell-1>:12:9\ng$$/<@py:<cell-1>:15:3\n$module$$@py:<cell-1>:20:1\n@http://x/w.js:5:36\n"),
    [["raise", "http://x/sagebrush-worker.js", 9], ["f$$", "py:<cell-1>", 12], ["", "py:<cell-1>", 15], ["$module$$", "py:<cell-1>", 20], ["", "http://x/w.js", 5]]);
});

test("Bun's stack lines", () => {
  assert.deepEqual(read("Error: x\n    at f$$ (py:<cell-1>:12:9)\n    at py:<cell-1>:20:1\n    at eval (native)"), [["f$$", "py:<cell-1>", 12], ["", "py:<cell-1>", 20]]);
});

test("Safari's lines without a place, and a message that looks like one, give nothing", () => {
  assert.deepEqual(read("h@\neval code@\neval@[native code]\nError: meet me at noon"), []);
});
