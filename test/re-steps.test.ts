import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { join } from "node:path";
import { isinstance, T } from "../src/runtime/object";
import { ran, JSC_STEPS_MS } from "../src/runtime/re";

// JavaScriptCore gives a match up after 100 million steps back, or for memory, and says null, as where there is none
// (src/runtime/re.ts ran): Python's re says so in words, and never that there is no match.
const CLI = join(__dirname, "..", "src", "cli.js");
const slow = () => { let t = 0; return () => (t += JSC_STEPS_MS); };

test("a null that took long: no match is no match, a match is a match, given up is an error", () => {
  for (const flags of ["dgu", "dyu"]) {
    const at = (src: string, s: string, i = 0) => { const rx = new RegExp(src, flags); rx.lastIndex = i; return ran(rx, s, true, slow()); };
    assert.equal(at("(x)\\1", "aaa", 1), null);
    assert.equal(at("a", "aaa", 3), null);
    assert.equal(at("(a)(b)?", "aab", 0)![0], "a");
    // (given up the first time only: the second one's match is the pattern's own, with the pattern's groups)
    const exec = RegExp.prototype.exec;
    let n = 0;
    RegExp.prototype.exec = function (s: string) { return n++ === 0 ? null : exec.call(this, s); };
    try {
      const m = at("(a)(b)?", "aab", 0)!;
      assert.deepEqual([...m], ["a", "a", undefined]);
      assert.deepEqual([...m.indices!], [[0, 1], [0, 1], undefined]);
      n = 0;
      RegExp.prototype.exec = () => null;
      assert.throws(() => at("a", "a"), (e: any) => isinstance(e, T.RuntimeError));
    } finally { RegExp.prototype.exec = exec; }
  }
});

const bun = spawnSync("bun", ["--version"], { encoding: "utf8" }).status === 0;
test("on JavaScriptCore itself", { skip: bun ? false : "needs bun", timeout: 120_000 }, () => {
  const program = `import re
def says(f):
    try: return f()
    except RuntimeError as e: return str(e)[:46]
hard = 'a' * 40 + 'd'
print(says(lambda: re.match('(?:a|a)*b|a*d', 'a' * 12 + 'd').end()))
print(says(lambda: re.match('(?:a|a)*b|a*d', hard)))
print(says(lambda: re.search('(?!(?:a|a)*b)a*d', hard)))
print(says(lambda: re.fullmatch('(?:a|a)*b|a*d', hard)))
print(says(lambda: re.sub('(?:a|a)*b|a*d', '', hard)))
print(says(lambda: re.findall('needle', 'hay ' * 20000000)))
print(says(lambda: re.match('(?:a|b)*d', 'a' * 4000000 + 'd')))
`;
  const r = spawnSync("bun", [CLI, "-c", program], { encoding: "utf8", timeout: 100_000 }), given = "whether this pattern matches isn't known: on t";
  assert.equal(r.stdout, ["13", given, given, given, given, "[]", given, ""].join("\n"), r.stderr);
});
