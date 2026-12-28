//! An independent certificate for interpolants, weights, differentiation matrices and Lebesgue functions.
//!
//! Everything is computed again in ball arithmetic (`sagebrush-ball`), the interpolant by another method: Newton's form with confluent
//! divided differences. The precision is doubled until each comparison is decided, so an answer is a proof (as far as the ball
//! arithmetic is right), and "can't tell" is an answer of its own. No code is shared with int-barycentric.
use sagebrush_ball::{pi, Ball, CBall};
use std::cmp::Ordering;

/// The sum of the multiplicities, none of them 0.
fn total(multiplicities: &[usize]) -> Option<usize> {
    multiplicities.iter().try_fold(0usize, |a, s| if *s == 0 { None } else { a.checked_add(*s) })
}

/// Real part, imaginary part.
pub type Z = [f64; 2];
/// Points at a precision in bits.
pub type Points<'a> = &'a dyn Fn(u64) -> Vec<CBall>;

const FIRST: u64 = 256;
/// Far below the length at which the frozen engine's integer product is known to go wrong (128,000 bits).
const LAST: u64 = 32768;

#[derive(Clone, Debug, PartialEq)]
pub enum Fault {
    /// The sizes don't belong together, there is nothing to check, or a multiplicity is 0.
    Shape,
    /// NaN, an infinity where none may be, or a negative bound, at this index.
    NotANumber(usize),
    /// Farther from the truth than allowed, at this index.
    Wrong(usize),
    /// Not decided with the most bits allowed.
    Undecided(usize),
}

/// What was checked.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Report {
    /// Entries proved to be within their bounds.
    pub proved: usize,
    /// Entries with an infinite bound: nothing was promised, and nothing checked.
    pub unknown: usize,
    /// The largest error / bound.
    pub share: f64,
}

fn real(x: f64) -> Ball {
    Ball::from_f64_exact(x).unwrap_or_else(Ball::indeterminate)
}

fn ball(z: Z) -> CBall {
    CBall::new(real(z[0]), real(z[1]))
}

/// Points that are binary64 numbers.
pub fn exact(x: &[Z]) -> impl Fn(u64) -> Vec<CBall> + '_ {
    move |_| x.iter().map(|x| ball(*x)).collect()
}

/// -cos((2 j + 1) pi / (2 count)), or -cos(j pi / (count - 1)), or equispaced, moved to [a, b]. One point: the middle.
pub fn family(kind: u8, count: usize, a: f64, b: f64) -> impl Fn(u64) -> Vec<CBall> {
    move |prec| {
        let (a, b) = (real(a), real(b));
        let node = |j: usize| {
            let part = |p: i64, q: i64| Ball::from_i64(p).div_i64(q, prec);
            // position in [0, 1]
            let t = match kind {
                _ if count == 1 => part(1, 2),
                2 => part(j as i64, count as i64 - 1),
                _ => {
                    let r = if kind == 0 { part(2 * j as i64 + 1, 2 * count as i64) } else { part(j as i64, count as i64 - 1) };
                    let c = pi(prec).mul(&r, prec).cos(prec).unwrap_or_else(Ball::indeterminate);
                    Ball::one().sub(&c, prec).mul_2exp(-1)
                }
            };
            CBall::real(a.add(&b.sub(&a, prec).mul(&t, prec), prec))
        };
        (0..count).map(node).collect()
    }
}

fn square(z: &CBall, prec: u64) -> Ball {
    z.mul(&CBall::new(z.re.clone(), z.im.neg()), prec).re
}

