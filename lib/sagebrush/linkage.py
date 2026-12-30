__doc__ = """Records of one or two tables that mean the same thing: duplicates and matches.

A table is a dictionary of columns of equal length, or a pandas DataFrame; None, NaN and NaT are missing.  With one table
the pairs are its duplicates.  Nothing is normalised: case, blanks and accents count.

    from sagebrush.linkage import *
    people = {"name": ["PETROVA", "PETORVA", "LINDEN"], "zip": ["20301", "20301", "74002"]}
    block = [Exact("zip"), Sorted("name", window=3)]             # which pairs are looked at: the union
    fields = {"name": jaro_winkler_levels(0.85, 0.95), "zip": exact_levels()}
    found = fit(compare(people, block=block, fields=fields))     # the Fellegi-Sunter model, by EM
    s = score(people, model=found.model, block=block, fields=fields, min_weight=0)
    greedy(s.i, s.j, s.weight)                                   # or one_to_one, clusters

Which pairs: Full, Exact, Sorted, Tokens, with the keys Soundex and Prefix; pairs, count_pairs, blocking_stats.
How they are compared: exact_levels, jaro_winkler_levels, levenshtein_levels, numeric_levels, date_levels; compare.
The model: start_model, fit, smoothed, random_agreement, random_levels, all_vectors, shares, weights, score, decide.
What matches: one_to_one, greedy, clusters; against known matches: evaluate, sweep.
Two texts: jaro, jaro_winkler, levenshtein, levenshtein_similarity.

Only the last four are also in `sagebrush` itself.  Each has its own help, help(sagebrush.linkage.Full).
"""

from _sagebrush_homes import subject as _subject

# (a function comes from its file in lib/_packs, and its kernel, at the first use)
__all__, __getattr__, __dir__ = _subject("sagebrush.linkage")
