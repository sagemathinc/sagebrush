//! 2-exchange local search in SciPy's order, with every comparison decided exactly.
//!
//! The order of the exchanges and the restart after each improvement are adapted from SciPy 1.18.1,
//! scipy/optimize/_qap.py (`_quadratic_assignment_2opt`), BSD 3-clause, see LICENSE-SCIPY.txt. SciPy computes f anew
//! for each exchange; here only its change is computed (SPEC.md, "The change of f by an exchange").

use crate::{admit, filled, is_order, place, scaled, value, width, Error, ExactSum, Poll, NONE};
use std::cmp::Ordering;

#[derive(Clone, Copy, Debug, Default)]
pub struct TwoOptOptions<'a> {
    pub maximize: bool,
    /// Pairs (i, j) with p(i) = j fixed.
    pub partial_match: &'a [(usize, usize)],
    /// Pairs (i, j) with p(i) = j at the start. A pair whose row or column the match has is left out.
    pub partial_guess: &'a [(usize, usize)],
    /// How the rows left take the columns left: a permutation of 0..(their number), row k taking column fill[k] of
    /// them, both in increasing order. None: in increasing order.
    pub fill: Option<&'a [usize]>,
    /// Stop after this many exchanges tested.
    pub max_tests: Option<u64>,
}

#[derive(Clone, Debug, PartialEq)]
pub struct TwoOpt {
    /// p(i) for each i.
    pub col_ind: Vec<usize>,
    /// f(p), correctly rounded.
    pub fun: f64,
    /// SciPy's count: the exchanges tested, and one for each row met with itself.
    pub nit: u64,
    /// The exchanges tested.
    pub tests: u64,
    /// The exchanges made.
    pub moves: u64,
    /// No exchange of two free rows improves f, in exact arithmetic (false: max_tests reached).
    pub local_optimum: bool,
}

/// The change of f when two rows exchange their images.
struct Change<'a> {
    n: usize,
    /// The matrices given, for the exact value.
    a: &'a [f64],
    b: &'a [f64],
    /// A and B(p, p) scaled, and their transposes.
    x: Vec<f64>,
    xt: Vec<f64>,
    y: Vec<f64>,
    yt: Vec<f64>,
    /// The change is computed without rounding.
    whole: bool,
}

fn row(x: &[f64], n: usize, i: usize) -> &[f64] {
    &x[i * n..(i + 1) * n]
}

/// The sum of (a - b)(d - c) and the sum of the sizes of its terms. (Four sums side by side.)
fn differences(a: &[f64], b: &[f64], c: &[f64], d: &[f64]) -> (f64, f64) {
    let (mut s, mut t) = ([0.0f64; 4], [0.0f64; 4]);
    let whole = a.len() / 4 * 4;
    let fours = a.chunks_exact(4).zip(b.chunks_exact(4)).zip(c.chunks_exact(4).zip(d.chunks_exact(4)));
    for ((a, b), (c, d)) in fours {
        for k in 0..4 {
            let z = (a[k] - b[k]) * (d[k] - c[k]);
            s[k] += z;
            t[k] += z.abs();
        }
    }
    for k in whole..a.len() {
        let z = (a[k] - b[k]) * (d[k] - c[k]);
        s[0] += z;
        t[0] += z.abs();
    }
    ((s[0] + s[1]) + (s[2] + s[3]), (t[0] + t[1]) + (t[2] + t[3]))
}

