# Ported from CPython 3.14.10 Lib/random.py (PSF License; see cdn/LICENSE-CPython.txt): see NOTICE.md. The code of
# Random's longer distributions, unchanged but for the indentation. The methods of random.Random call it, so that
# "import random" doesn't load it.
from math import log as _log, exp as _exp, pi as _pi, e as _e, sqrt as _sqrt, acos as _acos
from math import cos as _cos, floor as _floor, lgamma as _lgamma, fabs as _fabs, log2 as _log2, tau as TWOPI
from _operator import index as _index

LOG4 = _log(4.0)
NV_MAGICCONST = 4 * _exp(-0.5) / _sqrt(2.0)
SG_MAGICCONST = 1.0 + _log(4.5)


def triangular(self, low=0.0, high=1.0, mode=None):
    u = self.random()
    try:
        c = 0.5 if mode is None else (mode - low) / (high - low)
    except ZeroDivisionError:
        return low
    if u > c:
        u = 1.0 - u
        c = 1.0 - c
        low, high = high, low
    return low + (high - low) * _sqrt(u * c)


def normalvariate(self, mu=0.0, sigma=1.0):
    # Uses Kinderman and Monahan method. Reference: Kinderman,
    # A.J. and Monahan, J.F., "Computer generation of random
    # variables using the ratio of uniform deviates", ACM Trans
    # Math Software, 3, (1977), pp257-260.

    random = self.random
    while True:
        u1 = random()
        u2 = 1.0 - random()
        z = NV_MAGICCONST * (u1 - 0.5) / u2
        zz = z * z / 4.0
        if zz <= -_log(u2):
            break
    return mu + z * sigma


def vonmisesvariate(self, mu, kappa):
    # Based upon an algorithm published in: Fisher, N.I.,
    # "Statistical Analysis of Circular Data", 1993.

    # Thanks to Magnus Kessler for a correction to the
    # implementation of step 4.

    random = self.random
    if kappa <= 1e-6:
        return TWOPI * random()

    s = 0.5 / kappa
    r = s + _sqrt(1.0 + s * s)

    while True:
        u1 = random()
        z = _cos(_pi * u1)

        d = z / (r + z)
        u2 = random()
        if u2 < 1.0 - d * d or u2 <= (1.0 - d) * _exp(d):
            break

    q = 1.0 / r
    f = (q + z) / (1.0 + q * z)
    u3 = random()
    if u3 > 0.5:
        theta = (mu + _acos(f)) % TWOPI
    else:
        theta = (mu - _acos(f)) % TWOPI

    return theta


def gammavariate(self, alpha, beta):
    # Warning: a few older sources define the gamma distribution in terms
    # of alpha > -1.0
    if alpha <= 0.0 or beta <= 0.0:
        raise ValueError('gammavariate: alpha and beta must be > 0.0')

    random = self.random
    if alpha > 1.0:

        # Uses R.C.H. Cheng, "The generation of Gamma
        # variables with non-integral shape parameters",
        # Applied Statistics, (1977), 26, No. 1, p71-74

        ainv = _sqrt(2.0 * alpha - 1.0)
        bbb = alpha - LOG4
        ccc = alpha + ainv

        while True:
            u1 = random()
            if not 1e-7 < u1 < 0.9999999:
                continue
            u2 = 1.0 - random()
            v = _log(u1 / (1.0 - u1)) / ainv
            x = alpha * _exp(v)
            z = u1 * u1 * u2
            r = bbb + ccc * v - x
            if r + SG_MAGICCONST - 4.5 * z >= 0.0 or r >= _log(z):
                return x * beta

    elif alpha == 1.0:
        # expovariate(1/beta)
        return -_log(1.0 - random()) * beta

    else:
        # alpha is between 0 and 1 (exclusive)
        # Uses ALGORITHM GS of Statistical Computing - Kennedy & Gentle
        while True:
            u = random()
            b = (_e + alpha) / _e
            p = b * u
            if p <= 1.0:
                x = p ** (1.0 / alpha)
            else:
                x = -_log((b - p) / alpha)
            u1 = random()
            if p > 1.0:
                if u1 <= x ** (alpha - 1.0):
                    break
            elif u1 <= _exp(-x):
                break
        return x * beta


