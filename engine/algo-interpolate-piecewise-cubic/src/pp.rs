//! Piecewise polynomials, each piece in the scaled local variable s = (x-x_i) 2^-e_i (SPEC.md, "Method").
use crate::dd::{fast_two_sum, two_sum, Dw};
use crate::num::{ldexp, pow2, split, Num, Wide};
use crate::{locate, poll, size, slopes::{find, tails}, Cancel, Error, Samples, Slopes, CHUNK};

/// The highest degree a `Pp` can have.
pub(crate) const MAX_DEG: usize = 16;

/// What a query outside [x_0, x_{n-1}] gives.
#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Outside {
    Extrapolate,
    Nan,
    Constant(f64),
    /// The value at the nearer end.
    Clamp,
    Periodic,
}

/// What a NaN value does in the methods that need slopes.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum NanY {
    Error,
    /// The point is dropped.
    Omit,
    /// The pieces that depend on it are NaN.
    Propagate,
}

/// The polynomials beyond one end of the breaks, one for each column, in s = (x-self.x) sc.
#[derive(Clone, Debug)]
pub(crate) struct Tail {
    pub(crate) x: f64,
    /// [column]
    pub(crate) sc: Vec<f64>,
    /// [column][degree+1], highest power first
    pub(crate) c: Vec<f64>,
}
impl Tail {
    pub(crate) fn of(&self, col: usize) -> (&[f64], f64) {
        let w = self.c.len() / self.sc.len();
        (&self.c[col * w..][..w], self.sc[col])
    }
}

/// k piecewise polynomials with the same breaks.
#[derive(Clone, Debug)]
pub struct Pp {
    pub(crate) x: Vec<f64>,
    /// 2^-e_i
    pub(crate) sc: Vec<f64>,
    /// [column][piece][degree+1], highest power first
    pub(crate) c: Vec<f64>,
    /// [column][piece]: the value at the right end of the piece
    pub(crate) right: Vec<f64>,
    /// The slope at the last break, as in the polynomial beyond it, where digits would be lost there (cubic Hermite only).
    dend: Vec<f64>,
    pub(crate) deg: usize,
    pub(crate) k: usize,
    /// Left and right of the breaks.
    pub(crate) tails: [Tail; 2],
    /// Values stay between the values at the ends of the piece.
    clamp: bool,
    /// The coefficients were given, or come from given ones: they aren't rounded sums of slopes.
    pub(crate) exact: bool,
}

/// 2^-e with 2^e <= h < 2^(e+1), e kept in [-1023, 1023], where 2^e and 2^-e are doubles.
pub(crate) fn scale(h: f64) -> f64 {
    pow2(-split(h).1.clamp(-1023, 1023))
}

#[inline]
pub(crate) fn horner(c: &[f64], s: f64) -> f64 {
    c.iter().fold(0.0, |p, &a| p * s + a)
}

/// v w, w a power of two; and whether digits went by underflow (else the division gives v back).
fn times(v: f64, w: f64) -> (f64, bool) {
    let r = v * w;
    (r, r.abs() < f64::MIN_POSITIVE && r / w != v)
}
/// a w / by, w a power of two, for an integral's coefficient; and whether digits went by underflow.
fn over(a: f64, by: f64, w: f64) -> (f64, bool) {
    if w >= 1.0 && a.abs() < 1.0 {
        let r = a * w / by;
        return (r, r.abs() < f64::MIN_POSITIVE && r * by != a * w);
    }
    let u = a / by;
    let (r, lost) = times(u, w);
    (r, lost || (u.abs() < f64::MIN_POSITIVE && u * by != a))
}

/// Watches the coefficients of one polynomial, highest power first, for lost digits that matter: beside a normal coefficient of a higher power
/// they are below its rounding (over a step from the centre; nearer, below the subnormal unit).
#[derive(Default)]
struct Lost {
    normal: bool,
    lost: bool,
}
impl Lost {
    fn see(&mut self, (r, lost): (f64, bool)) -> f64 {
        self.lost |= lost && !self.normal;
        self.normal |= r.abs() >= f64::MIN_POSITIVE;
        r
    }
}

/// A bound for the rounding error of `horner`, that of one change of the last coefficient included.
pub(crate) fn horner_err(c: &[f64], s: f64) -> f64 {
    (2 * c.len() + 2) as f64 * f64::EPSILON * c.iter().fold(0.0, |p, &a| p * s.abs() + a.abs())
}

/// The limit of the polynomial at +inf or -inf.
pub(crate) fn limit(c: &[f64], positive: bool) -> f64 {
    if c.iter().any(|a| a.is_nan()) {
        return f64::NAN;
    }
    let d = c.len() - 1;
    match c[..d].iter().position(|&a| a != 0.0) {
        None => c[d],
        Some(i) => {
            let flip = !positive && (d - i) % 2 == 1;
            if (c[i] > 0.0) != flip { f64::INFINITY } else { f64::NEG_INFINITY }
        }
    }
}

/// Compensated sum (Neumaier's form of Kahan's).
#[derive(Default, Clone, Copy)]
struct Sum(f64, f64);
impl Sum {
    fn add(&mut self, v: f64) {
        let (t, e) = if self.0.abs() >= v.abs() { fast_two_sum(self.0, v) } else { fast_two_sum(v, self.0) };
        self.1 += e;
        self.0 = t;
    }
    fn get(self) -> f64 {
        // (after an overflow the correction is NaN: keep the infinity)
        if self.0.is_finite() { self.0 + self.1 } else { self.0 }
    }
}

