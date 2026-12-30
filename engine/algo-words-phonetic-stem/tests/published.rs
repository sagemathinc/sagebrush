//! The Unicode test files, examples printed in the sources named at each test, and examples of our own worked out by hand.
mod common;
use common::*;
use SoundexVariant::*;

fn lines(s: &str) -> Vec<&str> {
    s.lines().collect()
}

/// Own words for the rules of Porter's paper, step by step, worked out by hand.
#[test]
fn porter_by_hand() {
    for (w, s) in [
        ("dresses", "dress"),
        ("berries", "berri"),
        ("dies", "di"),
        ("glass", "glass"),
        ("lamps", "lamp"),
        ("need", "need"),
        ("guaranteed", "guarante"),
        ("painted", "paint"),
        ("shed", "shed"),
        ("cleaning", "clean"),
        ("king", "king"),
        ("running", "run"),
        ("selling", "sell"),
        ("passing", "pass"),
        ("buzzed", "buzz"),
        ("mailing", "mail"),
        ("baking", "bake"),
        ("windy", "windi"),
        ("fly", "fly"),
        ("educational", "educ"),
        ("organizations", "organ"),
        ("calculators", "calcul"),
        ("announcement", "announc"),
        ("climate", "climat"),
        ("late", "late"),
        ("goose", "goos"),
        ("enroll", "enrol"),
        ("tall", "tall"),
    ] {
        assert_eq!(porter_stem(w, PorterRules::Original).unwrap(), s, "{w}");
    }
    assert_eq!(porter_stem("terribly", PorterRules::Original).unwrap(), "terribli");
    assert_eq!(porter_stem("is", PorterRules::Original).unwrap(), "is");
    assert_eq!(porter_stem("is", PorterRules::Literal).unwrap(), "i");
}

/// The page of the English stemmer, snowballstem.org (BSD 3-Clause, LICENSE-SNOWBALL.txt).
#[test]
fn snowball_page_examples() {
    for (w, s) in [
        ("consistory", "consistori"),
        ("conspicuously", "conspicu"),
        ("knackeries", "knackeri"),
        ("knightly", "knight"),
        ("ties", "tie"),
        ("cries", "cri"),
        ("gas", "gas"),
        ("kiwis", "kiwi"),
        ("dying", "die"),
        ("generically", "generic"),
        ("generously", "generous"),
        ("evening", "evening"),
        ("skis", "ski"),
    ] {
        assert_eq!(porter2_stem(w).unwrap(), s, "{w}");
    }
}

/// The page of the US National Archives, and names coded by hand.
#[test]
fn soundex_archives() {
    for (w, s) in [
        ("Washington", "W252"),
        ("Lee", "L000"),
        ("Gutierrez", "G362"),
        ("Pfister", "P236"),
        ("Jackson", "J250"),
        ("Tymczak", "T522"),
        ("VanDeusen", "V532"),
        ("Deusen", "D250"),
        ("Ashcraft", "A261"),
        ("Robert", "R163"),
        ("Rupert", "R163"),
        ("Honeyman", "H555"),
    ] {
        assert_eq!(soundex(w, American).unwrap(), s, "{w}");
    }
    assert_eq!(soundex("Ashcraft", Simplified).unwrap(), "A226");
    assert_eq!(soundex("Tymczak", Simplified).unwrap(), "T522");
    // by hand: the vowels go first, then the repeated digits, and nothing is cut off
    assert_eq!(soundex("Cooking", MySql).unwrap(), "C520");
    assert_eq!(soundex("Titanium", MySql).unwrap(), "T500");
    assert_eq!(soundex("Titanium", American).unwrap(), "T355");
    assert_eq!(soundex("Architecture", MySql).unwrap(), "A623236");
}

/// NBS Special Publication 500-2, tables 2.4-5 and 2.4-6 (US government).
#[test]
fn nysiis_nbs_table() {
    for (w, s) in [
        ("WORTHY", "WARTY"),
        ("KUHNS", "CAN"),
        ("REITZ", "RAT"),
        ("TU", "T"),
        ("OGATA", "OGAT"),
        ("WHELCHEL", "WALCAL"),
        ("MONTGOMERY", "MANTGANARY"),
        ("REVENTLOW", "RAFANTL"),
        ("RISQUE", "RASG"),
        ("COSTALES", "CASTAL"),
        ("TREFFTZS", "TRAFT"),
    ] {
        assert_eq!(nysiis(w, None).unwrap(), s, "{w}");
        assert_eq!(nysiis(w, Some(6)).unwrap(), s[..s.len().min(6)], "{w}");
    }
}

