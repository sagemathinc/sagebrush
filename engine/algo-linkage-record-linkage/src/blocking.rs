use crate::{reserve, sort, soundex, tick, Cancel, Column, Date, Error, Table};
use std::borrow::Cow;
use std::cmp::Ordering;
use std::collections::HashMap;

/// One part of a blocking key; the number is the column.
#[derive(Debug, Clone, PartialEq)]
pub enum Key {
    Column(usize),
    Soundex(usize),
    /// Column and number of leading characters.
    Prefix(usize, usize),
}

#[derive(Debug, Clone, PartialEq)]
pub enum Pass {
    Full,
    Exact(Vec<Key>),
    Sorted { keys: Vec<Key>, window: usize },
    Tokens { column: usize, max_block: usize },
}

#[derive(Debug, Clone, PartialEq, Eq, PartialOrd, Ord, Hash)]
pub(crate) enum Value<'a> {
    Number(OrderedBits),
    Date(Date),
    /// Borrowed but for Soundex codes: a text may be long.
    Text(Cow<'a, str>),
}

/// A number that is not NaN, with -0 made 0.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
pub(crate) struct OrderedBits(u64);
impl Ord for OrderedBits {
    fn cmp(&self, o: &Self) -> Ordering {
        f64::from_bits(self.0).total_cmp(&f64::from_bits(o.0))
    }
}
impl PartialOrd for OrderedBits {
    fn partial_cmp(&self, o: &Self) -> Option<Ordering> {
        Some(self.cmp(o))
    }
}

/// The key part of a row; `c` is the column that `k` names.
pub(crate) fn key_value<'a>(c: &'a Column, row: usize, k: &Key) -> Option<Value<'a>> {
    match (c, k) {
        (Column::Text(v), _) => {
            let s = v.get(row)?.as_deref()?;
            Some(Value::Text(match k {
                Key::Column(_) => Cow::Borrowed(s),
                Key::Soundex(_) => Cow::Owned(soundex(s)?),
                Key::Prefix(_, n) => Cow::Borrowed(s.char_indices().nth(*n).map_or(s, |(end, _)| &s[..end])),
            }))
        }
        (Column::Number(v), Key::Column(_)) => {
            let x = (*v.get(row)?)?;
            (!x.is_nan()).then(|| Value::Number(OrderedBits((if x == 0.0 { 0.0 } else { x }).to_bits())))
        }
        (Column::Date(v), Key::Column(_)) => Some(Value::Date((*v.get(row)?)?)),
        _ => None,
    }
}

fn key_tuple<'a>(t: &'a Table, row: usize, keys: &[Key]) -> Option<Vec<Value<'a>>> {
    // (its size at once: there are as many tuples as records)
    let mut tuple = Vec::with_capacity(keys.len());
    for k in keys {
        let (Key::Column(c) | Key::Soundex(c) | Key::Prefix(c, _)) = k;
        tuple.push(key_value(t.columns().get(*c)?, row, k)?);
    }
    Some(tuple)
}

fn check_keys(tables: &[&Table], keys: &[Key]) -> Result<(), Error> {
    if keys.is_empty() {
        return Err(Error::Shape("a pass without keys"));
    }
    for k in keys {
        let (Key::Column(c) | Key::Soundex(c) | Key::Prefix(c, _)) = k;
        let first = tables[0].column(*c)?;
        for t in tables {
            if !t.column(*c)?.same_kind(first) {
                return Err(Error::Shape("key columns of different types"));
            }
        }
        if !matches!(k, Key::Column(_)) && !matches!(first, Column::Text(_)) {
            return Err(Error::Shape("Soundex and prefixes need a text column"));
        }
        if matches!(k, Key::Prefix(_, 0)) {
            return Err(Error::Range("prefix of length 0"));
        }
    }
    Ok(())
}

/// Lists of record numbers, one after the other.
struct Lists {
    start: Vec<usize>,
    items: Vec<u32>,
}

impl Lists {
    /// From (list, item) pairs; the items of a list keep their order.
    fn new(n: usize, entries: &[(u32, u32)], cancel: Cancel) -> Result<Lists, Error> {
        let mut start = reserve(n + 1)?;
        start.resize(n + 1, 0usize);
        for (k, (l, _)) in entries.iter().enumerate() {
            tick(k, cancel)?;
            start[*l as usize + 1] += 1;
        }
        for i in 0..n {
            start[i + 1] += start[i];
        }
        let mut at = start.clone();
        let mut items = reserve(entries.len())?;
        items.resize(entries.len(), 0);
        for (k, (l, x)) in entries.iter().enumerate() {
            tick(k, cancel)?;
            let p = &mut at[*l as usize];
            items[*p] = *x;
            *p += 1;
        }
        Ok(Lists { start, items })
    }
    fn get(&self, i: usize) -> &[u32] {
        match (self.start.get(i), self.start.get(i + 1)) {
            (Some(a), Some(b)) => &self.items[*a..*b],
            _ => &[],
        }
    }
}

