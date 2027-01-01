// Polynomials and printing, compared with Magma 2.18-5 on programs of our own; the expected texts are its outputs.
import { spawnSync } from "node:child_process";
import { test, assert, CLI, WALL } from "./_shared";

function magma(lines: string[]) {
  const r = spawnSync(process.execPath, [CLI, "--magma"], { input: lines.join("\n") + "\n", encoding: "utf8", timeout: WALL(30000) });
  assert.equal(r.status, 0, r.error?.message ?? r.stderr);
  return r.stdout;
}

test("the degree of zero in several variables is 0 and its total degree -1, and XGCD of polynomials prints two of its three values", () => {
  assert.equal(magma([
    String.raw`P<x,y> := PolynomialRing(Rationals(),2); Degree(P!0), TotalDegree(P!0), Degree(P!0,x), Degree(P!7), [Degree(f) : f in [x-x,x]];`,
    String.raw`Q<w> := PolynomialRing(Rationals()); Degree(Q!0);`,
    String.raw`XGCD(w^2,w+1); d, a, b := XGCD(w^2,w+1); d, a, b; XGCD(Q!0,w+7); XGCD(6,4);`,
  ]), `0 -1 -1 0 [ 0, 1 ]
-1
1
1
1
1
-w + 1
w + 7
0
2 1 -1
`);
});

test("print x : Level prints the form of that level", () => {
  assert.equal(magma([
    String.raw`print 255: Hex; print -5: Hex; print [1,-16,2^70]: Hex; print 255, 1/2, "a", true: Maximal; print 255: Default; $1;`,
    String.raw`print [1,-16]: Magma; print "abc", 5, -1/2, false: Magma; print "a": Latex; print 5: Latex; print 1/2: Debug;`,
    String.raw`for i in [10,11] do print i: Hex; end for;`,
    String.raw`P<x> := PolynomialRing(Rationals()); print x+1, [1,2]: Minimal; print {1,2}, <1,2>, P: Maximal; print Matrix(2,2,[1,2,3,4]): Maximal;`,
    String.raw`print Sym(3)!(1,2): Minimal; print EllipticCurve([0,0,0,1,1]): Maximal; print GF(7): Maximal; print 1.5: Minimal;`,
  ]), `0xFF
-0x5
[ 0x1, -0x10, 0x400000000000000000 ]
255 1/2 a true
255
255
\\[ 1, -16 ]
"abc" 5 -1/2 false
a
5
1/2
0xA
0xB
x + 1
[ 1, 2 ]
{ 1, 2 }
<1, 2> Univariate Polynomial Ring in x over Rational Field
[1 2]
[3 4]
(1, 2)
Elliptic Curve defined by y^2 = x^3 + x + 1 over Rational Field
Finite field of size 7
1.50000000000000000000000000000
`);
});

test("printf breaks its whole text at the spaces, whatever came from a value", () => {
  assert.equal(magma([
    String.raw`P<x> := PolynomialRing(Integers()); E := EllipticCurve([0,0,0,1,1]); m := 10^61; n := 10^80;`,
    String.raw`printf "%of = %o\n", m, n;`,
    String.raw`printf "f = %o, %o\n", 10^11, m;`,
    String.raw`printf "%oabc def ghi\n", 10^73;`,
    String.raw`printf "%oabcdefghij\n", &+[x^i : i in [1..17]];`,
    String.raw`printf "%o|\n%oab: \n", 10^78, 10^78;`,
    String.raw`printf "a%o|%o\n", 10^75, 12;`,
    String.raw`printf "%o%o: %o; and after\n", <x^2+1,5>, 10^36*x^87 + 10^27*x + 38, E;`,
    String.raw`printf "a  \n   \n"; printf "\n  x\n";`,
    String.raw`printf "%o|\n", [x^40+1,x+10^90]; printf "l %o|\n", [* 1, x *]; printf "%o|\n", AbelianGroup([2,3]);`,
    String.raw`for i in [1..30] do printf "%o ", i*1000; end for; printf "\n";`,
  ]), `10000000000000000000000000000000000000000000000000000000000000f =\x20
1000000000000000000000000000000000000000000000000000000000000000000000000000000\\
00
f = 100000000000, 1000000000000000000000000000000000000000000000000000000000000\\
0
10000000000000000000000000000000000000000000000000000000000000000000000000abc\x20
def ghi
x^17 + x^16 + x^15 + x^14 + x^13 + x^12 + x^11 + x^10 + x^9 + x^8 + x^7 + x^6 +\x20
x^5 + x^4 + x^3 + x^2 + xabcdefghij
1000000000000000000000000000000000000000000000000000000000000000000000000000000\\
|
1000000000000000000000000000000000000000000000000000000000000000000000000000000\\
ab:\x20
a1000000000000000000000000000000000000000000000000000000000000000000000000000|1\\
2
<x^2 + 1, 5>1000000000000000000000000000000000000*x^87 +\x20
1000000000000000000000000000*x + 38: Elliptic Curve defined by y^2 = x^3 + x + 1
over Rational Field; and after
a \x20


  x
[
x^40 + 1,
x + 100000000000000000000000000000000000000000000000000000000000000000000000000\\
0000000000000000
]|
l [* 1,
x
*]|
Abelian Group isomorphic to Z/6
Defined on 2 generators
Relations:
2*$.1 = 0
3*$.2 = 0|
1000 2000 3000 4000 5000 6000 7000 8000 9000 10000 11000 12000 13000 14000 15000 16000 17000 18000 19000 20000 21000 22000 23000 24000 25000 26000 27000 28000 29000 30000\x20
`);
});