/// Own names, worked out by hand from the rules.
#[test]
fn cologne_and_match_rating() {
    assert_eq!(cologne("Schornsteinfeger").unwrap(), "876826347");
    assert_eq!(cologne("Österreich").unwrap(), "08274");
    assert_eq!(cologne("Philipp Axt").unwrap(), "351482");
    assert_eq!(cologne("Jürgen").unwrap(), "0746");
    assert_eq!(match_rating_codex("Elisabeth").unwrap(), "ELSBTH");
    assert_eq!(match_rating_codex("Bartholomew").unwrap(), "BRTLMW");
    let r = |rating, minimum| Some(MatchRating { rating, minimum, matched: true });
    assert_eq!(match_rating_compare("Meyer", "Maier").unwrap(), r(5, 4));
    assert_eq!(match_rating_compare("Karsten", "Carstens").unwrap(), r(4, 3));
    assert_eq!(match_rating_compare("Nielsen", "Nilsson").unwrap(), r(6, 3));
    // NBS SP 500-2, page 17
    assert_eq!(match_rating_compare("Rodgers", "Rogers").unwrap().map(|m| m.rating), Some(5));
    assert!(match_rating_compare("Kant", "Knuth").unwrap().is_some_and(|m| m.matched));
}

/// Lines "÷ 0061 × 0308 ÷": the text and the byte offsets of its boundaries.
fn break_test(line: &str) -> (String, Vec<usize>) {
    let (mut s, mut b) = (String::new(), Vec::new());
    for t in line.split_whitespace() {
        match t {
            "÷" => b.push(s.len()),
            "×" => {}
            h => s.push(char::from_u32(u32::from_str_radix(h, 16).unwrap()).unwrap()),
        }
    }
    (s, b)
}

#[test]
fn unicode_word_break_test() {
    let l = lines(include_str!("data/WordBreakTest.txt"));
    assert_eq!(l.len(), 1826);
    for line in l {
        let (s, b) = break_test(line);
        assert_eq!(word_boundaries(&s).unwrap(), b, "{line}");
    }
}

#[test]
fn unicode_sentence_break_test() {
    let l = lines(include_str!("data/SentenceBreakTest.txt"));
    assert_eq!(l.len(), 512);
    for line in l {
        let (s, b) = break_test(line);
        let mut got = vec![0];
        got.extend(sentences(&s, &Abbreviations::default()).unwrap().iter().map(|r| r.end));
        assert_eq!(got, b, "{line}");
    }
}

#[test]
fn readability_by_hand() {
    let c = |words, sentences, letters, syllables| TextCounts {
        words,
        sentences,
        letters,
        characters: letters,
        syllables,
        ..TextCounts::default()
    };
    // own counts, by hand: 0.0588 * 500 - 0.296 * 5 - 15.8, and 206.835 - 1.015 * 20 - 84.6 * 1.5
    assert!((c(80, 4, 400, 0).coleman_liau().unwrap() - 12.12).abs() < 1e-9);
    assert!((c(20, 1, 0, 30).flesch_reading_ease().unwrap() - 59.635).abs() < 1e-9);
    let boat = text_counts("A small boat lay near the old pier.", &Abbreviations::default()).unwrap();
    assert_eq!((boat.words, boat.sentences, boat.syllables), (8, 1, 8));
    assert!((boat.flesch_reading_ease().unwrap() - 114.115).abs() < 1e-9);
}

/// The example of Cavnar and Trenkle, section 3.
#[test]
fn cavnar_trenkle_example() {
    let p = from_text("TEXT", 300).unwrap();
    let r = ranked(&p);
    for g in ["_t", "te", "ex", "xt", "t_", "_te", "tex", "ext", "xt_", "t__", "_tex", "text", "ext_", "xt__", "t___"] {
        assert!(r.iter().any(|x| x == g), "{g}");
    }
}
