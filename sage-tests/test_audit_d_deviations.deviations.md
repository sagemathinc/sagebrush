# test_audit_d_deviations: recorded deviations from Sage 10.10
Every line but line 5 (the same in both) is Sagebrush's output; Sage's value and the reason follow.
- Line 1, `A.LLL(delta=1)`: Sage raises ReductionError. The reduction exists: the test checks that the basis is T*A with T unimodular and is reduced for delta = 1.
- Lines 2 and 3, `polylog(1, RR(3))` and `dilog(RDF(2))`: Sage prints the real parts only, -0.693147180559945 and 2.46740110027234. Li_1(z) = -log(1 - z), so Li_1(3) = -log(-2) = -log(2) - I*pi (which is also what Sage's own `CC(log(-2.0))` gives), and Li_2(2) = pi^2/4 - I*pi*log(2) on the same side of the cut.
- Line 4, `limit((a - y)*x + 1, x=oo)` under `assume(a == y)`: Sage returns 0. The function is the constant 1.
- Lines 6 and 7, `solve(x == 5, x)` with x assumed an integer and `solve(x == 3, x)` with x assumed even: Sage raises TypeError. 5 is an integer; 3 is not even.
- Lines 8 and 9, `limit(0^x, x=0)` and `limit(0^x, x=-1)`: Sage returns 0. 0^x is undefined for x < 0, so neither two-sided limit exists; Sagebrush refuses.
