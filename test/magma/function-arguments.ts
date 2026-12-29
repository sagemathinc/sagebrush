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

test("a function by reference, through a forward declaration, and beside a collection that takes none", () => {
  rows([
    ["f := func<x|x+1>; Type(~f); f(2);", "Runtime error in 'Type': Bad argument types Argument types given: UserProgram ~ 3"],
    ["p := procedure(x) end procedure; Type(~p); g := Max; Type(~g); g(1,2);", "Runtime error in 'Type': Bad argument types Argument types given: UserProgram ~ Runtime error in 'Type': Bad argument types Argument types given: Intrinsic ~ 2"],
    ["L := [*1*]; Append(L,~f); f(2);", "Runtime error in 'Append': Bad argument types Argument types given: List, UserProgram ~ 3"],
    ["Sprint(~f); f(2);", "Runtime error in 'Sprint': Bad argument types Argument types given: UserProgram ~ 3"],
    ["Parent(~f); f(2);", "Runtime error in 'Parent': Bad argument types Argument types given: UserProgram ~ 3"],
    ["Error(~f); f(2);", "Runtime error in 'Error': Bad argument types Argument types given: UserProgram ~ 3"],
    ["Index([1],~f); f(2);", "Runtime error in 'Index': Bad argument types Argument types given: SeqEnum[RngIntElt], UserProgram ~ 3"],
    ["Position([*1*],~f); f(2);", "Runtime error in 'Position': Bad argument types Argument types given: List, UserProgram ~ 3"],
    ["Include([1],~f); f(2);", "Runtime error in 'Include': Bad argument types Argument types given: SeqEnum[RngIntElt], UserProgram ~ 3"],
    ["Exclude([1],~f); f(2);", "Runtime error in 'Exclude': Bad argument types Argument types given: SeqEnum[RngIntElt], UserProgram ~ 3"],
    ["Insert([1],1,~f); f(2);", "Runtime error in 'Insert': Bad argument types Argument types given: SeqEnum[RngIntElt], RngIntElt, UserProgram ~ 3"],
    ["Insert([*1*],1,~f); f(2);", "Runtime error in 'Insert': Bad argument types Argument types given: List, RngIntElt, UserProgram ~ 3"],
    ["Sort([1],~f); f(2);", "Runtime error in 'Sort': Bad argument types Argument types given: SeqEnum[RngIntElt], UserProgram ~ 3"],
    ["forward h; get := func<|h>; h := func<x|x+10>; u := get(); Type(u);", "UserProgram"],
    ["u[1];", "Runtime error in '[]': Bad argument types"],
    ["IsZero(u);", "Runtime error in 'IsZero': Bad argument types Argument types given: UserProgram"],
    ["Discriminant(u);", "Runtime error in 'Discriminant': Bad argument types Argument types given: UserProgram"],
    ["u(1);", "11"],
    ["forward k; k := func<x|x+10>; Type(k); k[1];", "UserProgram Runtime error in '[]': Bad argument types"],
    ["IsZero(k);", "Runtime error in 'IsZero': Bad argument types Argument types given: UserProgram"],
    ["Discriminant(k);", "Runtime error in 'Discriminant': Bad argument types Argument types given: UserProgram"],
    ["try y := jInvariant(Max); catch e print e`Object; end try;", "Runtime error in 'jInvariant': Bad argument types Argument types given: Intrinsic"],
    ["aInvariants(Max);", "Runtime error in 'aInvariants': Bad argument types Argument types given: Intrinsic"],
    ["qExpansion(Max);", "Runtime error in 'qExpansion': Bad argument types Argument types given: Intrinsic"],
    ["qExpansion(f,3);", "Runtime error in 'qExpansion': Bad argument types Argument types given: UserProgram, RngIntElt"],
    ["aInvariants(f);", "Runtime error in 'aInvariants': Bad argument types Argument types given: UserProgram"],
    ["jInvariant(f,f);", "Runtime error in 'jInvariant': Bad argument types Argument types given: UserProgram, UserProgram"],
    ["aInvariants([1,2]);", "Runtime error in 'aInvariants': Bad argument types Argument types given: SeqEnum[RngIntElt]"],
    ["Sort(<3,1,2>,func<a,b|a-b>);", "Runtime error in 'Sort': Bad argument types Argument types given: Tup, UserProgram"],
    ["Sort([*3,1,2*],func<a,b|a-b>);", "Runtime error in 'Sort': Bad argument types Argument types given: List, UserProgram"],
    ["Sort(1,func<a,b|a-b>);", "Runtime error in 'Sort': Bad argument types Argument types given: RngIntElt, UserProgram"],
    ["Sort(\"ab\",func<a,b|a-b>);", "Runtime error in 'Sort': Bad argument types Argument types given: MonStgElt, UserProgram"],
    ["Sort({3,1},func<a,b|a-b>);", "Runtime error in 'Sort': Bad argument types Argument types given: SetEnum[RngIntElt], UserProgram"],
    ["Sort({@3,1@},func<a,b|a-b>);", "{@ 1, 3 @}"],
    ["Sort([3..1 by -1],func<a,b|a-b>);", "[ 1, 2, 3 ] (1, 3)"],
    ["Sort([3,1,2],Max);", "Runtime error in 'Sort': Bad argument types Argument types given: SeqEnum[RngIntElt], Intrinsic"],
    ["Append(1,f);", "Runtime error in 'Append': Bad argument types Argument types given: RngIntElt, UserProgram"],
    ["Append({1},f);", "Runtime error in 'Append': Bad argument types Argument types given: SetEnum[RngIntElt], UserProgram"],
    ["Append(<1>,f);", "<1, function(x) ... end function>"],
    ["Append(\"a\",f);", "Runtime error in 'Append': Bad argument types Argument types given: MonStgElt, UserProgram"],
    ["Include(1,f);", "Runtime error in 'Include': Bad argument types Argument types given: RngIntElt, UserProgram"],
    ["Include([*1*],f);", "Runtime error in 'Include': Bad argument types Argument types given: List, UserProgram"],
    ["Include({1},f);", "Runtime error in 'Include': Illegal coercion"],
    ["Exclude(1,f);", "Runtime error in 'Exclude': Bad argument types Argument types given: RngIntElt, UserProgram"],
    ["Exclude({1},f);", "Runtime error in 'Exclude': Illegal coercion"],
    ["Exclude([*1*],f);", "Runtime error in 'Exclude': Bad argument types Argument types given: List, UserProgram"],
    ["Exclude([1],f);", "Runtime error in 'Exclude': Cannot lift element into sequence"],
    ["Index(1,f);", "Runtime error in 'Index': Bad argument types Argument types given: RngIntElt, UserProgram"],
    ["Index({@1@},f);", "Runtime error in 'Index': Illegal coercion"],
    ["Index([*1,f*],f);", "2"],
    ["Index(\"a\",f);", "Runtime error in 'Index': Bad argument types Argument types given: MonStgElt, UserProgram"],
    ["Position([1],f);", "Runtime error in 'Position': Cannot coerce element into the universe"],
    ["Insert([*1*],1,f);", "[* function(x) ... end function, 1 *]"],
    ["Insert(1,1,f);", "Runtime error in 'Insert': Bad argument types Argument types given: RngIntElt, RngIntElt, UserProgram"],
    ["Insert(<1>,1,f);", "Runtime error in 'Insert': Bad argument types Argument types given: Tup, RngIntElt, UserProgram"],
    ["Insert(\"a\",1,f);", "Runtime error in 'Insert': Bad argument types Argument types given: MonStgElt, RngIntElt, UserProgram"],
    ["S:=[3,1,2]; Sort(~S,func<a,b|a-b>); S;", "[ 1, 2, 3 ]"],
    ["T:=<3,1,2>; Sort(~T,func<a,b|a-b>); T;", "Runtime error in 'Sort': Bad argument types Argument types given: Tup ~, UserProgram <3, 1, 2>"],
    ["T:=<3,1,2>; Append(~T,f); #T;", "4"],
    ["T:=5; Append(~T,f); T;", "Runtime error in 'Append': Bad argument types Argument types given: RngIntElt ~, UserProgram 5"],
    ["Sprintf(1,f);", "Runtime error in 'Sprintf': Argument 1 should be a format string"],
    ["Type(f,1);", "Runtime error in 'Type': Bad argument types Argument types given: UserProgram, RngIntElt"],
    ["ISA(UserProgram,UserProgram); ISA(Intrinsic,Intrinsic); ISA(UserProgram,Intrinsic); ISA(Type(f),Any);", "true true false true"],
    ["Set([1],f);", "Runtime error in 'Set': Bad argument types Argument types given: SeqEnum[RngIntElt], UserProgram"],
    ["IsZero(~f); f(2);", "Runtime error in 'IsZero': Bad argument types Argument types given: UserProgram ~ 3"],
  ]);
});

