# tb.phonetic-stem: word normalisation

Rust crate `sagebrush_phonetic_stem` (std only). Its kernels are in engine/algos-words/src/phonetic_stem.rs, its Python side is
lib/_packs/words_phonetic_stem.py.

"Published" below names the source of a rule; the full references are in PROVENANCE.md.
"Our choice" marks a point the sources leave open.

## 0. Input, limits, errors

Input is `&str`. No function panics on any input. There is no limit on the length of a word or a text, on the length of a list or on the size of a
profile. `distance` takes `missing` as a u32.

Every function has a last argument `cancel`, which it asks now and then (section 6); when that returns true, the call ends with
`Error::Cancelled`. The iterator `Tokens` then just ends, and `Tokens::ok` gives the error.

Other errors: `Error::NoWords` and `Error::NoSentences` (readability formula without a
denominator), `Error::EmptyProfile` (only from `guess`, and only for the document: section 5), `Error::BadParameter(text)`: a `max_len` or profile size of 0, a margin outside 0 to 1, a bad list entry.

**Folding.** `fold(word)` gives the word over a-z: every character is replaced by its full canonical
decomposition (Unicode 16.0.0); in the result ß ẞ become ss, æ Æ ae, œ Œ oe (so ǽ gives ae), and otherwise
only the ASCII letters are kept, in lower case. All other characters are dropped: digits, hyphens, spaces, and also
letters with no decomposition (ø, đ, ł, Greek, Cyrillic) and compatibility characters (the ligature
ﬁ, full-width letters). `fold_keep_apostrophe` keeps `'` too, and turns U+2018, U+2019 and U+201B
into it. Every stemmer and phonetic code starts with `fold` (PORTER2: `fold_keep_apostrophe`). A word
with nothing left gives the empty string. So a whole phrase given as one word is run together.

## 1. Stemmers

### `porter_stem(word, rules)`
M. F. Porter's paper of 1980: consonant, vowel, measure m, steps 1a, 1b (with its second part), 1c,
2, 3, 4, 5a, 5b. In each step only the rule with the longest matching suffix is looked at, whether or not
its condition then holds.
In step 5b the paper's condition (m > 1 and *d and *L) is about the whole word.
* `PorterRules::Original`: the rules of the paper; words of one or two letters are left alone.
* `PorterRules::Revised`: the three points where Porter's own program departs from the paper,
  as listed on his page: step 2 has BLI → BLE for ABLI → ABLE, and LOGI → LOG; words of one or two
  letters are left alone. `voc.txt`/`output.txt` of that page belong to **this** option.
  (NLTK's port differs from ours only on words like "yyying" and "yyyeds", where -ed or -ing, with or without an -s after it,
  leaves a yy: it takes yy for a double consonant, where in the paper the first of these y is a vowel.)
* `PorterRules::Literal`: the paper with no exception for short words (as → a, s → empty).

### `porter2_stem(word)`
The English stemmer of the Snowball project as its page described it in December 2026 (its change
list ends with Snowball 3.1.0): regions R1 and R2 with the nine special beginnings (gener, commun,
arsen, past, univers, later, emerg, organ, inter), short syllables (with "past"), steps 0 to 5, the special words
(skis, skies, idly, gently, ugly, early, only, singly; sky, news, howe, atlas, cosmos, bias, andes),
and the -eed and -ing exceptions (proceed, exceed, succeed; dying; inning, outing, canning, herring,
earring, evening). Older Snowball versions differ on some words.

## 2. Phonetic codes

### `soundex(word, variant)`
Digits: b f p v 1; c g j k q s x z 2; d t 3; l 4; m n 5; r 6. The code is the first letter in upper
case, then digits, padded with 0 to four characters.
* `American` (National Archives rule): a letter whose digit equals that of the coded letter before it
  is skipped, also across h and w; a e i o u y between them ends the run. The first letter counts
  with its own digit. The Archives' page names only a e i o u as separators; that y separates is our
  reading of "h and w merge". Cut to four characters. Prefixes (Van, De, ...) are not split off.
