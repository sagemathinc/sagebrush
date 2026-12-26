//! The characters of Unicode through the tables of src/tables.rs, as check sums (64-bit FNV-1a). The sums are an independent
//! calculation: from Python's own decompositions (unicodedata, 16.0.0) and, by the second program, from the
//! property files of Unicode 16.0.0.
mod common;
use common::*;

// {} is the character. Together the texts tell all classes apart, except Extend and Format, which the rules treat alike.
const WORDS: [&str; 15] = [
    "a{}a",
    "1{}1",
    "\u{5d0}{}\u{5d0}",
    "\u{30ab}{}\u{30ab}",
    "{}\u{308}",
    " {} ",
    "\u{200d}{}",
    "{}\u{1f600}",
    "\u{1f1e6}{}\u{1f1e6}",
    "\r{}",
    "{}\n",
    "a{}!",
    "\u{5d0}{}!",
    "{}\"\u{5d0}",
    "{},1",
];
const SENTENCES: [&str; 13] = [
    "a.{}b",
    "A.{}B",
    "a. {} b",
    "a.{} B",
    "{}a",
    "a!{}B",
    "\r{}",
    "{}\n",
    "a.){}B",
    "a{}.B",
    "a!{})B",
    "a{}B",
    "a{} B",
];

fn fnv(h: &mut u64, bytes: &[u8]) {
    for &b in bytes {
        *h = (*h ^ u64::from(b)).wrapping_mul(0x100_0000_01b3);
    }
}
const START: u64 = 0xcbf2_9ce4_8422_2325;

/// The characters whose folding is not empty, each with its folding.
fn fold_sum(f: fn(&str) -> Result<String, Error>) -> u64 {
    let mut h = START;
    for c in '\0'..=char::MAX {
        let s = f(c.encode_utf8(&mut [0; 4])).unwrap();
        if !s.is_empty() {
            fnv(&mut h, &(c as u32).to_le_bytes());
            fnv(&mut h, s.as_bytes());
        }
    }
    h
}

#[test]
fn folding_of_every_character() {
    assert_eq!(fold_sum(fold), 0xbe1c_5926_4ee5_5de1);
    assert_eq!(fold_sum(fold_keep_apostrophe), 0xf65b_3041_1c2c_07d4);
}

/// For every character and text one byte, with a bit for each boundary: bit k is set for one before the k-th character.
/// Planes 0 to 3 and the start of plane 14 complete (all others have no class), of the rest every 1021st character.
fn break_sum(texts: &[&str], breaks: impl Fn(&str) -> Vec<usize>) -> u64 {
    let mut h = START;
    let mut t = String::new();
    let chosen = |c: &char| matches!(*c as u32, 0..0x40000 | 0xe0000..0xe1000) || *c as u32 % 1021 == 0;
    for c in ('\0'..=char::MAX).filter(chosen) {
        for (before, after) in texts.iter().map(|s| s.split_once("{}").unwrap()) {
            t.clear();
            t.push_str(before);
            t.push(c);
            t.push_str(after);
            let bits: u32 = breaks(&t).iter().map(|&b| 1 << t[..b].chars().count()).sum();
            fnv(&mut h, &[u8::try_from(bits).unwrap()]);
        }
    }
    h
}

#[test]
fn word_classes() {
    assert_eq!(break_sum(&WORDS, |t| word_boundaries(t).unwrap()), 0x8694_1bc7_c891_3c80);
}

#[test]
fn sentence_classes() {
    let none = Abbreviations::default();
    let ends = |t: &str| [0].into_iter().chain(sentences(t, &none).unwrap().iter().map(|r| r.end)).collect();
    assert_eq!(break_sum(&SENTENCES, ends), 0x25d4_9698_1a7c_d9cc);
}
