"""MATLAB's special functions psi, beta, betaln, gammainc, erfcx, erfinv, erfcinv, airy, besselj,
bessely, besseli, besselk, besselh, expint, ellipke, ellipj and legendre, for lib/_matlab.py: thin wrappers
that give the numerics in lib/_special.py (shared with Sagebrush's scipy.special and Sage), and the Bessel
functions' kernel, MATLAB's
argument rules, classes and values at the poles, as the functions'
documentation pages describe them.
"""

import math as _math

import numpy as np

import _matlab as _m
import _special as _sf
from _matlab import _bi, _err


def _values(name, x):
    """x's elements as a float or complex array, after MATLAB's class rules
    for these functions (double and single; integers and other classes are
    undefined), and its result class"""
    cls = _m.class_(x)
    if cls in ("cell", "struct", "string", "function_handle", "char") or cls in _m._INTS:
        raise _err("Undefined function '%s' for input arguments of type '%s'." % (name, cls), "MATLAB:UndefinedFunction")
    return _m._farr(x, name), ("single" if cls == "single" else "double")


def _map(name, f, A):
    """f on every element of A, as a float array or, when any value is
    complex, a complex one; the numerics' refusals become MATLAB errors"""
    flat = A.reshape(-1)
    try:
        vals = [f(complex(v) if A.dtype.kind == "c" else float(v)) for v in flat]
    except ValueError as e:
        raise _err("%s: %s." % (name, str(e).split(": ", 1)[-1]))
    cplx = any(isinstance(v, complex) for v in vals)
    out = np.array(vals if vals else [], dtype=complex if cplx else float)
    return out.reshape(A.shape)


def _real(name, A, what="X", nonneg=False):
    if A.dtype.kind == "c":
        raise _err("%s: %s must be real%s." % (name, what, " and nonnegative" if nonneg else ""))
    if nonneg and A.size and np.any(A < 0):
        raise _err("%s: %s must be real and nonnegative." % (name, what))


def _unary(name, f, what="X", nonneg=False, allow_complex=False, whole=None):
    """the built-in name: f of each element (whole: the same function of a real array, for a longer one)"""
    def g(nargout, *args):
        if len(args) != 1:
            raise _err("Too many input arguments." if len(args) > 1 else "Not enough input arguments.")
        A, cls = _values(name, args[0])
        if not allow_complex:
            _real(name, A, what, nonneg)
        return _m._finish(whole(A) if whole and A.size > 40 else _map(name, f, A), cls)
    _m._B[name] = _m.Builtin(g, name)


def _binary(name, f):
    """f(z, w) elementwise over Z and W, which must be real and nonnegative,
    the same size or one of them scalar (beta's and betaln's rule)"""
    def g(nargout, *args):
        if len(args) != 2:
            raise _err("Too many input arguments." if len(args) > 2 else "Not enough input arguments.")
        (Z, cz), (W, cw) = _values(name, args[0]), _values(name, args[1])
        _real(name, Z, "Z", True)
        _real(name, W, "W", True)
        if Z.size != 1 and W.size != 1 and Z.shape != W.shape:
            raise _err("%s: Z and W must be the same size, or one of them a scalar." % name)
        Zb, Wb = np.broadcast_arrays(Z, W)
        try:
            flat = [f(float(a), float(b)) for a, b in zip(Zb.reshape(-1), Wb.reshape(-1))]
        except ValueError as e:
            raise _err("%s: %s." % (name, str(e).split(": ", 1)[-1]))
        r = np.array(flat if flat else [], dtype=float).reshape(Zb.shape)
        return _m._finish(r, "single" if "single" in (cz, cw) else "double")
    _m._B[name] = _m.Builtin(g, name)


# ------------------------------------------------------------------ psi

