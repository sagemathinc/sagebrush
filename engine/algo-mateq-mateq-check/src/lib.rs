//! An independent check of solutions of matrix equations. It shares no code with `mateq` and uses no other crate:
//! every number is a complex pair of double-doubles (Dekker's product by Veltkamp's splitting, no fused
//! multiply-add), every product is a plain triple loop.
//!
//! * [`linear`]: the relative residual of A X + X B = C or A X B - X + C = 0.
//! * [`riccati`]: X exactly Hermitian, the relative residual of CARE or DARE, the gain, and the stability of
//!   the closed loop F, tested by repeated squaring: rho(F) < 1 if some computed power has norm below 1/2. In
//!   continuous time F is replaced by its Cayley transform (I + h F)(I - h F)^-1.
//!
//! The inputs are plain slices, column-major; `Num` is implemented for f64 and for (f64, f64).

/// An unevaluated sum hi + lo.
#[derive(Clone, Copy, Debug, Default, PartialEq)]
struct Dd(f64, f64);

fn quick(a: f64, b: f64) -> Dd {
    let s = a + b;
    Dd(s, b - (s - a))
}
// (Dekker 1971, section 8: `add2` with a two-sum without comparison, `mul12`, `mul2`; `over` is long division)
impl Dd {
    fn plus(self, o: Dd) -> Dd {
        let s = self.0 + o.0;
        let t = s - self.0;
        let e = (self.0 - (s - t)) + (o.0 - t);
        quick(s, e + self.1 + o.1)
    }
    fn neg(self) -> Dd {
        Dd(-self.0, -self.1)
    }
    fn times(self, o: Dd) -> Dd {
        let half = |x: f64| {
            let c = 134217729.0 * x;
            let h = c - (c - x);
            (h, x - h)
        };
        let p = self.0 * o.0;
        let ((ah, al), (bh, bl)) = (half(self.0), half(o.0));
        let e = ((ah * bh - p) + ah * bl + al * bh) + al * bl;
        quick(p, e + self.0 * o.1 + self.1 * o.0)
    }
    fn over(self, o: Dd) -> Dd {
        let q = self.0 / o.0;
        let r = self.plus(o.times(Dd(-q, 0.0)));
        let q2 = r.0 / o.0;
        let r = r.plus(o.times(Dd(-q2, 0.0)));
        quick(q, q2).plus(Dd(r.0 / o.0, 0.0))
    }
}

#[derive(Clone, Copy, Debug, Default, PartialEq)]
struct Z(Dd, Dd);
impl Z {
    const ONE: Z = Z(Dd(1.0, 0.0), Dd(0.0, 0.0));
    fn plus(self, o: Z) -> Z {
        Z(self.0.plus(o.0), self.1.plus(o.1))
    }
    fn neg(self) -> Z {
        Z(self.0.neg(), self.1.neg())
    }
    fn times(self, o: Z) -> Z {
        if self.1 == Dd::default() && o.1 == Dd::default() {
            return Z(self.0.times(o.0), Dd::default());
        }
        Z(self.0.times(o.0).plus(self.1.times(o.1).neg()), self.0.times(o.1).plus(self.1.times(o.0)))
    }
    fn conj(self) -> Z {
        Z(self.0, self.1.neg())
    }
    fn size(self) -> f64 {
        self.0 .0.hypot(self.1 .0)
    }
    fn over(self, o: Z) -> Z {
        let d = o.0.times(o.0).plus(o.1.times(o.1));
        let p = self.times(o.conj());
        Z(p.0.over(d), p.1.over(d))
    }
}

/// An entry: f64, or a complex number as (re, im).
pub trait Num: Copy {
    fn parts(self) -> (f64, f64);
}
impl Num for f64 {
    fn parts(self) -> (f64, f64) {
        (self, 0.0)
    }
}
impl Num for (f64, f64) {
    fn parts(self) -> (f64, f64) {
        self
    }
}

