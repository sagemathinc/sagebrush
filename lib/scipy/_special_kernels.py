"""Real scalar kernels for scipy.special. Ported from the xsf/Cephes
headers in SciPy 1.18.1 (see NOTICE.md for sources and licenses).
"""

import math
import _special as _S

_EPS = 2.0 ** -53
_NAN = float("nan")
_INF = float("inf")


def _poly(x, coefficients):
    p = coefficients[0]
    for c in coefficients[1:]:
        p = p * x + c
    return p


def log_gamma(x):
    # Cephes lgam, Stirling branch. Keep the correction separate from
    # the constant term to preserve rounding in exponentials.
    if x < 13:
        return math.lgamma(x)
    return (x - 0.5) * math.log(x) - x + 0.9189385332046727 + _stirling_correction(x)


def _stirling_correction(x):
    t = 1 / (x * x)
    correction = _poly(t, (1 / 1188, -1 / 1680, 1 / 1260, -1 / 360, 1 / 12))
    return correction / x


# AMOS exponential range, with three decimal digits of headroom.
_ELIM = 2.303 * (1021 * math.log10(2) - 3)
_TINY = 1000 * 2.2250738585072014e-308


def k_overflow(v, x, scaled, hankel=False):
    # H is evaluated as K at a rotated argument. Above order two,
    # screen the exponent of the large-order expansion before recursion.
    if x < _TINY:
        return True
    if v <= 1:
        return False
    if v <= 2:
        return -v * math.log(x / 2) > _ELIM
    if x >= v:
        return False
    z = x / v
    t = math.sqrt(1 - z * z if hankel else 1 + z * z)
    return v * (math.log((1 + t) / z) - t) + (x if scaled else 0) > _ELIM


# AMOS switches to large-order expansions at FNUL for double precision.
_FNUL = 10 + 6 * (min(18, 52 * math.log10(2)) - 3)


def _debye(v, t):
    # DLMF 10.41.9. Generate U_k(t) one at a time. Negative v
    # alternates the signs for the expansion of K.
    total = power = 1.0
    coeff = [1.0]
    prev = older = 1.0
    while True:
        new = [0.0] * (len(coeff) + 3)
        for i, c in enumerate(coeff):
            new[i + 1] += (i / 2 + 1 / (8 * (i + 1))) * c
            new[i + 3] -= (i / 2 + 5 / (8 * (i + 3))) * c
        power /= v
        term = power * _poly(t, new[::-1])
        total += term
        if abs(term) <= _EPS * abs(total):
            return total
        # A single polynomial can be close to a root.
        if abs(term) >= max(prev, older):
            raise _S.NotCovered("large-order expansion lost precision")
        older, prev = prev, abs(term)
        coeff = new


def _uniform_i(v, x):
    # Cephes, DLMF 10.41.3. exp(v eta) can overflow even when
    # multiplying by the amplitude first would give a finite value.
    z = x / v
    root = math.sqrt(1 + z * z)
    eta = root + math.log(z / (1 + root))
    if v * eta > 709.782712893384:
        return _INF
    return math.exp(v * eta) / math.sqrt(2 * math.pi * v * root) * _debye(v, 1 / root)


def uniform_bessel(v, x, second=False, scaled=False, ordinary=False):
    # AMOS forms zeta1 and zeta2 separately. For scaled I and K use
    # (zeta2 - x) = v^2 / (zeta2 + x), avoiding subtraction near x.
    z = x * (1 / v)
    root = math.sqrt(1 - z * z if ordinary else 1 + z * z)
    zeta1 = v * math.log((1 + root) / z)
    zeta2 = v * root
    exponent = zeta1 - (v * v / (x + zeta2) if scaled else zeta2)
    if not second:
        exponent = -exponent
    if abs(exponent) > _ELIM:
        return _INF if exponent > 0 else 0.0
    factor = math.sqrt(math.pi / (2 * zeta2)) if second else 1 / math.sqrt(2 * math.pi * zeta2)
    if exponent + math.log(factor) < -_ELIM:
        return 0.0
    return math.exp(exponent) * factor * _debye(-v if second else v, 1 / root)


