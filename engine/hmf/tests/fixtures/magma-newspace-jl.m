// New subspaces in weight k != (2, 2) at levels N = P Q, P and Q distinct
// primes, from the quaternion algebra ramified at P, Q and the real places:
// by Jacquet-Langlands (Dembele-Voight 2013, Theorem 7.28, D = N) its forms of
// level N are S_k(N)^new, with no old part to remove, so this does not
// depend on the recursion that defweightnew.rs uses. Magma as a black box.
// Run once per (d, weights) with DDD, BBB, WWW replaced by d, the norm bound
// and the list of weights:
// see the first line of magma-newspace-jl.txt.
//   F d | s     s = + if sqrt d > 0 at Magma's first infinite place
//   J d | x1 y1 ; x2 y2 | k1 k2 | cusp | new | p x y | t0 u0 ; t1 u1 ; ...
//      cusp = dim S_k(N), new = dim S_k(N)^new, and for the coefficients c_i
//      in F (constant term first) of the characteristic polynomial of T_P
//      on it, t_i = Tr_(F/Q) c_i and u_i = Tr_(F/Q) c_i^2 (0 0 0 | - if new = 0)
//   E ...       Magma raised an error
SetColumns(0);
R<x> := PolynomialRing(Rationals());
elt := func<K, e | [Integers()!c : c in Eltseq(K!e)]>;
d := DDD; B := BBB;
if d mod 4 eq 1 then K<w> := NumberField(x^2 - x - (d - 1) div 4); else K<w> := NumberField(x^2 - d); end if;
O := MaximalOrder(K);
s := Evaluate(K!(2*w - (d mod 4 eq 1 select 1 else 0)), InfinitePlaces(K)[1]);
printf "F %o | %o\n", d, s gt 0 select "+" else "-";
primes := &cat[[t[1] : t in Decomposition(O, p) | Norm(t[1]) le B] : p in PrimesUpTo(B)];
Sort(~primes, func<a, b | Norm(a) - Norm(b)>);
for i in [1..#primes], j in [1..#primes] do
  if i ge j or Norm(primes[i])*Norm(primes[j]) gt B then continue; end if;
  N := primes[i]*primes[j];
  OA := MaximalOrder(QuaternionAlgebra(N, InfinitePlaces(K)));
  g := Generators(N);
  g1 := elt(K, g[1]);
  g2 := #g gt 1 select elt(K, g[2]) else [0, 0];
  for k in WWW do
    try
      M := HilbertCuspForms(K, N, k);
      cd := Dimension(M);
      S := NewSubspace(M : QuaternionOrder := OA);
      nd := Dimension(S);
      if nd eq 0 then
        out := "0 0 0 | -";
      else
        P := [q : q in primes | not (N subset q)][1];
        gp := [elt(K, e) : e in Generators(P)];
        gp := [e : e in gp | e[2] ne 0];
        e := #gp eq 0 select [Minimum(P), 0] else gp[1];
        cp := Eltseq(CharacteristicPolynomial(HeckeOperator(S, P)));
        L := Universe(cp);
        n := AbsoluteDegree(L);
        tr := func<c | 2*AbsoluteTrace(c)/n>;
        out := Sprintf("%o %o %o | ", Minimum(P), e[1], e[2]) cat Join([Sprintf("%o %o", tr(c), tr(c^2)) : c in cp], " ; ");
      end if;
      printf "J %o | %o %o ; %o %o | %o %o | %o | %o | %o\n", d, g1[1], g1[2], g2[1], g2[2], k[1], k[2], cd, nd, out;
    catch err
      printf "E %o | %o %o ; %o %o | %o %o | Magma raised an error\n", d, g1[1], g1[2], g2[1], g2[2], k[1], k[2];
    end try;
  end for;
end for;
quit;
