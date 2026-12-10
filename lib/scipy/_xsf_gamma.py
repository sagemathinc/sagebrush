"""SciPy 1.18.1's gamma-function kernels, ported operation for operation so that
scipy.special's gammaln, gammasgn, loggamma and rgamma (complex) give SciPy's
bits: from xsf, SciPy's special-function library (BSD 3-Clause, see NOTICE.md),
include/xsf/cephes/gamma.h (lgam_sgn, lgam_large_x, gammasgn), cephes/trig.h
(sinpi, cospi), trig.h (complex sinpi), loggamma.h (complex loggamma and
rgamma: Stirling's series, the backward recurrence, the Taylor series about 1
and 2, the reflection formula) and its helpers zlog1 and cevalpoly.

C++'s complex arithmetic and <cmath> calls are spelled out here as the
compiled SciPy runs them, so that the last bits agree: complex values are
(re, im) pairs; a product is GCC's (ac - bd, ad + bc); a quotient is libgcc's
__divdc3; std::abs, std::log and std::exp of a complex are glibc's hypot,
clog and cexp; cosh and sinh are glibc's (fdlibm's algorithm); cevalpoly's
std::fma is rounded once.  math.hypot is not glibc's hypot (CPython's is its
own, and Sagebrush's correctly rounded), so glibc's is ported here.
math.log, log1p, exp and expm1 give glibc's bits in Sagebrush; its sin, cos
and atan2 are correctly rounded, where glibc's are wrong in the last bit on
a few inputs in a thousand, so a value that passes through one of those
inputs can differ from SciPy's in its last bit (about 0.2% of complex
loggamma and rgamma values in a sweep of 18,000 points; gammaln, gammasgn and
real loggamma agreed at all of 11,000).
"""

import math as _math

_NAN = float("nan")
_INF = float("inf")
_PI = 3.141592653589793


# ---------------------------------------------------------------- Cephes lgam_sgn
_LOGPI = 1.144729885849400174143427351353058711647
_LS2PI = 0.91893853320467274178
_MAXLGM = 2.556348e305
_GAMMA_A = (8.11614167470508450300E-4, -5.95061904284301438324E-4, 7.93650340457716943945E-4,
            -2.77777777730099687205E-3, 8.33333333333331927722E-2)
_GAMMA_B = (-1.37825152569120859100E3, -3.88016315134637840924E4, -3.31612992738871184744E5,
            -1.16237097492762307383E6, -1.72173700820839662146E6, -8.53555664245765465627E5)
_GAMMA_C = (-3.51815701436523470549E2, -1.70642106651881159223E4, -2.20528590553854454839E5,
            -1.13933444367982507207E6, -2.53252307177582951285E6, -2.01889141433532773231E6)


def _floor(x):
    # (C's floor: a double, and inf and nan unchanged)
    return float(_math.floor(x)) if _math.isfinite(x) else x


def _polevl(x, coef):
    ans = coef[0]
    for c in coef[1:]:
        ans = ans * x + c
    return ans


def _p1evl(x, coef):
    ans = x + coef[0]
    for c in coef[1:]:
        ans = ans * x + c
    return ans


def _c_int(p):
    # (C's int conversion of a double on x86-64: out of range gives INT_MIN)
    return int(p) if -2147483648.0 <= p < 2147483648.0 else -2147483648


def _cephes_sinpi(x):
    s = 1.0
    if _math.copysign(1.0, x) < 0:
        x = -x
        s = -1.0
    if not _math.isfinite(x):
        return _NAN
    r = _math.fmod(x, 2.0)
    if r < 0.5:
        return s * _math.sin(_PI * r)
    if r > 1.5:
        return s * _math.sin(_PI * (r - 2.0))
    return -s * _math.sin(_PI * (r - 1.0))


def _cephes_cospi(x):
    if x < 0.0:
        x = -x
    if not _math.isfinite(x):
        return _NAN
    r = _math.fmod(x, 2.0)
    if r == 0.5:
        return 0.0
    if r < 1.0:
        return -_math.sin(_PI * (r - 0.5))
    return _math.sin(_PI * (r - 1.5))


def _lgam_large_x(x):
    q = (x - 0.5) * _math.log(x) - x + _LS2PI
    if x > 1.0e8:
        return q
    p = 1.0 / (x * x)
    p = ((7.9365079365079365079365e-4 * p - 2.7777777777777777777778e-3) * p + 0.0833333333333333333333) / x
    return q + p