impl Change<'_> {
    /// The sign of f(p with i and j exchanged) - f(p).
    fn sign(&self, p: &[usize], i: usize, j: usize, poll: &mut Poll) -> Result<Ordering, Error> {
        let n = self.n;
        // The terms k = i and k = j of the two sums are those of the exchange itself, and are replaced below.
        let (x, xt, y, yt) = (&self.x, &self.xt, &self.y, &self.yt);
        let mut sum = 0.0;
        let mut size = 0.0;
        for (lo, hi) in [(0, i), (i + 1, j), (j + 1, n)] {
            for (x, y) in [(x, y), (xt, yt)] {
                let part = |r: usize| r * n + lo..r * n + hi;
                let (s, t) = differences(&x[part(i)], &x[part(j)], &y[part(i)], &y[part(j)]);
                sum += s;
                size += t;
            }
        }
        let at = |z: &[f64], r: usize, c: usize| z[r * n + c];
        for z in [
            (at(x, i, i) - at(x, j, j)) * (at(y, j, j) - at(y, i, i)),
            (at(x, i, j) - at(x, j, i)) * (at(y, j, i) - at(y, i, j)),
        ] {
            sum += z;
            size += z.abs();
        }
        // Otherwise the rounding of the terms and of their sum (SPEC.md) is below (2n + 16) 2^-52 of the sum of the sizes, and
        // 2^-1060 for each term, for what underflows here or did when the matrices were scaled.
        if self.whole {
            return Ok(sum.partial_cmp(&0.0).unwrap_or(Ordering::Equal));
        }
        let bound = (2 * n + 16) as f64 * (f64::EPSILON * size + f64::from_bits(1 << 14));
        Ok(if sum > bound {
            Ordering::Greater
        } else if sum < -bound {
            Ordering::Less
        } else {
            // (many times the work of the sum above)
            poll.work(256 * n)?;
            self.exact(p, i, j)
        })
    }

    fn exact(&self, p: &[usize], i: usize, j: usize) -> Ordering {
        let n = self.n;
        let (a, b) = (self.a, self.b);
        let (r, s) = (p[i], p[j]);
        let mut sum = ExactSum::new();
        // z (u - v), z and the difference apart
        let mut term = |z: f64, u: f64, v: f64| {
            if u != v {
                sum.add(z, u);
                sum.sub(z, v);
            }
        };
        for k in (0..n).filter(|&k| k != i && k != j) {
            let q = p[k];
            term(a[i * n + k], b[s * n + q], b[r * n + q]);
            term(a[j * n + k], b[r * n + q], b[s * n + q]);
            term(a[k * n + i], b[q * n + s], b[q * n + r]);
            term(a[k * n + j], b[q * n + r], b[q * n + s]);
        }
        term(a[i * n + i], b[s * n + s], b[r * n + r]);
        term(a[j * n + j], b[r * n + r], b[s * n + s]);
        term(a[i * n + j], b[s * n + r], b[r * n + s]);
        term(a[j * n + i], b[r * n + s], b[s * n + r]);
        sum.sign()
    }

    /// Exchange rows and columns i < j of B(p, p).
    fn exchange(&mut self, i: usize, j: usize) {
        let n = self.n;
        for y in [&mut self.y, &mut self.yt] {
            let (head, tail) = y.split_at_mut(j * n);
            head[i * n..(i + 1) * n].swap_with_slice(&mut tail[..n]);
            for row in y.chunks_exact_mut(n) {
                row.swap(i, j);
            }
        }
    }
}

/// Local search by exchanges of two images.
pub fn two_opt(
    n: usize,
    a: &[f64],
    b: &[f64],
    options: &TwoOptOptions,
    cancel: &mut dyn FnMut() -> bool,
) -> Result<TwoOpt, Error> {
    let poll = &mut Poll::new(cancel);
    admit(n, a, b, poll)?;
    let (mut p, mut taken) = place(n, options.partial_match, Error::PartialMatch)?;
    let free: Vec<usize> = (0..n).filter(|&i| p[i] == NONE).collect();
    place(n, options.partial_guess, Error::PartialGuess)?;
    let matched = taken.clone();
    let fixed = p.clone();
    for &(i, j) in options.partial_guess {
        if fixed[i] == NONE && !matched[j] {
            p[i] = j;
            taken[j] = true;
        }
    }
    let rows: Vec<usize> = (0..n).filter(|&i| p[i] == NONE).collect();
    let cols: Vec<usize> = (0..n).filter(|&j| !taken[j]).collect();
    if let Some(order) = options.fill {
        if !is_order(order, rows.len())? {
            return Err(Error::Order);
        }
    }
    for (k, &i) in rows.iter().enumerate() {
        p[i] = cols[options.fill.map_or(k, |f| f[k])];
    }

    let mut out = TwoOpt { col_ind: Vec::new(), fun: 0.0, nit: 0, tests: 0, moves: 0, local_optimum: free.is_empty() };
    if !free.is_empty() {
        let mut change = Change { n, a, b, x: scaled(a, poll)?, xt: Vec::new(), y: Vec::new(), yt: Vec::new(), whole: false };
        // (2n products of differences: two bits more each, and those of 4n for the sum)
        change.whole = width(a, poll)? + width(b, poll)? + 2 + (4 * n).ilog2() + 1 <= 53;
        change.xt = turned(n, &change.x, |i| i, poll)?;
        let sb = scaled(b, poll)?;
        change.yt = turned(n, &sb, |i| p[i], poll)?;
        change.y = turned(n, &change.yt, |i| i, poll)?;
        drop(sb);
        let better = if options.maximize { Ordering::Greater } else { Ordering::Less };
        let limit = options.max_tests.unwrap_or(u64::MAX);
        'scan: loop {
            for (at, &i) in free.iter().enumerate() {
                out.nit += 1;
                for &j in &free[at + 1..] {
                    if out.tests >= limit {
                        break 'scan;
                    }
                    poll.work(8 * n)?;
                    out.nit += 1;
                    out.tests += 1;
                    if change.sign(&p, i, j, poll)? == better {
                        p.swap(i, j);
                        change.exchange(i, j);
                        out.moves += 1;
                        continue 'scan;
                    }
                }
            }
            out.local_optimum = true;
            break;
        }
    }
    out.fun = value(n, a, b, &p, poll)?;
    out.col_ind = p;
    Ok(out)
}

/// The transpose of x with rows and columns i of it taken from order(i).
fn turned(n: usize, x: &[f64], order: impl Fn(usize) -> usize, poll: &mut Poll) -> Result<Vec<f64>, Error> {
    let mut out = filled(n * n, 0.0)?;
    for i in 0..n {
        poll.work(8 * n)?;
        let from = row(x, n, order(i));
        for j in 0..n {
            out[j * n + i] = from[order(j)];
        }
    }
    Ok(out)
}
