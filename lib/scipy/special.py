"""scipy.special for Sagebrush: SciPy's names and conventions over lib/_special.py,
the special functions MATLAB, Sage and this module share.

Nothing here limits how long a call may take. A few can take seconds, minutes or longer, and Stop ends them: hyp0f1, hyp1f1,
hyperu and hyp2f1 for parameters in the thousands and up, the eval_* functions for large degrees that aren't whole, the
orthopoly1d objects of degrees in the thousands, and the spheroidal functions for n or c in the thousands and up.

For the SciPy 1.18 ufuncs:
- Its result type is SciPy's loop for the arguments: the first of float32,
  float64, complex64 and complex128 (the complex ones only where SciPy has
  them) that every argument casts to safely.  Python scalars are weak, as
  under NumPy 2 (NEP 50).  The arguments are converted to the loop's types
  first (_loop, for every function here and in lib/_packs).  A float32 loop
  computes in double precision and rounds the result once, as SciPy's do.
- A scalar argument gives a NumPy scalar; an array gives an array of the
  broadcast shape.
- At a pole or outside the function's domain it returns SciPy's value
  (inf, -inf or nan) without a warning, never raising.
- Where SciPy has a value that Sagebrush doesn't compute (a complex Airy
  argument, say), it raises NotImplementedError, never a guess.

Real zeta uses a native loop. The orthogonal polynomials (eval_* and the
orthopoly1d objects) come from the kernel of lib/_packs/polynomials_orthopoly.py,
short calls from exact integers here, the same values; exp1, expi, expn, sici and shichi from those of
engine/algo-expint-expint, finite up to the ends of the doubles, where SciPy's
overflow or underflow early (its SPEC.md lists the differences); the real Bessel functions J, Y, I and K the
kernel of engine/algo-bessel-bessel-int (lib/_packs/bessel_bessel_int.py): at
most 1.5 units in the last place off, next to zeros of J, Y and I 2**-58 of the
function's size.  Where SciPy 1.18.1 has a wrong value they have the right one
or the limit.  Other scalar values come from lib/_special.py and
scipy/_special_kernels.py.
The latter ports real kernels from SciPy 1.18.1's xsf (see NOTICE.md).
The comparison convention is in scipy-tests/_special_check.py; endpoint
quadrature weights depend on the eigensolver.

The Airy functions come from a kernel (lib/_packs/airy_airy.py), right to
the last digit where SciPy loses some.  Without its files (no connection)
real arguments take the port, with SciPy's errors.

Ported from SciPy 1.18 (BSD 3-Clause, see NOTICE.md): comb, perm and
the factorials' argument handling and polygamma's formula
(scipy/special/_basic.py), logsumexp, softmax and log_softmax
(scipy/special/_logsumexp.py) and log_ndtr's formulas (_faddeeva.cxx); and
from xsf, SciPy's special-function library (BSD 3-Clause, see NOTICE.md):
binom's algorithm (include/xsf/binom.h), the integer-degree Legendre
polynomial (include/xsf/orthogonal_eval.h, eval_legendre_l) and ndtri
(include/xsf/cephes/ndtri.h).
(Under CPython, use SciPy itself.)
"""

import math as _math
import cmath as _cmath
import sys as _sys

import numpy as np

import _special as _S
from scipy import _special_kernels as _K
try:
    from _numpy import _admit_work
except ImportError:  # standalone numerical probes under CPython
    def _admit_work(nbytes, what):
        pass

__all__ = [
    "gamma", "gammaln", "loggamma", "psi", "digamma", "polygamma", "rgamma",
    "zeta", "zetac", "beta", "betaln", "gammainc", "gammaincc", "gammaincinv", "gammainccinv",
    "betainc", "betaincc", "betaincinv", "betainccinv",
    "erf", "erfc", "erfcx", "erfi", "erfinv", "erfcinv",
    "ndtr", "log_ndtr", "ndtri", "exp1", "expi", "lambertw", "spence",
    "airy", "airye", "fresnel", "expn", "iv", "ive", "kv", "kve", "ellipj",
    "ellipk", "ellipe", "jv", "jn", "yv", "j0", "j1", "y0", "y1",
    "hankel1", "hankel2", "struve", "ellipkinc", "ellipeinc",
    "spherical_jn", "spherical_yn", "jn_zeros", "jnp_zeros", "yn_zeros",
    "eval_legendre", "lpmv", "eval_chebyt", "eval_hermite", "eval_laguerre", "eval_jacobi",
    "legendre_p", "assoc_legendre_p", "sph_harm_y",
    "roots_hermite", "roots_hermitenorm", "roots_laguerre", "roots_genlaguerre",
    "roots_jacobi", "roots_sh_jacobi", "roots_gegenbauer",
    "roots_legendre", "roots_sh_legendre", "roots_chebyt", "roots_chebyu",
    "roots_chebyc", "roots_chebys", "roots_sh_chebyt", "roots_sh_chebyu",
    "binom", "comb", "perm", "factorial", "poch", "hyp2f1",
    "xlogy", "xlog1py", "expit", "logit", "log_expit", "entr", "rel_entr", "kl_div",
    "exp10", "exp2", "expm1", "log1p", "cbrt",
    "logsumexp", "softmax", "log_softmax",
    "hyp1f1", "hyperu", "jve", "yve", "yn", "kn", "i0", "i0e", "i1", "i1e", "k0", "k0e", "k1", "k1e", "hankel1e",
           "hankel2e", "spherical_in", "spherical_kn", "ynp_zeros", "jnyn_zeros", "jvp", "yvp", "ivp", "kvp", "h1vp",
           "h2vp", "riccati_jn", "riccati_yn", "modstruve", "itstruve0", "it2struve0", "itmodstruve0", "kelvin",
           "ber", "bei", "ker", "kei", "berp", "beip", "kerp", "keip", "kelvin_zeros", "ber_zeros", "bei_zeros",
           "ker_zeros", "kei_zeros", "berp_zeros", "beip_zeros", "kerp_zeros", "keip_zeros", "itairy", "ai_zeros",
           "bi_zeros", "modfresnelp", "modfresnelm", "fresnel_zeros", "fresnelc_zeros", "fresnels_zeros", "pbdv",
           "pbvv", "pbwa", "pbdv_seq", "pbvv_seq", "pbdn_seq", "exprel", "powm1", "cosm1", "softplus", "boxcox",
           "boxcox1p", "inv_boxcox", "inv_boxcox1p", "huber", "pseudo_huber", "radian", "round", "gammasgn", "sindg",
           "cosdg", "tandg", "cotdg", "sinc", "diric", "owens_t", "sph_harm_y_all", "sph_legendre_p",
           "sph_legendre_p_all", "mathieu_a", "mathieu_b", "mathieu_cem", "mathieu_sem", "mathieu_even_coef",
           "mathieu_odd_coef", "mathieu_modcem1", "mathieu_modcem2", "mathieu_modsem1", "mathieu_modsem2",
           "wrightomega", "wright_bessel", "log_wright_bessel", "hyp0f1", "sici", "shichi", "factorial2",
           "factorialk", "stirling2", "bernoulli", "euler", "pro_cv", "pro_cv_seq", "pro_ang1", "pro_ang1_cv",
           "pro_rad1", "pro_rad1_cv", "pro_rad2", "pro_rad2_cv", "obl_cv", "obl_cv_seq", "obl_ang1", "obl_ang1_cv",
           "obl_rad1", "obl_rad1_cv", "obl_rad2", "obl_rad2_cv", "legendre_p_all", "assoc_legendre_p_all", "lqmn",
           "lqn", "eval_chebyu", "eval_chebyc", "eval_chebys", "eval_sh_legendre", "eval_sh_chebyt", "eval_sh_chebyu",
           "eval_sh_jacobi", "eval_gegenbauer", "eval_genlaguerre", "eval_hermitenorm", "legendre", "chebyt",
           "chebyu", "chebyc", "chebys", "jacobi", "laguerre", "genlaguerre", "hermite", "hermitenorm", "gegenbauer",
           "sh_legendre", "sh_chebyt", "sh_chebyu", "sh_jacobi", "wofz", "dawsn", "voigt_profile", "elliprc",
           "elliprd", "elliprf", "elliprg", "elliprj"]

_NAN = float("nan")
# (the most terms a variable-work path sums for one value: the Hurwitz zeta's
# head sum for a negative q and the Legendre polynomial's recurrence in its
# degree; more is refused before the loop, never cut short)
_WORK_MAX = 10 ** 6
_INF = float("inf")
_SQRT1_2 = 0.7071067811865476
_SQRT2 = 1.4142135623730951


# ------------------------------------------------------------------ the ufunc layer

@np._quiet
def _as_result(values, dtype):
    # (a value past float32's range is infinite without a word, as in C)
    return np.array(values, dtype=dtype)


_DOUBLES = (float, np.float64)


def _weak(a):
    # (a Python scalar, which NumPy 2's ufuncs treat as weak, NEP 50)
    return type(a) in (int, float, complex)


def _unsupported(name):
    return TypeError(
        "ufunc '%s' not supported for the input types, and the inputs could not be safely "
        "coerced to any supported types according to the casting rule ''safe''" % name)


def _loop(name, args, complex_ok, real=0, whole=False):
    """SciPy's loop for these arguments, 'f', 'd', 'F' or 'D', and the arguments as arrays of the loop's types.  This is
    the one place where a function's arguments are converted, before any of it is evaluated, as NumPy converts them: a
    Python number or an int16 beside a float32 is rounded to float32.
    real: how many of the first arguments are real in the complex loops too (SciPy's fF->F and dD->D), where a complex
    one is refused; whole: SciPy has an ld->d loop before the others, for a first argument of integers."""
    if all(type(a) is float or type(a) is np.float64 for a in args):
        return "d", [np.asarray(a) for a in args]
    c, arrs = _loop_type(name, args, complex_ok, real, whole)
    r = c.lower()
    return c, [a if a.dtype.char == t else a.astype(t) for a, t in zip(arrs, [r] * real + [c] * (len(arrs) - real))]


def _loop_type(name, args, complex_ok, real, whole):
    # (SciPy's loop, and the arguments as they are; test/packs/special_loops.py has the tables)
    if any(isinstance(a, (str, bytes)) for a in args):
        raise _unsupported(name)
    arrs = [np.asarray(a) for a in args]
    if real and any(a.dtype.kind == "c" for a in arrs[:real]):
        raise _unsupported(name)
    strong = [a for a, x in zip(arrs, args) if not _weak(x)]
    weak_complex = any(type(x) is complex for x in args)
    order = ["f", "d"] + (["F", "D"] if complex_ok else [])
    if weak_complex and not complex_ok:
        raise _unsupported(name)
    if weak_complex and complex_ok:
        order = ["F", "D"]
    # A weak floating scalar with only integer arrays promotes the
    # operation to double, even when those integers fit in a float32.
    if strong and all(a.dtype.kind in "biu" for a in strong):
        if weak_complex:
            return "D", arrs
        if any(type(x) is float for x in args):
            return "d", arrs
    pool = strong if strong else arrs
    for c in order:
        if all(a.dtype.kind in "biufc" and np.can_cast(a.dtype, c, "safe") for a in pool):
            # (all-weak arguments: a Python float or int needs double precision)
            if not strong and c in "fF":
                continue
            if c == "f" and (whole and np.can_cast(arrs[0].dtype, "l", "safe")
                             or any(type(x) is int for x in args) and all(a.dtype.kind == "b" for a in strong)):
                # (the ld->d loop; and a Python integer makes booleans alone the default integer)
                c = "d"
            return c, arrs
    if len(args) > 1 and not strong and any(a.dtype.kind == "O" for a in arrs) and not (whole and arrs[0].dtype.kind == "O"):
        # (beside another argument a Python integer that no integer type holds is a weak number like any other; an order
        # that has to be a C long isn't)
        return _loop_type(name, [float(x) if type(x) is int else x for x in args], complex_ok, real, whole)
    raise _unsupported(name)


# (elements of a work-bounded ufunc whose evaluation has begun: tests observe
# that a refused call begins none)
_work_started = [0]


def _admit(name, work, cols):
    # (the hardening review's R5 ruling: each value's declared variable work, and the
    # call's total over the broadcast, at most _WORK_MAX terms; checked for
    # every value before any is computed, so a call is refused whole)
    total = 0
    count = 0
    for vals in zip(*cols):
        w, why = work(*vals)
        if w > _WORK_MAX:
            raise NotImplementedError("scipy.special.%s%r: %s" % (name, tuple(vals), why))
        total += w
        count += 1
    if total > _WORK_MAX:
        raise NotImplementedError("scipy.special.%s: the call's variable work, %d terms over its %d values, is above %d"
                                  % (name, total, count, _WORK_MAX))


def _ufunc(name, nin, real, cplx=None, work=None, nout=1, integer=False, complex_output=False,
           finish=None, label=None, bessel=False, pack=None, whole=None,
           every=None, quick=None, degree=False):
    """A SciPy-like ufunc from scalar functions real(*floats) and cplx(*complexes);
    work(*floats) -> (terms, reason) declares a real loop's variable work.
    bessel: the order is real, and the complex loop takes the whole arrays, cplx(order, z); with real None it is the only loop.
    label, when given, is the public name its errors use (the ufunc's own name is SciPy's internal one).
    pack(c, *arrays), when given, is the whole real loop c by a kernel, or None to leave it to real, which also stands in
    where the kernels' code can't be had (a page without a connection); real is None where there is no such substitute.
    whole(*columns), when given, takes the flat float64 or complex128 columns and gives the nout results so, or None.
    every(c, arrays, the same broadcast), when given, is asked first for a loop c, real or complex: the values, an array or
    with nout > 1 a list of them, or None to leave them to the others.
    quick(arguments), when given, is asked before all: the results for plain numbers, or None.
    degree: the first argument is a polynomial's degree."""
    shown = label or name

    def f(*args, **kw):
        if quick is not None and not kw and len(args) == nin:
            r = quick(args)
            if r is not None:
                return r
        subok = np._check_subok(kw.pop("subok", True))
        if kw:
            raise NotImplementedError("scipy.special.%s: keyword arguments (%s) are not supported in Sagebrush" % (shown, ", ".join(sorted(kw))))
        if nin < len(args) <= nin + nout:
            raise NotImplementedError("scipy.special.%s: positional out is not supported in Sagebrush" % shown)
        if len(args) != nin:
            raise TypeError("%s() takes from %d to %d positional arguments but %d %s given"
                            % (shown, nin, nin + nout, len(args), "was" if len(args) == 1 else "were"))
        if integer and name != "expn":
            if not np.can_cast(np.asarray(args[0]).dtype, "l", "safe"):
                raise _unsupported(name)
        if degree:
            # (Python integers are C longs in a degree, and floats elsewhere)
            if type(args[0]) is int and not -2 ** 63 <= args[0] < 2 ** 63:
                raise OverflowError("Python int too large to convert to C long")
            args = (args[0], *(float(a) if type(a) is int and abs(a) >= 2 ** 63 else a for a in args[1:]))
            if any(np.asarray(a).dtype.kind == "c" for a in args[:-1]):
                raise _unsupported(name)
        confluent = shown in ("hyp0f1", "hyp1f1", "hyperu")
        # (the complex loops of these and of the polynomials have real parameters)
        c, arrs = _loop(shown, args, confluent and shown != "hyperu" or cplx is not None,
                        real=1 if bessel else nin - 1 if confluent or degree else 0, whole=integer or degree or name in ("yn", "kn"))
        if degree and np.can_cast(np.asarray(args[0]).dtype, "l", "safe"):
            # (a C long in SciPy's loop: two degrees above 2^53 can be the same double)
            arrs[0] = np.asarray(args[0])
        kernel = pack is not None and c in "fd"
        # (shapes that broadcast whatever they are: a kernel's call needs no more of them)
        plain = kernel and (nin == 1 or nin == 2 and (arrs[0].shape == arrs[1].shape or not arrs[0].shape or not arrs[1].shape))
        try:
            b = arrs if plain else np.broadcast_arrays(*arrs)
        except ValueError:
            shapes = " ".join(str(a.shape).replace(", ", ",") for a in arrs)
            raise ValueError("operands could not be broadcast together with shapes %s " % shapes) from None
        if kernel:
            size = max(a.size for a in b)
            if size > 1:
                _admit_work(size * (nin + 2) * 8, "scipy.special." + shown)
            try:
                got = pack(c, *arrs)
                if got is not None:
                    return np._ufunc_result(f, args, got, subok, index=0)
            except (ImportError, RuntimeError):
                if real is None:
                    raise
            b = np.broadcast_arrays(*arrs)
        shape = b[0].shape
        # Account for broadcast columns and tuple outputs before flattening.
        if nout > 1 or integer or complex_output or work is not None or every is not None:
            _admit_work(b[0].size * (nin + nout + 1) * 16, "scipy.special." + shown)
        if every is not None:
            got = every(c, arrs, b)
            if got is not None:
                got = [np._ufunc_result(f, args, v.reshape(shape), subok, index=j) for j, v in enumerate(got if nout > 1 else (got,))]
                return tuple(got) if nout > 1 else got[0]
        if shown == "zeta" and c in "fd":
            # (wrapped as every ufunc's result: an operand's __array_wrap__, a scalar for a 0-d one)
            return np._ufunc_result(f, args, _zeta_vector(b, c), subok, index=0)
        if confluent:
            from _numpy import _confluent
            _admit_work(b[0].size * (nin + 2) * 16, "scipy.special." + shown)
            cols = [a.ravel() for a in b]
            result = 0 if shown == "hyp0f1" or c in "FD" else _confluent(shown, *cols)
            if type(result) is int:
                # (that kernel doesn't have the function, or refuses an element)
                from _packs import kummer_hyp1f1
                result = kummer_hyp1f1.values(shown, cols)
            return np._ufunc_result(f, args, result.reshape(shape), subok, index=0)
        is_c = c in "FD"
        if bessel and (is_c or real is None):
            return np._ufunc_result(f, args, cplx(*arrs).astype("F" if c in "fF" else "D"), subok, index=0)
        if whole is not None:
            got = whole(*[x.astype("D" if is_c else "d").ravel() for x in b])
            if got is not None:
                if c in "fF":
                    with np.errstate(all="ignore"):  # (a value beyond float32's range is an infinity, without a word)
                        got = [v.astype("F" if v.dtype.kind == "c" else "f") for v in got]
                return tuple(np._ufunc_result(f, args, v.reshape(shape), subok, index=j) for j, v in enumerate(got))
        one = cplx if is_c else real
        conv = complex if is_c else float
        cols = [x.ravel().tolist() for x in b]
        if work is not None and not is_c:
            _admit(shown, work, cols)
        out = []
        for vals in (zip(*cols) if cols else ()):
            if work is not None:
                _work_started[0] += 1
            out.append(one(*[conv(v) for v in vals]))
        if complex_output:
            c = "F" if c in "fF" else "D"

        def result(values, index=0):
            res = _as_result(values, c).reshape(shape)
            if finish is not None:
                res = finish(arrs[0], res)
            return np._ufunc_result(f, args, res, subok, index=index)

        if nout > 1:
            return tuple(result([v[j] for v in out], j) for j in range(nout))
        return result(out)

    f.__name__ = name
    f.__qualname__ = name
    # (the real loop's scalar function, float arguments to a float: the value f gives for float64 arguments (its 'd'
    # loop), for a caller that has the floats already, as scipy.stats' fast paths)
    f._real = real
    return f


def _guard(name, fn, pole=None, domain=None, nan_pole=None):
    """fn's value, SciPy's at a pole (pole(*args), default nan) or outside the
    domain (nan), and NotImplementedError where Sagebrush computes no value.
    nan_pole(*args), when given, is checked before a NaN argument gives nan:
    a pole that SciPy finds first."""

    def g(*a):
        if nan_pole is not None and nan_pole(*a):
            return _INF
        if any(v != v for v in a):
            return _NAN
        if domain is not None and not domain(*a):
            return _NAN
        try:
            return fn(*a)
        except _S.PoleError:
            return pole(*a) if pole is not None else _NAN
        except _S.NotCovered as e:
            raise NotImplementedError("scipy.special.%s%r: %s" % (name, tuple(a), e)) from None
        except OverflowError:
            return pole(*a) if pole is not None else _INF
        except (ValueError, ZeroDivisionError):
            return _NAN

    return g


def _zeta_kernel(name, asked):
    """every= of a ufunc of one argument over the kernels of engine/algo-zeta-zeta-polylog, for the arrays that asked(x)
    says; None for the others and without the kernels (offline, in a downloaded board), where the scalar functions here go on"""
    def every(c, arrays, b):
        x = b[0]
        if x.size == 0 or not asked(x):
            return None
        try:
            from _packs import zeta_zeta_polylog as _side
            return getattr(_side, name)(x.astype("D" if c in "FD" else "d")).astype(c)
        except (ImportError, RuntimeError):
            return None
    return every


def _is_nonpos_int(x):
    return x <= 0 and x == _math.floor(x)


# ------------------------------------------------------------------ gamma and friends

def _gamma_pole(x):
    # (SciPy: +-inf at +-0, nan at the negative integers)
    if x == 0:
        return _math.copysign(_INF, x)
    return _NAN


def _gamma_real(x):
    if x == _INF:
        return _INF
    if x == -_INF:
        return _NAN
    if x > 171.7:
        return _INF
    return _S.gamma(x)


def _gamma_complex(z):
    if z.imag == 0:
        x = z.real
        if _is_nonpos_int(x):
            return complex(_NAN, _NAN)
    return complex(_S.gamma(z))


gamma = _ufunc("gamma", 1, _guard("gamma", _gamma_real, pole=_gamma_pole),
               _guard("gamma", _gamma_complex, pole=lambda z: complex(_NAN, _NAN)))


def _gammaln(x):
    if _math.isinf(x):
        return x  # (SciPy: +inf at +inf, -inf at -inf)
    if _is_nonpos_int(x):
        return _INF
    return _S._lgamma(x)


gammaln = _ufunc("gammaln", 1, _guard("gammaln", _gammaln, pole=lambda x: _INF))


def _loggamma_real(x):
    if x == 0:
        return _INF
    if x < 0:
        return _NAN
    if x == _INF:
        return _INF
    return float(_S.loggamma(x).real) if isinstance(_S.loggamma(x), complex) else float(_S.loggamma(x))


loggamma = _ufunc("loggamma", 1, _guard("loggamma", _loggamma_real, pole=lambda x: _INF),
                  _guard("loggamma", lambda z: complex(_S.loggamma(z)), pole=lambda z: complex(_NAN, _NAN)))


def _rgamma(x):
    if x == 0:
        return x  # (1/Gamma(+-0) = +-0)
    if _is_nonpos_int(x):
        return 0.0
    if x == _INF:
        return 0.0
    if abs(x) < 2.0 ** -56:
        # (1/Gamma(x) = x + gamma x^2 + O(x^3), where Gamma itself overflows: x at a subnormal x)
        return x + _S._EULER_GAMMA * x * x
    if x > 170 or x < -169:
        return _rgamma_far(x)
    g = _gamma_real(x)
    return 1.0 / g


def _rgamma_far(x):
    # (where Gamma(x) or 1/Gamma(x) leaves the normal doubles: Gamma(y0) at y0 in (159, 160] times the exact product
    # (y0)(y0 + 1)...(x - 1), as a Fraction, rounded once (subnormal results too); below 0 by the reflection
    # 1/Gamma(x) = sin(pi x) Gamma(1 - x) / pi, DLMF 5.5.3.  (x - n and y0 + k are exact: all in [128, 256).)
    from fractions import Fraction
    if x >= 190:
        return 0.0  # (1/Gamma(190) is below 1e-350)
    if x <= -190:
        # (|sin(pi x)| is at least pi 2^-45 at a non-integral double here, and Gamma(191) above 1e350)
        return _math.copysign(_INF, _S._sinpi(x))
    y = x if x > 0 else 1 - x
    n = int(_math.ceil(y)) - 160
    y0 = y - n
    prod = Fraction(_S.gamma(y0))
    for k in range(n):
        prod *= Fraction(y0 + k)
    try:
        if x > 0:
            return float(1 / prod)
        s = _S._sinpi(x)
        return float(Fraction(s) * prod / Fraction(_math.pi))
    except OverflowError:
        return _math.copysign(_INF, s)


