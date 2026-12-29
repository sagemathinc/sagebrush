"""scipy.integrate for Sagebrush: ordinary differential equations (odeint,
solve_ivp with RK45, RK23, DOP853, Radau and BDF; solve_bvp), integrals of functions (quad, dblquad,
nquad, tplquad, cubature, tanhsinh, fixed_quad) and of samples (trapezoid, simpson and their cumulative forms, romb), sums
of series (nsum), and rules (newton_cotes, lebedev_rule).

Where things come from:
- solve_ivp and its explicit Runge-Kutta solvers follow SciPy's
  scipy/integrate/_ivp (BSD 3-Clause, see NOTICE.md): the same step-size
  control, initial step, error norms and dense output, so the steps taken
  agree with SciPy's to rounding error.  The methods are Dormand and Prince
  (1980) with Shampine's (1986) interpolant, Bogacki and Shampine (1989), and
  Hairer's DOP853 (Hairer, Norsett and Wanner, "Solving Ordinary Differential
  Equations I", 2nd ed., II.10), whose coefficients are SciPy's table.
- Radau IIA and BDF port SciPy 1.18.1's implicit solvers. The Newton
  systems use dense LU with partial pivoting. See scipy/_ivp.py and NOTICE.md.
- odeint ports SciPy 1.18.1's LSODA C rewrite of ODEPACK, including
  automatic Adams/BDF switching, counts and partial-output return paths.
  See scipy/_lsoda.py and NOTICE.md for provenance and deliberate differences.
- solve_bvp's arguments, checks, messages and result follow SciPy 1.18.1's
  scipy/integrate/_bvp.py; its solver is the kernel of
  engine/algo-boundary-bvp-collocation (lib/_packs/boundary_bvp_collocation.py).
- quad is a translation of QUADPACK's Fortran routines dqagse, dqagie, dqk21,
  dqk15i, dqpsrt and dqelg (Piessens, de Doncker-Kapenga, Uberhuber and
  Kahaner, 1983; public domain), keeping their structure, 1-based work
  arrays, control flow and constants, as SciPy's C translation of the same
  code does: 21- and 15-point Gauss-Kronrod rules, the epsilon algorithm,
  and QUADPACK's error estimates. Breakpoints and weights follow SciPy
  1.18.1's __quadpack.c (BSD-3-Clause, see _quadpack.py and NOTICE.md).
- fixed_quad applies scipy.special.roots_legendre's rule.
- simpson and the trapezoid rules follow SciPy's formulas.
- tanhsinh, nsum, cubature, cumulative_simpson, romb, newton_cotes and lebedev_rule are Sagebrush's own, with SciPy's
  arguments and results: compiled kernels, called through lib/_packs.

Options that are not implemented raise NotImplementedError; none is ignored.
(Under CPython, use SciPy itself.)"""
import cmath
import math
import warnings
from bisect import bisect_left, bisect_right
from operator import index as _index

import numpy as np
import _numpy
from scipy import _ivp, _lsoda
from _numpy import _rk_stage, _rk_bcomb, _rk_error_norm, _rk_scale, _rk_interp_q

__all__ = ["odeint", "ODEintWarning", "solve_ivp", "OdeSolution", "OdeSolver", "DenseOutput",
           "RK23", "RK45", "DOP853", "Radau", "BDF", "quad", "dblquad", "tplquad", "nquad", "IntegrationWarning",
           "trapezoid", "cumulative_trapezoid", "simpson", "ode", "complex_ode", "fixed_quad", "cubature", "tanhsinh",
           "nsum", "cumulative_simpson", "romb", "newton_cotes", "lebedev_rule", "solve_bvp"]

_EPS = 2.220446049250313e-16
_TINY = 2.2250738585072014e-308
_HUGE = 1.7976931348623157e+308


class IntegrationWarning(UserWarning):
    """A warning from quad: the requested accuracy may not have been reached."""


class ODEintWarning(Warning):
    """odeint's message, with printmessg=True."""


def _unsupported(fn, what, why=""):
    raise NotImplementedError("%s: %s is not implemented in Sagebrush%s" % (fn, what, why and "; " + why))


# ---------------------------------------------------------------- Butcher tableaus
# A[s] is the list of (k, a_sk) with a_sk != 0, so a stage adds only its terms.

def _rows(a):
    return [[(k, c) for k, c in enumerate(r) if c != 0] for r in a]


# Dormand and Prince (1980), with Shampine's (1986) interpolant P, as SciPy's RK45
_RK45 = dict(
    order=5, err_order=4, n_stages=6,
    C=[0.0, 1 / 5, 3 / 10, 4 / 5, 8 / 9, 1.0],
    A=_rows([[], [1 / 5], [3 / 40, 9 / 40], [44 / 45, -56 / 15, 32 / 9],
             [19372 / 6561, -25360 / 2187, 64448 / 6561, -212 / 729],
             [9017 / 3168, -355 / 33, 46732 / 5247, 49 / 176, -5103 / 18656]]),
    B=[35 / 384, 0.0, 500 / 1113, 125 / 192, -2187 / 6784, 11 / 84],
    E=[-71 / 57600, 0.0, 71 / 16695, -71 / 1920, 17253 / 339200, -22 / 525, 1 / 40],
    P=[[1.0, -8048581381 / 2820520608, 8663915743 / 2820520608, -12715105075 / 11282082432],
       [0.0, 0.0, 0.0, 0.0],
       [0.0, 131558114200 / 32700410799, -68118460800 / 10900136933, 87487479700 / 32700410799],
       [0.0, -1754552775 / 470086768, 14199869525 / 1410260304, -10690763975 / 1880347072],
       [0.0, 127303824393 / 49829197408, -318862633887 / 49829197408, 701980252875 / 199316789632],
       [0.0, -282668133 / 205662961, 2019193451 / 616988883, -1453857185 / 822651844],
       [0.0, 40617522 / 29380423, -110615467 / 29380423, 69997945 / 29380423]],
)

# Bogacki and Shampine (1989), with the cubic Hermite interpolant
_RK23 = dict(
    order=3, err_order=2, n_stages=3,
    C=[0.0, 1 / 2, 3 / 4],
    A=_rows([[], [1 / 2], [0.0, 3 / 4]]),
    B=[2 / 9, 1 / 3, 4 / 9],
    E=[5 / 72, -1 / 12, -1 / 9, 1 / 8],
    P=[[1.0, -4 / 3, 5 / 9], [0.0, 1.0, -2 / 3], [0.0, 4 / 3, -8 / 9], [0.0, -1.0, 1.0]],
)


def _dop853_table():
    """DOP853's coefficients (Hairer's, as tabulated in SciPy's
    integrate/_ivp/dop853_coefficients.py): 12 stages, 3 more for the
    7th-degree interpolant."""
    C = [0.0, 0.526001519587677318785587544488e-01, 0.789002279381515978178381316732e-01,
         0.118350341907227396726757197510, 0.281649658092772603273242802490,
         0.333333333333333333333333333333, 0.25, 0.307692307692307692307692307692,
         0.651282051282051282051282051282, 0.6, 0.857142857142857142857142857142, 1.0, 1.0,
         0.1, 0.2, 0.777777777777777777777777777778]
    A = [[0.0] * 16 for _ in range(16)]
    for (i, j), v in {
        (1, 0): 5.26001519587677318785587544488e-2, (2, 0): 1.97250569845378994544595329183e-2,
        (2, 1): 5.91751709536136983633785987549e-2, (3, 0): 2.95875854768068491816892993775e-2,
        (3, 2): 8.87627564304205475450678981324e-2, (4, 0): 2.41365134159266685502369798665e-1,
        (4, 2): -8.84549479328286085344864962717e-1, (4, 3): 9.24834003261792003115737966543e-1,
        (5, 0): 3.7037037037037037037037037037e-2, (5, 3): 1.70828608729473871279604482173e-1,
        (5, 4): 1.25467687566822425016691814123e-1, (6, 0): 3.7109375e-2,
        (6, 3): 1.70252211019544039314978060272e-1, (6, 4): 6.02165389804559606850219397283e-2,
        (6, 5): -1.7578125e-2, (7, 0): 3.70920001185047927108779319836e-2,
        (7, 3): 1.70383925712239993810214054705e-1, (7, 4): 1.07262030446373284651809199168e-1,
        (7, 5): -1.53194377486244017527936158236e-2, (7, 6): 8.27378916381402288758473766002e-3,
        (8, 0): 6.24110958716075717114429577812e-1, (8, 3): -3.36089262944694129406857109825,
        (8, 4): -8.68219346841726006818189891453e-1, (8, 5): 2.75920996994467083049415600797e1,
        (8, 6): 2.01540675504778934086186788979e1, (8, 7): -4.34898841810699588477366255144e1,
        (9, 0): 4.77662536438264365890433908527e-1, (9, 3): -2.48811461997166764192642586468,
        (9, 4): -5.90290826836842996371446475743e-1, (9, 5): 2.12300514481811942347288949897e1,
        (9, 6): 1.52792336328824235832596922938e1, (9, 7): -3.32882109689848629194453265587e1,
        (9, 8): -2.03312017085086261358222928593e-2, (10, 0): -9.3714243008598732571704021658e-1,
        (10, 3): 5.18637242884406370830023853209, (10, 4): 1.09143734899672957818500254654,
        (10, 5): -8.14978701074692612513997267357, (10, 6): -1.85200656599969598641566180701e1,
        (10, 7): 2.27394870993505042818970056734e1, (10, 8): 2.49360555267965238987089396762,
        (10, 9): -3.0467644718982195003823669022, (11, 0): 2.27331014751653820792359768449,
        (11, 3): -1.05344954667372501984066689879e1, (11, 4): -2.00087205822486249909675718444,
        (11, 5): -1.79589318631187989172765950534e1, (11, 6): 2.79488845294199600508499808837e1,
        (11, 7): -2.85899827713502369474065508674, (11, 8): -8.87285693353062954433549289258,
        (11, 9): 1.23605671757943030647266201528e1, (11, 10): 6.43392746015763530355970484046e-1,
        (12, 0): 5.42937341165687622380535766363e-2, (12, 5): 4.45031289275240888144113950566,
        (12, 6): 1.89151789931450038304281599044, (12, 7): -5.8012039600105847814672114227,
        (12, 8): 3.1116436695781989440891606237e-1, (12, 9): -1.52160949662516078556178806805e-1,
        (12, 10): 2.01365400804030348374776537501e-1, (12, 11): 4.47106157277725905176885569043e-2,
        (13, 0): 5.61675022830479523392909219681e-2, (13, 6): 2.53500210216624811088794765333e-1,
        (13, 7): -2.46239037470802489917441475441e-1, (13, 8): -1.24191423263816360469010140626e-1,
        (13, 9): 1.5329179827876569731206322685e-1, (13, 10): 8.20105229563468988491666602057e-3,
        (13, 11): 7.56789766054569976138603589584e-3, (13, 12): -8.298e-3,
        (14, 0): 3.18346481635021405060768473261e-2, (14, 5): 2.83009096723667755288322961402e-2,
        (14, 6): 5.35419883074385676223797384372e-2, (14, 7): -5.49237485713909884646569340306e-2,
        (14, 10): -1.08347328697249322858509316994e-4, (14, 11): 3.82571090835658412954920192323e-4,
        (14, 12): -3.40465008687404560802977114492e-4, (14, 13): 1.41312443674632500278074618366e-1,
        (15, 0): -4.28896301583791923408573538692e-1, (15, 5): -4.69762141536116384314449447206,
        (15, 6): 7.68342119606259904184240953878, (15, 7): 4.06898981839711007970213554331,
        (15, 8): 3.56727187455281109270669543021e-1, (15, 12): -1.39902416515901462129418009734e-3,
        (15, 13): 2.9475147891527723389556272149, (15, 14): -9.15095847217987001081870187138,
    }.items():
        A[i][j] = v
    B = A[12][:12]
    E3 = list(B) + [0.0]
    E3[0] -= 0.244094488188976377952755905512
    E3[8] -= 0.733846688281611857341361741547
    E3[11] -= 0.220588235294117647058823529412e-1
    E5 = [0.0] * 13
    for k, v in {0: 0.1312004499419488073250102996e-1, 5: -0.1225156446376204440720569753e+1,
                 6: -0.4957589496572501915214079952, 7: 0.1664377182454986536961530415e+1,
                 8: -0.3503288487499736816886487290, 9: 0.3341791187130174790297318841,
                 10: 0.8192320648511571246570742613e-1, 11: -0.2235530786388629525884427845e-1}.items():
        E5[k] = v
    D = [[0.0] * 16 for _ in range(4)]
    for (i, j), v in {
        (0, 0): -0.84289382761090128651353491142e+1, (0, 5): 0.56671495351937776962531783590,
        (0, 6): -0.30689499459498916912797304727e+1, (0, 7): 0.23846676565120698287728149680e+1,
        (0, 8): 0.21170345824450282767155149946e+1, (0, 9): -0.87139158377797299206789907490,
        (0, 10): 0.22404374302607882758541771650e+1, (0, 11): 0.63157877876946881815570249290,
        (0, 12): -0.88990336451333310820698117400e-1, (0, 13): 0.18148505520854727256656404962e+2,
        (0, 14): -0.91946323924783554000451984436e+1, (0, 15): -0.44360363875948939664310572000e+1,
        (1, 0): 0.10427508642579134603413151009e+2, (1, 5): 0.24228349177525818288430175319e+3,
        (1, 6): 0.16520045171727028198505394887e+3, (1, 7): -0.37454675472269020279518312152e+3,
        (1, 8): -0.22113666853125306036270938578e+2, (1, 9): 0.77334326684722638389603898808e+1,
        (1, 10): -0.30674084731089398182061213626e+2, (1, 11): -0.93321305264302278729567221706e+1,
        (1, 12): 0.15697238121770843886131091075e+2, (1, 13): -0.31139403219565177677282850411e+2,
        (1, 14): -0.93529243588444783865713862664e+1, (1, 15): 0.35816841486394083752465898540e+2,
        (2, 0): 0.19985053242002433820987653617e+2, (2, 5): -0.38703730874935176555105901742e+3,
        (2, 6): -0.18917813819516756882830838328e+3, (2, 7): 0.52780815920542364900561016686e+3,
        (2, 8): -0.11573902539959630126141871134e+2, (2, 9): 0.68812326946963000169666922661e+1,
        (2, 10): -0.10006050966910838403183860980e+1, (2, 11): 0.77771377980534432092869265740,
        (2, 12): -0.27782057523535084065932004339e+1, (2, 13): -0.60196695231264120758267380846e+2,
        (2, 14): 0.84320405506677161018159903784e+2, (2, 15): 0.11992291136182789328035130030e+2,
        (3, 0): -0.25693933462703749003312586129e+2, (3, 5): -0.15418974869023643374053993627e+3,
        (3, 6): -0.23152937917604549567536039109e+3, (3, 7): 0.35763911791061412378285349910e+3,
        (3, 8): 0.93405324183624310003907691704e+2, (3, 9): -0.37458323136451633156875139351e+2,
        (3, 10): 0.10409964950896230045147246184e+3, (3, 11): 0.29840293426660503123344363579e+2,
        (3, 12): -0.43533456590011143754432175058e+2, (3, 13): 0.96324553959188282948394950600e+2,
        (3, 14): -0.39177261675615439165231486172e+2, (3, 15): -0.14972683625798562581422125276e+3,
    }.items():
        D[i][j] = v
    return dict(order=8, err_order=7, n_stages=12, C=C[:12], A=_rows([r[:12] for r in A[:12]]),
                B=B, E3=E3, E5=E5, D=D, C_EXTRA=C[13:], A_EXTRA=_rows(A[13:]))


_DOP853 = _dop853_table()

_SAFETY = 0.9
_MIN_FACTOR = 0.2
_MAX_FACTOR = 10.0


# ---------------------------------------------------------------- the solvers' arithmetic, on lists

def _rk_step(fun, t, y, f, h, tab, K, last=None, live=None):
    """One explicit Runge-Kutta step: K[0..s] are the stages (K[s] = f(t+h, y_new)). The arithmetic is
    native (_numpy._rk_*: the same float operations in the same order); None from it means an input it
    does not take (an int, a complex, a non-finite float), and the Python loop below computes it.
    last: what calls fun at the new state, instead of fun, when changes fun makes in place there are kept.
    y is a list, or the state's own float64 array, which is read at each use, since fun may have kept it and change
    it. live: what lists a state of another kind again, for the same reason."""
    n = len(f)
    K[0] = f
    C, A = tab["C"], tab["A"]
    for s in range(1, len(C)):
        terms = A[s]
        if live is not None and s > 1:
            y = live()
        yi = _rk_stage(y, K, terms, h)
        if yi is None:
            yi = [0.0] * n
            yl = y if type(y) is list else y.tolist()
            for j in range(n):
                acc = 0.0
                for k, a in terms:
                    acc += K[k][j] * a
                yi[j] = yl[j] + acc * h
        K[s] = fun(t + C[s] * h, yi)
    if live is not None:
        y = live()
    B = tab["B"]
    y_new = _rk_bcomb(y, K, B, h)
    if y_new is None:
        y_new = [0.0] * n
        yl = y if type(y) is list else y.tolist()
        for j in range(n):
            acc = 0.0
            for k in range(len(B)):
                acc += K[k][j] * B[k]
            y_new[j] = yl[j] + h * acc
    f_new = last(t + h, y_new) if last else fun(t + h, y_new)
    K[len(C)] = f_new
    return y_new, f_new


def _rk_weights(atol, rtol, y, y_new):
    """The step's error weights, atol[j] + max(|y[j]|, |y_new[j]|) * rtol[j]."""
    scale = _rk_scale(atol, rtol, y, y_new)
    if scale is None:
        y, y_new = (v if type(v) is list else v.tolist() for v in (y, y_new))
        scale = [atol[j] + _nanmax(abs(y[j]), abs(y_new[j])) * rtol[j] for j in range(len(y))]
    return scale


def _nanmax(a, b):
    """np.maximum of two floats: NaN if either is (Python's max drops a NaN second argument)."""
    return b if b > a or b != b else a


def _absdiv(a, s):
    """abs(a / s) with NumPy's division by a zero weight (atol 0 at a zero value): inf, or NaN for 0 or NaN."""
    if s:
        return abs(a / s)
    m = abs(a)
    return math.nan if m == 0 or m != m else math.inf


def _comb(K, coefs, j):
    acc = 0.0
    for k in range(len(coefs)):
        c = coefs[k]
        if c != 0.0:
            acc += K[k][j] * c
    return acc


def _error_norm(tab, K, h, scale):
    r = _rk_error_norm(K, tab.get("E"), tab.get("E5"), tab.get("E3"), h, scale)
    if r is not None:
        return r
    n = len(scale)
    if n == 0:
        return 0.0
    if "E5" in tab:   # DOP853: the 5th- and 3rd-order estimates combined (Hairer)
        e5 = e3 = 0.0
        for j in range(n):
            a = _absdiv(_comb(K, tab["E5"], j), scale[j])
            b = _absdiv(_comb(K, tab["E3"], j), scale[j])
            e5 += a * a
            e3 += b * b
        if e5 == 0 and e3 == 0:
            return 0.0
        return abs(h) * e5 / math.sqrt((e5 + 0.01 * e3) * n)
    E = tab["E"]
    s = 0.0
    for j in range(n):
        e = _absdiv(_comb(K, E, j) * h, scale[j])
        s += e * e
    return math.sqrt(s / n)


