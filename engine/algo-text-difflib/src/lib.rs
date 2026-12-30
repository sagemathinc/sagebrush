//! Longest-block sequence matching compatible with Python's `difflib.SequenceMatcher`. See SPEC.md.

mod suffix;

use std::cmp::Ordering;

/// Longest sequence accepted: two of them and two separators have positions below `u32::MAX`.
pub const MAX_LEN: usize = (1 << 31) - 2;
const NONE: u32 = u32::MAX;
const POLL: u64 = 1 << 16;
/// Equal pairs per element after which the pair search gives way to the suffix array.
const PAIRS_PER_ELEMENT: u64 = 16;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Error {
    /// A sequence or the junk list is longer than `MAX_LEN`.
    TooLong,
    /// A range ends after its sequence.
    BadRange,
    /// `n = 0` in `get_close_matches`.
    BadCount,
    /// The cutoff is not in `[0, 1]`.
    BadCutoff,
    /// The cancel callback returned true.
    Cancelled,
}

impl std::fmt::Display for Error {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.write_str(match self {
            Error::TooLong => "sequence too long",
            Error::BadRange => "range ends after the sequence",
            Error::BadCount => "n must be > 0",
            Error::BadCutoff => "cutoff must be in [0, 1]",
            Error::Cancelled => "cancelled",
        })
    }
}
impl std::error::Error for Error {}

/// Returns true to stop the computation.
pub type Cancel<'a> = &'a mut dyn FnMut() -> bool;

pub(crate) struct Ticker<'a> {
    cancel: Cancel<'a>,
    left: u64,
}

impl<'a> Ticker<'a> {
    pub(crate) fn new(cancel: Cancel<'a>) -> Self {
        Ticker { cancel, left: 0 }
    }
    #[inline]
    pub(crate) fn step(&mut self, work: u64) -> Result<(), Error> {
        if work < self.left {
            self.left -= work;
            return Ok(());
        }
        self.left = POLL;
        if (self.cancel)() {
            Err(Error::Cancelled)
        } else {
            Ok(())
        }
    }
}

/// `a[a..a+size] = b[b..b+size]`.
#[derive(Clone, Copy, Debug, PartialEq, Eq, PartialOrd, Ord)]
pub struct Match {
    pub a: usize,
    pub b: usize,
    pub size: usize,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Tag {
    Replace,
    Delete,
    Insert,
    Equal,
}

/// Turn `a[i1..i2]` into `b[j1..j2]`.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Opcode {
    pub tag: Tag,
    pub i1: usize,
    pub i2: usize,
    pub j1: usize,
    pub j2: usize,
}

#[derive(Clone, Copy, PartialEq, Eq)]
enum Kind {
    Indexed,
    Popular,
    Junk,
}

/// The second sequence, with symbols replaced by classes 0, 1, ... in increasing order of symbol.
struct Second {
    class: Vec<u32>,
    symbol: Vec<u32>,
    /// The positions of class `c` are `position[start[c]..start[c + 1]]`, ascending.
    start: Vec<u32>,
    position: Vec<u32>,
    kind: Vec<Kind>,
}

/// Buffers reused by all longest matches against one `b`.
struct Scratch {
    /// `row << 32 | length` of the common block ending at `b[j - 1]` in that row.
    run: Vec<u64>,
    row: u32,
    /// Class to text symbol for the suffix array; 0 = not in use.
    local: Vec<u32>,
}

fn sorted_pairs(s: &[u32]) -> Vec<u64> {
    let mut v: Vec<u64> = s.iter().enumerate().map(|(i, &c)| (c as u64) << 32 | i as u64).collect();
    v.sort_unstable();
    v
}

impl Second {
    fn new(b: &[u32], junk: &[u32], autojunk: bool) -> Result<Second, Error> {
        if b.len() > MAX_LEN || junk.len() > MAX_LEN {
            return Err(Error::TooLong);
        }
        let mut junk = junk.to_vec();
        junk.sort_unstable();
        let pairs = sorted_pairs(b);
        let mut class = vec![0u32; b.len()];
        let mut position = Vec::with_capacity(b.len());
        let mut symbol: Vec<u32> = Vec::new();
        let mut start = Vec::new();
        for (r, &p) in pairs.iter().enumerate() {
            let (c, i) = ((p >> 32) as u32, p as u32);
            if symbol.last() != Some(&c) {
                symbol.push(c);
                start.push(r as u32);
            }
            class[i as usize] = symbol.len() as u32 - 1;
            position.push(i);
        }
        start.push(b.len() as u32);
        let limit = if autojunk && b.len() >= 200 { b.len() / 100 + 1 } else { usize::MAX };
        let kind = symbol
            .iter()
            .enumerate()
            .map(|(c, s)| {
                if junk.binary_search(s).is_ok() {
                    Kind::Junk
                } else if (start[c + 1] - start[c]) as usize > limit {
                    Kind::Popular
                } else {
                    Kind::Indexed
                }
            })
            .collect();
        Ok(Second { class, symbol, start, position, kind })
    }

