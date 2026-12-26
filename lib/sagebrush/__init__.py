"""Sagebrush's engines, in WebAssembly: the same API as the native CPython
package (engine/py; see engine/TRY.md), single-threaded here (`threads` is
accepted and ignored).

    from sagebrush import modsym, ap, mf
    modsym.charpoly_exact(37, 2)["charpoly"]     # [0, -6, -1, 1], proven
    ap.aplist([0, -1, 1, -10, -20], 30)          # 11a1: [(2, -2), (3, -1), ...]
    mf.dims(23, 2)                               # dimensions of S_2, E_2, ...
    mf.newforms(23, 2)["newforms"]               # LMFDB's 23.2.a.a, with trace form
    poly.factor([0, -6, -1, 1])                  # (1, [([-3, 1], 1), ([0, 1], 1), ([2, 1], 1)])
    nf.bnf([-11, 0, 0, 1])["cyc"]                # [2]: Q(11^(1/3)), GRH
    linalg.det([[1, 2], [3, 4]])                 # -2, exact (multimodular)
"""

from . import modsym, ap, mf, poly, nf, linalg

__all__ = ["modsym", "ap", "mf", "poly", "nf", "linalg", "capabilities", "limit", "stop_points", "progress_snapshot",
           "figures", "engine_info"]


def figures(mode=None):
    """How figures are shown, in every language: "auto" (an SVG, unless it would be over 1 MiB: then a sharp PNG, said
    under it), "svg", "png" (drawn at twice the size, sharp on a high-density screen) or "both"; "reset": the default
    again.  Without an argument, the current one.  (MATLAB's and Magma's sagebrush_figures.)"""
    # (imported here, not above: Sage mode's and Magma mode's starts import this package, and _graphics is about 5 MB
    # of heap that a session without a figure never needs; test/start-modules.test.ts)
    from _graphics import figures as _figures
    return _figures(mode)


def engine_info():
    """The engine backend in force and why: {"backend": "native" or "wasm",
    "why": ...} (design N1: the native engine when the installation has a
    verified one, else WebAssembly; the browser is always WebAssembly)."""
    import _sbengine
    return _sbengine.info()


# ---- the agent API (estimates plan r3 §1.1): what this build provides,
# live progress, and the entry points of the pieces still to come, which
# refuse before running.

def capabilities():
    """What this build of the agent API provides: {"progress": True,
    "estimate": True, "deadline": False, ...} (sagebrush.records.capabilities)."""
    from . import records
    return records.capabilities()


def limit(name):
    """This session's value of the engine limit name, such as
    "pandas.decoded_bytes": an int, or float("inf") where it is unlimited,
    every limit's default (no limit on your own computation; a grading
    context sets finite ones).  The limits are read once: the first read
    locks them, as the first use of a limited layer does.  An unknown name
    raises ValueError, listing the limits of this engine."""
    import _limits as L
    if not isinstance(name, str):
        raise TypeError("limit() argument must be a str, not %s" % type(name).__name__)
    if name not in L.TABLE:
        raise ValueError("limits: %s is not a limit of this engine (its limits: %s)" % (L._key_shown(name), ", ".join(sorted(L.TABLE))))
    return L.finalize()[name]


def stop_points(op):
    """The clean stop points implemented for op ([] in this build)."""
    from . import records
    return records.stop_points(op)


def progress_snapshot():
    """Every call in progress now, as sagebrush.progress/1 records
    (sagebrush.progress.snapshot)."""
    from . import progress
    return progress.snapshot()


def _unavailable(name):
    from . import records
    return records.unavailable("sagebrush." + name)


# (their signatures are the designs': design-estimates-progress r4 §3,
# design-agent-api-library r3 §5 and §6)
def estimate(f, *args, **kwds):
    """The time and memory estimate of f(*args, **kwds), a
    sagebrush.estimate/1 record; f is never called (sagebrush._estimates)."""
    from . import _estimates as _e
    return _e.estimate(f, *args, **kwds)


def run(f, *args, **kwds):
    """f(*args, **kwds) as an outcome/1 record: not available in this build
    (sagebrush.capabilities())."""
    raise _unavailable("run")


def resume(checkpoint, **kwds):
    """Resumes a checkpoint: not available in this build
    (sagebrush.capabilities())."""
    raise _unavailable("resume")
