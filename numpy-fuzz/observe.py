"""Observer for the NumPy differential fuzzer (design/numpy-fuzz.md section 6.1).

The same file runs unchanged under CPython with NumPy 2.5.1 and under Sagebrush
(`node dist/src/cli.js`). It encodes every statement's result, the warnings and
exceptions, and at the end every live variable (contract C5), finds memory
sharing with a write probe (section 6.1.2), fills storage NumPy leaves
uninitialized with a fixed sentinel (section 6.1.3), and runs batches of
programs (contract C4).

It uses only primitives checked to behave the same on both engines:
isinstance with np.ndarray, np.generic, np.dtype, np.bool_, np.integer,
np.floating, np.complexfloating, np.str_ and np.bytes_; dtype.kind,
dtype.itemsize and dtype.char (not dtype.str, .byteorder or .num, which
Sagebrush lacks); str(dtype); a.shape, a.strides, a.ndim, a.size, a.base;
a.flags.c_contiguous, f_contiguous, owndata, writeable and aligned;
a.setflags(write=...); a.copy(); a.tolist(); a.tobytes() (C order, used for
float and complex dtypes only); a[...] = v and a[idx] = v with a full tuple
index; np.seterr, np.geterr, np.set_printoptions and np.get_printoptions;
warnings.catch_warnings(record=True) entered by hand; exec(compile(...)) and
sys.modules. It never calls np.shares_memory, a.view(dtype) or
__array_interface__ (section 6.1 table).
"""
import json
import math
import re
import sys
import time
import warnings

import numpy as np

# Section 6.1.2 and section 4: the write probe runs after every statement whose
# result holds an array (True), or only after statements the renderer marks as
# view-returning (False). The end-of-program probe always runs.
PROBE_EVERY_STATEMENT = True

_STATE = {"current": None, "emitted": None}
_ADDR = re.compile(r"0x[0-9a-fA-F]+")


# --- value encoding (section 6.1.1, contract C5) ---------------------------

def _hexf(x):
    x = float(x)
    if x != x:
        # Keep the sign bit: float.hex gives "nan" for both signs.
        return "-nan" if math.copysign(1.0, x) < 0 else "nan"
    return x.hex()


def _tname(x):
    t = type(x)
    if isinstance(x, (np.generic, np.ndarray, np.dtype)):
        return t.__module__ + "." + t.__qualname__
    return t.__qualname__


def _flat(a):
    """The C-order elements of an ndarray as a flat Python list."""
    t = a.tolist()
    if a.ndim == 0:
        return [t]
    out = []

    def walk(x, depth):
        if depth == 1:
            out.extend(x)
        else:
            for y in x:
                walk(y, depth - 1)

    walk(t, a.ndim)
    return out


_NAN = {2: (0x7C00, 0x03FF), 4: (0x7F800000, 0x007FFFFF),
        8: (0x7FF0000000000000, 0x000FFFFFFFFFFFFF)}


def _part_hex(b):
    v = int.from_bytes(b, "little")
    e, m = _NAN[len(b)]
    if v & e == e and v & m:
        # The sign bit is kept; the payload is not (engines need not agree on it).
        return "-nan" if v >> (8 * len(b) - 1) else "nan"
    return b.hex()


def _bits(a):
    kind = a.dtype.kind
    if kind == "f" or kind == "c":
        raw = a.tobytes()
        step = a.dtype.itemsize if kind == "f" else a.dtype.itemsize // 2
        parts = [_part_hex(raw[i:i + step]) for i in range(0, len(raw), step)]
        if kind == "f":
            return parts
        return [[parts[i], parts[i + 1]] for i in range(0, len(parts), 2)]
    flat = _flat(a)
    if kind == "b":
        return [bool(x) for x in flat]
    if kind == "i" or kind == "u":
        return [int(x) for x in flat]
    if kind == "U":
        return [[ord(c) for c in s] for s in flat]
    if kind == "S":
        return [bytes(s).hex() for s in flat]
    return [enc(x) for x in flat]


def _enc_dtype(d):
    return {"dtype": str(d), "kind": d.kind, "itemsize": d.itemsize, "char": d.char}


def _enc_array(a):
    f = a.flags
    out = {"t": "ndarray", "shape": list(a.shape), "strides": list(a.strides),
           "flags": {"C": bool(f.c_contiguous), "F": bool(f.f_contiguous), "OWN": bool(f.owndata),
                     "W": bool(f.writeable), "A": bool(f.aligned)},
           "bits": _bits(a)}
    out.update(_enc_dtype(a.dtype))
    return out


