//! What is claimed about an answer, computed from the caller's data alone.

use crate::Lp;

/// The objectives and residuals of a pair (x, y).
#[derive(Clone, Copy, Debug, Default)]
pub struct Measures {
    /// c'x
    pub primal: f64,
    /// sum(y+ rl - y- ru) + sum(z+ l - z- u), z = c - A'y, over the finite bounds
    pub dual: f64,
    /// 2-norm of the violations of rl <= Ax <= ru and l <= x <= u, each with a bound for its rounding error
    pub primal_residual: f64,
    /// 2-norm of the parts of y and z that press on an infinite bound, each with a bound for its rounding error;
    /// infinite if an entry of z isn't finite
    pub dual_residual: f64,
    /// |primal - dual| and a bound for the rounding errors of both
    pub gap: f64,
    /// 2-norm of b: per row the finite bound of smaller size (0 for a free row)
    pub norm_b: f64,
    /// 2-norm of c
    pub norm_c: f64,
}

impl Measures {
    /// The largest of the three residuals, each relative to 1 + its norm; infinity if one isn't finite.
    pub fn worst(&self) -> f64 {
        let r = [
            self.primal_residual / (1.0 + self.norm_b),
            self.dual_residual / (1.0 + self.norm_c),
            self.gap / (1.0 + self.primal.abs()),
        ];
        let sizes = [self.norm_b, self.norm_c, self.primal, self.dual];
        if r.iter().chain(&sizes).all(|v| v.is_finite()) {
            r[0].max(r[1]).max(r[2])
        } else {
            f64::INFINITY
        }
    }
}

/// A sum with Neumaier's correction (and of products, with theirs): the running sum, the sum of the corrections, and
/// the sum of their sizes.
#[derive(Clone, Copy, Default)]
pub(crate) struct Sum(f64, f64, f64);

impl Sum {
    pub fn add(&mut self, v: f64) {
        let t = self.0 + v;
        self.correct(if self.0.abs() >= v.abs() { (self.0 - t) + v } else { (v - t) + self.0 });
        self.0 = t;
    }
    fn correct(&mut self, q: f64) {
        self.1 += q;
        self.2 += q.abs();
    }
    pub fn from(v: f64) -> Sum {
        Sum(v, 0.0, 0.0)
    }
    /// Add a b with the rounding error of the product.
    pub fn add_product(&mut self, a: f64, b: f64) {
        let t = a * b;
        self.add(t);
        self.correct(a.mul_add(b, -t));
    }
    pub fn get(self) -> f64 {
        let r = self.0 + self.1;
        if r.is_nan() { self.0 } else { r }
    }
}

/// The unit of rounding.
const U: f64 = f64::EPSILON / 2.0;
/// Above this size the rounding error of a product is itself a number of the format.
const SMALL: f64 = 1e-280;

/// A sum of products with a bound for its error (SPEC.md, "The rounding errors").
#[derive(Clone, Copy, Default)]
struct Entry {
    sum: Sum,
    /// the sizes of the terms
    size: f64,
    /// their number
    count: usize,
    /// how many of them may have lost something to underflow
    tiny: usize,
}

impl Entry {
    fn add(&mut self, a: f64, b: f64) {
        if a != 0.0 && b != 0.0 {
            self.sum.add_product(a, b);
            let t = a * b;
            self.size += t.abs();
            self.count += 1;
            // (a small product by a power of two is exact if the division gives a back)
            let power = b.to_bits() << 12 == 0 && b.is_normal();
            self.tiny += usize::from(t.abs() < SMALL && !(power && t / b == a));
        }
    }
    /// The sum and a bound for its error, infinite if the sum isn't finite.
    fn get(self) -> (f64, f64) {
        let v = self.sum.get();
        let Sum(_, last, c) = self.sum;
        let mut e = self.tiny as f64 * 5e-324;
        if c != 0.0 {
            // the plain sum of the 2 count corrections, and the last addition (then the underflow of this bound)
            e += 4.0 * self.count as f64 * U * c + if last != 0.0 { 2.0 * U * v.abs() } else { 0.0 };
            e += if c < SMALL || v.abs() < SMALL { 1e-323 } else { 0.0 };
        }
        // (after an overflow nothing is known)
        (v, if v.is_finite() && e.is_finite() { e } else { f64::INFINITY })
    }
}

