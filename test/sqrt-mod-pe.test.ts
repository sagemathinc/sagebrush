import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";

// Z/nZ square roots modulo prime powers, p = 2 included (issue #2858): Mod(9, 3^7).is_square() was False and
// Mod(4, 2^25).sqrt() raised NotImplementedError. Every line is Sage 10.10's output for test/sqrt_mod_pe_cases.sage,
// which also checks each listed root set against trying all residues and squares random roots back; sqrt()'s
// own value is pinned where Sage's choice is known (odd prime powers, and n < 12167).
const TEST = __dirname + "/../../test/";
test("square roots modulo p^e (p = 2 included) and their composites match Sage, and sqrt() picks Sage's root modulo odd prime powers", () => {
  const out = execFileSync(process.execPath, [__dirname + "/../src/cli.js", "--sage", TEST + "sqrt_mod_pe_cases.sage"], { encoding: "utf8", timeout: 300000 });
  assert.deepEqual(out.trim().split("\n"), [
    "Mod(9, 2187): True sq=True all=[3, 726, 732, 1455, 1461, 2184]",
    "Mod(4, 33554432): True sq=True",
    "Mod(4, 15): True sq=True all=[2, 7, 8, 13]",
    "Mod(17, 1073741824): True sq=True",
    "Mod(0, 1099511627776): True sq=True",
    "Mod(18, 2187): False",
    "Mod(63, 19683): True sq=True all=[525, 6036, 7086, 12597, 13647, 19158]",
    "Mod(63, 6561): True sq=True all=[525, 1662, 2712, 3849, 4899, 6036]",
    "Mod(1, 8): True sq=True all=[1, 3, 5, 7]",
    "Mod(68, 1048576): True sq=True all=[111150, 150994, 373294, 413138, 635438, 675282, 897582, 937426]",
    "Mod(25, 128000): True sq=True all=40 [5, 2555, 10245]..[117755, 125445, 127995]",
    "Mod(567, 78594219): False",
    "Mod(2, 16807): True sq=True all=[4567, 12240]",
    "Mod(7, 19683): True sq=True all=[8573, 11110]",
    "Mod(50, 15625): False",
    "Mod(12, 1024): False",
    "Mod(16, 1024): True sq=True all=16 [4, 124, 132]..[892, 900, 1020]",
    "Mod(3, 1024): False",
    "Mod(5, 1024): False",
    "Mod(4352, 2097152): True sq=True all=64 [28304, 37232, 93840]..[2003312, 2059920, 2068848]",
    "Mod(0, 2187): True sq=True all=27 [0, 81, 162]..[1944, 2025, 2106]",
    "Mod(18, 21609): True sq=True all=[705, 6498, 7908, 13701, 15111, 20904]",
    "Mod(63, 98415): False",
    "Mod(63, 39366): True sq=True all=[525, 12597, 13647, 25719, 26769, 38841]",
    "Mod(9, 18446744073709551618): True sq=True",
    "Mod(4, 1000000000000000000000000000000): True sq=True",
    "Mod(1, 1606938044258990275541962092341162602522202993782792835301376): True sq=True",
    "Mod(1267650600228229401496703205376, 3213876088517980551083924184682325205044405987565585670602752): True sq=True",
    "Mod(63, 19683).sqrt() = 6036",
    "Mod(7, 19683).sqrt() = 8573",
    "Mod(9, 2187).sqrt() = 3",
    "Mod(1053, 2187).sqrt() = 99",
    "Mod(2268, 6561).sqrt() = 234",
    "Mod(2, 16807).sqrt() = 4567",
    "Mod(19, 15625).sqrt() = 3262",
    "Mod(11, 125).sqrt() = 56",
    "Mod(65255706, 129140163).sqrt() = 21007674",
    "Mod(3855373337214, 7625597484987).sqrt() = 3391069359420",
    "Mod(9697734, 14348907).sqrt() = 2792823",
    "Mod(1941860823478336271, 3909821048582988049).sqrt() = 34308505767837623",
    "Mod(68337104550196859884, 112455406951957393129).sqrt() = 45645508741124452940",
    "Mod(33430065174761393348645903, 41753905413413116367045797).sqrt() = 10671662934599367186081401",
    "Mod(68, 8192).sqrt() = 558",
    "Mod(63, 4374).sqrt() = 525",
    "Mod(4, 15).sqrt() = 2",
    "Mod(0, 1953125).sqrt() = 0",
    "True 1 True",
    "False []",
    "nonsquare 2 mod 33554432: NotImplementedError: Finding all square roots in extensions is not implemented; try extend=False to find only roots in the base ring Zmod(n).; extend=False: []",
    "nonsquare 2 mod 19683: NotImplementedError: Finding all square roots in extensions is not implemented; try extend=False to find only roots in the base ring Zmod(n).; extend=False: []",
    "nonsquare 3 mod 8192: []; extend=False: []",
    "nonsquare 3 mod 8: []; extend=False: []",
    "nonsquare 2 mod 15: []; extend=False: []",
    "nonsquare 3 mod 2187: []; extend=False: []",
    "nonsquare 2 mod 101: []; extend=False: []",
    "nonsquare 3 mod 103: NotImplementedError: Finding all square roots in extensions is not implemented; try extend=False to find only roots in the base ring Zmod(n).; extend=False: []",
    "nonsquare 5 mod 9973: []; extend=False: []",
    "nonsquare 5 mod 10007: NotImplementedError: Finding all square roots in extensions is not implemented; try extend=False to find only roots in the base ring Zmod(n).; extend=False: []",
    "nonsquare 11 mod 10009: NotImplementedError: Finding all square roots in extensions is not implemented; try extend=False to find only roots in the base ring Zmod(n).; extend=False: []",
    "nonsquare 2 mod 10201: NotImplementedError: Finding all square roots in extensions is not implemented; try extend=False to find only roots in the base ring Zmod(n).; extend=False: []",
    "nonsquare 3 mod 46337: NotImplementedError: Finding all square roots in extensions is not implemented; try extend=False to find only roots in the base ring Zmod(n).; extend=False: []",
    "nonsquare 2 mod 46343: NotImplementedError: Finding all square roots in extensions is not implemented; try extend=False to find only roots in the base ring Zmod(n).; extend=False: []",
    "nonsquare 2 mod 46353: NotImplementedError: Finding all square roots in extensions is not implemented; try extend=False to find only roots in the base ring Zmod(n).; extend=False: []",
    "exhaustive n < 160: 0 mismatches",
    "random squares: 0 failures",
  ]);
});

// The documented deviation (design/sage-deviations.md, "Square roots modulo n"): Sage 10.10 gives 1826622064, 13647
// and 6498 for the first three, which square back as well; it doesn't cap the list, and raises for some moduli like the last.
test("sqrt() modulo a power of 2 or a composite n >= 12167 returns the least root (a documented deviation)", () => {
  const out = execFileSync(process.execPath, [__dirname + "/../src/cli.js", "--sage", TEST + "sqrt_mod_choice_cases.sage"], { encoding: "utf8", timeout: 120000 });
  assert.deepEqual(out.trim().split("\n"), [
    "Mod(3295473920, 4294967296).sqrt() = 52426128, squares back: True",
    "Mod(63, 39366).sqrt() = 525, squares back: True",
    "Mod(18, 21609).sqrt() = 705, squares back: True",
    "refused: listing the 1073741824 square roots of ",
    "False []",
  ]);
});
