import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";

// the correctness review's sweep A15-A21 (and A29, A30), compared with CPython 3.14
// (test/collections_fixes_cases.py)
const TEST = __dirname + "/../../test/";
for (const name of ["collections_fixes_cases.py"]) {
  test(`collections and sequences as CPython's: ${name}`, () => {
    const want = execFileSync("python3", [TEST + name], { encoding: "utf8" }).split("\n");
    const got = execFileSync(process.execPath, [__dirname + "/../src/cli.js", TEST + name], { encoding: "utf8" }).split("\n");
    for (let i = 0; i < Math.max(want.length, got.length); i++) assert.equal(got[i], want[i], `${name} line ${i + 1}`);
  });
}

// (#6103 review: pickles of a defaultdict made before default_factory was a slot, by the earlier Sagebrush
// (f056e234) with protocols 0 and 2, keep the factory in an instance __dict__ state; they still load with it.
// CPython can't make these bytes, so this checks Sagebrush's own output, not CPython's)
test("defaultdict pickles made before default_factory was a slot load with their factory", () => {
  const code = `import collections, pickle
class D(collections.defaultdict): pass
for b in (b'ccopy_reg\\n_reconstructor\\np0\\n(ccollections\\ndefaultdict\\np1\\nc__builtin__\\ndict\\np2\\n(dp3\\nVa\\np4\\n(lp5\\nI1\\nastp6\\nRp7\\n(dp8\\nVdefault_factory\\np9\\nc__builtin__\\nlist\\np10\\nsb.',
          b'ccopy_reg\\n_reconstructor\\np0\\n(c__main__\\nD\\np1\\nc__builtin__\\ndict\\np2\\n(dp3\\nVa\\np4\\n(lp5\\nI1\\nastp6\\nRp7\\n(dp8\\nVdefault_factory\\np9\\nc__builtin__\\nlist\\np10\\nsb.',
          b'\\x80\\x02ccollections\\ndefaultdict\\nq\\x00)\\x81q\\x01X\\x01\\x00\\x00\\x00aq\\x02]q\\x03K\\x01as}q\\x04X\\x0f\\x00\\x00\\x00default_factoryq\\x05c__builtin__\\nlist\\nq\\x06sb.',
          b'\\x80\\x02c__main__\\nD\\nq\\x00)\\x81q\\x01X\\x01\\x00\\x00\\x00aq\\x02]q\\x03K\\x01as}q\\x04X\\x0f\\x00\\x00\\x00default_factoryq\\x05c__builtin__\\nlist\\nq\\x06sb.'):
    d = pickle.loads(b)
    d['m'].append(2)
    print(type(d).__name__, d.default_factory.__name__, dict(d), hasattr(d, '__dict__') and vars(d))
`;
  const got = execFileSync(process.execPath, [__dirname + "/../src/cli.js", "-c", code], { encoding: "utf8" });
  assert.equal(got, ["defaultdict list {'a': [1], 'm': [2]} False", "D list {'a': [1], 'm': [2]} {}", "defaultdict list {'a': [1], 'm': [2]} False", "D list {'a': [1], 'm': [2]} {}", ""].join("\n"));
});

// (#6103 review round 2: the same pickles of a subclass with its own __setstate__, which puts the state into the
// instance's __dict__; the unset slot reads the factory there)
test("defaultdict subclass pickles made before default_factory was a slot load with their factory through the subclass's __setstate__", () => {
  const code = `import collections, pickle
class D(collections.defaultdict):
    def __setstate__(self, state):
        vars(self).update(state)
for b in (b'ccopy_reg\\n_reconstructor\\np0\\n(c__main__\\nD\\np1\\nc__builtin__\\ndict\\np2\\n(dp3\\nVa\\np4\\nI1\\nstp5\\nRp6\\n(dp7\\nVdefault_factory\\np8\\nc__builtin__\\nlong\\np9\\nsb.',
          b'\\x80\\x02c__main__\\nD\\nq\\x00)\\x81q\\x01X\\x01\\x00\\x00\\x00aq\\x02K\\x01s}q\\x03X\\x0f\\x00\\x00\\x00default_factoryq\\x04c__builtin__\\nlong\\nq\\x05sb.',
          b'\\x80\\x05\\x95E\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x8c\\x08__main__\\x94\\x8c\\x01D\\x94\\x93\\x94)\\x81\\x94\\x8c\\x01a\\x94K\\x01s}\\x94\\x8c\\x0fdefault_factory\\x94\\x8c\\x08builtins\\x94\\x8c\\x03int\\x94\\x93\\x94sb.'):
    d = pickle.loads(b)
    print(d.default_factory.__name__, d['new'], dict(d), repr(d))
`;
  const got = execFileSync(process.execPath, [__dirname + "/../src/cli.js", "-c", code], { encoding: "utf8" });
  const line = "int 0 {'a': 1, 'new': 0} D(<class 'int'>, {'a': 1, 'new': 0})";
  assert.equal(got, [line, line, line, ""].join("\n"));
});

// (#6103: CPython imports lib/collections too, whenever a test puts lib/ first on python3's path, as
// kedlaya_cases.py does through fractions and functools; the import must not need Sagebrush's sys hook, and the
// defaultdict it gives works as under Sagebrush)
test("lib/collections imports under CPython (lib/ on python3's path), and its defaultdict works as under Sagebrush", () => {
  const body = `d = collections.defaultdict(list)
d['a'].append(1)
e = collections.defaultdict(None, {'b': 2})
print(dict(d), d.default_factory.__name__, e.default_factory, dict(e.copy()))
`;
  const lib = __dirname + "/../../lib";
  const py = `import sys
sys.path.insert(0, ${JSON.stringify(lib)})
for m in [m for m in sys.modules if m == "collections" or m.startswith("collections.") or m == "functools"]:
    del sys.modules[m]
import collections
print(collections.__file__.startswith(${JSON.stringify(lib)}))
` + body;
  assert.equal(execFileSync("python3", ["-I", "-c", py], { encoding: "utf8" }), "True\n{'a': [1]} list None {'b': 2}\n");
  assert.equal(execFileSync(process.execPath, [__dirname + "/../src/cli.js", "-c", "import collections\n" + body], { encoding: "utf8" }),
    "{'a': [1]} list None {'b': 2}\n");
});
