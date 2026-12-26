//! Group numbers.
use crate::util::{check_len, filled, push, rows, sort_by, with_room, Num, Ticker, STEP};
use crate::{Cancel, Error};
use std::cmp::Ordering;
use std::hash::{BuildHasher, Hasher};

/// The largest number of rows, and of groups.
pub const MAX_ROWS: usize = i32::MAX as usize - 1;
/// The representative of a group without rows.
pub const NO_ROW: u32 = u32::MAX;
const NONE: u32 = u32::MAX;
/// The largest hash table has 2^32 slots (2^30 where addresses have 32 bits).
const MAX_BITS: u32 = if usize::BITS > 32 { 32 } else { 30 };

/// The cells of a key column.
#[derive(Clone, Copy, Debug)]
pub enum Key<'a> {
    I64(&'a [i64]),
    /// NaN equals NaN and sorts after +infinity; -0.0 equals 0.0.
    F64(&'a [f64]),
    Bool(&'a [bool]),
    /// A factor: codes below `levels`, ordered by code.
    Code { codes: &'a [u32], levels: usize },
    /// Coded text, ordered by the text of the levels (bytewise).
    Text { codes: &'a [u32], levels: &'a [&'a str] },
}

/// A key column; `valid[i] == false` marks a null.
#[derive(Clone, Copy, Debug)]
pub struct KeyColumn<'a> {
    pub key: Key<'a>,
    pub valid: Option<&'a [bool]>,
}

impl<'a> From<Key<'a>> for KeyColumn<'a> {
    fn from(key: Key<'a>) -> Self {
        KeyColumn { key, valid: None }
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Default)]
pub enum Order {
    /// Groups in the order of their first row.
    #[default]
    First,
    /// Groups in the order of their keys, nulls last.
    Sorted,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Default)]
pub enum Nulls {
    /// A null is a key value like others.
    #[default]
    Own,
    /// A row with a null key belongs to no group.
    Drop,
}

#[derive(Clone, Copy, Debug, Default)]
pub struct GroupOptions {
    pub order: Order,
    pub nulls: Nulls,
    /// A NaN key is a null.
    pub nan_is_null: bool,
}

/// Which group each row belongs to.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Grouping {
    ids: Vec<i32>,
    rep: Vec<u32>,
}

impl Grouping {
    /// The group of each row, -1 for none.
    pub fn ids(&self) -> &[i32] {
        &self.ids
    }
    /// The first row of each group ([`NO_ROW`] if it has none).
    pub fn rep(&self) -> &[u32] {
        &self.rep
    }
    pub fn rows(&self) -> usize {
        self.ids.len()
    }
    pub fn groups(&self) -> usize {
        self.rep.len()
    }
    /// Group numbers made elsewhere, each in -1..groups-1.
    pub fn from_ids(ids: Vec<i32>, groups: usize, cancel: Cancel) -> Result<Grouping, Error> {
        if ids.len() > MAX_ROWS || groups > MAX_ROWS {
            return Err(Error::TooManyRows);
        }
        let mut rep = filled(groups, NO_ROW)?;
        let mut bad = None;
        rows(ids.len(), cancel, |i| {
            let g = ids[i];
            if g < -1 || g >= groups as i32 {
                bad = bad.or(Some(i));
            } else if g >= 0 && rep[g as usize] == NO_ROW {
                rep[g as usize] = i as u32;
            }
        })?;
        match bad {
            Some(row) => Err(Error::BadId { row }),
            None => Ok(Grouping { ids, rep }),
        }
    }
}

/// What a cell is to the numbering.
#[derive(Clone, Copy)]
enum Cell {
    Is(u64),
    Null,
    Drop,
}

/// Dense numbers in order of first appearance ([`NONE`] for dropped rows), and the first row of each.
struct Dense {
    ids: Vec<u32>,
    rep: Vec<u32>,
}

/// Chained hash table from 64-bit codes to numbers; h(x) = ((a x + b) mod 2^128) >> (128 - bits)
/// (Thorup, High speed hashing for integers and strings, section 3.3).
struct Table {
    a: u128,
    b: u128,
    bits: u32,
    heads: Vec<u32>,
    /// code and next entry of each number that has a code
    entries: Vec<(u64, u32, u32)>,
}

impl Table {
    fn new() -> Result<Table, Error> {
        let s = std::collections::hash_map::RandomState::new();
        let word = |i: u64| {
            let mut h = s.build_hasher();
            h.write_u64(i);
            h.finish() as u128
        };
        Ok(Table { a: word(0) << 64 | word(1), b: word(2) << 64 | word(3), bits: 10, heads: filled(1 << 10, NONE)?, entries: Vec::new() })
    }
    #[inline(always)]
    fn slot(&self, x: u64) -> usize {
        (self.a.wrapping_mul(x as u128).wrapping_add(self.b) >> (128 - self.bits)) as usize
    }
    /// The number of `code`, `new` if it wasn't there (then it is now).
    #[inline(always)]
    fn find(&mut self, code: u64, new: u32, cancel: Cancel) -> Result<u32, Error> {
        let mut h = self.slot(code);
        let mut e = self.heads[h];
        while e != NONE {
            let (c, id, next) = self.entries[e as usize];
            if c == code {
                return Ok(id);
            }
            e = next;
        }
        if self.entries.len() >= self.heads.len() && self.bits < MAX_BITS {
            self.grow(cancel)?;
            h = self.slot(code);
        }
        let at = self.entries.len() as u32;
        push(&mut self.entries, (code, new, self.heads[h]))?;
        self.heads[h] = at;
        Ok(new)
    }
    #[cold]
    fn grow(&mut self, cancel: Cancel) -> Result<(), Error> {
        self.bits = (self.bits + 2).min(MAX_BITS);
        self.heads = Vec::new();
        self.heads = filled(1 << self.bits, NONE)?;
        rows(self.entries.len(), cancel, |i| {
            let h = self.slot(self.entries[i].0);
            self.entries[i].2 = self.heads[h];
            self.heads[h] = i as u32;
        })
    }
}

fn number(n: usize, cell: impl Fn(usize) -> Cell, cancel: Cancel) -> Result<Dense, Error> {
    let (mut lo, mut hi) = (u64::MAX, 0);
    rows(n, cancel, |i| {
        if let Cell::Is(c) = cell(i) {
            lo = lo.min(c);
            hi = hi.max(c);
        }
    })?;
    let mut ids = filled(n, NONE)?;
    let mut rep: Vec<u32> = Vec::new();
    let mut null = NONE;
    if lo > hi || hi - lo < 2 * n as u64 + 1024 {
        let mut table = filled(if lo > hi { 0 } else { (hi - lo) as usize + 1 }, NONE)?;
        for from in (0..n).step_by(STEP) {
            if cancel() {
                return Err(Error::Cancelled);
            }
            for (i, id) in ids.iter_mut().enumerate().take(n.min(from + STEP)).skip(from) {
                let slot = match cell(i) {
                    Cell::Is(c) => &mut table[(c - lo) as usize],
                    Cell::Null => &mut null,
                    Cell::Drop => continue,
                };
                if *slot == NONE {
                    *slot = rep.len() as u32;
                    push(&mut rep, i as u32)?;
                }
                *id = *slot;
            }
        }
        return Ok(Dense { ids, rep });
    }
    let mut table = Table::new()?;
    for from in (0..n).step_by(STEP) {
        if cancel() {
            return Err(Error::Cancelled);
        }
        for (i, id) in ids.iter_mut().enumerate().take(n.min(from + STEP)).skip(from) {
            let new = rep.len() as u32;
            *id = match cell(i) {
                Cell::Is(c) => table.find(c, new, cancel)?,
                Cell::Null => {
                    if null == NONE {
                        null = new;
                    }
                    null
                }
                Cell::Drop => continue,
            };
            if *id == new {
                push(&mut rep, i as u32)?;
            }
        }
    }
    Ok(Dense { ids, rep })
}

/// A key column ready for use: `cell(i)` with text codes turned into ranks.
struct Ready<'a> {
    col: KeyColumn<'a>,
    rank: Vec<u32>,
    nan_is_null: bool,
}

