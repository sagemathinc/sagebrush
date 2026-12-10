import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";

// astra3's sweep A15-A21 (and A29, A30), compared with CPython 3.14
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
