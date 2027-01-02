# Number fields beside RR[t], CC[t] and their numbers: differences from Sage 10.10

A number field with an embedding meets `RR`, `CC`, `RDF`, `CDF`, `RealField(n)` and `ComplexField(n)`, and their polynomials, by that embedding. Our own rules:

- **One place where they meet** (`_place_beside` in `lib/_sage_rpoly.py`): the inexact field, or the complex numbers of its precision when the embedding is not a real one. Arithmetic, values and substitution of polynomials ask there, so that one refuses what the others refuse. A real field that is embedded in the complex numbers does not meet a real one.
- **One way to round** (`image`): every coefficient is the number nearest to the exact one, or rounded the way the field rounds. $(\sqrt2-1)^{50}$ is 7.26e-20 in `a*t`, `(a*u)(t)`, `t(a*u)` and `t(a)`. Sage computes it from a rounded $\sqrt2$: 0 over `RR`, -8388608 over `RealField(40, rnd='RNDD')`.
- **A value at a number is exact, then rounded once** (`value_at`): a number of `RR` or `CC` is a fraction with a power of 2 below, so $f(b)$ is computed in the number field, and no digits are lost where the terms cancel. When the powers of $b$ would need more than $2^{16}$ bits, each coefficient is rounded and Horner's rule goes from the leading one to the constant one. This is also the rule for the value at a polynomial, a fraction or a matrix.
- **No search where the exact number is at hand**: $p + q\sqrt D$ is rounded by an integer square root, in every direction (`_surd_near` in `lib/_sage_qqbar.py`). At a complex point the value is $u + vi$ with $u$ and $v$ in the field. A cyclotomic field is extended by $i$, so that it is one number there. In another field of degree 3 or more the parts are computed to more and more bits, and a part that is 0 or the middle of two numbers is found because it is rational (`_rational_real_part`).
- **`divmod` and `quo_rem` are the division with remainder**: `divmod(w, t)` is `(w // t, w % t)`, that is `(0, 1.41421356237310)`. Sage takes `t` for the generator of the field there, and has `(1, 0)`.
- **An exact zero as divisor** is a `ZeroDivisionError`.

The list is in `sage-tests/test_nf_inexact_dev.deviations.md`, pinned by `test_nf_inexact_dev.sage`; the answers that agree by `test_nf_inexact_div.sage`, `test_nf_inexact_kinds.sage`, `test_nf_inexact_poly.sage` and `test_nf_inexact_value.sage`.
