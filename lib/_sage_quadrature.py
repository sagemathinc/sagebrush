"""Double precision quadrature (Piessens et al., QUADPACK, 1983).

The algorithms are QUADPACK's (public domain). The order of evaluation
and of the sums, and the defaults, were fitted to the results Sage 10.10
prints.

The symmetric rules below are computed from moments on [-1, 1]. Start
with the monic Legendre polynomial P of degree n. Solve for monic Q of
degree n+1 with integral(P Q x^j) = 0 for 0 <= j <= n. Interlace their
roots and solve for the weights using the even moments 2/(2j+1). QNG
repeats this construction with P <- P Q, starting at n=10.

GK tables give nonnegative nodes in descending order, Gauss weights
(odd indices of the nodes), then Kronrod weights. The Patterson tables
give only new nodes, then weights in order of evaluation, center last.
"""

import bisect
import cmath
import functools
import math
from fractions import Fraction

_GK15 = (
    (
        0.9914553711208126, 0.9491079123427585, 0.8648644233597691, 0.7415311855993945,
        0.5860872354676911, 0.4058451513773972, 0.20778495500789848, 0.0,
    ),
    (
        0.1294849661688697, 0.27970539148927664, 0.3818300505051189, 0.4179591836734694,
    ),
    (
        0.022935322010529224, 0.06309209262997856, 0.10479001032225019, 0.14065325971552592,
        0.1690047266392679, 0.19035057806478542, 0.20443294007529889, 0.20948214108472782,
    ),
)

_GK21 = (
    (
        0.9956571630258081, 0.9739065285171717, 0.9301574913557082, 0.8650633666889845,
        0.7808177265864169, 0.6794095682990244, 0.5627571346686047, 0.4333953941292472,
        0.2943928627014602, 0.14887433898163122, 0.0,
    ),
    (
        0.06667134430868814, 0.1494513491505806, 0.21908636251598204, 0.26926671930999635,
        0.29552422471475287,
    ),
    (
        0.011694638867371874, 0.032558162307964725, 0.054755896574351995, 0.07503967481091996,
        0.0931254545836976, 0.10938715880229764, 0.12349197626206584, 0.13470921731147334,
        0.14277593857706009, 0.14773910490133849, 0.1494455540029169,
    ),
)

_QNG43 = (
    (
        0.999333360901932, 0.9874334029080889, 0.9548079348142663, 0.9001486957483283,
        0.8251983149831141, 0.732148388989305, 0.6228479705377252, 0.4994795740710565,
        0.36490166134658075, 0.2222549197766013, 0.07465061746138332,
    ),
    (
        0.016296734289666565, 0.0375228761208695, 0.05469490205825544, 0.06735541460947808,
        0.07387019963239395, 0.005768556059769796, 0.027371890593248842, 0.04656082691042883,
        0.06174499520144257, 0.07138726726869339, 0.001844477640212414, 0.010798689585891651,
        0.021895363867795427, 0.032597463975345686, 0.04216313793519181, 0.050741939600184575,
        0.05837939554261925, 0.06474640495144589, 0.06956619791235648, 0.07282444147183322,
        0.07450775101417512, 0.07472214751740301,
    ),
)

_QNG87 = (
    (
        0.9999029772627293, 0.9979898959866788, 0.9921754978606873, 0.9813581635727128,
        0.9650576238583847, 0.9431676131336706, 0.9158064146855072, 0.8832216577713164,
        0.8457107484624157, 0.8035576580352309, 0.7570057306854956, 0.7062732097873218,
        0.6515894665011779, 0.5932233740579611, 0.531493605970832, 0.46676362304202285,
        0.3994248478592188, 0.3298748771061883, 0.25850355920216156, 0.18569539656834666,
        0.11184221317990747, 0.03735212339461987,
    ),
    (
        0.008148377384149173, 0.018761438201562824, 0.027347451050052287, 0.03367770731163793,
        0.036935099820427905, 0.0028848724302115306, 0.013685946022712702, 0.02328041350288831,
        0.03087249761171336, 0.03569363363941877, 0.0009152833452022414, 0.005399280219300471,
        0.01094767960111893, 0.016298731696787336, 0.021081568889203834, 0.025370969769253827,
        0.029189697756475754, 0.03237320246720279, 0.034783098950365146, 0.03641222073135179,
        0.037253875503047706, 0.00027414556376207234, 0.0018071241550579428, 0.0040968692827591646,
        0.006758290051847379, 0.009549957672201646, 0.012329447652244854, 0.015010447346388952,
        0.01754896798624319, 0.019938037786440887, 0.022194935961012286, 0.024339147126000805,
        0.026374505414839208, 0.0282869107887712, 0.030052581128092695, 0.03164675137143993,
        0.033050413419978504, 0.034255099704226064, 0.03526241266015668, 0.0360769896228887,
        0.03669860449845609, 0.037120549269832576, 0.03733422875193504, 0.037361073762679026,
    ),
)

_GK31 = (
    (
        0.9980022986933971, 0.9879925180204854, 0.9677390756791391, 0.937273392400706,
        0.8972645323440819, 0.8482065834104272, 0.790418501442466, 0.7244177313601701,
        0.650996741297417, 0.5709721726085388, 0.4850818636402397, 0.3941513470775634,
        0.29918000715316884, 0.20119409399743451, 0.1011420669187175, 0.0,
    ),
    (
        0.03075324199611727, 0.07036604748810812, 0.10715922046717194, 0.13957067792615432,
        0.16626920581699392, 0.1861610000155622, 0.19843148532711158, 0.2025782419255613,
    ),
    (
        0.005377479872923349, 0.015007947329316122, 0.02546084732671532, 0.03534636079137585,
        0.04458975132476488, 0.05348152469092809, 0.06200956780067064, 0.06985412131872826,
        0.07684968075772038, 0.08308050282313302, 0.08856444305621176, 0.09312659817082532,
        0.09664272698362368, 0.09917359872179196, 0.10076984552387559, 0.10133000701479154,
    ),
)

_GK41 = (
    (
        0.9988590315882777, 0.9931285991850949, 0.9815078774502503, 0.9639719272779138,
        0.9408226338317548, 0.912234428251326, 0.878276811252282, 0.8391169718222188,
        0.7950414288375512, 0.7463319064601508, 0.6932376563347514, 0.636053680726515,
        0.5751404468197103, 0.5108670019508271, 0.4435931752387251, 0.37370608871541955,
        0.301627868114913, 0.22778585114164507, 0.15260546524092267, 0.07652652113349734,
        0.0,
    ),
    (
        0.017614007139152118, 0.04060142980038694, 0.06267204833410907, 0.08327674157670475,
        0.10193011981724044, 0.11819453196151841, 0.13168863844917664, 0.14209610931838204,
        0.14917298647260374, 0.15275338713072584,
    ),
    (
        0.0030735837185205317, 0.008600269855642943, 0.014626169256971253, 0.020388373461266523,
        0.02588213360495116, 0.0312873067770328, 0.036600169758200796, 0.041668873327973685,
        0.04643482186749767, 0.05094457392372869, 0.05519510534828599, 0.05911140088063957,
        0.06265323755478117, 0.06583459713361842, 0.06864867292852161, 0.07105442355344407,
        0.07303069033278667, 0.07458287540049918, 0.07570449768455667, 0.07637786767208074,
        0.07660071191799965,
    ),
)

_GK51 = (
    (
        0.9992621049926098, 0.9955569697904981, 0.9880357945340772, 0.9766639214595175,
        0.9616149864258425, 0.9429745712289743, 0.9207471152817016, 0.8949919978782753,
        0.8658470652932756, 0.833442628760834, 0.7978737979985001, 0.7592592630373576,
        0.7177664068130843, 0.6735663684734684, 0.6268100990103174, 0.577662930241223,
        0.5263252843347191, 0.473002731445715, 0.4178853821930377, 0.36117230580938786,
        0.30308953893110785, 0.24386688372098844, 0.1837189394210489, 0.1228646926107104,
        0.06154448300568508, 0.0,
    ),
    (
        0.011393798501026288, 0.026354986615032137, 0.040939156701306316, 0.054904695975835194,
        0.06803833381235691, 0.08014070033500102, 0.09102826198296365, 0.10053594906705064,
        0.10851962447426365, 0.11485825914571164, 0.11945576353578477, 0.12224244299031004,
        0.12317605372671545,
    ),
    (
        0.001987383892330316, 0.005561932135356714, 0.009473973386174152, 0.013236229195571676,
        0.0168478177091283, 0.020435371145882834, 0.024009945606953215, 0.02747531758785174,
        0.030792300167387487, 0.034002130274329335, 0.03711627148341554, 0.04008382550403238,
        0.04287284502017005, 0.04550291304992179, 0.04798253713883671, 0.05027767908071567,
        0.05236288580640747, 0.05425112988854549, 0.055950811220412316, 0.057437116361567835,
        0.058689680022394206, 0.05972034032417406, 0.06053945537604586, 0.061128509717053046,
        0.061471189871425316, 0.061580818067832936,
    ),
)