rgamma = _ufunc("rgamma", 1, _guard("rgamma", _rgamma, pole=lambda x: 0.0),
                _guard("rgamma", lambda z: 0j if (z.imag == 0 and _is_nonpos_int(z.real)) else 1 / complex(_S.gamma(z))))


def _psi_pole(x):
    # (SciPy: -inf at +0, +inf at -0, nan at the negative integers)
    if x == 0:
        return -_math.copysign(_INF, x)
    return _NAN


def _psi_real(x):
    if x == _INF:
        return _INF
    if x == -_INF:
        return _NAN
    return float(_S.psi(x))


psi = _ufunc("psi", 1, _guard("psi", _psi_real, pole=_psi_pole),
             _guard("psi", lambda z: complex(_S.psi(z)), pole=lambda z: complex(_NAN, _NAN)))
digamma = psi


def polygamma(n, x):
    """polygamma(n, x): the n-th derivative of the digamma function, as
    SciPy's: (-1)^(n+1) n! zeta(n + 1, x), and psi(x) for n = 0 (an array,
    0-d for scalars; nan for a non-integer n)."""
    n, x = np.asarray(n), np.asarray(x)
    with np.errstate(invalid="ignore"):
        fac2 = (-1.0) ** (n + 1) * gamma(n + 1.0) * zeta(n + 1, x)
    # (psi is a Python loop, so only for a call that has an n = 0; its dtype
    # is never wider than fac2's)
    zero = n == 0
    return np.where(zero, psi(x) if zero.any() else fac2, fac2)


# ------------------------------------------------------------------ zeta, beta, incomplete gamma

try:
    from _numpy import _zeta_array
except ImportError:
    _zeta_array = None
_zeta_fast = [0]  # completed calls through the real array kernel


def _zeta_vector(arrays, dtype):
    # Cast before evaluation (including weak scalars), as in _ufunc.
    # Allow for dense columns, copies and the output.
    n = arrays[0].size
    _admit_work(n * (len(arrays) + 2) * 16, "scipy.special.zeta")
    cols = [(a if a.dtype.char == dtype else a.astype(dtype)).ravel() for a in arrays]
    if _zeta_array is None:
        raise NotImplementedError("scipy.special.zeta: real arguments require the native kernel")
    values = _zeta_array(cols[0], cols[1] if len(cols) == 2 else None)
    if values is None:
        # More terms at negative q than this loop takes: a kernel does without them.
        try:
            from _packs import zeta_zeta_polylog as _side
            values = _side.scipy_zeta(*cols, _zeta_array)
        except (ImportError, RuntimeError):
            pass
    if values is None:
        # Reproduce the original per-value or aggregate refusal before
        # any element starts. The native scan may stop at the first excess.
        _admit("zeta", _hurwitz_work, [a.tolist() for a in cols])
        raise NotImplementedError("scipy.special.zeta: unsupported columns")
    _zeta_fast[0] += 1
    if len(cols) == 2:
        _work_started[0] += n
    return values.reshape(arrays[0].shape)


def _zeta_real(*args):
    # The ufuncs' _real callers already have doubles.
    cols = [np.array([x], dtype="d") for x in args]
    return float(_zeta_vector(cols, "d")[0])


def _zeta1_c(z):
    # (left of 0 on the real axis the real function: 0 at the trivial zeros -2, -4, ..., and no imaginary part)
    if z.imag == 0 and z.real < 0:
        return complex(_zeta_real(z.real), 0.0)
    return complex(_S.zeta(z))


def _hurwitz_work(x, q):
    # Match count() in the kernel. Nonfinite inputs never enter the head.
    if not (_math.isfinite(x) and _math.isfinite(q)):
        return 0, ""
    if x <= 1 or q > 0 or q == _math.floor(q) or x != _math.floor(x):
        return 0, ""
    return int(_math.floor(-q)) + 1, "a q at or below -%d (its head sum's work)" % _WORK_MAX


_zeta_1 = _ufunc("_riemann_zeta", 1, _zeta_real,
                 _guard("zeta", _zeta1_c, pole=lambda z: complex(_INF, 0)), label="zeta")
_zeta_2 = _ufunc("_zeta", 2, _zeta_real, work=_hurwitz_work, label="zeta")


def zeta(x, q=None, out=None):
    """zeta(x, q=None): the Riemann zeta function, or Hurwitz's with q (real
    x and q only)."""
    if out is not None:
        raise NotImplementedError("scipy.special.zeta: out= is not supported in Sagebrush")
    return _zeta_1(x) if q is None else _zeta_2(x, q)


# (zeta(x) - 1, real x only, as SciPy's loops; nan at -inf)
# (below 1/2 zeta itself, whose native kernel is closer than _special's)
zetac = _ufunc("zetac", 1, _guard("zetac", lambda x: _NAN if x == -_INF else _zeta_real(x) - 1.0 if x < 0.5 else _S._zetac1(x),
                                  pole=lambda x: _INF),
               # (loading the kernel takes as long as some 2000 values here; below -18 this function has zeros, next to which
               # zeta(x) - 1 has no right digit)
               every=_zeta_kernel("zetac", lambda x: x.size >= 2000 or any(v < -18 for v in x.ravel().tolist())))


def _gamma_sign(x):
    # (the sign of Gamma(x) for real x not a pole)
    if x > 0:
        return 1.0
    return -1.0 if _math.floor(x) % 2 else 1.0


def _beta_negint(a, b, log):
    # (Cephes's beta_negint and lbeta_negint, a a nonpositive integer: the
    # poles cancel for an integer b with 1 - a - b > 0, where
    # B(a, b) = (-1)^b B(1 - a - b, b); otherwise a pole)
    if b == _math.floor(b) and 1 - a - b > 0:
        if log:
            return _betaln(1 - a - b, b)
        return (1.0 if int(b) % 2 == 0 else -1.0) * _beta(1 - a - b, b)
    return _INF


def _beta(a, b):
    if _is_nonpos_int(a):
        return _beta_negint(a, b, False)
    if _is_nonpos_int(b):
        return _beta_negint(b, a, False)
    if _is_nonpos_int(a + b):
        return _gamma_sign(a) * _gamma_sign(b) * 0.0
    return float(_S.beta(a, b))


def _betaln(a, b):
    if _is_nonpos_int(a):
        return _beta_negint(a, b, True)
    if _is_nonpos_int(b):
        return _beta_negint(b, a, True)
    return float(_S.betaln(a, b))


def _beta_nan_pole(a, b):
    # (Cephes's beta and lbeta test for a nonpositive integer argument before any NaN, and
    # beta_negint's pole test fails for a NaN: B(0, nan) = B(nan, -2) = B(-inf, nan) = inf)
    return (a != a or b != b) and any(x == -_INF or _is_nonpos_int(x) for x in (a, b))


beta = _ufunc("beta", 2, _guard("beta", _beta, pole=lambda a, b: _INF, nan_pole=_beta_nan_pole))
betaln = _ufunc("betaln", 2, _guard("betaln", _betaln, pole=lambda a, b: _INF, nan_pole=_beta_nan_pole))


def _gammainc(a, x):
    if a < 0 or x < 0:
        return _NAN
    if a == _INF:
        return _NAN if x == _INF else 0.0
    if a == 0:
        return 1.0 if x > 0 else _NAN
    if x == _INF:
        return 1.0
    return float(_S.gammainc(a, x))


def _gammaincc(a, x):
    if a < 0 or x < 0:
        return _NAN
    if a == _INF:
        return _NAN if x == _INF else 1.0
    if a == 0:
        return 0.0 if x > 0 else _NAN
    if x == _INF:
        return 0.0
    return float(_S.gammaincc(a, x))


gammainc = _ufunc("gammainc", 2, _guard("gammainc", _gammainc))
gammaincc = _ufunc("gammaincc", 2, _guard("gammaincc", _gammaincc))

def _ib(name):
    # (lib/_special_ibeta.py's function: imported at its first call, so that importing scipy.special doesn't fetch
    # its chunk, mod-special-ibeta, in the browser; it returns SciPy's limits and its nan outside the domain itself)
    def f(*a):
        import _special_ibeta
        return float(getattr(_special_ibeta, name)(*a))
    return f


gammaincinv = _ufunc("gammaincinv", 2, _guard("gammaincinv", _ib("gammaincinv")))
gammainccinv = _ufunc("gammainccinv", 2, _guard("gammainccinv", _ib("gammainccinv")))
betainc = _ufunc("betainc", 3, _guard("betainc", _ib("betainc")))
betaincc = _ufunc("betaincc", 3, _guard("betaincc", _ib("betaincc")))
betaincinv = _ufunc("betaincinv", 3, _guard("betaincinv", _ib("betaincinv")))
betainccinv = _ufunc("betainccinv", 3, _guard("betainccinv", _ib("betainccinv")))


# ------------------------------------------------------------------ error functions and the normal distribution

def _on_axis(real, f, imag):
    # (a complex argument on the real axis: the real function's value, and
    # the zero imaginary part as SciPy's Faddeeva code gives it, imag(x, y))
    def g(z):
        if z.imag == 0 and not _math.isnan(z.real):
            return complex(real(z.real), imag(z.real, z.imag))
        return complex(f(z))
    return g


# (SciPy's signs of the zero imaginary part on the real axis, as measured:
# erf keeps y, but +0 where x^2 > 750; erfc gives +0, but -y at x = 0;
# erfcx gives -y; erfi keeps y)
_ERF_IM = lambda x, y: 0.0 if x * x > 750 else y
_ERFC_IM = lambda x, y: -y if x == 0 else 0.0
_ERFCX_IM = lambda x, y: -y
_ERFI_IM = lambda x, y: y


def _erfcx_real(x):
    return _INF if x == -_INF else float(_S.erfcx(x))


def _erfi_real(x):
    return x if _math.isinf(x) else float(_S.erfi(x))


def _faddeeva(name, asked=None):
    """every= of a ufunc over the kernels of engine/algo-special-faddeeva, for the loops and columns that asked(loop, *columns)
    says; without asked there is nothing else that has the function"""
    def every(c, arrays, b):
        cols = [x.astype(c).ravel() for x in b]
        if asked is not None and not asked(c, *cols):
            return None
        try:
            from _packs import special_faddeeva as _side
        except ImportError:
            if asked is None:
                raise
            return None
        got = _side.values(name, cols)
        return got[0].astype(c) if len(got) == 1 else [v.astype(c) for v in got]
    return every


def _if_complex(loop, z):
    return loop in "FD"


def _if_long(loop, x):
    # (the scalar functions are as good for real x, and loading the kernel takes as long as some hundred of their values)
    return loop in "FD" or x.size >= 500


erf = _ufunc("erf", 1, _guard("erf", lambda x: float(_S.erf(x))), _guard("erf", _on_axis(lambda x: float(_S.erf(x)), _S.erf, _ERF_IM)), every=_faddeeva("erf", _if_complex))
erfc = _ufunc("erfc", 1, _guard("erfc", lambda x: float(_S.erfc(x))), _guard("erfc", _on_axis(lambda x: float(_S.erfc(x)), _S.erfc, _ERFC_IM)), every=_faddeeva("erfc", _if_complex))
erfcx = _ufunc("erfcx", 1, _guard("erfcx", _erfcx_real), _guard("erfcx", _on_axis(_erfcx_real, _S.erfcx, _ERFCX_IM)), every=_faddeeva("erfcx", _if_long))
erfi = _ufunc("erfi", 1, _guard("erfi", _erfi_real), _guard("erfi", _on_axis(_erfi_real, _S.erfi, _ERFI_IM)), every=_faddeeva("erfi", _if_long))


def _wofz(c, arrays, b):
    # (complex values for a real argument too)
    return _faddeeva("wofz")(c.upper(), arrays, b)


wofz = _ufunc("wofz", 1, None, True, every=_wofz)
dawsn = _ufunc("dawsn", 1, None, True, every=_faddeeva("dawsn"))
voigt_profile = _ufunc("voigt_profile", 3, None, every=_faddeeva("voigt_profile"))
erfinv = _ufunc("erfinv", 1, _guard("erfinv", lambda y: 0.0 if y == 0 else float(_S.erfinv(y)), domain=lambda y: -1 <= y <= 1))
erfcinv = _ufunc("erfcinv", 1, _guard("erfcinv", lambda q: -0.0 if q == 1 else float(_S.erfcinv(q)), domain=lambda q: 0 <= q <= 2))


# xsf/cephes/ndtr.h: erf near zero and erfc outside. A single ulp in Phi can
# change which observation attains the maximum in a two-sided KS test.
_NDTR_P = (2.46196981473530512524E-10, 5.64189564831068821977E-1, 7.46321056442269912687E0,
           4.86371970985681366614E1, 1.96520832956077098242E2, 5.26445194995477358631E2,
           9.34528527171957607540E2, 1.02755188689515710272E3, 5.57535335369399327526E2)
_NDTR_Q = (1.32281951154744992508E1, 8.67072140885989742329E1, 3.54937778887819891062E2,
           9.75708501743205489753E2, 1.82390916687909736289E3, 2.24633760818710981792E3,
           1.65666309194161350182E3, 5.57535340817727675546E2)
_NDTR_R = (5.64189583547755073984E-1, 1.27536670759978104416E0, 5.01905042251180477414E0,
           6.16021097993053585195E0, 7.40974269950448939160E0, 2.97886665372100240670E0)
_NDTR_S = (2.26052863220117276590E0, 9.39603524938001434673E0, 1.20489539808096656605E1,
           1.70814450747565897222E1, 9.60896809063285878198E0, 3.36907645100081516050E0)
_NDTR_T = (9.60497373987051638749E0, 9.00260197203842689217E1, 2.23200534594684319226E3,
           7.00332514112805075473E3, 5.55923013010394962768E4)
_NDTR_U = (3.35617141647503099647E1, 5.21357949780152679795E2, 4.59432382970980127987E3,
           2.26290000613890934246E4, 4.92673942608635921086E4)


def _ndtr(a):
    # (Cephes's ndtr, as SciPy's)
    x = a * _SQRT1_2
    z = abs(x)
    if z < 1.0:
        erf = z * _polevl(z*z, _NDTR_T) / _p1evl(z*z, _NDTR_U)
        if z < _SQRT1_2:
            return 0.5 + 0.5 * (-erf if x < 0 else erf)
        y = 0.5 * (1.0 - erf)
    elif z*z > 709.782712893384:
        y = 0.0
    else:
        p, q = (_NDTR_P, _NDTR_Q) if z < 8.0 else (_NDTR_R, _NDTR_S)
        y = 0.5 * (_math.exp(-z*z) * _polevl(z, p) / _p1evl(z, q))
    return 1.0 - y if x > 0 else y


def _log_ndtr(x):
    # (SciPy's log_ndtr: through erfcx below -1, log1p of erfc above)
    t = x * _SQRT1_2
    if x < -1.0:
        if x == -_INF:
            return -_INF
        return _math.log(float(_S.erfcx(-t)) / 2) - t * t
    return _math.log1p(-float(_S.erfc(t)) / 2)


# (xsf's Cephes ndtri (include/xsf/cephes/ndtri.h), as SciPy's, step for step: its rational approximations in
# y - 1/2 near the centre and in 1/sqrt(-2 log y) in the tails)
_NDTRI_P0 = (-5.99633501014107895267E1, 9.80010754185999661536E1, -5.66762857469070293439E1,
             1.39312609387279679503E1, -1.23916583867381258016E0)
_NDTRI_Q0 = (1.95448858338141759834E0, 4.67627912898881538453E0, 8.63602421390890590575E1,
             -2.25462687854119370527E2, 2.00260212380060660359E2, -8.20372256168333339912E1,
             1.59056225126211695515E1, -1.18331621121330003142E0)
_NDTRI_P1 = (4.05544892305962419923E0, 3.15251094599893866154E1, 5.71628192246421288162E1,
             4.40805073893200834700E1, 1.46849561928858024014E1, 2.18663306850790267539E0,
             -1.40256079171354495875E-1, -3.50424626827848203418E-2, -8.57456785154685413611E-4)
_NDTRI_Q1 = (1.57799883256466749731E1, 4.53907635128879210584E1, 4.13172038254672030440E1,
             1.50425385692907503408E1, 2.50464946208309415979E0, -1.42182922854787788574E-1,
             -3.80806407691578277194E-2, -9.33259480895457427372E-4)
_NDTRI_P2 = (3.23774891776946035970E0, 6.91522889068984211695E0, 3.93881025292474443415E0,
             1.33303460815807542389E0, 2.01485389549179081538E-1, 1.23716634817820021358E-2,
             3.01581553508235416007E-4, 2.65806974686737550832E-6, 6.23974539184983293730E-9)
_NDTRI_Q2 = (6.02427039364742014255E0, 3.67983563856160859403E0, 1.37702099489081330271E0,
             2.16236993594496635890E-1, 1.34204006088543189037E-2, 3.28014464682127739104E-4,
             2.89247864745380683936E-6, 6.79019408009981274425E-9)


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


def _ndtri(y0):
    if y0 == 0.0:
        return -_INF
    if y0 == 1.0:
        return _INF
    code = 1
    y = y0
    if y > 1.0 - 0.13533528323661269189:
        y = 1.0 - y
        code = 0
    if y > 0.13533528323661269189:
        y = y - 0.5
        y2 = y * y
        x = y + y * (y2 * _polevl(y2, _NDTRI_P0) / _p1evl(y2, _NDTRI_Q0))
        return x * 2.50662827463100050242E0
    x = _ndtri_tail(_math.log(y))
    return -x if code != 0 else x


def _ndtri_exp(y):
    """Scalar inverse of log_ndtr, retaining the tail when exp(y) underflows."""
    if y > 0:
        return _NAN
    if y < -2.:
        return -_ndtri_tail(y)
    if y > _math.log1p(-_math.exp(-2.)):
        return -_ndtri(-_math.expm1(y))
    return _ndtri(_math.exp(y))


def _ndtri_tail(log_y):
    x = _math.sqrt(-2. * log_y)
    if x == _math.inf:
        return _math.sqrt(-log_y) * _math.sqrt(2.)
    x0 = x - _math.log(x) / x
    z = 1.0 / x
    if x < 8.0:
        x1 = z * _polevl(z, _NDTRI_P1) / _p1evl(z, _NDTRI_Q1)
    else:
        x1 = z * _polevl(z, _NDTRI_P2) / _p1evl(z, _NDTRI_Q2)
    return x0 - x1


def _ndtr_c(z):
    return 0.5 * complex(_S.erfc(-z * _SQRT1_2))


def _log_ndtr_c(z):
    # (SciPy's complex log_ndtr: through the Faddeeva function w, with the
    # imaginary part kept in (-pi, pi])
    if z.real > 6:
        w = -0.5 * complex(_S.erfc(z * _SQRT1_2))
        if abs(w) < 1e-8:
            return w
    z = z * -_SQRT1_2
    x, y = z.real, z.imag
    m_re_z2 = (y - x) * (x + y)
    m_im_z2 = -2 * x * y
    im = _math.fmod(m_im_z2, 2.0 * _math.pi)
    if im > _math.pi:
        im -= 2.0 * _math.pi
    val1 = complex(m_re_z2, im)
    val2 = _cmath.log(complex(_S.faddeeva(complex(-y, x))))
    result = val1 + val2 - _math.log(2.0)
    im = result.imag
    if im >= _math.pi:
        im -= 2 * _math.pi
    if im < -_math.pi:
        im += 2 * _math.pi
    return complex(result.real, im)


ndtr = _ufunc("ndtr", 1, _guard("ndtr", _ndtr), _guard("ndtr", _ndtr_c))
log_ndtr = _ufunc("log_ndtr", 1, _guard("log_ndtr", _log_ndtr), _guard("log_ndtr", _log_ndtr_c))
ndtri = _ufunc("ndtri", 1, _guard("ndtri", _ndtri, domain=lambda y: 0 <= y <= 1))


# ------------------------------------------------------------------ exponential integrals, Lambert W, dilogarithm

def _exp1_real(x):
    if x == 0:
        return _INF
    if x < 0:
        return _NAN
    if x == _INF:
        return 0.0
    return float(_S.exp_integral_e1(x).real) if isinstance(_S.exp_integral_e1(x), complex) else float(_S.exp_integral_e1(x))


def _expint(name, nin=1, old="fdFD"):
    """every= and quick= of a ufunc over the kernels of engine/algo-expint-expint; old: the loops, by their first letters, for
    which the scalar functions here stand in where the kernels can't be had (no connection)"""
    def every(c, arrays, b):
        try:
            from _packs import expint_expint as _side
        except ImportError:
            if c not in old:
                raise
            return None
        got = [v.astype(c, copy=False) for v in _side.ufunc(name, [a.astype(c).ravel() for a in b])]
        return got if len(got) > 1 else got[0]

    def quick(args):
        # (single numbers of the 'd' loop: what every() comes to)
        if len(args) != nin or not all(type(a) in _DOUBLES or type(a) is int and -2**53 <= a <= 2**53 for a in args):
            return None
        try:
            from _packs import expint_expint as _side
        except ImportError:
            return None
        got = _side.ufunc(name, [np.array([a], dtype=np.float64) for a in args])
        return got[0][0] if len(got) == 1 else tuple([v[0] for v in got])
    return {"every": every, "quick": quick}


exp1 = _ufunc("exp1", 1, _guard("exp1", _exp1_real, pole=lambda x: _INF),
              _guard("exp1", lambda z: complex(_INF, 0) if z == 0 else complex(_S.exp_integral_e1(z))), **_expint("exp1"))


def _expi(x):
    if x == 0:
        return -_INF
    if x == _INF:
        return _INF
    if x == -_INF:
        return 0.0
    return float(_S.exp_integral_ei(x))


expi = _ufunc("expi", 1, _guard("expi", _expi, pole=lambda x: -_INF), True, **_expint("expi", old="fd"))
sici = _ufunc("sici", 1, None, True, nout=2, **_expint("sici", old=""))
shichi = _ufunc("shichi", 1, None, True, nout=2, **_expint("shichi", old=""))