impl<'a> Ready<'a> {
    fn new(k: usize, n: usize, col: KeyColumn<'a>, nan_is_null: bool, cancel: Cancel) -> Result<Self, Error> {
        if let Some(ok) = col.valid {
            check_len(n, ok.len())?;
        }
        let check_codes = |codes: &[u32], levels: usize| {
            check_len(n, codes.len())?;
            let mut bad = None;
            rows(n, cancel, |i| {
                if codes[i] as usize >= levels && col.valid.is_none_or(|v| v[i]) {
                    bad = bad.or(Some(i));
                }
            })?;
            bad.map_or(Ok(()), |row| Err(Error::BadCode { key: k, row }))
        };
        let mut rank = Vec::new();
        match col.key {
            Key::I64(x) => check_len(n, x.len())?,
            Key::F64(x) => check_len(n, x.len())?,
            Key::Bool(x) => check_len(n, x.len())?,
            Key::Code { codes, levels } => check_codes(codes, levels)?,
            Key::Text { codes, levels } => {
                check_codes(codes, levels.len())?;
                let m = levels.len().min(u32::MAX as usize);
                let mut by: Vec<u32> = with_room(m)?;
                by.extend(0..m as u32);
                sort_by(&mut by, |&a, &b| levels[a as usize].cmp(levels[b as usize]).then(a.cmp(&b)), cancel)?;
                rank = filled(m, 0)?;
                rows(m.saturating_sub(1), cancel, |j| {
                    let (p, q) = (by[j] as usize, by[j + 1] as usize);
                    rank[q] = rank[p] + (levels[p] != levels[q]) as u32;
                })?;
            }
        }
        Ok(Ready { col, rank, nan_is_null })
    }

