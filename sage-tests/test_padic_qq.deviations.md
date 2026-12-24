# test_padic_qq: recorded deviations from Sage 10.10

Every line of test_padic_qq.out is Sage 10.10's output for this exact file. The rows below are inputs where Sagebrush's answer differs from Sage 10.10's because Sage claims more precision than the input determines, or less than it determines. Each row is pinned as a doctest in lib/_sage_padic_qq.py.

| # | Input | Sage 10.10 | Sagebrush | Pinned in |
| --- | --- | --- | --- | --- |
| Q1 | `K.<t> = Qq(25, 5); K(5, 3).frobenius()` | `5 + O(5^6)` | `5 + O(5^3)` | `frobenius` |
| Q2 | `K.<t> = Qq(25, 5); K(0, 3).norm()` | `O(5^3)` | `O(5^6)` | `norm` |

## Q1: Frobenius keeps the input's absolute precision

`K(5, 3)` stands for every element 5 + 5^3 y with y in the ring of integers of K. Frobenius is a ring automorphism that preserves valuations, so these elements map to 5 + 5^3 sigma(y), and sigma(y) ranges over all of the ring of integers. The image is therefore known exactly modulo 5^3 and no further. Sage's `5 + O(5^6)` asserts the digits at 5^3, 5^4 and 5^5, but they differ between inputs, for example y = 0 and y = 1.

The same fault in Sage makes `(a*b).frobenius() == a.frobenius()*b.frobenius()` return False for some inexact a and b, although Frobenius is multiplicative. Sagebrush returns True in those cases.

## Q2: the norm of an element known to be divisible by p^n

`K(0, 3)` stands for every 5^3 y with y integral. Its norm is 5^(3f) N(y) with f = 2, so it is divisible by 5^6, and the norm of 5^6 is 5^6 itself. So `O(5^6)` is right and as sharp as possible. Sage's `O(5^3)` is correct but weaker. The precision of nonzero norms and traces agrees with Sage.

## How it was checked

A seeded sweep (`gen_qq.py`) ran against Sage 10.9: seeds 11 and 12 with 700 cases each on Conway moduli, and seed 13 with 500 cases on random moduli irreducible mod p, built with `Qq(q, modulus=f)` and `Qp(p).extension(f)`. It covers Qq and Zq with p in {2, 3, 5, 7}, degree 2 or 3, precision 2 to 8, and the series, terse and val-unit print modes. Elements were random, with integral or rational coefficients, valuation shifts and random precision cuts. The operations were +, -, *, /, powers from -3 to 6, both Frobenius directions, trace, norm, valuations and precisions, residue, Teichmuller lifts, equality, unit_part, polynomial, printing, negation, inversion, Frobenius multiplicativity and the norm identity N(a) = a sigma(a) ... sigma^(f-1)(a). After the fixes, every one of the 1,900 cases agrees with Sage except rows of kind Q1 (frobenius of a precision-cut element, and the multiplicativity check), and of kind Q2 (norm of an inexact zero). Those rows were checked by hand against the arguments above.
