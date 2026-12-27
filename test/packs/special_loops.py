# The loops of scipy.special's functions: the type that every combination of argument types is computed and returned in.
# This program prints special_loops.expected under SciPy 1.18.1 too; what is after "ours" only Sagebrush prints: the
# numbers that the kernels are given, which are the arguments converted to those types and nothing else.
import itertools
import warnings
import numpy as np
import scipy.special as sc

warnings.simplefilter("ignore")
np.seterr(all="ignore")

# Python's numbers, which are weak, and NumPy's
KINDS = [("int", int), ("float", float), ("complex", complex)] + [(t, np.dtype(t).type) for t in
        ("?", "i1", "u1", "i2", "u2", "i4", "u4", "i8", "u8", "f4", "f8", "c8", "c16")]
FEW = [k for k in KINDS if k[0] in ("int", "float", "complex", "?", "i2", "f4", "f8")]
# SciPy's `types`: the functions that have them
LOOPS = {
    "ff->f dd->d fF->F dD->D": "jv yv iv kv jve yve ive kve",
    "fF->F dD->D": "hankel1 hankel2 hankel1e hankel2e",
    "ld->d ff->f dd->d": "yn kn",
    "f->f d->d": "j0 j1 y0 y1 i0 i1 k0 k1 i0e i1e k0e k1e itstruve0 it2struve0 itmodstruve0 ber bei ker kei berp beip kerp keip exprel cosm1 round "
                 "gammasgn sindg cosdg tandg cotdg gammaln ndtri ellipk ellipe entr exp10 exp2 cbrt zetac",
    "ff->f dd->d": "struve modstruve mathieu_a mathieu_b powm1 boxcox boxcox1p inv_boxcox inv_boxcox1p huber pseudo_huber owens_t beta betaln "
                   "gammainc gammaincc ellipkinc ellipeinc binom poch rel_entr kl_div",
    "f->FFFF d->DDDD": "kelvin",
    "f->ffff d->dddd F->FFFF D->DDDD": "airy airye",
    "f->ffff d->dddd": "itairy",
    "f->ff d->dd F->FF D->DD": "fresnel",
    "f->FF d->DD": "modfresnelp modfresnelm",
    "ff->ff dd->dd": "pbdv pbvv pbwa",
    "fff->ff ddd->dd": "mathieu_cem mathieu_sem mathieu_modcem1 mathieu_modcem2 mathieu_modsem1 mathieu_modsem2",
    "f->f d->d F->F D->D": "wrightomega gamma loggamma psi rgamma erf erfc erfcx erfi ndtr log_ndtr exp1 spence expm1 log1p",
    "fff->f ddd->d": "wright_bessel log_wright_bessel radian betainc lpmv",
    "ff->f dd->d FF->F DD->D": "xlogy xlog1py",
}
# (functions that SciPy writes in Python over these, of real arguments: the derivatives' orders are no longer weak)
OTHERS = {"jvp yvp ivp kvp": lambda f: lambda v, x: f(v, x, 0),
          "jvp yvp ivp kvp ": lambda f: lambda v, x: f(v, x, 2),
          "h1vp h2vp": lambda f: lambda v, x: f(v, x, 0),
          "h1vp h2vp ": lambda f: lambda v, x: f(v, x, 2),
          "spherical_jn spherical_yn spherical_in spherical_kn": lambda f: f,
          "sph_harm_y": lambda f: lambda t, p: f(2, 1, t, p),
          "sph_harm_y_all": lambda f: lambda t, p: f(2, 1, t, p),
          "sph_legendre_p sph_legendre_p_all": lambda f: lambda t: f(2, 1, t),
          "diric": lambda f: f}


def answer(f, args):
    try:
        r = f(*args)
    except TypeError:
        return "-"
    except NotImplementedError:
        return "n"
    r = r if isinstance(r, tuple) else (r,)
    chars = {np.asarray(x).dtype.char for x in r}
    return chars.pop() if len(chars) == 1 else "?"


def table(f, nin, kinds):
    got = "".join(answer(f, [t(1) for _, t in c]) for c in itertools.product(kinds, repeat=nin))
    row = len(kinds) if nin > 1 else len(got)
    return [got[i:i + row] for i in range(0, len(got), row)]


def show(title, functions, nin, kinds):
    first = None
    for name, f in functions:
        t = table(f, nin, kinds)
        if first is None:
            first = t
            print(title)
            row = 16 if nin < 3 else len(kinds)
            for i in range(0, len(t), row):
                print("   ", *t[i:i + row])
        print("   ", name, "the same" if t == first else t)


print("kinds:", *[k for k, _ in KINDS])
print("of three:", *[k for k, _ in FEW])
for types, names in LOOPS.items():
    nin = types.index("-")
    show(types, [(n, getattr(sc, n)) for n in names.split()], nin, FEW if nin == 3 else KINDS)
for names, made in OTHERS.items():
    fs = [(n, made(getattr(sc, n))) for n in names.split()]
    show("written in Python", fs, 1 if "legendre" in names else 2, [k for k in KINDS if k[0][0] != "c"])