def bessel_series(v, x, scaled=False):
    # AMOS power series for J_v and scaled I_v. The exponential
    # range test applies before summation and spherical normalization.
    z = v + 1
    if z < 13 or (z <= 100 and z == int(z)):
        lg = math.lgamma(z)
    else:
        t = math.log(z)
        lg = z * (t - 1) + 0.5 * (1.8378770664093453 - t) + _stirling_correction(z)
    exponent = v * math.log(x / 2) - lg
    if scaled:
        exponent -= x
    if exponent < -_ELIM:
        return 0.0
    arg = (0.25 if scaled else -0.25) * x * x
    term = total = 1.0
    k = 0
    while abs(term) > _EPS * abs(total):
        k += 1
        term *= arg / (k * (v + k))
        total += term
    return math.exp(exponent) * total


# Modified Bessel functions (scipy_iv.h). Keep exp(x) K and exp(-x) I
# scaled throughout, even for unscaled output, to avoid losing the other
# solution in the Wronskian.
def _scaled_k_pair(u, x, wronskian):
    if x <= 2:
        # Temme series for |u| <= 1/2. Use the reciprocal gamma series
        # shared with Y to avoid subtracting nearly equal gamma values.
        if wronskian:
            # Close to 1, Cephes reduces gamma to the interval [2,3).
            # Its rounded gamma difference can make a term vanish and
            # stop the Temme sum early. The Wronskian must use that sum.
            def near_one(t):
                a = 1 + t
                if a >= 1:
                    return math.gamma(a + 1) / a
                return math.gamma(a + 2) * ((1 / a) / (a + 1))

            plus, minus = near_one(u), near_one(-u)
            g1 = (plus - minus) / (2 * u * plus * minus)
            g2 = (plus + minus) / (2 * plus * minus)
            gp, gm = 1 / plus, 1 / minus
        else:
            g1, g2, gp, gm = _S._temme_gamma12(u)
        a = -math.log(x / 2)
        s = u * a
        c = _S._sinpi(u) / (math.pi * u) if abs(u) > _EPS else 1.0
        d = math.sinh(s) / s if abs(s) > _EPS else 1.0
        p = math.exp(s) / (2 * gp)
        q = math.exp(-s) / (2 * gm)
        f = (math.cosh(s) * g1 + a * d * g2) / c
        y, z = f, p
        coef = 1.0
        k = 0
        while True:
            k += 1
            f = (k * f + p + q) / (k * k - u * u)
            p /= k - u
            q /= k + u
            coef *= x * x / (4 * k)
            y += coef * f
            z += coef * (p - k * f)
            if abs(coef * f) <= abs(y) * _EPS:
                scale = math.exp(x)
                return y * scale, 2 * z * scale / x

    # Steed's continued fraction CF2 and its normalizing sum.
    a = u * u - 0.25
    b = 2 * (x + 1)
    d = delta = f = 1 / b
    prev, cur = 0.0, 1.0
    q = c = -a
    total = 1 + q * delta
    k = 1
    while True:
        k += 1
        a -= 2 * (k - 1)
        b += 2
        d = 1 / (b + a * d)
        delta *= b * d - 1
        f += delta
        prev, cur = cur, (prev - (b - 2) * cur) / a
        c *= -a / k
        q += c * cur
        total += q * delta
        if not math.isfinite(total):
            raise _S.NotCovered("K continued fraction lost precision")
        if abs(q * delta) <= abs(total) * _EPS:
            y = math.sqrt(math.pi / (2 * x)) / total
            return y, y * (0.5 + u + x + (u * u - 0.25) * f) / x


