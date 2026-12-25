"""The names the tests of one-index import, from Rill itself (lib/_rill/adapt.py), and a call for the helpers that need a
running one.  python3 or the engine, from any folder."""
import sys

if not any(p.endswith("lib") for p in sys.path):
    sys.path.insert(0, __file__.rsplit("/test/", 1)[0] + "/lib")

import _memguard
import _rill
from _rill import adapt, eval, values
from _rill.adapt import MISSING, NULL, NotSupported, RError, RList, RVector, array_part, chr_, dbl, int_, lgl

TooMuchMemory = _memguard.SagebrushMemoryError
sess = eval.Session(lambda text: None, lambda text: None)
adapt._RUNNING.append((adapt.view(sess), adapt.parse("x[1]")[0]))


class Session:
    def __init__(self):
        self.warnings = []

    def warn(self, message, call=None):
        self.warnings.append(message)


def Other(type):
    """A value of this type that is no vector."""
    return {"closure": values.RBuiltin("mean"), "builtin": values.RBuiltin("sum"), "special": values.RBuiltin("rep"),
            "environment": values.GLOBAL_ENV, "symbol": values.sym("a"),
            "language": adapt.parse("f(a)")[0]}[type]
