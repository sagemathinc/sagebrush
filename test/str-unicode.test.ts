import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { join } from "node:path";
import { slowSkip } from "./slow-tests";
import { caseStats, mapCase } from "../src/runtime/str-unicode";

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
// the heap; the host maps such a string at once, in one flat string, as the base did. The way it is cased is asserted
// directly, by caseStats (#13227): a 96 MiB cap that told the two ways apart sat 18 MiB above the host's need on Node
// 24.21 and 1 MiB less on 26.14, so the cap below only guards against a crash)
test("a large string the host maps unchanged is lowercased, uppercased and capitalized by the host at once, never character by character (#13227)", () => {
  // (21,500,000 too: a fallback to the character loop for large strings only (the Codex review) must fail here, not only
  //  under a heap cap)
  for (const n of [3, 100, 70_000, 21_500_000]) {
    const s = "\u4e00".repeat(n);
    for (const [mode, units] of [["lower", 0], ["upper", 0], ["capitalize", 1]] as const) {
      const before = caseStats.charLoopUnits;
      assert.equal(mapCase(s, mode), s, `${mode}, ${n}`);
      // (capitalize's first character is title-cased on its own, one unit; the rest, and lower and upper whole, by the host)
      assert.equal(caseStats.charLoopUnits - before, units, `${mode}, ${n}: units cased character by character`);
    }
  }
  // (the control: swapcase has no host way, so its whole string counts)
  const before = caseStats.charLoopUnits;
  mapCase("\u4e00".repeat(100), "swapcase");
  assert.equal(caseStats.charLoopUnits - before, 100, "the control counts its 100 units");
});

test("lowercasing, uppercasing and capitalizing a large string the host maps whole: CPython's result", () => {
  for (const mode of ["lower", "upper", "capitalize"]) {
    const code = `out = getattr("\\u4e00" * 21_500_000, "${mode}")()\nprint(len(out), ord(out[0]), ord(out[-1]))`;
    // (a crash guard, not the test: far above either way's need on any Node 24.x or 26.x)
    const got = execFileSync(process.execPath, ["--max-old-space-size=1024", join(__dirname, "..", "src", "cli.js"), "-c", code], { encoding: "utf8", timeout: 120000 });
    assert.equal(got, "21500000 19968 19968\n", mode);
  }
});

// (the third review: a string with a capital sigma was cased character by character, and with a large string held
// alongside, the heap ran out; now the host maps it at once and only its sigmas are checked, in place. The way it is
// cased is asserted directly, by caseStats (#13212): a heap cap that tells the two ways apart sat 32 MiB above the
// host's need on one Node 24.x and was crossed by the next one, so the cap below only guards against a crash)
test("a string with a final sigma is lowercased and capitalized by the host at once, never character by character (the third review, #13212)", () => {
  const before = caseStats.charLoopUnits;
  for (const n of [1, 100, 70_000]) {
    const s = "A\u03a3" + "\u4e00".repeat(n);
    assert.equal(mapCase(s, "lower"), "a\u03c2" + "\u4e00".repeat(n), `lower, ${n}`);
    assert.equal(mapCase(s, "capitalize"), "A\u03c2" + "\u4e00".repeat(n), `capitalize, ${n}`);
    // (a sigma inside a word, then a final one: each mended in place by the host's way too)
    assert.equal(mapCase("\u03a3\u03a3A" + "\u4e00".repeat(n), "lower"), "\u03c3\u03c3a" + "\u4e00".repeat(n), `lower, a leading sigma, ${n}`);
  }
  // (capitalize's first character is title-cased on its own, one unit each of the three times; nothing else)
  assert.equal(caseStats.charLoopUnits - before, 3, "only capitalize's first characters were cased character by character");
  // (the control: swapcase has no host way, so its whole string counts)
  mapCase("A\u03a3\u4e00", "swapcase");
  assert.equal(caseStats.charLoopUnits - before, 6, "the control counts its 3 units");
});

test("lowercasing and capitalizing a large string with a final sigma while another large string is held: CPython's result", () => {
  const held = 'retained = "y" * 180_000_000\ncheck = hash(retained)\n', text = '"A\\u03a3" + "\\u4e00" * 48_000_000';
  const show = "print(len(out), ord(out[0]), ord(out[1]), ord(out[-1]), len(retained), check == hash(retained))\nprint(\"continued\")";
  for (const [call, want] of [[`(${text}).lower()`, "48000002 97 962"], [`getattr(${text}, "capitalize")()`, "48000002 65 962"]]) {
    const code = `${held}out = ${call}\n${show}`;
    // (a crash guard, not the test: far above either way's need on any Node 24.x)
    const got = execFileSync(process.execPath, ["--max-old-space-size=1024", join(__dirname, "..", "src", "cli.js"), "-c", code], { encoding: "utf8", timeout: 120000 });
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