# values that show in which type the arguments were taken
f4 = np.float32
z = np.complex64(.1 + .01j)


def said(text):
    try:
        r = eval(text)
        r = " ".join("%s %s %s" % (type(v).__name__, np.asarray(v).dtype, " ".join(one(x) for x in np.ravel(v).tolist()))
                     for v in (r if isinstance(r, tuple) else (r,)))
    except Exception as e:
        r = "%s %s" % (type(e).__name__, e)
    print(text, "=", r)


def one(x):
    return "%.6g" % (x + 0.0) if not isinstance(x, complex) else "%.6g,%.6g" % (x.real, x.imag)


for name in ("hankel1", "hankel2", "hankel1e", "hankel2e", "jv", "yv", "jve", "yve", "jvp", "yvp", "h1vp", "h2vp"):
    said("sc.%s(f4(1), 10000001.5)" % name)
    said("sc.%s(np.array([1, 0], 'f'), 10000001.5)" % name)
for name in ("jv", "yv", "iv", "kv", "jve", "yve", "ive", "kve", "hankel1", "hankel2", "hankel1e", "hankel2e"):
    said("sc.%s(-5.0000001, z)" % name)
    said("sc.%s(-5.0000001, np.array([z]))" % name)
for name in ("yn", "kn"):
    said("sc.%s(1.99999999, f4(1))" % name)
    said("sc.%s(1.99999999, 1.0)" % name)
    said("sc.%s([1.99999999, 3], f4(1))" % name)
for name in ("jvp", "ivp"):
    said("sc.%s(1.99999999, f4(-1), 0)" % name)
    said("sc.%s(1.99999999, f4(-1), 1)" % name)
said("sc.jv(0, 10 ** 30)")
said("sc.boxcox(10 ** 30, 2)")
# (a loop asked for takes the arguments as they are; an integer degree stays one: 0 below 0, and nothing is cut above 2^53)
said("sc.elliprf(f4(1.1), .1, .7, dtype='d') == sc.elliprf(np.float64(f4(1.1)), .1, .7)")
said("sc.eval_laguerre(np.array([-1, 3]), f4(.5))")
# a part of a larger array, which needs no conversion
part = (np.arange(12.).reshape(3, 4) / 16)[1:, 1:3]
for name, args in (("hyp2f1", ".5, 1.5, 2.5, part"), ("hyp2f1", "part, part, 2.5, part[0]"), ("hyp1f1", ".5, 1.5, part"), ("wright_bessel", "part, 1.5, part"),
                   ("wrightomega", "part"), ("pbdv", "part, part"), ("jv", "1.5, part[:, ::-1]"), ("hankel1", "part, part"), ("struve", "0, part.T"), ("mathieu_a", "1, part")):
    said("sc.%s(%s)" % (name, args))

# a degree that is no integer: cut to one, and for z < 0 reflected as an odd one
for name in ("spherical_jn", "spherical_yn", "spherical_in", "spherical_kn"):
    for derivative in (False, True):
        said("sc.%s([-3.5, -2.5, -.5, 0., .5, 1.5, 2.5, 3.5], -2., %s)" % (name, derivative))
        said("sc.%s(2.5, [[-2.], [0.], [2.]], %s)" % (name, derivative))
        if name[-2:] in ("jn", "yn"):
            print(name, derivative, [str(v) for v in getattr(sc, name)([0, .5, 1, 1.5, 2, 2.5], -np.inf, derivative)])

# out=
for name, args in (("mathieu_a", "1., 1."), ("mathieu_cem", "1., 1., 1.")):
    for out in ("out=...", "out=None", "out=(None,)", "out=(None, None)", "out=(...,)", "out=(..., ...)", "out=3", "out=np.zeros(1)", "...", "None, ...", "None",
                "None, None", "None, out=None", "np.zeros(1)"):
        if (name, out) != ("mathieu_a", "None, ..."):
            said("sc.%s(%s, %s)" % (name, args, out))
said("sc.mathieu_a(1., 1., out=..., dtype='f')")
said("sc.mathieu_b([1, 2], 3., out=...)")
said("sc.wrightomega(1., out=...)")
said("sc.wright_bessel(1., 1., 1., out=...)")

try:
    import _algos
except ImportError:
    raise SystemExit
print("ours")

# what the kernels are given, for every combination of types: the arguments in the loop's types, and nothing else
given = []
call = _algos.call


def seen(area, kernel, arrays, *more):
    given.append([np.asarray(a) for a in arrays if a is not None])
    return call(area, kernel, arrays, *more)


VALUES = {"int": 2, "float": 1.1, "complex": 1.1 + .3j, "?": True}
VALUES.update({k: 2 for k, _ in KINDS if k[0] in "iu"})
VALUES.update({k: 1.1 + .3j if k[0] == "c" else 1.1 for k, _ in KINDS if k[0] in "fc" and k not in VALUES})
REST = (1.3, .7)  # (the arguments differ, so that one in another's place is seen)


