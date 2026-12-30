"""Stems, phonetic codes, words and sentences, readability and language profiles (engine/algo-words-phonetic-stem,
whose SPEC.md has the rules and their sources).

What takes a word takes a list of words too, or any other iterable of str, and then gives a list: one call for them all is
much faster than a call for each.  A word is first folded to the letters a-z: accents go, ß æ œ are written out, everything
else is dropped, so a phrase counts as one word, and one without a letter has the code ''."""

from collections import namedtuple
from operator import index
import re

import numpy as np

Token = namedtuple("Token", "text start end kind")
MatchRating = namedtuple("MatchRating", "rating minimum matched")
Guess = namedtuple("Guess", "ranking decided")
TextCounts = namedtuple("TextCounts", "words sentences letters characters syllables polysyllables complex_words")
Readability = namedtuple("Readability", "flesch_reading_ease flesch_kincaid_grade gunning_fog smog coleman_liau automated_readability")

_KINDS = ("word", "number", "space", "punctuation")
_MOST = 2**32 - 1  # (of a number that only cuts: no list in the kernel's memory is longer)


def _call(kernel, arrays, numbers, wrong=None):
    import _algos  # (which a page fetches: not needed to import this module)
    got = _algos.call("words", "text-" + kernel, arrays, numbers)
    if type(got) is int:
        raise ValueError(wrong)
    return got


def _str(text, what="text"):
    if not isinstance(text, str):
        raise TypeError(f"{what} must be a str, not {type(text).__name__}")
    return text


def _utf8(text):
    try:
        data = text.encode()
    except UnicodeEncodeError:  # (a lone surrogate belongs to no word, like U+FFFD)
        data = re.sub("[\ud800-\udfff]", "\ufffd", text).encode()
    return np.frombuffer(data, dtype=np.uint8)


def _several(entries, what):
    """An iterable of str as a list; a str by itself would silently be taken for its characters."""
    if isinstance(entries, (str, bytes)):
        raise TypeError(f"{what} must be a list of str, not {type(entries).__name__}")
    entries = list(entries)
    for e in entries:
        if not isinstance(e, str):
            raise TypeError(f"{what} must be a list of str, not of {type(e).__name__}")
    return entries


def _words(words):
    """The words as one array, a line feed between them (one inside a word is dropped, as folding does), and their number."""
    joined = "\n".join(words)
    if joined.count("\n") >= len(words):
        joined = "\n".join([w.replace("\n", "") for w in words])
    return _utf8(joined), len(words)


def _codes(which, words, max_len=None):
    if max_len is None:
        most = 0
    else:
        most = min(index(max_len), _MOST)
        if most < 1:
            raise ValueError("max_len must be at least 1")
    one = isinstance(words, str)
    words = [words] if one else _several(words, "words")
    if not words:
        return []
    array, n = _words(words)
    codes = _call("words", (array,), (which, most, n))[0].tobytes().decode("ascii").split("\n")
    return codes[0] if one else codes


def _choice(name, value, known):
    if not isinstance(value, str) or value not in known:
        raise ValueError(f"{name} must be one of {', '.join(map(repr, known))}, not {value!r}")
    return known[value]


def fold(words, *, keep_apostrophe=False):
    """The word over a-z (and ', which the apostrophes ‘ ’ ‛ become, if kept)."""
    return _codes(1 if keep_apostrophe else 0, words)


def stem(words, algorithm="porter2"):
    """The stem of an English word: "porter2", the Snowball project's English stemmer; "porter", M. F. Porter's of 1980 with
    his later changes; "porter-original", as in the paper; "porter-literal", that without its exception for short words."""
    known = {"porter2": 5, "porter": 3, "porter-original": 2, "porter-literal": 4}
    return _codes(_choice("algorithm", algorithm, known), words)


def soundex(words, variant="american"):
    """Soundex: "american", the rule of the US National Archives; "simplified", in which h and w separate equal digits like
    vowels; "mysql", without an end after four characters."""
    return _codes(_choice("variant", variant, {"american": 6, "simplified": 7, "mysql": 8}), words)


def nysiis(words, max_len=None):
    """The NYSIIS code by the original rules; max_len=6 for the six-character form."""
    return _codes(9, words, max_len)


def metaphone(words, max_len=None, *, rules="philips"):
    """Metaphone by L. Philips's published list of its rules; rules="silent-gh": GH is silent at the end or before a
    consonant (NIGHT is NT, not NFT)."""
    return _codes(_choice("rules", rules, {"philips": 10, "silent-gh": 11}), words, max_len)


def cologne(words):
    """Cologne phonetics, for German names."""
    return _codes(12, words)


def match_rating_codex(words):
    """The match rating codex, at most six letters."""
    return _codes(13, words)


def match_rating_compare(a, b):
    """Two names compared by match rating: (rating, minimum, matched), or None where the rule can't compare them.  Two lists
    of names are compared pair by pair."""
    one = isinstance(a, str) and isinstance(b, str)
    a, b = ([a], [b]) if one else (_several(a, "a"), _several(b, "b"))
    if len(a) != len(b):
        raise ValueError(f"a and b must have the same length, not {len(a)} and {len(b)}")
    if not a:
        return []
    rows = _call("compare", (_words(a)[0], _words(b)[0]), (len(a),))[0].tolist()
    got = [MatchRating(rating, minimum, known == 2) if known else None for rating, minimum, known in rows]
    return got[0] if one else got


