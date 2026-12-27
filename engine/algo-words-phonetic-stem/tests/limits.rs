//! Errors, limits, and strange input.
mod common;
use common::*;

type Code = fn(&str) -> Result<String, Error>;
const CODES: [Code; 15] = [
    fold,
    fold_keep_apostrophe,
    |w| porter_stem(w, PorterRules::Original),
    |w| porter_stem(w, PorterRules::Revised),
    |w| porter_stem(w, PorterRules::Literal),
    porter2_stem,
    |w| soundex(w, SoundexVariant::American),
    |w| soundex(w, SoundexVariant::Simplified),
    |w| soundex(w, SoundexVariant::MySql),
    |w| nysiis(w, None),
    |w| metaphone(w, MetaphoneRules::Philips, None),
    |w| metaphone(w, MetaphoneRules::SilentGh, None),
    cologne,
    match_rating_codex,
    |w| syllables(w).map(|n| n.to_string()),
];

#[test]
fn no_limits_of_length() {
    // what used to be refused: a word above 2^20 bytes, a profile of more than 2^22 bytes or 100 000 n-grams
    let n = (1 << 20) + 6;
    let long = "a".repeat(n);
    assert_eq!(fold(&long).unwrap(), long);
    assert_eq!(porter2_stem(&(long.clone() + "bing")).unwrap(), long.clone() + "b");
    assert_eq!(porter_stem(&"ab".repeat(n), PorterRules::Original).unwrap().len(), 2 * n);
    assert_eq!(nysiis(&"ab".repeat(n), None).unwrap().len(), 2 * n);
    assert_eq!(metaphone(&"xa".repeat(n), MetaphoneRules::Philips, None).unwrap().len(), 2 * n - 1);
    assert_eq!(cologne(&"ax".repeat(n)).unwrap().len(), 2 * n + 1);
    assert_eq!(soundex(&"lm".repeat(n), SoundexVariant::MySql).unwrap().len(), 2 * n);
    assert_eq!(match_rating_codex(&"lm".repeat(n)).unwrap(), "LMLMLM");
    assert_eq!(syllables(&"ab".repeat(n)).unwrap(), n);
    let c = text_counts(&format!("a{}", "\u{e9}b".repeat(1 << 19)), &Abbreviations::default()).unwrap();
    assert_eq!((c.words, c.letters, c.syllables), (1, 1048577, 524288));
    let many: Vec<String> = (0..100_001).map(|i| format!("{i:x}")).collect();
    assert_eq!(from_ranked(many.iter().map(|s| s.as_str())).unwrap().len(), 100_001);
    assert_eq!(from_text(&"ab ".repeat(1 << 21), usize::MAX).unwrap().len(), 14);
}

#[test]
fn bad_parameters() {
    let bad = |e: Option<Error>| matches!(e, Some(Error::BadParameter(_)));
    assert!(bad(nysiis("a", Some(0)).err()));
    assert!(bad(metaphone("a", MetaphoneRules::Philips, Some(0)).err()));
    assert!(bad(from_text("a", 0).err()));
    for l in [vec![""], vec!["abcdef"], vec!["a", "b", "a"], vec!["a\0"]] {
        assert!(bad(from_ranked(l).err()));
    }
    for l in ["", "...", "a b", "a-b"] {
        assert!(bad(abbreviations([l]).err()));
    }
    let p = from_text("a", 9).unwrap();
    let empty = from_text("1 ' ''", 9).unwrap();
    assert!(empty.is_empty());
    for m in [-1e-9, 1.0001, f64::NAN, f64::INFINITY] {
        assert!(bad(guess(&p, std::slice::from_ref(&p), m).err()));
    }
    assert!(bad(guess(&p, &[], 0.0).err()));
    assert_eq!(guess(&empty, std::slice::from_ref(&p), 0.0), Err(Error::EmptyProfile));
    // an empty category is only far away
    let g = guess(&p, &[empty, p.clone()], 1.0).unwrap();
    assert_eq!((g.ranking[0], g.decided), ((1, 0), false));

    let off = |start, end| Token { start, end, kind: TokenKind::Word };
    for t in [off(0, 9), off(1, 2), off(2, 1)] {
        assert!(bad(remove_stop_words("\u{e9}a", &[t], &StopWords::default()).err()));
        assert_eq!(t.text("\u{e9}"), "");
    }
    let none = TextCounts::default();
    assert_eq!(none.flesch_reading_ease(), Err(Error::NoSentences));
    assert_eq!(none.flesch_kincaid_grade(), Err(Error::NoSentences));
    assert_eq!(none.gunning_fog(), Err(Error::NoSentences));
    assert_eq!(none.smog(), Err(Error::NoSentences));
    assert_eq!(none.coleman_liau(), Err(Error::NoWords));
    assert_eq!(none.automated_readability(), Err(Error::NoWords));
}