    fn classes_of(&self, a: &[u32]) -> Result<Vec<u32>, Error> {
        if a.len() > MAX_LEN {
            return Err(Error::TooLong);
        }
        if a.len() < 4096 {
            return Ok(a.iter().map(|c| self.symbol.binary_search(c).map_or(NONE, |k| k as u32)).collect());
        }
        let mut out = vec![NONE; a.len()];
        let mut k = 0;
        for p in sorted_pairs(a) {
            let c = (p >> 32) as u32;
            while k < self.symbol.len() && self.symbol[k] < c {
                k += 1;
            }
            if k < self.symbol.len() && self.symbol[k] == c {
                out[p as u32 as usize] = k as u32;
            }
        }
        Ok(out)
    }

    fn indexed(&self, c: u32) -> bool {
        c != NONE && self.kind[c as usize] == Kind::Indexed
    }

    fn positions(&self, c: u32) -> &[u32] {
        &self.position[self.start[c as usize] as usize..self.start[c as usize + 1] as usize]
    }

    fn scratch(&self) -> Scratch {
        Scratch { run: vec![0; self.class.len() + 1], row: 0, local: vec![0; self.symbol.len()] }
    }

    /// The core block by the diagonal recurrence, or None if it takes more than `budget` equal pairs.
    /// No core in these ranges may be longer than `bound`.
    fn core_by_pairs(
        &self,
        a: &[u32],
        r: [usize; 4],
        bound: usize,
        budget: u64,
        scratch: &mut Scratch,
        tick: &mut Ticker,
    ) -> Result<Option<Match>, Error> {
        let [alo, ahi, blo, bhi] = r;
        let mut best = Match { a: alo, b: blo, size: 0 };
        let mut best_end = usize::MAX;
        let mut spent = 0u64;
        for i in alo..ahi {
            // Rows are numbered over the life of the buffer. The row before the first one of a call must not
            // match anything, hence the extra step at i = alo.
            let advance = if i == alo { 2 } else { 1 };
            if scratch.row > u32::MAX - advance {
                scratch.run.fill(0);
                scratch.row = 0;
            }
            // After a reset inside a call the previous row is lost, so restart the call.
            if scratch.row == 0 && i > alo {
                return self.core_by_pairs(a, r, bound, budget, scratch, tick);
            }
            scratch.row += advance;
            tick.step(1)?;
            if !self.indexed(a[i]) {
                continue;
            }
            let all = self.positions(a[i]);
            let from = if blo == 0 { 0 } else { all.partition_point(|&j| (j as usize) < blo) };
            let (row, before) = ((scratch.row as u64) << 32, scratch.row - 1);
            let mut seen = 0u64;
            // Descending j: run[j] is still the previous row's value when run[j + 1] is written.
            let to = if bhi == self.class.len() { all.len() } else { all.partition_point(|&j| (j as usize) < bhi) };
            for &j in all.get(from..to).unwrap_or(&[]).iter().rev() {
                let j = j as usize;
                seen += 1;
                let old = scratch.run[j];
                let k = if j > blo && (old >> 32) as u32 == before { (old as u32) as usize + 1 } else { 1 };
                scratch.run[j + 1] = row | k as u64;
                // In one row the last update has the smallest j.
                if k > best.size || (k == best.size && best_end == i) {
                    best = Match { a: i + 1 - k, b: j + 1 - k, size: k };
                    best_end = i;
                }
            }
            tick.step(seen)?;
            if best.size >= bound {
                // Later rows can only tie, with a larger i.
                break;
            }
            spent += seen;
            if spent > budget {
                return Ok(None);
            }
        }
        Ok(Some(best))
    }