    /// The code of a cell; codes are ordered as the keys are.
    #[inline(always)]
    fn cell(&self, i: usize) -> Option<u64> {
        if let Some(ok) = self.col.valid {
            if !ok[i] {
                return None;
            }
        }
        match self.col.key {
            Key::I64(x) => Some(x[i].code()),
            Key::F64(x) => {
                if self.nan_is_null && x[i].is_nan() {
                    None
                } else {
                    Some(x[i].code())
                }
            }
            Key::Bool(x) => Some(x[i] as u64),
            Key::Code { codes, .. } => Some(codes[i] as u64),
            Key::Text { codes, .. } => Some(self.rank[codes[i] as usize] as u64),
        }
    }

    fn number(&self, n: usize, nulls: Nulls, keep: impl Fn(usize) -> bool, cancel: Cancel) -> Result<Dense, Error> {
        let null = if nulls == Nulls::Own { Cell::Null } else { Cell::Drop };
        number(n, |i| if keep(i) { self.cell(i).map_or(null, Cell::Is) } else { Cell::Drop }, cancel)
    }
}

/// None (null) last.
fn nulls_last(a: Option<u64>, b: Option<u64>) -> Ordering {
    match (a, b) {
        (Some(a), Some(b)) => a.cmp(&b),
        (a, b) => a.is_none().cmp(&b.is_none()),
    }
}

/// Distinct values of a column of codes among the rows that `cell` doesn't drop: the first row of each.
/// Used for counting distinct values.
pub(crate) fn distinct_pairs(g: &Grouping, code: impl Fn(usize) -> Option<u64>, cancel: Cancel) -> Result<Vec<u32>, Error> {
    let n = g.rows();
    let v = number(n, |i| if g.ids[i] < 0 { Cell::Drop } else { code(i).map_or(Cell::Drop, Cell::Is) }, cancel)?;
    let width = v.rep.len() as u64;
    let pair = |i: usize| if v.ids[i] == NONE { Cell::Drop } else { Cell::Is(g.ids[i] as u64 * width + v.ids[i] as u64) };
    Ok(number(n, pair, cancel)?.rep)
}

fn ready<'a>(n: usize, keys: &[KeyColumn<'a>], opts: &GroupOptions, cancel: Cancel) -> Result<Vec<Ready<'a>>, Error> {
    if keys.is_empty() {
        return Err(Error::KeyCount);
    }
    if n > MAX_ROWS {
        return Err(Error::TooManyRows);
    }
    keys.iter().enumerate().map(|(k, &c)| Ready::new(k, n, c, opts.nan_is_null, cancel)).collect()
}

/// The position of each code in sorted order; the codes are distinct, None (at most one) comes last.
fn positions(m: usize, code: impl Fn(usize) -> Option<u64>, cancel: Cancel) -> Result<Vec<u32>, Error> {
    let mut by: Vec<(bool, u64, u32)> = with_room(m)?;
    rows(m, cancel, |g| {
        let c = code(g);
        by.push((c.is_none(), c.unwrap_or(0), g as u32));
    })?;
    sort_by(&mut by, |a, b| a.cmp(b), cancel)?;
    let mut pos = filled(m, 0)?;
    rows(m, cancel, |j| pos[by[j].2 as usize] = j as u32)?;
    Ok(pos)
}

