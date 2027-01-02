import { spawnSync } from "node:child_process";
import { test, assert, CLI, WALL } from "./_shared";

function session(input: string): string {
  const r = spawnSync(process.execPath, [CLI, "--magma"], { input, encoding: "utf8", timeout: WALL(60000) });
  assert.equal(r.status, 0, r.stderr);
  return r.stdout;
}

test("sequence positions, representatives, universes and words over a set", () => {
  const input = `
a := [15,8,3,12]; b := a;
assert Rotate(a,2) eq [3,12,15,8];
Rotate(~a,6); assert a eq [3,12,15,8] and b eq [15,8,3,12];
Rotate(~a,2); assert a eq b;
assert Rotate([],5) eq [];
assert Rotate([10..13],0) eq [10..13];
Undefine(~a,3); assert #a eq 4 and not IsComplete(a);
Undefine(~a,4); assert a eq [15,8] and IsComplete(a);
Undefine(~a,9); assert a eq [15,8] and #b eq 4;
c := [8..11]; Undefine(~c,2); assert c[3] eq 10 and not IsComplete(c);
d := [2/7]; Undefine(~d,1); assert #d eq 0 and Universe(d) eq Rationals();
assert IsComplete([]) and IsComplete([1..10^20]);
assert IsNull([]) and not IsNull({@ 3 @});
assert IsDisjoint({11,2},{5,4}) and not IsDisjoint({@ 2,5 @},{@ 9,5 @});
A := {5,11,19}; B := A; ExtractRep(~A,~x);
assert x in B and x notin A and Include(A,x) eq B;
ExtractRep(~A,~x); assert #A eq 1 and #B eq 3 and x notin A;
J := {@ 15,3,7 @}; assert Isetseq(J) eq [15,3,7] and IndexedSetToSequence(J) eq Isetseq(J);
assert Isetseq(SetToIndexedSet({7,2,5})) eq [2,5,7];
assert Isetseq(SetToIndexedSet(J)) eq Isetseq(J);
M := SequenceToMultiset([8,5,8,8]); assert #M eq 4 and Multiplicity(M,8) eq 3;
assert MultisetToSet(M) eq {5,8} and #SetToMultiset(J) eq #J;
L := Seqlist(b); assert #L eq 4 and L[2] eq 8;
q := ChangeUniverse(b,Rationals()); assert Universe(q) eq Rationals() and Universe(b) eq Integers();
ok, r := CanChangeUniverse({3,8},Rationals()); assert ok and Universe(r) eq Rationals();
assert not CanChangeUniverse([false,true],Rationals());
p := Partition([8,2,7],1); assert #p eq 3 and p[3] eq [7];
assert IsSubsequence(b,b);
W := Subsequences({8,9},3); assert #W eq 8 and [9,8,9] in W and [8,8,8] in W;
assert #Subsequences({7},5) eq 1;
print "checked";
`;
  assert.equal(session(input), "checked\n");
});