_GK61 = (
    (
        0.9994844100504906, 0.9968934840746495, 0.9916309968704046, 0.9836681232797472,
        0.9731163225011262, 0.9600218649683075, 0.94437444474856, 0.9262000474292743,
        0.9055733076999078, 0.8825605357920527, 0.8572052335460612, 0.8295657623827684,
        0.799727835821839, 0.7677774321048262, 0.7337900624532268, 0.6978504947933158,
        0.6600610641266269, 0.6205261829892429, 0.5793452358263617, 0.5366241481420199,
        0.49248046786177857, 0.44703376953808915, 0.4004012548303944, 0.3527047255308781,
        0.30407320227362505, 0.25463692616788985, 0.20452511668230988, 0.15386991360858354,
        0.10280693796673702, 0.0514718425553177, 0.0,
    ),
    (
        0.007968192496166605, 0.01846646831109096, 0.02878470788332337, 0.03879919256962705,
        0.04840267283059405, 0.057493156217619065, 0.06597422988218049, 0.0737559747377052,
        0.08075589522942021, 0.08689978720108298, 0.09212252223778612, 0.09636873717464425,
        0.09959342058679527, 0.1017623897484055, 0.10285265289355884,
    ),
    (
        0.0013890136986770077, 0.003890461127099884, 0.0066307039159312926, 0.009273279659517764,
        0.011823015253496341, 0.014369729507045804, 0.01692088918905327, 0.019414141193942382,
        0.021828035821609193, 0.0241911620780806, 0.0265099548823331, 0.02875404876504129,
        0.030907257562387762, 0.03298144705748372, 0.034979338028060025, 0.03688236465182123,
        0.038678945624727595, 0.040374538951535956, 0.041969810215164244, 0.04345253970135607,
        0.04481480013316266, 0.04605923827100699, 0.04718554656929915, 0.04818586175708713,
        0.04905543455502978, 0.04979568342707421, 0.05040592140278235, 0.05088179589874961,
        0.051221547849258774, 0.05142612853745902, 0.05149472942945157,
    ),
)


_RULES = (_GK15, _GK21, _GK31, _GK41, _GK51, _GK61)
_EPS = 2.0 ** -52
_TINY = 2.0 ** -1022


# The machine constants used by the two interfaces differ by one ulp.
_NINTEGRAL_EPS = 2.2204460492503136e-16


def _error(delta, absolute, deviation, eps=_EPS):
    err = abs(delta)
    if deviation and err:
        scale = 200 * err / deviation
        err = deviation * scale ** 1.5 if scale < 1 else deviation
    if absolute > _TINY / (50 * eps):
        err = max(err, (50 * eps) * absolute)
    return err


