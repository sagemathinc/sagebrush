//! Floater-Hormann rational interpolation (SPEC.md 3).
use crate::scalar::{exponent, exponent_of, ldexp, Scalar, C64};
use crate::{look, room, Cancel, Error};

/// So many numbers of divided differences (the far form's) are kept at a time, when the columns' tables are smaller than that.
const TOGETHER: usize = 1 << 24;
/// About so many operations between two looks at `cancel` inside one point.
const WORK: usize = 1 << 22;
const U: f64 = f64::EPSILON / 2.0;
/// When the denominator cancels by more than this (4 times this for derivatives), it is summed from the blending functions instead (SPEC.md 3.5, 3.6).
const MAX_RATIO: f64 = 16.0;
/// Does the plain formula leave a correct digit, for n nodes and this ratio? (NaN: no.)
fn some_digit(ratio: f64, n: usize, d: usize) -> bool {
    ratio < 1e-3 / (U * (n + 3 * d + 10) as f64)
}

/// Equal nodes.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Default)]
pub enum Repeated {
    #[default]
    Error,
    /// The first in the input's order stays, whatever the others' values (SciPy).
    KeepFirst,
}
/// NaN or infinite values.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Default)]
pub enum NonFinite {
    #[default]
    Error,
    /// The node goes, for all columns (SciPy).
    DropRow,
}
/// The order of complex nodes, which the interpolant depends on. Real nodes are always sorted.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Default)]
pub enum NodeOrder {
    #[default]
    Given,
    /// By real part, then imaginary part (SciPy).
    Lexicographic,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct FhOptions {
    /// The blending degree, 0 <= d < number of nodes. Small (3 to 8) for many nodes: on equispaced ones the condition number
    /// near the ends grows like 2^d, so that from d of about 50 on no digit may be left there. On graded nodes digits are lost between the wide gaps,
    /// the more the larger d is and the more decades the nodes span: for d = 3 all of them on 10^-3, 10^-2.8, ..., 10^6. `eval_with_bound`
    /// tells; no d above 0 is safe for all nodes.
    pub d: usize,
    pub repeated: Repeated,
    pub non_finite: NonFinite,
    pub order: NodeOrder,
}
impl Default for FhOptions {
    fn default() -> Self {
        FhOptions { d: 3, repeated: Repeated::Error, non_finite: NonFinite::Error, order: NodeOrder::Given }
    }
}
impl FhOptions {
    /// SciPy's treatment of repeated nodes, non-finite values and complex nodes' order.
    pub fn scipy(d: usize) -> Self {
        FhOptions { d, repeated: Repeated::KeepFirst, non_finite: NonFinite::DropRow, order: NodeOrder::Lexicographic }
    }
}

/// The interpolant; T is the type of nodes, values and points.
#[derive(Clone, Debug, PartialEq)]
pub struct FloaterHormann<T> {
    /// nodes times 2^shift
    x: Vec<T>,
    /// values times 2^-lift[column], N x cols
    y: Vec<T>,
    w: Vec<T>,
    /// for complex nodes, whose weights can cancel: the sizes of the sums that make them, in the scale of `w`; else empty
    made: Vec<f64>,
    /// the paper's weights for x are w 2^wexp
    wexp: i64,
    d: usize,
    cols: usize,
    shift: i64,
    lift: Vec<i64>,
    /// the values as given, when a lift is not 0 (which can lose small ones)
    raw: Vec<T>,
    /// the columns with one value throughout: r is that constant (real nodes: no poles)
    flat: Vec<(usize, T)>,
}

/// Divided differences of one column, `FloaterHormann::differences`.
struct Table {
    f: Vec<f64>,
    units: Vec<f64>,
}

/// A number m 2^e, 1 <= max(|re m|, |im m|) < 2, or m = 0.
#[derive(Clone, Copy)]
struct Wide<T> {
    m: T,
    e: i64,
}
fn wide<T: Scalar>(x: T, e: i64) -> Wide<T> {
    match exponent_of(x) {
        Some(k) => Wide { m: x.ldexp(-k), e: e + k },
        None => Wide { m: x, e: i64::MIN / 4 },
    }
}
fn add<T: Scalar>(a: Wide<T>, b: Wide<T>) -> Wide<T> {
    let (a, b) = if a.e >= b.e { (a, b) } else { (b, a) };
    wide(a.m + b.m.ldexp(b.e - a.e), a.e)
}

fn less<T: Scalar>(a: &T, b: &T) -> std::cmp::Ordering {
    // (finite; + 0.0 turns -0 into 0)
    (a.re() + 0.0).total_cmp(&(b.re() + 0.0)).then((a.im() + 0.0).total_cmp(&(b.im() + 0.0)))
}

/// w_k of the paper's (18), by the pyramid; the common exponent apart. For complex nodes also the
/// same pyramid with |.| of every term: what rounding can do to w_k is a small multiple of d u times that (SPEC.md 3.2).
type Weights<T> = (Vec<T>, Vec<f64>, i64);
fn weights<T: Scalar>(x: &[T], d: usize, cancel: Cancel) -> Result<Weights<T>, Error> {
    let n = x.len();
    let one = Wide { m: T::from_re(1.0), e: 0 };
    let zero = Wide { m: T::default(), e: i64::MIN / 4 };
    let mut v = vec![one; n - d];
    let (one, nil) = (Wide { m: 1.0, e: 0 }, Wide { m: 0.0, e: i64::MIN / 4 });
    let mut made = vec![one; if T::REAL { 0 } else { n - d }];
    for l in (0..d).rev() {
        // each V^(l+1)_i, over x_(i+l+1) - x_i, goes to V^l_i and V^l_(i+1)
        let mut carry = zero;
        let mut whole = nil;
        for i in 0..v.len() {
            if i % 65536 == 0 && cancel() {
                return Err(Error::Cancelled);
            }
            let h = wide(x[i + l + 1] - x[i], 0);
            let q = wide(T::div(v[i].m, h.m), v[i].e - h.e);
            v[i] = add(carry, q);
            carry = q;
            if let Some(a) = made.get_mut(i) {
                let q = wide(a.m / h.m.abs(), a.e - h.e);
                *a = add(whole, q);
                whole = q;
            }
        }
        v.push(carry);
        if !T::REAL {
            made.push(whole);
        }
    }
    let top = v.iter().map(|a| a.e).max().unwrap_or(0);
    let w = v.iter().enumerate().map(|(k, a)| {
        let m = a.m.ldexp(a.e - top);
        if (k + d) % 2 == 1 { -m } else { m }
    });
    let w = w.collect();
    Ok((w, made.iter().map(|a| ldexp(a.m, a.e - top)).collect(), top))
}

impl<T: Scalar> FloaterHormann<T> {
    fn build(x: &[T], y: &[T], cols: usize, o: &FhOptions, cancel: Cancel) -> Result<Self, Error> {
        if x.len().checked_mul(cols) != Some(y.len()) {
            return Err(Error::Shape);
        }
        if let Some(i) = x.iter().position(|v| !v.finite()) {
            return Err(Error::NonFinite(i));
        }
        let mut keep = Vec::with_capacity(x.len());
        let look_at = |i: usize| if i % 65536 == 65535 && cancel() { Err(Error::Cancelled) } else { Ok(()) };
        if cancel() {
            return Err(Error::Cancelled);
        }
        for i in 0..x.len() {
            look_at(i)?;
            if let Some(j) = y[i * cols..(i + 1) * cols].iter().position(|v| !v.finite()) {
                match o.non_finite {
                    NonFinite::Error => return Err(Error::NonFinite(i * cols + j)),
                    NonFinite::DropRow => continue,
                }
            }
            keep.push(i);
        }
        // (stable: among equal nodes the first given comes first)
        let mut sorted = keep.clone();
        sorted.sort_by(|a, b| less(&x[*a], &x[*b]));
        if cancel() {
            return Err(Error::Cancelled);
        }
        let mut gone = Vec::new();
        for p in sorted.windows(2) {
            if x[p[0]] == x[p[1]] {
                gone.push(p[1]);
            }
        }
        if !gone.is_empty() {
            if o.repeated == Repeated::Error {
                return Err(Error::RepeatedNode(gone.iter().copied().min().unwrap_or(0)));
            }
            gone.sort_unstable();
            keep.retain(|i| gone.binary_search(i).is_err());
            sorted.retain(|i| gone.binary_search(i).is_err());
        }
        let idx = if T::REAL || o.order == NodeOrder::Lexicographic { sorted } else { keep };
        let n = idx.len();
        if n == 0 {
            return Err(Error::Empty);
        }
        if o.d >= n {
            return Err(Error::BadDegree { d: o.d, nodes: n });
        }
        let mut nodes: Vec<T> = idx.iter().map(|i| x[*i]).collect();
        // nodes near the ends of the range: the largest is brought to [1, 2), exactly or not at all
        let top = nodes.iter().filter_map(|v| exponent_of(*v)).max().unwrap_or(0);
        let shift = if top.abs() > 500 { -top } else { 0 };
        if shift != 0 {
            for v in nodes.iter_mut() {
                let s = v.ldexp(shift);
                if s.ldexp(-shift) != *v {
                    return Err(Error::Range);
                }
                *v = s;
            }
        }
        let mut lift = vec![0i64; cols];
        let mut vals = Vec::with_capacity(n * cols);
        for (k, i) in idx.iter().enumerate() {
            look_at(k)?;
            vals.extend_from_slice(&y[i * cols..(i + 1) * cols]);
        }
        let mut raw = Vec::new();
        for (c, l) in lift.iter_mut().enumerate() {
            look(c, 16 * n, cancel)?;
            let e = vals.iter().skip(c).step_by(cols).filter_map(|v| exponent_of(*v)).max().unwrap_or(0);
            if e.abs() > 400 {
                if raw.is_empty() {
                    raw = vals.clone();
                }
                *l = e;
                for v in vals.iter_mut().skip(c).step_by(cols) {
                    *v = v.ldexp(-e);
                }
            }
        }
        let mut flat = Vec::new();
        if T::REAL {
            let row = &y[idx[0] * cols..(idx[0] + 1) * cols];
            for (c, v) in row.iter().enumerate() {
                look(c, 16 * n, cancel)?;
                if idx.iter().all(|i| y[i * cols + c] == *v) {
                    flat.push((c, *v));
                }
            }
        }
        let (w, made, wexp) = weights(&nodes, o.d, cancel)?;
        Ok(FloaterHormann { x: nodes, y: vals, w, made, wexp, d: o.d, cols, shift, lift, raw, flat })
    }