/// The integral of the polynomial over [from, from+len], in its own variable.
fn part(c: &[f64], from: f64, len: f64) -> f64 {
    let mut b = [0.0; MAX_DEG + 1];
    let b = &mut b[..c.len()];
    b.copy_from_slice(c);
    if from != 0.0 {
        for end in (1..b.len()).rev() {
            for i in 1..=end {
                b[i] += b[i - 1] * from;
            }
        }
    }
    let d = b.len();
    b.iter().enumerate().fold(0.0, |p, (i, &a)| p * len + a / (d - i) as f64) * len
}

const B: usize = 256;
/// Below this s may have lost digits by underflow.
pub(crate) const NEAR: f64 = 1e-280;

impl Pp {
    /// The cubic Hermite interpolant with slopes d (sorted order, column after column). `Overflow` also if a slope times the step loses digits by underflow in a piece that has nothing larger.
    pub fn hermite(s: &Samples, d: &[f64], cancel: Cancel) -> Result<Pp, Error> {
        Pp::with_slopes(s, d, &[], None, cancel)
    }

    /// `hermite` with slopes d 2^e (e empty: 0), which come from the rule.
    fn with_slopes(s: &Samples, d: &[f64], e: &[i32], rule: Option<&Slopes>, cancel: Cancel) -> Result<Pp, Error> {
        poll(cancel)?;
        let (n, k) = (s.x.len(), s.k);
        let total = size(size(n - 1, k)?, 4)?;
        if d.len() != s.y.len() {
            return Err(Error::Length);
        }
        if let Some(i) = d.iter().position(|v| v.is_infinite()) {
            return Err(Error::BadY(i / n, i % n));
        }
        if let Some(i) = s.y.iter().position(|v| v.is_infinite()) {
            return Err(Error::BadY(i / n, i % n));
        }
        if !(s.x[n - 1] - s.x[0]).is_finite() {
            return Err(Error::Overflow(0, n - 1));
        }
        let sc: Vec<f64> = s.x.windows(2).map(|w| scale(w[1] - w[0])).collect();
        let mut c = Vec::with_capacity(total);
        let mut right = Vec::with_capacity(total / 4);
        for (col, (y, d)) in s.y.chunks_exact(n).zip(d.chunks_exact(n)).enumerate() {
            for i in 0..n - 1 {
                if i % CHUNK == 0 {
                    poll(cancel)?;
                }
                // (the step in the scaled variable; w = 1/sc is a power of two; both exact)
                let (w, g) = (1.0 / sc[i], (s.x[i + 1] - s.x[i]) * sc[i]);
                let m = (y[i + 1] - y[i]) / g;
                let scaled = |j: usize| match e.get(col * n + j) {
                    Some(&e) if e != 0 => ldexp(d[j], e + split(w).1),
                    _ => d[j] * w,
                };
                let (u, v) = (scaled(i), scaled(i + 1));
                // (beside a normal m, u or v the lost digits are below its rounding)
                if rule.is_none() && (times(d[i], w).1 || times(d[i + 1], w).1) && [m, u, v].iter().all(|v| v.abs() < f64::MIN_POSITIVE) {
                    return Err(Error::Overflow(col, i));
                }
                let (a, b) = (u - m, v - m);
                let p = [(a + b) / g / g, -(a + a + b) / g, u, y[i]];
                let clean = !(y[i].is_nan() || y[i + 1].is_nan() || d[i].is_nan() || d[i + 1].is_nan());
                if clean && p.iter().any(|v| !v.is_finite()) {
                    return Err(Error::Overflow(col, i));
                }
                // (a piece that touches a NaN is NaN throughout, but for the value at a knot that has one)
                if clean { c.extend(p) } else { c.extend([f64::NAN, f64::NAN, f64::NAN, y[i]]) }
                right.push(y[i + 1]);
            }
        }
        let (tails, mut dend) = tails(s, rule, d, e, cancel)?;
        for (col, v) in dend.iter_mut().enumerate().filter(|(_, v)| v.is_nan()) {
            // (beside a piece that is NaN)
            let j = col * n + n - 1;
            *v = ldexp(d[j], e.get(j).copied().unwrap_or(0));
        }
        Ok(Pp { x: s.x.clone(), sc, c, right, dend, deg: 3, k, tails, clamp: false, exact: false })
    }

    /// Slopes by a rule, then `hermite`.
    pub fn interpolate(s: &Samples, rule: &Slopes, nan: NanY, cancel: Cancel) -> Result<Pp, Error> {
        let n = s.x.len();
        size(size(n - 1, s.k)?, 4)?;
        let kept;
        let mut s = s;
        if nan != NanY::Propagate {
            if let Some(i) = s.y.iter().position(|v| v.is_nan()) {
                if nan == NanY::Error {
                    return Err(Error::BadY(i / n, i % n));
                }
                // (before points go and the indices with them)
                if let Some(i) = s.y.iter().position(|v| v.is_infinite()) {
                    return Err(Error::BadY(i / n, i % n));
                }
                kept = s.omit_nan()?;
                s = &kept;
            }
        }
        let f = find(s, rule, cancel)?;
        let mut p = Pp::with_slopes(s, &f.d, &f.e, Some(rule), cancel)?;
        p.clamp = *rule == Slopes::Pchip;
        Ok(p)
    }