/// The 2-norm, without overflow for representable results.
pub(crate) fn norm2(v: impl Iterator<Item = f64> + Clone) -> f64 {
    let big = v.clone().fold(0.0f64, |a, b| if b.is_nan() { f64::NAN } else { a.max(b.abs()) });
    if v.clone().any(|b| b.is_nan()) {
        return f64::NAN;
    }
    if big == 0.0 || big.is_infinite() {
        return big;
    }
    if big > 1e-140 && big < 1e140 {
        v.map(|b| b * b).sum::<f64>().sqrt()
    } else {
        big * v.map(|b| (b / big) * (b / big)).sum::<f64>().sqrt()
    }
}

/// A x by entries.
fn activity(lp: &Lp, x: &[f64]) -> Vec<Entry> {
    let mut r = vec![Entry::default(); lp.m];
    for (j, &t) in x.iter().enumerate() {
        if t != 0.0 {
            (lp.ptr[j]..lp.ptr[j + 1]).for_each(|p| r[lp.row[p]].add(lp.val[p], t));
        }
    }
    r
}

/// A x, each entry summed without rounding errors of the first order
pub(crate) fn times(lp: &Lp, x: &[f64]) -> Vec<f64> {
    activity(lp, x).iter().map(|s| s.get().0).collect()
}

/// c_j - (A'y)_j; without the cost, -(A'y)_j
fn reduced(lp: &Lp, y: &[f64], j: usize, cost: bool) -> Entry {
    let mut z = Entry::default();
    if cost {
        z.add(lp.c[j], 1.0);
    }
    (lp.ptr[j]..lp.ptr[j + 1]).for_each(|p| z.add(-lp.val[p], y[lp.row[p]]));
    z
}

/// Add a multiplier's part to the dual objective; its size if it presses on an infinite bound instead, or isn't finite.
fn press(value: &mut Entry, v: f64, lo: f64, hi: f64) -> f64 {
    let b = if v > 0.0 { lo } else { hi };
    if v == 0.0 {
        return 0.0;
    }
    if b.is_infinite() || !v.is_finite() {
        return v.abs();
    }
    value.add(v, b);
    0.0
}

fn smaller(lo: f64, hi: f64) -> f64 {
    let b = if lo.abs() < hi.abs() { lo } else { hi };
    if b.is_finite() { b } else { 0.0 }
}

/// The measures of (x, y), and z = c - A'y. The slices must have the program's sizes (else all is NaN).
pub fn measure(lp: &Lp, x: &[f64], y: &[f64]) -> (Measures, Vec<f64>) {
    if x.len() != lp.n || y.len() != lp.m || crate::check(lp).is_err() {
        let n = f64::NAN;
        return (Measures { primal: n, dual: n, primal_residual: n, dual_residual: n, gap: n, norm_b: n, norm_c: n }, Vec::new());
    }
    measure_checked(lp, x, y)
}

pub(crate) fn measure_checked(lp: &Lp, x: &[f64], y: &[f64]) -> (Measures, Vec<f64>) {
    // the violation of a v known up to e, at most
    let over = |v: f64, e: f64, lo: f64, hi: f64| if v.is_finite() && e.is_finite() { ((lo - v).max(v - hi) + e).max(0.0) } else { f64::INFINITY };
    let ax: Vec<(f64, f64)> = activity(lp, x).iter().map(|s| s.get()).collect();
    let viol = (0..lp.m).filter(|&i| lp.rl[i].is_finite() || lp.ru[i].is_finite()).map(|i| over(ax[i].0, ax[i].1, lp.rl[i], lp.ru[i])).chain((0..lp.n).map(|j| over(x[j], 0.0, lp.l[j], lp.u[j])));
    let mut primal = Entry::default();
    x.iter().zip(&lp.c).for_each(|(&x, &c)| primal.add(x, c));
    let mut dual = Entry::default();
    let mut off = 0.0f64; // what the errors of z change in it, at most
    let mut wrong = Vec::with_capacity(lp.m + lp.n);
    let mut zs = Vec::with_capacity(lp.n);
    for i in 0..lp.m {
        wrong.push(press(&mut dual, y[i], lp.rl[i], lp.ru[i]));
    }
    for j in 0..lp.n {
        let (z, e) = reduced(lp, y, j, true).get();
        let (l, u) = (lp.l[j], lp.u[j]);
        press(&mut dual, z, l, u);
        // (a z that overflowed is no number to return, even where both bounds are 0 and nothing else would show it)
        wrong.push(if z.is_finite() { wrong_part(z, e, u.is_infinite(), l.is_infinite()) } else { f64::INFINITY });
        off += lost(z, e, l, u);
        zs.push(z);
    }
    let ((primal, ep), (dual, ed)) = (primal.get(), dual.get());
    let m = Measures {
        primal,
        dual,
        primal_residual: norm2(viol),
        dual_residual: norm2(wrong.iter().copied()),
        // (the last factor covers the roundings of this line)
        gap: ((primal - dual).abs() + (ep + ed + off * up(lp.n))) * up(0),
        norm_b: norm2(lp.rl.iter().zip(&lp.ru).map(|(&a, &b)| smaller(a, b))),
        norm_c: norm2(lp.c.iter().copied()),
    };
    (m, zs)
}