def _lgam_sgn(x):
    """(log|Gamma(x)|, the sign of Gamma(x)): Cephes's lgam_sgn"""
    if not _math.isfinite(x):
        return x, 1
    if x < -34.0:
        q = -x
        w, sign = _lgam_sgn(q)
        p = _floor(q)
        if p == q:
            return _INF, sign
        sign = -1 if (_c_int(p) & 1) == 0 else 1
        z = q - p
        if z > 0.5:
            p += 1.0
            z = p - q
        z = q * _cephes_sinpi(z)
        if z == 0.0:
            return _INF, sign
        return _LOGPI - _math.log(z) - w, sign
    if x < 13.0:
        z = 1.0
        p = 0.0
        u = x
        while u >= 3.0:
            p -= 1.0
            u = x + p
            z *= u
        while u < 2.0:
            if u == 0.0:
                return _INF, 1
            z /= u
            p += 1.0
            u = x + p
        if z < 0.0:
            sign = -1
            z = -z
        else:
            sign = 1
        if u == 2.0:
            return _math.log(z), sign
        p -= 2.0
        x = x + p
        p = x * _polevl(x, _GAMMA_B) / _p1evl(x, _GAMMA_C)
        return _math.log(z) + p, sign
    if x > _MAXLGM:
        return _INF, 1
    if x >= 1000.0:
        return _lgam_large_x(x), 1
    q = (x - 0.5) * _math.log(x) - x + _LS2PI
    p = 1.0 / (x * x)
    return q + _polevl(p, _GAMMA_A) / x, 1


def _gammasgn(x):
    if x != x:
        return x
    if x > 0:
        return 1.0
    if x == 0:
        return _math.copysign(1.0, x)
    if _math.isinf(x):
        return _NAN
    fx = _floor(x)
    if x - fx == 0.0:
        return _NAN
    # (C's static_cast<int>(fx) % 2, INT_MIN beyond int's range)
    return -1.0 if _c_int(fx) % 2 else 1.0


# ---------------------------------------------------------------- C/C++ complex arithmetic, as (re, im) pairs
_DBL_MAX = 1.7976931348623157e308
_DBL_MIN = 2.2250738585072014e-308
_DBL_EPS = 2.220446049250313e-16
_RBIG = _DBL_MAX / 2
_RMAX2 = _RBIG * _DBL_EPS
_RMINSCAL = 4503599627370496.0  # (1 / DBL_EPSILON)


def _cmul(a, b, c, d):
    # (GCC's inline product; __muldc3's recovery where both parts are nan)
    ac, bd, ad, bc = a * c, b * d, a * d, b * c
    x, y = ac - bd, ad + bc
    if x != x and y != y:
        return _muldc3_recover(a, b, c, d, ac, bd, ad, bc)
    return x, y


def _muldc3_recover(a, b, c, d, ac, bd, ad, bc):
    isinf, isnan, cs = _math.isinf, _math.isnan, _math.copysign
    x, y = ac - bd, ad + bc
    recalc = False
    if isinf(a) or isinf(b):
        a = cs(1.0 if isinf(a) else 0.0, a)
        b = cs(1.0 if isinf(b) else 0.0, b)
        if isnan(c):
            c = cs(0.0, c)
        if isnan(d):
            d = cs(0.0, d)
        recalc = True
    if isinf(c) or isinf(d):
        c = cs(1.0 if isinf(c) else 0.0, c)
        d = cs(1.0 if isinf(d) else 0.0, d)
        if isnan(a):
            a = cs(0.0, a)
        if isnan(b):
            b = cs(0.0, b)
        recalc = True
    if not recalc and (isinf(ac) or isinf(bd) or isinf(ad) or isinf(bc)):
        if isnan(a):
            a = cs(0.0, a)
        if isnan(b):
            b = cs(0.0, b)
        if isnan(c):
            c = cs(0.0, c)
        if isnan(d):
            d = cs(0.0, d)
        recalc = True
    if recalc:
        x = _INF * (a * c - b * d)
        y = _INF * (a * d + b * c)
    return x, y


