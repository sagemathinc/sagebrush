use crate::blocking::{key_value, Value};
use crate::strings::{check_prefix, jaro_winkler_chars, levenshtein_similarity_chars, Scratch};
use crate::{reserve, tick, Blocker, Cancel, Column, Date, Error, Key, Model, ScoredPair, Table};
use std::collections::HashMap;

/// A level is a digit 1 to 255 of a comparison vector, 0 being missing.
const MAX_LEVELS: usize = 255;
const NONE: u32 = u32::MAX;

#[derive(Debug, Clone, PartialEq)]
pub enum Comparator {
    Exact,
    JaroWinkler { prefix_weight: f64, max_prefix: usize, thresholds: Vec<f64> },
    Levenshtein { thresholds: Vec<f64> },
    Numeric { tolerances: Vec<f64> },
    Date { day_tolerances: Vec<u32>, swapped: bool },
}

impl Comparator {
    /// Number of levels, missing not counted.
    pub fn levels(&self) -> usize {
        match self {
            Comparator::Exact => 2,
            Comparator::JaroWinkler { thresholds, .. } | Comparator::Levenshtein { thresholds } => thresholds.len() + 1,
            Comparator::Numeric { tolerances } => tolerances.len() + 1,
            Comparator::Date { day_tolerances, swapped } => day_tolerances.len() + 2 + *swapped as usize,
        }
    }

    fn check(&self, c: &Column) -> Result<(), Error> {
        let rising = |t: &[f64]| t.iter().all(|x| *x > 0.0 && *x <= 1.0) && t.windows(2).all(|w| w[0] < w[1]);
        let fits = match self {
            Comparator::Exact => true,
            Comparator::JaroWinkler { .. } | Comparator::Levenshtein { .. } => matches!(c, Column::Text(_)),
            Comparator::Numeric { .. } => matches!(c, Column::Number(_)),
            Comparator::Date { .. } => matches!(c, Column::Date(_)),
        };
        if !fits {
            return Err(Error::Shape("comparator does not fit the type of the column"));
        }
        let good = match self {
            Comparator::Exact => true,
            Comparator::JaroWinkler { prefix_weight, max_prefix, thresholds } => {
                check_prefix(*prefix_weight, *max_prefix)?;
                rising(thresholds)
            }
            Comparator::Levenshtein { thresholds } => rising(thresholds),
            Comparator::Numeric { tolerances } => {
                tolerances.iter().all(|x| *x >= 0.0 && x.is_finite()) && tolerances.windows(2).all(|w| w[0] > w[1])
            }
            Comparator::Date { day_tolerances, .. } => {
                day_tolerances.iter().all(|x| *x >= 1) && day_tolerances.windows(2).all(|w| w[0] > w[1])
            }
        };
        if !good {
            return Err(Error::Range("thresholds or tolerances"));
        }
        if self.levels() < 2 {
            return Err(Error::Range("a comparator needs a threshold"));
        }
        if self.levels() > MAX_LEVELS {
            return Err(Error::TooLarge("levels"));
        }
        Ok(())
    }
}

/// Which columns are compared, and how.
#[derive(Debug, Clone, PartialEq)]
pub struct FieldSpec {
    pub left: usize,
    pub right: usize,
    pub comparator: Comparator,
}

/// The distinct texts of a field, numbered.
struct Texts {
    chars: Vec<char>,
    start: Vec<usize>,
    /// How often each occurs, both tables together.
    count: Vec<u64>,
    total: u64,
}

impl Texts {
    fn get(&self, id: u32) -> &[char] {
        &self.chars[self.start[id as usize]..self.start[id as usize + 1]]
    }
}

enum Data {
    Text { a: Vec<u32>, b: Option<Vec<u32>>, texts: Texts },
    Number { a: Vec<f64>, b: Option<Vec<f64>> },
    Date { a: Vec<Option<Date>>, b: Option<Vec<Option<Date>>> },
}

/// Agreement on a frequent value counts less: see SPEC.md section 4.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct TermFrequency {
    pub field: usize,
    /// Least share used for a value.
    pub floor: f64,
}

