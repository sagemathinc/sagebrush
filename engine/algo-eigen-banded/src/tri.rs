//! Tridiagonal systems.
//! `TriLu` and `batch_solve` are adapted from LAPACK 3.2 dgttrf.f and dgtts2.f, `SpdTri` from LAPACK 3.3.1 dpttrf.f.
use crate::chol::sum2;
use crate::error::*;
use crate::num::{columns, frexp, inv_pow2, ldexp, scaling, two_sum, Det, Factor, LinOp, Trans};

/// Order n = d.len(); dl[i] = A[i+1, i], du[i] = A[i, i+1].
#[derive(Debug, Clone, PartialEq)]
pub struct Tridiag {
    dl: Vec<f64>,
    d: Vec<f64>,
    du: Vec<f64>,
}

impl Tridiag {
    pub fn new(dl: Vec<f64>, d: Vec<f64>, du: Vec<f64>) -> Result<Tridiag> {
        let k = d.len().saturating_sub(1);
        if dl.len() != k || du.len() != k {
            return Err(Error::Shape("the off-diagonals must have n - 1 entries"));
        }
        if d.len() > MAX_ELEMENTS {
            return Err(Error::TooLarge);
        }
        all_finite(&dl)?;
        all_finite(&d)?;
        all_finite(&du)?;
        Ok(Tridiag { dl, d, du })
    }
    /// Symmetric: both off-diagonals are e.
    pub fn symmetric(d: Vec<f64>, e: Vec<f64>) -> Result<Tridiag> {
        let e2 = copied(&e)?;
        Tridiag::new(e, d, e2)
    }
    pub fn order(&self) -> usize {
        self.d.len()
    }
    /// (dl, d, du)
    pub fn diagonals(&self) -> (&[f64], &[f64], &[f64]) {
        (&self.dl, &self.d, &self.du)
    }
}

impl LinOp for Tridiag {
    fn order(&self) -> usize {
        self.d.len()
    }
    fn entries(&self, f: &mut dyn FnMut(usize, usize, f64), stop: &mut dyn FnMut(usize) -> Result<()>) -> Result<()> {
        for i in 0..self.d.len() {
            stop(3)?;
            if i > 0 {
                f(i, i - 1, self.dl[i - 1]);
            }
            f(i, i, self.d[i]);
            if i < self.du.len() {
                f(i, i + 1, self.du[i]);
            }
        }
        Ok(())
    }
}

/// PA = LU with partial pivoting.
#[derive(Debug, Clone)]
pub struct TriLu {
    dl: Vec<f64>,
    d: Vec<f64>,
    du: Vec<f64>,
    du2: Vec<f64>,
    swap: Vec<bool>,
}

impl TriLu {
    /// Takes the matrix over, so that 10^8 rows need no second copy; clone it for refinement.
    pub fn new(a: Tridiag, cancel: Cancel) -> Result<TriLu> {
        let Tridiag { mut dl, mut d, mut du } = a;
        let n = d.len();
        let mut du2 = zeros(n.saturating_sub(2))?;
        let mut swap = filled(n.saturating_sub(1), false)?;
        let mut t = Ticker::new(cancel);
        for i in 0..n {
            t.tick(1)?;
            if i + 1 == n {
                if d[i] == 0.0 {
                    return Err(zero_pivot(&d, i));
                }
                break;
            }
            if d[i].abs() >= dl[i].abs() {
                if d[i] == 0.0 {
                    return Err(zero_pivot(&d, i));
                }
                let l = dl[i] / d[i];
                dl[i] = l;
                d[i + 1] -= l * du[i];
            } else {
                let l = d[i] / dl[i];
                d[i] = dl[i];
                dl[i] = l;
                let c = du[i];
                du[i] = d[i + 1];
                d[i + 1] = c - l * d[i + 1];
                if i + 2 < n {
                    du2[i] = du[i + 1];
                    du[i + 1] = -l * du[i + 1];
                }
                swap[i] = true;
            }
        }
        for v in [&dl, &d, &du] {
            fits(v)?;
        }
        Ok(TriLu { dl, d, du, du2, swap })
    }

    pub fn det(&self) -> Det {
        let mut r = Det::one();
        self.d.iter().for_each(|v| r.mul(*v));
        if self.swap.iter().filter(|s| **s).count() % 2 == 1 {
            r.negate();
        }
        r
    }
}

