use crate::error::{Cancel, Error, Steps};
use crate::tables::*;
use std::borrow::Cow;
use std::collections::HashSet;
use std::ops::Range;

fn class(table: &[(u32, u32, u8)], c: char) -> u8 {
    let c = c as u32;
    let i = table.partition_point(|r| r.1 < c);
    match table.get(i) {
        Some(r) if r.0 <= c => r.2,
        _ => 0,
    }
}

// ---- words

/// Word_Break class with the pictographic bit.
fn wb(c: char) -> u8 {
    if c.is_ascii_alphabetic() {
        WB_ALETTER
    } else {
        class(&WORD_BREAK, c)
    }
}

fn ah(k: u8) -> bool {
    k == WB_ALETTER || k == WB_HEBREW_LETTER
}
fn newline(k: u8) -> bool {
    k == WB_CR || k == WB_LF || k == WB_NEWLINE
}
fn ignored(k: u8) -> bool {
    k == WB_EXTEND || k == WB_FORMAT || k == WB_ZWJ
}
fn mid_letter(k: u8) -> bool {
    k == WB_MIDLETTER || k == WB_MIDNUMLET || k == WB_SINGLE_QUOTE
}
fn mid_num(k: u8) -> bool {
    k == WB_MIDNUM || k == WB_MIDNUMLET || k == WB_SINGLE_QUOTE
}

/// What a token holds.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum TokenKind {
    /// At least one alphabetic character.
    Word,
    /// No alphabetic, but at least one numeric character.
    Number,
    /// White space only.
    Space,
    /// Anything else: punctuation, symbols, emoji, controls.
    Punctuation,
}

/// A piece of a text between two word boundaries, as a byte range.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Token {
    pub start: usize,
    pub end: usize,
    pub kind: TokenKind,
}

impl Token {
    /// The token's text; empty when the range does not fit `text`.
    pub fn text<'a>(&self, text: &'a str) -> &'a str {
        text.get(self.start..self.end).unwrap_or("")
    }
}

/// Iterator over the tokens of a text; needs no memory that grows with the text. It also ends when `cancel` says so:
/// [`Tokens::ok`] tells.
pub struct Tokens<'a> {
    text: &'a str,
    pos: usize,
    pub(crate) steps: Steps<'a>,
}

impl<'a> Tokens<'a> {
    pub fn new(text: &'a str, cancel: Cancel<'a>) -> Self {
        Tokens { text, pos: 0, steps: Steps::new(cancel) }
    }

    /// An error if `cancel` ended the tokens.
    pub fn ok(&self) -> Result<(), Error> {
        self.steps.ok()
    }
}