def _scaled_i(v, x, y, z, wronskian):
    if x <= 2 and not wronskian:
        # DLMF 10.25.2 avoids dividing by an overflowing K of order v+1.
        term = total = 1.0
        k = 0
        while term > _EPS * total:
            k += 1
            term *= (x * x / 4) / (k * (k + v))
            total += term
        if v < 171:
            return total * math.exp(-x) * ((x / 2) ** v) / _S._gamma1(v + 1)
        return 0.0
    if x > max(40, 2 * v * v):
        # DLMF 10.40.1 in its decreasing-term regime.
        term = total = 1.0
        k = 0
        while abs(term) > _EPS * abs(total):
            k += 1
            term *= ((2 * k - 1) ** 2 - 4 * v * v) / (8 * k * x)
            total += term
        return total / math.sqrt(2 * math.pi * x)

    # The ratio I_{v+1}/I_v by its continued fraction 1/(b_1 + 1/(b_2 + ...)),
    # b_k = 2(v + k)/x (from DLMF 10.29.1), by the modified Lentz method
    # (I. J. Thompson and A. R. Barnett, J. Comput. Phys. 64 (1986) 490-509),
    # then I from I_v K_{v+1} + I_{v+1} K_v = 1/x (DLMF 10.28.2).
    c = ratio = 2.0 ** -512
    d = 0.0
    k = 0
    while True:
        k += 1
        b = 2 * (v + k) / x
        c = b + 1 / c
        d = 1 / (b + d)
        delta = c * d
        ratio *= delta
        if abs(delta - 1) <= 2 * _EPS:
            return (1 / x) / (y * ratio + z)


def modified_bessel(order, arg, second, scaled):
    if second and arg == 0:
        return _INF
    if math.isnan(order) or math.isnan(arg):
        return _NAN
    v, x = abs(order), abs(arg)
    if math.isinf(v):
        return 0.0 if not second and not scaled and math.isfinite(x) else _NAN
    if arg < 0 and (second or order != math.floor(order)):
        return _NAN
    sign = -1.0 if arg < 0 and int(v) % 2 else 1.0
    reflect = order < 0 and v != math.floor(v)
    if x == 0:
        if reflect:
            return _NAN if scaled else _INF
        return 1.0 if v == 0 else 0.0
    if math.isinf(x):
        return 0.0 if second and not scaled else _NAN
    if x > 2 ** 30 - 1:  # AMOS argument reduction limit
        if scaled:
            return _NAN
        return 0.0 if second else sign * _INF
    if second and k_overflow(v, x, scaled):
        return _INF
    if x < _TINY:
        if reflect or (not scaled and x < 2.2250738585072014e-308):
            raise _S.NotCovered("order or argument below the AMOS range")
        return 1.0 if v == 0 else sign * 0.0
    if not second and not scaled and v > 50 and not reflect:
        return sign * _uniform_i(v, x)
    if scaled and not second and not reflect and (x <= 2 or x * x <= 4 * (v + 1)):
        return sign * bessel_series(v, x, True)
    if v > _FNUL and (second or (scaled and not reflect)):
        return sign * uniform_bessel(v, x, second, scaled)
    n = int(v + 0.5)
    u = v - n
    wronskian = not scaled and not second and abs(u) > _EPS and x <= 2
    y, z = _scaled_k_pair(u, x, wronskian)
    for j in range(n):
        y, z = z, y + (2 * (u + j + 1) / x) * z
        if math.isinf(y):
            break
    if second:
        if scaled:
            return y
        if math.isinf(y):
            if x > 2:
                raise _S.NotCovered("overflow in the scaled K recurrence")
            return _INF
        # AMOS flushes underflows before reaching subnormal output.
        log_value = math.log(y) - x
        if log_value < -_ELIM:
            return 0.0
        if x > 700:
            scale = math.exp(-x / 2)
            return y * scale * scale
        return y * math.exp(-x)
    if not scaled and v <= 50 and math.isinf(z) and not reflect:
        # The unscaled Cephes Wronskian has an infinite denominator.
        return sign * 0.0
    if x > 2 and not math.isfinite(z):
        raise _S.NotCovered("overflow in the I Wronskian")
    value = _scaled_i(v, x, y, z, wronskian)
    if reflect:
        sine = math.sin(math.pi * v) if scaled else _S._sinpi(v)
        correction = (2 / math.pi) * sine * y * math.exp(-2 * x)
        if abs(value + correction) < 0.02 * value:
            raise _S.NotCovered("cancellation for negative nonintegral order")
        value += correction
    if scaled:
        if reflect and not math.isfinite(value):
            return _NAN
        if abs(value) < math.exp(-_ELIM):
            return sign * 0.0
        return sign * value
    # Split the exponential for finite I between exp overflow and I overflow.
    if x > 709:
        if x > 1418:
            if value < 1e-300:
                raise _S.NotCovered("simultaneously large order and argument")
            return sign * _INF
        return sign * value * math.exp(x / 2) * math.exp(x / 2)
    return sign * value * math.exp(x)


