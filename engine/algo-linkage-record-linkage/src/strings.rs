use crate::{never, Cancel, Error};

fn chars(a: &str) -> Vec<char> {
    a.chars().collect()
}

#[derive(Default)]
pub(crate) struct Scratch {
    taken: Vec<bool>,
    from_a: Vec<char>,
    row: Vec<u32>,
    /// Characters compared since `cancel` was asked.
    steps: usize,
}

impl Scratch {
    /// Adds a row of a comparison; asks `cancel` about once in a million characters.
    fn work(&mut self, row: usize, cancel: Cancel) -> Result<(), Error> {
        self.steps += row;
        if self.steps >= 1 << 20 {
            self.steps = 0;
            if cancel() {
                return Err(Error::Cancelled);
            }
        }
        Ok(())
    }
}

pub(crate) fn jaro_chars(a: &[char], b: &[char], s: &mut Scratch, cancel: Cancel) -> Result<f64, Error> {
    if a == b {
        return Ok(1.0);
    }
    let longest = a.len().max(b.len());
    let reach = (longest / 2).saturating_sub(1);
    s.taken.clear();
    s.taken.resize(b.len(), false);
    s.from_a.clear();
    for (i, x) in a.iter().enumerate() {
        let lo = i.saturating_sub(reach).min(b.len());
        let hi = (i + reach + 1).min(b.len());
        s.work(hi - lo, cancel)?;
        for (y, t) in b[lo..hi].iter().zip(&mut s.taken[lo..hi]) {
            if y == x && !*t {
                *t = true;
                s.from_a.push(*x);
                break;
            }
        }
    }
    let c = s.from_a.len();
    if c == 0 {
        return Ok(0.0);
    }
    let from_b = b.iter().zip(&s.taken).filter(|(_, t)| **t).map(|(y, _)| y);
    let off = s.from_a.iter().zip(from_b).filter(|(x, y)| x != y).count();
    let (c, t) = (c as f64, off as f64 / 2.0);
    Ok((c / a.len() as f64 + c / b.len() as f64 + (c - t) / c) / 3.0)
}

pub(crate) fn jaro_winkler_chars(a: &[char], b: &[char], weight: f64, max_prefix: usize, s: &mut Scratch, cancel: Cancel) -> Result<f64, Error> {
    let j = jaro_chars(a, b, s, cancel)?;
    let l = a.iter().zip(b).take(max_prefix).take_while(|(x, y)| x == y).count();
    Ok(j + l as f64 * weight * (1.0 - j))
}

pub(crate) fn levenshtein_chars(mut a: &[char], mut b: &[char], s: &mut Scratch, cancel: Cancel) -> Result<usize, Error> {
    // the distances are u32
    if a.len().max(b.len()) >= u32::MAX as usize {
        return Err(Error::TooLarge("text"));
    }
    let head = a.iter().zip(b).take_while(|(x, y)| x == y).count();
    a = &a[head..];
    b = &b[head..];
    let tail = a.iter().rev().zip(b.iter().rev()).take_while(|(x, y)| x == y).count();
    a = &a[..a.len() - tail];
    b = &b[..b.len() - tail];
    s.row.clear();
    s.row.extend(0..=b.len() as u32);
    for (i, x) in a.iter().enumerate() {
        s.work(b.len(), cancel)?;
        let mut diag = i as u32;
        let mut left = i as u32 + 1;
        if let Some(f) = s.row.first_mut() {
            *f = left;
        }
        for (y, cell) in b.iter().zip(s.row.iter_mut().skip(1)) {
            let up = *cell;
            left = (diag + (x != y) as u32).min(up + 1).min(left + 1);
            diag = up;
            *cell = left;
        }
    }
    Ok(s.row.last().map_or(0, |d| *d as usize))
}

pub(crate) fn levenshtein_similarity_chars(a: &[char], b: &[char], s: &mut Scratch, cancel: Cancel) -> Result<f64, Error> {
    let n = a.len().max(b.len());
    if n == 0 {
        return Ok(1.0);
    }
    // one division, so 1/5 is the f64 nearest to 0.2
    Ok((n - levenshtein_chars(a, b, s, cancel)?) as f64 / n as f64)
}

