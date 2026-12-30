# Sources

All pages were read on 25 December 2026.

| part | source |
|---|---|
| `porter_stem` | M. F. Porter, An algorithm for suffix stripping, Program 14(3) (1980) 130-137; the author's copy, tartarus.org/martin/PorterStemmer/def.txt, section 2. The three later departures: tartarus.org/martin/PorterStemmer/, "Points of difference from the published algorithm". None of the programs offered there was opened. |
| `porter2_stem` | The English (Porter2) stemming algorithm, snowballstem.org/algorithms/english/stemmer.html: "Definition of the English stemmer", "Exceptional forms". The page also prints the algorithm as a Snowball program (BSD licence); it was read, and settles where the prose is silent: proceed/exceed/succeed, and the order of steps. So: `porter2_stem` in src/porter2.rs is **adapted from the listing "The full algorithm in Snowball" of that page (change list up to Snowball 3.1.0)**, rewritten in Rust; LICENSE-SNOWBALL.txt. Apostrophes: snowballstem.org/texts/apostrophe.html. |
| `soundex` | US National Archives, The Soundex Indexing System, archives.gov/research/census/soundex (updated 9 January 2024). `MySql`: MySQL 8.0 Reference Manual, String Functions, SOUNDEX (archived copy of 28 December 2024). MySQL's program was neither read nor run. `Simplified`: the entry's own definition. |
| `nysiis` | G. B. Moore, J. L. Kuhns, J. L. Trefftzs, C. A. Montgomery, Accessing Individual Records from Personal Data Files Using Non-Unique Identifiers, NBS Special Publication 500-2 (1977), tables 2.4-5 and 2.4-6, which cite R. L. Taft, Name Search Techniques (1970). The same rules are printed in a USDA report on name coding (naldc.nal.usda.gov, item 27833, "The NYSIIS name coding procedure"), read for comparison. |
| `match_rating_*` | the same NBS publication, table 2.4-2 and page 17. |
| `metaphone` | L. Philips, Hanging on the Metaphone, Computer Language 7(12) (1990) 39-43, was **not** available. Used: L. Philips, System and method for phonetic representation, US patent application 2009/0043584, table 8, "Metaphone", M0 to M41 (and table 5); US National Library of Medicine, Lexical Tools, "LVG Metaphone Algorithm"; Wikipedia, Metaphone. No program was read. The application was abandoned on 28 February 2011 (legal events on patents.google.com), and its claims are about the "metaphone3" rules only, none of which is used; M0 to M41 are its table of the original Metaphone. |
| `cologne` | H. J. Postel, Die Kölner Phonetik, IBM-Nachrichten 19 (1969) 925-931, as reprinted in M. Wilz, Aspekte der Kodierung phonetischer Ähnlichkeiten in deutschen Eigennamen, Magisterarbeit, Universität zu Köln (2005), section 3.6.6, figure 6 (the program in its appendix was not read); German Wikipedia, Kölner Phonetik (steps). |
| `word_boundaries`, `tokens`, `sentences` | Unicode Standard Annex 29, revision 45 (Unicode 16.0.0), sections 4.1 and 5.1. |
| `fold`, src/tables.rs | UnicodeData.txt, WordBreakProperty.txt, SentenceBreakProperty.txt, emoji-data.txt of Unicode 16.0.0, turned into tables; LICENSE-UNICODE.txt. |
| Flesch reading ease, Flesch-Kincaid | J. P. Kincaid, R. P. Fishburne, R. L. Rogers, B. S. Chissom, Derivation of new readability formulas, Research Branch Report 8-75 (1975), table 3 and appendix. The table prints the syllable factor of reading ease as .836 per 100 words; R. Flesch, How to Write Plain English (the chapter on his formula, an archived web page), has 84.6 per word, which is used. |
| ARI | E. A. Smith, R. J. Senter, Automated Readability Index, AMRL-TR-66-220 (1967), page 8 and table IV. |
| SMOG | G. H. McLaughlin, SMOG Grading, Journal of Reading 12 (1969) 639-646, table 1, equation (d). |
| Gunning fog, Coleman-Liau | R. Gunning, The Technique of Clear Writing (1952), and M. Coleman, T. L. Liau, J. Applied Psychology 60 (1975) 283-284, were not available; the formulas are taken from the Wikipedia articles Gunning fog index and Coleman-Liau index. |
| syllable estimate | our own rule. |
| language guess | W. B. Cavnar, J. M. Trenkle, N-Gram-Based Text Categorization, SDAIR 1994, sections 2 and 3. |

# Test data

* Not here: Porter's voc.txt and output.txt, with which `porter_stem` was compared. His page has no licence sentence for them.
* tests/data/WordBreakTest.txt, SentenceBreakTest.txt: the Unicode 16.0.0 files without their comments; LICENSE-UNICODE.txt.
* tests/tables.rs: four check sums from an independent calculation (Python's unicodedata 16.0.0, and the property files of Unicode 16.0.0).
* tests/data/codes.tsv, compare.tsv, counts.tsv, profiles.tsv: from a second program, written from SPEC.md in Python (not in the repository), and mpmath. The first line for a sentence in profiles.tsv, and the readability values of test/packs/words_phonetic_stem.py, are from a third short program after SPEC.md.
* tests/published.rs: each test names its source; the words of `porter_by_hand`, `cologne_and_match_rating` and `readability_by_hand` and the MySQL codes are our own, worked out by hand from the rules.

# Black boxes (installed from PyPI, their source not opened)

NLTK 3.10.4 (PorterStemmer, modes ORIGINAL_ALGORITHM and MARTIN_EXTENSIONS), snowballstemmer 3.2.1,
jellyfish 1.3.0, regex 2026.12.23 (timing only). The first three were installed again for rounds 2 and 3, the same versions.
