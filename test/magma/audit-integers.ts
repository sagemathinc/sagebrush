// Differences found by giving the same small programs on integers, rationals and collections to Magma 2.18-5.
import { spawnSync } from "node:child_process";
import { test, assert, CLI, WALL } from "./_shared";

function session(rows: string[]) {
  const r = spawnSync(process.execPath, [CLI, "--magma"], { input: rows.join("\n") + "\n", encoding: "utf8", timeout: WALL(60000) });
  assert.equal(r.status, 0, r.error?.message ?? r.stderr);
  // what is printed, without the echoed input and its caret
  return r.stdout.split("\n").filter((l) => l.trim() && l.trim() !== "^" && !l.startsWith(">>"));
}

test("Append refuses a set, an indexed set and a multiset, and leaves them as they were", () => {
  const no = (type: string, arg = "RngIntElt") => ["Runtime error in 'Append': Bad argument types", `Argument types given: ${type}, ${arg}`];
  assert.deepEqual(session([
    "S := {1,4,7}; Append(~S,1); S;",
    "S := {}; Append(~S,5); S;",
    "S := {1,4,7}; Append(S,1);",
    "S := {@ 1,4 @}; Append(~S,2); S;",
    "S := {* 1,4 *}; Append(~S,2); S;",
    "S := {1/2}; Append(~S,1); S;",
    "S := {1..4}; Append(~S,9); S;",
    "T := <{1,2},3>; Append(~T[1],5); T;",
    "R := recformat<a>; r := rec<R | a := {1,2}>; Append(~r`a,5); r`a;",
    "A := AssociativeArray(); A[1] := {1,2}; Append(~A[1],5); A[1];",
    "S := [1,4]; Append(~S,2); S; L := [* 1 *]; Append(~L,{2}); L;",
  ]), [
    ...no("SetEnum[RngIntElt] ~"), "{ 1, 4, 7 }",
    ...no("SetEnum[Any] ~"), "{}",
    ...no("SetEnum[RngIntElt]"),
    ...no("SetIndx[RngIntElt] ~"), "{@ 1, 4 @}",
    ...no("SetMulti[RngIntElt] ~"), "{* 1, 4 *}",
    ...no("SetEnum[FldRatElt] ~"), "{ 1/2 }",
    ...no("SetEnum[RngIntElt] ~"), "{ 1 .. 4 }",
    ...no("SetEnum[RngIntElt] ~"), "<{ 1, 2 }, 3>",
    ...no("SetEnum[RngIntElt] ~"), "{ 1, 2 }",
    ...no("SetEnum[RngIntElt] ~"), "{ 1, 2 }",
    "[ 1, 4, 2 ]", "[* 1,", "    { 2 }", "*]",
  ]);
});

test("&cat takes sequences of strings or of sequences only, one element or none too", () => {
  const no = (type: string) => ["Runtime error in '&cat': Bad argument types", `Argument types given: ${type}`];
  assert.deepEqual(session([
    "&cat[7];", "&cat[1/2];", "&cat[true];", "&cat[7,8];", "&cat[<1,2>];", "&cat[{1}];", "&cat[1..3];", "&cat[Integers()|];", "&cat{[1,2]};", '&cat{"a","b"};',
    '&cat["ab"];', "&cat[[1,2]];", "&cat[[1],[]];", "&cat[];", "&cat[[1..3],[7]];", "S := [[1]]; Prune(~S); &cat S;",
  ]), [
    ...no("SeqEnum[RngIntElt]"), ...no("SeqEnum[FldRatElt]"), ...no("SeqEnum[BoolElt]"), ...no("SeqEnum[RngIntElt]"), ...no("SeqEnum[Tup]"),
    ...no("SeqEnum[SetEnum[RngIntElt]]"), ...no("SeqEnum[RngIntElt]"), ...no("SeqEnum[RngIntElt]"), ...no("SetEnum[SeqEnum[RngIntElt]]"), ...no("SetEnum[MonStgElt]"),
    "ab", "[ 1, 2 ]", "[ 1 ]", "[]", "[ 1, 2, 3, 7 ]", "[]",
  ]);
});

test("&cat of what Sagebrush doesn't have yet says so, and a program doesn't catch that", () => {
  const out = session(['C := Subgroups(Sym(3)); &cat[C];', 'try print &cat[C]; catch e "caught"; end try;', 'try x := &cat[1]; catch e "caught"; end try;',
    'try x := Modexp(6,-3,9); catch e "caught"; end try;', 'try x := Append({1},2); catch e "caught"; end try;']);
  assert.equal(out.join(" ").match(/not\s+supported yet/g)?.length, 2, out.join("\n"));
  assert.deepEqual(out.filter((l) => l === "caught").length, 3);
});

test("Modexp with a negative exponent says that the base has no inverse", () => {
  // (Magma 2.18-5 prints -1 for the base, whatever it is)
  assert.deepEqual(session(["Modexp(6,-3,9);", "Modexp(3,-3,10);"]), ["Runtime error in 'Modexp': The base 6 has no inverse modulo 9", "3"]);
});
