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
# longest is built, the tuples being grown from their generators, 10 bytes for each of its characters (24 to 24.9 bytes
# per character in all measured for single keys of 1,000 to 600,000 characters, 40.3 for two keys of 4,200,000)
KEY_BYTES_NONEMPTY = 216
KEY_BYTES_PER_CHAR = 16
KEY_BUILD_PER_CHAR = 10
ELEMENT_BYTES = 136


def key_bytes(strings):
    """The bytes the keys of these strings (None for NA) take beyond their elements."""
    total, longest = 0, 0
    for s in strings:
        if s:
            total += KEY_BYTES_NONEMPTY - ELEMENT_BYTES + KEY_BYTES_PER_CHAR * len(s)
            longest = max(longest, len(s))
    return total + KEY_BUILD_PER_CHAR * longest


def key(s):
    """A sort key for s: (primary weights, case weights)."""
    try:
        primary = tuple(_PRIMARY[c] for c in s)
    except KeyError:
        raise NotSupported("ordering strings with characters other than printable ASCII")
    return primary, tuple(1 if c.isupper() else 0 for c in s)