    /// The nodes used, in order.
    pub fn nodes(&self) -> Vec<T> {
        self.x.iter().map(|v| v.ldexp(-self.shift)).collect()
    }
    /// The weights, the largest between 1 and 2 (3 for complex ones) in size.
    pub fn weights(&self) -> &[T] {
        &self.w
    }
    /// E: the weights of the paper's formula (18) are `weights()` times 2^E.
    pub fn weights_exponent(&self) -> i64 {
        // (a weight has the dimension of length^-d)
        self.wexp + self.shift * self.d as i64
    }
    /// The number of columns of the output (twice the data's for complex values on real nodes).
    pub fn cols(&self) -> usize {
        self.cols
    }
    pub fn d(&self) -> usize {
        self.d
    }

    fn output(&self, points: usize) -> Result<Vec<T>, Error> {
        Ok(vec![T::default(); room::<T>(&[points, self.cols])?])
    }

    /// The node nearest to z (in |re| + |im|) and the size of the difference. For real nodes always one of the two next to z,
    /// also when others are, rounded, as near: SPEC.md 3.5 needs a node with no other between it and z.
    fn nearest(&self, z: T) -> (usize, f64) {
        if T::REAL {
            let r = self.x.partition_point(|x| x.re() < z.re());
            let at = |k: usize| self.x.get(k).map_or(f64::INFINITY, |x| (z - *x).abs1());
            let l = r.saturating_sub(1);
            return if r == self.x.len() || (r > 0 && at(l) < at(r)) { (l, at(l)) } else { (r, at(r)) };
        }
        let mut best = (0, f64::INFINITY);
        for (k, x) in self.x.iter().enumerate() {
            let a = (z - *x).abs1();
            if a < best.1 {
                best = (k, a);
            }
        }
        best
    }