def _psi_value(k, x):
    if x == 0:
        # (the limit from the right, the documented domain being x >= 0:
        # psi(k, x) ~ (-1)^(k+1) k!/x^(k+1))
        return -_math.inf if k % 2 == 0 else _math.inf
    try:
        return _sf._polygamma1(k, x)
    except OverflowError:
        return (-_math.inf if k % 2 == 0 else _math.inf)


@_bi("psi")
def psi_(nargout, *args):
    """psi(X), the digamma function, and psi(k, X), the k-th polygamma
    function, as the documentation page describes them: X real and
    nonnegative, k a nonnegative integer scalar.  lib/_special.py's
    polygamma; psi(k, 0) is the limit from the right, -Inf for even k and
    Inf for odd k (Sagebrush's choice where the page says nothing);
    Sagebrush covers k <= 100"""
    if len(args) == 1:
        k, x = 0, args[0]
    elif len(args) == 2:
        kv = _m._farr(args[0], "psi")
        if kv.size != 1 or kv.dtype.kind == "c" or not np.isfinite(kv).all() or float(kv.reshape(-1)[0]) < 0 \
                or float(kv.reshape(-1)[0]) != _math.floor(float(kv.reshape(-1)[0])):
            raise _err("psi: k must be a nonnegative integer scalar.")
        k, x = int(float(kv.reshape(-1)[0])), args[1]
        if k > 100:
            raise _err("psi: Sagebrush covers k <= 100.")
    else:
        raise _err("Too many input arguments." if args else "Not enough input arguments.")
    A, cls = _values("psi", x)
    _real("psi", A, "X", True)
    return _m._finish(_map("psi", lambda v: _psi_value(k, v), A), cls)


# ------------------------------------------------------------------ beta, betaln

def _beta_value(z, w):
    if z == 0 and w == 0:
        return _math.nan
    if z == 0 or w == 0:
        return _math.inf
    if _math.isinf(z) or _math.isinf(w):
        return 0.0
    return _sf._beta1(z, w)


def _betaln_value(z, w):
    if z == 0 and w == 0:
        return _math.nan
    if z == 0 or w == 0:
        return _math.inf
    return _sf._betaln1(z, w)


_binary("beta", _beta_value)
_binary("betaln", _betaln_value)


# ------------------------------------------------------------------ gammainc

_GAMMAINC_TYPES = {"lower": (False, False), "upper": (True, False), "scaledlower": (False, True), "scaledupper": (True, True)}


@_bi("gammainc")
def gammainc_(nargout, *args):
    """Y = gammainc(X, A), gammainc(X, A, type): the regularized lower
    incomplete gamma function P(x, a) (type 'lower', the default), the upper
    one Q(x, a) ('upper', computed directly, so accurate where it is small),
    or either times Gamma(a + 1) e^x / x^a ('scaledlower', 'scaledupper'),
    as the documentation page describes them.  X and A real, A
    nonnegative, the same size or one of them a scalar; lib/_special.py's
    gammainc (DLMF chapter 8, Gautschi's regions, Temme's uniform
    expansion).  P(x, 0) = 1.  Sagebrush does not compute negative X (the
    page's values there are complex) or infinite A"""
    if not 2 <= len(args) <= 3:
        raise _err("Too many input arguments." if len(args) > 3 else "Not enough input arguments.")
    kind = "lower"
    if len(args) == 3:
        if not _m._istext(args[2]) or _m._text(args[2]).lower() not in _GAMMAINC_TYPES:
            raise _err("gammainc: type must be 'lower', 'upper', 'scaledlower' or 'scaledupper'.")
        kind = _m._text(args[2]).lower()
    upper, scaled = _GAMMAINC_TYPES[kind]
    (X, cx), (A, ca) = _values("gammainc", args[0]), _values("gammainc", args[1])
    _real("gammainc", X, "X")
    _real("gammainc", A, "A", True)
    if X.size and np.any(X < 0):
        raise _err("gammainc: Sagebrush does not compute negative X (the incomplete gamma function's values there are complex).")
    if A.size and np.any(np.isinf(A)):
        raise _err("gammainc: Sagebrush does not compute infinite A.")
    if X.size != 1 and A.size != 1 and X.shape != A.shape:
        raise _err("gammainc: X and A must be the same size, or one of them a scalar.")
    Xb, Ab = np.broadcast_arrays(X, A)
    try:
        flat = [_sf._gammainc1(float(a), float(x), upper=upper, scaled=scaled) for x, a in zip(Xb.reshape(-1), Ab.reshape(-1))]
    except ValueError as e:
        raise _err("gammainc: %s." % str(e).split(": ", 1)[-1])
    r = np.array(flat if flat else [], dtype=float).reshape(Xb.shape)
    return _m._finish(r, "single" if "single" in (cx, ca) else "double")


