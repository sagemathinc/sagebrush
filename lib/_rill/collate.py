"""How R 4.5.3 orders strings (sort, order, factor levels, table, and the comparisons < > <= >=), as the oracle
does: R built with ICU, in C.UTF-8, which orders by ICU's root collation (rill-tests/fac/, rill-tests/str/test_13.R;
observed by sorting printable ASCII and the Latin letters U+00C0..U+017F, alone, in pairs and in random grids).

A string's key compares at three levels, each over the whole string before the next:

- primary, character by character: tab, newline, vertical tab, form feed, return and space, then the
  punctuation and symbols in the order below, then the digits, then the letters a..z, an accented letter as its
  base letter; ı, ŋ, ĸ, ŧ and þ are letters of their own, right after i, n, q, t and z; æ, œ and ß are "ae", "oe"
  and "ss", and ĳ is "ij" (a shorter string that begins a longer one first);
- secondary, character by character: no accent, then the accents in the order below (æ and œ have one past
  every accent, ß one between the cedilla and ſ's);
- tertiary, character by character: lowercase, then ĳ's, then uppercase, then Ĳ's.

The other control characters are ignored.  Other text (other symbols and scripts, combining accents) is ordered
by rules Rill doesn't model yet, and is refused.
"""

from .eval import NotSupported

# the ASCII characters that aren't letters, in the oracle's order (R 4.5.3: sort() of each as a string): the
# whitespace controls tab, newline, vertical tab, form feed and return before the space; the other controls are
# ignored altogether ("a\001b" neither < nor > "ab")
_ORDER = "\t\n\v\f\r _-,;:!?.'\"()[]{}@*/\\&#%`^+<=>|~$0123456789"
_IGNORED = frozenset(chr(c) for c in list(range(1, 9)) + list(range(14, 32)) + [127])
_PRIMARY = {c: k for k, c in enumerate(_ORDER)}
for _k, _c in enumerate("abcdefghijklmnopqrstuvwxyz"):
    _PRIMARY[_c] = len(_ORDER) + 2 * _k
for _c, _b in zip("ıŋĸŧþ", "inqtz"):
    _PRIMARY[_c] = _PRIMARY[_b] + 1

# the accented letters by accent, in the oracle's secondary order: each group is a base letter and its accented
# forms, lowercase then uppercase (İ has no lowercase here)
_ACCENTS = ["aáÁ cćĆ eéÉ iíÍ lĺĹ nńŃ oóÓ rŕŔ sśŚ uúÚ yýÝ zźŹ", "aàÀ eèÈ iìÌ oòÒ uùÙ",
            "aăĂ eĕĔ gğĞ iĭĬ oŏŎ uŭŬ", "aâÂ cĉĈ eêÊ gĝĜ hĥĤ iîÎ jĵĴ oôÔ sŝŜ uûÛ wŵŴ yŷŶ",
            "cčČ dďĎ eěĚ lľĽ nňŇ rřŘ sšŠ tťŤ zžŽ", "aåÅ uůŮ", "aäÄ eëË iïÏ oöÖ uüÜ yÿŸ", "oőŐ uűŰ",
            "aãÃ iĩĨ nñÑ oõÕ uũŨ", "cċĊ eėĖ gġĠ iİ zżŻ", "cçÇ gģĢ kķĶ lļĻ nņŅ rŗŖ sşŞ tţŢ",
            "aąĄ eęĘ iįĮ uųŲ", "dđĐ hħĦ lłŁ oøØ", "aāĀ eēĒ iīĪ oōŌ uūŪ", "", "dðÐ", "lŀĿ", "", "sſ"]
_LIGATURE, _SHARP = 15, 18
_LETTER = {}
for _k, _groups in enumerate(_ACCENTS):
    for _g in _groups.split():
        for _c in _g[1:]:
            _LETTER[_c] = (_PRIMARY[_g[0]], _k + 1)
# (letters, first secondary, tertiary)
_EXPANDS = {"æ": ("ae", _LIGATURE, 0), "Æ": ("ae", _LIGATURE, 2), "œ": ("oe", _LIGATURE, 0),
            "Œ": ("oe", _LIGATURE, 2), "ß": ("ss", _SHARP, 0), "ĳ": ("ij", 0, 1), "Ĳ": ("ij", 0, 3)}