#[test]
fn error_texts() {
    let p = from_ranked(["a"]).unwrap();
    let off = Token { start: 0, end: 9, kind: TokenKind::Word };
    let got = [
        nysiis("a", Some(0)).err(),
        metaphone("a", MetaphoneRules::SilentGh, Some(0)).err(),
        from_text("a", 0).err(),
        from_ranked(["a\0"]).err(),
        from_ranked(["a", "a"]).err(),
        guess(&p, std::slice::from_ref(&p), 2.0).err(),
        guess(&p, &[], 0.0).err(),
        abbreviations(["a b"]).err(),
        remove_stop_words("a", &[off], &StopWords::default()).err(),
        TextCounts::default().coleman_liau().err(),
        TextCounts::default().smog().err(),
        Some(Error::EmptyProfile),
        Some(Error::Cancelled),
    ];
    let want = [
        "max_len must be at least 1",
        "max_len must be at least 1",
        "the profile size must be at least 1",
        "an n-gram must have 1 to 5 characters, none of them NUL",
        "an n-gram occurs twice in the profile",
        "the margin must be 0 to 1",
        "at least one category is needed",
        "an abbreviation must consist of letters, digits and full stops",
        "a token does not lie in the text",
        "the text has no words",
        "the text has no sentences",
        "the profile has no n-grams",
        "cancelled",
    ];
    assert_eq!(got.map(|e| e.unwrap().to_string()), want);
}

#[test]
fn empty_input() {
    for w in ["", "123", "\u{301}", "\u{416}"] {
        for (i, f) in CODES.iter().enumerate() {
            assert_eq!(f(w).unwrap(), if i == 14 { "0" } else { "" });
        }
        assert_eq!(match_rating_compare(w, "a"), Ok(None));
    }
    assert!(word_boundaries("").unwrap().is_empty() && tokens("").unwrap().is_empty());
    assert!(sentences("", &Abbreviations::default()).unwrap().is_empty());
    assert_eq!(text_counts("", &Abbreviations::default()), Ok(TextCounts::default()));
}

#[test]
fn random_input() {
    let mut x = 88172645463325252u64;
    let mut next = |n: usize| {
        x ^= x << 13;
        x ^= x >> 7;
        x ^= x << 17;
        (x >> 11) as usize % n
    };
    let set: Vec<char> = "aeiouyhwgcsknptdxzYEsdl'\u{2019}\u{df}\u{e9}1 .,\n\r\u{301}\u{200d}\u{5d0}\"\u{1f1e6}\u{1f600}\u{2029}_\0"
        .chars()
        .collect();
    let abbr = abbreviations(["a", "e.e"]).unwrap();
    for _ in 0..20000 {
        let s: String = (0..next(12))
            .map(|_| match next(9) {
                0 => char::from_u32(next(0x11_0000) as u32).unwrap_or('q'),
                _ => set[next(set.len())],
            })
            .collect();
        for f in CODES {
            f(&s).unwrap();
        }
        let c = soundex(&s, SoundexVariant::American).unwrap();
        assert!(c.is_empty() || (c.len() == 4 && c.as_bytes()[0].is_ascii_uppercase()));
        assert!(c.bytes().skip(1).all(|b| (b'0'..=b'6').contains(&b)));
        let t = tokens(&s).unwrap();
        assert_eq!(t.iter().map(|t| t.text(&s)).collect::<String>(), s);
        assert!(t.iter().all(|t| t.start < t.end));
        let p: String = sentences(&s, &abbr).unwrap().into_iter().map(|r| &s[r]).collect();
        assert_eq!(p, s);
        text_counts(&s, &abbr).unwrap();
        let p = from_text(&s, 50).unwrap();
        assert_eq!(distance(&p, &p, 50), 0);
    }
}