# airy.h
_AN = (0.346538101525629, 12.007595273964581, 76.27960536152345, 168.08922493463058, 159.75639135016442,
       70.53609068404442, 14.026469116338967, 1.0)
_AD = (0.5675945326387702, 14.75625625848472, 84.51389701414746, 177.31808814540045, 164.2346928715297,
       71.47784008255756, 14.095913560783403, 1.0)
_APN = (0.6137591848140358, 14.745467078775532, 82.0584123476061, 171.1847813609764, 159.3178471371418,
        69.97785993301031, 13.947085698048157, 1.0)
_APD = (0.33420367774973697, 11.181029730615816, 71.172735214786, 158.77808437283832, 153.20642747580922,
        68.67523045927804, 13.849863475825945, 1.0)
_BN16 = (-0.25324079586936415, 0.5752851673324674, -0.32990703687322537, 0.06444040689482,
         -0.0038251954664133675)
_BD16 = (1.0, -7.156850950540353, 10.603958071566469, -5.232466364712515, 0.9573958643783839,
         -0.05508281471635496)
_BPPN = (0.4654611627746516, -1.0899217380049393, 0.638800117371828, -0.12684434955310292,
         0.007624878443421098)
_BPPD = (1.0, -8.70622787633159, 13.899316270455321, -7.141161446164312, 1.340085959606805,
         -0.0784273211323342)
_AFN = (-0.1316963234183318, -0.6264565444319123, -0.6931580360369335, -0.2797799815451191,
        -0.04919001326095003, -0.004062659235948854, -0.0001592764962392621, -2.776491081552329e-06,
        -1.6778769848911465e-08)
_AFD = (1.0, 13.356042070655324, 32.682503279522464, 26.736704094149957, 9.187074029072596,
        1.4752914677166642, 0.11568717379518804, 0.004402916416152112, 7.547203482874142e-05,
        4.5185009297058035e-07)
_AGN = (0.01973399320916857, 0.39110302961568827, 1.0657989759959559, 0.9391692298166502,
        0.35146565610554764, 0.06338889196289255, 0.005858041130483885, 0.000282851600836737,
        6.98793669997261e-06, 8.117892395543892e-08, 3.415517847659236e-10)
_AGD = (1.0, 9.30892908077442, 19.835292871831214, 15.564662893286462, 5.476860694229755,
        0.9542936116189619, 0.08645808263523921, 0.004126565238242226, 0.00010125908511650914,
        1.1716673321441352e-06, 4.9183457006293e-09)
_APFN = (0.18536562402253556, 0.8867121880525841, 0.9873919817473985, 0.40124108231800376,
         0.07103049262896312, 0.005906186579956618, 0.0002330514094017768, 4.087187782890355e-06,
         2.4837993290044246e-08)
_APFD = (1.0, 14.734585468750254, 37.54239334354896, 31.46577512030464, 10.996912520729877,
         1.788850547669994, 0.14173327575366262, 0.00544066067017226, 9.394212906545112e-05,
         5.65978713036027e-07)
_APGN = (-0.03556154290330823, -0.6373115181294355, -1.7085673888431236, -1.5022187211731663,
         -0.5636066658221027, -0.10210103112021689, -0.009483966959614452, -0.00046032530748678097,
         -1.1430083648451737e-05, -1.3341551868554742e-07, -5.638038339588935e-10)
_APGD = (1.0, 9.858658016961304, 21.640186735658595, 17.31307763897494, 6.178721752808288,
         1.088486943963215, 0.09950055434408885, 0.0047846819968388665, 0.00011815963332283862,
         1.3748067355421944e-06, 5.799125149291476e-09)


# fresnl.h
_SN = (-2991.8191940101983, 708840.0452577386, -62974148.62058625, 2548908805.7337637, -44297951805.96978,
       318016297876.5678)
_SD = (1.0, 281.3762688899943, 45584.78108065326, 5173438.887700964, 419320245.8981112,
       22441179564.534092, 607366389490.0846)