/// End of the segment that starts at a boundary: byte length of the first segment of `s`.
/// A boundary makes everything before it irrelevant, except the number of regional indicators,
/// and a boundary between two of them always has an even number before it.
fn first_word_segment(s: &str, steps: &mut Steps) -> usize {
    let mut it = s.char_indices();
    let Some((_, c)) = it.next() else { return 0 };
    let mut raw = wb(c); // class of the character just before
    let mut prev = raw & !PICT; // the same, not counting ignored characters
    let mut before = 0; // the one before that
    let mut flags = usize::from(prev == WB_REGIONAL_INDICATOR);
    while let Some((i, c)) = it.next() {
        if !steps.go(1) {
            break;
        }
        let full = wb(c);
        let k = full & !PICT;
        let r = raw & !PICT;
        raw = full;
        if r == WB_CR && k == WB_LF {
            prev = k;
            continue; // WB3
        }
        if newline(r) || newline(k) {
            return i; // WB3a, WB3b
        }
        if ignored(k) {
            continue; // WB4
        }
        let mut next = || {
            let ahead = it.clone().take_while(|_| steps.go(1));
            ahead.map(|(_, c)| wb(c) & !PICT).find(|&k| !ignored(k)).unwrap_or(0)
        };
        let join = (r == WB_ZWJ && full & PICT != 0) // WB3c
            || (r == WB_WSEGSPACE && k == WB_WSEGSPACE) // WB3d
            || (ah(prev) && ah(k)) // WB5
            || (ah(prev) && mid_letter(k) && ah(next())) // WB6
            || (ah(before) && mid_letter(prev) && ah(k)) // WB7
            || (prev == WB_HEBREW_LETTER && k == WB_SINGLE_QUOTE) // WB7a
            || (prev == WB_HEBREW_LETTER && k == WB_DOUBLE_QUOTE && next() == WB_HEBREW_LETTER) // WB7b
            || (before == WB_HEBREW_LETTER && prev == WB_DOUBLE_QUOTE && k == WB_HEBREW_LETTER) // WB7c
            || (k == WB_NUMERIC && (prev == WB_NUMERIC || ah(prev))) // WB8, WB9
            || (prev == WB_NUMERIC && ah(k)) // WB10
            || (before == WB_NUMERIC && mid_num(prev) && k == WB_NUMERIC) // WB11
            || (prev == WB_NUMERIC && mid_num(k) && next() == WB_NUMERIC) // WB12
            || (prev == WB_KATAKANA && k == WB_KATAKANA) // WB13
            || (k == WB_EXTENDNUMLET
                && (ah(prev) || matches!(prev, WB_NUMERIC | WB_KATAKANA | WB_EXTENDNUMLET))) // WB13a
            || (prev == WB_EXTENDNUMLET && (ah(k) || k == WB_NUMERIC || k == WB_KATAKANA)) // WB13b
            || (prev == WB_REGIONAL_INDICATOR && k == WB_REGIONAL_INDICATOR && flags % 2 == 1); // WB15, WB16
        if !join {
            return i; // WB999
        }
        flags = if k == WB_REGIONAL_INDICATOR { flags + 1 } else { 0 };
        before = prev;
        prev = k;
    }
    s.len()
}

fn kind(s: &str, steps: &mut Steps) -> TokenKind {
    let mut number = false;
    let mut space = true;
    for c in s.chars() {
        if !steps.go(1) {
            break;
        }
        if c.is_alphabetic() {
            return TokenKind::Word;
        }
        number |= c.is_numeric();
        space &= c.is_whitespace();
    }
    if number {
        TokenKind::Number
    } else if space {
        TokenKind::Space
    } else {
        TokenKind::Punctuation
    }
}

impl Iterator for Tokens<'_> {
    type Item = Token;
    fn next(&mut self) -> Option<Token> {
        let rest = self.text.get(self.pos..).filter(|r| !r.is_empty())?;
        let n = first_word_segment(rest, &mut self.steps);
        let start = self.pos;
        let kind = kind(&rest[..n], &mut self.steps);
        self.ok().ok()?;
        self.pos += n;
        Some(Token { start, end: self.pos, kind })
    }
}

/// All tokens of the text; they cover it without gaps.
pub fn tokens(text: &str, cancel: Cancel) -> Result<Vec<Token>, Error> {
    let mut it = Tokens::new(text, cancel);
    let all = it.by_ref().collect();
    it.ok()?;
    Ok(all)
}

/// Byte offsets of the default word boundaries (UAX 29); none for the empty text.
pub fn word_boundaries(text: &str, cancel: Cancel) -> Result<Vec<usize>, Error> {
    let mut out = Vec::new();
    let mut it = Tokens::new(text, cancel);
    for (i, t) in it.by_ref().enumerate() {
        if i == 0 {
            out.push(0);
        }
        out.push(t.end);
    }
    it.ok()?;
    Ok(out)
}

// ---- sentences

/// Abbreviations after which a full stop does not end a sentence.
#[derive(Debug, Clone, Default)]
pub struct Abbreviations<'a> {
    set: HashSet<&'a str>,
    longest: usize,
}

fn abbreviation_char(c: char) -> bool {
    c.is_alphanumeric() || c == '.'
}

