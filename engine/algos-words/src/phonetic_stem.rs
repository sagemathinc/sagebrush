//! Stems, phonetic codes, words and sentences, readability and language profiles (engine/algo-words-phonetic-stem), for
//! lib/_packs/words_phonetic_stem.py.
//!
//! Words come in one array, UTF-8 with a line feed between them, since a call for each would cost more than the work;
//! the codes go back in the same way.  N-grams have a NUL after each.
//!
//! What calls need: a list that doubles counts as four times what it holds in the end.  It may have twice the room, and
//! what it had before, 1, 1/2, 1/4 ..., is freed in pieces that are each too small for the next.

use algohost::*;
use sagebrush_phonetic_stem as text;
use sagebrush_phonetic_stem::{Abbreviations, Error, MetaphoneRules, PorterRules, Profile, SoundexVariant, StopWords, Tokens};

/// (0: what is wrong with a list; the Python file has checked everything else before)
fn code(e: Error) -> i32 {
    match e {
        Error::Cancelled => STOPPED,
        Error::BadParameter(_) => own(0),
        Error::NoWords | Error::NoSentences | Error::EmptyProfile => HOST,
    }
}

fn utf8(bytes: &[u8]) -> Result<&str, i32> {
    std::str::from_utf8(bytes).map_err(|_| HOST)
}

/// Polls after every 2^16 bytes of words, which one by one are too short to.
#[derive(Default)]
struct Meter(usize);

impl Meter {
    fn word(&mut self, w: &str) -> Result<(), i32> {
        self.0 += w.len() + 1;
        if self.0 < 1 << 16 {
            return Ok(());
        }
        self.0 = 0;
        if stop() { Err(STOPPED) } else { Ok(()) }
    }
}

/// A code of each word.  Array: the words.  Numbers: which code (the list in `run`), its greatest length or 0, how many
/// words.  Result: the codes.
pub const CODES: Kernel = Kernel {
    name: "text-words",
    what: "Coding words",
    // A code has at most two letters for a byte, or the four of a Soundex: r with the line feeds, in a list that doubles.
    // Of one word there are at most six copies at a time: Metaphone's two, and its code in a list that doubles.
    need: |x, len| {
        let (&[_, _, words], &[n]) = (x, len) else { return Need::default() };
        let r = 2.0 * n + 5.0 * words;
        Need { work: 6.0 * n + 4.0 * r + 256.0, largest: 2.0 * r, results: r }
    },
    run: |call| {
        let [which, most, words] = call.numbers()?;
        let most = (most > 0.0).then_some(most as usize);
        let held = call.u8s(0)?;
        let mut out: Vec<u8> = Vec::new();
        let (mut meter, mut n) = (Meter::default(), 0.0);
        for w in utf8(&held)?.split('\n') {
            if n > 0.0 {
                out.push(b'\n');
            }
            n += 1.0;
            let c = match which as u32 {
                0 => text::fold(w, &mut stop),
                1 => text::fold_keep_apostrophe(w, &mut stop),
                2 => text::porter_stem(w, PorterRules::Original, &mut stop),
                3 => text::porter_stem(w, PorterRules::Revised, &mut stop),
                4 => text::porter_stem(w, PorterRules::Literal, &mut stop),
                5 => text::porter2_stem(w, &mut stop),
                6 => text::soundex(w, SoundexVariant::American, &mut stop),
                7 => text::soundex(w, SoundexVariant::Simplified, &mut stop),
                8 => text::soundex(w, SoundexVariant::MySql, &mut stop),
                9 => text::nysiis(w, most, &mut stop),
                10 => text::metaphone(w, MetaphoneRules::Philips, most, &mut stop),
                11 => text::metaphone(w, MetaphoneRules::SilentGh, most, &mut stop),
                12 => text::cologne(w, &mut stop),
                13 => text::match_rating_codex(w, &mut stop),
                _ => return Err(HOST),
            };
            out.extend_from_slice(c.map_err(code)?.as_bytes());
            meter.word(w)?;
        }
        if n != words {
            return Err(HOST);
        }
        let size = out.len();
        call.give(Array::U8(out), &[size])
    },
};

