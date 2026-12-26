//! The optimum for small n by branch and bound with the Gilmore-Lawler bound.

use crate::{admit, assign::Assigner, place, scaled, two_opt, value, width, Error, ExactSum, Poll, TwoOptOptions, NONE};
use std::cmp::Ordering;

/// The largest n of `exact`.
pub const EXACT_MAX_N: usize = 10;

/// What rounding can do to a bound, in the scaled problem (|A|, |B| < 2, n <= 10): see SPEC.md, "Exact search".
const MARGIN: f64 = 1.0 / (1u64 << 20) as f64;

struct Search<'a> {
    n: usize,
    /// The problem as a minimization, the matched rows first: A and B scaled, and the ones given with A's sign.
    x: Vec<f64>,
    y: Vec<f64>,
    a: Vec<f64>,
    b: &'a [f64],
    /// What rounding can do to a value: 0 when everything is computed exactly.
    margin: f64,
    p: [usize; EXACT_MAX_N],
    best: [usize; EXACT_MAX_N],
    best_value: f64,
    /// `best` was met by this search, in its order (and isn't only the start's).
    met: bool,
    first: usize,
    assigner: Assigner,
    nodes: u64,
}

impl Search<'_> {
    fn exact_value(&self, p: &[usize; EXACT_MAX_N]) -> ExactSum {
        let mut sum = ExactSum::new();
        for i in 0..self.n {
            for j in 0..self.n {
                sum.add(self.a[i * self.n + j], self.b[p[i] * self.n + p[j]]);
            }
        }
        sum
    }

    /// All ways to go on from p(0), .., p(depth - 1), whose terms of f sum to `sum`.
    fn go(&mut self, depth: usize, used: u16, sum: f64, poll: &mut Poll) -> Result<(), Error> {
        let n = self.n;
        poll.work(8 * n * n * n)?;
        self.nodes += 1;
        if depth == n {
            let far = sum - self.best_value;
            let order = if far.abs() > 2.0 * self.margin || self.margin == 0.0 {
                far.partial_cmp(&0.0).unwrap_or(Ordering::Equal)
            } else {
                self.exact_value(&self.p).minus(&self.exact_value(&self.best)).sign()
            };
            if order == Ordering::Less || (order == Ordering::Equal && !self.met) {
                self.best = self.p;
                self.best_value = sum;
                self.met = true;
            }
            return Ok(());
        }
        let m = n - depth;
        let mut free = [0usize; EXACT_MAX_N];
        for (f, j) in free.iter_mut().zip((0..n).filter(|j| used >> j & 1 == 0)) {
            *f = j;
        }
        let free = &free[..m];
        let (x, y, p) = (&self.x, &self.y, &self.p);
        // What row i costs at column r with the rows placed, the other rows' terms at their least: the products of
        // the rest of row i, increasing, and of the rest of row r, decreasing.
        let mut cost = [0.0; EXACT_MAX_N * EXACT_MAX_N];
        let mut own = [0.0; EXACT_MAX_N];
        let mut ups = [[0.0; EXACT_MAX_N]; EXACT_MAX_N];
        let mut downs = [[0.0; EXACT_MAX_N]; EXACT_MAX_N];
        for k in 0..m {
            let (i, r) = (depth + k, free[k]);
            for (slot, j) in (depth..n).filter(|&j| j != i).enumerate() {
                ups[k][slot] = x[i * n + j];
            }
            for (slot, &j) in free.iter().filter(|&&j| j != r).enumerate() {
                downs[k][slot] = y[r * n + j];
            }
            ups[k][..m - 1].sort_unstable_by(f64::total_cmp);
            downs[k][..m - 1].sort_unstable_by(|a, b| b.total_cmp(a));
        }
        for k in 0..m {
            let i = depth + k;
            for (c, &r) in free.iter().enumerate() {
                let mut s = x[i * n + i] * y[r * n + r];
                for q in 0..depth {
                    s += x[i * n + q] * y[r * n + p[q]] + x[q * n + i] * y[p[q] * n + r];
                }
                if k == 0 {
                    own[c] = s;
                }
                cost[k * m + c] = s + (0..m - 1).map(|t| ups[k][t] * downs[c][t]).sum::<f64>();
            }
        }
        let cost = &cost[..m * m];
        self.assigner.assign(m, cost, false, poll)?;
        // Any u and v bound every assignment from below: the sum of u and v, less what they overshoot.
        let (u, v) = (&self.assigner.u[..m], &self.assigner.v[..m]);
        let mut over = 0.0f64;
        for (row, u) in cost.chunks_exact(m).zip(u) {
            for (c, v) in row.iter().zip(v) {
                over = over.min(c - u - v);
            }
        }
        let bound = sum + u.iter().sum::<f64>() + v.iter().sum::<f64>() + m as f64 * over - self.margin;
        // (a value equal to that of a permutation met is of a later one in the order: no gain)
        if bound > self.best_value + self.margin || (self.met && bound >= self.best_value + self.margin) {
            return Ok(());
        }
        let fixed = depth < self.first;
        let mut choices = [(0usize, 0.0); EXACT_MAX_N];
        for (c, &r) in free.iter().enumerate() {
            choices[c] = (r, own[c]);
        }
        for &(r, own) in &choices[..m] {
            if fixed && r != self.p[depth] {
                continue;
            }
            let kept = self.p[depth];
            self.p[depth] = r;
            self.go(depth + 1, used | 1 << r, sum + own, poll)?;
            self.p[depth] = kept;
        }
        Ok(())
    }
}

