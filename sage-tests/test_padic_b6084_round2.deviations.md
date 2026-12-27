# test_padic_b6084_round2: deviations from Sage 10.10

Lines of `test_padic_b6084_round2.out` that are Sagebrush's; every other line is Sage's.

A result keeps the precision that its input has, and an element of an extension that lies in the ground field converts to it (`design/sage-deviations.md`, "p-adic zeros keep their precision").

| Line | Sage 10.10 | Sagebrush |
| --- | --- | --- |
| 505 | `B(W(0,3)) => 0` | `B(W(0,3)) => O(3^2)` |
| 506 | `B(w^2) => NotImplementedError` | `B(w^2) => 3 + O(3^5)` |
| 507 | `W(3) in B => NotImplementedError` | `W(3) in B => True` |
| 508 | `K(0,1)==B['x'](3) => False` | `K(0,1)==B['x'](3) => True` |
| 509 | `Zp(3,4)(Zq(9,4,names="u")(1,-1)) => 0` | `Zp(3,4)(Zq(9,4,names="u")(1,-1)) => O(3^-1)` |
| 510 | `PL([1,L(0,1)])*PL([1,L(0,1)]) => 1 + O(5^4)` | `PL([1,L(0,1)])*PL([1,L(0,1)]) => 1 + O(5^4) + O(5)*z + O(5^2)*z^2` |
| 511 | `PL([1,L(0,2)],3)+PL([1,0,L(0,1)],3) => 2 + O(5^4) + O(z^3)` | `PL([1,L(0,2)],3)+PL([1,0,L(0,1)],3) => 2 + O(5^4) + O(5^2)*z + O(5)*z^2 + O(z^3)` |
| 512 | `PL([1,L(0,1)]).integral() => (1 + O(5^4))*z` | `PL([1,L(0,1)]).integral() => (1 + O(5^4))*z + O(5)*z^2` |
| 513 | `PE([1,E(0,1)]).derivative() => 0` | `PE([1,E(0,1)]).derivative() => O(e)` |
