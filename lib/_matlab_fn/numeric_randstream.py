"""RandStream: streams of random numbers of their own, of the Mersenne Twister (lib/_matlab_random.py has rand, randn,
randperm and rng, which draw from the global one).

The rules are those of MATLAB's public documentation of RandStream and its functions.  A stream is also what _matlab._rng holds while it is the global one: rand, randi and randperm draw from it with
random_sample and words, randn with normals."""

import math as _math

import numpy as np

import _matlab as _m
import _matlab_random as _random
from _matlab import Char, NOVAL, _err, _isnumlike, _istext, _numel, _scalar, _text, class_
from _matlab_fn import bi, bs, overload

_GENERATORS = {"dsfmt19937": "simdtwister", "mcg16807": "v4", "mlfg6331_64": "multfibonacci", "mrg32k3a": "combrecursive",
               "pcg64dxsm": "pcg", "philox4x32_10": "philox", "shr3cong": "v5normal", "swb2712": "v5uniform",
               "threefry4x64_20": "threefry", "xoshiro256pp": "xoshiro"}
_TRANSFORMS = {"polar": "Polar", "inversion": "Inversion"}
_PROPS = ("Type", "NumStreams", "StreamIndex", "Substream", "Seed", "State", "NormalTransform", "Antithetic", "FullPrecision")
_READONLY = ("Type", "NumStreams", "StreamIndex", "Seed")
# (State's last word: the position, 0 to 624, and these bits, for randn's polar pairs: see RandStream.state)
_PENDING, _UNKNOWN, _ANTI = 1024, 2048, 4096


def _new_rs(seed):
    # (seed 0 is the generator's own default seed, 5489, as rng(0) has it)
    return np.random.RandomState(seed if seed != 0 else 5489)


