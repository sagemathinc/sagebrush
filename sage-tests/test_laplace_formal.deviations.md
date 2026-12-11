# test_laplace_formal: recorded deviations from Sage 10.10

- Line 5, `inverse_laplace(2*laplace(g(x), x, s), s, t)`: Sage 10.10 returns `ilt(2*laplace(g(x), x, s), s, t)`,
  unevaluated. Ours inverts the held transform by linearity: `2*g(t)`.
- Lines 6 and 7, `inverse_laplace(exp(-2*s), s, t)` and `inverse_laplace(laplace(g(t), t, s)*exp(-s), s, t)`:
  ours applies the delay rule F(s) e^(-cs) -> heaviside(t - c) f(t - c) for a known real c >= 0, as
  test_laplace.deviations.md records (Sage's default leaves delayed transforms unevaluated, as `ilt(...)`).
  Sage 10.10 returns `ilt(e^(-2*s), s, t)` and `ilt(e^(-s)*laplace(g(t), t, s), s, t)` (checked against the oracle).
