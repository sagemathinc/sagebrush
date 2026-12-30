use crate::error::{text, Cancel, Error, Steps};
use crate::fold::letters;

fn vowel(b: u8) -> bool {
    matches!(b, b'a' | b'e' | b'i' | b'o' | b'u' | b'y')
}

/// End of the region search: just after the first non-vowel that follows a vowel, from `from` on.
fn region(w: &[u8], from: usize, steps: &mut Steps) -> usize {
    let mut i = from;
    while i < w.len() && !vowel(w[i]) && steps.go(1) {
        i += 1;
    }
    while i < w.len() && vowel(w[i]) && steps.go(1) {
        i += 1;
    }
    (i + 1).min(w.len())
}

/// Whether one of the letters is a vowel (or the call is to stop).
fn has_vowel(w: &[u8], steps: &mut Steps) -> bool {
    w.iter().any(|&b| !steps.go(1) || vowel(b))
}

/// Whether `w` ends in a short syllable.
fn short_syllable(w: &[u8]) -> bool {
    let n = w.len();
    if w.ends_with(b"past") {
        return true;
    }
    if n < 2 || vowel(w[n - 1]) || !vowel(w[n - 2]) {
        return false;
    }
    n == 2 || (!vowel(w[n - 3]) && !matches!(w[n - 1], b'w' | b'x' | b'Y'))
}

fn longest<'a>(w: &[u8], rules: &[(&'a str, &'a str)]) -> Option<(usize, &'a str, &'a str)> {
    rules
        .iter()
        .filter(|r| w.ends_with(r.0.as_bytes()))
        .max_by_key(|r| r.0.len())
        .map(|r| (w.len() - r.0.len(), r.0, r.1))
}

fn replace(w: &mut Vec<u8>, stem: usize, new: &str) {
    w.truncate(stem);
    w.extend_from_slice(new.as_bytes());
}

const SPECIAL: [(&str, &str); 15] = [
    ("skis", "ski"),
    ("skies", "sky"),
    ("idly", "idl"),
    ("gently", "gentl"),
    ("ugly", "ugli"),
    ("early", "earli"),
    ("only", "onli"),
    ("singly", "singl"),
    ("sky", "sky"),
    ("news", "news"),
    ("howe", "howe"),
    ("atlas", "atlas"),
    ("cosmos", "cosmos"),
    ("bias", "bias"),
    ("andes", "andes"),
];

const R1_BEGINNINGS: [&str; 9] =
    ["gener", "commun", "arsen", "past", "univers", "later", "emerg", "organ", "inter"];

const STEP2: [(&str, &str); 25] = [
    ("tional", "tion"),
    ("enci", "ence"),
    ("anci", "ance"),
    ("abli", "able"),
    ("entli", "ent"),
    ("izer", "ize"),
    ("ization", "ize"),
    ("ational", "ate"),
    ("ation", "ate"),
    ("ator", "ate"),
    ("alism", "al"),
    ("aliti", "al"),
    ("alli", "al"),
    ("fulness", "ful"),
    ("ousli", "ous"),
    ("ousness", "ous"),
    ("iveness", "ive"),
    ("iviti", "ive"),
    ("biliti", "ble"),
    ("bli", "ble"),
    ("ogist", "og"),
    ("ogi", "og"),
    ("fulli", "ful"),
    ("lessli", "less"),
    ("li", ""),
];

const STEP3: [(&str, &str); 9] = [
    ("tional", "tion"),
    ("ational", "ate"),
    ("alize", "al"),
    ("icate", "ic"),
    ("iciti", "ic"),
    ("ical", "ic"),
    ("ful", ""),
    ("ness", ""),
    ("ative", ""),
];

const STEP4: [(&str, &str); 18] = [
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
    ("ism", ""),
    ("ate", ""),
    ("iti", ""),
    ("ous", ""),
    ("ive", ""),
    ("ize", ""),
    ("ion", ""),
];