impl Factor for TriLu {
    fn order(&self) -> usize {
        self.d.len()
    }
    fn solve(&self, b: &mut [f64], trans: Trans, cancel: Cancel) -> Result<()> {
        let n = self.d.len();
        columns(n, b)?;
        all_finite(b)?;
        let (dl, d, du, du2) = (&self.dl, &self.d, &self.du, &self.du2);
        let mut t = Ticker::new(cancel);
        for x in b.chunks_exact_mut(n.max(1)) {
            match trans {
                Trans::No => {
                    for i in 0..n - 1 {
                        t.tick(1)?;
                        if self.swap[i] {
                            x.swap(i, i + 1);
                        }
                        x[i + 1] -= dl[i] * x[i];
                    }
                    x[n - 1] /= d[n - 1];
                    if n > 1 {
                        x[n - 2] = (x[n - 2] - du[n - 2] * x[n - 1]) / d[n - 2];
                    }
                    for i in (0..n.saturating_sub(2)).rev() {
                        t.tick(1)?;
                        x[i] = (x[i] - du[i] * x[i + 1] - du2[i] * x[i + 2]) / d[i];
                    }
                }
                Trans::Yes => {
                    x[0] /= d[0];
                    if n > 1 {
                        x[1] = (x[1] - du[0] * x[0]) / d[1];
                    }
                    for i in 2..n {
                        t.tick(1)?;
                        x[i] = (x[i] - du[i - 1] * x[i - 1] - du2[i - 2] * x[i - 2]) / d[i];
                    }
                    for i in (0..n - 1).rev() {
                        t.tick(1)?;
                        x[i] -= dl[i] * x[i + 1];
                        if self.swap[i] {
                            x.swap(i, i + 1);
                        }
                    }
                }
            }
        }
        fits(b)
    }
}

/// Why elimination without pivoting is safe.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Evidence {
    DominantByRows,
    DominantByColumns,
    /// Symmetric with positive computed pivots.
    PositiveDefinite,
}

/// |d| >= |a| + |c|, decided exactly.
fn dominates(d: f64, a: f64, c: f64) -> bool {
    let (s, e) = two_sum(a.abs(), c.abs());
    d.abs() > s || (d.abs() == s && e <= 0.0)
}

fn dominance(a: &Tridiag, t: &mut Ticker) -> Result<std::result::Result<Evidence, usize>> {
    let n = a.d.len();
    let first = |lower: &[f64], upper: &[f64], t: &mut Ticker| -> Result<Option<usize>> {
        for i in 0..n {
            t.tick(1)?;
            let l = if i > 0 { lower[i - 1] } else { 0.0 };
            let u = if i + 1 < n { upper[i] } else { 0.0 };
            if !dominates(a.d[i], l, u) {
                return Ok(Some(i));
            }
        }
        Ok(None)
    };
    let Some(row) = first(&a.dl, &a.du, t)? else { return Ok(Ok(Evidence::DominantByRows)) };
    Ok(match first(&a.du, &a.dl, t)? {
        None => Ok(Evidence::DominantByColumns),
        Some(_) => Err(row),
    })
}

/// The Thomas algorithm: LU without pivoting, only for matrices where that is stable. A dominant matrix can still be singular to
/// rounding level; then the solution is huge and only `rcond` tells.
#[derive(Debug, Clone)]
pub struct Thomas {
    l: Vec<f64>,
    u: Vec<f64>,
    du: Vec<f64>,
    evidence: Evidence,
}

impl Thomas {
    pub fn new(a: Tridiag, cancel: Cancel) -> Result<Thomas> {
        let mut t = Ticker::new(cancel);
        let ev = dominance(&a, &mut t)?;
        if let Err(row) = ev {
            if a.dl != a.du {
                return Err(Error::NotDominant { row });
            }
        }
        let Tridiag { dl: mut l, d: mut u, du } = a;
        for i in 0..u.len() {
            t.tick(1)?;
            match ev {
                Err(row) if !(u[i] > 0.0) => return Err(Error::NotDominant { row }),
                Ok(_) if u[i] == 0.0 => return Err(Error::ZeroPivot { index: i }),
                _ => {}
            }
            if i < l.len() {
                l[i] /= u[i];
                if !l[i].is_finite() {
                    return Err(Error::Overflow);
                }
                u[i + 1] -= l[i] * du[i];
            }
        }
        fits(&l)?;
        fits(&u)?;
        Ok(Thomas { l, u, du, evidence: ev.unwrap_or(Evidence::PositiveDefinite) })
    }
    pub fn evidence(&self) -> Evidence {
        self.evidence
    }
}

