// New fixtures for the rewritten new subspaces (defnew.rs, defweightnew.rs,
// definite::new_charpoly): Magma as a black box. Per field Q(sqrt d), w with
// w^2 = w + (d - 1)/4 or w^2 = d (as rqf.rs); levels N by two generators
// x1 + y1 w, x2 + y2 w; primes P = (p, x + y w) by p x y.
//   F d | s      s = + if sqrt d > 0 at Magma's first infinite place
//   N d | x1 y1 ; x2 y2 | k1 k2 | cusp | new | p x y | c0 c1 ... cn
//      parallel weight: Dimension(HilbertCuspForms(F, N, k)), Dimension of
//      NewSubspace, and the characteristic polynomial over Q of
//      HeckeOperator(NewSubspace, P), P the first prime of norm <= 13 not
//      dividing N (0 0 0 | 1 if none or new = 0)
//   D d | x1 y1 ; x2 y2 | k1 k2 | cusp | new     non-parallel weight, Magma's order
//   E d | x1 y1 ; x2 y2 | k1 k2 | Magma raised an error
// Run once per field with DDD, BBB, WWW replaced by d and the norm bounds for
// weight (2, 2) and for the other weights: (2,40,12) (3,40,12) (5,40,10)
// (6,40,12) (7,40,12) (10,30,8) (13,40,10) (15,24,6).
SetColumns(0);
R<x> := PolynomialRing(Rationals());
elt := func<K, e | [Integers()!c : c in Eltseq(K!e)]>;
d := DDD; B := BBB; BW := WWW;
if d mod 4 eq 1 then K<w> := NumberField(x^2 - x - (d - 1) div 4); else K<w> := NumberField(x^2 - d); end if;
O := MaximalOrder(K);
s := Evaluate(K!(2*w - (d mod 4 eq 1 select 1 else 0)), InfinitePlaces(K)[1]);
printf "F %o | %o\n", d, s gt 0 select "+" else "-";
primes := &cat[[t[1] : t in Decomposition(O, p) | Norm(t[1]) le 13] : p in [2, 3, 5, 7, 11, 13]];
Sort(~primes, func<a, b | Norm(a) - Norm(b)>);
for N in IdealsUpTo(B, K) do
  g := Generators(N);
  g1 := elt(K, g[1]);
  g2 := #g gt 1 select elt(K, g[2]) else [0, 0];
  ws := [[2, 2]];
  if Norm(N) le BW then ws cat:= [[4, 4], [2, 4], [4, 2]]; end if;
  for k in ws do
    try
      M := HilbertCuspForms(K, N, k);
      S := NewSubspace(M);
      cd := Dimension(M); nd := Dimension(S);
      ps := [P : P in primes | not (N subset P)];
      if k[1] ne k[2] then
        printf "D %o | %o %o ; %o %o | %o %o | %o | %o\n", d, g1[1], g1[2], g2[1], g2[2], k[1], k[2], cd, nd;
      elif nd eq 0 or #ps eq 0 then
        printf "N %o | %o %o ; %o %o | %o %o | %o | %o | 0 0 0 | 1\n", d, g1[1], g1[2], g2[1], g2[2], k[1], k[2], cd, nd;
      else
      P := ps[1];
      p := Minimum(P);
      gp := [elt(K, e) : e in Generators(P)];
      gp := [e : e in gp | e[2] ne 0];
      e := #gp eq 0 select [p, 0] else gp[1];
      cp := Eltseq(CharacteristicPolynomial(HeckeOperator(S, P)));
      printf "N %o | %o %o ; %o %o | %o %o | %o | %o | %o %o %o | %o\n", d, g1[1], g1[2], g2[1], g2[2], k[1], k[2], cd, nd, p, e[1], e[2], Join([Sprint(Rationals()!c) : c in cp], " ");
      end if;
    catch err
      printf "E %o | %o %o ; %o %o | %o %o | Magma raised an error\n", d, g1[1], g1[2], g2[1], g2[2], k[1], k[2];
    end try;
  end for;
end for;
quit;
