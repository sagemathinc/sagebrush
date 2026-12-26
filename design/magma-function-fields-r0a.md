# Magma rational function fields: R0a

R0a is the bounded first slice of the approved function-fields roadmap.  It
adds one-variable rational function fields over `Q`, `Z` (arithmetic in
`Q(x)` with integer-presentation metadata), and admitted prime fields
`GF(p)`.  Algebraic function fields, extension constant fields and
multivariate rational fields remain later reviewed stages.

## Public contract

- `FunctionField(k)`, `RationalFunctionField(k)`, and
  `FieldOfFractions(k[t])` share one canonical parent for a mathematical
  base.  Renaming any alias renames every field generator, but never the
  source polynomial ring.
- The Magma types are `FldFunRat` and `FldFunRatUElt`.  Coercion, arithmetic,
  comparison, numerator/denominator, degree, evaluation and differentiation
  use normalized fractions.
- A `Z[u]` presentation retains `BaseRing`/`CoefficientRing = Integer Ring`,
  returns the source `Z[u]` from `IntegerRing`, and refuses `BaseField`, even
  though its arithmetic backend is `Q(u)`.
- `SquarefreePartialFractionDecomposition` and
  `PartialFractionDecomposition` reproduce the Chapter 39 Magma examples,
  including denominator clearing back into `Z[x]`.

## Quotients of polynomials, and size

`f/g` of two univariate polynomials over `Q`, `Z` or a prime field is an
element of the ring's field of fractions, also when `g` divides `f`, as in
Magma: `(t^2 - 1)/(t - 1)` is `t + 1` there, `Numerator` and `Denominator`
are polynomials, and `Q!f` takes a polynomial back.  `h /:= g` stays in the
polynomial ring.  A field without a name takes the polynomials' at the first
quotient.  Sessions: `magma-tests/test_stdin_polynomial_quotient*` and
`test_stdin_rational_functions`.

Rational functions have no limits of their own on degree, coefficients,
exponent or work.  (R0a had a work and memory ledger: `x^300` and a sum of 20
fractions `1/(x + i)` were refused.)  A power too large to hold is the
polynomials' explained error, and Stop ends a long operation:
`test/function-fields.test.ts` has a test for each.

## Clean-room oracle provenance

`magma-tests/test_function_fields.m` and its `.out` were generated on
2026-10-22 with `/usr/local/bin/magma`, Magma V2.18-5, used only as a
black-box printing and answer oracle.  The exact error-order fixture is
`magma-tests/test_stdin_function_fields_errors.*`.  No Magma source was
read.

SageMath 10.9.post1 was used independently as a black-box answer oracle with
the documented `FunctionField` API.  For both `Q(x)` and `GF(5)(t)`, it
confirmed the normalized numerator/denominator, quotient-rule derivative,
and reconstruction identity used by the tests:

```text
Rational function field in x over Rational Field
(x^2 + 1)/(x - 1)
x^2 + 1
x - 1
(x^2 - 2*x - 1)/(x^2 - 2*x + 1)
True
Rational function field in t over Finite Field of size 5
(t + 1)/(t^2 + 1)
t + 1
t^2 + 1
(4*t^2 + 3*t + 1)/(t^4 + 2*t^2 + 1)
True
```

The Sage invocation was `sage -c` using only public constructors and element
methods; no Sage source was read or copied.

## Calibration

The committed wasm and CDN module are rebuilt with this PR even though R0a's
adapter itself runs in the compiled Python/TypeScript runtime and therefore
owns no wasm-linear-memory allocation.  `function-fields-wasm.test.ts`
instantiates the real rebuilt artifact, retains a near-4 MiB reply through
the shared ABI, and checks the roadmap's wasm partition:

| measurement | bytes |
|---|---:|
| resident wasm linear memory `R` | 1,638,400 |
| linear memory after the retained reply | 14,286,848 |
| measured peak after the next call | 14,286,848 |

Thus `R` is below 12 MiB and the measured peak is below 64 MiB.  The rebuilt
wasm SHA-256 is
`6079bda5d7814c975178620eaabeff4ecfb5c9f9094f5387de8e2d054c79bdac`;
`node cdn/build.mjs --check` verifies that the committed CDN module embeds it.