* `Simplified`: as before, but h and w separate like vowels.
* `MySql`: all of a e i o u y h w are removed first, then runs of equal digits (the first
  letter's digit included, our reading) become one; no upper limit on the length. For words of the letters A-Z this follows the
  MySQL manual. For others it does not: the manual counts every letter outside A-Z as a vowel, while we fold first
  (Peña → P500; by the manual's text P000). MySQL itself was not run.

Every `American` and `Simplified` code of a word that folds to a non-empty string has the form
[A-Z][0-6]{3}: only the letter, digits 1 to 6 and the padding 0 are ever written, and the length is
forced to 4.

### `nysiis(word, max_len)`
The nine rules of Taft (1970) as printed in NBS Special Publication 500-2, table 2.4-6.
`max_len = Some(6)` gives the six-character form, `None` the full code. Where the table is open:
* the scan changes the name in place and goes on by one letter, so "the preceding letter" is the already changed one.
  "The following letter" is the not yet changed one (this reproduces table 2.4-5), except inside a group that was just
  replaced: after SCH → SSS, PH → FF and EV → AF the new letters are looked at again, together with what follows them. So the
  last S of SSS and a CH behind it are SCH again: Fischchen → FASAN, not FASCAN;
* the end of the name counts as "not a vowel" in rule 5e;
* Y is not a vowel;
* rules 7 to 9 never remove or replace the first character (our choice: rule 3 says it is the first letter of the
  name), so a word with a letter always has a code;
* `max_len` cuts after rule 9. `Some(0)` is a `BadParameter`.

### `metaphone(word, rules, max_len)`
The article of 1990 could not be obtained. The rules are L. Philips's own list of the "original
Metaphone" (M0 to M41) in table 8 of his patent application US 2009/0043584, completed from two
descriptions (the Wikipedia article, and the documentation of the NLM Lexical Tools), which both cite
the article. **No claim is made that every code equals that of the program printed in 1990.**

First every letter equal to the one before it is dropped, except C (completing sources). Then, once,
at the start: AE GN KN PN WR lose their first letter; an X is coded S; of WH the H is taken out and
the W is always coded. Then for each letter, contexts taken in this shortened word, vowels being A E I O U:

| letter | code |
|---|---|
| A E I O U | itself as first letter, else nothing |
| B | nothing in a final MB, else B |
| C | after S: nothing before E I Y (M29), K before H (completing source); else X before IA or H, S before E I Y, K otherwise |
| D | J before GE GI GY, else T |
| F J L M N R | itself |
| G | nothing after D and before E I Y (part of M6); GH: see below; nothing in a final GN or GNED; J before E I Y unless the G was doubled in the word; else K |
| H | H before a vowel and not after C G P S T; else nothing |
| K | nothing after C, else K |
| P | F before H, else P |
| Q | K |
| S | X before H, IO or IA, else S |
| T | X before IA or IO; 0 (zero) before H; nothing before CH; else T |
| V | F |
| W | W before a vowel, else nothing |
| X | KS |
| Y | Y before a vowel, else nothing |
| Z | S |

GH at the start of the word: K. Elsewhere it depends on `rules`:
* `MetaphoneRules::Philips` (M9, M10): nothing if the letter three places before the G is B, D or H,
  or the letter four places before is H; F otherwise. So LAUGH → LF, but also NIGHT → NFT.
* `MetaphoneRules::SilentGh` (NLM table): nothing at the end or before a consonant, K before a
  vowel. So NIGHT → NT, but also LAUGH → L.

"Nothing before CH" for T (MATCH → MX), SCH → SK, the initial AE and the dropping of
doubled letters are not in Philips's list; they come from the completing sources. `max_len` cuts the
code; `Some(0)` is a `BadParameter`.

### `cologne(word)`
H. J. Postel's table (1969) as reprinted by M. Wilz (2005), figure 6, and in the German Wikipedia
article. Steps: code each letter; make runs of equal digits one digit; remove every 0 except a
leading one (so equal digits can end up side by side: Baba → 11).
A E I J O U Y 0; H nothing; B 1; P 1, before H 3; D T 2, before C S Z 8; F V W 3; G K Q 4;
C: first letter: 4 before A H K L O Q R U X, else 8; later: 8 after S or Z, else 4 before
A H K O Q U X, else 8; X 48, after C K Q 8; L 5; M N 6; R 7; S Z 8.
Neighbours are the neighbouring letters of the folded word, H included. ä ö ü count as a o u, ß as ss.

### `match_rating_codex(word)`, `match_rating_compare(a, b)`
Western Airlines' algorithm, NBS SP 500-2, table 2.4-2. Codex: (1) delete a e i o u except as first
letter; (2) *of the result*, delete each letter equal to the one before it; (3) if longer than six,
keep the first three and last three. The steps are done in the table's order, so SESAME → SSM → SM.
Whether step 2 also concerns letters that only step 1 made neighbours is not said in the source;
"in this order" is our reading. (jellyfish 1.3.0 gives SSM.)
Comparison of the two codices: `None` if either is empty or their lengths differ by more than
two. Otherwise `minimum` is 5, 4, 3, 2 for a sum of lengths up to 4, 7, 11, 12; equal letters at equal
places are deleted from the left; what is left is compared in the same way from the right;
`rating` is 6 minus the number of unmatched letters of the longer codex; `matched` is
`rating >= minimum`.

## 3. Splitting text

* `word_boundaries(text)`, `Tokens`, `tokens(text)`: the default word boundaries of Unicode Standard
  Annex 29, revision 45 (Unicode 16.0.0), rules WB1 to WB999, no tailoring. A token is a byte range
  and a kind: `Word` (has a character with `char::is_alphabetic`), else `Number` (has one with
  `char::is_numeric`), else `Space` (only `char::is_whitespace`), else `Punctuation` (everything
  else: also symbols, emoji, control characters). The tokens cover the text without gap or overlap.
  UAX 29 does not find words in Chinese, Japanese or Thai: ideographs come out one by one.
* `sentences(text, abbreviations)`: default sentence boundaries of the same annex, SB1 to SB998, with
  one tailoring: a break after a full stop `.` with nothing but spaces after it (class Sp; characters of
  the classes Extend and Format are not counted, as in SB5) is left out when the piece before the `.` is a supplied
  abbreviation. The compared piece is the longest run of letters, digits (`char::is_alphanumeric`) and `.` that
  ends just before the full stop and does not reach back over the start of the current sentence; it must equal a list
  entry exactly, case included. So with "Dr" in the list, "1.Dr. Smith came." gives "1." and "Dr. Smith came.": the
  annex puts a boundary after "1.", and the piece is "Dr", not "1.Dr". Entries are written without the last full stop ("Dr", "e.g"); an entry
  with one or more final full stops has them removed. An entry that is empty or holds other characters
  is a `BadParameter`. Breaks after paragraph separators always stay; for the annex these are CR LF, CR, LF, NEL (U+0085),
  U+2028 and U+2029, so **every line break ends a sentence**, also one that only wraps a line. So "etc." as an abbreviation
  also joins two sentences when it ends the first.
* `remove_stop_words(text, tokens, stop_words)`: the tokens whose text is not in the list, in order;
  only `Word` tokens are ever removed. `StopWords::new(list, ignore_case)`; with `ignore_case` both
  sides are compared after `str::to_lowercase`. No list is built in. Token ranges that are not valid
  in `text` are a `BadParameter`.

`char::is_alphabetic`, `is_numeric` and `to_lowercase` are those of the Rust library, so the kind of a
character added to Unicode after 16.0 can change with the toolchain; the boundaries can't.

## 4. Readability

`syllables(word)` is an **estimate**, our own rule on the folded word:
the number of runs of a e i o u y; if that is above 1, one less when the word ends in
(a) consonant + e, (b) consonant + es unless the consonant is s x z c g, or is h after c or s,
(c) consonant + ed unless the consonant is t or d; but not less when that consonant is an l
after a consonant other than l (table, tables, doubled). 0 for a word that folds to nothing.
It is wrong for many words (hundred → 1, beyond → 1, create → 1); no accuracy is claimed.

`text_counts(text, abbreviations)` returns
* `words`: tokens of kind `Word` or `Number`. A hyphenated word counts as its parts, a contraction as one.
* `sentences`: pieces of `sentences` in which at least one such token starts. (A token can lie across a sentence
  boundary when letters without case stand around a full stop: `שלום.עולם` is one token and two pieces, and counts 1.)
* `letters`, `characters`: alphabetic, and alphabetic or numeric, characters in these tokens.
* `syllables`: sum of `max(1, syllables(token))`; so a number counts 1 (Flesch's instruction).
* `polysyllables`: tokens with 3 or more.
* `complex_words`: those of them that do not end in es, ed or ing, or that still have 3 or more
  by the same estimate when these letters are taken off. Names, jargon and compounds are not left out, though
  Gunning asks for it.

**Join wrapped lines first.** Every line break ends a sentence (section 3), so in a text file with wrapped lines each line
that holds a word counts as a sentence, and the values come out far too easy. One sentence of 27 words has
Flesch-Kincaid grade 7.61; the same wrapped into five lines has 5 sentences and grade -0.81. A word that is divided by a hyphen at the
end of a line counts as two.

Formulas on `TextCounts` (W words, S sentences, all in f64, no rounding to grades):

| function | value |
|---|---|
| `flesch_reading_ease` | 206.835 - 1.015 W/S - 84.6 syllables/W |
| `flesch_kincaid_grade` | 0.39 W/S + 11.8 syllables/W - 15.59 |
| `gunning_fog` | 0.4 (W/S + 100 complex/W) |
| `smog` | 3.1291 + 1.0430 sqrt(30 polysyllables/S) (McLaughlin's equation d) |
| `coleman_liau` | 0.0588 (100 letters/W) - 0.296 (100 S/W) - 15.8 |
| `automated_readability` | 4.71 characters/W + 0.5 W/S - 21.43 |

McLaughlin derived SMOG for samples of 30 sentences; for another number the count is scaled,
which he did only for texts of fewer than ten sentences. W = 0 or S = 0 where it divides is an error.

## 5. Language guess

Cavnar and Trenkle (1994). `Profile::from_text(text, size)`: tokens are the longest runs of letters
(`char::is_alphabetic`) and apostrophes (`'`, U+2019 read as `'`) that hold a letter, each lowered as a whole by `str::to_lowercase` (a capital
sigma at the end of a word becomes ς: ΟΔΟΣ gives the n-grams of οδος). For a token of k characters: its k
characters, and for n = 2 to 5 the k+1 n-grams of the token with one blank before and n-1 after. N-grams
are ordered by falling count, ties by code points (our choice, the paper has none); the first `size` are kept.
The blank is `_` in the output, and counts as `_` (U+005F) among ties too: after the apostrophe, before a to z. The blank alone
is not counted (our choice).
A text without words gives an empty profile, not an error, and so does an empty list below.
Use NFC text: a letter with a separate combining mark breaks the token.
`Profile::from_ranked(list)` takes a ready list; an entry must have 1 to 5 characters, none of them NUL, and occur once; else `BadParameter`.

`distance(document, category, missing)`: sum over the document's n-grams of |rank - rank in the category|,
or `missing` if it isn't there. `guess(document, categories, margin)` uses for `missing` the length
of the longest profile taking part, sorts by distance (ties: order given), and returns `ranking` and
`decided`: whether the runner-up's distance minus the best is **greater than** margin × length of the
document profile × missing (0 <= margin <= 1). With one category the bound itself stands for the runner-up.
A tie is never decided. An empty document profile is `Error::EmptyProfile`; an empty category is allowed, and only far away.
The bound holds: ranks are below `missing`, so each term is at most `missing`.
The profiles are supplied; none is built in.

## 6. Cost

With n the length of the input: the stemmers, codes, folding, tokens and sentences take O(n) time
(abbreviation look-up: O(n + b L), b breaks, L the longest entry); `word_boundaries`, `tokens` and `sentences`
O(n) memory for the result (24 bytes a token, up to n tokens), the iterator `Tokens` O(1). Why linear: the
stemmers pass over the word a fixed number of times in each step; the splitters look ahead only
from a letter-joining punctuation mark over the ignored characters after it, and from a full stop to the next letter or
terminator, so no character is looked at more than a fixed number of times.

A profile is made without a table of all n-grams. The n-grams that start at one place are the beginnings of one window of five characters,
so only the windows are sorted, one for each letter and one for each word: 2^16 at a time, equal ones joined with their number, and the sorted runs joined
with each other so that each is more than twice as long as the next. In the sorted windows those that begin with an n-gram stand together, and the
sum of their numbers is its count. The n-grams are then put in order in the same way, each run cut to the size asked for. With w windows, u
of them different, that is O(w log w) time at most and memory for about 4 u + 2^18 windows of 24 bytes (32 on a 64-bit machine). `distance` is O(document profile).

Stop: the work of one call is counted in steps, in one count that goes on across tokens, list entries and look-aheads: a character
each time it is read or a loop passes it, a list entry, an entry of two runs that are joined, a byte of a string that is about to be hashed. Whenever 2^16
steps have come together, `cancel` is asked. Without a question are single calls of the standard library: sorting 2^16 entries, copying, searching
and hashing one string, making or freeing a list or table, and lower-casing a word that holds a capital sigma. The last can take long only for one word of
many MiB with that letter; a word more than four times as long as the longest entry of a stop list is not lowered, for it can't match.

## 7. Proved and not proved

* Shown by complete comparison (before the crate came here; the word list is not kept, see PROVENANCE.md): `porter_stem(Revised)` on Porter's 23 531 words; the boundaries on all 1826 word and
  512 sentence lines of the Unicode 16.0.0 test files; NYSIIS on the eleven names of NBS table 2.4-5.
* `porter2_stem` agrees with the program snowballstemmer 3.2.1 on those 23 531 words, and on 45 000 others made to hit the rules.
* By argument above: form of Soundex codes, linear cost, the bound in `guess`.
* Not proved: that Metaphone equals the 1990 program; that MySQL's own SOUNDEX equals `MySql`; anything about how
  good the syllable estimate or a language guess is.