/// An optimal permutation, the first in lexicographic order, and f of it correctly rounded.
pub fn exact(
    n: usize,
    a: &[f64],
    b: &[f64],
    maximize: bool,
    partial_match: &[(usize, usize)],
    cancel: &mut dyn FnMut() -> bool,
) -> Result<(Vec<usize>, f64), Error> {
    if n > EXACT_MAX_N {
        return Err(Error::TooLarge);
    }
    let poll = &mut Poll::new(cancel);
    admit(n, a, b, poll)?;
    let (seeded, _) = place(n, partial_match, Error::PartialMatch)?;
    // The matched rows first, the others in increasing order.
    let mut rows: Vec<usize> = (0..n).filter(|&i| seeded[i] != NONE).collect();
    let first = rows.len();
    rows.extend((0..n).filter(|&i| seeded[i] == NONE));
    let mut turned = vec![0.0; n * n];
    for (i, &r) in rows.iter().enumerate() {
        for (j, &c) in rows.iter().enumerate() {
            turned[i * n + j] = if maximize { -a[r * n + c] } else { a[r * n + c] };
        }
    }
    // Local search for a first bound: its last word is exact, so its value only has to be computed here.
    let matched: Vec<(usize, usize)> = (0..first).map(|i| (i, seeded[rows[i]])).collect();
    let start = two_opt(
        n,
        &scaled(&turned, poll)?,
        &scaled(b, poll)?,
        &TwoOptOptions { partial_match: &matched, max_tests: Some(10_000), ..Default::default() },
        poll.cancel,
    )?;
    let mut p = [0; EXACT_MAX_N];
    p[..n].copy_from_slice(&start.col_ind);
    let (x, y) = (scaled(&turned, poll)?, scaled(b, poll)?);
    // Every number of the search is then an integer below 2^53 times one power of two (SPEC.md).
    let integral = width(a, poll)? + width(b, poll)? + 26 <= 53;
    let mut search = Search {
        n,
        x,
        y,
        a: turned,
        b,
        margin: if integral { 0.0 } else { MARGIN },
        p,
        best: p,
        best_value: start.fun,
        met: false,
        first,
        assigner: Assigner::new(n)?,
        nodes: 0,
    };
    search.go(0, 0, 0.0, poll)?;
    let mut out = vec![0; n];
    for (i, &r) in rows.iter().enumerate() {
        out[r] = search.best[i];
    }
    let fun = value(n, a, b, &out, poll)?;
    Ok((out, fun))
}