/// The groups in order of first appearance, and for sorted groups the position of each in the order of the keys.
fn observed(n: usize, keys: &[Ready], opts: &GroupOptions, cancel: Cancel) -> Result<(Dense, Vec<u32>), Error> {
    let sorted = opts.order == Order::Sorted;
    let level_order = |k: &Ready, d: &Dense| match sorted {
        true => positions(d.rep.len(), |g| k.cell(d.rep[g] as usize), cancel),
        false => Ok(Vec::new()),
    };
    let mut all = keys[0].number(n, opts.nulls, |_| true, cancel)?;
    let mut pos = level_order(&keys[0], &all)?;
    for k in &keys[1..] {
        let one = k.number(n, opts.nulls, |i| all.ids[i] != NONE, cancel)?;
        let width = one.rep.len() as u64;
        let pair = |i: usize| match (all.ids[i], one.ids[i]) {
            (NONE, _) | (_, NONE) => Cell::Drop,
            (a, b) => Cell::Is(a as u64 * width + b as u64),
        };
        let next = number(n, pair, cancel)?;
        if sorted {
            // the order so far first, then this key's
            let one_pos = level_order(k, &one)?;
            let code = |g: usize| {
                let r = next.rep[g] as usize;
                Some(pos[all.ids[r] as usize] as u64 * width + one_pos[one.ids[r] as usize] as u64)
            };
            let p = positions(next.rep.len(), code, cancel)?;
            pos = p;
        }
        all = next;
    }
    Ok((all, pos))
}

/// Relabels: group g becomes to[g].
fn relabel(ids: &[u32], to: &[u32], cancel: Cancel) -> Result<Vec<i32>, Error> {
    let mut out = filled(ids.len(), -1)?;
    rows(ids.len(), cancel, |i| {
        if ids[i] != NONE {
            out[i] = to[ids[i] as usize] as i32;
        }
    })?;
    Ok(out)
}

/// Numbers the groups of equal keys.
pub fn group(n: usize, keys: &[KeyColumn], opts: &GroupOptions, cancel: Cancel) -> Result<Grouping, Error> {
    let keys = ready(n, keys, opts, cancel)?;
    let (d, to) = observed(n, &keys, opts, cancel)?;
    if opts.order == Order::First {
        let mut ids = filled(n, -1)?;
        rows(n, cancel, |i| ids[i] = d.ids[i] as i32)?; // (NONE is -1)
        return Ok(Grouping { ids, rep: d.rep });
    }
    let mut rep = filled(d.rep.len(), NO_ROW)?;
    rows(d.rep.len(), cancel, |g| rep[to[g] as usize] = d.rep[g])?;
    Ok(Grouping { ids: relabel(&d.ids, &to, cancel)?, rep })
}

/// A level of a key in a product.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Level {
    /// The value in this row (the first one that has it).
    Row(u32),
    /// A code of a factor that no row has.
    Unused(u32),
    /// The null; the first row that has it.
    Null(u32),
}

/// The groups of a cartesian product: group = ((l_1 L_2 + l_2) L_3 + l_3) ...
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Product {
    pub grouping: Grouping,
    /// The levels of each key, in order.
    pub levels: Vec<Vec<Level>>,
}

