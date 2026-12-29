//! Checks principal angles and polar factors from their definitions, sharing no code with the pack.
//!
//! [`angles`] is a second method: modified Gram-Schmidt twice and one-sided Jacobi rotations, all in double-double arithmetic
//! (about 32 digits; `dd.rs`, a shared file written from papers: PROVENANCE.md), so its angles are right to double precision for matrices of full column rank whose
//! columns, scaled to length 1, have a condition number up to 1e10 or so. Complex matrices are checked through
//! the real form [Re -Im; Im Re], which has every angle twice.
//!
//! [`verify_polar`] is a certificate: A = U P, U's columns (or rows) orthonormal, P exactly Hermitian, P = U^H A, and P + tol |P| I
//! positive definite by Cholesky's factorization in double-double. SPEC.md proves what follows from it.
//!
//! Norms are computed here, on data scaled by a power of two; nothing the pack claims is trusted, and a NaN is a refusal.

#[allow(dead_code)]
mod dd;
use dd::Dw;

/// A complex number as (re, im); real matrices have im = 0. Matrices are stored by columns.
pub type Z = (f64, f64);

fn dot(a: &[Dw], b: &[Dw]) -> Dw {
    a.iter().zip(b).fold(Dw::ZERO, |t, (x, y)| t + *x * *y)
}

/// The two factors whose product is a power of two near 1 / (the largest part); None for a zero matrix.
fn unit(a: &[Z]) -> Result<Option<(f64, f64)>, String> {
    let mut big = 0.0f64;
    for z in a {
        if !z.0.is_finite() || !z.1.is_finite() {
            return Err("a matrix isn't finite".into());
        }
        big = big.max(z.0.abs()).max(z.1.abs());
    }
    if big == 0.0 {
        return Ok(None);
    }
    let e = -(big.log2().floor() as i32);
    Ok(Some((2f64.powi(e / 2), 2f64.powi(e - e / 2))))
}

/// An orthonormal basis, in the real form (2m rows, 2n columns), of the span of a's n columns, which must be independent.
fn basis(m: usize, n: usize, a: &[Z]) -> Result<Vec<Vec<Dw>>, String> {
    if a.len() != m * n {
        return Err("a matrix has the wrong size".into());
    }
    let mut q: Vec<Vec<Dw>> = Vec::new();
    for j in 0..n {
        let c = &a[j * m..(j + 1) * m];
        let (f, g) = unit(c)?.ok_or("a zero column")?;
        let part = |h: &dyn Fn(&Z) -> f64| -> Vec<Dw> { c.iter().map(|z| Dw::from_f64(h(z) * f * g)).collect() };
        let (re, im, minus) = (part(&|z| z.0), part(&|z| z.1), part(&|z| -z.1));
        for mut v in [[re.clone(), im].concat(), [minus, re].concat()] {
            let before = dot(&v, &v).sqrt();
            for _ in 0..2 {
                for u in &q {
                    let c = dot(u, &v);
                    v.iter_mut().zip(u).for_each(|(v, u)| *v = *v - c * *u);
                }
            }
            let after = dot(&v, &v).sqrt();
            if !(after.hi > 1e-20 * before.hi) {
                return Err("the columns are dependent".into());
            }
            v.iter_mut().for_each(|x| *x = *x / after);
            q.push(v);
        }
    }
    Ok(q)
}

/// Singular values, descending, of the matrix with these columns, by one-sided Jacobi rotations.
fn values(mut a: Vec<Vec<Dw>>) -> Result<Vec<f64>, String> {
    let n = a.len();
    for _ in 0..60 {
        let mut turned = false;
        for i in 0..n {
            for j in i + 1..n {
                let (l, r) = a.split_at_mut(j);
                let (x, y) = (&mut l[i], &mut r[0]);
                let (p, q, c) = (dot(x, x), dot(y, y), dot(x, y));
                // (columns that are nothing but rounding errors, under 1e-30, are left alone)
                if c.hi.abs() <= 1e-29 * (p.hi * q.hi).sqrt() || p.hi < 1e-60 || q.hi < 1e-60 {
                    continue;
                }
                turned = true;
                let one = Dw::ONE;
                let z = (q - p) / (c + c);
                let t = one / (z.abs() + (one + z * z).sqrt());
                let t = if z.hi < 0.0 { -t } else { t };
                let cs = one / (one + t * t).sqrt();
                let sn = cs * t;
                for (x, y) in x.iter_mut().zip(y.iter_mut()) {
                    let (u, v) = (*x, *y);
                    *x = cs * u - sn * v;
                    *y = sn * u + cs * v;
                }
            }
        }
        if !turned {
            let mut s: Vec<f64> = a.iter().map(|x| dot(x, x).sqrt().hi).collect();
            s.sort_by(|x, y| y.total_cmp(x));
            return Ok(s);
        }
    }
    Err("the check's own rotations don't settle".into())
}