def _weights(c):
    """c's weights at the three levels, each a string of one character per weight (weight + 1, so that a NUL is
    below every weight), or None for a character Rill doesn't order."""
    if c in _IGNORED:
        return "", "", ""
    if c in _EXPANDS:
        letters, acc, case = _EXPANDS[c]
        return ("".join(chr(_PRIMARY[b] + 1) for b in letters), chr(acc + 1) + "\1" * (len(letters) - 1),
                chr(case + 1) * len(letters))
    lc = c.lower() if c.isupper() and (c.isascii() or c in "ŊŦÞ") else c
    if lc in _PRIMARY:
        w, acc = _PRIMARY[lc], 0
    elif c in _LETTER:
        w, acc = _LETTER[c]
    else:
        return None
    return chr(w + 1), chr(acc + 1), chr(3 if c.isupper() else 1)


# str.translate's tables, one a level, and the characters Rill orders (each translated to nothing)
_LEVELS, _KNOWN = ({}, {}, {}), {}
for _c in [chr(_k) for _k in range(1, 128)] + list(_LETTER) + list(_EXPANDS) + list("ıŋĸŧþŊŦÞ"):
    _w = _weights(_c)
    if _w is not None:
        _KNOWN[ord(_c)] = None
        for _table, _x in zip(_LEVELS, _w):
            _table[ord(_c)] = _x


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
    """A sort key for s: its primary, secondary and tertiary weights, each level a string of one character per
    weight (3 characters a character of s, 6 for an expansion), the levels joined by NULs."""
    if s.translate(_KNOWN):
        raise NotSupported("ordering strings with characters other than printable ASCII and Latin letters")
    return "\0".join(s.translate(table) for table in _LEVELS)


def key_bytes(strings):
    """The bytes the keys of strings hold at once (a sort's keys, reserved with it): 6 a key character (measured on
    the CLI's engine, Node 24.21.0: sorting 4000 strings of 2000 characters grows the peak by about 28 KB a key of
    6002 characters over sorting 1000, 4.7 bytes a character), 3 key characters a character of s (6 for an
    expansion), 2 separators and a string's header."""
    total = 0
    for s in strings:
        if s is not None:
            total += 6 * (3 * len(s) + 2 + 3 * sum(s.count(c) for c in _EXPANDS if c in s)) + 64
    return total


class _Pair:
    """A string under a sort that holds no key: two strings compare level by level from where they first differ,
    their weights translated a chunk at a time (checked for characters Rill orders first, as a key would be)."""
    __slots__ = ("s",)

    def __init__(self, s):
        # (a piece at a time: translating the whole string builds a copy of it; a piece and its translation are
        # what the check holds)
        for i in range(0, len(s), _CHECK):
            if s[i:i + _CHECK].translate(_KNOWN):
                raise NotSupported("ordering strings with characters other than printable ASCII and Latin letters")
        self.s = s

    def __lt__(self, other):
        return _compare(self.s, other.s) < 0

    def __eq__(self, other):
        return _compare(self.s, other.s) == 0


# the characters _prefix compares at a time: what a comparison holds besides the two strings
_CHUNK = 4096
# the characters a string is checked at a time when it is sorted without keys
_CHECK = 1024
# what a sort without keys holds at its peak beyond its storage, with the keying's call: checking each string, a
# piece and its translation, 10 bytes a character up to a piece's (measured with tracemalloc, CPython 3.14: 2 bytes a
# character for ASCII and Latin-1, 3 for wider letters, 9.2 for a 4-byte character with the refusal it raises); and
# with two strings or more, comparing them, two chunks' weights as far as the strings agree, 8 bytes a character of
# the shorter string up to a chunk's, and the prefix's slices, 2 bytes a character of the longer up to a chunk's
# (8.4 KB for ASCII strings of 300,000 characters differing at their end, 12.5 KB for Latin letters, 24.7 KB for
# expansions; at most 82% of the bound over 960 pairs of 0 to 300,000 characters, each built and compared, equal,
# differing at the end or one a prefix of the other)
CHECK_PER_CHAR = 10
PAIR_SHORTER_PER_CHAR = 8
PAIR_LONGER_PER_CHAR = 2


