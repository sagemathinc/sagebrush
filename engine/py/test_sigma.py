"""Sage's sigma(n, k) in the CPython package, with the package's own Integer
(what its preparser makes of literals) as well as Python ints:

- n == 0 with an integer k raises Sage 10.10's ArithmeticError (factorization
  of 0 is not defined), not divisors' ValueError;
- an integer n != 0 and an integer k >= 0 take the product over n's prime
  powers: divisors() is never called (it is replaced by one that fails);
- the values match the sum over divisors on a grid, and Sage 10.10's on the
  rows of sage-tests/test_sigma;
- sigma(2, 2^29), whose 2^(2^30) numerator would pass the runtime's integer
  limit, answers: sigma(2, 2^29) >> 2^29 is 1, as in Sage 10.10.

    python engine/py/test_sigma.py
    node dist/src/cli.js engine/py/test_sigma.py
"""
try:
    import sagebrush.sage  # noqa: F401  (the native wheel: the Sage layer's names)
except ImportError:
    pass  # (pyjs, through the CLI: node dist/src/cli.js engine/py/test_sigma.py)
import sage_all as S

Integer = S.Integer
F20 = 2432902008176640000

for z in (0, Integer(0), 0.0, False):
    for k in (1, Integer(2), 0, -1):
        try:
            S.sigma(z, k)
        except ArithmeticError as e:
            assert str(e) == "factorization of 0 is not defined", e
        else:
            raise AssertionError("sigma(%r, %r) did not raise" % (z, k))

real = S.divisors
grid = [(n, k) for n in list(range(1, 200)) + [-12, 360, 2 ** 20, 3 ** 7 * 5 ** 3, 10 ** 6 + 3] for k in range(0, 5)]
want = {(n, k): sum(d ** k for d in real(n)) for n, k in grid}


def no_divisors(n):
    raise AssertionError("sigma called divisors(%r)" % (n,))


S.divisors = no_divisors
try:
    for n, k in grid:
        for nn, kk in ((n, k), (Integer(n), Integer(k)), (Integer(n), k), (n, Integer(k))):
            got = S.sigma(nn, kk)
            assert got == want[(n, k)], (n, k, got)
    assert S.sigma(Integer(F20), Integer(0)) == 41040
    assert S.sigma(Integer(F20)) == 13891399238731734720
    assert S.sigma(Integer(-12), Integer(2)) == 210
    assert S.sigma(True) == 1 and S.sigma(6, True) == 12
    assert S.sigma(6.0) == 12
    big = Integer(2) ** 29
    assert (S.sigma(2, big) >> big) == 1
    assert (S.sigma(Integer(2), big) >> big) == 1
finally:
    S.divisors = real

print("test_sigma: ok (%d grid cases x 4 argument types)" % len(grid))