    /// Undoes the scaling of the values.
    fn unlift(&self, out: &mut [T]) {
        for (v, l) in out.iter_mut().zip(&self.lift) {
            if *l != 0 {
                *v = v.ldexp(*l);
            }
        }
    }

    /// The barycentric formula at a (scaled) point; `t` is room for N numbers. Returns how much the denominator cancels:
    /// sum |t_k| / |sum t_k|; for complex nodes with the sizes that the weights are made of in place of |w_k|.
    fn at(&self, z: T, t: &mut [T], out: &mut [T], cancel: Cancel) -> Result<f64, Error> {
        let (k, near) = self.nearest(z);
        if near == 0.0 {
            let y = if self.raw.is_empty() { &self.y } else { &self.raw };
            out.copy_from_slice(&y[k * self.cols..(k + 1) * self.cols]);
            return Ok(1.0);
        }
        if near > 1e-150 && near < 1e150 {
            for ((t, x), w) in t.iter_mut().zip(&self.x).zip(&self.w) {
                *t = T::div(*w, z - *x);
            }
        } else {
            // (one unit for all: the nearest node's term is at most 2^501, the values at most 2^401, and the others don't underflow for want of room)
            let unit = T::from_re(if near < 1.0 { ldexp(near, 500) } else { near });
            for ((t, x), w) in t.iter_mut().zip(&self.x).zip(&self.w) {
                *t = *w * T::div(unit, z - *x);
            }
        }
        let den = sum(t);
        if self.cols == 1 {
            out[0] = quotient(product(t, &self.y), den, self.lift[0]);
        } else {
            out.fill(T::default());
            for (i, (t, row)) in t.iter().zip(self.y.chunks_exact(self.cols.max(1))).enumerate() {
                look(i, self.cols, cancel)?;
                for (o, y) in out.iter_mut().zip(row) {
                    *o = *o + *t * *y;
                }
            }
            for (o, l) in out.iter_mut().zip(&self.lift) {
                *o = quotient(*o, den, *l);
            }
        }
        let mut whole = size(t);
        if !self.made.is_empty() {
            let unit = if near > 1e-150 && near < 1e150 { 1.0 } else if near < 1.0 { ldexp(near, 500) } else { near };
            whole = whole.max(self.x.iter().zip(&self.made).map(|(x, w)| w * (unit / (z - *x).abs1())).sum());
        }
        Ok(whole / den.abs1())
    }

    /// At +-infinity, or where scaling makes it so.
    fn at_infinity(&self, out: &mut [T]) {
        if self.d > 0 || self.x.len() % 2 == 0 {
            // (for one node d = 0)
            return out.fill(T::from_re(f64::NAN));
        }
        out.fill(T::default());
        for (k, row) in self.y.chunks_exact(self.cols.max(1)).enumerate() {
            for (o, y) in out.iter_mut().zip(row) {
                *o = if k % 2 == 0 { *o + *y } else { *o - *y };
            }
        }
        self.unlift(out);
    }

    fn values(&self, z: &[T], far: impl Fn(T, f64, &mut [T]) -> Result<(), Error>, cancel: Cancel) -> Result<Vec<T>, Error> {
        let mut out = self.output(z.len())?;
        let mut t = vec![T::default(); self.x.len()];
        let every = 1 + 200_000 / (self.x.len() * (self.cols + 1));
        if self.cols == 0 {
            return Ok(out);
        }
        for (i, (z, o)) in z.iter().zip(out.chunks_exact_mut(self.cols)).enumerate() {
            if i % every == 0 && cancel() {
                return Err(Error::Cancelled);
            }
            let s = if self.shift != 0 { z.ldexp(self.shift) } else { *z };
            if z.re().is_nan() || z.im().is_nan() {
                o.fill(T::from_re(f64::NAN));
            } else if !s.finite() {
                self.at_infinity(o);
            } else {
                let ratio = self.at(s, &mut t, o, cancel)?;
                far(s, ratio, o)?;
            }
            for (c, v) in self.flat.iter().filter(|_| !(z.re().is_nan() || z.im().is_nan())) {
                o[*c] = *v;
            }
        }
        Ok(out)
    }

    fn derivatives(&self, z: &[T], k: usize, far: impl Fn(T, f64, &mut [T]) -> Result<(), Error>, cancel: Cancel) -> Result<Vec<T>, Error> {
        if k == 0 {
            return self.values(z, far, cancel);
        }
        let mut out = self.output(z.len())?;
        if self.cols == 0 {
            return Ok(out);
        }
        room::<T>(&[k.checked_add(1).ok_or(Error::TooLarge)?, 4, self.cols + 1])?;
        let every = 1 + 100_000 / (self.x.len() * (self.cols + 1)).saturating_mul(k + 1);
        for (i, (z, o)) in z.iter().zip(out.chunks_exact_mut(self.cols)).enumerate() {
            if i % every == 0 && cancel() {
                return Err(Error::Cancelled);
            }
            let s = z.ldexp(self.shift);
            if s.finite() {
                let ratio = self.taylor(s, k, None, o, cancel)?;
                far(s, ratio, o)?;
            } else {
                o.fill(T::from_re(f64::NAN));
            }
            for (c, _) in self.flat.iter().filter(|_| s.finite()) {
                o[*c] = T::default();
            }
        }
        Ok(out)
    }

    /// The node nearest to z, and the distance to the second nearest.
    fn spacing(&self, z: T) -> (usize, f64) {
        let i = self.nearest(z).0;
        if T::REAL {
            let at = |k: usize| self.x.get(k).map_or(f64::INFINITY, |x| (z - *x).abs1());
            return (i, f64::min(at(i + 1), if i > 0 { at(i - 1) } else { f64::INFINITY }));
        }
        let mut near = f64::INFINITY;
        for (j, x) in self.x.iter().enumerate() {
            if j != i {
                near = near.min((z - *x).abs1());
            }
        }
        (i, near)
    }

