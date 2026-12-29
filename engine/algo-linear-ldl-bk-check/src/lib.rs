//! An independent check of a factorization A(p, p) = F D F^H (or F D F^T). It takes plain arrays (column by column,
//! complex numbers as pairs), shares no code with the library, and never calls it.

pub type C = (f64, f64);

fn mul(a: C, b: C) -> C {
    (a.0 * b.0 - a.1 * b.1, a.0 * b.1 + a.1 * b.0)
}
fn abs(a: C) -> f64 {
    a.0.hypot(a.1)
}
const ZERO: C = (0.0, 0.0);

/// The exponent of the larger part, 0 for 0.
fn exponent(x: C) -> i32 {
    let (mut m, mut e) = (x.0.abs().max(x.1.abs()), 0);
    if m == 0.0 {
        return 0;
    }
    while m < 1.0 {
        m *= 2f64.powi(64);
        e -= 64;
    }
    e + (m.to_bits() >> 52) as i32 - 1023
}
/// x 2^e in steps that can't overflow or underflow before the last.
fn scale(x: C, e: i32) -> C {
    let (h, r) = (e / 3, e - 2 * (e / 3));
    let f = |v: f64| if e > 0 || v.abs() >= 1.0 || v == 0.0 { v * 2f64.powi(h) * 2f64.powi(h) * 2f64.powi(r) } else { v * 2f64.powi(e.max(-1000)) * 2f64.powi(e.min(-1000) + 1000) };
    (f(x.0), f(x.1))
}

/// What is wrong with an output.
#[derive(Clone, Debug, PartialEq)]
pub enum Refusal {
    Shape,
    /// a NaN or an infinity, in A, F or D
    NotFinite,
    NotAPermutation,
    /// F isn't unit triangular at (i, j)
    Factor(usize, usize),
    /// D isn't block diagonal, or not Hermitian/symmetric, at (i, j)
    D(usize, usize),
    /// the markers don't fit D at k: a split 2x2 block, or an empty one
    Blocks(usize),
    /// a 2x2 block with a nonnegative determinant: the pivoting rules never choose one
    Definite(usize),
    /// an entry of F beyond the rook bound 1/(1 - alpha) (1 + 4e-3)
    RookBound(usize, usize),
    /// the relative residual
    Residual(f64),
    Inertia((usize, usize, usize)),
}

/// One factorization to check: everything n x n by columns.
#[derive(Clone, Debug)]
pub struct Claim {
    pub n: usize,
    /// the whole matrix A, both triangles
    pub a: Vec<C>,
    pub f: Vec<C>,
    pub d: Vec<C>,
    pub p: Vec<usize>,
    /// 1; 2 then 0 for a 2x2 block
    pub blocks: Vec<u8>,
    /// the product is F D F^H, else F D F^T
    pub hermitian: bool,
    /// F is upper triangular
    pub upper: bool,
    /// rook pivoting: |F| is bounded
    pub rook: bool,
}