def _decay_error(K, h, scale):
    """The error of an RK23 step on the decay that its slopes show, in tolerances as _error_norm; 0.0 if they show none.
    On y' = L (y - c), z = h L, the differences of the slopes from the first are k2: d, k3: q d, k4: s d with
    q = 3/2 + 3z/4 and s = 2 + z + z^2/3, where d is z/2 times the first slope. So q gives z and s confirms it. The
    step gives 1 + z + z^2/2 + z^3/6 for e^z, and is wrong by the difference times (y - c), which is 2 h d / z^2. The
    pair's own estimate is z^3 (1 + z) / 48 times that: too small, down to 0 at z = -1, for z in (-2, 0) only."""
    n = len(scale)
    dd = de = 0.0
    rows = []
    for j in range(n):
        if not scale[j] > 0:
            return 0.0
        k = K[0][j]
        d, e, g = ((K[i][j] - k) * h / scale[j] for i in (1, 2, 3))
        rows.append((d, e, g))
        dd += abs(d) * abs(d)
        de += (d.conjugate() * e).real
    if not 0 < dd < math.inf:
        return 0.0
    q = de / dd
    z = 4 * q / 3 - 2
    if not -2 < z < 0:
        return 0.0
    s = 2 + z + z * z / 3
    # (another equation: the slopes are off these by a tolerance or more)
    if not (_rms([e - q * d for d, e, _ in rows]) < 1 and _rms([g - s * d for d, _, g in rows]) < 1):
        return 0.0
    return 2 / (z * z) * abs(math.exp(z) - (1 + z * (1 + z * (1 / 2 + z / 6)))) * math.sqrt(dd / n)


def _rms(v):
    if not v:
        return 0.0
    s = 0.0
    for x in v:
        a = abs(x)
        s += a * a
    return math.sqrt(s / len(v))


def _initial_step(fun, t0, y0, f0, direction, order, rtol, atol, interval_length, max_step, lead=0):
    """Hairer, Norsett and Wanner's starting step (as SciPy's select_initial_step).  lead: the leading axes of length 1
    that f0 had beyond one, which y0 + h0 * f0 keeps in SciPy's, so its call of fun gets a state of shape (1, n)
    for a (1, n) f0."""
    if not y0:
        return math.inf
    if interval_length == 0.0:
        return 0.0
    scale = [atol[j] + abs(y0[j]) * rtol[j] for j in range(len(y0))]
    d0 = _rms([y0[j] / scale[j] for j in range(len(y0))])
    d1 = _rms([f0[j] / scale[j] for j in range(len(y0))])
    h0 = 1e-6 if d0 < 1e-5 or d1 < 1e-5 else 0.01 * d0 / d1
    h0 = min(h0, interval_length)
    y1 = [y0[j] + h0 * direction * f0[j] for j in range(len(y0))]
    f1 = fun(t0 + h0 * direction, y1, (1,) * lead + (len(y0),)) if lead else fun(t0 + h0 * direction, y1)
    d2 = _rms([(f1[j] - f0[j]) / scale[j] for j in range(len(y0))])
    # (NumPy's division, as SciPy's: an infinite derivative makes d1 infinite and h0 zero, and x / 0 is inf, or NaN
    # for 0 or NaN; the step is then too small, status -1, not a ZeroDivisionError)
    d2 = d2 / h0 if h0 else (math.inf if d2 > 0 else math.nan)
    if d1 <= 1e-15 and d2 <= 1e-15:
        h1 = max(1e-6, h0 * 1e-3)
    else:
        m = max(d1, d2)
        h1 = (0.01 / m) ** (1 / (order + 1)) if m else math.inf
    return min(100 * h0, h1, interval_length, max_step)


class _RkInterp:
    """y(t_old + x h) = y_old + h Q [x, x^2, ...] (RK45, RK23).

    Near the float range, Q's sums (or h Q) can overflow although y is finite: Qs is then Q of the
    stages scaled by 2**-e (exact), and a component that comes out non-finite is evaluated as
    2**e (y_old 2**-e + h Qs [x, ...]), which, without overflow, is the same arithmetic."""

    def __init__(self, t_old, t, y_old, Q, e=0, Qs=None):
        self.t_old, self.t, self.h, self.y_old, self.Q = t_old, t, t - t_old, y_old, Q
        self.e, self.Qs = e, Qs

    def at(self, t):
        x = _ivp.interp_x(t, self.t_old, self.h)
        h = self.h
        y_old = _values(self.y_old, len(self.Q))
        out = []
        for j, row in enumerate(self.Q):
            v = y_old[j] + h * _rk_poly(row, x)
            if self.Qs is not None and not cmath.isfinite(v):
                if isinstance(v, complex):   # part by part: scaling would flush a tiny finite part
                    v = complex(self._part(y_old, j, x, "real"), self._part(y_old, j, x, "imag"))
                else:
                    v = _rk_ldexp(_rk_ldexp(y_old[j], -self.e) + h * _rk_poly(self.Qs[j], x), self.e)
            out.append(v)
        return out

    def _part(self, y_old, j, x, part):
        """The real or imaginary part of component j: unscaled where finite, else scaled."""
        y = getattr(y_old[j], part)
        v = y + self.h * _rk_poly([getattr(q, part) for q in self.Q[j]], x)
        if math.isfinite(v):
            return v
        ys = _rk_ldexp(y, -self.e)
        return _rk_ldexp(ys + self.h * _rk_poly([getattr(q, part) for q in self.Qs[j]], x), self.e)


def _rk_ldexp(v, e):
    """v * 2**e for a float or complex v, which is +-inf (not an error) when it overflows."""
    if isinstance(v, complex):
        return complex(_rk_ldexp(v.real, e), _rk_ldexp(v.imag, e))
    try:
        return math.ldexp(v, e)
    except OverflowError:
        return math.copysign(math.inf, v)


def _rk_exp(v):
    """The binary exponent of max(|re v|, |im v|) (0 for 0), or None if that is not finite."""
    m = max(abs(v.real), abs(v.imag))
    return math.frexp(m)[1] if math.isfinite(m) else None


def _rk_poly(row, x):
    p = x
    acc = 0.0
    for q in row:
        acc += q * p
        p *= x
    return acc


class _Dop853Interp:
    def __init__(self, t_old, t, y_old, F):
        self.t_old, self.t, self.h, self.y_old, self.F = t_old, t, t - t_old, y_old, F

    def at(self, t):
        x = _ivp.interp_x(t, self.t_old, self.h)
        n = len(self.F[0])
        y_old = _values(self.y_old, n)
        y = [0.0] * n
        for i, f in enumerate(reversed(self.F)):
            m = x if i % 2 == 0 else 1 - x
            for j in range(n):
                y[j] = (y[j] + f[j]) * m
        return [y[j] + y_old[j] for j in range(n)]


class _ConstInterp:
    def __init__(self, t_old, t, y):
        self.t_old, self.t, self.y_old = t_old, t, y

    def at(self, t):
        return self.y_old.ravel().tolist()


def _values(a, n):
    """The list of n values that a solver's array (a state or a derivative) broadcasts to, leading axes of length 1
    dropped."""
    if type(a) is np.ndarray and a.shape == (n,) and a.dtype.kind in "fc":
        return a.tolist()
    if n == 0:
        return []
    if not isinstance(a, np.ndarray):
        # (what a user put in the array's place: NumPy's sum of it and a step gives its values, or its TypeError)
        a = a + np.zeros(n)
    while a.ndim > 1 and a.shape[0] == 1:
        a = a[0]
    if a.dtype.kind not in "fc":
        a = a.astype(float)
    if a.ndim > 1 or (a.ndim and a.shape[0] not in (1, n)):
        raise ValueError("could not broadcast input array from shape (%s) into shape (%d,)"
                         % (",".join(map(str, a.shape)) + ("," if a.ndim == 1 else ""), n))
    return np.broadcast_to(a, (n,)).tolist()


def _interpolant(tab, fun, t_old, t, y_old, state, h, K, start):
    """The dense output of the step from (t_old, y_old) to t, whose stages are K. state(): the lists y and f at t, read
    after the calls of fun made here. start: the array that y_old lists, which the interpolant reads at each
    evaluation, as SciPy's does."""
    n = len(y_old)
    if "D" not in tab:
        P = tab["P"]

        def q_of(K):
            Q = _rk_interp_q(K, P, n)
            if Q is None:
                Q = [[_comb(K, [P[k][c] for k in range(len(P))], j) for c in range(len(P[0]))] for j in range(n)]
            return Q

        Q = q_of(K)
        # stages (or h times them, or y_old) near the float range: also keep Q of the stages scaled
        # by 2**-e, so that the interpolant can avoid an overflow of a finite solution
        # (by exponents, since the product of the magnitudes can itself overflow)
        ek = [_rk_exp(K[k][j]) for k in range(len(P)) for j in range(n)]
        ey = [_rk_exp(v) for v in y_old]
        e = 0
        if None not in ek and None not in ey:
            e = max([max(ek or [0]) + _rk_exp(max(1.0, abs(h)))] + ey) - 1000
        if e > 0:
            Ks = [[_rk_ldexp(v, -e) for v in K[k]] for k in range(len(P))]
            return _RkInterp(t_old, t, start, Q, e, q_of(Ks))
        return _RkInterp(t_old, t, start, Q)
    ns = tab["n_stages"]
    for s, c in enumerate(tab["C_EXTRA"]):
        idx = ns + 1 + s
        terms = tab["A_EXTRA"][s]
        yi = [y_old[j] + sum(K[k][j] * a for k, a in terms) * h for j in range(n)]
        K[idx] = fun(t_old + c * h, yi)
    f_old = K[0]
    y, f = state()
    F = [[0.0] * n for _ in range(7)]
    for j in range(n):
        dy = y[j] - y_old[j]
        F[0][j] = dy
        F[1][j] = h * f_old[j] - dy
        F[2][j] = 2 * dy - h * (f[j] + f_old[j])
    for i, drow in enumerate(tab["D"]):
        for j in range(n):
            F[3 + i][j] = h * _comb(K, drow, j)
    return _Dop853Interp(t_old, t, start, F)


def _wrap_fun(fun, n, is_complex, y_first, args, vectorized, who):
    """fun as a function of (t, list) returning a list; fun itself gets an ndarray."""
    conv = complex if is_complex else float
    dtype = complex if is_complex else float

    # (a float64 array of the state's n values, or a 0-d one, the common returns: their list in one runtime call, the
    # values the conversions below give)
    fast = not vectorized and not is_complex
    # (lead[0]: the leading axes of length 1 that the last return had beyond one, which SciPy's initial step keeps in
    # y0 + h0 * f0, the state its second call of fun gets)
    # (lead[1]: solve_ivp's derivative at a live state, when fun returned an array: that array itself, as SciPy keeps it.
    # It may be the state, a view of it, or a buffer fun fills at every call, and then changes with that. None for ode's
    # integrators, which copy the values)
    lead = [0, None]
    # (every rule but solve_ivp's takes a 0-d return only for a one-value state)
    strict = who != "solve_ivp"

    def scalars(r):
        """Whether fun's return takes the list path: a list of n scalars or 0-d arrays."""
        return not vectorized and type(r) is list and len(r) == n and all(
            isinstance(v, (complex, float, int)) or (isinstance(v, np.ndarray) and v.ndim == 0) for v in r)

    def g(t, y, shape=None, live=None):
        # (live: the state's own array, given to fun itself, as SciPy gives it, so that a change fun makes in place is
        # a change of the state; every other call gets a fresh array of y)
        ya = np.array(y, dtype=dtype) if live is None else live
        if vectorized:
            ya = ya[:, None] if shape is None else ya.reshape(shape)[:, None]
        elif shape is not None:
            ya = ya.reshape(shape)
        lead[0] = 0
        lead[1] = None
        r = fun(ya, t, *args) if y_first else fun(t, ya, *args)
        if live is not None and not strict and isinstance(r, np.ndarray):
            # (SciPy's asarray, and for vectorized its ravel: a copy only when the dtype or the layout needs one)
            a = r if r.dtype == dtype else r.astype(dtype)
            lead[1] = a if not vectorized else a.reshape(-1) if a.flags.c_contiguous else a.ravel()
        if fast:
            out = _numpy.rhs_floats(r, n, strict)
            if out is not None:
                if live is not None and not strict and lead[1] is None and type(r) is not list:
                    lead[1] = np.asarray(r, dtype=dtype)
                return out
        # (convert's list path, here too: a list's conversion costs no further call)
        if scalars(r):
            try:
                return [conv(v) for v in r]
            except TypeError:
                pass
        out = convert(r, True)
        if live is not None and not strict and lead[1] is None:
            lead[1] = np.asarray(r, dtype=dtype)
            if vectorized:
                lead[1] = lead[1].ravel()
        return out

    def convert(r, tried=False):
        """What fun returned, as the list of n values: g's conversion (tried: after g's fast and list paths), which
        the native ode core (src/runtime/rkode.ts) also calls for a return off its own fast paths."""
        if fast and not tried:
            out = _numpy.rhs_floats(r, n, strict)
            if out is not None:
                return out
        if strict and not is_complex and isinstance(r, np.ndarray) and r.dtype.kind not in "biuf":
            # (odeint's and ode's integrators cast an array safely, as SciPy's: a complex, object, string or bytes one
            # is refused, whatever its shape)
            raise TypeError("Cannot cast %s from %r to dtype('float64') according to the rule 'safe'"
                            % ("scalar" if r.ndim == 0 else "array data", r.dtype))
        if not tried and scalars(r):
            # (a list of scalars or 0-d arrays; one holding arrays of values takes the general path, whose asarray gives
            # its shape)
            try:
                return [conv(v) for v in r]
            except TypeError:
                pass
        a = np.asarray(r, dtype=dtype)
        if vectorized:
            a = a.ravel()
        if a.shape != (n,):
            if who == "odeint":
                # (odeint's rule, SciPy's: one-dimensional or a scalar, holding y0's number of values; a scalar for a
                # one-value state, as a course's delay-equation helper returns)
                if a.ndim > 1:
                    raise RuntimeError("The array returned by func must be one-dimensional, but got ndim=%d." % a.ndim)
                if a.size != n:
                    raise RuntimeError("The size of the array returned by func (%d) does not match the size of y0 (%d)."
                                       % (a.size, n))
                a = a.reshape(n)
            elif n == 0:
                # (an empty state's steps never store a derivative, so SciPy takes any shape there)
                return []
            elif who == "vode":
                # (ode's vode, SciPy's: one-dimensional or a scalar, holding exactly y0's number of values)
                if a.ndim > 1 or a.size != n:
                    raise ValueError("DVODE function must return array of length NEQ")
                a = a.reshape(n)
            elif who == "dopri":
                # (ode's dopri5 and dop853, SciPy's: any shape, its first n values in C order; extra ones are ignored.
                # Fewer than n leave SciPy's integrator reading values never returned, so they are refused)
                if a.size < n:
                    raise ValueError("ode: the function returned an array of size %d; dopri5 and dop853 need at least "
                                     "the size of y0, %d" % (a.size, n))
                a = a.ravel()[:n]
            else:
                # (solve_ivp's: SciPy stores what fun returns into an array of y0's shape, K[s] = f, so NumPy's
                # assignment rule: leading axes of length 1 dropped, then broadcast; a scalar or one value is every
                # value's derivative, a (1, n) array a (n,) one)
                s = tuple(a.shape)
                while s and s[0] == 1:
                    s = s[1:]
                if len(s) > 1 or (s and s[0] != n):
                    raise ValueError("could not broadcast input array from shape (%s) into shape (%d,)"
                                     % (",".join(str(d) for d in s) + ("," if len(s) == 1 else ""), n))
                lead[0] = max(a.ndim - 1, 0)
                a = np.broadcast_to(a.reshape(s), (n,))
        return a.tolist()
    g.convert = convert
    g.lead = lead
    return g


# ---------------------------------------------------------------- solve_ivp's solver classes

class DenseOutput:
    """The solution between two steps, as a function of t (a float or 1-D array)."""

    def __init__(self, t_old, t, impl=None, is_complex=False):
        self.t_old = t_old
        self.t = t
        self.t_min = min(t, t_old)
        self.t_max = max(t, t_old)
        self._impl = impl
        self._dtype = complex if is_complex else float

    def __call__(self, t):
        t = np.asarray(t)
        if t.ndim > 1:
            raise ValueError("`t` must be a float or a 1-D array.")
        if getattr(self, "_impl", None) is None:
            return self._call_impl(t)
        if t.ndim == 0:
            return np.array(self._impl.at(float(t)), dtype=self._dtype)
        if isinstance(self._impl, _ivp.RadauInterp):
            return self._impl.at_many(np.asarray(t, dtype=float))
        cols = [self._impl.at(float(v)) for v in t.tolist()]
        n = len(self._impl.y_old)
        return np.array(cols, dtype=self._dtype).reshape(len(cols), n).T

    def _call_impl(self, t):
        """The values at t, a 0-d or 1-d array: what a user's own subclass defines."""
        raise NotImplementedError