/// Numbers all combinations of the keys' levels, with or without rows; at most `max_groups`.
pub fn group_product(n: usize, keys: &[KeyColumn], opts: &GroupOptions, max_groups: usize, cancel: Cancel) -> Result<Product, Error> {
    let limit = max_groups.min(MAX_ROWS);
    let keys = ready(n, keys, opts, cancel)?;
    let by_first = GroupOptions { order: Order::First, ..*opts };
    let (d, _) = observed(n, &keys, &by_first, cancel)?;
    let mut total: u128 = 1;
    let mut parts = with_room(keys.len())?;
    for k in &keys {
        let one = k.number(n, opts.nulls, |i| d.ids[i] != NONE, cancel)?;
        let mut count = one.rep.len() as u128;
        if let Key::Code { levels, .. } = k.col.key {
            let mut null = false;
            rows(one.rep.len(), cancel, |j| null |= k.cell(one.rep[j] as usize).is_none())?;
            count = levels as u128 + null as u128;
        }
        // (saturate rather than wrap)
        total = total.saturating_mul(count);
        parts.push((one, count));
    }
    // An empty factor makes the product empty, but each list of levels is still built
    if total > limit as u128 || parts.iter().any(|p| p.1 > limit as u128) {
        return Err(Error::TooManyGroups { limit });
    }
    let mut number: Vec<u64> = filled(d.rep.len(), 0)?;
    let mut levels = with_room(keys.len())?;
    for (k, (one, count)) in keys.iter().zip(&parts) {
        let mut list: Vec<(Option<u64>, Level, u32)> = with_room(*count as usize)?;
        rows(one.rep.len(), cancel, |j| {
            let r = one.rep[j];
            let c = k.cell(r as usize);
            list.push((c, if c.is_some() { Level::Row(r) } else { Level::Null(r) }, j as u32));
        })?;
        if let Key::Code { levels, .. } = k.col.key {
            let mut used = filled(levels, false)?;
            rows(list.len(), cancel, |j| {
                if let Some(c) = list[j].0 {
                    used[c as usize] = true;
                }
            })?;
            // (there is room: count = levels, and one for a null)
            rows(levels, cancel, |c| {
                if !used[c] {
                    list.push((Some(c as u64), Level::Unused(c as u32), NONE));
                }
            })?;
        }
        if opts.order == Order::Sorted {
            sort_by(&mut list, |a, b| nulls_last(a.0, b.0), cancel)?;
        }
        let mut to = filled(one.rep.len(), 0u64)?;
        rows(list.len(), cancel, |new| {
            let old = list[new].2;
            if old != NONE {
                to[old as usize] = new as u64;
            }
        })?;
        rows(number.len(), cancel, |g| {
            number[g] = number[g] * *count as u64 + to[one.ids[d.rep[g] as usize] as usize];
        })?;
        let mut out = with_room(list.len())?;
        rows(list.len(), cancel, |j| out.push(list[j].1))?;
        levels.push(out);
    }
    let mut rep = filled(total as usize, NO_ROW)?;
    let mut to = with_room(number.len())?;
    rows(number.len(), cancel, |g| {
        rep[number[g] as usize] = d.rep[g];
        to.push(number[g] as u32);
    })?;
    Ok(Product { grouping: Grouping { ids: relabel(&d.ids, &to, cancel)?, rep }, levels })
}

/// The rows of each group: group g has perm[offsets[g] .. offsets[g+1]], ascending.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Ragged {
    pub offsets: Vec<usize>,
    pub perm: Vec<u32>,
}

pub fn ragged(g: &Grouping, cancel: Cancel) -> Result<Ragged, Error> {
    ragged_if(g, |_| true, cancel)
}

/// As [`ragged`], of the rows with `keep` only.
pub(crate) fn ragged_if(g: &Grouping, keep: impl Fn(usize) -> bool, cancel: Cancel) -> Result<Ragged, Error> {
    let (offsets, perm) = scatter(g, |i| keep(i).then_some(i as u32), cancel)?;
    Ok(Ragged { offsets, perm })
}

/// The values of `f` (None: skipped) gathered by group, in row order inside each.
pub(crate) fn scatter<T: Copy + Default>(g: &Grouping, f: impl Fn(usize) -> Option<T>, cancel: Cancel) -> Result<(Vec<usize>, Vec<T>), Error> {
    let mut offsets = filled(g.groups() + 1, 0usize)?;
    rows(g.rows(), cancel, |i| {
        if g.ids[i] >= 0 && f(i).is_some() {
            offsets[g.ids[i] as usize] += 1;
        }
    })?;
    // starts, then each start moves to its end while filling, which is the next group's start
    let mut sum = 0;
    let mut t = Ticker::new(cancel);
    for o in offsets.iter_mut() {
        let c = *o;
        *o = sum;
        sum += c;
        t.tick(1)?;
    }
    let mut out = filled(sum, T::default())?;
    rows(g.rows(), cancel, |i| {
        if g.ids[i] >= 0 {
            if let Some(x) = f(i) {
                let o = &mut offsets[g.ids[i] as usize];
                out[*o] = x;
                *o += 1;
            }
        }
    })?;
    let last = g.groups();
    offsets.copy_within(0..last, 1);
    offsets[0] = 0;
    Ok((offsets, out))
}