impl<'a> Abbreviations<'a> {
    /// Entries like "Dr" or "e.g"; full stops at their end are taken off. Case counts.
    pub fn new(list: impl IntoIterator<Item = &'a str>, cancel: Cancel) -> Result<Self, Error> {
        let list = list.into_iter();
        // (room for all at once: a table that grows can't be stopped)
        let mut a = Abbreviations { set: HashSet::with_capacity(list.size_hint().0), longest: 0 };
        let mut steps = Steps::new(cancel);
        for s in list {
            let s = s.trim_end_matches(|c| {
                steps.go(1) && c == '.'
            });
            let ok = |c| {
                steps.go(1) && abbreviation_char(c)
            };
            let good = !s.is_empty() && s.chars().all(ok);
            steps.ok()?;
            if !good {
                return Err(Error::BadParameter("an abbreviation must consist of letters, digits and full stops"));
            }
            a.longest = a.longest.max(s.len());
            steps.go(s.len()); // hashed
            a.set.insert(s);
        }
        steps.ok()?;
        Ok(a)
    }

    /// Whether the longest run of letters, digits and full stops at the end of `before`, the text from
    /// the start of the sentence to a full stop, is an entry.
    fn matches(&self, before: &str, steps: &mut Steps) -> bool {
        let mut start = before.len();
        for (i, c) in before.char_indices().rev() {
            if !steps.go(1) || !abbreviation_char(c) {
                break;
            }
            start = i;
            if before.len() - start > self.longest {
                return false;
            }
        }
        steps.go(before.len() - start); // hashed
        self.set.contains(&before[start..])
    }
}

fn sb(c: char) -> u8 {
    if c.is_ascii_lowercase() {
        SB_LOWER
    } else {
        class(&SENTENCE_BREAK, c)
    }
}

/// How far a possible sentence end has got.
#[derive(Clone, Copy, PartialEq, Eq, PartialOrd, Ord)]
enum End {
    None,
    Term,
    Close,
    Space,
}

/// Byte ranges of the sentences (UAX 29 default boundaries, with abbreviations); they cover the text.
/// Every line break ends a sentence, also one that only wraps a line.
pub fn sentences(text: &str, abbreviations: &Abbreviations, cancel: Cancel) -> Result<Vec<Range<usize>>, Error> {
    let mut out = Vec::new();
    let mut start = 0;
    let mut raw = 0; // class of the character just before
    let mut prev = 0; // the same, not counting ignored characters
    let mut end = End::None;
    let mut aterm = false; // the terminator is of class ATerm
    let mut cased_before = false; // an upper or lower case letter stands before the terminator
    let mut stop = None; // offset of the terminator when it is a full stop with only spaces after it
    let mut it = text.char_indices();
    let mut steps = Steps::new(cancel);
    while let Some((i, c)) = it.next() {
        if !steps.go(1) {
            break;
        }
        let k = sb(c);
        let para = |k: u8| matches!(k, SB_SEP | SB_CR | SB_LF);
        let term = k == SB_ATERM || k == SB_STERM;
        let mut brk = false;
        if i == 0 || (raw == SB_CR && k == SB_LF) {
            // SB1, SB3
        } else if para(raw) {
            brk = true; // SB4
        } else if k == SB_EXTEND || k == SB_FORMAT {
            raw = k;
            continue; // SB5
        } else if end != End::None {
            let mut lower_follows = || {
                std::iter::once(k)
                    .chain(it.clone().take_while(|_| steps.go(1)).map(|(_, c)| sb(c)))
                    .find(|&k| para(k) || matches!(k, SB_OLETTER | SB_UPPER | SB_LOWER | SB_ATERM | SB_STERM))
                    == Some(SB_LOWER)
            };
            let join = (end == End::Term && aterm && k == SB_NUMERIC) // SB6
                || (end == End::Term && aterm && cased_before && k == SB_UPPER) // SB7
                || k == SB_SCONTINUE || term // SB8a
                || (end <= End::Close && k == SB_CLOSE) // SB9
                || k == SB_SP || para(k) // SB9, SB10
                || (aterm && lower_follows()); // SB8
            brk = !join // SB11
                && !stop.is_some_and(|p| abbreviations.matches(&text[start..p], &mut steps));
        }
        if brk {
            out.push(start..i);
            start = i;
            end = End::None;
        }
        // where the possible sentence end stands after this character
        if term {
            end = End::Term;
            aterm = k == SB_ATERM;
            cased_before = prev == SB_UPPER || prev == SB_LOWER;
            stop = (c == '.').then_some(i);
        } else if k == SB_CLOSE && (end == End::Term || end == End::Close) {
            end = End::Close;
            stop = None;
        } else if k == SB_SP && end != End::None {
            end = End::Space;
        } else {
            end = End::None;
        }
        raw = k;
        prev = k;
    }
    steps.ok()?;
    if start < text.len() {
        out.push(start..text.len());
    }
    Ok(out)
}