def wanted(args, char, real):
    """each argument in the loop `char`, the first `real` of them as real numbers: the doubles the kernel should see"""
    out = []
    for i, a in enumerate(args):
        t = char.lower() if i < real or type(a) not in (complex, np.complex64, np.complex128) and char in "fd" else char
        x = np.asarray(a).astype(t)
        out += [float(x.real), float(x.imag)] if t in "FD" else [float(x)]
    return out


def check(name, f, nin, real, char, only=None):
    """char: from the results' type to the loop's"""
    wrong, count = [], 0
    for c in itertools.product(FEW if nin == 3 else KINDS, repeat=nin):
        args = [t(VALUES[k] if i == 0 or k in ("?", "int") or k[0] in "iu" else VALUES[k] * REST[i - 1]) for i, (k, t) in enumerate(c)]
        given.clear()
        r = answer(f, args)
        if r in "-n":
            continue
        loop, count = char(r, args), count + 1
        # (0 for an imaginary part that a kernel for complex numbers has beside a real argument)
        got = [float(a.ravel()[0]) for a in given[-1]] if len(given) == 1 and all(a.size == 1 for a in given[-1]) else given
        want = wanted(args, loop, real)
        if name in ("yn", "kn"):
            want[0] = float(np.trunc(want[0]))
        if got != want and got != want + [0.0] and only is None or only is not None and got[-len(want[only:]):] != want[only:]:
            wrong.append(([k for k, _ in c], got, want))
    print(name, count, "combinations", wrong[:3] or "right")


_algos.call = seen
same = lambda r, args: r
real_result = lambda r, args: r if any(isinstance(a, (complex, np.complexfloating)) for a in args) else r.lower()
for types, names in LOOPS.items():
    nin = types.index("-")
    for name in names.split():
        if name in ("gammaln ndtri ellipk ellipe entr exp10 exp2 cbrt zetac beta betaln gammainc gammaincc ellipkinc ellipeinc binom poch rel_entr "
                    "kl_div gamma loggamma psi rgamma erf erfc erfcx erfi ndtr log_ndtr exp1 spence expm1 log1p betainc lpmv xlogy xlog1py fresnel").split():
            continue  # (no kernel, or none for one real number)
        real = 1 if "fF->F" in types else 0
        fixed = name[1:].rstrip("e") in ("0", "1")  # (the kernel gets the order too)
        check(name, getattr(sc, name), nin, real, real_result, -1 if fixed else None)
for name in "jvp yvp ivp kvp h1vp h2vp".split():
    check(name, lambda v, x, f=getattr(sc, name): f(v, x, 0), 2, 1, real_result)
    check(name + " 2", lambda v, x, f=getattr(sc, name): f(v, x, 2), 2, 1, real_result)
# (from this many numbers on xlogy has a kernel)
for name in ("xlogy", "xlog1py"):
    given.clear()
    r = getattr(sc, name)(np.full(100000, 2, "i2"), f4(1.1)), getattr(sc, name)(np.full(100000, 1.1, "f"), 1.3)
    print(name, [a.dtype.char for a in r], [[float(a.ravel()[0]) for a in g] for g in given])

# the kernels' Python files are there and the compiled code isn't: what was there before the packs still answers


def missing(*args):
    raise RuntimeError("no module")


_algos.call = missing
for text in ("sc.struve(0, 1.)", "sc.struve([0, 1.5], f4(2))", "sc.sph_harm_y(51, 1, 1., 1.)", "sc.sph_harm_y([60, 2], 1, 1., [[.5], [1.]])",
             "sc.hankel1(0, 1.)", "sc.hankel1(f4(1), 101.5)", "sc.hankel2(1.5, [-2., 3.])", "sc.jv(2.5, 3.)", "sc.jv(0, 1+1j)", "sc.yv(1, [1., 2.])",
             "sc.iv(1, 2.)", "sc.ive(1, 2.)", "sc.kv(.5, 2.)", "sc.kve(.5, 2.)", "sc.j0(1.)", "sc.j1(1.)", "sc.y0(1.)", "sc.y1(1.)",
             "sc.airy(1.5)", "sc.airye(1.5)", "sc.fresnel(1.5)", "sc.spherical_jn(2, -2.)", "sc.spherical_jn(2.5, -2.)", "sc.spherical_yn(2.5, -2., True)",
             "sc.jn_zeros(1, 2)", "sc.jnp_zeros(1, 2)", "sc.yn_zeros(1, 2)", "sc.xlogy(np.full(100000, 2.), 3.)[-1]", "sc.xlog1py(np.full(100000, 2.), 3.)[-1]",
             # (and what only a kernel has says so)
             "sc.struve(0, 100.)", "sc.sph_harm_y(2, 1, 1., 1., diff_n=1)", "sc.jv(1, 1+1j)", "sc.k0(1.)", "sc.jvp(1, 2.)", "sc.ynp_zeros(1, 2)", "sc.mathieu_a(1, 1.)"):
    said(text)
_algos.call = call
