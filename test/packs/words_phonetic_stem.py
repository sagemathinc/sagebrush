# Stems, phonetic codes, words and sentences, readability and language profiles (engine/algo-words-phonetic-stem).
# words_phonetic_stem.expected is what other programs give: NLTK 3.10.4 and snowballstemmer 3.2.1 (stems), jellyfish 1.3.0
# (American Soundex), and for the rest a second program written from SPEC.md in Python, with the property files of Unicode 16.0.0.
import random, zlib
from _packs.words_phonetic_stem import *

r = random.Random(1)
def digest(x):
    s = repr(x).encode("utf-8", "surrogatepass")
    return f"{len(s)}:{zlib.crc32(s):08x}"
def raises(f):
    try:
        f()
    except (TypeError, ValueError) as e:
        return f"{type(e).__name__}: {e}"

# first, while no larger call has left its memory: one n-gram more than the lists in the kernel have room for before they double,
# so that it needs nearly all that its formula says
many = [chr(0x4e00 + i % 5000) + chr(0x4e00 + i // 5000) for i in range(2**17 + 1)]
print("memory", tuple(guess_language(many, {"a": many[:1], "b": many[1:3]})))

# words: made of what the rules look at
start = "sch ph kn wh wr gn pn ae x mac pf y gener commun arsen past univers later emerg organ inter".split() + [""] * 9
end = "s es ed ing ly ational tional izer ization iveness fulness biliti logi bli ement ment ion e l ss ies eed eedly ingly".split() + [""] * 9
words = [r.choice(start) + "".join(r.choice("aeiouhwgcstdnrlmpbk") for _ in range(r.randrange(8))) + r.choice(end) for _ in range(1500)]
odd = ["", "Straße", "Ǽgir-Œuvre", "naïve e\u0301", "O’Neil's", "Peña", "don't", "ﬁ 12", "Привет", "two words", "run\nning", "\n", "a\ud800b", "Fischchen", "Köhler-Jäger", "Tymczak", "Ashcraft"]
for name in ("porter2", "porter", "porter-literal"):
    print(name, digest(stem(words, name)), stem(words[:6], name))
print("porter-original", digest(stem(words, "porter-original")), stem(["possibly", "as", "analogies"], "porter-original"), stem("as", "porter-literal"))
print("fold", digest(fold(words)), fold(odd), fold("O’Neil's", keep_apostrophe=True), stem(odd))
for name in ("american", "simplified", "mysql"):
    print(name, digest(soundex(words, name)), soundex(odd, name))
for f in (nysiis, lambda w: nysiis(w, 6), metaphone, lambda w: metaphone(w, 4), lambda w: metaphone(w, rules="silent-gh"), cologne, match_rating_codex, syllables):
    print(digest(f(words)), f(odd))
print(digest([m and tuple(m) for m in match_rating_compare(words[:750], words[750:])]), [m and tuple(m) for m in match_rating_compare(["Meyer", "Karsten", "", "Al"], ["Maier", "Carstens", "a", "Bartholomew"])])
# one word and a list, any iterable; a word longer than the old limit of 2^20 bytes
print(stem("berries"), stem(("berries", "pies")), stem(w for w in ["berries"]), stem([]), soundex(""), len(soundex("lm" * 600000, "mysql")))

# texts: every kind of boundary, characters of four bytes and a lone surrogate, in places counted in characters
pieces = ["Dr.", "Dr. ", "e.g. ", "etc.", "Smith ", "said", " ", "  ", "3.5", "1,000", "it's", "A", "b.", "x\u0301.", "\n", "\r\n", "\u2029", "(yes.) ", "Why? ", "no! ",
          "שלום", "\"", "カタ", "😀", "👩\u200d💻", "🇩🇪🇫", "\ud800", "_", "don’t ", "中文。", "\u00ad", "ΟΔΟΣ ", "THE ", "the ", "understanding ", "families "]
texts = ["".join(r.choice(pieces) for _ in range(r.randrange(30))) for _ in range(200)]
known = ["Dr", "e.g.", "etc", "Dr"]
print("tokens", digest([[tuple(t) for t in tokens(t)] for t in texts]), [tuple(t) for t in tokens("😀 The 3a cost 3,456.78 €.")])
stops = ["the", "SMITH", "οδος", " ", "3.5", "a\nb"]
print("stop words", digest([[tuple(t) for t in remove_stop_words(t, stops)] for t in texts]), [t.text for t in remove_stop_words("The the ΟΔΟΣ x", stops)], [t.text for t in remove_stop_words("The the ΟΔΟΣ x", stops, ignore_case=False)])
print("sentences", digest([sentences(t) for t in texts]), digest([sentences(t, known) for t in texts]), sentences("😀 Dr. Smith came. He left.\nOne line", known), sentences(""))
prose = [" ".join(r.choice("Dr. e.g. Smith said yes. Why? 3.5 it's understanding families completed 1918 hyphen-ated naïve tables Привет generalizations".split()) for _ in range(r.randrange(1, 25))) for _ in range(100)]
print("counts", digest([tuple(text_counts(t, known)) for t in prose]), tuple(text_counts("")))
print("readability", digest([[round(x, 9) for x in readability(t + " one", known)] for t in prose]), [round(x, 9) for x in readability("A small boat lay near the old pier. Understanding generalizations completed.")])

# profiles
long = " ".join(r.choice(["the", "cat's", "ΟΔΟΣ", "hund", "’tis", "İstanbul", "x1y"]) + "".join(r.choice("etaoins") for _ in range(r.randrange(7))) for _ in range(14000))
print("profile", [digest(ngram_profile(long, n)) for n in (1, 300, 10**6, 10**30)], digest([ngram_profile(t) for t in texts + prose]), ngram_profile("the cat, the dog", 12), ngram_profile("1 ' ''"))
some = [ngram_profile(t + " a", 60) for t in prose]
print("guess", digest([tuple(guess_language(some[i], {"x": some[i + 1], "y": some[i + 2], "z": some[i + 3][:20]}, m)) for i in range(60) for m in (0, 1 / 64)]))
print(tuple(guess_language(["th", "ing", "on", "ed"], {"a": ["th", "er", "on", "le", "ing", "and"], "b": ["ed", "on", "ing", "th"]}, 0.04)), profile_distance(["th", "x"], ["y", "th"], 9))

# what is refused, in words
for f in (lambda: stem(["a", None]), lambda: stem(b"a"), lambda: stem("a", "lancaster"), lambda: nysiis("a", 0), lambda: metaphone("a", 2.5), lambda: match_rating_compare(["a"], []), lambda: tokens(["a"]),
          lambda: remove_stop_words("a", "the"), lambda: sentences("a", ["b c"]), lambda: sentences("a", ["b\nc"]), lambda: sentences("a", "Dr"), lambda: readability("!"), lambda: ngram_profile("a", 0),
          lambda: guess_language([], {"x": ["a"]}), lambda: guess_language(["a"], {}), lambda: guess_language(["a", "a"], {"x": ["a"]}), lambda: guess_language(["a"], {"x": ["abcdef"]}), lambda: guess_language(["a"], {"x": ["a"]}, 1.5)):
    print(raises(f))
