import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";

// read.csv()'s type conversion of a hexadecimal integer and a dangling exponent (lib/_rill/readcsv.py _number,
// _convert, _unread), as R 4.5.3's type.convert gives them: "0x10", "+0x1A", "0X1a" and "-0x1" are numbers (a
// double column); "9E", "1e", "1E+" and ".5e" are not, so a column with one stays text, as written. A value R may
// read as a number that Rill doesn't (a complex number, a hexadecimal fraction, exponent or one of more than 13
// digits, a number with whitespace around it) is refused only when no value of the column is certainly text; with
// one ("AA", "9E", "0xPHONE"), the column is text, as in R. Expected outputs: the oracle's (R 4.5.3, LC_ALL=C.UTF-8).

const CLI = __dirname + "/../src/cli.js";
const run = (progs: string[]) => {
  const src = "import json, _rill\nprogs = json.loads(" + JSON.stringify(JSON.stringify(progs)) + ")\n" +
    "print(json.dumps([[r['stdout'], r['stderr'], r['status']] for r in _rill.run_cases([(str(i), p) for i, p in enumerate(progs)])]))\n";
  const r = spawnSync(process.execPath, [CLI, "-c", src], { encoding: "utf8", timeout: 240000, maxBuffer: 16 << 20 });
  assert.equal(r.status, 0, r.stderr);
  return JSON.parse(r.stdout) as [string, string, number][];
};

