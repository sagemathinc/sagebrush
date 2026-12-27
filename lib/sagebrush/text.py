__doc__ = """Words and texts: stems, phonetic codes, sentences, readability, the language of a text.

    from sagebrush.text import stem, soundex
    stem(['running', 'flies'])     # ['run', 'fli']
    soundex('Robert')     # 'R163'

    stem                  the stem of a word (Porter, Porter2)
    soundex               a word's Soundex code
    metaphone             its Metaphone code
    nysiis                its NYSIIS code
    cologne               its Cologne code, for German
    match_rating_codex    its code for the match rating approach
    match_rating_compare  whether two names match by it
    fold                  a word in lowercase letters without accents
    syllables             an estimate of a word's syllables
    tokens                the words, numbers, spaces and signs of a text
    remove_stop_words     the same without the words of a list
    sentences             the sentences of a text
    text_counts           its letters, words, sentences ...
    readability           six formulas for how hard English is to read
    ngram_profile         the most frequent letter groups of a text
    profile_distance      how far two profiles are apart
    guess_language        the language whose profile is nearest

The functions of one word take a list of words too, which is much faster than one call for each.

Each is also in `sagebrush` itself: sagebrush.stem.  Each has its own help, help(sagebrush.text.stem).
"""

from _sagebrush_homes import subject as _subject

# (a function comes from its file in lib/_packs, and its kernel, at the first use)
__all__, __getattr__, __dir__ = _subject("sagebrush.text")