/// Compares records of one or two tables field by field.
pub struct Comparer {
    rows: (usize, usize),
    dedup: bool,
    specs: Vec<Comparator>,
    data: Vec<Data>,
    /// Pairs between two questions to `cancel`.
    stride: usize,
}

/// Work space: buffers and, per field, a small cache of text comparisons.
struct Work {
    scratch: Scratch,
    cache: Vec<Vec<(u64, u8)>>,
}

/// Slots of the cache: odd, so that both numbers of a key change the slot.
const CACHE: usize = (1 << 14) - 1;

/// Slack for the rounding of a similarity that equals a threshold.
const SLACK: f64 = 1e-12;

fn levels_reached(t: &[f64], x: f64) -> u8 {
    t.iter().filter(|t| x >= **t - SLACK).count() as u8
}

impl Comparer {
    pub fn new(a: &Table, b: Option<&Table>, fields: &[FieldSpec], cancel: Cancel) -> Result<Comparer, Error> {
        if fields.is_empty() {
            return Err(Error::Shape("no fields to compare"));
        }
        let mut data = Vec::new();
        for f in fields {
            if cancel() {
                return Err(Error::Cancelled);
            }
            let ca = a.column(f.left)?;
            let cb = b.unwrap_or(a).column(f.right)?;
            if !ca.same_kind(cb) {
                return Err(Error::Shape("compared columns of different types"));
            }
            if b.is_none() && f.left != f.right {
                return Err(Error::Shape("within one table a column is compared with itself"));
            }
            f.comparator.check(ca)?;
            let cb = b.map(|_| cb);
            data.push(match (ca, cb) {
                (Column::Text(x), y) => {
                    // room for all texts, as if each came once: a list that grows would need more in the end
                    let mut all = [Some(x), match y { Some(Column::Text(y)) => Some(y), _ => None }].into_iter().flatten().flatten().flatten();
                    let (n, length) = all.try_fold((0usize, 0usize), |(n, l), s| Some((n + 1, l.checked_add(s.len())?))).ok_or(Error::Memory)?;
                    let mut t = Texts { chars: reserve(length)?, start: reserve(n + 1)?, count: reserve(n)?, total: 0 };
                    t.start.push(0);
                    let mut ids: HashMap<&str, u32> = HashMap::new();
                    let mut number = |v| -> Result<Vec<u32>, Error> {
                        let v: &[Option<String>] = v;
                        let mut out = reserve(v.len())?;
                        for (i, s) in v.iter().enumerate() {
                            if i % 1024 == 0 && cancel() {
                                return Err(Error::Cancelled);
                            }
                            let Some(s) = s else {
                                out.push(NONE);
                                continue;
                            };
                            let id = match ids.get(s.as_str()) {
                                Some(d) => *d,
                                None => {
                                    t.chars.extend(s.chars());
                                    let d = u32::try_from(ids.len()).ok().filter(|d| *d != NONE).ok_or(Error::TooLarge("texts"))?;
                                    ids.insert(s, d);
                                    t.start.push(t.chars.len());
                                    t.count.push(0);
                                    d
                                }
                            };
                            t.count[id as usize] += 1;
                            t.total += 1;
                            out.push(id);
                        }
                        Ok(out)
                    };
                    let ia = number(x)?;
                    let ib = match y {
                        Some(Column::Text(y)) => Some(number(y)?),
                        _ => None,
                    };
                    Data::Text { a: ia, b: ib, texts: t }
                }
                (Column::Number(x), y) => {
                    let get = |v: &[Option<f64>]| v.iter().map(|x| x.unwrap_or(f64::NAN)).collect();
                    let b = match y {
                        Some(Column::Number(y)) => Some(get(y)),
                        _ => None,
                    };
                    Data::Number { a: get(x), b }
                }
                (Column::Date(x), y) => {
                    let b = match y {
                        Some(Column::Date(y)) => Some(y.clone()),
                        _ => None,
                    };
                    Data::Date { a: x.clone(), b }
                }
            });
        }
        let long = data.iter().any(|d| match d {
            Data::Text { texts, .. } => texts.start.windows(2).any(|w| w[1] - w[0] > 200),
            _ => false,
        });
        let out = Comparer {
            stride: if long { 1 } else { 1024 },
            rows: (a.rows(), b.map_or(a.rows(), |t| t.rows())),
            dedup: b.is_none(),
            specs: fields.iter().map(|f| f.comparator.clone()).collect(),
            data,
        };
        check_levels(&out.levels())?;
        Ok(out)
    }