    /// From breaks and plain coefficients, [column][piece][degree+1], highest power first, in powers of x - x_i.
    /// The breaks must increase; everything must be finite. `Overflow` if a coefficient times its power of the step (rounded down to a power of two)
    /// leaves the range of a double at either end: too large, or so small that digits are lost.
    pub fn from_coefs(x: &[f64], coefs: &[f64], degree: usize, k: usize, cancel: Cancel) -> Result<Pp, Error> {
        if degree > MAX_DEG {
            return Err(Error::Degree);
        }
        crate::order(x, crate::XOrder::Strict, cancel)?;
        let np = x.len() - 1;
        if k == 0 || size(size(np, k)?, degree + 1)? != coefs.len() {
            return Err(Error::Length);
        }
        if !(x[np] - x[0]).is_finite() {
            return Err(Error::Overflow(0, np));
        }
        poll(cancel)?;
        if let Some(i) = coefs.iter().position(|v| !v.is_finite()) {
            return Err(Error::BadY(i / (np * (degree + 1)), i % (np * (degree + 1))));
        }
        let sc: Vec<f64> = x.windows(2).map(|w| scale(w[1] - w[0])).collect();
        poll(cancel)?;
        let mut c = coefs.to_vec();
        for (i, p) in c.chunks_exact_mut(degree + 1).enumerate() {
            if i % CHUNK == 0 {
                poll(cancel)?;
            }
            let w = 1.0 / sc[i % np];
            for (j, a) in p.iter_mut().rev().enumerate() {
                let mut lost = false;
                for _ in 0..j {
                    let (r, l) = times(*a, w);
                    *a = r;
                    lost |= l;
                }
                if lost || !a.is_finite() {
                    return Err(Error::Overflow(i / np, i % np));
                }
            }
        }
        let tail = |i: usize| Tail { x: x[i], sc: vec![sc[i]; k], c: (0..k).flat_map(|j| &c[(j * np + i) * (degree + 1)..][..degree + 1]).copied().collect() };
        let tails = [tail(0), tail(np - 1)];
        Pp { x: x.to_vec(), sc, c, right: Vec::new(), dend: Vec::new(), deg: degree, k, tails, clamp: false, exact: true }.closed(true, cancel)
    }

    /// Fills `right`. Where the next piece starts within rounding error of this one's end, its value is taken.
    /// `whole`: it has to be a double.
    fn closed(mut self, whole: bool, cancel: Cancel) -> Result<Pp, Error> {
        let np = self.sc.len();
        let mut right = Vec::with_capacity(np * self.k);
        for (col, c) in self.c.chunks_exact(np * (self.deg + 1)).enumerate() {
            for (i, p) in c.chunks_exact(self.deg + 1).enumerate() {
                if i % CHUNK == 0 {
                    poll(cancel)?;
                }
                let g = (self.x[i + 1] - self.x[i]) * self.sc[i];
                let mut v = horner(p, g);
                if whole && v.is_infinite() {
                    return Err(Error::Overflow(col, i));
                }
                if i + 1 < np {
                    let next = c[(i + 2) * (self.deg + 1) - 1];
                    if (next - v).abs() <= horner_err(p, g) {
                        v = next;
                    }
                } else if let Some(&d) = self.dend.get(col) {
                    v = d;
                }
                right.push(v);
            }
        }
        self.right = right;
        self.dend = Vec::new();
        Ok(self)
    }

    pub fn breaks(&self) -> &[f64] {
        &self.x
    }
    pub fn degree(&self) -> usize {
        self.deg
    }
    pub fn columns(&self) -> usize {
        self.k
    }
    /// Plain coefficients as `from_coefs` takes them. They can underflow or overflow when h is extreme.
    /// The two highest ones of the end pieces come from the polynomials that continue the curve, so that extrapolating with these is good, too.
    pub fn coefs(&self) -> Vec<f64> {
        self.clone().into_coefs(&|| false).unwrap_or_default()
    }

    /// `coefs` in the curve's own memory; it can be cancelled.
    pub fn into_coefs(self, cancel: Cancel) -> Result<Vec<f64>, Error> {
        let np = self.sc.len();
        let mut c = self.c;
        for (i, p) in c.chunks_exact_mut(self.deg + 1).enumerate() {
            if i % CHUNK == 0 {
                poll(cancel)?;
            }
            for (j, a) in p.iter_mut().rev().enumerate() {
                for _ in 0..j {
                    *a *= self.sc[i % np];
                }
            }
        }
        let w = self.deg + 1;
        for col in 0..self.k {
            for (side, t) in self.tails.iter().enumerate() {
                let i = side * (np - 1);
                let (p, sc) = t.of(col);
                if self.deg < 2 || p.iter().any(|a| a.is_nan()) {
                    continue;
                }
                // (about the piece's own left end)
                let mut p = p.to_vec();
                let by = (self.x[i] - t.x) * sc;
                if by != 0.0 {
                    for end in (1..w).rev() {
                        for j in 1..=end {
                            p[j] += p[j - 1] * by;
                        }
                    }
                }
                for (j, a) in p.iter().enumerate().take(2) {
                    c[(col * np + i) * w + j] = (j..self.deg).fold(*a, |a, _| a * sc);
                }
            }
        }
        Ok(c)
    }