test("lists take any value; the curve and form intrinsics refuse what is neither", () => {
  rows([
    ["f := func<x|x+1>;", ""],
    ["jInvariant(\"a\");", "Runtime error in 'jInvariant': Bad argument types Argument types given: MonStgElt"],
    ["aInvariants(5);", "Runtime error in 'aInvariants': Bad argument types Argument types given: RngIntElt"],
    ["aInvariants(\"a\");", "Runtime error in 'aInvariants': Bad argument types Argument types given: MonStgElt"],
    ["qExpansion(5);", "Runtime error in 'qExpansion': Bad argument types Argument types given: RngIntElt"],
    ["qExpansion([1]);", "Runtime error in 'qExpansion': Bad argument types Argument types given: SeqEnum[RngIntElt]"],
    ["qExpansion(5,6);", "Runtime error in 'qExpansion': Bad argument types Argument types given: RngIntElt, RngIntElt"],
    ["qExpansion(\"a\");", "Runtime error in 'qExpansion': Bad argument types Argument types given: MonStgElt"],
    ["aInvariants(true);", "Runtime error in 'aInvariants': Bad argument types Argument types given: BoolElt"],
    ["E:=EllipticCurve([1,2]); aInvariants(E); jInvariant(E);", "[ 0, 0, 0, 1, 2 ] 432/7"],
    ["f:=func<x|x>; L:=[*1,\"a\",f*]; Index(L,\"a\"); Index(L,2); Index(L,f); Position(L,1);", "2 0 3 1"],
    ["Insert(L,2,[1]); Insert([*1,\"a\"*],1,7); Insert([**],1,3); #Insert([*1*],3,2);", "[* 1, [ 1 ], a, function(x) ... end function *] [* 7, 1, a *] [* 3 *] Runtime error in 'Insert': Index out of range"],
    ["#Insert([*1*],2,f);", "2"],
    ["Insert(~L,1,\"b\"); #L; L[1];", "4 b"],
    ["Append([*1*],f); Append(<1>,f);", "[* 1, function(x) ... end function *] <1, function(x) ... end function>"],
    ["F:=Factorization(12); Sort(F,func<a,b|b[1]-a[1]>);", "[ <3, 1>, <2, 2> ] (1, 2)"],
    ["Sort([1..3],func<a,b|b-a>); Sort({@1,2@},func<a,b|b-a>);", "[ 3, 2, 1 ] (1, 3) {@ 2, 1 @}"],
    ["S:={@1,2@}; Sort(~S,func<a,b|b-a>); S;", "{@ 2, 1 @}"],
    ["Insert([1],1,1); Insert([1],5,1);", "[ 1, 1 ] [ 1, undef, undef, undef, 1 ]"],
    ["Include({@1@},f);", "Runtime error in 'Include': Illegal coercion"],
    ["Index({1},f);", "Runtime error in 'Index': Bad argument types Argument types given: SetEnum[RngIntElt], UserProgram"],
    ["Index(<1>,f);", "Runtime error in 'Index': Bad argument types Argument types given: Tup, UserProgram"],
    ["Position(\"a\",f);", "Runtime error in 'Position': Bad argument types Argument types given: MonStgElt, UserProgram"],
    ["Append([],f);", "[ function(x) ... end function ]"],
    ["#Include({},1);", "1"],
    ["Exclude([1,2],1);", "[ 2 ]"],
    ["f:=func<x|x+1>; E1:=[*f,Max*]; Type(E1[2]); E1[1](3);", "Intrinsic 4"],
    ["IsPrime(~f); f(2);", "Runtime error in 'IsPrime': Bad argument types Argument types given: UserProgram ~ 3"],
    ["Max(1,~f); f(2);", "Runtime error in 'Max': Bad argument types Argument types given: RngIntElt, UserProgram ~ 3"],
    ["x:=[3,1]; Sort(~x); x; Append(~x,5); x; Include(~x,7); x; Exclude(~x,7); x; Reverse(~x); x; Insert(~x,1,0); x;", "[ 1, 3 ] [ 1, 3, 5 ] [ 1, 3, 5, 7 ] [ 1, 3, 5 ] [ 5, 3, 1 ] [ 0, 5, 3, 1 ]"],
  ]);
});