/// floor(log2 |x|) of the largest entry; None for a zero matrix.
fn exponent(a: &Mat) -> Option<i32> {
    let top = a.a.iter().fold(0.0f64, |m, x| m.max(x.0 .0.abs()).max(x.1 .0.abs()));
    if top == 0.0 {
        return None;
    }
    let mut e = 0;
    let mut t = top;
    while t < f64::MIN_POSITIVE {
        t *= 2.0;
        e -= 1;
    }
    Some(e + ((t.to_bits() >> 52) & 0x7ff) as i32 - 1023)
}

/// x 2^e, in steps that neither overflow nor underflow before the result does.
fn shift(mut x: f64, mut e: i32) -> f64 {
    e = e.clamp(-5000, 5000);
    while e != 0 {
        let s = e.clamp(-500, 500);
        x *= 2f64.powi(s);
        e -= s;
    }
    x
}

/// A dense matrix.
#[derive(Clone, Debug)]
struct Mat {
    m: usize,
    n: usize,
    a: Vec<Z>,
}
impl Mat {
    fn new<T: Num>(name: &str, a: &[T], m: usize, n: usize) -> Result<Mat, String> {
        if m.checked_mul(n) != Some(a.len()) {
            return Err(format!("{name} has {} entries, not {m} x {n}", a.len()));
        }
        let mut v = Vec::with_capacity(a.len());
        for x in a {
            let (re, im) = x.parts();
            if !(re.is_finite() && im.is_finite()) {
                return Err(format!("{name} has a NaN or an infinity"));
            }
            v.push(Z(Dd(re, 0.0), Dd(im, 0.0)));
        }
        Ok(Mat { m, n, a: v })
    }
    fn eye(n: usize) -> Mat {
        let mut a = vec![Z::default(); n * n];
        for i in 0..n {
            a[i + i * n] = Z::ONE;
        }
        Mat { m: n, n, a }
    }
    fn h(&self) -> Mat {
        let mut a = Vec::with_capacity(self.a.len());
        for i in 0..self.m {
            for j in 0..self.n {
                a.push(self.a[i + j * self.m].conj());
            }
        }
        Mat { m: self.n, n: self.m, a }
    }
    fn mul(&self, b: &Mat) -> Mat {
        let mut c = vec![Z::default(); self.m * b.n];
        for j in 0..b.n {
            for k in 0..self.n {
                let s = b.a[k + j * b.m];
                if s != Z::default() {
                    for i in 0..self.m {
                        let p = self.a[i + k * self.m].times(s);
                        c[i + j * self.m] = c[i + j * self.m].plus(p);
                    }
                }
            }
        }
        Mat { m: self.m, n: b.n, a: c }
    }
    /// self + s B for s = 1 or -1
    fn add(&self, s: f64, b: &Mat) -> Mat {
        let a = self.a.iter().zip(&b.a).map(|(x, y)| x.plus(if s < 0.0 { y.neg() } else { *y })).collect();
        Mat { m: self.m, n: self.n, a }
    }
    fn times(&self, s: f64) -> Mat {
        let s = Z(Dd(s, 0.0), Dd::default());
        Mat { m: self.m, n: self.n, a: self.a.iter().map(|x| x.times(s)).collect() }
    }
    /// 2^e times the matrix.
    fn shifted(&self, e: i32) -> Mat {
        let f = |d: Dd| Dd(shift(d.0, e), shift(d.1, e));
        Mat { m: self.m, n: self.n, a: self.a.iter().map(|z| Z(f(z.0), f(z.1))).collect() }
    }
    /// 2^e times the matrix as read from the input, or an error if an entry does not survive it exactly.
    fn exactly(&self, name: &str, e: i32) -> Result<Mat, String> {
        let b = self.shifted(e);
        if b.shifted(-e).a == self.a && b.a.iter().all(|z| z.size().is_finite()) {
            Ok(b)
        } else {
            Err(format!("the entries of {name} are too far apart in size for this checker"))
        }
    }
    /// The matrix of the moduli, rounded to f64.
    fn moduli(&self) -> Mat {
        Mat { m: self.m, n: self.n, a: self.a.iter().map(|z| Z(Dd(z.size(), 0.0), Dd::default())).collect() }
    }
    /// 1 for each entry that is not 0.
    fn pattern(&self) -> Mat {
        Mat { m: self.m, n: self.n, a: self.a.iter().map(|z| if *z == Z::default() { *z } else { Z::ONE }).collect() }
    }
    fn is_zero(&self) -> bool {
        self.a.iter().all(|z| *z == Z::default())
    }
    /// The Frobenius norm (of the leading parts), scaled.
    fn norm(&self) -> f64 {
        let top = self.a.iter().fold(0.0f64, |m, x| if x.size() >= 0.0 { m.max(x.size()) } else { f64::NAN });
        if !(top > 0.0 && top.is_finite()) {
            return if self.a.iter().all(|x| x.size() == 0.0) { 0.0 } else { f64::INFINITY };
        }
        self.a.iter().map(|x| (x.size() / top).powi(2)).sum::<f64>().sqrt() * top
    }
    /// self^-1 B by Gaussian elimination with partial pivoting, one step of refinement.
    fn solve(&self, name: &str, b: &Mat) -> Result<Mat, String> {
        let x = self.eliminate(name, b)?;
        let r = b.add(-1.0, &self.mul(&x));
        Ok(x.add(1.0, &self.eliminate(name, &r)?))
    }
    /// Adapted from dgetf2.f and dgetrs.f, LAPACK 3.12.0.
    fn eliminate(&self, name: &str, b: &Mat) -> Result<Mat, String> {
        let n = self.n;
        let (mut a, mut x) = (self.a.clone(), b.a.clone());
        for k in 0..n {
            let p = (k..n).fold(k, |p, i| if a[i + k * n].size() > a[p + k * n].size() { i } else { p });
            let d = a[p + k * n];
            if !(d.size() > 0.0) {
                return Err(format!("{name} is singular"));
            }
            for j in 0..n {
                a.swap(k + j * n, p + j * n);
            }
            for j in 0..b.n {
                x.swap(k + j * n, p + j * n);
            }
            for i in k + 1..n {
                let f = a[i + k * n].over(d).neg();
                if f != Z::default() {
                    for j in k + 1..n {
                        a[i + j * n] = a[i + j * n].plus(f.times(a[k + j * n]));
                    }
                    for j in 0..b.n {
                        x[i + j * n] = x[i + j * n].plus(f.times(x[k + j * n]));
                    }
                }
            }
        }
        for j in 0..b.n {
            for k in (0..n).rev() {
                let v = x[k + j * n].over(a[k + k * n]);
                x[k + j * n] = v;
                for i in 0..k {
                    x[i + j * n] = x[i + j * n].plus(a[i + k * n].times(v).neg());
                }
            }
        }
        Ok(Mat { m: n, n: b.n, a: x })
    }
}