/// Step 1b.
fn step1b(w: &mut Vec<u8>, r1: usize, steps: &mut Steps) {
    let rules = [("eed", ""), ("eedly", ""), ("ed", ""), ("edly", ""), ("ing", ""), ("ingly", "")];
    let Some((stem, suffix, _)) = longest(w, &rules) else { return };
    if suffix.starts_with("ee") {
        if stem >= r1 && !matches!(&w[..stem], b"proc" | b"exc" | b"succ") {
            replace(w, stem, "ee");
        }
        return;
    }
    if suffix == "ing" {
        let s = &w[..stem];
        if s.len() == 2 && !vowel(s[0]) && s[1] == b'y' {
            replace(w, 1, "ie");
            return;
        }
        if matches!(s, b"inn" | b"out" | b"cann" | b"herr" | b"earr" | b"even") {
            return;
        }
    }
    if !has_vowel(&w[..stem], steps) {
        return;
    }
    w.truncate(stem);
    let n = w.len();
    if w.ends_with(b"at") || w.ends_with(b"bl") || w.ends_with(b"iz") {
        w.push(b'e');
    } else if n >= 2
        && w[n - 1] == w[n - 2]
        && matches!(w[n - 1], b'b' | b'd' | b'f' | b'g' | b'm' | b'n' | b'p' | b'r' | b't')
    {
        if !(n == 3 && matches!(w[0], b'a' | b'e' | b'o')) {
            w.pop();
        }
    } else if r1 >= n && short_syllable(w) {
        w.push(b'e');
    }
}

/// Stem of an English word by the Snowball project's English ("Porter2") stemmer.
pub fn porter2_stem(word: &str, cancel: Cancel) -> Result<String, Error> {
    let steps = &mut Steps::new(cancel);
    let mut w = letters(word, true, steps)?;
    if let Some(s) = SPECIAL.iter().find(|s| s.0.as_bytes() == w.as_slice()) {
        return Ok(s.1.to_string());
    }
    if w.len() <= 2 {
        return Ok(text(w));
    }
    if w[0] == b'\'' {
        w.remove(0);
    }
    // y at the start or after a vowel is a consonant, written Y
    for i in 0..w.len() {
        if !steps.go(1) {
            break;
        }
        if w[i] == b'y' && (i == 0 || vowel(w[i - 1])) {
            w[i] = b'Y';
        }
    }
    let r1 = match R1_BEGINNINGS.iter().find(|p| w.starts_with(p.as_bytes())) {
        Some(p) => p.len(),
        None => region(&w, 0, steps),
    };
    let r2 = region(&w, r1, steps);

    // 0
    if let Some((stem, _, _)) = longest(&w, &[("'", ""), ("'s", ""), ("'s'", "")]) {
        w.truncate(stem);
    }
    // 1a
    let rules = [("sses", "ss"), ("ied", ""), ("ies", ""), ("s", ""), ("us", "us"), ("ss", "ss")];
    if let Some((stem, suffix, new)) = longest(&w, &rules) {
        match suffix {
            "ied" | "ies" => replace(&mut w, stem, if stem > 1 { "i" } else { "ie" }),
            "s" => {
                if stem > 0 && has_vowel(&w[..stem - 1], steps) {
                    w.truncate(stem);
                }
            }
            _ => replace(&mut w, stem, new),
        }
    }
    step1b(&mut w, r1, steps);
    // 1c
    let n = w.len();
    if n > 2 && matches!(w[n - 1], b'y' | b'Y') && !vowel(w[n - 2]) {
        w[n - 1] = b'i';
    }
    // 2
    if let Some((stem, suffix, new)) = longest(&w, &STEP2) {
        let before = if stem > 0 { w[stem - 1] } else { 0 };
        let ok = match suffix {
            "ogi" => before == b'l',
            "li" => matches!(
                before,
                b'c' | b'd' | b'e' | b'g' | b'h' | b'k' | b'm' | b'n' | b'r' | b't'
            ),
            _ => true,
        };
        if ok && stem >= r1 {
            replace(&mut w, stem, new);
        }
    }
    // 3
    if let Some((stem, suffix, new)) = longest(&w, &STEP3) {
        if stem >= r1 && (suffix != "ative" || stem >= r2) {
            replace(&mut w, stem, new);
        }
    }
    // 4
    if let Some((stem, suffix, _)) = longest(&w, &STEP4) {
        let ok = suffix != "ion" || (stem > 0 && matches!(w[stem - 1], b's' | b't'));
        if ok && stem >= r2 {
            w.truncate(stem);
        }
    }
    // 5
    if let Some((&last, rest)) = w.split_last() {
        let stem = rest.len();
        let cut = match last {
            b'e' => stem >= r2 || (stem >= r1 && !short_syllable(rest)),
            b'l' => stem >= r2 && rest.ends_with(b"l"),
            _ => false,
        };
        if cut {
            w.truncate(stem);
        }
    }
    steps.ok()?;
    w.make_ascii_lowercase();
    Ok(text(w))
}
