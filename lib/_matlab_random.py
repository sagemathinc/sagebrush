"""Random numbers for lib/_matlab.py, loaded at their first use: rand, randn, randperm and rng.
"""

import math as _math

import numpy as np

import _matlab as _m
from _matlab import _bi, _bs, _err, _finish, _isnumlike, _istext, _numel, _scalar, _text, Char, class_


# The ziggurat (Marsaglia and Tsang's, 256 layers): x[0] is the base strip's
# width v/f(r), x[1] = r = 3.6541528853610088, x[i] the right edge of layer
# i, to 15 significant digits as MATLAB's generator has them; x[256] = 0.
_ZX = np.array([
    3.91075795952492, 3.65415288536101, 3.44927829856143, 3.32024473383983, 3.2245750520478, 3.147889289518,
    3.08352613200214, 3.02783779176959, 2.97860327988184, 2.93436686720889, 2.89412105361341, 2.85713873087322,
    2.82287739682644, 2.79092117400193, 2.76094400527999, 2.73268535904401, 2.70593365612306, 2.68051464328574,
    2.65628303757674, 2.63311639363158, 2.61091051848882, 2.58957598670829, 2.56903545268184, 2.54922155032478,
    2.53007523215985, 2.51154444162669, 2.49358304127105, 2.47614993967052, 2.4592083743347, 2.44272531820036,
    2.42667098493715, 2.41101841390112, 2.39574311978193, 2.38082279517208, 2.36623705671729, 2.35196722737914,
    2.33799614879653, 2.32430801887113, 2.31088825060137, 2.29772334890286, 2.28480080272449, 2.27210899022838,
    2.25963709517379, 2.24737503294739, 2.23531338492992, 2.22344334009251, 2.21175664288416, 2.20024554661128,
    2.18890277162636, 2.17772146774029, 2.16669518035431, 2.15581781987674, 2.14508363404789, 2.13448718284602,
    2.12402331568952, 2.11368715068665, 2.10347405571488, 2.09337963113879, 2.0833996939983, 2.07353026351874,
    2.06376754781173, 2.05410793165065, 2.04454796521753, 2.03508435372962, 2.02571394786385, 2.0164337349062,
    2.00724083056053, 1.99813247135842, 1.98910600761744, 1.98015889690048, 1.97128869793366, 1.96249306494436,
    1.95376974238465, 1.94511656000868, 1.93653142827569, 1.92801233405266, 1.91955733659319, 1.91116456377125,
    1.90283220855043, 1.8945585256707, 1.88634182853678, 1.878180486293, 1.87007292107127, 1.86201760539967,
    1.8540130597602, 1.84605785028518, 1.83815058658281, 1.83028991968276, 1.82247454009388, 1.81470317596628,
    1.80697459135082, 1.79928758454972, 1.79164098655216, 1.78403365954944, 1.77646449552452, 1.76893241491127,
    1.76143636531891, 1.75397532031767, 1.74654827828172, 1.73915426128591, 1.73179231405296, 1.72446150294804,
    1.71716091501782, 1.7098896570713, 1.70264685479992, 1.69543165193456, 1.68824320943719, 1.68108070472517,
    1.67394333092612, 1.66683029616166, 1.65974082285818, 1.65267414708306, 1.64562951790478, 1.63860619677555,
    1.63160345693487, 1.62462058283303, 1.61765686957301, 1.61071162236983, 1.60378415602609, 1.59687379442279,
    1.58997987002419, 1.58310172339603, 1.57623870273591, 1.56939016341512, 1.56255546753104, 1.55573398346918,
    1.54892508547417, 1.542128153229, 1.53534257144151, 1.52856772943771, 1.521803020761, 1.51504784277671,
    1.50830159628131, 1.50156368511546, 1.49483351578049, 1.48811049705745, 1.48139403962819, 1.47468355569786,
    1.46797845861808, 1.46127816251028, 1.45458208188841, 1.44788963128058, 1.44120022484872, 1.43451327600589,
    1.42782819703026, 1.42114439867531, 1.41446128977547, 1.4077782768464, 1.40109476367925, 1.39441015092814,
    1.38772383568998, 1.38103521107586, 1.37434366577317, 1.36764858359748, 1.36094934303328, 1.35424531676263,
    1.34753587118059, 1.3408203658964, 1.33409815321936, 1.32736857762793, 1.32063097522106, 1.31388467315022,
    1.30712898903073, 1.30036323033084, 1.29358669373695, 1.28679866449324, 1.27999841571382, 1.27318520766536,
    1.26635828701823, 1.25951688606371, 1.2526602218949, 1.24578749554863, 1.23889789110569, 1.23199057474614,
    1.22506469375653, 1.21811937548548, 1.2111537262437, 1.20416683014438, 1.19715774787944, 1.19012551542669,
    1.18306914268269, 1.17598761201545, 1.16887987673083, 1.16174485944561, 1.15458145035993, 1.14738850542085,
    1.14016484436815, 1.13290924865253, 1.12562045921553, 1.11829717411934, 1.11093804601357, 1.10354167942464,
    1.09610662785202, 1.08863139065398, 1.0811144097034, 1.07355406579244, 1.06594867476212, 1.05829648333067,
    1.05059566459093, 1.04284431314415, 1.03504043983344, 1.02718196603564, 1.01926671746548, 1.01129241744,
    1.00325667954467, 0.99515699963509, 0.986990747099062, 0.978755155294224, 0.970447311064224, 0.96206414322304,
    0.953602409881086, 0.945058684468165, 0.936429340286575, 0.927710533401999, 0.91889818364959, 0.909987953496718,
    0.900975224461221, 0.891855070732941, 0.882622229585165, 0.87327106808886, 0.863795545553308, 0.854189171008163,
    0.844444954909153, 0.834555354086381, 0.824512208752291, 0.814306670135215, 0.80392911698997, 0.793369058840623,
    0.782615023307232, 0.771654424224568, 0.760473406430107, 0.749056662017815, 0.737387211434295, 0.725446140909999,
    0.713212285190975, 0.700661841106814, 0.687767892795788, 0.674499822837293, 0.660822574244419, 0.646695714894993,
    0.63207223638606, 0.61689699000775, 0.601104617755991, 0.584616766106378, 0.567338257053817, 0.549151702327164,
    0.529909720661557, 0.50942332960209, 0.487443966139235, 0.46363433679088, 0.43751840220787, 0.408389134611989,
    0.375121332878378, 0.335737519214422, 0.286174591792068, 0.215241895984875,
    0.0])


