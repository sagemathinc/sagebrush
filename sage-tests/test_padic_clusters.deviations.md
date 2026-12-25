# test_padic_clusters: recorded deviations from Sage 10.10

Every line of test_padic_clusters.out is Sage 10.10's output for this exact file. The rows below are inputs where Sagebrush's answer differs from Sage 10.10's because Sage's answer is wrong, omits roots, or is less precise than the coefficients determine. Each row is pinned as a doctest of `Polynomial_padic.roots` or `exact_padic_roots` in lib/_sage_padic_ext.py.

## What a root means

For a polynomial over Qp or Zp, a root `(r + O(p^k), m)` means the following. Every polynomial g whose coefficients agree with the given ones to their precisions has exactly m roots (in an algebraic closure, with multiplicity) in the closed disk v(x - r) >= k. When the leading coefficient is distinguishable from 0, every root of g in Q_p (in Z_p, over Zp) lies in one of the listed disks. For m = 1 the root is in Q_p, since the disk is Galois-stable and holds one root. Roots that are exactly 0 (low coefficients that are exact zeros) are listed as `(0, i)`. As in Sage, they join a disk around 0 when there is one.

## Why the answers are right

The roots come from Panayi's descent through residue classes, carrying the precision of each coefficient. Write g = f + sum d_i x^i with v(d_i) >= N_i. The change in the coefficient of y^j of g(a + p^k y) then has valuation at least E_j = kj + min over i >= j of (N_i + v(binomial(i, j)) + (i - j) v(a)). Some g attains this bound for each j. The number of roots in the disk v(x - a) >= k is the last index of the least valuation on the Newton polygon of g(a + p^k y). This number is the same for every g exactly when that point's valuation is below its E_j. The residue polynomial is the same for every g exactly when E_j > w for all j below the count m, where w is the least valuation. The descent splits a disk only when the residue polynomial is determined. It moves to a residue class's closed subdisk only when the count there is determined; otherwise it keeps the enclosing disk.

A disk holding one root is resolved by Newton's iteration, which converges because the residue polynomial is linear there. The root's precision is max(k, min_i(N_i + i v(r)) - v(f'(r))). This holds because, for every g, the first segment of the Newton polygon of g(r + y) runs from (0, v(g(r))) to (1, v(f'(r))), and v(g(r)) >= min_i(N_i + i v(r)).

## How it was checked

A Sage script checked both Sagebrush's and Sage's answers. For each input it built the lifted polynomial, the rational polynomial that was converted (it is within the precision), and 6 random polynomials within the precision. For each one it counted the roots in every listed disk from the Newton polygon of g(r + p^k y) over QQ. It also checked that every root of g in Qp(p, 40) lies in a listed disk.

The sweep had 3,600 seeded cases: p in {2, 3, 5, 7}, precision 2 to 9, degrees 1 to 5, planted roots with separations p^0 to p^12, random coefficients, random cuts of the coefficients' precision, Qp and Zp, and the four main print modes. Of these, 3,043 call roots() and 557 call factor(). The Sage side was Sage 10.9; the pinned rows were confirmed with 10.10.

| Outcome | Cases |
| --- | --- |
| roots(): identical output | 1841 |
| roots(): both answers pass the check, Sagebrush's disks lie inside Sage's (more precise) | 456 |
| roots(): Sage's answer fails the check (a disk with a different number of roots) | 322 |
| roots(): Sage's answer fails the check (a root in Q_p outside every disk) | 53 |
| roots(): Sage raises (PrecisionError, PariError); Sagebrush's answer passes | 338 |
| roots(): the same roots in a different order | 16 |
| roots(): both raise | 13 |
| roots(): Sagebrush raises PrecisionError, Sage's answer fails the check | 4 |
| roots(): Sagebrush's answer fails the check | 0 |
| factor(): identical output | 481 |
| factor(): Sagebrush raises (NotImplementedError or PrecisionError: repeated residue factors) | 76 |

