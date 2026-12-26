//! Checks results of the pack `qap` without its code.
//!
//! Values are compared as big integers: a positive and a negative total in units of 2^-2148, each a list of 32-bit
//! digits. The optimum of small problems comes from all permutations. The FAQ steps are done again from the
//! definition, with dense products and an assignment by dynamic programming over sets of columns.

use std::cmp::Ordering;

pub type Pairs<'a> = &'a [(usize, usize)];

// ---------------------------------------------------------------- big numbers

/// A non-negative integer, the lowest digit first, without zeros at its end.
#[derive(Clone, Debug, Default, PartialEq, Eq)]
struct Big(Vec<u32>);

impl Big {
    fn plus(&mut self, other: &[u32], at: usize) {
        let mut carry = 0u64;
        let mut k = 0;
        while k < other.len() || carry > 0 {
            if self.0.len() <= at + k {
                self.0.resize(at + k + 1, 0);
            }
            let t = u64::from(self.0[at + k]) + u64::from(*other.get(k).unwrap_or(&0)) + carry;
            self.0[at + k] = t as u32;
            carry = t >> 32;
            k += 1;
        }
        while self.0.last() == Some(&0) {
            self.0.pop();
        }
    }
    fn cmp(&self, other: &Big) -> Ordering {
        self.0.len().cmp(&other.0.len()).then_with(|| self.0.iter().rev().cmp(other.0.iter().rev()))
    }
}

/// An exact sum of products: what was added and what was taken away.
#[derive(Clone, Debug, Default)]
pub struct Total {
    up: Big,
    down: Big,
}

/// The size of x in units of 2^-1074, as (digits, shift): m * 2^shift.
fn units(x: f64) -> (u64, u32) {
    let bits = x.abs().to_bits();
    match bits >> 52 {
        0 => (bits, 0),
        e => ((bits & 0xf_ffff_ffff_ffff) + 0x10_0000_0000_0000, e as u32 - 1),
    }
}

impl Total {
    pub fn add(&mut self, x: f64, y: f64, sign: i32) {
        let ((m, e), (n, f)) = (units(x), units(y));
        // schoolbook product of two numbers of two digits, then shifted left digit by digit
        let (m, n) = ([m as u32, (m >> 32) as u32], [n as u32, (n >> 32) as u32]);
        let shift = e + f;
        let (whole, part) = ((shift / 32) as usize, shift % 32);
        let side = if ((x < 0.0) != (y < 0.0)) != (sign < 0) { &mut self.down } else { &mut self.up };
        for (i, p) in m.iter().enumerate() {
            for (j, q) in n.iter().enumerate() {
                let t = u128::from(u64::from(*p) * u64::from(*q)) << part;
                if t > 0 {
                    side.plus(&[t as u32, (t >> 32) as u32, (t >> 64) as u32], whole + i + j);
                }
            }
        }
    }
    pub fn sign(&self) -> Ordering {
        self.up.cmp(&self.down)
    }
    /// Whether x is the nearest f64 (a tie: the even one).
    pub fn rounds_to(&self, x: f64) -> bool {
        if !x.is_finite() {
            return false;
        }
        let bits = x.abs().to_bits();
        // twice the sum against x + its neighbour on either side
        let mut twice = self.clone();
        for side in [&mut twice.up, &mut twice.down] {
            let same = side.clone();
            side.plus(&same.0, 0);
        }
        let toward = |next: f64| {
            let mut t = twice.clone();
            t.add(x, 1.0, -1);
            if next.is_infinite() {
                // (past the largest number the neighbour would be 2^1024: a tie there rounds to infinity)
                t.add(f64::powi(2.0, 1023), 2.0f64.copysign(next), -1);
            } else {
                t.add(next, 1.0, -1);
            }
            t.sign()
        };
        let even = bits & 1 == 0;
        let ok = |next: f64, wrong: Ordering| toward(next) != wrong && (even || toward(next) != Ordering::Equal);
        ok(up(x), Ordering::Greater) && ok(-up(-x), Ordering::Less)
    }
}

/// The next f64 above x.
fn up(x: f64) -> f64 {
    if x == 0.0 {
        f64::from_bits(1)
    } else if x > 0.0 {
        f64::from_bits(x.to_bits() + 1)
    } else {
        f64::from_bits(x.to_bits() - 1)
    }
}

/// f(p) = trace(A' P B P'), from the definition.
pub fn total(n: usize, a: &[f64], b: &[f64], p: &[usize]) -> Total {
    let mut t = Total::default();
    for i in 0..n {
        for j in 0..n {
            t.add(a[i * n + j], b[p[i] * n + p[j]], 1);
        }
    }
    t
}

