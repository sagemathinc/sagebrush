# test_binomial_order_choices: ours, not Sage 10.10's output

A lower argument that is a whole number counts as one whatever its ring, and the answer is the falling product. A lower argument that isn't a whole number is refused for an algebraic number.

- `binomial(x, SR(2.0))`, `binomial(x, SR(RDF(3)))`, `binomial(x, SR(AA(2)))`. Sage: TypeError. Ours: the falling product in the symbolic ring.
- `binomial(x, AA(3/2))`, `binomial(x, QQbar(I))`. Sage: the call, unevaluated. Ours: ValueError.
- `binomial(QQbar(5), SR(-1.0))`, `binomial(QQbar(5/2), SR(RDF(-2)))`. Sage: TypeError. Ours: 0 in the algebraic field, as for every negative whole lower argument.