test("an argument by reference that the intrinsic doesn't change is refused, and its variable keeps its value", () => {
  const bad = (name: string, types: string, after: string) => `Runtime error in '${name}': Bad argument types Argument types given: ${types} ${after}`;
  rows([
    ["f:=func<x|x>; L:=[*1,f*]; try Index(~L,f); catch e print \"caught\"; end try; #L;", "caught 2"],
    ["Index(~L,f); #L;", bad("Index", "List ~, UserProgram", "2")],
    ["Position(~L,f); #L;", bad("Position", "List ~, UserProgram", "2")],
    ["Index(~L,1); #L;", bad("Index", "List ~, RngIntElt", "2")],
    ["L:=[*1*]; x:=\"a\"; try Insert(L,1,~x); catch e print \"caught\"; end try; x;", "caught a"],
    ["Insert(L,1,~x); x;", bad("Insert", "List, RngIntElt, MonStgElt ~", "a")],
    ["i:=1; Insert(L,~i,f); i;", bad("Insert", "List, RngIntElt ~, UserProgram", "1")],
    ["Insert(~L,1,~x); L; x;", bad("Insert", "List ~, RngIntElt, MonStgElt ~", "[* 1 *] a")],
    ["S:=[1,2]; Index(~S,1); S;", bad("Index", "SeqEnum[RngIntElt] ~, RngIntElt", "[ 1, 2 ]")],
    ["y:=2; Include(S,~y); y;", bad("Include", "SeqEnum[RngIntElt], RngIntElt ~", "2")],
    ["Append(S,~y); y;", bad("Append", "SeqEnum[RngIntElt], RngIntElt ~", "2")],
    ["Max(~S); S;", bad("Max", "SeqEnum[RngIntElt] ~", "[ 1, 2 ]")],
    ["Setseq(~S); S;", bad("Setseq", "SeqEnum[RngIntElt] ~", "[ 1, 2 ]")],
    ["n:=5; Factorization(~n); n;", bad("Factorization", "RngIntElt ~", "5")],
    ["Sprint(~n); n;", bad("Sprint", "RngIntElt ~", "5")],
    ["g:=func<a,b|a-b>; Sort(S,~g); Type(g);", bad("Sort", "SeqEnum[RngIntElt], UserProgram ~", "UserProgram")],
    ["A:=Matrix(2,2,[1,2,3,4]); Determinant(~A); A[1,1];", bad("Determinant", "AlgMatElt[RngInt] ~", "1")],
    ["S:=[3,1,2]; Sort(~S); S; Sort(~S,func<a,b|b-a>); S; Reverse(~S); S; Remove(~S,1); S;", "[ 1, 2, 3 ] [ 3, 2, 1 ] [ 1, 2, 3 ] [ 2, 3 ]"],
    ["L:=[*1,2*]; Append(~L,f); #L; Insert(~L,1,\"a\"); #L; L[1];", "3 4 a"],
    ["qExpansion(5,12);", "Runtime error in 'qExpansion': Bad argument types Argument types given: RngIntElt, RngIntElt"],
  ]);
});