    /// Number of levels of each field, missing not counted.
    pub fn levels(&self) -> Vec<usize> {
        self.specs.iter().map(|c| c.levels()).collect()
    }

    fn work(&self) -> Work {
        Work { scratch: Scratch::default(), cache: vec![Vec::new(); self.specs.len()] }
    }

    /// 0 for missing, else level + 1. The rows are in range.
    fn digit(&self, k: usize, i: usize, j: usize, w: &mut Work, cancel: Cancel) -> Result<u8, Error> {
        Ok(match &self.data[k] {
            Data::Text { a, b, texts } => {
                let (x, y) = (a[i], b.as_ref().unwrap_or(a)[j]);
                if x == NONE || y == NONE {
                    return Ok(0);
                }
                if x == y {
                    return Ok(self.specs[k].levels() as u8);
                }
                if self.specs[k] == Comparator::Exact {
                    return Ok(1);
                }
                let key = (x as u64) << 32 | y as u64;
                let slot = (key % CACHE as u64) as usize;
                let cache = &mut w.cache[k];
                if cache.is_empty() {
                    // (0, 0) is never asked for, because equal numbers are answered above
                    cache.resize(CACHE, (0, 0));
                }
                if cache[slot].0 == key {
                    return Ok(cache[slot].1);
                }
                let (p, q) = (texts.get(x), texts.get(y));
                let d = 1 + match &self.specs[k] {
                    Comparator::JaroWinkler { prefix_weight, max_prefix, thresholds } => {
                        levels_reached(thresholds, jaro_winkler_chars(p, q, *prefix_weight, *max_prefix, &mut w.scratch, cancel)?)
                    }
                    Comparator::Levenshtein { thresholds } => {
                        levels_reached(thresholds, levenshtein_similarity_chars(p, q, &mut w.scratch, cancel)?)
                    }
                    _ => 0,
                };
                cache[slot] = (key, d);
                d
            }
            Data::Number { a, b } => {
                let (x, y) = (a[i], b.as_ref().unwrap_or(a)[j]);
                if x.is_nan() || y.is_nan() {
                    return Ok(0);
                }
                let d = if x == y { 0.0 } else { (x - y).abs() };
                1 + match &self.specs[k] {
                    Comparator::Numeric { tolerances } => tolerances.iter().filter(|t| d <= **t).count() as u8,
                    _ => (x == y) as u8,
                }
            }
            Data::Date { a, b } => {
                let (Some(x), Some(y)) = (a[i], b.as_ref().unwrap_or(a)[j]) else { return Ok(0) };
                let Comparator::Date { day_tolerances, swapped } = &self.specs[k] else { return Ok(1 + (x == y) as u8) };
                let near = day_tolerances.len() as u8;
                1 + if x == y {
                    near + 1 + *swapped as u8
                } else if *swapped && x.is_swap_of(&y) {
                    near + 1
                } else {
                    let d = x.day_number().abs_diff(y.day_number());
                    day_tolerances.iter().filter(|t| d <= **t).count() as u8
                }
            }
        })
    }

    fn code(&self, i: usize, j: usize, w: &mut Work, cancel: Cancel) -> Result<u64, Error> {
        let mut code = 0;
        for k in (0..self.specs.len()).rev() {
            code = code * (self.specs[k].levels() as u64 + 1) + self.digit(k, i, j, w, cancel)? as u64;
        }
        Ok(code)
    }