    /// SPEC.md 3.4. `den`: H's coefficients in units of `spacing`, when better ones than the plain sum's are known.
    fn taylor(&self, z: T, k: usize, den: Option<&[T]>, out: &mut [T], cancel: Cancel) -> Result<f64, Error> {
        let cols = self.cols;
        if self.x.len() == 1 {
            out.fill(T::default());
            return Ok(1.0);
        }
        let every = 1 + WORK / ((k + 1) * (cols + 1));
        let (i, near) = self.spacing(z);
        // powers of 1/(z - x_j), in units of `near`
        let unit = T::from_re(near);
        let fi = &self.y[i * cols..(i + 1) * cols];
        let mut a = vec![T::default(); k + 1];
        let mut whole = 0.0;
        let mut b = vec![T::default(); (k + 1) * cols];
        // where the denominator cancels, also with f_j for f_j - f_i, and the sizes of both sums (SPEC.md 3.4)
        let both = den.is_some() && k > 0;
        let mut plain = vec![T::default(); if both { b.len() } else { 0 }];
        let mut sizes: Vec<(f64, f64)> = fi.iter().filter(|_| both).map(|f| ((self.w[i] * *f).abs1(), 0.0)).collect();
        for (j, x) in self.x.iter().enumerate() {
            if j % every == every - 1 && cancel() {
                return Err(Error::Cancelled);
            }
            if j == i {
                continue;
            }
            let r = T::div(unit, z - *x);
            let mut t = self.w[j] * r;
            whole += self.made.get(j).map_or(t.abs1(), |w| w * r.abs1());
            let row = &self.y[j * cols..(j + 1) * cols];
            let mut u = t;
            for p in plain.chunks_exact_mut(cols) {
                p.iter_mut().zip(row).for_each(|(p, f)| *p = *p + u * *f);
                u = -(u * r);
            }
            for ((s, f), g) in sizes.iter_mut().zip(row).zip(fi) {
                *s = (s.0 + (t * *f).abs1(), s.1 + (t * (*f - *g)).abs1());
            }
            for (a, b) in a.iter_mut().zip(b.chunks_exact_mut(cols)) {
                *a = *a + t;
                for ((b, f), g) in b.iter_mut().zip(row).zip(fi) {
                    *b = *b + t * (*f - *g);
                }
                t = -(t * r);
            }
        }
        let eta = T::div(z - self.x[i], unit);
        // (eta + s) times a series
        let times = |v: &[T], step: usize, at: usize, m: usize| {
            let lo = if m > 0 { v[(m - 1) * step + at] } else { T::default() };
            eta * v[m * step + at] + lo
        };
        let h: Vec<T> = (0..=k).map(|m| if m == 0 { self.w[i] + times(&a, 1, 0, 0) } else { times(&a, 1, 0, m) }).collect();
        // (for the higher coefficients H_1.. too: their terms are at most `whole`)
        let ratio = (self.made.get(i).copied().unwrap_or(self.w[i].abs1()) + (eta.abs1() + k.min(1) as f64) * whole) / h[0].abs1();
        let h = den.map_or(h, |x| x.to_vec());
        let mut q = vec![T::default(); k + 1];
        // 1/H, for the effect of errors in H and in the numerator
        let mut inverse = vec![T::default(); if both { k + 1 } else { 0 }];
        if both {
            let mut one = vec![T::default(); k + 1];
            one[0] = T::from_re(1.0);
            divide(&one, &h, &mut inverse);
        }
        for c in 0..cols {
            let with_f = sizes.get(c).is_some_and(|s| s.0 < s.1);
            let mut num: Vec<T> = (0..=k).map(|m| times(if with_f { &plain } else { &b }, cols, c, m)).collect();
            if with_f {
                num[0] = num[0] + self.w[i] * fi[c];
            }
            divide(&num, &h, &mut q);
            // How far rounding can have moved the coefficients. No digit when that is more than the coefficient itself and than f_i
            // and r, by which it is measured (SPEC.md 3.4)
            if let Some(s) = sizes.get(c) {
                let size = s.0.min(s.1);
                let moved = |m: usize| -> f64 { size + (0..=m).map(|l| h[l].abs() * q[m - l].abs()).sum::<f64>() };
                let off = |m: usize| -> f64 { 4.0 * U * (0..=m).map(|l| inverse[l].abs() * moved(m - l)).sum::<f64>() };
                let r = if with_f { q[0] } else { fi[c] + q[0] }.abs();
                let scale = q[k].abs().max(fi[c].abs()).max(if off(0) < r { r } else { 0.0 });
                if !(off(k) <= scale) {
                    out[c] = T::from_re(f64::NAN);
                    continue;
                }
            }
            out[c] = nth(if k == 0 { fi[c] + q[0] } else { q[k] }, k, near, self.shift, self.lift[c]);
        }
        Ok(ratio)
    }
}

/// a/b 2^l; for l != 0 the quotient alone may be subnormal.
fn quotient<T: Scalar>(a: T, b: T, l: i64) -> T {
    match if l == 0 { (None, None) } else { (exponent_of(a), exponent_of(b)) } {
        (Some(e), Some(f)) => T::div(a.ldexp(-e), b.ldexp(-f)).ldexp(l + e - f),
        _ => T::div(a, b).ldexp(l),
    }
}
/// q = b/h as power series
fn divide<T: Scalar>(b: &[T], h: &[T], q: &mut [T]) {
    for m in 0..q.len() {
        let s = (1..=m).fold(b[m], |s, l| s - h[l] * q[m - l]);
        q[m] = T::div(s, h[0]);
    }
}
/// The k-th derivative from the k-th Taylor coefficient in units of `unit`, the scalings undone.
fn nth<T: Scalar>(coef: T, k: usize, unit: f64, shift: i64, lift: i64) -> T {
    let e = exponent(unit).unwrap_or(0);
    let unit = ldexp(unit, -e);
    let v = (1..=k).fold(coef, |v, l| v.scale(l as f64 / unit));
    v.ldexp((shift - e) * k as i64 + lift)
}

impl FloaterHormann<f64> {
    /// y is row-major, x.len() x cols.
    pub fn new(x: &[f64], y: &[f64], cols: usize, opts: &FhOptions, cancel: Cancel) -> Result<Self, Error> {
        Self::build(x, y, cols, opts, cancel)
    }
    /// Complex values on real nodes: the output has 2 cols columns, re and im of each in turn.
    pub fn new_complex_values(x: &[f64], y: &[C64], cols: usize, opts: &FhOptions, cancel: Cancel) -> Result<Self, Error> {
        let flat: Vec<f64> = y.iter().flat_map(|v| [v.re, v.im]).collect();
        let two = cols.checked_mul(2).ok_or(Error::Shape)?;
        Self::build(x, &flat, two, opts, cancel)
    }
    /// The same interpolant, to be evaluated at complex points.
    pub fn to_complex(&self) -> FloaterHormann<C64> {
        let up = |v: &[f64]| -> Vec<C64> { v.iter().map(|x| C64::new(*x, 0.0)).collect() };
        FloaterHormann { x: up(&self.x), y: up(&self.y), w: up(&self.w), made: Vec::new(), wexp: self.wexp, d: self.d, cols: self.cols, shift: self.shift, lift: self.lift.clone(), raw: up(&self.raw), flat: self.flat.iter().map(|(c, v)| (*c, C64::new(*v, 0.0))).collect() }
    }
    /// The values at each point, z.len() x cols; SPEC.md 3.3.
    pub fn eval(&self, z: &[f64], cancel: Cancel) -> Result<Vec<f64>, Error> {
        self.derivative(z, 0, cancel)
    }
    /// The k-th derivative at each point, z.len() x cols; SPEC.md 3.4.
    pub fn derivative(&self, z: &[f64], k: usize, cancel: Cancel) -> Result<Vec<f64>, Error> {
        let (lo, hi) = (self.x[0], self.x[self.x.len() - 1]);
        let outside = |z: f64| (z < lo || z > hi) && z.is_finite();
        let n = self.x.len();
        let (lo_gap, hi_gap) = if n > 1 { (self.x[1] - lo, hi - self.x[n - 2]) } else { (0.0, 0.0) };
        let any = z.iter().any(|z| outside(ldexp(*z, self.shift)));
        let levels = n.saturating_mul(self.d + 2);
        // so many columns' tables have TOGETHER numbers, but two at least: never one column alone, whose sums are taken in
        // another order. (The last group may have one more, SPEC.md 3.6)
        let fit = (TOGETHER / levels).max(2);
        if any && self.cols > fit + 1 {
            // (a few columns at a time: what the others are, and how many, changes no value)
            let mut out = self.output(z.len())?;
            let mut from = 0;
            while from < self.cols {
                let left = self.cols - from;
                let part = self.columns(from, from + if left <= fit + 1 { left } else { fit });
                let v = part.derivative(z, k, cancel)?;
                for (o, v) in out.chunks_exact_mut(self.cols).zip(v.chunks_exact(part.cols)) {
                    o[from..from + part.cols].copy_from_slice(v);
                }
                from += part.cols;
            }
            return Ok(out);
        }
        let tables = if any { (0..self.cols).map(|c| self.differences(c, cancel)).collect::<Result<Vec<_>, _>>()? } else { Vec::new() };
        let table = tables.iter().any(|t| t.is_some());
        let fix = |z: f64, ratio: f64, o: &mut [f64]| {
            // (a NaN ratio too)
            if ratio <= if k == 0 { MAX_RATIO } else { 4.0 * MAX_RATIO } {
                return Ok(());
            }
            let mut better = vec![f64::NAN; o.len()];
            // (nearer to the end node than its neighbour is, the other form is better: it isn't singular there)
            if table && (z < lo - lo_gap || z > hi + hi_gap) {
                self.far(&tables, z, k, &mut better, cancel)?;
            }
            // (each column for itself: one that overflows doesn't spoil the others)
            let mut sure = vec![true; o.len()];
            if better.iter().any(|x| !x.is_finite()) {
                let mut next = o.to_vec();
                if k == 0 {
                    // (of the forms the one with the smallest bound)
                    let mut e = vec![0.0; o.len()];
                    let other = self.bounded(z, &mut next, &mut e, cancel)?;
                    sure.iter_mut().zip(next.iter().zip(&e)).for_each(|(s, (x, e))| *s = other || *e < x.abs());
                } else if let Some(h) = self.denominator(z, k, cancel)? {
                    self.taylor(z, k, Some(&h), &mut next, cancel)?;
                    // (what is NaN now is lost in the first form too)
                    o.iter_mut().zip(&next).filter(|(_, x)| x.is_nan()).for_each(|(o, _)| *o = f64::NAN);
                } else {
                    next.fill(f64::NAN);
                }
                for ((b, x), sure) in better.iter_mut().zip(&next).zip(&mut sure) {
                    if b.is_finite() {
                        *sure = true;
                    } else {
                        *b = *x;
                    }
                }
            }
            for ((o, x), sure) in o.iter_mut().zip(&better).zip(&sure) {
                if *sure && x.is_finite() {
                    *o = *x;
                } else if !some_digit(ratio, n, self.d) {
                    // (the plain value may have no correct digit)
                    *o = f64::NAN;
                }
            }
            Ok(())
        };
        self.derivatives(z, k, fix, cancel)
    }