def _cdiv(a, b, c, d):
    """(a + bi) / (c + di) as libgcc's __divdc3 (GCC 12 and later)"""
    fabs = _math.fabs
    if fabs(c) < fabs(d):
        if fabs(d) >= _RBIG:
            a, b, c, d = a / 2, b / 2, c / 2, d / 2
        if fabs(d) < _DBL_EPS:
            a, b, c, d = a * _RMINSCAL, b * _RMINSCAL, c * _RMINSCAL, d * _RMINSCAL
        elif ((fabs(a) < _DBL_MIN and fabs(b) < _RMAX2 and fabs(d) < _RMAX2)
              or (fabs(b) < _DBL_MIN and fabs(a) < _RMAX2 and fabs(d) < _RMAX2)):
            a, b, c, d = a * _RMINSCAL, b * _RMINSCAL, c * _RMINSCAL, d * _RMINSCAL
        ratio = c / d
        denom = (c * ratio) + d
        if fabs(ratio) > _DBL_MIN:
            x = ((a * ratio) + b) / denom
            y = ((b * ratio) - a) / denom
        else:
            x = ((c * (a / d)) + b) / denom
            y = ((c * (b / d)) - a) / denom
    else:
        if fabs(c) >= _RBIG:
            a, b, c, d = a / 2, b / 2, c / 2, d / 2
        if fabs(c) < _DBL_EPS:
            a, b, c, d = a * _RMINSCAL, b * _RMINSCAL, c * _RMINSCAL, d * _RMINSCAL
        elif ((fabs(a) < _DBL_MIN and fabs(b) < _RMAX2 and fabs(c) < _RMAX2)
              or (fabs(b) < _DBL_MIN and fabs(a) < _RMAX2 and fabs(c) < _RMAX2)):
            a, b, c, d = a * _RMINSCAL, b * _RMINSCAL, c * _RMINSCAL, d * _RMINSCAL
        if c == 0.0 and d == 0.0:
            # (0 / 0 in C: nan, which the recovery below turns into infinities)
            x = y = _NAN
        else:
            ratio = d / c
            denom = (d * ratio) + c
        if c == 0.0 and d == 0.0:
            pass
        elif fabs(ratio) > _DBL_MIN:
            x = ((b * ratio) + a) / denom
            y = (b - (a * ratio)) / denom
        else:
            x = (a + (d * (b / c))) / denom
            y = (b - (d * (a / c))) / denom
    if x != x and y != y:
        # (the C99 Annex G recovery of infinities and zeros)
        isinf, isfinite, cs = _math.isinf, _math.isfinite, _math.copysign
        if c == 0.0 and d == 0.0 and (a == a or b == b):
            x = cs(_INF, c) * a
            y = cs(_INF, c) * b
        elif (isinf(a) or isinf(b)) and isfinite(c) and isfinite(d):
            a = cs(1.0 if isinf(a) else 0.0, a)
            b = cs(1.0 if isinf(b) else 0.0, b)
            x = _INF * (a * c + b * d)
            y = _INF * (b * c - a * d)
        elif (isinf(c) or isinf(d)) and isfinite(a) and isfinite(b):
            c = cs(1.0 if isinf(c) else 0.0, c)
            d = cs(1.0 if isinf(d) else 0.0, d)
            x = 0.0 * (a * c + b * d)
            y = 0.0 * (b * c - a * d)
    return x, y


