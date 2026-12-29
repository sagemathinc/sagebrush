//! Checks a singular value decomposition from its definition alone, sharing no code with the pack.
//!
//! [`verify`]: A = U diag(s) V^H to `tol` ||A||_F, U and V with orthonormal columns to `tol`, s descending, finite
//! and nonnegative; for A = 0, s = 0 exactly. Every sum is accumulated in double-double arithmetic (Knuth's two-sum; the error of a product
//! by a fused multiply-add, as is usual in place of Dekker's splitting), and a
//! bound of what that still rounds away ([`Dd::most`]) is added to it, so the reported numbers are upper bounds. By Weyl's
//! theorem they bound the error of every singular value ([`Report::value_bound`]).
//!
//! [`count_below`]: how many singular values of a bidiagonal matrix are below x, by a Sturm count on the Golub-Kahan
//! tridiagonal matrix, whose answer is exact for entries perturbed by a few units in the last place (Demmel and Kahan
//! 1990; Kahan 1966). It decides the *relative* accuracy of the smallest values. The recurrence, and a zero pivot taken as a tiny negative
//! number, are as in LAPACK's dlaebz; the exponents kept apart are not. PROVENANCE.md says which of these sources were opened.

/// A complex number as (re, im); real matrices have im = 0.
pub type Z = (f64, f64);

/// Upper bounds, rounding included; relative to ||A||_F for the residual.
#[derive(Clone, Copy, Debug)]
pub struct Report {
    pub residual: f64,
    pub orth_u: f64,
    pub orth_v: f64,
    /// a bound for |s_i - sigma_i(A)| / ||A||_F, for every i
    pub value_bound: f64,
}

#[derive(Clone, Copy, Default)]
struct Dd {
    hi: f64,
    lo: f64,
    /// the sum of the terms' absolute values
    abs: f64,
    n: f64,
}
const U: f64 = f64::EPSILON / 2.0;
impl Dd {
    fn add(&mut self, x: f64) {
        self.abs += x.abs();
        self.n += 1.0;
        let s = self.hi + x;
        let b = s - self.hi;
        self.lo += (self.hi - (s - b)) + (x - b);
        self.hi = s;
    }
    fn add_prod(&mut self, a: f64, b: f64) {
        let p = a * b;
        self.add(p);
        self.lo += a.mul_add(b, -p);
    }
    /// a b c
    fn add_prod3(&mut self, a: f64, b: f64, c: f64) {
        let p = a * b;
        self.add_prod(p, c);
        self.lo += a.mul_add(b, -p) * c;
    }
    /// At least the exact sum's absolute value. With n terms x and A = sum |x|: the high parts' rounding errors are kept
    /// exactly, each at most u A (1 + n u); with the products' own errors, at most 3 n numbers go into `lo`, whose
    /// absolute values add up to at most (n + 2) u A, so rounding in `lo` is under 3 n (n + 2) u^2 A plus smaller terms, less
    /// than 4 (n + 3)^2 u^2 A. A product that underflows loses at most 2^-1074, a few times a term.
    fn most(self) -> f64 {
        let m = self.n + 3.0;
        up((self.hi + self.lo).abs() + 4.0 * m * m * U * U * self.abs + m * TINY, 4.0)
    }
}

/// 2^-1070
const TINY: f64 = 16.0 * 5e-324;
/// x >= 0 after `ops` roundings to nearest, rounded up past the exact value
fn up(x: f64, ops: f64) -> f64 {
    x * (1.0 + 2.0 * (ops + 2.0) * U)
}

/// a power of two near the largest entry's size, as two factors whose product is its reciprocal
fn unit(a: &[Z]) -> Result<(f64, f64), String> {
    let mut big = 0.0f64;
    for z in a {
        if !z.0.is_finite() || !z.1.is_finite() {
            return Err("the matrix isn't finite".into());
        }
        big = big.max(z.0.abs()).max(z.1.abs());
    }
    if big == 0.0 {
        return Ok((1.0, 1.0));
    }
    let e = -(big.log2().floor() as i32);
    let h = e / 2;
    Ok((2f64.powi(h), 2f64.powi(e - h)))
}