    /// Values and error bounds, each z.len() x cols; SPEC.md 3.3.
    pub fn eval_with_bound(&self, z: &[f64], cancel: Cancel) -> Result<(Vec<f64>, Vec<f64>), Error> {
        let mut v = self.derivatives(z, 0, |_, _, _| Ok(()), cancel)?;
        let mut e = self.output(z.len())?;
        if self.cols == 0 {
            return Ok((v, e));
        }
        for ((z, v), e) in z.iter().zip(v.chunks_exact_mut(self.cols)).zip(e.chunks_exact_mut(self.cols)) {
            if cancel() {
                return Err(Error::Cancelled);
            }
            let given = *z;
            let z = ldexp(given, self.shift);
            if !z.is_finite() || ldexp(z, -self.shift) != given {
                // (the point used isn't the point given; NaN too)
                e.fill(f64::INFINITY);
                continue;
            }
            self.bounded(z, v, e, cancel)?;
            // (a value that fits no double, though its bound does)
            v.iter().zip(e.iter_mut()).filter(|(v, e)| e.is_nan() || !v.is_finite()).for_each(|(_, e)| *e = f64::INFINITY);
        }
        Ok((v, e))
    }

    /// Bounds e for the plain formula's values v at the scaled point z. When its denominator cancels, v and e become those of the
    /// better of two forms with the denominator of SPEC.md 3.5, in the columns where that has the smaller bound; true when they were to be had.
    fn bounded(&self, z: f64, v: &mut [f64], e: &mut [f64], cancel: Cancel) -> Result<bool, Error> {
        let n = self.x.len();
        let gamma = |k: usize| k as f64 * U / (1.0 - k as f64 * U);
        let (g, gd) = (gamma(3 * self.d + n + 10), gamma(7 * n + 6 * self.d + 30));
        let (i, near) = self.nearest(z);
        if near == 0.0 {
            e.fill(0.0);
            return Ok(true);
        }
        let t: Vec<f64> = self.x.iter().zip(&self.w).map(|(x, w)| near / (z - x) * w).collect();
        let (s, d) = (size(&t), sum(&t).abs());
        // what underflow (of weights, terms, products, lifted values) can add to sum t_k and to sum t_k f_k, |f_k| < 2^401
        let (lost, lost_f) = (n as f64 * near.max(1.0) * ldexp(1.0, -1070), n as f64 * near.max(1.0) * ldexp(1.0, -668));
        // sum |t_k (f_k - f)|
        let spread = |c: usize, f: f64| -> f64 { t.iter().zip(self.y.iter().skip(c).step_by(self.cols)).map(|(t, y)| (t * (y - f)).abs()).sum() };
        // (all in the scale of `y`; TINY for the values' own way back)
        const TINY: f64 = f64::from_bits(4);
        let low = d - 1.01 * g * s - lost;
        for (c, (v, e)) in v.iter().zip(e.iter_mut()).enumerate() {
            look(c, 16 * n, cancel)?;
            let r = ldexp(v.abs(), -self.lift[c]);
            let f = 1.01 * (g * spread(c, 0.0) + lost_f + r * (g * s + lost)) / low + 2.0 * U * r;
            *e = if low > 1e-250 { ldexp(f, self.lift[c]) + TINY } else { f64::INFINITY };
        }
        if s <= MAX_RATIO * d {
            return Ok(false);
        }
        let Some(h) = self.denominator(z, 0, cancel)? else { return Ok(false) };
        let mut better = vec![0.0; self.cols];
        self.taylor(z, 0, Some(&h), &mut better, cancel)?;
        // H is (z - x_i) D in the weights' scale; `whole` is D times near = |z - x_i|
        let whole = if z > self.x[i] { h[0] } else { -h[0] };
        let d = whole.abs();
        for (c, ((v, e), b)) in v.iter_mut().zip(e.iter_mut()).zip(&better).enumerate() {
            look(c, 16 * n, cancel)?;
            let (fi, l) = (self.y[i * self.cols + c], self.lift[c]);
            let r = ldexp(*b, -l);
            let f = ldexp(1.01 * (g * spread(c, fi) + lost_f) / d + 1.01 * gd * (r - fi).abs() + 2.0 * U * r.abs(), l) + TINY;
            // (a NaN on either side: this form)
            if !(*e < f) {
                (*v, *e) = (*b, f);
            }
            // the plain numerator over this denominator: better when f_i is much larger than what the other values add up to
            let r = t.iter().zip(self.y.iter().skip(c).step_by(self.cols)).map(|(t, y)| t * y).sum::<f64>() / whole;
            let f = ldexp(1.01 * (g * spread(c, 0.0) + lost_f) / d + 1.01 * gd * r.abs(), l) + TINY;
            if f < *e {
                (*v, *e) = (ldexp(r, l), f);
            }
        }
        Ok(true)
    }