/// A X + X B = C, or A X B - X + C = 0.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Eq {
    Sylvester,
    Stein,
}

/// A^H, for the Lyapunov equations.
pub fn adjoint<T: Num>(a: &[T], n: usize, conj: impl Fn(T) -> T) -> Vec<T> {
    (0..n * n).map(|p| conj(a[p / n + (p % n) * n])).collect()
}

fn is_hermitian(x: &Mat) -> bool {
    (0..x.n).all(|j| (0..=j).all(|i| x.a[i + j * x.m] == x.a[j + i * x.m].conj()))
}

/// The residual over || |A| |X| || + || |X| |B| || + ||C||, or || |A| |X| |B| || + ||X|| + ||C||. Refused above `tol`. With
/// `hermitian`, X must be exactly Hermitian.
#[allow(clippy::too_many_arguments)]
pub fn linear<T: Num>(eq: Eq, a: &[T], m: usize, b: &[T], n: usize, c: &[T], x: &[T], hermitian: bool, tol: f64) -> Result<f64, String> {
    let (a, b, c, x) = (Mat::new("A", a, m, m)?, Mat::new("B", b, n, n)?, Mat::new("C", c, m, n)?, Mat::new("X", x, m, n)?);
    if hermitian && !(m == n && is_hermitian(&x)) {
        return Err("X is not Hermitian".into());
    }
    // each matrix is divided by a power of 2 near its largest entry, so that no product over- or underflows where it
    // counts; the three terms and their sizes are then brought to the largest of their exponents
    const NONE: i32 = -1_000_000;
    let unit = |a: &Mat| exponent(a).map_or((a.clone(), NONE), |e| (a.shifted(-e), e));
    let ((a, ea), (b, eb), (c, ec), (x, ex)) = (unit(&a), unit(&b), unit(&c), unit(&x));
    let ax = a.mul(&x);
    // (the sizes from the moduli: |A| |X| is small where a large part of A meets only zeros of X)
    let axm = a.moduli().mul(&x.moduli());
    let (t1, e1, s1, t2, e2, s2, sign) = match eq {
        Eq::Sylvester => (ax, ea + ex, axm, x.mul(&b), eb + ex, x.moduli().mul(&b.moduli()), -1.0),
        Eq::Stein => (ax.mul(&b), ea + eb + ex, axm.mul(&b.moduli()), x.times(-1.0), ex, x.clone(), 1.0),
    };
    let top = e1.max(e2).max(ec);
    if top <= NONE / 2 {
        return Ok(0.0); // (all three terms are 0)
    }
    let r = t1.shifted(e1 - top).add(1.0, &t2.shifted(e2 - top)).add(sign, &c.shifted(ec - top));
    // (all factors are now below 2 in modulus: what has underflowed, in a factor or a product, is about 2^-1074 for each)
    verdict(r.norm(), shift(s1.norm(), e1 - top) + shift(s2.norm(), e2 - top) + shift(c.norm(), ec - top), LOST, tol)
}

