//! Fixed values from the independent check (PROVENANCE.md): a second program, mpmath with
//! 40 digits for the readability values.
mod common;
use common::*;
use MetaphoneRules::*;
use SoundexVariant::*;

fn rows(s: &str) -> impl Iterator<Item = Vec<&str>> {
    s.lines().filter(|l| !l.starts_with('#')).map(|l| l.split('\t').collect())
}

#[test]
fn codes() {
    let mut n = 0;
    for r in rows(include_str!("data/codes.tsv")) {
        let w = r[0];
        let got = [
            fold(w),
            porter_stem(w, PorterRules::Original),
            porter_stem(w, PorterRules::Revised),
            porter_stem(w, PorterRules::Literal),
            porter2_stem(w),
            soundex(w, American),
            soundex(w, Simplified),
            soundex(w, MySql),
            nysiis(w, None),
            nysiis(w, Some(6)),
            metaphone(w, Philips, None),
            metaphone(w, SilentGh, None),
            metaphone(w, Philips, Some(4)),
            cologne(w),
            match_rating_codex(w),
            syllables(w).map(|n| n.to_string()),
        ];
        for (k, g) in got.iter().enumerate() {
            assert_eq!(g.as_deref(), Ok(r[k + 1]), "{w}, column {}", k + 1);
        }
        n += 1;
    }
    assert_eq!(n, 1279);
}

#[test]
fn compare() {
    assert_eq!(rows(include_str!("data/compare.tsv")).count(), 300);
    for r in rows(include_str!("data/compare.tsv")) {
        let got = match match_rating_compare(r[0], r[1]).unwrap() {
            None => vec!["none".to_string()],
            Some(m) => vec![m.rating.to_string(), m.minimum.to_string(), m.matched.to_string()],
        };
        assert_eq!(got, r[2..], "{r:?}");
        assert_eq!(match_rating_compare(r[0], r[1]), match_rating_compare(r[1], r[0]));
    }
}

#[test]
fn counts_formulas_and_abbreviations() {
    let abbr = abbreviations(["Dr.", "e.g", "etc", "No"]).unwrap();
    assert_eq!(rows(include_str!("data/counts.tsv")).count(), 36);
    for r in rows(include_str!("data/counts.tsv")) {
        let t = &r[0].replace("\\n", "\n");
        let c = text_counts(t, &abbr).unwrap();
        let counts = [
            c.words,
            c.sentences,
            c.letters,
            c.characters,
            c.syllables,
            c.polysyllables,
            c.complex_words,
        ];
        assert_eq!(counts.map(|x| x.to_string()), r[1..8], "{t}");
        let values = [
            c.flesch_reading_ease(),
            c.flesch_kincaid_grade(),
            c.gunning_fog(),
            c.smog(),
            c.coleman_liau(),
            c.automated_readability(),
        ];
        for (v, e) in values.iter().zip(&r[8..14]) {
            let (v, e): (f64, f64) = (*v.as_ref().unwrap(), e.parse().unwrap());
            assert!((v - e).abs() <= 1e-13 * 207.0, "{t}: {v} {e}");
        }
        let ends: Vec<String> = sentences(t, &abbr).unwrap().iter().map(|s| s.end.to_string()).collect();
        assert_eq!(ends.join(" "), r[14], "{t}");
    }
}

#[test]
fn line_breaks_and_joined_tokens() {
    // every line break ends a sentence, as SPEC.md warns (the values are in counts.tsv too)
    let none = Abbreviations::default();
    let wrapped = "The cat sat on the mat\nand it looked at the dog\nthat was asleep by the\ndoor of the old house\nin the quiet village street.";
    let kincaid = |t: &str| {
        let c = text_counts(t, &none).unwrap();
        (c.words, c.sentences, (c.flesch_kincaid_grade().unwrap() * 1e6).round())
    };
    assert_eq!(kincaid(wrapped), (27, 5, -809926.0));
    assert_eq!(kincaid(&wrapped.replace('\n', " ")), (27, 1, 7614074.0));
    for end in ["\r\n", "\r", "\u{85}", "\u{2028}", "\u{2029}"] {
        assert_eq!(kincaid(&wrapped.replace('\n', end)).1, 5, "{end:?}");
    }
    // one token over a sentence boundary counts for the sentence in which it starts
    let t = "\u{5e9}\u{5dc}\u{5d5}\u{5dd}.\u{5e2}\u{5d5}\u{5dc}\u{5dd}";
    assert_eq!((tokens(t).unwrap().len(), sentences(t, &none).unwrap().len()), (1, 2));
    assert_eq!(text_counts(t, &none).unwrap().sentences, 1);
}