/// The relative tolerance of the certificates.
pub const CERTIFICATE_TOL: f64 = 1e-8;
/// The least value that counts (the vector's largest entry is about 1), far above what underflow can lose.
const LEAST_VALUE: f64 = 1e-290;

/// What a Farkas vector or a ray showed, after it was scaled by a power of two to a largest entry in [1, 2).
#[derive(Clone, Copy, Debug)]
pub struct Certificate {
    /// a lower bound for the exact value, up to one rounding (relative 2^-53). Farkas: sum(y+ rl - y- ru) + sum(z+ l - z- u) with z = -A'y; ray: -c'd
    pub value: f64,
    /// an upper bound for the 1-norm of the parts that press on an infinite bound (Farkas), or of the violations of
    /// the cone (ray)
    pub residual: f64,
    /// whether the tests of SPEC.md hold
    pub passes: bool,
}

const FAILED: Certificate = Certificate { value: f64::NAN, residual: f64::NAN, passes: false };

/// Test a Farkas vector y (length m) for primal infeasibility.
pub fn farkas(lp: &Lp, y: &[f64]) -> Certificate {
    if y.len() != lp.m || crate::check(lp).is_err() {
        return FAILED;
    }
    farkas_checked(lp, &scaled(y))
}

/// v times the power of two that brings its largest entry into [1, 2) (so that no product that counts underflows).
/// Entries below 2^-1022 of the largest are rounded. Scaling twice changes nothing more.
pub(crate) fn scaled(v: &[f64]) -> Vec<f64> {
    let top = v.iter().fold(0.0f64, |t, v| t.max(v.abs()));
    if !(top > 0.0 && top.is_finite()) {
        return v.to_vec();
    }
    let exponent = |v: f64| (v.to_bits() >> 52) as i32 - 1023;
    let e = -if top < f64::MIN_POSITIVE { exponent(top * 2f64.powi(100)) - 100 } else { exponent(top) };
    // (two factors, since 2^1074 alone would overflow; the first one never makes an entry subnormal that the
    // product leaves normal)
    let (a, b) = (2f64.powi(e / 2), 2f64.powi(e - e / 2));
    v.iter().map(|v| v * a * b).collect()
}

/// The part of the exact v on an infinite bound at most (`lo`: v < 0 is wrong, `hi`: v > 0 is), v known up to e.
fn wrong_part(v: f64, e: f64, lo: bool, hi: bool) -> f64 {
    let bad = (v <= e && lo) || (v >= -e && hi) || v.is_nan();
    if !bad {
        0.0
    } else if (v < 0.0 && lo) || (v > 0.0 && hi) || v.is_nan() {
        v.abs() + e
    } else {
        e
    }
}

/// What the error e of a multiplier v can change in its part of the value: v -> min of v x over lo <= x <= hi has
/// slopes among the finite bounds that v, known up to e, can press on.
fn lost(v: f64, e: f64, lo: f64, hi: f64) -> f64 {
    let part = |b: f64, can: bool| if can && b.is_finite() { b.abs() } else { 0.0 };
    let b = part(lo, !(v < -e)).max(part(hi, !(v > e)));
    if e == 0.0 || b == 0.0 { 0.0 } else { e * b + 5e-324 }
}