def _fma(a, b, c):
    """a * b + c rounded once (C's fma): the exact value as a ratio of integers with a power-of-2
    denominator, and int / int, which rounds once"""
    if not (_math.isfinite(a) and _math.isfinite(b) and _math.isfinite(c)):
        return a * b + c
    na, da = a.as_integer_ratio()
    nb, db = b.as_integer_ratio()
    nc, dc = c.as_integer_ratio()
    d = da * db
    if dc >= d:
        num, den = na * nb * (dc // d) + nc, dc
    else:
        num, den = na * nb + nc * (d // dc), d
    if num == 0:
        # (an exact zero: +0, or -0 when a * b and c are both -0, as IEEE's sum gives)
        return a * b + c
    try:
        return num / den
    except OverflowError:
        return _math.copysign(_INF, num)


def _hypot_kernel(ax, ay):
    h = _math.sqrt(ax * ax + ay * ay)
    if h <= 2.0 * ay:
        delta = h - ay
        t1 = ax * (2.0 * delta - ax)
        t2 = (delta - 2.0 * (ax - ay)) * delta
    else:
        delta = h - ax
        t1 = 2.0 * delta * (ax - 2.0 * ay)
        t2 = (4.0 * delta - ay) * ay + delta * delta
    return h - (t1 + t2) / (2.0 * h)


def _hypot(x, y):
    """glibc's hypot (its kernel without fused multiply-adds: Borges's correction), which C's
    std::abs(complex) calls; math.hypot is CPython's own, correctly rounded"""
    if not (_math.isfinite(x) and _math.isfinite(y)):
        if _math.isinf(x) or _math.isinf(y):
            return _INF
        return x + y
    x, y = abs(x), abs(y)
    ax, ay = (y, x) if x < y else (x, y)
    if ax > 6.703903964971299e+153:  # (2^511)
        if ay <= ax * 5.551115123125783e-17:  # (2^-54)
            return ax + ay
        return _hypot_kernel(ax * 2.409919865102884e-181, ay * 2.409919865102884e-181) / 2.409919865102884e-181
    if ay < 6.717876107567089e-139:  # (2^-459)
        if ax >= ay / 5.551115123125783e-17:
            return ax + ay
        return _hypot_kernel(ax / 2.409919865102884e-181, ay / 2.409919865102884e-181) * 2.409919865102884e-181
    if ay <= ax * 5.551115123125783e-17:
        return ax + ay
    return _hypot_kernel(ax, ay)


def _mul_split(x, y):
    # (x * y = hi + lo exactly, Dekker's product)
    hi = x * y
    s = 134217729.0
    t = s * x
    xh = t - (t - x)
    xl = x - xh
    t = s * y
    yh = t - (t - y)
    yl = y - yh
    lo = ((xh * yh - hi) + xh * yl + xl * yh) + xl * yl
    return hi, lo


def _x2y2m1(x, y):
    """x^2 + y^2 - 1, as glibc's __x2y2m1 (x in [1/2, 1))"""
    v = [0.0] * 5
    v[1], v[0] = _mul_split(x, x)
    v[3], v[2] = _mul_split(y, y)
    v[4] = -1.0
    v.sort(key=abs)
    for i in range(4):
        hi = v[i + 1] + v[i]
        lo = (v[i + 1] - hi) + v[i]
        v[i + 1], v[i] = hi, lo
        v[i + 1:] = sorted(v[i + 1:], key=abs)
    return v[4] + v[3] + v[2] + v[1] + v[0]


def _clog(re, im):
    """the principal complex log, as glibc's clog"""
    if re == 0 and im == 0:
        i = _PI if _math.copysign(1.0, re) < 0 else 0.0
        return -_INF, _math.copysign(i, im)
    if re == re and im == im:
        absx, absy = abs(re), abs(im)
        scale = 0
        if absx < absy:
            absx, absy = absy, absx
        if absx > _DBL_MAX / 2:
            scale = -1
            absx = _math.ldexp(absx, -1)
            absy = _math.ldexp(absy, -1) if absy >= _DBL_MIN * 2 else 0.0
        elif absx < _DBL_MIN and absy < _DBL_MIN:
            scale = 53
            absx = _math.ldexp(absx, 53)
            absy = _math.ldexp(absy, 53)
        if absx == 1 and scale == 0:
            r = _math.log1p(absy * absy) / 2
        elif 1 < absx < 2 and absy < 1 and scale == 0:
            d2m1 = (absx - 1) * (absx + 1)
            if absy >= _DBL_EPS:
                d2m1 += absy * absy
            r = _math.log1p(d2m1) / 2
        elif 0.5 <= absx < 1 and absy < _DBL_EPS / 2 and scale == 0:
            d2m1 = (absx - 1) * (absx + 1)
            r = _math.log1p(d2m1) / 2
        elif 0.5 <= absx < 1 and scale == 0 and absx * absx + absy * absy >= 0.5:
            r = _math.log1p(_x2y2m1(absx, absy)) / 2
        elif absx == _INF:
            r = _INF
        else:
            r = _math.log(_hypot(absx, absy)) - scale * 0.6931471805599453
        return r, _math.atan2(im, re)
    if _math.isinf(re) or _math.isinf(im):
        return _INF, _NAN
    return _NAN, _NAN


def _exp(x):
    try:
        return _math.exp(x)
    except OverflowError:
        return _INF


_T709 = 709.0


def _cexp(re, im):
    """the complex exponential, as glibc's cexp"""
    if _math.isfinite(re):
        if _math.isfinite(im):
            if abs(im) > _DBL_MIN:
                sinix, cosix = _math.sin(im), _math.cos(im)
            else:
                sinix, cosix = im, 1.0
            if re > _T709:
                exp_t = _math.exp(_T709)
                re -= _T709
                sinix *= exp_t
                cosix *= exp_t
                if re > _T709:
                    re -= _T709
                    sinix *= exp_t
                    cosix *= exp_t
            if re > _T709:
                return _DBL_MAX * cosix, _DBL_MAX * sinix
            e = _math.exp(re)
            return e * cosix, e * sinix
        return _NAN, _NAN
    if _math.isinf(re):
        if _math.isfinite(im):
            value = 0.0 if re < 0 else _INF
            if im == 0:
                return value, im
            if abs(im) > _DBL_MIN:
                sinix, cosix = _math.sin(im), _math.cos(im)
            else:
                sinix, cosix = im, 1.0
            return _math.copysign(value, cosix), _math.copysign(value, sinix)
        if re > 0:
            return _INF, _NAN
        return 0.0, _math.copysign(0.0, im)
    return _NAN, (im if im == 0 else _NAN)


def _cosh(x):
    """cosh as glibc's (fdlibm's algorithm over glibc's exp)"""
    ax = abs(x)
    if ax != ax or ax == _INF:
        return x * x
    if ax < 0.3465735912322998:  # (high word < 0x3fd62e43)
        if ax < 2.7755575615628914e-17:  # (high word < 0x3c800000)
            return 1.0
        t = _math.expm1(ax)
        w = 1.0 + t
        return 1.0 + (t * t) / (w + w)
    if ax < 22.0:
        t = _math.exp(ax)
        return 0.5 * t + 0.5 / t
    if ax < 709.7822265625:            # (high word < 0x40862E42)
        return 0.5 * _math.exp(ax)
    if ax <= 7.10475860073943863426e+02:
        w = _math.exp(0.5 * ax)
        t = 0.5 * w
        return t * w
    return _INF


def _sinh(x):
    """sinh as glibc's (fdlibm's algorithm over glibc's exp)"""
    if x != x or abs(x) == _INF:
        return x + x
    h = -0.5 if x < 0 else 0.5
    ax = abs(x)
    if ax < 22.0:
        if ax < 3.725290298461914e-09:  # (high word < 0x3e300000)
            return x
        t = _math.expm1(ax)
        if ax < 1.0:
            return h * (2.0 * t - t * t / (t + 1.0))
        return h * (t + t / (t + 1.0))
    if ax < 709.7822265625:
        return h * _math.exp(ax)
    if ax <= 7.10475860073943863426e+02:
        w = _math.exp(0.5 * ax)
        t = h * w
        return t * w
    return x * 1.0e307 * 1.0e307


def _csinpi(re, im):
    """sin(pi z), xsf's sinpi(complex)"""
    piy = _PI * im
    abspiy = abs(piy)
    sinpix = _cephes_sinpi(re)
    cospix = _cephes_cospi(re)
    if abspiy < 700:
        return sinpix * _cosh(piy), cospix * _sinh(piy)
    exphpiy = _exp(abspiy / 2)
    if exphpiy == _INF:
        coshfac = _math.copysign(0.0, sinpix) if sinpix == 0.0 else _math.copysign(_INF, sinpix)
        sinhfac = _math.copysign(0.0, cospix) if cospix == 0.0 else _math.copysign(_INF, cospix)
        return coshfac, sinhfac
    coshfac = 0.5 * sinpix * exphpiy
    sinhfac = 0.5 * cospix * exphpiy
    return coshfac * exphpiy, sinhfac * exphpiy


# ---------------------------------------------------------------- xsf's complex loggamma and rgamma
_HLOG2PI = 0.918938533204672742
_LG_LOGPI = 1.1447298858494001741434262
_STIRLING = (-2.955065359477124183E-2, 6.4102564102564102564E-3, -1.9175269175269175269E-3,
             8.4175084175084175084E-4, -5.952380952380952381E-4, 7.9365079365079365079E-4,
             -2.7777777777777777778E-3, 8.3333333333333333333E-2)
_TAYLOR = (-4.3478266053040259361E-2, 4.5454556293204669442E-2, -4.7619070330142227991E-2,
           5.000004769810169364E-2, -5.2631679379616660734E-2, 5.5555767627403611102E-2,
           -5.8823978658684582339E-2, 6.2500955141213040742E-2, -6.6668705882420468033E-2,
           7.1432946295361336059E-2, -7.6932516411352191473E-2, 8.3353840546109004025E-2,
           -9.0954017145829042233E-2, 1.0009945751278180853E-1, -1.1133426586956469049E-1,
           1.2550966952474304242E-1, -1.4404989676884611812E-1, 1.6955717699740818995E-1,
           -2.0738555102867398527E-1, 2.7058080842778454788E-1, -4.0068563438653142847E-1,
           8.2246703342411321824E-1, -5.7721566490153286061E-1)


def _cevalpoly(coeffs, re, im):
    """the real polynomial coeffs (highest first) at re + i im, xsf's cevalpoly (Knuth 4.6.4 (3))"""
    a = coeffs[0]
    b = coeffs[1]
    r = 2 * re
    s = re * re + im * im
    for c in coeffs[2:]:
        tmp = b
        b = _fma(-s, a, c)
        a = _fma(r, a, tmp)
    return re * a + b, im * a


def _lg_stirling(re, im):
    rr, ri = _cdiv(1.0, 0.0, re, im)
    zr, zi = _cdiv(rr, ri, re, im)
    pr, pi_ = _cevalpoly(_STIRLING, zr, zi)
    tr, ti = _cmul(rr, ri, pr, pi_)
    lr, li = _clog(re, im)
    ar, ai = _cmul(re - 0.5, im, lr, li)
    return ar - re + _HLOG2PI + tr, ai - im + ti


def _lg_recurrence(re, im):
    signflips = 0
    sb = False
    sr, si = re, im
    re += 1.0
    while re <= 7.0:
        sr, si = _cmul(sr, si, re, im)
        nsb = _math.copysign(1.0, si) < 0
        if nsb and not sb:
            signflips += 1
        sb = nsb
        re += 1.0
    ar, ai = _lg_stirling(re, im)
    lr, li = _clog(sr, si)
    f = signflips * 2 * _PI
    return (ar - lr) - 0.0 * f, (ai - li) - f


def _lg_taylor(re, im):
    re -= 1.0
    pr, pi_ = _cevalpoly(_TAYLOR, re, im)
    return _cmul(re, im, pr, pi_)


def _zlog1(re, im):
    """log z, by its series about 1 within 0.1 of 1 (xsf's zlog1)"""
    if _hypot(re - 1.0, im) > 0.1:
        return _clog(re, im)
    re -= 1.0
    cr, ci = -1.0, 0.0
    rr, ri = 0.0, 0.0
    for n in range(1, 17):
        cr, ci = _cmul(cr, ci, -re, -im)
        rr += cr / float(n)
        ri += ci / float(n)
        qr, qi = _cdiv(rr, ri, cr, ci)
        if _hypot(qr, qi) < _DBL_EPS:
            break
    return rr, ri


def _xsf_loggamma(re, im):
    """the principal branch of log Gamma at re + i im, as xsf's loggamma(complex)"""
    if re != re or im != im:
        return _NAN, _NAN
    if re <= 0 and re == _floor(re) and im == 0:
        return _NAN, _NAN
    if re > 7.0 or abs(im) > 7.0:
        return _lg_stirling(re, im)
    if _hypot(re - 1.0, im) < 0.2:
        return _lg_taylor(re, im)
    if _hypot(re - 2.0, im) < 0.2:
        ar, ai = _zlog1(re - 1.0, im)
        br, bi = _lg_taylor(re - 1.0, im)
        return ar + br, ai + bi
    if re < 0.1:
        tmp = _math.copysign(2 * _PI, im) * _floor(0.5 * re + 0.25)
        sr, si = _csinpi(re, im)
        lr, li = _clog(sr, si)
        gr, gi = _xsf_loggamma(-re + 1.0, -im)
        return (_LG_LOGPI - lr) - gr, (tmp - li) - gi
    if _math.copysign(1.0, im) > 0:
        return _lg_recurrence(re, im)
    r, i = _lg_recurrence(re, -im)
    return r, -i


def _xsf_rgamma(re, im):
    if not (_math.isfinite(re) and _math.isfinite(im)):
        return _NAN, _NAN
    if re <= 0 and re == _floor(re) and im == 0:
        return 0.0, 0.0
    lr, li = _xsf_loggamma(re, im)
    return _cexp(-lr, -li)
