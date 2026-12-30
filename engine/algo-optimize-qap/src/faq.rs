//! FAQ: Frank-Wolfe steps on doubly stochastic matrices, then a projection to a permutation.
//!
//! `faq` and `balanced` are adapted from SciPy 1.18.1, scipy/optimize/_qap.py (`_quadratic_assignment_faq`,
//! `_doubly_stochastic`), BSD 3-clause, see LICENSE-SCIPY.txt. The products A P B' and A' P B are carried from step
//! to step instead of being multiplied out again (SPEC.md, "Cost").

use crate::{admit, assign::Assigner, filled, is_order, place, scaled, value, Error, Poll, NONE};

/// Where the steps start. m is the number of free rows.
#[derive(Clone, Copy, Debug, Default)]
pub enum Start<'a> {
    /// Every entry 1/m.
    #[default]
    Barycenter,
    /// A doubly stochastic m x m matrix.
    Given(&'a [f64]),
    /// (J + K)/2 with J the barycenter and K these m x m numbers from [0, 1], balanced.
    Uniforms(&'a [f64]),
}

#[derive(Clone, Copy, Debug)]
pub struct FaqOptions<'a> {
    pub maximize: bool,
    /// Pairs (i, j) with p(i) = j fixed.
    pub partial_match: &'a [(usize, usize)],
    pub start: Start<'a>,
    /// An order of the free columns: a permutation of 0..m, applied to them in increasing order.
    pub shuffle: Option<&'a [usize]>,
    pub max_iter: usize,
    pub tol: f64,
}

impl Default for FaqOptions<'_> {
    fn default() -> Self {
        FaqOptions { maximize: false, partial_match: &[], start: Start::Barycenter, shuffle: None, max_iter: 30, tol: 0.03 }
    }
}

#[derive(Clone, Debug, PartialEq)]
pub struct Faq {
    /// p(i) for each i.
    pub col_ind: Vec<usize>,
    /// f(p), correctly rounded.
    pub fun: f64,
    /// The number of steps.
    pub nit: usize,
    /// Whether the last step was shorter than tol (false: max_iter reached).
    pub converged: bool,
}

/// The sums of a start's rows and columns must be this close to 1, as numpy.allclose has it.
const SUM_TOL: f64 = 1e-8 + 1e-5;

/// A matrix of zeros: writing a large one takes time too.
fn zeros(size: usize, poll: &mut Poll) -> Result<Vec<f64>, Error> {
    poll.work(size)?;
    filled(size, 0.0)
}

/// c += x y, for x of size r x k and y of size k x c.
fn multiply(k: usize, cols: usize, x: &[f64], y: &[f64], out: &mut [f64], poll: &mut Poll) -> Result<(), Error> {
    if k == 0 || cols == 0 {
        return Ok(());
    }
    // (blocks of y that stay in the second-level cache)
    const DEEP: usize = 64;
    const WIDE: usize = 512;
    for wide in (0..cols).step_by(WIDE) {
        let end = (wide + WIDE).min(cols);
        for deep in (0..k).step_by(DEEP) {
            let last = (deep + DEEP).min(k);
            for (xr, or) in x.chunks_exact(k).zip(out.chunks_exact_mut(cols)) {
                poll.work((last - deep) * (end - wide))?;
                let o = &mut or[wide..end];
                let row = |i: usize| &y[i * cols + wide..i * cols + end];
                let mut i = deep;
                while i + 4 <= last {
                    let (p, q, r, s) = (xr[i], xr[i + 1], xr[i + 2], xr[i + 3]);
                    let ys = row(i).iter().zip(row(i + 1)).zip(row(i + 2)).zip(row(i + 3));
                    for (o, (((a, b), c), d)) in o.iter_mut().zip(ys) {
                        *o += p * a + q * b + r * c + s * d;
                    }
                    i += 4;
                }
                while i < last {
                    let p = xr[i];
                    for (o, a) in o.iter_mut().zip(row(i)) {
                        *o += p * a;
                    }
                    i += 1;
                }
            }
        }
    }
    Ok(())
}

