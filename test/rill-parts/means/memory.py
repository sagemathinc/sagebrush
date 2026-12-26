import random
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from peaks import Late, V, done, doubles, measure, packed  # noqa: E402

from _rill.parts.means import joined  # noqa: E402

rnd, N, yes = random.Random(5), 20000, V.RVector("logical", [True])
wide = lambda: rnd.choice((1e308, 5e-324, 1.)) * rnd.random()  # noqa: E731
data = {"usual": doubles(lambda: rnd.gauss(0, 1), N), "wide": doubles(wide, N),
        "integers": V.RVector("integer", [rnd.randint(-10**9, 10**9) for _ in range(N)]),
        "logical": V.RVector("logical", [rnd.random() < .5 for _ in range(N)]),
        "missing": doubles(lambda: None if rnd.random() < .3 else rnd.gauss(0, 1), N)}
mean, weighted, five = map(joined.load, ("mean", "weighted.mean", "fivenum"))
for kind, x in data.items():
    named = V.RVector(x.type, x.data, {"names": V.RVector("character", ["n%d" % i for i in range(N)])})
    measure("mean " + kind, mean, [("x", x), ("na.rm", yes)])
    measure("mean, trim, " + kind, mean, [("x", x), ("trim", V.dbl([.1])), ("na.rm", yes)])
    for w in (rnd.random, wide):
        measure("weighted.mean " + kind, weighted, [("x", x), ("w", doubles(w, N)), ("na.rm", yes)])
    measure("weighted.mean, packed, " + kind, weighted, [("x", x), ("w", Late(packed(doubles(rnd.random, N)))), ("na.rm", yes)])
    measure("fivenum " + kind, five, [("x", x)])
    measure("fivenum, names, " + kind, five, [("x", named)])
    measure("summary " + kind, joined.summary_of_numbers, [("object", x)])
for few in (0, .3):
    x = V.RVector("complex", [None if rnd.random() < few else complex(rnd.gauss(0, 1), wide()) for _ in range(N)])
    for flag in (yes, V.RVector("logical", [False])):
        measure("mean, complex", mean, [("x", x), ("na.rm", flag)])
done()