test("printf's blanks wait for the next text on their line, and a tab is written as blanks", () => {
  assert.equal(magma([
    String.raw`1;`,
    String.raw`for i in [1..3] do for j in [1..3] do printf "  "; printf "%o", i*j; end for; printf "\n"; end for;`,
    String.raw`printf "a  \n   \n"; printf "  "; printf "x\n"; printf "  "; [1,2]; printf " "; printf "\n"; "y";`,
    String.raw`printf "  "; 10^78;`,
    String.raw`printf "%o\t%o\t%o\n", 1, 22, 333; printf "ab"; printf "\tc\n"; "a\tb"; ["a\tb"]; <"a\tb\n", "c\"d", 1>;`,
    String.raw`printf "%ow\t%ov\t%ou\n", "a"^70, "b"^3, "c"^9; #Sprintf("\t%o", 1);`,
  ]), `1
  1  2  3
  2  4  6
  3  6  9
a \x20

  x
  [ 1, 2 ]

y
  10000000000000000000000000000000000000000000000000000000000000000000000000000\\
00
1       22      333
ab        c
a       b
[ a     b ]
<"a\\tb\\n", "c\\"d", 1>
aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaw bbbv   \x20
cccccccccu
2
`);
});

test("a list, a tuple with a polynomial and an abelian group are laid out as Magma's beside and inside other values", () => {
  assert.equal(magma([
    String.raw`P<x> := PolynomialRing(Integers()); A := AbelianGroup([2,3]); B := AbelianGroup([5]);`,
    String.raw`[* 1, x *], 5, [x]; 10^77, <x^2+1,8>; 10^70, <x^2+1,8>;`,
    String.raw`[A,B]; <1,A>; [<A,B>]; [* A, 1 *]; A, B; Sprint([A]); rec<recformat<g> | g := A>; <AbelianGroup([]),2>;`,
  ]), `[* 1,
    x
*] 5 [
    x
]
100000000000000000000000000000000000000000000000000000000000000000000000000000\x20
<x^2 + 1, 8>
10000000000000000000000000000000000000000000000000000000000000000000000 <x^2 +\x20
    1, 8>
[
    Abelian Group isomorphic to Z/6
    Defined on 2 generators
    Relations:
        2*A.1 = 0
        3*A.2 = 0,

    Abelian Group isomorphic to Z/5
    Defined on 1 generator
    Relations:
        5*B.1 = 0
]
<
    1,

    Abelian Group isomorphic to Z/6
    Defined on 2 generators
    Relations:
        2*A.1 = 0
        3*A.2 = 0
>
[
    <
        Abelian Group isomorphic to Z/6
        Defined on 2 generators
        Relations:
            2*A.1 = 0
            3*A.2 = 0,

        Abelian Group isomorphic to Z/5
        Defined on 1 generator
        Relations:
            5*B.1 = 0
    >
]
[*
    Abelian Group isomorphic to Z/6
    Defined on 2 generators
    Relations:
        2*A.1 = 0
        3*A.2 = 0,
    1
*]
Abelian Group isomorphic to Z/6
Defined on 2 generators
Relations:
    2*A.1 = 0
    3*A.2 = 0

Abelian Group isomorphic to Z/5
Defined on 1 generator
Relations:
    5*B.1 = 0
[
Abelian Group isomorphic to Z/6
Defined on 2 generators
Relations:
2*A.1 = 0
3*A.2 = 0
]
rec<recformat<g> |\x20
    g := Abelian Group isomorphic to Z/6
    Defined on 2 generators
    Relations:
        2*A.1 = 0
        3*A.2 = 0>
<
    Abelian Group of order 1,

    2
>
`);
});

test("2 is irreducible over the integers, in one variable as in several (Magma 2.18-5 says no in one and yes in two)", () => {
  // (2 is a prime of Z[x]: Z[x]/(2) is GF(2)[x], a domain; Magma's own Factorization(P!2) is [ <2, 1> ])
  assert.equal(magma(["P<x> := PolynomialRing(Integers()); IsIrreducible(P!2), IsIrreducible(P!-7), IsIrreducible(P!4), IsIrreducible(P!1);"]), "true true false false\n");
});

test("a print level whose form Sagebrush doesn't have is refused in words, not printed as if none had been asked for", () => {
  const out = magma(["P<x> := PolynomialRing(Rationals());", "print x^2/2: Latex;", "print Sym(3): Minimal;", "print [1,2]: Maximal;", "print Integers(): Magma;", "1;"]);
  for (const t of ["RngUPolElt in the level Latex", "GrpPerm in the level Minimal", "SeqEnum in the level Maximal", "RngInt in the level Magma"])
    assert.ok(out.includes(`printing a ${t} is not supported yet`), out);
  assert.ok(out.endsWith("\n1\n"), out);
});
