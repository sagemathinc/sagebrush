use crate::error::{text, Cancel, Error, Steps};
use crate::tables::BASE;

/// The word over a-z: accents removed, ß æ œ written out, everything else dropped.
pub fn fold(word: &str, cancel: Cancel) -> Result<String, Error> {
    letters(word, false, &mut Steps::new(cancel)).map(text)
}

/// As [`fold`], but `'` stays, and the apostrophes U+2018, U+2019 and U+201B become `'`.
pub fn fold_keep_apostrophe(word: &str, cancel: Cancel) -> Result<String, Error> {
    letters(word, true, &mut Steps::new(cancel)).map(text)
}

/// The folded word as bytes a-z (and `'`).
pub(crate) fn letters(word: &str, apostrophe: bool, steps: &mut Steps) -> Result<Vec<u8>, Error> {
    let mut out = Vec::with_capacity(word.len());
    for c in word.chars() {
        if !steps.go(1) {
            break;
        }
        if c.is_ascii() {
            if c.is_ascii_alphabetic() {
                out.push(c.to_ascii_lowercase() as u8);
            } else if c == '\'' && apostrophe {
                out.push(b'\'');
            }
        } else if let Ok(k) = BASE.binary_search_by_key(&(c as u32), |e| e.0) {
            out.extend_from_slice(BASE[k].1.as_bytes());
        } else if apostrophe && matches!(c, '\u{2018}' | '\u{2019}' | '\u{201b}') {
            out.push(b'\'');
        }
    }
    steps.ok()?;
    Ok(out)
}

/// The folded word in upper case, for the phonetic codes.
pub(crate) fn upper(word: &str, steps: &mut Steps) -> Result<Vec<u8>, Error> {
    let mut v = letters(word, false, steps)?;
    v.make_ascii_uppercase();
    Ok(v)
}

pub(crate) fn is_vowel_upper(b: u8) -> bool {
    matches!(b, b'A' | b'E' | b'I' | b'O' | b'U')
}