/// The min(p, q) principal angles, descending, between the spans of the p columns of a and the q columns of b (m rows each).
/// Err if the columns of either are dependent.
pub fn angles(m: usize, p: usize, a: &[Z], q: usize, b: &[Z]) -> Result<Vec<f64>, String> {
    let (x, y) = (basis(m, p, a)?, basis(m, q, b)?);
    let (x, y) = if p >= q { (x, y) } else { (y, x) };
    let c: Vec<Vec<Dw>> = y.iter().map(|y| x.iter().map(|x| dot(x, y)).collect()).collect();
    let s = y.iter().zip(&c).map(|(y, c)| {
        let mut r = y.clone();
        for (x, c) in x.iter().zip(c) {
            r.iter_mut().zip(x).for_each(|(r, x)| *r = *r - *c * *x);
        }
        r
    });
    let sin = values(s.collect())?;
    let cos = values(c)?;
    Ok(sin.iter().zip(cos.iter().rev()).map(|(s, c)| s.atan2(*c)).step_by(2).collect())
}

/// theta is what [`angles`] finds, each to an absolute `tol`; returns the largest difference.
#[allow(clippy::too_many_arguments)]
pub fn verify_angles(m: usize, p: usize, a: &[Z], q: usize, b: &[Z], theta: &[f64], tol: f64) -> Result<f64, String> {
    let want = angles(m, p, a, q, b)?;
    compare(theta, &want, tol)
}
/// theta has want's length, descends within [0, pi/2], and is want to `tol`.
pub fn compare(theta: &[f64], want: &[f64], tol: f64) -> Result<f64, String> {
    usable(tol)?;
    if theta.len() != want.len() {
        return Err(format!("{} angles instead of {}", theta.len(), want.len()));
    }
    let mut worst = 0.0f64;
    for (i, (t, w)) in theta.iter().zip(want).enumerate() {
        if !(*t >= 0.0 && *t <= std::f64::consts::FRAC_PI_2) || (i > 0 && *t > theta[i - 1]) {
            return Err(format!("theta[{i}] = {t:e} is out of range or order"));
        }
        let d = (t - w).abs();
        if !(d <= tol) {
            return Err(format!("theta[{i}] = {t:e} instead of {w:e}"));
        }
        worst = worst.max(d);
    }
    Ok(worst)
}

/// (an infinite tolerance, or one of the size of what is measured, would accept anything)
fn usable(tol: f64) -> Result<(), String> {
    if tol > 0.0 && tol < 1.0 { Ok(()) } else { Err("no usable tolerance".into()) }
}

/// What [`verify_polar`] measured: relative to |A|_F, but for `orth`.
#[derive(Clone, Copy, Debug, Default)]
pub struct PolarReport {
    /// |A - U P|_F
    pub residual: f64,
    /// |U^H U - I|_F, or |U U^H - I|_F for m < n
    pub orth: f64,
    /// |P - U^H A|_F
    pub back: f64,
}

/// a complex sum of products
#[derive(Clone, Copy)]
struct Cd(Dw, Dw);
impl Cd {
    const ZERO: Cd = Cd(Dw::ZERO, Dw::ZERO);
    /// += x conj(y) s
    fn add(&mut self, x: Z, y: Z, s: f64) {
        self.0 = self.0 + Dw::from_product(x.0 * s, y.0) + Dw::from_product(x.1 * s, y.1);
        self.1 = self.1 + Dw::from_product(x.1 * s, y.0) + Dw::from_product(-x.0 * s, y.1);
    }
    fn sq(self) -> f64 {
        self.0.hi * self.0.hi + self.1.hi * self.1.hi
    }
}
fn herm(m: usize, n: usize, a: &[Z]) -> Vec<Z> {
    let mut b = vec![(0.0, 0.0); m * n];
    for j in 0..n {
        for i in 0..m {
            b[j + i * n] = (a[i + j * m].0, -a[i + j * m].1);
        }
    }
    b
}