    /// The nu-th derivative. `Overflow` also when all coefficients of a piece are so small that digits are lost; for the polynomials that continue the curve one is enough, if no higher power has a normal one.
    pub fn derivative(&self, nu: usize, cancel: Cancel) -> Result<Pp, Error> {
        Ok(self.derive(nu, true, cancel)?.0)
    }

    /// `whole`: refuse a piece that overflows or loses digits by underflow. Without it such pieces are left as they come out; the flag says that there are some.
    fn derive(&self, nu: usize, whole: bool, cancel: Cancel) -> Result<(Pp, bool), Error> {
        poll(cancel)?;
        if nu == 0 {
            return Ok((self.clone(), false));
        }
        let np = self.sc.len();
        let deg = self.deg.saturating_sub(nu);
        let mut c = Vec::with_capacity(np * self.k * (deg + 1));
        let mut any = false;
        for (i, p) in self.c.chunks_exact(self.deg + 1).enumerate() {
            if i % CHUNK == CHUNK - 1 {
                poll(cancel)?;
            }
            if nu > self.deg {
                c.push(if p.iter().any(|a| a.is_nan()) { f64::NAN } else { 0.0 });
                continue;
            }
            let sc = self.sc[i % np];
            let at = c.len();
            let (over, mut lost, _) = derived(p, sc, nu, &mut c);
            if whole {
                // (inside a piece only the largest coefficient matters; a subnormal one may have lost digits in a derivative before this one)
                lost |= sc < 1.0 && p[..=deg].iter().any(|&a| a != 0.0 && a.abs() < f64::MIN_POSITIVE);
                lost &= c[at..].iter().all(|a| a.abs() < f64::MIN_POSITIVE);
            }
            if whole && (over || lost) {
                return Err(Error::Overflow(i / np, i % np));
            }
            any |= over || lost;
        }
        let dend = if nu == 1 { self.dend.clone() } else { Vec::new() };
        let given = !dend.is_empty();
        let mut tails = self.tails.clone();
        for (t, i) in tails.iter_mut().zip([0, np - 1]) {
            let old = std::mem::take(&mut t.c);
            for (col, (p, &sc)) in old.chunks_exact(self.deg + 1).zip(&t.sc).enumerate() {
                if nu > self.deg {
                    t.c.push(if p.iter().any(|a| a.is_nan()) { f64::NAN } else { 0.0 });
                    continue;
                }
                let (over, lost, matters) = derived(p, sc, nu, &mut t.c);
                if whole && (over || matters) {
                    return Err(Error::Overflow(col, i));
                }
                any |= over || lost;
            }
        }
        let p = Pp { x: self.x.clone(), sc: self.sc.clone(), c, right: Vec::new(), dend, deg, k: self.k, tails, clamp: false, exact: self.exact };
        let mut p = p;
        p.ends(false);
        p = p.closed(whole, cancel)?;
        if !given {
            p.ends(true);
        }
        Ok((p, any))
    }

    /// The value at the first and the last break, and an end piece that is a constant throughout, from the polynomials that continue the curve:
    /// beside a longer step the coefficients of a short end piece have lost what they say about its higher derivatives.
    /// (Before `closed` the pieces, after it the value at the last break.)
    fn ends(&mut self, closed: bool) {
        let (np, w) = (self.sc.len(), self.deg + 1);
        for col in 0..self.k {
            for side in [0, 1] {
                let t = &self.tails[side];
                let v = t.of(col).0[self.deg];
                let i = col * np + side * (np - 1);
                if (t.x != self.x[side * np] && w > 1) || v.is_nan() || self.c[i * w..][..w].iter().any(|a| a.is_nan()) {
                    continue;
                }
                if closed && side == 1 {
                    self.right[i] = v;
                } else if !closed && (side == 0 || w == 1) {
                    self.c[(i + 1) * w - 1] = v;
                }
            }
        }
    }
    /// Does the nu-th derivative at q, between the breaks, come from the polynomial that continues the curve on the left (0) or right (1)? As in `ends`.
    fn by_end(&self, q: f64, nu: usize) -> Option<usize> {
        let np = self.sc.len();
        let side = if q == self.x[0] || (nu == self.deg && q < self.x[1]) { 0 } else if q == self.x[np] || (nu == self.deg && q >= self.x[np - 1]) { 1 } else { return None };
        (nu == self.deg || self.tails[side].x == self.x[side * np]).then_some(side)
    }

