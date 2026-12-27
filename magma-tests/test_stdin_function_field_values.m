// Rewritten from public sources: Magma 2.18's printed answers (this output is Magma's own).
// Rational functions: equality, coercion of sequences, valuation at zeros and poles, sets, sums over a sequence.
P<x> := PolynomialRing(Rationals()); G<g> := PolynomialRing(GF(5)); S<s> := PolynomialRing(GF(7));
FQ<t> := FunctionField(Rationals()); FZ<u> := FunctionField(Integers()); F5<v> := FunctionField(GF(5));
1/t eq 1/(t+1), 1/t eq 1/t, 1/t ne 2/(2*t), 1/v eq 1/(v+1), (v+1)/v eq (v+1)/(v+2);
t/(t+1) eq t/(t+2), 1/(t^2+t) eq 1/(t^2-t);
FQ![1,2,3];
FQ![1,2,0,5];
FQ![x,x+1];
F5![1,2,3];
F5![g,2*g+1];
FZ![2,0,3];
Valuation((v+1)^3/v^2, g), Valuation((v+1)^3/v^2, g+1), Valuation((v+1)^3/v^2, g+2);
Valuation((t+1)^3/t^2, x), Valuation((t+1)^3/t^2, x+1), Valuation(1/(t^2+1)^2, x^2+1);
#{1/t, 2/(2*t), t^0/t, 1/(t+1)};
#{(x+1)/(x+1), 1}, #{t^2/t, t}, #{(g+1)/(g+1), 1};
Index([1/t, t, 2], t^2/t), Position([1/t, t, 2], 2*t/t), Index([1/t, t], 1/(t+1));
{x/x} eq {1}, #({x/x} join {1}), {t^2/t} eq {t}, {1/t, 1} subset {1, 1/t, t};
Multiplicity({* 1/v, 6/v, 1/(v+1) *}, 1/v);
&+[1/(t+i) : i in [0..3]], &*[(t+i)/(t+i+1) : i in [0..5]];
&+[1/(v+i) : i in [0..4]], &*[1/(v+i) : i in [0..4]];
M := Matrix(2, 2, [1/t, 1, 0, t]);
&+[M, M, M]; &*[M, M, M];
Evaluate(u/(u+1), g+1), Evaluate((v^2+2)/(v+1), g+1);
Evaluate(u/(u+1), s);
Interpolation([Rationals()|1/2, 1/3, 2], [Rationals()|1, 2, 3]);
DicksonFirst(5, 2), DicksonSecond(6, 3), DicksonFirst(6, GF(5)!2);