class RandStream(_m.ValueObj, _m.HandleObj):
    """a stream: every variable that holds it shares it.  rs: the generator; spare: the second normal of a polar pair not
    yet returned, None, or "unknown" when something else was drawn or set since; before: the generator's state before
    that pair; stale: rng has set up the global stream anew since it was this one"""
    mclass = _mclass = "RandStream"
    _value_class = False
    shape = (1, 1)
    methods = ("rand", "randn", "randi", "randperm", "reset", "copy", "get", "set")

    def __init__(self, seed=0, transform="Inversion", anti=False, rs=None):
        _m.HandleObj.__init__(self)
        self.rs = _new_rs(seed) if rs is None else rs
        self.seed, self.transform, self.anti = int(seed), transform, anti
        self.spare = self.before = None
        self.stale = False

    # ---- the generator's part (what _matlab._rng[0] is asked for)

    def check(self):
        if self.stale:
            raise _err("RandStream: rng was called while this was the global stream; whether it still is, isn't confirmed. "
                       "Call RandStream.getGlobalStream again.")

    def _uniforms(self, n):
        u = self.rs.random_sample(n)
        return 1.0 - u if self.anti else u

    def random_sample(self, n):
        self.check()
        if n:
            self._forget()
        return self._uniforms(n)

    def _forget(self):
        # (whether a polar pair's second value survives other draws and settings isn't documented)
        if self.spare is not None:
            self.spare, self.before = "unknown", None

    def normals(self, n):
        """n standard normals, by the stream's NormalTransform"""
        self.check()
        if self.transform == "Polar":
            return self._polar(n)
        # (one uniform u each; with Antithetic 1 - u, whose normal is that of u with the other sign)
        self._forget()
        z = _random._num.normal(_random._Twister(self.rs), n)
        return -z if self.anti else z

    def words(self, n):
        """the generator's next 32-bit words, for randi and randperm; with Antithetic their complements (own rule: the
        integers' counterpart of 1 - u)"""
        self.check()
        if n:
            self._forget()
        w = _random._Twister(self.rs).words(n)
        return 4294967295 - w if self.anti else w

    def _polar(self, n):
        """The polar method: from uniforms u1, u2 the point v = 2u - 1, taken when 0 < r = |v|^2 < 1, gives the two normals
        v sqrt(-2 log(r)/r), in that order.  (Derived here: v is uniform in the disc, so r is uniform on (0, 1) and v/sqrt(r)
        a uniform direction, independent of it; -2 log(r) then has the distribution of |z|^2 for two normals z.)"""
        if type(self.spare) is str:
            raise _err("randn: the stream has given one of a pair of 'Polar' normals, and other numbers were drawn or a "
                       "property set since; what MATLAB gives next isn't confirmed. reset the stream first.")
        out = np.empty(n)
        k = 0
        if self.spare is not None and n:
            out[0] = self.spare
            self.spare = self.before = None
            k = 1
        while k < n:
            want = (n - k + 1) // 2
            st = self.rs.get_state()
            v = 2.0 * self._uniforms(2 * (want + want // 3 + 8)) - 1.0
            v = v.reshape((-1, 2))
            r = v[:, 0] * v[:, 0] + v[:, 1] * v[:, 1]
            ok = np.nonzero((r < 1.0) & (r > 0.0))[0][:want]
            r = r[ok]
            z = (v[ok] * np.sqrt(-2.0 * np.log(r) / r).reshape((-1, 1))).reshape(-1)
            take = min(n - k, len(z))
            out[k:k + take] = z[:take]
            k += take
            if k == n:
                # (the generator: back, then on by the pairs used)
                used = int(ok[-1]) + 1
                self.rs.set_state(st)
                if take < len(z):
                    first = int(ok[-2]) + 1 if len(ok) > 1 else 0
                    if first:
                        self.rs.random_sample(2 * first)
                    self.before = self.rs.get_state()
                    self.spare = float(z[-1])
                    used -= first
                self.rs.random_sample(2 * used)
        return out

    def get_state(self):
        return self.rs.get_state()

    def set_state(self, st):
        """rng(s): the global stream is set up anew"""
        rs = np.random.RandomState(5489)
        rs.set_state(st)
        self.replaced()
        _m._rng[0] = rs

    def replaced(self):
        self.stale = True

    def for_rng(self):
        """rng's settings hold no NormalTransform: with one of the stream's own, what rng does to it isn't documented"""
        if self.transform != "Inversion" or self.anti:
            raise _err("rng: the global stream is a RandStream with a NormalTransform or Antithetic of its own; what rng does "
                       "to these isn't confirmed. Use reset, or RandStream.setGlobalStream with a new stream.")

    # ---- State

    def state(self):
        """625 uint32 words, a column: the Mersenne Twister's 624 and its position (MATLAB doesn't document the layout).
        Between the two normals of a polar pair they are those before the pair, marked: setting them draws it again."""
        flags = 0
        st = self.rs.get_state()
        if type(self.spare) is str:
            flags = _UNKNOWN
        elif self.spare is not None:
            st = self.before
            flags = _PENDING + (_ANTI if self.anti else 0)
        out = np.empty((1, 625), dtype=np.uint32)
        out[0, :624] = st[1]
        out[0, 624] = int(st[2]) + flags
        return out

    @staticmethod
    def read_state(v):
        """(the generator's state, the flags) of a value of State"""
        bad = "RandStream: State must be a value read from the State of a 'mt19937ar' stream, a 625-by-1 uint32 vector."
        if _istext(v) or not _isnumlike(v) or _numel(v) != 625 or class_(v) != "uint32":
            raise _err(bad)
        w = np.asarray(_m._arr(v)).reshape(-1)
        last = int(w[624])
        pos, flags = last % 1024, last - last % 1024
        if pos > 624 or flags not in (0, _PENDING, _PENDING + _ANTI, _UNKNOWN):
            raise _err(bad)
        if (int(w[0]) & 0x80000000) == 0 and not np.any(w[1:624]):
            raise _err("RandStream: State is all zero, which no generator's is.")
        return ("MT19937", w[:624].astype(np.uint32), pos, 0, 0.0), flags

    def put_state(self, st, flags):
        self.rs.set_state(st)
        self.spare = "unknown" if flags == _UNKNOWN else None
        self.before = None
        if flags & _PENDING:
            now = self.anti
            self.anti = bool(flags & _ANTI)
            try:
                self._polar(1)
            finally:
                self.anti = now
            if self.transform != "Polar" or now != bool(flags & _ANTI):
                self._forget()

    def restart(self, seed):
        self.check()
        self.rs = _new_rs(seed)
        self.seed = int(seed)
        self.spare = self.before = None
        if _m._rng[0] is self:
            _m._rng_seed[0] = float(seed)

    def twin(self):
        self.check()
        rs = np.random.RandomState(5489)
        rs.set_state(self.rs.get_state())
        t = RandStream(self.seed, self.transform, self.anti, rs)
        t.spare, t.before = self.spare, self.before
        return t

    # ---- the value (_matlab.ValueObj)

    @property
    def a(self):
        # (asked for by what works on arrays of elements: a transpose, a for loop)
        raise _no_arrays()

    def copy(self):
        return self

    def blocks(self):
        self.check()
        if self.anti:
            raise _err("RandStream: the display of a stream with Antithetic on isn't confirmed; get(s) lists its properties.")
        return [], ["mt19937ar random stream%s\n             Seed: %d\n  NormalTransform: %s"
                    % (" (current global stream)" if _m._rng[0] is self else "", self.seed, self.transform)], True

    def brief(self, in_cell):
        return "1×1 RandStream" if in_cell else "[1×1 RandStream]"

    def getprop(self, name):
        if name not in _PROPS:
            raise _err("Unrecognized method, property, or field '%s' for class 'RandStream'." % name, "MATLAB:noSuchMethodOrField")
        self.check()
        if name == "Type":
            return Char("mt19937ar")
        if name == "NormalTransform":
            return Char(self.transform)
        if name == "Seed":
            return np.array([[self.seed]], dtype=np.uint32)
        if name in ("NumStreams", "StreamIndex"):
            return _m._finish(np.array([[1.0]]), "uint64")
        if name == "State":
            return self.state()
        return 1.0 if name == "Substream" else self.anti if name == "Antithetic" else True

    mget = getprop

    def setprop(self, name, v):
        if name not in _PROPS:
            raise _err("Unrecognized property '%s' for class 'RandStream'." % name, "MATLAB:noPublicFieldForClass")
        if name in _READONLY:
            raise _err("RandStream: the property '%s' is read-only%s." % (name, "; reset(s, seed) sets it" if name == "Seed" else ""),
                       "MATLAB:class:SetProhibited")
        self.check()
        if name == "State":
            self.put_state(*self.read_state(v))
        elif name == "NormalTransform":
            self._configure(_transform(v), self.anti)
        elif name == "Antithetic":
            self._configure(self.transform, _flag(name, v))
        elif name == "Substream":
            _one(name, v)
        else:
            _full(v)
        return self

    def mset(self, name, v):
        self.setprop(name, v)

    def _configure(self, transform, anti):
        if (transform, anti) != (self.transform, self.anti):
            self._forget()
        self.transform, self.anti = transform, anti

    def paren(self, args):
        for a in args:
            if a is not _m.COLON and not (_isnumlike(a) and _numel(a) == 1 and _scalar(a) == 1):
                raise _no_arrays()
        return self

    def set_paren(self, args, v):
        raise _no_arrays()

    def empty(self):
        return self

    def join(self, vals, dim):
        raise _no_arrays()

    def delete(self, *args):
        raise _err("RandStream: deleting a stream is not supported in Sagebrush.")

    def operator(self, name, a, b):
        raise _err("Operator '%s' is not supported for operands of type 'RandStream'." % name, "MATLAB:UndefinedFunction")

    def equal(self, other, nan_equal):
        if type(other) is not RandStream:
            return False
        if other is not self:
            raise _err("isequal of two different RandStream objects is not supported in Sagebrush; s1 == s2 tells whether they are "
                       "the same one.")
        return True


def _no_arrays():
    return _err("Arrays of RandStream objects are not supported in Sagebrush; a cell array holds several.")


# ---- arguments

def _real1(v):
    """v as a real number, or None: text, an array, a complex number"""
    if _istext(v) or not _isnumlike(v) or _numel(v) != 1 or np.asarray(_m._arr(v)).dtype.kind == "c":
        return None
    return _scalar(v)


def _seed(v, shuffle=True):
    if _istext(v):
        if shuffle and _text(v).lower() == "shuffle":
            import time
            return int(time.time() * 1000) % 4294967296
    x = _real1(v)
    if x is None or x != x or not 0 <= x < 4294967296 or x != _math.floor(x):
        raise _err("RandStream: the seed must be a nonnegative integer less than 2^32%s." % (", or 'shuffle'" if shuffle else ""))
    return int(x)


def _transform(v):
    name = _text(v).lower() if _istext(v) else None
    if name == "ziggurat":
        raise _err("RandStream: the NormalTransform 'Ziggurat' is not in Sagebrush: randn works by 'Inversion', the default here, "
                   "or 'Polar'.")
    t = _TRANSFORMS.get(name)
    if t is None:
        raise _err("RandStream: NormalTransform must be 'Inversion' or 'Polar'.")
    return t


def _flag(name, v):
    if _real1(v) not in (0, 1):
        raise _err("RandStream: %s must be true or false (1 or 0)." % name)
    return bool(_scalar(v))


def _full(v):
    if not _flag("FullPrecision", v):
        raise _err("RandStream: FullPrecision = false is not supported in Sagebrush: the numbers MATLAB draws then are not documented.")


def _one(name, v):
    if _real1(v) != 1:
        raise _err("RandStream: %s must be 1: the generator 'mt19937ar' has no multiple streams or substreams." % name)


def _stream(what, v):
    if type(v) is not RandStream:
        raise _err("%s: the argument must be a RandStream object, not %s." % (what, class_(v)), "MATLAB:UndefinedFunction")
    return v


def _make(what, args, names):
    """(a new stream of the arguments generator, Name, Value, ..., the options among `names` that aren't the stream's own)"""
    if not args or not _istext(args[0]) or _numel(args[0]) == 0:
        raise _err("%s: the first argument must be the name of a generator, such as 'mt19937ar'." % what)
    g = _text(args[0])
    if g.lower() not in ("mt19937ar", "twister"):
        if g.lower() in _GENERATORS or g.lower() in _GENERATORS.values():
            raise _err("%s: the generator '%s' is not supported in Sagebrush; 'mt19937ar' ('twister') is." % (what, g))
        raise _err("%s: there is no generator '%s'." % (what, g))
    rest = args[1:]
    if len(rest) % 2:
        raise _err("%s: the arguments after the generator must be pairs of a name and a value." % what)
    known = ("Seed", "NormalTransform", "Antithetic", "FullPrecision") + names
    given = {}
    for i in range(0, len(rest), 2):
        n = _text(rest[i]) if _istext(rest[i]) else ""
        key = next((k for k in known if k.lower() == n.lower()), None)
        if key is None:
            raise _err("%s: '%s' is not one of the names %s." % (what, n, ", ".join(known)))
        given[key] = rest[i + 1]
    if "FullPrecision" in given:
        _full(given["FullPrecision"])
    s = RandStream(_seed(given.get("Seed", 0.0)), _transform(given.get("NormalTransform", Char("Inversion"))),
                   _flag("Antithetic", given.get("Antithetic", False)))
    return s, given


# ---- functions

@bs("RandStream")
def randstream_(*args):
    """RandStream(generator, Name, Value, ...): a new stream; RandStream(s): a copy of the stream s"""
    if args and type(args[0]) is RandStream:
        if len(args) > 1:
            raise _err("RandStream: a copy of a stream takes no other argument.")
        return args[0].twin()
    return _make("RandStream", args, ())[0]


@bi("RandStream.create")
def create_(nargout, *args):
    """RandStream.create(generator, Name, Value, ...): a new stream, with CellOutput true in a cell; more than one takes
    a generator with multiple streams, which the Mersenne Twister isn't"""
    s, given = _make("RandStream.create", args, ("NumStreams", "StreamIndices", "CellOutput"))
    for n in ("NumStreams", "StreamIndices"):
        if n in given:
            _one(n, given[n])
    if nargout > 1:
        raise _err("RandStream.create: the generator 'mt19937ar' has no multiple streams: one output.")
    return _m.Cell([s], (1, 1)) if _flag("CellOutput", given.get("CellOutput", False)) else s


@bi("RandStream.list")
def list_(nargout, *args):
    """RandStream.list: refused, a table of the generators"""
    raise _err("RandStream.list is not supported in Sagebrush: it gives a table. The generator here is 'mt19937ar' ('twister').")


@bs("RandStream.getGlobalStream")
def getglobal_():
    """RandStream.getGlobalStream: the stream rand, randn, randi and randperm draw from"""
    s = _m._rng[0]
    if type(s) is not RandStream:
        s = _m._rng[0] = RandStream(_m._rng_seed[0], rs=s)
    return s


@bi("RandStream.setGlobalStream")
def setglobal_(nargout, *args):
    """RandStream.setGlobalStream(s): rand, randn, randi and randperm draw from s; the output is the stream before"""
    if len(args) != 1:
        raise _err("RandStream.setGlobalStream: one argument, a RandStream object.")
    s = _stream("RandStream.setGlobalStream", args[0])
    s.check()
    prev = getglobal_()
    _m._rng[0] = s
    _m._rng_seed[0] = float(s.seed)
    return prev if nargout else NOVAL


@overload(RandStream, "reset")
def reset_(nargout, *args):
    """reset(s): the stream s from its seed's beginning again; reset(s, seed): from another seed's"""
    if nargout or not 1 <= len(args) <= 2:
        raise _err("reset: the arguments are a RandStream object and, optionally, a seed; it has no output.")
    s = _stream("reset", args[0])
    s.restart(_seed(args[1], False) if len(args) == 2 else s.seed)
    return NOVAL


@bs("copy")
def copy_(s):
    """copy(s): a stream with the properties and state of s"""
    return _stream("copy", s).twin()


def _draw(name):
    def f(nargout, *args):
        s = args[0]
        if type(s) is not RandStream or any(type(a) is RandStream for a in args[1:]):
            raise _err("%s: a RandStream object is the first argument only." % name)
        s.check()
        held = _m._rng[0]
        _m._rng[0] = s
        try:
            return _m._B[name].call(nargout, args[1:])
        finally:
            _m._rng[0] = held
    return f


for _n in ("rand", "randn", "randi", "randperm"):
    overload(RandStream, _n)(_draw(_n))


@overload(RandStream, "get")
def get_(nargout, *args):
    """get(s): a structure of the stream's properties; without an output they are listed"""
    if len(args) != 1:
        raise _err("get: with a RandStream object it takes no other argument; use s.%s." % (_text(args[1]) if _istext(args[1]) else "Seed"))
    st = _m._struct1({n: args[0].getprop(n) for n in _PROPS})
    if nargout:
        return st
    _m._write("\n".join(_m._blocks(st)[1]) + "\n\n")
    return NOVAL


@overload(RandStream, "set")
def set_(nargout, *args):
    """set(s, A): the properties of the structure A = get(t)"""
    A = args[1] if len(args) == 2 and type(args[0]) is RandStream else None
    if nargout or type(A) is not _m.Struct or len(A.a) != 1 or set(A.a[0]) != set(_PROPS):
        raise _err("set: with a RandStream object the other argument is a structure that get(s) returned; one property is set with s.Name = value.")
    s, d = args[0], A.a[0]
    s.check()
    if not _istext(d["Type"]) or _text(d["Type"]) != "mt19937ar":
        raise _err("set: the properties are of a stream of another generator.")
    for n in ("NumStreams", "StreamIndex", "Substream"):
        _one(n, d[n])
    _full(d["FullPrecision"])
    seed, transform, anti, st = _seed(d["Seed"], False), _transform(d["NormalTransform"]), _flag("Antithetic", d["Antithetic"]), s.read_state(d["State"])
    s.restart(seed)
    s.transform, s.anti = transform, anti
    s.put_state(*st)
    return NOVAL