# ------------------------------------------------------------------ error functions

_unary("erfcx", _sf._erfcx1, "x")

# (rational approximations P/Q of least largest error, made for this file with mpmath at 45 digits by least squares with
# iterated weights: erfinv(y)/y - 1 in 0.71875 - y^2 for |y| <= 27/32; and, for q = 1 - |y| below 5/32 and
# t = sqrt(-log q), x - t in t - 1.25 for t < 2.5, in t - 2.5 for t < 6 and in t - 6 up to the smallest q; the lowest
# coefficient first. Each gives the inverse within 6e-17 of its size)
_EI = (
    ((0.1941813626785104, 1.1369023762682366, 0.4548518784513698, -8.340285520735065, -18.587679395038585,
      -14.187134138400719, -3.793268929649398, -0.23934376574399685),
     (1.0, 10.425334699523724, 41.71055928779579, 80.65073959603659, 78.1239281337732, 35.657237869168966,
      6.420747890517064, 0.2879220094661744)),
    ((-0.3628392693214794, -0.8733190396632872, -0.8381927987550796, -0.400052760757483, -0.09312665059553292,
      -0.009140485497125374, -0.0002755101709268456, -4.762041644672504e-07),
     (1.0, 2.462755217762956, 2.6026892693020716, 1.4674637237812904, 0.4559239161756005, 0.07257364744824138,
      0.005021506088571408, 0.00010305348511439919)),
    ((-0.307454078188087, -0.44801691000364985, -0.25479151550604745, -0.07031703575139508, -0.009468001028301969,
      -0.0005470142439126855, -9.645195555969203e-06, -8.982734953293842e-09),
     (1.0, 1.6099982808329678, 1.0596253484997293, 0.36155425283514336, 0.0668698847318029, 0.006369713361854608,
      0.0002665883827233267, 3.2908419049762447e-06)),
    ((-0.1986889649844567, -0.09230902217272038, -0.01582640011046102, -0.0012378094044415949,
      -4.4489740162838525e-05, -6.533428179005102e-07, -2.802122883235967e-09, -5.309426556778937e-13),
     (1.0, 0.5628459242666404, 0.12417613825665286, 0.013548069026880197, 0.000761024232305519,
      2.0890775268402445e-05, 2.3975352072743446e-07, 7.752741490942939e-10)),)


def _ei_ratio(k, u):
    P, Q = _EI[k]
    p, q = P[-1], Q[-1]
    for a, b in zip(P[-2::-1], Q[-2::-1]):
        p, q = p * u + a, q * u + b
    return p / q


def _ei_tail(t, L, k):
    """x > 0 with erfc(x) = e^-L < 5/32, for t = sqrt(L) in the k-th of the three intervals"""
    # (the square root's rounding error, from t^2 exactly, t in two halves of 26 bits)
    c = 134217729.0 * t
    hi = c - (c - t)
    lo = t - hi
    e = (L - hi * hi - 2 * hi * lo - lo * lo) / (2 * t)
    return t + (_ei_ratio(k, t - (0, 1.25, 2.5, 6.0)[k]) + e)


