//! Finite-difference weights on arbitrary grids, each with a bound of its error (SPEC.md, section 1).

use crate::bounded::{dot2, Bd};
use crate::float::{exponent, ldexp, next_up};
use crate::Error;
use std::convert::Infallible;

/// Asks `cancel` each time some 2^16 operations on `Bd` (a few milliseconds) are done.
struct Watch<'a> {
    cancel: &'a dyn Fn() -> bool,
    work: usize,
}
impl Watch<'_> {
    fn after(&mut self, work: usize) -> Result<(), Error<Infallible>> {
        self.work += work;
        if self.work < 1 << 16 {
            return Ok(());
        }
        self.work = 0;
        if (self.cancel)() { Err(Error::Cancelled) } else { Ok(()) }
    }
}

/// Weights for the derivatives 0..=order from `len` data.
#[derive(Clone, Debug, PartialEq)]
pub struct Weights {
    len: usize,
    order: usize,
    weight: Vec<f64>,
    bound: Vec<f64>,
}
impl Weights {
    pub fn len(&self) -> usize {
        self.len
    }
    pub fn is_empty(&self) -> bool {
        self.len == 0
    }
    pub fn order(&self) -> usize {
        self.order
    }
    /// The weights and their bounds, a row for each order.
    pub fn into_parts(self) -> (Vec<f64>, Vec<f64>) {
        (self.weight, self.bound)
    }
    /// The weights of the k-th derivative, in the order of the nodes given; empty if k > order.
    pub fn row(&self, k: usize) -> &[f64] {
        if k > self.order { &[] } else { self.weight.get(k * self.len..(k + 1) * self.len).unwrap_or(&[]) }
    }
    /// For each of `row(k)`, a bound of |weight - exact weight|.
    pub fn bound(&self, k: usize) -> &[f64] {
        if k > self.order { &[] } else { self.bound.get(k * self.len..(k + 1) * self.len).unwrap_or(&[]) }
    }
    /// sum |w_kj|: how much an error of the data is magnified. NaN if k > order.
    pub fn amplification(&self, k: usize) -> f64 {
        if k > self.order { f64::NAN } else { self.row(k).iter().map(|w| w.abs()).sum() }
    }
    /// sum_j w_kj f_j, as if with twice the digits and rounded once (Dot2), as long as no product w_kj f_j is below about 2^-968: the errors of smaller ones are lost. NaN if k > order or f has another length.
    pub fn apply(&self, k: usize, f: &[f64]) -> f64 {
        if k > self.order || f.len() != self.len {
            return f64::NAN;
        }
        // (the datum at a node that doesn't count may be NaN)
        let used = || self.row(k).iter().zip(f).filter(|(w, _)| **w != 0.0).map(|(w, y)| (*w, *y));
        let s = dot2(used());
        if s.is_finite() { s } else { used().map(|(w, y)| w * y).sum() }
    }
}

/// Weights w_kj with sum_j w_kj p(x_j) = p^(k)(z), k = 0..=m, for every polynomial of degree < x.len(). The nodes are distinct.
pub fn fd_weights(z: f64, x: &[f64], m: usize, cancel: &dyn Fn() -> bool) -> Result<Weights, Error<Infallible>> {
    build(z, x, m, false, cancel)
}

/// The same with repeated nodes: the l-th repetition of a value (l = 0 the first) stands for the datum f^(l) at that node.
pub fn hermite_weights(z: f64, x: &[f64], m: usize, cancel: &dyn Fn() -> bool) -> Result<Weights, Error<Infallible>> {
    build(z, x, m, true, cancel)
}

/// a(y) times (d + y), kept to a.len() coefficients
fn times_binomial(a: &mut [Bd], d: Bd) {
    for k in (0..a.len()).rev() {
        let below = if k > 0 { a[k - 1] } else { Bd::ZERO };
        a[k] = a[k].mul(d).add(below);
    }
}
/// Keeps the largest coefficient within 2^+-200 by a common power of 2, added to `e`.
fn rescale(a: &mut [Bd], e: &mut i64) {
    let m = a.iter().fold(0.0f64, |m, x| m.max(x.hi().abs()));
    if m > 0.0 && m.is_finite() && !(1e-60..1e60).contains(&m) {
        let s = exponent(m);
        a.iter_mut().for_each(|x| *x = x.scale(-s));
        *e += s as i64;
    }
}
fn product(a: &[Bd], b: &[Bd], out: &mut [Bd], watch: &mut Watch) -> Result<(), Error<Infallible>> {
    for (k, o) in out.iter_mut().enumerate() {
        let mut s = Bd::ZERO;
        for i in 0..=k {
            if let (Some(x), Some(y)) = (a.get(i), b.get(k - i)) {
                s = s.add(x.mul(*y));
            }
        }
        *o = s;
        watch.after(k + 1)?;
    }
    Ok(())
}

