// Magma rows: an intrinsic given a function, a procedure or an intrinsic: only the few that print one, name its type,
// put it in a collection or order by it take it; the others say "Bad argument types". Each value is Magma 2.18-5's.
import { spawnSync } from "node:child_process";
import { test, assert, WALL, CLI } from "./_shared";

const rows = (list: [string, string][]) => {
  const src = list.map(([stmt]) => `${stmt}\n"--";`).join("\n") + '\n"end";\n';
  const r = spawnSync(process.execPath, [CLI, "--magma"], { input: src, encoding: "utf8", timeout: WALL(120000) });
  assert.equal(r.status, 0, r.stderr);
  const parts = r.stdout.split(/\n?^--\n/m);
  assert.equal(parts.length, list.length + 1, r.stdout);
  assert.equal(parts[list.length].trim(), "end");
  // (an error: its words, without the place shown before them)
  const said = (p: string) => p.replace(/^>> .*\n\s*\^\n/gm, "").replace(/\s+/g, " ").trim();
  list.forEach(([stmt, out], i) => assert.equal(said(parts[i]), out, stmt));
};

test("an intrinsic given a function says so, in the words of Magma", () => {
  rows([
    ["f := func<x|x>; p := procedure(x) end procedure; T := func<h,x|h(x)>;", ""],
    ["Discriminant(Discriminant);", "Runtime error in 'Discriminant': Bad argument types Argument types given: Intrinsic"],
    ["O := Max; Discriminant(O);", "Runtime error in 'Discriminant': Bad argument types Argument types given: Intrinsic"],
    ["Discriminant(p);", "Runtime error in 'Discriminant': Bad argument types Argument types given: UserProgram"],
    ["IsPrime(f);", "Runtime error in 'IsPrime': Bad argument types Argument types given: UserProgram"],
    ["Max(1,f);", "Runtime error in 'Max': Bad argument types Argument types given: RngIntElt, UserProgram"],
    ["Degree(f); ", "Runtime error in 'Degree': Bad argument types Argument types given: UserProgram"],
    ["Sqrt(Sqrt);", "Runtime error in 'Sqrt': Bad argument types Argument types given: Intrinsic"],
    ["IsZero(f);", "Runtime error in 'IsZero': Bad argument types Argument types given: UserProgram"],
    ["Numerator(f);", "Runtime error in 'Numerator': Bad argument types Argument types given: UserProgram"],
    ["Order(Max);", "Runtime error in 'Order': Bad argument types Argument types given: Intrinsic"],
    ["Discriminant(~f);", "Runtime error in 'Discriminant': Bad argument types Argument types given: UserProgram ~"],
    ["Sort(f,1);", "Runtime error in 'Sort': Bad argument types Argument types given: UserProgram, RngIntElt"],
    ["Insert([1],f,1);", "Runtime error in 'Insert': Bad argument types Argument types given: SeqEnum[RngIntElt], UserProgram, RngIntElt"],
    ["f[1];", "Runtime error in '[]': Bad argument types"],
    ["f[1,2];", "Runtime error in '[]': Bad argument types"],
    ["Append([1],f);", "Runtime error in 'Append': Cannot coerce element into the universe"],
    ["#Append([* 1 *],f); Sort([3,1,2],func<a,b|b-a>); Sprint(f); T(Factorial,4); T(Max,[1,2]);", "2 [ 3, 2, 1 ] (2, 3) function(x) ... end function 24 2 2"],
    ["Type(f); Type(p); Type(Max); Type(f) eq UserProgram; Type(Max) eq Intrinsic; Type(f) eq Type(Max); [Type(t) : t in <f,1,Max>];", "UserProgram UserProgram Intrinsic true true false [ UserProgram, RngIntElt, Intrinsic ]"],
    ["g := function(h) return Factorial(h); end function; g(5);", "120"],
    ["S := [1]; Append(~S,Max);", "Runtime error in 'Append': Cannot coerce element into the universe"],
    ["S; Type(Discriminant);", "[ 1 ] Intrinsic"],
  ]);
});