test("InsertBlock changes its first argument by reference, and that one alone", () => {
  rows([
    ["M := ZeroMatrix(Integers(),2,2); K := M; InsertBlock(~M,Matrix(1,[9]),1,1); M; K;", "[9 0] [0 0] [0 0] [0 0]"],
    ["S := [M]; InsertBlock(~S[1],Matrix(1,[7]),2,2); S[1]; M;", "[9 0] [0 7] [9 0] [0 0]"],
    ["P := ZeroMatrix(GF(5),2,2); InsertBlock(~P,Matrix(GF(5),1,[3]),1,2); P;", "[0 3] [0 0]"],
    ["procedure q(~A) InsertBlock(~A,Matrix(1,[8]),1,1); end procedure; q(~M); M; InsertBlock(M,Matrix(1,[5]),2,1); M;", "[8 0] [0 0] [8 0] [5 0] [8 0] [0 0]"],
    ["B := Matrix(1,[4]); InsertBlock(M,~B,1,1); B;", "Runtime error in 'InsertBlock': Bad argument types Argument types given: AlgMatElt[RngInt], AlgMatElt[RngInt] ~, RngIntElt, RngIntElt [4]"],
    ["InsertBlock(~M,~B,1,1); M;", "Runtime error in 'InsertBlock': Bad argument types Argument types given: AlgMatElt[RngInt] ~, AlgMatElt[RngInt] ~, RngIntElt, RngIntElt [8 0] [0 0]"],
  ]);
});

