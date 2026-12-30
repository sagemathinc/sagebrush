"""The kernel of difflib.SequenceMatcher.get_matching_blocks (engine/algo-text-difflib)."""

import numpy as np
import _algos


def _symbols(m):
    """Both sequences and the junk as numbers, or None where the elements aren't strings."""
    a, b, junk = m.a, m.b, m.bjunk
    if type(a) is type(b) is str and all(type(x) is str and len(x) == 1 for x in junk):
        return [np.frombuffer(s.encode("utf-32-le", "surrogatepass"), dtype=np.uint32) for s in (a, b, "".join(junk))]
    if type(a) in (list, tuple) and type(b) in (list, tuple) and all(type(x) is str for s in (a, b) for x in s):
        number = {}
        return [np.array([number.setdefault(x, len(number)) for x in s], dtype=np.uint32) for s in (a, b, junk)]
    return None


def blocks(m):
    """The blocks of a SequenceMatcher as [a, b, size], without the empty one at the end; None if it isn't for the kernel.

    Only strings: for these, being equal and being the same key of a dictionary are one thing."""
    arrays = _symbols(m)
    if arrays is None:
        return None
    # (whether popular elements were left out when b was read: m.autojunk may have been set since)
    got = _algos.call("text", "difflib", arrays, (bool(m.bpopular),))
    return None if type(got) is int else got[0].tolist()
