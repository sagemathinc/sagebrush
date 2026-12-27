# test_small_ours: ours, not Sage 10.10's output

Rows where we differ on purpose; the reasons are in `design/sage-deviations/relations-binomials-small.md`.

- `is_positive()` of `zeta(3)`, `erf(1)`, `Ei(1)`, `beta(1/2,1/3)`, `sin(1)`, `sqrt(2)-1`, `pi-3`. Sage: False. Ours: True; the numbers are positive.
- `gamma(-pi).is_positive()`. Sage: False. Ours: True; the number is 1.0157...
- `(exp(I)+exp(-I)).is_positive()`, `f(1).is_positive()` for a formal function `f`. Sage: False. Ours: ValueError, the sign isn't proven.
- `(x<3)*(-2.5)`, `2.5-(x<3)`, `(x>=3)*(2.5-pi)`. Sage keeps the direction, `-2.50000000000000*x < -7.50000000000000`, false at x = 0. Ours turns the inequality round.
- `(x<3)+I`, `(x<3)-sqrt(-2)`, `(x<3)*exp(x)`, `(x<3)/log(x)`. Sage: a relation. Ours: ValueError.
- `(x>RDF(1e-200))*RDF(1e-200)`. Sage: `(1e-200)*x > 0.0`, true at x = 1e-201, where `x > 1e-200` is false. Ours: ValueError.
- The rows before these: the rounding of `binomial(CDF(3,1),3)`, negative factors, the slopes of a root 0, the order of a character's power, and `binomial(oo,0)`.