    /// The antiderivative that is 0 at the first break. `Overflow` also if a coefficient of it is so small that digits are lost, and no higher power of its piece has a normal one.
    pub fn antiderivative(&self, cancel: Cancel) -> Result<Pp, Error> {
        if self.deg == MAX_DEG {
            return Err(Error::Degree);
        }
        poll(cancel)?;
        let np = self.sc.len();
        let mut c = Vec::with_capacity(size(size(np, self.k)?, self.deg + 2)?);
        let mut right = Vec::with_capacity(np * self.k);
        for (col, q) in self.c.chunks_exact(np * (self.deg + 1)).enumerate() {
            let mut sum = Sum::default();
            for (i, p) in q.chunks_exact(self.deg + 1).enumerate() {
                if i % CHUNK == 0 {
                    poll(cancel)?;
                }
                let w = 1.0 / self.sc[i];
                let at = c.len();
                let mut l = Lost::default();
                c.extend(p.iter().enumerate().map(|(j, &a)| l.see(over(a, (self.deg + 1 - j) as f64, w))));
                c.push(sum.get());
                let g = (self.x[i + 1] - self.x[i]) * self.sc[i];
                let v = part(p, 0.0, g);
                // (as in `Total::piece`)
                let small = v.abs() < pow2(-960) && w > 1.0 && p.iter().any(|&a| a != 0.0);
                sum.add(if small { value(part_wide(p, self.sc[i], 0.0, (0.0, 0.0), Wide::from(self.x[i + 1] - self.x[i]))) } else { v * w });
                right.push(sum.get());
                if l.lost || c[at..].iter().any(|v| v.is_infinite()) || sum.get().is_infinite() {
                    return Err(Error::Overflow(col, i));
                }
            }
        }
        let mut tails = self.tails.clone();
        for (j, t) in tails.iter_mut().enumerate() {
            let old = std::mem::take(&mut t.c);
            for (col, (p, &sc)) in old.chunks_exact(self.deg + 1).zip(&t.sc).enumerate() {
                let mut l = Lost::default();
                t.c.extend(p.iter().enumerate().map(|(j, &a)| l.see(over(a, (self.deg + 1 - j) as f64, 1.0 / sc))));
                let i = j * (np - 1);
                // (the right one starts at the last break, or at the one before it)
                t.c.push(if t.x == self.x[np] { right[(col + 1) * np - 1] } else { c[((col * np + i) + 1) * (self.deg + 2) - 1] });
                if l.lost || t.c.iter().rev().take(self.deg + 2).any(|v| v.is_infinite()) {
                    return Err(Error::Overflow(col, i));
                }
            }
        }
        Ok(Pp { x: self.x.clone(), sc: self.sc.clone(), c, right, dend: Vec::new(), deg: self.deg + 1, k: self.k, tails, clamp: false, exact: self.exact })
    }

    pub(crate) fn piece(&self, col: usize, i: usize) -> &[f64] {
        let w = self.deg + 1;
        let at = (col * self.sc.len() + i) * w;
        &self.c[at..at + w]
    }

    /// The values of the nu-th derivative at xq, column after column. With nu > 0 every call first builds the derivative of the whole curve, O(n);
    /// for many calls take `derivative(nu)` once and `eval` it with nu = 0.
    pub fn eval(&self, xq: &[f64], nu: usize, outside: Outside, cancel: Cancel) -> Result<Vec<f64>, Error> {
        let total = size(xq.len(), self.k)?;
        poll(cancel)?;
        if nu > 0 {
            let o = if outside == Outside::Clamp { Outside::Constant(0.0) } else { outside };
            let (p, any) = self.derive(nu, false, cancel)?;
            let mut out = p.eval(xq, 0, o, cancel)?;
            if nu <= self.deg && (any || out.iter().any(|v| !v.is_finite())) {
                self.redo(xq, nu, o, &mut out, cancel)?;
            }
            return Ok(out);
        }
        let nq = xq.len();
        let np = self.sc.len();
        let (lo, hi) = (self.x[0], self.x[np]);
        let mut out = vec![0.0; total];
        let mut idx = [0usize; B];
        let mut s = [0.0f64; B];
        // Queries that the plain loop doesn't answer: (place in the block, query).
        let mut odd: Vec<(usize, f64)> = Vec::with_capacity(B);
        let mut hint = 0;
        let work = (CHUNK / B / self.k).max(1);
        for (b, block) in xq.chunks(B).enumerate() {
            if b % work == 0 {
                poll(cancel)?;
            }
            odd.clear();
            for (j, &q) in block.iter().enumerate() {
                let q = if outside == Outside::Periodic && (q < lo || q >= hi) { wrap(q, lo, hi) } else { q };
                if q >= lo && q < hi {
                    hint = locate(&self.x, q, hint);
                    idx[j] = hint;
                    s[j] = (q - self.x[hint]) * self.sc[hint];
                    if s[j] < NEAR && q != self.x[hint] {
                        odd.push((j, q));
                    }
                } else {
                    idx[j] = 0;
                    s[j] = 0.0;
                    odd.push((j, q));
                }
            }
            for col in 0..self.k {
                if self.k > 64 && col % 4096 == 4095 {
                    poll(cancel)?;
                }
                let o = &mut out[col * nq + b * B..][..block.len()];
                let c = &self.c[col * np * (self.deg + 1)..][..np * (self.deg + 1)];
                if self.deg == 3 {
                    for ((o, &i), &s) in o.iter_mut().zip(&idx).zip(&s) {
                        let p = &c[4 * i..4 * i + 4];
                        *o = ((p[0] * s + p[1]) * s + p[2]) * s + p[3];
                        // (the stored value: a -0, or a value beside a NaN)
                        if s == 0.0 {
                            *o = p[3];
                        }
                    }
                } else {
                    for ((o, &i), &s) in o.iter_mut().zip(&idx).zip(&s) {
                        let p = &c[(self.deg + 1) * i..][..self.deg + 1];
                        *o = if s == 0.0 { p[self.deg] } else { horner(p, s) };
                    }
                }
                if o.iter().any(|v| v.is_infinite()) {
                    // (a partial result was out of range; the value may not be)
                    for (j, o) in o.iter_mut().enumerate().filter(|(_, o)| o.is_infinite()) {
                        let p = &c[(self.deg + 1) * idx[j]..][..self.deg + 1];
                        *o = wide(p, 1.0, 0.0, s[j], 0);
                    }
                }
                if self.clamp {
                    let r = &self.right[col * np..][..np];
                    for (o, &i) in o.iter_mut().zip(&idx) {
                        let (u, v) = (c[4 * i + 3], r[i]);
                        let (u, v) = if u <= v { (u, v) } else { (v, u) };
                        // (comparisons, so that a NaN stays)
                        if *o < u { *o = u } else if *o > v { *o = v }
                    }
                }
                for &(j, q) in &odd {
                    o[j] = self.end(col, q, outside);
                }
            }
        }
        Ok(out)
    }

