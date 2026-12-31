use crate::error::{text, Cancel, Error, Steps};
use crate::fold::{is_vowel_upper as vowel, upper};

/// Which Soundex.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum SoundexVariant {
    /// US National Archives: equal digits merge also across h and w. Four characters.
    American,
    /// h and w separate equal digits, as vowels do. Four characters.
    Simplified,
    /// Vowels, h, w and y go first, then equal digits merge; at least four characters, no upper limit.
    MySql,
}

fn soundex_digit(b: u8) -> u8 {
    match b {
        b'B' | b'F' | b'P' | b'V' => b'1',
        b'C' | b'G' | b'J' | b'K' | b'Q' | b'S' | b'X' | b'Z' => b'2',
        b'D' | b'T' => b'3',
        b'L' => b'4',
        b'M' | b'N' => b'5',
        b'R' => b'6',
        _ => 0,
    }
}

/// Soundex code; empty for a word without letters.
pub fn soundex(word: &str, variant: SoundexVariant, cancel: Cancel) -> Result<String, Error> {
    let steps = &mut Steps::new(cancel);
    let w = upper(word, steps)?;
    let Some((&first, rest)) = w.split_first() else { return Ok(String::new()) };
    let mut out = vec![first];
    let mut last = soundex_digit(first);
    for &b in rest {
        if !steps.go(1) {
            break;
        }
        let d = soundex_digit(b);
        if d == 0 {
            let transparent = match variant {
                SoundexVariant::American => matches!(b, b'H' | b'W'),
                SoundexVariant::Simplified => false,
                SoundexVariant::MySql => true,
            };
            if !transparent {
                last = 0;
            }
        } else if d != last {
            out.push(d);
            last = d;
            if out.len() == 4 && variant != SoundexVariant::MySql {
                break;
            }
        }
    }
    steps.ok()?;
    while out.len() < 4 {
        out.push(b'0');
    }
    Ok(text(out))
}

pub(crate) fn cut(code: &mut Vec<u8>, max_len: Option<usize>) -> Result<(), Error> {
    match max_len {
        Some(0) => Err(Error::BadParameter("max_len must be at least 1")),
        Some(n) => {
            code.truncate(n);
            Ok(())
        }
        None => Ok(()),
    }
}

/// NYSIIS code by the original rules; `max_len = Some(6)` for the six-character form.
pub fn nysiis(word: &str, max_len: Option<usize>, cancel: Cancel) -> Result<String, Error> {
    let steps = &mut Steps::new(cancel);
    let mut w = upper(word, steps)?;
    // rule 1
    for (from, to) in [("MAC", "MCC"), ("KN", "NN"), ("K", "C"), ("PH", "FF"), ("PF", "FF"), ("SCH", "SSS")] {
        if w.starts_with(from.as_bytes()) {
            w[..from.len()].copy_from_slice(to.as_bytes());
            break;
        }
    }
    // rule 2
    let end = match w.as_slice() {
        [.., b'E' | b'I', b'E'] => b'Y',
        [.., b'D' | b'R' | b'N', b'T'] | [.., b'R' | b'N', b'D'] => b'D',
        _ => 0,
    };
    if end != 0 {
        w.pop();
        w.pop();
        w.push(end);
    }
    // rules 3 to 6; w[..i] is already changed, w[i..] not yet
    let n = w.len();
    let mut out: Vec<u8> = Vec::with_capacity(n);
    out.extend(w.first());
    for i in 1..n {
        if !steps.go(1) {
            break;
        }
        let next = w.get(i + 1).copied().unwrap_or(0);
        match w[i] {
            b'E' if next == b'V' => {
                w[i] = b'A';
                w[i + 1] = b'F';
            }
            b if vowel(b) => w[i] = b'A',
            b'Q' => w[i] = b'G',
            b'Z' => w[i] = b'S',
            b'M' => w[i] = b'N',
            b'K' => w[i] = if next == b'N' { b'N' } else { b'C' },
            b'S' if w[i..].starts_with(b"SCH") => {
                w[i + 1] = b'S';
                w[i + 2] = b'S';
            }
            b'P' if next == b'H' => {
                w[i] = b'F';
                w[i + 1] = b'F';
            }
            b'H' if !vowel(w[i - 1]) || !vowel(next) => w[i] = w[i - 1],
            b'W' if vowel(w[i - 1]) => w[i] = w[i - 1],
            _ => {}
        }
        if out.last() != Some(&w[i]) {
            out.push(w[i]);
        }
    }
    steps.ok()?;
    // rules 7 to 9, never on the first character
    if out.len() > 1 && out.ends_with(b"S") {
        out.pop();
    }
    if out.len() > 2 && out.ends_with(b"AY") {
        out.pop();
        out.pop();
        out.push(b'Y');
    }
    if out.len() > 1 && out.ends_with(b"A") {
        out.pop();
    }
    cut(&mut out, max_len)?;
    Ok(text(out))
}