def lambertw(z, k=0, tol=1e-8):
    """lambertw(z, k=0, tol=1e-8): the branch k of the Lambert W function,
    always complex, as SciPy's (tol is accepted; the result is accurate to
    double precision, each part of it too, where SciPy's far smaller part
    can have no right digit, and next to -1/e, where SciPy's has half of
    its digits)."""
    z, tol = np.asarray(z), np.asarray(tol)
    if z.dtype.kind not in "biufc" or tol.dtype.kind not in "biuf":
        raise TypeError("ufunc '_lambertw' not supported for the input types, and the inputs could not be safely "
                        "coerced to any supported types according to the casting rule ''safe''")
    # (SciPy's: the branch truncated to a C long; single precision only where both z and tol are)
    ks = np.asarray(k)
    ks = np.asarray([int(v) for v in ks.ravel().tolist()], dtype="l").reshape(ks.shape)
    dt = "F" if z.dtype.char == "F" and np.can_cast(tol.dtype, "f") else "D"
    try:
        zs, ks, _ = np.broadcast_arrays(z, ks, tol)
    except ValueError:
        raise ValueError("operands could not be broadcast together with shapes %s %s %s " % (z.shape, ks.shape, tol.shape)) from None
    out, later, at = [], [], []  # (later: the points a kernel makes certain together, _special._w_rounded; at: their places)
    for zv, kv in zip(zs.astype("D").ravel().tolist(), ks.ravel().tolist()):
        zv = complex(zv)
        if zv != zv or zv == 0 and kv == 0:
            out.append(zv)
            continue
        if _math.isinf(zv.real):
            # (log z + 2 pi k i, as SciPy: arg z is taken from the finite imaginary part)
            out.append(complex(_INF, zv.imag + 2 * _math.pi * kv if zv.real > 0 else
                               -zv.imag + (2 * _math.pi * kv + _math.pi)))
            continue
        if zv == 0:
            out.append(complex(-_INF, 0.0))
            continue
        if kv == -1 and zv.imag == 0 and -1 / _math.e < zv.real < 0:
            # (SciPy's: W_-1's real value on (-1/e, 0) for a zero imaginary part of either sign)
            zv = zv.real
        try:
            if isinstance(zv, complex) and _S._cabs(zv) == _INF:
                # (an infinite imaginary part has no value, as in SciPy; a modulus beyond the doubles has one)
                if not _math.isinf(zv.imag):
                    later.append((zv, kv))
                out.append(complex(_NAN, _NAN))
            else:
                out.append(complex(_S._lambertw1(zv, kv, later)))
        except _S.NotCovered as e:
            raise NotImplementedError("scipy.special.lambertw(%r, %r): %s" % (zv, kv, e)) from None
        except (ValueError, OverflowError, ZeroDivisionError):
            out.append(complex(_NAN, _NAN))
        if len(later) > len(at):
            at.append(len(out) - 1)
    if later:
        for i, p, w in zip(at, later, _S._w_rounded(later, [out[i] for i in at])):
            if w != w:
                raise NotImplementedError("scipy.special.lambertw(%r, %r): Sagebrush covers complex arguments whose modulus is "
                                          "within the doubles" % p)
            out[i] = w
    res = np.array(out, dtype=dt).reshape(zs.shape)
    return res[()] if zs.shape == () else res


def wrightomega(*args, **kw):
    """wrightomega(z, out=None): the Wright omega function, the solution w of w + log(w) = z, for real or complex z."""
    from _packs import mathieu_wright as _w
    return _w.omega(wrightomega, args, kw)


def wright_bessel(*args, **kw):
    """wright_bessel(a, b, x, out=None): Wright's generalized Bessel function, the sum of x**k / (k! gamma(a*k + b)) over
    k >= 0, for real a, b, x >= 0 (nan elsewhere)."""
    from _packs import mathieu_wright as _w
    return _w.bessel(wright_bessel, args, kw, False)


def log_wright_bessel(*args, **kw):
    """log_wright_bessel(a, b, x, out=None): the logarithm of wright_bessel(a, b, x), also where that overflows."""
    from _packs import mathieu_wright as _w
    return _w.bessel(log_wright_bessel, args, kw, True)


def _spence_real(x):
    # (SciPy's spence(z) = Li2(1 - z), real z >= 0)
    if x < 0:
        return _NAN
    if x == _INF:
        return _NAN
    v = _S.dilog(1.0 - x)
    return float(v.real) if isinstance(v, complex) else float(v)


spence = _ufunc("spence", 1, _guard("spence", _spence_real), _guard("spence", lambda z: complex(_S.dilog(1 - z))),
                every=_zeta_kernel("spence", lambda x: True))


# ------------------------------------------------------------------ elliptic integrals, Bessel and Legendre functions

def _ellipk(m):
    if m == 1:
        return _INF
    if m > 1:
        return _NAN
    if m == -_INF:
        return 0.0
    return float(_S.ellipk(m))


def _ellipe(m):
    if m > 1:
        return _NAN
    if m == -_INF:
        return _INF
    return float(_S.ellipe(m))


ellipk = _ufunc("ellipk", 1, _guard("ellipk", _ellipk, pole=lambda m: _INF))
ellipe = _ufunc("ellipe", 1, _guard("ellipe", _ellipe))


def _pack(name, plain=None):
    """name's complex loop: the kernel of engine/algo-cylinder-bessel-complex, for the whole arrays.  Where its code can't be
    had (no connection), plain(order, z)."""
    def kernel(order, z):
        from _packs.cylinder_bessel_complex import scipy
        return scipy(name, order, z)
    if plain is None:
        return kernel
    # (plain has fewer values, and may be a loop of real ones, which a complex z is no argument for)
    return lambda order, z: _from_kernel(lambda: kernel(order, z), lambda: plain(order, z), (NotImplementedError, TypeError))


def _j0_plain(v, z):
    if v == 0:
        if z.imag == 0:
            return complex(_jv(0, z.real))
        # J0's entire series (DLMF 10.2.2). Refuse cancellation outside
        # the region where the sum of absolute terms is well conditioned.
        if abs(z) - abs(z.imag) <= 4 and _math.isfinite(abs(z)):
            term = total = 1 + 0j
            k = 1
            while True:
                term *= -(z / (2 * k)) ** 2
                prev, total = total, total + term
                if total == prev:
                    return total
                if not _math.isfinite(abs(total)):
                    break
                k += 1
    raise NotImplementedError("scipy.special.jv: only order 0 and a small argument without the kernel")


def _complex_argument(name):
    def refuse(z):
        raise NotImplementedError("scipy.special.%s: complex arguments are not supported in Sagebrush" % name)
    return refuse


def _airy_whole(scaled):
    def whole(z):
        try:
            from _packs import airy_airy as _side
            return _side.airy(z, scaled)
        except (ImportError, RuntimeError):
            if z.dtype.kind == "c":
                raise
            return None  # (no kernel here: real values from the port)
    return whole


def _itairy_whole(x):
    from _packs import airy_airy as _side
    return _side.itairy(x)


def _airy_zeros(nt, bi):
    if isinstance(nt, (str, bytes, complex, np.complexfloating)):
        raise _unsupported("floor")
    # (a Python int isn't rounded: it may be too large for NumPy, and then what refuses it is the memory)
    if not np.isscalar(nt) or type(nt) is not int and np.floor(nt) != nt or nt <= 0:
        raise ValueError("nt must be a positive integer scalar.")
    nt = int(nt)
    from _packs import airy_airy as _side
    return _side.zeros(nt, bi)


airy = _ufunc("airy", 1, _K.airy, _complex_argument("airy"), nout=4, whole=_airy_whole(False))
airye = _ufunc("airye", 1, lambda x: _K.airy(x, True), _complex_argument("airye"), nout=4, whole=_airy_whole(True))
itairy = _ufunc("itairy", 1, None, nout=4, whole=_itairy_whole)


def ai_zeros(nt):
    """ai_zeros(nt): the first nt zeros a of Ai and a' of Ai', and the values Ai(a') and Ai'(a)"""
    return _airy_zeros(nt, False)


def bi_zeros(nt):
    """bi_zeros(nt): the first nt real zeros b of Bi and b' of Bi', and the values Bi(b') and Bi'(b)"""
    return _airy_zeros(nt, True)




def _fresnel_pack(name, real=True):
    # (imported at the call: lib/_packs isn't there without a connection.  real=False: real x is left to the plain loop)
    def f(x):
        if not real and x.dtype.kind != "c":
            return None
        from _packs import airy_fresnel
        return getattr(airy_fresnel, name)(x)
    return f


fresnel = _ufunc("fresnel", 1, _K.fresnel, _complex_argument("fresnel"), nout=2, whole=_fresnel_pack("fresnel", real=False))
modfresnelp = _ufunc("modfresnelp", 1, None, nout=2, whole=_fresnel_pack("modfresnelp"))
modfresnelm = _ufunc("modfresnelm", 1, None, nout=2, whole=_fresnel_pack("modfresnelm"))


def fresnel_zeros(nt):
    """(zeros of S, zeros of C): the first nt of each with 0 < y < x, in order of the modulus"""
    return _fresnel_pack("fresnel_zeros")(nt)


def fresnelc_zeros(nt):
    """The first nt zeros of C with 0 < y < x, in order of the modulus"""
    return _fresnel_pack("fresnelc_zeros")(nt)


def fresnels_zeros(nt):
    """The first nt zeros of S with 0 < y < x, in order of the modulus"""
    return _fresnel_pack("fresnels_zeros")(nt)


ellipj = _ufunc("ellipj", 2, _K.ellipj, nout=4)
expn = _ufunc("expn", 2, _K.expn, integer=True, **_expint("expn", 2, "fd"))


def _bessel_work(v, x):
    return (int(abs(v) + 0.5) if _math.isfinite(v) else 0), "order exceeds recurrence work budget"


def _bessel(which, order=None):
    """the real loops of a Bessel function by the kernel of engine/algo-bessel-bessel-int; order: a fixed one"""
    def loop(c, *arrays):
        from _packs.bessel_bessel_int import values
        # (SciPy's float32 loop: computed in double precision, the result rounded once)
        r = values(which, *arrays) if order is None else values(which, order, *arrays)
        return r.astype(c) if c == "f" else r
    return loop


def _integer_order(name, which):
    """yn and kn: an order that is a float is cut to an integer, with NumPy's warning, as SciPy does"""
    loop = _bessel(which)

    def cut(c, n, x):
        # (n is in the loop's type already: 1.99999999 beside a float32 is the order 2)
        if n.size == 1 and n.item().is_integer():
            return loop(c, n, x)
        m = np.trunc(n)
        if ((m != n) & (n == n)).any():
            import warnings
            warnings.warn("floating point number truncated to an integer", RuntimeWarning, stacklevel=3)
        return loop(c, m, x)
    return _ufunc(name, 2, None, pack=cut)


def _modified(name, second, scaled):
    def real(v, x):
        return _K.modified_bessel(v, x, second, scaled)
    return _ufunc(name, 2, _guard(name, real, nan_pole=(lambda v, x: x == 0) if second else None),
                  _pack(name), work=_bessel_work, bessel=True, pack=_bessel(name))


iv = _modified("iv", False, False)
ive = _modified("ive", False, True)
kv = _modified("kv", True, False)
kve = _modified("kve", True, True)
kn = _integer_order("kn", "kv")
i0 = _ufunc("i0", 1, None, pack=_bessel("iv", 0.0))
i1 = _ufunc("i1", 1, None, pack=_bessel("iv", 1.0))
k0 = _ufunc("k0", 1, None, pack=_bessel("kv", 0.0))
k1 = _ufunc("k1", 1, None, pack=_bessel("kv", 1.0))
i0e = _ufunc("i0e", 1, None, pack=_bessel("i_limit", 0.0))
i1e = _ufunc("i1e", 1, None, pack=_bessel("i_limit", 1.0))
k0e = _ufunc("k0e", 1, None, pack=_bessel("k_limit", 0.0))
k1e = _ufunc("k1e", 1, None, pack=_bessel("k_limit", 1.0))


def _hankel(name, second):
    def real(v, x):
        if not _math.isfinite(v) or not _math.isfinite(x) or x == 0:
            return complex(_NAN, _INF if second and v == 0 and x == 0 else _NAN)
        if abs(x) > 2 ** 51 or _K.k_overflow(abs(v), abs(x), False, True):
            return complex(_NAN, _NAN)
        try:
            j, y = _S._besselj1(v, abs(x)), _S._bessely1(v, abs(x))
        except (_S.NotCovered, OverflowError, _S.PoleError):
            raise NotImplementedError("scipy.special.%s: Bessel recurrence outside supported range" % name) from None
        if not _math.isfinite(y) or not _math.isfinite(j):
            raise NotImplementedError("scipy.special.%s: overflowing components" % name)
        if abs(v) > _K._FNUL and v % 2 == 0 and abs(j) < _K._EPS * abs(y):
            raise NotImplementedError("scipy.special.%s: unresolved real component at large order" % name)
        if x > 0:
            return complex(j, -y if second else y)
        # Upper lip of the cut: H1(-x) = -exp(-i pi v) H2(x).
        phase = complex(_S._cospi(v), _S._sinpi(v))
        first = -phase.conjugate() * complex(j, -y)
        return 2 * phase * j - first if second else first

    plain = _ufunc(name, 2, real, work=_bessel_work, complex_output=True)
    return _ufunc(name, 2, None, _pack(name, plain), bessel=True)


hankel1 = _hankel("hankel1", False)
hankel2 = _hankel("hankel2", True)
hankel1e = _ufunc("hankel1e", 2, None, _pack("hankel1e"), bessel=True)
hankel2e = _ufunc("hankel2e", 2, None, _pack("hankel2e"), bessel=True)


_struve_real = _guard("struve", _K.struve)


def _struve(v, x):
    if x == 0 and _math.isnan(v):
        return 0.0
    return _struve_real(v, x)


_struve_series = _ufunc("struve", 2, _struve, work=_bessel_work)


def struve(*args, **kw):
    def kernel():
        from _packs import cylinder_kelvin_struve as side
        return side.ufunc(struve, "struve", 2, args, dict(kw))
    # (without the kernel: small x, by the power series)
    return _from_kernel(kernel, lambda: _struve_series(*args, **kw))


def _cylinder(name, nin=1):
    # (the kernel and its Python side, lib/_packs/cylinder_kelvin_struve.py, are loaded at the first call)
    def f(*args, **kw):
        from _packs import cylinder_kelvin_struve as side
        return side.ufunc(f, name, nin, args, kw)
    f.__name__ = f.__qualname__ = name
    return f


modstruve = _cylinder("modstruve", 2)
itstruve0, it2struve0, itmodstruve0 = map(_cylinder, ("itstruve0", "it2struve0", "itmodstruve0"))
ber, bei, ker, kei, berp, beip, kerp, keip = map(_cylinder, ("ber", "bei", "ker", "kei", "berp", "beip", "kerp", "keip"))


def kelvin(*args, **kw):
    from _packs import cylinder_kelvin_struve as side
    return side.kelvin(kelvin, args, kw)


def _kelvin_zeros(name):
    def zeros(nt):
        from _packs import cylinder_kelvin_struve as side
        return side.zeros(name, nt)
    zeros.__name__ = zeros.__qualname__ = name
    return zeros


ber_zeros, bei_zeros, ker_zeros, kei_zeros = map(_kelvin_zeros, ("ber_zeros", "bei_zeros", "ker_zeros", "kei_zeros"))
berp_zeros, beip_zeros, kerp_zeros, keip_zeros = map(_kelvin_zeros, ("berp_zeros", "beip_zeros", "kerp_zeros", "keip_zeros"))
kelvin_zeros = _kelvin_zeros("kelvin_zeros")
ellipkinc = _ufunc("ellipkinc", 2, _guard("ellipkinc", lambda phi, m: _K.incomplete(phi, m, False)))
ellipeinc = _ufunc("ellipeinc", 2, _guard("ellipeinc", lambda phi, m: _K.incomplete(phi, m, True)))


def _carlson(name, nin, doc):
    def f(*args, **kw):
        from _packs import elliptic_carlson
        return elliptic_carlson.evaluate(f, nin, args, kw)

    f.__name__ = f.__qualname__ = name
    f.__doc__ = doc
    return f


elliprc = _carlson("elliprc", 2, "elliprc(x, y, out=None): Carlson's degenerate elliptic integral RC(x, y) = RF(x, y, y); for real y < 0 its principal value.")
elliprd = _carlson("elliprd", 3, "elliprd(x, y, z, out=None): Carlson's elliptic integral of the second kind RD(x, y, z) = RJ(x, y, z, z).")
elliprf = _carlson("elliprf", 3, "elliprf(x, y, z, out=None): Carlson's symmetric elliptic integral of the first kind RF(x, y, z).")
elliprg = _carlson("elliprg", 3, "elliprg(x, y, z, out=None): Carlson's symmetric elliptic integral of the second kind RG(x, y, z).")
elliprj = _carlson("elliprj", 4, "elliprj(x, y, z, p, out=None): Carlson's symmetric elliptic integral of the third kind RJ(x, y, z, p); for real p < 0 its principal value.")


def _jv(v, x):
    if x < 0 and v != _math.floor(v):
        return _NAN
    if _math.isinf(x):
        return _NAN
    return float(_S.besselj(v, x))


def _yv(v, x):
    if x < 0:
        return _NAN
    if x == 0:
        if v >= 0:
            return -_INF
        if v == -_INF:
            return _NAN
        # Y_-a = cos(pi a) Y_a + sin(pi a) J_a. Reduce the order exactly
        # for the sign, including odd integers beyond 2**31.
        r = -v % 2
        if r == 0.5 or r == 1.5:
            return 0.0
        return _INF if 0.5 < r < 1.5 else -_INF
    if x == _INF:
        return _NAN
    return float(_S.bessely(v, x))


jv = _ufunc("jv", 2, _guard("jv", _jv), _pack("jv", _ufunc("jv", 2, None, _j0_plain)), bessel=True,
            pack=_bessel("jv"))
jn = jv  # SciPy alias used with jn_zeros in the drumhead tutorial
yv = _ufunc("yv", 2, _guard("yv", _yv, pole=lambda v, x: -_INF), _pack("yv"), bessel=True,
            pack=_bessel("yv"))
# (times exp(-abs(z.imag)), which is 1 for real z)
jve = _ufunc("jve", 2, None, _pack("jve"), bessel=True, pack=_bessel("jv"))
yve = _ufunc("yve", 2, None, _pack("yve"), bessel=True, pack=_bessel("yv"))
yn = _integer_order("yn", "yv")
j0 = _ufunc("j0", 1, _guard("j0", lambda x: _jv(0.0, abs(x))), pack=_bessel("jv", 0.0))
j1 = _ufunc("j1", 1, _guard("j1", lambda x: _math.copysign(1.0, x) * _jv(1.0, abs(x)) if x != 0 else x), pack=_bessel("jv", 1.0))
y0 = _ufunc("y0", 1, _guard("y0", lambda x: _yv(0.0, x), pole=lambda x: -_INF), pack=_bessel("yv", 0.0))
y1 = _ufunc("y1", 1, _guard("y1", lambda x: _yv(1.0, x), pole=lambda x: -_INF), pack=_bessel("yv", 1.0))


def _spherical_complex(name, z, derivative, second, single):
    # j0' = -j1 and y0' = -y1. Apply the cylinder function's range
    # tests before the spherical factor.
    r = abs(z)
    if not r:
        if second:
            return complex(_NAN, -0.0 if derivative else 0.0)
        return complex(-0.0, -0.0) if derivative else complex(1.0, 0.0)
    if r > 2 ** 51:
        return complex(_NAN, _NAN)
    if not _cmath.isfinite(z) or abs(z.imag) > (88.72283905206835 if single else _K._ELIM):
        raise NotImplementedError("scipy.special.%s: complex cylindrical overflow" % name)
    if not z.real:
        raise NotImplementedError("scipy.special.%s: unresolved component on the imaginary axis" % name)
    if second:
        if _K.k_overflow(1.5 if derivative else 0.5, r, False, True):
            return complex(_NAN, _NAN)
        if not z.imag:
            if derivative:
                return complex((_math.cos(r) / r + _math.sin(r)) / r, -0.0)
            return complex(-_math.cos(r) / z.real, _math.copysign(0.0, z.real))
        y = _cmath.cos(z)
        if derivative:
            y = y / z + _cmath.sin(z)
        else:
            y = -y
        return _cmath.sqrt((_math.pi / 2) / z) * (_cmath.sqrt((2 / _math.pi) / z) * y)
    if not derivative:
        if not z.imag:
            return complex(_math.sin(r) / r, 0.0)
        # The imaginary part of j0 starts at -Re(z) Im(z)/3.
        # Below roundoff AMOS can produce either zero or a residual.
        if abs(z.real * z.imag) < (2.0 ** -23 if single else 2.0 ** -52):
            raise NotImplementedError("scipy.special.%s: unresolved imaginary component near zero" % name)
        return _cmath.sin(z) / z
    if r < _K._TINY:
        raise NotImplementedError("scipy.special.%s: subnormal complex argument" % name)
    if r <= 2:
        # DLMF 10.53.1. Subtraction of sin(z)/z and cos(z) loses
        # the entire leading term for |z| below sqrt(eps).
        if 1.5 * _math.log(r / 2) - _math.lgamma(2.5) < -_K._ELIM:
            return complex(-0.0, -0.0)
        term = total = z / 3
        k = 0
        while abs(term) > 2.0 ** -53 * abs(total):
            k += 1
            term *= -z * z / (2 * k * (2 * k + 3))
            total += term
        result = -total
    else:
        result = (_cmath.cos(z) - _cmath.sin(z) / z) / z
    if not z.imag:
        return complex(result.real, _math.copysign(0.0, -z.real))
    return result


def _spherical(name, n, z, derivative, second):
    orders, args = np.asarray(n), np.asarray(z)
    if orders.dtype.kind not in "biuf" or args.dtype.kind not in "biufc":
        raise NotImplementedError("scipy.special.%s: non-real orders or nonnumeric arguments" % name)
    is_c = args.dtype.kind == "c"
    if np.can_cast(args.dtype, "f", "safe"):
        # The reflection wrapper promotes an already rounded float32
        # recurrence to float64. Rounding a double result once differs.
        raise NotImplementedError("scipy.special.%s: single precision recurrence" % name)
    x, k = np.broadcast_arrays(args, orders)
    _admit_work(x.size * 64, "scipy.special." + name)
    values = x.ravel().tolist()
    degrees = k.ravel().tolist()
    _admit(name, _bessel_work, (degrees, values))

    def value(order, arg):
        if not _math.isfinite(order):
            if derivative and not second and arg == 0 and not is_c:
                return 0.0
            if is_c:
                raise NotImplementedError("scipy.special.%s: complex argument with nonfinite order" % name)
            return _NAN
        j = int(order)
        if is_c:
            if j != 0:
                raise NotImplementedError("scipy.special.%s: complex arguments require order zero" % name)
            return _spherical_complex(name, arg, derivative, second, args.dtype == np.complex64)
        if arg != arg:
            return _NAN
        t = abs(float(arg))
        if j < 0:
            return 0.0 if derivative and not second and t == 0 else _NAN
        if t == 0:
            if second:
                if not derivative:
                    return -_INF
                if j == 0:
                    return _INF
                return -_INF if _math.copysign(1, arg) < 0 else _NAN
            if derivative:
                return -0.0 if j == 0 else (1 / 3 if j == 1 else 0.0)
            return 1.0 if j == 0 else 0.0

        def positive(l):
            if _math.isinf(t):
                return 0.0
            if not second and l > 0 and l >= t:
                # AMOS tests the cylindrical series prefactor before
                # multiplying by sqrt(pi/(2t)) or dividing by t.
                v = l + 0.5
                factor = _math.sqrt((_math.pi / 2) / t)
                if t < _K._TINY:
                    return factor * 0.0
                if t * t <= 4 * (v + 1):
                    return factor * _K.bessel_series(v, t)
                if v > _K._FNUL and t < 0.7 * v:
                    return factor * _K.uniform_bessel(v, t, ordinary=True)
                return factor * _S._besselj1(v, t)
            s, c = _math.sin(t), _math.cos(t)
            if second:
                s, c = -c, s
            a = s / t
            if l == 0:
                return a
            b = (a - c) / t
            for i in range(1, l):
                a, b = b, (2 * i + 1) * b / t - a
                if _math.isinf(b):
                    break
            return b

        try:
            if not derivative:
                result = positive(j)
            elif j == 0:
                result = -positive(1)
            else:
                result = positive(j - 1) - (j + 1) * positive(j) / t
        except _S.NotCovered as e:
            raise NotImplementedError("scipy.special.%s: %s" % (name, e)) from None
        if arg < 0 and (int(order % 2 != 0) + int(second) + int(bool(derivative))) % 2:
            result = -result
        return result

    out = np.array([value(i, a) for i, a in zip(degrees, values)],
                   dtype=args.dtype if is_c else "d").reshape(x.shape)
    return out[()] if x.shape == () else out