    /// The Taylor coefficients at z, in units of `spacing`, of H(x) = (x - x_i) sum_j lambda_j(x), in the scale of `w`,
    /// without cancellation in the constant term (SPEC.md 3.5). None when something doesn't fit a double.
    fn denominator(&self, z: f64, k: usize, cancel: Cancel) -> Result<Option<Vec<f64>>, Error> {
        let (n, d) = (self.x.len(), self.d);
        let (i, unit) = self.spacing(z);
        if n == 1 || !unit.is_finite() {
            return Ok(None);
        }
        let every = 1 + WORK / (4 * (k + 1));
        // p <- p (v + unit t), p <- p/(v + unit t), with the size kept apart by the caller
        let times = |p: &mut [f64], v: f64| {
            for m in (0..=k).rev() {
                p[m] = p[m] * (v / unit) + if m > 0 { p[m - 1] } else { 0.0 };
            }
        };
        let over = |p: &mut [f64], v: f64| {
            for m in 0..=k {
                p[m] = (p[m] - if m > 0 { p[m - 1] } else { 0.0 }) / (v / unit);
            }
        };
        let r = |j: usize| z - self.x[j];
        // a window with x_i in it: (x - x_i) lambda_a = (-1)^a / prod of the others
        let a = i.min(n - 1 - d);
        let mut start = vec![0.0; k + 1];
        start[0] = if a % 2 == 0 { 1.0 } else { -1.0 };
        let mut e = 0i64;
        for j in (a..=a + d).filter(|j| *j != i) {
            over(&mut start, r(j));
            let Some(x) = exponent(start[0]) else { return Ok(None) };
            start.iter_mut().for_each(|v| *v = ldexp(*v, -x));
            e += x;
        }
        let mut sum = vec![0.0; k + 1];
        // (every window has to be counted in once: x_i is next to z, so those after a aren't left of z, those before not right)
        let mut used = 0;
        let mut add = |p: &[f64], windows: usize| {
            used += windows;
            sum.iter_mut().zip(p).for_each(|(s, p)| *s += p);
        };
        let right = |j: usize| self.x[j] > z; // window j is right of z
        let left = |j: usize| self.x[j + d] < z;
        // (the series of windows j and j', |lambda_j| the larger: lambda_j + lambda_j' = lambda_j h/(x - x_new))
        let pair = |p: &[f64], h: f64, new: usize| {
            let mut q = p.to_vec();
            over(&mut q, r(new));
            q.iter_mut().for_each(|v| *v *= h / unit);
            q
        };
        // to the right from a (a itself too), then to the left
        let mut p = start.clone();
        let mut open: Option<Vec<f64>> = None; // the larger one of a pair, its partner to come
        let last = n - 1 - d;
        for j in a..=last {
            if j % every == 0 && cancel() {
                return Err(Error::Cancelled);
            }
            if j > a {
                times(&mut p, r(j - 1));
                over(&mut p, r(j + d));
                p.iter_mut().for_each(|v| *v = -*v);
            }
            if !right(j) {
                if j == a && left(j) {
                    continue; // (belongs to the left part)
                }
                if !left(j) {
                    add(&p, 1);
                }
            } else if let Some(q) = open.take() {
                add(&pair(&q, self.x[j - 1] - self.x[j + d], j + d), 2);
            } else {
                open = Some(p.clone());
            }
        }
        if let Some(q) = open.take() {
            add(&q, 1);
        }
        let mut p = start;
        for j in (0..=a).rev() {
            if j % every == 0 && cancel() {
                return Err(Error::Cancelled);
            }
            if j < a {
                times(&mut p, r(j + 1 + d));
                over(&mut p, r(j));
                p.iter_mut().for_each(|v| *v = -*v);
            }
            if left(j) {
                if let Some(q) = open.take() {
                    add(&pair(&q, self.x[j + 1 + d] - self.x[j], j), 2);
                } else {
                    open = Some(p.clone());
                }
            } else if j < a {
                add(&p, 1);
            }
        }
        if let Some(q) = open {
            add(&q, 1);
        }
        if used != n - d || !(sum[0].abs() > 1e-200) {
            return Ok(None);
        }
        // start was in units of `unit`^-d, and w is the paper's weight times 2^-wexp
        let x = exponent(unit).unwrap_or(0);
        let m = ldexp(unit, -x);
        let scale = (0..d).fold(1.0, |s, _| s / m);
        let e = e - x * d as i64 - self.wexp;
        sum.iter_mut().for_each(|v| *v = ldexp(*v * scale, e));
        let ok = sum.iter().all(|v| v.is_finite()) && sum[0].abs() > 1e-250;
        Ok(if ok { Some(sum) } else { None })
    }

