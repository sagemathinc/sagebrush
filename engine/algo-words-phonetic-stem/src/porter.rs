use crate::error::{text, Cancel, Error, Steps};
use crate::fold::letters;

/// Which form of Porter's algorithm of 1980.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum PorterRules {
    /// The rules of the paper; words of one or two letters stay as they are.
    Original,
    /// With the author's later published departures (step 2: BLI for ABLI, and LOGI); words of one
    /// or two letters stay. This is the form of Porter's sample vocabulary.
    Revised,
    /// The paper to the letter, short words included ("as" gives "a").
    Literal,
}

/// The word being stemmed, with a consonant mark for each letter.
struct Word {
    w: Vec<u8>,
    cons: Vec<bool>,
}

impl Word {
    fn push(&mut self, s: &[u8], steps: &mut Steps) {
        for &b in s.iter().take_while(|_| steps.go(1)) {
            let c = match b {
                b'a' | b'e' | b'i' | b'o' | b'u' => false,
                b'y' => !self.cons.last().copied().unwrap_or(false),
                _ => true,
            };
            self.w.push(b);
            self.cons.push(c);
        }
    }

    fn cut(&mut self, len: usize) {
        self.w.truncate(len);
        self.cons.truncate(len);
    }

    /// Porter's measure m of the first `len` letters: the number of vowel to consonant changes. The rules only ask
    /// whether it is 0, 1 or more, so it stops at 2.
    fn m(&self, len: usize, steps: &mut Steps) -> usize {
        self.cons[..len].windows(2).take_while(|_| steps.go(1)).filter(|p| !p[0] && p[1]).take(2).count()
    }

    fn has_vowel(&self, len: usize) -> bool {
        self.cons[..len].contains(&false)
    }

    /// *d: the first `len` letters end in a double consonant.
    fn double(&self, len: usize) -> bool {
        len >= 2 && self.w[len - 1] == self.w[len - 2] && self.cons[len - 1] && self.cons[len - 2]
    }

    /// *o: they end consonant, vowel, consonant, the last not w, x or y.
    fn cvc(&self, len: usize) -> bool {
        len >= 3
            && self.cons[len - 1]
            && !self.cons[len - 2]
            && self.cons[len - 3]
            && !matches!(self.w[len - 1], b'w' | b'x' | b'y')
    }

    /// The longest suffix of the list that the word ends in, and the length of the rest.
    fn longest<'a>(&self, rules: &[(&'a str, &'a str)]) -> Option<(usize, &'a str, &'a str)> {
        rules
            .iter()
            .filter(|r| self.w.ends_with(r.0.as_bytes()))
            .max_by_key(|r| r.0.len())
            .map(|r| (self.w.len() - r.0.len(), r.0, r.1))
    }

    fn replace(&mut self, stem: usize, new: &str, steps: &mut Steps) {
        self.cut(stem);
        self.push(new.as_bytes(), steps);
    }
}

const STEP2: [(&str, &str); 21] = [
    ("ational", "ate"),
    ("tional", "tion"),
    ("enci", "ence"),
    ("anci", "ance"),
    ("izer", "ize"),
    ("alli", "al"),
    ("entli", "ent"),
    ("eli", "e"),
    ("ousli", "ous"),
    ("ization", "ize"),
    ("ation", "ate"),
    ("ator", "ate"),
    ("alism", "al"),
    ("iveness", "ive"),
    ("fulness", "ful"),
    ("ousness", "ous"),
    ("aliti", "al"),
    ("iviti", "ive"),
    ("biliti", "ble"),
    // last two: replaced in the revised form
    ("abli", "able"),
    ("", ""),
];

const STEP3: [(&str, &str); 7] = [
    ("icate", "ic"),
    ("ative", ""),
    ("alize", "al"),
    ("iciti", "ic"),
    ("ical", "ic"),
    ("ful", ""),
    ("ness", ""),
];

const STEP4: [(&str, &str); 19] = [
    ("al", ""),
    ("ance", ""),
    ("ence", ""),
    ("er", ""),
    ("ic", ""),
    ("able", ""),
    ("ible", ""),
    ("ant", ""),
    ("ement", ""),
    ("ment", ""),
    ("ent", ""),
    ("ion", ""),
    ("ou", ""),
    ("ism", ""),
    ("ate", ""),
    ("iti", ""),
    ("ous", ""),
    ("ive", ""),
    ("ize", ""),
];

/// Stem of an English word by M. F. Porter's suffix stripping algorithm (1980).
pub fn porter_stem(word: &str, rules: PorterRules, cancel: Cancel) -> Result<String, Error> {
    let steps = &mut Steps::new(cancel);
    let l = letters(word, false, steps)?;
    if l.len() <= 2 && rules != PorterRules::Literal {
        return Ok(text(l));
    }
    let mut w = Word { w: Vec::with_capacity(l.len() + 1), cons: Vec::with_capacity(l.len() + 1) };
    w.push(&l, steps);

    // 1a
    if let Some((stem, _, new)) = w.longest(&[("sses", "ss"), ("ies", "i"), ("ss", "ss"), ("s", "")]) {
        w.replace(stem, new, steps);
    }
    // 1b
    if let Some((stem, suffix, _)) = w.longest(&[("eed", ""), ("ed", ""), ("ing", "")]) {
        if suffix == "eed" {
            if w.m(stem, steps) > 0 {
                w.replace(stem, "ee", steps);
            }
        } else if w.has_vowel(stem) {
            w.cut(stem);
            if let Some((s, _, new)) = w.longest(&[("at", "ate"), ("bl", "ble"), ("iz", "ize")]) {
                w.replace(s, new, steps);
            } else if w.double(stem) && !matches!(w.w[stem - 1], b'l' | b's' | b'z') {
                w.cut(stem - 1);
            } else if w.m(stem, steps) == 1 && w.cvc(stem) {
                w.push(b"e", steps);
            }
        }
    }
    // 1c
    if let Some((stem, _, _)) = w.longest(&[("y", "")]) {
        if w.has_vowel(stem) {
            w.replace(stem, "i", steps);
        }
    }
    // 2
    let mut step2 = STEP2;
    if rules == PorterRules::Revised {
        step2[19] = ("bli", "ble");
        step2[20] = ("logi", "log");
    }
    let used = if rules == PorterRules::Revised { 21 } else { 20 };
    if let Some((stem, _, new)) = w.longest(&step2[..used]) {
        if w.m(stem, steps) > 0 {
            w.replace(stem, new, steps);
        }
    }
    // 3
    if let Some((stem, _, new)) = w.longest(&STEP3) {
        if w.m(stem, steps) > 0 {
            w.replace(stem, new, steps);
        }
    }
    // 4
    if let Some((stem, suffix, _)) = w.longest(&STEP4) {
        let ok = suffix != "ion" || (stem > 0 && matches!(w.w[stem - 1], b's' | b't'));
        if ok && w.m(stem, steps) > 1 {
            w.cut(stem);
        }
    }
    // 5a
    if let Some((stem, _, _)) = w.longest(&[("e", "")]) {
        let m = w.m(stem, steps);
        if m > 1 || (m == 1 && !w.cvc(stem)) {
            w.cut(stem);
        }
    }
    // 5b
    let n = w.w.len();
    if w.double(n) && w.w[n - 1] == b'l' && w.m(n, steps) > 1 {
        w.cut(n - 1);
    }
    steps.ok()?;
    Ok(text(w.w))
}