#[test]
fn profiles() {
    assert_eq!(rows(include_str!("data/profiles.tsv")).count(), 6);
    for r in rows(include_str!("data/profiles.tsv")) {
        let p = from_text(r[0], 400).unwrap();
        assert_eq!(ranked(&p).join(" "), r[1]);
        let q = from_text(r[0], 7).unwrap();
        assert_eq!(ranked(&q), ranked(&p)[..7]);
        assert_eq!((q.len(), q.is_empty()), (7, false));
        // a ready-made list gives the same profile
        assert_eq!(from_ranked(r[1].split(' ')).unwrap(), p);
    }
}

#[test]
fn ties_of_n_grams() {
    // worked by hand: every n-gram occurs once, so only the order of code points counts, with the blank as '_' (U+005F),
    // which is after the apostrophe and before the small letters; a beginning comes before what goes on from it
    let p = from_text("a'", 100).unwrap();
    let want = ["'", "'_", "'__", "'___", "'____", "_a", "_a'", "_a'_", "_a'__", "a", "a'", "a'_", "a'__", "a'___"];
    assert_eq!(ranked(&p), want);
    // no words, no entries: an empty profile, which is no error here
    assert!(from_text("", 9).unwrap().is_empty() && from_ranked([]).unwrap().is_empty());
}

#[test]
fn distance_and_guess() {
    // worked by hand
    let p = |s: &str| from_ranked(s.split(' ')).unwrap();
    let doc = p("th ing on ed");
    let a = p("th er on le ing and"); // |0-0| + |1-4| + |2-2| + missing
    let b = p("ed on ing th"); // 3 + 1 + 1 + 3
    assert_eq!((distance(&doc, &a, 6), distance(&doc, &b, 6)), (9, 8));
    assert_eq!(distance(&doc, &a, 100), 103);
    // missing = 6, bound = 24; the lead is 1
    let g = guess(&doc, &[a.clone(), b.clone()], 0.0).unwrap();
    assert_eq!(g, Guess { ranking: vec![(1, 8), (0, 9)], decided: true });
    assert!(guess(&doc, &[a.clone(), b.clone()], 0.04).unwrap().decided); // 1 > 0.96
    assert!(!guess(&doc, &[a.clone(), b.clone()], 0.05).unwrap().decided); // 1 < 1.2
    // a tie keeps the order given and is not decided
    let g = guess(&doc, &[a.clone(), a.clone()], 0.0).unwrap();
    assert_eq!(g, Guess { ranking: vec![(0, 9), (1, 9)], decided: false });
    // one category: against the bound 24
    assert!(guess(&doc, std::slice::from_ref(&a), 0.6).unwrap().decided);
    assert!(!guess(&doc, std::slice::from_ref(&a), 0.7).unwrap().decided);
    // the document can be the longest profile: missing = 6, 0 + 6 + 2 + 6 + 3 + 6
    let g = guess(&a, std::slice::from_ref(&doc), 0.0).unwrap();
    assert_eq!(g.ranking, [(0, 21)]);
    // texts
    let en = from_text("the cat and the dog went to the house with the other things", 300).unwrap();
    let de = from_text("der hund und die katze gingen mit den anderen dingen in das haus", 300).unwrap();
    let g = guess(&from_text("the other house", 300).unwrap(), &[de, en], 0.05).unwrap();
    assert_eq!((g.ranking[0].0, g.decided), (1, true));
}

#[test]
fn tokens_and_stop_words() {
    use TokenKind::*;
    let t = "The 3a cost 3,456.78 \u{20ac}\u{2014}don\u{2019}t ask\r\nthe";
    let got: Vec<(&str, TokenKind)> = tokens(t).unwrap().iter().map(|x| (x.text(t), x.kind)).collect();
    let sp = (" ", Space);
    assert_eq!(
        got,
        [
            ("The", Word),
            sp,
            ("3a", Word),
            sp,
            ("cost", Word),
            sp,
            ("3,456.78", Number),
            sp,
            ("\u{20ac}", Punctuation),
            ("\u{2014}", Punctuation),
            ("don\u{2019}t", Word),
            sp,
            ("ask", Word),
            ("\r\n", Space),
            ("the", Word)
        ]
    );
    assert_eq!(Tokens::new(t, &mut || false).collect::<Vec<_>>(), tokens(t).unwrap());
    let left = |stop: &StopWords| -> Vec<&str> {
        remove_stop_words(t, &tokens(t).unwrap(), stop)
            .unwrap()
            .iter()
            .filter(|x| x.kind == Word)
            .map(|x| x.text(t))
            .collect()
    };
    assert_eq!(left(&stop_words(["THE", "Ask"], true).unwrap()), ["3a", "cost", "don\u{2019}t"]);
    assert_eq!(left(&stop_words(["The", "Ask"], false).unwrap()), ["3a", "cost", "don\u{2019}t", "ask", "the"]);
    let s = stop_words([" ", "3,456.78", "THE"], true).unwrap();
    assert!(s.contains("tHe", &mut || false).unwrap() && !s.contains("he", &mut || false).unwrap());
    assert!(stop_words([""], false).unwrap().contains("", &mut || false).unwrap() && !StopWords::default().contains("", &mut || false).unwrap());
    assert_eq!(remove_stop_words(t, &tokens(t).unwrap(), &s).unwrap().len(), 13);
}