    /// The comparison vector of rows i and j; `None` is missing. For single
    /// pairs: each call makes its work space anew (256 KiB for each text field
    /// whose texts differ, but for `Exact`). For many pairs use
    /// [`Comparer::count_patterns`] or [`Comparer::for_each_score`].
    pub fn compare(&self, i: u32, j: u32) -> Result<Vec<Option<u8>>, Error> {
        if i as usize >= self.rows.0 || j as usize >= self.rows.1 {
            return Err(Error::Shape("no such row"));
        }
        let mut w = self.work();
        (0..self.specs.len()).map(|k| Ok(self.digit(k, i as usize, j as usize, &mut w, &crate::never)?.checked_sub(1))).collect()
    }

    fn check_blocker(&self, b: &Blocker) -> Result<(), Error> {
        if b.shape() != (self.rows, self.dedup) {
            return Err(Error::Shape("blocking and comparison of different tables"));
        }
        Ok(())
    }

    /// Calls `f` with the code of each pair's comparison vector (SPEC.md section 3); nothing is stored.
    pub fn for_each_code(&self, pairs: &Blocker, cancel: Cancel, mut f: impl FnMut(u64) -> Result<(), Error>) -> Result<(), Error> {
        self.check_blocker(pairs)?;
        let mut w = self.work();
        pairs.for_each_list(cancel, |i, l| {
            for (n, j) in l.iter().enumerate() {
                if n % self.stride == self.stride - 1 && cancel() {
                    return Err(Error::Cancelled);
                }
                f(self.code(i as usize, *j as usize, &mut w, cancel)?)?;
            }
            Ok(())
        })
    }

    /// Counts the patterns of all pairs; the pairs are not stored.
    pub fn count_patterns(&self, pairs: &Blocker, cancel: Cancel) -> Result<PatternCounts, Error> {
        let mut seen: HashMap<u64, u64> = HashMap::new();
        self.for_each_code(pairs, cancel, |code| {
            *seen.entry(code).or_insert(0) += 1;
            Ok(())
        })?;
        PatternCounts::new(self.levels(), seen.into_iter().map(|(c, n)| (c, n as f64)).collect())
    }

    /// Calls `f` with each pair of weight at least `min_weight`; nothing is stored.
    pub fn for_each_score(
        &self,
        pairs: &Blocker,
        model: &Model,
        terms: &[TermFrequency],
        min_weight: f64,
        cancel: Cancel,
        mut f: impl FnMut(ScoredPair) -> Result<(), Error>,
    ) -> Result<(), Error> {
        self.check_blocker(pairs)?;
        model.check()?;
        if model.levels() != self.levels() {
            return Err(Error::Shape("model and comparison have different levels"));
        }
        if min_weight.is_nan() {
            return Err(Error::Range("NaN as threshold"));
        }
        // log2(m / share) for each text of an adjusted field
        let mut by_text: Vec<Option<Vec<f64>>> = vec![None; self.specs.len()];
        for t in terms {
            let Some(Data::Text { texts, .. }) = self.data.get(t.field) else {
                return Err(Error::Shape("term frequencies need a text field"));
            };
            if !(t.floor >= 0.0 && t.floor <= 1.0) {
                return Err(Error::Range("floor must be in [0, 1]"));
            }
            if by_text[t.field].is_some() {
                return Err(Error::Shape("term frequencies twice for a field"));
            }
            let m = model.fields[t.field].m.last().copied().unwrap_or(0.0);
            let share = |n: &u64| (*n as f64 / texts.total as f64).max(t.floor);
            by_text[t.field] = Some(texts.count.iter().map(|n| m.log2() - share(n).log2()).collect());
        }
        let weights = model.level_weights();
        let mut w = self.work();
        pairs.for_each_list(cancel, |i, l| {
            for (n, j) in l.iter().enumerate() {
                if n % self.stride == self.stride - 1 && cancel() {
                    return Err(Error::Cancelled);
                }
                let mut sum = 0.0;
                for k in 0..self.specs.len() {
                    let d = self.digit(k, i as usize, *j as usize, &mut w, cancel)?;
                    if d == 0 {
                        continue;
                    }
                    let mut x = weights[k][d as usize - 1];
                    if let (Some(t), Data::Text { a, b, .. }) = (&by_text[k], &self.data[k]) {
                        let (p, q) = (a[i as usize], b.as_ref().unwrap_or(a)[*j as usize]);
                        if p == q {
                            x = t[p as usize];
                        }
                    }
                    sum += x;
                }
                if sum.is_nan() {
                    return Err(Error::ImpossiblePattern(self.code(i as usize, *j as usize, &mut w, cancel)?));
                }
                if sum >= min_weight {
                    f(ScoredPair { i, j: *j, weight: sum })?;
                }
            }
            Ok(())
        })
    }