test("references and functions given to the intrinsics that change several arguments, and to those of curves", () => {
  rows([
    ["f:=func<a,b|a-b>; S:=[3,1,2]; Sort(~S,~f); S; Type(f);", "[ 1, 2, 3 ] GrpPermElt"],
    ["S:=[3,1,2]; T:=[\"c\",\"a\",\"b\"]; ParallelSort(~S,~T); S; T;", "[ 1, 2, 3 ] [ a, b, c ]"],
    ["A:=Matrix(2,2,[1,2,3,4]); SwapRows(~A,1,2); A; AddRow(~A,1,1,2); A[2,1]; RemoveRow(~A,1); Nrows(A);", "[3 4] [1 2] 4 1"],
    ["x:=1; SwapRows(~A,~x,1); x;", "Runtime error in 'SwapRows': Bad argument types Argument types given: ModMatRngElt[RngInt] ~, RngIntElt ~, RngIntElt 1"],
    ["E:=EllipticCurve([GF(7)|1,3]); P:=E![4,1]; Order(~P); P;", "Runtime error in 'Order': Bad argument types Argument types given: PtEll[FldFin] ~ (4 : 1 : 1)"],
    ["Order(P,func<x|x>);", "Runtime error in 'Order': Bad argument types Argument types given: PtEll[FldFin], UserProgram"],
    ["Points(~E); jInvariant(~E); #E;", "Runtime error in 'Points': Bad argument types Argument types given: CrvEll[FldFin] ~ Runtime error in 'jInvariant': Bad argument types Argument types given: CrvEll[FldFin] ~ 6"],
    ["aInvariants(E,func<x|x>);", "Runtime error in 'aInvariants': Bad argument types Argument types given: CrvEll[FldFin], UserProgram"],
    ["aInvariants(P);", "Runtime error in 'aInvariants': Bad argument types Argument types given: PtEll[FldFin]"],
    ["aInvariants(Sym(3));", "Runtime error in 'aInvariants': Bad argument types Argument types given: GrpPerm"],
    ["jInvariant(Sym(3));", "Runtime error in 'jInvariant': Bad argument types Argument types given: GrpPerm"],
    ["Index([*P,func<x|x>,3*],P); procedure h(~Q) print Order(Q); Q:=2*Q; end procedure; h(~P); P;", "1 6 (6 : 6 : 1)"],
  ]);
});