#[test]
fn sentence_lookahead() {
    // SB8 looks for a lower-case letter, but not past another letter (the second program agrees)
    let none = Abbreviations::default();
    for (t, ends) in [
        ("a. \u{5d0}b", vec![3, 6]),
        ("a. Ab", vec![3, 5]),
        ("a. 1-b", vec![6]),
        ("a. 1! b", vec![3, 6, 7]),
        ("a. 1\nb", vec![3, 5, 6]),
        ("a! 1-b", vec![3, 6]),
    ] {
        let got: Vec<usize> = sentences(t, &none).unwrap().iter().map(|r| r.end).collect();
        assert_eq!(got, ends, "{t:?}");
    }
}

#[test]
fn abbreviation_piece() {
    // worked by hand from SPEC.md, section 3; the second program agrees
    let abbr = abbreviations(["Dr", "No", "1"]).unwrap();
    for (t, pieces) in [
        // the compared piece starts at the start of the sentence, not at the "2." before it
        ("2.Dr. Smith came.", vec!["2.", "Dr. Smith came."]),
        ("In 2024.No. 5 came.", vec!["In 2024.", "No. 5 came."]),
        // without a boundary inside the run, the whole run counts
        ("a.Dr. Smith came.", vec!["a.Dr. ", "Smith came."]),
        // ignored characters after the full stop do not matter, a closing bracket does
        ("1.\u{ad}Dr", vec!["1.\u{ad}Dr"]),
        ("Dr. \u{301}Smith", vec!["Dr. \u{301}Smith"]),
        ("(Dr.) Smith", vec!["(Dr.) ", "Smith"]),
        // the break after a paragraph separator stays
        ("Dr.\nSmith", vec!["Dr.\n", "Smith"]),
    ] {
        let got: Vec<&str> = sentences(t, &abbr).unwrap().into_iter().map(|r| &t[r]).collect();
        assert_eq!(got, pieces, "{t:?}");
    }
}

#[test]
fn final_sigma() {
    // lower case of the whole word (Unicode's Final_Sigma), so capitals give what small letters give
    let p = |s: &str| from_text(s, 100).unwrap();
    assert_eq!(p("ΟΔΟΣ ΤΗΣ ΕΛΛΑΔΑΣ"), p("οδος της ελλαδας"));
    assert!(ranked(&p("ΟΔΟΣ")).iter().any(|g| g == "οδος"));
    assert!(stop_words(["οδος"], true).unwrap().contains("ΟΔΟΣ", &mut || false).unwrap());
    let s = stop_words(["\u{130}\u{c9}", "ΣΑ"], true).unwrap();
    assert!(s.contains("i\u{307}\u{e9}", &mut || false).unwrap() && s.contains("σα", &mut || false).unwrap() && !s.contains("ςα", &mut || false).unwrap());
    // the Kelvin sign has 3 bytes, its lower case one
    assert!(stop_words(["kk"], true).unwrap().contains("\u{212a}\u{212a}", &mut || false).unwrap());
}

#[test]
fn token_fields() {
    let t = "\u{e9}t\u{e9} 12";
    let want = [(0, 5, TokenKind::Word), (5, 6, TokenKind::Space), (6, 8, TokenKind::Number)];
    let want = want.map(|(start, end, kind)| Token { start, end, kind });
    assert_eq!(tokens(t).unwrap(), want);
    assert_eq!(word_boundaries(t).unwrap(), [0, 5, 6, 8]);
}

#[test]
fn folding() {
    // letters outside A-Z are folded before every code, also for MySql
    assert_eq!(soundex("Pe\u{f1}a", MySql).unwrap(), "P500");
    assert_eq!(fold("Stra\u{df}e \u{c6}\u{152}-\u{1e9e} \u{1e3}\u{1d5}\u{212b}3").unwrap(), "strasseaeoessaeua");
    assert_eq!(fold("e\u{301}\u{f8}\u{142}\u{fb01}\u{3b1}\u{ff41}'").unwrap(), "e");
    assert_eq!(fold_keep_apostrophe("O\u{2019}N\u{2018}\u{201b}'x").unwrap(), "o'n'''x");
}

