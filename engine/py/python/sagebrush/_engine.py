"""One call into the engines: a JSON request, a JSON reply (the same
dispatcher as the WebAssembly build, so lib/sagebrush's pure-Python modules
run unchanged on CPython)."""

import json as _json
from . import _native


# The engine requests that take an opt-in limit from the session's limits
# (lib/_limits.py; C0's per-area follow-up): the field is sent only when the
# limit is finite and the caller didn't pass it, so requests are unchanged by
# default and explicit arguments win.
_LIMITED = {
    "factor": (("work", "poly.work"),),
    "bnf": (("rounds", "nf.relation_rounds"),),
    "bnf_relations": (("rounds", "nf.relation_rounds"),),
    "quadratic_class_group": (("rounds", "nf.relation_rounds"),),
    "bnf_certify": (("norm_max", "nf.certify_norm_max"), ("index_max", "nf.certify_index_max")),
}


def _with_limits(fn, args):
    fields = _LIMITED.get(fn)
    if fields is None:
        return args
    # (the session's one limits state, loaded lazily: sagebrush/__init__.py)
    from . import _limits_module
    L = _limits_module().finalize()
    for field, key in fields:
        v = L[key]
        if field not in args and v != float("inf"):
            args[field] = int(v)
    return args


import threading as _threading

_MEMGUARD_LOCK = _threading.Lock()


def _memguard_module():
    """_sagelib/_memguard.py as the top-level module _memguard, the name the
    Sage layer imports it by, loaded from its file when the Sage namespace
    hasn't been (a refusal is typed whatever was imported, B71-F32).  Loaded
    once, under a lock, and published in sys.modules only once it has run;
    a module another thread is still importing is waited for, through the
    import system: a concurrent refusal never sees a half-made module."""
    import sys
    from importlib import import_module, util
    # (when the import system can find it, the Sage layer's finder say, it
    # imports it: its module lock makes a concurrent import wait for the one
    # in progress, so both get the same module and the same exception class)
    if sys.modules.get("_memguard") is None and util.find_spec("_memguard") is None:
        with _MEMGUARD_LOCK:
            if sys.modules.get("_memguard") is None:
                import os
                path = os.path.join(os.path.dirname(__file__), "_sagelib", "_memguard.py")
                spec = util.spec_from_file_location("_memguard", path)
                m = util.module_from_spec(spec)
                spec.loader.exec_module(m)
                sys.modules.setdefault("_memguard", m)
    # (an import in progress elsewhere holds the module's import lock until
    # it has run)
    return import_module("_memguard")


def call(fn, **args):
    args = _with_limits(fn, args)
    return unwrap_reply(_json.loads(_native.call(_json.dumps(dict(fn=fn, **args)))))


def unwrap_reply(r):
    """A reply's value, or its error raised, for every reply shape the
    engine sends: the memory ledger's refusal ("memory") as the memory
    guards' MemoryError (_memguard.engine_refusal), a failed proved
    invariant ("error" flagged "internal") as RuntimeError, any other
    "error" as ValueError, else the "ok" value (lib/sagebrush/_engine.py's
    unwrap_reply, the WebAssembly side's)."""
    if "memory" in r:
        # (the one loader, _memguard_module above: _memguard is found
        # whether or not sagebrush.sage, whose finder serves the Sage
        # layer's names, has been imported, and never seen half-made)
        raise _memguard_module().engine_refusal(r["memory"])
    if "error" in r:
        if r.get("internal"):
            # a failed proved invariant (an engine bug), never a resource
            # limit or a user error
            raise RuntimeError(r["error"])
        raise ValueError(r["error"])
    return r["ok"]


def call_text(request):
    """The engine's reply text for one JSON request text, unparsed (for a
    caller that builds the request itself and drops each text as soon as
    the next exists: lib/_sage_ffmat.py's echelon transport).  No session
    limit is added: only for fns without a _LIMITED entry."""
    return _native.call(request)


def chi_arg(chi):
    """A character as (order, gens, vals), the engines' form, or None (also
    from the Sage layer's DirichletCharacter)."""
    if chi is None:
        return None
    if hasattr(chi, "_sagebrush_chi"):
        chi = chi._sagebrush_chi()
    order, gens, vals = chi
    return (int(order), [int(g) for g in gens], [int(v) for v in vals])