    fn core_by_suffixes(
        &self,
        a: &[u32],
        r: [usize; 4],
        scratch: &mut Scratch,
        tick: &mut Ticker,
    ) -> Result<Match, Error> {
        let [alo, ahi, blo, bhi] = r;
        // 0 ends the text, 1 separates, the symbols of b[blo..bhi] follow in order of appearance.
        let mut symbols = 2u32;
        for &c in &self.class[blo..bhi] {
            if self.indexed(c) && scratch.local[c as usize] == 0 {
                scratch.local[c as usize] = symbols;
                symbols += 1;
            }
        }
        let mut text: Vec<u32> = Vec::with_capacity(ahi - alo + bhi - blo + 2);
        let mut origin: Vec<u32> = Vec::with_capacity(ahi - alo + bhi - blo + 2);
        let mut append = |s: &[u32], lo: usize, local: &[u32]| {
            for (t, &c) in s.iter().enumerate() {
                let x = if c == NONE { 0 } else { local[c as usize] };
                if x != 0 || text.last() != Some(&1) {
                    text.push(x.max(1));
                    origin.push((lo + t) as u32);
                }
            }
            text.len()
        };
        append(&a[alo..ahi], alo, &scratch.local);
        // NONE appends one separator unless there is one already.
        let split = append(&[NONE], 0, &scratch.local);
        append(&self.class[blo..bhi], blo, &scratch.local);
        text.push(0);
        origin.push(0);
        for &c in &self.class[blo..bhi] {
            scratch.local[c as usize] = 0;
        }
        tick.step(text.len() as u64)?;
        Ok(match suffix::longest_common(&text, split, symbols as usize, tick)? {
            Some((i, j, size)) => Match { a: origin[i] as usize, b: origin[j] as usize, size },
            None => Match { a: alo, b: blo, size: 0 },
        })
    }

    /// The longest match and the size of its core, which must be at most `bound`.
    fn longest(
        &self,
        a: &[u32],
        r: [usize; 4],
        bound: usize,
        scratch: &mut Scratch,
        tick: &mut Ticker,
    ) -> Result<(Match, usize), Error> {
        let [alo, ahi, blo, bhi] = r;
        if alo >= ahi || blo >= bhi {
            return Ok((Match { a: alo, b: blo, size: 0 }, 0));
        }
        let budget = PAIRS_PER_ELEMENT * (ahi - alo + bhi - blo) as u64 + 4096;
        let core = match self.core_by_pairs(a, r, bound, budget, scratch, tick)? {
            Some(m) => m,
            None => self.core_by_suffixes(a, r, scratch, tick)?,
        };
        let (mut i, mut j, mut end_i, mut end_j) = (core.a, core.b, core.a + core.size, core.b + core.size);
        for junk in [false, true] {
            let joins = |x: usize, y: usize| {
                let c = self.class[y];
                a[x] == c && (self.kind[c as usize] == Kind::Junk) == junk
            };
            while i > alo && j > blo && joins(i - 1, j - 1) {
                i -= 1;
                j -= 1;
            }
            while end_i < ahi && end_j < bhi && joins(end_i, end_j) {
                end_i += 1;
                end_j += 1;
            }
        }
        tick.step((end_i - i) as u64)?;
        Ok((Match { a: i, b: j, size: end_i - i }, core.size))
    }

    fn blocks(&self, a: &[u32], scratch: &mut Scratch, tick: &mut Ticker) -> Result<Vec<Match>, Error> {
        let (la, lb) = (a.len(), self.class.len());
        let mut found = Vec::new();
        // Every range comes with the core size of the range it was cut from: no core inside can be longer.
        let mut stack = vec![([0, la, 0, lb], usize::MAX)];
        while let Some((r, bound)) = stack.pop() {
            let [alo, ahi, blo, bhi] = r;
            let (m, core) = self.longest(a, r, bound, scratch, tick)?;
            if m.size == 0 {
                continue;
            }
            found.push(m);
            if alo < m.a && blo < m.b {
                stack.push(([alo, m.a, blo, m.b], core));
            }
            if m.a + m.size < ahi && m.b + m.size < bhi {
                stack.push(([m.a + m.size, ahi, m.b + m.size, bhi], core));
            }
        }
        found.sort_unstable();
        let mut out: Vec<Match> = Vec::with_capacity(found.len() + 1);
        for m in found {
            match out.last_mut() {
                Some(p) if p.a + p.size == m.a && p.b + p.size == m.b => p.size += m.size,
                _ => out.push(m),
            }
        }
        out.push(Match { a: la, b: lb, size: 0 });
        Ok(out)
    }

