"""Checks of seq() and order() that only unusual arguments need, loaded at the first of them."""

from . import mem
from .eval import NotSupported
from .values import has_class
from .vecops import _is_na, _order_error


def factor_by(sess, from_, to, by, call):
    """seq(from, to, by) with a factor by: the warning that it has no quotient, then the error for one (R 4.5.3:
    seq(1, 2, by = factor(1)) is "invalid '(to - from)/by'").  R's warning also names a call of its own; Rill's
    names none.  A factor end is refused."""
    from .eval import method_call
    from .seqs import _scalar, _seq_error
    mc = method_call(call, "seq.default")
    a = 1.0 if from_ is None else _scalar(from_, "from", mc)
    b = 1.0 if to is None else _scalar(to, "to", mc)
    if a == b == 0:
        # (zero ends come before by is used: seq(0, 0, by = factor(1)) is 0, R 4.5.3)
        return
    if has_class(from_, "factor") or has_class(to, "factor"):
        raise NotSupported("seq() with by and a factor end")
    if len(by.data) != 1:
        _scalar(by, "by", mc)
    sess.warn("'/' is not meaningful for ordered factors" if has_class(by, "ordered") else
              "\u2018/\u2019 not meaningful for factors", caller=False)
    raise _seq_error("invalid '(to - from)/by'", call)


def radix_checked(vs, drop, call):
    """R's error for an unclassed complex key after the first, which its radix sort meets only while the keys before it
    leave a tie, or always when it drops NAs (R 4.5.3: order(c(1, 1), 2:1 * 1i, method = "radix") is "Arg 2 is type
    'complex', not yet supported", with c(1, 2) for the first key 1 2)."""
    n = len(vs[0].data)
    for j, v in enumerate(vs[1:], 1):
        if v.type != "complex" or (v.attrs or {}).get("class"):
            continue
        if not drop:
            # (the keys' columns, a tuple for each row and its slot in the set)
            with mem.reserve(n, "list", *[(n, "list")] * j, extra_bytes=n * (120 + 8 * j)):
                # (an NA or NaN ties with its like)
                rows = zip(*[[None if _is_na(e) else e for e in u.data] for u in vs[:j]])
                if len(set(rows)) == n:
                    return
        if any((u.attrs or {}).get("class") for u in vs):
            # (R orders classed keys by xtfrm() in a call of its own, which its error names)
            raise NotSupported("order(method = \"radix\") of a complex key beside a classed one")
        raise _order_error("Arg %d is type 'complex', not yet supported" % (j + 1), call)