/// A sum of terms must be larger than this (times the size of the other factors) to be judged. What underflow takes from
/// a term is of the order of 2^-1074 = 5e-324, times those factors and the number of operations.
const LOST: f64 = 1e-280;

/// r / size, refused above `tol`, and if the size is below `floor` or not a number: then too much of the terms may have
/// been lost by underflow, and nothing was seen.
fn verdict(r: f64, size: f64, floor: f64, tol: f64) -> Result<f64, String> {
    if !(size > floor && size < f64::INFINITY && r < f64::INFINITY) {
        return Err(format!("the terms of the equation are out of range (residual {r:e}, size {size:e})"));
    }
    let rel = r / size;
    if rel <= tol {
        Ok(rel)
    } else {
        Err(format!("relative residual {rel:e} above {tol:e}"))
    }
}

/// The data of a Riccati equation and the output to check.
#[derive(Clone, Copy, Debug)]
pub struct Case<'a, T> {
    pub discrete: bool,
    pub n: usize,
    pub m: usize,
    pub a: &'a [T],
    pub b: &'a [T],
    pub q: &'a [T],
    pub r: &'a [T],
    pub e: Option<&'a [T]>,
    pub s: Option<&'a [T]>,
    pub x: &'a [T],
    pub k: &'a [T],
}

/// What was measured.
#[derive(Clone, Copy, Debug)]
pub struct Report {
    /// ||residual||_F over the sum of the norms of the terms
    pub residual: f64,
    /// ||K - K_X||_F / ||K_X||_F, K_X the gain belonging to X
    pub gain: f64,
    /// the number of squarings after which the power of F was below 1/2
    pub squarings: usize,
}

/// At most this many squarings: a spectral radius above about 1 - 2^-60 is refused.
const MAX_SQUARINGS: usize = 60;

