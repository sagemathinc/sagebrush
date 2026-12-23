import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";

// CPython 3.14.10 + NumPy 2.5.1 + SciPy 1.18.1. Compare the recorded rows
// literally, including tuple order, NumPy scalar reprs and disp=True output.
const cli = __dirname + "/../src/cli.js";
const cases = __dirname + "/../../test/scipy_constants_cases";

test("scipy.constants matches SciPy's names, CODATA, examples, conversions and errors", () => {
  const want = readFileSync(cases + ".expected", "utf8").split("\n");
  const got = execFileSync(process.execPath, [cli, cases + ".py"], { encoding: "utf8" }).split("\n");
  assert.equal(got.length, want.length);
  for (let i = 0; i < want.length; i++) assert.equal(got[i], want[i], `scipy.constants line ${i + 1}`);
});

test("scipy.constants.test refuses to run SciPy's own pytest suite", () => {
  const code = `
from scipy.constants import test
try:
    test()
except NotImplementedError as e:
    print(e)
`;
  assert.match(execFileSync(process.execPath, [cli, "-c", code], { encoding: "utf8" }), /^scipy\.constants\.test:/);
});

test("catalog links for scipy.constants point to the generated assignments", () => {
  const code = `
import json, _catalog
print(json.dumps({e['name']: e.get('source') for e in _catalog.index('python')
                  if e['name'].startswith('scipy.constants.') and e['kind'] == 'constant'}))
`;
  const links: Record<string, string> = JSON.parse(execFileSync(process.execPath, [cli, "-c", code],
    { encoding: "utf8", env: { ...process.env, SAGEBRUSH_SOURCE_REF: "abc123" } }));
  const lines = readFileSync(__dirname + "/../../lib/scipy/constants/_data.py", "utf8").split("\n");
  assert.ok(links["scipy.constants.c"]);
  assert.ok(links["scipy.constants.physical_constants"]);
  for (const [name, link] of Object.entries(links)) {
    const match = /\/blob\/abc123\/lib\/scipy\/constants\/_data\.py#L(\d+)-L(\d+)$/.exec(link);
    assert.ok(match, name);
    assert.ok(lines[Number(match[1]) - 1].startsWith(name.split(".").at(-1) + " = "), name);
    if (name.endsWith(".physical_constants")) assert.equal(lines[Number(match[2]) - 1], "}");
    else assert.equal(match[1], match[2]);
  }
});