    /// The interpolant of the columns from..to alone.
    fn columns(&self, from: usize, to: usize) -> Self {
        let part = |v: &[f64]| -> Vec<f64> { v.chunks_exact(self.cols).flat_map(|r| &r[from..to]).copied().collect() };
        FloaterHormann {
            x: self.x.clone(),
            y: part(&self.y),
            w: self.w.clone(),
            made: self.made.clone(),
            wexp: self.wexp,
            d: self.d,
            cols: to - from,
            shift: self.shift,
            lift: self.lift[from..to].to_vec(),
            raw: part(&self.raw),
            flat: self.flat.iter().filter(|(c, _)| (from..to).contains(c)).map(|(c, v)| (c - from, *v)).collect(),
        }
    }

    /// One column's f[x_i..x_(i+l)] for l = 0..d+1, level after level, each N long (the last l numbers of a level unused), level l divided
    /// by 2^(e_0 + .. + e_(l-1)); and 2^e_0, ..., 2^e_d.
    /// None: digits would be lost to underflow.
    fn differences(&self, col: usize, cancel: Cancel) -> Result<Option<Table>, Error> {
        let n = self.x.len();
        let levels = self.d + 2;
        let mut f = vec![0.0; room::<f64>(&[n, levels])?];
        f.iter_mut().zip(self.y.iter().skip(col).step_by(self.cols)).for_each(|(f, y)| *f = *y);
        let mut units = Vec::with_capacity(levels);
        for l in 1..levels {
            if cancel() {
                return Err(Error::Cancelled);
            }
            let m = n.saturating_sub(l);
            let small = (0..m).filter_map(|i| exponent(self.x[i + l] - self.x[i])).min().unwrap_or(0);
            let (below, here) = f.split_at_mut(l * n);
            let (below, here) = (&below[(l - 1) * n..], &mut here[..m]);
            for i in 0..m {
                look(i, 1, cancel)?;
                let v = below[i + 1] - below[i];
                here[i] = v / ldexp(self.x[i + l] - self.x[i], -small);
                if v != 0.0 && here[i].abs() < 1e-290 {
                    // (the values or the nodes spread too far for one unit: digits would be lost unseen)
                    return Ok(None);
                }
            }
            match here.iter().filter_map(|v| exponent(*v)).max() {
                Some(e) => {
                    here.iter_mut().for_each(|v| *v = ldexp(*v, -e));
                    let unit = ldexp(1.0, e - small);
                    if !unit.is_normal() {
                        return Ok(None);
                    }
                    units.push(unit);
                }
                None => units.push(1.0),
            }
        }
        Ok(Some(Table { f, units }))
    }