impl Claim {
    fn cj(&self, x: C) -> C {
        if self.hermitian {
            (x.0, -x.1)
        } else {
            x
        }
    }
    /// The structure of p, F, D and the markers.
    pub fn structure(&self) -> Result<(), Refusal> {
        let n = self.n;
        if [&self.a, &self.f, &self.d].iter().any(|x| x.len() != n * n) || self.p.len() != n || self.blocks.len() != n {
            return Err(Refusal::Shape);
        }
        if [&self.a, &self.f, &self.d].iter().any(|x| x.iter().any(|x| !x.0.is_finite() || !x.1.is_finite())) {
            return Err(Refusal::NotFinite);
        }
        let mut seen = vec![false; n];
        for &p in &self.p {
            if p >= n || std::mem::replace(&mut seen[p], true) {
                return Err(Refusal::NotAPermutation);
            }
        }
        for j in 0..n {
            for i in 0..n {
                let x = self.f[i + j * n];
                let outside = if self.upper { i > j } else { i < j };
                if (i == j && x != (1.0, 0.0)) || (outside && x != ZERO) {
                    return Err(Refusal::Factor(i, j));
                }
                if self.rook && abs(x) > 1.004 / (1.0 - (1.0 + 17f64.sqrt()) / 8.0) {
                    return Err(Refusal::RookBound(i, j));
                }
                let (y, z) = (self.d[i + j * n], self.d[j + i * n]);
                if y != self.cj(z) || (i.abs_diff(j) > 1 && y != ZERO) {
                    return Err(Refusal::D(i, j));
                }
            }
        }
        let mut k = 0;
        while k < n {
            let off = if k + 1 < n { self.d[k + 1 + k * n] } else { ZERO };
            match self.blocks[k] {
                1 if off == ZERO => k += 1,
                2 if off != ZERO && self.blocks.get(k + 1) == Some(&0) => {
                    if k + 2 < n && self.d[k + 2 + (k + 1) * n] != ZERO {
                        return Err(Refusal::Blocks(k + 1));
                    }
                    // |a b| < |c|^2: the matrix [a c'; c b] is indefinite (for a complex symmetric one: nonsingular)
                    if !self.indefinite(k) {
                        return Err(Refusal::Definite(k));
                    }
                    k += 2;
                }
                _ => return Err(Refusal::Blocks(k)),
            }
        }
        Ok(())
    }
    /// |a b| < |c|^2 for the block at k, without overflow or underflow deciding
    fn indefinite(&self, k: usize) -> bool {
        let n = self.n;
        let x = [self.d[k + k * n], self.d[k + 1 + (k + 1) * n], self.d[k + 1 + k * n]].map(|x| (abs(scale(x, -exponent(x))), exponent(x)));
        if x[0].0 == 0.0 || x[1].0 == 0.0 {
            return x[2].0 != 0.0;
        }
        x[0].0 * x[1].0 / (x[2].0 * x[2].0) * 2f64.powi((x[0].1 + x[1].1 - 2 * x[2].1).clamp(-900, 900)) < 1.0
    }
    /// |A(p,p) - F D F^H| / |A| in the Frobenius norm (0 for A = D = 0, infinity for A = 0 with another D), by the definition, in
    /// O(n^3), see `measure`. It is a normwise measure: it can't see an error in an entry far smaller than |A|.
    pub fn residual(&self) -> f64 {
        self.measure().0
    }
    /// The residual, and the growth | |F| |D| |F^H| | / |A|, both in the Frobenius norm. Every number is taken apart into parts of size
    /// about 1 and an exponent, and each product f d f' put together in units of |A|, so nothing is lost to the range of
    /// doubles however large F or small D is, and A's scale doesn't matter. What is rounded is rounded relative to one product: the
    /// error of the measure itself is a small multiple of n 2^-53 times the growth.
    pub fn measure(&self) -> (f64, f64) {
        let n = self.n;
        let Some(top) = self.a.iter().filter(|x| **x != ZERO).map(|x| exponent(*x)).max() else {
            return if self.d.iter().all(|x| *x == ZERO) { (0.0, 1.0) } else { (f64::INFINITY, 1.0) };
        };
        let apart = |x: &C| { let e = exponent(*x); (scale(*x, -e), e) };
        let f: Vec<(C, i32)> = self.f.iter().map(apart).collect();
        let (mut num, mut den, mut all) = (0.0, 0.0, 0.0);
        let (mut r, mut g) = (vec![ZERO; n], vec![0.0; n]);
        for j in 0..n {
            for i in 0..n {
                r[i] = scale(self.a[self.p[i] + self.p[j] * n], -top);
                den += abs(r[i]).powi(2);
            }
            g.fill(0.0);
            for k in 0..n {
                for m in k.saturating_sub(1)..(k + 2).min(n) {
                    let ((d, de), (y, ye)) = (apart(&self.d[k + m * n]), f[j + m * n]);
                    if d == ZERO || y == ZERO {
                        continue;
                    }
                    let (c, e) = (mul(d, self.cj(y)), de + ye - top);
                    for i in 0..n {
                        let (x, xe) = f[i + k * n];
                        if x == ZERO {
                            continue;
                        }
                        // (a product over 2^1000 |A| is taken as infinite, one under 2^-1000 |A| as 0)
                        let h = e + xe;
                        let u = if h > 1000 { f64::INFINITY } else if h < -1000 { 0.0 } else { f64::from_bits(((h + 1023) as u64) << 52) };
                        let z = mul(x, c);
                        r[i].0 -= z.0 * u;
                        r[i].1 -= z.1 * u;
                        g[i] += abs(z) * u;
                    }
                }
            }
            num += r.iter().map(|x| if x.0.is_finite() && x.1.is_finite() { abs(*x).powi(2) } else { f64::INFINITY }).sum::<f64>();
            all += g.iter().map(|x| x * x).sum::<f64>();
        }
        ((num / den).sqrt(), (all / den).sqrt())
    }
    /// Structure, then the residual against `tol`; the residual if all is well.
    pub fn verify(&self, tol: f64) -> Result<f64, Refusal> {
        self.structure()?;
        let r = self.residual();
        if r <= tol {
            Ok(r)
        } else {
            Err(Refusal::Residual(r))
        }
    }
    /// As `verify`, in the form in which the backward error of Bunch-Kaufman pivoting is bounded: |A - F D F^H| <= tol g |A| with the
    /// growth g = | |F| |D| |F^H| | / |A|, however large F is (Higham, SIAM J. Matrix Anal. Appl. 18 (1997) 52-65). Two limits
    /// keep a wrong F from paying for its own error: g <= 100 n (the outputs of real use stay under about 20 n; the
    /// theorem's worst case is exponential in n, so this may refuse a right answer with extreme growth, and
    /// never excuses a wrong one), and in any case the residual <= 1e-9.
    pub fn verify_growth(&self, tol: f64) -> Result<f64, Refusal> {
        self.structure()?;
        let (r, g) = self.measure();
        if g <= 100.0 * self.n as f64 && r <= (tol * g.max(1.0)).min(1e-9) {
            Ok(r)
        } else {
            Err(Refusal::Residual(r))
        }
    }
    /// The inertia of D from the eigenvalues of its blocks.
    pub fn d_inertia(&self) -> (usize, usize, usize) {
        let (n, mut r, mut k) = (self.n, (0, 0, 0), 0);
        let mut add = |x: f64| if x > 0.0 { r.0 += 1 } else if x < 0.0 { r.1 += 1 } else { r.2 += 1 };
        while k < n {
            let a = self.d[k + k * n].0;
            if self.blocks[k] == 2 {
                let b = self.d[k + 1 + (k + 1) * n].0;
                // the sign of the determinant says whether the two have the same sign, and a (or b) which
                let s = if a != 0.0 { a.signum() } else { b.signum() };
                add(s);
                add(if self.indefinite(k) { -s } else { s });
                k += 2;
            } else {
                add(a);
                k += 1;
            }
        }
        r
    }
    /// The inertia claimed against D's and against the true one.
    pub fn verify_inertia(&self, claimed: (usize, usize, usize), truth: (usize, usize, usize)) -> Result<(), Refusal> {
        for t in [self.d_inertia(), truth] {
            if t != claimed {
                return Err(Refusal::Inertia(t));
            }
        }
        Ok(())
    }
}