class OdeSolver:
    """Base class of solve_ivp's solvers: step() advances one step."""
    TOO_SMALL_STEP = "Required step size is less than spacing between numbers."
    # (_wrap_fun's rule for what fun returns; ode sets its integrator's on the instance before __init__)
    _fun_rule = "solve_ivp"
    _keep_first = False

    def __init__(self, fun, t0, y0, t_bound, vectorized, support_complex=False):
        self._set_state(t0, y0, t_bound, support_complex)
        self.vectorized = vectorized
        g = _wrap_fun(fun, self.n, self._complex, False, (), vectorized, self._fun_rule)
        self._conv = g.convert

        def counted(t, y, shape=None, live=None):
            self.nfev += 1
            return g(t, y, shape, live)
        self._counted = counted
        counted.lead = g.lead
        dtype = complex if self._complex else float

        # SciPy's three forms of fun, for a user's solver: fun counts its calls in nfev, fun_vectorized takes one state
        # per column. Each gives the array fun returned, not a copy.
        def wrapped(t, y):
            return np.asarray(fun(t, y), dtype=dtype)

        if vectorized:
            def fun_single(t, y):
                return wrapped(t, y[:, None]).ravel()
            fun_vectorized = wrapped
        else:
            fun_single = wrapped

            def fun_vectorized(t, y):
                f = np.empty_like(y)
                for i, yi in enumerate(y.T):
                    f[:, i] = wrapped(t, yi)
                return f

        def fun_public(t, y):
            self.nfev += 1
            return self.fun_single(t, y)

        self.fun = self._own_fun = fun_public
        self.fun_single = self._own_single = fun_single
        self.fun_vectorized = fun_vectorized

    def _stage_fun(self):
        """What the steps call for fun: a function of (t, list), counted in nfev. That of __init__'s fun, unless a user
        put another one in its place (s.fun or s.fun_single)."""
        if self.fun is self._own_fun and self.fun_single is self._own_single:
            return self._counted
        g = _wrap_fun(lambda t, y: self.fun(t, y), self.n, self._complex, False, (), False, self._fun_rule)
        return g

    def _set_state(self, t0, y0, t_bound, support_complex):
        """The part of __init__ that depends on t0, y0 and t_bound (ode.integrate's restart redoes only this)."""
        self.t_old = None
        self.t = float(t0)
        y0 = np.asarray(y0)
        is_complex = y0.dtype.kind == "c"
        if is_complex and not support_complex:
            raise ValueError("`y0` is complex, but the chosen solver does not support integration in a complex domain.")
        if y0.ndim != 1:
            raise ValueError("`y0` must be 1-dimensional.")
        conv = complex if is_complex else float
        values = [conv(v) for v in y0.tolist()]
        if not all(cmath.isfinite(v) for v in values):
            raise ValueError("All components of the initial state `y0` must be finite.")
        # (SciPy's solvers start from the caller's own array when it has the state's dtype; ode's integrators copy it)
        self._complex = is_complex
        self.n = len(values)
        self.y = y0 if self._fun_rule == "solve_ivp" and y0.dtype == np.dtype(conv) else np.array(values, dtype=conv)
        self.t_bound = float(t_bound)
        self.direction = (1.0 if t_bound > t0 else -1.0) if t_bound != t0 else 1.0
        self.status = "running"
        self.nfev = 0
        self.njev = 0
        self.nlu = 0

    # The state is the array y, an ordinary attribute, as in SciPy: user code may write to it, replace it, keep it, or
    # define it as a property. The steps read its values each time they need them (_state) and hold no other copy.
    def _state(self, y):
        """The list of n values of the state y."""
        if isinstance(y, np.ndarray) and y.dtype.kind == "c" and not self._complex:
            raise NotImplementedError("%s: a complex state for a solver that started from a real one is not supported "
                                      "in Sagebrush; start it from a complex y0" % type(self).__name__)
        return _values(y, self.n)

    @property
    def step_size(self):
        return None if self.t_old is None else abs(self.t - self.t_old)

    def step(self):
        """One step; returns None, or a message if the solver failed."""
        if self.status != "running":
            raise RuntimeError("Attempt to step on a failed or finished solver.")
        if self.n == 0 or self.t == self.t_bound:
            self.t_old = self.t
            self.t = self.t_bound
            message = None
            self.status = "finished"
        else:
            t = self.t
            success, message = self._step_impl()
            if not success:
                self.status = "failed"
            else:
                self.t_old = t
                if self.direction * (self.t - self.t_bound) >= 0:
                    self.status = "finished"
        return message

    def dense_output(self):
        if self.t_old is None:
            raise RuntimeError("Dense output is available after a successful step was made.")
        if self.n == 0 or self.t == self.t_old:
            return DenseOutput(self.t_old, self.t, _ConstInterp(self.t_old, self.t, self.y), self._complex)
        return self._dense_output_impl()

    def _step_impl(self):
        """One step, (success, message): what a user's own solver defines."""
        raise NotImplementedError

    def _dense_output_impl(self):
        """The last step's DenseOutput: what a user's own solver defines, if it has one."""
        raise NotImplementedError


class _RungeKutta(OdeSolver):
    _tab = None

    def __init__(self, fun, t0, y0, t_bound, max_step=math.inf, rtol=1e-3, atol=1e-6, vectorized=False,
                 first_step=None, **extraneous):
        if extraneous:
            warnings.warn("The following arguments have no effect for a chosen solver: %s."
                          % ", ".join("`%s`" % x for x in extraneous), stacklevel=3)
        super().__init__(fun, t0, y0, t_bound, vectorized, support_complex=True)
        self.y_old = None
        if max_step <= 0:
            raise ValueError("`max_step` must be positive.")
        self.max_step = float(max_step)
        self._rtol, self._atol, self._rtol_raised = _tolerances(rtol, atol, self.n)
        self._first_step = first_step
        self._begin(t0, t_bound)

    def _restart(self, t0, y0, t_bound):
        """Start again at (t0, y0) towards t_bound, exactly as a new solver with the same fun and options would: the
        wrapped fun and the validated tolerances are kept; the first step is chosen afresh."""
        self._set_state(t0, y0, t_bound, True)
        self.y_old = None
        self._begin(t0, t_bound)

    def _begin(self, t0, t_bound):
        first_step = self._first_step
        self._class_f = hasattr(type(self), "f")
        # (vode and lsoda keep only what the very first call of f after set_initial_value changes in place)
        self._keep = self._fun_rule in ("solve_ivp", "dopri")
        fun = self._stage_fun()
        y = self.y
        self._set_f(fun, fun(self.t, self._state(y), None, y if self._keep or self._keep_first else None))
        tab = self._tab
        if first_step is None:
            f = self._f_list()
            self.h_abs = _initial_step(fun, self.t, self._state(self.y), f, self.direction, tab["err_order"],
                                       self._rtol, self._atol, abs(self.t_bound - self.t), self.max_step,
                                       fun.lead[0])
        else:
            if first_step <= 0:
                raise ValueError("`first_step` must be positive.")
            if first_step > abs(t_bound - t0):
                raise ValueError("`first_step` exceeds bounds.")
            self.h_abs = float(first_step)
        # (RK23's first step, while it is one that _initial_step chose, is checked by _decay_error too)
        self._start_check = tab is _RK23 and first_step is None
        self._K = [None] * (len(tab["C"]) + 1 + len(tab.get("C_EXTRA", ())))
        self._error_exponent = -1 / (tab["err_order"] + 1)
        self.h_previous = None

    # The derivative at the state: the list _f, and the array f that users see. f is an attribute of the solver only, as
    # in SciPy (a class that has one, a property of a subclass or a mixin, is given each new f). When fun returned an
    # array (_fa), f is that array and the steps read it (_f_list); otherwise it is made when asked for.
    def _set_f(self, fun, values):
        self._f = values
        self._fa = fun.lead[1]
        self.__dict__.pop("f", None)
        if self._class_f:
            self.f = self._f_array()

    def _f_array(self):
        return np.array(self._f, dtype=complex if self._complex else float) if self._fa is None else self._fa

    def _f_list(self):
        f = self.f if self._class_f else self.__dict__.get("f", self._fa)
        return self._f if f is None else _values(f, self.n)

    def __getattr__(self, name):
        if name == "f" and "_fa" in self.__dict__ and not self._class_f:
            f = self.f = self._f_array()
            return f
        other = getattr(super(), "__getattr__", None)
        if other is not None:
            return other(name)
        raise AttributeError("%r object has no attribute %r" % (type(self).__name__, name))

    def _step_impl(self):
        t, y, tab, n = self.t, self.y, self._tab, self.n
        fun, dtype, keep = self._stage_fun(), complex if self._complex else float, self._keep
        shape = None
        read = None
        if type(y) is np.ndarray and y.shape == (n,) and y.dtype == dtype:
            yl = y
        else:
            yl = self._state(y)
            if keep:
                def read():
                    return self._state(y)
                if isinstance(y, np.ndarray) and y.ndim > 1:
                    # (a state a user gave leading axes: the stages have them too)
                    shape = np.broadcast_shapes(y.shape, (n,))
        stage = fun if shape is None else lambda t, y: fun(t, y, shape)
        box = [None]

        def last(t, y):
            """fun at a step's new state: fun gets the array that s.y is after the step (ode's vode and lsoda: a copy),
            and what it changes there in place is the state's."""
            box[0] = a = np.array(y, dtype=dtype) if shape is None else np.array(y, dtype=dtype).reshape(shape)
            f = fun(t, y, shape, a if keep else None)
            return f

        rtol, atol = self._rtol, self._atol
        min_step = 10 * abs(math.nextafter(t, self.direction * math.inf) - t)
        if self.h_abs > self.max_step:
            h_abs = self.max_step
        elif self.h_abs < min_step:
            h_abs = min_step
        else:
            h_abs = self.h_abs
        accepted = rejected = False
        # (_decay_error's refusal: the step to come back to, and whether the smallest step has been tried)
        refused, smallest = None, False
        while not accepted:
            if not h_abs >= min_step:  # (a NaN step, from a NaN derivative, too: it would never be accepted)
                return False, self.TOO_SMALL_STEP
            h = h_abs * self.direction
            t_new = t + h
            if self.direction * (t_new - self.t_bound) > 0:
                t_new = self.t_bound
            h = t_new - t
            h_abs = abs(h)
            _, f_new = _rk_step(stage, t, yl, self._f_list(), h, tab, self._K, last, read)
            if read is not None:
                yl = read()
            scale = _rk_weights(atol, rtol, yl, box[0] if shape is None else self._state(box[0]))
            err = _error_norm(tab, self._K, h, scale)
            if err < 1 and self._start_check:
                # (it only refuses, and only where a smaller step is allowed: any other step goes on with SciPy's
                # numbers)
                other = _decay_error(self._K, h, scale) if h_abs > min_step and not smallest else 0.0
                if other >= 1:
                    err = other
                    if refused is None:
                        refused = h_abs, rejected
            if err < 1:
                factor = _MAX_FACTOR if err == 0 else min(_MAX_FACTOR, _SAFETY * err ** self._error_exponent)
                if rejected:
                    factor = min(1, factor)
                h_abs *= factor
                accepted = True
            else:
                larger = h_abs > min_step
                h_abs *= max(_MIN_FACTOR, _SAFETY * err ** self._error_exponent)
                rejected = True
                if refused is not None and not h_abs >= min_step:
                    # (this check must not end the run: the smallest step is tried, and then SciPy's own is taken)
                    if larger and not smallest:
                        h_abs, smallest = min_step, True
                    else:
                        (h_abs, rejected), refused, self._start_check = refused, None, False
        self._start_check = False
        self.h_previous = h
        self.y_old = y
        self.t = t_new
        self.y = box[0]
        self.h_abs = h_abs
        self._set_f(fun, f_new)
        return True, None

    def _dense_output_impl(self):
        return DenseOutput(self.t_old, self.t,
                           _interpolant(self._tab, self._stage_fun(), self.t_old, self.t, self._state(self.y_old),
                                        lambda: (self._state(self.y), self._f_list()), self.h_previous, self._K,
                                        self.y_old), self._complex)


class RK45(_RungeKutta):
    """Explicit Runge-Kutta method of order 5(4) (Dormand and Prince), with a
    4th-order interpolant; solve_ivp's default."""
    _tab = _RK45
    order = 5
    error_estimator_order = 4
    n_stages = 6


class RK23(_RungeKutta):
    """Explicit Runge-Kutta method of order 3(2) (Bogacki and Shampine), with
    cubic Hermite interpolation."""
    _tab = _RK23
    order = 3
    error_estimator_order = 2
    n_stages = 3


class DOP853(_RungeKutta):
    """Explicit Runge-Kutta method of order 8 (Hairer's DOP853), with a
    7th-order interpolant; for tight tolerances."""
    _tab = _DOP853
    order = 8
    error_estimator_order = 7
    n_stages = 12


class _Implicit(OdeSolver):
    """Shared setup for SciPy's dense implicit solvers (see scipy._ivp)."""

    def __init__(self, fun, t0, y0, t_bound, max_step=math.inf, rtol=1e-3, atol=1e-6,
                 jac=None, jac_sparsity=None, vectorized=False, first_step=None, **extraneous):
        if jac_sparsity is not None:
            _unsupported(type(self).__name__, "jac_sparsity", "requires scipy.sparse")
        if extraneous:
            warnings.warn("The following arguments have no effect for a chosen solver: %s."
                          % ", ".join("`%s`" % x for x in extraneous), stacklevel=3)
        self._set_state(t0, y0, t_bound, self._support_complex)
        # solve_ivp supplies Python floats. Standalone solvers also accept
        # NumPy times, whose precision controls the minimum usable step.
        self.t, self.t_bound = t0, t_bound
        self.direction = np.sign(t_bound - t0) if t_bound != t0 else 1
        self.vectorized = vectorized
        dtype = complex if self._complex else float

        # Calls used for finite differences are excluded from nfev. Only
        # these calls can pass more than one column to a vectorized RHS.
        def single(t, y):
            if vectorized:
                return np.asarray(fun(t, y[:, None]), dtype=dtype).ravel()
            return np.asarray(fun(t, y), dtype=dtype)

        def batch(t, y):
            if vectorized:
                return np.asarray(fun(t, y), dtype=dtype)
            f = np.empty_like(y)
            for i, yi in enumerate(y.T):
                col = single(t, yi)
                shape = col.shape
                while len(shape) > 1 and shape[0] == 1:
                    shape = shape[1:]
                if col.ndim > 1 and (len(shape) > 1 or (shape and shape[0] not in (1, self.n))):
                    raise ValueError("could not broadcast input array from shape %s into shape (%d,)"
                                     % (str(shape).replace(" ", ""), self.n))
                f[:, i] = col
            return f

        def counted(t, y):
            self.nfev += 1
            return self.fun_single(t, y)

        self.fun = counted
        self.fun_single = single
        self.fun_vectorized = batch
        if max_step <= 0:
            raise ValueError("`max_step` must be positive.")
        self.max_step = float(max_step)
        r = self.rtol = np.asarray(rtol)
        if r.dtype.kind == "U":
            _ivp.string_comparison("Float64DType", reverse=not isinstance(rtol, np.ndarray))
        if rtol is None:
            raise TypeError("'>' not supported between instances of 'float' and 'NoneType'")
        if np.any(_ivp.less(r, 100 * _EPS)):
            warnings.warn("At least one element of `rtol` is too small. Setting `rtol = np.maximum(rtol, %s)`."
                          % (100 * _EPS), stacklevel=3)
            self.rtol = np.maximum(self.rtol, 100 * _EPS)
        self.atol = np.asarray(atol)
        if self.atol.ndim > 0 and self.atol.shape != (self.n,):
            raise ValueError("`atol` has wrong shape.")
        if self.atol.dtype.kind == "U":
            _ivp.string_comparison("_PyLongDType")
        if np.any(_ivp.less(self.atol, 0)):
            raise ValueError("`atol` must be positive.")
        y = self.y
        f = self.fun(self.t, y)
        if self._reuse_f:
            # (Radau: the first step size and Jacobian read s.f, which a property may have changed)
            self.f = f
            f = self.f
        if first_step is None:
            self.h_abs = _ivp.initial_step(self.fun, self.t, y, f, self.direction, self._initial_order,
                                           self.rtol, self.atol, abs(self.t_bound - self.t), self.max_step)
        else:
            if first_step <= 0:
                raise ValueError("`first_step` must be positive.")
            if first_step > abs(self.t_bound - self.t):
                raise ValueError("`first_step` exceeds bounds.")
            self.h_abs = float(first_step)
        self.h_abs_old = None
        self.error_norm_old = None
        # SciPy uses the original argument for this scalar comparison,
        # even when validate_tol raised the relative tolerance.
        if self.rtol.size == 0:
            raise ValueError("The truth value of an empty array is ambiguous. "
                             "Use `array.size > 0` to check that an array is not empty.")
        if np.any(r == 0):
            op = "divide" if isinstance(rtol, (np.ndarray, list, tuple)) else "scalar divide"
            _ivp.divide_by_zero(op)
        if isinstance(rtol, (np.ndarray, np.generic)) and np.any(_ivp.less(r, 0)):
            op = "sqrt" if isinstance(rtol, np.ndarray) else "scalar power"
            np.linalg._fp_error("invalid", "power" if r.dtype.kind == "i" else op)
        with np.errstate(all="ignore"):
            root = rtol ** 0.5
            self.newton_tol = max(np.float64(10 * _EPS) / rtol, min(0.03, root))

        self.jac_factor = None
        if jac is None:
            def numerical(t, y, f=None):
                self.njev += 1
                if f is None:
                    f = single(t, y)
                J, self.jac_factor = _ivp.num_jac(batch, t, y, f, self.atol, self.jac_factor)
                return J
            self.jac = numerical
            self.J = numerical(self.t, y, f if self._reuse_f else None)
        else:
            def as_matrix(value):
                try:
                    return np.asarray(value, dtype=dtype)
                except TypeError as exc:
                    if str(exc) == "can't convert complex to float":
                        raise TypeError("float() argument must be a string or a real number, not 'complex'") from exc
                    raise

            def supplied(t, y, f=None):
                self.njev += 1
                return as_matrix(jac(t, y))
            self.jac = supplied if callable(jac) else None
            self.J = supplied(self.t, y) if callable(jac) else as_matrix(jac)
            if self.J.shape != (self.n, self.n):
                raise ValueError("`jac` is expected to have shape %s, but actually has %s."
                                 % ((self.n, self.n), self.J.shape))
        self.I = np.eye(self.n, dtype=dtype)
        self._start(y, f)

    def lu(self, a):
        self.nlu += 1
        return _ivp.lu_factor(a)


class Radau(_Implicit):
    """Fifth-order Radau IIA with embedded third-order error control and
    cubic dense output. Accepts a constant, callable or numerical Jacobian."""
    _support_complex = False
    _initial_order = 3
    _reuse_f = True

    def _start(self, y, f):
        self.y_old = None
        self.f = f
        self.sol = None
        self.current_jac = True
        self.LU_real = None
        self.LU_complex = None
        self.Z = None

    def _step_impl(self):
        t = self.t
        y = self.y
        f = self.f

        max_step = self.max_step
        atol = self.atol
        rtol = self.rtol

        min_step = 10 * abs(np.nextafter(t, self.direction * np.inf) - t)
        if self.h_abs > max_step:
            h_abs = max_step
            h_abs_old = None
            error_norm_old = None
        elif self.h_abs < min_step:
            h_abs = min_step
            h_abs_old = None
            error_norm_old = None
        else:
            h_abs = self.h_abs
            h_abs_old = self.h_abs_old
            error_norm_old = self.error_norm_old

        J = self.J
        LU_real = self.LU_real
        LU_complex = self.LU_complex

        current_jac = self.current_jac
        jac = self.jac

        rejected = False
        while True:
            if h_abs < min_step:
                return False, self.TOO_SMALL_STEP

            h = h_abs * self.direction
            t_new = t + h

            if self.direction * (t_new - self.t_bound) > 0:
                t_new = self.t_bound

            h = t_new - t
            h_abs = abs(h)

            if self.sol is None:
                Z0 = np.zeros((3, y.shape[0]))
            else:
                Z0 = self.sol(t + h * _ivp.C).T - y

            scale = atol + np.abs(y) * rtol

            converged = False
            while not converged:
                if LU_real is None or LU_complex is None:
                    LU_real = self.lu(_ivp.MU_REAL / h * self.I - J)
                    LU_complex = self.lu(_ivp.MU_COMPLEX / h * self.I - J)

                converged, n_iter, Z, rate = _ivp.solve_collocation_system(
                    self.fun, t, y, h, Z0, scale, self.newton_tol,
                    LU_real, LU_complex)

                if not converged:
                    if current_jac:
                        break

                    J = self.jac(t, y, f)
                    current_jac = True
                    LU_real = None
                    LU_complex = None

            if not converged:
                h_abs *= 0.5
                LU_real = None
                LU_complex = None
                continue

            y_new = y + Z[-1]
            ZE = Z.T.dot(_ivp.E) / h
            error = _ivp.solve_lu(LU_real, f + ZE)
            scale = atol + np.maximum(np.abs(y), np.abs(y_new)) * rtol
            error_norm = _ivp.norm(error / scale)
            safety = 0.9 * (2 * _ivp.RADAU_MAXITER + 1) / (2 * _ivp.RADAU_MAXITER + n_iter)

            if rejected and error_norm > 1:
                error = _ivp.solve_lu(LU_real, self.fun(t, y + error) + ZE)
                error_norm = _ivp.norm(error / scale)

            if error_norm > 1:
                factor = _ivp.predict_factor(h_abs, h_abs_old, error_norm, error_norm_old)
                h_abs *= max(_MIN_FACTOR, safety * factor)

                LU_real = None
                LU_complex = None
                rejected = True
            else:
                break

        recompute_jac = jac is not None and n_iter > 2 and rate > 1e-3

        factor = _ivp.predict_factor(h_abs, h_abs_old, error_norm, error_norm_old)
        factor = min(_MAX_FACTOR, safety * factor)

        if not recompute_jac and factor < 1.2:
            factor = 1
        else:
            LU_real = None
            LU_complex = None

        f_new = self.fun(t_new, y_new)
        if recompute_jac:
            J = jac(t_new, y_new, f_new)
            current_jac = True
        elif jac is not None:
            current_jac = False

        self.h_abs_old = self.h_abs
        self.error_norm_old = error_norm

        self.h_abs = h_abs * factor

        self.y_old = y

        self.t = t_new
        self.y = y_new
        self.f = f_new

        self.Z = Z

        self.LU_real = LU_real
        self.LU_complex = LU_complex
        self.current_jac = current_jac
        self.J = J

        self.t_old = t
        self.sol = DenseOutput(t, self.t, _ivp.RadauInterp(t, self.t, y, Z))
        return True, None

    def _dense_output_impl(self):
        return self.sol