def enc(x):
    """Contract C5 encoding of any value, recursively."""
    if isinstance(x, np.ndarray):
        return _enc_array(x)
    if isinstance(x, np.generic):
        out = {"t": _tname(x)}
        if isinstance(x, np.bool_):
            out["v"] = bool(x)
        elif isinstance(x, np.integer):
            out["v"] = int(x)
        elif isinstance(x, np.floating):
            out["v"] = _hexf(x)
        elif isinstance(x, np.complexfloating):
            out["v"] = [_hexf(x.real), _hexf(x.imag)]
        elif isinstance(x, np.str_):
            out["v"] = [ord(c) for c in str(x)]
        elif isinstance(x, np.bytes_):
            out["v"] = bytes(x).hex()
        else:
            out["repr"] = _ADDR.sub("0x?", repr(x))
        return out
    if isinstance(x, np.dtype):
        out = {"t": "dtype"}
        out.update(_enc_dtype(x))
        return out
    if x is None:
        return {"t": "NoneType"}
    if isinstance(x, bool):
        return {"t": _tname(x), "v": x}
    if isinstance(x, int):
        return {"t": _tname(x), "v": int(x)}
    if isinstance(x, float):
        return {"t": _tname(x), "v": _hexf(x)}
    if isinstance(x, complex):
        return {"t": _tname(x), "v": [_hexf(x.real), _hexf(x.imag)]}
    if isinstance(x, str):
        return {"t": _tname(x), "v": [ord(c) for c in x]}
    if isinstance(x, bytes):
        return {"t": _tname(x), "v": x.hex()}
    if isinstance(x, (tuple, list)):
        return {"t": _tname(x), "items": [enc(y) for y in x]}
    if isinstance(x, slice):
        return {"t": "slice", "start": enc(x.start), "stop": enc(x.stop), "step": enc(x.step)}
    return {"t": _tname(x), "repr": _ADDR.sub("0x?", repr(x))}


def exc(e):
    mro = []
    for c in type(e).__mro__:
        mro.append(c.__name__)
        if c is Exception:
            break
    return {"type": type(e).__name__, "mro": mro, "msg": str(e)}


def _warning(w):
    return {"cat": w.category.__name__, "msg": str(w.message)}


# --- the write probe (section 6.1.2) ----------------------------------------

def _fingerprint(a):
    return repr(_flat(a))


def _constants(kind):
    if kind == "b":
        return True, False
    if kind == "i" or kind == "u":
        return 1, 2
    if kind == "f":
        return 1.0, 2.0
    if kind == "c":
        return complex(1, 1), complex(2, 2)
    if kind == "U":
        return "a", "b"
    if kind == "S":
        return b"a", b"b"
    return "npfuzz-probe-1", "npfuzz-probe-2"


def _labels(kind, itemsize):
    """(base, label(digit)) for the fine probe: one distinct label per digit."""
    if kind == "b":
        return 2, lambda d: bool(d)
    if kind == "i" or kind == "u":
        return (100 if itemsize == 1 else 10000), lambda d: d + 1
    if kind == "f":
        return 2000, lambda d: float(d + 1)
    if kind == "c":
        return 2000, lambda d: complex(d + 1, -(d + 1))
    if kind == "U":
        return 10000, lambda d: chr(0x4E00 + d)
    if kind == "S":
        return 200, lambda d: bytes([d + 1])
    return 1000000, lambda d: d + 1


def _decode(v):
    """[(part, digit)] read back from one element written by the fine probe."""
    if isinstance(v, bool) or isinstance(v, np.bool_):
        return [(0, int(bool(v)))]
    if isinstance(v, complex):
        return [(0, int(v.real) - 1), (1, int(-v.imag) - 1)]
    if isinstance(v, float):
        return [(0, int(v) - 1)] if v > 0 else [(1, int(-v) - 1)]
    if isinstance(v, int):
        return [(0, v - 1)]
    if isinstance(v, str):
        return [(0, ord(v[0]) - 0x4E00)] if v else []
    if isinstance(v, bytes):
        return [(0, v[0] - 1)] if v else []
    return []


def _unravel(k, shape):
    idx = []
    for s in reversed(shape):
        idx.append(k % s)
        k //= s
    return tuple(reversed(idx))


def _owners(arrays):
    owners = []
    for a in arrays:
        x = a
        while isinstance(x, np.ndarray):
            if x.flags.owndata and not any(o is x for o in owners):
                owners.append(x)
            x = x.base
    return owners


