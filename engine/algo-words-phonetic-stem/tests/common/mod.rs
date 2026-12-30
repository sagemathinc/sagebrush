//! The crate's functions as a caller who never stops them sees them.
#![allow(dead_code)]
pub use sagebrush_phonetic_stem::*;
use sagebrush_phonetic_stem as s;

macro_rules! never {
    ($($name:ident($($a:ident: $t:ty),*) -> $r:ty;)*) => {
        $(pub fn $name($($a: $t),*) -> $r { s::$name($($a,)* &mut || false) })*
    };
}
never! {
    fold(w: &str) -> Result<String, Error>;
    fold_keep_apostrophe(w: &str) -> Result<String, Error>;
    porter_stem(w: &str, rules: PorterRules) -> Result<String, Error>;
    porter2_stem(w: &str) -> Result<String, Error>;
    soundex(w: &str, variant: SoundexVariant) -> Result<String, Error>;
    nysiis(w: &str, max_len: Option<usize>) -> Result<String, Error>;
    metaphone(w: &str, rules: MetaphoneRules, max_len: Option<usize>) -> Result<String, Error>;
    cologne(w: &str) -> Result<String, Error>;
    match_rating_codex(w: &str) -> Result<String, Error>;
    match_rating_compare(a: &str, b: &str) -> Result<Option<MatchRating>, Error>;
    syllables(w: &str) -> Result<usize, Error>;
    text_counts(t: &str, abbreviations: &Abbreviations) -> Result<TextCounts, Error>;
    tokens(t: &str) -> Result<Vec<Token>, Error>;
    word_boundaries(t: &str) -> Result<Vec<usize>, Error>;
    sentences(t: &str, abbreviations: &Abbreviations) -> Result<Vec<std::ops::Range<usize>>, Error>;
    remove_stop_words(t: &str, tokens: &[Token], stop_words: &StopWords) -> Result<Vec<Token>, Error>;
    guess(document: &Profile, categories: &[Profile], margin: f64) -> Result<Guess, Error>;
}
pub fn distance(document: &Profile, category: &Profile, missing: u32) -> u64 {
    s::distance(document, category, missing, &mut || false).unwrap()
}
pub fn abbreviations<'a>(list: impl IntoIterator<Item = &'a str>) -> Result<Abbreviations<'a>, Error> {
    Abbreviations::new(list, &mut || false)
}
pub fn stop_words<'a>(list: impl IntoIterator<Item = &'a str>, ignore_case: bool) -> Result<StopWords<'a>, Error> {
    StopWords::new(list, ignore_case, &mut || false)
}
pub fn from_text(t: &str, size: usize) -> Result<Profile, Error> {
    Profile::from_text(t, size, &mut || false)
}
pub fn from_ranked<'a>(list: impl IntoIterator<Item = &'a str>) -> Result<Profile, Error> {
    Profile::from_ranked(list, &mut || false)
}
pub fn ranked(p: &Profile) -> Vec<String> {
    p.ranked(&mut || false).unwrap()
}