/// A = P U with P m x m: the right decomposition of A^H = U^H P.
pub fn verify_polar_left(m: usize, n: usize, a: &[Z], u: &[Z], p: &[Z], tol: f64) -> Result<PolarReport, String> {
    if a.len() != m * n || u.len() != m * n {
        return Err("a factor has the wrong size".into());
    }
    verify_polar(n, m, &herm(m, n, a), &herm(m, n, u), p, tol)
}
/// A = U P for the m x n matrix a, u m x n and p n x n, every measure to `tol`. (A right P can be refused if it has entries that
/// were rounded to subnormal numbers, and is refused if one is infinite.)
pub fn verify_polar(m: usize, n: usize, a: &[Z], u: &[Z], p: &[Z], tol: f64) -> Result<PolarReport, String> {
    if a.len() != m * n || u.len() != m * n || p.len() != n * n {
        return Err("a factor has the wrong size".into());
    }
    if !(tol > 0.0 && tol < 0.1) {
        return Err("no usable tolerance".into());
    }
    if u.iter().chain(p).any(|z| !z.0.is_finite() || !z.1.is_finite()) {
        return Err("a factor isn't finite".into());
    }
    let mut r = PolarReport::default();
    // U
    let uh = herm(m, n, u);
    let (long, short, c) = if m >= n { (m, n, u) } else { (n, m, &uh[..]) };
    let mut t = 0.0;
    for i in 0..short {
        for j in 0..=i {
            let mut s = Cd::ZERO;
            for (x, y) in c[i * long..(i + 1) * long].iter().zip(&c[j * long..(j + 1) * long]) {
                s.add(*x, *y, 1.0);
            }
            if i == j {
                s.0 = s.0 - Dw::ONE;
            }
            t += if i == j { s.sq() } else { 2.0 * s.sq() };
        }
    }
    r.orth = t.sqrt();
    if !(r.orth <= tol) {
        return Err(format!("U isn't orthogonal: {:e}", r.orth));
    }
    for j in 0..n {
        for i in 0..=j {
            let (x, y) = (p[i + j * n], p[j + i * n]);
            if x.0 != y.0 || x.1 != -y.1 {
                return Err(format!("P isn't Hermitian at {i}, {j}"));
            }
        }
    }
    let Some((f, g)) = unit(a)? else {
        return if p.iter().all(|z| *z == (0.0, 0.0)) { Ok(r) } else { Err("P isn't 0 for A = 0".into()) };
    };
    let scaled = |x: &[Z]| -> Vec<Z> { x.iter().map(|z| (z.0 * f * g, z.1 * f * g)).collect() };
    let (a, p) = (scaled(a), scaled(p));
    let norm = a.iter().map(|z| z.0 * z.0 + z.1 * z.1).sum::<f64>().sqrt();
    let ah = herm(m, n, &a);
    let (mut res, mut back) = (0.0, 0.0);
    for j in 0..n {
        for i in 0..m {
            // A - U P, with P's column j the conjugate of its row j
            let mut s = Cd::ZERO;
            for l in 0..n {
                s.add(uh[l + i * n], p[l + j * n], -1.0);
            }
            // (that is the conjugate of (U P)_ij, negated)
            let z = a[i + j * m];
            s.0 = s.0 + z.0;
            s.1 = s.1 - z.1;
            res += s.sq();
        }
        for i in 0..n {
            // P - U^H A
            let mut s = Cd::ZERO;
            for l in 0..m {
                s.add(uh[i + l * n], ah[j + l * n], -1.0);
            }
            s.0 = s.0 + p[i + j * n].0;
            s.1 = s.1 + p[i + j * n].1;
            back += s.sq();
        }
    }
    (r.residual, r.back) = (res.sqrt() / norm, back.sqrt() / norm);
    if !(r.residual <= tol) {
        return Err(format!("A - U P is {:e} of A", r.residual));
    }
    if !(r.back <= tol) {
        return Err(format!("P - U^H A is {:e} of A", r.back));
    }
    if !definite(n, &p, tol * norm) {
        return Err("P has an eigenvalue under -tol".into());
    }
    Ok(r)
}
/// Whether p + shift I is positive definite: Cholesky in the real form.
fn definite(n: usize, p: &[Z], shift: f64) -> bool {
    let k = 2 * n;
    let at = |i: usize, j: usize| -> f64 {
        let z = p[i % n + (j % n) * n];
        match (i < n, j < n) {
            (true, true) | (false, false) => z.0,
            (false, true) => z.1,
            (true, false) => -z.1,
        }
    };
    let mut l: Vec<Vec<Dw>> = Vec::new();
    for i in 0..k {
        let mut row: Vec<Dw> = Vec::with_capacity(i + 1);
        for j in 0..=i {
            let mut s = Dw::from_f64(at(i, j));
            if i == j {
                s = s + shift - dot(&row, &row);
                if !(s.hi > 0.0) {
                    return false;
                }
                row.push(s.sqrt());
            } else {
                s = s - dot(&row[..j], &l[j][..j]);
                row.push(s / l[j][j]);
            }
        }
        l.push(row);
    }
    true
}