def _without_keys_bytes(count, longest, second):
    """What sorting count strings without keys holds, the two longest being of these lengths: nothing without
    strings, the check's with one, the larger of the check's and the comparisons' with more."""
    if not count:
        return 0
    check = CHECK_PER_CHAR * min(_CHECK, longest)
    if count == 1:
        return KEY_CALL_BYTES + check
    return KEY_CALL_BYTES + max(check, PAIR_SHORTER_PER_CHAR * min(_CHUNK, second)
                                + PAIR_LONGER_PER_CHAR * min(_CHUNK, longest))



def _prefix(a, b):
    """The length of a's and b's common prefix, found a chunk at a time (a shared prefix has the same weights at
    every level of both strings, so the walk starts after it)."""
    i, n = 0, min(len(a), len(b))
    while i < n and a.startswith(b[i:i + _CHUNK], i):
        i = min(n, i + _CHUNK)
    hi = min(n, i + _CHUNK)
    while i < hi:
        mid = (i + hi + 1) // 2
        if a.startswith(b[i:mid], i):
            i = mid
        else:
            hi = mid - 1
    return i


def _level(a, b, i, table):
    """-1, 0 or 1 as a's weights at one level from a[i] on order before, with or after b's: translated a chunk at
    a time, the chunks doubling from 64 characters to 4096 (an early difference costs little, a long equal
    stretch is compared natively), holding at most two chunks' weights."""
    ia = ib = i
    wa = wb = ""
    size = 64
    while True:
        while len(wa) < size and ia < len(a):
            wa += a[ia:ia + size].translate(table)
            ia += size
        while len(wb) < size and ib < len(b):
            wb += b[ib:ib + size].translate(table)
            ib += size
        if not wa or not wb:
            return (1 if wa else 0) - (1 if wb else 0)
        n = min(len(wa), len(wb))
        if wa[:n] != wb[:n]:
            return -1 if wa[:n] < wb[:n] else 1
        wa, wb = wa[n:], wb[n:]
        size = min(2 * size, _CHUNK)


def _compare(a, b):
    """-1, 0 or 1 as a orders before, with or after b in R's collation, holding no key: level by level from their
    first difference."""
    if a == b:
        return 0
    i = _prefix(a, b)
    for table in _LEVELS:
        r = _level(a, b, i, table)
        if r:
            return r
    return 0


def compare(a, b):
    """-1, 0 or 1 as a orders before, with or after b in R's collation (comparison operators): holding no key, both
    checked a chunk at a time for characters Rill orders first, as key() checks."""
    for s in (a, b):
        for i in range(0, len(s), _CHUNK):
            if s[i:i + _CHUNK].translate(_KNOWN):
                raise NotSupported("ordering strings with characters other than printable ASCII and Latin letters")
    return _compare(a, b)


class Sorting:
    """A sort's reservation, with its strings' keys when that is admitted: `with Sorting(make, strings) as k`, where
    make(extra_bytes) builds the reservation of the sort's other storage, enters it with the keys of every string in
    strings (each built once: k is key) if that fits, else without them (k is _Pair: comparisons build two keys at
    a time).  R 4.5.3 sorts 2000 strings of 2000 characters in a 128 MiB heap; their keys alone would take 72 MB."""

    def __init__(self, make, strings):
        self.make, self.strings, self.held = make, strings, None

    def __enter__(self):
        import _memguard
        # (one pass over the strings, each read once for both measures: the keys', and the sort's without them, from
        # the strings' count and the two longest)
        count, longest = [0], [0, 0]

        def seen():
            for s in self.strings:
                if s is not None:
                    count[0] += 1
                    if len(s) > longest[1]:
                        longest[:] = sorted([longest[0], len(s)], reverse=True)
                yield s
        nbytes = key_bytes(seen())
        compare = _without_keys_bytes(count[0], *longest)
        if nbytes and nbytes <= compare:
            # (keys that take no more than comparing without them: held, or the sort refused for them)
            r = self.make(nbytes)
            r.__enter__()
            self.held = r
            return key
        if nbytes:
            r = self.make(nbytes)
            try:
                r.__enter__()
                self.held = r
                return key
            except _memguard.SagebrushMemoryError:
                pass
        # (without keys, the check's and the comparisons' working set)
        r = self.make(compare if nbytes else 0)
        r.__enter__()
        self.held = r
        return key if not nbytes else _Pair

    def __exit__(self, *exc):
        return self.held.__exit__(*exc)