const ROWS: [string, string][] = [
 [
  "x <- read.csv(text = \"a,b,c\\n0x10,9E,1e\\n-0x1,AA,2\"); str(x); print(x)\n",
  "'data.frame':\t2 obs. of  3 variables:\n $ a: num  16 -1\n $ b: chr  \"9E\" \"AA\"\n $ c: chr  \"1e\" \"2\"\n   a  b  c\n1 16 9E 1e\n2 -1 AA  2\n"
 ],
 [
  "str(read.csv(text = \"k,v\\n9E,1\\nAA,2\"))\n",
  "'data.frame':\t2 obs. of  2 variables:\n $ k: chr  \"9E\" \"AA\"\n $ v: int  1 2\n"
 ],
 [
  "str(read.csv(text = \"h\\n+0x1A\\n0X1a\\n1\"))\n",
  "'data.frame':\t3 obs. of  1 variable:\n $ h: num  26 26 1\n"
 ],
 [
  "str(read.csv(text = \"h\\n0xG\\n1\"))\n",
  "'data.frame':\t2 obs. of  1 variable:\n $ h: chr  \"0xG\" \"1\"\n"
 ],
 [
  "str(read.csv(text = \"h\\n9E\\n1E+\\n.5e\"))\n",
  "'data.frame':\t3 obs. of  1 variable:\n $ h: chr  \"9E\" \"1E+\" \".5e\"\n"
 ],
 [
  "x <- read.csv(text = \"h\\n 0x10\\nAA\")$h; print(typeof(x)); print(x)\n",
  "[1] \"character\"\n[1] \" 0x10\" \"AA\"   \n"
 ],
 [
  "x <- read.csv(text = \"h\\n\\t0x10\\nAA\")$h; print(typeof(x)); print(x)\n",
  "[1] \"character\"\n[1] \"\\t0x10\" \"AA\"    \n"
 ],
 [
  "x <- read.csv(text = \"h\\n0x1p\\n1\")$h; print(typeof(x)); print(x)\n",
  "[1] \"character\"\n[1] \"0x1p\" \"1\"   \n"
 ],
 [
  "x <- read.csv(text = \"h\\n0xPHONE\\n1\")$h; print(typeof(x)); print(x)\n",
  "[1] \"character\"\n[1] \"0xPHONE\" \"1\"      \n"
 ],
 [
  "x <- read.csv(text = \"h\\n0xA.txt\\n1\")$h; print(typeof(x)); print(x)\n",
  "[1] \"character\"\n[1] \"0xA.txt\" \"1\"      \n"
 ],
 [
  "x <- read.csv(text = \"h\\n0x123456789ABCDEX\\n1\")$h; print(typeof(x)); print(x)\n",
  "[1] \"character\"\n[1] \"0x123456789ABCDEX\" \"1\"                \n"
 ],
 [
  "x <- read.csv(text = \"h\\n9E\\n0x1p3\")$h; print(typeof(x)); print(x)\n",
  "[1] \"character\"\n[1] \"9E\"    \"0x1p3\"\n"
 ],
 [
  "x <- read.csv(text = \"h\\n 1\\nAA\")$h; print(typeof(x)); print(x)\n",
  "[1] \"character\"\n[1] \" 1\" \"AA\"\n"
 ],
 [
  "x <- read.csv(text = \"h\\nTRUE \\nAA\")$h; print(typeof(x)); print(x)\n",
  "[1] \"character\"\n[1] \"TRUE \" \"AA\"   \n"
 ],
 [
  "x <- read.csv(text = \"h\\n0x10\\nAA\")$h; print(typeof(x)); print(x)\n",
  "[1] \"character\"\n[1] \"0x10\" \"AA\"  \n"
 ],
 [
  "x <- read.csv(text = \"h\\n0x10\\n9E\")$h; print(typeof(x)); print(x)\n",
  "[1] \"character\"\n[1] \"0x10\" \"9E\"  \n"
 ],
 [
  "x <- read.csv(text = \"h\\nHi\\n4i\")$h; print(typeof(x)); print(x)\n",
  "[1] \"character\"\n[1] \"Hi\" \"4i\"\n"
 ],
 [
  "x <- read.csv(text = \"h\\n 2 -3i\\nAA\")$h; print(typeof(x)); print(x)\n",
  "[1] \"character\"\n[1] \" 2 -3i\" \"AA\"    \n"
 ]
];
const REFUSED: string[] = [
 "x <- read.csv(text = \"h\\n0x10\\n2i\")$h; print(typeof(x)); print(x)\n",
 "x <- read.csv(text = \"h\\n1+2i\\n0x10\")$h; print(typeof(x)); print(x)\n",
 "x <- read.csv(text = \"h\\n0x1+2i\\n1\")$h; print(typeof(x)); print(x)\n",
 "x <- read.csv(text = \"h\\n\\\"0x10\\n\\\"\\n1\")$h; print(typeof(x)); print(x)\n",
 "x <- read.csv(text = \"h\\n0x \\n1\")$h; print(typeof(x)); print(x)\n",
 "x <- read.csv(text = \"h\\n2\\n2i\")$h; print(typeof(x)); print(x)\n",
 "x <- read.csv(text = \"h\\n\\\"\\n0x10\\\"\\n1\")$h; print(typeof(x)); print(x)\n",
 "x <- read.csv(text = \"h\\n 1\\n2\")$h; print(typeof(x)); print(x)\n",
 "x <- read.csv(text = \"h\\n0x\\n1\")$h; print(typeof(x)); print(x)\n",
 "read.csv(text = \"h\\n0x1p3\\n1\")\n",
 "read.csv(text = \"h\\n0x123456789ABCDE\\n1\")\n",
 "x <- read.csv(text = \"h\\n 2 -3i\\n1\")$h; print(typeof(x)); print(x)\n",
 "x <- read.csv(text = \"h\\n2 -3i\\n1\")$h; print(typeof(x)); print(x)\n"
];

test("read.csv() reads a hexadecimal integer as a number and a dangling exponent as text, as R", { timeout: 300000 }, () => {
  const got = run([...ROWS.map(([p]) => p), ...REFUSED]);
  ROWS.forEach(([p, want], i) => assert.deepEqual(got[i], [want, "", 0], p));
  REFUSED.forEach((p, k) => {
    const [out, err, status] = got[ROWS.length + k];
    assert.equal(out, "", p);
    assert.equal(status, 1, p);
    assert.match(err, /doesn't support read\.csv\(\) of a column of numbers Rill doesn't read/, p);
  });
});