/// The numbers u with their rows and columns scaled until each sums to 1 within 1e-3.
fn balanced(m: usize, u: &[f64], poll: &mut Poll) -> Result<Vec<f64>, Error> {
    let near = |s: &[f64]| s.iter().all(|x| (x - 1.0).abs() < 1e-3);
    let ones = filled(m, 1.0)?;
    // sums of the columns, each row times r; sums of the rows, each column times c
    let columns = |r: &[f64], poll: &mut Poll| -> Result<Vec<f64>, Error> {
        let mut s = filled(m, 0.0)?;
        for (row, r) in u.chunks_exact(m).zip(r) {
            poll.work(m)?;
            for (s, x) in s.iter_mut().zip(row) {
                *s += r * x;
            }
        }
        Ok(s)
    };
    let rows = |c: &[f64], poll: &mut Poll| -> Result<Vec<f64>, Error> {
        let mut s = filled(m, 0.0)?;
        for (s, row) in s.iter_mut().zip(u.chunks_exact(m)) {
            poll.work(m)?;
            *s = row.iter().zip(c).map(|(x, c)| x * c).sum();
        }
        Ok(s)
    };
    let invert = |mut s: Vec<f64>| {
        s.iter_mut().for_each(|x| *x = 1.0 / *x);
        s
    };
    if near(&columns(&ones, poll)?) && near(&rows(&ones, poll)?) {
        let mut out = zeros(m * m, poll)?;
        out.copy_from_slice(u);
        return Ok(out);
    }
    let mut c = invert(columns(&ones, poll)?);
    let mut r = invert(rows(&c, poll)?);
    for _ in 0..1000 {
        c = invert(columns(&r, poll)?);
        r = invert(rows(&c, poll)?);
        if r.iter().chain(&c).any(|x| !x.is_finite()) {
            break;
        }
        // (each row sums to 1 up to rounding: the columns decide)
        let sums = columns(&r, poll)?;
        let scaled: Vec<f64> = sums.iter().zip(&c).map(|(s, c)| s * c).collect();
        if near(&scaled) {
            let mut out = zeros(m * m, poll)?;
            for ((o, x), r) in out.chunks_exact_mut(m).zip(u.chunks_exact(m)).zip(&r) {
                poll.work(m)?;
                for ((o, x), c) in o.iter_mut().zip(x).zip(&c) {
                    *o = r * x * c;
                }
            }
            return Ok(out);
        }
    }
    Err(Error::NotBalanced)
}

/// The start as an m x m matrix.
fn first(m: usize, start: Start, poll: &mut Poll) -> Result<Vec<f64>, Error> {
    let size = m * m;
    let mean = 1.0 / m as f64;
    match start {
        Start::Barycenter => filled(size, mean),
        Start::Given(p) => {
            if p.len() != size {
                return Err(Error::Start);
            }
            let mut columns = filled(m, 0.0)?;
            for row in p.chunks_exact(m) {
                poll.work(m)?;
                // (a NaN fails the last test)
                if row.iter().any(|&x| x < 0.0) || !((row.iter().sum::<f64>() - 1.0).abs() <= SUM_TOL) {
                    return Err(Error::Start);
                }
                for (s, x) in columns.iter_mut().zip(row) {
                    *s += x;
                }
            }
            if !columns.iter().all(|s| (s - 1.0).abs() <= SUM_TOL) {
                return Err(Error::Start);
            }
            let mut out = zeros(size, poll)?;
            out.copy_from_slice(p);
            Ok(out)
        }
        Start::Uniforms(u) => {
            let mut within = u.len() == size;
            poll.pass(u, |u| within &= u.iter().all(|x| (0.0..=1.0).contains(x)))?;
            if !within {
                return Err(Error::Start);
            }
            let mut k = balanced(m, u, poll)?;
            for row in k.chunks_exact_mut(m) {
                poll.work(m)?;
                row.iter_mut().for_each(|x| *x = (mean + *x) / 2.0);
            }
            Ok(k)
        }
    }
}

/// The rows and columns of x in the given orders; `turn` for the transpose of that.
fn pick(n: usize, x: &[f64], rows: &[usize], cols: &[usize], turn: bool, poll: &mut Poll) -> Result<Vec<f64>, Error> {
    let (r, c) = (rows.len(), cols.len());
    let mut out = zeros(r * c, poll)?;
    for (i, &row) in rows.iter().enumerate() {
        poll.work(16 * c)?;
        let row = &x[row * n..(row + 1) * n];
        for (j, &col) in cols.iter().enumerate() {
            out[if turn { j * r + i } else { i * c + j }] = row[col];
        }
    }
    Ok(out)
}

/// s and the products, added in order.
fn dot(s: f64, x: impl Iterator<Item = (f64, f64)>) -> f64 {
    x.fold(s, |s, (a, b)| s + a * b)
}

/// Whether x is its own transpose, looked at in blocks (a whole column at a time is slow for large n).
fn symmetric(n: usize, x: &[f64], poll: &mut Poll) -> Result<bool, Error> {
    const SIDE: usize = 64;
    for top in (0..n).step_by(SIDE) {
        for left in (0..=top).step_by(SIDE) {
            poll.work(SIDE * SIDE)?;
            for i in top..(top + SIDE).min(n) {
                if (left..(left + SIDE).min(i)).any(|j| x[i * n + j] != x[j * n + i]) {
                    return Ok(false);
                }
            }
        }
    }
    Ok(true)
}

