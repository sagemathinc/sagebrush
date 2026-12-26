//! Published values: the Unicode test files, and examples printed in the sources named in PROVENANCE.md.
mod common;
use common::*;
use SoundexVariant::*;

fn lines(s: &str) -> Vec<&str> {
    s.lines().collect()
}

#[test]
fn porter_paper_examples() {
    for (w, s) in [
        ("caresses", "caress"),
        ("ponies", "poni"),
        ("ties", "ti"),
        ("cats", "cat"),
        ("feed", "feed"),
        ("agreed", "agre"),
        ("plastered", "plaster"),
        ("bled", "bled"),
        ("motoring", "motor"),
        ("sing", "sing"),
        ("hopping", "hop"),
        ("falling", "fall"),
        ("hissing", "hiss"),
        ("fizzed", "fizz"),
        ("failing", "fail"),
        ("filing", "file"),
        ("happy", "happi"),
        ("sky", "sky"),
        ("relational", "relat"),
        ("generalizations", "gener"),
        ("oscillators", "oscil"),
        ("replacement", "replac"),
        ("probate", "probat"),
        ("rate", "rate"),
        ("cease", "ceas"),
        ("controll", "control"),
        ("roll", "roll"),
    ] {
        assert_eq!(porter_stem(w, PorterRules::Original).unwrap(), s, "{w}");
    }
    assert_eq!(porter_stem("possibly", PorterRules::Original).unwrap(), "possibli");
    assert_eq!(porter_stem("as", PorterRules::Original).unwrap(), "as");
    assert_eq!(porter_stem("as", PorterRules::Literal).unwrap(), "a");
}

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
    // MySQL manual
    assert_eq!(soundex("Hello", MySql).unwrap(), "H400");
    assert_eq!(soundex("Quadratically", MySql).unwrap(), "Q36324");
    assert_eq!(soundex("Tymczak", MySql).unwrap(), "T520");
}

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

#[test]
fn cologne_and_match_rating() {
    assert_eq!(cologne("Müller-Lüdenscheidt").unwrap(), "65752682");
    assert_eq!(cologne("Breschnew").unwrap(), "17863");
    assert_eq!(cologne("Wikipedia").unwrap(), "3412");
    assert_eq!(cologne("Heinz Classen").unwrap(), "068586");
    assert_eq!(match_rating_codex("Catherine").unwrap(), "CTHRN");
    let r = |rating, minimum| Some(MatchRating { rating, minimum, matched: true });
    assert_eq!(match_rating_compare("Byrne", "Boern").unwrap(), r(5, 4));
    assert_eq!(match_rating_compare("Smith", "Smyth").unwrap(), r(5, 3));
    assert_eq!(match_rating_compare("Catherine", "Kathryn").unwrap(), r(4, 3));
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
fn readability_published() {
    let c = |words, sentences, letters, syllables| TextCounts {
        words,
        sentences,
        letters,
        characters: letters,
        syllables,
        ..TextCounts::default()
    };
    // Wikipedia: Coleman and Liau's abstract, 5 sentences, 119 words, 639 letters: 14.5
    assert!((c(119, 5, 639, 0).coleman_liau().unwrap() - 14.5).abs() < 0.05);
    // 13 words, 24 syllables, 1 sentence: 37.5
    assert!((c(13, 1, 0, 24).flesch_reading_ease().unwrap() - 37.5).abs() < 0.05);
    let cat = text_counts("The cat sat on the mat.", &Abbreviations::default()).unwrap();
    assert_eq!((cat.words, cat.sentences, cat.syllables), (6, 1, 6));
    assert!((cat.flesch_reading_ease().unwrap() - 116.145).abs() < 1e-9);
}

#[test]
fn cavnar_trenkle_example() {
    let p = from_text("TEXT", 300).unwrap();
    let r = ranked(&p);
    for g in ["_t", "te", "ex", "xt", "t_", "_te", "tex", "ext", "xt_", "t__", "_tex", "text", "ext_", "xt__", "t___"] {
        assert!(r.iter().any(|x| x == g), "{g}");
    }
}