def _erfcinv1(q):
    """x > 0 with erfc(x) = q for 0 < q < 5/32"""
    L = -_math.log(q)
    t = _math.sqrt(L)
    return _ei_tail(t, L, 1 if t < 2.5 else 2 if t < 6 else 3)


def _erfcinv_arr(q):
    """_erfcinv1 of an array"""
    L = -np.log(q)
    t = np.sqrt(L)
    x = np.empty(t.shape)
    for k, m in ((1, t < 2.5), (2, (t >= 2.5) & (t < 6)), (3, t >= 6)):
        if np.any(m):
            x[m] = _ei_tail(t[m], L[m], k)
    return x


def _ei_mid(y):
    """erfinv(y) for |y| <= 27/32"""
    return y + y * _ei_ratio(0, 0.71875 - y * y)


def _ei_midc(q, exp):
    """erfcinv(q) for 5/32 <= q <= 59/32"""
    y = 1 - q
    v = _ei_mid(y)
    # (what 1 - q lost to rounding, times erfinv's slope sqrt(pi)/2 e^(x^2))
    return v + ((1 - y) - q) * 0.886226925452758 * exp(v * v)


def _erfinv(y):
    """the inverse error function of a real number, +-Inf at +-1 and NaN outside [-1, 1]. Largest error found against
    mpmath: 1.6 units in the last place"""
    a = abs(y)
    if a <= 0.84375:
        return _ei_mid(y) if y else y
    if a < 1:
        return _math.copysign(_erfcinv1(1 - a), y)
    return _math.copysign(_math.inf, y) if a == 1 else _math.nan


def _erfcinv(q):
    """the inverse complementary error function of a real number, Inf at 0, -Inf at 2 and NaN outside [0, 2]. Largest
    error found against mpmath: 1.6 units in the last place"""
    if 0.15625 <= q <= 1.84375:
        return _ei_midc(q, _math.exp)
    if 0 < q < 2:
        return _erfcinv1(q) if q < 1 else -_erfcinv1(2 - q)
    return _math.inf if q == 0 else -_math.inf if q == 2 else _math.nan


def _erfinv_arr(y):
    """_erfinv of an array"""
    x = np.full(y.shape, np.nan)
    a = np.abs(y)
    x[a == 1] = np.copysign(np.inf, y[a == 1])
    m = a <= 0.84375
    x[m] = _ei_mid(y[m])
    x[y == 0] = y[y == 0]
    m = (a > 0.84375) & (a < 1)
    x[m] = np.copysign(_erfcinv_arr(1 - a[m]), y[m])
    return x


def _erfcinv_all(q):
    """_erfcinv of an array"""
    x = np.full(q.shape, np.nan)
    x[q == 0] = np.inf
    x[q == 2] = -np.inf
    m = (q >= 0.15625) & (q <= 1.84375)
    x[m] = _ei_midc(q[m], np.exp)
    m = (q > 0) & (q < 0.15625)
    x[m] = _erfcinv_arr(q[m])
    m = (q > 1.84375) & (q < 2)
    x[m] = -_erfcinv_arr(2 - q[m])
    return x


_unary("erfinv", _erfinv, "x", whole=_erfinv_arr)
_unary("erfcinv", _erfcinv, "x", whole=_erfcinv_all)


# ------------------------------------------------------------------ expint

def _expint_value(v):
    if isinstance(v, complex):
        if v.imag == 0 and _math.copysign(1.0, v.imag) > 0:
            v = v.real
        elif v == 0:
            return _math.inf
        elif not (_math.isfinite(v.real) and _math.isfinite(v.imag)):
            raise _err("expint: Sagebrush covers complex arguments with finite parts.")
        elif v.real < -700 and abs(v.imag) < 1e-8:
            # (beside the cut, where the sum's rounding hides the imaginary part: E1(x) -+ i pi at x -+ 0i, and its
            # slope -e^-x/x times the distance from the axis)
            x, y = v.real, v.imag
            slope = -x + _math.log(abs(y)) - _math.log(-x) if y else -_math.inf
            try:
                re = _sf._e1_1(x)
            except (ValueError, OverflowError):
                re = -_math.inf
            re = re.real if isinstance(re, complex) else re
            far = _math.inf if slope > 709.78 else _math.exp(slope) if slope > -745 else 0.0
            return complex(re, -_math.copysign(_math.pi, y) + _math.copysign(far, y))
        else:
            return _sf._e1_c(v)
    if v == 0:
        return _math.inf
    return _sf._e1_1(v)