def syllables(words):
    """An estimate of an English word's syllables, by its groups of vowels: wrong for many words."""
    one = isinstance(words, str)
    words = [words] if one else _several(words, "words")
    if not words:
        return []
    array, n = _words(words)
    got = _call("syllables", (array,), (n,))[0].tolist()
    return got[0] if one else got


def _list(entries):
    return _utf8("\n".join(entries)) if entries else None


def _split(text, stops, ignore_case):
    stops = [s for s in dict.fromkeys(stops) if "\n" not in s]  # (no word holds a line feed)
    ends, kinds = _call("tokens", (_utf8(text), _list(stops)), (bool(ignore_case), len(text), len(stops)))
    start, out = 0, []
    for end, kind in zip(ends.tolist(), kinds.tolist()):
        if kind < 4:
            out.append(Token(text[start:end], start, end, _KINDS[kind]))
        start = end
    return out


def tokens(text):
    """The pieces between the word boundaries of Unicode 16 (UAX 29), which together are the text: (text, start, end, kind),
    the kind "word", "number", "space" or "punctuation" (anything else)."""
    return _split(_str(text), (), False)


def remove_stop_words(text, stop_words, *, ignore_case=True):
    """`tokens` without the words that are in a list."""
    return _split(_str(text), _several(stop_words, "stop_words"), ignore_case)


_ABBREVIATION = "an abbreviation must consist of letters, digits and full stops"


def _abbreviations(abbreviations):
    list_ = list(dict.fromkeys(_several(abbreviations, "abbreviations")))
    if any(a == "" or "\n" in a for a in list_):
        raise ValueError(_ABBREVIATION)
    return list_


def sentences(text, abbreviations=()):
    """The sentences of a text by Unicode 16 (UAX 29), spaces and line ends included.  Every line break ends one: join the
    lines of a paragraph first.  After an abbreviation ("Dr", "e.g") a full stop ends none."""
    known, text = _abbreviations(abbreviations), _str(text)
    ends = _call("sentences", (_utf8(text), _list(known)), (len(text), len(known)), _ABBREVIATION)[0].tolist()
    return [text[a:b] for a, b in zip([0] + ends, ends)]


def _counted(text, abbreviations):
    known, text = _abbreviations(abbreviations), _str(text)
    return _call("counts", (_utf8(text), _list(known)), (len(text), len(known)), _ABBREVIATION)


def text_counts(text, abbreviations=()):
    """The counts behind `readability`; a word has at least one syllable, and `syllables` estimates them."""
    return TextCounts(*map(int, _counted(text, abbreviations)[0].tolist()))


def readability(text, abbreviations=()):
    """Six readability formulas of English.  As every line break ends a sentence, join the lines of a paragraph first."""
    values = _counted(text, abbreviations)[1].tolist()
    if not values:
        raise ValueError("the text has no words")
    return Readability(*values)


def ngram_profile(text, size=300):
    """The most frequent 1- to 5-grams of a text's words, most frequent first (Cavnar and Trenkle), "_" for a blank."""
    size = min(index(size), _MOST)
    if size < 1:
        raise ValueError("the profile size must be at least 1")
    small = _str(text).lower()
    # (what n-grams can be made of: letters, the apostrophe, the blank, and the final sigma)
    letters = sum(c > "\x7f" or c.isalpha() for c in set(small)) + 3
    return _call("profile", (_utf8(text),), (size, len(small), letters))[0].tobytes().decode().split("\0")[:-1]


def _profile(grams):
    grams = _several(grams, "a profile")
    for g in grams:
        if not 0 < len(g) < 6 or "\0" in g:
            raise ValueError("an n-gram must have 1 to 5 characters, none of them NUL")
    return grams


def _compare(document, categories, margin, missing):
    arrays = [np.frombuffer("".join([g + "\0" for g in p]).encode(), dtype=np.uint8) for p in (document, [g for c in categories for g in c])]
    sizes = np.array([len(c) for c in categories], dtype=np.uint32)
    return _call("guess", (*arrays, sizes), (len(document), int(sizes.sum()), margin, missing), "an n-gram occurs twice in the profile")


def profile_distance(document, category, missing):
    """The sum over the document's n-grams of how far their ranks are apart, or of `missing` where the category has none."""
    missing = index(missing)
    if not 0 <= missing <= _MOST:
        raise ValueError("missing must be 0 to 2**32 - 1")
    return int(_compare(_profile(document), [_profile(category)], 0.0, missing)[0][0])


def guess_language(document, profiles, margin=0.0):
    """Which of several profiles, a dictionary by name, is nearest to that of a document: (ranking, decided), the ranking a list
    of (name, distance), nearest first.  It is decided if the second is farther away by more than `margin` (0 to 1) of the
    largest distance there can be."""
    document, names = _profile(document), list(profiles)
    categories = [_profile(profiles[name]) for name in names]
    margin = float(margin)
    if not 0 <= margin <= 1:
        raise ValueError("the margin must be 0 to 1")
    if not names:
        raise ValueError("at least one category is needed")
    if not document:
        raise ValueError("the profile has no n-grams")
    far, order, decided = _compare(document, categories, margin, -1)
    return Guess([(names[i], int(d)) for i, d in zip(order.tolist(), far.tolist())], bool(decided[0]))
