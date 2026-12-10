# Run at the start of every NumPy oracle subprocess (test/numpy-oracle.ts puts this directory on
# PYTHONPATH): Python's stock warning format prints, under each warning's "file:line: Category:
# message", the source line that warned; under the oracle, a line of NumPy's implementation, echoed
# into the test log (#4228). Here the stock format is given an empty line instead: location, category
# and message stay, for warnings raised from Python and from C (NumPy's ufuncs) alike, and the script
# itself still runs as `python3 script`.
import warnings

_formatwarning = warnings.formatwarning


def _without_source_line(message, category, filename, lineno, line=None):
    return _formatwarning(message, category, filename, lineno, "")


warnings.formatwarning = _without_source_line


def _shadowed():
    # the sitecustomize this one hides, if any further along sys.path, runs as it would have
    import importlib.machinery, importlib.util, os, sys

    here = os.path.dirname(os.path.abspath(__file__))
    spec = importlib.machinery.PathFinder.find_spec("sitecustomize", [p for p in sys.path if os.path.abspath(p or ".") != here])
    if spec is not None and spec.loader is not None:
        spec.loader.exec_module(importlib.util.module_from_spec(spec))


_shadowed()
del _shadowed