const NONE: u32 = u32::MAX;

enum Built {
    Full,
    /// Block of each left record, right records of each block.
    Exact { block: Vec<u32>, right: Lists },
    /// Position of each left record, all records in order (right ones, or -1 for left ones in linkage).
    Sorted { place: Vec<u32>, order: Vec<u32>, window: usize },
    Tokens { of: Lists, right: Lists },
}

/// The pairs of a blocking plan.
pub struct Blocker {
    left: usize,
    right: usize,
    dedup: bool,
    passes: Vec<Built>,
    bounds: Vec<u128>,
}

fn choose2(n: u128) -> u128 {
    n * n.saturating_sub(1) / 2
}

impl Blocker {
    /// One table (`b` is `None`): duplicates. Two tables: linkage.
    pub fn new(a: &Table, b: Option<&Table>, passes: &[Pass], cancel: Cancel) -> Result<Blocker, Error> {
        let dedup = b.is_none();
        let tables: Vec<&Table> = std::iter::once(a).chain(b).collect();
        let (left, right) = (a.rows(), b.map_or(a.rows(), |t| t.rows()));
        let right_table = b.unwrap_or(a);
        let mut out = Blocker { left, right, dedup, passes: Vec::new(), bounds: Vec::new() };
        for pass in passes {
            let (built, bound) = match pass {
                Pass::Full => (Built::Full, out.possible()),
                Pass::Exact(keys) => {
                    check_keys(&tables, keys)?;
                    let mut ids: HashMap<Vec<Value>, u32> = HashMap::new();
                    let mut block = reserve(left)?;
                    for i in 0..left {
                        if i % 1024 == 0 && cancel() {
                            return Err(Error::Cancelled);
                        }
                        block.push(match key_tuple(a, i, keys) {
                            Some(k) => {
                                let n = ids.len() as u32;
                                *ids.entry(k).or_insert(n)
                            }
                            None => NONE,
                        });
                    }
                    let mut entries = reserve(right)?;
                    for j in 0..right {
                        if j % 1024 == 0 && cancel() {
                            return Err(Error::Cancelled);
                        }
                        let id = if dedup {
                            Some(block[j]).filter(|x| *x != NONE)
                        } else {
                            key_tuple(right_table, j, keys).and_then(|k| ids.get(&k).copied())
                        };
                        entries.extend(id.map(|d| (d, j as u32)));
                    }
                    let lists = Lists::new(ids.len(), &entries, cancel)?;
                    let bound = if dedup {
                        (0..ids.len()).map(|d| choose2(lists.get(d).len() as u128)).sum()
                    } else {
                        block.iter().filter(|d| **d != NONE).map(|d| lists.get(*d as usize).len() as u128).sum()
                    };
                    (Built::Exact { block, right: lists }, bound)
                }
                Pass::Sorted { keys, window } => {
                    check_keys(&tables, keys)?;
                    if *window < 2 {
                        return Err(Error::Range("window must be at least 2"));
                    }
                    let mut all: Vec<(Vec<Value>, bool, u32)> = reserve(tables.iter().map(|t| t.rows()).sum())?;
                    for (second, t) in tables.iter().enumerate() {
                        for i in 0..t.rows() {
                            if i % 1024 == 0 && cancel() {
                                return Err(Error::Cancelled);
                            }
                            all.extend(key_tuple(t, i, keys).map(|k| (k, second == 1, i as u32)));
                        }
                    }
                    if all.len() >= NONE as usize {
                        return Err(Error::TooLarge("records of a sorted pass"));
                    }
                    sort(&mut all, &|x, y| x.cmp(y), cancel)?;
                    let mut place = reserve(left)?;
                    place.resize(left, NONE);
                    let mut order = reserve(all.len())?;
                    for (p, (_, second, i)) in all.iter().enumerate() {
                        if !second {
                            place[*i as usize] = p as u32;
                        }
                        order.push(if dedup || *second { *i } else { NONE });
                    }
                    let reach = (*window as u128 - 1).min(order.len() as u128);
                    let bound = (order.len() as u128 * reach).min(out.possible());
                    (Built::Sorted { place, order, window: *window }, bound)
                }
                Pass::Tokens { column, max_block } => {
                    let mut ids: HashMap<&str, u32> = HashMap::new();
                    let mut entries = [Vec::new(), Vec::new()];
                    for (t, e) in tables.iter().zip(&mut entries) {
                        let Column::Text(v) = t.column(*column)? else {
                            return Err(Error::Shape("tokens need a text column"));
                        };
                        for (i, s) in v.iter().enumerate() {
                            if i % 1024 == 0 && cancel() {
                                return Err(Error::Cancelled);
                            }
                            let from = e.len();
                            for w in s.as_deref().unwrap_or("").split(|c: char| !c.is_alphanumeric()).filter(|w| !w.is_empty()) {
                                let id = match ids.get(w) {
                                    Some(d) => *d,
                                    None => {
                                        let d = u32::try_from(ids.len()).map_err(|_| Error::TooLarge("tokens"))?;
                                        ids.insert(w, d);
                                        d
                                    }
                                };
                                tick(e.len(), cancel)?;
                                e.try_reserve(1).map_err(|_| Error::Memory)?;
                                e.push((id, i as u32));
                            }
                            sort(&mut e[from..], &|x, y| x.cmp(y), cancel)?;
                            // a token counts once per record: compare with the last entry kept
                            let mut keep = from;
                            for r in from..e.len() {
                                if keep == from || e[r] != e[keep - 1] {
                                    e[keep] = e[r];
                                    keep += 1;
                                }
                            }
                            e.truncate(keep);
                        }
                    }
                    let [mut ea, mut eb] = entries;
                    let mut size = vec![0usize; ids.len()];
                    for (d, _) in ea.iter().chain(&eb) {
                        size[*d as usize] += 1;
                    }
                    ea.retain(|(d, _)| size[*d as usize] <= *max_block);
                    eb.retain(|(d, _)| size[*d as usize] <= *max_block);
                    let right_lists = Lists::new(ids.len(), if dedup { &ea } else { &eb }, cancel)?;
                    let bound: u128 = if dedup {
                        (0..ids.len()).map(|d| choose2(right_lists.get(d).len() as u128)).sum()
                    } else {
                        ea.iter().map(|(d, _)| right_lists.get(*d as usize).len() as u128).sum()
                    };
                    let turned: Vec<(u32, u32)> = ea.iter().map(|(d, i)| (*i, *d)).collect();
                    (Built::Tokens { of: Lists::new(left, &turned, cancel)?, right: right_lists }, bound.min(out.possible()))
                }
            };
            out.passes.push(built);
            out.bounds.push(bound);
        }
        Ok(out)
    }

