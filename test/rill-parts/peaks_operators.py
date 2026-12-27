"""The measured peak of the arithmetic and rounding functions beside what they reserve (design/rill.md §8.5), each on long
vectors of its kinds: a line of JSON, [label, peak, reserved, one byte short refused].  Run on the host's python3 by
test/rill-part-arithmetic.test.ts and test/rill-part-rounding.test.ts, with the part's name."""
import gc
import json
import os
import random
import sys
import tracemalloc

# (after the host's own library: lib/decimal.py runs on the engine only)
sys.path.append(os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "..", "lib"))
import _memguard
from _rill import collate, mem, packed, values as V
from _rill.eval import NotSupported, RError, Session
from _rill.operators import OPERATORS
from _rill.parts.arithmetic import joined as arithmetic
from _rill.parts.rounding import joined as rounding
from _rill.values import Lang, sym

N, rnd = 20000 if sys.argv[1] == "arithmetic" else 8000, random.Random(20261225)     # (powers of complex numbers take long)


def fill(f, n=N): return [f() for _ in range(n)]


gauss = V.dbl(fill(lambda: rnd.gauss(0, 1)))
x = {"double": gauss, "gaps": V.dbl(fill(lambda: None if rnd.random() < .3 else rnd.gauss(0, 1))),
     "whole": V.int_(fill(lambda: rnd.randint(-10 ** 5, 10 ** 5))), "large": V.int_(fill(lambda: rnd.randint(10 ** 9, 2 * 10 ** 9))),
     "truth": V.lgl(fill(lambda: rnd.random() < .5)), "wide": V.dbl(fill(lambda: rnd.choice((1e308, 5e-324, 1.)) * rnd.random())),
     "complex": V.cplx(fill(lambda: complex(rnd.gauss(0, 1), rnd.gauss(0, 1)))), "packed": packed.pack(gauss), "packed whole": packed.pack(V.int_(fill(lambda: rnd.randint(1, 9)))),
     "text": V.chr_(fill(lambda: "".join(rnd.choice("abcdefgh") for _ in range(9)))), "few texts": V.chr_(fill(lambda: rnd.choice(("low", "high"))))}