pub(crate) fn check_prefix(weight: f64, max_prefix: usize) -> Result<(), Error> {
    if !(0.0..=0.25).contains(&weight) {
        return Err(Error::Range("prefix weight must be in [0, 0.25]"));
    }
    if max_prefix > 4 {
        return Err(Error::Range("prefix length must be at most 4"));
    }
    Ok(())
}

/// Jaro's string comparator.
pub fn jaro(a: &str, b: &str) -> Result<f64, Error> {
    jaro_chars(&chars(a), &chars(b), &mut Scratch::default(), &never)
}

/// Jaro-Winkler; the standard is `prefix_weight` 0.1 and `max_prefix` 4.
pub fn jaro_winkler(a: &str, b: &str, prefix_weight: f64, max_prefix: usize) -> Result<f64, Error> {
    check_prefix(prefix_weight, max_prefix)?;
    jaro_winkler_chars(&chars(a), &chars(b), prefix_weight, max_prefix, &mut Scratch::default(), &never)
}

/// Least number of insertions, deletions and substitutions.
pub fn levenshtein(a: &str, b: &str) -> Result<usize, Error> {
    levenshtein_chars(&chars(a), &chars(b), &mut Scratch::default(), &never)
}

/// 1 - distance / length of the longer text.
pub fn levenshtein_similarity(a: &str, b: &str) -> Result<f64, Error> {
    levenshtein_similarity_chars(&chars(a), &chars(b), &mut Scratch::default(), &never)
}

/// A comparison of two texts.
#[derive(Debug, Clone, Copy, PartialEq)]
pub enum Measure {
    Jaro,
    JaroWinkler { prefix_weight: f64, max_prefix: usize },
    Levenshtein,
    LevenshteinSimilarity,
}

/// Compares many pairs of texts with one work space.
pub struct TextComparer {
    measure: Measure,
    a: Vec<char>,
    b: Vec<char>,
    scratch: Scratch,
}

impl TextComparer {
    pub fn new(measure: Measure) -> Result<TextComparer, Error> {
        if let Measure::JaroWinkler { prefix_weight, max_prefix } = measure {
            check_prefix(prefix_weight, max_prefix)?;
        }
        Ok(TextComparer { measure, a: Vec::new(), b: Vec::new(), scratch: Scratch::default() })
    }

    pub fn compare(&mut self, a: &str, b: &str, cancel: Cancel) -> Result<f64, Error> {
        self.a.clear();
        self.a.extend(a.chars());
        self.b.clear();
        self.b.extend(b.chars());
        let (a, b, s) = (&self.a, &self.b, &mut self.scratch);
        // (short texts count too, so that many of them are interrupted)
        s.work(1, cancel)?;
        match self.measure {
            Measure::Jaro => jaro_chars(a, b, s, cancel),
            Measure::JaroWinkler { prefix_weight, max_prefix } => jaro_winkler_chars(a, b, prefix_weight, max_prefix, s, cancel),
            Measure::Levenshtein => levenshtein_chars(a, b, s, cancel).map(|d| d as f64),
            Measure::LevenshteinSimilarity => levenshtein_similarity_chars(a, b, s, cancel),
        }
    }
}

/// American Soundex by the National Archives' rules; `None` without a letter A-Z.
pub fn soundex(a: &str) -> Option<String> {
    let mut out = String::new();
    let mut last = 0;
    for c in a.chars().filter(|c| c.is_ascii_alphabetic()).map(|c| c.to_ascii_uppercase()) {
        let code = match c {
            'B' | 'F' | 'P' | 'V' => 1,
            'C' | 'G' | 'J' | 'K' | 'Q' | 'S' | 'X' | 'Z' => 2,
            'D' | 'T' => 3,
            'L' => 4,
            'M' | 'N' => 5,
            'R' => 6,
            _ => 0,
        };
        if out.is_empty() {
            out.push(c);
            last = code;
        } else if c != 'H' && c != 'W' {
            if code != 0 && code != last {
                out.push((b'0' + code) as char);
                if out.len() == 4 {
                    break;
                }
            }
            last = code;
        }
    }
    if out.is_empty() {
        return None;
    }
    while out.len() < 4 {
        out.push('0');
    }
    Some(out)
}