/// y as it is (see [`scaled`]).
pub(crate) fn farkas_checked(lp: &Lp, y: &[f64]) -> Certificate {
    let (mut value, mut off, mut residual, mut fine) = (Entry::default(), 0.0f64, 0.0f64, true);
    for i in 0..lp.m {
        fine &= press(&mut value, y[i], lp.rl[i], lp.ru[i]) == 0.0;
    }
    for j in 0..lp.n {
        let s = reduced(lp, y, j, false);
        let (z, e) = s.get();
        // z > 0 presses on l, z < 0 on u
        let w = wrong_part(z, e, lp.u[j].is_infinite(), lp.l[j].is_infinite());
        press(&mut value, z, lp.l[j], lp.u[j]);
        off += lost(z, e, lp.l[j], lp.u[j]);
        residual += w;
        fine &= w * up(s.count) <= CERTIFICATE_TOL * s.size;
    }
    verdict(value, off, residual, fine, lp.n)
}

/// The first row i for which sign[i] times its unit vector passes [`farkas_checked`] (sign: 1, -1, or 0 for a row that isn't
/// asked about). All rows are tested in one pass over A: with one entry in y, the row's own entries decide.
pub(crate) fn single_row(lp: &Lp, sign: &[f64]) -> Option<usize> {
    let mut value = vec![Entry::default(); lp.m];
    let mut fine: Vec<bool> = (0..lp.m).map(|i| sign[i] != 0.0 && press(&mut value[i], sign[i], lp.rl[i], lp.ru[i]) == 0.0).collect();
    for j in 0..lp.n {
        for p in lp.ptr[j]..lp.ptr[j + 1] {
            let i = lp.row[p];
            // (z_j = -a y_i is exact; on an infinite bound it is a residual as large as its only term)
            fine[i] = fine[i] && press(&mut value[i], -lp.val[p] * sign[i], lp.l[j], lp.u[j]) == 0.0;
        }
    }
    (0..lp.m).find(|&i| verdict(value[i], 0.0, 0.0, fine[i], lp.n).passes)
}

/// A factor that covers the rounding of a sum of n nonnegative terms, each with a few roundings of its own.
fn up(n: usize) -> f64 {
    1.0 + (n as f64 + 16.0) * f64::EPSILON
}

/// `off`: what the value may lack beside the rounding of its own sum; n: the number of terms of off and residual.
fn verdict(value: Entry, off: f64, residual: f64, fine: bool, n: usize) -> Certificate {
    let (size, k) = (value.size, value.count);
    let (v, e) = value.get();
    let value = v - (off * up(n) + 2.0 * e);
    let residual = residual * up(n);
    let passes = fine && value > LEAST_VALUE && value.is_finite() && size.is_finite() && value > CERTIFICATE_TOL * size * up(k) && residual <= CERTIFICATE_TOL * value;
    Certificate { value, residual, passes }
}

/// Test a ray d (length n) for dual infeasibility.
pub fn ray(lp: &Lp, d: &[f64]) -> Certificate {
    if d.len() != lp.n || crate::check(lp).is_err() {
        return FAILED;
    }
    ray_checked(lp, &scaled(d))
}

/// d as it is (see [`scaled`]).
pub(crate) fn ray_checked(lp: &Lp, d: &[f64]) -> Certificate {
    let (mut value, mut residual, mut fine) = (Entry::default(), 0.0f64, true);
    for j in 0..lp.n {
        value.add(-lp.c[j], d[j]);
        // (v < 0 is wrong when the lower bound is finite, v > 0 when the upper one is)
        fine &= !((d[j] < 0.0 && lp.l[j].is_finite()) || (d[j] > 0.0 && lp.u[j].is_finite())) && d[j].is_finite();
    }
    for (i, s) in activity(lp, d).iter().enumerate() {
        let (v, e) = s.get();
        let w = wrong_part(v, e, lp.rl[i].is_finite(), lp.ru[i].is_finite());
        residual += w;
        fine &= w * up(s.count) <= CERTIFICATE_TOL * s.size;
    }
    verdict(value, 0.0, residual, fine, lp.m)
}