_ZR = np.concatenate([_ZX[1:] / _ZX[:-1], [0.0]])  # (the fast test: |u| < x[i+1]/x[i])


_ZF = np.exp(-0.5 * _ZX * _ZX)


def _randn(n):
    """n standard normals as MATLAB's randn makes them.  Each draw is two 32-bit
    words a, b: the layer i = 255 - (b >> 24), and u = 2w/2^53 - 1 with w the 53
    bits (a >> 3) and the low 24 bits of b.  Mostly u x[i] (|u| < x[i+1]/x[i]);
    otherwise a wedge, accepted when f(x[i]) + U (f(x[i+1]) - f(x[i])) < f(u x[i])
    with U one more uniform (two words, as rand's), else another draw; in the
    base strip, beyond r, the tail of Marsaglia's method.  Every step takes
    whole pairs of words, so the draws are found by pairs, vectorized, and only
    the few slow ones are followed one by one."""
    rs = _m._rng[0]
    if hasattr(rs, "normals"):
        # (a RandStream, by its own NormalTransform: lib/_matlab_fn/numeric_randstream.py)
        return rs.normals(n)
    out = np.empty(n)
    k = 0
    while k < n:
        st = rs.get_state()
        m = n - k
        P = m + m // 16 + 8  # (pairs: the draws, and room for the slow ones' extra uniforms)
        w = rs.randint(0, 4294967296, size=2 * P, dtype=np.uint32).astype(np.int64)
        a = w[0::2]
        b = w[1::2]
        lay = 255 - b // 16777216
        u = 2.0 * (((a // 8) * 16777216 + b % 16777216) / 9007199254740992.0) - 1.0
        val = u * _ZX[lay]
        fast = (lay < 255) & (np.abs(u) < _ZR[lay])
        slow = np.nonzero(~fast)[0]
        pos = 0  # the next pair
        si = 0
        done = False
        while k < n:
            while si < len(slow) and slow[si] < pos:
                si += 1
            nxt = int(slow[si]) if si < len(slow) else P
            take = min(nxt - pos, n - k)
            if take > 0:
                out[k:k + take] = val[pos:pos + take]
                k += take
                pos += take
            if k == n or pos >= P:
                break
            # a slow draw at pair pos: it needs further pairs, which must be in the buffer
            i = int(lay[pos])
            uu = float(u[pos])
            q = pos + 1
            if i == 0:
                res = None
                while q + 1 < P:
                    u1 = (int(a[q]) // 32 * 67108864 + int(b[q]) // 64) / 9007199254740992.0
                    u2 = (int(a[q + 1]) // 32 * 67108864 + int(b[q + 1]) // 64) / 9007199254740992.0
                    q += 2
                    x = -_math.log(u1) / 3.6541528853610088
                    y = -_math.log(u2)
                    if y + y >= x * x:
                        res = 3.6541528853610088 + x
                        break
                if res is None:
                    break
                out[k] = res if uu >= 0 else -res
                k += 1
                pos = q
                continue
            if q >= P:
                break
            U2 = (int(a[q]) // 32 * 67108864 + int(b[q]) // 64) / 9007199254740992.0
            x = uu * float(_ZX[i])
            f0 = float(_ZF[i])
            f1 = float(_ZF[i + 1])
            pos = q + 1
            if f0 + U2 * (f1 - f0) < _math.exp(-0.5 * x * x):
                out[k] = x
                k += 1
        # (the stream: back to where it was, then on by the words used)
        rs.set_state(st)
        if pos:
            rs.randint(0, 4294967296, size=2 * pos, dtype=np.uint32)
    return out


@_bs("rand")
def rand_(*args):
    d, cls = _m._rand_class(args, "rand", ("double", "single"))
    # (the samples in double and the class's copy)
    with _m._made(d, _m._cls_bytes(cls), native=8, copies=2):
        n = _m._prod(d)
        v = _m._rng[0].random_sample(n) if n else np.zeros(0)
        return _finish(np.asarray(v, dtype=np.float64).reshape(_m._stored(d)), cls or "double")


@_bs("randn")
def randn_(*args):
    d, cls = _m._rand_class(args, "randn", ("double", "single"))
    # (the ziggurat's two words per sample, the samples in double and the class's copy)
    with _m._made(d, _m._cls_bytes(cls), native=8, copies=3):
        n = _m._prod(d)
        v = _randn(n) if n else np.zeros(0)
        return _finish(np.asarray(v, dtype=np.float64).reshape(_m._stored(d)), cls or "double")


@_bs("randperm")
def randperm_(n, k=None):
    n = _m._int_arg(n)
    if k is not None and not 0 <= _m._int_arg(k) <= n:
        raise _err("randperm: K must be from 0 to N.")
    u = _m._rng[0].random_sample(n)
    p = np.argsort(u, kind="stable") + 1
    if k is not None:
        p = p[:_m._int_arg(k)]
    return np.asarray(p, dtype=np.float64).reshape((p.size, 1))


def _rng_generator(g):
    """rng's generator argument: Mersenne Twister only; another is refused, not substituted"""
    t = _text(g).lower() if _istext(g) else None
    if t not in ("twister", "default"):
        raise _err("rng: the generator '%s' is not supported in Sagebrush; 'twister' is." % (_text(g) if _istext(g) else class_(g)))


def _rng_seed_arg(a):
    x = _scalar(a) if not _istext(a) and _numel(a) == 1 else None
    if x is None or x != x or x != _math.floor(x) or not 0 <= x < 4294967296:
        raise _err("rng: the seed must be a nonnegative integer less than 2^32.")
    return int(x)


@_bi("rng")
def rng_n(nargout, *args):
    prev = None
    stream = _m._rng[0] if hasattr(_m._rng[0], "for_rng") else None  # (a RandStream)
    if stream is not None and (args or nargout >= 1):
        stream.for_rng()
    if nargout >= 1:
        # (State: the generator's state as a 625-by-1 uint32 column, as rng's page shows it: Mersenne Twister's
        # 624 words, then its position; MATLAB doesn't document the words' layout, only that rng(s) restores it)
        _n, key, pos = _m._rng[0].get_state()[:3]
        state = np.empty((1, 625), dtype=np.uint32)
        state[0, :624] = key
        state[0, 624] = pos
        prev = _m._struct1({"Type": Char("twister"), "Seed": _m._rng_seed[0], "State": state})
    if len(args) > 2:
        raise _err("rng: too many input arguments.")
    if args:
        a = args[0]
        if type(a) is _m.Struct:
            if len(args) > 1:
                raise _err("rng: a settings structure takes no other argument.")
            d = a.a[0] if len(a.a) == 1 else {}
            key = d.get("State")
            bad = "rng: the settings' State must be a generator state as rng returns it, a 625-by-1 uint32 vector."
            typ = d.get("Type")
            if typ is not None and (not _istext(typ) or _text(typ).lower() != "twister"):
                raise _err("rng: only the 'twister' generator is supported in Sagebrush; these settings are for another.")
            st = None if key is None or _numel(key) != 625 or not _isnumlike(key) or np.iscomplexobj(_m._arr(key)) else np.asarray(_m._arr(key)).reshape(-1)
            if st is None or not (0 <= float(st[624]) <= 624) or np.any(st != np.floor(st)) or np.any(st < 0) or np.any(st > 4294967295):
                raise _err(bad)
            if (int(st[0]) & 0x80000000) == 0 and not np.any(st[1:624]):
                # (the Mersenne Twister's one degenerate state: every bit that matters zero; it would give zeros forever
                # (randn would never return))
                raise _err("rng: the settings' State is the degenerate all-zero state, which no generator can be in.")
            _m._rng[0].set_state(("MT19937", st[:624].astype(np.uint32), int(st[624]), 0, 0.0))
            _m._rng_seed[0] = float(_scalar(d.get("Seed", 0.0)))
            return prev if prev is not None else _m.NOVAL
        if len(args) > 1:
            _rng_generator(args[1])
        if _istext(a):
            s = _text(a).lower()
            if s == "default":
                if len(args) > 1:
                    raise _err("rng: 'default' takes no generator.")
                seed = 0
            elif s == "shuffle":
                import time
                seed = int(time.time() * 1000) % 4294967296
            else:
                # (a generator named alone is rng(0, generator), as rng's page says; only twister)
                _rng_generator(a)
                seed = 0
        else:
            seed = _rng_seed_arg(a)
        if stream is not None:
            stream.replaced()
        _m._rng[0] = np.random.RandomState(seed if seed != 0 else 5489)
        _m._rng_seed[0] = float(seed)
    return prev if prev is not None else _m.NOVAL


# (loaded lazily: wrapped for sparse arguments as the start's built-ins are, if sparse matrices are already active)
_m._lazy_loaded(__name__)
