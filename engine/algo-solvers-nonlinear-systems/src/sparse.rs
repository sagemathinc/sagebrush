//! Sparsity patterns: greedy colouring of the columns, and an order with a small band.

use crate::Error;

/// The places of the nonzeros of a square matrix, by columns.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Pattern {
    n: usize,
    ptr: Vec<usize>,
    rows: Vec<usize>,
}

impl Pattern {
    /// Column j has its nonzeros in the rows `rows[ptr[j]..ptr[j + 1]]`, strictly increasing and below n.
    pub fn new(n: usize, ptr: Vec<usize>, rows: Vec<usize>) -> Result<Self, Error> {
        let bad = |t| Err(Error::InvalidInput(t));
        if n == 0 || ptr.len() != n.saturating_add(1) || ptr[0] != 0 || ptr[n] != rows.len() {
            return bad("pattern: ptr must have n + 1 entries, from 0 to the number of rows given");
        }
        for w in ptr.windows(2) {
            if w[0] > w[1] || w[1] > rows.len() {
                return bad("pattern: ptr must not decrease");
            }
            let c = &rows[w[0]..w[1]];
            if c.windows(2).any(|p| p[0] >= p[1]) || c.last().is_some_and(|r| *r >= n) {
                return bad("pattern: rows of a column must increase and be below n");
            }
        }
        Ok(Pattern { n, ptr, rows })
    }
    /// All (i, j) with j - upper <= i <= j + lower. `TooLarge` when they are more than can be addressed, or without memory.
    pub fn banded(n: usize, lower: usize, upper: usize) -> Result<Self, Error> {
        let (lower, upper) = (lower.min(n.saturating_sub(1)), upper.min(n.saturating_sub(1)));
        let (Some(count), Some(starts)) = (band_count(n, lower, upper), n.checked_add(1)) else { return Err(Error::TooLarge) };
        // exactly as much as is needed: growing by doubling could pass isize::MAX bytes on 32 bits
        let (mut ptr, mut rows) = (Vec::new(), Vec::new());
        if ptr.try_reserve_exact(starts).is_err() || rows.try_reserve_exact(count).is_err() {
            return Err(Error::TooLarge);
        }
        ptr.push(0);
        for j in 0..n {
            rows.extend(j.saturating_sub(upper)..j.saturating_add(lower).saturating_add(1).min(n));
            ptr.push(rows.len());
        }
        Pattern::new(n, ptr, rows)
    }
    pub fn n(&self) -> usize {
        self.n
    }
    /// The number of nonzeros.
    pub fn len(&self) -> usize {
        self.rows.len()
    }
    pub fn is_empty(&self) -> bool {
        self.rows.is_empty()
    }
    /// The rows of all columns, one column after the other.
    pub fn rows(&self) -> &[usize] {
        &self.rows
    }
    /// Where column j (< n) is in `rows`.
    pub(crate) fn range(&self, j: usize) -> std::ops::Range<usize> {
        self.ptr[j]..self.ptr[j + 1]
    }
    fn transpose(&self) -> Pattern {
        let mut ptr = vec![0; self.n + 1];
        self.rows.iter().for_each(|&i| ptr[i + 1] += 1);
        (0..self.n).for_each(|i| ptr[i + 1] += ptr[i]);
        let mut next = ptr.clone();
        let mut rows = vec![0; self.rows.len()];
        for j in 0..self.n {
            for &i in &self.rows[self.range(j)] {
                rows[next[i]] = j;
                next[i] += 1;
            }
        }
        Pattern { n: self.n, ptr, rows }
    }
}

/// The entries of a band inside an n x n matrix, for lower, upper < n (or n = 0): all n^2 without the corners cut off. `None`: more than a usize.
fn band_count(n: usize, lower: usize, upper: usize) -> Option<usize> {
    let n = n as u128;
    // k (k + 1) / 2 entries for the k = n - 1 - width diagonals beyond the band
    let cut = |width: usize| {
        let k = (n - 1).saturating_sub(width as u128);
        k * (k + 1) / 2
    };
    if n == 0 {
        return Some(0);
    }
    usize::try_from(n * n - cut(lower) - cut(upper)).ok()
}

/// Entries that may be looked at between two questions to `cancel`.
const ASK_AFTER: usize = 1 << 20;

