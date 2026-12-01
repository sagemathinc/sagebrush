"""How R 4.5.3 orders strings (sort, factor levels, table), as the oracle does: R built with ICU, in C.UTF-8, which
orders by ICU's root collation (rill-tests/fac/; observed by sorting every printable ASCII character and pairs of
them).  For ASCII text that is:

- first, character by character, by a primary weight that ignores case: space, then the punctuation and symbols
  in the order below, then the digits, then the letters a..z (a shorter string that begins a longer one first);
- then, where those tie, character by character, a lowercase letter before its uppercase one.

Text outside ASCII (accents, other scripts) is ordered by rules Rill doesn't model yet, and is refused.
"""

from .eval import NotSupported

# the printable ASCII characters that aren't letters, in the oracle's order (R 4.5.3: sort() of each as a string)
_ORDER = " _-,;:!?.'\"()[]{}@*/\\&#%`^+<=>|~$0123456789"
_PRIMARY = {c: k for k, c in enumerate(_ORDER)}
for _k, _c in enumerate("abcdefghijklmnopqrstuvwxyz"):
    _PRIMARY[_c] = len(_ORDER) + _k
    _PRIMARY[_c.upper()] = len(_ORDER) + _k


# a key's bytes, measured with tracemalloc (CPython 3.14), the key with its dict entry or sort slot: an empty string's
# about 125 (within its element's 136, as its tuples are shared), a non-empty one's at most 216 + 16 for each character
# (231 for 1 character, 295 for 5, 535 for 20, 3,394 for 200, 20,000 keys in a dict or a sort); and while the
# longest is built, the tuples being grown from their generators, 9 bytes for each of its characters (24.6 to 24.9 bytes
# per character in all measured for single keys of 600,000 to 10,400,000 characters; 40.3 to 40.5 for two keys of
# 4,200,000 to 5,200,000, whose builds don't overlap)
KEY_BYTES_NONEMPTY = 216
KEY_BYTES_PER_CHAR = 16
KEY_BUILD_PER_CHAR = 9
ELEMENT_BYTES = 136
# the keying's own working set beyond the keys, whatever their number: the key function's frames and generators and
# the sort's list of keys' header (measured 0.3 to 1.7 KB a call: rank, sort and order of one string to two keys)
KEY_CALL_BYTES = 2048


def key_bytes(*vectors):
    """The bytes the keys of these strings (None for NA) take beyond their elements, at their peak: the keys are
    built one at a time, element by element (and for several key vectors, each element's key of each vector in
    turn), and while one is built the keys before it are kept and it holds its build bytes besides, so the peak is
    the largest of those moments, or all the keys at the end.  Computed in running scalars."""
    kept = peak = 0
    for row in zip(*vectors):
        for s in row:
            if s:
                key = KEY_BYTES_NONEMPTY - ELEMENT_BYTES + KEY_BYTES_PER_CHAR * len(s)
                peak = max(peak, kept + key + KEY_BUILD_PER_CHAR * len(s))
                kept += key
    return max(peak, kept)


def key(s):
    """A sort key for s: (primary weights, case weights)."""
    try:
        primary = tuple(_PRIMARY[c] for c in s)
    except KeyError:
        raise NotSupported("ordering strings with characters other than printable ASCII")
    return primary, tuple(1 if c.isupper() else 0 for c in s)


def compare(a, b):
    """-1, 0 or 1 as a sorts before, with or after b by key(), walking the two strings in place: nothing as long as
    them is built (a comparison of long strings holds no per-character tuples)."""
    for s in (a, b):
        for c in s:
            if c not in _PRIMARY:
                raise NotSupported("ordering strings with characters other than printable ASCII")
    for ca, cb in zip(a, b):
        pa, pb = _PRIMARY[ca], _PRIMARY[cb]
        if pa != pb:
            return -1 if pa < pb else 1
    if len(a) != len(b):
        return -1 if len(a) < len(b) else 1
    for ca, cb in zip(a, b):
        ua, ub = ca.isupper(), cb.isupper()
        if ua != ub:
            return 1 if ua else -1
    return 0
