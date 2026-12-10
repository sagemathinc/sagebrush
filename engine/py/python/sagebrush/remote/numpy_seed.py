"""A run's seed for NumPy's global generator (numpy.random.seed), for both remote runners: child.py runs SOURCE in its
own process (seed()), jupyter_child.py sends it in a run's silent preamble to the kernel's.

NumPy already loaded: numpy.random is seeded now with the run's words.  Not loaded yet: a finder at the front of
sys.meta_path (installed once, found again by its marker) seeds numpy.random right after its first import, when that
import happens during a seeded run, so a seeded cell whose first act is `import numpy` is seeded too (#3811).  An
unseeded run disarms it (W None): its import is not seeded.  SOURCE binds names only in the namespace it is run in.
"""

SOURCE = r'''
import sys
h = None
for f in sys.meta_path:
    if getattr(f, "_sagebrush_numpy_seed", False):
        h = f
        break
if h is None and W is not None:
    class SeedNumpyOnImport:
        _sagebrush_numpy_seed = True
        words = None

        def find_spec(self, name, path=None, target=None):
            if name != "numpy.random" or self.words is None:
                return None
            for f in sys.meta_path:
                find = getattr(f, "find_spec", None)
                if f is self or find is None:
                    continue
                spec = find(name, path, target)
                if spec is not None:
                    break
            else:
                return None
            loader = spec.loader
            if getattr(loader, "exec_module", None) is None:
                return spec
            hook = self

            class Seeding:
                def __getattr__(self, a):
                    return getattr(loader, a)

                def create_module(self, s):
                    c = getattr(loader, "create_module", None)
                    return c(s) if c is not None else None

                def exec_module(self, module):
                    spec.loader = loader  # (the module keeps its own loader, not this wrapper)
                    module.__loader__ = loader
                    loader.exec_module(module)
                    if hook.words is not None:
                        try:
                            module.seed(hook.words)
                        except Exception:
                            pass

            spec.loader = Seeding()
            return spec

    h = SeedNumpyOnImport()
    sys.meta_path.insert(0, h)
if h is not None:
    h.words = W
m = sys.modules.get("numpy.random")
if W is not None and m is not None:
    try:
        m.seed(W)
    except Exception:
        pass
'''


def seed(words):
    """NumPy seeded with words (8 32-bit ints) now, or at its first import in this run; None: unseeded (disarmed)."""
    exec(SOURCE, {"W": words, "__name__": "sagebrush.remote.numpy_seed.SOURCE"})


def preamble(words):
    """seed(words) as one expression for a kernel's silent preamble (it binds no name of the kernel's)."""
    return "__import__('builtins').exec(%r, {'W': %r, '__name__': 'sagebrush.remote.numpy_seed.SOURCE'})" % (SOURCE, words)