impl Factor for Thomas {
    fn order(&self) -> usize {
        self.u.len()
    }
    fn solve(&self, b: &mut [f64], trans: Trans, cancel: Cancel) -> Result<()> {
        let n = self.u.len();
        columns(n, b)?;
        all_finite(b)?;
        let mut t = Ticker::new(cancel);
        for x in b.chunks_exact_mut(n.max(1)) {
            if trans == Trans::No {
                for i in 1..n {
                    t.tick(1)?;
                    x[i] -= self.l[i - 1] * x[i - 1];
                }
                x[n - 1] /= self.u[n - 1];
                for i in (0..n - 1).rev() {
                    t.tick(1)?;
                    x[i] = (x[i] - self.du[i] * x[i + 1]) / self.u[i];
                }
            } else {
                x[0] /= self.u[0];
                for i in 1..n {
                    t.tick(1)?;
                    x[i] = (x[i] - self.du[i - 1] * x[i - 1]) / self.u[i];
                }
                for i in (0..n - 1).rev() {
                    t.tick(1)?;
                    x[i] -= self.l[i] * x[i + 1];
                }
            }
        }
        fits(b)
    }
}

/// a, b, c constant below, on and above the diagonal; the pivots are kept until they repeat.
#[derive(Debug, Clone)]
pub struct ToeplitzTri {
    n: usize,
    a: f64,
    c: f64,
    u: Vec<f64>,
}

impl ToeplitzTri {
    pub fn new(n: usize, a: f64, b: f64, c: f64, cancel: Cancel) -> Result<ToeplitzTri> {
        if n > MAX_ELEMENTS {
            return Err(Error::TooLarge);
        }
        all_finite(&[a, b, c])?;
        let mut t = Ticker::new(cancel);
        // three rows show every kind of row and column there is
        let m = n.min(3);
        let k = m.saturating_sub(1);
        let small = Tridiag::new(filled(k, a)?, filled(m, b)?, filled(k, c)?)?;
        if let Err(row) = dominance(&small, &mut t)? {
            return Err(Error::NotDominant { row });
        }
        let mut u: Vec<f64> = Vec::new();
        for i in 0..n {
            t.tick(1)?;
            let v = if i == 0 { b } else { b - a / u[i - 1] * c };
            if v == 0.0 {
                return Err(Error::ZeroPivot { index: i });
            }
            if !v.is_finite() {
                return Err(Error::Overflow);
            }
            if i > 0 && v == u[i - 1] {
                break;
            }
            u.try_reserve(1).map_err(|_| Error::TooLarge)?;
            u.push(v);
        }
        Ok(ToeplitzTri { n, a, c, u })
    }
    /// How many different pivots are stored.
    pub fn stored(&self) -> usize {
        self.u.len()
    }
    #[inline]
    fn pivot(&self, i: usize) -> f64 {
        self.u[i.min(self.u.len() - 1)]
    }
}

impl Factor for ToeplitzTri {
    fn order(&self) -> usize {
        self.n
    }
    fn solve(&self, b: &mut [f64], trans: Trans, cancel: Cancel) -> Result<()> {
        let n = self.n;
        columns(n, b)?;
        all_finite(b)?;
        let mut t = Ticker::new(cancel);
        for x in b.chunks_exact_mut(n.max(1)) {
            if trans == Trans::No {
                for i in 1..n {
                    t.tick(1)?;
                    x[i] -= self.a / self.pivot(i - 1) * x[i - 1];
                }
                x[n - 1] /= self.pivot(n - 1);
                for i in (0..n - 1).rev() {
                    t.tick(1)?;
                    x[i] = (x[i] - self.c * x[i + 1]) / self.pivot(i);
                }
            } else {
                x[0] /= self.pivot(0);
                for i in 1..n {
                    t.tick(1)?;
                    x[i] = (x[i] - self.c * x[i - 1]) / self.pivot(i);
                }
                for i in (0..n - 1).rev() {
                    t.tick(1)?;
                    x[i] -= self.a / self.pivot(i) * x[i + 1];
                }
            }
        }
        fits(b)
    }
}