/// The estimated syllables of each word.  Array: the words.  Number: how many.  Result: uint32.
pub const SYLLABLES: Kernel = Kernel {
    name: "text-syllables",
    what: "Counting syllables",
    need: |x, len| {
        let (&[words], &[n]) = (x, len) else { return Need::default() };
        Need { work: n + 4.0 * words, largest: n.max(4.0 * words), results: 4.0 * words }
    },
    run: |call| {
        let [words] = call.numbers()?;
        let held = call.u8s(0)?;
        let mut out: Vec<u32> = Vec::with_capacity(words as usize);
        let mut meter = Meter::default();
        for w in utf8(&held)?.split('\n') {
            if out.len() == words as usize {
                return Err(HOST);
            }
            out.push(text::syllables(w, &mut stop).map_err(code)? as u32);
            meter.word(w)?;
        }
        let n = out.len();
        call.give(Array::U32(out), &[n])
    },
};

/// Pairs of names by match rating.  Arrays: the first names, the second ones.  Number: how many pairs.  Result: a row
/// (rating, least rating, 0 can't be compared, 1 no match, 2 a match) for each, uint8.
pub const COMPARE: Kernel = Kernel {
    name: "text-compare",
    what: "Comparing names",
    // (each name folded, and its letters without vowels in a list that doubles)
    need: |x, len| {
        let (&[pairs], &[a, b]) = (x, len) else { return Need::default() };
        Need { work: 5.0 * (a + b) + 3.0 * pairs + 256.0, largest: 2.0 * a.max(b).max(2.0 * pairs), results: 3.0 * pairs }
    },
    run: |call| {
        let [pairs] = call.numbers()?;
        let (a, b) = (call.u8s(0)?, call.u8s(1)?);
        let mut out: Vec<u8> = Vec::with_capacity(3 * pairs as usize);
        let mut meter = Meter::default();
        for (a, b) in utf8(&a)?.split('\n').zip(utf8(&b)?.split('\n')) {
            out.extend(match text::match_rating_compare(a, b, &mut stop).map_err(code)? {
                None => [0, 0, 0],
                Some(m) => [m.rating as u8, m.minimum as u8, 1 + u8::from(m.matched)],
            });
            meter.word(a)?;
            meter.word(b)?;
        }
        call.give(Array::U8(out), &[pairs as usize, 3])
    },
};

/// The entries of a list, or none.
fn entries(held: &Option<Vec<u8>>) -> Result<Vec<&str>, i32> {
    held.as_deref().map_or(Ok(Vec::new()), |b| Ok(utf8(b)?.split('\n').collect()))
}

/// What a list of `n` entries takes: their places in a list that doubles (32 bytes each), and a table of them, which has at
/// most 16/7 places an entry (13 bytes each with a text of its own, else 9).
fn listed(n: f64) -> f64 {
    62.0 * n + 256.0
}

/// The words, numbers, spaces and signs of a text.  Arrays: the text, a list of stop words or None.  Numbers: 1 to ignore
/// case, the characters of the text, the entries of the list.  Results: where each piece ends, in characters (uint32), and its
/// kind (uint8): 0 word, 1 number, 2 space, 3 anything else, 4 stop word.
pub const TOKENS: Kernel = Kernel {
    name: "text-tokens",
    what: "Splitting a text into words",
    // Up to a piece a character, 5 bytes in lists that double.  With a stop list, the lower case of its entries and of a
    // word, which may be longer than they, so in texts that grow (and what the heap rounds up for each).
    need: |x, len| {
        let (&[_, chars, stops], &[n, list]) = (x, len) else { return Need::default() };
        let more = if stops > 0.0 { 4.0 * (n + list) + 24.0 * stops + listed(stops) } else { 0.0 };
        Need { work: 20.0 * chars + more, largest: (8.0 * chars).max(more), results: 5.0 * chars }
    },
    run: |call| {
        let [ignore_case, _, _] = call.numbers()?;
        let (held, list) = (call.u8s(0)?, call.u8s_or_none(1)?);
        let stops = StopWords::new(entries(&list)?, ignore_case != 0.0, &mut stop).map_err(code)?;
        let t = utf8(&held)?;
        let (mut ends, mut kinds, mut at) = (Vec::new(), Vec::new(), 0);
        let mut asked = stop;
        let mut pieces = Tokens::new(t, &mut asked);
        while let Some(p) = pieces.next() {
            at += p.text(t).chars().count() as u32;
            ends.push(at);
            kinds.push(if list.is_some() && stops.removes(&p, &mut pieces) { 4 } else { p.kind as u8 });
        }
        pieces.ok().map_err(code)?;
        let n = ends.len();
        call.give(Array::U32(ends), &[n])?;
        call.give(Array::U8(kinds), &[n])
    },
};