#[test]
fn rarely_met_rules() {
    // worked by hand from the rules in SPEC.md; the second program agrees
    // NYSIIS, table 2.4-6: the name is changed in place and the scan goes on by one letter, so SCH becomes SSS, and its
    // last S with the CH behind it is SCH again
    for (w, s) in [
        ("Fischchen", "FASAN"),
        ("Tischchen", "TASAN"),
        ("Bischchen", "BASAN"),
        ("aschch", "A"),
        ("Fischer", "FASAR"),
        ("schchch", "S"),
        ("Asphalt", "ASFALT"),
    ] {
        assert_eq!(nysiis(w, None).unwrap(), s, "{w}");
    }
    // Cologne: X is 8, not 48, after C; SCX is 888
    assert_eq!(["scxa", "axa", "qx"].map(|w| cologne(w).unwrap()), ["8", "048", "48"]);
    // Porter2: each of the nine beginnings sets R1; without it the word gets the stem in the third column
    // (snowballstemmer 3.2.1 agrees with the second)
    for (w, s, without) in [
        ("generate", "generat", "gener"),
        ("communism", "communism", "commun"),
        ("arsenal", "arsenal", "arsen"),
        ("pasting", "paste", "past"),
        ("universal", "universal", "univers"),
        ("lateral", "lateral", "later"),
        ("emergent", "emergent", "emerg"),
        ("organic", "organic", "organ"),
        ("internal", "internal", "intern"),
    ] {
        assert_eq!(porter2_stem(w).unwrap(), s, "{w}, not {without}");
    }
    // Porter2, step 2: -li goes after each of the letters c d e g h k m n r t, and after no other (snowballstemmer agrees)
    for (w, s) in [
        ("publicly", "public"),
        ("rapidly", "rapid"),
        ("entirely", "entir"),
        ("strongly", "strong"),
        ("thoroughly", "thorough"),
        ("bleakly", "bleak"),
        ("uniformly", "uniform"),
        ("openly", "open"),
        ("eagerly", "eager"),
        ("secretly", "secret"),
        ("deeply", "deepli"),
    ] {
        assert_eq!(porter2_stem(w).unwrap(), s, "{w}");
    }
    assert_eq!(metaphone("Thompson", SilentGh, Some(2)).unwrap(), "0M");
    // numeric characters that are not the digits 0 to 9: superscript two, one half, Arabic five
    let t = "\u{b2} \u{bd} \u{665}";
    let kinds: Vec<TokenKind> = tokens(t).unwrap().iter().map(|t| t.kind).collect();
    let (n, sp) = (TokenKind::Number, TokenKind::Space);
    assert_eq!(kinds, [n, sp, n, sp, n]);
}

/// The definition itself, with one table of all n-grams.
fn profile_by_table(t: &str, size: usize) -> Vec<String> {
    let mut counts = std::collections::HashMap::new();
    let t = t.replace('\u{2019}', "'");
    for token in t.split(|c: char| !(c.is_alphabetic() || c == '\'')).filter(|t| t.chars().any(|c| c != '\'')) {
        let padded: Vec<char> = format!("_{}____", token.to_lowercase()).chars().collect();
        for i in 0..padded.len() - 4 {
            for n in 1..=5 {
                if (i, n) != (0, 1) {
                    *counts.entry(padded[i..i + n].iter().collect::<String>()).or_insert(0u64) += 1;
                }
            }
        }
    }
    let mut all: Vec<_> = counts.into_iter().collect();
    all.sort_by(|a, b| b.1.cmp(&a.1).then(a.0.chars().cmp(b.0.chars())));
    all.into_iter().take(size).map(|e| e.0).collect()
}

#[test]
fn profiles_sorted_in_pieces() {
    // more windows than are sorted at once (2^16), so that runs of them are joined; and few and many n-grams asked for
    let mut x = 1u32;
    let mut next = |n: u32| {
        x = x.wrapping_mul(1664525).wrapping_add(1013904223);
        (x >> 16) % n
    };
    let set: Vec<char> = "etaoinshrdlucmfwypv'\u{2019}\u{3a3}\u{3b1}\u{130}\u{4e2d}E,_1 ".chars().collect();
    for (chars, letters) in [(3000, 30), (70_000, 30), (160_000, 4), (160_000, 27)] {
        let t: String = (0..chars).map(|_| if next(6) == 0 { ' ' } else { set[next(letters) as usize] }).collect();
        for size in [1, 300, 70_000, usize::MAX] {
            let got = ranked(&from_text(&t, size).unwrap());
            assert!(got == profile_by_table(&t, size), "{chars} {letters} {size}");
        }
    }
}