    /// The derivatives again that pieces out of range have spoilt, or may have: from the curve's own coefficients, with a separate exponent.
    fn redo(&self, xq: &[f64], nu: usize, outside: Outside, out: &mut [f64], cancel: Cancel) -> Result<(), Error> {
        let np = self.sc.len();
        let (lo, hi) = (self.x[0], self.x[np]);
        let mut hint = 0;
        for (j, v) in out.iter_mut().enumerate() {
            if j % 4096 == 0 {
                poll(cancel)?;
            }
            let (col, q) = (j / xq.len(), xq[j % xq.len()]);
            let q = if outside == Outside::Periodic && (q < lo || q >= hi) { wrap(q, lo, hi) } else { q };
            let far = q < lo || q > hi;
            if !q.is_finite() || (far && outside != Outside::Extrapolate) || (!far && v.is_finite() && v.abs() >= pow2(-960)) {
                continue;
            }
            if q == hi && nu == 1 && !self.dend.is_empty() {
                continue;
            }
            let end = if far { Some((q > hi) as usize) } else { self.by_end(q, nu) };
            let (p, sc, x) = if let Some(side) = end {
                let t = &self.tails[side];
                let (p, sc) = t.of(col);
                (p, sc, t.x)
            } else {
                hint = locate(&self.x, q, hint);
                (self.piece(col, hint), self.sc[hint], self.x[hint])
            };
            if !p.iter().any(|a| a.is_nan()) {
                *v = wide(p, sc, x, q, nu);
            }
        }
        Ok(())
    }

    /// The value at q where the plain loop doesn't give it: NaN, very near to a knot, the last break, or outside the breaks.
    fn end(&self, col: usize, q: f64, outside: Outside) -> f64 {
        let np = self.sc.len();
        let last = self.right[(col + 1) * np - 1];
        if q.is_nan() {
            return f64::NAN;
        }
        if q == self.x[np] {
            return last;
        }
        if q >= self.x[0] && q < self.x[np] {
            // (so near to a knot, beside a long step, that s has lost digits by underflow)
            let i = locate(&self.x, q, 0);
            let p = self.piece(col, i);
            return if p.iter().any(|a| a.is_nan()) { f64::NAN } else { wide(p, self.sc[i], self.x[i], q, 0) };
        }
        let low = q < self.x[0];
        match outside {
            Outside::Nan | Outside::Periodic => f64::NAN,
            Outside::Constant(v) => v,
            Outside::Clamp => if low { self.piece(col, 0)[self.deg] } else { last },
            Outside::Extrapolate => {
                let t = &self.tails[!low as usize];
                let (p, sc) = t.of(col);
                if q.is_infinite() {
                    return limit(p, !low);
                }
                let s = (q - t.x) * sc;
                let v = horner(p, s);
                // (with a tiny step s can overflow where the value doesn't, with a long one it can underflow)
                if (v.is_finite() && s.abs() >= NEAR) || p.iter().any(|a| a.is_nan()) { v } else { wide(p, sc, t.x, q, 0) }
            }
        }
    }

    /// The integral from a to b (negative if b < a) of each column.
    pub fn integrate(&self, a: f64, b: f64, outside: Outside, cancel: Cancel) -> Result<Vec<f64>, Error> {
        poll(cancel)?;
        if a.is_nan() || b.is_nan() {
            return Ok(vec![f64::NAN; self.k]);
        }
        if a.is_infinite() || b.is_infinite() {
            return Err(Error::Param);
        }
        if a == b {
            return Ok(vec![0.0; self.k]);
        }
        let (sign, a, b) = if a < b { (1.0, a, b) } else { (-1.0, b, a) };
        let np = self.sc.len();
        // A constant that isn't finite decides the result, unless a piece is NaN.
        let (outside, all) = match outside {
            Outside::Constant(c) if !c.is_finite() && (a < self.x[0] || b > self.x[np]) => (Outside::Constant(0.0), Some(c)),
            o => (o, None),
        };
        let mut out = Vec::with_capacity(self.k);
        for col in 0..self.k {
            if (col * np) % CHUNK < np {
                poll(cancel)?;
            }
            let mut sum = Total::default();
            self.total(col, a, b, outside, &mut sum, cancel)?;
            let mut v = sum.plain.get();
            if !v.is_finite() {
                // (a NaN piece; or a number on the way is out of range, and the result may not be)
                let mut sum = Total { wide: Some(Wide::from(0.0)), ..sum };
                self.total(col, a, b, outside, &mut sum, cancel)?;
                v = sum.wide.map_or(v, value);
                if v.is_infinite() && all.is_none() {
                    return Err(Error::Overflow(col, sum.at.unwrap_or(0)));
                }
            }
            out.push(sign * if v.is_nan() { v } else { all.unwrap_or(v) });
        }
        Ok(out)
    }