def _expint(nargout, *args):
    if len(args) != 1:
        raise _err("Too many input arguments." if len(args) > 1 else "Not enough input arguments.")
    A, cls = _values("expint", args[0])
    try:
        from _packs.expint_expint import matlab_expint
    except ImportError:  # (no connection: the functions above)
        return _m._finish(_map("expint", _expint_value, A), cls)
    return _m._finish(matlab_expint(A), cls)


_m._B["expint"] = _m.Builtin(_expint, "expint")


# ------------------------------------------------------------------ besselj, bessely, besseli, besselk, besselh

def _bessel_args(name, args):
    """the Bessel functions' shared argument rules: nu real, nu and Z the
    same size or one of them a scalar, scale 0 or 1; nu, Z, whether scale is 1, and the result's class"""
    if not 2 <= len(args) <= 3:
        raise _err("Too many input arguments." if len(args) > 3 else "Not enough input arguments.")
    scaled = False
    if len(args) == 3:
        sv = _m._farr(args[2], name) if _m._isnumlike(args[2]) else None
        if sv is None or sv.size != 1 or float(sv.reshape(-1)[0].real) not in (0.0, 1.0) or sv.dtype.kind == "c":
            raise _err("%s: scale must be 0 or 1." % name)
        scaled = float(sv.reshape(-1)[0]) == 1.0
    (N, cn), (Z, cz) = _values(name, args[0]), _values(name, args[1])
    _real(name, N, "nu")
    if N.size != 1 and Z.size != 1 and N.shape != Z.shape:
        raise _err("%s: nu and Z must be the same size, or one of them a scalar." % name)
    return N, Z, scaled, "single" if "single" in (cn, cz) else "double"


def _bessel_complex(name, function, N, Z, scaled, cls):
    """the values by the kernel of engine/algo-cylinder-bessel-complex, for complex Z and for the Hankel functions"""
    from _packs.cylinder_bessel_complex import matlab
    # (a scalar given as 1-by-1 takes the other's shape, which may have no elements)
    N, Z = np.broadcast_arrays(N, Z)
    try:
        r = matlab(function, scaled, N, Z)
    except ValueError as e:
        raise _err("%s: %s." % (name, e))
    return _m._finish(r, cls)


def _bessel(name, args, f=None):
    """besselj, bessely, besseli and besselk.  Real Z: the kernel of
    engine/algo-bessel-bessel-int, above the cut for Z < 0 (the scale factor
    of J and Y, exp(-abs(imag(Z))), is 1 there).  f, J's and Y's scalar
    function from lib/_special.py, stands in where the kernels' code can't be
    had (a page without a connection), its refusals becoming MATLAB errors.
    J and Y at +-Inf are NaN, as Octave gives them (the pages say nothing);
    I and K have their limits there"""
    N, Z, scaled, cls = _bessel_args(name, args)
    if Z.dtype.kind == "c":
        return _bessel_complex(name, name[-1], N, Z, scaled, cls)
    try:
        from _packs.bessel_bessel_int import matlab
        r = matlab(name, N, Z, scaled)
    except (ImportError, RuntimeError):
        if f is None:
            raise
    else:
        far = np.isinf(Z)
        if name in ("besselj", "bessely") and far.any():
            r[np.broadcast_to(far, r.shape)] = _math.nan
        return _m._finish(r, cls)
    Nb, Zb = np.broadcast_arrays(N, Z)
    out = []
    for nu, z in zip(Nb.reshape(-1), Zb.reshape(-1)):
        nu, z = float(nu), float(z)
        if _math.isinf(z):
            out.append(_math.nan)
            continue
        try:
            out.append(f(nu, z))
        except ValueError as e:
            msg = str(e).split(": ", 1)[-1]
            raise _err("%s: %s." % (name, msg))
    cplx = any(isinstance(v, complex) for v in out)
    r = np.array(out if out else [], dtype=complex if cplx else float).reshape(Nb.shape)
    return _m._finish(r, cls)


