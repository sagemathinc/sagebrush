use crate::error::{Cancel, Error, Steps};
use crate::segment::lower;
use std::cmp::Ordering;
use std::collections::HashMap;

/// An n-gram of 1 to 5 characters, filled up with NUL.
type Gram = [char; 5];

/// The most frequent n-grams of a text, most frequent first.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Profile {
    grams: Vec<Gram>,
    rank: HashMap<Gram, usize>,
}

/// A sort in pieces, so that it can be stopped and equal entries can be joined early: sorted runs, each more
/// than twice as long as the next.
struct Runs<T>(Vec<Vec<T>>);

impl<T> Runs<T> {
    /// One more sorted run; `all`: join everything into one.
    fn push(&mut self, mut run: Vec<T>, all: bool, merge: &mut dyn FnMut(&[T], &[T]) -> Vec<T>) {
        while let Some(before) = self.0.pop_if(|r| all || r.len() <= 2 * run.len()) {
            run = merge(&before, &run);
            run.shrink_to_fit();
        }
        self.0.push(run);
    }

    fn into_one(self) -> Vec<T> {
        self.0.into_iter().next().unwrap_or_default()
    }
}

/// The entries sorted at once.
const RUN: usize = 1 << 16;

/// The different windows of five characters in a text's words, in order, each with its number.
struct Windows {
    fresh: Vec<Gram>,
    runs: Runs<(Gram, usize)>,
}

impl Windows {
    /// The windows of a token of k letters and apostrophes, with one blank before it and four behind, that start in its
    /// first k + 1 places: their beginnings are its n-grams, which have at most n - 1 blanks behind.
    fn token(&mut self, token: &str, steps: &mut Steps) {
        let apostrophe = |c| c == '\'' || c == '\u{2019}';
        if !token.chars().any(|c| !steps.go(1) || !apostrophe(c)) {
            return;
        }
        // (lowered as a whole, because the small form of a capital sigma depends on its place in the word)
        let lower = lower(token, steps);
        let letters = lower.chars().map(|c| if apostrophe(c) { '\'' } else { c });
        let mut g = ['_'; 5];
        for (i, c) in std::iter::once('_').chain(letters).chain(['_'; 4]).enumerate() {
            if !steps.go(8) {
                return;
            }
            g.rotate_left(1);
            g[4] = c;
            if i >= 4 {
                self.fresh.push(g);
                if self.fresh.len() == RUN {
                    self.settle(false, steps);
                }
            }
        }
    }

    fn settle(&mut self, all: bool, steps: &mut Steps) {
        self.fresh.sort_unstable();
        let run = self.fresh.chunk_by(|a, b| a == b).map(|same| (same[0], same.len())).collect();
        self.fresh.clear();
        self.runs.push(run, all, &mut |a, b| {
            let mut out: Vec<(Gram, usize)> = Vec::with_capacity(a.len() + b.len());
            let (mut a, mut b) = (a.iter().peekable(), b.iter().peekable());
            while steps.go(1) {
                let order = match (a.peek(), b.peek()) {
                    (Some(x), Some(y)) => x.0.cmp(&y.0),
                    (Some(_), None) => Ordering::Less,
                    (None, Some(_)) => Ordering::Greater,
                    (None, None) => break,
                };
                let x = if order.is_le() { a.next() } else { None };
                let y = if order.is_ge() { b.next() } else { None };
                out.extend(x.or(y).map(|e| (e.0, x.map_or(0, |e| e.1) + y.map_or(0, |e| e.1))));
            }
            out
        });
    }
}

/// More frequent first, then by code points.
fn before(a: &(Gram, usize), b: &(Gram, usize)) -> Ordering {
    b.1.cmp(&a.1).then(a.0.cmp(&b.0))
}

/// The `size` first n-grams in that order.
struct Top {
    size: usize,
    fresh: Vec<(Gram, usize)>,
    runs: Runs<(Gram, usize)>,
}

impl Top {
    fn add(&mut self, e: (Gram, usize), steps: &mut Steps) {
        self.fresh.push(e);
        if self.fresh.len() == RUN {
            self.settle(false, steps);
        }
    }

    fn settle(&mut self, all: bool, steps: &mut Steps) {
        let size = self.size;
        self.fresh.sort_unstable_by(before);
        let run = self.fresh.iter().take(size).copied().collect();
        self.fresh.clear();
        self.runs.push(run, all, &mut |a, b| {
            let mut out = Vec::with_capacity((a.len() + b.len()).min(size));
            let (mut a, mut b) = (a.iter().peekable(), b.iter().peekable());
            while out.len() < size && steps.go(1) {
                let first = match (a.peek(), b.peek()) {
                    (Some(x), Some(y)) => before(x, y).is_lt(),
                    (x, _) => x.is_some(),
                };
                match if first { a.next() } else { b.next() } {
                    Some(e) => out.push(*e),
                    None => break,
                }
            }
            out
        });
    }
}

impl Profile {
    fn new(grams: Vec<Gram>, steps: &mut Steps) -> Result<Self, Error> {
        let mut rank = HashMap::with_capacity(grams.len());
        rank.extend(grams.iter().enumerate().take_while(|_| steps.go(1)).map(|(i, g)| (*g, i)));
        steps.ok()?;
        Ok(Profile { grams, rank })
    }