def _from_kernel(kernel, otherwise, none=NotImplementedError):
    """kernel(), a value from a pack; otherwise() where the pack can't be had (no connection, a downloaded board): its
    Python file (ImportError), or that file is there and its compiled code isn't (RuntimeError).  Where otherwise() has no
    value either, by an error of `none`, what is missing is the kernel, and that is said."""
    try:
        return kernel()
    except NotImplementedError:
        raise
    except (ImportError, RuntimeError) as e:
        try:
            return otherwise()
        except none:
            raise e from None


def spherical_jn(n, z, derivative=False):
    return _spherical_real("spherical_jn", n, z, derivative, False)


def spherical_yn(n, z, derivative=False):
    return _spherical_real("spherical_yn", n, z, derivative, True)


def _spherical_real(name, n, z, derivative, second):
    # (the kernel's are real)
    if np.asarray(z).dtype.kind == "c":
        return _spherical(name, n, z, derivative, second)

    def kernel():
        from _packs import bessel_bessel_deriv_zeros as side
        return side.spherical(name, n, z, derivative)
    return _from_kernel(kernel, lambda: _spherical(name, n, z, derivative, second))


def spherical_in(n, z, derivative=False):
    from _packs import bessel_bessel_deriv_zeros as side
    return side.spherical("spherical_in", n, z, derivative)


def spherical_kn(n, z, derivative=False):
    from _packs import bessel_bessel_deriv_zeros as side
    return side.spherical("spherical_kn", n, z, derivative)


def _derivative(name):
    def f(v, z, n=1):
        from _packs import bessel_bessel_deriv_zeros as side
        return side.derivative(name, v, z, n)
    f.__name__ = f.__qualname__ = name
    return f


jvp, yvp, ivp, kvp, h1vp, h2vp = map(_derivative, ("jvp", "yvp", "ivp", "kvp", "h1vp", "h2vp"))


def riccati_jn(n, x):
    from _packs import bessel_bessel_deriv_zeros as side
    return side.riccati("riccati_jn", n, x)


def riccati_yn(n, x):
    from _packs import bessel_bessel_deriv_zeros as side
    return side.riccati("riccati_yn", n, x)


def _bessel_zeros(name, n, nt):
    if not np.isscalar(n) or not np.isscalar(nt):
        raise ValueError("Arguments must be scalars.")
    if any(isinstance(v, (complex, str, bytes)) for v in (n, nt)):
        raise _unsupported("floor")
    if _math.isinf(n) or _math.isinf(nt):
        raise OverflowError("cannot convert float infinity to integer")
    if not all(_math.isfinite(v) and v == int(v) for v in (n, nt)):
        raise ValueError("Arguments must be integers.")
    if nt <= 0:
        raise ValueError("nt > 0")
    n, nt = abs(int(n)), int(nt)

    def kernel():
        from _packs import bessel_bessel_deriv_zeros as side
        return side.zeros(name, n, nt)
    return kernel() if name == "ynp_zeros" else _from_kernel(kernel, lambda: _bracketed_zeros(name, n, nt))


def _bracketed_zeros(name, n, nt):
    derivative = name == "jnp_zeros"
    if derivative and n == 0:
        n, derivative = 1, False  # J'_0 = -J_1
    if (n + 1) * nt > _WORK_MAX:
        raise NotImplementedError("scipy.special.%s: order and count exceed recurrence work budget" % name)
    _admit_work(nt * 24, "scipy.special." + name)
    fn = _S._bessely1 if name == "yn_zeros" else _S._besselj1

    def pair(x):
        try:
            y = fn(n, x)
            dy = n / x * y - fn(n + 1, x)
        except _S.NotCovered as e:
            raise NotImplementedError("scipy.special.%s: %s" % (name, e)) from None
        if derivative:
            return dy, ((n / x) ** 2 - 1) * y - dy / x
        return y, dy

    # The first positive zero is beyond n (beyond 1/2 for Y_0).
    # Consecutive positive zeros here are more than two units apart.
    # Keep a sign-changing bracket even when Newton overshoots.
    left = max(0.5, float(n))
    fl = pair(left)[0]
    roots = []
    for _ in range(nt):
        right = left + 2
        fr = pair(right)[0]
        while fr * fl > 0:
            left, fl = right, fr
            right += 2
            fr = pair(right)[0]
        x = (left + right) / 2
        while True:
            y, dy = pair(x)
            if not _math.isfinite(y) or not _math.isfinite(dy):
                raise NotImplementedError("scipy.special.%s: loss of precision bracketing a zero" % name)
            if y * fl > 0:
                left, fl = x, y
            else:
                right = x
            step = y / dy if dy else right - left
            if abs(step) <= 4e-16 * x or right - left <= 4e-16 * x:
                break
            trial = x - step
            x = trial if left < trial < right else (left + right) / 2
        roots.append(x)
        left = x + 1
        fl = pair(left)[0]
    return np.array(roots, dtype=float)


def jn_zeros(n, nt):
    return _bessel_zeros("jn_zeros", n, nt)


def jnp_zeros(n, nt):
    return _bessel_zeros("jnp_zeros", n, nt)


def yn_zeros(n, nt):
    return _bessel_zeros("yn_zeros", n, nt)


def ynp_zeros(n, nt):
    return _bessel_zeros("ynp_zeros", n, nt)


def jnyn_zeros(n, nt):
    return jn_zeros(n, nt), jnp_zeros(n, nt), yn_zeros(n, nt), ynp_zeros(n, nt)


def _legendre(n, x):
    # (xsf's eval_legendre_l: the power series near 0, else the forward
    # recurrence on values and differences)
    if _math.isinf(n):
        # (SciPy's: 1 at x = 1, else nan)
        return 1.0 if x == 1 else _NAN
    if n != _math.floor(n):
        raise _S.NotCovered("a non-integer degree")
    n = int(n)
    if n < 0:
        n = -(n + 1)  # (P_{-n-1} = P_n)
    if n > _WORK_MAX:
        # (_admit refuses this before any element; kept so that the loop
        # itself never runs past the bound)
        raise _S.NotCovered("a degree above %d (its recurrence's work)" % _WORK_MAX)
    if n == 0:
        return 1.0
    if n == 1:
        return x
    if _math.isinf(x):
        return _INF if x > 0 or n % 2 == 0 else -_INF
    if abs(x) < 1e-5:
        a = n // 2
        d = 1.0 if a % 2 == 0 else -1.0
        if n % 2 == 0:
            d *= -2.0 / _beta(a + 1.0, -0.5)
        else:
            d *= 2.0 * x / _beta(a + 1.0, 0.5)
        p = 0.0
        for kk in range(a + 1):
            p += d
            d *= -2.0 * x * x * (a - kk) * (2.0 * n + 1.0 - 2.0 * a + 2.0 * kk) / (
                (n + 1.0 - 2.0 * a + 2.0 * kk) * (n + 2.0 - 2.0 * a + 2.0 * kk))
            if abs(d) < 1e-20 * abs(p):
                break
        return p
    d = x - 1.0
    p = x
    for kk in range(n - 1):
        k = kk + 1.0
        d = ((2.0 * k + 1.0) / (k + 1.0)) * (x - 1.0) * p + (k / (k + 1.0)) * d
        p = d + p
    return p


def _lpmv(m, v, x):
    if _math.isinf(v):
        # (SciPy's: inf at x = -1 for an integer or infinite order, and past 1 for order 0)
        return _INF if x == -1 and (_math.isinf(m) or m == _math.floor(m)) or m == 0 and x > 1 else _NAN
    if abs(x) > 1 and (m != 0 or x < 0 and v != _math.floor(v)):
        return _NAN
    if v != _math.floor(v) or m != _math.floor(m):
        raise _S.NotCovered("a non-integer degree or order")
    if v < 0:
        v = -v - 1
    if m == 0 and abs(x) > 1:
        # (a polynomial, at every x; by abs(x), where no two terms of the recurrence cancel, past the doubles too)
        r = _recurrence("legendre", int(v), abs(x), 10 ** 4)
        if r is None:
            r = _legendre(v, abs(x))
        return -r if x < 0 and v % 2 == 1 else r
    if abs(m) <= v <= 300:
        return _ferrers_exact(int(v), int(m), x, False)
    return float(_S.assoc_legendre_p(int(v), int(m), x)) + 0.0  # (a zero is 0.0, as the kernel's)


def _legendre_side():
    """The Legendre functions' kernels, or None where there is no connection to load them (Python loops then do what they can)."""
    try:
        from _packs import legendre_legendre
    except ImportError:
        return None
    return legendre_legendre


def _lpmv_vector(m, v, x):
    # (about 0.3 us (degree + 5)^2 a value in Python: up to 20 ms, less than the kernel takes to load. By the numbers alone,
    # so that a call's last digits never depend on what was called before.)
    if sum((abs(n) + 5) ** 2 for n in v if abs(n) < 1e9) <= 60000:
        return None
    side = _legendre_side()
    return None if side is None else side.ferrers(m, v, x)


def _lpmv_every(c, arrays, b):
    cols = [a.astype("d").ravel().tolist() for a in b]
    known = _lpmv_vector(*cols)
    if known is None:
        return None
    # (what the kernel leaves out, one by one)
    rest = [i for i, v in enumerate(known) if v is None]
    _admit("lpmv", _lpmv_work, [[col[i] for i in rest] for col in cols])
    for i in rest:
        _work_started[0] += 1
        known[i] = _lpmv_real(*[col[i] for col in cols])
    return np.array(known, dtype=c)


def _legendre_work(n, x):
    # (the degree after P_{-n-1} = P_n, which bounds both the recurrence's
    # n - 1 steps and the series' n // 2 + 1 terms; 0 where _legendre
    # doesn't loop)
    if n != n or x != x or _math.isinf(n) or n != _math.floor(n):
        return 0, ""
    n = int(n)
    if n < 0:
        n = -(n + 1)
    return (n if n >= 2 else 0), "a degree above %d (its recurrence's work)" % _WORK_MAX


def _lpmv_work(m, v, x):
    return _legendre_work(v, x) if m == 0 and abs(x) > 1 else (0, "")


_lpmv_real = _guard("lpmv", _lpmv)
lpmv = _ufunc("lpmv", 3, _lpmv_real, work=_lpmv_work, every=_lpmv_every)


def _poly_work(n, *args):
    return abs(int(n)), "degree exceeds recurrence work budget"


# (SciPy's recurrences, for the rules' weights)
def _hermite(n, x):
    if n < 0 or x != x:
        return _NAN
    t = _math.sqrt(2) * x
    a, b = 0.0, 1.0
    for k in range(int(n), 1, -1):
        a, b = b, t * b - k * a
    if n == 0:
        return 1.0
    return (t if n == 1 else t * b - a) * (2.0 ** (n / 2))


def _jacobi(n, alpha, beta, x):
    if n == 0:
        return 1.0
    if n < 0 or alpha <= -1 or beta <= -1:
        raise NotImplementedError("scipy.special.eval_jacobi: requires n >= 0 and alpha, beta > -1")
    if n == 1:
        return 0.5 * (2 * (alpha + 1) + (alpha + beta + 2) * (x - 1))
    if not _math.isfinite(alpha) or not _math.isfinite(beta):
        return _NAN
    d = (alpha + beta + 2) * (x - 1) / (2 * (alpha + 1))
    p = d + 1
    for k in range(1, int(n)):
        t = 2 * k + alpha + beta
        d = (t * (t + 1) * (t + 2) * (x - 1) * p + 2 * k * (k + beta) * (t + 2) * d) / (
            2 * (k + alpha + 1) * (k + alpha + beta + 1) * t)
        p += d
    if (n >= 20 and n + alpha + 2 > 171.6243769563027
            and not (alpha == _math.floor(alpha) and alpha < 20)):
        # Beyond the gamma overflow point, Cephes evaluates beta in
        # log space. The order of the three terms affects normalization.
        a, b = 1 + (n + alpha) - n, n + 1
        log_b = _K.log_gamma(a) + _K.log_gamma(b) - _K.log_gamma(a + b)
        return (1 / (n + alpha + 1) / _math.exp(log_b)) * p
    return _binom(n + alpha, n) * p


# The polynomials of a whole degree at a float, exactly in integers and rounded once: the kernel's values, for short calls and
# where the kernel can't be loaded; None where they take more than `most` microseconds, about.  x is X / 2^s; b and a are the
# values of two neighbouring degrees k and k - 1 times 2^(k s), and k! too for Legendre's and Laguerre's.
def _parts(x):
    """X and s"""
    X, D = x.as_integer_ratio()
    return X, D.bit_length() - 1


def _recurrence(family, n, x, most):
    if x != x:
        return 1.0 if n in (0, -1) and family == "legendre" else _NAN
    if n < 0:
        if family in ("hermite", "laguerre"):
            return _NAN if family == "hermite" else 0.0
        n = -n if family == "chebyt" else -1 - n
    if n == 0 or x == 1 and family == "legendre":
        return 1.0
    if _math.isinf(x):
        return -_INF if n % 2 and (x < 0) != (family == "laguerre") else _INF
    X, s = _parts(x)
    if n + 4e-5 * n * n * (X.bit_length() + s) > most:
        return None
    d, below = 2 * s, 1 << n * s
    if family == "legendre":
        a, b = 1, X
        for k in range(1, n):
            a, b = b, (2 * k + 1) * X * b - (k * k * a << d)
        below *= _math.factorial(n)
    elif family == "laguerre":
        D = 1 << s
        a, b = 1, D - X
        for k in range(1, n):
            a, b = b, ((2 * k + 1) * D - X) * b - (k * k * a << d)
        below *= _math.factorial(n)
    else:
        T, a, b = 2 * X, 1, X if family == "chebyt" else 2 * X
        for k in range(1, n):
            a, b = b, T * b - ((a if family == "chebyt" else 2 * k * a) << d)
    if b == 0:
        # (SciPy's sign of an odd polynomial's zero at 0, by the slope there)
        return 0.0 if x != 0 or family == "legendre" and n > 1 else x if n % 4 == 1 else -x
    return _quotient(b, below)


def _quotient(a, b):
    try:
        return a / b
    except OverflowError:
        return _INF if a > 0 else -_INF


def _jacobi_exact(n, alpha, beta, x, most):
    if n == 0:
        return 1.0
    if n < 0 or not _math.isfinite(alpha) or not _math.isfinite(beta) or _math.isinf(x):
        return None if n < 0 or x == x and alpha == alpha and beta == beta else _NAN
    if x != x:
        return _NAN
    got = _jacobi_ratio(n, alpha, beta, x, most)
    return got and _quotient(*got)


def _jacobi_ratio(n, alpha, beta, x, most):
    """The numerator and denominator of the sum over k of C(n, k) (n + alpha + beta + 1)_k (alpha + k + 1)_(n-k) ((x - 1) / 2)^k / n!
    (DLMF 18.5.7)"""
    X, s = _parts(x)
    (A, r), (B, t) = _parts(alpha), _parts(beta)
    e = max(r, t)
    A, B, u = A << e - r, B << e - t, X - (1 << s)
    if 3 * n + 1e-4 * n * n * (A.bit_length() + B.bit_length() + e + u.bit_length() + s) > most:
        return None
    total = term = 1
    for k in range(1, n + 1):
        term = term * (n + 1 - k) * ((n + k << e) + A + B) * u // k
        total = (total * ((k << e) + A) << s + 1) + term
    return total, _math.factorial(n) << n * (e + s + 1)


def _legendre_ratio(n, k, x):
    """The numerator and denominator of the k-th derivative of P_n at x, (n + k)! / (2^k n!) P_(n-k)^(k, k)(x) (DLMF 18.9.15)"""
    if k > n:
        return 0, 1
    a, b = _jacobi_ratio(n - k, k, k, x, _INF)
    return a * _math.perm(n + k, k), b << k


def _legendre_exact(n, x, diff):
    """P_n(x) and its derivatives up to the order `diff`"""
    return [_recurrence("legendre", n, x, _INF)] + [_quotient(*_legendre_ratio(n, k, x)) for k in range(1, diff + 1)]


def _ferrers_exact(n, m, x, norm):
    """P_n^m(x) for |m| <= n and |x| <= 1, rounded once from its square"""
    l = abs(m)
    a, b = _legendre_ratio(n, l, x)
    if a == 0 or l and abs(x) == 1:
        return 0.0  # (as the kernel; not 0.0 * a, for a may be beyond the doubles)
    X, s = _parts(x)
    low = a < 0
    a, b = a * a * ((1 << 2 * s) - X * X) ** l, b * b << 2 * s * l
    c = _math.perm(n + l, 2 * l)  # ((n + l)! / (n - l)!)
    if norm:
        a, b = a * (2 * n + 1), 2 * b * c
    elif m < 0:
        b *= c * c
    # (67 bits of the root and one that says whether more follow)
    t = 67 - (a.bit_length() - b.bit_length()) // 2
    a, b = (a << 2 * t, b) if t > 0 else (a, b << -2 * t)
    q, rest = divmod(a, b)
    r = _math.isqrt(q)
    r = 2 * r + (1 if rest or r * r != q else 0)
    v = _quotient(r, 1 << t + 1) if t >= 0 else _quotient(r << -t, 2)
    return -v if low != (m > 0 and m % 2 == 1) else v


# How long the integers may take before the kernel is asked, in microseconds: for an array, a few of the kernel's calls (the first
# loads its module, 80 ms); for one value less, as such calls come in loops.
_POLY_SMALL, _POLY_ONE = 4000, 500


def _polynomial(name, nin, loop=None, whole=False):
    """The ufunc name(n, ..., x) of an orthogonal polynomial, by the kernel (lib/_packs/polynomials_orthopoly.py).
    loop: the integers above, for whole degrees and a real x, for short calls and where the kernel can't be loaded.
    whole: whole degrees and a real x only, as SciPy."""

    def quick(args):
        # one value of plain numbers
        if type(args[0]) is not int or any(type(a) not in (int, float) for a in args) or abs(args[0]) > 10000:
            return None
        try:
            r = loop(args[0], *map(float, args[1:]), _POLY_ONE)
        except OverflowError:  # (an integer beyond the doubles)
            return None
        return None if r is None else np.float64(r)

    def by_loop(c, columns, most, one):
        # the values, or None if the loop has them not, or needs more than `most`, or `one` for a value
        n = columns[0]
        if name == "eval_laguerre" and n.dtype.kind == "f" and np.any(n < 0):
            return None  # (0 is SciPy's value for an integer below 0 alone)
        if loop is None or c in "FD" or n.size * 5 > most or not np.all(np.isfinite(n) & (n == np.floor(n))):
            return None
        out, one = [], min(one, most / max(n.size, 1))
        for k, *vals in zip(n.ravel().tolist(), *[a.astype(c).ravel().tolist() for a in columns[1:]]):
            r = loop(int(k), *vals, one)
            if r is None:
                return None
            out.append(r)
        return np.array(out, dtype=c).reshape(n.shape)

    def every(c, arrays, columns):
        got = by_loop(c, columns, _POLY_SMALL, _POLY_ONE)
        if got is not None:
            return got
        try:
            from _packs import polynomials_orthopoly as _side
            return _side.evaluate(name[5:], c, arrays, columns)
        except NotImplementedError:
            raise
        except (ImportError, MemoryError, RuntimeError):
            got = by_loop(c, columns, 10 ** 7, 10 ** 6)
            if got is None:
                raise
            return got

    return _ufunc(name, nin, None, None if whole else True, integer=whole, every=every, quick=loop and quick, degree=True)


# (P_0 = P_-1 = 1 at every x, a NaN too, and P_n(1) = 1 for every n, as SciPy's)
eval_legendre = _polynomial("eval_legendre", 2, lambda *a: _recurrence("legendre", *a))
eval_chebyt = _polynomial("eval_chebyt", 2, lambda *a: _recurrence("chebyt", *a))
eval_chebyu = _polynomial("eval_chebyu", 2)
eval_chebyc = _polynomial("eval_chebyc", 2)
eval_chebys = _polynomial("eval_chebys", 2)
eval_sh_legendre = _polynomial("eval_sh_legendre", 2)
eval_sh_chebyt = _polynomial("eval_sh_chebyt", 2)
eval_sh_chebyu = _polynomial("eval_sh_chebyu", 2)
eval_jacobi = _polynomial("eval_jacobi", 4, _jacobi_exact)
eval_sh_jacobi = _polynomial("eval_sh_jacobi", 4)
eval_gegenbauer = _polynomial("eval_gegenbauer", 3)
eval_laguerre = _polynomial("eval_laguerre", 2, lambda *a: _recurrence("laguerre", *a))
eval_genlaguerre = _polynomial("eval_genlaguerre", 3)
eval_hermite = _polynomial("eval_hermite", 2, lambda *a: _recurrence("hermite", *a), whole=True)
eval_hermitenorm = _polynomial("eval_hermitenorm", 2, whole=True)


def _orthopoly1d(family, n, parameters, monic):
    from _packs import polynomials_orthopoly as _side
    return _side.polynomial(family, n, parameters, monic)


def legendre(n, monic=False):
    return _orthopoly1d("legendre", n, (), monic)


def chebyt(n, monic=False):
    return _orthopoly1d("chebyt", n, (), monic)


def chebyu(n, monic=False):
    return _orthopoly1d("chebyu", n, (), monic)


def chebyc(n, monic=False):
    return _orthopoly1d("chebyc", n, (), monic)


def chebys(n, monic=False):
    return _orthopoly1d("chebys", n, (), monic)


def jacobi(n, alpha, beta, monic=False):
    return _orthopoly1d("jacobi", n, (alpha, beta), monic)


def laguerre(n, monic=False):
    return _orthopoly1d("laguerre", n, (), monic)


def genlaguerre(n, alpha, monic=False):
    return _orthopoly1d("genlaguerre", n, (alpha,), monic)


def hermite(n, monic=False):
    return _orthopoly1d("hermite", n, (), monic)


def hermitenorm(n, monic=False):
    return _orthopoly1d("hermitenorm", n, (), monic)


def gegenbauer(n, alpha, monic=False):
    return _orthopoly1d("gegenbauer", n, (alpha,), monic)


def sh_legendre(n, monic=False):
    return _orthopoly1d("sh_legendre", n, (), monic)


def sh_chebyt(n, monic=False):
    return _orthopoly1d("sh_chebyt", n, (), monic)


def sh_chebyu(n, monic=False):
    return _orthopoly1d("sh_chebyu", n, (), monic)


def sh_jacobi(n, p, q, monic=False):
    return _orthopoly1d("sh_jacobi", n, (p, q), monic)


# SciPy 1.18's generalized Legendre ufuncs. Degree and order have their
# own integer loops, independent of the precision of the argument.
def _legendre_values(n, x, diff):
    a, b = (1.0, 0.0, 0.0), (x, 1.0, 0.0)
    if n == 0:
        return a[:diff + 1]
    # The dual-number recurrence includes zero times a nonfinite
    # coefficient, including in the first derivative from degree three.
    if n >= 3 and not _math.isfinite(x):
        return (_NAN,) * (diff + 1)
    for k in range(2, n + 1):
        u, v = -(k - 1) / k, (2 * k - 1) / k
        # Differentiate the three-term recurrence twice.
        a, b = b, (u * a[0] + (v * x) * b[0],
                   u * a[1] + ((v * x) * b[1] + v * b[0]),
                   u * a[2] + ((v * x) * b[2] + (2 * v) * b[1]))
    # xsf accumulates the recurrence into a positive zero.
    return tuple(0.0 + v for v in b[:diff + 1]) if n >= 2 else b[:diff + 1]