/// `u` is m x cu and `v` n x cv, by columns, with cu, cv >= k = min(m, n) = s.len(). Err says what is wrong.
#[allow(clippy::too_many_arguments)]
pub fn verify(m: usize, n: usize, a: &[Z], cu: usize, u: &[Z], s: &[f64], cv: usize, v: &[Z], tol: f64) -> Result<Report, String> {
    let k = m.min(n);
    if a.len() != m * n || u.len() != m * cu || v.len() != n * cv {
        return Err("a factor has the wrong size".into());
    }
    if s.len() != k || !(k..=m).contains(&cu) || !(k..=n).contains(&cv) {
        return Err("the shapes aren't a decomposition's".into());
    }
    values_ok(s)?;
    let orth_u = orthogonality(m, cu, u);
    let orth_v = orthogonality(n, cv, v);
    // (negated, so that a NaN fails)
    if !(orth_u <= tol) {
        return Err(format!("U isn't orthogonal: {orth_u:e}"));
    }
    if !(orth_v <= tol) {
        return Err(format!("V isn't orthogonal: {orth_v:e}"));
    }
    let (f, g) = unit(a)?;
    if a.iter().all(|z| *z == (0.0, 0.0)) {
        // nothing is small next to a zero matrix
        return match s.iter().find(|s| **s != 0.0) {
            Some(s) => Err(format!("{s:e} is no singular value of a zero matrix")),
            None => Ok(Report { residual: 0.0, orth_u, orth_v, value_bound: 0.0 }),
        };
    }
    let (mut r2, mut a2) = (0.0f64, 0.0f64);
    for j in 0..n {
        for i in 0..m {
            let x = a[i + j * m];
            let x = (x.0 * f * g, x.1 * f * g);
            a2 += x.0 * x.0 + x.1 * x.1;
            let (mut re, mut im) = (Dd::default(), Dd::default());
            re.add(x.0);
            im.add(x.1);
            for (l, s) in s.iter().enumerate() {
                let (p, q, s) = (u[i + l * m], v[j + l * n], -(s * f * g));
                // u s conj(v)
                re.add_prod3(p.0, s, q.0);
                re.add_prod3(p.1, s, q.1);
                im.add_prod3(p.1, s, q.0);
                im.add_prod3(-p.0, s, q.1);
            }
            r2 += re.most().powi(2) + im.most().powi(2) + TINY;
        }
    }
    // (a sum of 2 m n squares: ||A||_F rounded down, the residual up)
    let ops = 4.0 * (m * n) as f64 + 8.0;
    let norm = a2.sqrt() * (1.0 - 2.0 * ops * U);
    let residual = up(r2.sqrt(), ops) / norm * (1.0 + 4.0 * U);
    if !(residual <= tol) {
        return Err(format!("A - U S V^H is {residual:e} of A"));
    }
    // With U = Q (I + E) from the polar decomposition, |E| <= |U^H U - I|: U S V^H has singular values within
    // s_1 (a + b + a b) of S's, a and b the two orthogonality errors
    let s1 = s.first().map_or(0.0, |s| s * f * g) / norm;
    let value_bound = up(residual + s1 * (orth_u + orth_v + orth_u * orth_v), 8.0);
    Ok(Report { residual, orth_u, orth_v, value_bound })
}

/// Descending, finite, nonnegative.
pub fn values_ok(s: &[f64]) -> Result<(), String> {
    for (i, x) in s.iter().enumerate() {
        if !x.is_finite() || *x < 0.0 || x.is_sign_negative() {
            return Err(format!("s[{i}] = {x}"));
        }
        if i > 0 && *x > s[i - 1] {
            return Err(format!("s isn't descending at {i}"));
        }
    }
    Ok(())
}

/// An upper bound of ||Q^H Q - I||_F for the m x c matrix q.
pub fn orthogonality(m: usize, c: usize, q: &[Z]) -> f64 {
    let mut t = 0.0f64;
    for i in 0..c {
        for j in 0..=i {
            let (mut re, mut im) = (Dd::default(), Dd::default());
            if i == j {
                re.add(-1.0);
            }
            for (x, y) in q[i * m..(i + 1) * m].iter().zip(&q[j * m..(j + 1) * m]) {
                re.add_prod(x.0, y.0);
                re.add_prod(x.1, y.1);
                im.add_prod(x.0, y.1);
                im.add_prod(-x.1, y.0);
            }
            let w = re.most().powi(2) + im.most().powi(2) + TINY;
            t += if i == j { w } else { 2.0 * w };
        }
    }
    up(t.sqrt(), 2.0 * (c * c) as f64 + 8.0)
}