/// The free part of the problem, with A and B and their transposes.
struct Free {
    m: usize,
    a: Vec<f64>,
    at: Vec<f64>,
    b: Vec<f64>,
    bt: Vec<f64>,
    /// A and B symmetric: A P B' = A' P B.
    one: bool,
}

impl Free {
    /// A P B' and A' P B (the second empty if it is the first), for any P.
    fn products(&self, p: &[f64], poll: &mut Poll) -> Result<(Vec<f64>, Vec<f64>), Error> {
        let m = self.m;
        let two = |x: &[f64], y: &[f64], poll: &mut Poll| {
            let mut half = zeros(m * m, poll)?;
            multiply(m, m, x, p, &mut half, poll)?;
            let mut out = zeros(m * m, poll)?;
            multiply(m, m, &half, y, &mut out, poll)?;
            Ok(out)
        };
        Ok((two(&self.a, &self.bt, poll)?, if self.one { Vec::new() } else { two(&self.at, &self.b, poll)? }))
    }

    /// The same for the barycenter: products of row and of column sums.
    fn products_of_mean(&self, poll: &mut Poll) -> Result<(Vec<f64>, Vec<f64>), Error> {
        let m = self.m;
        let sums = |x: &[f64], poll: &mut Poll| -> Result<Vec<f64>, Error> {
            let mut s = filled(m, 0.0)?;
            for (s, row) in s.iter_mut().zip(x.chunks_exact(m)) {
                poll.work(m)?;
                *s = row.iter().sum();
            }
            Ok(s)
        };
        let outer = |x: &[f64], y: &[f64], poll: &mut Poll| {
            let (x, y) = (sums(x, poll)?, sums(y, poll)?);
            let mut out = zeros(m * m, poll)?;
            for (o, x) in out.chunks_exact_mut(m).zip(&x) {
                poll.work(m)?;
                for (o, y) in o.iter_mut().zip(&y) {
                    *o = x * y / m as f64;
                }
            }
            Ok(out)
        };
        Ok((outer(&self.a, &self.b, poll)?, if self.one { Vec::new() } else { outer(&self.at, &self.bt, poll)? }))
    }

    /// The same for the permutation with a 1 at (i, cols[i]), into k and l.
    fn products_of(&self, cols: &[usize], rows: &mut [f64], k: &mut [f64], l: &mut [f64], poll: &mut Poll) -> Result<(), Error> {
        let m = self.m;
        for (x, y, out) in [(&self.a, &self.bt, k), (&self.at, &self.b, l)] {
            if out.is_empty() {
                continue;
            }
            for (row, &c) in rows.chunks_exact_mut(m).zip(cols) {
                row.copy_from_slice(&y[c * m..(c + 1) * m]);
            }
            out.fill(0.0);
            multiply(m, m, x, rows, out, poll)?;
        }
        Ok(())
    }
}