    /// The k-th derivative left or right of all nodes, SPEC.md 3.6; not finite where a product overflowed, and in the columns without a table.
    /// Everything is a power series in t, z + unit t, cut after t^k; only products with and quotients by linear ones occur.
    fn far(&self, tables: &[Option<Table>], z: f64, k: usize, out: &mut [f64], cancel: Cancel) -> Result<(), Error> {
        let (n, d) = (self.x.len(), self.d);
        let left = z < self.x[0];
        let s = if left { -1.0 } else { 1.0 };
        let node = |j: usize| if left { self.x[j] } else { self.x[n - 1 - j] };
        let u = |j: usize| s * (z - node(j));
        let unit = u(0);
        // p <- p (v + g t), p <- p/(v + g t)
        let times = |p: &mut [f64], v: f64, g: f64| {
            for m in (0..=k).rev() {
                p[m] = p[m] * v + if m > 0 { p[m - 1] * g } else { 0.0 };
            }
        };
        let over = |p: &mut [f64], v: f64, g: f64| {
            for m in 0..=k {
                p[m] = (p[m] - if m > 0 { p[m - 1] * g } else { 0.0 }) / v;
            }
        };
        let slope = s * unit;
        // f over the nodes i..=i+l of the order used
        let diff = |t: &Table, i: usize, l: usize| t.f[l * n + if left { i } else { n - 1 - i - l }];
        // for each column 1/G_0, in the unit of its differences of order d+1, and its numerator
        // (1/G_0 times 2^-lift: far out it fits no double, though what it is multiplied with may)
        struct Column<'a> {
            at: usize,
            table: &'a Table,
            big: Vec<f64>,
            lift: i64,
            num: Vec<f64>,
        }
        let mut columns = Vec::with_capacity(tables.len());
        for (at, table) in tables.iter().enumerate() {
            let Some(table) = table else { continue };
            let (mut big, mut lift) = (vec![0.0; k + 1], 0);
            big[0] = 1.0;
            for (j, e) in table.units.iter().enumerate() {
                times(&mut big, u(j) * e, slope * e);
                let top = big.iter().fold(0.0, |s, x| f64::max(s, x.abs()));
                if !(1e-100..1e100).contains(&top) {
                    let e = exponent(top).unwrap_or(0);
                    big.iter_mut().for_each(|x| *x = ldexp(*x, -e));
                    lift += e;
                }
            }
            columns.push(Column { at, table, big, lift, num: vec![0.0; k + 1] });
        }
        let windows = n - d;
        let sign = if d % 2 == 1 { 1.0 } else { s };
        let mut den = vec![0.0; k + 1];
        let mut p = vec![0.0; k + 1];
        let mut g = vec![0.0; k + 1]; // G_i/G_0
        g[0] = 1.0;
        let (mut step, mut tail) = (vec![0.0; k + 1], vec![0.0; k + 1]);
        let mut i = 0;
        let every = 1 + WORK / ((d + 1) * (k + 1) * (columns.len() + 1));
        while i < windows {
            if i / 2 % every == every - 1 && cancel() {
                return Err(Error::Cancelled);
            }
            let pair = i + 1 < windows;
            step.copy_from_slice(&g);
            let (last, h) = if pair { (u(i + d + 1), (node(i + d + 1) - node(i)).abs()) } else { (1.0, 0.0) };
            if pair {
                over(&mut step, last, slope);
                step.iter_mut().for_each(|x| *x *= h);
            }
            for (x, y) in den.iter_mut().zip(&step) {
                *x += y;
            }
            for Column { table, big, lift, num, .. } in &mut columns {
                p.fill(0.0);
                for l in (0..=d).rev() {
                    let unit = unit * table.units[l];
                    times(&mut p, (z - node(i + l)) * table.units[l], unit);
                    p[0] += if l > 0 { diff(table, i, l) } else { diff(table, i, 0) - diff(table, 0, 0) };
                }
                for (m, x) in num.iter_mut().enumerate() {
                    *x += (0..=m).map(|l| step[l] * p[m - l]).sum::<f64>();
                }
                if pair {
                    let top = diff(table, i, d + 1);
                    tail.copy_from_slice(big);
                    over(&mut tail, last, slope);
                    for (x, t) in num.iter_mut().zip(&tail) {
                        let v = top * (t * (sign * h));
                        *x += if *lift == 0 { v } else { ldexp(v, *lift) };
                    }
                }
            }
            for i in i..(i + 2).min(windows.saturating_sub(1)) {
                times(&mut g, u(i), slope);
                over(&mut g, u(i + d + 1), slope);
            }
            i += 2;
        }
        out.fill(f64::NAN);
        for c in &columns {
            divide(&c.num, &den, &mut p);
            // (the end's value was taken off: constants stay exact)
            out[c.at] = nth(if k == 0 { p[0] + diff(c.table, 0, 0) } else { p[k] }, k, unit, self.shift, self.lift[c.at]);
        }
        Ok(())
    }
}

impl FloaterHormann<C64> {
    /// y is row-major, x.len() x cols. The nodes' order matters: see [`NodeOrder`].
    pub fn new(x: &[C64], y: &[C64], cols: usize, opts: &FhOptions, cancel: Cancel) -> Result<Self, Error> {
        Self::build(x, y, cols, opts, cancel)
    }
    /// The values at each point, z.len() x cols; NaN where rounding may have left no correct digit (far outside the nodes; SPEC.md 3.3).
    pub fn eval(&self, z: &[C64], cancel: Cancel) -> Result<Vec<C64>, Error> {
        self.values(z, |_, ratio, o| self.guard(ratio, o), cancel)
    }
    /// The k-th derivative at each point, z.len() x cols; SPEC.md 3.4.
    pub fn derivative(&self, z: &[C64], k: usize, cancel: Cancel) -> Result<Vec<C64>, Error> {
        self.derivatives(z, k, |_, ratio, o| self.guard(ratio, o), cancel)
    }
    /// The other forms are for real points: here a value without a certain digit is only marked.
    fn guard(&self, ratio: f64, o: &mut [C64]) -> Result<(), Error> {
        if !some_digit(ratio, self.x.len(), self.d) {
            o.fill(C64::new(f64::NAN, f64::NAN));
        }
        Ok(())
    }
}

fn sum<T: Scalar>(t: &[T]) -> T {
    let mut acc = [T::default(); 8];
    let it = t.chunks_exact(8);
    let tail = it.remainder().iter().fold(T::default(), |s, x| s + *x);
    for c in it {
        for (a, x) in acc.iter_mut().zip(c) {
            *a = *a + *x;
        }
    }
    acc.iter().fold(tail, |s, x| s + *x)
}
fn product<T: Scalar>(t: &[T], y: &[T]) -> T {
    let mut acc = [T::default(); 8];
    let (it, iy) = (t.chunks_exact(8), y.chunks_exact(8));
    let tail = it.remainder().iter().zip(iy.remainder()).fold(T::default(), |s, (x, y)| s + *x * *y);
    for (c, d) in it.zip(iy) {
        for ((a, x), y) in acc.iter_mut().zip(c).zip(d) {
            *a = *a + *x * *y;
        }
    }
    acc.iter().fold(tail, |s, x| s + *x)
}
fn size<T: Scalar>(t: &[T]) -> f64 {
    let mut acc = [0.0; 8];
    let it = t.chunks_exact(8);
    let tail: f64 = it.remainder().iter().map(|x| x.abs1()).sum();
    for c in it {
        for (a, x) in acc.iter_mut().zip(c) {
            *a += x.abs1();
        }
    }
    acc.iter().sum::<f64>() + tail
}