fn less(t: &Total, s: &Total) -> Ordering {
    // t - s as (t.up + s.down) against (t.down + s.up)
    let (mut l, mut r) = (t.up.clone(), t.down.clone());
    l.plus(&s.down.0, 0);
    r.plus(&s.up.0, 0);
    l.cmp(&r)
}

// ---------------------------------------------------------------- checks

/// p is a permutation with the matched pairs, and fun is f(p) correctly rounded.
pub fn check_value(n: usize, a: &[f64], b: &[f64], seeds: Pairs, p: &[usize], fun: f64) -> Result<(), String> {
    let mut sorted = p.to_vec();
    sorted.sort_unstable();
    if sorted != (0..n).collect::<Vec<_>>() {
        return Err("not a permutation".into());
    }
    if let Some((i, j)) = seeds.iter().find(|(i, j)| p[*i] != *j) {
        return Err(format!("the pair ({i}, {j}) isn't kept"));
    }
    if !total(n, a, b, p).rounds_to(fun) {
        return Err(format!("{fun:e} isn't f(p)"));
    }
    Ok(())
}

/// No exchange of the images of two rows without a seed improves f: every exchange with f from its definition.
pub fn check_exchanges(n: usize, a: &[f64], b: &[f64], seeds: Pairs, maximize: bool, p: &[usize]) -> Result<(), String> {
    let free: Vec<usize> = (0..n).filter(|i| seeds.iter().all(|s| s.0 != *i)).collect();
    let here = total(n, a, b, p);
    let mut q = p.to_vec();
    for (k, &i) in free.iter().enumerate() {
        for &j in &free[k + 1..] {
            q.swap(i, j);
            let change = less(&total(n, a, b, &q), &here);
            if change == if maximize { Ordering::Greater } else { Ordering::Less } {
                return Err(format!("the exchange of {i} and {j} improves f"));
            }
            q.swap(i, j);
        }
    }
    Ok(())
}

/// The first optimal permutation in lexicographic order, from all of them.
pub fn best_of_all(n: usize, a: &[f64], b: &[f64], seeds: Pairs, maximize: bool) -> Vec<usize> {
    let mut p: Vec<usize> = (0..n).collect();
    let mut best: Option<(Vec<usize>, Total)> = None;
    loop {
        if seeds.iter().all(|&(i, j)| p[i] == j) {
            let t = total(n, a, b, &p);
            let better = match &best {
                None => true,
                Some((_, s)) => less(&t, s) == if maximize { Ordering::Greater } else { Ordering::Less },
            };
            if better {
                best = Some((p.clone(), t));
            }
        }
        // the next permutation in lexicographic order
        let Some(i) = (1..n).rev().find(|&i| p[i - 1] < p[i]) else { break };
        let j = (i..n).rev().find(|&j| p[j] > p[i - 1]).unwrap();
        p.swap(i - 1, j);
        p[i..].reverse();
    }
    best.map(|b| b.0).unwrap_or_default()
}

/// p and fun are what `best_of_all` finds.
pub fn check_optimum(n: usize, a: &[f64], b: &[f64], seeds: Pairs, maximize: bool, p: &[usize], fun: f64) -> Result<(), String> {
    check_value(n, a, b, seeds, p, fun)?;
    let q = best_of_all(n, a, b, seeds, maximize);
    if q != p {
        return Err(format!("the first optimal permutation is {q:?}"));
    }
    Ok(())
}

// ---------------------------------------------------------------- the FAQ steps again

type Matrix = Vec<Vec<f64>>;

fn times(x: &Matrix, y: &Matrix) -> Matrix {
    x.iter().map(|r| (0..y[0].len()).map(|j| r.iter().zip(y).map(|(a, b)| a * b[j]).sum()).collect()).collect()
}
fn flip(x: &Matrix) -> Matrix {
    (0..x[0].len()).map(|j| x.iter().map(|r| r[j]).collect()).collect()
}
fn trace(x: &Matrix) -> f64 {
    (0..x.len()).map(|i| x[i][i]).sum()
}

/// The least assignment by sets of columns, and by how much the next best assignment is worse.
fn least(cost: &Matrix) -> (Vec<usize>, f64) {
    let m = cost.len();
    // For each set of columns, the two best ways to give them to the first rows: (cost, last column, way before).
    let mut table = vec![[(f64::INFINITY, 0usize, 0usize); 2]; 1 << m];
    table[0][0].0 = 0.0;
    for set in 1usize..1 << m {
        let row = set.count_ones() as usize - 1;
        let mut ways = Vec::new();
        for j in (0..m).filter(|j| set >> j & 1 == 1) {
            for w in 0..2 {
                ways.push((table[set ^ 1 << j][w].0 + cost[row][j], j, w));
            }
        }
        ways.sort_by(|a, b| a.0.total_cmp(&b.0));
        table[set] = [ways[0], ways[1]];
    }
    let full = (1 << m) - 1;
    let (mut set, mut way) = (full, 0);
    let mut cols = vec![0; m];
    for row in (0..m).rev() {
        let (_, j, w) = table[set][way];
        cols[row] = j;
        set ^= 1 << j;
        way = w;
    }
    (cols, table[full][1].0 - table[full][0].0)
}