_CN = (-4.9884311457357354e-08, 9.504280628298596e-06, -0.0006451914356839651, 0.018884331939670384,
       -0.20552590095501388, 1.0)
_CD = (3.99982968972496e-12, 9.154392157746574e-10, 1.2500186247959882e-07, 1.2226278902417902e-05,
       0.0008680295429417843, 0.04121420907221998, 1.0)
_FN = (0.4215435550436775, 0.1434079197807589, 0.011522095507358577, 0.000345017939782574,
       4.6361374928786735e-06, 3.055689837902576e-08, 1.0230451416490724e-10, 1.7201074326816183e-13,
       1.3428327623306275e-16, 3.763297112699879e-20)
_FD = (1.0, 0.7515863983533789, 0.11688892585919138, 0.0064405152650885865, 0.00015593440916415301,
       1.8462756734893055e-06, 1.1269922476399903e-08, 3.6014002958937136e-11, 5.887545336215784e-14,
       4.5200143407412973e-17, 1.2544323709001127e-20)
_GN = (0.5044420736433832, 0.1971028335255234, 0.018764858409257526, 0.0006840793809153931,
       1.1513882611188428e-05, 9.828524436884223e-08, 4.4534441586175015e-10, 1.0826804113902088e-12,
       1.375554606332618e-15, 8.363544356306774e-19, 1.8695871016278324e-22)
_GD = (1.0, 1.4749575992512833, 0.33774898912002, 0.02536037414203388, 0.0008146791071843061,
       1.2754507566772912e-05, 1.0431458965757199e-07, 4.6068072814652043e-10, 1.1027321506624028e-12,
       1.3879653125957886e-15, 8.391588162831187e-19, 1.8695871016278324e-22)


# expn.h
_A = (
    (1.0,),
    (1.0,),
    (-2.0, 1.0),
    (6.0, -8.0, 1.0),
    (-24.0, 58.0, -22.0, 1.0),
    (120.0, -444.0, 328.0, -52.0, 1.0),
    (-720.0, 3708.0, -4400.0, 1452.0, -114.0, 1.0),
    (5040.0, -33984.0, 58140.0, -32120.0, 5610.0, -240.0, 1.0),
    (-40320.0, 341136.0, -785304.0, 644020.0, -195800.0, 19950.0, -494.0, 1.0),
    (362880.0, -3733920.0, 11026296.0, -12440064.0, 5765500.0, -1062500.0, 67260.0, -1004.0, 1.0),
    (-3628800.0, 44339040.0, -162186912.0, 238904904.0, -155357384.0, 44765000.0, -5326160.0, 218848.0, -2026.0, 1.0),
    (39916800.0, -568356480.0, 2507481216.0, -4642163952.0, 4002695088.0, -1648384304.0, 314369720.0, -25243904.0, 695038.0, -4072.0, 1.0),
    (-479001600.0, 7827719040.0, -40788301824.0, 92199790224.0, -101180433024.0, 56041398784.0, -15548960784.0, 2051482776.0, -114876376.0, 2170626.0, -8166.0, 1.0),
)


