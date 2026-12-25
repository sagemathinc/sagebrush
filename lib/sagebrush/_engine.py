"""One call into the engine: a JSON request, a JSON reply (engine/web)."""

import json as _json
import _sbengine
import _limits


# The engine requests that take an opt-in limit from the session's limits
# (lib/_limits.py; C0's per-area follow-up): the field is sent only when the
# limit is finite and the caller didn't pass it, so requests are unchanged by
# default and explicit arguments win.
_LIMITED = {
    "factor": (("work", "poly.work"),),
    "miller_bound": (("prime_work", "poly.work"),),
    "is_prime_proven": (("prime_work", "poly.work"),),
    "nf_data": (("prime_work", "poly.work"),),
    "primes_above": (("prime_work", "poly.work"),),
    "bnf": (("prime_work", "poly.work"), ("rounds", "nf.relation_rounds"),),
    "bnf_relations": (("prime_work", "poly.work"), ("rounds", "nf.relation_rounds"),),
    "nf_local_classes": (("prime_work", "poly.work"),),
    "quadratic_class_group": (("rounds", "nf.relation_rounds"),),
    "bnf_certify": (("prime_work", "poly.work"), ("norm_max", "nf.certify_norm_max"), ("index_max", "nf.certify_index_max")),
}


def _with_limits(fn, args):
    fields = _LIMITED.get(fn)
    if fields is None:
        return args
    L = _limits.finalize()
    for field, key in fields:
        v = L[key]
        if field not in args and v != float("inf"):
            args[field] = int(v)
    return args


def call(fn, **args):
    args = _with_limits(fn, args)
    return reply(_sbengine.call(_json.dumps(dict(fn=fn, **args))))


def reply(text):
    """The "ok" value of an engine reply text, or its error raised
    (unwrap_reply, on the parsed reply)."""
    return unwrap_reply(_json.loads(text))


def unwrap_reply(r):
    """A reply's value, or its error raised: the memory ledger's refusal
    ("memory") as the memory guards' MemoryError (_memguard.engine_refusal).

    EXAMPLES::

        sage: from sagebrush._engine import unwrap_reply  # sagebrush only
        sage: unwrap_reply({"ok": [2, 3]})
        [2, 3]
        sage: m = {"what": "the quadratic sieve", "row": "native", "need": 194000000, "allowance": 2**30, "live": 2**30 - 10**7,
        ....:      "outstanding": 0, "total": 2**32, "status": "observed", "joint": False, "retired": 0}
        sage: try:
        ....:     unwrap_reply({"memory": m})
        ....: except MemoryError as e:
        ....:     print(type(e).__name__, e.what, e.need_bytes)
        SagebrushMemoryError The quadratic sieve 194000000
        sage: unwrap_reply({"error": "factor of 0"})
        Traceback (most recent call last):
        ...
        ValueError: factor of 0
    """
    if "memory" in r:
        import _memguard
        raise _memguard.engine_refusal(r["memory"])
    if "error" in r:
        if r.get("internal"):
            # a failed proved invariant (an engine bug), never a resource
            # limit or a user error
            raise RuntimeError(r["error"])
        raise ValueError(r["error"])
    return r["ok"]


# (the characters of hex token lists: "num" or "num/den" tokens, commas)
_HEX = str.maketrans("", "", "0123456789abcdef,/-")
# (op names: lowercase words; the ones checked so far)
_NAME = str.maketrans("", "", "abcdefghijklmnopqrstuvwxyz0123456789_")
_HEX_OPS = set()


def call_hex(fn, a, b):
    """call(fn, a=a, b=b) for an op of two hex token lists whose ok value is
    a string of them (poly_mul, qpoly_mul): the same bridge entry and reply
    mapping, without the json module on the common path.  a and b must be
    exactly str and [0-9a-f,/-]* (so they never need escaping), fn exactly
    str and [a-z0-9_]+ with no _LIMITED entry; the request is built by
    concatenation.  An ok reply is sliced only when it is exactly
    `{"ok":"..."}` with a value of the same characters; any other reply goes
    through reply(), so errors raise exactly as call()'s."""
    # (exact types, read by type(), which a subclass can't override, unlike
    # __class__: a str subclass could override translate, __eq__ or __hash__;
    # checked before the cache, so any other fn is a ValueError)
    if type(fn) is not str:
        raise ValueError("call_hex: the op name is not a str")
    if fn not in _HEX_OPS:
        if not fn or fn.translate(_NAME) or fn in _LIMITED:
            raise ValueError("call_hex: %r is not an op it can call" % (fn,))
        _HEX_OPS.add(fn)
    if type(a) is not str or type(b) is not str or a.translate(_HEX) or b.translate(_HEX):
        raise ValueError("call_hex: a field is not a hex token list")
    text = _sbengine.call('{"fn":"' + fn + '","a":"' + a + '","b":"' + b + '"}')
    # (9 bytes at least: `{"ok":"}` alone must not pass as an empty value)
    if len(text) >= 9 and text.startswith('{"ok":"') and text.endswith('"}'):
        v = text[7:-2]
        if not v.translate(_HEX):
            return v
    return reply(text)


def call_bin(request):
    """One binary call (SBW1, engine/wire): the reply bytes, an ok or an
    error record (the caller parses it), or None when the engine predates
    the binary entry point (the caller keeps its JSON path)."""
    f = getattr(_sbengine, "bin", None)
    return None if f is None else f(request)


def call_text(request):
    """The engine's reply text for one JSON request text, unparsed (for a
    caller that builds the request itself and drops each text as soon as
    the next exists: lib/_sage_ffmat.py's echelon transport).  No session
    limit is added: only for fns without a _LIMITED entry."""
    return _sbengine.call(request)


def chi_arg(chi):
    """A character as (order, gens, vals), the engine's form, or None."""
    if chi is None:
        return None
    if hasattr(chi, "_sagebrush_chi"):
        return chi._sagebrush_chi()
    order, gens, vals = chi
    return [int(order), [int(g) for g in gens], [int(v) for v in vals]]