one = {"2": V.dbl([2.0]), "1.5": V.dbl([1.5]), "3L": V.int_([3]), "TRUE": V.lgl([True]), "text": V.chr_(["dog"]), "1i": V.cplx([1j])}
half = V.dbl(gauss.data[:N // 2])
frame = V.RList([gauss, x["whole"], x["gaps"]], {"names": V.chr_(["a", "b", "c"]), "class": V.chr_(["data.frame"]), "row.names": V.int_(list(range(1, N + 1)))})
matrix = V.RVector("double", gauss.data, {"dim": V.int_([N // 4, 4])})
numbers = ("double", "gaps", "whole", "truth", "wide", "packed", "packed whole")
jobs = []
if sys.argv[1] == "arithmetic":
    for op in ("+", "-", "*", "/", "^", "==", "<", ">=", "&", "|"):
        jobs += [(op, a, b, (x[a], x[b])) for a, b in (("double", "wide"), ("whole", "large"), ("whole", "double"), ("gaps", "whole"), ("truth", "truth"), ("packed", "double"), ("packed", "packed whole"))]
        jobs += [(op, a, c, (x[a], one[c])) for a in numbers for c in ("2", "1.5", "3L")] + [(op, "2", a, (one["2"], x[a])) for a in numbers]
        jobs += [(op, "double", "half", (gauss, half)), (op, "matrix", "matrix", (matrix, matrix))]
        if op in "+-*==&":
            jobs += [(op, "complex", "complex", (x["complex"], x["complex"])), (op, "double", "complex", (gauss, x["complex"])), (op, "complex", "2", (x["complex"], one["2"]))]
        if op in ("==", "<", ">="):
            jobs += [(op, a, "text", (x[a], one["text"])) for a in ("text", "few texts", "double", "whole", "truth")] + [(op, "text", "few texts", (x["text"], x["few texts"])), (op, "gaps", "few texts", (x["gaps"], x["few texts"])), (op, "complex", "text", (x["complex"], one["text"])), (op, "text", "complex", (x["text"], x["complex"]))]
    jobs += [(f, a, "", (x[a],)) for f in ("-", "+", "!", "any", "all", "abs", "sign") for a in numbers + (() if f in ("any", "all", "sign", "!", "+", "-") else ("complex",))]
    jobs += [("xor", a, b, (x[a], x[b])) for a in ("truth", "double", "gaps") for b in ("truth", "whole")]
    call = lambda f, args: (OPERATORS.get(f) or arithmetic.FUNCTIONS[f])(sess, Lang(sym(f), args), args)
else:
    for op in ("%%", "%/%"):
        jobs += [(op, a, c, (x[a], one[c])) for a in numbers for c in ("2", "1.5", "3L")] + [(op, a, b, (x[a], x[b])) for a in numbers for b in ("double", "whole", "gaps")] + [(op, "double", "half", (gauss, half))]
    jobs += [(op, "complex", b, (x["complex"], w)) for op in "/^" for b, w in (("complex", x["complex"]), ("2", one["2"]), ("double", gauss))]
    jobs += [(op, "frame", "2", (frame, one["2"])) for op in ("/", "^", "%%", "%/%")]
    jobs += [(f, a, d, (x[a],) + w) for f in ("round", "signif") for a in numbers + ("complex",) for d, w in (("", ()), ("2 digits", (one["2"],)))]
    jobs += [(f, "frame", "", (frame, one["2"])) for f in ("round", "signif")]
    # (as many different digits as values, and a list whose matrices make many columns of each one)
    jobs += [(f, a, "many digits", (v, V.int_(list(range(-N // 2, N // 2))))) for f in ("round", "signif") for a, v in (("1.5", one["1.5"]), ("double", gauss))]
    wide = V.RVector("double", gauss.data * 12, {"dim": V.int_([N, 12])})
    jobs += [(op, "frame", "wide", (frame, V.RList([wide]))) for op in ("/", "%%")] + [("^", "wide", "frame", (V.RList([wide]), frame))]
    call = lambda f, args: (OPERATORS.get(f) or rounding.FUNCTIONS[f])(sess, Lang(sym(f), args), args)

sess = Session(lambda text: None, lambda text: None)
sess.warn = lambda message, call=None: None
mem.SMALL_BYTES = 0
wide_open = lambda: (1 << 40, None)
mem._allowance = wide_open
reserved, enter = [0], mem.Reservation.__enter__


def spy(self):
    r = enter(self)
    reserved[0] = max(reserved[0], mem.open_bytes())
    return r


mem.Reservation.__enter__ = spy


def measured(f, args):
    gc.collect()
    reserved[0] = 0
    tracemalloc.start()
    try:
        call(f, args)
        how = "ran"
    except (NotSupported, RError):
        how = "refused"
    except _memguard.SagebrushMemoryError:
        how = "no memory"
    peak = tracemalloc.get_traced_memory()[1]
    tracemalloc.stop()
    return how, peak, reserved[0]


out = []
for f, a, b, values in jobs:
    args = [((("x", "digits")[i] if f in ("round", "signif") else None), v) for i, v in enumerate(values)]
    call(f, [(n, v if not isinstance(v, V.RVector) or len(v.data) < 9 or v.attrs else V.RVector(v.type, list(v.data)[:3])) for n, v in args]) if f not in ("/", "^") or "complex" not in (a, b) else None
    mem._allowance = wide_open
    how, peak, need = measured(f, args)
    mem._allowance = lambda: (need - 1 - mem.open_bytes(), None)
    short = measured(f, args)[0]
    mem._allowance = wide_open
    out.append([" ".join((f, a, b)), how, peak, need, short, mem.open_bytes()])
print(json.dumps(out))