test("bad inputs and incorrect references leave the original values intact", () => {
  const input = `
A := {8,9}; s := [8,9]; x := 7; E := {};
ExtractRep(~A);
ExtractRep(A,~x);
ExtractRep(~A,x);
ExtractRep(~A,~x,~y);
ExtractRep(~unsetSet,~x);
ExtractRep(~s,~x);
ExtractRep(~E,~x);
Rotate(~s,3/2);
Undefine(~s,0);
Undefine(~A,1);
ChangeUniverse(~s,3);
Partition([],1);
IsDisjoint(s,s);
Isetseq(A);
IndexedSetToSequence(A);
SetToIndexedSet(s);
SequenceToMultiset(A);
SetToMultiset(x);
MultisetToSet(A);
IsNull(x);
IsComplete(A);
IsSubsequence(A,A);
Subsequences(A,-1);
Seqlist(A);
CanChangeUniverse(x,Rationals());
A; s; x; E;
`;
  const out = session(input);
  const names = [...out.matchAll(/^Runtime error in '([A-Za-z]+)'/gm)].map(m => m[1]);
  assert.deepEqual(names, [...input.matchAll(/^([A-Za-z]+)\(/gm)].map(m => m[1]), out);
  assert.ok(out.endsWith("{ 8, 9 }\n[ 8, 9 ]\n7\n{}\n"), out);
});

test("a gap in universe conversion escapes catch while an invalid index is caught", () => {
  const input = `
s := [11,13];
try Undefine(~s,0); catch e print "caught index"; end try;
try ChangeUniverse(~s,GF(7)); catch e print "caught conversion"; end try;
s;
`;
  const out = session(input);
  assert.match(out, /^caught index\n/);
  assert.match(out, /Runtime error in 'ChangeUniverse': .*not supported yet/);
  assert.doesNotMatch(out, /^caught conversion$/m);
  assert.ok(out.endsWith("[ 11, 13 ]\n"));
});

test("signed rotations, copies with holes, blocks and sequence lengths", () => {
  const input = `
a := [13,9,0,15,12,11]; b := Rotate(a,8);
assert b eq [12,11,13,9,0,15] and Rotate(b,-2) eq a;
Rotate(~b,-7); assert b eq Rotate(a,1);
assert Rotate([21..25],-2) eq [23,24,25,21,22];
h := Undefine(a,3); assert not IsComplete(h) and h[4] eq a[4] and IsComplete(a);
assert Undefine(h,6)[5] eq 12 and #h eq 6;
blocks := Partition(a,3); assert #blocks eq 2 and blocks[1] cat blocks[2] eq a;
assert Partition([11..16],2)[2] eq [13,14];
assert not IsSubsequence(a,[15,12,11]);
assert IsSubsequence([1..10^20],[1..10^20]) and not IsSubsequence([1..10^20],[1..15]);
assert not IsNull([Integers()|]) and not IsNull({Integers()|}) and IsNull({* *});
assert #Subsequences({7,12,19},0) eq 1 and [] in Subsequences({7,12,19},0);
assert not CanChangeUniverse([7,5/4],Integers());
ChangeUniverse(~a,Rationals()); assert Universe(a) eq Rationals();
assert Multiplicity(SetToMultiset([9,8,9,9]),9) eq 3;
print "checked";
`;
  assert.equal(session(input), "checked\n");
});

test("catch distinguishes invalid sequence operations from gaps in coverage", () => {
  const input = `
s := [12,9,18]; Undefine(~s,1);
try Rotate(s,1); catch e print "rotation"; end try;
try Seqlist(s); catch e print "list"; end try;
try Partition([11..17],3); catch e print "uneven"; end try;
try Partition([11..13],4); catch e print "size"; end try;
try IsDisjoint({@ 8 @},{7}); catch e print "mixed"; end try;
try ExtractRep({7,11}); catch e print "value"; end try;
try Subsequences([14,16],1); catch e print "alphabet"; end try;
try Partition([4,6,8],[1,2]); catch e print "caught gap"; end try;
try SetToMultiset({* 8,8,6 *}); catch e print "caught gap"; end try;
`;
  const out = session(input);
  assert.ok(out.startsWith("rotation\nlist\nuneven\nsize\nmixed\nvalue\nalphabet\n"), out);
  assert.doesNotMatch(out, /^caught gap$/m);
  assert.match(out, /Runtime error in 'Partition': .*not supported yet/);
  assert.match(out, /Runtime error in 'SetToMultiset': .*not supported yet/);
});

test("uncertain sequence comparisons and unknown universes escape catch", () => {
  const input = `
assert IsNull({}) and not IsNull([Rationals() | ]);
assert not IsNull(Undefine(["pear"],1)) and not IsNull(Undefine([false],1));
try IsNull({"a"} meet {}); catch e print "caught"; end try;
try IsNull({} diff {"a"}); catch e print "caught"; end try;
try IsSubsequence([23,6],[6,23]); catch e print "caught"; end try;
try IsSubsequence([15],[4,15,10]); catch e print "caught"; end try;
try IsSubsequence([1,3],[1..10^20]); catch e print "caught"; end try;
`;
  const out = session(input);
  const gaps = [...out.matchAll(/^Runtime error in '(\w+)': .*not supported yet/gm)].map(m => m[1]);
  assert.deepEqual(gaps, ["IsNull", "IsNull", "IsSubsequence", "IsSubsequence", "IsSubsequence"], out);
  assert.doesNotMatch(out, /^(caught|true|false|Runtime error in assert.*)$/m);
});