    /// The pairs of weight at least `min_weight`, in increasing (i, j).
    pub fn score(
        &self,
        pairs: &Blocker,
        model: &Model,
        terms: &[TermFrequency],
        min_weight: f64,
        max_pairs: usize,
        cancel: Cancel,
    ) -> Result<Vec<ScoredPair>, Error> {
        let mut out = Vec::new();
        self.for_each_score(pairs, model, terms, min_weight, cancel, |p| {
            if out.len() >= max_pairs {
                return Err(Error::TooManyPairs(out.len() as u128 + 1));
            }
            out.try_reserve(1).map_err(|_| Error::Memory)?;
            out.push(p);
            Ok(())
        })?;
        Ok(out)
    }
}

/// The bounds of SPEC.md section 1 on levels and their product; gives the product of
/// (levels + 1), which is below 2^63.
pub(crate) fn check_levels(levels: &[usize]) -> Result<u64, Error> {
    if levels.is_empty() || levels.iter().any(|l| *l < 2) {
        return Err(Error::Range("fields or levels"));
    }
    if levels.iter().any(|l| *l > MAX_LEVELS) {
        return Err(Error::TooLarge("levels"));
    }
    levels
        .iter()
        .try_fold(1u64, |p, l| p.checked_mul(*l as u64 + 1))
        .filter(|p| *p < 1 << 63)
        .ok_or(Error::TooLarge("number of patterns"))
}

/// How often each comparison vector occurs.
#[derive(Debug, Clone, PartialEq)]
pub struct PatternCounts {
    levels: Vec<usize>,
    items: Vec<(u64, f64)>,
}

impl PatternCounts {
    /// `items` are (pattern code, count >= 0), each code once.
    pub fn new(levels: Vec<usize>, mut items: Vec<(u64, f64)>) -> Result<PatternCounts, Error> {
        let end = check_levels(&levels)?;
        items.sort_unstable_by_key(|x| x.0);
        if items.windows(2).any(|w| w[0].0 == w[1].0) {
            return Err(Error::Shape("a pattern given twice"));
        }
        if items.iter().any(|x| x.0 >= end || !(x.1 >= 0.0 && x.1.is_finite())) {
            return Err(Error::Range("pattern code or count"));
        }
        if !items.iter().map(|x| x.1).sum::<f64>().is_finite() {
            return Err(Error::Range("sum of counts"));
        }
        Ok(PatternCounts { levels, items })
    }
    pub fn levels(&self) -> &[usize] {
        &self.levels
    }
    /// (code, count), codes increasing.
    pub fn items(&self) -> &[(u64, f64)] {
        &self.items
    }
    pub fn total(&self) -> f64 {
        self.items.iter().map(|x| x.1).sum()
    }
    /// The code of a comparison vector.
    pub fn encode(levels: &[usize], vector: &[Option<u8>]) -> Result<u64, Error> {
        check_levels(levels)?;
        if levels.len() != vector.len() || levels.iter().zip(vector).any(|(l, v)| v.is_some_and(|v| v as usize >= *l)) {
            return Err(Error::Shape("vector does not fit the levels"));
        }
        Ok(levels.iter().zip(vector).rev().fold(0, |c, (l, v)| c * (*l as u64 + 1) + v.map_or(0, |v| v as u64 + 1)))
    }
    /// The comparison vector of a code.
    pub fn decode(levels: &[usize], mut code: u64) -> Result<Vec<Option<u8>>, Error> {
        if code >= check_levels(levels)? {
            return Err(Error::Range("pattern code or count"));
        }
        Ok(levels
            .iter()
            .map(|l| {
                let r = *l as u64 + 1;
                let d = code % r;
                code /= r;
                d.checked_sub(1).map(|x| x as u8)
            })
            .collect())
    }
}