def _associated(n, m, arg, norm, spherical):
    l = abs(m)
    if l > n:
        return 0.0
    if spherical:
        if not _math.isfinite(arg):
            return 1 / (2 * _math.sqrt(_math.pi)) if n == 0 else _NAN
        x, sine = _math.cos(arg), _math.sin(arg)
        factor = sine * sine
        a = 1 / (2 * _math.sqrt(_math.pi))
        if l % 2:
            a = -_math.sqrt(3) / (2 * _math.sqrt(2 * _math.pi)) * abs(sine)
            if m < 0:
                a = -a
    else:
        x = arg
        if abs(x) == 1:
            if m:
                return 0.0
            return x ** n * (_math.sqrt((2 * n + 1) / 2) if norm else 1.0)
        factor = 1 - x * x
        if m and factor < 0:
            return _NAN
        a = 1 / _math.sqrt(2) if norm else 1.0
        if l % 2:
            w = _math.sqrt(factor) * (1 if m < 0 else -1)
            a = _math.sqrt(3) * w / 2 if norm else (w / 2 if m < 0 else w)
    # Advance the diagonal P_m^m two orders at a time, then advance n.
    for k in range(2 + l % 2, l + 1, 2):
        if norm:
            c = _math.sqrt((2 * k + 1) * (2 * k - 1) / (4 * k * (k - 1)))
        elif m < 0:
            c = 1 / (4 * k * (k - 1))
        else:
            c = (2 * k - 1) * (2 * k - 3)
        a = (c * sine * sine if spherical else c * factor) * a
        if spherical:
            a = 0.0 + a
    if spherical and n > 50 and sine and abs(a) < 1e-290:
        # (the function can grow from here to an ordinary size: the kernel's scaled recurrence has it)
        raise NotImplementedError("scipy.special.sph_harm_y: a degree and order where the first term of the recurrence underflows")
    if n == l:
        return a
    c = _math.sqrt(2 * l + 3) if norm else (2 * l + 1) / (l + 1 - m)
    b = c * x * a
    for k in range(l + 2, n + 1):
        if norm:
            d = (2 * k - 3) * (k * k - m * m)
            u = -_math.sqrt((2 * k + 1) * ((k - 1) ** 2 - m * m) / d)
            v = _math.sqrt((2 * k + 1) * (4 * (k - 1) ** 2 - 1) / d)
        else:
            u, v = -(k + m - 1) / (k - m), (2 * k - 1) / (k - m)
        a, b = b, u * a + (v * x) * b
    return 0.0 + b if n >= l + 2 else b


def _norm(norm, diff):
    if norm is False or norm is True:
        return norm
    # (SciPy looks it up among its loops, by (norm, diff_n))
    if {True: True, False: True}.get(norm) is None:
        raise KeyError((norm, int(diff)))
    return bool(norm)


def _within(a, bound):
    if a.size == 1:
        return abs(a.item()) <= bound
    return bool(np.all(np.abs(a) <= bound))


def _largest_square(a):
    return float(np.max(a.astype("d") ** 2)) if a.size else 0.0


def _legendre_family(name, inputs, diff, norm=False, branch_cut=2):
    plain = name == "legendre_p"
    spherical = name == "sph_harm_y"
    if spherical and type(diff) is float and diff.is_integer():
        diff = int(diff)  # (sph_harm_y alone takes diff_n=1.0)
    if not isinstance(diff, (int, np.integer)) or diff < 0:
        suffix = ", received: %s." % diff if plain else ""
        raise ValueError("diff_n must be a non-negative integer" + suffix)
    if diff > 2:
        msg = "diff_n is currently only implemented for orders 0, 1, and 2, received: %s." % diff
        if plain:
            raise NotImplementedError(msg)
        raise ValueError(msg)
    diff = int(diff)
    norm = _norm(norm, diff)
    arrs = [np.asarray(x) for x in inputs]
    first = 1 if plain else 2
    if not all(np.can_cast(a.dtype, "l", "safe") for a in arrs[:first]):
        raise _unsupported(name)
    args = arrs[first:]
    if name == "assoc_legendre_p" and args[0].dtype.kind == "c":
        raise NotImplementedError("scipy.special.assoc_legendre_p: complex argument")
    if any(a.dtype.kind not in "biuf" or not np.can_cast(a.dtype, "d", "safe") for a in args):
        raise _unsupported(name)
    if name == "assoc_legendre_p":
        cut = np.asarray(branch_cut)
        if not np.can_cast(cut.dtype, "l", "safe"):
            raise _unsupported(name)
        if cut.ndim or cut.item() == 3:
            arrs.append(cut == 3)
    try:
        arrays = np.broadcast_arrays(*arrs)
    except ValueError:
        if name == "assoc_legendre_p" and len(arrs) == 3:
            arrs.append(cut)
        # (SciPy's message: the derivatives' axes are appended to every argument that has any)
        extra = ("newaxis", "newaxis") if spherical else ("newaxis",)
        shown = " ".join("(%s)->(%s)" % (",".join(map(str, a.shape)) + ("," if a.ndim == 1 else ""),
                                         ",".join(map(str, a.shape + extra)) if a.ndim else "") for a in arrs)
        raise ValueError("operands could not be broadcast together with remapped shapes [original->remapped]: %s  and "
                         "requested shape (%s)" % (shown, ",".join([str(diff + 1)] * len(extra)))) from None
    shape = arrays[0].shape
    single = all(np.can_cast(a.dtype, "f", "safe") for a in args)
    # What Python can do: values, and legendre_p's derivatives. It does so where that takes less time than loading the kernel, and
    # where its recurrences are safe from overflow; by the numbers alone, so that a call's last digits never depend on what was
    # called before.
    size = arrays[0].size
    able = (plain or not diff) and not (single and size) and (len(arrs) == 3 or name != "assoc_legendre_p")
    exact = not spherical and _within(arrs[0], 50) and all(_within(a, 1e5) for a in args)
    small = able and exact and size * (diff + 1) <= 2000 and size * (diff + 1) * (10 + _largest_square(arrs[0]) / 20) <= 5000
    side = None if small or spherical else _legendre_side()  # (sph_harm_y asks its own kernel before it comes here)
    if side is None and not able and not spherical:
        from _packs import legendre_legendre as side  # (its ImportError says what is missing)
    if spherical and diff:
        raise NotImplementedError("scipy.special.sph_harm_y: the derivatives are its kernel's alone")
    if side is not None:
        zero = np.zeros(shape)
        n, *more = arrays
        m = zero if plain else more.pop(0)
        x = more.pop(0)
        other = more[0] if more else None
        return side.points(name, n, m, x, other, norm, diff, single)
    _admit_work(arrays[0].size * (len(arrays) + diff + 2) * 16, "scipy.special." + name)
    cols = [a.ravel().tolist() for a in arrays]
    _admit(name, _poly_work, cols)
    out = []
    for values in zip(*cols):
        n = int(values[0])
        if plain:
            out.append((_legendre_exact if exact and n >= 0 else _legendre_values)(n, float(values[1]), diff))
            continue
        if spherical and n < 0:
            out.append(0j)
            continue
        m = int(values[1])
        p = _ferrers_exact(n, m, float(values[2]), norm) if exact and abs(m) <= n and abs(values[2]) <= 1 else 0.0
        if not p:  # (a zero's sign is the recurrence's)
            p = _associated(n, m, float(values[2]), norm or spherical, spherical)
        if spherical:
            angle = m * float(values[3])
            if not _math.isfinite(angle):
                out.append(complex(_NAN, _NAN))
            else:
                out.append(complex(p, 0) * complex(_math.cos(angle), _math.sin(angle)))
        else:
            out.append((p,))
    if spherical:
        return np.array(out, dtype="F" if single else "D").reshape(shape)
    return np.array(out, dtype="f" if single else "d").reshape((-1, diff + 1)).T.reshape((diff + 1,) + shape)


def legendre_p(n, z, *, diff_n=0):
    """The Legendre polynomials P_n(z), with diff_n derivatives on the first axis."""
    if type(n) is int and type(z) is float and type(diff_n) is int and diff_n == 0 <= n <= 50 and abs(z) <= 1e5:
        return np.array([_recurrence("legendre", n, z, _INF)])  # (as _legendre_family, without the arrays)
    return _legendre_family("legendre_p", (n, z), diff_n)


def assoc_legendre_p(n, m, z, *, branch_cut=2, norm=False, diff_n=0):
    """The associated Legendre functions P_n^m(z) of real z, with diff_n derivatives on the first axis."""
    if type(n) is type(m) is type(branch_cut) is type(diff_n) is int and type(z) is float and type(norm) is bool \
            and branch_cut == 2 and diff_n == 0 and abs(m) <= n <= 50 and abs(z) <= 1:
        p = _ferrers_exact(n, m, z, norm)
        if p:
            return np.array([p])
    return _legendre_family("assoc_legendre_p", (n, m, z), diff_n, norm, branch_cut)


def _harmonics_kernel(name):
    from _packs import scattered_spherical_harmonics
    return getattr(scattered_spherical_harmonics, name)


def _few_harmonics(n, m, theta, phi, diff_n):
    # (a degree of 50 is far from where the recurrence below loses a value; loading the kernel costs more than 2000 terms)
    if type(n) is type(m) is int and type(theta) is type(phi) is float and type(diff_n) is int and diff_n == 0:
        return n <= 50
    if type(diff_n) not in (int, float) or diff_n != 0 or not all(type(x) in (int, float, list, np.ndarray) for x in (n, m, theta, phi)):
        return False
    try:
        arrays = [np.asarray(x) for x in (n, m, theta, phi)]
    except ValueError:
        return False
    if arrays[0].dtype.kind != "i" or arrays[1].dtype.kind != "i" or any(a.dtype != np.float64 for a in arrays[2:]):
        return False
    try:
        size = _math.prod(np.broadcast_shapes(*(a.shape for a in arrays)))
    except ValueError:
        return False
    return size == 0 or size <= 2000 and int(arrays[0].max()) <= 50 and size * int(arrays[0].max()) <= 2000


def sph_harm_y(n, m, theta, phi, *, diff_n=0):
    """The spherical harmonics Y_n^m, theta the polar angle: the values, or a tuple of values, gradients and Hessians."""
    if _few_harmonics(n, m, theta, phi, diff_n):
        return _legendre_family("sph_harm_y", (n, m, theta, phi), 0)
    # (without the kernel: what the recurrence covers)
    return _from_kernel(lambda: _harmonics_kernel("sph_harm_y")(n, m, theta, phi, diff_n),
                        lambda: _legendre_family("sph_harm_y", (n, m, theta, phi), diff_n))


def legendre_p_all(n, z, *, diff_n=0):
    """legendre_p for all degrees up to n: an array of shape (diff_n + 1, n + 1, ...)."""
    from _packs import legendre_legendre as _side
    return _side.legendre_p_all(n, z, diff_n)


def assoc_legendre_p_all(n, m, z, *, branch_cut=2, norm=False, diff_n=0):
    """assoc_legendre_p for all degrees up to n and orders 0, 1, ..., m, -m, ..., -1: (diff_n + 1, n + 1, 2 m + 1, ...)."""
    from _packs import legendre_legendre as _side
    return _side.assoc_legendre_p_all(n, m, z, branch_cut, norm, diff_n)


def lqmn(m, n, z):
    """The Legendre functions of the second kind Q_j^k(z) and their derivatives, two arrays of shape (m + 1, n + 1, ...)."""
    from _packs import legendre_legendre as _side
    return _side.lqmn(m, n, z)


def lqn(n, z):
    """The Legendre functions of the second kind Q_0(z), ..., Q_n(z) and their derivatives, two arrays of shape (n + 1, ...)."""
    from _packs import legendre_legendre as _side
    return _side.lqn(n, z)


def _whole_order(m):
    # (the kernel asks for abs(m), which is a whole number for Sage's I, too)
    if not isinstance(m, (int, float, complex, list, tuple, np.ndarray, np.generic)):
        from operator import index
        index(m)


def sph_harm_y_all(n, m, theta, phi, *, diff_n=0):
    _whole_order(m)
    return _harmonics_kernel("sph_harm_y_all")(n, m, theta, phi, diff_n)


def sph_legendre_p(n, m, theta, *, diff_n=0):
    return _harmonics_kernel("sph_legendre_p")(n, m, theta, diff_n)


def sph_legendre_p_all(n, m, theta, *, diff_n=0):
    _whole_order(m)
    return _harmonics_kernel("sph_legendre_p_all")(n, m, theta, diff_n)


# Gaussian quadrature. SciPy's validation, transformations and mu types.
def _root_count(n):
    m = int(n)
    if n < 1 or n != m:
        raise ValueError("n must be a positive integer.")
    return m


# The public parameter beta shadows the ufunc.
_jacobi_beta = beta


def _eigenvalues(d, e, name):
    """Pal-Walker-Kahan implicit QL/QR for a symmetric tridiagonal.

    As in the banded eigensolve used by SciPy, iterate on squared
    off-diagonals, from the end with smaller absolute diagonal. The
    rounding of these initial nodes affects the endpoint weights.
    """
    n = len(d)
    eps = 2.0 ** -53
    work = 0
    if abs(d[-1]) < abs(d[0]):
        d.reverse()
        e.reverse()
    e = [v * v for v in e]
    left = 0
    while left < n - 1:
        right = left
        while right < n - 1 and e[right] > eps * eps * abs(d[right] * d[right + 1]):
            right += 1
        if right == left:
            left += 1
            continue
        if right == left + 1:
            a, b, c = d[left], _math.sqrt(e[left]), d[right]
            s = a + c
            u, v = max(abs(a - c), 2 * b), min(abs(a - c), 2 * b)
            r = u * _math.sqrt(1 + (v / u) ** 2)
            root = (s + (-r if s < 0 else r)) / 2
            if abs(a) <= abs(c):
                a, c = c, a
            d[left] = root
            d[right] = (a / root) * c - (b / root) * b if s else -root
            left += 2
            continue
        work += right - left
        if work > _WORK_MAX:
            raise NotImplementedError("scipy.special.%s: iteration exceeds recurrence work budget" % name)
        b = _math.sqrt(e[left])
        t = (d[left + 1] - d[left]) / (2 * b)
        u, v = max(abs(t), 1.0), min(abs(t), 1.0)
        r = u * _math.sqrt(1 + (v / u) ** 2)
        shift = d[left] - b / (t + _math.copysign(r, t))
        c, s = 1.0, 0.0
        g = d[right] - shift
        p = g * g
        for i in range(right - 1, left - 1, -1):
            r = p + e[i]
            if i != right - 1:
                e[i + 1] = s * r
            old_c, c, s = c, p / r, e[i] / r
            a = d[i]
            old_g, g = g, c * (a - shift) - s * g
            d[i + 1] = old_g + (a - g)
            p = g * g / c if c else old_c * e[i]
        e[left] = s * p
        d[left] = shift + g
    return sorted(d)


def _packed(n, mass, weight, *params):
    from _packs.orthogonal_golub_welsch import classical
    # (for parameters in single precision SciPy's weights add up to a sum in single precision)
    single = any(np.asarray(v).dtype.itemsize < 8 for v in params)
    return classical(weight, n, *map(float, params), mass=float(mass) if single else None)


def _gauss(name, n, diagonal, offdiag, mass, poly, derivative, symmetric, mu, *packed, better=False):
    # A compiled kernel for larger rules (`packed`: the weight and its
    # parameters), from where it saves more than its first call costs, and
    # at every size where the code below loses digits (`better`). By the
    # size alone, so that a rule has the same digits each time.
    if better or n >= (150 if packed[0].startswith("hermite") else 100):
        try:
            return _packed(n, mass, *packed) + ((mass,) if mu else ())
        except (ImportError, RuntimeError):
            # (without the kernel's files: below, as far as that goes)
            if better or n * n > _WORK_MAX:
                raise
    # SciPy's _gen_roots_and_weights. Compute the derivative at the
    # eigenvalue and P_{n-1} at the Newton-corrected node, in that order.
    _admit_work(n * 128, "scipy.special." + name)
    try:
        d = [float(diagonal(k)) for k in range(n)]
        e = [float(offdiag(k)) for k in range(1, n)]
        x = _eigenvalues(d, e, name)
        fm, dy = [], []
        for i, t in enumerate(x):
            y = poly(n, t)
            slope = derivative(t, y)
            x[i] = t - y / slope
            fm.append(poly(n - 1, x[i]))
            dy.append(slope)

        def scale(values):
            logs = [_math.log(abs(v)) for v in values]
            return _math.exp((max(logs) + min(logs)) / 2)

        f, g = scale(fm), scale(dy)
        w = [1 / ((a / f) * (b / g)) for a, b in zip(fm, dy)]
        if not all(_math.isfinite(t) for t in x + w) or not sum(w):
            raise ValueError
    except (ValueError, OverflowError, ZeroDivisionError):
        try:
            return _packed(n, mass, *packed) + ((mass,) if mu else ())
        except ImportError:
            raise NotImplementedError("scipy.special.%s: singular or unscaled quadrature recurrence" % name) from None
    roots, weights = np.array(x, dtype=float), np.array(w, dtype=float)
    if symmetric:
        roots = (roots - roots[::-1]) / 2
        weights = (weights + weights[::-1]) / 2
    weights *= float(mass) / weights.sum()
    return (roots, weights, mass) if mu else (roots, weights)


def roots_hermite(n, mu=False):
    n = _root_count(n)
    return _gauss("roots_hermite", n, lambda k: 0.0, lambda k: _math.sqrt(k / 2),
                  np.float64(_math.sqrt(_math.pi)), _hermite, lambda x, y: 2 * n * _hermite(n - 1, x), True, mu, "hermite")


def roots_hermitenorm(n, mu=False):
    n = _root_count(n)

    def poly(m, x):
        a, b = 0.0, 1.0
        for k in range(m, 0, -1):
            a, b = b, x * b - k * a
        return b

    return _gauss("roots_hermitenorm", n, lambda k: 0.0, _math.sqrt,
                  np.float64(_math.sqrt(2 * _math.pi)), poly, lambda x, y: n * poly(n - 1, x), True, mu, "hermite_e")


def roots_genlaguerre(n, alpha, mu=False):
    n = _root_count(n)
    if np.asarray(alpha).dtype.kind == "c":
        raise _unsupported("eval_genlaguerre")
    if alpha < -1:
        raise ValueError("alpha must be greater than -1.")
    if alpha == -1:
        raise NotImplementedError("scipy.special.roots_genlaguerre: singular alpha")
    if not _math.isfinite(alpha):
        raise ValueError("array must not contain infs or NaNs")
    # The mass is a scalar ufunc call. Matrix entries and polynomial
    # arguments instead involve SciPy's double-precision k and x arrays.
    mass = gamma(alpha + 1)
    if n == 1:
        result = (np.array([alpha + 1.0], dtype=float), np.array([mass], dtype=float))
        return result + (mass,) if mu else result
    a, na = float(alpha), float(n + alpha)

    def poly(m, x):
        if not m:
            return 1.0
        d = -x / (a + 1)
        p = 1 + d
        for k in range(1, m):
            d = -x / (k + a + 1) * p + k / (k + a + 1) * d
            p += d
        return _binom(m + a, m) * p

    return _gauss("roots_genlaguerre", n, lambda k: 2 * k + a + 1,
                  lambda k: _math.sqrt(k * (k + a)), mass, poly,
                  lambda x, y: (n * y - na * poly(n - 1, x)) / x, False, mu, "laguerre", alpha,
                  better=mass == _INF and np.asarray(alpha).dtype.itemsize >= 8)


def roots_laguerre(n, mu=False):
    return roots_genlaguerre(n, 0.0, mu)


def roots_jacobi(n, alpha, beta, mu=False):
    n = _root_count(n)
    if any(np.asarray(v).dtype.kind == "c" for v in (alpha, beta)):
        raise _unsupported("beta")
    if alpha <= -1 or beta <= -1:
        raise ValueError("alpha and beta must be greater than -1.")
    if alpha == beta == 0:
        return roots_legendre(n, mu)
    if alpha == beta:
        return roots_gegenbauer(n, alpha + 0.5, mu)
    a, b = float(alpha), float(beta)
    if not _math.isfinite(a + b):
        raise ValueError("array must not contain infs or NaNs")
    if a + b > 1000:
        # (the total mass from its logarithm)
        from _packs.orthogonal_golub_welsch import rule
        r = rule("jacobi", n, a, b)
        return (r.nodes, r.weights) + ((np.float64(r.mass),) if mu else ())
    # Keep scalar subexpressions in their input types until they meet
    # the double k array. In particular, the first diagonal entry uses
    # scalar division, while the remaining denominators start with 2*k.
    ap, bp = alpha + 1, beta + 1
    mass = 2.0 ** (alpha + beta + 1) * _jacobi_beta(ap, bp)
    first = float((beta - alpha) / (2 + alpha + beta))
    num = float(beta * beta - alpha * alpha)
    factor = float(0.5 * (n + alpha + beta + 1))

    def diagonal(k):
        if not k:
            return first
        t = 2 * k + a + b
        return num / (t * (t + 2))

    def offdiag(k):
        t = 2 * k + a + b
        fac = 1 if k == 1 else _math.sqrt(k * (k + a + b) / (t - 1))
        return 2 / t * _math.sqrt((k + a) * (k + b) / (t + 1)) * fac

    return _gauss("roots_jacobi", n, diagonal, offdiag, mass, lambda m, x: _jacobi(m, a, b, x),
                  lambda x, y: factor * _jacobi(n - 1, float(ap), float(bp), x), False, mu, "jacobi", alpha, beta,
                  better=a + b < -1.99)


def roots_gegenbauer(n, alpha, mu=False):
    n = _root_count(n)
    if np.asarray(alpha).dtype.kind == "c":
        raise _unsupported("eval_gegenbauer")
    if alpha < -0.5:
        raise ValueError("alpha must be greater than -0.5.")
    if alpha == -0.5:
        raise NotImplementedError("scipy.special.roots_gegenbauer: singular alpha")
    if not _math.isfinite(alpha):
        raise ValueError("array must not contain infs or NaNs")
    if alpha == 0:
        return roots_chebyt(n, mu)
    a = float(alpha)
    if a > 170:
        # SciPy's expansion of the gamma ratio avoids inf / inf.
        coeff = (0.000207186, -0.00152206, -0.000640869, 0.00488281, 0.0078125, -0.125, 1.0)
        mass = np.float64(_K._poly(float(1.0 / alpha), coeff) * _math.sqrt(_math.pi / a))
    else:
        mass = np.float64(_math.sqrt(_math.pi)) * gamma(alpha + 0.5) / gamma(alpha + 1)
    twice = float(2 * alpha)
    if n > 1 and twice < 0 and a > 0:
        raise ValueError("array must not contain infs or NaNs")
    factor = float(n + 2 * alpha - 1)

    def poly(m, x):
        if not m:
            return 1.0
        if abs(x) < 1e-5:
            # Series at the origin, starting at the constant or linear term.
            k = m % 2
            j = m // 2
            t = 1.0
            for i in range(j):
                t *= -(a + i) / (i + 1)
            if k:
                t *= 2 * x * (a + j)
            p = t
            while j and abs(t) > 1e-20 * abs(p):
                t *= -4 * x * x * j * (a + m - j) / ((k + 1) * (k + 2))
                p += t
                k, j = k + 2, j - 1
            return p
        sign = -1 if x < 0 and m % 2 else 1
        x = abs(x)
        d, p = x - 1, x
        for k in range(1, m):
            d = (2 * (k + a) / (k + 2 * a)) * (x - 1) * p + (k / (k + 2 * a)) * d
            p += d
        scale = 2 * a / m if abs(a) < m * 1e-8 else _binom(m + 2 * a - 1, m)
        return sign * scale * p

    return _gauss("roots_gegenbauer", n, lambda k: 0.0,
                  lambda k: _math.sqrt(k * (k + twice - 1) / (4 * (k + a) * (k + a - 1))),
                  mass, poly, lambda x, y: (-n * x * y + factor * poly(n - 1, x)) / (1 - x * x), True, mu, "gegenbauer", alpha,
                  better=2 * a < -0.99)