/// An approximate solution by the FAQ method.
pub fn faq(n: usize, a: &[f64], b: &[f64], options: &FaqOptions, cancel: &mut dyn FnMut() -> bool) -> Result<Faq, Error> {
    let poll = &mut Poll::new(cancel);
    admit(n, a, b, poll)?;
    if options.max_iter == 0 || !(options.tol > 0.0) {
        return Err(Error::Option);
    }
    let (mut p, taken) = place(n, options.partial_match, Error::PartialMatch)?;
    let free_a: Vec<usize> = (0..n).filter(|&i| p[i] == NONE).collect();
    let mut free_b: Vec<usize> = (0..n).filter(|&j| !taken[j]).collect();
    let m = free_a.len();
    if let Some(order) = options.shuffle {
        if !is_order(order, m)? {
            return Err(Error::Order);
        }
        free_b = order.iter().map(|&k| free_b[k]).collect();
    }
    if m == 0 {
        if !matches!(options.start, Start::Barycenter | Start::Given([]) | Start::Uniforms([])) {
            return Err(Error::Start);
        }
        return Ok(Faq { fun: value(n, a, b, &p, poll)?, col_ind: p, nit: 0, converged: true });
    }
    let mut at = first(m, options.start, poll)?; // (the current matrix P)

    // Everything below is unchanged when A or B is multiplied by a positive number, up to that factor.
    let (sa, sb) = (scaled(a, poll)?, scaled(b, poll)?);
    let (seed_a, seed_b): (Vec<usize>, Vec<usize>) = options.partial_match.iter().copied().unzip();
    let free = Free {
        m,
        a: pick(n, &sa, &free_a, &free_a, false, poll)?,
        at: pick(n, &sa, &free_a, &free_a, true, poll)?,
        b: pick(n, &sb, &free_b, &free_b, false, poll)?,
        bt: pick(n, &sb, &free_b, &free_b, true, poll)?,
        one: symmetric(n, &sa, poll)? && symmetric(n, &sb, poll)?,
    };
    // The part of the gradient from the seeds: A21 B21' + A12' B12.
    let mut fixed = zeros(m * m, poll)?;
    let s = seed_a.len();
    multiply(s, m, &pick(n, &sa, &free_a, &seed_a, false, poll)?, &pick(n, &sb, &free_b, &seed_b, true, poll)?, &mut fixed, poll)?;
    multiply(s, m, &pick(n, &sa, &seed_a, &free_a, true, poll)?, &pick(n, &sb, &seed_b, &free_b, false, poll)?, &mut fixed, poll)?;
    drop((sa, sb));

    // h1 = A P B', h2 = A' P B, k1 and k2 the same for the new corner Q.
    let (mut h1, mut h2) = match options.start {
        Start::Barycenter => free.products_of_mean(poll)?,
        _ => free.products(&at, poll)?,
    };
    let (mut k1, mut k2) = (zeros(h1.len(), poll)?, zeros(h2.len(), poll)?);
    let (mut gradient, mut rows) = (zeros(m * m, poll)?, zeros(m * m, poll)?);
    let mut assigner = Assigner::new(m)?;
    let sign = if options.maximize { -1.0 } else { 1.0 };
    let (mut nit, mut converged) = (0, false);
    while nit < options.max_iter && !converged {
        nit += 1;
        let second = if free.one { &h1 } else { &h2 };
        for (at, row) in gradient.chunks_exact_mut(m).enumerate() {
            poll.work(4 * m)?;
            let part = at * m..(at + 1) * m;
            for (g, ((c, x), y)) in row.iter_mut().zip(fixed[part.clone()].iter().zip(&h1[part.clone()]).zip(&second[part])) {
                *g = c + x + y;
            }
        }
        let cols = assigner.assign(m, &gradient, options.maximize, poll)?;
        free.products_of(cols, &mut rows, &mut k1, &mut k2, poll)?;
        // R = P - Q; along Q + x R the value is a x^2 + b x + constant.
        for (row, &c) in at.chunks_exact_mut(m).zip(cols) {
            row[c] -= 1.0;
        }
        let second = if free.one { &k1 } else { &k2 };
        let (mut square, mut linear, mut size) = (0.0, 0.0, 0.0);
        for (at, r) in at.chunks_exact(m).enumerate() {
            poll.work(8 * m)?;
            let part = at * m..(at + 1) * m;
            let (c, h, k, l) = (&fixed[part.clone()], &h1[part.clone()], &k1[part.clone()], &second[part]);
            square = dot(square, r.iter().zip(h.iter().zip(k)).map(|(r, (h, k))| (*r, h - k)));
            linear = dot(linear, r.iter().zip(c.iter().zip(k).zip(l)).map(|(r, ((c, k), l))| (*r, c + k + l)));
            size = dot(size, r.iter().map(|&r| (r, r)));
        }
        let inner = -linear / (2.0 * square);
        let x = if square * sign > 0.0 && (0.0..=1.0).contains(&inner) {
            inner
        } else if (linear + square) * sign < 0.0 {
            1.0
        } else {
            0.0
        };
        converged = (1.0 - x) * size.sqrt() / (m as f64).sqrt() < options.tol;
        for (row, &c) in at.chunks_exact_mut(m).zip(cols) {
            poll.work(m)?;
            row.iter_mut().for_each(|v| *v *= x);
            row[c] += 1.0;
        }
        for (h, k) in [(&mut h1, &k1), (&mut h2, &k2)] {
            for (h, k) in h.chunks_exact_mut(m).zip(k.chunks_exact(m)) {
                poll.work(2 * m)?;
                h.iter_mut().zip(k).for_each(|(h, k)| *h = x * *h + (1.0 - x) * k);
            }
        }
    }
    let cols = assigner.assign(m, &at, true, poll)?;
    for (&i, &c) in free_a.iter().zip(cols) {
        p[i] = free_b[c];
    }
    Ok(Faq { fun: value(n, a, b, &p, poll)?, col_ind: p, nit, converged })
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Past both block sizes: the sum over i < 70 of (r + 1) (i + j) is (r + 1) (2415 + 70 j).
    #[test]
    fn products_in_blocks() {
        let (k, cols) = (70, 1030);
        let x: Vec<f64> = (0..3 * k).map(|t| (t / k + 1) as f64).collect();
        let y: Vec<f64> = (0..k * cols).map(|t| (t / cols + t % cols) as f64).collect();
        let mut out = vec![1.0; 3 * cols];
        multiply(k, cols, &x, &y, &mut out, &mut Poll::new(&mut || false)).unwrap();
        for (t, v) in out.iter().enumerate() {
            assert_eq!(*v, (1 + (t / cols + 1) * (2415 + 70 * (t % cols))) as f64);
        }
    }
}
