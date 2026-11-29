"""How R 4.5.3 orders strings (sort, order, factor levels, table, and the comparisons < > <= >=), as the oracle
does: R built with ICU, in C.UTF-8, which orders by ICU's root collation (rill-tests/fac/, rill-tests/str/test_13.R;
observed by sorting printable ASCII and the Latin letters U+00C0..U+017F, alone, in pairs and in random grids).

A string's key compares at three levels, each over the whole string before the next:

- primary, character by character: space, then the punctuation and symbols in the order below, then the digits,
  then the letters a..z, an accented letter as its base letter; ı, ŋ, ĸ, ŧ and þ are letters of their own, right
  after i, n, q, t and z; æ, œ and ß are "ae", "oe" and "ss", and ĳ is "ij" (a shorter string that begins a longer
  one first);
- secondary, character by character: no accent, then the accents in the order below (æ and œ have one past
  every accent, ß one between the cedilla and ſ's);
- tertiary, character by character: lowercase, then ĳ's, then uppercase, then Ĳ's.

Other text (other symbols and scripts, combining accents, control characters) is ordered by rules Rill doesn't
model yet, and is refused.
"""

from .eval import NotSupported

# the printable ASCII characters that aren't letters, in the oracle's order (R 4.5.3: sort() of each as a string)
_ORDER = " _-,;:!?.'\"()[]{}@*/\\&#%`^+<=>|~$0123456789"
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


def key(s):
    """A sort key for s: its (primary, secondary, tertiary) weights."""
    p, a, t = [], [], []
    for c in s:
        if c in _EXPANDS:
            letters, acc, case = _EXPANDS[c]
            for k, b in enumerate(letters):
                p.append(_PRIMARY[b])
                a.append(acc if k == 0 else 0)
                t.append(case)
            continue
        lc = c.lower() if c.isupper() and (c.isascii() or c in "ŊŦÞ") else c
        if lc in _PRIMARY:
            p.append(_PRIMARY[lc])
            a.append(0)
        elif c in _LETTER:
            w, acc = _LETTER[c]
            p.append(w)
            a.append(acc)
        else:
            raise NotSupported("ordering strings with characters other than printable ASCII and Latin letters")
        t.append(2 if c.isupper() else 0)
    return tuple(p), tuple(a), tuple(t)
