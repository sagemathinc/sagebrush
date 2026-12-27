# scipy.optimize.curve_fit over the kernel of engine/algo-descent-curve-fit.  descent_curve_fit.expected is what SciPy 1.18.1
# prints, but for the last part, where SciPy stops short: there the reference is NIST's certified values and least squares by hand.
import math
import warnings
import numpy as np
from scipy.optimize import Bounds, OptimizeWarning, curve_fit


def decay(x, a, b, c):
    return a * np.exp(-b * x) + c


def gradient(x, a, b, c):
    return np.stack([np.exp(-b * x), -a * x * np.exp(-b * x), np.ones_like(x)], 1)


def line(x, a, b):
    return a * x + b


def show(tag, f, x, y, *start, digits=5, **options):
    with warnings.catch_warnings(record=True) as seen:
        warnings.simplefilter("always")
        try:
            popt, pcov, *rest = curve_fit(f, x, y, *start, **options)
        except Exception as e:
            print(tag, type(e).__name__, str(e).replace("\n", " ").strip())
            return
    numbers = [" ".join(f"{v + 0.0:.{digits}g}" for v in a) for a in (popt, np.sqrt(np.diag(pcov)), pcov[0])]
    print(tag, *numbers, popt.dtype, pcov.shape, *(w.category.__name__ for w in seen), sep=" | ")
    return rest


x = np.linspace(0, 4, 30)
y = decay(x, 2.5, 1.3, 0.5) + 0.05 * np.sin(37 * np.arange(30.0) ** 2)
sd = np.linspace(0.5, 2, 30)
far = y.copy()
far[4], far[17] = 5, -2

show("plain", decay, x, y)
show("lists", line, [0, 1, 2, 3], [1, 3, 4, 8])
show("float32", decay, x.astype(np.float32), y)
show("sigma", decay, x, y, sigma=sd)
show("absolute", decay, x, y, sigma=sd, absolute_sigma=True)
show("absolute, no sigma", decay, x, y, absolute_sigma=True)
show("one sigma", decay, x, y, sigma=0.3, absolute_sigma=True)
show("covariance", decay, x, y, sigma=0.1 * np.eye(30) + 0.02, absolute_sigma=True)
show("derivative", decay, x, y, jac=gradient, sigma=sd)
show("derivative, covariance", decay, x, y, jac=gradient, sigma=0.1 * np.eye(30) + 0.02)
show("two regressors", lambda x, a, b, c: a * x[0] + b * x[1] + c, np.stack([x, np.sin(x)]), y)

# in a box: a parameter at its bound counts as free in the covariance
show("inside", decay, x, y, bounds=(0, 5), digits=4)
show("at a bound", decay, x, y, bounds=Bounds([0, 0, 0], [2.3, 5, 5]), digits=3)
show("at a bound, derivative", decay, x, y, bounds=([0, 0, 0], [2.3, 5, 5]), jac=gradient, sigma=sd, digits=4)
for method in "trf", "dogbox":
    show(method, decay, x, y, method=method, digits=4)
for loss in "soft_l1", "huber", "cauchy":
    show(loss, decay, x, far, method="trf", loss=loss, f_scale=0.1, digits=3)
show("huber in a box", decay, x, far, bounds=(0, [2.3, 5, 5]), loss="huber", f_scale=0.1, digits=3)


def saturation(x, v, k):
    return v * x / (k + x)


def hill(x, v, k, n):
    return v * x**n / (k**n + x**n)


# from the start 1, 1: a long first step ends behind a pole, at k < 0 between two of the x; in a box, on k = 0, where n has no effect
xs = np.linspace(0.5, 10, 12)
for i in range(10):
    noise = 0.72 * np.sin(37 * (np.arange(12.0) + 12 * i) ** 2)
    show(f"saturation {i}", saturation, xs, saturation(xs, 50, 10) + noise, digits=3)
    show(f"saturation in a box {i}", saturation, xs, saturation(xs, 50, 10) + noise, bounds=(0, np.inf), digits=3)
    show(f"hill in a box {i}", hill, xs, hill(xs, 10, 4, 2.5) + 0.3 * noise, bounds=(0, np.inf), digits=3)