def expn(n, x):
    if not math.isfinite(n) or math.isnan(x):
        return _NAN
    if abs(n) >= 2 ** 31:
        raise NotImplementedError("scipy.special.expn: order outside signed 32-bit range")
    n = int(n)  # SciPy truncates real orders toward zero
    if n < 0 or x < 0:
        return _NAN
    if x > 709.782712893384:
        return 0.0
    if x == 0:
        return _INF if n < 2 else 1.0 / (n - 1)
    if n == 0:
        return math.exp(-x) / x
    if n > 50:  # DLMF 8.20(ii)
        t = x / n
        m = 1.0 / n / (1 + t) / (1 + t)
        factor, total = m, 1 + m
        for coef in _A[2:]:
            factor *= m
            term = factor * _poly(t, coef)
            total += term
            if abs(term) < _EPS * abs(total):
                break
        return math.exp(-t * n) / (1 + t) / n * total
    if x > 1:  # continued fraction, DLMF 8.19.17
        p0, p1, q0, q1 = 1.0, 1.0, x, x + n
        ans = p1 / q1
        k = 1
        while True:
            k += 1
            a, b = (n + k // 2, 1.0) if k % 2 else (k // 2, x)
            p0, p1 = p1, p1 * b + p0 * a
            q0, q1 = q1, q1 * b + q0 * a
            r = p1 / q1
            if abs(ans - r) <= _EPS * r:
                return r * math.exp(-x)
            ans = r
            if p1 > 2.0 ** 57:
                p0 *= 2.0 ** -57
                p1 *= 2.0 ** -57
                q0 *= 2.0 ** -57
                q1 *= 2.0 ** -57
    # Power series with the logarithmic term separated, DLMF 8.19.8.
    psi = -0.5772156649015329 - math.log(x)
    for i in range(1, n):
        psi += 1.0 / i
    term = 1.0
    total = 0.0 if n == 1 else 1.0 / (1 - n)
    k = 0
    while True:
        k += 1
        term *= -x / k
        if k != n - 1:
            total += term / (k + 1 - n)
        if abs(term) <= _EPS * abs(total):
            return (-x) ** (n - 1) * psi / math.factorial(n - 1) - total


def fresnel(arg):
    x = abs(arg)
    a = x * x
    if math.isinf(a):
        s = c = 0.5  # (from where x*x overflows on, too: SciPy has nan there)
    elif x != x:
        return _NAN, _NAN
    elif a < 2.5625:
        t = a * a
        s = x * a * _poly(t, _SN) / _poly(t, _SD)
        c = x * _poly(t, _CN) / _poly(t, _CD)
    else:
        t = math.pi * a
        f, g = 1.0, 1 / t
        if x <= 36974:
            u = g * g
            f -= u * _poly(u, _FN) / _poly(u, _FD)
            g *= _poly(u, _GN) / _poly(u, _GD)
        # x*x is a + e exactly (Dekker): the phase without e costs S and C 40 units in the last place at x = 100, and
        # half their digits at 1e8 (SciPy's do)
        h = 134217729.0 * x
        h -= h - x
        e = (h * h - a + 2 * h * (x - h)) + (x - h) * (x - h)
        sn, cs = _S._sinpi(a / 2), _S._cospi(a / 2)
        if abs(e) < 1e-9:
            p = math.pi / 2 * e
            sn, cs = sn + p * cs, cs - p * sn
        else:
            p, q = _S._sinpi(e / 2), _S._cospi(e / 2)
            sn, cs = sn * q + cs * p, cs * q - sn * p
        s = 0.5 - (f * cs + g * sn) / (math.pi * x)
        c = 0.5 + (f * sn - g * cs) / (math.pi * x)
    return (-s, -c) if arg < 0 else (s, c)


def airy(x, scaled=False):
    if not math.isfinite(x):
        return (_NAN,) * 4
    root = math.sqrt(abs(x))
    phase = 2 * abs(x) * root / 3
    if abs(x) > 10 or scaled:
        phase = abs(x) * root * (2 / 3)  # AMOS multiplies by a rounded 2/3
    if phase > 2 ** 30 - 1:
        return (_NAN,) * 4
    if not scaled and x > 103:
        if x < 104:
            raise NotImplementedError("scipy.special.airy: AMOS overflow transition near 103")
        return 0.0, 0.0, _NAN, _NAN
    t = math.sqrt(root)
    r = 0.5641895835477563  # 1/sqrt(pi)
    if x < -2.09:
        z = 1 / phase
        a = z * z
        if x < -10 or scaled:
            # AMOS forms the phase before rotating. Adding pi/4 directly
            # would round away significant bits of the rotation at large x.
            p, q = math.sin(phase), math.cos(phase)
            s, c = (p + q) / math.sqrt(2), (q - p) / math.sqrt(2)
        else:
            s, c = math.sin(phase + math.pi / 4), math.cos(phase + math.pi / 4)
        f = 1 + a * _poly(a, _AFN) / _poly(a, _AFD)
        g = z * _poly(a, _AGN) / _poly(a, _AGD)
        ai = r / t * (s * f - c * g)
        bi = r / t * (c * f + s * g)
        f = 1 + a * _poly(a, _APFN) / _poly(a, _APFD)
        g = z * _poly(a, _APGN) / _poly(a, _APGD)
        aip = -r * t * (c * f + s * g)
        bip = r * t * (s * f - c * g)
        if scaled:
            return _NAN, _NAN, bi, bip
        return ai, aip, bi, bip
    if x >= 2.09:
        z = 1 / phase
        scale = 1.0 if scaled else math.exp(phase)
        ai = r * (_poly(z, _AN) / _poly(z, _AD)) / (2 * t * scale)
        aip = (-0.5 * r * t / scale) * (_poly(z, _APN) / _poly(z, _APD))
        if x > 8.3203353:
            bi = r * scale * (1 + z * _poly(z, _BN16) / _poly(z, _BD16)) / t
            bip = r * scale * t * (1 + z * _poly(z, _BPPN) / _poly(z, _BPPD))
            return ai, aip, bi, bip

    # Two power series at the origin, then their derivatives.
    c1, c2 = 0.35502805388781724, 0.2588194037928068
    z = x * x * x
    f = u = 1.0
    g = v = x
    k = 1
    while True:
        u = u * z / (k + 1) / (k + 2)
        v = v * z / (k + 2) / (k + 3)
        f += u
        g += v
        k += 3
        if abs(u) <= _EPS * abs(f):
            break
    scale = math.exp(phase) if scaled and x >= 0 else 1.0
    if x < 2.09:
        ai = _NAN if scaled and x < 0 else (c1 * f - c2 * g) * scale
    bi = math.sqrt(3) * (c1 * f + c2 * g) / scale
    f, v = x * x / 2, z / 3
    u, g = f / 3, 1 + v
    k = 4
    while True:
        u = u * z / (k + 1)
        v = v / k * z / (k + 2)
        f += u
        u /= k + 2
        g += v
        k += 3
        if abs(v) <= _EPS * abs(g):
            break
    if x < 2.09:
        aip = _NAN if scaled and x < 0 else (c1 * f - c2 * g) * scale
    bip = math.sqrt(3) * (c1 * f + c2 * g) / scale
    return ai, aip, bi, bip


def ellipj(u, m):
    # SciPy returns the continuous amplitude as well as sn, cn and dn.
    if not 0 <= m <= 1 or not math.isfinite(u):
        return (_NAN,) * 4
    if m < 1e-9:
        s, c = math.sin(u), math.cos(u)
        d = 0.25 * m * (u - s * c)
        return s - d * c, c + d * s, 1 - 0.5 * m * s * s, u - d
    if m >= 0.9999999999:
        if abs(u) > 710.4758600739439:
            return (_NAN,) * 4
        a = 0.25 * (1 - m)
        b, t = math.cosh(u), math.tanh(u)
        w = b * math.sinh(u)
        sn = t + a * (w - u) / (b * b)
        ph = 2 * math.atan(math.exp(u) if u <= 709.782712893384 else _INF) - math.pi / 2 + a * (w - u) / b
        a *= t / b
        return sn, 1 / b - a * (w - u), 1 / b + a * (w + u), ph
    a, b, c = 1.0, math.sqrt(1 - m), math.sqrt(m)
    steps = []
    while abs(c / a) > _EPS:
        a, b, c = (a + b) / 2, math.sqrt(a * b), (a - b) / 2
        steps.append((a, c))
    phi = (2 ** len(steps)) * a * u
    if not math.isfinite(phi):
        return (_NAN,) * 4
    for a, c in reversed(steps):
        prev = phi
        phi = (math.asin(c * math.sin(phi) / a) + phi) / 2
    sn, cn = math.sin(phi), math.cos(phi)
    den = math.cos(phi - prev)
    dn = math.sqrt(1 - m * sn * sn) if abs(den) < 0.1 else cn / den
    return sn, cn, dn, phi


def incomplete(phi, m, second):
    """F or E via Carlson duplication (DLMF 19.25 and 19.26).

    Duplicate R_F and R_D together until their arguments agree to
    sqrt(epsilon). At the respective weighted means the linear terms
    vanish, so the omitted terms are below machine precision.
    """
    if math.isnan(phi) or math.isnan(m) or m > 1:
        return _NAN
    if math.isinf(phi):
        return _NAN if not second and m == -_INF else phi
    if m == -_INF:
        return _INF if second else 0.0
    if m == 0:
        return phi
    half = math.pi / 2
    if not second and m == 1:
        return _INF if abs(phi) >= half else math.asinh(math.tan(phi))
    if phi == 0:
        return phi if not second and m < 0 else 0.0
    if abs(phi) >= 2.0 ** 52:
        # (reducing phi takes more digits of pi than a double has)
        from _packs import elliptic_carlson
        return elliptic_carlson.incomplete(phi, m, second)
    periods = math.floor(phi / half)
    periods += periods % 2
    t = phi - periods * half
    s = math.sin(t)
    if m == 1:
        return periods + s
    offset = 0.0
    if periods:
        offset = periods * (_S._ellipe1(m) if second else _S._ellipk1(m))
    x = math.cos(t) ** 2
    y = x + (1 - m) * s * s
    if y < 1e-10 and not second:
        # F is sensitive to phi here, and x is mostly the rounding error of t
        try:
            from _packs import elliptic_carlson
        except ImportError:
            pass
        else:
            return elliptic_carlson.incomplete(phi, m, second)
    z = 1.0
    factor, correction = 1.0, 0.0
    while max(y, z) - x > 1e-8 * x:
        a, b, c = math.sqrt(x), math.sqrt(y), math.sqrt(z)
        lam = a * b + b * c + c * a
        correction += factor / (c * (z + lam))
        factor *= 0.25
        x, y, z = (x + lam) / 4, (y + lam) / 4, (z + lam) / 4
    value = s / math.sqrt((x + y + z) / 3)
    if second:
        mean = (x + y + 3 * z) / 5
        value -= (m * s * s) * s * (correction + factor / (3 * mean * math.sqrt(mean)))
    return offset + value


def struve(v, arg):
    if arg == 0:
        if v == -1:
            return 2 / math.pi
        if v < -1:
            if not math.isfinite(v) or (v < -1.5 and v + 1.5 == int(v + 1.5)):
                return _NAN
            return -_INF if _S._sinpi(v + 1.5) < 0 and v < -1.5 else _INF
        return 0.0
    if v == _INF and 0 < arg <= 2:
        return 0.0
    if not math.isfinite(v) or math.isnan(arg):
        return _NAN
    if arg < 0 and v != math.floor(v):
        return _NAN
    sign = -1.0 if arg < 0 and int(v) % 2 == 0 else 1.0
    x = abs(arg)
    if math.isinf(x):
        return sign * _INF if v >= 1 else _NAN
    if v < -0.5 and -v - 0.5 == int(-v - 0.5):
        return (-1.0 if int(-v - 0.5) % 2 else 1.0) * _S._besselj1(-v, x)
    if x >= 0.7 * v + 12 or x / 2 == 0:
        raise _S.NotCovered("argument outside the Struve power-series region")
    # xsf's power series (DLMF 11.2.1). Keep the residual of each
    # product, division and sum to preserve cancellation near the zeros.
    log_term = (v + 1) * math.log(x / 2) - log_gamma(v + 1.5)
    if abs(log_term) > 600:
        raise _S.NotCovered("Struve series requires exponent scaling")
    term = 2 / math.sqrt(math.pi) * math.exp(log_term)
    if v < -1.5 and _S._sinpi(v + 1.5) < 0:
        term = -term
    total = term
    low = err = 0.0
    largest = abs(term)
    j = 3.0
    while True:
        p, pe = _S._two_prod(term, -x * x)
        q, qe = _S._two_sum(j, 2 * v)
        d, de = _S._two_prod(j, q)
        t = p / d
        h, he = _S._two_prod(t, d)
        err = ((p - h) + pe - he - t * (de + j * qe) - x * x * err) / d
        term, err = _S._two_sum(t, err)
        total, e = _S._two_sum(total, term)
        total, low = _S._two_sum(total, e + low + err)
        largest = max(largest, abs(term))
        if not math.isfinite(total) or largest > 1e290:
            raise _S.NotCovered("overflow in Struve series")
        if abs(term) <= 1e-22 * abs(total):
            if largest * 1e-22 > 1e-14 * abs(total):
                raise _S.NotCovered("cancellation in Struve series")
            return sign * total
        j += 2
