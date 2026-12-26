use crate::codes::cut;
use crate::error::{text, Cancel, Error, Steps};
use crate::fold::{is_vowel_upper as vowel, upper};

/// How Metaphone treats GH after the start of a word.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum MetaphoneRules {
    /// Philips's list: F, or silent after B, D, H three or H four letters before (LAUGH LF, NIGHT NFT).
    Philips,
    /// Silent at the end or before a consonant, K before a vowel (NIGHT NT, LAUGH L).
    SilentGh,
}

/// Metaphone code of an English word (L. Philips, 1990); the rule list is in SPEC.md.
pub fn metaphone(word: &str, rules: MetaphoneRules, max_len: Option<usize>, cancel: Cancel) -> Result<String, Error> {
    let steps = &mut Steps::new(cancel);
    let raw = upper(word, steps)?;
    // drop doubled letters except C; remember which letters were doubled
    let mut w: Vec<u8> = Vec::with_capacity(raw.len());
    let mut doubled: Vec<bool> = Vec::with_capacity(raw.len());
    for &b in &raw {
        if !steps.go(1) {
            break;
        }
        if b != b'C' && w.last() == Some(&b) {
            if let Some(d) = doubled.last_mut() {
                *d = true;
            }
        } else {
            w.push(b);
            doubled.push(false);
        }
    }
    drop(raw);
    steps.ok()?;
    let mut out: Vec<u8> = Vec::with_capacity(w.len() + 1);
    let mut start = 0; // first letter of the word after the initial rules
    let mut from = 0; // first letter not yet coded
    match w.as_slice() {
        [b'A', b'E', ..] | [b'G' | b'K' | b'P', b'N', ..] | [b'W', b'R', ..] => {
            start = 1;
            from = 1;
        }
        [b'W', b'H', ..] => {
            out.push(b'W');
            w.remove(1);
            doubled.remove(1);
            from = 1;
        }
        [b'X', ..] => {
            out.push(b'S');
            from = 1;
        }
        _ => {}
    }
    let n = w.len();
    let at = |i: usize| w.get(i).copied().unwrap_or(0);
    let front = |b: u8| matches!(b, b'E' | b'I' | b'Y');
    for i in from..n {
        if !steps.go(1) {
            break;
        }
        let (b, next, after) = (w[i], at(i + 1), at(i + 2));
        let prev = if i > start { w[i - 1] } else { 0 };
        let back = |k: usize| if i >= start + k { w[i - k] } else { 0 };
        let code: &[u8] = match b {
            b'A' | b'E' | b'I' | b'O' | b'U' => {
                if i == start {
                    &w[i..=i]
                } else {
                    b""
                }
            }
            b'B' if prev == b'M' && i + 1 == n => b"",
            b'C' if prev == b'S' && front(next) => b"",
            b'C' if prev == b'S' && next == b'H' => b"K",
            b'C' if next == b'H' || (next == b'I' && after == b'A') => b"X",
            b'C' if front(next) => b"S",
            b'C' | b'Q' => b"K",
            b'D' if next == b'G' && front(after) => b"J",
            b'D' => b"T",
            b'G' if prev == b'D' && front(next) => b"",
            b'G' if next == b'H' && i > start => match rules {
                MetaphoneRules::Philips => {
                    if matches!(back(3), b'B' | b'D' | b'H') || back(4) == b'H' {
                        b""
                    } else {
                        b"F"
                    }
                }
                MetaphoneRules::SilentGh => {
                    if vowel(after) {
                        b"K"
                    } else {
                        b""
                    }
                }
            },
            b'G' if matches!(&w[i..], b"GN" | b"GNED") => b"",
            b'G' if front(next) && !doubled[i] => b"J",
            b'G' => b"K",
            b'H' if vowel(next) && !matches!(prev, b'C' | b'G' | b'P' | b'S' | b'T') => b"H",
            b'H' => b"",
            b'K' if prev == b'C' => b"",
            b'P' if next == b'H' => b"F",
            b'S' if next == b'H' || (next == b'I' && matches!(after, b'O' | b'A')) => b"X",
            b'T' if next == b'I' && matches!(after, b'O' | b'A') => b"X",
            b'T' if next == b'H' => b"0",
            b'T' if next == b'C' && after == b'H' => b"",
            b'V' => b"F",
            b'W' | b'Y' if !vowel(next) => b"",
            b'X' => b"KS",
            b'Z' => b"S",
            _ => &w[i..=i],
        };
        out.extend_from_slice(code);
    }
    steps.ok()?;
    cut(&mut out, max_len)?;
    Ok(text(out))
}