def roots_sh_jacobi(n, p1, q1, mu=False):
    if np.asarray(p1).dtype.kind == "c" or np.asarray(q1).dtype.kind == "c":
        if (p1 - q1).real <= -1 or q1.real <= 0:
            raise ValueError("(p - q) must be greater than -1, and q must be greater than 0.")
        raise _unsupported("beta")
    try:
        delta = p1 - q1
    except NotImplementedError:
        raise NotImplementedError("scipy.special.roots_sh_jacobi: parameter difference outside supported range") from None
    if delta <= -1 or q1 <= 0:
        raise ValueError("(p - q) must be greater than -1, and q must be greater than 0.")
    try:
        x, w, mass = roots_jacobi(n, delta, q1 - 1, True)
    except NotImplementedError as exc:
        raise NotImplementedError("scipy.special.roots_sh_jacobi: %s" % exc) from None
    scale = 2.0 ** p1
    result = ((x + 1) / 2, w / float(scale))
    return result + (mass / scale,) if mu else result


def roots_legendre(n, mu=False):
    """Gauss-Legendre nodes and weights on [-1, 1], for any n, each right to the last place or the one before."""
    n = _root_count(n)
    try:
        from _packs.orthogonal_gauss_legendre import rule
        x, w = rule(n)
        return (x, w, 2.0) if mu else (x, w)
    except (ImportError, RuntimeError):
        # (where the kernels' files aren't there: SciPy's way, for n that it can do)
        if n * n > _WORK_MAX:
            raise
    return _gauss("roots_legendre", n, lambda k: 0.0, lambda k: k * _math.sqrt(1 / (4 * k * k - 1)),
                  2.0, _legendre, lambda x, y: (-n * x * y + n * _legendre(n - 1, x)) / (1 - x * x), True, mu, "jacobi")


def roots_sh_legendre(n, mu=False):
    x, w = roots_legendre(n)
    result = ((x + 1) / 2, w / 2)
    return result + (1.0,) if mu else result


def roots_chebyt(n, mu=False):
    n = _root_count(n)
    _admit_work(n * 48, "scipy.special.roots_chebyt")
    angles = np.arange(1 - n, n, 2) / (2 * n)
    x = np.array([_S._sinpi(t) for t in angles.tolist()])
    w = np.full(n, _math.pi / n)
    return (x, w, _math.pi) if mu else (x, w)


def roots_chebyu(n, mu=False):
    n = _root_count(n)
    _admit_work(n * 48, "scipy.special.roots_chebyu")
    t = np.arange(n, 0, -1) * _math.pi / (n + 1)
    x = np.cos(t)
    w = _math.pi * np.sin(t) ** 2 / (n + 1)
    return (x, w, _math.pi / 2) if mu else (x, w)


def roots_chebyc(n, mu=False):
    x, w = roots_chebyt(n)
    return (2 * x, 2 * w, 2 * _math.pi) if mu else (2 * x, 2 * w)


def roots_chebys(n, mu=False):
    x, w = roots_chebyu(n)
    return (2 * x, 2 * w, _math.pi) if mu else (2 * x, 2 * w)


def roots_sh_chebyt(n, mu=False):
    result = roots_chebyt(n, mu)
    return ((result[0] + 1) / 2,) + result[1:]


def roots_sh_chebyu(n, mu=False):
    x, w = roots_chebyu(n)
    result = ((x + 1) / 2, w / 4)
    return result + (np.float64(_math.pi / 8),) if mu else result


# ------------------------------------------------------------------ binomial coefficients, factorials

def _binom(n, k):
    # (xsf's binom: the product for small integer k, the beta function otherwise)
    if n < 0 and (n == -_INF or n == _math.floor(n)):
        return _NAN
    if _math.isinf(k):
        return 0.0 if k < 0 else _NAN
    kx = _math.floor(k)
    if n == _INF and k == kx:
        return 0.0 if k < 0 else 1.0 if k == 0 else _INF
    if k == kx and (abs(n) > 1e-8 or n == 0):
        nx = _math.floor(n)
        if nx == n and kx > nx / 2 and nx > 0:
            kx = nx - kx
        if 0 <= kx < 20:
            num = 1.0
            den = 1.0
            for i in range(1, 1 + int(kx)):
                num *= i + n - kx
                den *= i
                if abs(num) > 1e50:
                    num /= den
                    den = 1.0
            return num / den
    if n >= 1e10 * k and k > 0:
        return _math.exp(-float(_S.betaln(1 + n - k, 1 + k)) - _math.log(n + 1))
    if k > 1e8 * abs(n):
        try:
            num = _gamma_real(1 + n) / abs(k) + _gamma_real(1 + n) * n / (2 * k * k)
            num /= _math.pi * abs(k) ** n
        except OverflowError:
            if n > 0:
                return 0.0  # (|binom(n, k)| < (n / |k|)^n, and |k|^n is past every double)
            raise
        if k > 0:
            kx = _math.floor(k)
            if kx == k:
                dk = k - kx
                sgn = 1 if int(kx) % 2 == 0 else -1
            else:
                dk = k
                sgn = 1
            return num * _math.sin((dk - n) * _math.pi) * sgn
        kx = _math.floor(k)
        if kx == k:
            return 0.0
        return num * _math.sin(k * _math.pi)
    b = _beta(1 + n - k, 1 + k)
    if b == 0:  # (below the doubles, so the value is past them)
        return _math.copysign(_INF, _math.copysign(n + 1, n + 1) * _math.copysign(1.0, b))
    return 1 / (n + 1) / b


# A value of these functions for whole arguments is an integer, computed exactly here and rounded once.  Any other value
# is the kernel's (engine/algo-combinatorial-combinatorial-float), rounded once too, and so are the whole ones of long arrays:
# the same numbers, sooner.  Without the kernel (no connection) SciPy's formulas remain for what isn't whole.
_BINOM, _REPETITION, _PERM, _MULTIFACTORIAL, _EXTENDED = range(5)


def _kernel(function, x, y):
    side = _sys.modules.get("_packs.combinatorial_combinatorial_float")
    if side is None:
        from _packs import combinatorial_combinatorial_float as side
    return side.values(function, x, y)


def _by_value(function, x, y, kind, exact, formula):
    """the values for float64 arrays x and y (one row each), in the type `kind`: exact(n, k) for whole numbers,
    formula(n, k) for others without a kernel"""
    pairs = None
    # (so many whole values take Python as long as the kernel, which has to be loaded once)
    if x.size <= (100 if "_packs.combinatorial_combinatorial_float" in _sys.modules else 2000):
        pairs = list(zip(x.tolist(), y.tolist()))
        if all([n.is_integer() and k.is_integer() for n, k in pairs]):
            return np.array([exact(int(n), int(k)) for n, k in pairs], dtype=kind)
    try:
        v = _kernel(function, x, y)
        return v if kind == "d" else v.astype(kind)
    except (ImportError, RuntimeError):
        return np.array([exact(int(n), int(k)) if n.is_integer() and k.is_integer() else formula(n, k)
                         for n, k in pairs or zip(x.tolist(), y.tolist())], dtype=kind)


def _rounded(n):
    try:
        return float(n)
    except OverflowError:
        return _INF


def _binom_whole(n, k):
    if n < 0:
        return _NAN
    if k < 0 or k > n:
        return 0.0
    j = min(k, n - k)
    # (at least (n / j)^j, so past the doubles: not computed)
    if j >= 1024 or j * (n.bit_length() - 1 - j.bit_length()) >= 1024:
        return _INF
    return _rounded(_math.comb(n, j))


def _repetition_whole(n, k):
    return _binom_whole(n + k - 1, k)


def _perm_whole(n, k):
    return 0.0 if not 0 <= k <= n else _INF if k > 170 else _rounded(_math.perm(n, k))


def _multifactorial_whole(n, k):
    """n (n - k) (n - 2 k) ... over the positive factors; 0 for n < 0"""
    if n <= 0:
        return float(n == 0)
    if (n - 1) // k >= 170:
        return _INF  # (at least 171!)
    return _rounded(_math.prod(range(n, 0, -k)))


_binom_formula = _guard("binom", _binom)


def _binom_values(n, k, kind):
    if n.size <= 30:  # (whole numbers, few: at once)
        pairs = list(zip(n.tolist(), k.tolist()))
        if all([x.is_integer() and y.is_integer() for x, y in pairs]):
            v = [_binom_whole(int(x), int(y)) for x, y in pairs]
            if 0.0 not in v:
                return np.array(v, dtype=kind)
    v = _by_value(_BINOM, n, k, kind, _binom_whole, _binom_formula)
    if n.size <= 30 and 0.0 not in v.tolist() and all([_math.isfinite(x) and _math.isfinite(y) for x, y in pairs]):
        return v
    # (at an infinite argument SciPy's value, and a zero with SciPy's sign)
    endless = ~(np.isfinite(n) & np.isfinite(k))
    for i in np.flatnonzero(endless | (v == 0)).tolist():
        try:
            old = _binom_formula(float(n[i]), float(k[i]))
        except NotImplementedError:  # (at some infinite ones, where v is the limit)
            continue
        if endless[i] or old == 0:
            v[i] = old
    return v


def _binom_every(c, arrays, b):
    return _binom_values(*[x.astype("d").ravel() for x in b], c)


binom = _ufunc("binom", 2, _binom_formula, every=_binom_every)


def _binom_value(n, k):
    if n.is_integer() and k.is_integer():
        return _binom_whole(int(n), int(k))
    return _by_value(_BINOM, np.array([n]), np.array([k]), "d", _binom_whole, _binom_formula)[0]


def _count(function, loop, N, k, exact, formula):
    """comb or perm of arrays: in the type `loop` has, a NumPy scalar for two numbers"""
    n, k = np.broadcast_arrays(N, k)
    return _by_value(function, n.astype("d").ravel(), k.astype("d").ravel(), loop, exact, formula).reshape(n.shape)[()]


# (the exact integer-order product's size, in bits of its numerator, run where it is at most this: about 50 ms)
_POCH_EXACT_BITS = 2 ** 22


def _poch_exact(a, m):
    """(a)_m for an integer m != 0, as the exact product of the double a's factors, rounded once (correctly
    rounded); None where a factor is 0 (Cephes's steps decide those) or the product is past _POCH_EXACT_BITS"""
    n, d = a.as_integer_ratio()
    s = d.bit_length() - 1
    k = int(abs(m))
    if k * (max(n.bit_length(), 1) + s + k.bit_length() + 2) > _POCH_EXACT_BITS:
        return None
    # (a + i = (n + i 2^s) / 2^s: the numerators' product by halves, so its cost is a few products of its size)
    fs = [n + i * d for i in range(k)] if m > 0 else [n - i * d for i in range(1, k + 1)]
    if any(f == 0 for f in fs):
        return None

    def prod(lo, hi):
        if hi - lo <= 8:
            r = 1
            for f in fs[lo:hi]:
                r *= f
            return r
        mid = (lo + hi) // 2
        return prod(lo, mid) * prod(mid, hi)

    P = prod(0, k)
    try:
        return P / (1 << (s * k)) if m > 0 else (1 << (s * k)) / P
    except OverflowError:
        return _INF if P > 0 else -_INF


def _poch(a, m):
    # (an integer order: the exact product of the double a's factors, correctly rounded, where it is cheap
    # (_poch_exact); past that, at a zero factor, or with an infinite a or m, Cephes's steps (_poch_cephes), as
    # SciPy's. Any other order: _special's poch_frac)
    if m == 0:
        return 1.0
    if m == -_INF:
        # (1/((a - 1) (a - 2) ...) from a zero of 1/Gamma; SciPy's nan elsewhere)
        return 0.0 if _math.isfinite(a) and _is_nonpos_int(a) else _NAN
    if a == -_INF and m == _INF:
        return _NAN
    if a == _INF and m < 0:
        return 0.0  # (the limit, 1 / ((a - 1) ... (a + m)))
    if _math.isinf(m) or _math.isinf(a) or m == _math.floor(m):
        if _math.isfinite(a) and _math.isfinite(m) and abs(m) < 1e9:
            v = _poch_exact(a, m)
            if v is not None:
                return v
        if _math.isfinite(a) and _math.isfinite(m) and _is_nonpos_int(a) and a + m > 0:
            return 0.0  # (0 is among the factors a, a + 1, ..., a + m - 1)
        if m < 0 < a and a == _math.floor(a) and _math.isfinite(m) and a + m <= 0:
            return _INF  # (0 is among the divisors a - 1, ..., a + m, as SciPy's)
        if m == -_INF and _is_nonpos_int(a):
            return 0.0  # (1 / ((a - 1) (a - 2) ...), as SciPy's)
        return _poch_cephes(a, m)
    if _is_nonpos_int(a):
        return 0.0  # (1/Gamma(a) is 0, and a + m is no pole, m being no integer)
    s, e = _S._two_sum(a, m)
    if e == 0 and _is_nonpos_int(s):
        return _INF
    return _S.poch_frac(a, m)  # (finite where a + m only rounds to a pole)


def _poch_cephes(a, m):
    # (Pochhammer's (a)_m = Gamma(a + m) / Gamma(a) for an integer m, by Cephes's (SciPy's) steps: m brought to 0 by
    # the recurrences (a)_m = (a + m - 1) (a)_(m-1) and (a)_m = (a)_(m+1) / (a + m); so an integer m of any size is a
    # finite product where one is. The product is kept as a mantissa and a binary exponent, so it never overflows
    # on the way to a finite value (SciPy's, unscaled, does); it stops, as Cephes's does, at a zero or a factor
    # that isn't finite, or once its exponent is past any double even after the at most two factors below 1 in
    # magnitude still ahead)
    r, e = 1.0, 0
    while m >= 1.0:
        if a + m == 1:
            break
        m -= 1.0
        r, k = _math.frexp(r * (a + m))
        e += k
        if r == 0 or not _math.isfinite(r) or abs(e) > 4400:
            break
    while m <= -1.0:
        if a + m == 0:
            break
        r, k = _math.frexp(r / (a + m))
        e += k
        m += 1.0
        if r == 0 or not _math.isfinite(r) or abs(e) > 4400:
            break
    if m == 0:
        return _scaled(r, e, 0.0)
    if r != 0 and _math.isfinite(r) and abs(e) > 4400:
        # (the product is past every double, as Cephes's overflowed or underflowed r: its signed inf or 0 times
        # the rest's sign (nan where the rest is 0 against inf))
        f = (0.0 if _nonpos(a + m) else _gamma_sign(a + m)) * (0.0 if _nonpos(a) else _gamma_sign(a))
        if f == 0:
            return _NAN if e > 0 else 0.0
        return _math.copysign(_INF if e > 0 else 0.0, r * f)
    # (from here Cephes's tail; a zero or non-finite r (a stop at a zero, or an infinite a or m) in its own IEEE
    # arithmetic: poch(1, -inf) is -0 times inf, nan, as SciPy's)
    plain = r == 0 or not _math.isfinite(r)
    if a > 1e4 and abs(m) <= 1:
        ser = _poch_series(a, m)
        if plain:
            return r * _math.ldexp(1.0, e) * a ** m * ser if r == r else _NAN
        return _scaled(r * ser, e, m * _math.log(a), _pow_or_none(a, m))
    if _nonpos(a + m) and not _nonpos(a) and a + m != m:
        return _INF
    if not _nonpos(a + m) and _nonpos(a):
        return 0.0

    # (Cephes's lgam (inf at a pole) and gammasgn (0 at a pole): a pole gives the IEEE inf or nan)
    def lg(x):
        return _INF if _nonpos(x) else _math.lgamma(x)

    def sg(x):
        return 0.0 if _nonpos(x) else _gamma_sign(x)

    d = lg(a + m) - lg(a)
    if plain:
        return r * (_NAN if d != d else _INF if d > 709.0 else _math.exp(d)) * sg(a + m) * sg(a)
    return _scaled(r * sg(a + m) * sg(a), e, d)


def _nonpos(x):
    # (Cephes's is_nonpos_int: -inf is one, as floor(-inf) == -inf in C; nan is not)
    return x <= 0 and (x == -_INF or x == _math.floor(x))


def _poch_series(a, m):
    # (Cephes's asymptotic (a)_m / a^m for a > 1e4 and |m| <= 1)
    return (1 + m * (m - 1) / (2 * a) + m * (m - 1) * (m - 2) * (3 * m - 1) / (24 * a * a)
            + m * m * (m - 1) * (m - 1) * (m - 2) * (m - 3) / (48 * a * a * a))


def _pow_or_none(a, m):
    try:
        return a ** m
    except OverflowError:
        return None


_LN2_HI = 6.93147180369123816490e-01  # (fdlibm's split of log 2: k _LN2_HI is exact for |k| < 2^20)
_LN2_LO = 1.90821492927058770002e-10
_MIN_NORMAL = 2.2250738585072014e-308


def _scaled(r, e, d, plain=None):
    """r 2^e times exp(d) (or times plain, the same factor as a double), r a double, e an integer, d its
    log-magnitude: Cephes's own product where every part of it is a normal double, the same bits; otherwise
    exp(d)'s fraction (d reduced by k log 2 in fdlibm's two parts) times r, then the power of 2, so neither an
    overflow nor a subnormal factor on the way spoils a value the doubles hold"""
    if d != d:
        return _NAN
    try:
        R = _math.ldexp(r, e)
        f = plain if plain is not None else _math.exp(d)
        v = R * f
        if r == 0 or f == 0:
            return v
        if all(_math.isfinite(t) and abs(t) >= _MIN_NORMAL for t in (R, f, v)):
            return v
    except OverflowError:
        pass
    if d == _INF or d == -_INF:
        return r * _math.exp(d) if r == r else _NAN
    k = int(_math.floor(d / _math.log(2.0)))
    v = r * _math.exp((d - k * _LN2_HI) - k * _LN2_LO)
    try:
        return _math.ldexp(v, e + k)
    except OverflowError:
        return _math.copysign(_INF, v)


_poch_real = _guard("poch", _poch)
poch = _ufunc("poch", 2, lambda a, m: 1.0 if m == 0 else _poch_real(a, m))  # (1 at m = 0 for a NaN a too)


def _comb_int(n, k):
    n, k = int(n), int(k)
    if k < 0 or n < 0 or k > n:
        return 0
    return _math.comb(n, k)


def comb(N, k, *, exact=False, repetition=False):
    """comb(N, k, *, exact=False, repetition=False): the number of
    combinations of N things taken k at a time, as SciPy's."""
    if repetition:
        if exact:
            if k == 0 and int(N) == N and N >= 0:
                return 1
        else:
            k, N = np.asarray(k), np.asarray(N)
            cond = (k == 0) & (N >= 0)
            # (0 for integers with a negative one, as with exact=True. binom
            # is nan at some of them. A fractional N has its own value.)
            zero = ((N < 0) | (k < 0)) & (N == np.floor(N)) & (k == np.floor(k)) & np.isfinite(N) & np.isfinite(k)
            # (N + k - 1 for its type alone: the kernel takes N and k, so nothing is rounded or overflows)
            kind = _loop("binom", (N.ravel()[:0] + k.ravel()[:0] - 1, k), False)[0]
            vals = _count(_REPETITION, kind, N, k, _repetition_whole, lambda n, m: binom._real(n + m - 1, m))
            if isinstance(vals, np.ndarray):
                vals[cond] = 1.0
                vals[zero] = 0.0
            elif zero:
                vals = vals.dtype.type(0.0)
            elif cond:
                vals = vals.dtype.type(1.0)
            return vals
        return comb(N + k - 1, k, exact=exact)
    if exact:
        if int(N) == N and int(k) == k:
            return _comb_int(N, k)
        raise ValueError("Non-integer `N` and `k` with `exact=True` is not supported.")
    k, N = np.asarray(k), np.asarray(N)
    cond = (k <= N) & (N >= 0) & (k >= 0)
    kind = _loop("binom", (N, k), False)[0]
    if not isinstance(cond, np.ndarray):
        return np.dtype(kind).type(_binom_value(float(N), float(k))) if cond else np.float64(0)
    vals = _count(_BINOM, kind, np.where(cond, N, 0), np.where(cond, k, 0), _binom_whole, _binom_formula)
    if isinstance(vals, np.ndarray):
        vals[~cond] = 0
    elif not cond:
        vals = np.float64(0)
    return vals


def perm(N, k, exact=False):
    """perm(N, k, exact=False): the number of permutations of N things taken
    k at a time, as SciPy's."""
    if exact:
        N = np.squeeze(N)[()]
        k = np.squeeze(k)[()]
        if not (np.isscalar(N) and np.isscalar(k)):
            raise ValueError("`N` and `k` must be scalar integers with `exact=True`.")
        floor_N, floor_k = int(N), int(k)
        if not (floor_N == N and floor_k == k):
            raise ValueError("Non-integer `N` and `k` with `exact=True` is not supported.")
        if (k > N) or (N < 0) or (k < 0):
            return 0
        return _math.perm(floor_N, floor_k)
    k, N = np.asarray(k), np.asarray(N)
    cond = (k <= N) & (N >= 0) & (k >= 0)
    kind = _loop("poch", (N.ravel()[:0] - k.ravel()[:0] + 1, k), False)[0]
    vals = _count(_PERM, kind, N, k, _perm_whole, lambda n, m: poch._real(n - m + 1, m))
    if isinstance(vals, np.ndarray):
        vals[~cond] = 0
    elif not cond:
        vals = np.float64(0)
    return vals


def _kind(dtype):
    """'i', 'f' or 'c', the letters of a number's type; anything else, bool too, isn't one here"""
    k = np.dtype(dtype).kind
    return "i" if k in "iu" else k if k in "fc" else ""


def _scalar_kind(x):
    if isinstance(x, np.generic):
        return _kind(x.dtype)
    return {int: "i", float: "f", complex: "c"}.get(type(x), "")


def _multifactorial_exact(n, k):
    """n!, n!! ... of an array of integers as integers: int64, or Python's where they pass it (as SciPy, for k > 9 too)"""
    values = n.ravel().tolist()
    distinct = set(values)
    known, last = {}, {}
    if k == 1 and max(distinct) < 200:  # (sooner one by one)
        known, distinct = {v: _math.factorial(v) if v > 0 else int(v == 0) for v in distinct}, ()
    for v in sorted(distinct):
        if v < 2:
            known[v] = int(v >= 0)
            continue
        # (from the value before it that is a multiple of k below)
        lane = v % k
        before, p = last.get(lane, (lane, max(lane, 1)))
        p *= _math.prod(range(before + k, v + 1, k))
        known[v], last[lane] = p, (v, p)
    large = k > 9 or max(known.values()) > 2 ** 63 - 1
    return np.array([known[v] for v in values], dtype=object if large else np.int64).reshape(n.shape)


_FACTORIALS = []


def _factorials(x):
    """x! for whole numbers x, in int64 or float64; 0 below 0"""
    if not _FACTORIALS:
        _FACTORIALS.append(np.array([0.0] + [float(_math.factorial(i)) for i in range(171)] + [_INF]))
    return _FACTORIALS[0][(np.maximum(np.minimum(x, 171), -1) + 1).astype(np.int64)]


def _factorial(x):
    """gamma(x + 1) for a float x, 0 below 0"""
    return float(_multifactorial_whole(int(x), 1)) if x.is_integer() else 0.0 if x < 0 else gamma._real(x + 1.0)