/// m 2^e with 1 <= |m| < 2, or m = 0: a double without the ends of its range.
type Wide = (f64, i64);
fn wide(x: f64) -> Wide {
    if x == 0.0 {
        return (0.0, 0);
    }
    let (y, s) = if x.abs() < f64::MIN_POSITIVE { (x * 2f64.powi(54), -54) } else { (x, 0) };
    let b = y.to_bits();
    let e = ((b >> 52) & 0x7ff) as i64 - 1023;
    (f64::from_bits(b & !(0x7ff << 52) | 1023 << 52), e + s)
}
fn plus(a: Wide, b: Wide) -> Wide {
    let (a, b) = if b.0 == 0.0 || (a.0 != 0.0 && a.1 >= b.1) { (a, b) } else { (b, a) };
    if b.0 == 0.0 || a.1 - b.1 > 200 {
        return a;
    }
    let (m, e) = wide(a.0 + b.0 * 2f64.powi(-(a.1 - b.1) as i32));
    (m, e + a.1)
}
/// b^2 / q
fn quotient(b: Wide, q: Wide) -> Wide {
    let (m, e) = wide(b.0 * b.0 / q.0);
    (m, if m == 0.0 { 0 } else { e + 2 * b.1 - q.1 })
}

/// The number of singular values below x > 0 of the bidiagonal matrix with diagonal d and off-diagonal e: the
/// eigenvalues in (-x, x) of the tridiagonal matrix with zero diagonal and off-diagonal d1, e1, d2, e2, ...
pub fn count_below(d: &[f64], e: &[f64], x: f64) -> usize {
    count(d, e, wide(x))
}
fn count(d: &[f64], e: &[f64], x: Wide) -> usize {
    // the pivots of T - x I: q_1 = -x, q_i = -x - b_{i-1}^2 / q_{i-1}; the negative ones number the eigenvalues below x,
    // which are n (those below 0 or at it, for a nonsingular B) and the singular values below x. The pivots range over
    // the squares of the matrix's range, so their exponents are kept apart: nothing overflows or underflows.
    let mut neg = 1usize;
    let x = (-x.0, x.1);
    let mut q = x;
    let off = d.iter().enumerate().flat_map(|(i, d)| [Some(d), e.get(i)]).flatten();
    for b in off {
        q = if *b == 0.0 { x } else { plus(x, quotient(wide(*b), (-q.0, q.1))) };
        // (a zero pivot counts as negative, as in LAPACK's dlaebz)
        if q.0 == 0.0 {
            q = (-1.0, -1_000_000);
        }
        if q.0 < 0.0 {
            neg += 1;
        }
    }
    neg.saturating_sub(d.len())
}

/// Every s[i] within a relative `tol` of the bidiagonal matrix's i-th singular value (all of them positive), up to the
/// few units in the last place of the count itself.
pub fn verify_bidiagonal(d: &[f64], e: &[f64], s: &[f64], tol: f64) -> Result<(), String> {
    let n = d.len();
    if s.len() != n || e.len() + 1 != n {
        return Err("the wrong number of values".into());
    }
    values_ok(s)?;
    let big = d.iter().chain(e).fold(0.0f64, |a, x| a.max(if x.is_nan() { f64::INFINITY } else { x.abs() }));
    if !big.is_finite() {
        return Err("the matrix isn't finite".into());
    }
    if big == 0.0 || s.contains(&0.0) {
        return Err("a value is zero, and has no relative error".into());
    }
    for (i, s) in s.iter().enumerate() {
        // n - 1 - i values are smaller than the i-th
        let (m, x) = wide(*s);
        let (lo, hi) = (count(d, e, (m * (1.0 - tol), x)), count(d, e, (m * (1.0 + tol), x)));
        if lo > n - 1 - i || hi < n - i {
            return Err(format!("s[{i}] = {s:e} isn't the value: {lo} below it, {hi} up to it"));
        }
    }
    Ok(())
}
