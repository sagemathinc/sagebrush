import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";

// read.csv()'s type conversion of a hexadecimal integer and a dangling exponent (lib/_rill/readcsv.py _number,
// _convert), as R 4.5.3's type.convert gives them: "0x10", "+0x1A", "0X1a" and "-0x1" are numbers (a double
// column), "9E", "1e", "1E+" and ".5e" are not, so a column with one stays text, its values as written. Only a
// hexadecimal fraction or binary exponent ("0x1p3", a number to R) or one of more than 13 digits is refused.
// Expected outputs: the oracle's (R 4.5.3, LC_ALL=C.UTF-8).

const CLI = __dirname + "/../src/cli.js";
const run = (progs: string[]) => {
  const src = "import json, _rill\nprogs = json.loads(" + JSON.stringify(JSON.stringify(progs)) + ")\n" +
    "print(json.dumps([[r['stdout'], r['stderr'], r['status']] for r in _rill.run_cases([(str(i), p) for i, p in enumerate(progs)])]))\n";
  const r = spawnSync(process.execPath, [CLI, "-c", src], { encoding: "utf8", timeout: 240000, maxBuffer: 16 << 20 });
  assert.equal(r.status, 0, r.stderr);
  return JSON.parse(r.stdout) as [string, string, number][];
};

test("read.csv() reads a hexadecimal integer as a number and a dangling exponent as text, as R", { timeout: 300000 }, () => {
  const rows: [string, string][] = [
    ['x <- read.csv(text = "a,b,c\\n0x10,9E,1e\\n-0x1,AA,2"); str(x); print(x)\n',
      "'data.frame':\t2 obs. of  3 variables:\n $ a: num  16 -1\n $ b: chr  \"9E\" \"AA\"\n $ c: chr  \"1e\" \"2\"\n" +
      "   a  b  c\n1 16 9E 1e\n2 -1 AA  2\n"],
    ['str(read.csv(text = "k,v\\n9E,1\\nAA,2"))\n',
      "'data.frame':\t2 obs. of  2 variables:\n $ k: chr  \"9E\" \"AA\"\n $ v: int  1 2\n"],
    ['str(read.csv(text = "h\\n+0x1A\\n0X1a\\n1"))\n', "'data.frame':\t3 obs. of  1 variable:\n $ h: num  26 26 1\n"],
    ['str(read.csv(text = "h\\n0xG\\n1"))\n', "'data.frame':\t2 obs. of  1 variable:\n $ h: chr  \"0xG\" \"1\"\n"],
    ['str(read.csv(text = "h\\n9E\\n1E+\\n.5e"))\n', "'data.frame':\t3 obs. of  1 variable:\n $ h: chr  \"9E\" \"1E+\" \".5e\"\n"],
  ];
  const refused = ['read.csv(text = "h\\n0x1p3\\n1")\n', 'read.csv(text = "h\\n0x123456789ABCDE\\n1")\n'];
  const got = run([...rows.map(([p]) => p), ...refused]);
  rows.forEach(([p, want], i) => assert.deepEqual(got[i], [want, "", 0], p));
  refused.forEach((p, k) => {
    const [out, err, status] = got[rows.length + k];
    assert.equal(out, "", p);
    assert.equal(status, 1, p);
    assert.match(err, /doesn't support read\.csv\(\) of a hexadecimal fraction or a hexadecimal number of more than 13 digits/, p);
  });
});
