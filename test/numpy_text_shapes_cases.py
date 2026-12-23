# np.loadtxt's and np.genfromtxt's shapes on small files, for every ndmin, unpack and usecols: recorded from NumPy 2.5.1
import io
import warnings
import numpy as np


def show(f, text, **k):
    with warnings.catch_warnings(record=True) as w:
        warnings.simplefilter("always")
        try:
            a = f(io.StringIO(text), **k)
            r = "%s %s %s" % (a.shape, a.dtype, a.tolist())
        except Exception as e:
            r = "%s: %s" % (type(e).__name__, str(e).split("\n")[0])
    print(" ", " ".join("%s=%r" % x for x in k.items()), "->", r, *[x.category.__name__ for x in w])


for f in (np.loadtxt, np.genfromtxt):
    for text in ("", "# c\n", "1\n", "1 2\n", "1\n2\n", "1 2\n3 4\n"):
        print(f.__name__, repr(text))
        for ndmin in (0, 1, 2):
            for unpack in (False, True):
                for usecols in (None, 0, (0, 1), (), (-1,)):
                    show(f, text, ndmin=ndmin, unpack=unpack, usecols=usecols)