def _multifactorial(n, k):
    """n!, n!! ... for an array of real numbers (whole ones for k > 1), 0 below 0: float64"""
    whole = n.dtype.kind in "iu"
    if k == 1:
        if whole:
            # (171 is beyond an int8)
            n = n if n.dtype.itemsize == 1 else np.minimum(n, 171)
            return np.asarray(_factorials(n.astype(np.int64))).reshape(n.shape)
        x = n.astype(np.float64)
        if x.size <= 30:  # (sooner one by one)
            return np.array([_factorial(v) for v in x.ravel().tolist()], dtype=np.float64).reshape(n.shape)
        rest = x != np.floor(x)
        if rest.all():
            v = gamma(x + 1.0)
            v[x < 0] = 0.0
            return v
        v = np.asarray(gamma(x + 1.0) if rest.any() else x)
        v = np.where(rest, np.where(x < 0, 0.0, v), _factorials(np.where(rest, 0.0, x)))
        return v.reshape(n.shape)
    flat = n.ravel()
    if k > 2 ** 53 or flat.max() > 2 ** 53:
        # (not all of them are doubles)
        return np.array([_multifactorial_whole(v, k) for v in flat.tolist()], dtype=np.float64).reshape(n.shape)
    x = flat.astype(np.float64)
    return _by_value(_MULTIFACTORIAL, x, np.full(x.size, float(k)), "d", _multifactorial_whole, None).reshape(n.shape)


def _multifactorial_extended(n, k, scalar):
    """k^((n - 1) / k) gamma(n / k + 1) / gamma(1 / k + 1), SciPy's extension of the multifactorial, for an array"""
    def gamma1(x):
        r = np.asarray(gamma(x + 1))
        return r if r.dtype.kind == "c" else np.where(x == -1, r.dtype.type(_NAN), r)

    if k == 1:
        r = gamma1(n)
        if r.dtype.kind != "c":
            whole = (n >= 0) & (n == np.floor(n))
            r = np.where(whole, _factorials(np.where(whole, n, 0.0).astype(np.float64)), r).astype(r.dtype)
        return r
    if n.dtype.kind == "c" or isinstance(k, (complex, np.complexfloating)) or k < 0:
        z = n / k
        cplx = complex if k.imag or k.real < 0 else None
        with np.errstate(all="ignore"):
            low = 1 / k + 1
            pole = not low.imag and _is_nonpos_int(low.real)
            scale = (0.0 if pole else 1 / gamma(low)) / np.power(k, 1 / k, dtype=cplx)
            return np.power(k, z, dtype=cplx) * gamma1(z) * scale
    x = n.ravel()
    kind = np.float64 if scalar and not isinstance(k, np.float32) else (x[:0] / k).dtype
    return _kernel(_EXTENDED, x.astype(np.float64), np.full(x.size, float(k))).astype(kind).reshape(n.shape)


def _factorialx(name, n, k, exact, extend):
    """factorial, factorial2 and factorialk: SciPy's checks, messages and types"""
    if extend not in ("zero", "complex"):
        raise ValueError(f"argument `extend` must be either 'zero' or 'complex', received: {extend}")
    if exact and extend == "complex":
        raise ValueError("Incompatible options: `exact=True` and `extend='complex'`")
    unsupported = "Unsupported data type for {} in {}: {}\nPermitted data types are integers"
    unsupported += (" and floating point numbers, as well as complex numbers if `extend='complex' is passed." if name == "factorial" else
                    ", as well as floating point numbers and complex numbers if `extend='complex' is passed.")
    opt_in = ("In order to use non-integer arguments, you must opt into this by passing `extend='complex'`. Note that this "
              "changes the result for all negative arguments (which by default return 0).")
    if name == "factorial2":
        opt_in += (" Additionally, it will rescale the values of the double factorial at even integers by a factor of "
                   "sqrt(2/pi).")
    elif name == "factorialk":
        opt_in += " Additionally, it will perturb the values of the multifactorial at most positive integers `n`."
        kind = _scalar_kind(k)
        if not kind:
            raise ValueError(unsupported.format("`k`", name, type(k)))
        if kind != "i" and extend != "complex":
            raise ValueError(opt_in)
        if extend == "zero" and k < 1:
            raise ValueError(f"For `extend='zero'`, k must be a positive integer, received: {k}")
        if k == 0:
            raise ValueError("Parameter k cannot be zero!")
        if kind == "i":
            k = int(k)
    needs_complex = "c" if name == "factorial" else "fc"
    integers_only = "`exact=True` only supports integers, cannot use data type {}"

    if np.ndim(n) == 0 and not isinstance(n, np.ndarray):
        kind = _scalar_kind(n)
        if not kind and n is not None:
            raise ValueError(unsupported.format("`n`", name, type(n)))
        if kind and kind in needs_complex and extend != "complex":
            raise ValueError(opt_in)
        if n is None or n != n:
            return np.complex128(complex(_NAN, _NAN)) if kind == "c" else np.float64(_NAN)
        if extend == "zero" and n < 0:
            return 0 if exact else np.float64(0)
        if n == 0 or n == 1:
            return 1 if exact else np.float64(1)
        if exact:
            if kind != "i":
                raise ValueError(integers_only.format(type(n)))
            return _math.factorial(int(n)) if k == 1 else _math.prod(range(int(n), 0, -k))
        if extend == "complex":
            return _multifactorial_extended(np.asarray(n if kind != "i" else float(n) if type(n) is int else n), k, True)[()]
        v = _multifactorial_whole(int(n), k) if kind == "i" else _factorial(float(n))
        # (the type gamma(n + 1) has)
        small = k == 1 and isinstance(n, np.generic) and _loop("gamma", (np.zeros(1, n.dtype) + 1,), False)[0] == "f"
        return np.float32(v) if small else np.float64(v)

    n = np.asarray(n)
    kind = _kind(n.dtype)
    if not kind:
        raise ValueError(unsupported.format("`n`", name, n.dtype))
    if kind in needs_complex and extend != "complex":
        raise ValueError(opt_in)
    if exact and kind == "f":
        raise ValueError(integers_only.format(n.dtype))
    if n.size == 0:
        return n
    if exact:
        return _multifactorial_exact(n, k)
    return np.asarray(_multifactorial(n, k) if extend == "zero" else _multifactorial_extended(n, k, False))


def factorial(n, exact=False, extend="zero"):
    """factorial(n, exact=False, extend='zero'): n!, as SciPy's: gamma(n + 1) for real n and 0 for negative n; with
    extend='complex' gamma(n + 1) for negative and complex n too; with exact, Python ints for integer n."""
    return _factorialx("factorial", n, 1, exact, extend)


def factorial2(n, exact=False, extend="zero"):
    """factorial2(n, exact=False, extend='zero'): the double factorial n (n - 2) (n - 4) ... of integers, as SciPy's; with
    extend='complex' its extension to real and complex n, which differs at even n by the factor sqrt(2 / pi).
    A real value is the exact one rounded once."""
    return _factorialx("factorial2", n, 2, exact, extend)


def factorialk(n, k, exact=False, extend="zero"):
    """factorialk(n, k, exact=False, extend='zero'): the multifactorial n (n - k) (n - 2 k) ... of integers, as SciPy's; with
    extend='complex' its extension to real and complex n and k, which differs from it unless n % k is 1.
    A real value is the exact one rounded once.  A real k below 2**-20 is not supported."""
    return _factorialx("factorialk", n, k, exact, extend)


def stirling2(N, K, *, exact=False):
    """stirling2(N, K, *, exact=False): the Stirling numbers of the second kind, the partitions of N things into K blocks.
    With exact Python ints, else the integers rounded once (SciPy approximates them for N > 50)."""
    from _packs import combinatorial_combinatorial_float
    return combinatorial_combinatorial_float.stirling2(N, K, exact)


def bernoulli(n):
    """bernoulli(n): the Bernoulli numbers B0 to Bn, B1 = -1/2."""
    from _packs import combinatorial_combinatorial_float
    return combinatorial_combinatorial_float.sequence(0, n)


def euler(n):
    """euler(n): the Euler numbers E0 to En."""
    from _packs import combinatorial_combinatorial_float
    return combinatorial_combinatorial_float.sequence(1, n)


# ------------------------------------------------------------------ elementary functions

def _xlogy(x, y):
    # (SciPy's: 0 where x is 0 and y is not NaN, else x log(y) with C's log, -inf at 0 and NaN below it; so a NaN
    # x stays NaN)
    if x == 0 and y == y:
        return 0.0
    if y == 0:
        return x * -_INF
    if y < 0:
        return _NAN
    return x * _math.log(y)


def _xlog1py(x, y):
    if x == 0 and y == y:
        return 0.0
    if y == -1:
        return x * -_INF
    if y < -1:
        return _NAN
    return x * _math.log1p(y)


def _c99_log(w):
    # (C99's clog: at 0, -inf + i atan2(imag, real), so -inf + 0j, or -inf + pi j for a real -0)
    if w == 0:
        return complex(-_INF, _math.atan2(w.imag, w.real))
    return _cmath.log(w)


def _cmul_plain(x, w):
    # (the plain complex product SciPy's loops use, (a c - b d) + (a d + b c) i: (1+0j)(-inf+0j) is -inf+nanj)
    return complex(x.real * w.real - x.imag * w.imag, x.real * w.imag + x.imag * w.real)


def _misc(name):
    # (a kernel's: engine/algo-zeta-misc-elementary, loaded at the first call)
    def loop(c, *arrays):
        from _packs import zeta_misc_elementary as side
        return side.values(name, arrays, np.broadcast_shapes(*[a.shape for a in arrays]), c)
    return loop


# (from this many values on the kernel is quicker than the loop here, its loading included)
_MISC_FROM = 100000


def _misc_large(name):
    loop = _misc(name)

    def large(c, *arrays):
        return loop(c, *arrays) if _math.prod(np.broadcast_shapes(*[a.shape for a in arrays])) >= _MISC_FROM else None
    return large


xlogy = _ufunc("xlogy", 2, _xlogy, lambda x, y: 0j if (x == 0 and y == y) else _cmul_plain(x, _c99_log(y)),
               pack=_misc_large("xlogy"))
xlog1py = _ufunc("xlog1py", 2, _xlog1py, lambda x, y: 0j if (x == 0 and y == y) else _cmul_plain(x, _clog1p(y)),
                 pack=_misc_large("xlog1py"))


def _expit(x):
    # (xsf's expit, 1 / (1 + exp(-x)), wherever exp(-x) is finite, so SciPy's values to the last bit; below about
    # -709.78, where xsf's 1 / inf is 0, exp(x) / (1 + exp(x)) = exp(x) to the last bit: the subnormal tail down to
    # -745.13, which SciPy flushes to 0 (correctness over cloning))
    try:
        e = _math.exp(-x)
    except OverflowError:
        return _math.exp(x)
    return 1.0 / (1.0 + e)


def _logit(p):
    # (xsf's logit: log(p / (1 - p)) away from 1/2, and log1p(s) - log1p(-s), s = 2 (p - 1/2), on [0.3, 0.65],
    # where the quotient's rounding would cost the result's low bits)
    if p != p or p < 0 or p > 1:
        # (at +-inf, xsf's inf / -inf is x86's default NaN, whose sign bit is set)
        return -_NAN if p in (_INF, -_INF) else _NAN
    if p < 0.3 or p > 0.65:
        if p == 0:
            return -_INF
        if p == 1:
            return _INF
        return _math.log(p / (1 - p))
    s = 2 * (p - 0.5)
    return _math.log1p(s) - _math.log1p(-s)


def _log_expit(x):
    if x < 0:
        return x - _math.log1p(_math.exp(x))
    return -_math.log1p(_math.exp(-x))


def _expit_nans(x, r):
    # (a NaN x: xsf's exp(-x) carries -x's NaN through, quieted, so SciPy's NaN is x's payload with its sign bit
    # flipped and its quiet bit set. Done on the bytes: a NaN carried as a JavaScript number may lose its sign or
    # payload)
    x = x.astype(r.dtype)
    nans = np.flatnonzero(np.isnan(x)).tolist()
    if not nans:
        return r
    w = r.dtype.itemsize
    q = 0x08 if w == 8 else 0x40
    xb = x.tobytes()
    rb = r.tobytes()
    # (the result as one join of its pieces: a slice assignment into a bytearray here copies the whole buffer)
    parts = []
    j = 0
    for i in nans:
        b = bytearray(xb[i * w:(i + 1) * w])
        b[w - 1] ^= 0x80
        b[w - 2] |= q
        parts.append(rb[j * w:i * w])
        parts.append(bytes(b))
        j = i + 1
    parts.append(rb[j * w:])
    # (a copy: frombuffer's array is read-only, a ufunc's result is not)
    return np.frombuffer(b"".join(parts), dtype=r.dtype).reshape(r.shape).copy()


expit = _ufunc("expit", 1, _guard("expit", _expit), finish=_expit_nans)
logit = _ufunc("logit", 1, _guard("logit", _logit))
log_expit = _ufunc("log_expit", 1, _guard("log_expit", _log_expit))


def _entr(x):
    if x > 0:
        return -x * _math.log(x) if x != _INF else -_INF
    if x == 0:
        return 0.0
    return -_INF


_DBL_MIN = 2.2250738585072014e-308


def _log_ratio(r):
    # (C's log of x / y, which may have underflowed to 0 or overflowed)
    return -_INF if r == 0 else (_INF if r == _INF else _math.log(r))


def _rel_entr(x, y):
    # (SciPy 1.18's rel_entr: log1p when x and y are close, the logarithm
    # of the ratio where it neither underflows, overflows nor is subnormal,
    # else the difference of the logarithms)
    if x > 0 and y > 0:
        ratio = x / y
        if 0.5 < ratio < 2:
            return x * _math.log1p((x - y) / y)
        if _DBL_MIN < ratio < _INF:
            return x * _math.log(ratio)
        return x * (_math.log(x) - _math.log(y))
    if x == 0 and y >= 0:
        return 0.0
    return _INF


def _kl_div(x, y):
    # (SciPy's kl_div: x log(x / y) - x + y as written, the ratio's
    # underflow giving -inf and its overflow inf)
    if x > 0 and y > 0:
        return x * _log_ratio(x / y) - x + y
    if x == 0 and y >= 0:
        return y
    return _INF


entr = _ufunc("entr", 1, _guard("entr", _entr))
rel_entr = _ufunc("rel_entr", 2, _guard("rel_entr", _rel_entr))
kl_div = _ufunc("kl_div", 2, _guard("kl_div", _kl_div))
exp10 = _ufunc("exp10", 1, _guard("exp10", lambda x: 10.0 ** x, pole=lambda x: _INF))
exp2 = _ufunc("exp2", 1, _guard("exp2", lambda x: 2.0 ** x, pole=lambda x: _INF))
_COSCOF = (4.7377507964246204691685e-14, -1.1470284843425359765671e-11, 2.0876754287081521758361e-9,
           -2.7557319214999787979814e-7, 2.4801587301570552304991e-5, -1.3888888888888872993737e-3,
           4.1666666666666666609054e-2)


def _cosm1(x):
    # (cos(x) - 1 without its cancellation near 0: Cephes's cosm1, unity.c,
    # as SciPy's cexpm1 uses it; +0 at 0)
    if x < -0.7853981633974483 or x > 0.7853981633974483:
        return _math.cos(x) - 1.0
    xx = x * x
    p = 0.0
    for c in _COSCOF:
        p = p * xx + c
    return -0.5 * xx + xx * xx * p


def _c_expm1(x):
    # (C's expm1: inf where it overflows; Python's raises)
    try:
        return _math.expm1(x)
    except OverflowError:
        return _INF


def _hypot(a, b):
    # (|a + bi| without overflow or underflow in the squares)
    a, b = abs(a), abs(b)
    if a < b:
        a, b = b, a
    if a == 0 or a == _INF:
        return a
    r = b / a
    return a * _math.sqrt(1.0 + r * r)


_LN2 = 0.6931471805599453
_CM_LARGE = 4.4942328371557893e+307   # (CPython's CM_LARGE_DOUBLE, DBL_MAX / 4)


def _clog(x, y):
    # (log(x + yi) for finite x, y, as CPython's c_log: scaled where |z|
    # would overflow, log1p of |z|^2 - 1 where |z| is near 1)
    ax, ay = abs(x), abs(y)
    if ax > _CM_LARGE or ay > _CM_LARGE:
        re = _math.log(_hypot(ax / 2.0, ay / 2.0)) + _LN2
    else:
        h = _hypot(ax, ay)
        if h == 0:
            re = -_INF
        elif 0.71 <= h <= 1.73:
            am, an = (ax, ay) if ax > ay else (ay, ax)
            re = _math.log1p((am - 1) * (am + 1) + an * an) / 2.0
        else:
            re = _math.log(h)
    return complex(re, _math.atan2(y, x))


def _cexpm1(z):
    # (SciPy's cexpm1, _cunity.pxd: exp(z) - 1 by its real and imaginary
    # parts, each without cancellation near 0)
    zr, zi = z.real, z.imag
    if not (_math.isfinite(zr) and _math.isfinite(zi)):
        try:
            return _cmath.exp(z) - 1.0
        except ValueError:
            # (C99's cexp where Python's raises: an infinite imaginary part)
            if zr == _INF:
                return complex(_INF, _NAN)
            if zr == -_INF:
                return complex(-1.0, 0.0)
            return complex(_NAN, _NAN)
    if zr <= -40:
        x = -1.0
    else:
        ezr = _c_expm1(zr)
        x = ezr * _math.cos(zi) + _cosm1(zi)
    if zr > -1.0:
        y = (ezr + 1.0) * _math.sin(zi)
    else:
        y = _math.exp(zr) * _math.sin(zi)
    return complex(x, y)


def _clog1p(z):
    # (SciPy's clog1p, _cunity.pxd: log(1 + z) without the cancellation of
    # 1 + z near 0; where SciPy uses double-double arithmetic for
    # 2 Re z + |z|^2, it is computed exactly here and rounded once)
    zr, zi = z.real, z.imag
    if not (_math.isfinite(zr) and _math.isfinite(zi)):
        return _cmath.log(z + 1.0)
    if zi == 0.0 and zr >= -1.0:
        return complex(-_INF if zr == -1.0 else _math.log1p(zr), 0.0)
    # (|z| < 0.707 needs both parts below it, so |z| can't overflow there;
    # elsewhere log(1 + z) is taken without forming |1 + z|'s square)
    az = _hypot(zr, zi) if abs(zr) < 0.707 and abs(zi) < 0.707 else 1.0
    if az < 0.707:
        azi = abs(zi)
        if zr < 0 and abs(-zr - azi * azi / 2) / (-zr) < 0.5:
            from fractions import Fraction as _F
            fr, fi = _F(zr), _F(zi)
            x = 0.5 * _math.log1p(float(2 * fr + fr * fr + fi * fi))
        else:
            x = 0.5 * _math.log1p(az * (az + 2 * zr / az))
        return complex(x, _math.atan2(zi, zr + 1.0))
    return _clog(zr + 1.0, zi)


expm1 = _ufunc("expm1", 1, _guard("expm1", _math.expm1, pole=lambda x: _INF), _guard("expm1", _cexpm1))
log1p = _ufunc("log1p", 1, _guard("log1p", lambda x: -_INF if x == -1 else (_NAN if x < -1 else _math.log1p(x))),
               _guard("log1p", _clog1p))
cbrt = _ufunc("cbrt", 1, _guard("cbrt", _math.cbrt))


# ------------------------------------------------------------------ elementary functions that keep their digits next to a cancellation

exprel, cosm1, round, gammasgn, sindg, cosdg, tandg, cotdg = (
    _ufunc(name, 1, None, pack=_misc(name))
    for name in ("exprel", "cosm1", "round", "gammasgn", "sindg", "cosdg", "tandg", "cotdg"))
powm1, boxcox, boxcox1p, inv_boxcox, inv_boxcox1p, huber, pseudo_huber, owens_t = (
    _ufunc(name, 2, None, pack=_misc(name))
    for name in ("powm1", "boxcox", "boxcox1p", "inv_boxcox", "inv_boxcox1p", "huber", "pseudo_huber", "owens_t"))
radian = _ufunc("radian", 3, None, pack=_misc("radian"))
sinc = np.sinc


def softplus(x, **kwargs):
    """log(1 + exp(x)) without overflow, as SciPy's: numpy.logaddexp(0, x) with its keyword arguments."""
    return np.logaddexp(0, x, **kwargs)


def diric(x, n):
    """Dirichlet's kernel sin(n x / 2) / (n sin(x / 2)), nan unless n is a positive integer.  Beside the multiples of
    2 pi and for a large x too it is the value, where SciPy gives +-1, nan or few digits."""
    from _packs import zeta_misc_elementary as _side
    return _side.diric(x, n)


# ------------------------------------------------------------------ logsumexp, softmax (SciPy's _logsumexp.py)

def _scalar0(v):
    # (a 0-d result as NumPy's scalar, which NumPy's own arithmetic gives)
    return v[()] if isinstance(v, np.ndarray) and v.ndim == 0 else v


def logsumexp(a, axis=None, b=None, keepdims=False, return_sign=False):
    """log(sum(b * exp(a))) along axis, computed stably, as SciPy 1.18's:
    the largest term is taken out and the rest summed through log1p (real
    arguments; a complex one is not supported in Sagebrush)."""
    a = np.asarray(a)
    dt = a.dtype
    if b is not None:
        # (a Python number leaves a's type alone, as NumPy's promotion)
        dt = np.result_type(a, b if isinstance(b, (int, float, complex)) and not isinstance(b, np.generic) else np.asarray(b))
        b = np.asarray(b)
    if a.dtype.kind == "c" or (b is not None and b.dtype.kind == "c"):
        raise NotImplementedError("scipy.special.logsumexp: complex arguments are not supported in Sagebrush")
    # (SciPy's xp_promote(a, b, force_floating=True): their common type, a
    # floating one kept as it is, an integer or bool one as float64)
    if dt.kind not in "fc":
        dt = np.dtype(np.float64)
    a = a.astype(dt)
    if b is not None:
        a, b = np.broadcast_arrays(a, b.astype(dt))
        a, b = np.array(a), np.array(b)
    if a.ndim == 0:
        a = a.reshape(1)
        b = b.reshape(1) if b is not None else b
    axis = tuple(range(a.ndim)) if axis is None else axis
    if b is not None:
        # (a term of weight zero is absent, also where exp overflows)
        a = np.where(b == 0, -np.inf, a)
    if a.size != 0:
        with np.errstate(divide="ignore", invalid="ignore", over="ignore"):
            b_exp_a = np.exp(a) if b is None else b * np.exp(a)
            sum_ = np.sum(b_exp_a, axis=axis, keepdims=True)
            sgn_inf = np.sign(sum_) if return_sign else None
            sum_ = np.abs(sum_) if return_sign else sum_
            out_inf = np.log(sum_)
        # (weights can overflow a sum, which is then done again)
        with np.errstate(divide="ignore", invalid="ignore", over="ignore"):
            out, sgn, unsure = _logsumexp(a, b, axis)
        out_finite = np.isfinite(out)
        out = np.where(out_finite, out, out_inf)
        sgn = np.where(out_finite, sgn, sgn_inf) if return_sign else sgn
        if unsure is not None:
            _logsumexp_redo(a, b, axis, unsure, out, sgn)
        if not return_sign and b is not None:
            # (after the direct sum, whose exp can underflow and lose the sign)
            out = np.where(sgn < 0, np.nan, out)
    else:
        shape = list(a.shape)
        for ax in (axis if isinstance(axis, tuple) else (axis,)):
            shape[ax] = 1
        out = np.full(tuple(shape), -np.inf, dtype=dt)
        sgn = np.zeros_like(out) if return_sign else None
    if not keepdims:
        out = np.squeeze(out, axis=axis)
        sgn = np.squeeze(sgn, axis=axis) if sgn is not None else sgn
    out = _scalar0(out)
    sgn = _scalar0(sgn) if sgn is not None else sgn
    return (out, sgn) if return_sign else out


