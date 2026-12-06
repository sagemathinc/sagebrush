"""Unicode 16 string casing and predicates, compared with CPython 3.14."""

def row(name, value):
    print(name, ascii(value))


row("B73-1", ("ß".title(), "⁰".isdigit(), "四".isnumeric(), "Ⅻ".isupper()))

row("B87-5-full-title", ("ß".title(), "ß".capitalize(), "ﬃ".title(), "ᾀ".title()))
row("B87-5-titlecase-digraph", ("ǳ".title(), "ǅ".capitalize(), "ǅ".upper(), "ǅ".lower()))
row("B87-5-astral-first", ("\U00010428abc".capitalize(), "\U00010428ABC".title()))
row("B87-5-empty", ("".upper(), "".lower(), "".capitalize(), "".title(), "".swapcase()))

row("B87-6-final-sigma", ("aΣ".swapcase(), "AΣ".capitalize(), "AΣ".title(), "AΣ".lower()))
row("B87-6-nonfinal-sigma", ("aΣa".swapcase(), "AΣA".capitalize(), "AΣA".title(), "AΣA".lower()))
row("B87-6-case-ignorable", ("AΣ\u0345".lower(), "AΣ\u0345B".lower(), "\u0345Σ".lower(),
                            "A\u0345Σ".swapcase(), "AΣ'A".lower(), "AΣ Α".lower()))
row("B87-6-astral-context", ("\U00010400Σ".swapcase(), "AΣ\U00010400".capitalize()))
row("B87-6-original-context", ("AΣ\u0345Σ".title(), "1Σ".capitalize(), "\u01c5Σ".swapcase()))
row("B87-6-long-context", (("AΣ" + "\u0301" * 8193).lower()[:2],
                          ("AΣ" + "\u0301" * 8193 + "A").lower()[:2]))

row("B87-7-derived-case", ("Ⅰ".isupper(), "ⅰ".islower(), "\u0345".islower(), "ʰ".islower(),
                          "ʰ".swapcase(), "Ⅰⅰ".istitle()))
row("B87-7-title-boundaries", ("一".istitle(), "A一b".title(), "A一b".istitle(), "A一B".istitle(),
                              "aⅰb".title(), "A\u0301B".istitle()))
row("B87-7-titlecase-letter", ("ǅ".swapcase(), "Aǅ".isupper(), "aǅ".islower(), "ǅa".istitle(),
                               "ǅǅ".istitle(), "ǅ".istitle()))
row("B87-7-empty-and-uncased", ("".isupper(), "".islower(), "".istitle(), "1".istitle(),
                              "!".isupper(), "!".islower(), "".isprintable()))

row("B87-8-digits", [(c.isdecimal(), c.isdigit(), c.isnumeric(), c.isalnum())
                    for c in ("⁰", "፩", "₉", "٢", "\U0001f100", "①", "⑩", "½", "", "0a")])
row("B87-9-ideographs", [(c.isalpha(), c.isnumeric(), c.isalnum()) for c in
                        ("一", "四", "壱", "\U00020001", "一½", "一A", "汉", "零", "A⁰", "A!", "")])
row("B87-10-xid", [s.isidentifier() for s in ("℘", "a·", "·a", "ͺ", "_", "_٢", "٢_",
                                           "a\u200d", "a\u0345", "a\n", "\U00010428", "", "a·x")])

row("B87-11-unicode-17-letters", [(s.isalpha(), s.isalnum(), s.isidentifier(), s.isprintable(), repr(s))
                                for s in ("\u088f", "\U0001e6c0", "\U000323b0", "a\u088f")])
row("B87-11-unicode-17-casing", ("꟎".lower(), "꟏".upper(), "ꟓ".upper(), "ꟕ".title(), "꟏".islower(),
                                "A꟎b".title(), "AΣ\u1acf".lower(), "ʕ".islower(), "ʕΣ".lower()))
row("B87-11-unicode-17-digit", ("\U00011de0".isdecimal(), "\U00011de0".isdigit(),
                               "\U00011de0".isnumeric(), "\U00011de0".isalnum()))
row("B87-11-printability", [(s.isprintable(), repr(s)) for s in (" ", "\u00a0", "\ufeff", "\ud800", "\udfff",
                                                               "\x00", "\u0378", "\U0001faea", "😀")])
row("B87-11-unicode-16-control", ("\U00010d50".isupper(), "\U00010d50".lower(), "\U00010d70".upper(),
                                "\U00011bf0".isdecimal(), "\U00011bc0".isalpha()))

row("B87-11-unicode-16-supplements", ("\U00011bc0".isidentifier(), "a\u0897".isidentifier(),
                                    "\U00011bf0".isnumeric(), "AΣ\u0897B".lower(),
                                    repr("\U0001fae9"), "AΣ\U0001171eB".lower()))

class Text(str):
    def upper(self):
        return "override"


s = Text("ß")
row("str-subclass", (s.upper(), str.upper(s), str.title(s), type(s.capitalize()).__name__, s.islower()))
row("surrogate-seams", ("\ud800Σ\udfff".lower(), "\ud800ß\udfff".title(),
                        "\ud800".isidentifier(), "\ud800a".swapcase()))

for check in (lambda: str.isalpha(1), lambda: "abc".title(None), lambda: str.swapcase()):
    try:
        check()
    except Exception as error:
        print("argument-error", type(error).__name__)
    else:
        print("argument-error", "returned")

# whole strings the host maps at once, and strings with a character it doesn't (both paths)
for text in ("éa一Ⅰ", "ÉA一ⅰ", "ßéa", "ΑΣ ΑΣΑ", "ǆa", "ǅÉ", "ﬀé", "aͅ", "İé", "\U0001e922é", "ΣΑ", "aΣ!", "ŉé"):
    row("host-paths", (text.upper(), text.lower(), text.capitalize(), (text * 3).capitalize(), (text * 3).lower()))

# a sigma checked in place in the host's result: after U+0130, whose lowercase is longer, after the first
# character capitalize maps itself, and next to characters whose case the host may not know
row("sigma-in-place", ("İAΣ".lower(), "AİΣ b".lower(), "İΣ".capitalize(), "İΣΣa".capitalize(),
                       "Aİ\u0345Σ".lower(), ("İ" * 3 + "ΣaΣ ʕΣ Σ").lower(), "ΣΣ".capitalize(),
                       "x\U00010400Σ".lower(), "aΣ\u0897".lower(), ("AΣ" + "\u4e00" * 5).capitalize(),
                       "\U00010d50Σ".lower(), "\ua7ceΣ".lower(), "A\u1acfΣ".capitalize(), "İσΣʕ".lower(),
                       "İσΣʕ".capitalize(), "1İσΣʕ".capitalize(), "1aΣ".capitalize()))

# capitalize lowercases only the tail with the host, in the whole string's sigma context: a first character whose
# lowercase or title mapping is longer, one that maps to itself, and a tail the host leaves unchanged
row("capitalize-tail", (("İ" + "a" * 5).capitalize(), "ΐİΣ".capitalize(), "ǆΑΣ".capitalize(), "一ΑΣ b".capitalize(),
                        "1ΑΣ".capitalize(), "aİΣ".capitalize(), "ﬃΣ a".capitalize(), "一abc".capitalize(),
                        "İ一一".capitalize(), "ΣΣ ".capitalize(), "İΣ一".capitalize(), "A'Σ!".capitalize(),
                        "A'Σ Σ".capitalize(), "A'ΣaΣ".capitalize()))
