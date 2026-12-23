# test_nf_embed_edges and test_nf_embed_rings: recorded deviations from Sage 10.10

Every line of the two .out files is Sage 10.10's output. The rows below differ, so they are not in them.

`x = polygen(QQ)`, `K = QuadraticField(2,'r')`, `r = K.gen()`, `A = matrix([[r]])`, `J = QuadraticField(-3,'j')`, `a` is a root of `x^2+5` without an embedding, `c = K.extension(x^2-3,'c').gen()`.

## Different values, on purpose

| Input | Sage 10.10 | Sagebrush | Why |
| --- | --- | --- | --- |
| `A.augment(vector(RR,[1]))`, `vector(RR,2,[r,1])`, `matrix(K,[[r]]).base_extend(RR)`, `matrix(CC,[[1]])*r` | `1.41421356237309` | `1.41421356237310` | $\sqrt2 = 1.414213562373095048\ldots$: Sagebrush rounds correctly |
| `abs(a+1)` | `ValueError` (it looks for $\sqrt6$ in $\mathbb{Q}(\sqrt5)$) | `sqrt(6)` | the exact value, which Sage gives for the same element of the maximal order |
| `r^AA(2)`, `r^QQbar(2)` | `NotImplementedError` | `2.000000000000000?` | $r^2 = 2$ |
| `K.extension(2*x^2-5,'u').absolute_polynomial()` | `x^4 - 2*x^3 - 5*x^2 + 6*x - 1` | `x^4 - 24*x^2 + 64` | another generator of the same field: degree and discriminant agree, and the maps to and from the tower are checked |

## Absolute values of elements of orders

`O(w).abs()` is what the field's own element gives: exact in a real quadratic field with its embedding, so that `K.maximal_order()(1-r).abs()` is `r - 1` and its square equals `3-2*r`. Sage 10.10 gives `r - 1` for `(1-r).abs()` and `abs(K.maximal_order()(1-r))` too. My runs of `K.maximal_order()(1-r).abs()` give `0.414213562373095`; a review reports `r - 1` from its Sage 10.10. So no row with `.abs()` of an order's element is in the tests. `N.maximal_order()(a+1).abs()` is `2.44948974278318`, as `(a+1).abs()`; with a precision or an index, `.abs(prec=100)` or `.abs(i=0)`, it is a real number.

## Same truth value, printed as a relation

| Input | Sage 10.10 | Sagebrush |
| --- | --- | --- |
| `r != I` | `True` | `sqrt(2) != I` (`I` is symbolic in Sagebrush) |
| `r != oo`, `r == oo` | `True`, `False` | `sqrt(2) != +Infinity`, `sqrt(2) == +Infinity` |
| `CyclotomicField(5).gen() != y` | the terms of the left side in another order | the same expression |

## Refused, with an error

| Input | Sage 10.10 | Sagebrush |
| --- | --- | --- |
| `matrix([[c]])/matrix([[r]])`, `matrix([[c]]).inverse()` | `[1/2*r*c]`, `[1/3*c]` | `TypeError` |
| `matrix(AA,[[1]])*matrix([[x]])`, `matrix(GF(5),[[1]])+matrix([[ZZ['t'].gen()]])` | `[x]`, `[t + 1]` | `TypeError` |
| `AA(2)/matrix(QQ,[[2]])` | `[1]` | `TypeError` |
| `vector(QQ,[[1]])` | `(1)` | `TypeError` |
| `AA(1/2).round()` | `0` | `AttributeError` |
| `K.extension(x^2-3,'c')(1).sign()`, `NumberField(2-x^2,'e').gen().galois_conjugate()` | `1`, `-e` | `AttributeError` |
| `(L.gen()+1).norm(K)`, `K` a field that is not in the tower of `L` | `16` | `ValueError` |

The other rows are errors of another type: `J(2)^AA(2)`, `matrix([[c,r,1.5]])` and `matrix(QQ,1,1,[AA(2).sqrt()])` raise in both.
