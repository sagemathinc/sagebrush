"""A run's seed for NumPy's global generator (numpy.random.seed), for both remote runners: child.py runs SOURCE in its
own process (seed()), jupyter_child.py sends it in a run's silent preamble to the kernel's.

NumPy already loaded: numpy.random is seeded now with the run's words.  Not loaded yet: a finder at the front of
sys.meta_path (installed once, found again by its marker) seeds numpy.random right after its first import, when that
import happens during a seeded run, so a seeded cell whose first act is `import numpy` is seeded too (#3811).  Only a
first import: a reload (importlib.reload) or a later import of the loaded module goes on with NumPy's stream.

The hook is armed for its run only, so an import after it (a completion's, the next cell's) is not seeded: child.py
disarms it when the run ends (W None).  In a Jupyter kernel (PER_CELL) it is disarmed by a one-shot post_run_cell
callback of IPython's, which fires at the end of the next non-silent cell (the seeded one, an error in it too), not
for the silent preamble; so no request of the runner's disarms it, and an unseeded cell is sent nothing (a silent
request would fire IPython's pre_execute).  A kernel without IPython's events gets only the seed of a loaded NumPy.
SOURCE binds names only in the namespace it is run in.
"""

SOURCE = r'''
import sys
h = None
for f in sys.meta_path:
    if getattr(f, "_sagebrush_numpy_seed", False):
        h = f
        break
events = None
if W is not None and PER_CELL:
    ipy = sys.modules.get("IPython")
    ip = ipy.get_ipython() if ipy is not None and hasattr(ipy, "get_ipython") else None
    events = getattr(ip, "events", None)
arm = W is not None and (not PER_CELL or events is not None)
if h is None and arm:
    class SeedNumpyOnImport:
        _sagebrush_numpy_seed = True
        words = None
        disarm = None  # (a Jupyter cell's post_run_cell callback, while it is registered)

        def find_spec(self, name, path=None, target=None):
            if name != "numpy.random" or target is not None or name in sys.modules or self.words is None:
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
    if h.disarm is not None:
        h.disarm()
    h.words = W if arm else None
if arm and PER_CELL:
    def disarm(*args, h=h, events=events):
        h.words = None
        h.disarm = None
        try:
            events.unregister("post_run_cell", disarm)
        except ValueError:
            pass

    h.disarm = disarm
    events.register("post_run_cell", disarm)
m = sys.modules.get("numpy.random")
if W is not None and m is not None:
    try:
        m.seed(W)
    except Exception:
        pass
'''


def seed(words):
    """NumPy seeded with words (8 32-bit ints) now, or at its first import in this run; None: unseeded (disarmed)."""
    exec(SOURCE, {"W": words, "PER_CELL": False, "__name__": "sagebrush.remote.numpy_seed.SOURCE"})


def preamble(words):
    """A seeded cell's seed(words) as one expression for a kernel's silent preamble (it binds no name of the kernel's),
    armed for the cell IPython runs next."""
    return ("__import__('builtins').exec(%r, {'W': %r, 'PER_CELL': True, '__name__': 'sagebrush.remote.numpy_seed.SOURCE'})"
            % (SOURCE, words))