    pub(crate) fn shape(&self) -> ((usize, usize), bool) {
        ((self.left, self.right), self.dedup)
    }

    /// Number of pairs without blocking.
    pub fn possible(&self) -> u128 {
        if self.dedup {
            choose2(self.left as u128)
        } else {
            self.left as u128 * self.right as u128
        }
    }

    /// A number of pairs that is not passed, found without listing pairs.
    pub fn upper_bound(&self) -> u128 {
        self.bounds.iter().sum::<u128>().min(self.possible())
    }

    fn candidates(&self, i: usize, out: &mut Vec<u32>, cancel: Cancel) -> Result<(), Error> {
        out.clear();
        let from = |l: &[u32]| if self.dedup { l.partition_point(|j| *j as usize <= i) } else { 0 };
        for p in &self.passes {
            match p {
                Built::Full => out.extend(if self.dedup { i + 1 } else { 0 } as u32..self.right as u32),
                Built::Exact { block, right } => {
                    if block[i] != NONE {
                        let l = right.get(block[i] as usize);
                        out.extend(&l[from(l)..]);
                    }
                }
                Built::Sorted { place, order, window } => {
                    if place[i] != NONE {
                        let at = place[i] as usize;
                        let near = &order[at.saturating_sub(window - 1)..at.saturating_add(*window).min(order.len())];
                        out.extend(near.iter().filter(|j| **j != NONE && (!self.dedup || **j as usize > i)));
                    }
                }
                Built::Tokens { of, right } => {
                    for d in of.get(i) {
                        let l = right.get(*d as usize);
                        let l = &l[from(l)..];
                        // a record may come once for each token: made unique before the list is longer than two tables
                        if out.len() + l.len() > 2 * self.right {
                            sort(out, &|x, y| x.cmp(y), cancel)?;
                            out.dedup();
                            if cancel() {
                                return Err(Error::Cancelled);
                            }
                        }
                        out.extend(l);
                    }
                }
            }
        }
        let sorted = self.passes.len() == 1 && matches!(self.passes[0], Built::Full | Built::Exact { .. });
        if !sorted {
            sort(out, &|x, y| x.cmp(y), cancel)?;
            out.dedup();
        }
        Ok(())
    }