/// The sentences of a text.  Arrays: the text, a list of abbreviations or None.  Numbers: the characters of the text, the
/// entries of the list.  Result: where each ends, in characters (uint32).
pub const SENTENCES: Kernel = Kernel {
    name: "text-sentences",
    what: "Splitting a text into sentences",
    // (up to one a character: 8 bytes in a list that doubles, and the result)
    need: |x, len| {
        let (&[chars, list], &[_, _]) = (x, len) else { return Need::default() };
        Need { work: 36.0 * chars + listed(list), largest: (16.0 * chars).max(listed(list)), results: 4.0 * chars }
    },
    run: |call| {
        let (held, list) = (call.u8s(0)?, call.u8s_or_none(1)?);
        let abbreviations = Abbreviations::new(entries(&list)?, &mut stop).map_err(code)?;
        let t = utf8(&held)?;
        let all = text::sentences(t, &abbreviations, &mut stop).map_err(code)?;
        let (mut ends, mut at, mut meter) = (Vec::with_capacity(all.len()), 0, Meter::default());
        for r in all {
            let s = t.get(r).ok_or(HOST)?;
            at += s.chars().count() as u32;
            ends.push(at);
            meter.word(s)?;
        }
        let n = ends.len();
        call.give(Array::U32(ends), &[n])
    },
};

/// The counts and the readability of a text.  Arrays and numbers as for the sentences.  Results: words, sentences, letters,
/// characters, syllables, words of three or more, and of these the hard ones; then, if there are words, reading ease,
/// Kincaid's grade, fog, SMOG, Coleman-Liau and the automated index.
pub const COUNTS: Kernel = Kernel {
    name: "text-counts",
    what: "Counting a text's words and sentences",
    // (the sentences, and one word at a time folded)
    need: |x, len| {
        let (&[chars, list], &[n, _]) = (x, len) else { return Need::default() };
        Need { work: 32.0 * chars + n + listed(list) + 256.0, largest: (16.0 * chars).max(n).max(listed(list)), results: 104.0 }
    },
    run: |call| {
        let (held, list) = (call.u8s(0)?, call.u8s_or_none(1)?);
        let abbreviations = Abbreviations::new(entries(&list)?, &mut stop).map_err(code)?;
        let c = text::text_counts(utf8(&held)?, &abbreviations, &mut stop).map_err(code)?;
        let counts = [c.words, c.sentences, c.letters, c.characters, c.syllables, c.polysyllables, c.complex_words];
        call.give_f64s(counts.iter().map(|&n| n as f64).collect())?;
        if c.words == 0 {
            return call.give_f64s(Vec::new());
        }
        let values = [
            c.flesch_reading_ease(),
            c.flesch_kincaid_grade(),
            c.gunning_fog(),
            c.smog(),
            c.coleman_liau(),
            c.automated_readability(),
        ];
        call.give_f64s(values.into_iter().collect::<Result<_, _>>().map_err(code)?)
    },
};

const RUN: f64 = 65536.0;