class BDF(_Implicit):
    """Variable-order (1 to 5) backward differentiation with NDF accuracy
    enhancement and quasi-constant steps. Supports complex initial states."""
    _support_complex = True
    _initial_order = 1
    _reuse_f = False

    def _start(self, y, f):
        kappa = np.array([0, -0.1850, -1/9, -0.0823, -0.0415, 0])
        self.gamma = np.hstack((0, np.cumsum(1 / np.arange(1, _ivp.MAX_ORDER + 1))))
        self.alpha = (1 - kappa) * self.gamma
        self.error_const = kappa * self.gamma + 1 / np.arange(1, _ivp.MAX_ORDER + 2)

        D = np.zeros((_ivp.MAX_ORDER + 3, self.n), dtype=y.dtype)
        D[0] = y
        D[1] = f * self.h_abs * self.direction
        self.D = D

        self.order = 1
        self.n_equal_steps = 0
        self.LU = None

    def _step_impl(self):
        t = self.t
        D = self.D

        max_step = self.max_step
        min_step = 10 * abs(np.nextafter(t, self.direction * np.inf) - t)
        if self.h_abs > max_step:
            h_abs = max_step
            _ivp.change_D(D, self.order, max_step / self.h_abs)
            self.n_equal_steps = 0
        elif self.h_abs < min_step:
            h_abs = min_step
            _ivp.change_D(D, self.order, min_step / self.h_abs if self.h_abs else math.inf)
            self.n_equal_steps = 0
        else:
            h_abs = self.h_abs

        atol = self.atol
        rtol = self.rtol
        order = self.order

        alpha = self.alpha
        gamma = self.gamma
        error_const = self.error_const

        J = self.J
        LU = self.LU
        current_jac = self.jac is None

        while True:
            if h_abs < min_step:
                return False, self.TOO_SMALL_STEP

            h = h_abs * self.direction
            t_new = t + h

            if self.direction * (t_new - self.t_bound) > 0:
                t_new = self.t_bound
                _ivp.change_D(D, order, abs(t_new - t) / h_abs)
                self.n_equal_steps = 0
                LU = None

            h = t_new - t
            h_abs = abs(h)

            y_predict = np.sum(D[:order + 1], axis=0)

            scale = atol + rtol * np.abs(y_predict)
            psi = np.dot(D[1: order + 1].T, gamma[1: order + 1]) / alpha[order]

            converged = False
            c = h / alpha[order]
            while not converged:
                if LU is None:
                    LU = self.lu(self.I - c * J)

                converged, n_iter, y_new, d = _ivp.solve_bdf_system(
                    self.fun, t_new, y_predict, c, psi, LU,
                    scale, self.newton_tol)

                if not converged:
                    if current_jac:
                        break
                    J = self.jac(t_new, y_predict)
                    LU = None
                    current_jac = True

            if not converged:
                factor = 0.5
                h_abs *= factor
                _ivp.change_D(D, order, factor)
                self.n_equal_steps = 0
                LU = None
                continue

            safety = 0.9 * (2 * _ivp.BDF_MAXITER + 1) / (2 * _ivp.BDF_MAXITER + n_iter)

            scale = atol + rtol * np.abs(y_new)
            error = error_const[order] * d
            error_norm = _ivp.norm(error / scale)

            if error_norm > 1:
                factor = max(_MIN_FACTOR,
                             safety * error_norm ** (-1 / (order + 1)))
                h_abs *= factor
                _ivp.change_D(D, order, factor)
                self.n_equal_steps = 0
                # As we didn't have problems with convergence, we don't
                # reset LU here.
            else:
                break

        self.n_equal_steps += 1

        self.t = t_new
        self.y = y_new

        self.h_abs = h_abs
        self.J = J
        self.LU = LU

        # d is the new difference of order k+1. Accumulate it down the
        # table using D^{j+1} y_n = D^j y_n - D^j y_{n-1}.
        D[order + 2] = d - D[order + 1]
        D[order + 1] = d
        for i in reversed(range(order + 1)):
            D[i] += D[i + 1]

        if self.n_equal_steps < order + 1:
            return True, None

        if order > 1:
            error_m = error_const[order - 1] * D[order]
            error_m_norm = _ivp.norm(error_m / scale)
        else:
            error_m_norm = np.inf

        if order < _ivp.MAX_ORDER:
            error_p = error_const[order + 1] * D[order + 2]
            error_p_norm = _ivp.norm(error_p / scale)
        else:
            error_p_norm = np.inf

        error_norms = (error_m_norm, error_norm, error_p_norm)
        factors = [math.inf if v == 0 else v ** (-1 / (order + i))
                   for i, v in enumerate(error_norms)]

        delta_order = factors.index(max(factors)) - 1
        order += delta_order
        self.order = order

        factor = min(_MAX_FACTOR, safety * max(factors))
        self.h_abs *= factor
        _ivp.change_D(D, order, factor)
        self.n_equal_steps = 0
        self.LU = None

        return True, None

    def _dense_output_impl(self):
        return DenseOutput(self.t_old, self.t,
                           _ivp.BdfInterp(self.t, self.h_abs * self.direction, self.order, self.D), self._complex)


def _tolerances(rtol, atol, n):
    """rtol and atol as lists of n floats (validated as SciPy's validate_tol), and whether rtol was raised."""
    r = np.asarray(rtol, dtype=float)
    if r.ndim > 0 and r.shape != (n,):
        raise ValueError("`rtol` has wrong shape.")
    rl = [float(r)] * n if r.ndim == 0 else [float(v) for v in r.tolist()]
    raised = any(v < 100 * _EPS for v in rl)
    if raised:
        warnings.warn("At least one element of `rtol` is too small. Setting `rtol = np.maximum(rtol, %s)`."
                      % (100 * _EPS), stacklevel=4)
        rl = [max(v, 100 * _EPS) for v in rl]
    a = np.asarray(atol, dtype=float)
    if a.ndim > 0 and a.shape != (n,):
        raise ValueError("`atol` has wrong shape.")
    al = [float(a)] * n if a.ndim == 0 else [float(v) for v in a.tolist()]
    if any(v < 0 for v in al):
        raise ValueError("`atol` must be positive.")
    return rl, al, raised


class OdeSolution:
    """The solution of solve_ivp(..., dense_output=True) on its whole interval:
    sol(t) for a float or a 1-D array of times."""

    def __init__(self, ts, interpolants, alt_segment=False):
        ts = [float(v) for v in np.asarray(ts).tolist()]
        d = [b - a for a, b in zip(ts, ts[1:])]
        if not ((len(ts) == 2 and ts[0] == ts[-1]) or all(x > 0 for x in d) or all(x < 0 for x in d)):
            raise ValueError("`ts` must be strictly increasing or decreasing.")
        self.n_segments = len(interpolants)
        if len(ts) != self.n_segments + 1:
            raise ValueError("Numbers of time stamps and interpolants don't match.")
        self.ts = np.array(ts)
        self.interpolants = interpolants
        if ts[-1] >= ts[0]:
            self.t_min, self.t_max, self.ascending = ts[0], ts[-1], True
            self._side = "right" if alt_segment else "left"
            self._sorted = ts
        else:
            self.t_min, self.t_max, self.ascending = ts[-1], ts[0], False
            self._side = "left" if alt_segment else "right"
            self._sorted = ts[::-1]

    def _segment(self, t):
        ind = (bisect_left if self._side == "left" else bisect_right)(self._sorted, t)
        seg = min(max(ind - 1, 0), self.n_segments - 1)
        return seg if self.ascending else self.n_segments - 1 - seg

    def __call__(self, t):
        t = np.asarray(t)
        if t.ndim == 0:
            return self.interpolants[self._segment(float(t))](float(t))
        if t.ndim > 1:
            raise ValueError("`t` must be a float or a 1-D array.")
        if not t.size:
            raise ValueError("need at least one array to concatenate")
        ip = self.interpolants
        if any(getattr(v, "_impl", None) is None for v in ip):
            # (a user's own DenseOutput: called once per segment, with that segment's times)
            where = {}
            for i, v in enumerate(t.tolist()):
                where.setdefault(self._segment(float(v)), []).append(i)
            parts = [(ix, np.asarray(ip[k](t[ix]))) for k, ix in where.items()]
            out = np.empty((parts[0][1].shape[0], t.size), dtype=np.result_type(*[v for _, v in parts]))
            for ix, v in parts:
                out[:, ix] = v
            return out
        cols = [ip[self._segment(v)]._impl.at(v) for v in [float(x) for x in t.tolist()]]
        dt = ip[0]._dtype if ip else float
        n = len(cols[0]) if cols else 0
        return np.array(cols, dtype=dt).reshape(len(cols), n).T


class OdeResult(dict):
    """solve_ivp's result: a dict whose keys are also attributes (t, y, sol,
    t_events, y_events, nfev, njev, nlu, status, message, success)."""

    def __getattr__(self, name):
        try:
            return self[name]
        except KeyError as e:
            raise AttributeError(name) from e

    __setattr__ = dict.__setitem__
    __delattr__ = dict.__delitem__

    def __repr__(self):
        order = ["message", "success", "status"]

        def key(item):
            k = item[0].lower()
            return order.index(k) if k in order else len(order)
        items = sorted(self.items(), key=key)
        if not items:
            return "OdeResult()"
        m = max(len(k) for k, _ in items) + 1
        return "\n".join(k.rjust(m) + ": " + _indent(_rich(v, m + 2), m + 2) for k, v in items)

    def __dir__(self):
        return list(self.keys())


def _indent(s, n):
    return ("\n" + " " * n).join(s.split("\n"))


# SciPy's result printing: numpy's str with linewidth 76 - indent, edgeitems
# 2, threshold 12 and floats as format_float_scientific(precision=3,
# pad_left=2, unique=False); lists of arrays print their repr.

def _sci(x):
    x = float(x)
    if math.isnan(x):
        return "       nan"
    if math.isinf(x):
        return "       inf" if x > 0 else "      -inf"
    s = "%.3e" % x
    return s if s.startswith("-") else " " + s


def _rich(v, n):
    width = 76 - n
    if isinstance(v, np.ndarray):
        return _fmt_array(v, width, " ", " ")
    if isinstance(v, list) and v and all(isinstance(a, np.ndarray) for a in v):
        return "[" + ", ".join("array(" + _fmt_array(a, width, " " * 7, ", ") + ")" for a in v) + "]"
    return str(v)


def _fmt_array(a, width, prefix, sep):
    """numpy's _formatArray for float (or int) arrays, as SciPy prints results."""
    if a.dtype.kind in "iub":
        words = [str(x) for x in a.ravel().tolist()]
        fmt = None
    else:
        fmt = _sci
    summarize = a.size > 12
    shape = a.shape
    if len(shape) == 0:
        return fmt(a.item()) if fmt else str(a.item())
    flat = a.tolist()

    def item(x):
        return fmt(x) if fmt else str(x)
    if fmt is None:
        w = max((len(str(x)) for x in a.ravel().tolist()), default=0)

        def item(x):  # noqa: F811
            return str(x).rjust(w)

    def rec(sub, depth, hang, cw):
        if depth == len(shape):
            return item(sub)
        nhang = hang + " "
        nw = cw - 1
        L = len(sub)
        show = summarize and 4 < L
        lead, trail = (2, 2) if show else (0, L)
        if depth == len(shape) - 1:
            ew = cw - max(len(sep.rstrip()), 1)
            s = ""
            line = hang

            def ext(s, line, word):
                if len(line) + len(word) > ew and len(line) > len(hang):
                    s += line.rstrip() + "\n"
                    line = hang
                return s, line + word
            for i in range(lead):
                s, line = ext(s, line, rec(sub[i], depth + 1, nhang, nw))
                line += sep
            if show:
                s, line = ext(s, line, "...")
                line += sep
            for i in range(trail, 1, -1):
                s, line = ext(s, line, rec(sub[-i], depth + 1, nhang, nw))
                line += sep
            s, line = ext(s, line, rec(sub[-1], depth + 1, nhang, nw))
            s += line
        else:
            s = ""
            lsep = sep.rstrip() + "\n" * (len(shape) - depth - 1)
            for i in range(lead):
                s += hang + rec(sub[i], depth + 1, nhang, nw) + lsep
            if show:
                s += hang + "..." + lsep
            for i in range(trail, 1, -1):
                s += hang + rec(sub[-i], depth + 1, nhang, nw) + lsep
            s += hang + rec(sub[-1], depth + 1, nhang, nw)
        return "[" + s[len(hang):] + "]"
    if a.size == 0:
        return "[]"
    return rec(flat, 0, prefix, width)


# ---------------------------------------------------------------- solve_ivp

_METHODS = {"RK23": RK23, "RK45": RK45, "DOP853": DOP853, "Radau": Radau, "BDF": BDF}
_MESSAGES = {0: "The solver successfully reached the end of the integration interval.",
             1: "A termination event occurred."}


def _event_value(v):
    # (a float of its own, as SciPy's compiled root finder reads each value: a 0-d array would be changed in place
    # through its other names in _brentq; a NumPy complex scalar gives its real part)
    if isinstance(v, (str, bytes)):
        raise TypeError("must be real number, not %s" % type(v).__name__)
    return float(v)


def _event_sign(v):
    # (a float with the value's own sign, as SciPy compares the values themselves with 0: a Decimal too small for a
    # float is not a zero, and a complex number with real part 0 is ordered by its imaginary part)
    if isinstance(v, np.ndarray) and v.size == 1:
        v = v.item()
    f = _event_value(v)
    cplx = isinstance(v, (complex, np.complexfloating))
    if cplx and v.imag != v.imag:
        return math.nan
    if f == 0:
        w = v.imag if cplx else v
        if w != 0:
            return 5e-324 if w > 0 else -5e-324 if w < 0 else math.nan
    return f


def _brentq(f, a, b, xtol, rtol, maxiter=100):
    """A root of f in [a, b], where f changes sign: Brent's method (Brent,
    "Algorithms for Minimization without Derivatives", 1973, ch. 4).  A NaN
    value is SciPy's ValueError, not a root."""
    def value(x):
        v = f(x)
        if v != v and not isinstance(v, complex):
            raise ValueError("The function value at x=%s is NaN; solver cannot continue." % x)
        return v
    fpre, fcur = value(a), value(b)
    # Brent needs real signs. NumPy's lexicographic complex ordering
    # would let an imaginary component create a spurious event.
    product = fpre * fcur
    if isinstance(product, np.complexfloating) or (isinstance(product, np.ndarray) and product.dtype.kind == "c"):
        raise TypeError("ufunc 'greater' not supported for complex input")
    if product > 0:
        raise ValueError("f(a) and f(b) must have different signs")
    if fpre == 0:
        return a
    if fcur == 0:
        return b
    xpre, xcur = a, b
    xblk = fblk = spre = scur = 0.0
    for _ in range(maxiter):
        if fpre != 0 and fcur != 0 and (fpre < 0) != (fcur < 0):
            xblk, fblk = xpre, fpre
            spre = scur = xcur - xpre
        if abs(fblk) < abs(fcur):
            xpre, xcur, xblk = xcur, xblk, xcur
            fpre, fcur, fblk = fcur, fblk, fcur
        delta = (xtol + rtol * abs(xcur)) / 2
        sbis = (xblk - xcur) / 2
        if fcur == 0 or abs(sbis) < delta:
            return xcur
        if abs(spre) > delta and abs(fcur) < abs(fpre):
            if xpre == xblk:
                stry = -fcur * (xcur - xpre) / (fcur - fpre)
            else:
                dpre = (fpre - fcur) / (xpre - xcur)
                dblk = (fblk - fcur) / (xblk - xcur)
                stry = -fcur * (fblk * dblk - fpre * dpre) / (dblk * dpre * (fblk - fpre))
            if 2 * abs(stry) < min(abs(spre), 3 * abs(sbis) - delta):
                spre, scur = scur, stry
            else:
                spre = scur = sbis
        else:
            spre = scur = sbis
        xpre, fpre = xcur, fcur
        xcur += scur if abs(scur) > delta else (delta if sbis > 0 else -delta)
        fcur = value(xcur)
    raise RuntimeError("solve_ivp: locating an event did not converge in %d iterations" % maxiter)