    /// Adds the integral of one column from a to b, a < b.
    fn total(&self, col: usize, a: f64, b: f64, outside: Outside, sum: &mut Total, cancel: Cancel) -> Result<(), Error> {
        let (lo, hi) = (self.x[0], self.x[self.sc.len()]);
        match outside {
            Outside::Extrapolate => {
                let (u, v) = (a.max(lo), b.min(hi));
                if u < v {
                    self.inside(col, (u, 0.0), (v, 0.0), None, sum, cancel)?;
                }
                for (t, from, to, i, back) in [(&self.tails[0], b.min(lo), a, 0, true), (&self.tails[1], a.max(hi), b, self.sc.len() - 1, false)] {
                    // (away from the breaks, so that nothing cancels)
                    if back && to < from || !back && to > from {
                        let (p, sc) = t.of(col);
                        sum.piece(p, sc, t.x, (from, 0.0), Wide::from(to) - Wide::from(from), i, back);
                    }
                }
                Ok(())
            }
            Outside::Periodic => self.periods(col, a, b, sum, cancel),
            _ => {
                let (u, v) = (a.max(lo), b.min(hi));
                if u < v {
                    self.inside(col, (u, 0.0), (v, 0.0), None, sum, cancel)?;
                }
                for (from, to, end) in [(a, b.min(lo), lo), (a.max(hi), b, hi)] {
                    if to > from {
                        sum.flat(from, to, match outside {
                            Outside::Constant(v) => v,
                            Outside::Clamp => if end == lo { self.piece(col, 0)[self.deg] } else { self.end(col, hi, outside) },
                            _ => f64::NAN,
                        });
                    }
                }
                Ok(())
            }
        }
    }

    /// Adds the integral from a to b between the breaks, a <= b. a and b are unevaluated sums of
    /// two doubles, the second one below the rounding error of the first, so that short lengths are right far from 0;
    /// `len` is b - a where the caller knows it better.
    fn inside(&self, col: usize, a: (f64, f64), b: (f64, f64), len: Option<Wide<f64>>, sum: &mut Total, cancel: Cancel) -> Result<(), Error> {
        let np = self.sc.len();
        let mut i = locate(&self.x, a.0, 0);
        if i > 0 && a.0 == self.x[i] && a.1 < 0.0 {
            i -= 1;
        }
        let (mut a, mut len) = (a, len);
        while len.is_some() || a.0 < b.0 || (a.0 == b.0 && a.1 < b.1) {
            if i % CHUNK == CHUNK - 1 {
                poll(cancel)?;
            }
            let last = i + 1 == np || b.0 < self.x[i + 1] || (b.0 == self.x[i + 1] && b.1 <= 0.0);
            let to = if last { b } else { (self.x[i + 1], 0.0) };
            let n = Wide::<f64>::from;
            let by = len.filter(|_| last).unwrap_or(n(to.0) - n(a.0) + (n(to.1) - n(a.1)));
            len = None;
            sum.piece(self.piece(col, i), self.sc[i], self.x[i], a, by, i, false);
            if last {
                break;
            }
            a = to;
            i += 1;
        }
        Ok(())
    }

    /// Adds the integral of the periodic function from a to b, a < b. The period is t = hi-lo as rounded.
    fn periods(&self, col: usize, a: f64, b: f64, sum: &mut Total, cancel: Cancel) -> Result<(), Error> {
        let (lo, hi) = (self.x[0], self.x[self.sc.len()]);
        let t = hi - lo;
        let (pa, pb) = (phase(a, lo, t), phase(b, lo, t));
        let mut len = (pb.0 - pa.0) + (pb.1 - pa.1);
        let over = len < 0.0;
        if over {
            len += t;
        }
        // b - a = whole t + len; all = whole t (halves of them, if b - a overflows)
        let f = if (b - a).is_finite() { 1.0 } else { 0.5 };
        let mut all = (f * b - f * a) - f * len;
        let whole = (all / (f * t)).round();
        if whole >= 1.0 {
            if whole < pow2(50) {
                all = whole * (f * t);
            }
            let mut one = Total { by: t, plain: Sum::default(), wide: sum.wide.map(|_| Wide::from(0.0)), at: None };
            self.inside(col, (lo, 0.0), (hi, 0.0), None, &mut one, cancel)?;
            sum.times(&one, all / f, all, f);
        }
        let (a, b, len) = (place(lo, pa), place(lo, pb), (whole < 1.0).then(|| Wide::from(b) - Wide::from(a)));
        if over {
            self.inside(col, a, (hi, 0.0), None, sum, cancel)?;
            self.inside(col, (lo, 0.0), b, None, sum, cancel)
        } else {
            self.inside(col, a, b, len, sum, cancel)
        }
    }
}