// ---- stop words

/// `str::to_lowercase` with cancel checks. Only a capital sigma depends on its neighbours; a string with
/// one goes to the library as a whole.
pub(crate) fn lower(s: &str, steps: &mut Steps) -> String {
    steps.go(s.len()); // read by the library
    if s.contains('\u{3a3}') {
        return s.to_lowercase();
    }
    let mut out = String::with_capacity(s.len());
    for c in s.chars().take_while(|_| steps.go(1)) {
        out.extend(c.to_lowercase());
    }
    out
}

/// A supplied list of stop words.
#[derive(Debug, Clone, Default)]
pub struct StopWords<'a> {
    set: HashSet<Cow<'a, str>>,
    longest: usize,
    ignore_case: bool,
}

impl<'a> StopWords<'a> {
    /// With `ignore_case`, list and text are compared in lower case.
    pub fn new(list: impl IntoIterator<Item = &'a str>, ignore_case: bool, cancel: Cancel) -> Result<Self, Error> {
        let list = list.into_iter();
        let mut set = HashSet::with_capacity(list.size_hint().0);
        let mut longest = 0;
        let mut steps = Steps::new(cancel);
        for s in list {
            let s = if ignore_case { Cow::Owned(lower(s, &mut steps)) } else { Cow::Borrowed(s) };
            steps.go(s.len() + 1); // hashed
            steps.ok()?;
            longest = longest.max(s.len());
            set.insert(s);
        }
        Ok(StopWords { set, longest, ignore_case })
    }

    pub fn contains(&self, word: &str, cancel: Cancel) -> Result<bool, Error> {
        let mut steps = Steps::new(cancel);
        let found = self.has(word, &mut steps);
        steps.ok()?;
        Ok(found)
    }

    /// What [`remove_stop_words`] asks of a token, for a caller that goes on through `tokens`.
    pub fn removes(&self, t: &Token, tokens: &mut Tokens) -> bool {
        t.kind == TokenKind::Word && self.has(t.text(tokens.text), &mut tokens.steps)
    }

    fn has(&self, word: &str, steps: &mut Steps) -> bool {
        // a character has at most 4 bytes and its lower case at least 1, so a longer word can't match
        if word.len() / 4 > self.longest {
            return false;
        }
        steps.go(word.len()); // hashed
        if self.ignore_case {
            self.set.contains(lower(word, steps).as_str())
        } else {
            self.set.contains(word)
        }
    }
}

/// The tokens that are not stop words, in order; only tokens of kind `Word` can go.
pub fn remove_stop_words(text: &str, tokens: &[Token], stop_words: &StopWords, cancel: Cancel) -> Result<Vec<Token>, Error> {
    let mut out = Vec::new();
    let mut steps = Steps::new(cancel);
    for t in tokens {
        if !steps.go(1) {
            break;
        }
        let s = text
            .get(t.start..t.end)
            .ok_or(Error::BadParameter("a token does not lie in the text"))?;
        if t.kind != TokenKind::Word || !stop_words.has(s, &mut steps) {
            out.push(*t);
        }
    }
    steps.ok()?;
    Ok(out)
}