# evenly spaced from close to 0: from there a short first step, too, ends behind the pole.  (SciPy itself ends there at 0 and 2:
# 2.3 -2.47 and 12.8 -0.382; and with a loss, at 6 and 7, says "The maximum number of function evaluations is exceeded.")
xs = np.linspace(0.1, 30, 20)
print("saturation, spaced from 0.1, exact", curve_fit(saturation, xs, saturation(xs, 25, 0.6))[0].round(6))
for i in range(8):
    v, k = 5.0 * (i + 1), 0.3 * (i + 1)
    ys = saturation(xs, v, k) + 0.01 * v * np.sin(37 * (np.arange(20.0) + 20 * i) ** 2)
    show(f"saturation, spaced from 0.1, {i}", saturation, xs, ys, digits=3)
    show(f"with a loss {i}", saturation, xs, ys, method="trf", loss="soft_l1", f_scale=0.01 * v, digits=3)
# the best of several minima is the one of the loss, not of the squares, which would be 24.5, 0.147 here
r = np.random.RandomState(53)
ys = saturation(np.linspace(0.1, 30, 20), 25, 0.6) + 0.02 * r.standard_normal(20)
ys[r.randint(0, 20, 4)] += r.uniform(-8, 8, 4)
show("least by the loss", saturation, xs, ys, method="trf", loss="cauchy", f_scale=0.1, digits=3)

gap = y.copy()
gap[3] = np.nan
show("omit", decay, x, gap, sigma=sd, nan_policy="omit")
show("raise", decay, x, gap, nan_policy="raise")
show("nan", decay, x, gap)
show("propagate", decay, x, gap, nan_policy="propagate")

# as many rows as parameters: no variance of the residuals
show("exact", decay, [0, 1, 2], [3, 1.5, 1])
show("exact, absolute", decay, [0, 1, 2], [3, 1.5, 1], sigma=[1, 1, 2], absolute_sigma=True, digits=4)
show("no effect", lambda x, a, b, c: a * x + b, x, y)

show("too few", decay, [1, 2], [1, 2])
show("empty", line, [], [])
show("bad sigma", decay, x, y, sigma=np.ones(29))
show("not positive", decay, x, y, sigma=-np.eye(30))
show("lm in a box", decay, x, y, method="lm", bounds=(0, 5))
show("start outside", decay, x, y, [9, 1, 1], bounds=(0, 5))
show("bounds", decay, x, y, bounds=(5, 0))
show("method", decay, x, y, method="foo")
show("args", decay, x, y, args=(1,))
show("no names", lambda x, *b: decay(x, *b), x, y)
show("shape", lambda x, a, b: np.ones(4) * a, x, y)
show("maxfev", decay, x, y, maxfev=5)
show("max_nfev", decay, x, y, method="trf", max_nfev=2)
show("nan model", lambda x, a: a * x * np.nan, x, y, method="trf")
show("tolerances", decay, x, y, method="trf", ftol=1e-12, xtol=1e-12, x_scale=[1, 2, 3])
show("leastsq's options", decay, x, y, epsfcn=1e-14, factor=10, xtol=1e-10)


def fails(x, a, b):
    raise KeyError("mine")


show("raises", fails, x, y)

for options in {}, {"jac": gradient}, {"method": "trf"}:
    info, message, number = show("full", decay, x, y, full_output=True, digits=4, **options)
    print(type(message).__name__, number in (1, 2, 3, 4), [(k, type(v).__name__, np.shape(v)) for k, v in info.items()])
    if "fjac" in info:
        r = np.triu(info["fjac"].T[:3])
        print(info["ipvt"], info["ipvt"].dtype, np.abs(np.diag(r)).round(4), np.abs(info["qtf"]).max() < 1e-4)

