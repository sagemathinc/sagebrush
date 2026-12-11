# test_laplace_delay: recorded deviations from Sage 10.10

Sage 10.10's default inverse_laplace (Maxima) leaves delayed transforms unevaluated; ours applies the delay rule
F(s) e^(-cs) -> heaviside(t - c) f(t - c) for a known real c >= 0, as test_laplace.deviations.md records.

- Line 1, `inverse_laplace(t*exp(-s)/s, s, t)`: Sage returns `ilt(t*e^(-s)/s, s, t)`; with algorithm='sympy' it
  returns `t*heaviside(t - 1)`, as ours does (t is a constant of F; the delay shifts the transform's variable only).
- Line 3, the RealField(8) delays 1.0 and 1.0078125: Sage 10.10 returns `3 ilt((e^(-1.0*s) + e^(-1.008*s))/s, s, 2)
  ilt((e^(-1.0*s) + e^(-1.008*s))/s, s, 1/2)` (the transform left unevaluated, its 3 operands). Ours returns
  heaviside(t - 1.0) + heaviside(t - 1.008): two terms, 2 at t = 2 and 0 at t = 1/2.
- Line 4, the exact delays 1 and 129/128 at t = 257/256: Sage 10.10 returns
  `ilt((e^(-s) + e^(-129/128*s))/s, s, 257/256)`, unevaluated. Ours gives 1, as Sage's algorithm='sympy' does.