def solve_ivp(fun, t_span, y0, method="RK45", t_eval=None, dense_output=False, events=None,
              vectorized=False, args=None, **options):
    """Solve the initial value problem y' = fun(t, y), y(t0) = y0, for t in
    t_span = (t0, tf).

    method is "RK45" (the default), "RK23", "DOP853", "Radau", "BDF"
    or a solver class. Radau and BDF accept a dense jac (matrix or callable)
    or estimate it by finite differences. LSODA and non-None jac_sparsity
    are not implemented.
    t_eval gives the times at which to store the solution (by default, the
    steps taken); dense_output=True adds sol, the solution as a function;
    events are functions event(t, y) whose zeros are located (attributes
    terminal and direction as in SciPy).  args are passed to fun and the
    events.  Options: rtol (1e-3), atol (1e-6), max_step, first_step.

    Returns an OdeResult with t, y (one row per component), sol, t_events,
    y_events, nfev, njev, nlu, status, message and success.

    >>> sol = solve_ivp(lambda t, y: -0.5 * y, [0, 10], [2.0, 4.0, 8.0])
    >>> sol.y[:, -1]
    """
    if isinstance(method, str):
        if method == "LSODA":
            _unsupported("solve_ivp", "method=%r (an implicit method for stiff problems)" % method,
                         "use Radau or BDF for stiff problems")
        if method not in _METHODS:
            raise ValueError("`method` must be one of %s or OdeSolver class." % {**_METHODS, "LSODA": None})
        method = _METHODS[method]
    elif not (isinstance(method, type) and issubclass(method, OdeSolver)):
        raise ValueError("`method` must be one of %s or OdeSolver class." % list(_METHODS))
    t0, tf = map(float, t_span)
    if args is not None:
        try:
            args = tuple(args)
        except TypeError as exp:
            raise TypeError("Supplied 'args' cannot be unpacked. Please supply `args` as a tuple (e.g. `args=(%s,)`)"
                            % (args,)) from exp
        user_fun = fun

        def fun(t, x):
            return user_fun(t, x, *args)
        if "jac" in options and callable(options["jac"]):
            jac = options["jac"]
            options["jac"] = lambda t, x: jac(t, x, *args)
    te = None
    if t_eval is not None:
        te = np.asarray(t_eval)
        if te.ndim != 1:
            raise ValueError("`t_eval` must be 1-dimensional.")
        # Preserve the explicit solvers' float-convertible grids when
        # native comparison fails (e.g. strings or wrapped integer diffs).
        # DOP853 also accumulates in the state dtype in place.
        explicit = issubclass(method, _RungeKutta)
        legacy = (method is DOP853 and te.dtype.kind in "Oc" or
                  explicit and te.dtype.kind == "c" and isinstance(t_eval, np.ndarray) and np.any(te.imag))
        if not legacy:
            try:
                _ivp.validate_grid(te, t0, tf)
            except (TypeError, ValueError):
                if not explicit or te.dtype.kind not in "biuOU":
                    raise
                legacy = True
        if legacy:
            te = np.asarray(t_eval, dtype=float)
            _ivp.validate_grid(te, t0, tf)
        te_dtype = te.dtype
        te = te.tolist()
        if tf > t0:
            te_i = 0
        else:
            te = te[::-1]
            te_i = len(te)
        # NumPy searchsorted places NaN after all finite times.
        te_keys = te
        if not legacy and any(v != v for v in te):
            te_keys = [math.inf if v != v else v for v in te]
        if te_dtype.kind == "c":
            te_keys = [(v.real, v.imag) for v in te_keys]
    solver = method(fun, t0, y0, tf, vectorized=vectorized, **options)
    # (what SciPy reports as the first state and gives the events there: the caller's y0, which is the state's own array
    # when the caller gave an array of the state's dtype. For a list, an array of it, which events can calculate with)
    start = y0 if isinstance(y0, np.ndarray) else np.array(y0, dtype=complex if solver._complex else float)
    if te is None:
        ts, ys = [t0], [None]
    else:
        ts, ys = [], []
        ti = [t0]
        own_ys = []  # (the values of a user's own DenseOutput, an array per step)
    interpolants = []
    if events is not None:
        if callable(events):
            events = (events,)
        max_events, event_dir = [], []
        for ev in events:
            terminal = getattr(ev, "terminal", None)
            event_dir.append(getattr(ev, "direction", 0))
            if terminal is None or terminal == 0:
                max_events.append(math.inf)
            elif int(terminal) == terminal and terminal > 0:
                max_events.append(terminal)
            else:
                raise ValueError("The `terminal` attribute of each event must be a boolean or positive integer.")
        if args is not None:
            events = [(lambda t, x, ev=ev: ev(t, x, *args)) for ev in events]
        event_count = [0] * len(events)
        # (size-1 array: its element; ndarray.__float__ is 0-d only as NumPy 2.5.1's, this code relied on size-1)
        g = [_event_sign(v) for v in (ev(t0, start) for ev in events)]
        t_events = [[] for _ in events]
        y_events = [[] for _ in events]
    else:
        t_events = y_events = None
    status = None
    message = None
    while status is None:
        message = solver.step()
        if solver.status == "finished":
            status = 0
        elif solver.status == "failed":
            status = -1
            break
        t_old, t = solver.t_old, solver.t
        y = solver.y
        sol = solver.dense_output() if dense_output else None
        if dense_output:
            interpolants.append(sol)
        if events is not None:
            # (size-1 array: its element; ndarray.__float__ is 0-d only as NumPy 2.5.1's, this code relied on size-1)
            g_new = [_event_sign(v) for v in (ev(t, y) for ev in events)]
            active = []
            for i in range(len(events)):
                up = g[i] <= 0 <= g_new[i]
                down = g[i] >= 0 >= g_new[i]
                d = event_dir[i]
                if (up and d > 0) or (down and d < 0) or ((up or down) and d == 0):
                    active.append(i)
            if active:
                if sol is None:
                    sol = solver.dense_output()
                for i in active:
                    event_count[i] += 1
                roots = [_brentq(lambda tt, ev=events[i]: _event_value(ev(tt, sol(tt))), t_old, t, 4 * _EPS, 4 * _EPS)
                         for i in active]
                terminate = False
                if any(event_count[i] >= max_events[i] for i in active):
                    order = sorted(range(len(active)), key=lambda k: roots[k] if t > t_old else -roots[k])
                    active = [active[k] for k in order]
                    roots = [roots[k] for k in order]
                    stop = next(k for k, i in enumerate(active) if event_count[i] >= max_events[i])
                    active, roots = active[:stop + 1], roots[:stop + 1]
                    terminate = True
                for i, r in zip(active, roots):
                    t_events[i].append(r)
                    y_events[i].append(sol(r))
                if terminate:
                    status = 1
                    t = roots[-1]
                    y = sol(t)
            g = g_new
        if te is None:
            if not (len(ts) > 1 and ts[-1] == t and dense_output):
                ts.append(t)
                # (the state's own array, as SciPy: its values are read at the end, so a solver that updates one array
                # in place gives the last ones at every time)
                ys.append(y)
            elif interpolants:
                interpolants.pop()
        else:
            key = (t, 0) if te_dtype.kind == "c" else t
            if solver.direction > 0:
                new_i = bisect_right(te_keys, key)
                step_ts = te[te_i:new_i]
            else:
                new_i = bisect_left(te_keys, key)
                step_ts = te[new_i:te_i][::-1]
            if step_ts:
                if sol is None:
                    sol = solver.dense_output()
                ip = getattr(sol, "_impl", None)
                if ip is None:
                    if ys:
                        own_ys.append(np.array(ys).T)
                        ys = []
                    ts.extend(step_ts)
                    own_ys.append(sol(np.array(step_ts, dtype=te_dtype)))
                    step_ts = ()
                for v in step_ts:
                    ts.append(v)
                    # On the first interval t_old is a Python float. NumPy
                    # subtracts it in the grid dtype before dividing by h.
                    if t_old == t0 and te_dtype in (np.float32, np.complex64):
                        v = te_dtype.type(v)
                    ys.append(ip.at(v))
                te_i = new_i
        if te is not None and dense_output:
            ti.append(t)
    message = _MESSAGES.get(status, message)
    dt = complex if solver._complex else float
    if te is None:
        ys[0] = start
        if all(type(v) is np.ndarray and v.shape == (solver.n,) and v.dtype.kind in "biufc" for v in ys):
            ys = [v.tolist() for v in ys]
        else:
            ys = np.vstack(ys).tolist()
    if t_events is not None:
        t_events = [np.array(x, dtype=float) for x in t_events]
        y_events = [np.array([v.tolist() for v in x], dtype=dt) if x else np.zeros((0,)) for x in y_events]
    t_arr = np.array(ts, dtype=float if te is None else te_dtype)
    if te is not None and te_dtype.kind in "Oc" and t0 != tf:
        dt = object if te_dtype.kind == "O" else complex
    y_arr = np.array(ys, dtype=dt).reshape(len(ys), solver.n).T if ys else np.zeros((solver.n, 0), dtype=dt)
    if te is not None and not ts:
        t_arr, y_arr = [], []
    elif te is not None and own_ys:
        if ys:
            own_ys.append(np.array(ys).T)
        y_arr = np.hstack(own_ys)
    elif te is None and len(ys) == 1:
        # No successful step. SciPy stacks only the original y0.
        y_arr = np.asarray(y0).reshape(solver.n, 1)
    if dense_output:
        sol = OdeSolution(ts if te is None else ti, interpolants, alt_segment=method is BDF)
    else:
        sol = None
    return OdeResult(t=t_arr, y=y_arr, sol=sol, t_events=t_events, y_events=y_events, nfev=solver.nfev,
                     njev=solver.njev, nlu=solver.nlu, status=status, message=message, success=status >= 0)


# ---------------------------------------------------------------- odeint

# ode's integrators: the names SciPy has, each with its tolerances' defaults (rtol, atol) and its step budget per
# integrate() call (nsteps); Sagebrush integrates every one with an embedded Runge-Kutta pair (Dormand and Prince's
# 5(4), or for dop853 Hairer's 8(5,3)). The requested rtol and atol control Sagebrush's embedded Runge-Kutta
# solver. Accepting vode(method='bdf') or lsoda does not provide SciPy's stiff/multistep algorithms or guarantee
# matching results within those tolerances (each integrate() call with one says so, as a RuntimeWarning).
_ODE_INTEGRATORS = {"vode": (1e-6, 1e-12, 500), "lsoda": (1e-6, 1e-12, 500), "dopri5": (1e-6, 1e-12, 500),
                    "dop853": (1e-6, 1e-12, 500)}
# (each integrator's return codes for success and for its step budget used up, and SciPy's warning then)
_ODE_CODES = {"vode": (2, -1, "vode: Excess work done on this call. (Perhaps wrong MF.)"),
              "lsoda": (2, -1, "lsoda: Excess work done on this call (perhaps wrong Dfun type)."),
              "dopri5": (1, -2, "dopri5: larger nsteps is needed"),
              "dop853": (1, -2, "dop853: larger nsteps is needed")}
# Which core runs ode's Runge-Kutta solver work in integrate(): "native" (src/runtime/rkode.ts, the same float
# operations in the same order as this module's _restart, step and their helpers, through _numpy) or "python" (this
# module, the reference; test/ode-rk-native-core.test.ts compares the two).
_ODE_CORE = "native"


# The options each integrator takes, as SciPy 1.18.1's constructors: calling one refuses another integrator's
# option with SciPy's TypeError. All four accept method, which only vode reads.
class vode:
    def __init__(self, method="adams", with_jacobian=False, rtol=None, atol=None, lband=None, uband=None, order=None,
                 nsteps=None, max_step=None, min_step=None, first_step=None):
        pass


class lsoda:
    def __init__(self, with_jacobian=False, rtol=None, atol=None, lband=None, uband=None, nsteps=None, max_step=None,
                 min_step=None, first_step=None, ixpr=None, max_hnil=None, max_order_ns=None, max_order_s=None,
                 method=None):
        pass


class dopri5:
    def __init__(self, rtol=None, atol=None, nsteps=None, max_step=None, first_step=None, safety=None, ifactor=None,
                 dfactor=None, beta=None, method=None, verbosity=None):
        pass


class dop853:
    def __init__(self, rtol=None, atol=None, nsteps=None, max_step=None, first_step=None, safety=None, ifactor=None,
                 dfactor=None, beta=None, method=None, verbosity=None):
        pass


_ODE_OPTIONS = {"vode": vode, "lsoda": lsoda, "dopri5": dopri5, "dop853": dop853}
del vode, lsoda, dopri5, dop853


def _ode_options(it):
    """ode's integrator settings by value: an option array or list changed in place compares unequal"""
    def value(v):
        if v is None or type(v) in (bool, int, str):
            return (type(v), v)
        if type(v) is float:
            return ("f", v.hex() if v == v else "nan")
        if type(v) is np.ndarray and v.dtype.kind in "biuf":
            return ("a", str(v.dtype), v.shape, v.tobytes())
        if type(v) in (list, tuple):
            return (type(v), tuple(value(e) for e in v))
        # (anything else, whose value may change unseen (an object array, a number-like object): never equal, so
        # the solver is built afresh at every call, as master's)
        return object()
    return tuple((k, value(it[k])) for k in sorted(it))


class ode:
    """A generic interface to ODE integrators, as SciPy's scipy.integrate.ode: y' = f(t, y, *f_params).

        r = ode(f).set_integrator("vode", method="bdf")
        r.set_initial_value(y0, t0).set_f_params(2.0)
        while r.successful() and r.t < t1:
            r.integrate(r.t + dt)

    The integrators "vode" (the default), "lsoda", "dopri5" and "dop853" are accepted with their options; Sagebrush
    integrates each with an embedded Runge-Kutta pair (Dormand and Prince's 5(4); for "dop853", Hairer's 8(5,3)).
    The requested rtol and atol control Sagebrush's embedded Runge-Kutta solver. Accepting vode(method='bdf') or
    lsoda does not provide SciPy's stiff/multistep algorithms or guarantee matching results within those
    tolerances; each integrate() call with one of them gives a RuntimeWarning saying so. rtol, atol, nsteps,
    max_step and first_step are used. vode's method is checked but does not change the solver; with_jacobian,
    lband, uband, order, min_step, ixpr, max_hnil, max_order_ns, max_order_s, safety, ifactor, dfactor, beta and
    verbosity are accepted but ignored. "zvode", set_solout, step=True and relax=True raise NotImplementedError. A subclass may override integrate and
    set_initial_value and call these, as SciPy's allows."""

    def __init__(self, f, jac=None):
        self.stiff = 0
        self.f = f
        self.jac = jac
        self.f_params = ()
        self.jac_params = ()
        self._y = np.array([], dtype=float)
        self.t = 0.0
        self._integrator = None
        self._success = None
        self._code = None
        self._solver = None

    def __getstate__(self):
        # (pickled and copied without the kept solver, which holds a local function and belongs to this object; a
        # subclass's slots as object's state gives them)
        state = object.__getstate__(self)
        d, slots = state if isinstance(state, tuple) else (state, None)
        if d:
            d = {k: v for k, v in d.items() if k not in ("_solver", "_solver_busy")}
        if slots:
            slots = {k: v for k, v in slots.items() if k not in ("_solver", "_solver_busy")}
        return (d, slots) if isinstance(state, tuple) else d

    @property
    def y(self):
        return self._y

    def set_initial_value(self, y, t=0.0):
        """Set the initial conditions y(t) = y."""
        y = np.asarray(y, dtype=complex if np.iscomplexobj(y) else float)
        if y.ndim == 0:
            y = y.reshape(1)
        self._y = y
        self.t = t
        self._solver = None
        self._first = True
        if self._integrator is None:
            self.set_integrator("")
        self._success = True
        return self

    def set_integrator(self, name, **integrator_params):
        """Set the integrator by name, with its options."""
        if name == "":
            name = "vode"
        if name == "zvode":
            raise NotImplementedError("scipy.integrate.ode: the zvode integrator is not supported in Sagebrush")
        if name not in _ODE_INTEGRATORS:
            # (SciPy's: a warning, and the integrator unchanged)
            warnings.warn("No integrator name match with %r or is not available." % (name,), UserWarning, stacklevel=2)
            return self
        _ODE_OPTIONS[name](**integrator_params)
        method = integrator_params.get("method", "adams")
        if name == "vode" and method not in ("adams", "bdf"):
            raise ValueError("Unknown integration method %s" % (method,))
        rtol, atol, nsteps = _ODE_INTEGRATORS[name]
        p = integrator_params
        self._integrator = {"name": name, "method": method, "rtol": p.get("rtol", rtol), "atol": p.get("atol", atol),
                            "nsteps": int(p.get("nsteps", nsteps)), "max_step": p.get("max_step", 0.0) or math.inf,
                            "first_step": p.get("first_step", 0.0) or None}
        self._solver = None
        self._first = True
        self._success = True
        return self

    def set_f_params(self, *args):
        """Set extra parameters for f: f(t, y, *args)."""
        self.f_params = args
        self._solver = None
        return self

    def set_jac_params(self, *args):
        """Set extra parameters for the Jacobian (accepted: Sagebrush's integrators don't call it)."""
        self.jac_params = args
        self._solver = None
        return self

    def set_solout(self, solout):
        raise NotImplementedError("scipy.integrate.ode.set_solout is not supported in Sagebrush")

    def integrate(self, t, step=False, relax=False):
        """Integrate from the current t to t; returns y(t) (also self.y), and self.t is t."""
        if step or relax:
            raise NotImplementedError("scipy.integrate.ode.integrate: step= and relax= are not supported in Sagebrush")
        if self._integrator is None:
            self.set_integrator("")
        it = self._integrator
        t = float(t)
        ok, excess, words = _ODE_CODES[it["name"]]
        if t == self.t or self._y.size == 0:
            self.t = t
            self._success, self._code = True, ok
            return self._y
        if it["name"] == "lsoda" or (it["name"] == "vode" and it["method"] == "bdf"):
            # (no silent substitution: a stiff method asked for, a non-stiff solver used, said each call)
            what = "lsoda" if it["name"] == "lsoda" else "vode(method='bdf')"
            warnings.warn("scipy.integrate.ode: %s is integrated with a non-stiff Runge-Kutta solver in Sagebrush, "
                          "not SciPy's stiff/multistep method" % what, RuntimeWarning, stacklevel=2)
        f, args = self.f, self.f_params
        first, self._first = getattr(self, "_first", True), False
        # (the solver of the last call is restarted at (self.t, self.y) when nothing it was built from has changed:
        # f, f_params, the integrator and its options, y's kind and shape. A restart is a new solver's every step,
        # the fresh first step included, so the values are a new solver's; only the wrapping of f and the
        # validated tolerances are kept)
        # (the options by value too, so that an rtol, atol or max_step array changed in place is a change; kept only
        # by this object, never by a copy, and never restarted by a call made inside one of its own f's calls)
        rtol, atol, max_step, first_step = it["rtol"], it["atol"], it["max_step"], it["first_step"]
        shape = (self._y.dtype.kind, self._y.shape, id(self))
        cached = getattr(self, "_solver", None)
        busy = getattr(self, "_solver_busy", False)
        if not busy:
            self._solver_busy = True
        try:
            res = None
            native = _ODE_CORE == "native"
            # (the options compared by value, _ode_options: when every one is a plain None, bool, int, str or float
            # and the dict holds the very objects it held when the solver was made, that value is the same, read
            # without computing it)
            if not busy and cached is not None and cached[1] == shape:
                ck = cached[0]
                same = ck[0] is it and ck[1] is f and ck[2] is args and ck[3] is rtol and ck[4] is atol \
                    and ck[5] is max_step and ck[6] is first_step
                if same:
                    same = (cached[4] is not None and _numpy._ode_same_items(it, cached[4])) \
                        or cached[3] == _ode_options(it)
            else:
                same = False
            if same:
                solver = cached[2]
                solver._keep_first = first
                phase = [0]
                try:
                    if native:
                        # (_restart and the loop below natively, every value, call and attribute as this module's
                        # (src/runtime/rkode.ts mirrors it); phase[0] is 1 once the restart is done)
                        # (f called through the solver's own lambda, cached[5], as the Python solver calls it: a
                        # warning f issues with stacklevel=2 is attributed to that one line, as SciPy's to one)
                        res = _numpy._rk_ode(solver, cached[5], (), True, self.t, self._y, t, it["nsteps"], phase)
                    if res is None:
                        solver._restart(self.t, self._y, t)
                except BaseException:
                    if phase[0] == 0:
                        self._solver = None
                    raise
            else:
                options, items = _ode_options(it), _numpy._ode_items(it)
                if not busy:
                    self._solver = None
                cls = DOP853 if it["name"] == "dop853" else RK45
                # (f's return checked by the integrator's own rule, not solve_ivp's: lsoda's is odeint's)
                solver = cls.__new__(cls)
                solver._fun_rule = {"vode": "vode", "lsoda": "odeint"}.get(it["name"], "dopri")
                solver._keep_first = first
                call = lambda tt, yy: f(tt, yy, *args)  # noqa: E731
                solver.__init__(call, self.t, self._y, t, max_step=max_step, rtol=rtol, atol=atol,
                                first_step=first_step)
                # (not kept when an rtol was raised to 100 eps: a new solver warns of it at every call. One of
                # exactly 100 eps is not raised, so it is kept. The solver's own record is used: the given rtol is
                # converted only once per call, as a new solver does)
                if not busy and not solver._rtol_raised:
                    self._solver = ((it, f, args, rtol, atol, max_step, first_step), shape, solver, options, items,
                                    call)
                if native:
                    res = _numpy._rk_ode(solver, call, (), False, None, None, None, it["nsteps"], None)
            if res is not None:
                code, y = res
                if code == 1:
                    warnings.warn(words, UserWarning, stacklevel=2)
                    self.t, self._y = solver.t, y
                    self._success, self._code = False, excess
                elif code == 2:
                    warnings.warn("%s: %s" % (it["name"], solver.TOO_SMALL_STEP), UserWarning, stacklevel=2)
                    self.t, self._y = solver.t, y
                    self._success, self._code = False, -1
                else:
                    self.t, self._y = t, y
                    self._success, self._code = True, ok
                return self._y
            steps = 0
            while solver.status == "running":
                if steps >= it["nsteps"]:
                    # (the integrator's step budget used up: SciPy's words for it, as a UserWarning)
                    warnings.warn(words, UserWarning, stacklevel=2)
                    self.t, self._y = solver.t, solver.y
                    self._success, self._code = False, excess
                    return self._y
                message = solver.step()
                steps += 1
                if solver.status == "failed":
                    warnings.warn("%s: %s" % (it["name"], message), UserWarning, stacklevel=2)
                    self.t, self._y = solver.t, solver.y
                    self._success, self._code = False, -1
                    return self._y
            self.t, self._y = t, solver.y
            self._success, self._code = True, ok
            return self._y
        finally:
            if not busy:
                self._solver_busy = False

    def successful(self):
        """Whether the last integrate() succeeded."""
        return bool(self._success) if self._success is not None else True

    def get_return_code(self):
        """The integrator's return code: after a successful integrate(), 2 (vode, lsoda) or 1 (dopri5, dop853);
        negative after a failure."""
        return self._code


