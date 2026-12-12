# mpmath's iv intervals contain the true value (design/mpmath-core.md: iv is a rigorous enclosure). Each line is
# a count of containment failures, or an exact interval, read by test/mpmath-iv-containment.test.ts. True values
# are mpmath's own at the interval's precision + 400 bits. Under the 'python' backend (the rollback, upstream's
# intervals) the counts are upstream mpmath 1.3.0's, which can miss.
import mpmath, random
from mpmath import iv, mp
print("backend", mpmath.libmp.BACKEND)
# The inputs share bit 101. Dropping that bit from the smaller operand
# moves the rounded difference across a power of two (Sagebrush #2399).
for prec in (2, 24, 53, 113, 256):
    boundary = 1 << (prec + 106)
    shared = 1 << 101
    iv.prec = prec + 107
    a, b = iv.mpf(boundary + shared), iv.mpf(shared + 1)
    exact = iv.mpf(boundary - 1)
    negative = -exact
    iv.prec = prec
    print("subtraction at", prec, "bits:", exact in (a - b), negative in (b - a))
fails = 0
for prec in [1, 2, 3, 8, 24, 53, 64, 113]:
    for k in range(1, 301):
        iv.prec = prec
        x = iv.mpf(1) + iv.mpf(2) ** -k
        r = iv.log(x)
        mp.prec = prec + 400
        if not (mp.mpf(r.a) <= mp.log(mp.mpf(x.a)) and mp.log(mp.mpf(x.b)) <= mp.mpf(r.b)):
            fails += 1
print("log of 1 + 2^-k, k = 1..300, 8 precisions: 2400 cases,", fails, "miss")
random.seed(2401)
fns = {"exp": (iv.exp, mp.exp), "log": (iv.log, mp.log), "atan": (lambda z: iv.atan2(z, 1), lambda z: mp.atan2(z, 1)),
       "sin": (iv.sin, mp.sin), "cos": (iv.cos, mp.cos)}
cnt = {n: 0 for n in fns}; bad = {n: 0 for n in fns}
for prec in [1, 2, 3, 8, 24, 53, 64, 113]:
    for k in range(1, 130, 3):
        for base in (2.0 ** -k, 1 + 2.0 ** -k, 1 - 2.0 ** -k, -(2.0 ** -k), random.random() * 2.0 ** random.randint(-60, 10)):
            for name, (f, tf) in fns.items():
                if name == "log" and base <= 0:
                    continue
                iv.prec = prec
                x = iv.mpf(base)
                r = f(x)
                mp.prec = prec + 400
                vals = [tf(mp.mpf(x.a)), tf(mp.mpf(x.b))]
                cnt[name] += 1
                if not (mp.mpf(r.a) <= min(vals) and max(vals) <= mp.mpf(r.b)):
                    bad[name] += 1
for name in fns:
    print("near ties,", name, ":", cnt[name], "cases,", bad[name], "miss")
iv.prec = 24
print("log(1 + 2^-21) at 24 bits:", iv.log(iv.mpf(1) + iv.mpf(2) ** -21)._mpi_)
iv.prec = 53
print("exact:", iv.exp(0)._mpi_, iv.log(1)._mpi_, iv.atan2(0, 1)._mpi_)
print("pi:", iv.pi._mpi_)
# the gamma family: gamma, rgamma, loggamma and factorial near ties, the reported small cases, and exact values
iv.prec = 3
x = iv.mpf(2) ** -24
print("gamma, rgamma of 2^-24 at 3 bits:", iv.gamma(x)._mpi_, iv.rgamma(x)._mpi_)
iv.prec = 24
print("loggamma(1/4) at 24 bits:", iv.loggamma(iv.mpf(1) / 4)._mpi_)
iv.prec = 53
print("exact:", iv.gamma(5)._mpi_, iv.rgamma(3)._mpi_, iv.loggamma(1)._mpi_, iv.loggamma(2)._mpi_, iv.factorial(4)._mpi_, iv.rgamma(-2)._mpi_)
big = iv.mpf(mp.mpf((0, 1, 10 ** 12, 1)))
print("loggamma(2^(10^12)), an integer never expanded:", iv.loggamma(big)._mpi_)
random.seed(2476)
gfns = {"gamma": (iv.gamma, mp.gamma), "rgamma": (iv.rgamma, mp.rgamma), "loggamma": (iv.loggamma, mp.loggamma), "factorial": (iv.factorial, mp.factorial)}
gcnt = {n: 0 for n in gfns}; gbad = {n: 0 for n in gfns}
for prec in [2, 3, 5, 8, 16, 24, 53, 64]:
    for k in range(1, 61, 2):
        for base in (2.0 ** -k, 1 + 2.0 ** -k, 2 - 2.0 ** -k, 0.25 + 2.0 ** -k, random.uniform(0.01, 30), float(k)):
            for name, (f, tf) in gfns.items():
                iv.prec = prec
                x = iv.mpf(base)
                r = f(x)
                mp.prec = prec + 400
                vals = [tf(mp.mpf(x.a)), tf(mp.mpf(x.b))]
                gcnt[name] += 1
                if not (mp.mpf(r.a) <= min(vals) and max(vals) <= mp.mpf(r.b)):
                    gbad[name] += 1
for name in gfns:
    print("near ties,", name, ":", gcnt[name], "cases,", gbad[name], "miss")
# the outward correction itself, given an endpoint far on the wrong side of exp(-3): a ceiling of the wrong
# sign (-2^-20) or far below (2^-40), a floor far above (1, 2^40). The bound is rounded outward once, so each
# returns at once with the prec-bit number next to exp(-3) on the endpoint's side (a stepping correction never
# returned from the wrong sign, and took about 2^prec steps a binade from the others)
if mpmath.libmp.BACKEND == "sagebrush":
    from mpmath.libmp import libmpi as M
    from mpmath.libmp import from_int, from_man_exp, mpf_exp, round_ceiling, round_floor
    for prec in (10, 24, 53):
        for rnd, bads in ((round_ceiling, (from_man_exp(-1, -20), from_man_exp(1, -40))),
                          (round_floor, (from_man_exp(1, 0), from_man_exp(1, 40)))):
            for bad in bads:
                f = lambda p, r, bad=bad, prec=prec: bad if p == prec else mpf_exp(from_int(-3), p, r)
                v = M._mpi_outward(f, rnd, prec)
                print("outward", rnd, prec, "from", bad, ":", v == mpf_exp(from_int(-3), prec, rnd), v)
else:
    print("outward: the python backend has no outward correction")