/// The rounding error allowed for each double-double operation (theirs are a few units of 2^-104).
const U2: f64 = 1.0 / (1u128 << 98) as f64;

/// Checks X and K; `tol` bounds the residual and `gain_tol` the gain. The equation is first scaled by powers of 2;
/// entries that would lose digits by underflow are an error, as is a gain that underflowed in K, and terms or a gain
/// so small that underflow could hide an error in them.
pub fn riccati<T: Num>(c: &Case<T>, tol: f64, gain_tol: f64) -> Result<Report, String> {
    let (n, m) = (c.n, c.m);
    let (a, b, q, r) = (Mat::new("A", c.a, n, n)?, Mat::new("B", c.b, n, m)?, Mat::new("Q", c.q, n, n)?, Mat::new("R", c.r, m, m)?);
    let (x, k) = (Mat::new("X", c.x, n, n)?, Mat::new("K", c.k, m, n)?);
    let e = c.e.map_or(Ok(Mat::eye(n)), |e| Mat::new("E", e, n, n))?;
    let s = c.s.map_or(Ok(Mat { m: n, n: m, a: vec![Z::default(); n * m] }), |s| Mat::new("S", s, n, m))?;
    if !is_hermitian(&x) {
        return Err("X is not Hermitian".into());
    }
    if n == 0 {
        return Ok(Report { residual: 0.0, gain: 0.0, squarings: 0 });
    }
    // Coordinates in which X, E and the larger of R and B^H X B have entries near 1: X = 4^d X', E' = 2^(d + c) E,
    // A' = 2^(d + c) A, B' = 2^(d + u) B, Q' = 4^c Q, R' = 4^u R, S' = 2^(c + u) S, K = 2^(u - c) K'
    let d = exponent(&x).map_or(0, |v| v.div_euclid(2));
    let ec = -d - exponent(&e).unwrap_or(0);
    let u = match (exponent(&r), exponent(&b)) {
        (Some(r), Some(b)) if c.discrete => (-r.div_euclid(2)).min(-b - d),
        (Some(r), _) => -r.div_euclid(2),
        (None, b) => -d - b.unwrap_or(0),
    };
    let (x, e, a, b) = (x.exactly("X", -2 * d)?, e.exactly("E", d + ec)?, a.exactly("A", d + ec)?, b.exactly("B", d + u)?);
    let (q, r, s, k) = (q.exactly("Q", 2 * ec)?, r.exactly("R", 2 * u)?, s.exactly("S", ec + u)?, k.exactly("K", ec - u)?);
    let trivial = x.is_zero() && q.is_zero() && s.is_zero();
    // (Q and R may be Hermitian up to rounding only: their Hermitian parts count)
    let (q, r) = (q.add(1.0, &q.h()).times(0.5), r.add(1.0, &r.h()).times(0.5));
    let (xa, xe, xb) = (x.mul(&a), x.mul(&e), x.mul(&b));
    let big_n = b.h().mul(if c.discrete { &xa } else { &xe }).add(1.0, &s.h());
    let rh = if c.discrete { r.add(1.0, &b.h().mul(&xb)) } else { r.clone() };
    let kx = rh.solve("R or R + B^H X B", &big_n)?;
    let last = big_n.h().mul(&kx);
    let (res, size) = if c.discrete {
        let (t1, t2) = (a.h().mul(&xa), e.h().mul(&xe));
        (t1.add(-1.0, &t2).add(-1.0, &last).add(1.0, &q), t1.norm() + t2.norm() + last.norm() + q.norm())
    } else {
        let t = a.h().mul(&xe);
        (t.add(1.0, &t.h()).add(-1.0, &last).add(1.0, &q), 2.0 * t.norm() + last.norm() + q.norm())
    };
    // (terms this small would be judged by what is left of them after underflow; the products have up to two factors
    // that are not near 1)
    let nk = kx.norm();
    let big = a.norm().max(b.norm()).max(nk).max(1.0);
    let floor = LOST * big * big;
    let residual = if trivial { 0.0 } else { verdict(res.norm(), size, floor, tol)? };
    // the same for the gain, unless B^H X A + S^H (or B^H X E + S^H) has only products with a factor 0
    let none = s.is_zero() && b.pattern().h().mul(&x.pattern()).mul(&if c.discrete { a.pattern() } else { e.pattern() }).is_zero();
    let gain = if none && k.is_zero() { 0.0 } else { k.add(-1.0, &kx).norm() / nk };
    if !none && !(nk > floor) {
        return Err(format!("the gain is out of range for this checker (size {nk:e})"));
    }
    if !(gain <= gain_tol) {
        return Err(format!("the gain differs from that of X by {gain:e}"));
    }
    // F^H = E^-H (A - B K_X)^H has the eigenvalues of the closed loop, conjugated
    let closed = a.add(-1.0, &b.mul(&kx));
    let f = e.h().solve("E", &closed.h())?;
    // A - B K_X can cancel to less than the rounding errors, so these are estimated, entry by entry: U2 times the moduli
    // of all products, through R^^-1 and E^-1
    let (ri, ei) = (rh.solve("R or R + B^H X B", &Mat::eye(m))?.moduli(), e.solve("E", &Mat::eye(n))?.moduli());
    let (am, bm, xm, km) = (a.moduli(), b.moduli(), x.moduli(), kx.moduli());
    let nm = bm.h().mul(&xm).mul(&if c.discrete { am.clone() } else { e.moduli() }).add(1.0, &s.h().moduli());
    let rm = if c.discrete { r.moduli().add(1.0, &bm.h().mul(&xm).mul(&bm)) } else { r.moduli() };
    let dk = ri.mul(&nm.add(1.0, &rm.mul(&km)));
    let dc = am.add(1.0, &bm.mul(&km.add(1.0, &dk)));
    let df = dc.add(1.0, &closed.moduli().mul(&ei).mul(&e.moduli())).mul(&ei).norm() * U2 * (n + m + 8) as f64;
    // p, and a bound of its error: for the Cayley transform p of g it is 2 (I - g)^-1 dg (I - g)^-1, (I - g)^-1 = (I + p) / 2
    let (mut p, mut unsure) = if c.discrete {
        (f, df)
    } else {
        let size = f.norm().max(f64::MIN_POSITIVE);
        let g = f.times(1.0 / size);
        let id = Mat::eye(n);
        let p = id.add(-1.0, &g).solve("I - h F (an eigenvalue in the right half-plane)", &id.add(1.0, &g))?;
        let w = 1.0 + p.norm();
        (p, w * w * df / size)
    };
    for squarings in 0..=MAX_SQUARINGS {
        let nrm = p.norm();
        if nrm < 0.5 {
            if !(unsure <= 0.5) {
                return Err("the closed loop is lost in the rounding errors of this checker".into());
            }
            return Ok(Report { residual, gain, squarings });
        }
        // (p + dp)^2 - p^2 = p dp + dp p + dp^2, and the rounding errors of p^2
        unsure = (2.0 * nrm + unsure) * unsure + (n + 4) as f64 * U2 * nrm * nrm;
        if !(nrm < 1e140) {
            break;
        }
        p = p.mul(&p);
    }
    Err("the closed loop is not stable, or too near the boundary".into())
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn double_double_arithmetic() {
        let third = Dd(1.0, 0.0).over(Dd(3.0, 0.0));
        let one = third.times(Dd(3.0, 0.0)).plus(Dd(-1.0, 0.0));
        assert!(one.0.abs() < 1e-31);
        // (2^53 + 1)^2 = 2^106 + 2^54 + 1
        let a = Dd(9007199254740992.0, 1.0);
        let d = a.times(a).plus(Dd(-(2f64.powi(106)), 0.0)).plus(Dd(-(2f64.powi(54)), 0.0));
        assert_eq!(d.0, 0.0, "the lowest bit is below 2^-105 relative");
    }
}
