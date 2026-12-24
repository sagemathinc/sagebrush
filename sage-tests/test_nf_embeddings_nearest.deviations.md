# test_nf_embeddings_nearest: deviations from Sage 10.10

| Input | Sage 10.10 | Sagebrush |
| --- | --- | --- |
| Part 1, `embedding=-AA(3).sqrt()` for `x^4 - 10*x^2 + 1` | -0.31784 | -3.14626. The roots are $\pm\sqrt2\pm\sqrt3$, two of them at the distance $\sqrt2$ from $-\sqrt3$: at equal distances the first one |
| Part 2, `embedding=I` for `x^2 + 2` | the root $i\sqrt2$: `I` is there an element of `QuadraticField(-1)`; `embedding=SR(I)` is a `ValueError` | `ValueError`: `I` is `SR(I)` here |
| Part 3, `embedding=z` for a `z` within $10^{-16}$ of the middle of two roots: $\pm10^{-300}$, $10^{-2000}$, $\sqrt2\cdot10^{-300}$, $\frac12+10^{-300}$, $10^{-300}i$ | the first root on both sides of the middle, by distances rounded to 53 bits | the nearer one, exactly. Of $\pm\sqrt3$ the positive one is nearer to $z>0$, as $(z+\sqrt3)^2-(z-\sqrt3)^2=4\sqrt3z$ |
| Part 4, 20 bits of $\sqrt3$ and of $2\cos(2\pi/256)$ | off in the last bit | the nearest numbers: 1.7320 for 1.7320508, 1.9994 for 1.9993976 |
| Part 6, a field with the root of another one's generator, itself given by a number | `AttributeError` from `SR(t)` | `-2^(1/4)` |
| Part 7, `a < q` for $\sqrt2$ and $\sqrt3$ in two real fields | `TypeError` | `True` |
| Part 8, a square root of $-3$ | a real part of 3e-16 | $\sqrt3\,i$ |
| Part 9, `A*float(1.5)` | 2.1213203435596424, from 1.414213562373095 | 2.121320343559643, from the nearest double to $\sqrt2$ |
| Part 10, `value()` | `sqrt2`, in a field made for it | the element `a` itself |
| Part 10, `hash` of a continued fraction, and `f == g` for the continued fractions of $\sqrt2$ in `QuadraticField(2)` and in SR | `TypeError` (unhashable); `f == g` does not end | equal ones have one hash, of their first eight quotients |

At equal distances Sage's choice depends on the rounding of the distances (`embedding=CC(0)` for `x^5 - 3` is the root $-1.008-0.732i$ there);
here it is the first root, the real ones before the others, each by real part, then by imaginary part.
