//! Word normalisation: Porter and Porter2 stemming, Soundex, NYSIIS, Metaphone, Cologne phonetics,
//! match rating, Unicode word and sentence splitting, readability formulas and an n-gram language
//! guess. A long call asks its `cancel` callback now and then. The exact rules, the open points and the sources are in SPEC.md and PROVENANCE.md.

mod codes;
mod error;
mod fold;
mod lang;
mod metaphone;
mod porter;
mod porter2;
mod readability;
mod segment;
mod tables;

pub use codes::{
    cologne, match_rating_codex, match_rating_compare, nysiis, soundex, MatchRating, SoundexVariant,
};
pub use error::{Cancel, Error};
pub use fold::{fold, fold_keep_apostrophe};
pub use lang::{distance, guess, Guess, Profile};
pub use metaphone::{metaphone, MetaphoneRules};
pub use porter::{porter_stem, PorterRules};
pub use porter2::porter2_stem;
pub use readability::{syllables, text_counts, TextCounts};
pub use segment::{
    remove_stop_words, sentences, tokens, word_boundaries, Abbreviations, StopWords, Token,
    TokenKind, Tokens,
};
