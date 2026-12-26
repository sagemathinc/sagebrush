# test_nf_edges: deviations from Sage

The rows in test_nf_edges.out are Sage's, but for the two named at the end. These inputs are answered differently on purpose, and are not in that file.
With `x = polygen(QQ)`, `K.<a> = NumberField(x^2+5)`, `F` a residue field of `K`:

| Input | Sage | Sagebrush | Why |
|---|---|---|---|
| `abs(a+1)` | `ValueError` | `sqrt(6)` | The two embeddings of an imaginary quadratic field are complex conjugate, so the absolute value at either is the positive square root of the norm, here N(a+1) = 6. No choice of embedding is needed. |
| `abs(NumberField(x^2+4,'f')(2))` | `ValueError` | `2` | As above, the norm is 4. |
| `abs(QuadraticField(-7).gen()/7 + 1)` | `2*sqrt(2/7)` | `2*sqrt(2)/sqrt(7)` | The same positive real number; Sagebrush's symbolic `sqrt` of a rational prints it this way (`sqrt(8/7)` too). |
| `F.reduction_map() == F.reduction_map()` | `False` | `True` | The same map: equal domain, codomain and values. |
| `abs(p+q)`, `p, q` from `NumberField([x^2-2, x^2-3])` | `0.317837245195778` | `0.317837245195782` | The value is sqrt(3) - sqrt(2) = 0.31783724519578224..., so Sage's last digits are rounding error. |
| `NumberField([2*x^2+1, x^2-5], 'a,b').absolute_polynomial()` | `x^4 + 6*x^2 + 4` | `x^4 - 6*x^2 + 49` | The top equation isn't monic, and the two pick different generators of the same field. |
| `CyclotomicField(0)` | the universal cyclotomic field | `NotImplementedError` | That object is not implemented. Order 0 used to give a wrong field silently. |

## Comparing a Python int with an element of a field without a real embedding

With `L.<r> = NumberField(x^3-2)` (no embedding), Sage 10.10 gives `int(1) < r` True, but `1 < r` False (an Integer 1). A field without a real embedding has no ordering compatible with its arithmetic, so neither answer has a meaning. In Sage mode a Python int and an Integer are one type, so `int(1) < r` gives Sage's answer for `1 < r`: False. Both directions are pinned with Integers (`1 < r` False, `r > 1` True), as Sage gives them. This is documented only: changing `_scalar_cmp_left` (lib/sage_all.py) to tell the two apart is not possible while they are one type.

## A rational function beside a number, and the name of a cyclotomic field

`((x+1)/(x-1))*a` and `a/(1/x)`, for x a variable over QQ, are computed over K: `(a*x + a)/(x - 1)` and `a*x`. Sage 10.10 raises `TypeError` for both, but gives these values when x is a variable over K. See test_nf_cyclo_better, D18. The same holds in several variables: `a*(yy/zz)`, `(yy/zz)-a`, `a/(yy/zz)` and `a/(yy/yy)`, for yy, zz of `QQ['y,z']`, are over K here and a `TypeError` in Sage. For `c` of `CyclotomicField(5,'c')` and `y` of `QQ['y,z']`, `c*y` is printed with `c`, where Sage changes to the field named `zeta5` (D20 there).

## Where these answers are pinned

test_nf_edges.out holds only Sage's output, so Sagebrush's own answers are doctests, which test/doctest.test.ts runs:

| Answer | Doctest |
|---|---|
| `abs(a+1)`, `abs(NumberField(x^2+4,'f')(2))` | `__abs__` in lib/_sage_nf.py |
| `abs(p+q)` | the class docstring of `NumberFieldElement` in lib/_sage_nf.py, with an embedded quadratic field and cubic fields (embedded or not), where Sage gives the same answer |
| the absolute polynomial | `absolute_polynomial` in lib/_sage_nf_relative.py, which also checks that the two fields are isomorphic |
| `F.reduction_map() == F.reduction_map()` | `residue_field` in lib/_sage_nf_ideal.py, with the maps of two different residue fields, which are unequal |

**The order in a field without an embedding.** Lines 446 and 447 of `test_nf_edges.out` are Sagebrush's. In
`NumberField(x^3-2, 'r3')`, Sage 10.10 has `r3 > 1` True and `1 > r3` True too, and `sorted([r3, 1, 0])` is `[0, r3, 1]`, which depends
on the order given. Sagebrush orders the elements of a field of degree above 2 without an embedding by their images under
the first embedding into the complex numbers, by real part and then by imaginary part. That is a total order, and the
rational numbers keep theirs. The first root of $x^3-2$ is $-0.6300-1.0911i$, so `r3 > 1` is False and the sorted list
is `[r3, 0, 1]`. The order depends on the choice of the root and doesn't respect products.