fn build(z: f64, x: &[f64], m: usize, repeats: bool, cancel: &dyn Fn() -> bool) -> Result<Weights, Error<Infallible>> {
    let n = x.len();
    if n == 0 {
        return Err(Error::Empty);
    }
    if !z.is_finite() || x.iter().any(|t| !t.is_finite()) {
        return Err(Error::NotFinite);
    }
    if m >= n {
        return Err(Error::TooFewPoints);
    }
    if !crate::fits(n, m + 1, std::mem::size_of::<Bd>()) {
        return Err(Error::Size);
    }
    let mut watch = Watch { cancel, work: 0 };
    // sorted, equal values together, the order of the input within them (-0 equals 0)
    let mut by: Vec<usize> = (0..n).collect();
    by.sort_by(|&i, &j| (x[i] + 0.0).total_cmp(&(x[j] + 0.0)));
    let mut groups: Vec<(usize, usize)> = Vec::new(); // (start in `by`, how many)
    for i in 0..n {
        match groups.last_mut() {
            Some(g) if x[by[g.0]] == x[by[i]] => {
                if !repeats {
                    return Err(Error::Duplicate(by[g.0].min(by[i]), by[g.0].max(by[i])));
                }
                g.1 += 1;
            }
            _ => groups.push((i, 1)),
        }
    }
    // the hull of the nodes and z gets a width in [2, 4): the capacity of an interval of length 4 is 1, so products of differences stay in range longest
    let lo = x.iter().fold(z, |a, b| a.min(*b));
    let hi = x.iter().fold(z, |a, b| a.max(*b));
    let half = hi / 2.0 - lo / 2.0; // (can't overflow)
    let e = if hi == lo { 0 } else { (if half > 0.0 { exponent(half) + 1 } else { -1074 }) - 1 };
    let sc = |t: f64| ldexp(t, -e as i64);
    let xs: Vec<f64> = groups.iter().map(|q| sc(x[by[q.0]])).collect();
    let zs = sc(z);
    // (scaling is exact unless something becomes subnormal; it can't overflow, for the width is at least an ulp of the largest)
    let exact = ldexp(zs, e as i64) == z && groups.iter().zip(&xs).all(|(q, s)| ldexp(*s, e as i64) == x[by[q.0]]);
    let diff = |a: f64, b: f64| Bd::diff(a, b, exact);
    let (g, w) = (groups.len(), m + 1);
    let d: Vec<Bd> = xs.iter().map(|t| diff(zs, *t)).collect();
    // prefix[j] = prod_{i < j}, suffix[j] = prod_{i > j} of (d_i + y)^{s_i}, truncated after y^m
    let mut prefix = vec![Bd::ZERO; g * w];
    let mut suffix = vec![Bd::ZERO; g * w];
    let (mut pe, mut se) = (vec![0i64; g], vec![0i64; g]);
    let mut a = vec![Bd::ZERO; w];
    let mut ae = 0;
    a[0] = Bd::ONE;
    for j in 0..g {
        prefix[j * w..(j + 1) * w].copy_from_slice(&a);
        pe[j] = ae;
        for _ in 0..groups[j].1 {
            times_binomial(&mut a, d[j]);
            rescale(&mut a, &mut ae);
            watch.after(w)?;
        }
        if cancel() {
            return Err(Error::Cancelled);
        }
    }
    a.fill(Bd::ZERO);
    a[0] = Bd::ONE;
    ae = 0;
    for j in (0..g).rev() {
        suffix[j * w..(j + 1) * w].copy_from_slice(&a);
        se[j] = ae;
        for _ in 0..groups[j].1 {
            times_binomial(&mut a, d[j]);
            rescale(&mut a, &mut ae);
            watch.after(w)?;
        }
        if cancel() {
            return Err(Error::Cancelled);
        }
    }
    // k! as mantissa and exponent
    let mut fact = vec![(Bd::ONE, 0i64); w.max(2)];
    for k in 1..fact.len() {
        let t = fact[k - 1].0.mul(Bd::new(k as f64));
        let s = exponent(t.hi());
        fact[k] = (t.scale(-s), fact[k - 1].1 + s as i64);
    }
    let mut weight = vec![0.0; w * n];
    let mut bound = vec![0.0; w * n];
    let mut p = vec![Bd::ZERO; w];
    let mut out = vec![Bd::ZERO; w];
    for j in 0..g {
        if cancel() {
            return Err(Error::Cancelled);
        }
        let s = groups[j].1;
        product(&prefix[j * w..(j + 1) * w], &suffix[j * w..(j + 1) * w], &mut p, &mut watch)?;
        // q(t) = prod_{i != j} (r_i + t)^{-s_i} mod t^s, r_i = x_j - x_i. Each factor is divided out by itself: c = a / (r + t) is c_k = (a_k - c_{k-1}) / r, where the two terms
        // have the same sign if all factors before had an r of this sign. (The reciprocal of the product at once loses all digits for some 60 repeats.)
        let mut q = vec![Bd::ZERO; s];
        let mut qe = 0;
        q[0] = Bd::ONE;
        if s == 1 {
            // (a simple node: one number, and one division)
            for i in (0..g).filter(|i| *i != j) {
                let r = diff(xs[j], xs[i]);
                for _ in 0..groups[i].1 {
                    q[0] = q[0].mul(r);
                    rescale(&mut q, &mut qe);
                }
            }
            (q[0], qe) = (Bd::ONE.div(q[0]), -qe);
        }
        for i in (0..g).filter(|i| *i != j && s > 1) {
            let r = diff(xs[j], xs[i]);
            for _ in 0..groups[i].1 {
                let mut below = Bd::ZERO;
                for c in q.iter_mut() {
                    *c = c.add(below.neg()).div(r);
                    below = *c;
                }
                rescale(&mut q, &mut qe);
                watch.after(s)?;
            }
            if s > 8 && cancel() {
                return Err(Error::Cancelled);
            }
        }
        for l in 0..s {
            if s > 8 && cancel() {
                return Err(Error::Cancelled);
            }
            // c(y) = (d_j + y)^l sum_{i < s-l} q_i (d_j + y)^i / l!, by Horner's rule
            let mut c = vec![Bd::ZERO; w.min(s)];
            for i in (0..s - l).rev() {
                times_binomial(&mut c, d[j]);
                c[0] = c[0].add(q[i]);
                watch.after(c.len())?;
            }
            for _ in 0..l {
                times_binomial(&mut c, d[j]);
                watch.after(c.len())?;
            }
            product(&p, &c, &mut out, &mut watch)?;
            let col = by[groups[j].0 + l];
            let lf = factorial(l);
            for k in 0..w {
                let t = out[k].mul(fact[k].0).div(lf.0);
                // back to the units of x: f^(l) has unit x^-l, the k-th derivative x^-k
                let by2 = fact[k].1 - lf.1 + pe[j] + se[j] + qe - e as i64 * (k as i64 - l as i64);
                let (v, b) = settle(t, by2);
                if t.hi().is_finite() && !t.off().is_finite() {
                    return Err(Error::Precision);
                }
                if !v.is_finite() || !b.is_finite() {
                    return Err(Error::Range);
                }
                weight[k * n + col] = v;
                bound[k * n + col] = b;
            }
        }
    }
    Ok(Weights { len: n, order: m, weight, bound })
}

fn factorial(l: usize) -> (Bd, i64) {
    let mut f = (Bd::ONE, 0i64);
    for k in 2..=l {
        let t = f.0.mul(Bd::new(k as f64));
        let s = exponent(t.hi());
        f = (t.scale(-s), f.1 + s as i64);
    }
    f
}

/// The double for t 2^e, and a bound of its error; 0 when the enclosure contains 0.
fn settle(t: Bd, e: i64) -> (f64, f64) {
    let (hi, r) = (t.hi(), t.off());
    if !(r.is_finite() && hi.is_finite()) {
        return (f64::NAN, f64::NAN);
    }
    let up = |b: f64| if b == 0.0 { 0.0 } else { next_up(ldexp(b, e)) };
    if hi.abs() <= r {
        // |exact| <= |hi| + r
        return (0.0, up(next_up(hi.abs() + r)));
    }
    let v = ldexp(hi, e);
    let mut b = up(r);
    if v.abs() < 2.0 * f64::MIN_POSITIVE {
        b = next_up(b); // (v was rounded to a subnormal number)
    }
    (v, b)
}
