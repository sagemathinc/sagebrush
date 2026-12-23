import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { closeSync, mkdtempSync, openSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

// PYTHONIOENCODING, the encoding and error handler of sys.stdin, sys.stdout and sys.stderr: each program run by
// Sagebrush and by CPython with the same value, and the bytes each writes compared.
const CLI = __dirname + "/../src/cli.js";
type Run = { status: number | null; stdout: string; stderr: string };
// (bytes as Latin-1 text; a traceback's ~~~^^^ lines, which Sagebrush doesn't draw, left out)
function run(python: boolean, spec: string | undefined, args: string[], input: Buffer | string = ""): Run {
  const env: Record<string, string | undefined> = { PATH: process.env.PATH, HOME: process.env.HOME, LANG: "C.UTF-8" };
  if (spec !== undefined) env.PYTHONIOENCODING = spec;
  const r = spawnSync(python ? "python3" : process.execPath, [...(python ? ["-s"] : [CLI]), ...args], { input, env });
  return { status: r.status, stdout: r.stdout.toString("latin1"), stderr: r.stderr.toString("latin1").replace(/^ *[~^]+\n/gm, "") };
}
function same(spec: string, args: string[], input?: Buffer | string): Run {
  const got = run(false, spec, args, input);
  assert.deepEqual(got, run(true, spec, args, input), `PYTHONIOENCODING=${spec} ${args.join(" ")}`);
  return got;
}

const STREAMS = String.raw`import sys
for f in (sys.stdin, sys.stdout, sys.stderr):
    print(f.encoding, f.errors, repr(f), file=sys.stderr)
for f in (sys.stdout, sys.stderr):
    for s in ("\u00e9", "\u20ac", "\udce9", "\ud800", "a\u20acb\U0001f600"):
        try:
            n = f.write(s + "\n")
        except (UnicodeError, LookupError) as e:
            n = ascii(e)
        f.flush()
        print("wrote", n, file=sys.stderr)
try:
    print(ascii(sys.stdin.readline()), ascii(sys.stdin.read(2)), ascii(sys.stdin.read()), file=sys.stderr)
except (UnicodeError, LookupError, TypeError) as e:
    print(type(e).__name__, e, file=sys.stderr)
`;
const INPUT = Buffer.from("a\xe9b\r\n\x81\xe2\x82\xac\n", "latin1");

test("PYTHONIOENCODING: the bytes print() writes, as CPython's", () => {
  assert.equal(same("latin-1", ["-c", "print('é')"]).stdout, "\xe9\n");
  assert.equal(run(false, undefined, ["-c", "print('é')"]).stdout, "\xc3\xa9\n");
  assert.equal(run(false, "", ["-c", "print('é')"]).stdout, "\xc3\xa9\n");
});

test("PYTHONIOENCODING: encoding, encoding:errors and :errors for the three streams, as CPython's", () => {
  for (const spec of [
    "latin-1", "latin-1:", "LATIN1", "latin-1:replace", ":replace", ":ignore", ":nope", "utf8", "utf_8:surrogateescape", "utf-8-sig", "ascii",
    "ascii:backslashreplace", "ascii:xmlcharrefreplace", "ascii:surrogateescape", "cp1252", "utf-16", "utf-16-le", "utf-32:surrogatepass", "raw-unicode-escape", "latin-1:nope",
  ]) same(spec, ["-c", STREAMS], INPUT);
});

test("PYTHONIOENCODING: what is written before a character the encoding lacks, an uncaught error, SystemExit and a shown value", () => {
  same("latin-1", ["-c", "print('a', 'é', '€', 'b', sep='-')"]);
  same("ascii", ["-c", "raise ValueError('é€')"]);
  same("latin-1", ["-c", "import sys; sys.exit('é€')"]);
  same("latin-1", ["-c", "exec(compile(\"'é€'\", '<f>', 'single'))"]);
  same("latin-1", ["-c", "try:\n    while True: print(ascii(input('é? ')))\nexcept EOFError: pass"], Buffer.from("\xe9\n\xff", "latin1"));
});

test("PYTHONIOENCODING: a program file, one on stdin and a module; the program itself is read as UTF-8", () => {
  const dir = mkdtempSync(join(tmpdir(), "stdio-encoding-"));
  try {
    const source = "print('é')\n";
    writeFileSync(join(dir, "program.py"), source);
    for (const [args, input] of [[[join(dir, "program.py")], ""], [[], source], [["-"], source]] as [string[], string][]) assert.equal(same("latin-1", args, input).stdout, "\xe9\n");
    const r = spawnSync(process.execPath, [CLI, "-m", "program"], { cwd: dir, env: { ...process.env, PYTHONIOENCODING: "latin-1" } });
    assert.equal(r.stdout.toString("latin1"), "\xe9\n");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

// (an 8192-byte read may end inside a character, a surrogate pair or an escape)
test("PYTHONIOENCODING: stdin decoded across reads, and an error past the first one, as CPython's", () => {
  const lines = "import sys\nwhile True:\n    try:\n        s = sys.stdin.readline()\n    except UnicodeError as e:\n        print(e)\n        continue\n    if not s: break\n    print(len(s), ascii(s))\n";
  const text = Array.from({ length: 1500 }, (_, i) => "x".repeat(i % 7) + "é€😀\n").join("");
  const be = Buffer.from("\ufeff" + text, "utf16le").swap16();
  const utf32 = Buffer.concat([...text].map((c) => { const b = Buffer.alloc(4); b.writeUInt32LE(c.codePointAt(0)!); return b; }));
  const raw = Buffer.from([...text].map((c) => { const n = c.codePointAt(0)!; return n < 256 ? c : n < 65536 ? "\\u" + n.toString(16).padStart(4, "0") : "\\U" + n.toString(16).padStart(8, "0"); }).join(""), "latin1");
  for (const [spec, data] of [["utf-8", Buffer.from(text)], ["utf-8-sig", Buffer.from("\ufeff" + text)], ["utf-16", be], ["utf-16-be", be], ["utf-32-le", utf32], ["raw-unicode-escape", raw]] as [string, Buffer][]) {
    same(spec, ["-c", lines], data);
    same(spec, ["-c", "import sys\nfor n in (1, 8193, 3, -1): print(ascii(sys.stdin.read(n)))"], data);
  }
  const bad = Buffer.from(text);
  bad[9000] = 0xff;
  same("utf-8", ["-c", lines], bad);
  same("utf-16", ["-c", "import sys\ntry: sys.stdin.readline()\nexcept UnicodeError as e: print(e)"], Buffer.from("a\0\n\0", "latin1"));
});

test("PYTHONIOENCODING: a BOM at the start of a file only, as CPython's", () => {
  const dir = mkdtempSync(join(tmpdir(), "stdio-encoding-"));
  try {
    for (const spec of ["utf-16", "utf-32", "utf-8-sig"]) for (const before of ["", "old\n"]) {
      const out = [true, false].map((python) => {
        const file = join(dir, `${spec}-${python}`);
        writeFileSync(file, before);
        const fd = openSync(file, "a");
        const r = spawnSync(python ? "python3" : process.execPath, [...(python ? [] : [CLI]), "-c", "print('é'); print('b')"], { stdio: ["ignore", fd, "inherit"], env: { ...process.env, PYTHONIOENCODING: spec } });
        closeSync(fd);
        return [r.status, readFileSync(file).toString("latin1")];
      });
      assert.deepEqual(out[1], out[0], `${spec} after ${JSON.stringify(before)}`);
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("PYTHONIOENCODING: an encoding that can't be used ends the run before the program, as CPython's does", () => {
  for (const [spec, why] of [["nope", "unknown encoding: nope"], ["nope:replace", "unknown encoding: nope"], ["iso-8859-15", "encoding not supported yet: iso-8859-15"], ["koi8-r:replace", "encoding not supported yet: koi8-r"]]) {
    const r = run(false, spec, ["-c", "print(1)"]);
    assert.deepEqual(r, { status: 1, stdout: "", stderr: `sagebrush: PYTHONIOENCODING: ${why}\n` });
  }
  assert.equal(run(true, "nope", ["-c", "print(1)"]).status, 1);
});

test("without PYTHONIOENCODING the streams say utf-8 and their error handlers", () => {
  const r = run(false, undefined, ["-c", "import sys\nfor f in (sys.stdin, sys.stdout, sys.stderr): print(f.encoding, f.errors)"]);
  assert.equal(r.stdout, "utf-8 strict\nutf-8 strict\nutf-8 backslashreplace\n");
});

// (codecs.lookup's names: encodings.aliases' and the codec modules' own, normalized as CPython's, from a table made
// from CPython 3.14.10's: src/runtime/codec-names.ts)
test("PYTHONIOENCODING: the encoding names CPython takes, and only those", () => {
  const show = "import sys\nfor f in (sys.stdin, sys.stdout, sys.stderr): print(f.encoding, f.errors)";
  for (const spec of ["1252", "iso8859", "utf8_ucs2", "UTF 8", "latin 1", "U8", "ISO_8859-1:1987", "646", "Windows-1252:replace"]) same(spec, ["-c", show]);
  for (const spec of ["utf8-sig", "cp-1252", "utf.8", "latin.1:replace"]) {
    const [ours, python] = [false, true].map((p) => run(p, spec, ["-c", "print(42)"]));
    assert.deepEqual([ours.status, ours.stdout], [python.status, python.stdout], spec);
    assert.equal(ours.stderr, `sagebrush: PYTHONIOENCODING: unknown encoding: ${spec.split(":")[0]}\n`);
  }
});

// (CPython's TextIOWrapper reads a chunk of 8192 bytes, or of what the characters still wanted take, whichever is more,
// and decodes all of it)
test("PYTHONIOENCODING: a sized read reads and decodes CPython's chunks, and a bad size reads nothing", () => {
  same("utf-8", ["-c", "import sys; print(len(sys.stdin.read(8193)))"], Buffer.concat([Buffer.alloc(8193, 97), Buffer.from([0xff])]));
  same("utf-8", ["-c", "import sys\ntry:\n    sys.stdin.read(1)\nexcept UnicodeError as e:\n    print(e)"], Buffer.from("a\xff", "latin1"));
  same("utf-16-le", ["-c", "import sys; print(len(sys.stdin.read(5000)), len(sys.stdin.read()))"], Buffer.from("x".repeat(9000), "utf16le"));
  const sizes = "import sys\nfor n in ('x', 1.5, b'1'):\n    try:\n        sys.stdin.read(n)\n    except TypeError as e:\n        print(e)\nprint(repr(sys.stdin.read()))";
  for (const spec of ["utf-8", "latin-1"]) same(spec, ["-c", sizes], "hi");
  assert.deepEqual(run(false, undefined, ["-c", sizes], "hi"), run(true, undefined, ["-c", sizes], "hi"));
});

test("PYTHONIOENCODING: a sized read takes time in proportion to what it reads", () => {
  same("utf-8", ["-c", "import sys, time\nt = time.process_time()\nn = len(sys.stdin.read(4 << 20))\nprint(n, time.process_time() - t < 2)"], Buffer.alloc((4 << 20) + 10, 97));
});

test("PYTHONIOENCODING: surrogatepass across two reads; two lone surrogates refused, not joined, in one read or two", () => {
  same("utf-8:surrogatepass", ["-c", "import sys\ns = sys.stdin.readline()\nprint(len(s), ascii(s[-2:]))"], Buffer.concat([Buffer.alloc(8190, 97), Buffer.from([0xed, 0xa0, 0x80, 0x0a])]));
  // (CPython keeps '\ud800' and '\udc00' as two code points; a JS string can't, so Sagebrush refuses them, whether one
  // read or two decoded them)
  for (const before of [8189, 1]) {
    const r = run(false, "utf-8:surrogatepass", ["-c", "import sys\ns = sys.stdin.readline()\nprint(len(s), ascii(s[-1]))"], Buffer.concat([Buffer.alloc(before, 97), Buffer.from([0xed, 0xa0, 0x80, 0xed, 0xb0, 0x80])]));
    assert.equal(r.status, 1, String(before));
    assert.match(r.stderr, /NotImplementedError: a lone high surrogate followed by a lone low surrogate would become one character/, String(before));
  }
});

test("PYTHONIOENCODING and str.encode: surrogateescape's error starts at the first character it can't take, as CPython's", () => {
  const prog = String.raw`for s in ('\udc80\xe9', '\udc80\udc81\u20ac\udc82', 'a\udc80\u20ac'):
    try:
        print(s)
    except UnicodeEncodeError as e:
        print('print', e.start, e.end)
    for enc in ('ascii', 'latin-1', 'utf-8', 'cp1252'):
        try:
            s.encode(enc, 'surrogateescape')
        except UnicodeEncodeError as e:
            print(enc, e.start, e.end)`;
  same("ascii:surrogateescape", ["-c", prog]);
  same("latin-1:surrogateescape", ["-c", prog]);
});