class _Restore:
    def __init__(self, owner, arrays):
        self.owner = owner
        self.arrays = arrays
        self.saved = owner.copy()
        self.flag = bool(owner.flags.writeable)
        self.before = _enc_array(owner)
        self.prints = [_fingerprint(a) for a in arrays]
        owner.setflags(write=True)

    def done(self, errors, where):
        self.owner[...] = self.saved
        self.owner.setflags(write=self.flag)
        if _enc_array(self.owner) != self.before or \
                [_fingerprint(a) for a in self.arrays] != self.prints:
            errors.append(where + ": write probe restore failed")


def address_map(named, errors, where="probe"):
    """{name: sorted [[owner, k, part], ...] or "unresolved"} for the ndarrays in named.

    Coarse probe: every owner is written with two constants and an array whose
    elements change belongs to it. Fine probe, only for owners with two or more
    member arrays: each element of the owner gets a label (written element by
    element, in as many passes as the label alphabet needs) and each member's
    elements are read back as (owner, element, part) addresses.
    """
    names = sorted(n for n in named if isinstance(named[n], np.ndarray))
    arrays = [named[n] for n in names]
    result = {}
    members = {n: [] for n in names}
    owners = _owners(arrays)
    for oi, owner in enumerate(owners):
        guard = _Restore(owner, arrays)
        try:
            c1, c2 = _constants(owner.dtype.kind)
            owner[...] = c1
            first = [_fingerprint(a) for a in arrays]
            owner[...] = c2
            second = [_fingerprint(a) for a in arrays]
        finally:
            guard.done(errors, where)
        group = [i for i in range(len(arrays))
                 if first[i] != guard.prints[i] or second[i] != guard.prints[i]]
        for i in group:
            members[names[i]].append(oi)
        if len(group) < 2:
            for i in group:
                result.setdefault(names[i], set()).add((oi, -1, -1))
            continue
        base, label = _labels(owner.dtype.kind, owner.dtype.itemsize)
        n = owner.size
        passes = 1
        while base ** passes < n:
            passes += 1
        acc = {i: None for i in group}
        guard = _Restore(owner, arrays)
        try:
            for p in range(passes):
                scale = base ** p
                for k in range(n):
                    owner[_unravel(k, owner.shape)] = label((k // scale) % base)
                for i in group:
                    read = [_decode(v) for v in _flat(arrays[i])]
                    if acc[i] is None:
                        acc[i] = [[[part, 0] for part, _ in e] for e in read]
                    for slots, e in zip(acc[i], read):
                        for slot, (part, digit) in zip(slots, e):
                            slot[1] += digit * scale
        finally:
            guard.done(errors, where)
        for i in group:
            addrs = result.setdefault(names[i], set())
            for slots in acc[i]:
                for part, k in slots:
                    addrs.add((oi, k, part))
    out = {}
    for i, name in enumerate(names):
        if arrays[i].size == 0:
            out[name] = []
        elif not members[name]:
            out[name] = "unresolved"
        else:
            out[name] = sorted([list(t) for t in result.get(name, ())])
    return out


def _share(a, b):
    if a == "unresolved" or b == "unresolved":
        return "unresolved" if (a != [] and b != []) else False
    if any(x[1] == -1 for x in a) or any(x[1] == -1 for x in b):
        # Coarse-only members: the owner has a single member array.
        return bool({x[0] for x in a} & {x[0] for x in b})
    sa = {tuple(x) for x in a}
    return any(tuple(x) in sa for x in b)


def _result_arrays(r):
    if isinstance(r, np.ndarray):
        return [r]
    if isinstance(r, (tuple, list)):
        return [x for x in r if isinstance(x, np.ndarray)]
    return []


# --- uninitialized storage (section 6.1.3) ---------------------------------

def sentinel(dtype):
    kind = dtype.kind
    if kind == "i":
        return -7
    if kind == "u":
        return 7  # (2**64 - 7 made Sagebrush refuse uint64 fills)
    if kind == "f":
        return -7.25
    if kind == "c":
        return complex(-7.25, -7.25)
    if kind == "b":
        return False
    if kind == "U":
        return "?"
    if kind == "S":
        return b"?"
    return None


def _shape_of(m):
    if isinstance(m, np.ndarray):
        return tuple(m.shape), _flat(m)
    if isinstance(m, (list, tuple)):
        shape = []
        x = m
        while isinstance(x, (list, tuple)):
            shape.append(len(x))
            if not x:
                break
            x = x[0]
        flat = []

        def walk(y, depth):
            if depth == len(shape):
                flat.append(y)
            else:
                for z in y:
                    walk(z, depth + 1)

        walk(m, 0)
        return tuple(shape), flat
    return (), [m]


def _enc_undefined(x):
    """A where= result with no out= that came back as a scalar: its type only (contract C5)."""
    if isinstance(x, np.generic):
        return {"t": _tname(x), "undefined": True}
    if isinstance(x, tuple):
        return {"t": _tname(x), "items": [_enc_undefined(y) for y in x]}
    return enc(x)


# --- one program's observation ---------------------------------------------

class Obs:
    def __init__(self, pid):
        self.pid = pid
        self.stmts = {}
        self.bad = set()
        self.errors = []
        self.sid = None
        self.w0 = 0
        self.undefined = None
        self.final = None
        self.closed = False
        self._cw = warnings.catch_warnings(record=True)
        self.rec = self._cw.__enter__()
        warnings.simplefilter("always")
        _STATE["current"] = self

    # statements
    def go(self, sid, deps):
        self.sid = sid
        for d in deps:
            if d in self.bad:
                self.stmts[str(sid)] = {"status": "skipped", "skipped_by": d}
                self.bad.add(sid)
                return False
        self.w0 = len(self.rec)
        self.undefined = None
        return True

    def _warnings(self):
        return [_warning(w) for w in self.rec[self.w0:]]

    def fail(self, e):
        self.stmts[str(self.sid)] = {"status": "error", "exc": exc(e), "warnings": self._warnings()}
        self.bad.add(self.sid)

    def ok(self, result, inputs, probe):
        rec = {"status": "ok", "warnings": self._warnings()}
        self.stmts[str(self.sid)] = rec
        try:
            rec["result"] = enc(result) if self.undefined is None else _enc_undefined(result)
            arrays = _result_arrays(result)
            if arrays and (probe or PROBE_EVERY_STATEMENT):
                named = {"\x00r%d" % i: a for i, a in enumerate(arrays)}
                for k in inputs:
                    if isinstance(inputs[k], np.ndarray):
                        named[k] = inputs[k]
                amap = address_map(named, self.errors, "s%d" % self.sid)
                shares = {}
                for k in sorted(inputs):
                    if isinstance(inputs[k], np.ndarray):
                        s = False
                        for i in range(len(arrays)):
                            v = _share(amap["\x00r%d" % i], amap[k])
                            if v is True or (v == "unresolved" and s is False):
                                s = v
                        shares[k] = s
                rec["shares"] = shares
        except Exception as e:
            self.errors.append("s%d: %s: %s" % (self.sid, type(e).__name__, e))

    def done(self, inputs, probe, ns=None, names=()):
        """An augmented assignment: snapshot every array it wrote (names bound in ns;
        one whose statement failed is not), so a later statement can't erase a
        difference before the end of the program."""
        rec = {"status": "ok", "warnings": self._warnings()}
        self.stmts[str(self.sid)] = rec
        if ns is not None and names:
            try:
                rec["writes"] = {k: enc(ns[k]) for k in sorted(names) if k in ns}
            except Exception as e:
                self.errors.append("s%d: %s: %s" % (self.sid, type(e).__name__, e))

    # section 6.1.3
    def define(self, x):
        """np.empty / np.empty_like: every element gets the sentinel (object: NumPy's Nones stay)."""
        if isinstance(x, np.ndarray) and x.dtype.kind != "O":
            s = sentinel(x.dtype)
            for k in range(x.size):
                x[_unravel(k, x.shape)] = s
        return x

    def where(self, x, mask):
        """A ufunc with where= and no out=: the elements the mask leaves unwritten get the sentinel."""
        if isinstance(x, tuple):
            return tuple(self.where(y, mask) for y in x)
        if not isinstance(x, np.ndarray):
            if isinstance(x, np.generic):
                if all(bool(m) for m in _shape_of(mask)[1]):
                    return x  # the mask is True: NumPy computed this scalar
                self.undefined = x
                s = sentinel(x.dtype)
                return type(x)(s) if s is not None else x
            return x
        s = sentinel(x.dtype)
        if s is None:
            return x  # object: NumPy fills the unwritten elements with None, which is defined
        mshape, mflat = _shape_of(mask)
        shape = tuple(x.shape)
        off = len(shape) - len(mshape)
        for k in range(x.size):
            idx = _unravel(k, shape)
            j = 0
            for a, ms in enumerate(mshape):
                i = idx[off + a] if off + a >= 0 and ms != 1 else 0
                j = j * ms + i
            if mflat and not mflat[j]:
                x[idx] = s
        return x

    # end of program
    def end(self, ns, names):
        values = {n: ns[n] for n in names if n in ns}
        self.final = {"vars": {}, "alias": {}}
        try:
            for n in sorted(values):
                self.final["vars"][n] = enc(values[n])
            amap = address_map(values, self.errors, "final")
            arrays = sorted(amap)
            for i, a in enumerate(arrays):
                for b in arrays[i + 1:]:
                    self.final["alias"][a + "," + b] = _share(amap[a], amap[b])
        except Exception as e:
            self.errors.append("final: %s: %s" % (type(e).__name__, e))

    def snapshot(self):
        obs = {"id": self.pid, "stmts": self.stmts, "observer_errors": self.errors}
        if self.final is not None:
            obs["final"] = self.final
        return obs

    def close(self):
        if not self.closed:
            self.closed = True
            self._cw.__exit__(None, None, None)

    def emit(self):
        self.close()
        _print_obs(self.pid, self.snapshot())
        _STATE["emitted"] = self.pid


def _print_obs(pid, obs):
    text = json.dumps(obs, sort_keys=True, separators=(",", ":"), ensure_ascii=True)
    print("NPFUZZ-OBS " + pid + " " + text, flush=True)


# --- batch mode (contract C4) -----------------------------------------------

CANARY = """import numpy as np
import observe as _obs
_O = _obs.Obs(%r)
if _O.go(0, ()):
    try:
        r0 = tuple(sorted(np.geterr().items()))
    except Exception as _e:
        _O.fail(_e)
    else:
        _O.ok(r0, {}, 0)
if _O.go(1, ()):
    try:
        _p = np.get_printoptions()
        r1 = tuple((k, _p[k]) for k in ("edgeitems", "linewidth", "precision", "suppress", "threshold"))
    except Exception as _e:
        _O.fail(_e)
    else:
        _O.ok(r1, {}, 0)
if _O.go(2, ()):
    try:
        a2 = np.array([1.5, -0.0, 3.0, float.fromhex("0x1p-1074")])
        r2 = np.multiply(a2, 3)
    except Exception as _e:
        _O.fail(_e)
    else:
        _O.ok(r2, {"a2": a2}, 1)
if _O.go(3, ()):
    try:
        import warnings as _w
        _w.warn("npfuzz canary", RuntimeWarning)
        r3 = np.array([1.0, 0.0]) + 0.5
    except Exception as _e:
        _O.fail(_e)
    else:
        _O.ok(r3, {}, 0)
_O.end(globals(), ("a2", "r2", "r3"))
_O.emit()
"""


def _reset():
    np.seterr(divide="warn", over="warn", under="ignore", invalid="warn")
    np.set_printoptions(edgeitems=3, infstr="inf", linewidth=75, nanstr="nan", precision=8,
                        suppress=False, threshold=1000, formatter=None, sign="-",
                        floatmode="maxprec", legacy=False)
    warnings.resetwarnings()


def run_source(pid, src, path):
    print("NPFUZZ-BEGIN " + pid, flush=True)
    _STATE["current"] = None
    _STATE["emitted"] = None
    ns = {"__name__": "__npfuzz__", "__file__": path}
    start = time.monotonic()
    try:
        _reset()
        exec(compile(src, path, "exec"), ns)
    except Exception as e:
        cur = _STATE["current"]
        obs = {"id": pid}
        if cur is not None:
            cur.close()
            obs = cur.snapshot()
            obs["id"] = pid
        if _STATE["emitted"] != pid:
            obs["fatal"] = exc(e)
            _print_obs(pid, obs)
    print("NPFUZZ-TIME %s %.6f" % (pid, time.monotonic() - start), flush=True)
    print("NPFUZZ-END " + pid, flush=True)


def batch(listfile):
    sys.modules["observe"] = sys.modules[__name__]
    with open(listfile) as f:
        paths = [line.strip() for line in f if line.strip()]
    run_source("canary-start", CANARY % "canary-start", "<canary-start>")
    for path in paths:
        name = path.replace("\\", "/").rsplit("/", 1)[-1]
        pid = name[:-3] if name.endswith(".py") else name
        with open(path) as f:
            src = f.read()
        run_source(pid, src, path)
    run_source("canary-end", CANARY % "canary-end", "<canary-end>")


def _cli(argv):
    if len(argv) == 3 and argv[1] == "--batch":
        batch(argv[2])
        return 0
    print("usage: observe.py --batch LISTFILE", file=sys.stderr)
    return 2


if __name__ == "__main__" and not globals().get("_NPFUZZ_EMBEDDED"):
    sys.exit(_cli(sys.argv))
