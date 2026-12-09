import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { join } from "node:path";
import { slowSkip } from "./slow-tests";

test("str casing, predicates and repr match CPython's Unicode 16 behavior", () => {
  const name = "str_unicode_cases.py";
  const cases = join(__dirname, "..", "..", "test", name);
  const want = execFileSync("python3", [cases], { encoding: "utf8" }).split("\n");
  const got = execFileSync(process.execPath, [join(__dirname, "..", "src", "cli.js"), cases], { encoding: "utf8" }).split("\n");
  for (let i = 0; i < Math.max(want.length, got.length); i++) assert.equal(got[i], want[i], `${name} line ${i + 1}`);
});

// (a review's HOLD: casing admitted its worst case, three UTF-16 units per code point, up front, so a result that
// fits the heap was refused; now the output is admitted as it grows)
test("casing a string whose worst-case output would not fit but whose result does: CPython's result", () => {
  const code = 'out = ("é" * 17_000_000).upper()\nprint(len(out), ord(out[0]), ord(out[-1]))';
  const got = execFileSync(process.execPath, ["--max-old-space-size=96", join(__dirname, "..", "src", "cli.js"), "-c", code], { encoding: "utf8", timeout: 120000 });
  assert.equal(got, "17000000 201 201\n");
});

// (the second review: a large two-byte string the host maps unchanged was built chunk by chunk and could exhaust
// the heap; the host maps such a string at once, in one flat string, as the base did)
test("lowercasing, uppercasing and capitalizing a large string the host maps whole, under a small heap: CPython's result", () => {
  for (const mode of ["lower", "upper", "capitalize"]) {
    const code = `out = getattr("\\u4e00" * 21_500_000, "${mode}")()\nprint(len(out), ord(out[0]), ord(out[-1]))`;
    const got = execFileSync(process.execPath, ["--max-old-space-size=96", join(__dirname, "..", "src", "cli.js"), "-c", code], { encoding: "utf8", timeout: 120000 });
    assert.equal(got, "21500000 19968 19968\n", mode);
  }
});

// (the third review: a string with a capital sigma was cased character by character, and with a large string held
// alongside, the heap ran out; now the host maps it at once and only its sigmas are checked, in place. Its input four
// times over, at 368 MiB: on Node 24 the host's way passes at 336 MiB and the character by character way needs 400.
// Node 22's heap limit is not monotonic at these sizes, the base itself passing at 336 MiB, aborting at 352 and 368
// and passing at 384, so no limit there tells the two apart)
const node24 = Number(process.versions.node.split(".")[0]) >= 24;
test("lowercasing and capitalizing a large string with a final sigma while another large string is held, under a small heap: CPython's result", { skip: !node24 && "Node 22's heap limit is not monotonic at these sizes" }, () => {
  const held = 'retained = "y" * 180_000_000\ncheck = hash(retained)\n', text = '"A\\u03a3" + "\\u4e00" * 48_000_000';
  const show = "print(len(out), ord(out[0]), ord(out[1]), ord(out[-1]), len(retained), check == hash(retained))\nprint(\"continued\")";
  for (const [call, want] of [[`(${text}).lower()`, "48000002 97 962"], [`getattr(${text}, "capitalize")()`, "48000002 65 962"]]) {
    const code = `${held}out = ${call}\n${show}`;
    const got = execFileSync(process.execPath, ["--max-old-space-size=368", join(__dirname, "..", "src", "cli.js"), "-c", code], { encoding: "utf8", timeout: 120000 });
    assert.equal(got, `${want} 19968 180000000 True\ncontinued\n`, call);
  }
});

// (the fourth review: capitalize lowercased the first character with the rest, and U+0130's longer lowercase took the
// host past the longest string it holds, which crashes the process; now only the rest is lowercased, and a mapping
// longer than that raises MemoryError before the host is asked. Each string is about 1 GiB: a slow test)
test("casing a string of the longest length the host holds: CPython's result, or MemoryError where it is longer", { skip: slowSkip }, () => {
  for (const [call, want] of [['("\\u0130" + "a" * 536_870_887).capitalize()', "536870888 304 97 97"],
    ['("\\u0130" + "a" * 536_870_887).lower()', "MemoryError"], ['("\\xdf" + "a" * 536_870_887).upper()', "MemoryError"],
    ['("\\xe9" * 536_870_888).upper()', "536870888 201 201 201"], ['("\\u4e00" * 200_000_000).lower()', "200000000 19968 19968 19968"]]) {
    const code = `try:\n    out = ${call}\n    print(len(out), ord(out[0]), ord(out[1]), ord(out[-1]))\nexcept MemoryError:\n    print("MemoryError")\nprint("continued")`;
    const got = execFileSync(process.execPath, ["--max-old-space-size=4096", join(__dirname, "..", "src", "cli.js"), "-c", code], { encoding: "utf8", timeout: 300000 });
    assert.equal(got, `${want}\ncontinued\n`, call);
  }
});