/// Goes through the entries: |value - truth| <= bound, where `truth` gives the exact entries at a precision (None: more bits needed).
fn judge(values: &[Z], bounds: &[f64], truth: &mut dyn FnMut(u64) -> Option<Vec<CBall>>) -> Result<Report, Fault> {
    if values.len() != bounds.len() || values.is_empty() {
        return Err(Fault::Shape);
    }
    let mut report = Report { proved: 0, unknown: 0, share: 0.0 };
    let mut open = Vec::new();
    for (i, (v, b)) in values.iter().zip(bounds).enumerate() {
        if *b == f64::INFINITY {
            report.unknown += 1;
        } else if !(*b >= 0.0) || !v[0].is_finite() || !v[1].is_finite() {
            return Err(Fault::NotANumber(i));
        } else {
            open.push(i);
        }
    }
    let mut prec = FIRST;
    while !open.is_empty() {
        if prec > LAST {
            return Err(Fault::Undecided(open[0]));
        }
        if let Some(t) = truth(prec) {
            if t.len() != values.len() {
                return Err(Fault::Shape);
            }
            let mut left = Vec::new();
            for i in open {
                let far = square(&ball(values[i]).sub(&t[i], prec), prec);
                let most = real(bounds[i]).sqr(prec);
                match far.cmp(&most) {
                    Some(Ordering::Greater) => return Err(Fault::Wrong(i)),
                    Some(_) => {
                        report.proved += 1;
                        if let Some(r) = far.div(&most, 64) {
                            report.share = report.share.max(r.to_f64_approx().max(0.0).sqrt());
                        }
                    }
                    None => left.push(i),
                }
            }
            open = left;
        }
        prec *= 2;
    }
    Ok(report)
}

/// Newton's form: the nodes with their multiplicities one after the other, and the divided differences, column after column.
struct Newton {
    z: Vec<CBall>,
    c: Vec<Vec<CBall>>,
}

fn newton(nodes: &[CBall], multiplicities: &[usize], data: &[Z], columns: usize, prec: u64) -> Option<Newton> {
    let of: Vec<usize> = multiplicities.iter().enumerate().flat_map(|(j, s)| std::iter::repeat_n(j, *s)).collect();
    let first: Vec<usize> = (0..nodes.len()).map(|j| multiplicities[..j].iter().sum()).collect();
    let n = of.len();
    let mut c = Vec::new();
    for column in 0..columns {
        let mut t: Vec<CBall> = of.iter().map(|j| ball(data[first[*j] * columns + column])).collect();
        let mut factorial = Ball::one();
        for k in 1..n {
            factorial = factorial.mul_i64(k as i64, prec);
            for i in (k..n).rev() {
                t[i] = if of[i] == of[i - k] {
                    let given = ball(data[(first[of[i]] + k) * columns + column]);
                    CBall::new(given.re.div(&factorial, prec)?, given.im.div(&factorial, prec)?)
                } else {
                    let d = nodes[of[i]].sub(&nodes[of[i - k]], prec);
                    t[i].sub(&t[i - 1], prec).div(&d, prec)?
                };
            }
        }
        c.push(t);
    }
    Some(Newton { z: of.iter().map(|j| nodes[*j].clone()).collect(), c })
}

impl Newton {
    /// p, p', ..., p^(order) at x.
    fn at(&self, column: usize, x: &CBall, order: usize, prec: u64) -> Vec<CBall> {
        let mut p = vec![CBall::zero(); order + 1];
        for (z, c) in self.z.iter().zip(&self.c[column]).rev() {
            let d = x.sub(z, prec);
            for k in (0..=order).rev() {
                let mut v = p[k].mul(&d, prec);
                if k > 0 {
                    v = v.add(&p[k - 1], prec);
                } else {
                    v = v.add(c, prec);
                }
                p[k] = v;
            }
        }
        let mut factorial = Ball::one();
        for (k, p) in p.iter_mut().enumerate() {
            factorial = factorial.mul_i64(k.max(1) as i64, prec);
            *p = p.scale(&factorial, prec);
        }
        p
    }
}

/// Proves |node - (high + low)| <= bounds, for nodes given in two parts.
pub fn check_parts(nodes: Points, high: &[f64], low: &[f64], bounds: &[f64]) -> Result<Report, Fault> {
    if nodes(FIRST).len() != high.len() {
        return Err(Fault::Shape);
    }
    let low: Vec<Z> = low.iter().map(|l| [*l, 0.0]).collect();
    judge(&low, bounds, &mut |prec| Some(nodes(prec).iter().zip(high).map(|(x, h)| x.sub(&ball([*h, 0.0]), prec)).collect()))
}