/// A = L D L' of a symmetric positive definite tridiagonal matrix (diagonal d, off-diagonal e).
#[derive(Debug, Clone)]
pub struct SpdTri {
    l: Vec<f64>,
    d: Vec<f64>,
}

impl SpdTri {
    pub fn new(mut d: Vec<f64>, mut e: Vec<f64>, cancel: Cancel) -> Result<SpdTri> {
        check_symmetric(&d, &e)?;
        let mut t = Ticker::new(cancel);
        for i in 0..d.len() {
            t.tick(1)?;
            if !(d[i] > 0.0) {
                return Err(Error::NotPositiveDefinite { index: i });
            }
            if i < e.len() {
                let v = e[i];
                e[i] = v / d[i];
                if !e[i].is_finite() {
                    // e[i] v may still be small: this says nothing about definiteness
                    return Err(Error::Overflow);
                }
                d[i + 1] -= e[i] * v;
            }
        }
        fits(&e)?;
        Ok(SpdTri { l: e, d })
    }
    /// The diagonal of D.
    pub fn pivots(&self) -> &[f64] {
        &self.d
    }
    /// ln det A.
    pub fn logdet(&self) -> f64 {
        let mut r = Det::one();
        self.d.iter().for_each(|v| r.mul(*v));
        r.ln_abs()
    }
}

fn check_symmetric(d: &[f64], e: &[f64]) -> Result<()> {
    if e.len() != d.len().saturating_sub(1) {
        return Err(Error::Shape("the off-diagonal must have n - 1 entries"));
    }
    if d.len() > MAX_ELEMENTS {
        return Err(Error::TooLarge);
    }
    all_finite(d)?;
    all_finite(e)
}

