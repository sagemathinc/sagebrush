use crate::error::{Cancel, Error, Steps};
use crate::fold::letters;
use crate::segment::{sentences, Abbreviations, TokenKind, Tokens};

fn vowel(b: u8) -> bool {
    matches!(b, b'a' | b'e' | b'i' | b'o' | b'u' | b'y')
}

fn estimate(w: &[u8], steps: &mut Steps) -> usize {
    let mut groups = 0;
    let mut inside = false;
    for &b in w {
        if !steps.go(1) {
            break;
        }
        let v = vowel(b);
        groups += usize::from(v && !inside);
        inside = v;
    }
    if groups > 1 {
        // the part before a possibly silent -e, -es, -ed
        let silent = match w {
            [s @ .., b'e'] => Some((s, 0)),
            [s @ .., b'e', e @ (b's' | b'd')] => Some((s, *e)),
            _ => None,
        };
        if let Some(([rest @ .., c], ending)) = silent {
            let before = rest.last().copied().unwrap_or(0);
            let sounded = vowel(*c)
                || (*c == b'l' && before != 0 && !vowel(before) && before != b'l')
                || (ending == b's'
                    && (matches!(c, b's' | b'x' | b'z' | b'c' | b'g')
                        || (*c == b'h' && matches!(before, b'c' | b's'))))
                || (ending == b'd' && matches!(c, b't' | b'd'));
            if !sounded {
                groups -= 1;
            }
        }
    }
    groups
}

/// Estimated number of syllables of an English word, by the vowel-group rule of SPEC.md.
pub fn syllables(word: &str, cancel: Cancel) -> Result<usize, Error> {
    let steps = &mut Steps::new(cancel);
    let w = letters(word, false, steps)?;
    let n = estimate(&w, steps);
    steps.ok()?;
    Ok(n)
}

/// The counts that the readability formulas use.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default)]
pub struct TextCounts {
    /// Words and numbers.
    pub words: u64,
    /// Sentences in which at least one word or number starts.
    pub sentences: u64,
    /// Alphabetic characters of the words.
    pub letters: u64,
    /// Alphabetic and numeric characters of the words.
    pub characters: u64,
    /// Estimated syllables, at least 1 a word.
    pub syllables: u64,
    /// Words of three or more syllables.
    pub polysyllables: u64,
    /// Those that have three also without an ending -es, -ed or -ing.
    pub complex_words: u64,
}

/// Count words, sentences, letters and syllables.
///
/// Every line break ends a sentence (UAX 29). In a text with wrapped lines each line that holds a word is
/// therefore a sentence of its own, and the formulas give far too easy values: join the lines of a paragraph
/// first.
pub fn text_counts(text: &str, abbreviations: &Abbreviations, cancel: Cancel) -> Result<TextCounts, Error> {
    let mut n = TextCounts::default();
    let sentences = sentences(text, abbreviations, cancel)?;
    let mut ends = sentences.iter().map(|r| r.end).peekable();
    let mut counted = false; // the current sentence has a word
    let mut tokens = Tokens::new(text, cancel);
    while let Some(t) = tokens.next() {
        let steps = &mut tokens.steps; // counted on, together with the splitting
        if !matches!(t.kind, TokenKind::Word | TokenKind::Number) {
            continue;
        }
        while ends.next_if(|&e| e <= t.start).is_some() {
            steps.go(1);
            counted = false;
        }
        if !counted {
            n.sentences += 1;
            counted = true;
        }
        n.words += 1;
        let s = t.text(text);
        for c in s.chars() {
            if !steps.go(1) {
                break;
            }
            n.letters += u64::from(c.is_alphabetic());
            n.characters += u64::from(c.is_alphanumeric());
        }
        let w = letters(s, false, steps)?;
        let k = estimate(&w, steps);
        n.syllables += k.max(1) as u64;
        if k >= 3 {
            n.polysyllables += 1;
            let easy = match w.as_slice() {
                [stem @ .., b'e', b's' | b'd'] | [stem @ .., b'i', b'n', b'g'] => estimate(stem, steps) < 3,
                _ => false,
            };
            n.complex_words += u64::from(!easy);
        }
    }
    tokens.ok()?;
    Ok(n)
}

impl TextCounts {
    /// a / b for a denominator that is the number of words or sentences.
    fn per(a: u64, b: u64, e: Error) -> Result<f64, Error> {
        if b == 0 {
            Err(e)
        } else {
            Ok(a as f64 / b as f64)
        }
    }
    fn per_word(&self, a: u64) -> Result<f64, Error> {
        Self::per(a, self.words, Error::NoWords)
    }
    fn words_per_sentence(&self) -> Result<f64, Error> {
        Self::per(self.words, self.sentences, Error::NoSentences)
    }

    /// Flesch reading ease: about 0 (hard) to 100 (easy), not limited to that range.
    pub fn flesch_reading_ease(&self) -> Result<f64, Error> {
        Ok(206.835 - 1.015 * self.words_per_sentence()? - 84.6 * self.per_word(self.syllables)?)
    }
    /// Flesch-Kincaid grade level.
    pub fn flesch_kincaid_grade(&self) -> Result<f64, Error> {
        Ok(0.39 * self.words_per_sentence()? + 11.8 * self.per_word(self.syllables)? - 15.59)
    }
    /// Gunning's fog index.
    pub fn gunning_fog(&self) -> Result<f64, Error> {
        Ok(0.4 * (self.words_per_sentence()? + 100.0 * self.per_word(self.complex_words)?))
    }
    /// McLaughlin's SMOG grade, the count scaled to 30 sentences.
    pub fn smog(&self) -> Result<f64, Error> {
        let p = Self::per(self.polysyllables, self.sentences, Error::NoSentences)?;
        Ok(3.1291 + 1.0430 * (30.0 * p).sqrt())
    }
    /// Coleman-Liau index.
    pub fn coleman_liau(&self) -> Result<f64, Error> {
        Ok(5.88 * self.per_word(self.letters)? - 29.6 * self.per_word(self.sentences)? - 15.8)
    }
    /// Automated readability index (grade level form).
    pub fn automated_readability(&self) -> Result<f64, Error> {
        Ok(4.71 * self.per_word(self.characters)? + 0.5 * self.words_per_sentence()? - 21.43)
    }
}