/// Data and results of one check: `data` row after row (node, derivative), `columns` numbers each.
pub struct Case<'a> {
    pub nodes: Points<'a>,
    pub multiplicities: &'a [usize],
    pub data: &'a [Z],
    pub columns: usize,
    pub points: Points<'a>,
    /// For each point the node it is equal to, if any: there the data themselves are the truth.
    pub on: &'a [Option<usize>],
    pub order: usize,
}

/// Proves |values - p^(k)(x)| <= bounds for entries (point, k, column), row after row.
pub fn check_values(case: &Case, values: &[Z], bounds: &[f64]) -> Result<Report, Fault> {
    let (count, columns) = (case.on.len(), case.columns);
    let rows = total(case.multiplicities).and_then(|r| r.checked_mul(columns));
    let size = case.order.checked_add(1).and_then(|k| k.checked_mul(count)).and_then(|k| k.checked_mul(columns));
    if columns == 0 || rows != Some(case.data.len()) || size != Some(values.len()) || case.on.iter().flatten().any(|j| *j >= case.multiplicities.len()) {
        return Err(Fault::Shape);
    }
    if let Some(i) = case.data.iter().position(|v| !v[0].is_finite() || !v[1].is_finite()) {
        return Err(Fault::NotANumber(i));
    }
    if (case.nodes)(FIRST).len() != case.multiplicities.len() || (case.points)(FIRST).len() != count {
        return Err(Fault::Shape);
    }
    judge(values, bounds, &mut |prec| {
        let nodes = (case.nodes)(prec);
        let newton = newton(&nodes, case.multiplicities, case.data, columns, prec)?;
        let mut all = Vec::with_capacity(values.len());
        for (x, on) in (case.points)(prec).iter().zip(case.on) {
            let x = on.map_or(x, |j| &nodes[j]);
            let columns_at: Vec<_> = (0..columns).map(|c| newton.at(c, x, case.order, prec)).collect();
            for k in 0..=case.order {
                for (c, p) in columns_at.iter().enumerate() {
                    all.push(match on {
                        Some(j) if k < case.multiplicities[*j] => {
                            let row = case.multiplicities[..*j].iter().sum::<usize>() + k;
                            ball(case.data[row * columns + c])
                        }
                        _ => p[k].clone(),
                    });
                }
            }
        }
        Some(all)
    })
}

/// The first s_j coefficients of prod_(k != j) (x_j - x_k + z)^(-s_k): the product first, then its reciprocal series.
fn partial(nodes: &[CBall], multiplicities: &[usize], prec: u64) -> Option<Vec<CBall>> {
    let mut all = Vec::new();
    for (j, s) in multiplicities.iter().enumerate() {
        let mut p = vec![CBall::zero(); *s];
        p[0] = CBall::real(Ball::one());
        for k in (0..nodes.len()).filter(|k| *k != j) {
            let d = nodes[j].sub(&nodes[k], prec);
            for _ in 0..multiplicities[k] {
                for i in (0..*s).rev() {
                    let v = p[i].mul(&d, prec);
                    p[i] = if i > 0 { v.add(&p[i - 1], prec) } else { v };
                }
            }
        }
        let first = p[0].recip(prec)?;
        let mut w: Vec<CBall> = vec![first.clone()];
        for i in 1..*s {
            let sum = (1..=i).fold(CBall::zero(), |a, r| a.add(&p[r].mul(&w[i - r], prec), prec));
            w.push(sum.mul(&first, prec).neg());
        }
        all.append(&mut w);
    }
    Some(all)
}