class complex_ode(ode):
    def __init__(self, f, jac=None):
        raise NotImplementedError("scipy.integrate.complex_ode is not supported in Sagebrush")


# ---------------------------------------------------------------- solve_bvp

def solve_bvp(fun, bc, x, y, p=None, S=None, fun_jac=None, bc_jac=None, tol=1e-3, max_nodes=1000, verbose=0, bc_tol=None):
    """Solve a boundary value problem dy/dx = fun(x, y, p) + S y/(x - a), a <= x <= b, bc(y(a), y(b), p) = 0, from a guess
    y (n, m) at the m nodes x and a guess p of the unknown parameters, by a 4th order collocation method with control of
    the residuals.

    fun is called with x (m,) and y (n, m) (and p) for an (n, m) array, bc with y(a) and y(b) (and p) for n + k numbers;
    fun_jac and bc_jac give their derivatives, else these are found by differences.  The result has sol (a PPoly), p, x, y,
    yp, rms_residuals, niter, status, message and success.

    It succeeds when every residual, relative to 1 + abs(fun), and every boundary residual is within its tolerance.  That
    doesn't prove that the problem has a solution: distrust one that is very large, or changes much with a smaller tol.
    A linear problem at an eigenvalue, such as y'' = -pi**2 y, y(0) = 0, y(1) = 1, has none, but on a mesh its equations are
    only badly conditioned, no more than those of solvable problems near it: the result is then large and can be a success,
    as in SciPy.
    The digits below tol, and now and then the mesh, differ from SciPy's: a success also asks for a converged Newton
    iteration, and a NaN in a residual is never within the tolerance."""
    from _packs.boundary_bvp_collocation import solve_bvp as solve
    return solve(fun, bc, x, y, p, S, fun_jac, bc_jac, tol, max_nodes, verbose, bc_tol)


# Ported from SciPy 1.18.1 (BSD-3): scipy/integrate/_odepack_py.py,
# odeint, with the _odepackmodule.c argument checks. See NOTICE.md.
def _odeint_c_int(value, wrap=True):
    # SciPy 1.18.1's wrapper reads its integer options as a C long, an
    # OverflowError past it, and keeps the solver's options in C ints, their
    # low 32 bits (observed: mxstep=2**31 fails, mxstep=2**40 is the default).
    value = _index(value)
    if not -2**63 <= value < 2**63:
        raise OverflowError("Python int too large to convert to C long")
    return (value + 2**31) % 2**32 - 2**31 if wrap else value


def _odeint_real_option(value):
    if isinstance(value, (str, bytes, bytearray)):
        typ = type(value)
        numpy_text = (typ.__module__ or "").split(".")[0] == "numpy"
        f = None if numpy_text else getattr(typ, "__float__", None)
        if f is None:
            raise TypeError("must be real number, not %s" % ("numpy." + typ.__name__ if numpy_text else typ.__name__))
    return float(value)


def odeint(func, y0, t, args=(), Dfun=None, col_deriv=0, full_output=0, ml=None, mu=None, rtol=None, atol=None,
           tcrit=None, h0=0.0, hmax=0.0, hmin=0.0, ixpr=0, mxstep=0, mxhnil=0, mxordn=12, mxords=5,
           printmessg=0, tfirst=False):
    """Integrate dy/dt = func(y, t, *args) with LSODA's Adams/BDF switching.

    Return a float64 array of shape (len(t), len(y0)); full_output also
    returns LSODA's counts, step information and message. With tfirst=True
    the callback is func(t, y, *args). Dfun supplies a full Jacobian;
    col_deriv=True transposes its convention. Banded ml/mu are refused.

    Scalar or vector rtol/atol default to 1.49012e-8. h0 is signed, hmax
    bounds steps, and mxstep counts steps per output interval. hmin is
    validated but ignored, matching SciPy 1.18.1. ixpr (0/1) and nonnegative
    mxhnil are accepted but print nothing, as in that SciPy version.

    Steps may pass the final output time. Increasing grids may use
    tcrit=[t[-1]] to bound them. The same bound holds on descending grids,
    preserving Sagebrush's behavior where SciPy's wrapper overshoots.
    Dense workspace is admitted and allocated only upon switching to BDF.
    A failure warns and returns partial rows:
    exit-block failures return the last accepted state at tcur; illegal
    input repeats the previous output. Undefined later rows/float slots
    are NaN and integer slots zero. The callback receives a state copy.
    """
    if ml is not None or mu is not None:
        _unsupported("odeint", "ml and mu (a banded Jacobian for the stiff method)")
    # The Python wrapper checks monotonicity before entering the C argument
    # parser. The latter requires integer options via __index__, not int().
    # Short ordinary grids stay lists: constructing several temporary NumPy
    # arrays for each two-time restart dominates its setup cost. Subclasses
    # and general arrays retain the original conversion/validation route.
    # A short grid of floats and np.float64s (a delay solver's [a, b] from a
    # grid array) is the floats np.asarray(t, dtype=float) holds: their diffs
    # are float64's, so it takes this route too (without ints, whose NumPy
    # dtype could be object).
    short = type(t) in (list,tuple) and len(t) <= 8 and (all(type(v) in (float,int) for v in t)
                                                         or all(type(v) in (float,np.float64) for v in t))
    if short:
        # Diff as np.diff(t) would, in the dtype NumPy infers for the list:
        # each int is int64, uint64 beyond 2**63-1, or object beyond uint64;
        # int64 with uint64 (or any float) is float64. Integer diffs wrap,
        # object diffs are exact. Only then convert to float (#5013).
        kinds = {'f' if type(v) in (float,np.float64) else 'i' if -2**63 <= v < 2**63
                 else 'u' if 0 <= v < 2**64 else 'O' for v in t}
        if 'O' in kinds:
            tc,wrap = t,None
        elif 'f' in kinds or kinds == {'i','u'}:
            tc,wrap = [float(v) for v in t],None
        else:
            tc,wrap = t,('i' in kinds)
        inc = dec = True
        for a,b in zip(tc[:-1],tc[1:]):
            delta = b-a
            if wrap is not None:
                delta %= 2**64
                if wrap and delta >= 2**63:
                    delta -= 2**64
            inc,dec = inc and delta >= 0,dec and delta <= 0
        monotone = inc or dec
        if monotone:
            tt = tc if wrap is None and 'O' not in kinds else [float(v) for v in t]
    else:
        d = np.diff(t)
        monotone = (d >= 0).all() or (d <= 0).all()
        tt = None
    if not monotone:
        raise ValueError("The values in t must be monotonically increasing or monotonically decreasing; "
                         "repeated values are allowed.")
    if type(col_deriv) is not int or not -2**63 <= col_deriv < 2**63:
        col_deriv = _odeint_c_int(col_deriv, False)
    if type(full_output) is not int or not -2**63 <= full_output < 2**63:
        full_output = _odeint_c_int(full_output, False)
    if type(h0) is not float:
        h0 = _odeint_real_option(h0)
    if type(hmax) is not float:
        hmax = _odeint_real_option(hmax)
    if type(hmin) is not float:
        hmin = _odeint_real_option(hmin)
    if type(ixpr) is not int or not -2**31 <= ixpr < 2**31:
        ixpr = _odeint_c_int(ixpr)
    if type(mxstep) is not int or not -2**31 <= mxstep < 2**31:
        mxstep = _odeint_c_int(mxstep)
    if type(mxhnil) is not int or not -2**31 <= mxhnil < 2**31:
        mxhnil = _odeint_c_int(mxhnil)
    if type(mxordn) is not int or not -2**31 <= mxordn < 2**31:
        mxordn = _odeint_c_int(mxordn)
    if type(mxords) is not int or not -2**31 <= mxords < 2**31:
        mxords = _odeint_c_int(mxords)
    if not isinstance(args, tuple):
        raise _lsoda.error("Extra arguments must be in a tuple.")
    if not callable(func) or (Dfun is not None and not callable(Dfun)):
        raise _lsoda.error("The function and its Jacobian must be callable functions.")
    if tt is None:
        tt = np.asarray(t, dtype=float)
        if tt.ndim > 1:
            raise ValueError("Output times t must be one-dimensional.")
        tt = tt.reshape(tt.size)
    if type(y0) in (list,tuple) and all(type(v) in (float,int,bool) for v in y0):
        ya = [float(v) for v in y0]
        n = len(ya)
    else:
        # An ndarray is cast to float64 under the 'safe' rule, as SciPy does; other inputs (lists of numeric
        # text, str scalars, array-likes) are converted to float64 directly.
        if isinstance(y0, np.ndarray) and y0.dtype.kind in ("O", "U", "S"):
            raise TypeError(f"Cannot cast {'scalar' if y0.ndim == 0 else 'array data'} from {y0.dtype!r} "
                            "to dtype('float64') according to the rule 'safe'")
        ya = np.asarray(y0)
        if ya.dtype.kind == "c":
            raise TypeError("odeint: y0 is complex; odeint integrates real systems (use solve_ivp for complex ones)")
        if ya.ndim > 1:
            raise ValueError("Initial condition y0 must be one-dimensional.")
        ya = np.asarray(ya, dtype=float).reshape(ya.size)
        n = ya.size
    tolerances, itol = [], 1
    for value, flag in ((rtol, 2), (atol, 1)):
        if value is None or type(value) in (float,int):
            tolerances.append([1.49012e-8 if value is None else float(value)]*n)
            continue
        if isinstance(value, np.ndarray) and value.dtype.kind in ("O", "U", "S"):
            raise _lsoda.error(f"Error converting {'relative' if flag == 2 else 'absolute'} tolerance.")
        a = np.asarray(1.49012e-8 if value is None else value, dtype=float)
        if a.ndim > 1 or (a.ndim == 1 and a.size != n):
            raise _lsoda.error("Tolerances must be an array of the same length as the\n     number of equations or a scalar.")
        if a.ndim == 0:
            tolerances.append([float(a)]*n)
        else:
            tolerances.append([float(v) for v in a.tolist()])
            itol += flag
    if isinstance(tcrit, np.ndarray) and tcrit.dtype.kind in ("O", "U", "S"):
        raise _lsoda.error("Error constructing critical times.")
    crit = None if tcrit is None else np.asarray(tcrit, dtype=float)
    if crit is not None:
        if crit.ndim > 1:
            raise ValueError("object too deep for desired array")
        crit = crit.reshape(crit.size)
    result, info, status = _lsoda.odeint_drive(func, ya, tt, args, Dfun, col_deriv, bool(full_output),
        tolerances[0], tolerances[1], itol, crit, h0, hmax, hmin, ixpr, mxstep, mxhnil,
        mxordn, mxords, bool(tfirst))
    if status < 0:
        warnings.warn(_lsoda._MSGS[status] + " Run with full_output = 1 to get quantitative information.",
                      ODEintWarning, stacklevel=2)
    elif printmessg:
        warnings.warn(_lsoda._MSGS[status], ODEintWarning, stacklevel=2)
    return (result, info) if full_output else result


# ---------------------------------------------------------------- quad (QUADPACK)

_XGK21 = [0.995657163025808080735527280689003, 0.973906528517171720077964012084452,
          0.930157491355708226001207180059508, 0.865063366688984510732096688423493,
          0.780817726586416897063717578345042, 0.679409568299024406234327365114874,
          0.562757134668604683339000099272694, 0.433395394129247190799265943165784,
          0.294392862701460198131126603103866, 0.148874338981631210884826001129720, 0.0]
_WGK21 = [0.011694638867371874278064396062192, 0.032558162307964727478818972459390,
          0.054755896574351996031381300244580, 0.075039674810919952767043140916190,
          0.093125454583697605535065465083366, 0.109387158802297641899210590325805,
          0.123491976262065851077958109831074, 0.134709217311473325928054001771707,
          0.142775938577060080797094273138717, 0.147739104901338491374841515972068,
          0.149445554002916905664936468389821]
_WG10 = [0.066671344308688137593568809893332, 0.149451349150580593145776339657697,
         0.219086362515982043995534934228163, 0.269266719309996355091226921569469,
         0.295524224714752870173892994651338]
_XGK15 = [0.991455371120812639206854697526329, 0.949107912342758524526189684047851,
          0.864864423359769072789712788640926, 0.741531185599394439863864773280788,
          0.586087235467691130294144838258730, 0.405845151377397166906606412076961,
          0.207784955007898467600689403773245, 0.0]
_WGK15 = [0.022935322010529224963732008058970, 0.063092092629978553290700663189204,
          0.104790010322250183839876322541518, 0.140653259715525918745189590510238,
          0.169004726639267902826583426598550, 0.190350578064785409913256402421014,
          0.204432940075298892414161999234649, 0.209482141084727828012999174891714]
_WG7 = [0.0, 0.129484966168869693270611432679082, 0.0, 0.279705391489276667901467771423780,
        0.0, 0.381830050505118944950369775488975, 0.0, 0.417959183673469387755102040816327]


def _qk_err(abserr, resabs, resasc):
    if resasc != 0 and abserr != 0:
        abserr = resasc * min(1.0, (200 * abserr / resasc) ** 1.5)
    if resabs > _TINY / (50 * _EPS):
        abserr = max(_EPS * 50 * resabs, abserr)
    return abserr


def _qk21(f, a, b, seen=None):
    """QUADPACK's dqk21: (result, abserr, resabs, resasc)."""
    return _qk(f, a, b, _XGK21, _WGK21, _WG10, seen)