# from a = 0, b has no effect at first: the search for its difference step goes where exp overflows, which is no warning's matter,
# nor an OverflowError's
show("from 0", lambda x, a, b, c: a * np.exp(b * x) + c, x, y, [0, -0.1, 0])
show("from 0, math.exp", lambda x, a, b, c: np.array([a * math.exp(b * v) + c for v in x]), x, y, [0, -0.1, 0])



# at the start the gradient is 0: a maximum of the sum of squares, 3 - 5998 a^2 + 3000000 a^4, not a minimum; and one with another parameter
def bump(x, a):
    return a * x + 1000 * a * a


for options in {}, {"method": "trf"}, {"bounds": (-1, 1)}, {"method": "dogbox"}:
    show("from a maximum", bump, [-1, 0, 1], [1, 1, 1], [0.0], digits=4, **options)
popt = curve_fit(lambda x, a, b: bump(x, a) + b * x**3, [-1, 0, 1, 2], [1, 1, 1, 1], [0.0, 0.0])[0]
print("from a saddle point", round(float(np.sum((bump(np.arange(-1.0, 3), popt[0]) + popt[1] * np.arange(-1.0, 3) ** 3 - 1) ** 2)), 5))
# a model that is flat at the start, inside the box and at its edge
for box in (0, 3), (-1, 3), (0, 1):
    show(f"flat {box}", lambda x, a: a * a * x, [1, 2, 3], [2, 4, 6.5], [0.0], method="dogbox", bounds=box)

# a maximum again, a = 0, where a step that changes the residuals by a hundredth is longer than the way to the minimum, 1
hill = lambda x, a: a * (x + a)
for h in 0.01, 0.001:
    for options in {}, {"method": "trf"}, {"method": "dogbox"}, {"bounds": (-2, 3)}:
        show(f"past the minimum {h} {options.get('method', '')}", hill, [-h, 0, h], [1, 1, 1], [0.0], **options)

# every call of the model counts, and there are no more than maxfev
def counted(f, *args, **options):
    calls = [0, 0]

    def model(*a):
        calls[0] += 1
        return f(*a)

    if "jac" in options:
        given = options["jac"]

        def slopes(*a):
            calls[1] += 1
            return given(*a)
        options["jac"] = slopes
    popt, _, info, _, ier = curve_fit(model, *args, full_output=True, **options)
    return calls, info, popt.round(4).tolist(), ier in (1, 2, 3, 4)


calls, info, *rest = counted(lambda x, a: a * x, [1, 2, 3], [2, 4, 7], [1], maxfev=5)
print("maxfev=5", calls[0], info["nfev"], *rest)
for options in {}, {"maxfev": 40}, {"maxfev": 100}, {"maxfev": 5000}, {"jac": gradient}, {"jac": gradient, "maxfev": 20}:
    calls, info, *rest = counted(decay, x, y, [1, 1, 1], **options)
    print("counts", calls[0] == info["nfev"] <= options.get("maxfev", np.inf), calls[1] == info.get("njev", 0), *rest)

# one observation
one = [2], [4]
for options in {}, {"bounds": (0, 1)}, {"sigma": [2.0]}, {"method": "dogbox"}, {"method": "trf", "loss": "cauchy"}, {"jac": lambda x, a: x[:, None]}, {"maxfev": 9}:
    for absolute in True, False:
        info = show(f"one observation {list(options)}", lambda x, a: a * x, *one, absolute_sigma=absolute, full_output=True, **options)[0]
        print([(k, np.shape(info[k])) for k in ("fvec", "fjac", "ipvt", "qtf") if k in info])


# what the caller's function raises comes back as it is
def late(x, a, b):
    global left
    left -= 1
    if left < 0:
        raise KeyError("later")
    return a * x + b


for method in "lm", "trf", "dogbox":
    show(f"raises {method}", fails, x, y, method=method)
    show(f"jac raises {method}", line, x, y, method=method, jac=fails)
    left = 4
    show(f"raises later {method}", late, x, y, method=method)
    show(f"divides {method}", lambda x, a: 1 / 0, x, y, method=method)