/// Probability that a random pair agrees, as a fraction.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct Agreement {
    pub numerator: u128,
    pub denominator: u128,
}

impl Agreement {
    pub fn value(&self) -> Option<f64> {
        (self.denominator > 0).then(|| self.numerator as f64 / self.denominator as f64)
    }
}

/// First rows of the distinct non-missing values, how often each occurs, and
/// the number of each value.
#[allow(clippy::type_complexity)]
fn distinct<'a>(c: &'a Column, cancel: Cancel) -> Result<(Vec<usize>, Vec<u128>, HashMap<Value<'a>, usize>), Error> {
    let mut at: HashMap<Value, usize> = HashMap::new();
    let mut rows = Vec::new();
    let mut n = Vec::new();
    for i in 0..c.len() {
        tick(i, cancel)?;
        if let Some(v) = key_value(c, i, &Key::Column(0)) {
            let d = *at.entry(v).or_insert(rows.len());
            if d == rows.len() {
                rows.push(i);
                n.push(0);
            }
            n[d] += 1;
        }
    }
    Ok((rows, n, at))
}

/// The given rows of a column as a table.
fn pick(c: &Column, rows: &[usize]) -> Result<Table, Error> {
    Table::new(vec![match c {
        Column::Text(v) => Column::Text(rows.iter().map(|i| v[*i].clone()).collect()),
        Column::Number(v) => Column::Number(rows.iter().map(|i| v[*i]).collect()),
        Column::Date(v) => Column::Date(rows.iter().map(|i| v[*i]).collect()),
    }])
}

/// Probability that two random non-missing entries are equal: one from each
/// column, or two different ones of `a`.
pub fn random_agreement(a: &Column, b: Option<&Column>, cancel: Cancel) -> Result<Agreement, Error> {
    let (_, na, ia) = distinct(a, cancel)?;
    let ta: u128 = na.iter().sum();
    match b {
        None => Ok(Agreement {
            numerator: na.iter().map(|n| n * (n - 1)).sum(),
            denominator: ta * ta.saturating_sub(1),
        }),
        Some(b) => {
            if !a.same_kind(b) {
                return Err(Error::Shape("compared columns of different types"));
            }
            let (_, nb, ib) = distinct(b, cancel)?;
            Ok(Agreement {
                numerator: ia.iter().filter_map(|(v, d)| ib.get(v).map(|e| na[*d] * nb[*e])).sum(),
                denominator: ta * nb.iter().sum::<u128>(),
            })
        }
    }
}

/// The probability of each level for a random pair: one entry from each
/// column, or an ordered pair of different entries of `a`.
pub fn random_levels(a: &Column, b: Option<&Column>, comparator: &Comparator, max_comparisons: u64, cancel: Cancel) -> Result<Vec<Agreement>, Error> {
    let (ra, na, _) = distinct(a, cancel)?;
    let (rb, nb, _) = distinct(b.unwrap_or(a), cancel)?;
    if na.len() as u128 * nb.len() as u128 > max_comparisons as u128 {
        return Err(Error::TooLarge("comparisons of distinct values"));
    }
    let (ta, tb) = (pick(a, &ra)?, pick(b.unwrap_or(a), &rb)?);
    let cmp = Comparer::new(&ta, Some(&tb), &[FieldSpec { left: 0, right: 0, comparator: comparator.clone() }], cancel)?;
    let mut w = cmp.work();
    let mut hits = vec![0u128; comparator.levels() + 1];
    for (i, x) in na.iter().enumerate() {
        for (j, y) in nb.iter().enumerate() {
            if j % cmp.stride == 0 && cancel() {
                return Err(Error::Cancelled);
            }
            hits[cmp.digit(0, i, j, &mut w, cancel)? as usize] += x * (y - (b.is_none() && i == j) as u128);
        }
    }
    let all = hits.iter().sum();
    Ok(hits[1..].iter().map(|n| Agreement { numerator: *n, denominator: all }).collect())
}