/// Colours 0, 1, ... for the columns such that two columns with a nonzero in the same row differ, and the number of colours.
/// The greedy method in the natural order and in the order of decreasing column length; the better of the two.
/// `cancel` is asked after every 2^20 entries looked at.
pub fn color_columns(p: &Pattern, cancel: &mut dyn FnMut() -> bool) -> Result<(Vec<usize>, usize), Error> {
    let t = p.transpose();
    let mut greedy = |order: &mut dyn Iterator<Item = usize>| {
        let mut color = vec![usize::MAX; p.n];
        let mut seen = vec![usize::MAX; p.n + 1];
        let mut count = 0;
        // entries looked at since the last question; ask at once
        let mut work = ASK_AFTER;
        for j in order {
            for &i in &p.rows[p.range(j)] {
                if work >= ASK_AFTER {
                    work = 0;
                    if cancel() {
                        return Err(Error::Cancelled);
                    }
                }
                work += 1 + t.range(i).len();
                for &k in &t.rows[t.range(i)] {
                    if color[k] != usize::MAX {
                        seen[color[k]] = j;
                    }
                }
            }
            let c = seen.iter().position(|s| *s != j).unwrap_or(0);
            work += c + 1;
            color[j] = c;
            count = count.max(c + 1);
        }
        Ok((color, count))
    };
    let a = greedy(&mut (0..p.n))?;
    // no colouring has fewer colours than the longest row
    if a.1 <= (0..p.n).map(|i| t.range(i).len()).max().unwrap_or(0) {
        return Ok(a);
    }
    let mut by: Vec<usize> = (0..p.n).collect();
    by.sort_by_key(|&j| std::cmp::Reverse(p.range(j).len()));
    let b = greedy(&mut by.into_iter())?;
    Ok(if b.1 < a.1 { b } else { a })
}

/// The order in which a sparse Jacobian is factorised.
#[derive(Clone, Debug)]
pub(crate) struct Plan {
    /// new -> old, for rows and columns alike
    pub perm: Vec<usize>,
    /// old -> new
    pub inv: Vec<usize>,
    pub kl: usize,
    pub ku: usize,
    /// false: treat the matrix as dense
    pub banded: bool,
}

impl Plan {
    pub(crate) fn new(p: &Pattern, cancel: &mut dyn FnMut() -> bool) -> Result<Plan, Error> {
        let id: Vec<usize> = (0..p.n).collect();
        let a = Plan::with(p, id);
        let b = Plan::with(p, reverse_cuthill_mckee(p, cancel)?);
        Ok(if b.kl + b.ku < a.kl + a.ku { b } else { a })
    }
    fn with(p: &Pattern, perm: Vec<usize>) -> Plan {
        let mut inv = vec![0; p.n];
        perm.iter().enumerate().for_each(|(k, &o)| inv[o] = k);
        let (mut kl, mut ku) = (0, 0);
        for j in 0..p.n {
            for &i in &p.rows[p.range(j)] {
                kl = kl.max(inv[i].saturating_sub(inv[j]));
                ku = ku.max(inv[j].saturating_sub(inv[i]));
            }
        }
        // rotations cost about 6 n (kl+1)(kl+ku+1), dense Householder 4/3 n^3 in a faster loop
        let banded = (kl + 1).saturating_mul(kl + ku + 1) <= p.n.saturating_mul(p.n) / 16 || p.n <= 4 && kl + ku == 0;
        Plan { perm, inv, kl, ku, banded }
    }
}

fn reverse_cuthill_mckee(p: &Pattern, cancel: &mut dyn FnMut() -> bool) -> Result<Vec<usize>, Error> {
    let t = p.transpose();
    let deg = |j: usize| p.range(j).len() + t.range(j).len();
    let mut starts: Vec<usize> = (0..p.n).collect();
    starts.sort_by_key(|&j| deg(j));
    let mut seen = vec![false; p.n];
    let mut q = Vec::with_capacity(p.n);
    let mut head = 0;
    let mut work = ASK_AFTER;
    for s in starts {
        if seen[s] {
            continue;
        }
        seen[s] = true;
        q.push(s);
        while head < q.len() {
            let v = q[head];
            head += 1;
            if work >= ASK_AFTER {
                work = 0;
                if cancel() {
                    return Err(Error::Cancelled);
                }
            }
            work += deg(v);
            let from = q.len();
            for &w in p.rows[p.range(v)].iter().chain(&t.rows[t.range(v)]) {
                if !seen[w] {
                    seen[w] = true;
                    q.push(w);
                }
            }
            q[from..].sort_by_key(|&w| deg(w));
        }
    }
    q.reverse();
    Ok(q)
}

#[cfg(test)]
mod tests {
    #[test]
    fn entries_of_a_band() {
        // by hand: nothing; a diagonal; 5 + 4 + 3 + 4; all of a 3 x 3; the diagonal of the largest matrix, and all of it
        let most = usize::MAX;
        for (n, l, u, k) in [(0, 0, 0, Some(0)), (7, 0, 0, Some(7)), (5, 2, 1, Some(16)), (3, 2, 2, Some(9)), (most, 0, 0, Some(most)), (most, most - 1, most - 1, None)] {
            assert_eq!(super::band_count(n, l, u), k);
        }
    }
}