@_bi("besselj")
def besselj_(nargout, *args):
    """J = besselj(nu, Z), besselj(nu, Z, scale): the Bessel function of the
    first kind J_nu(Z), as the documentation page describes it (_bessel's
    argument rules).  Negative Z gives the value above the cut,
    e^(i nu pi) J_nu(-Z), complex for non-integer nu"""
    return _bessel("besselj", args, _sf._besselj1)


@_bi("bessely")
def bessely_(nargout, *args):
    """Y = bessely(nu, Z), bessely(nu, Z, scale): the Bessel function of the
    second kind Y_nu(Z), as the documentation page describes it (_bessel's
    argument rules), real where Z is positive.  Negative Z gives the value
    above the cut, e^(-i nu pi) Y_nu(-Z) + 2i cos(nu pi) J_nu(-Z), complex.
    bessely(nu, 0) is -Inf for nu >= 0, with the parity sign for negative
    integers, 0 at negative half-integers, and the sign of -cos(nu pi)
    otherwise; results beyond the doubles are -Inf or Inf (Octave gives
    Inf+Infi for some of them)"""
    return _bessel("bessely", args, _sf._bessely1)


@_bi("besseli")
def besseli_(nargout, *args):
    """I = besseli(nu, Z), besseli(nu, Z, scale): the modified Bessel
    function of the first kind I_nu(Z), times exp(-abs(real(Z))) for
    scale 1, as the documentation page describes it (_bessel's argument
    rules).  Negative Z gives the value above the cut, e^(i nu pi) I_nu(-Z),
    complex for non-integer nu"""
    return _bessel("besseli", args)


@_bi("besselk")
def besselk_(nargout, *args):
    """K = besselk(nu, Z), besselk(nu, Z, scale): the modified Bessel
    function of the second kind K_nu(Z), times exp(Z) for scale 1, as the
    documentation page describes it (_bessel's argument rules), real where Z
    is positive.  Negative Z gives the value above the cut,
    e^(-i nu pi) K_nu(-Z) - i pi I_nu(-Z), complex.  besselk(nu, 0) is Inf"""
    return _bessel("besselk", args)


@_bi("besselh")
def besselh_(nargout, *args):
    """H = besselh(nu, Z), besselh(nu, K, Z), besselh(nu, K, Z, scale): the
    Hankel function J_nu(Z) + iY_nu(Z) for K = 1 (the default), J_nu(Z) -
    iY_nu(Z) for K = 2, times exp(-iZ) or exp(iZ) if scale is 1"""
    if len(args) > 4:
        raise _err("Too many input arguments.")
    kind = 1.0
    if len(args) > 2:
        k = _m._farr(args[1], "besselh") if _m._isnumlike(args[1]) else None
        if k is None or k.size != 1 or k.dtype.kind == "c" or float(k.reshape(-1)[0]) not in (1.0, 2.0):
            raise _err("besselh: K must be 1 or 2.")
        kind, args = float(k.reshape(-1)[0]), (args[0], *args[2:])
    return _bessel_complex("besselh", "h%d" % kind, *_bessel_args("besselh", args))


# ------------------------------------------------------------------ airy