def _logsumexp(a, b, axis):
    # (SciPy 1.18's _logsumexp, for real a and b, a -inf where b is 0; and
    # where to redo it, None for nowhere)
    a_max = np.max(a, axis=axis, keepdims=True)
    i_max = a == a_max
    rest = np.where(i_max, -np.inf, a)
    i_max_dt = i_max.astype(a.dtype)
    b_i_max = i_max_dt if b is None else b * i_max_dt
    m = np.sum(b_i_max, axis=axis, keepdims=True)
    exp = b * np.exp(rest - a_max) if b is not None else np.exp(rest - a_max)
    s = np.sum(exp, axis=axis, keepdims=True)
    if b is not None:
        # The sum's relative error is within a few eps times its condition
        # number, size / |total|. Redo it where that is large, and where a sum
        # overflowed or is so small that underflow could matter.
        total = m + s
        size = np.abs(total)
        single = a.dtype == np.float32
        # (small beside the largest weight: of all of b, and where that isn't
        # enough of the slice, which takes longer to find)
        weights, tiny = np.abs(b), 1e-30 if single else 1e-290
        enough = size >= tiny * max(1.0, float(np.max(weights)))
        if not np.all(enough):
            enough = size >= tiny * np.maximum(np.max(weights, axis=axis, keepdims=True), 1.0)
        sure = enough & (size < np.inf)
        if np.any(b < 0):
            bound = np.sum(np.abs(b_i_max), axis=axis, keepdims=True) + np.sum(np.abs(exp), axis=axis, keepdims=True)
            sure &= (bound < np.inf) & (bound <= size * (16 if single else _sum_limit(a.size // max(1, m.size))))
    s = np.where(s == 0, s, s / m)
    sgn = np.sign(s + 1) * np.sign(m)
    s = np.where(s < -1, -s - 2, s)
    m = np.abs(m)
    out = np.log1p(s) + np.log(m) + a_max
    unsure = None
    if b is not None:
        # (also where m cancelled or s / m overflowed, though the total is
        # fine. An infinity or a nan in the input keeps SciPy's answer.)
        sure &= np.isfinite(out)
        if not np.all(sure):
            unsure = ~sure & np.isfinite(a_max) & np.all(np.isfinite(b), axis=axis, keepdims=True)
            if not np.any(unsure):
                unsure = None
    return out, sgn, unsure


def _sum_limit(n):
    # The largest condition number accepted for a double sum of n terms.
    return max(1024, 64 * n)


def _logsumexp_redo(a, b, axis, unsure, out, sgn):
    # out and sgn, in place, where unsure.
    axes = axis if isinstance(axis, tuple) else (axis,)
    dest = tuple(range(-len(axes), 0))
    pick = unsure.reshape(-1)
    x = np.moveaxis(a, axes, dest).reshape(pick.size, -1)[pick].astype(np.float64)
    w = np.moveaxis(b, axes, dest).reshape(pick.size, -1)[pick].astype(np.float64)
    out[unsure], sgn[unsure] = _signed_sums(x, w)


def _row_max(x):
    if x.shape[1] > 32:
        return np.max(x, axis=1)
    m = x[:, 0]
    for k in range(1, x.shape[1]):
        m = np.maximum(m, x[:, k])
    return m


def _signed_sums(x, w):
    """log|sum(w exp(x))| and the sum's sign for each row (float64, w finite, x finite or -inf).

    Equal exponents are summed exactly or correctly rounded, so a group that
    cancels is known to and is dropped. What is still ill-conditioned then
    goes to _signed_sum, as does a row with weights far from 1."""
    count, n = x.shape
    value, sign = np.full(count, -np.inf), np.zeros(count)
    limit = _sum_limit(n)
    w = np.where(x == -np.inf, 0.0, w)
    rows, given, weights = np.arange(count), x, w
    # Within these bounds no sum of weights, and no term that matters, can
    # leave the range where doubles have full precision.
    mags = np.abs(w)
    far = ((mags < 2.0 ** -200) & (w != 0)) | (mags > 2.0 ** 200)
    slow = []
    if np.count_nonzero(far):
        far = np.any(far, axis=1)
        slow = rows[far].tolist()
        rows, x, w = rows[~far], x[~far], w[~far]
    for _ in range(8):
        if not rows.size:
            break
        peak = _row_max(x)
        top = x == peak[:, None]
        group = np.where(top, w, 0.0)
        sums = np.cumsum(group, axis=1)
        m = sums[:, -1].copy()
        if n > 1:
            # The running sums are exact where every step's error is 0.
            p, v, t = sums[:, :-1], group[:, 1:], sums[:, 1:]
            q = t - p
            wrong = np.add.reduce(np.abs((p - (t - q)) + (v - q)), axis=1) != 0
            if np.count_nonzero(wrong):
                at = np.flatnonzero(wrong)
                m[at] = [_math.fsum(g) for g in group[at].tolist()]
        with np.errstate(invalid="ignore", under="ignore"):
            rest = np.where(top, 0.0, w * np.exp(x - peak[:, None]))
        total = m + np.add.reduce(rest, axis=1)
        size = np.abs(total)
        # (an exp below the normal range has lost digits: an error of at most 2^-875 a term with these weights. A sum no
        # larger than that by far is taken again from its own largest term, once the group above has cancelled)
        done = (size > 1e-240) & (np.abs(m) + np.add.reduce(np.abs(rest), axis=1) <= size * limit)
        if np.count_nonzero(done):
            at = rows[done]
            value[at] = peak[done] + np.log(size[done])
            sign[at] = np.sign(total[done])
        # A group that cancelled goes. A row with none left is the empty sum.
        zero = ~done & (m == 0) & (peak > -np.inf)
        stuck = ~done & (m != 0)
        if np.count_nonzero(stuck):
            slow += rows[stuck].tolist()
        rows, x, w = rows[zero], np.where(top, -np.inf, x)[zero], np.where(top, 0.0, w)[zero]
    slow += rows.tolist()
    for i in slow:
        value[i], sign[i] = _signed_sum(given[i].tolist(), weights[i].tolist())
    return value, sign


_LN2_FIXED = {}


def _ln2_fixed(q):
    # floor of 2^q log 2, from 2 atanh(1/3)
    if q not in _LN2_FIXED:
        t = (2 << (q + 20)) // 3
        total, k = 0, 1
        while t:
            total += t // k
            t //= 9
            k += 2
        _LN2_FIXED[q] = total >> 20
    return _LN2_FIXED[q]


def _exp_fixed(num, den, q):
    # (s, k), exp(num / den) = s 2^(k - q) within about 2^(16 - q) relative, for |num / den| up to a few thousand
    k, t = divmod((num << q) // den, _ln2_fixed(q))
    t >>= 8
    s = term = 1 << q
    i = 1
    while term:
        term = (term * t >> q) // i
        s += term
        i += 1
    for _ in range(8):
        s = s * s >> q
    return s, k


def _signed_sum(x, w):
    """log|sum(w exp(x))| and the sum's sign, for lists of floats.

    The coefficients of equal exponents are added exactly. If any is nonzero
    then so is the sum (Lindemann-Weierstrass: exponentials of distinct
    algebraic numbers are linearly independent), so raising the precision
    until the sum stands clear of the error ends."""
    groups = {}
    for v, c in zip(x, w):
        if c:
            # (every double is an integer times 2^-1074)
            n, d = c.as_integer_ratio()
            groups[v] = groups.get(v, 0) + n * ((1 << 1074) // d)
    terms = sorted(((v, c) for v, c in groups.items() if c), reverse=True)
    if not terms:
        return -_INF, 0.0
    peak = terms[0][0]
    pn, pd = peak.as_integer_ratio()
    q = 160
    while True:
        total = size = 0
        for v, c in terms:
            # (coefficients differ by at most a factor 2^2100, so these don't count)
            if v - peak < -2000 - q:
                break
            n, d = v.as_integer_ratio()
            s, k = _exp_fixed(n * pd - pn * d, d * pd, q)
            t = c * s >> -k
            total += t
            size += abs(t)
        if abs(total) << (q - 80) > size * len(terms):
            break
        q *= 2
    # |total| = f 2^e, with f in [1/2, 1)
    bits = abs(total).bit_length()
    e = bits - 1074 - q
    f = abs(total) / (1 << bits)
    log = _math.log(_math.ldexp(f, e)) if -1000 < e < 1000 else _math.log(f) + e * _LN2
    return peak + log, 1.0 if total > 0 else -1.0


def _maximum(x, axis):
    # (x, its maximum), ready to subtract: an integer difference can wrap, so
    # those are converted to the dtype of exp(x), float32 for 8 bits.
    x_max = np.amax(x, axis=axis, keepdims=True)
    if x.dtype.kind in "iu":
        dt = np.result_type(x, np.float32)
        return x.astype(dt), x_max.astype(dt)
    return x, x_max


def softmax(x, axis=None):
    """exp(x) / sum(exp(x)) along axis, as SciPy's (a floating x keeps its
    dtype)."""
    x, x_max = _maximum(np.asarray(x), axis)
    exp_x_shifted = np.exp(x - x_max)
    return exp_x_shifted / np.sum(exp_x_shifted, axis=axis, keepdims=True)


def log_softmax(x, axis=None):
    """log(softmax(x)) along axis, computed stably, as SciPy's (a floating x
    keeps its dtype)."""
    x, x_max = _maximum(np.asarray(x), axis)
    if x_max.ndim > 0:
        x_max = np.where(np.isfinite(x_max), x_max, 0)
    elif not np.isfinite(x_max):
        x_max = 0
    tmp = x - x_max
    exp_tmp = np.exp(tmp)
    with np.errstate(divide="ignore"):
        s = np.sum(exp_tmp, axis=axis, keepdims=True)
        out = np.log(s)
    return tmp - out


# Real hyp1f1 and hyperu take the native loop, scalars and arrays; hyp0f1, complex arguments and what that loop refuses
# go to the kernel behind lib/_packs/kummer_hyp1f1.py.
hyp0f1 = _ufunc("hyp0f1", 2, None)
hyp1f1 = _ufunc("hyp1f1", 3, None)
hyperu = _ufunc("hyperu", 3, None)


# ------------------------------------------------------------------ Gauss's hypergeometric function

try:
    from _numpy import _hyp2f1_array
except ImportError:  # standalone numerical probes under CPython
    _hyp2f1_array = None


def _hyp2f1_values(cols):
    if _hyp2f1_array is None:
        raise NotImplementedError("scipy.special.hyp2f1 needs Sagebrush's numpy")
    y = _hyp2f1_array(*cols)
    if isinstance(y, int):  # (the row this kernel gives up on: the packs' has no limit on the work)
        from _packs import hypergeo_hyp2f1
        y, bad = hypergeo_hyp2f1.real(cols, _hyp2f1_array, y)
        if bad is not None:
            raise _hyp2f1_refused(cols, bad)
    return y


def _hyp2f1_refused(cols, i):
    return NotImplementedError("scipy.special.hyp2f1(%s): a value that needs more precision or terms than "
                               "the kernel's arithmetic has is not in Sagebrush yet" % ", ".join(repr(a[i].item()) for a in cols))


def hyp2f1(*args, **kw):
    """hyp2f1(a, b, c, x): Gauss's hypergeometric function 2F1(a, b; c; x)
    for real a, b, c and real or complex x, with SciPy's values at the special
    points.  On the cut, a complex x with x.real > 1, the sign of the zero
    x.imag chooses the side.  (Sagebrush evaluates it by its own kernels,
    src/runtime/hyp2f1.ts and engine/algo-hypergeo-hyp2f1: where SciPy loses
    digits the two differ, and a value they can't certify is refused.  A hard
    one may take long; Stop ends it.)"""
    if kw:
        raise NotImplementedError("scipy.special.hyp2f1: keyword arguments (%s) are not supported in Sagebrush" % ", ".join(sorted(kw)))
    if len(args) == 5:
        raise NotImplementedError("scipy.special.hyp2f1: positional out is not supported in Sagebrush")
    if len(args) != 4:
        raise TypeError("hyp2f1() takes from 4 to 5 positional arguments but %d were given" % len(args))
    if all(type(x) is float or type(x) is int and -2**53 <= x <= 2**53 for x in args):
        # (weak Python numbers: the d loop on one row)
        return _hyp2f1_values([np.array([x], dtype="d") for x in args])[0]
    dtype, arrs = _loop("hyp2f1", args, True, real=3)
    try:
        cols = np.broadcast_arrays(*arrs)
    except ValueError:
        shapes = " ".join(str(a.shape) for a in arrs)
        raise ValueError("operands could not be broadcast together with shapes %s " % shapes) from None
    shape = cols[0].shape
    # (the broadcast columns, their casts and the result)
    _admit_work(cols[0].size * 6 * 16, "scipy.special.hyp2f1")
    if dtype in "FD":
        from _packs import hypergeo_hyp2f1
        cols = [a.astype(t).ravel() for a, t in zip(cols, "dddD")]
        y, bad = hypergeo_hyp2f1.values(*cols[:3], cols[3].real.copy(), cols[3].imag.copy())
        if bad is not None:
            raise _hyp2f1_refused(cols, bad)
        with np.errstate(all="ignore"):
            y = y.astype(dtype).reshape(shape)
        return np._ufunc_result(hyp2f1, args, y, True, index=0)
    # (astype copies: the kernel takes no part of a larger array, as ravel() of a slice is)
    cols = [a.astype(dtype).ravel() for a in cols]
    y = _hyp2f1_values(cols).reshape(shape)
    return np._ufunc_result(hyp2f1, args, y, True, index=0)


# ------------------------------------------------------------------ parabolic cylinder functions

def pbdv(*args, **kw):
    """pbdv(v, x): the parabolic cylinder function D_v(x) and its derivative in x.

    Values are within 0.51 units in the last place, also where SciPy's have no right digit (many x well below 0) or are
    nan (infinite x).  An order beyond 1e15 raises NotImplementedError."""
    from _packs import parabolic_parabolic_cylinder as _side
    return _side.pair(pbdv, args, kw)


def pbvv(*args, **kw):
    """pbvv(v, x): the parabolic cylinder function V_v(x) = V(-v - 1/2, x) and its derivative in x, as accurate as pbdv."""
    from _packs import parabolic_parabolic_cylinder as _side
    return _side.pair(pbvv, args, kw)


def pbwa(*args, **kw):
    """pbwa(a, x): the parabolic cylinder function W(a, x) and its derivative in x, as accurate as pbdv, for abs(a) up to
    1e15 and abs(x) up to 1e150.  SciPy gives nan where abs(a) or abs(x) is above 5."""
    from _packs import parabolic_parabolic_cylinder as _side
    return _side.pair(pbwa, args, kw)


def pbdv_seq(v, x):
    """D and its derivative at the orders v - int(v), ..., v, one apart: two arrays.

    For v below 0 these are abs(int(v)) + 1 orders, down to v; SciPy gives two there, not those it documents.  For
    0 <= v < 1 the order v + 1 is there too, as in SciPy."""
    from _packs import parabolic_parabolic_cylinder as _side
    return _side.sequence("pbdv_seq", v, x)


def pbvv_seq(v, x):
    """V and its derivative at the orders v - int(v), ..., v, as pbdv_seq gives D."""
    from _packs import parabolic_parabolic_cylinder as _side
    return _side.sequence("pbvv_seq", v, x)


def pbdn_seq(n, z):
    """D and its derivative at the orders 0, ..., n for complex z: two complex arrays.

    For n = 0 the order 1 is there too, as in SciPy.  A negative n gives the orders 0, -1, ..., n, for real z only."""
    from _packs import parabolic_parabolic_cylinder as _side
    return _side.integer_sequence(n, z)


# ------------------------------------------------------------------ Mathieu functions (lib/_packs/mathieu_mathieu.py)

def _mathieu(name, args, doc, nout=2):
    def f(*args, **kw):
        from _packs import mathieu_mathieu as _side  # (which a page fetches)
        return _side.call(f, args, kw)
    f.__name__ = f.__qualname__ = name
    f.__doc__ = "%s(%s, out=None)\n\n%s" % (name, args, doc)
    f.nin, f.nout = args.count(",") + 1, nout
    return f


_RADIAL = """ for q > 0, and its derivative by x.

At q = 0 both are the limits: (1, 0) for order 0 and (0, 0) for the others, and for the second kind -inf with a slope of
2/pi or inf.  A value with sqrt(q)*exp(|x|) above 1e13 raises NotImplementedError (SciPy: 0)."""
mathieu_a = _mathieu("mathieu_a", "m, q", "The characteristic value a_m(q) of the even Mathieu function ce_m.", 1)
mathieu_b = _mathieu("mathieu_b", "m, q", "The characteristic value b_m(q) of the odd Mathieu function se_m.", 1)
mathieu_cem = _mathieu("mathieu_cem", "m, q, x", "The even Mathieu function ce_m(x, q), x in degrees, and its derivative by the angle in radians.")
mathieu_sem = _mathieu("mathieu_sem", "m, q, x", "The odd Mathieu function se_m(x, q), x in degrees, and its derivative by the angle in radians.")
mathieu_modcem1 = _mathieu("mathieu_modcem1", "m, q, x", "The even modified Mathieu function of the first kind, Mc1_m(x, q)" + _RADIAL)
mathieu_modcem2 = _mathieu("mathieu_modcem2", "m, q, x", "The even modified Mathieu function of the second kind, Mc2_m(x, q)" + _RADIAL)
mathieu_modsem1 = _mathieu("mathieu_modsem1", "m, q, x", "The odd modified Mathieu function of the first kind, Ms1_m(x, q)" + _RADIAL)
mathieu_modsem2 = _mathieu("mathieu_modsem2", "m, q, x", "The odd modified Mathieu function of the second kind, Ms2_m(x, q)" + _RADIAL)


def mathieu_even_coef(m, q):
    """The Fourier coefficients of ce_m(x, q), of cos 0x, cos 2x, .. or cos x, cos 3x, ..: as many as SciPy gives, and
    where those would be more than 251 (SciPy: NaN) all down to 2**-125 of the largest."""
    from _packs import mathieu_mathieu as _side
    return _side.coefficients("mathieu_even_coef", m, q)


def mathieu_odd_coef(m, q):
    """The Fourier coefficients of se_m(x, q), of sin 2x, sin 4x, .. or sin x, sin 3x, ..: as many as mathieu_even_coef's."""
    from _packs import mathieu_mathieu as _side
    return _side.coefficients("mathieu_odd_coef", m, q)


# ------------------------------------------------------------------ spheroidal wave functions

def _spheroidal(name, doc):
    def f(*args, **kw):
        from _packs import spheroidal_spheroidal as _side
        return _side.ufunc(f, args, kw, _loop)

    f.__name__ = f.__qualname__ = name
    f.__doc__ = doc
    return f


_SPHEROIDAL = """%s

%s spheroidal %s, for integers 0 <= m <= n and real c%s.

Every value is the double nearest to the exact one, for any size of n and c
that memory allows.  Where SciPy's differ, SciPy's have few or no right
digits (obl_rad2 often); SciPy gives NaN for n - m > 198 and at the ends of
the interval of x, where these are the limits.  c and -c give the same
characteristic value and angular function; a radial function of c < 0 is NaN.%s"""
_GIVEN = """

cv is the characteristic value, as %s_cv(m, n, c) gives it.  The result is
that of the exact one; NaN if cv isn't close to it (within
1e-6 (1 + n(n+1) + c^2)), where SciPy computes with whatever it is given."""


def _spheroidal_doc(name, args, kind, what, where, given=""):
    return _SPHEROIDAL % ("%s(%s)" % (name, args), kind, what, where, given)


_ANGULAR = "angular function of the first kind and its derivative"
_SPHEROIDAL_RADIAL = "radial function of the %s kind and its derivative"

pro_cv = _spheroidal("pro_cv", _spheroidal_doc("pro_cv", "m, n, c", "Prolate", "characteristic value", ""))
obl_cv = _spheroidal("obl_cv", _spheroidal_doc("obl_cv", "m, n, c", "Oblate", "characteristic value", ""))
pro_ang1 = _spheroidal("pro_ang1", _spheroidal_doc("pro_ang1", "m, n, c, x", "Prolate", _ANGULAR, ", |x| <= 1"))
obl_ang1 = _spheroidal("obl_ang1", _spheroidal_doc("obl_ang1", "m, n, c, x", "Oblate", _ANGULAR, ", |x| <= 1"))
pro_rad1 = _spheroidal("pro_rad1", _spheroidal_doc("pro_rad1", "m, n, c, x", "Prolate", _SPHEROIDAL_RADIAL % "first", ", x >= 1"))
obl_rad1 = _spheroidal("obl_rad1", _spheroidal_doc("obl_rad1", "m, n, c, x", "Oblate", _SPHEROIDAL_RADIAL % "first", ", x >= 0"))
pro_rad2 = _spheroidal("pro_rad2", _spheroidal_doc("pro_rad2", "m, n, c, x", "Prolate", _SPHEROIDAL_RADIAL % "second", ", x >= 1"))
obl_rad2 = _spheroidal("obl_rad2", _spheroidal_doc("obl_rad2", "m, n, c, x", "Oblate", _SPHEROIDAL_RADIAL % "second", ", x >= 0"))
pro_ang1_cv = _spheroidal("pro_ang1_cv", _spheroidal_doc("pro_ang1_cv", "m, n, c, cv, x", "Prolate", _ANGULAR, ", |x| <= 1", _GIVEN % "pro"))
obl_ang1_cv = _spheroidal("obl_ang1_cv", _spheroidal_doc("obl_ang1_cv", "m, n, c, cv, x", "Oblate", _ANGULAR, ", |x| <= 1", _GIVEN % "obl"))
pro_rad1_cv = _spheroidal("pro_rad1_cv", _spheroidal_doc("pro_rad1_cv", "m, n, c, cv, x", "Prolate", _SPHEROIDAL_RADIAL % "first", ", x >= 1", _GIVEN % "pro"))
obl_rad1_cv = _spheroidal("obl_rad1_cv", _spheroidal_doc("obl_rad1_cv", "m, n, c, cv, x", "Oblate", _SPHEROIDAL_RADIAL % "first", ", x >= 0", _GIVEN % "obl"))
pro_rad2_cv = _spheroidal("pro_rad2_cv", _spheroidal_doc("pro_rad2_cv", "m, n, c, cv, x", "Prolate", _SPHEROIDAL_RADIAL % "second", ", x >= 1", _GIVEN % "pro"))
obl_rad2_cv = _spheroidal("obl_rad2_cv", _spheroidal_doc("obl_rad2_cv", "m, n, c, cv, x", "Oblate", _SPHEROIDAL_RADIAL % "second", ", x >= 0", _GIVEN % "obl"))


def pro_cv_seq(m, n, c):
    """Characteristic values of the prolate spheroidal wave functions of modes (m, m), (m, m+1), ..., (m, n)."""
    from _packs import spheroidal_spheroidal as _side
    return _side.sequence(False, m, n, c)


def obl_cv_seq(m, n, c):
    """Characteristic values of the oblate spheroidal wave functions of modes (m, m), (m, m+1), ..., (m, n)."""
    from _packs import spheroidal_spheroidal as _side
    return _side.sequence(True, m, n, c)


try:
    __import__("_not_yet").install(__name__)
except ImportError:  # (this file under CPython, loaded by path: no hook to install)
    pass
