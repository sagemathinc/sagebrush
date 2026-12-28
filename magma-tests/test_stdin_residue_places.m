// A residue or a finite field's element in a tuple or sequence is looked up by its value, as alone (#26054).
F := GF(5); E<w> := GF(25); R := Integers(5); Q := Integers(10); Z := Integers(3);
<R!3, 1> in {<F!3, 1>}, <R!3, 1> in {<3, 1>}, <F!3, 1> in {<R!3, 1>}, <8, 1> in {<R!3, 1>};
<R!3, 1> in {<E!3, 1>}, <R!3, 1> in {<w, 1>}, <E!3, 1> in {<3, 1>}, <F!3, 1> in {<8, 1>};
R!3 in {F!3}, R!3 in {E!3}, Q!8 in {F!3}, Q!8 in {F!2}, R!3 in {w};
<Q!8, 1> in {<R!3, 1>}, <R!3, 1> in {<Q!3, 1>}, <R!3, 1> in {<Q!8, 1>}, <Q!8, 1> in {<8, 1>};
<R!3, 1> notin {<3, 1>}, <1, R!3> in {@ <1, 3> @}, <1, F!3> in {* <1, 3> *}, <<R!3, 2>, 1> in {<<3, 2>, 1>};
[R!3, 1] in {[3, 1]}, [R!3, 1] in {[F!3, 1]}, [F!3, 1] in {[R!3, 1]}, {R!3} in {{3}}, [Q!8] in {[F!3]};
Index([<3, 1>, <4, 1>], <4, 1>), Index([<F!3, 1>, <F!4, 1>], <F!4, 1>);
procedure ask(x, S)
  try x in S; catch e "refused"; end try;
end procedure;
ask(Z!2, {F!2}); ask(<Z!2, 1>, {<F!2, 1>}); ask([Z!2], {[F!2]});
ask(<Z!2, 1>, {<R!2, 1>}); ask(<Z!2, 1>, {<1/2, 1>}); ask(<F!3, 1>, {<1/2, 1>});
ask(<E!3, 1>, {<R!3, 1>}); ask(<F!3, 1>, {<Q!3, 1>}); ask(<GF(7)!3, 1>, {<R!3, 1>});
// Found in a loop
{<i, j> : i, j in R | i*j eq 1 and <i, j> in {<1, 1>, <2, 3>, <4, 4>}} eq {<R!1, R!1>, <R!2, R!3>, <R!4, R!4>};
