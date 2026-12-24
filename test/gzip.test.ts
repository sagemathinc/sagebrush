import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";

// gzip and the compression package (CPython 3.14.10's, unchanged) over zlib's streaming objects (compressobj,
// _ZlibDecompressor, compress with a level and wbits: lib/_zlib_stream.py) and io.BufferedReader (CPython's
// pure-Python one, lib/_io_text.py). test/gzip_cases.py; its .out is CPython 3.14.10's (python3 -I).
const ROOT = join(__dirname, "../..");
const CLI = join(__dirname, "../src/cli.js");
const CASES = join(ROOT, "test/gzip_cases.py");
const OUT = join(ROOT, "test/gzip_cases.out");

test("gzip, zlib's streaming objects and io.BufferedReader, as CPython 3.14.10", () => {
  const want = readFileSync(OUT, "utf8").split("\n");
  const got = execFileSync(process.execPath, [CLI, CASES], { encoding: "utf8" }).split("\n");
  assert.ok(want.length > 100, "the recording has every case");
  for (let i = 0; i < Math.max(want.length, got.length); i++) assert.equal(got[i], want[i], `gzip_cases.py line ${i + 1}`);
});

// (the recording's provenance: CI's CPython, when it is 3.14.10, prints the committed .out)
test("gzip_cases.out is what CPython 3.14.10 prints", (t) => {
  const v = execFileSync("python3", ["-c", "import sys; print('%d.%d.%d' % sys.version_info[:3])"], { encoding: "utf8" }).trim();
  if (v !== "3.14.10") return t.skip(`python3 is ${v}, not the recording's 3.14.10`);
  assert.equal(execFileSync("python3", ["-I", CASES], { encoding: "utf8" }), readFileSync(OUT, "utf8"));
});

// (what Sagebrush writes, CPython reads: Sagebrush's deflate is stored blocks only, larger than zlib's above level 0, but
// valid; each stream below, made by Sagebrush, is decompressed by CPython's zlib or gzip and compared with its data)
test("CPython decompresses what Sagebrush's zlib and gzip write", (t) => {
  try {
    execFileSync("python3", ["-c", "import gzip"], { encoding: "utf8" });
  } catch {
    return t.skip("no python3");
  }
  const make = String.raw`
import gzip, io, json, zlib
blob = json.dumps({"rows": [{"i": i, "name": "row %d" % i} for i in range(3000)]}, indent=2).encode()
cases = [("gzip.compress", 31, blob, gzip.compress(blob)), ("gzip.compress level 1", 31, b"abc", gzip.compress(b"abc", 1)),
         ("zlib.compress 9", 15, blob, zlib.compress(blob, 9)), ("raw", -15, blob, zlib.compress(blob, 6, -15)),
         ("empty", 31, b"", gzip.compress(b"")), ("big", 31, blob * 4, gzip.compress(blob * 4, 0))]
c = zlib.compressobj(6, zlib.DEFLATED, 31)
s = c.compress(blob[:1000]) + c.flush(zlib.Z_SYNC_FLUSH) + c.compress(blob[1000:]) + c.flush(zlib.Z_FULL_FLUSH) + c.flush()
cases.append(("compressobj flushes", 31, blob, s))
for wbits in (15, -15):
    c = zlib.compressobj(6, zlib.DEFLATED, wbits, zdict=blob[-300:])
    cases.append(("compressobj zdict %d" % wbits, wbits, blob, c.compress(blob) + c.flush()))
b = io.BytesIO()
with gzip.GzipFile(fileobj=b, mode="wb", filename="x.json") as f:
    f.write(blob[:5000])
    f.write(blob[5000:])
cases.append(("GzipFile", 31, blob, b.getvalue()))
for name, wbits, data, stream in cases:
    print(name, wbits, data.hex(), stream.hex(), sep="|")
`;
  const lines = execFileSync(process.execPath, [CLI, "-c", make], { encoding: "utf8", maxBuffer: 1 << 28 }).trim().split("\n");
  assert.equal(lines.length, 10);
  const check = String.raw`
import gzip, sys, zlib
for line in sys.stdin.read().split("\n"):
    name, wbits, data, stream = line.split("|")
    data, stream, wbits = bytes.fromhex(data), bytes.fromhex(stream), int(wbits)
    if "zdict" in name:
        d = zlib.decompressobj(wbits, zdict=data[-300:])
        got = d.decompress(stream) + d.flush()
    else:
        got = gzip.decompress(stream) if wbits == 31 else zlib.decompress(stream, wbits)
    print(name, got == data)
`;
  const out = execFileSync("python3", ["-I", "-c", check], { input: lines.join("\n"), encoding: "utf8", maxBuffer: 1 << 28 });
  for (const row of out.trim().split("\n")) assert.match(row, / True$/, row);
});

// (Sagebrush's Compress is a Python class, so it can be subclassed and given attributes, which CPython's can't: its
// copies keep the subclass, and a deep copy deep-copies the attributes, as the generic copies did before copy())
test("Compress copies keep a subclass, and deepcopy doesn't share attributes", () => {
  const prog = String.raw`
import copy, zlib
class Buffered(type(zlib.compressobj())):
    def marker(self): return 1
b = Buffered(); h = b.compress(b"ab")
for f in (copy.copy, copy.deepcopy, lambda o: o.copy()):
    d = f(b); print(type(d).__name__, d.marker(), zlib.decompress(h + d.compress(b"c") + d.flush()))
c = zlib.compressobj(); c.events = []; d = copy.deepcopy(c); d.events.append("copy"); print(c.events, d.events)
c.box = [c]; d = copy.deepcopy(c); print(d.box[0] is d)
e = copy.copy(c); e.events.append("shallow"); print(c.events)
`;
  const out = execFileSync(process.execPath, [CLI, "-c", prog], { encoding: "utf8" });
  assert.equal(out, "Buffered 1 b'abc'\nBuffered 1 b'abc'\nBuffered 1 b'abc'\n[] ['copy']\nTrue\n['shallow']\n");
});

// (the copies are the generic copies' reconstruction: a subclass's slots and __getnewargs__ are kept, as on master,
// and only the pending bytes are made the copy's own)
test("Compress copies keep a subclass's slots and constructor arguments", () => {
  const prog = String.raw`
import copy, zlib
class Tagged(type(zlib.compressobj())):
    __slots__ = ("tag",)
c = Tagged(); c.tag = ["kept"]; h = c.compress(b"ab")
s = copy.copy(c); d = copy.deepcopy(c); o = c.copy()
print(s.tag is c.tag, d.tag == ["kept"] and d.tag is not c.tag, o.tag is c.tag, s._pending is c._pending, d._pending is c._pending)
print(zlib.decompress(h + s.compress(b"s") + s.flush()), zlib.decompress(h + d.compress(b"d") + d.flush()), zlib.decompress(h + c.flush()))
class Named(type(zlib.compressobj())):
    def __new__(cls, tag):
        return super().__new__(cls)
    def __init__(self, tag):
        super().__init__()
        self.tag = tag
    def __getnewargs__(self):
        return (self.tag,)
n = Named("kept")
print(copy.copy(n).tag, copy.deepcopy(n).tag, n.copy().tag, type(copy.deepcopy(n)).__name__)
`;
  const out = execFileSync(process.execPath, [CLI, "-c", prog], { encoding: "utf8" });
  assert.equal(out, "True True True False False\nb'abs' b'abd' b'ab'\nkept kept kept Named\n");
});