impl Factor for SpdTri {
    fn order(&self) -> usize {
        self.d.len()
    }
    /// A is symmetric: `trans` makes no difference.
    fn solve(&self, b: &mut [f64], _trans: Trans, cancel: Cancel) -> Result<()> {
        let n = self.d.len();
        columns(n, b)?;
        all_finite(b)?;
        let mut t = Ticker::new(cancel);
        for x in b.chunks_exact_mut(n.max(1)) {
            for i in 1..n {
                t.tick(1)?;
                x[i] -= self.l[i - 1] * x[i - 1];
            }
            x[n - 1] /= self.d[n - 1];
            for i in (0..n - 1).rev() {
                t.tick(1)?;
                x[i] = x[i] / self.d[i] - self.l[i] * x[i + 1];
            }
        }
        fits(b)
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Inertia {
    pub positive: usize,
    pub negative: usize,
}

/// A = L D L' of a symmetric tridiagonal matrix, D with blocks of order 1 and 2 (Higham, Algorithm 11.6).
#[derive(Debug, Clone)]
pub struct SymTriLdl {
    /// diagonal of D, and the off-diagonal entries of its 2x2 blocks
    d: Vec<f64>,
    e: Vec<f64>,
    /// 1x1 at i: l[i] = L[i+1, i]; 2x2 at i: l[i] = L[i+2, i], l[i+1] = L[i+2, i+1]
    l: Vec<f64>,
    /// a 2x2 block starts here
    two: Vec<bool>,
}

/// a/b, c/b and ac/b^2 - 1 for the block [a b; b c]. c/b can overflow, but ac/b^2 can't: the pivot test keeps it below 1.
#[inline]
fn block2(a: f64, b: f64, c: f64) -> (f64, f64, f64) {
    if a == 0.0 || c == 0.0 {
        return (a / b, c / b, -1.0);
    }
    let ((ma, ea), (mb, eb), (mc, ec)) = (frexp(a), frexp(b), frexp(c));
    (a / b, c / b, ldexp(ma * mc / (mb * mb), ea + ec - 2 * eb) - 1.0)
}

impl SymTriLdl {
    pub fn new(mut d: Vec<f64>, e: Vec<f64>, cancel: Cancel) -> Result<SymTriLdl> {
        check_symmetric(&d, &e)?;
        let n = d.len();
        let sigma = d.iter().chain(&e).fold(0.0f64, |m, v| m.max(v.abs()));
        let alpha = (5f64.sqrt() - 1.0) / 2.0;
        let mut l = zeros(e.len())?;
        let mut two = filled(n, false)?;
        let mut t = Ticker::new(cancel);
        let mut i = 0;
        while i < n {
            t.tick(1)?;
            let off = if i + 1 < n { e[i] } else { 0.0 };
            // sigma |d| >= alpha off^2, without squaring
            if off == 0.0 || (d[i] != 0.0 && (d[i] / off).abs() >= alpha * (off.abs() / sigma)) {
                if d[i] == 0.0 {
                    return Err(zero_pivot(&d, i));
                }
                if i + 1 < n {
                    l[i] = off / d[i];
                    d[i + 1] -= l[i] * off;
                }
                i += 1;
            } else {
                two[i] = true;
                if i + 2 < n {
                    let (p, _, den) = block2(d[i], off, d[i + 1]);
                    let g = e[i + 1];
                    let s = g / off / den;
                    l[i] = -s;
                    l[i + 1] = p * s;
                    d[i + 2] -= g * l[i + 1];
                }
                i += 2;
            }
        }
        fits(&d)?;
        fits(&l)?;
        Ok(SymTriLdl { d, e, l, two })
    }

    /// Numbers of positive and negative eigenvalues.
    pub fn inertia(&self) -> Inertia {
        let mut r = Inertia { positive: 0, negative: 0 };
        let mut i = 0;
        while i < self.d.len() {
            if self.two[i] {
                r.positive += 1;
                r.negative += 1;
                i += 2;
            } else {
                if self.d[i] > 0.0 {
                    r.positive += 1
                } else {
                    r.negative += 1
                }
                i += 1;
            }
        }
        r
    }

    pub fn det(&self) -> Det {
        let mut r = Det::one();
        let mut i = 0;
        while i < self.d.len() {
            if self.two[i] {
                r.mul(self.e[i]);
                r.mul(self.e[i]);
                r.mul(block2(self.d[i], self.e[i], self.d[i + 1]).2);
                i += 2;
            } else {
                r.mul(self.d[i]);
                i += 1;
            }
        }
        r
    }
}

impl Factor for SymTriLdl {
    fn order(&self) -> usize {
        self.d.len()
    }
    /// A is symmetric: `trans` makes no difference.
    fn solve(&self, b: &mut [f64], _trans: Trans, cancel: Cancel) -> Result<()> {
        let n = self.d.len();
        columns(n, b)?;
        all_finite(b)?;
        let mut t = Ticker::new(cancel);
        for x in b.chunks_exact_mut(n.max(1)) {
            let mut i = 0;
            while i < n {
                t.tick(1)?;
                if self.two[i] {
                    if i + 2 < n {
                        x[i + 2] -= self.l[i] * x[i] + self.l[i + 1] * x[i + 1];
                    }
                    let (p, q, den) = block2(self.d[i], self.e[i], self.d[i + 1]);
                    let (r, s) = (x[i] / self.e[i], x[i + 1] / self.e[i]);
                    x[i] = (q * r - s) / den;
                    x[i + 1] = (p * s - r) / den;
                    i += 2;
                } else {
                    if i + 1 < n {
                        x[i + 1] -= self.l[i] * x[i];
                    }
                    x[i] /= self.d[i];
                    i += 1;
                }
            }
            // backwards: a block ends at i - 1
            while i > 0 {
                t.tick(1)?;
                if i >= 2 && self.two[i - 2] {
                    if i < n {
                        x[i - 2] -= self.l[i - 2] * x[i];
                        x[i - 1] -= self.l[i - 1] * x[i];
                    }
                    i -= 2;
                } else {
                    if i < n {
                        x[i - 1] -= self.l[i - 1] * x[i];
                    }
                    i -= 1;
                }
            }
        }
        fits(b)
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum BatchStatus {
    Solved,
    ZeroPivot { index: usize },
    Overflow,
}

/// m tridiagonal systems of order n at once; entry i of system s is at i*m + s (d, b: n*m numbers, dl, du: (n-1)*m).
/// The diagonals are used as work space. A system that fails gets NaN.
pub fn batch_solve(
    n: usize,
    m: usize,
    dl: &mut [f64],
    d: &mut [f64],
    du: &mut [f64],
    b: &mut [f64],
    cancel: Cancel,
) -> Result<Vec<BatchStatus>> {
    let len = size(n, m)?;
    let off = size(n.saturating_sub(1), m)?;
    if d.len() != len || b.len() != len || dl.len() != off || du.len() != off {
        return Err(Error::Shape("the arrays must hold n*m, off-diagonals (n-1)*m numbers"));
    }
    for v in [&*dl, &*d, &*du, &*b] {
        all_finite(v)?;
    }
    let mut status = filled(m, BatchStatus::Solved)?;
    if n == 0 || m == 0 {
        return Ok(status);
    }
    let mut t = Ticker::new(cancel);
    for i in 0..n - 1 {
        t.tick(m)?;
        let last = i + 2 == n;
        let (d0, d1) = d[i * m..(i + 2) * m].split_at_mut(m);
        let (b0, b1) = b[i * m..(i + 2) * m].split_at_mut(m);
        let l0 = &mut dl[i * m..(i + 1) * m];
        let (u0, u1) = du[i * m..].split_at_mut(m);
        if last {
            for s in 0..m {
                let swap = !(d0[s].abs() >= l0[s].abs());
                let (p, q) = if swap { (l0[s], d0[s]) } else { (d0[s], l0[s]) };
                let l = q / p;
                let (u, v) = if swap { (d1[s], u0[s]) } else { (u0[s], d1[s]) };
                let (y, z) = if swap { (b1[s], b0[s]) } else { (b0[s], b1[s]) };
                d0[s] = p;
                u0[s] = u;
                d1[s] = v - l * u;
                b0[s] = y;
                b1[s] = z - l * y;
            }
        } else {
            let u1 = &mut u1[..m];
            for s in 0..m {
                let swap = !(d0[s].abs() >= l0[s].abs());
                let (p, q) = if swap { (l0[s], d0[s]) } else { (d0[s], l0[s]) };
                let l = q / p;
                let (u, v) = if swap { (d1[s], u0[s]) } else { (u0[s], d1[s]) };
                let (y, z) = if swap { (b1[s], b0[s]) } else { (b0[s], b1[s]) };
                let (w2, w1) = if swap { (u1[s], -l * u1[s]) } else { (0.0, u1[s]) };
                d0[s] = p;
                u0[s] = u;
                d1[s] = v - l * u;
                // the second superdiagonal takes the place of the subdiagonal
                l0[s] = w2;
                u1[s] = w1;
                b0[s] = y;
                b1[s] = z - l * y;
            }
        }
    }
    for s in 0..m {
        b[(n - 1) * m + s] /= d[(n - 1) * m + s];
    }
    for i in (0..n - 1).rev() {
        t.tick(m)?;
        let (x0, rest) = b[i * m..].split_at_mut(m);
        let (dd, uu, ll) = (&d[i * m..][..m], &du[i * m..][..m], &dl[i * m..][..m]);
        if i + 2 == n {
            for s in 0..m {
                x0[s] = (x0[s] - uu[s] * rest[s]) / dd[s];
            }
        } else {
            let (x1, x2) = rest[..2 * m].split_at(m);
            for s in 0..m {
                x0[s] = (x0[s] - uu[s] * x1[s] - ll[s] * x2[s]) / dd[s];
            }
        }
    }
    // failed systems: the first zero pivot, or an infinity or NaN anywhere
    let mut bad = filled(m, false)?;
    for i in 0..n {
        t.tick(m)?;
        for s in 0..m {
            bad[s] |= !b[i * m + s].is_finite() || !d[i * m + s].is_finite() || d[i * m + s] == 0.0;
        }
    }
    for s in (0..m).filter(|s| bad[*s]) {
        t.tick(n)?;
        let first = (0..n).find(|i| d[i * m + s] == 0.0 || !d[i * m + s].is_finite());
        status[s] = match first {
            Some(index) if d[index * m + s] == 0.0 => BatchStatus::ZeroPivot { index },
            _ => BatchStatus::Overflow,
        };
        (0..n).for_each(|i| b[i * m + s] = f64::NAN);
    }
    Ok(status)
}

/// The three central diagonals of A^-1: dl[i] = X[i+1, i], d[i] = X[i, i], du[i] = X[i, i+1]; and the trace.
#[derive(Debug, Clone, PartialEq)]
pub struct InverseBand {
    pub dl: Vec<f64>,
    pub d: Vec<f64>,
    pub du: Vec<f64>,
    pub trace: f64,
}

/// Any nonsingular tridiagonal matrix, by plane rotations from both ends (SPEC.md).
pub fn tridiag_inverse_band(a: &Tridiag, cancel: Cancel) -> Result<InverseBand> {
    let n = a.d.len();
    let mut out = InverseBand {
        dl: zeros(n.saturating_sub(1))?,
        d: zeros(n)?,
        du: zeros(n.saturating_sub(1))?,
        trace: 0.0,
    };
    if n == 0 {
        return Ok(out);
    }
    let mut t = Ticker::new(cancel);
    // rows and columns scaled by powers of two: X[i, j] = cs[i] Y[i, j] rs[j], Y the inverse of the scaled matrix
    let (rs, cs) = scaling(a, &mut t)?;
    // (sub, diagonal, super)
    let row = |i: usize| {
        let l = if i > 0 { a.dl[i - 1] * rs[i] * cs[i - 1] } else { 0.0 };
        let u = if i + 1 < n { a.du[i] * rs[i] * cs[i + 1] } else { 0.0 };
        (l, a.d[i] * rs[i] * cs[i], u)
    };
    let e = |x: f64| frexp(x).1 - 1;
    // y cs[i] rs[j] f, f another power of two
    let back = |y: f64, i: usize, j: usize, f: f64| ldexp(y, e(cs[i]) + e(rs[j]) + e(f));
    // from the top: (r, s) on x_i, x_{i+1}, coefficient p of row i; kept in out.d, out.du, out.dl
    let (_, mut r, mut s) = row(0);
    let mut p = 1.0;
    for i in 0..n - 1 {
        t.tick(1)?;
        out.d[i] = r;
        out.du[i] = s;
        out.dl[i] = p;
        let (l, d, u) = row(i + 1);
        let h = r.hypot(l);
        if h == 0.0 {
            return Err(Error::ZeroPivot { index: i });
        }
        let (c, sn) = (r / h, l / h);
        r = c * d - sn * s;
        s = c * u;
        p = c;
    }
    if r == 0.0 {
        return Err(Error::ZeroPivot { index: n - 1 });
    }
    if n == 1 {
        out.d[0] = 1.0 / a.d[0];
    } else {
        // from the bottom: (g, v) on x_i, x_{i+1}, coefficient q of row i + 1
        let (mut g, mut v, _) = row(n - 1);
        let mut q = 1.0;
        for i in (0..n - 1).rev() {
            t.tick(1)?;
            let (r, s, p) = (out.d[i], out.du[i], out.dl[i]);
            let (l, d, u) = row(i);
            // [r s; g v] with each row brought to about 1, so that the determinant's products don't both underflow
            let (f1, f2) = (inv_pow2(r.abs().max(s.abs())), inv_pow2(g.abs().max(v.abs())));
            let (r, s, g1, v1) = (r * f1, s * f1, g * f2, v * f2);
            // r v - s g with one rounding error
            let w = s * g1;
            let det = r.mul_add(v1, -w) - s.mul_add(g1, -w);
            if det == 0.0 {
                return Err(Error::ZeroPivot { index: i });
            }
            out.d[i] = back(v1 / det * p, i, i, f1);
            out.dl[i] = back(-g1 / det * p, i + 1, i, f1);
            out.du[i] = back(-s / det * q, i, i + 1, f2);
            if i + 2 == n {
                out.d[n - 1] = back(r / det * q, n - 1, n - 1, f2);
            }
            if i > 0 {
                let h = v.hypot(u);
                if h == 0.0 {
                    return Err(Error::ZeroPivot { index: i });
                }
                let (c, sn) = (v / h, u / h);
                v = c * d - sn * g;
                g = c * l;
                q = c;
            }
        }
    }
    for x in [&out.d, &out.dl, &out.du] {
        fits(x)?;
    }
    out.trace = sum2(out.d.iter());
    fits(&[out.trace])?;
    Ok(out)
}