/// The eigenvalues of a Hermitian matrix by cyclic Jacobi rotations on the real symmetric matrix [Re -Im; Im Re] of twice
/// the order (each eigenvalue twice), or on Re itself if it is real; ascending.
pub fn eigenvalues(n: usize, a: &[C]) -> Vec<f64> {
    // (scaled to about 1 first, so that the cutoffs below are relative; the answer is scaled back)
    let e = a.iter().filter(|x| **x != ZERO).map(|x| exponent(*x)).max().unwrap_or(0);
    let a: Vec<C> = a.iter().map(|x| scale(*x, -e)).collect();
    let real = a.iter().all(|x| x.1 == 0.0);
    let m = if real { n } else { 2 * n };
    let mut s = vec![0.0; m * m];
    for j in 0..n {
        for i in 0..n {
            let (x, y) = a[i + j * n];
            s[i + j * m] = x;
            if !real {
                s[i + n + (j + n) * m] = x;
                s[i + n + j * m] = y;
                s[i + (j + n) * m] = -y;
            }
        }
    }
    for _ in 0..60 {
        let mut rotated = false;
        for p in 0..m {
            for q in p + 1..m {
                let (x, d, e) = (s[p + q * m], s[p + p * m], s[q + q * m]);
                if x.abs() <= 1e-17 * d.abs().sqrt() * e.abs().sqrt() || x.abs() < 1e-300 {
                    continue;
                }
                rotated = true;
                let th = (e - d) / (2.0 * x);
                let t = if th >= 0.0 { 1.0 / (th + th.hypot(1.0)) } else { 1.0 / (th - th.hypot(1.0)) };
                let c = 1.0 / t.hypot(1.0);
                let sn = t * c;
                for i in 0..m {
                    let (u, v) = (s[i + p * m], s[i + q * m]);
                    s[i + p * m] = c * u - sn * v;
                    s[i + q * m] = sn * u + c * v;
                }
                for i in 0..m {
                    let (u, v) = (s[p + i * m], s[q + i * m]);
                    s[p + i * m] = c * u - sn * v;
                    s[q + i * m] = sn * u + c * v;
                }
                s[p + q * m] = 0.0;
                s[q + p * m] = 0.0;
            }
        }
        if !rotated {
            break;
        }
    }
    let mut w: Vec<f64> = (0..m).map(|i| scale((s[i + i * m], 0.0), e).0).collect();
    w.sort_by(f64::total_cmp);
    if real {
        w
    } else {
        w.into_iter().step_by(2).collect()
    }
}

