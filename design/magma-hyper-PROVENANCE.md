# Odd-degree hyperelliptic curves over finite fields

The public Magma Handbook, sections [1610](https://magma.maths.usyd.edu.au/magma/handbook/text/1610), [1611](https://magma.maths.usyd.edu.au/magma/handbook/text/1611) and [1613](https://magma.maths.usyd.edu.au/magma/handbook/text/1613), was consulted on 31 December 2026 for signatures, return types and weighted projective coordinates. No manual text, tables, examples or program source were taken. The diagnostics and formatting are Sagebrush's own.

Kurlberg and Rudnick, [The fluctuations in the number of points on a hyperelliptic curve over a finite field](https://kurlberg.github.io/eprints/ap-distribution.pdf), p. 1, give the genus and point count setup for monic models. For arbitrary nonzero leading coefficient and odd degree 2g+1, in the chart at infinity the equation becomes v² = t(a + O(t)), with t = 1/x, v = y t^(g+1), and a the leading coefficient. Thus there is exactly one point above infinity, smooth and rational. The other branch points are the distinct roots. Riemann–Hurwitz gives 2g−2 = −4 + (2g+2).

Sagebrush's own finite-field polynomial and root routines supply squarefreeness, evaluation and square roots. The Sage and Magma front ends share the same model. Characteristic two, even degree and the two-polynomial form are outside this implementation.

For odd degree the normalized representative at infinity is (1 : 0 : 0). Sagebrush lists this point first, then iterates the base field and each fiber's roots in its own order. The tests check the point set without assuming that ordering matches another system.

For f(x) = x^q − x + a over GF(q) the derivative is −1. Each affine fiber has exactly as many points as a has square roots in the field. For q = 5 and a = 1, 0, 2 the projective counts are therefore 11, 6, 1 respectively. For q = 9 and a = 1 there are 19 points.