    /// Size of the multiset intersection.
    fn common(&self, a: &[u32]) -> usize {
        let mut a: Vec<u32> = a.iter().copied().filter(|&c| c != NONE).collect();
        a.sort_unstable();
        a.chunk_by(|x, y| x == y).map(|g| g.len().min(self.positions(g[0]).len())).sum()
    }
}

fn quotient(matches: usize, total: usize) -> f64 {
    if total == 0 {
        1.0
    } else {
        2.0 * matches as f64 / total as f64
    }
}

/// The opcodes of a list of matching blocks ending with its sentinel.
fn opcodes_of(blocks: &[Match]) -> Vec<Opcode> {
    let (mut i, mut j) = (0, 0);
    let mut out = Vec::new();
    for m in blocks {
        let tag = match (i < m.a, j < m.b) {
            (true, true) => Some(Tag::Replace),
            (true, false) => Some(Tag::Delete),
            (false, true) => Some(Tag::Insert),
            (false, false) => None,
        };
        if let Some(tag) = tag {
            out.push(Opcode { tag, i1: i, i2: m.a, j1: j, j2: m.b });
        }
        i = m.a + m.size;
        j = m.b + m.size;
        if m.size > 0 {
            out.push(Opcode { tag: Tag::Equal, i1: m.a, i2: i, j1: m.b, j2: j });
        }
    }
    out
}

/// Python's `SequenceMatcher(isjunk, a, b, autojunk)`.
pub struct SequenceMatcher {
    a: Vec<u32>,
    b: Second,
}

impl SequenceMatcher {
    pub fn new(a: &[u32], b: &[u32], junk: &[u32], autojunk: bool) -> Result<Self, Error> {
        if a.len() > MAX_LEN {
            return Err(Error::TooLong);
        }
        let b = Second::new(b, junk, autojunk)?;
        Ok(SequenceMatcher { a: b.classes_of(a)?, b })
    }

    /// Replaces `a` and keeps the preparation of `b`.
    pub fn set_seq1(&mut self, a: &[u32]) -> Result<(), Error> {
        self.a = self.b.classes_of(a)?;
        Ok(())
    }

    fn symbols(&self, kind: Kind) -> Vec<u32> {
        self.b.symbol.iter().zip(&self.b.kind).filter(|(_, &k)| k == kind).map(|(&s, _)| s).collect()
    }

    /// The junk symbols that occur in `b`, ascending.
    pub fn junk(&self) -> Vec<u32> {
        self.symbols(Kind::Junk)
    }

    /// The popular symbols of `b`, ascending.
    pub fn popular(&self) -> Vec<u32> {
        self.symbols(Kind::Popular)
    }

    pub fn find_longest_match(
        &self,
        alo: usize,
        ahi: usize,
        blo: usize,
        bhi: usize,
        cancel: Cancel,
    ) -> Result<Match, Error> {
        if ahi > self.a.len() || bhi > self.b.class.len() {
            return Err(Error::BadRange);
        }
        let r = [alo, ahi, blo, bhi];
        Ok(self.b.longest(&self.a, r, usize::MAX, &mut self.b.scratch(), &mut Ticker::new(cancel))?.0)
    }

    pub fn matching_blocks(&self, cancel: Cancel) -> Result<Vec<Match>, Error> {
        self.b.blocks(&self.a, &mut self.b.scratch(), &mut Ticker::new(cancel))
    }

    pub fn opcodes(&self, cancel: Cancel) -> Result<Vec<Opcode>, Error> {
        Ok(opcodes_of(&self.matching_blocks(cancel)?))
    }

    pub fn grouped_opcodes(&self, n: usize, cancel: Cancel) -> Result<Vec<Vec<Opcode>>, Error> {
        let mut codes = self.opcodes(cancel)?;
        if let Some(c) = codes.first_mut().filter(|c| c.tag == Tag::Equal) {
            c.i1 = c.i1.max(c.i2.saturating_sub(n));
            c.j1 = c.j1.max(c.j2.saturating_sub(n));
        }
        if let Some(c) = codes.last_mut().filter(|c| c.tag == Tag::Equal) {
            c.i2 = c.i2.min(c.i1.saturating_add(n));
            c.j2 = c.j2.min(c.j1.saturating_add(n));
        }
        let mut groups = Vec::new();
        let mut group: Vec<Opcode> = Vec::new();
        for mut c in codes {
            if c.tag == Tag::Equal && c.i2 - c.i1 > n.saturating_mul(2) {
                // Longer than 2n, so n is small and nothing is clipped.
                group.push(Opcode { i2: c.i1 + n, j2: c.j1 + n, ..c });
                groups.push(std::mem::take(&mut group));
                c.i1 = c.i2 - n;
                c.j1 = c.j2 - n;
            }
            group.push(c);
        }
        if !group.is_empty() && !(group.len() == 1 && group[0].tag == Tag::Equal) {
            groups.push(group);
        }
        Ok(groups)
    }