def _pair(f, a, b, rule, eps=_EPS, saved=None):
    nodes, wg, wk = rule
    center, half = (a + b) * 0.5, (b - a) * 0.5
    fc = float(f(center))
    n = len(nodes) - 1
    gauss = wg[-1] * fc if n % 2 else 0.0
    kronrod = wk[-1] * fc
    absolute = abs(kronrod)
    samples = [None] * n
    # Accumulate the embedded Gauss rule first, then the added nodes.
    for start in (1, 0):
        for i in range(start, n, 2):
            dx = half * nodes[i]
            left, right = float(f(center - dx)), float(f(center + dx))
            samples[i] = left, right
            pair = left + right
            if saved is not None:
                saved.append(pair)
            if start:
                gauss += wg[i // 2] * pair
            kronrod += wk[i] * pair
            absolute += wk[i] * (abs(left) + abs(right))
    mean = kronrod * 0.5
    deviation = wk[-1] * abs(fc - mean)
    if saved is None:
        for i, (left, right) in enumerate(samples):
            deviation += wk[i] * (abs(left - mean) + abs(right - mean))
    else:
        # QNG accumulates a pair from each of the two sets together.
        for i in range(1, n, 2):
            l1, r1 = samples[i]
            l2, r2 = samples[i - 1]
            deviation += (wk[i] * (abs(l1 - mean) + abs(r1 - mean))
                          + wk[i - 1] * (abs(l2 - mean) + abs(r2 - mean)))
    absolute *= abs(half)
    deviation *= abs(half)
    err = _error((kronrod - gauss) * half, absolute, deviation, eps)
    if saved is not None:
        return kronrod, err, absolute, deviation, fc
    return kronrod * half, err, absolute, deviation


def _qng(f, a, b, eps_abs, eps_rel):
    saved = []
    center, half = (a + b) * 0.5, (b - a) * 0.5
    value, err, absolute, deviation, fc = _pair(f, a, b, _GK21, saved=saved)
    for nodes, weights in (_QNG43, _QNG87):
        if err < max(eps_abs, eps_rel * abs(value * half)):
            break
        previous = value
        value = weights[-1] * fc
        for i, pair in enumerate(saved):
            value += weights[i] * pair
        for node in nodes:
            dx = half * node
            pair = float(f(center - dx)) + float(f(center + dx))
            value += weights[len(saved)] * pair
            saved.append(pair)
        err = _error((value - previous) * half, absolute, deviation)
    return value * half, err


def _extrapolate(table, history, value, eps):
    """Update the diagonal of Wynn's epsilon table (QUADPACK QELG).

    Store only the even columns. A small denominator or an irregular
    diagonal terminates the update. Estimate the error from the last
    three extrapolations.
    """
    table.append(value)
    if len(table) < 3:
        return value, math.inf
    best, error = value, math.inf
    previous = math.inf
    for i in range(len(table) - 1, 1, -2):
        a, b, c = table[i - 2:i + 1]
        d1, d2, d3 = b - previous, c - b, b - a
        close2 = abs(d2) <= eps * max(abs(b), abs(c))
        close3 = abs(d3) <= eps * max(abs(a), abs(b))
        if close2 and close3:
            return c, max(abs(d2) + abs(d3), 5 * eps * abs(c))
        if close2 or close3 or abs(d1) <= eps * abs(b):
            del table[:i]
            break
        denominator = 1 / d1 + 1 / d2 - 1 / d3
        if abs(denominator * b) <= 1e-4:
            del table[:i]
            break
        previous = a
        result = b + 1 / denominator
        table[i - 2] = result
        estimate = abs(d2) + abs(result - c) + abs(d3)
        if estimate <= error:
            best, error = result, estimate
    error = sum(abs(best - old) for old in history) if len(history) == 3 else math.inf
    history.append(best)
    if len(history) > 3:
        history.pop(0)
    return best, max(error, 5 * eps * abs(best))


def _adaptive(f, a, b, eps_abs, eps_rel, limit, rule, extrapolate=False, eps=_EPS, parts=None):
    # A list given as parts receives the final parts (lo, hi, area, error).
    # Keep the larger-error half in the original slot. Sum the final
    # areas in slot order, independently of the running tolerance test.
    area, err, absolute, deviation = _pair(f, a, b, rule, eps)
    count = 2 * len(rule[0]) - 1
    target = max(eps_abs, eps_rel * abs(area))
    if not math.isfinite(area) or not math.isfinite(err):
        # QAG bisects once before stopping on a nonfinite error. An
        # isolated pole or 0/0 at the midpoint is no longer sampled on either half.
        if limit > 1:
            mid = (a + b) * 0.5
            u, e1 = _pair(f, a, mid, rule, eps)[:2]
            v, e2 = _pair(f, mid, b, rule, eps)[:2]
            # (QAGS would extrapolate from here on: its value is this one where the halves are smooth)
            if not extrapolate or e1 + e2 <= max(eps_abs, eps_rel * abs(u + v)):
                area = u + v
            count *= 3
        return area, math.nan, count, 3
    if limit == 1:
        return area, err, count, 1
    if err <= (100 if extrapolate else 50) * eps * absolute and err > target:
        return area, err, count, 2
    if err == 0 or (err <= target and err != deviation):
        return area, err, count, 0
    parts = [] if parts is None else parts
    parts.append((a, b, area, err))
    table, history = [area], []
    width = 0.375 * abs(b - a)
    wider_error = err
    next_index = None
    use_table = extrapolate
    best_error = math.inf
    # A cancelling integral can be small relative to integral(abs(f)).
    cancelling = abs(area) < (1 - 50 * eps) * absolute
    stagnant = growing = unsuccessful = 0
    status = 1
    while len(parts) < limit:
        if next_index is None:
            i = max(range(len(parts)), key=lambda j: parts[j][3])
        else:
            i, next_index = next_index, None
        lo, hi, old, old_err = parts[i]
        mid = 0.5 * (lo + hi)
        u, e1, _, d1 = _pair(f, lo, mid, rule, eps)
        v, e2, _, d2 = _pair(f, mid, hi, rule, eps)
        left, right = (lo, mid, u, e1), (mid, hi, v, e2)
        if e2 > e1:
            left, right = right, left
        parts[i] = left
        parts.append(right)
        both, errors = u + v, e1 + e2
        if extrapolate:
            area = area + both - old
            err = err + errors - old_err
        else:
            area += both - old
            err += errors - old_err
        if err <= max(eps_abs, eps_rel * abs(area)):
            status = 1 if extrapolate and len(parts) == limit else 0
            break
        if d1 != e1 and d2 != e2:
            if abs(old - both) <= 1e-5 * abs(both) and errors >= 0.99 * old_err:
                stagnant += 1
            if len(parts) > 10 and errors > old_err:
                growing += 1
        if stagnant >= (10 if extrapolate else 6) or growing >= 20:
            status = 2
            break
        if max(abs(lo), abs(hi)) <= (1 + 100 * _EPS) * (abs(mid) + 1000 * _TINY):
            status = 3
            break
        if use_table and len(parts) < limit:
            # QAGS attempts extrapolation after exhausting the significant
            # errors on wider intervals, typically at an endpoint singularity.
            if len(parts) == 2:
                wider_error = err
                target = max(eps_abs, eps_rel * abs(area))
                table.append(area)
                continue
            wider_error -= old_err
            if abs(mid - lo) > width:
                wider_error += errors
            # A narrow interval may dominate the error even while a wider
            # one needs splitting. QAGS keeps a decreasing prefix of the
            # error ranking as the remaining workspace shrinks.
            n = len(parts)
            order = sorted(range(n), key=lambda j: -parts[j][3])
            stop = n if n <= limit // 2 + 2 else limit + 3 - n
            if wider_error <= target:
                stop = 1
            for j in order[:stop]:
                if abs(parts[j][1] - parts[j][0]) > width:
                    next_index = j
                    break
            if next_index is not None:
                continue
            width *= 0.5
            wider_error = err
            result, estimate = _extrapolate(table, history, area, eps)
            if len(table) == 1:
                # The sequence is irregular. Continue by subdivision.
                use_table = False
            unsuccessful += 1
            if unsuccessful > 5 and best_error < 0.001 * err:
                status = 4
                break
            if estimate < best_error:
                best, best_error = result, estimate
                unsuccessful = 0
                target = max(eps_abs, eps_rel * abs(result))
                if estimate <= target:
                    status = 0
                    if not (cancelling and max(abs(area), abs(best)) <= 0.01 * absolute):
                        if area and (not 0.01 <= best / area <= 100 or err > abs(area)):
                            status = 5
                    return best, estimate, count * (2 * len(parts) - 1), status
    if best_error < err and best_error * abs(area) < err * abs(best):
        return best, best_error, count * (2 * len(parts) - 1), status
    value = 0.0
    for part in parts:
        value += part[2]
    return value, err, count * (2 * len(parts) - 1), status


def _integrate(f, a, b, eps_abs, eps_rel, limit, rule, algorithm, checked=False, ends=None):
    # A list given as ends receives the points where the final parts meet.
    parts = []
    if eps_abs <= 0 and eps_rel < 50 * _EPS:
        return 0.0, 0.0
    # Extrapolating rules reserve a workspace slot after the first
    # bisection. The count passed directly by nintegral includes every slot.
    infinite = math.isinf(a) or math.isinf(b)
    if limit > 2 and (algorithm == "qags" or infinite):
        limit -= 1
    if algorithm != "qag":
        if infinite:
            return math.nan, math.nan
        if algorithm == "qng":
            return _qng(f, a, b, eps_abs, eps_rel)
        return _adaptive(f, a, b, eps_abs, eps_rel, limit, _GK21, True)[:2]
    if infinite:
        if math.isinf(a) and math.isinf(b):
            def g(t):
                x = (1 - t) / t
                return (f(x) + f(-x)) / t / t
        elif math.isinf(a):
            def g(t):
                return f(b - (1 - t) / t) / t / t
        else:
            def g(t):
                return f(a + (1 - t) / t) / t / t
        result = _adaptive(g, 0.0, 1.0, eps_abs, eps_rel, limit, _GK15, True, parts=parts)
    else:
        result = _adaptive(f, a, b, eps_abs, eps_rel, limit, _RULES[rule - 1], parts=parts)
    if ends is not None:
        for t in {part[0] for part in parts} - {0.0 if infinite else a}:
            x = (1 - t) / t if infinite else t
            if not infinite:
                ends.append(x)
            else:
                if math.isinf(b):
                    ends.append((0.0 if math.isinf(a) else a) + x)
                if math.isinf(a):
                    ends.append((0.0 if math.isinf(b) else b) - x)
    if checked:
        if result[3] or not math.isfinite(result[0]):
            raise ValueError("numerical integration did not converge")
        return result[0]
    return result[:2]


def _peak(f, lo, p, hi, base):
    """(p, w): the top p of f between lo and hi, by golden section from the
    best point p known, and the distance w at which f is half way down to
    base."""
    top = f(p)
    w = 1e-9 * (hi - lo) + 2 * _EPS * abs(p) + 1e-300
    for _ in range(80):
        if hi - lo <= 1e-9 * max(abs(p), hi - lo, 1e-300):
            break
        q = p + 0.381966 * (hi - p) if hi - p > p - lo else p - 0.381966 * (p - lo)
        v = f(q)
        if v > top:
            lo, hi = (p, hi) if q > p else (lo, p)
            p, top = q, v
        elif q > p:
            hi = q
        else:
            lo = q
    # (from the top outwards: f may be as high again far from the peak)
    half = base + 0.5 * (top - base)
    while w < abs(p) + 1.0 and (f(p + w) > half or f(p - w) > half):
        w *= 2
    return p, 0.5 * w


def _descend(values, i, step):
    """The least of values met going down from place i, up to a place without
    a value (-inf); -inf when that is the first."""
    if not (0 <= i + step < len(values) and values[i + step] > -math.inf):
        return -math.inf
    while 0 <= i + step < len(values) and -math.inf < values[i + step] <= values[i]:
        i += step
    return values[i]


def _break_points(f, a, b, points, flat=1e-14):
    """Points of ]a, b[ to split at, and an estimate of the integral of |f|.

    An unbounded side is cut at the powers of 2 and a bounded interval into
    eighths. Every part is sampled, more closely towards the given points
    and the ends. Each narrow peak or dip seen there is framed by points at
    distances growing from its width, so that no rule on the parts can pass
    over it (QUADPACK's QAGP takes such points from the user). A rise of less
    than flat of the value is the rounding of a constant, not a peak.
    """
    if math.isinf(a) or math.isinf(b):
        start = 0.0 if math.isinf(a) and math.isinf(b) else (b if math.isinf(a) else a)
        cuts = {start}
        for k in range(-4, 21):
            if math.isinf(b):
                cuts.add(start + 2.0 ** k)
            if math.isinf(a):
                cuts.add(start - 2.0 ** k)
    else:
        cuts = {a + (b - a) * k / 8 for k in range(9)}
    cuts = sorted(cuts.union(p for p in points if a < p < b))
    grid = {cuts[-1]}
    for lo, hi in zip(cuts, cuts[1:]):
        grid.update(lo + (hi - lo) * k / 24 for k in range(24))
    for p in {c for c in points if a <= c <= b} | {c for c in (a, b) if math.isfinite(c)}:
        for k in range(1, 25):
            grid.update((p - 0.25 ** k, p + 0.25 ** k))
    grid = sorted(t for t in grid if cuts[0] <= t <= cuts[-1])

    def value(t):
        # (a sample outside the interval, or without a value, is no peak)
        v = float(f(t)) if a < t < b else math.nan
        return v if math.isfinite(v) else None

    values = [value(t) for t in grid]
    mass = sum((abs(u or 0.0) + abs(v or 0.0)) * 0.5 * (hi - lo) for u, v, lo, hi in zip(values, values[1:], grid, grid[1:]))
    peaks = []
    for sign in (1, -1):
        # the peaks, then the dips, each measured from its own foot
        def height(t):
            v = value(t)
            return -math.inf if v is None else sign * v
        heights = [-math.inf if v is None else sign * v for v in values]
        for i in range(1, len(grid) - 1):
            top = heights[i]
            if top == -math.inf or not heights[i - 1] <= top >= heights[i + 1]:
                continue
            base = max(_descend(heights, i, -1), _descend(heights, i, 1))
            if base == -math.inf:
                base = min(0.0, top)
            if not top - base > flat * max(abs(base), abs(top)):
                continue
            p, w = _peak(height, grid[i - 1], grid[i], grid[i + 1], base)
            j = min(max(bisect.bisect_right(cuts, p), 1), len(cuts) - 1)
            part = cuts[j] - cuts[j - 1]
            near, cut = min((p - cuts[j - 1], cuts[j - 1]), (cuts[j] - p, cuts[j]))
            # The width of a singularity at a cut shrinks with the distance to
            # it: the extrapolation on the part beside it deals with that. A
            # peak has a value at the cut too.
            if w < part / 24 and (near >= 1e-3 * part or w >= 100 * near or height(cut) > 0.5 * (base + top)):
                # (the narrowest first: the rule alone resolves a wave)
                peaks.append(((w < part / 100, (top - base) * w), p, w, part, near))
    peaks.sort(reverse=True)
    framed = []
    for _, p, w, part, near in peaks:
        # (a flat top is seen at several places)
        if len(framed) == 8 or any(abs(p - q) <= max(w, u) for q, u in framed):
            continue
        framed.append((p, w))
        if near > 0.1 * w:
            cuts.append(p)
        while w < part:
            cuts.extend((p - w, p + w))
            w *= 4
    return sorted({c for c in cuts if a < c < b}), mass


def _confirmed(f, a, b, value, points, known=(), slow=lambda: False, noise=None):
    """value, the integral of f from a to b by one adaptive rule, or a better
    one where a second computation shows that the rule missed a peak or lost
    digits at a singular endpoint.

    The second computation is QAGS on the parts between the break points and
    the points known, where the parts of the first rule met: what that rule
    saw, this one sees too, with at least as many samples. It replaces value
    only when its own error estimate is small. When it cannot tell, value
    stands. slow() tells whether samples have shown to be slow and noisy: then
    it stops at the digits it needs, and noise(lo, hi) bounds what the errors
    of the samples so far make in the integral from lo to hi.
    """
    try:
        cuts, mass = _break_points(f, a, b, points, 1e-11 if slow() else 1e-14)
        known = {p for p in known if a < p < b}
        found = _on_parts(f, [a] + sorted(known.union(cuts)) + [b], value, 1e-10 if slow() else 1e-12, noise if slow() else None)
        if found is None or found[1] > (1e-7 if slow() else 1e-9) * abs(found[0]):
            # The first rule crowds its parts at a singularity, down to where
            # f is all rounding error. The extrapolation needs none of those,
            # and _break_points samples closely there.
            width = 1e-3 * (b - a if math.isfinite(b - a) else 1.0)
            crowded = [p for p in (a, b, *points) if math.isfinite(p)]
            known = {p for p in known if all(abs(p - q) > width for q in crowded)}
            found = _on_parts(f, [a] + sorted(known.union(cuts)) + [b], value, 1e-10 if slow() else 1e-12, noise if slow() else None)
    except (ArithmeticError, ValueError):
        return value
    if found is None:
        return value
    second, error = found
    if abs(value - second) <= error + 1e-13 * max(abs(second), mass) or error > (1e-7 if slow() else 1e-9) * abs(second):
        return value
    return second


def _on_parts(f, ends, value, goal=1e-12, noise=None):
    """(integral, error estimate) of f as a sum over the parts between
    consecutive ends, for an integral near value. None when a part has no
    value or the sum takes too many samples. A part whose error estimate is
    the noise of its samples isn't subdivided for ever: see _confirmed."""
    small = 0.1 * goal * max(abs(value), 1e-300)

    def adapted(g, lo, hi, rule, low, high):
        if noise is None:
            return _adaptive(g, lo, hi, small, goal, 60, rule, True)
        values, last = {}, math.inf

        def kept(t):
            if t not in values:
                values[t] = g(t)
            return values[t]
        for limit in (6, 12, 24):
            part = _adaptive(kept, lo, hi, small, goal, limit, rule, True)
            if not part[1] > max(small, goal * abs(part[0])):
                return part
            if 0.1 * part[1] <= noise(low, high) and (part[1] <= 3e-10 * abs(value) or part[1] > 0.3 * last):
                return part  # (finer parts no longer help)
            last = part[1]
        return _adaptive(kept, lo, hi, small, goal, 60, rule, True)

    parts, error, count = [], 0.0, 0
    for lo, hi in zip(ends, ends[1:]):
        # (an unbounded part is as wide as its end is far: the tail of
        # 1/x^2 past 2^20 is all within t < 1e-6 otherwise)
        if math.isinf(lo):
            scale = max(abs(hi), 1.0)
            part = adapted(lambda t: scale * f(hi - scale * (1 - t) / t) / t / t, 0.0, 1.0, _GK15, lo, hi)
        elif math.isinf(hi):
            scale = max(abs(lo), 1.0)
            part = adapted(lambda t: scale * f(lo + scale * (1 - t) / t) / t / t, 0.0, 1.0, _GK15, lo, hi)
        else:
            part = adapted(f, lo, hi, _GK61, lo, hi)
        parts.append(part[0])
        error += part[1]
        count += part[2]
        if count > 60000 or not math.isfinite(part[0] + error):
            return None
    return math.fsum(parts), error


def _in_parts(f, a, b, points):
    """The integral as a sum over the parts between the points, to 1e-6 or 1e-6 of its value."""
    cuts = [a, *sorted({t for t in points if a < t < b}), b]
    n = len(cuts) - 1

    def parts(eps_abs, eps_rel):
        return [_integrate(f, lo, hi, eps_abs, eps_rel, 87, 6, "qag", checked=True) for lo, hi in zip(cuts, cuts[1:])]
    values = parts(1e-6 / n, 1e-6)
    goal = max(1e-6, 1e-6 * abs(math.fsum(values)))
    if 1e-6 * math.fsum(map(abs, values)) > 1.001 * goal:
        values = parts(goal / n, 0.0)  # (parts that cancel: each to the sum's tolerance)
    return math.fsum(values)


# ---- C's doubles

class _Double:
    """A float (or, principal, a complex number) that overflows to an infinity and divides by 0."""

    __slots__ = ("v", "principal")

    def __init__(self, v, principal=False):
        self.v, self.principal = v, principal

    def _to(self, v):
        return _Double(v, self.principal)

    def __float__(self):
        return float(self.v)

    def __complex__(self):
        return complex(self.v)

    def __abs__(self):
        return self._to(math.hypot(self.v.real, self.v.imag) if isinstance(self.v, complex) else abs(self.v))

    def __neg__(self):
        return self._to(-self.v)

    def __gt__(self, o):
        return self.v > _plain(o)

    def __lt__(self, o):
        return self.v < _plain(o)

    def __add__(self, o):
        return self._to(self.v + _plain(o))

    def __sub__(self, o):
        return self._to(self.v - _plain(o))

    def __rsub__(self, o):
        return self._to(o - self.v)

    def __mul__(self, o):
        a, b = self.v, _plain(o)
        if isinstance(b, complex):
            a, b = b, a
        if isinstance(a, complex) and not isinstance(b, complex):
            return self._to(complex(a.real * b, a.imag * b))
        return self._to(a * b)

    __radd__, __rmul__ = __add__, __mul__

    def __truediv__(self, o):
        return self * self._to(_plain(o)) ** -1.0 if isinstance(_plain(o), complex) else self._to(_quotient(self.v, _plain(o)))

    def __rtruediv__(self, o):
        return self._to(o) / self

    def __pow__(self, n):
        a, n = self.v, _plain(n)
        try:
            if isinstance(a, complex) or isinstance(n, complex) or not (a < 0 and n % 1):
                return self._to(a ** n)
            return self._to(complex(a) ** n if self.principal else math.nan)
        except ZeroDivisionError:
            return self._to(math.inf)
        except OverflowError:
            if isinstance(a, complex) or isinstance(n, complex):
                return self._to(complex(math.nan, math.nan))
            return self._to(-math.inf if a < 0 and n % 2 else math.inf)

    def __rpow__(self, a):
        return self._to(float(a) if not isinstance(a, complex) else a) ** self


def _plain(v):
    return v.v if isinstance(v, _Double) else v


def _quotient(a, b):
    if b:
        return complex(a.real / b, a.imag / b) if isinstance(a, complex) else a / b
    if isinstance(a, complex):
        return complex(math.nan, math.nan)
    return math.nan if a != a or not a else math.copysign(math.inf, a) * math.copysign(1.0, b)


# where Sage's value on the real branch cut is not C's: above 1 (1) or below -1 (-1)
_OTHER_SIDE = {"asin": 1, "acos": 1, "atanh": -1, "acosh": -1}


class _DoubleMath:
    """math's functions on _Double: infinite past the doubles, NaN or the principal value outside the domain."""

    def __init__(self, plain, principal):
        self._functions, self._principal = plain, principal

    def number(self, re, im=0.0):
        if not self._principal:
            raise TypeError("must be real number, not complex")
        return _Double(complex(re, im), True)

    def of(self, f, name=None):
        def g(*args):
            args = [_plain(t) for t in args]
            special = any(isinstance(t, complex) for t in args)
            try:
                if not special:
                    return _Double(f(*args), self._principal)
            except OverflowError:
                odd = name == "sinh" and args[0] < 0 or name == "expm1" and args[0] < 0
                return _Double(-math.inf if odd else math.inf, self._principal)
            except ZeroDivisionError:
                return _Double(math.inf, self._principal)
            except ValueError:
                if name == "log" and args == [0]:
                    return _Double(-math.inf, self._principal)
                if not self._principal:
                    return _Double(math.nan, False)
            if not self._principal or not hasattr(cmath, name or ""):
                raise NotImplementedError("%s of a complex number" % (name or "a function"))
            try:
                z, x = getattr(cmath, name)(*args), complex(args[0])
                if x.imag == 0 and name in _OTHER_SIDE and _OTHER_SIDE[name] * x.real > 1:
                    # (on its cut the function has two limits: the one of arcsin(5/2).n(), as Sage)
                    z = complex(-z.real, z.imag) if name == "acosh" else z.conjugate()
                return _Double(z, True)
            except (OverflowError, ValueError):
                return _Double(complex(math.nan, math.nan), True)
        return g

    def __getattr__(self, name):
        f = getattr(self._functions, name)
        return self.of(f, name) if callable(f) else f


# ---- doubles whose exponent has no bound

_LN2_100 = 878668439483319573618263538048   # log(2)*2^100


class _Wide:
    """m*2^e with m a double, 1/2 <= |m| < 1: a real value that neither overflows nor underflows, so a quotient of
    two huge values is right. m can also be 0, infinite or NaN (then e is 0). When lost, 0 stands for some tiny
    number and an infinity for some huge one; where that number matters, the result is NaN. The exponent e may be
    off by at most `off` (e^t for a huge t, itself rounded). err bounds the relative error that comes from gamma
    values: gamma(x + 1/3) at x = 10^10 has 4 digits, and gamma(x + 10^-9)/gamma(x) - 1 few. As a float, a value
    known to less than 9 digits is NaN, unless it is certainly tiny. lost is 2 when that number is below 2^(-2^500), or
    above 2^(2^500), so that a root of it is 0 or infinite too. exact: no operation so far has rounded (x + 1/2, not
    x + 1/3), but for `rest`: the number is m*2^e + rest, and that part is below m*2^e*2^(-50). So the 1 + t of a tiny
    t gives t again when 1 is subtracted, and sqrt(1 + t) - 1 gives t/2."""

    __slots__ = ("m", "e", "lost", "off", "err", "exact", "rest")

    def __init__(self, m, e=0, lost=False, off=0, err=0.0, exact=False, rest=None):
        self.m, k = math.frexp(m)
        special = m == 0 or not math.isfinite(m)
        self.e, self.lost, self.off = 0 if special else e + k, lost if special else False, 0 if special else off
        self.err, self.exact, self.rest = 0.0 if special else err, exact, None
        if rest is not None and exact:
            if special or not math.isfinite(rest.m) or rest.m and rest._top() > self.e - 50:
                self.exact = False
            else:
                self.rest = _Wide(rest.m, rest.e, rest.lost, rest.off, rest.err)

    def _top(self):
        """An integer t with |value| < 2^t, for a finite value."""
        return self.e + self.off + (math.frexp(1 + self.err)[1] if self.err else 0)

    def __float__(self):
        if math.isfinite(self.m) and self.m and self._top() < -1000:
            return math.ldexp(self.m, max(self.e, -1100))
        if self.off and abs(self.e) < self.off + 1100 or self.err > 1e-9 and abs(self.e) < 1100:
            return math.nan
        if self.e > 1024:
            return math.copysign(math.inf, self.m)
        return math.ldexp(self.m, max(self.e, -1100))

    def __abs__(self):
        return -self if self.m < 0 else self

    def __neg__(self):
        return _Wide(-self.m, self.e, self.lost, self.off, self.err, self.exact, self.rest and -self.rest)

    def __gt__(self, o):
        return (self - o).m > 0

    def __lt__(self, o):
        return (self - o).m < 0

    def _hides(self, o):
        """Whether self is lost and o, a factor, is of the opposite size."""
        return self.lost and math.isfinite(o.m) and o.m != 0 and (o.e > 500 if self.m == 0 else o.e < -500)

    def __mul__(self, o):
        o = _wide(o)
        if self._hides(o) or o._hides(self):
            return _Wide(math.nan)
        exact, rest = self.exact and o.exact, None
        if exact:
            n = int(self.m * 2.0 ** 53) * int(o.m * 2.0 ** 53)
            exact = (n // (n & -n or 1)).bit_length() <= 53
            if exact and self.rest:
                rest = self.rest * _Wide(o.m, o.e)
            if exact and o.rest:
                rest = o.rest * _Wide(self.m, self.e) + (rest or 0.0)
        return _Wide(self.m * o.m, self.e + o.e, self.lost or o.lost, self.off + o.off, self.err + o.err, exact, rest)

    def _beside(self, t):
        """self + t for a t that is certainly below the digits of self."""
        rest = self.rest + t if self.rest else t
        return _Wide(self.m, self.e, self.lost, self.off, self.err, self.exact, rest)

    def __add__(self, o):
        o = _wide(o)
        if self.m == 0 and (o.m or not self.lost):
            return o._beside(self) if self.lost and o.exact else o
        if o.m == 0:
            return self._beside(o) if o.lost and self.m and self.exact else self
        if not (math.isfinite(self.m) and math.isfinite(o.m)):
            return _Wide(self.m + o.m, 0, self.lost or o.lost)
        big, small = (self, o) if self.e >= o.e else (o, self)
        if big.exact and big.e - small._top() >= 53:
            return big._beside(small)
        off = self.off + o.off
        if big.e - big.off - small._top() > 200:
            return _Wide(big.m, big.e, False, big.off, big.err)
        if off and big.e - small.e < off + 60:
            return _Wide(math.nan)
        low, err = math.ldexp(small.m, max(small.e - big.e, -200)), 0.0
        m = big.m + low
        exact = big.exact and small.exact and low - (m - big.m) == 0
        if m == 0 and not exact:
            # (what is left of cosh(x) - sinh(x) at x = 750 is past these digits)
            return _Wide(math.nan)
        if exact and (big.rest or small.rest):
            rest = big.rest + small.rest if big.rest and small.rest else big.rest or small.rest
            r = _Wide(m, big.e, exact=True, rest=rest)
            return r if r.exact else _Wide(m, big.e) + rest if m else rest
        if big.err or small.err:
            err = (abs(big.m) * big.err + abs(low) * small.err) / abs(m)
        return _Wide(m, big.e, False, big.off, err, exact)

    __radd__, __rmul__ = __add__, __mul__

    def __sub__(self, o):
        return self + -_wide(o)

    def __rsub__(self, o):
        return -self + o

    def _inverse(self):
        if self.m == 0:
            return _Wide(math.copysign(math.inf, self.m), 0, self.lost)
        r = _Wide(1.0 / self.m, -self.e, self.lost, self.off, self.err, abs(self.m) == 0.5 and self.exact)
        return r._beside(-(self.rest * r * r)) if r.exact and self.rest else r

    def __truediv__(self, o):
        return self * _wide(o)._inverse()

    def __rtruediv__(self, o):
        return self._inverse() * o

    def __pow__(self, n):
        n = _wide(n)
        if n.rest and self.m > 0 and math.isfinite(self.m):
            # (2^(1 + t) = 2 + 2*log(2)*t for a tiny t)
            r, log = self ** float(n), _wide_log(self)
            return _uncertain(r, abs(float(n) * log) * n.err) if n.err else r._beside(n.rest * _Wide(r.m, r.e) * log)
        spread, n = n.err, float(n)
        if n != n or math.isinf(n):
            return _Wide(math.nan)
        if spread and n and self.m > 0:
            # (an uncertain exponent)
            return _uncertain(self ** n, abs(n * _wide_log(self)) * spread)
        if n < 0:
            return (self ** -n)._inverse()
        if n == 0:
            return _Wide(1.0)
        if self.exact and self.m == 0.5 and self.e == 1:
            # (1^n, and (1 + t)^n = 1 + n*t for a tiny n*t)
            r = _Wide(1.0, exact=True, rest=self.rest and self.rest * n)
            return r if r.exact else _Wide(math.nan)
        whole = n == int(n)
        if self.m < 0 and not whole:
            return _Wide(math.nan)
        if self.lost and (n < 1 if self.lost != 2 else n < 2.0 ** -400):
            # (a root of a huge or tiny number can be of any size)
            return _Wide(math.nan)
        if self.m == 0 or not math.isfinite(self.m):
            return _Wide(self.m if whole and n % 2 else abs(self.m), 0, self.lost and (1 if n < 2.0 ** -8 else self.lost))
        if whole and n <= 1024:
            r = self
            for bit in bin(int(n))[3:]:
                r = r * r
                if bit == "1":
                    r = r * self
            return r
        p, q = n.as_integer_ratio()
        r = _wide_exp_fixed(p * (_log_fixed(abs(self.m)) + self.e * _LN2_100) // q, abs(n) * self.err)
        if self.off:
            r = _Wide(r.m, r.e, False, r.off + p * self.off // q + 2, r.err)
        return -r if self.m < 0 and n % 2 else r

    def __rpow__(self, a):
        return _wide(a) ** self


def _whole_root(v):
    """Whether the square root of the double v > 0 is a double."""
    p, q = v.as_integer_ratio()
    return math.isqrt(p) ** 2 == p and math.isqrt(q) ** 2 == q


def _wide(v):
    if isinstance(v, _Wide):
        return v
    v = float(v)
    # (a constant with more binary digits is taken for a rounded one, as 1/3 is)
    return _Wide(v, exact=(1024 * v).is_integer())


def _uncertain(v, spread):
    """v, when its logarithm has the error spread."""
    if spread < 0.5:
        return _Wide(v.m, v.e, v.lost, v.off, v.err + spread)
    # (not even the leading digit is known, but the size may be)
    return _Wide(v.m, v.e, v.lost, v.off + int(1.5 * spread) + 1, 1.0) if spread < 2.0 ** 1000 else _Wide(math.nan)


def _wide_log(v):
    return math.log(v.m) + v.e * math.log(2)


def _wide_exp(t):
    if t != t or -700 < t < 700:
        return _Wide(math.exp(t))
    if math.isinf(t):
        return _Wide(math.inf if t > 0 else 0.0, 0, 2)
    p, q = t.as_integer_ratio()
    return _wide_exp_fixed((p << 100) // q)


def _wide_exp_fixed(t, err=0.0):
    """e^(t/2^100) with the relative error err, for an integer t."""
    k, r = divmod(t, _LN2_100)
    size = abs(t) >> 100
    # (past 2^30 even the leading digits of e^t are unknown: t is rounded)
    return _Wide(math.exp(r / 2 ** 100), k, False, 0 if size < 2 ** 30 else size >> 44, err)


def _log_fixed(t):
    """log(t)*2^100 for a double t > 0, as an integer, to about 2^-90."""
    m, e = math.frexp(t)
    if m < 0.7:
        m, e = 2 * m, e - 1
    p, q = m.as_integer_ratio()
    # log(p/q) = 2*atanh(z), z = (p - q)/(p + q), |z| < 0.18
    z = (abs(p - q) << 100) // (p + q)
    square, total, k = z * z >> 100, 0, 1
    while z:
        total += z // k
        z, k = z * square >> 100, k + 2
    return e * _LN2_100 + (2 * total if p > q else -2 * total)


def _wide_gamma(t, err=0.0):
    """gamma(t) for a double t > 170 with the relative error err, by Stirling's
    series. The logarithm is in fixed point: as a double it would lose the
    digits of gamma(1000) past the 12th."""
    p, q = t.as_integer_ratio()
    # 1/(12*t) - 1/(360*t^3) + 1/(1260*t^5), and log(2*pi)/2
    rest = (1 / 12 - (1 / 360 - 1 / (1260 * t * t)) / (t * t)) / t + 0.9189385332046727
    k, r = divmod((2 * p - q) * _log_fixed(t) // (2 * q) - (p << 100) // q + int(rest * 2 ** 100), _LN2_100)
    # (the error of the logarithm)
    err = math.log(t) * err * t + 2 * _EPS + t * 2.0 ** -88
    return _Wide(math.exp(r / 2 ** 100), k, False, 0 if err < 0.01 else int(min(2 * err, 2.0 ** 1000)) + 1, err)


def _wide_erfc(t, err=0.0):
    """erfc(t) for a double t >= 26 with the relative error err, by its asymptotic series."""
    p, q = t.as_integer_ratio()
    total, term = 1.0, 1.0
    for k in range(1, 9):
        term *= -(2 * k - 1) / (2 * t * t)
        total += term
    return _uncertain(_wide_exp_fixed(-(p * p << 100) // (q * q), 4 * _EPS), 2 * t * t * err) * (total / (t * math.sqrt(math.pi)))


def _wide_Ei(t, err=0.0):
    """Ei(t) for a double |t| >= 50 with the relative error err, by its asymptotic series."""
    p, q = t.as_integer_ratio()
    total, term = 1.0, 1.0
    for k in range(1, 31):
        term *= k / t
        total += term
    return _uncertain(_wide_exp_fixed((p << 100) // q, 4 * _EPS), abs(t) * err) * (total / t)


# the slopes at 0 of the functions that are 0 there, with no term in t^2
_SMALL = dict.fromkeys(("sin", "tan", "asin", "atan", "sinh", "tanh", "asinh", "atanh"), 1.0) | {"erf": 2 / math.sqrt(math.pi)}


class _WideMath:
    """math's functions on _Wide, as _DoubleMath; NaN outside the domain."""

    def __init__(self, plain):
        self._functions = plain

    @staticmethod
    def number(re, im=0.0):
        raise TypeError("must be real number, not complex")

    @staticmethod
    def of(f, name=None):
        def g(*args):
            args = [_wide(t) for t in args]
            t = args[0]
            v = float(t)
            if name in ("exp", "sinh", "cosh", "expm1") and abs(v) >= 700:
                r = _wide_exp(v if name == "exp" else abs(v))
                if t.err and math.isfinite(v):
                    r = _uncertain(r, abs(v) * t.err)
                if name == "exp":
                    return r
                if name == "expm1" and v < 0:
                    return _Wide(-1.0)
                r = _Wide(r.m, r.e - (name != "expm1"), r.lost, r.off, r.err)
                return -r if name == "sinh" and v < 0 else r
            if name == "gamma" and 170 < v < math.inf and not t.off:
                return _wide_gamma(v, t.err + (0.0 if t.exact else 0.5 * _EPS))
            if name == "erfc" and v >= 2.0 ** 499:
                return _Wide(0.0, 0, 2)
            if name == "erfc" and v >= 26 and not t.off:
                return _wide_erfc(v, t.err + (0.0 if t.exact else 0.5 * _EPS))
            if name == "Ei" and v <= -2.0 ** 499:
                return _Wide(-0.0, 0, 2)
            if name == "Ei" and (-math.inf < v <= -50 or 700 <= v < math.inf) and not t.off:
                return _wide_Ei(v, t.err + (0.0 if t.exact else 0.5 * _EPS))
            if name == "sqrt" and (t.off and t.m > 0 or t.lost == 2):
                return t ** 0.5
            tiny = t._top() if t.m else -2000 if t.lost else 0
            if tiny < -27 and name in ("cos", "cosh"):
                return _wide(1.0) + t * t * (0.5 if name == "cosh" else -0.5)
            if tiny < -54 and len(args) == 1:
                # (few digits of t may be known, but it is certainly tiny: the terms left out are below its digits)
                if name in _SMALL or name in ("expm1", "log1p"):
                    r = t * _SMALL.get(name, 1.0)
                    return _Wide(r.m, r.e, r.lost, r.off, r.err + _EPS)
                if name in ("exp", "erfc"):
                    return _wide(1.0) + (t if name == "exp" else t * -_SMALL["erf"])
            if t.exact and t.rest and name == "log" and v == 1:
                return t.rest
            if t.exact and name == "sqrt" and v > 0 and _whole_root(v):
                r = _Wide(math.sqrt(v), exact=True)
                return r._beside(t.rest * (0.5 / r)) if t.rest else r
            if t.lost and name in ("log", "sqrt") or t.off and (name != "log" or abs(t.e) < 2 ** 20 * t.off):
                return _Wide(math.nan)
            if t.m > 0 and math.isfinite(t.m) and abs(t.e) > 1000:
                if name == "log" and len(args) == 1:
                    r = _wide_log(t)
                    return _Wide(r, err=(t.err + t.off) / abs(r) + (_EPS if t.err or t.off else 0.0))
                if name == "sqrt":
                    return _Wide(math.sqrt(t.m * (1 + t.e % 2)), t.e // 2, err=0.5 * t.err)
            try:
                at = [float(t) for t in args]
                r = f(*at)
                if not math.isfinite(r):
                    return _Wide(r, 0, True)
                err = 2.0 ** -1074 / abs(r) if 0 < abs(r) < 2.0 ** -1022 else 0.0
                if name == "gamma" and r:
                    # (its slope: about log|v|, and 1/d at the distance d from a pole)
                    d = abs(v - round(v)) if v < 0.5 else 1.0
                    err += abs(v) * (math.log(abs(v) + 2) + 4 / d) * (t.err + (0.0 if t.exact else 0.5 * _EPS)) + 4 * _EPS
                else:
                    for i, t in enumerate(args):
                        if t.err:
                            near = f(*at[:i], at[i] * (1 + 2.0 ** -20), *at[i + 1:])
                            err += abs(near - r) * 2 ** 20 * t.err / abs(r) if r else math.inf
                return _Wide(math.nan if r == 0 and err else r, 0, True, err=err)
            except (OverflowError, ZeroDivisionError):
                return _Wide(math.nan)
            except ValueError:
                return _Wide(-math.inf if name == "log" and t.m == 0 else math.nan)
        return g

    def __getattr__(self, name):
        f = getattr(self._functions, name)
        return self.of(f, name) if callable(f) else f


_world = 0  # which small perturbation stands for the rounding errors, 0 for none (_ball_value)


def _nudge(size, *key):
    """An error of about the given size that depends on the operation and its operands alone, 0 in world 0."""
    if not _world or not size:
        return 0.0
    u = 0.0
    for k in key:
        m = math.frexp(k)[0] * 67108864
        u = 0.6180339887 * (u % 1) + 0.7548776662 * (high := math.floor(m)) + 0.5698402910 * math.floor((m - high) * 134217728)
    u = 97.4090910340 * _world * (0.1 + u % 1) % 1
    return size * (0.5 + 1.5 * u if u < 0.5 else 0.25 - 1.5 * u)


class _Ball:
    """A real number c + d + t up to 2^r, for three doubles, each below the digits of the one before. r counts what a sum
    was too coarse to keep: (3 + s) - 3 is known within 2^r for the tiny s. Rounding isn't counted there. It is the same
    in equal operations, so that exp(1/3 + s) - exp(1/3) is s*exp(1/3), and is measured by _ball_value. c is infinite for
    a value that is certainly past 2^r, r >= 1000, and at most 2^most, and NaN when nothing is known. Such a value may
    still have ref = (sign, a, n, e, z), for sign*a^n up to 2^e of it, plus z: (7 + s)^400 - 7^400 is tiny for a tiny s."""

    __slots__ = ("c", "d", "t", "r", "most", "ref")

    def __init__(self, c, r=-math.inf, d=0.0, t=0.0, most=math.inf, ref=None):
        self.most, self.ref = most, ref
        if r < 1020 and math.isfinite(c) and math.isfinite(d) and math.isfinite(t):
            self.c, self.d, self.t, self.r = c, d, t, r
            return
        if r >= 1020 and math.isfinite(c) and r < _log2(c) - 1:
            self.most = _log2(c) + 1
            c, r = math.copysign(math.inf, c), _log2(c) - 1
        self.c, self.d, self.t, self.r = c if math.isinf(c) else math.nan, 0.0, 0.0, r if r > 1000 else 1000.0

    @staticmethod
    def of(c, terms, r=-math.inf, small=None):
        """c plus the terms, all much smaller than c. What is lost of a sum is an error that it absorbs. For another
        function it is a rounding, unless one of the terms small, by which its value moves, lies below the digits of t."""
        if not (math.isfinite(c) and r < 1020):
            return _Ball(c, r)
        d = t = lost = 0.0
        for z in terms:
            if z:
                d, z = _two_sum(d, z)
                if z:
                    t, z = _two_sum(t, z)
                    lost += abs(z)
        d, t = _two_sum(d, t)
        c, d = _two_sum(c, d)
        d, t = _two_sum(d, t)
        if c and abs(d) > abs(c) * 2.0 ** -52:  # (c was cancelled)
            c, d = _two_sum(c, d)
        if lost and small is not None and not any(0 < abs(z) < abs(c) * 2.0 ** -150 for z in small):
            t += _nudge(lost + abs(t) * 2.0 ** -52, c, d, t)
            lost = 0.0
        return _Ball(c, _log_sum(r, _log2(lost)) if lost else r, d, t)

    def _point(self):
        """c and the bound, with d and t counted in it."""
        return self if not self.d else _Ball(self.c, _log_sum(self.r, _log2(self.d) + 1e-9))

    def __neg__(self):
        return _Ball(-self.c, self.r, -self.d, -self.t, self.most, self.ref and (-self.ref[0], *self.ref[1:4], -self.ref[4]))

    def __abs__(self):
        return -self if self.c < 0 else self

    def __add__(self, o):
        a, b = self, _ball(o)
        c = a.c + b.c
        if not math.isfinite(c):
            if a.ref and b.ref and a.ref[0] == -b.ref[0] and a.ref[1:3] == b.ref[1:3]:
                off = max(a.most, b.most) + max(a.ref[3], b.ref[3]) + 1
                if off < 900:
                    return _Ball(0.0, off) + a.ref[4] + b.ref[4]
            # (below 2^1024 what is finite may still take away most of it)
            low = max((s.r for s in (a, b) if math.isinf(s.c)), default=1000.0)
            finite = [s for s in (a, b) if math.isfinite(s.c)]
            ref = (a.ref or b.ref) if len(finite) == 1 else None
            return _Ball(c if len(finite) != 1 or _log2(finite[0].c) < low - 1 else math.nan, low - 1,
                         most=1 + max(s.most if math.isinf(s.c) else max(_log2(s.c), s.r) + 1 for s in (a, b)),
                         ref=ref and (*ref[:4], ref[4] + finite[0]))
        c, low = _two_sum(a.c, b.c)
        return _Ball.of(c, (low, a.d, b.d, a.t, b.t), _log_sum(a.r, b.r))

    def __mul__(self, o):
        a, b = self, _ball(o)
        if math.isinf(a.c) or math.isinf(b.c):
            a, b = (a, b) if math.isinf(a.c) else (b, a)
            if abs(b.c) == 1 and b.r == -math.inf and not b.d:
                return a if b.c > 0 else -a
            low = a.r + (b.r if math.isinf(b.c) else _log2(b.c) - (b.r > -math.inf or b.d != 0) if b.r < _log2(b.c) - 1 else -math.inf)
            most = a.most + (b.most if math.isinf(b.c) else 0.0 if math.isnan(b.c) else max(_log2(b.c), b.r) + 1)
            if low < 1000 and most < -20 and not math.isnan(b.c):
                return _Ball(0.0, most)  # (exp(800) by exp(-exp(800)))
            return _Ball(a.c * b.c if low >= 1000 else math.nan, low, most=most)
        if math.isnan(a.c) or math.isnan(b.c):
            return _Ball(math.nan)
        for s, z in ((a, b), (b, a)):
            if not z.d and z.r == -math.inf and abs(math.frexp(z.c)[0]) in (0, 0.5) and -900 < _log2(s.t or s.d or s.c) + _log2(z.c):
                c = s.c * z.c
                return _Ball(c, s.r + _log2(z.c), s.d * z.c, s.t * z.c) if z.c else _Ball(0.0)
        p, q = _log2(a.c), _log2(b.c)
        size = p + q
        r = _log_sum(max(p, a.r) + 1 + b.r, max(q, b.r) + 1 + a.r)
        if size < -900:
            if size < -1060:
                return _Ball(0.0, _log_sum(r, size + 1))
            return _Ball(a.c * b.c, _log_sum(r, size - 50, -1074))  # (a later factor may be as large)
        if size > 1022:
            return _Ball(math.copysign(math.inf, a.c) * b.c if a.r < p - 2 and b.r < q - 2 else math.nan, size - 2, most=size + 2)
        c, low = _two_product(a.c, b.c)
        (x, u), (y, v) = _two_product(a.c, b.d), _two_product(b.c, a.d)
        parts = (u, v, a.d * b.d, a.c * b.t, b.c * a.t)
        noise = (_nudge(sum(map(abs, parts)) * 2.0 ** -50, c, x + y, 3.0),) if x or y else ()
        return _Ball.of(c, (low, x, y) + parts + noise, r, (x, y) + parts[3:])

    __radd__, __rmul__ = __add__, __mul__

    def __sub__(self, o):
        return self + -_ball(o)

    def __rsub__(self, o):
        return -self + o

    def _inverse(self):
        a = self
        if math.isinf(a.c):
            return _Ball(0.0, -a.r)
        size = _log2(a.c)
        if not a.r < size - 1:
            raise ZeroDivisionError  # (perhaps)
        r = a.r - 2 * size + 1
        c = 1 / a.c
        if not math.isfinite(c) or abs(c) < 2.0 ** -1000 or abs(c) > 2.0 ** 1000:
            return _Ball(c, _log_sum(r, -1074) if math.isfinite(c) else -size - 1)
        p, low = _two_product(c, a.c)
        e = (1 - p) - low
        z, low = _two_product(c, c)
        parts = (*_two_product(-z, a.d), *_two_product(c, e), -low * a.d, -z * a.t, c * e * e)
        return _Ball.of(c, parts + tuple(_nudge(abs(z) * 2.0 ** -50, a.c, 1.0 + i) for i, z in enumerate((c * 2.0 ** -53 if e or a.d else 0.0, parts[5]))), r, (parts[0], parts[5]))

    def __truediv__(self, o):
        return self * _ball(o)._inverse()

    def __rtruediv__(self, o):
        return self._inverse() * o

    def __pow__(self, n):
        a, n = self, _ball(n)
        if n.r == -math.inf and not n.d and n.c == int(n.c) and abs(n.c) <= 1024:
            r = _Ball(1.0)
            for bit in bin(int(abs(n.c)))[2:]:
                r = r * r
                if bit == "1":
                    r = r * a
            return r._inverse() if n.c < 0 else r
        if math.isnan(a.c) or math.isnan(n.c):
            return _Ball(math.nan)  # (math.pow(1, nan) is 1)
        if math.isinf(n.c) and a._point().r < -4 and (a.c > 1.25 or 0 < a.c < 0.75):
            low = n.r - 3  # (|log2(a)| > 1/8)
            return _Ball(math.inf, low) if (n.c > 0) == (a.c > 1) else _Ball(0.0, -2.0 ** min(low, 990.0))
        if math.isinf(a.c) or math.isinf(n.c):
            return _Ball(math.nan)
        if a.c == 0:
            # (or some tiny number, perhaps negative)
            return _Ball(0.0 if a.r == -math.inf and n.r < _log2(n.c) - 1 and n.c > 0 else math.nan)
        size = _log2(a.c)
        if a.c < 0 or not a.r < size - 1:
            return _Ball(math.nan)
        if (2 * n.c).is_integer() and abs(n.c) < 32 and a.r < size - 4 and abs(size * n.c) < 900:
            # (as sqrt computes it: 2^(1/2 + s) - sqrt(2) is a multiple of s; without a root where there is none, since
            # 2^(1 + s) - 2 is one of s only when the first 2 is exact)
            r = a ** n.c if n.c == int(n.c) else _BallMath.of(math.sqrt, "sqrt")(a) ** (2 * n.c)
            if not n.d and n.r == -math.inf:
                return r
            log = math.log(a.c)
            z = log * n.d
            return r * _Ball.of(1.0, (z, log * n.t, z * z / 2, _nudge(abs(z) * 2.0 ** -50, a.c, n.c)), n.r + _log2(log) + 1, (z, log * n.t))
        # (the logarithm of the power, and how far it is off)
        log = math.log(a.c)
        top = n.c * math.log2(a.c)
        off = _log_sum(n.r + _log2(log), a.r - size + 1 + _log_sum(_log2(n.c), n.r))
        parts = [log * n.t]
        if n.d:
            parts += _two_product(log, n.d)
        if a.d:
            z = a.d / a.c
            back, low = _two_product(z, a.c)
            parts += [*_two_product(n.c, z), n.c * ((((a.d - back) - low) + a.t) / a.c)]
        far = sum(parts)
        if top < -1000 or top > 1010:
            low = _log_sum(off + 1, _log2(far) + 1, _log2(top) - 50)
            if not low < _log2(top) - 1:
                return _Ball(math.nan)
            return _Ball(0.0, max(top, -1e299) + 2.0 ** min(low, 990.0)) if top < 0 else _Ball(
                math.inf, top - 2 - 2.0 ** low, most=top + 2 + 2.0 ** low, ref=None if a.d or n.d or off > -1 else (1, a.c, n.c, off + 1, _Ball(0.0)))
        if off > -1 or not abs(far) < 16:
            return _Ball(math.nan)
        v = math.pow(a.c, n.c)
        if abs(n.c) < 2.0 ** -27:
            v, z = 1.0, n.c * log
            parts += [z, z * z / 2, z * z * z / 6]
            near = 0.0
        else:
            near = 0.0 if a.c == 1 or n.c == 1 or n.c == 0.5 and _whole_root(a.c) else 2.0 ** -51 * v
        extra = math.expm1(far) - far if abs(far) > 2.0 ** -20 else far * far / 2
        noise = [_nudge(near, a.c, n.c, 3.0), _nudge(v * sum(map(abs, parts)) * 2.0 ** -49, a.c, n.c, 5.0)]
        if abs(far) > 2.0 ** -20:
            whole = _two_sum(v, v * math.expm1(far))
            return _Ball.of(whole[0], [whole[1]] + noise, off + 1 + _log2(whole[0]), ())
        return _Ball.of(v, [y for z in parts if z for y in _two_product(v, z)] + [v * extra] + noise, off + 1 + _log2(v),
                        [v * z for z in (log * n.d, log * n.t, n.c * (a.d / a.c), n.c * (a.t / a.c))])

    def __rpow__(self, a):
        return _ball(a) ** self


def _ball(v):
    if isinstance(v, _Ball):
        return v
    v = float(v)
    if not math.isfinite(v) or (1024 * v).is_integer() and abs(v) < 2.0 ** 53:
        return _Ball(v)
    d = _digits_after(v)
    return _Ball.of(v, d or (_nudge(abs(v) * 2.0 ** -53, v),))


@functools.lru_cache(4096)
def _digits_after(v):
    """What the double v lacks to the constant that it stands for, as two doubles, None when unknown: v is pi, e, or the
    double nearest to a fraction with a small denominator, as in 1/3 + exp(-x)."""
    if v == math.pi:
        return 1.2246467991473532e-16, -2.9947698097183397e-33
    if v == math.e:
        return 1.4456468917292502e-16, -2.1277171080381768e-33
    if not 2.0 ** -40 < abs(v) < 2.0 ** 40:
        return None
    q = Fraction(v).limit_denominator(1000)
    if float(q) != v:
        return None
    d = q - Fraction(v)
    return float(d), float(d - Fraction(float(d)))


def _ball_value(f, t):
    """f(t), f made of operations on _Ball, and log2 of a bound of its error: (NaN, oo) when none is found, (NaN, 0) where
    a divisor may be 0. The rounding
    is measured: f is computed again with other errors in its place, the same ones in equal operations."""
    global _world
    values = []
    try:
        for _world in range(4):
            v = _ball(f(_Ball(t)))
            if not math.isfinite(v.c):
                return math.nan, math.inf
            values.append(v)
    except ZeroDivisionError:
        return math.nan, 0.0
    except (TypeError, ValueError, ArithmeticError, NotImplementedError):
        return math.nan, math.inf
    finally:
        _world = 0
    v = values[0]
    spread = max(abs((w.c - v.c) + (w.d - v.d) + (w.t - v.t)) for w in values)
    return v.c, _log_sum(max(w.r for w in values), _log2(spread) + 6)


class _BallMath:
    """math's functions on _Ball."""

    def __init__(self, plain):
        self._functions = plain

    @staticmethod
    def of(f, name=None):
        def g(*args):
            args = [_ball(a) for a in args]
            a = args[0]
            c, r = a.c, a.r
            if len(args) > 1 or name not in _SLOPES:
                if name == "erfc" or any(b.r > -math.inf or b.d or not math.isfinite(b.c) for b in args):
                    return _Ball(math.nan)
                try:
                    v = f(*(b.c for b in args))
                except OverflowError:
                    v = math.nan
                # (0.0 can be a tiny value: Ei(-750))
                return _Ball(v, -math.inf if abs(v) > 2.0 ** -980 else -980, _nudge(abs(v) * 2.0 ** -40, *(b.c for b in args)))
            if name == "log1p" and c < -0.5:
                return _BallMath.of(math.log, "log")(a + 1.0)
            if math.isinf(c):
                if c < 0 and name == "exp" or c > 0 and name == "erfc":
                    return _Ball(0.0, -2.0 ** min(r, 990.0))
                return _Ball(math.inf if c > 0 and name in ("exp", "cosh", "gamma") else math.nan, r)
            if name in ("exp", "erfc") and (c < -690 if name == "exp" else c > 25) and r < _log2(c) - 1:
                # (below the doubles: a bound)
                r = _log_sum(r, _log2(c) - 50)
                return _Ball(0.0, (c + 2.0 ** r) * 1.4426 if name == "exp" else -min((c - 2.0 ** r) * (c - 2.0 ** r), 1e299) * 1.4426)
            if not r <= (-8 if name == "gamma" else -4):
                return _Ball(math.nan)
            if abs(c) < 2.0 ** -27 and name in _SERIES:
                v, first, second = _SERIES[name]
                return _Ball.of(v, (first * c, first * a.d, first * a.t, second * c * c), _log_sum(
                    r + (_log2(first) if first else _log_sum(r, _log2(c)) + 1) + 1, 3 * _log2(c)))
            try:
                v = f(c)
                if math.isinf(v):
                    raise OverflowError
                if abs(v) > 2.0 ** 1010 and name in ("exp", "sinh", "cosh", "gamma"):
                    return _Ball(math.copysign(math.inf, v), _log2(v) - 1, most=_log2(v) + 1)
                slope, most = _SLOPES[name](c, v)
            except OverflowError:
                low = (abs(c) - 1) * 1.44
                if name == "sinh":
                    return _Ball(math.copysign(math.inf, c), (abs(c) - 1) * 1.44, most=(abs(c) + 1) * 1.4427)
                if name == "gamma" and c > 0:
                    return _Ball(math.inf, 1020, most=_log2(c) * (c + 1) if c > 2 else 1 - _log2(c))
                return _Ball(math.inf if name == "exp" and c > 0 or name == "cosh" else math.nan, low, most=(abs(c) + 1) * 1.4427)
            except (ValueError, ZeroDivisionError):
                return _Ball(0.0 if name == "sqrt" and c == 0 and r == -math.inf else math.nan)
            if not math.isfinite(most) or (name in ("log", "sqrt") and r > _log2(c) - 1 or name == "log1p" and r > _log2(1 + c) - 1
                    or name == "tan" and r + _log2(most) > -2):  # (a pole may be near)
                return _Ball(math.nan)
            parts = (*_two_product(slope, a.d), slope * a.t) if a.d else (0.0, 0.0, 0.0)
            if name == "sqrt" and abs(_log2(c)) < 900:
                square, low = _two_product(v, v)
                parts += ((c - square - low) / (2 * v),)
                near = abs(parts[3]) * 2.0 ** -50
            else:
                near = 0.0 if c == 0 and name != "acos" or c == 1 and name == "log" or name == "gamma" and c in _GAMMAS else abs(v) * (2.0 ** -46 if name == "gamma" else 2.0 ** -52)
            key = _KEYS[name]
            # (two terms: the second one is below the digits of the first)
            noise = _nudge(near, c, key), _nudge(abs(parts[0]) * (2.0 ** -44 if name == "gamma" else (1 + c * c) * 2.0 ** -49 if name[:3] == "erf" else 2.0 ** -49), c, key, 3.0)
            return _Ball.of(v, parts + noise, r + _log2(most) if r > -math.inf else r, (parts[0], parts[2]))
        return g

    def __getattr__(self, name):
        f = getattr(self._functions, name)
        return self.of(f, name) if callable(f) else _ball(f)


def _digamma(c):
    s = 0.0
    while c < 10:
        s, c = s - 1 / c, c + 1.0
    z = 1 / (c * c)
    return s + math.log(c) - 0.5 / c - z * (1 / 12 - z * (1 / 120 - z * (1 / 252 - z * (1 / 240 - z / 132))))


# f' at c, from c and v = f(c), and twice a bound of |f'| within 1/16 of c
_SLOPES = {
    "sin": lambda c, v: (math.cos(c), 2.3), "cos": lambda c, v: (-math.sin(c), 2.3), "atan": lambda c, v: (1 / (1 + c * c), 2.3),
    "tanh": lambda c, v: (1 / math.cosh(c) ** 2 if abs(c) < 300 else 0.0, 2.3), "asinh": lambda c, v: (1 / math.hypot(1, c), 2.3),
    "erf": lambda c, v: (1.1283791670955126 * math.exp(-c * c), 2.3),
    "erfc": lambda c, v: (-1.1283791670955126 * math.exp(-c * c), 2.3 * math.exp(-(c - 0.0625) ** 2) if c > 0.0625 else 2.3),
    "exp": lambda c, v: (v, 3 * v), "expm1": lambda c, v: (v + 1, 3 * (v + 1)), "log": lambda c, v: (1 / c, 2 / c),
    "log1p": lambda c, v: (1 / (1 + c), 2 / (1 + c)), "sqrt": lambda c, v: (0.5 / v, 2 / v),
    "sinh": lambda c, v: (math.cosh(c), 3 * math.cosh(c)), "cosh": lambda c, v: (math.sinh(c), 3 * v),
    "gamma": lambda c, v: (v * _digamma(c), 3 * v * (math.log(c) + 1 if c > 2 else 1 / (c - 0.004) + 1)) if c > 0.05 else (0.0, math.inf),
    "tan": lambda c, v: (1 + v * v, 4 * (1 + v * v)), "acosh": lambda c, v: (1 / math.sqrt(c * c - 1), 4) if c > 1.25 else (0.0, math.inf),
    "asin": lambda c, v: (1 / math.sqrt(1 - c * c), 3 if abs(c) < 0.5 else 18) if abs(c) < 0.875 else (0.0, math.inf),
    "acos": lambda c, v: (-1 / math.sqrt(1 - c * c), 3 if abs(c) < 0.5 else 18) if abs(c) < 0.875 else (0.0, math.inf),
    "atanh": lambda c, v: (1 / (1 - c * c), 3 if abs(c) < 0.5 else 18) if abs(c) < 0.875 else (0.0, math.inf)}
_KEYS = {name: 7.0 + i for i, name in enumerate(_SLOPES)}
_GAMMAS = {float(n) for n in range(1, 19)}  # (where gamma's double is exact)
# f(0), f'(0) and f''(0)/2 where f(t) isn't about t for a tiny t
_SERIES = {"exp": (1.0, 1.0, 0.5), "cos": (1.0, 0.0, -0.5), "cosh": (1.0, 0.0, 0.5)}


def _two_sum(a, b):
    """The sum of two doubles, and what its rounding lost."""
    c = a + b
    t = c - a
    return c, (a - (c - t)) + (b - t)


def _two_product(a, b):
    """The product of two doubles, and what its rounding lost."""
    c = a * b
    if not c or not math.isfinite(c):
        return c, 0.0
    (m, i), (n, j), (k, l) = math.frexp(a), math.frexp(b), math.frexp(c)
    low = int(m * 2.0 ** 53) * int(n * 2.0 ** 53) - (int(k * 2.0 ** 53) << 53 + l - i - j)
    return c, math.ldexp(float(low), i + j - 106)


def _log2(v):
    return math.log2(abs(v)) if v else -math.inf


def _log_sum(*terms):
    """log2 of a bound of the sum of the 2^t."""
    top = max(terms)
    n = sum(t > top - 60 for t in terms)
    return top if n < 2 or math.isinf(top) else top + math.log2(sum(2.0 ** (t - top) for t in terms)) + 1e-9