/// Cologne phonetics (Postel 1969) for German words.
pub fn cologne(word: &str, cancel: Cancel) -> Result<String, Error> {
    let steps = &mut Steps::new(cancel);
    let w = upper(word, steps)?;
    let mut out: Vec<u8> = Vec::with_capacity(w.len());
    let mut last = 0; // last digit written before zeros are removed
    for (i, &b) in w.iter().enumerate() {
        if !steps.go(1) {
            break;
        }
        let prev = if i > 0 { w[i - 1] } else { 0 };
        let next = w.get(i + 1).copied().unwrap_or(0);
        let code: &[u8] = match b {
            b'H' => b"",
            b'B' => b"1",
            b'P' if next == b'H' => b"3",
            b'P' => b"1",
            b'D' | b'T' if matches!(next, b'C' | b'S' | b'Z') => b"8",
            b'D' | b'T' => b"2",
            b'F' | b'V' | b'W' => b"3",
            b'G' | b'K' | b'Q' => b"4",
            b'C' => {
                let hard = matches!(next, b'A' | b'H' | b'K' | b'O' | b'Q' | b'U' | b'X')
                    || (i == 0 && matches!(next, b'L' | b'R'));
                if hard && !matches!(prev, b'S' | b'Z') {
                    b"4"
                } else {
                    b"8"
                }
            }
            b'X' if matches!(prev, b'C' | b'K' | b'Q') => b"8",
            b'X' => b"48",
            b'L' => b"5",
            b'M' | b'N' => b"6",
            b'R' => b"7",
            b'S' | b'Z' => b"8",
            _ => b"0",
        };
        for &d in code {
            if d != last && (d != b'0' || out.is_empty()) {
                out.push(d);
            }
            last = d;
        }
    }
    steps.ok()?;
    Ok(text(out))
}

/// Match rating codex: at most six letters.
pub fn match_rating_codex(word: &str, cancel: Cancel) -> Result<String, Error> {
    codex(word, &mut Steps::new(cancel)).map(text)
}

fn codex(word: &str, steps: &mut Steps) -> Result<Vec<u8>, Error> {
    // vowels go first, except as the first letter, then each letter equal to the one before it
    let mut w: Vec<u8> = Vec::new();
    for b in upper(word, steps)? {
        if !steps.go(1) {
            break;
        }
        if w.is_empty() || !(vowel(b) || w.last() == Some(&b)) {
            w.push(b);
        }
    }
    steps.ok()?;
    let n = w.len();
    if n > 6 {
        w.drain(3..n - 3);
    }
    Ok(w)
}

/// Comparison of two names by match rating.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct MatchRating {
    /// 6 minus the unmatched letters of the longer codex.
    pub rating: u32,
    /// The least rating accepted for codices of these lengths.
    pub minimum: u32,
    /// `rating >= minimum`.
    pub matched: bool,
}

/// `None` when the names are not comparable: an empty codex, or lengths more than two apart.
pub fn match_rating_compare(a: &str, b: &str, cancel: Cancel) -> Result<Option<MatchRating>, Error> {
    let steps = &mut Steps::new(cancel);
    let (a, b) = (codex(a, steps)?, codex(b, steps)?);
    if a.is_empty() || b.is_empty() || a.len().abs_diff(b.len()) > 2 {
        return Ok(None);
    }
    let minimum = match a.len() + b.len() {
        0..=4 => 5,
        5..=7 => 4,
        8..=11 => 3,
        _ => 2,
    };
    // equal letters at equal places go; the rest is compared again from the right
    let left = |x: &[u8], y: &[u8]| -> Vec<u8> {
        (0..x.len()).filter(|&i| y.get(i) != Some(&x[i])).map(|i| x[i]).collect()
    };
    let (ra, rb) = (left(&a, &b), left(&b, &a));
    let same = ra.iter().rev().zip(rb.iter().rev()).filter(|(x, y)| x == y).count();
    let unmatched = ra.len().max(rb.len()) - same;
    let rating = 6 - unmatched.min(6) as u32;
    Ok(Some(MatchRating { rating, minimum, matched: rating >= minimum }))
}
