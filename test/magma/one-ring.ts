// The elements of a collection are of one ring once it is made, also beside a complex number; what is chosen from it stays
// over that ring, and what is looked up goes into it first (#27302, #27312).  The answers are Magma 2.18-5's.
import { spawnSync } from "node:child_process";
import { test, assert, WALL, CLI } from "./_shared";

test("a collection keeps the ring its elements met in: complex and real numbers beside fractions, filtered, joined, looked up", () => {
  const r = spawnSync(process.execPath, [CLI, "--magma"], { input: [
    "C<i> := ComplexField(10); D := ComplexField(20); R := RealField(5);",
    "S := [<3/2,1>,<3,2>,<1+i,9>]; T := [t : t in S | t[2] ne 9]; <3.0,2> in T; <3,2> in T; <3/2,1> in T; Universe(T); T;",
    "S := {<0.25,9>,<3/2,1>}; <3/2,1> in S; <1/3,1> in S;",
    "S := {[0.25,1],[1/3,2]}; [1/3,2] in S; S := {{0.25},{1/3}}; {1/3} in S; <1/3,2> in {<Sqrt(2.0),1>} join {<1/3,2>};",
    "T := Exclude([<1/3,1>,<i,2>],<i,2>); <1/3,1> in T; <0.5,1> in T; T;",
    "S := [<C!1,2>,<1/2,2>]; Remove(~S,1); <0.5,2> in S;",
    "Universe([<C!1>,<D!1>]); Universe([<R!1>,<C!1>]); [<1/2,1>] cat [<i,1>]; [D!1/3] cat [i]; [<i>] cat [<R!1>];",
    "[<s>,<i>] where s is QuadraticField(2).1;",
    "[C| 0, 1, -1, i, -i, 1+i, 1-i, -1/2-i/3, 10^20*i]; <i,1>; Parent(C!1+D!1); D!(C!1/3); C!1+R!1;",
  ].join("\n") + "\n", encoding: "utf8", timeout: WALL(60000) });
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.stdout, [
    "true",
    "true",
    "true",
    "Cartesian Product<Complex field of precision 10, Integer Ring>",
    "[ <1.500000000, 1>, <3.000000000, 2> ]",
    "true",
    "false",
    "true",
    "true",
    "true",
    "true",
    "false",
    "[ <0.3333333333, 1> ]",
    "true",
    "Cartesian Product<Complex field of precision 10>",
    "Cartesian Product<Complex field of precision 5>",
    "[ <0.5000000000, 1>, <1.000000000*i, 1> ]",
    "[ 0.3333333333, 1.000000000*i ]",
    "[ <1.0000*$.1>, <1.0000> ]",
    "",
    ">> [<s>,<i>] where s is QuadraticField(2).1;",
    "   ^",
    "Runtime error in [ ... ]: No valid universe containing all elements",
    "",
    "[ 0.0000000000, 1.000000000, -1.000000000, 1.000000000*i, -1.000000000*i, ",
    "1.000000000 + 1.000000000*i, 1.000000000 - 1.000000000*i, -0.5000000000 - ",
    "0.3333333333*i, 1.000000000E20*i ]",
    "<1.000000000*i, 1>",
    "Complex field of precision 10",
    "0.33333333334303461015",
    "2.0000",
  ].join("\n") + "\n");
});

test("a real or complex number among rings that are themselves the elements is refused, among numbers of a ring it is false", () => {
  const r = spawnSync(process.execPath, [CLI, "--magma"], { input: [
    "1.5 in [Rationals()];",
    "1.5 notin [Rationals()];",
    "1.5 in {PolynomialRing(Rationals())};",
    "C<i> := ComplexField(); i in [Integers()];",
    "[1.5] in [[Rationals()]];",
    "1.5 in [Rationals()|1/2]; 1.5 in [Rationals()|]; i in [Integers()|1]; <1.5,1> in [<1/2,1>];",
  ].join("\n") + "\n", encoding: "utf8", timeout: WALL(60000) });
  assert.equal(r.stdout, [
    "",
    ">> 1.5 in [Rationals()];",
    "       ^",
    "Runtime error in 'in': No valid universe containing all elements",
    "",
    "",
    ">> 1.5 notin [Rationals()];",
    "       ^",
    "Runtime error in 'notin': No valid universe containing all elements",
    "",
    "",
    ">> 1.5 in {PolynomialRing(Rationals())};",
    "          ^",
    "Runtime error in { ... }: Invalid set universe (no hashing algorithm)",
    "",
    "",
    ">> C<i> := ComplexField(); i in [Integers()];",
    "                             ^",
    "Runtime error in 'in': No valid universe containing all elements",
    "",
    "",
    ">> [1.5] in [[Rationals()]];",
    "         ^",
    "Runtime error in 'in': No valid universe containing all elements",
    "",
    "false",
    "false",
    "false",
    "false",
    "",
  ].join("\n"));
});