The order of the roots is a choice. Sagebrush follows Sage's order where it can tell it. Where the precision separates the factors, Sage lists the roots in the order of its factorization (the linear factors x + a, by a). Otherwise it lists them by decreasing valuation and then by their digits. For an exact polynomial, it lists them by squarefree part and then by x + a. Within a squarefree part, roots equal at the precision are merged.

## Rows

`x = polygen(QQ)` throughout.

| Input | Sage 10.10 | Sagebrush | Why |
| --- | --- | --- | --- |
| `Qp(7,5,print_mode='terse')['x']((x-10)*(x-1032)).roots()` | `[(9614 + O(7^5), 1), (8235 + O(7^5), 1)]` | `[(1032 + O(7^4), 1), (10 + O(7^4), 1)]` | The polynomial (x-10)(x-1032) is within the precision. Neither 10 nor 1032 lies in Sage's disks: v(9614-10) = v(8235-1032) = 4. The roots are 7-adically close (v(1032-10) = 1), so the precision of the constant term (7^5) fixes them only modulo 7^4. |
| `Zp(2,5)['x']((x-4)^2).roots()` | `[(2^2 + O(2^5), 2)]` | `[(2^2 + O(2^4), 2)]` | g = (x-4)^2 + 2^9 is within the precision, and its roots 4 ± 2^4.5 sqrt(-1) lie outside v(x-4) >= 5. |
| `Qp(7,5)['x']((x-3)^2*(x+235295)^2).roots()` | `[(3 + O(7^2), 4)]` | `[(3 + O(7), 4)]` | g = f + 7^5 is within the precision, and its four roots near 3 have v(x-3) = 5/4 < 2. |
| `Qp(5,4)['x']((x-1)^2*(x-6)).roots()` | `[(1 + O(5^2), 2), (1 + 5 + O(5^3), 1)]` | `[(1 + O(5), 3)]` | g = f + 5^4 is within the precision. Its two roots near 1 have v(x-1) = 3/2 < 2, so the disk v(x-1) >= 2 holds 2 roots of f and none of g. All three roots of every such g lie in v(x-1) >= 1. |
| `((x+9/25)^2).roots(Qp(5,2))` | `[]` | `[(5^-2 + 3*5^-1 + O(5^0), 2)]` | The polynomial is exact and -9/25 is a double root in Q_5. Sage's rule for a root of valuation v (absolute precision prec + 2v) leaves it no digit, and Sage then drops it. Sagebrush keeps the root to K's relative precision. |
| `Qp(3,4,print_mode='terse')['x'](2*(x-18)*(x-19)).roots()` | `[(19 + O(3^4), 1), (18 + O(3^4), 1)]` | `[(19 + O(3^4), 1), (18 + O(3^6), 1)]` | The coefficients are 2 + O(3^4), -74 + O(3^4) and 684 + O(3^6). For the root 18 (v = 2, v(f'(18)) = 0), they move it by at most 3^(4+4), 3^(4+2) and 3^6, so it is known modulo 3^6. |
| `Qp(2,6)['x']((x-1)*(x-3)*(x-5)).roots()` | `[(1 + O(2^3), 1), (1 + 2^2 + O(2^3), 1), (1 + 2 + O(2^3), 1)]` | `[(1 + O(2^3), 1), (1 + 2^2 + O(2^3), 1), (1 + 2 + O(2^4), 1)]` | f'(3) = -4 and every coefficient is known modulo 2^6, so the root 3 is known modulo 2^(6-2). |
| `Qp(3,4)['x'](x*(x-3)).roots()` | `[(3 + O(3^4), 1), (O(3^4), 1)]` | `[(0, 1), (3 + O(3^5), 1)]` | The constant coefficient is an exact zero, so 0 is exactly a root. The coefficients 1 + O(3^4) and -3 + O(3^5) move the root 3 by at most 3^(4+2) and 3^(5+1), divided by f'(3) = 3, so it is known modulo 3^5. |
