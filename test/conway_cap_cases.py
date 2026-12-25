# Sage mode with no work limit (the default): a cold Conway search stops,
# with NotImplementedError asking for modulus= and the polynomial cache as
# it was, after _sage_ff.CONWAY_CAP of work, or at once when the field is
# plainly out of reach; the search with the constant term fixed finds what
# a limited search (a policy's ff.conway_work) finds.  Run by
# test/conway-sage.test.ts; test/conway_cap_cases.out is its output.
import _sage_ff as sff
from sage_all import GF, conway_polynomial

CAP = sff.CONWAY_CAP
print("cap", CAP, sff.CONWAY_WORK)
EXACT = 244971  # GF(3^6)'s cold charge with no work limit


def attempt(label, cap, f):
    sff._CONWAY.clear()
    sff.CONWAY_CAP = cap
    try:
        print(label, "admitted", f())
    except NotImplementedError as e:
        print(label, "refused", type(e).__name__, sff._CONWAY == {}, e)
    finally:
        sff.CONWAY_CAP = CAP


attempt("GF short", EXACT - 1, lambda: GF(3 ** 6, "a"))
attempt("GF prefix short", EXACT - 1, lambda: GF(3 ** 6))
attempt("conway_polynomial short", EXACT - 1, lambda: conway_polynomial(3, 6))
attempt("GF exact", EXACT, lambda: GF(3 ** 6, "a").modulus())
attempt("conway_polynomial exact", EXACT, lambda: conway_polynomial(3, 6))
# plainly out of reach: refused before any work (a cap of 0 not reached)
for p, n in ((2, 64), (2, 40), (2, 128), (3, 100), (2 ** 521 - 1, 1)):
    attempt("at once %d^%d" % (p, n) if p < 10 ** 6 else "at once M521", 0, lambda: conway_polynomial(p, n))
attempt("GF at once", 0, lambda: GF(2 ** 64, "a"))
# within reach: found, as Sage's own table has them
for q in (10007 ** 2, 65537 ** 2, 2 ** 25):
    attempt("found %d" % q, CAP, lambda: list(GF(q, "a").modulus()))
attempt("found 2^61-1", CAP, lambda: conway_polynomial(2 ** 61 - 1, 1))
# the shortcut finds the polynomial the full search finds
for p, n in ((3, 4), (5, 3), (7, 2), (3, 6), (5, 4), (11, 2), (13, 3), (3, 5), (7, 3), (5, 6), (3, 8)):
    sff._CONWAY.clear()
    fast = sff._conway(p, n)
    sff._CONWAY.clear()
    print("same", p, n, fast == sff._conway(p, n, [10 ** 15]))
# a cubic over a large prime: the constant term is all that C_{p,1} fixes, so
# few candidates are tried and the field is not out of reach
for p in (257, 1009, 1000003, 10 ** 9 + 7, 2 ** 31 - 1, 10 ** 12 + 39):
    attempt("cubic %d" % p, CAP, lambda: list(GF(p ** 3, "a").modulus()))