    /// The `size` most frequent 1- to 5-grams of the words of a text (Cavnar and Trenkle: 300).
    pub fn from_text(text: &str, size: usize, cancel: Cancel) -> Result<Self, Error> {
        if size == 0 {
            return Err(Error::BadParameter("the profile size must be at least 1"));
        }
        let steps = &mut Steps::new(cancel);
        let mut windows = Windows { fresh: Vec::new(), runs: Runs(Vec::new()) };
        let mut start = 0;
        for (i, c) in text.char_indices().chain([(text.len(), ' ')]) {
            if !steps.go(1) {
                break;
            }
            if !(c.is_alphabetic() || c == '\'' || c == '\u{2019}') {
                if start < i {
                    windows.token(&text[start..i], steps);
                }
                start = i + c.len_utf8();
            }
        }
        windows.settle(true, steps);
        steps.ok()?;

        // the windows that begin with an n-gram stand together: its number is the sum of theirs
        let mut top = Top { size, fresh: Vec::new(), runs: Runs(Vec::new()) };
        let (mut last, mut counts) = (['\0'; 5], [0; 5]);
        let all = windows.runs.into_one();
        for (w, count) in all.iter().copied().chain([(['\0'; 5], 0)]) {
            if !steps.go(5) {
                break;
            }
            let same = last.iter().zip(&w).take_while(|(x, y)| x == y).count();
            for n in same..5 {
                // (the blank alone isn't counted)
                if counts[n] > 0 && !(n == 0 && last[0] == '_') {
                    let mut g = ['\0'; 5];
                    g[..=n].copy_from_slice(&last[..=n]);
                    top.add((g, counts[n]), steps);
                }
                counts[n] = 0;
            }
            last = w;
            counts.iter_mut().for_each(|c| *c += count);
        }
        drop(all);
        top.settle(true, steps);
        steps.ok()?;
        Self::new(top.runs.into_one().iter().map(|e| e.0).collect(), steps)
    }

    /// A ready-made list, most frequent first; the blank is `_`. An entry has 1 to 5 characters, none of them
    /// NUL, and occurs once.
    pub fn from_ranked<'a>(list: impl IntoIterator<Item = &'a str>, cancel: Cancel) -> Result<Self, Error> {
        let mut grams = Vec::new();
        let steps = &mut Steps::new(cancel);
        for s in list {
            if !steps.go(1) {
                break;
            }
            let mut g = ['\0'; 5];
            let mut n = 0;
            for c in s.chars() {
                if n == 5 || c == '\0' {
                    n = 0;
                    break;
                }
                g[n] = c;
                n += 1;
            }
            if n == 0 {
                return Err(Error::BadParameter("an n-gram must have 1 to 5 characters, none of them NUL"));
            }
            grams.push(g);
        }
        let p = Self::new(grams, steps)?;
        if p.rank.len() != p.grams.len() {
            return Err(Error::BadParameter("an n-gram occurs twice in the profile"));
        }
        Ok(p)
    }

    /// The characters of the n-grams, most frequent first.
    pub fn grams(&self) -> impl Iterator<Item = impl Iterator<Item = char> + '_> + '_ {
        self.grams.iter().map(|g| g.iter().copied().filter(|&c| c != '\0'))
    }

    /// The n-grams, most frequent first.
    pub fn ranked(&self, cancel: Cancel) -> Result<Vec<String>, Error> {
        let mut steps = Steps::new(cancel);
        let list = self.grams().take_while(|_| steps.go(1)).map(Iterator::collect).collect();
        steps.ok()?;
        Ok(list)
    }

    pub fn len(&self) -> usize {
        self.grams.len()
    }

    pub fn is_empty(&self) -> bool {
        self.grams.is_empty()
    }
}

/// Cavnar and Trenkle's out-of-place measure: the sum of the rank differences, with `missing` for an
/// n-gram of the document that the category does not have.
pub fn distance(document: &Profile, category: &Profile, missing: u32, cancel: Cancel) -> Result<u64, Error> {
    distance_in(document, category, u64::from(missing), &mut Steps::new(cancel))
}

fn distance_in(document: &Profile, category: &Profile, missing: u64, steps: &mut Steps) -> Result<u64, Error> {
    let one = |(i, g): (usize, &Gram)| category.rank.get(g).map_or(missing, |&j| i.abs_diff(j) as u64);
    let sum = document.grams.iter().enumerate().take_while(|_| steps.go(1)).map(one).sum();
    steps.ok()?;
    Ok(sum)
}

/// Result of [`guess`].
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Guess {
    /// (index of the category, distance), nearest first.
    pub ranking: Vec<(usize, u64)>,
    /// Whether the nearest wins by more than the margin.
    pub decided: bool,
}

/// Rank the categories by distance from the document. `margin` (0 to 1) is the lead over the
/// second that is asked for, as a fraction of the largest possible distance.
pub fn guess(document: &Profile, categories: &[Profile], margin: f64, cancel: Cancel) -> Result<Guess, Error> {
    if !(0.0..=1.0).contains(&margin) {
        return Err(Error::BadParameter("the margin must be 0 to 1"));
    }
    if categories.is_empty() {
        return Err(Error::BadParameter("at least one category is needed"));
    }
    if document.is_empty() {
        return Err(Error::EmptyProfile);
    }
    let missing = categories.iter().map(Profile::len).fold(document.len(), usize::max) as u64;
    let steps = &mut Steps::new(cancel);
    let mut ranking = Vec::with_capacity(categories.len());
    for (i, c) in categories.iter().enumerate() {
        ranking.push((i, distance_in(document, c, missing, steps)?));
    }
    ranking.sort_by_key(|r| r.1);
    let bound = document.len() as u64 * missing;
    let second = ranking.get(1).map_or(bound, |r| r.1);
    let decided = (second - ranking[0].1) as f64 > margin * bound as f64;
    Ok(Guess { ranking, decided })
}