/// A sum of integrals: in doubles, or, once that has failed, in pairs with a separate exponent. Divided by `by`.
struct Total {
    by: f64,
    plain: Sum,
    wide: Option<Wide<Dw>>,
    /// The first piece that is out of range.
    at: Option<usize>,
}
impl Default for Total {
    fn default() -> Total {
        Total { by: 1.0, plain: Sum::default(), wide: None, at: None }
    }
}
impl Total {
    fn piece(&mut self, p: &[f64], sc: f64, x: f64, a: (f64, f64), len: Wide<f64>, i: usize, back: bool) {
        if let Some(w) = self.wide {
            let v = part_wide(p, sc, x, a, len).pair();
            self.wide = Some(if back { w - v } else { w + v });
            return;
        }
        let by = value(len * Wide::from(sc));
        let v = part(p, ((a.0 - x) + a.1) * sc, by);
        let mut r = v / sc;
        // (digits lost by underflow, and brought up again by a long step)
        if (v.abs() < pow2(-960) || by.abs() < NEAR) && sc < 1.0 && p.iter().any(|&a| a != 0.0) {
            r = value(part_wide(p, sc, x, a, len));
        }
        if self.by != 1.0 {
            r = if r.abs() > pow2(-960) && r.is_finite() || sc < 1.0 { r / self.by } else { v * (1.0 / sc / self.by) };
        }
        if !r.is_finite() && self.at.is_none() {
            self.at = Some(i);
        }
        self.plain.add(if back { -r } else { r });
    }
    fn flat(&mut self, from: f64, to: f64, v: f64) {
        if let Some(w) = self.wide {
            self.wide = Some(w + Wide::from(v) * (Wide::from(to) - Wide::from(from)));
        } else {
            self.plain.add(v * (to - from));
        }
    }
    /// Adds the mean value `one` (its wide form is the integral over one period) times the length all = part/f.
    fn times(&mut self, one: &Total, all: f64, part: f64, f: f64) {
        if let (Some(w), Some(o)) = (self.wide, one.wide) {
            self.wide = Some(w + o / Wide::from(one.by) * Wide::from(part) / Wide::from(f));
        } else {
            self.plain.add(one.plain.get() * all);
        }
    }
}

fn value<T: Num>(v: T) -> f64 {
    let (m, e) = v.parts();
    ldexp(m, e)
}

/// Appends the coefficients of the nu-th derivative, nu <= degree. Did one overflow; did one lose digits by underflow; did that matter (`Lost`).
fn derived(p: &[f64], sc: f64, nu: usize, c: &mut Vec<f64>) -> (bool, bool, bool) {
    let d = p.len() - 1;
    let (mut over, mut any, mut l) = (false, false, Lost::default());
    for (j, &a) in p[..=d - nu].iter().enumerate() {
        let (mut a, mut lost) = (a, false);
        for q in 0..nu {
            let by = (d - j - q) as f64;
            if sc < 1.0 && a.abs() > pow2(1000) {
                a = a * sc * by;
            } else {
                let u = a * by;
                a = u * sc;
                lost |= times(u, sc).1;
            }
        }
        over |= a.is_infinite();
        any |= lost;
        c.push(l.see((a, lost)));
    }
    (over, any, l.lost)
}

/// The nu-th derivative at q of the polynomial p in the variable (q-x) sc, with a separate exponent throughout: infinite only if the value is.
/// NaN if a coefficient isn't finite (`redo` then starts from better ones).
fn wide(p: &[f64], sc: f64, x: f64, q: f64, nu: usize) -> f64 {
    if p.iter().any(|a| !a.is_finite()) {
        return f64::NAN;
    }
    let n = Wide::<f64>::from;
    let s = (n(q) - n(x)) * n(sc);
    let d = p.len() - 1;
    let mut v = n(0.0);
    for (j, &a) in p.iter().enumerate().take((d + 1).saturating_sub(nu)) {
        let by = (0..nu).fold(1.0, |f, i| f * (d - j - i) as f64);
        v = v * s + n(a) * n(by);
    }
    for _ in 0..nu {
        v = v * n(sc);
    }
    value(v)
}

/// The integral of p from a to a+len in x, likewise.
fn part_wide(p: &[f64], sc: f64, x: f64, a: (f64, f64), len: Wide<f64>) -> Wide<f64> {
    let n = Wide::<f64>::from;
    let from = (n(a.0) - n(x) + n(a.1)) * n(sc);
    let len = len * n(sc);
    let mut b: Vec<_> = p.iter().map(|&a| n(a)).collect();
    for end in (1..b.len()).rev() {
        for i in 1..=end {
            b[i] = b[i] + b[i - 1] * from;
        }
    }
    let d = b.len();
    b.iter().enumerate().fold(n(0.0), |v, (i, &a)| v * len + a / n((d - i) as f64)) * len / n(sc)
}

/// (q - lo) mod t in [0, t), as an unevaluated sum. q - lo isn't rounded; its two parts are reduced by exact remainders.
fn phase(q: f64, lo: f64, t: f64) -> (f64, f64) {
    let (p, e) = if (q - lo).is_finite() {
        let (s, e) = two_sum(q, -lo);
        (s % t, e % t)
    } else {
        // (halves: exact, these numbers are far from the subnormal ones)
        let (s, e) = two_sum(0.5 * q, -0.5 * lo);
        (2.0 * (s % (0.5 * t)), 2.0 * (e % (0.5 * t)))
    };
    let (mut p, mut e) = two_sum(p, e);
    for _ in 0..2 {
        let by = if p < 0.0 { t } else if p > t || (p == t && e >= 0.0) { -t } else { break };
        let (u, v) = two_sum(p, by);
        (p, e) = two_sum(u, v + e);
    }
    (p, e)
}

/// lo + p.
fn place(lo: f64, p: (f64, f64)) -> (f64, f64) {
    let (u, v) = two_sum(lo, p.0);
    two_sum(u, v + p.1)
}

/// q moved by a multiple of the period hi-lo (as rounded) into [lo, hi), rounded once. NaN if q isn't finite.
pub(crate) fn wrap(q: f64, lo: f64, hi: f64) -> f64 {
    if !q.is_finite() {
        return f64::NAN;
    }
    let v = place(lo, phase(q, lo, hi - lo)).0;
    if v >= hi { lo } else { v }
}