pub struct Steps {
    pub p: Vec<usize>,
    pub nit: usize,
    pub converged: bool,
    /// The smallest distance of any decision (an assignment, the choice of the step, the end) from the other one.
    pub clear: f64,
}

/// The FAQ method from its definition: f is evaluated as a trace of the whole n x n problem, and the step from three
/// values of it. `start` is an m x m matrix over the free rows and columns, both in increasing order. For m <= 10.
pub fn faq_again(n: usize, a: &[f64], b: &[f64], seeds: Pairs, maximize: bool, start: &[f64], max_iter: usize, tol: f64) -> Steps {
    let sign = if maximize { -1.0 } else { 1.0 };
    let matrix = |x: &[f64]| -> Matrix { x.chunks(n.max(1)).map(|r| r.to_vec()).collect() };
    let (a, b) = (matrix(a), matrix(b));
    let rows: Vec<usize> = (0..n).filter(|i| seeds.iter().all(|s| s.0 != *i)).collect();
    let cols: Vec<usize> = (0..n).filter(|j| seeds.iter().all(|s| s.1 != *j)).collect();
    let m = rows.len();
    let whole = |x: &Matrix| -> Matrix {
        let mut p = vec![vec![0.0; n]; n];
        for &(i, j) in seeds {
            p[i][j] = 1.0;
        }
        for (i, r) in rows.iter().enumerate() {
            for (j, c) in cols.iter().enumerate() {
                p[*r][*c] = x[i][j];
            }
        }
        p
    };
    let f = |x: &Matrix| {
        let p = whole(x);
        trace(&times(&times(&flip(&a), &p), &times(&b, &flip(&p))))
    };
    let mut at: Matrix = start.chunks(m).map(|r| r.to_vec()).collect();
    let mut out = Steps { p: vec![0; n], nit: 0, converged: false, clear: f64::INFINITY };
    while out.nit < max_iter && !out.converged {
        out.nit += 1;
        let p = whole(&at);
        let (g, h) = (times(&times(&a, &p), &flip(&b)), times(&times(&flip(&a), &p), &b));
        let cost: Matrix = rows.iter().map(|&r| cols.iter().map(|&c| sign * (g[r][c] + h[r][c])).collect()).collect();
        let (q, gap) = least(&cost);
        out.clear = out.clear.min(gap);
        let corner: Matrix = q.iter().map(|&j| (0..m).map(|c| f64::from(u8::from(c == j))).collect()).collect();
        let mix = |x: f64| -> Matrix {
            at.iter().zip(&corner).map(|(p, q)| p.iter().zip(q).map(|(p, q)| x * p + (1.0 - x) * q).collect()).collect()
        };
        // the parabola through the values at 0, 1/2 and 1
        let (f0, f1, f2) = (sign * f(&corner), sign * f(&mix(0.5)), sign * f(&at));
        let square = 2.0 * (f2 - 2.0 * f1 + f0);
        let linear = f2 - f0 - square;
        let inner = -linear / (2.0 * square);
        let x = if square > 0.0 && (0.0..=1.0).contains(&inner) {
            out.clear = out.clear.min(inner).min(1.0 - inner);
            inner
        } else {
            // (at a corner already: both choices are the same point)
            if at != corner {
                out.clear = out.clear.min((f2 - f0).abs());
            }
            f64::from(u8::from(f2 < f0))
        };
        let next = mix(x);
        let far: f64 = next.iter().zip(&at).flat_map(|(x, y)| x.iter().zip(y)).map(|(x, y)| (x - y) * (x - y)).sum();
        let far = (far / m as f64).sqrt();
        out.clear = out.clear.min((far - tol).abs());
        out.converged = far < tol;
        at = next;
    }
    let cost: Matrix = at.iter().map(|r| r.iter().map(|x| -x).collect()).collect();
    let (q, gap) = least(&cost);
    out.clear = out.clear.min(gap);
    for &(i, j) in seeds {
        out.p[i] = j;
    }
    for (i, &r) in rows.iter().enumerate() {
        out.p[r] = cols[q[i]];
    }
    out
}