@_bi("airy")
def airy_(nargout, *args):
    """W = airy(Z), airy(k, Z), airy(k, Z, scale): Ai, Ai', Bi or Bi' for
    k = 0, 1, 2, 3 at real or complex Z, as the documentation page describes
    them; scale 1 multiplies Ai and Ai' by exp(2/3 Z^(3/2)), Bi and Bi' by
    exp(-abs(real(2/3 Z^(3/2)))).  The values are the kernel's
    (lib/_packs/airy_airy.py), right to the last digit; at +-Inf the
    limits, NaN where there is none (the page says nothing)"""
    if not 1 <= len(args) <= 3:
        raise _err("Too many input arguments." if args else "Not enough input arguments.")
    if nargout > 1:
        raise _err("Too many output arguments.")

    def option(x, what, allowed):
        v = _m._farr(x, "airy") if _m._isnumlike(x) else None
        if v is None or v.size != 1 or v.dtype.kind == "c" or float(v.reshape(-1)[0]) not in allowed:
            raise _err("airy: %s must be %s." % (what, " or ".join([", ".join(map(str, allowed[:-1])), str(allowed[-1])])))
        return int(v.reshape(-1)[0])

    Z, cls = _values("airy", args[-1] if len(args) < 3 else args[1])
    k = option(args[0], "k", (0, 1, 2, 3)) if len(args) > 1 else 0
    scaled = option(args[2], "scale", (0, 1)) if len(args) == 3 else 0
    from _packs import airy_airy as _side
    return _m._finish(_side.one(k, Z.reshape(-1), scaled).reshape(Z.shape), cls)


# ------------------------------------------------------------------ ellipke, ellipj

def _tol(name, args):
    """the optional accuracy argument: a nonnegative real scalar (Sagebrush
    computes to full accuracy whatever it is, which meets any tol)"""
    if len(args) > 1:
        raise _err("Too many input arguments.")
    if args:
        t = _m._farr(args[0], name)
        if t.size != 1 or t.dtype.kind == "c" or not float(t.reshape(-1)[0]) >= 0:
            raise _err("%s: tol must be a nonnegative real scalar." % name)


def _m_range(name, M):
    if M.dtype.kind == "c":
        raise _err("%s: M must be real." % name)
    if M.size and (np.any(M < 0) or np.any(M > 1)):
        raise _err("%s: M must be in the range 0 <= M <= 1." % name)


@_bi("ellipke")
def ellipke_(nargout, *args):
    """[K, E] = ellipke(M) and ellipke(M, tol), as the documentation page
    describes them: M real in [0, 1], K(1) = Inf and E(1) = 1.  The complete
    elliptic integrals from lib/_special.py (DLMF 19.8.5's AGM for K;
    DLMF 19.5.2 and 19.12.2's series for E); tol is accepted and checked,
    and the results are always to full accuracy"""
    if not args:
        raise _err("Not enough input arguments.")
    if nargout > 2:
        raise _err("Too many output arguments.")
    A, cls = _values("ellipke", args[0])
    _m_range("ellipke", A)
    _tol("ellipke", args[1:])
    K = _m._finish(_map("ellipke", lambda v: _math.inf if v == 1 else _sf._ellipk1(v), A), cls)
    if nargout < 2:
        return K
    return [K, _m._finish(_map("ellipke", _sf._ellipe1, A), cls)]