show("shape, dogbox", lambda x, a, b: np.ones(4) * a, x, y, method="dogbox")
show("nan model, dogbox", lambda x, a: a * x * np.nan, x, y, method="dogbox")


def brief(tag, f, x, y, *start, digits, **options):
    try:
        popt, pcov = curve_fit(f, x, y, *start, **options)
    except Exception as e:
        print(tag, type(e).__name__, str(e).replace("\n", " ").strip())
    else:
        print(tag, *(" ".join(f"{v:.{digits}g}" for v in a) for a in (popt, np.sqrt(np.diag(pcov)))), sep=" | ")


# where SciPy 1.18.1 stops short (what it says beside each)
bx = np.array([4, 2, 1, 0.5, 0.25, 0.167, 0.125, 0.1, 0.0833, 0.0714, 0.0625])
by = np.array([0.1957, 0.1947, 0.1735, 0.16, 0.0844, 0.0627, 0.0456, 0.0342, 0.0323, 0.0235, 0.0246])
# NIST's MGH09 and BoxBOD from their first starts: "Number of calls to function has reached maxfev = 1000.", and 172.5, 110.9
brief("MGH09", lambda x, a, b, c, d: a * (x**2 + x * b) / (x**2 + x * c + d), bx, by, [25, 39, 41.5, 39], digits=6)
brief("BoxBOD", lambda x, a, b: a * (1 - np.exp(-b * x)), [1, 2, 3, 5, 7, 10], [109, 149, 149, 191, 213, 224], [1, 1], digits=8)
# a model with the digits of float32 (1.68, 1.13, 0.617, and no covariance): as without the rounding
brief("few digits", lambda x, a, b, c: decay(x, a, b, c).astype(np.float32), x, y, digits=4)
# b is 0, where a difference step relative to b is lost in rounding (0.0036 and 0.2).  By hand: 0.2/17.5, 0.2 (1/6 + 6.25/17.5)
print("b is 0", np.diag(curve_fit(line, np.arange(6.0), [0, 0, 1, 0, 1, 1])[1]).round(6))
# a derivative and one sigma for all ("expected square matrix"): as without the derivative
brief("derivative, one sigma", decay, x, y, jac=gradient, sigma=0.3, digits=5)
# from a maximum with the exact derivative, where the gradient is exactly 0 (0, and 0.866 for its error); by hand: a^2 = 2999/3e6
brief("from a maximum, derivative", bump, np.array([-1.0, 0, 1]), [1, 1, 1], [0.0], jac=lambda x, a: (x + 2000 * a)[:, None], digits=5)
# the same with a longer step (0 and success for all three): a^2 = 1 - h^2/3; and with too few calls to end the search from the lower point
slope = lambda x, a: (x + 2 * a)[:, None]
brief("past the minimum, derivative", hill, np.array([-0.01, 0, 0.01]), [1, 1, 1], [0.0], jac=slope, digits=6)
brief("past the minimum, derivative, dogbox", hill, np.array([-0.01, 0, 0.01]), [1, 1, 1], [0.0], jac=slope, method="dogbox", digits=6)
brief("past the minimum, maxfev=30", hill, np.array([-0.01, 0, 0.01]), [1, 1, 1], [0.0], jac=slope, maxfev=30, digits=6)
# flat at the edge of the box (1e-10, 8e7; 0 0): a^2 = 29.5/14, its error 0.0564692/(2 a); and the line 1.5^2 x + 1
brief("flat, trf", lambda x, a: a * a * x, [1, 2, 3], [2, 4, 6.5], [0.0], bounds=(0, 3), digits=5)
print("flat, two parameters", curve_fit(lambda x, a, b: a * a * x + b, [0, 1, 2, 3], [1, 3.25, 5.5, 7.75], [0.0, 0.0], bounds=(0, 3))[0].round(5))