    fn total(&self) -> usize {
        self.a.len() + self.b.class.len()
    }

    pub fn ratio(&self, cancel: Cancel) -> Result<f64, Error> {
        let matches = self.matching_blocks(cancel)?.iter().map(|m| m.size).sum();
        Ok(quotient(matches, self.total()))
    }

    pub fn quick_ratio(&self) -> f64 {
        quotient(self.b.common(&self.a), self.total())
    }

    pub fn real_quick_ratio(&self) -> f64 {
        quotient(self.a.len().min(self.b.class.len()), self.total())
    }
}

/// Python's `get_close_matches`: positions in `list` of the best candidates, best first.
pub fn get_close_matches(
    word: &[u32],
    list: &[&[u32]],
    n: usize,
    cutoff: f64,
    cancel: Cancel,
) -> Result<Vec<usize>, Error> {
    if n == 0 {
        return Err(Error::BadCount);
    }
    if !(0.0..=1.0).contains(&cutoff) {
        return Err(Error::BadCutoff);
    }
    if list.iter().any(|x| x.len() > MAX_LEN) {
        return Err(Error::TooLong);
    }
    let b = Second::new(word, &[], true)?;
    let mut scratch = b.scratch();
    let mut tick = Ticker::new(cancel);
    let mut kept: Vec<(f64, usize)> = Vec::new();
    for (index, x) in list.iter().enumerate() {
        tick.step(x.len() as u64 + 1)?;
        let total = x.len() + word.len();
        if quotient(x.len().min(word.len()), total) < cutoff {
            continue;
        }
        let a = b.classes_of(x)?;
        if quotient(b.common(&a), total) < cutoff {
            continue;
        }
        let score = quotient(b.blocks(&a, &mut scratch, &mut tick)?.iter().map(|m| m.size).sum(), total);
        if score >= cutoff {
            kept.push((score, index));
        }
    }
    // Scores are finite. The sort is stable, so equal candidates stay in list order.
    kept.sort_by(|x, y| y.0.partial_cmp(&x.0).unwrap_or(Ordering::Equal).then_with(|| list[y.1].cmp(list[x.1])));
    kept.truncate(n);
    Ok(kept.into_iter().map(|(_, index)| index).collect())
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Both core searches on the same ranges, and across a wrap of the row counter.
    #[test]
    fn pairs_and_suffixes_agree() {
        let mut x = 12345u64;
        let mut next = |m: usize| {
            x = x.wrapping_mul(6364136223846793005).wrapping_add(1442695040888963407);
            ((x >> 33) % m as u64) as usize
        };
        let mut never = || false;
        let mut tick = Ticker::new(&mut never);
        for round in 0..60_000 {
            let k = 1 + next(6);
            let (n, m) = (1 + next(30), 1 + next(30));
            let a: Vec<u32> = (0..n).map(|_| next(k + 1) as u32).collect();
            let b: Vec<u32> = (0..m).map(|_| next(k) as u32).collect();
            let junk: Vec<u32> = (0..k as u32).filter(|_| next(4) == 0).collect();
            let s = Second::new(&b, &junk, false).unwrap();
            let a = s.classes_of(&a).unwrap();
            let (alo, blo) = (next(n), next(m));
            let r = [alo, alo + 1 + next(n - alo), blo, blo + 1 + next(m - blo)];
            let mut scratch = s.scratch();
            if round % 2 == 0 {
                scratch.row = u32::MAX - next(40) as u32;
            }
            let p = s.core_by_pairs(&a, r, usize::MAX, u64::MAX, &mut scratch, &mut tick).unwrap().unwrap();
            let q = s.core_by_suffixes(&a, r, &mut scratch, &mut tick).unwrap();
            assert_eq!(p, q, "{a:?} {b:?} {junk:?} {r:?}");
            let early = s.core_by_pairs(&a, r, p.size, u64::MAX, &mut scratch, &mut tick).unwrap().unwrap();
            assert_eq!(p, early);
            assert!(scratch.local.iter().all(|&c| c == 0));
        }
    }
}