    /// The candidates of each left record, in order; each pair once.
    pub(crate) fn for_each_list(&self, cancel: Cancel, mut f: impl FnMut(u32, &[u32]) -> Result<(), Error>) -> Result<(), Error> {
        let mut buf = Vec::new();
        for i in 0..self.left {
            if cancel() {
                return Err(Error::Cancelled);
            }
            self.candidates(i, &mut buf, cancel)?;
            f(i as u32, &buf)?;
        }
        Ok(())
    }

    /// Calls `f` on each pair once, in increasing order, without storing them.
    pub fn for_each(&self, cancel: Cancel, mut f: impl FnMut(u32, u32) -> Result<(), Error>) -> Result<(), Error> {
        self.for_each_list(cancel, |i, l| l.iter().try_for_each(|j| f(i, *j)))
    }

    /// The number of pairs. Nothing is stored.
    pub fn count(&self, cancel: Cancel) -> Result<u128, Error> {
        match (&self.passes[..], &self.bounds[..]) {
            ([], _) => Ok(0),
            // here the bound is the number itself
            ([Built::Full | Built::Exact { .. }], [n]) => Ok(*n),
            _ => {
                let mut n = 0;
                self.for_each_list(cancel, |_, l| {
                    n += l.len() as u128;
                    Ok(())
                })?;
                Ok(n)
            }
        }
    }

    /// All pairs, counted before memory is taken.
    pub fn pairs(&self, max_pairs: usize, cancel: Cancel) -> Result<Vec<(u32, u32)>, Error> {
        // one exact pass alone may be too much already
        for (p, n) in self.passes.iter().zip(&self.bounds) {
            if matches!(p, Built::Full | Built::Exact { .. }) && *n > max_pairs as u128 {
                return Err(Error::TooManyPairs(*n));
            }
        }
        let n = self.count(cancel)?;
        if n > max_pairs as u128 {
            return Err(Error::TooManyPairs(n));
        }
        let mut out = reserve(n as usize)?;
        self.for_each_list(cancel, |i, l| {
            out.extend(l.iter().map(|j| (i, *j)));
            Ok(())
        })?;
        Ok(out)
    }
}

#[derive(Debug, Clone, PartialEq)]
pub struct BlockStats {
    pub pairs: u64,
    pub possible: u128,
    /// 1 - pairs / possible.
    pub reduction_ratio: Option<f64>,
    /// True pairs among `pairs`, and all true pairs.
    pub found: Option<(u64, u64)>,
    /// found / all true pairs.
    pub pairs_completeness: Option<f64>,
}

/// Statistics of a list of pairs. `rows_b` is `None` for one table.
pub fn blocking_stats(rows_a: usize, rows_b: Option<usize>, pairs: &[(u32, u32)], truth: Option<&[(u32, u32)]>, cancel: Cancel) -> Result<BlockStats, Error> {
    let possible = rows_b.map_or(choose2(rows_a as u128), |b| rows_a as u128 * b as u128);
    let have = pair_set(pairs, Some((rows_a, rows_b)), cancel)?;
    let found = match truth {
        Some(t) => {
            let t = pair_set(t, Some((rows_a, rows_b)), cancel)?;
            let mut n = 0;
            for (k, x) in t.iter().enumerate() {
                tick(k, cancel)?;
                n += have.binary_search(x).is_ok() as u64;
            }
            Some((n, t.len() as u64))
        }
        None => None,
    };
    Ok(BlockStats {
        pairs: have.len() as u64,
        possible,
        reduction_ratio: (possible > 0).then(|| (possible - have.len() as u128) as f64 / possible as f64),
        found,
        pairs_completeness: found.filter(|f| f.1 > 0).map(|f| f.0 as f64 / f.1 as f64),
    })
}

/// Sorted pairs; a pair given twice or outside the tables is an error.
pub(crate) fn pair_set(pairs: &[(u32, u32)], rows: Option<(usize, Option<usize>)>, cancel: Cancel) -> Result<Vec<(u32, u32)>, Error> {
    let mut v = reserve(pairs.len())?;
    v.extend_from_slice(pairs);
    sort(&mut v, &|x, y| x.cmp(y), cancel)?;
    if let Some(w) = v.windows(2).find(|w| w[0] == w[1]) {
        return Err(Error::DuplicatePair(w[0].0, w[0].1));
    }
    if let Some((a, b)) = rows {
        let bad = |&(i, j): &(u32, u32)| i as usize >= a || j as usize >= b.unwrap_or(a) || (b.is_none() && i >= j);
        if v.iter().any(bad) {
            return Err(Error::Shape("a pair outside the tables, or not i < j"));
        }
    }
    Ok(v)
}