def betavariate(self, alpha, beta):
    ## See
    ## http://mail.python.org/pipermail/python-bugs-list/2001-January/003752.html
    ## for Ivan Frohne's insightful analysis of why the original implementation:
    ##
    ##    def betavariate(self, alpha, beta):
    ##        # Discrete Event Simulation in C, pp 87-88.
    ##
    ##        y = self.expovariate(alpha)
    ##        z = self.expovariate(1.0/beta)
    ##        return z/(y+z)
    ##
    ## was dead wrong, and how it probably got that way.

    # This version due to Janne Sinkkonen, and matches all the std
    # texts (e.g., Knuth Vol 2 Ed 3 pg 134 "the beta distribution").
    y = self.gammavariate(alpha, 1.0)
    if y:
        return y / (y + self.gammavariate(beta, 1.0))
    return 0.0


def binomialvariate(self, n=1, p=0.5):
    # Error check inputs and handle edge cases
    if n < 0:
        raise ValueError("n must be non-negative")
    if p <= 0.0 or p >= 1.0:
        if p == 0.0:
            return 0
        if p == 1.0:
            return n
        raise ValueError("p must be in the range 0.0 <= p <= 1.0")

    random = self.random

    # Fast path for a common case
    if n == 1:
        return _index(random() < p)

    # Exploit symmetry to establish:  p <= 0.5
    if p > 0.5:
        return n - self.binomialvariate(n, 1.0 - p)

    if n * p < 10.0:
        # BG: Geometric method by Devroye with running time of O(np).
        # https://dl.acm.org/doi/pdf/10.1145/42372.42381
        x = y = 0
        c = _log2(1.0 - p)
        if not c:
            return x
        while True:
            try:
                y += _floor(_log2(random()) / c) + 1
            except ValueError:
                # Reject case where random() returned 0.0
                continue
            if y > n:
                return x
            x += 1

    # BTRS: Transformed rejection with squeeze method by Wolfgang Hörmann
    # https://citeseerx.ist.psu.edu/viewdoc/download?doi=10.1.1.47.8407&rep=rep1&type=pdf
    assert n*p >= 10.0 and p <= 0.5

    setup_complete = False
    spq = _sqrt(n * p * (1.0 - p))  # Standard deviation of the distribution
    b = 1.15 + 2.53 * spq
    a = -0.0873 + 0.0248 * b + 0.01 * p
    c = n * p + 0.5
    vr = 0.92 - 4.2 / b

    while True:

        u = random()
        u -= 0.5
        us = 0.5 - _fabs(u)
        try:
            k = _floor((2.0 * a / us + b) * u + c)
        except ZeroDivisionError:
            # Reject case where random() returned 0.0
            continue
        if k < 0 or k > n:
            continue
        v = random()

        # The early-out "squeeze" test substantially reduces
        # the number of acceptance condition evaluations.
        if us >= 0.07 and v <= vr:
            return k

        if not setup_complete:
            alpha = (2.83 + 5.1 / b) * spq
            lpq = _log(p / (1.0 - p))
            m = _floor((n + 1) * p)         # Mode of the distribution
            h = _lgamma(m + 1) + _lgamma(n - m + 1)
            setup_complete = True           # Only needs to be done once

        # Acceptance-rejection test.
        # Note, the original paper erroneously omits the call to log(v)
        # when comparing to the log of the rescaled binomial distribution.
        v *= alpha / (a / (us * us) + b)
        if _log(v) <= h - _lgamma(k + 1) - _lgamma(n - k + 1) + (k - m) * lpq:
            return k