@_bi("ellipj")
def ellipj_(nargout, *args):
    """[SN, CN, DN] = ellipj(U, M) and ellipj(U, M, tol), as the
    documentation page describes them: U real, M real in [0, 1], the same
    size or one of them a scalar; U must also be finite (a Sagebrush limit:
    the page does not say, and Octave gives NaN for an infinite U).  lib/_special.py's ellipj (DLMF 22.20's
    AGM after reducing U by the periods; the ascending Landen
    transformation, DLMF 22.7, for M > 0.9); tol is accepted and checked,
    and the results are always to full accuracy"""
    if len(args) < 2:
        raise _err("Not enough input arguments.")
    if nargout > 3:
        raise _err("Too many output arguments.")
    (U, cu), (M, cm) = _values("ellipj", args[0]), _values("ellipj", args[1])
    if U.dtype.kind == "c":
        raise _err("ellipj: U must be real.")
    _m_range("ellipj", M)
    _tol("ellipj", args[2:])
    if U.size != 1 and M.size != 1 and U.shape != M.shape:
        raise _err("ellipj: U and M must be the same size, or one of them a scalar.")
    Ub, Mb = np.broadcast_arrays(U, M)
    if Ub.size and not np.all(np.isfinite(Ub)):
        raise _err("ellipj: U must be finite in Sagebrush.")
    vals = [_sf._ellipj1(float(u), float(m)) for u, m in zip(Ub.reshape(-1), Mb.reshape(-1))]
    cls = "single" if "single" in (cu, cm) else "double"
    outs = [_m._finish(np.array([v[i] for v in vals] if vals else [], dtype=float).reshape(Ub.shape), cls)
            for i in range(3)]
    return outs[0] if nargout <= 1 else outs[:max(nargout, 1)]


# ------------------------------------------------------------------ legendre

@_bi("legendre")
def legendre_(nargout, *args):
    """P = legendre(n, X) and legendre(n, X, normalization) for
    normalization "unnorm" (default), "sch" or "norm", as the documentation
    page describes them: n a nonnegative integer scalar, X real in [-1, 1];
    P(m+1, ...) is the function of order m at each element of X, an
    (n+1)-by-numel(X) matrix for a vector X and [n+1, size(X)] otherwise.
    lib/_packs/legendre_legendre.py's column, or for little work and
    without its kernel lib/_special.py's legendre_all: "unnorm" is the Ferrers function with
    the Condon-Shortley phase (-1)^m, as the page defines it, and "sch" and
    "norm" are without it; the unnormalized values overflow to Inf for
    large n, as the page says"""
    if len(args) < 2:
        raise _err("Not enough input arguments.")
    if len(args) > 3:
        raise _err("Too many input arguments.")
    nv = _m._farr(args[0], "legendre")
    if nv.size != 1 or nv.dtype.kind == "c" or not np.isfinite(nv).all() or float(nv.reshape(-1)[0]) < 0 \
            or float(nv.reshape(-1)[0]) != _math.floor(float(nv.reshape(-1)[0])):
        raise _err("legendre: n must be a nonnegative integer scalar.")
    n = int(float(nv.reshape(-1)[0]))
    norm = "unnorm"
    if len(args) == 3:
        if not _m._istext(args[2]) or _m._text(args[2]).lower() not in ("unnorm", "sch", "norm"):
            raise _err("legendre: normalization must be 'unnorm', 'sch' or 'norm'.")
        norm = _m._text(args[2]).lower()
    A, cls = _values("legendre", args[1])
    if A.dtype.kind == "c" or (A.size and (np.any(~(A >= -1)) or np.any(~(A <= 1)))):
        raise _err("legendre: X must be real and in the range -1 <= X <= 1.")
    flat = A.reshape(-1)
    R = None
    if flat.size * (n * n + 300) > 20000:  # (below, about 1 us each, Python is done before the kernel is loaded)
        try:
            from _packs import legendre_legendre as _side
            R = _side.column(n, flat, norm)
        except ImportError:  # (no connection to load the kernel)
            pass
    if R is None:
        rows = [_sf.legendre_all(n, float(v), norm) for v in flat]
        R = np.array(rows if rows else [], dtype=float).reshape((flat.size, n + 1))
    # (Sagebrush stores arrays in MATLAB's column-major order, so this
    # numpy shape is MATLAB's (n+1)-by-numel; otherwise [n+1, size(X)])
    vector = A.ndim <= 2 and 1 in A.shape
    if not vector:
        R = R.reshape(A.shape + (n + 1,))
    return _m._finish(R, cls)