/// Proves |mantissas - w 2^(-exponents)| <= errors for the weights of the partial fractions; all multiplicities 1: Lagrange's.
pub fn check_weights(nodes: Points, multiplicities: &[usize], mantissas: &[Z], exponents: &[i64], errors: &[f64]) -> Result<Report, Fault> {
    if total(multiplicities) != Some(mantissas.len()) || nodes(FIRST).len() != multiplicities.len() || exponents.len() != mantissas.len() || exponents.contains(&i64::MIN) {
        return Err(Fault::Shape);
    }
    judge(mantissas, errors, &mut |prec| {
        let w = partial(&nodes(prec), multiplicities, prec)?;
        Some(w.iter().zip(exponents).map(|(w, e)| w.mul_2exp(-e)).collect())
    })
}

/// Proves the entries of a differentiation matrix: off the diagonal within `relative` of their size plus 2 * 2^-1074, on it within
/// `relative` times the sum of the sizes of the row plus n 2^-1074.
pub fn check_matrix(nodes: Points, entries: &[Z], relative: f64) -> Result<Report, Fault> {
    let n = nodes(FIRST).len();
    if n.checked_mul(n) != Some(entries.len()) || !(relative >= 0.0) {
        return Err(Fault::Shape);
    }
    // (an infinite entry would have an infinite bound, which promises nothing)
    if let Some(i) = entries.iter().position(|v| !v[0].is_finite() || !v[1].is_finite()) {
        return Err(Fault::NotANumber(i));
    }
    let tiny = f64::from_bits(1);
    let mut bounds = Vec::new();
    for (i, row) in entries.chunks(n.max(1)).enumerate() {
        // times `relative` first: the sum of the sizes can be above the largest number
        let allowed = |v: &Z| (v[0] * relative).hypot(v[1] * relative);
        let all: f64 = row.iter().map(allowed).sum();
        bounds.extend(row.iter().enumerate().map(|(j, v)| if i == j { all + n as f64 * tiny } else { allowed(v) + 2.0 * tiny }));
    }
    judge(entries, &bounds, &mut |prec| {
        let x = nodes(prec);
        let ones = vec![1; n];
        let w = partial(&x, &ones, prec)?;
        let mut all = Vec::with_capacity(n * n);
        for i in 0..n {
            let mut sum = CBall::zero();
            for j in 0..n {
                if i == j {
                    all.push(CBall::zero());
                    continue;
                }
                let r = x[i].sub(&x[j], prec).recip(prec)?;
                sum = sum.add(&r, prec);
                all.push(w[j].mul(&r, prec).div(&w[i], prec)?);
            }
            // (log |l / (x - x_i)|)' at x_i
            all[i * n + i] = sum;
        }
        Some(all)
    })
}

/// Proves that `at_least` is no more than the Lebesgue function at the one point given, and gives the quotient of the two.
pub fn check_lebesgue(nodes: Points, point: Z, at_least: f64) -> Result<f64, Fault> {
    if !at_least.is_finite() || at_least < 0.0 {
        return Err(Fault::NotANumber(0));
    }
    let mut prec = FIRST;
    while prec <= LAST {
        let x = nodes(prec);
        if x.is_empty() {
            return Err(Fault::Shape);
        }
        let truth = || {
            let mut sum = Ball::zero();
            for j in 0..x.len() {
                let mut l = CBall::real(Ball::one());
                for k in (0..x.len()).filter(|k| *k != j) {
                    l = l.mul(&ball(point).sub(&x[k], prec), prec).div(&x[j].sub(&x[k], prec), prec)?;
                }
                let size = square(&l, prec).sqrt(prec).or_else(|| l.im.is_exact().then(|| l.re.abs()))?;
                sum = sum.add(&size, prec);
            }
            Some(sum)
        };
        if let Some(t) = truth() {
            match real(at_least).cmp(&t) {
                Some(Ordering::Greater) => return Err(Fault::Wrong(0)),
                Some(_) => return Ok(real(at_least).div(&t, 64).map_or(0.0, |r| r.to_f64_approx())),
                None => {}
            }
        }
        prec *= 2;
    }
    Err(Fault::Undecided(0))
}