def _qk(f, a, b, xgk, wgk, wg, seen=None):
    # seen: a list that gets the first and the last place of f, and f's values, for quad's kernel
    # dqk21 and dqk15w visit Gauss nodes first. Only the latter includes
    # the centre in the Gauss sum.
    n = len(xgk) - 1
    centr = 0.5 * (a + b)
    hlgth = 0.5 * (b - a)
    dhlgth = abs(hlgth)
    fc = f(centr)
    resg = wg[-1] * fc if n % 2 else 0.0
    resk = wgk[n] * fc
    resabs = abs(resk)
    fv1 = [0.0] * n
    fv2 = [0.0] * n
    for j in range(n // 2):
        jtw = 2 * j + 1
        absc = hlgth * xgk[jtw]
        f1 = f(centr - absc)
        f2 = f(centr + absc)
        fv1[jtw], fv2[jtw] = f1, f2
        fsum = f1 + f2
        resg += wg[j] * fsum
        resk += wgk[jtw] * fsum
        resabs += wgk[jtw] * (abs(f1) + abs(f2))
    for j in range((n + 1) // 2):
        jtwm1 = 2 * j
        absc = hlgth * xgk[jtwm1]
        f1 = f(centr - absc)
        f2 = f(centr + absc)
        fv1[jtwm1], fv2[jtwm1] = f1, f2
        fsum = f1 + f2
        resk += wgk[jtwm1] * fsum
        resabs += wgk[jtwm1] * (abs(f1) + abs(f2))
    if seen is not None:
        seen.append((centr, centr + absc, fc, fv1, fv2))
    reskh = resk * 0.5
    resasc = wgk[n] * abs(fc - reskh)
    for j in range(n):
        resasc += wgk[j] * (abs(fv1[j] - reskh) + abs(fv2[j] - reskh))
    result = resk * hlgth
    resabs *= dhlgth
    resasc *= dhlgth
    abserr = abs((resk - resg) * hlgth)
    return result, _qk_err(abserr, resabs, resasc), resabs, resasc


def _qk15i(f, boun, inf, a, b, seen=None):
    """QUADPACK's dqk15i: the 15-point rule on (a, b) within (0, 1), after
    x = boun + dinf (1 - t)/t.  seen: as _qk's, the values in the order of the calls."""
    dinf = min(1, inf)
    centr = 0.5 * (a + b)
    hlgth = 0.5 * (b - a)
    tabsc1 = boun + dinf * (1 - centr) / centr
    fval1 = f(tabsc1)
    ys = [fval1]
    if inf == 2:
        ys.append(f(-tabsc1))
        fval1 += ys[1]
    fc = (fval1 / centr) / centr
    resg = _WG7[7] * fc
    resk = _WGK15[7] * fc
    resabs = abs(resk)
    fv1 = [0.0] * 7
    fv2 = [0.0] * 7
    for j in range(7):
        absc = hlgth * _XGK15[j]
        absc1 = centr - absc
        absc2 = centr + absc
        t1 = boun + dinf * (1 - absc1) / absc1
        t2 = boun + dinf * (1 - absc2) / absc2
        f1 = f(t1)
        f2 = f(t2)
        if inf == 2:
            f3 = f(-t1)
            f4 = f(-t2)
            ys += (f1, f2, f3, f4)
            f1 += f3
            f2 += f4
        else:
            ys += (f1, f2)
        f1 = (f1 / absc1) / absc1
        f2 = (f2 / absc2) / absc2
        fv1[j], fv2[j] = f1, f2
        fsum = f1 + f2
        resg += _WG7[j] * fsum
        resk += _WGK15[j] * fsum
        resabs += _WGK15[j] * (abs(f1) + abs(f2))
    if seen is not None:
        seen.append((tabsc1, -t2 if inf == 2 else t2, ys))
    reskh = resk * 0.5
    resasc = _WGK15[7] * abs(fc - reskh)
    for j in range(7):
        resasc += _WGK15[j] * (abs(fv1[j] - reskh) + abs(fv2[j] - reskh))
    result = resk * hlgth
    resasc *= hlgth
    resabs *= hlgth
    abserr = abs((resk - resg) * hlgth)
    return result, _qk_err(abserr, resabs, resasc), resabs, resasc


def _qpsrt(limit, last, maxerr, elist, iord, nrmax):
    """QUADPACK's dqpsrt: keep iord (1-based indices into elist) in decreasing
    order of error; returns (maxerr, ermax, nrmax)."""
    if last <= 2:
        iord[1] = 1
        iord[2] = 2
    else:
        errmax = elist[maxerr]
        if nrmax != 1:
            for _ in range(nrmax - 1):
                isucc = iord[nrmax - 1]
                if errmax <= elist[isucc]:
                    break
                iord[nrmax] = isucc
                nrmax -= 1
        jupbn = last
        if last > limit // 2 + 2:
            jupbn = limit + 3 - last
        errmin = elist[last]
        jbnd = jupbn - 1
        ibeg = nrmax + 1
        i = ibeg
        found = False
        while i <= jbnd:
            isucc = iord[i]
            if errmax >= elist[isucc]:
                found = True
                break
            iord[i - 1] = isucc
            i += 1
        if not found:
            iord[jbnd] = maxerr
            iord[jupbn] = last
        else:
            iord[i - 1] = maxerr
            k = jbnd
            placed = False
            for _ in range(i, jbnd + 1):
                isucc = iord[k]
                if errmin < elist[isucc]:
                    iord[k + 1] = last
                    placed = True
                    break
                iord[k + 1] = isucc
                k -= 1
            if not placed:
                iord[i] = last
    maxerr = iord[nrmax]
    return maxerr, elist[maxerr], nrmax


def _qelg(n, epstab, res3la, nres):
    """QUADPACK's dqelg (Wynn's epsilon algorithm); epstab and res3la are
    1-based lists.  Returns (n, result, abserr, nres)."""
    nres += 1
    abserr = _HUGE
    result = epstab[n]
    if n < 3:
        return n, result, max(abserr, 5 * _EPS * abs(result)), nres
    limexp = 50
    epstab[n + 2] = epstab[n]
    newelm = (n - 1) // 2
    epstab[n] = _HUGE
    num = n
    k1 = n
    for i in range(1, newelm + 1):
        k2 = k1 - 1
        k3 = k1 - 2
        res = epstab[k1 + 2]
        e0 = epstab[k3]
        e1 = epstab[k2]
        e2 = res
        e1abs = abs(e1)
        delta2 = e2 - e1
        err2 = abs(delta2)
        tol2 = max(abs(e2), e1abs) * _EPS
        delta3 = e1 - e0
        err3 = abs(delta3)
        tol3 = max(e1abs, abs(e0)) * _EPS
        # Keep the strict comparisons: an unordered difference propagates
        # through the error estimate instead of extending the epsilon table.
        if not (err2 > tol2 or err3 > tol3):
            result = res
            abserr = err2 + err3
            return n, result, max(abserr, 5 * _EPS * abs(result)), nres
        e3 = epstab[k1]
        epstab[k1] = e1
        delta1 = e1 - e3
        err1 = abs(delta1)
        tol1 = max(e1abs, abs(e3)) * _EPS
        if err1 <= tol1 or err2 <= tol2 or err3 <= tol3:
            n = i + i - 1
            break
        ss = 1 / delta1 + 1 / delta2 - 1 / delta3
        epsinf = abs(ss * e1)
        if epsinf <= 1e-4:
            n = i + i - 1
            break
        res = e1 + 1 / ss
        epstab[k1] = res
        k1 -= 2
        error = err2 + abs(res - e2) + err3
        if error <= abserr:
            abserr = error
            result = res
    if n == limexp:
        n = 2 * (limexp // 2) - 1
    ib = 1 if num % 2 == 1 else 2
    ie = newelm + 1
    for _ in range(ie):
        ib2 = ib + 2
        epstab[ib] = epstab[ib2]
        ib = ib2
    if num != n:
        indx = num - n + 1
        for i in range(1, n + 1):
            epstab[i] = epstab[indx]
            indx += 1
    if nres < 4:
        res3la[nres] = result
        abserr = _HUGE
    else:
        abserr = abs(result - res3la[3]) + abs(result - res3la[2]) + abs(result - res3la[1])
        res3la[1], res3la[2], res3la[3] = res3la[2], res3la[3], result
    return n, result, max(abserr, 5 * _EPS * abs(result)), nres


# quad's kernel takes over at this many subintervals: what it then saves is more than loading it and running again costs
_LONG = 2000


def _qags(rule, a, b, epsabs, epsrel, limit, infinite, pts=None, omega=None, extra=None, kernel=None):
    """QUADPACK dqagse/dqagie, dqagpe (pts) and dqawoe (omega).
    They share the error ordering, bisection and epsilon table. The initial
    partition and the test for when to extrapolate differ. Arrays are 1-based.
    `kernel` (quad's, or None) runs the loop again from f's values so far: where the sums that are updated by differences
    lost their digits, which only the kernel repairs, and for long runs, where it is faster.  If it can't be had it
    returns None, and the result is QUADPACK's.
    """
    alist = [0.0] * (limit + 1)
    blist = [0.0] * (limit + 1)
    rlist = [0.0] * (limit + 1)
    elist = [0.0] * (limit + 1)
    iord = [0] * (limit + 1)
    oscillatory = omega is not None
    level = [0] * (limit + 1) if oscillatory or pts is not None else None
    ierro = ier = 0
    if pts is None:
        alist[1], blist[1] = a, b
        if oscillatory:
            result, abserr, defabs, resasc, neval = rule(a, b, 0, False)
            extra["nnlog"] = level
        else:
            result, abserr, defabs, resasc = rule(a, b)
            neval = 21 if not infinite else 30 if infinite == 2 else 15
        nint = 1
        rlist[1], elist[1], iord[1] = result, abserr, 1
        errsum = abserr
    else:
        # dqagpe inflates saturated local errors for prioritization, but
        # tests the unmodified estimate for convergence on the first pass.
        nint = len(pts) - 1
        ndin = [0] * (nint + 1)
        extra.update(pts=pts, ndin=ndin, level=level)
        neval = 21 * nint
        result = abserr = defabs = errsum = 0.0
        mags = [0.0]
        for i in range(1, nint + 1):
            u, v = pts[i - 1], pts[i]
            val, err, mag, resasc = rule(u, v)
            mags.append(mag)
            result += val
            abserr += err
            defabs += mag
            if err == resasc and err != 0:
                ndin[i - 1] = 1
            alist[i], blist[i], rlist[i], elist[i], iord[i] = u, v, val, err, i
        for i in range(1, nint + 1):
            if ndin[i - 1]:
                elist[i] = abserr
            errsum += elist[i]
        for i in range(1, nint):
            k = i
            for j in range(i + 1, nint + 1):
                if elist[iord[k]] <= elist[iord[j]]:
                    k = j
            iord[i], iord[k] = iord[k], iord[i]
    dres = abs(result)
    errbnd = max(epsabs, epsrel * dres)
    if abserr <= 100 * _EPS * defabs and abserr > errbnd:
        ier = 2
    if limit == nint and (pts is None or nint > 1):
        ier = 1
    if ier or (abserr <= errbnd and (level is not None or abserr != resasc)) or abserr == 0:
        last = 0 if oscillatory else nint
        return result, abserr, neval, ier, last, alist, blist, rlist, elist, iord
    last = nint
    if limit == nint:
        # (one piece, points without one inside: QUADPACK adds up a second one that was never made)
        return result, abserr, neval, 1, last, alist, blist, rlist, elist, iord
    if kernel is not None:
        # the integrals of |f| over the subintervals, their sum and the largest it has been
        mags = [0.0, defabs] if pts is None else mags
        size = peak = sum(mags)
    rlist2 = [0.0] * 53
    res3la = [0.0] * 4
    rlist2[1] = result
    maxerr = iord[1]
    errmax = elist[maxerr]
    area = result
    abserr = _HUGE
    nrmax = 1
    nres = 0
    numrl2 = 1
    extall = True
    small = (b - a) * 0.75 if oscillatory else 0.0
    if oscillatory:
        # Start extrapolating only once the interval is short enough
        # for dqk15w. Longer intervals use modified Clenshaw-Curtis.
        extall = 0.25 * (b - a) * omega <= 2
        if 0.5 * (b - a) * omega > 2:
            numrl2 = 0
    levmax = 1

    def large(i):
        if pts is not None:
            return level[i] < levmax
        return abs(blist[i] - alist[i]) > small

    ktmin = 0
    extrap = False
    noext = False
    iroff1 = iroff2 = iroff3 = 0
    threshold = (1 - 50 * _EPS) * defabs
    ksgn = 1 if dres > threshold or (not infinite and dres == threshold) else -1
    erlarg, ertest, correc = errsum, errbnd, 0.0
    sum_all = False
    for last in range(nint + 1, limit + 1):
        a1 = alist[maxerr]
        b1 = 0.5 * (alist[maxerr] + blist[maxerr])
        a2 = b1
        b2 = blist[maxerr]
        erlast = errmax
        if level is not None:
            levcur = level[maxerr] + 1
            level[maxerr] = level[last] = levcur
        if oscillatory:
            area1, error1, _, defab1, nev1 = rule(a1, b1, levcur, False)
            area2, error2, _, defab2, nev2 = rule(a2, b2, levcur, True)
            neval += nev1 + nev2
        else:
            area1, error1, mag1, defab1 = rule(a1, b1)
            area2, error2, mag2, defab2 = rule(a2, b2)
            neval += 42 if not infinite else 60 if infinite == 2 else 30
        area12 = area1 + area2
        erro12 = error1 + error2
        errsum = errsum + erro12 - errmax
        area = area + area12 - rlist[maxerr]
        if kernel is not None:
            size = size + (mag1 + mag2) - mags[maxerr]
            peak = max(peak, size)
            if error2 > error1:
                mag1, mag2 = mag2, mag1
            mags[maxerr] = mag1
            mags.append(mag2)
            # (a value was taken back that is large beside what is left, or one that is no number)
            if not peak <= 4 * size < math.inf or not errsum < math.inf or last == _LONG:
                r = kernel()
                if r is not None:
                    return r
                kernel = None
        if defab1 != error1 and defab2 != error2:
            # Keep QUADPACK's rejection tests in their original direction.
            # With NaN samples neither strict comparison is true.
            if not (abs(rlist[maxerr] - area12) > 1e-5 * abs(area12) or erro12 < 0.99 * errmax):
                if extrap:
                    iroff2 += 1
                else:
                    iroff1 += 1
            if last > 10 and erro12 > errmax:
                iroff3 += 1
        rlist[maxerr] = area1
        rlist[last] = area2
        errbnd = max(epsabs, epsrel * abs(area))
        if iroff1 + iroff2 >= 10 or iroff3 >= 20:
            ier = 2
        if iroff2 >= 5:
            ierro = 3
        if last == limit:
            ier = 1
        if max(abs(a1), abs(b2)) <= (1 + 100 * _EPS) * (abs(a2) + 1000 * (_EPS if oscillatory else _TINY)):
            ier = 4
        if error2 > error1:
            alist[maxerr] = a2
            alist[last] = a1
            blist[last] = b1
            rlist[maxerr] = area2
            rlist[last] = area1
            elist[maxerr] = error2
            elist[last] = error1
        else:
            alist[last] = a2
            blist[maxerr] = b1
            blist[last] = b2
            elist[maxerr] = error1
            elist[last] = error2
        maxerr, errmax, nrmax = _qpsrt(limit, last, maxerr, elist, iord, nrmax)
        if errsum <= errbnd:
            sum_all = True
            break
        if ier != 0:
            break
        if last == 2 and pts is None and extall:
            small = small * 0.5 if oscillatory else (b - a) * 0.375
            erlarg = errsum
            ertest = errbnd
            numrl2 += 1
            rlist2[numrl2] = area
            continue
        if noext:
            continue
        if not extall:
            width = abs(blist[maxerr] - alist[maxerr])
            if width <= small:
                small *= 0.5
                if 0.25 * width * omega <= 2:
                    extall = True
                    erlarg, ertest = errsum, errbnd
            continue
        erlarg -= erlast
        if (pts is not None and levcur < levmax) or (pts is None and abs(b1 - a1) > small):
            erlarg += erro12
        if not extrap:
            # is the interval to bisect next the smallest one?
            if large(maxerr):
                continue
            extrap = True
            nrmax = 2
        skip = False
        if ierro != 3 and not erlarg <= ertest:
            # the smallest interval has the largest error: before bisecting,
            # decrease the error over the larger intervals (erlarg), and extrapolate
            jupbnd = last
            if last > 2 + limit // 2:
                jupbnd = limit + 3 - last
            for _ in range(nrmax, jupbnd + 1):
                maxerr = iord[nrmax]
                errmax = elist[maxerr]
                if large(maxerr):
                    skip = True
                    break
                nrmax += 1
        if skip:
            continue
        numrl2 += 1
        rlist2[numrl2] = area
        if numrl2 >= 3:
            numrl2, reseps, abseps, nres = _qelg(numrl2, rlist2, res3la, nres)
            if abseps != abseps:
                peak = math.inf
            ktmin += 1
            if ktmin > 5 and abserr < 1e-3 * errsum:
                ier = 5
            if not abseps >= abserr:
                ktmin = 0
                abserr = abseps
                result = reseps
                correc = erlarg
                ertest = max(epsabs, epsrel * abs(reseps))
                if abserr < ertest or (pts is None and abserr == ertest):
                    break
            if numrl2 == 1:
                noext = True
            if ier == 5:
                break
        # prepare to bisect the smallest interval
        maxerr = iord[1]
        errmax = elist[maxerr]
        nrmax = 1
        extrap = False
        small *= 0.5
        levmax += 1
        erlarg = errsum
    if kernel is not None:
        # do the updated sums still agree with the lists?
        errors, bound = sum(elist[1:last + 1]), max(epsabs, epsrel * abs(sum(rlist[1:last + 1])))
        if (errsum < 0.50001 * errors or sum_all and errors > (1 + 9e-10) * bound or ierro == 3 and correc < 0
                or not peak < math.inf):
            r = kernel()
            if r is not None:
                return r
    if not sum_all:
        # the final result and error estimate (label 100)
        if abserr == _HUGE:
            sum_all = True
        elif ier + ierro != 0:
            if ierro == 3:
                abserr += correc
            if ier == 0:
                ier = 3
            if result != 0 and area != 0:
                sum_all = abserr / abs(result) > errsum / abs(area)
            else:
                sum_all = abserr > errsum
        # Divergence test (dqawoe uses >= for the error comparison).
        if not sum_all and area != 0 and not (ksgn == -1 and max(abs(result), abs(area)) <= defabs * 0.01):
            ratio = result / area
            if ratio < 0.01 or ratio > 100 or errsum > abs(area) or (oscillatory and errsum == abs(area)):
                ier = 6
    if sum_all:
        result = 0.0
        for k in range(1, last + 1):
            result += rlist[k]
        abserr = errsum
    if ier > 2:
        ier -= 1
    return result, abserr, neval, ier, last, alist, blist, rlist, elist, iord


_QUAD_MSGS = {
    1: "The maximum number of subdivisions (%d) has been achieved.\n  If increasing the limit yields no "
       "improvement it is advised to analyze \n  the integrand in order to determine the difficulties.  If the "
       "position of a \n  local difficulty can be determined (singularity, discontinuity) one will \n  probably "
       "gain from splitting up the interval and calling the integrator \n  on the subranges.  Perhaps a "
       "special-purpose integrator should be used.",
    2: "The occurrence of roundoff error is detected, which prevents \n  the requested tolerance from being "
       "achieved.  The error may be \n  underestimated.",
    3: "Extremely bad integrand behavior occurs at some points of the\n  integration interval.",
    4: "The algorithm does not converge.  Roundoff error is detected\n  in the extrapolation table.  It is assumed "
       "that the requested tolerance\n  cannot be achieved, and that the returned result (if full_output = 1) is "
       "\n  the best which can be obtained.",
    5: "The integral is probably divergent, or slowly convergent.",
}


def quad(func, a, b, args=(), full_output=0, epsabs=1.49e-08, epsrel=1.49e-08, limit=50, points=None,
         weight=None, wvar=None, wopts=None, maxp1=50, limlst=50, complex_func=False):
    """The integral of func(x, *args) from a to b (either may be infinite):
    returns (value, abserr), an estimate of the absolute error.

    This is QUADPACK's QAGS (adaptive 21-point Gauss-Kronrod with the
    epsilon algorithm) and, for infinite limits, QAGI, as in SciPy.  It stops
    when abserr <= max(epsabs, epsrel*|value|), after at most limit
    subintervals; otherwise it warns (IntegrationWarning).  With
    full_output=True it also returns an infodict (neval, last, alist, blist,
    rlist, elist, iord).  complex_func=True integrates the real and imaginary
    parts; from b < a it gives the integral from b to a, without the change
    of sign, as in SciPy.  points gives interior breakpoints.  weight selects 'cos', 'sin',
    'alg' (also 'alg-loga', 'alg-logb', 'alg-log') or 'cauchy', with wvar
    giving the frequency, endpoint exponents or pole respectively.
    Where very large values of func have spoiled QUADPACK's running sums the
    sums are made again, so the result can differ from SciPy's.

    >>> quad(lambda x: x**2, 0, 1)
    """
    if not isinstance(args, tuple):
        args = (args,)
    if a == b:
        nan = math.nan
        info = {"neval": 0, "last": 0, "alist": np.full(limit, nan), "blist": np.full(limit, nan),
                "rlist": np.zeros(limit), "elist": np.zeros(limit), "iord": np.zeros(limit, dtype=np.int32)}
        if not full_output:
            return 0.0, 0.0
        return (0j, 0j, {"real": info, "imag": info}) if complex_func else (0.0, 0.0, info)
    flip = b < a
    a, b = float(min(a, b)), float(max(a, b))
    if complex_func:
        re = quad(lambda x, *ar: complex(func(x, *ar)).real, a, b, args, full_output, epsabs, epsrel, limit,
                  points, weight, wvar, wopts, maxp1, limlst)
        im = quad(lambda x, *ar: complex(func(x, *ar)).imag, a, b, args, full_output, epsabs, epsrel, limit,
                  points, weight, wvar, wopts, maxp1, limlst)
        value = re[0] + 1j * im[0]
        # (for b < a SciPy forgets the sign: design/python-deviations.md)
        r = (-value if flip else value, re[1] + 1j * im[1])
        if full_output:
            r = r + ({"real": re[2:], "imag": im[2:]},)
        return r

    def f(x):
        v = func(x, *args)
        try:
            return float(v)
        except TypeError:
            raise TypeError("quad: the integrand must return a real number (got %s); for complex values use "
                            "complex_func=True" % type(v).__name__) from None

    pts, extra, seen = None, {}, []

    def kernel():
        # (`seen`: func isn't called twice at a place)
        nonlocal seen
        try:
            from _packs import quadrature_adaptive_gk as _side
        except ImportError:
            r = None
        else:
            r = _side.run(f, a, b, epsabs, epsrel, limit, pts, seen, full_output, extra)
        seen = None
        return r

    infinite = b == math.inf or a == -math.inf
    if weight is None:
        limit = _index(limit)
        if not callable(func):
            raise ValueError("invalid callable given")
    if limit < 1:
        if weight is not None:
            raise ValueError("The input is invalid.")
        raise ValueError("Invalid 'limit' argument. There must be at least one subinterval")
    if epsabs <= 0 and epsrel < max(50 * _EPS, 5e-29):
        raise ValueError("If 'epsabs'<=0, 'epsrel' must be greater than both 5e-29 and 50*(machine epsilon).")
    if weight is not None:
        from scipy import _quadpack
        if points is not None:
            warnings.warn("Break points cannot be specified when using weighted integrand.\n"
                          "Continuing, ignoring specified points.", IntegrationWarning, stacklevel=2)
        r = _quadpack.weighted(f, a, b, epsabs, epsrel, limit, weight, wvar, wopts, maxp1, limlst,
                               full_output, flip, extra)
        if infinite:
            return r
    elif not infinite:
        if points is not None:
            interior = [float(x) for x in np.unique(points) if a < x < b]
            if len(interior) >= limit:
                if min(points) < a or max(points) > b:
                    raise ValueError("All break points in 'points' must lie within the integration limits.")
                raise ValueError("Number of break points (%d) must be less than subinterval limit (%d)" %
                                 (len(points), limit))
            pts = [a] + interior + [b]
        r = None
        if max(-a, b) > _HUGE / 4:
            # (a + b or b - a can overflow, which only the kernel minds)
            r = kernel()
        if r is None:
            r = _qags(lambda u, v: _qk21(f, u, v, seen), a, b, epsabs, epsrel, limit, 0, pts, extra=extra,
                      kernel=None if seen is None else kernel)
    else:
        if points is not None:
            raise ValueError("Infinity inputs cannot be used with break points.")
        if b == math.inf and a != -math.inf:
            inf, bound = 1, a
        elif b == math.inf and a == -math.inf:
            inf, bound = 2, 0.0
        else:
            inf, bound = -1, b
        r = _qags(lambda u, v: _qk15i(f, bound, inf, u, v, seen), 0.0, 1.0, epsabs, epsrel, limit, inf, kernel=kernel)
    result, abserr, neval, ier, last, alist, blist, rlist, elist, iord = r
    if flip:
        result = -result
    out = (result, abserr)
    if full_output:
        info = {"neval": neval, "last": last, "alist": np.array(alist[1:]), "blist": np.array(blist[1:]),
                "rlist": np.array(rlist[1:]), "elist": np.array(elist[1:]),
                "iord": np.array([max(v - 1, 0) for v in iord[1:]], dtype=np.int32)}
        for key in ("level", "nnlog"):
            if key in extra:
                extra[key] = np.array(extra[key][1:], dtype=np.int32)
        if "pts" in extra:
            extra["pts"] = np.array(extra["pts"])
            extra["ndin"] = np.array(extra["ndin"], dtype=np.int32)
        info.update(extra)
        out = out + (info,)
    if ier == 0:
        return out
    msg = _QUAD_MSGS[ier] % limit if ier == 1 else _QUAD_MSGS.get(ier, "Unknown error.")
    if full_output:
        return out + (msg,)
    warnings.warn(msg, IntegrationWarning, stacklevel=2)
    return out


def nquad(func, ranges, args=None, opts=None, full_output=False):
    """The integral of func(x0, x1, ..., *args) over several variables, by
    quad in each (as SciPy's nquad): ranges[i] is [lo, hi] or a function of
    the outer variables (and args) giving it, ranges[0] the innermost; opts
    are quad's options (one dict, or one per variable, or functions).
    Returns (value, abserr), abserr the largest of the quad calls'."""
    depth = len(ranges)
    rfuncs = [r if callable(r) else (lambda *a, r=r: r) for r in ranges]
    args = () if args is None else tuple(args)
    if opts is None:
        ofuncs = [lambda *a: {}] * depth
    elif isinstance(opts, dict):
        ofuncs = [lambda *a: opts] * depth
    else:
        ofuncs = [o if callable(o) else (lambda *a, o=o: o) for o in opts]
    state = {"abserr": 0, "neval": 0}

    def integrate(*xs, depth_=0):
        ind = -(depth_ + 1)
        low, high = rfuncs[ind](*xs)
        opt = dict(ofuncs[ind](*xs))
        if "points" in opt:
            opt["points"] = [p for p in opt["points"] if low <= p <= high]
        f = func if depth_ + 1 == depth else (lambda *a: integrate(*a, depth_=depth_ + 1))
        r = quad(f, low, high, args=xs, full_output=full_output, **opt)
        if full_output and depth_ + 1 == depth:
            state["neval"] += r[2]["neval"]
        state["abserr"] = max(state["abserr"], r[1])
        if depth_ > 0:
            return r[0]
        return (r[0], state["abserr"], {"neval": state["neval"]}) if full_output else (r[0], state["abserr"])
    return integrate(*args)


def dblquad(func, a, b, gfun, hfun, args=(), epsabs=1.49e-08, epsrel=1.49e-08):
    """The double integral of func(y, x, *args) for x from a to b and y from
    gfun(x) to hfun(x) (numbers or functions of x): returns (value, abserr)."""
    def yrange(*a):
        return [gfun(a[0]) if callable(gfun) else gfun, hfun(a[0]) if callable(hfun) else hfun]
    return nquad(func, [yrange, [a, b]], args=args, opts={"epsabs": epsabs, "epsrel": epsrel})


def tplquad(func, a, b, gfun, hfun, qfun, rfun, args=(), epsabs=1.49e-08, epsrel=1.49e-08):
    """The triple integral of func(z, y, x, *args) for x from a to b, y from
    gfun(x) to hfun(x) and z from qfun(x, y) to rfun(x, y): returns
    (value, abserr)."""
    def zrange(*a):
        return [qfun(a[1], a[0]) if callable(qfun) else qfun, rfun(a[1], a[0]) if callable(rfun) else rfun]

    def yrange(*a):
        return [gfun(a[0]) if callable(gfun) else gfun, hfun(a[0]) if callable(hfun) else hfun]
    return nquad(func, [zrange, yrange, [a, b]], args=args, opts={"epsabs": epsabs, "epsrel": epsrel})


def fixed_quad(func, a, b, args=(), n=5):
    """The integral of func from a to b by Gauss-Legendre quadrature with n nodes, and None (as SciPy returns it).
    func gets all the nodes at once, and returns its values along the last axis."""
    from scipy.special import roots_legendre
    x, w = roots_legendre(n)
    if a is None or b is None:
        raise TypeError("ufunc 'isinf' not supported for the input types, and the inputs could not be safely coerced to any "
                        "supported types according to the casting rule ''safe''")
    # (all is computed in the limits' type, float64 for integers)
    kind = np.result_type(*(v if isinstance(v, (int, float, complex)) else np.asarray(v) for v in (a, b)))
    if kind.kind not in "fc":
        kind = np.dtype(float)
    a, b = np.asarray(a, kind)[()], np.asarray(b, kind)[()]
    if np.isinf(a) or np.isinf(b):
        raise ValueError("Gaussian quadrature is only available for finite limits.")
    x, w = x.astype(kind), w.astype(kind)
    y = (b - a) * (x + 1) / 2 + a
    return (b - a) / 2 * np.sum(w * func(y, *args), axis=-1), None


def cubature(f, a, b, *, rule="gk21", rtol=1e-8, atol=0, max_subdivisions=10000, args=(), workers=1, points=None):
    """The integral of f(x, *args) over the box with corners a and b, whose limits may be infinite (as SciPy's cubature).
    f takes an array (npoints, ndim) and gives an array (npoints, ...); rule is "gk21" ("gauss-kronrod"), "gk15" or
    "genz-malik" (far fewer points from 3 variables on).  Returns an object with estimate, error, status
    ("converged" or "not_converged"), regions, subdivisions, atol and rtol.  Differences from SciPy: a complex f gives a
    complex integral, and a NaN or infinite value of f gives nan and "not_converged"."""
    from _packs import cubature_cubature
    return cubature_cubature.cubature(f, a, b, rule, rtol, atol, max_subdivisions, args, workers, points)


def tanhsinh(f, a, b, *, args=(), kwargs=None, log=False, maxlevel=None, minlevel=2, atol=None, rtol=None,
             preserve_shape=False, callback=None):
    """The integral of f from a to b by double-exponential (tanh-sinh) quadrature: limits may be infinite, and f
    singular at them.  a, b and args are broadcast, and f gets arrays: f(x, *args, **kwargs).

    The result has integral, error (an estimate, no bound), success, status (0 converged, -2 not to the tolerance, -3 a
    value or limit that is not finite, -4 ended by callback), nfev and maxlevel.  log=True: f gives ln(f), and value, error
    and tolerances are logarithms.  rtol is eps**0.75 by default, atol 0.  A peak or a jump between the points can be missing
    from the integral, unseen: split the interval there.

    Differs from SciPy: the interval is split at 0; levels start at 5 (3 with a smaller maxlevel, the least), so nfev is
    larger; x is always float64."""
    from _packs import quadrature_tanhsinh as _side
    return _side.tanhsinh(f, a, b, args, kwargs, log, maxlevel, minlevel, atol, rtol, preserve_shape, callback)


def nsum(f, a, b, *, step=1, args=(), kwargs=None, log=False, maxterms=1048576, tolerances=None):
    """The sum f(a) + f(a + step) + f(a + 2 step) + ... as far as b, for infinite or long series by adding terms and an
    integral for the rest: f must then be smooth and defined between the terms too.  a, b, step and args are broadcast.

    The result has sum, error (an estimate, no bound), success, status (0 converged, -1 invalid limits or step, -2 not to
    the tolerance, -3 a term that is not finite) and nfev.  log=True: f gives the logarithms of the terms, and value, error
    and tolerances are logarithms.  tolerances: a dict with atol (default 0) and rtol (eps**0.5).

    Differs from SciPy: terms may be negative, and need not have one maximum; maxterms counts as 128 at least."""
    from _packs import quadrature_tanhsinh as _side
    return _side.nsum(f, a, b, step, args, kwargs, log, maxterms, tolerances)


# ---------------------------------------------------------------- samples: trapezoid, simpson

def _along(y, axis):
    """slices of y along axis as a function of a slice."""
    nd = y.ndim
    if not -nd <= axis < nd:
        raise IndexError("tuple index out of range")
    axis %= nd

    def sl(s):
        idx = [slice(None)] * nd
        idx[axis] = s
        return tuple(idx)
    return sl, axis


def trapezoid(y, x=None, dx=1.0, axis=-1):
    """The integral of samples y along axis by the trapezoidal rule, at the
    points x (or spacing dx)."""
    y = np.asarray(y)
    if y.dtype.kind in "biu":
        y = y.astype(float)
    sl, axis = _along(y, axis)
    if x is None:
        d = dx
    else:
        x = np.asarray(x)
        if x.ndim == 1:
            d = x[1:] - x[:-1]
            shape = [1] * y.ndim
            shape[axis] = d.shape[0]
            d = d.reshape(tuple(shape))
        else:
            x = np.broadcast_to(x, y.shape)
            d = x[sl(slice(1, None))] - x[sl(slice(None, -1))]
    r = d * (y[sl(slice(1, None))] + y[sl(slice(None, -1))]) / 2.0
    # (y's own type whatever x and dx are, as SciPy's; but real samples along complex points keep the imaginary part,
    # which SciPy drops: design/python-deviations.md)
    return r.sum(axis) if r.dtype.kind == "c" and y.dtype.kind != "c" else r.sum(axis, dtype=y.dtype)


def cumulative_trapezoid(y, x=None, dx=1.0, axis=-1, initial=None):
    """The running integral of samples y by the trapezoidal rule; initial=0
    puts a 0 first, so the result has the length of y."""
    y = np.asarray(y)
    sl, axis = _along(y, axis)
    if y.shape[axis] == 0:
        raise ValueError("At least one point is required along `axis`.")
    if x is None:
        d = dx
    else:
        x = np.asarray(x)
        if x.ndim == 1:
            d = np.diff(x)
            shape = [1] * y.ndim
            shape[axis] = -1
            d = d.reshape(tuple(shape))
        elif len(x.shape) != len(y.shape):
            raise ValueError("If given, shape of x must be 1-D or the same as y.")
        else:
            d = np.diff(x, axis=axis)
        if d.shape[axis] != y.shape[axis] - 1:
            raise ValueError("If given, length of x along axis must be the same as y.")
    res = np.cumsum(d * (y[sl(slice(1, None))] + y[sl(slice(None, -1))]) / 2.0, axis=axis)
    if initial is not None:
        if initial != 0:
            raise ValueError("`initial` must be `None` or `0`.")
        if np.asarray(initial).ndim != 0:
            raise ValueError("`initial` parameter should be a scalar.")
        shape = list(res.shape)
        shape[axis] = 1
        res = np.concatenate((np.full(tuple(shape), initial, dtype=res.dtype), res), axis=axis)
    return res


def _basic_simpson(y, start, stop, x, dx, axis, sl):
    s0 = sl(slice(start, stop, 2))
    s1 = sl(slice(start + 1, stop + 1, 2))
    s2 = sl(slice(start + 2, stop + 2, 2))
    if x is None:
        return dx / 3.0 * np.sum(y[s0] + 4.0 * y[s1] + y[s2], axis=axis)
    h = np.diff(x, axis=axis)
    h0 = h[sl(slice(start, stop, 2))]
    h1 = h[sl(slice(start + 1, stop + 1, 2))]
    hsum = h0 + h1
    hprod = h0 * h1
    with np.errstate(divide="ignore", invalid="ignore"):
        h0divh1 = np.where(h1 != 0, h0 / np.where(h1 != 0, h1, 1.0), 0.0)
        inv = np.where(h0divh1 != 0, 1.0 / np.where(h0divh1 != 0, h0divh1, 1.0), 0.0)
        hh = np.where(hprod != 0, hsum / np.where(hprod != 0, hprod, 1.0), 0.0)
    tmp = hsum / 6.0 * (y[s0] * (2.0 - inv) + y[s1] * (hsum * hh) + y[s2] * (2.0 - h0divh1))
    return np.sum(tmp, axis=axis)


def simpson(y, x=None, *, dx=1.0, axis=-1):
    """The integral of samples y along axis by Simpson's rule, at the points
    x (or spacing dx).  With an even number of samples, the last interval
    uses Cartwright's correction, as in SciPy 1.11 and later."""
    # (complex samples and points stay complex, as in SciPy)
    y = np.asarray(y)
    # (y, x and dx in their common floating type before any difference is taken, as SciPy's xp_promote: float32
    # points of int64 or float64 samples lose nothing)
    dt = np.result_type(y, dx) if x is None else np.result_type(y, np.asarray(x), dx)
    if dt.kind not in "fc":
        dt = np.dtype(float)
    y = y.astype(dt)
    dx = np.asarray(dx, dtype=dt)[()]
    sl, axis = _along(y, axis)
    nd = y.ndim
    N = y.shape[axis]
    last_dx = dx
    if x is not None:
        x = np.asarray(x).astype(dt)
        if x.ndim == 1:
            shapex = [1] * nd
            shapex[axis] = x.shape[0]
            x = x.reshape(tuple(shapex))
        elif x.ndim != y.ndim:
            raise ValueError("If given, shape of x must be 1-D or the same as y.")
        if x.shape[axis] != N:
            raise ValueError("If given, length of x along axis must be the same as y.")
    if N % 2 == 0:
        val = 0.0
        result = 0.0
        if N == 2:
            if x is not None:
                last_dx = x[sl(-1)] - x[sl(-2)]
            val = 0.5 * last_dx * (y[sl(-1)] + y[sl(-2)])
        else:
            result = _basic_simpson(y, 0, N - 3, x, dx, axis, sl)
            if x is not None:
                diffs = np.diff(x, axis=axis)
                h = [diffs[sl(-2)], diffs[sl(-1)]]
            else:
                h = [dx, dx]

            def div(num, den):
                return np.where(den != 0, num / np.where(den != 0, den, 1.0), 0.0) if isinstance(den, np.ndarray) \
                    else (num / den if den != 0 else 0.0)
            alpha = div(2 * h[1] ** 2 + 3 * h[0] * h[1], 6 * (h[1] + h[0]))
            beta = div(h[1] ** 2 + 3.0 * h[0] * h[1], 6 * h[0])
            eta = div(1 * h[1] ** 3, 6 * h[0] * (h[0] + h[1]))
            result = result + (alpha * y[sl(-1)] + beta * y[sl(-2)] - eta * y[sl(-3)])
        result = result + val
    else:
        result = _basic_simpson(y, 0, N - 2, x, dx, axis, sl)
    return result


# ---------------------------------------------------------------- the fixed rules (engine/algo-quadrature-fixed-rules)

def cumulative_simpson(y, *, x=None, dx=1.0, axis=-1, initial=None):
    """The running integral of samples y along axis by Simpson's rule, each interval by a parabola, at the ascending
    points x (or spacing dx); initial is put first and added to all."""
    from _packs import quadrature_fixed_rules as _side
    return _side.cumulative_simpson(y, x, dx, axis, initial)


def romb(y, dx=1.0, axis=-1, show=False):
    """The integral of 2**k + 1 equally spaced samples y along axis by Romberg's method; show prints the table for
    one line of samples."""
    from _packs import quadrature_fixed_rules as _side
    return _side.romb(y, dx, axis, show)


def newton_cotes(rn, equal=0):
    """The weights and the error constant of the Newton-Cotes rule of order rn, or for the sample positions rn from 0 to
    len(rn) - 1.  Each is the double nearest to the exact value, for large orders too, where SciPy's are not."""
    from _packs import quadrature_fixed_rules as _side
    return _side.newton_cotes(rn, equal)


def lebedev_rule(n):
    """Lebedev's quadrature on the unit sphere, exact for polynomials of degree at most n: the points x, of shape (3, m), and
    their weights w, so that w @ f(x) is the integral of f over the sphere.  n is 3, 5, ..., 31 or 35, 41, ..., 131."""
    from _packs import scattered_sphere_lebedev as _side  # (which a page fetches: not needed to import this module)
    return _side.lebedev_rule(n)


try:
    __import__("_not_yet").install(__name__)
except ImportError:  # (this file under CPython, loaded by path: no hook to install)
    pass