/// The inertia (positive, negative, zero) and the determinant of a symmetric integer matrix, exactly: Bareiss's
/// fraction-free elimination on the diagonal; when the diagonal left is zero, a row and column are first added to
/// another, a congruence of determinant 1. None if a number passes 128 bits.
pub fn exact(n: usize, a: &[i64]) -> Option<((usize, usize, usize), i128)> {
    let mut s: Vec<i128> = a.iter().map(|x| *x as i128).collect();
    let (mut prev, mut r) = (1i128, (0, 0, 0));
    for k in 0..n {
        if (k..n).all(|i| s[i + i * n] == 0) {
            let Some((i, j)) = (k..n).flat_map(|j| (j + 1..n).map(move |i| (i, j))).find(|(i, j)| s[i + j * n] != 0) else {
                r.2 = n - k;
                return Some((r, 0));
            };
            for t in k..n {
                s[j + t * n] = s[j + t * n].checked_add(s[i + t * n])?;
            }
            for t in k..n {
                s[t + j * n] = s[t + j * n].checked_add(s[t + i * n])?;
            }
        }
        let q = (k..n).find(|i| s[i + i * n] != 0)?;
        for t in 0..n {
            s.swap(k + t * n, q + t * n);
        }
        for t in 0..n {
            s.swap(t + k * n, t + q * n);
        }
        let p = s[k + k * n];
        if (p > 0) == (prev > 0) {
            r.0 += 1;
        } else {
            r.1 += 1;
        }
        for j in k + 1..n {
            for i in k + 1..n {
                let x = p.checked_mul(s[i + j * n])?.checked_sub(s[i + k * n].checked_mul(s[k + j * n])?)?;
                s[i + j * n] = x / prev;
            }
        }
        prev = p;
    }
    Some((r, prev))
}