/// The most frequent n-grams of a text.  Array: the text.  Numbers: how many at most, the characters of the text in small
/// letters, how many different ones can be in its words (the blank among them).  Result: the n-grams, a NUL after each.
pub const PROFILE: Kernel = Kernel {
    name: "text-profile",
    what: "Counting n-grams",
    // Windows of five characters, w of them: one a letter, one a word; u different ones.  They are sorted 2^16 at a time (20
    // bytes each, and 24 for the different ones, both in lists that double: 176) and joined in runs, each more than twice as long as
    // the next, so that all have at most 2 u + 2^16 entries of 24 bytes, twice while two are joined.  Then the n-grams, up
    // to five a window, in the same way, but each run cut to the k that are asked for, beside the windows.  At the end the k
    // with their table (16/7 places of 25 bytes) and as text (21 bytes, in a list that doubles).  And one word in small letters.
    need: |x, len| {
        let (&[size, chars, letters], &[n]) = (x, len) else { return Need::default() };
        let w = 1.5 * chars + 2.0;
        let u = w.min(letters.powi(5));
        let (grams, windows) = (5.0 * u, w.min(2.0 * u + RUN));
        let k = size.min(grams);
        let (first, tops) = (48.0 * windows, 24.0 * u + 120.0 * grams.min(RUN) + 48.0 * grams.min(2.0 * k + RUN));
        Need {
            work: 4.0 * n + 176.0 * w.min(RUN) + first.max(tops).max(185.0 * k) + 1024.0,
            largest: (2.0 * n).max(24.0 * windows).max(24.0 * grams.min(2.0 * k + RUN)).max(58.0 * k),
            results: 21.0 * k,
        }
    },
    run: |call| {
        let [size, _, _] = call.numbers()?;
        let held = call.u8s(0)?;
        let p = Profile::from_text(utf8(&held)?, size as usize, &mut stop).map_err(code)?;
        let (mut out, mut meter) = (String::new(), Meter::default());
        for g in p.grams() {
            out.extend(g);
            out.push('\0');
            meter.word("ngram")?;
        }
        let n = out.len();
        call.give(Array::U8(out.into_bytes()), &[n])
    },
};

/// How far a document's profile is from those of the categories.  Arrays: its n-grams, those of all categories, how many
/// each has (uint32); a NUL after each n-gram.  Numbers: the n-grams of the document, those of all categories, the margin, and
/// what an n-gram costs that a category lacks, or -1 to rank them.  Results: the distances; for a ranking, nearest first, with the
/// categories' numbers (uint32), and 1 if the nearest is far enough ahead.
pub const GUESS: Kernel = Kernel {
    name: "text-guess",
    what: "Comparing n-gram profiles",
    // (an n-gram is 20 bytes in a list that doubles, and has at most 16/7 places of 25 bytes in a table)
    need: |x, len| {
        let (&[document, all, _, _], &[_, _, categories]) = (x, len) else { return Need::default() };
        Need { work: 138.0 * (document + all) + 400.0 * (categories + 1.0), largest: 58.0 * document.max(all) + 80.0 * categories, results: 12.0 * categories + 8.0 }
    },
    run: |call| {
        let [size, _, margin, missing] = call.numbers()?;
        let (document, all, sizes) = (call.u8s(0)?, call.u8s(1)?, call.u32s(2)?);
        let document = Profile::from_ranked(utf8(&document)?.split_terminator('\0'), &mut stop).map_err(code)?;
        let mut list = utf8(&all)?.split_terminator('\0');
        let mut categories = Vec::with_capacity(sizes.len());
        for &n in &sizes {
            let p = Profile::from_ranked(list.by_ref().take(n as usize), &mut stop).map_err(code)?;
            if p.len() != n as usize {
                return Err(HOST);
            }
            categories.push(p);
        }
        if document.len() != size as usize || list.next().is_some() {
            return Err(HOST);
        }
        if missing >= 0.0 {
            let one = |c| text::distance(&document, c, missing as u32, &mut stop).map(|d| d as f64);
            return call.give_f64s(categories.iter().map(one).collect::<Result<_, _>>().map_err(code)?);
        }
        let g = text::guess(&document, &categories, margin, &mut stop).map_err(code)?;
        call.give_f64s(g.ranking.iter().map(|r| r.1 as f64).collect())?;
        call.give_u32s(g.ranking.iter().map(|r| r.0).collect())?;
        call.give_u32s(vec![usize::from(g.decided)])
    },
};
