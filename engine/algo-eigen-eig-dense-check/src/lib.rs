//! `eig-check`: an independent checker for the outputs of `la.eig-dense`.
//!
//! It shares no code with the pack's `src/`. Everything here is written from the definitions
//! in SPEC.md (§3 conventions, §5 thresholds): residuals, orthogonality, structural rules, and,
//! for `condeig`, a second method (inverse iteration with our own complex LU).
//!
//! Conventions: column-major, leading dimension n. Complex arrays are interleaved f64:
//! element (i, j) has its real part at `2*(i + j*n)` and its imaginary part at `2*(i + j*n) + 1`.
//! Buffers may be longer than needed; only the first n*n (or n) entries are read.
//!
//! Every function returns `Ok(measure)`, the worst scaled ratio (a pass is `<= THRESH`), or `Err`
//! with a message naming the failed rule. Residuals and Gram matrices are accumulated with
//! compensated (error-free transformation) sums, so the measure is the residual of the given
//! floating-point outputs, not of our own rounding. The inputs are scaled by an exact power of 2
//! before any product, so no intermediate overflows.
//!
//! No `unsafe`, no panics: lengths are checked before indexing, and n is bounded by `MAX_N`.
//! A NaN or an infinity in any input or output is a refusal, and so is a NaN measure.
//!
//! # The eigenvalue-set test
//!
//! Residuals do not notice a lost eigenvalue (the same eigenpair returned twice has residual 0).
//! So every function that receives the eigenvalues of a nonsymmetric A (`real_eig_right/left`,
//! `complex_eig_right/left`, `real_eigvals`, `complex_eigvals`, `condeig`, `complex_condeig`)
//! also checks two similarity invariants. If the claimed values are the exact eigenvalues mu_i of
//! A + E, then sum mu = tr(A + E) and sum mu^2 = tr((A + E)^2), so
//!
//! ```text
//! |sum mu   - tr A  | <= sqrt(n) ||E||_F
//! |sum mu^2 - tr A^2| <= 2 ||A||_F ||E||_F + ||E||_F^2        (tr A^2, not ||A||_F^2: A nonsymmetric)
//! ```
//!
//! (|tr E| <= sqrt(n)||E||_F; |tr(AE)| <= ||A||_F||E||_F and |tr(E^2)| <= ||E||_F^2 by Cauchy-Schwarz.)
//! Each claimed value may also differ from mu_i by its own rounding, |lambda_i - mu_i| <=
//! r_i = 4 eps |lambda_i| + 2^-1074 (the output's rounding, a 2x2 block's eigenvalue formula, and
//! subnormal output); those r_i are subtracted first (sum r_i, and sum r_i (2|lambda_i| + r_i)).
//! The measure is the smallest ||E||_F the two identities then allow, in units of
//! 2 n eps ||A||_F, so a pass (<= THRESH) means "consistent with a backward error
//! ||E||_F <= 2 THRESH n eps ||A||_F". Why 2 THRESH: the eigenvalues of T are exact for
//! A + E with E = (ZT - AZ) Z^-1, so a Schur residual within THRESH n eps ||A||_F and Z orthogonal
//! to THRESH n eps give ||E||_F <= THRESH n eps ||A||_F (1 + O(n eps)); the factor 2 is margin.
//! The traces and the sums are compensated (Dot2), and A and the values are scaled together by a
//! power of 2, so nothing over- or underflows. The test is necessary, not sufficient: it catches a
//! lost or duplicated eigenvalue and any single eigenvalue error above about sqrt(n) 2 THRESH n eps
//! ||A||_F, not every error that preserves both sums.
//!
//! # condeig tolerance
//!
//! c_i = 1/|y_i^H x_i| (unit x_i, y_i) is recomputed by inverse iteration. To first order, a
//! backward error F moves x_i by at most ||F|| ||S_i|| (S_i the reduced resolvent; for
//! diagonalizable A, ||S_i|| <= sum_{j != i} c_j/|lambda_i - lambda_j|, since the spectral
//! projector P_j has norm c_j), and the same for y_i; and d c/c = c d|y^H x|. So
//! |d c_i|/c_i <= 2 c_i ||F|| ||S_i||. With ||F|| <= THRESH n eps ||A||_F for each of the two
//! computations (the claimed c and ours), the claim must satisfy
//!
//! ```text
//! |c_claimed - c_ours| / c_ours <= 1e-6 + 4 THRESH n eps c_ours ||A||_F sum_{j != i} c_j / |lambda_i - lambda_j|
//! ```
//!
//! where c_j is our own value for every eigenvalue that is checked, and the claimed c_j for one
//! that is skipped. The bound is a worst case and can be large: for [[1, b], [0, 1+g]] it grows
//! like n eps c^3 and passes 1 near c = 1e5, where backward stability alone no longer determines
//! c. (LAPACK's c is usually far better than that worst case, and sometimes hundreds of times
//! worse than 40 n eps c, so a tolerance of the form K n eps c would refuse right answers.) The
//! 1e-6 term covers the second-order terms. Eigenvalues
//! whose gap to another is below 1e-8 ||A||_F are skipped (inverse iteration cannot separate them,
//! and c may be infinite there); a skipped eigenvalue with a large claimed c makes its neighbours'
//! tolerance loose, which is the price of not trusting a cluster.
//!
//! Before that, each claimed value mu must be an eigenvalue of a nearby matrix: if mu is exact for
//! A + E then sigma_min(A - mu I) <= ||E||_2, so the checker needs a unit v (the inverse-iteration
//! eigenvector, else a few steps of inverse iteration on (A - mu I)^H (A - mu I)) with
//! ||(A - mu I) v|| <= max(1e-6 ||A||_F, 2 THRESH n eps ||A||_F + 4 eps |mu|), the set test's
//! budget for ||E||_F. A backward-stable value of an ill-conditioned eigenvalue can be far from
//! every eigenvalue of A (LAPACK's for Frank(20): c = 2e13), and is accepted; one off by more
//! is "not an eigenvalue".


use std::ops::{Add, Mul, Neg, Sub};

/// A measure above this fails.
pub const THRESH: f64 = 10.0;
/// eps = 2^-52.
pub const EPS: f64 = f64::EPSILON;
/// Largest n accepted (as the pack's MAX_N).
pub const MAX_N: usize = 8192;

// ---------------------------------------------------------------------------------------------
// complex numbers
// ---------------------------------------------------------------------------------------------

#[derive(Clone, Copy, Debug, PartialEq, Default)]
struct C {
    re: f64,
    im: f64,
}

impl C {
    const ZERO: C = C { re: 0.0, im: 0.0 };
    fn new(re: f64, im: f64) -> C {
        C { re, im }
    }
    fn conj(self) -> C {
        C::new(self.re, -self.im)
    }
    fn norm2(self) -> f64 {
        self.re * self.re + self.im * self.im
    }
    fn abs(self) -> f64 {
        self.re.hypot(self.im)
    }
    fn scale(self, s: f64) -> C {
        C::new(self.re * s, self.im * s)
    }
    /// Smith's division.
    fn div(self, d: C) -> C {
        if d.re.abs() >= d.im.abs() {
            let r = d.im / d.re;
            let den = d.re + d.im * r;
            C::new((self.re + self.im * r) / den, (self.im - self.re * r) / den)
        } else {
            let r = d.re / d.im;
            let den = d.re * r + d.im;
            C::new((self.re * r + self.im) / den, (self.im * r - self.re) / den)
        }
    }
    fn is_finite(self) -> bool {
        self.re.is_finite() && self.im.is_finite()
    }
}

impl Add for C {
    type Output = C;
    fn add(self, o: C) -> C {
        C::new(self.re + o.re, self.im + o.im)
    }
}
impl Sub for C {
    type Output = C;
    fn sub(self, o: C) -> C {
        C::new(self.re - o.re, self.im - o.im)
    }
}
impl Mul for C {
    type Output = C;
    fn mul(self, o: C) -> C {
        C::new(self.re * o.re - self.im * o.im, self.re * o.im + self.im * o.re)
    }
}
impl Neg for C {
    type Output = C;
    fn neg(self) -> C {
        C::new(-self.re, -self.im)
    }
}

// ---------------------------------------------------------------------------------------------
// compensated accumulation (TwoSum / TwoProduct via fma; Ogita, Rump and Oishi 2005, "Dot2")
// ---------------------------------------------------------------------------------------------

#[derive(Clone, Copy, Default)]
struct Acc {
    s: f64,
    c: f64,
}

impl Acc {
    #[inline]
    fn add(&mut self, x: f64) {
        // Adds x to the unevaluated sum s + c: the rounding error of s + x is added to c.
        // Ogita, Rump and Oishi 2005, Algorithm 3.1 (TwoSum), in the paper's order and letters,
        // [x, y] = TwoSum(a, b) with a = s and b = the argument.
        let (a, b) = (self.s, x);
        let x = a + b;
        let z = x - a;
        let y = (a - (x - z)) + (b - z);
        self.s = x;
        self.c += y;
    }
    #[inline]
    fn add_prod(&mut self, a: f64, b: f64) {
        // Ogita, Rump and Oishi 2005, Algorithm 3.5 (TwoProductFMA): p is the paper's x, e its y.
        let p = a * b;
        let e = a.mul_add(b, -p);
        self.add(p);
        self.c += e;
    }
    fn value(&self) -> f64 {
        self.s + self.c
    }
}

#[derive(Clone, Copy, Default)]
struct CAcc {
    re: Acc,
    im: Acc,
}

impl CAcc {
    #[inline]
    fn add_prod(&mut self, a: C, b: C) {
        self.re.add_prod(a.re, b.re);
        self.re.add_prod(-a.im, b.im);
        self.im.add_prod(a.re, b.im);
        self.im.add_prod(a.im, b.re);
    }
    #[inline]
    fn add(&mut self, x: C) {
        self.re.add(x.re);
        self.im.add(x.im);
    }
    fn value(&self) -> C {
        C::new(self.re.value(), self.im.value())
    }
}

/// Scaled sum of squares (as dnrm2), no overflow or harmful underflow.
struct Nrm {
    scale: f64,
    ssq: f64,
}

impl Nrm {
    fn new() -> Nrm {
        Nrm { scale: 0.0, ssq: 1.0 }
    }
    fn push(&mut self, x: f64) {
        let ax = x.abs();
        if ax == 0.0 {
            return;
        }
        if !ax.is_finite() {
            self.scale = f64::INFINITY;
            return;
        }
        if self.scale < ax {
            let r = self.scale / ax;
            self.ssq = 1.0 + self.ssq * r * r;
            self.scale = ax;
        } else {
            let r = ax / self.scale;
            self.ssq += r * r;
        }
    }
    fn pushc(&mut self, z: C) {
        self.push(z.re);
        self.push(z.im);
    }
    fn get(&self) -> f64 {
        if self.scale == 0.0 {
            0.0
        } else {
            self.scale * self.ssq.sqrt()
        }
    }
}

fn fro_real(x: &[f64]) -> f64 {
    let mut n = Nrm::new();
    for &v in x {
        n.push(v);
    }
    n.get()
}

fn fro_c(x: &[C]) -> f64 {
    let mut n = Nrm::new();
    for &v in x {
        n.pushc(v);
    }
    n.get()
}

/// num/den with 0/0 = 0 and x/0 = inf.
fn ratio(num: f64, den: f64) -> f64 {
    if num == 0.0 {
        0.0
    } else if den == 0.0 {
        f64::INFINITY
    } else {
        num / den
    }
}

/// An exact power of 2, s, with s * amax in [1, 2) when that is representable (s is normal).
fn pow2_scale(amax: f64) -> f64 {
    if amax == 0.0 || !amax.is_finite() {
        return 1.0;
    }
    let e = exponent(amax);
    let k = (-e).clamp(-1022, 1023);
    f64::from_bits(((k + 1023) as u64) << 52)
}

/// floor(log2(|x|)) for finite nonzero x.
fn exponent(x: f64) -> i64 {
    let bits = x.abs().to_bits();
    let ef = ((bits >> 52) & 0x7ff) as i64;
    if ef == 0 {
        let m = bits & ((1u64 << 52) - 1);
        if m == 0 {
            return -1075;
        }
        let top = 63 - m.leading_zeros() as i64; // position of the top bit
        top - 1074
    } else {
        ef - 1023
    }
}

/// x * 2^e, in steps that do not overflow before the last.
fn ldexp(mut x: f64, mut e: i64) -> f64 {
    let big = f64::from_bits(((1000 + 1023) as u64) << 52);
    let small = f64::from_bits(((-1000i64 + 1023) as u64) << 52);
    while e > 1000 {
        x *= big;
        e -= 1000;
    }
    while e < -1000 {
        x *= small;
        e += 1000;
    }
    x * f64::from_bits(((e + 1023) as u64) << 52)
}

// ---------------------------------------------------------------------------------------------
// validation
// ---------------------------------------------------------------------------------------------

fn dims(n: usize) -> Result<usize, String> {
    if n > MAX_N {
        return Err(format!("n = {n} exceeds MAX_N = {MAX_N}"));
    }
    Ok(n * n)
}

fn need(name: &str, len: usize, want: usize) -> Result<(), String> {
    if len < want {
        Err(format!("{name}: length {len} < required {want}"))
    } else {
        Ok(())
    }
}

fn finite(name: &str, x: &[f64]) -> Result<(), String> {
    match x.iter().position(|v| !v.is_finite()) {
        Some(p) => Err(format!("{name}: non-finite value at flat index {p}")),
        None => Ok(()),
    }
}

fn to_c(x: &[f64], count: usize) -> Vec<C> {
    (0..count).map(|k| C::new(x[2 * k], x[2 * k + 1])).collect()
}

fn amax_real(x: &[f64]) -> f64 {
    x.iter().fold(0.0f64, |m, v| m.max(v.abs()))
}

fn amax_c(x: &[C]) -> f64 {
    x.iter().fold(0.0f64, |m, v| m.max(v.re.abs()).max(v.im.abs()))
}

// ---------------------------------------------------------------------------------------------
// compensated residuals and Gram matrices
// ---------------------------------------------------------------------------------------------

/// ||X Y - U W||_F for real n x n matrices.
fn res_real(n: usize, x: &[f64], y: &[f64], u: &[f64], w: &[f64]) -> f64 {
    let mut nrm = Nrm::new();
    let mut acc = vec![Acc::default(); n];
    for j in 0..n {
        acc.iter_mut().for_each(|a| *a = Acc::default());
        for k in 0..n {
            let ykj = y[k + j * n];
            if ykj != 0.0 {
                for (a, &xv) in acc.iter_mut().zip(&x[k * n..k * n + n]) {
                    a.add_prod(xv, ykj);
                }
            }
            let wkj = w[k + j * n];
            if wkj != 0.0 {
                for (a, &uv) in acc.iter_mut().zip(&u[k * n..k * n + n]) {
                    a.add_prod(-uv, wkj);
                }
            }
        }
        for a in &acc {
            nrm.push(a.value());
        }
    }
    nrm.get()
}

/// ||X Y - U W||_F for complex n x n matrices.
fn res_c(n: usize, x: &[C], y: &[C], u: &[C], w: &[C]) -> f64 {
    let mut nrm = Nrm::new();
    let mut acc = vec![CAcc::default(); n];
    for j in 0..n {
        acc.iter_mut().for_each(|a| *a = CAcc::default());
        for k in 0..n {
            let ykj = y[k + j * n];
            if ykj != C::ZERO {
                for (a, &xv) in acc.iter_mut().zip(&x[k * n..k * n + n]) {
                    a.add_prod(xv, ykj);
                }
            }
            let wkj = w[k + j * n];
            if wkj != C::ZERO {
                for (a, &uv) in acc.iter_mut().zip(&u[k * n..k * n + n]) {
                    a.add_prod(-uv, wkj);
                }
            }
        }
        for a in &acc {
            nrm.pushc(a.value());
        }
    }
    nrm.get()
}

/// ||Z^T Z - I||_F, real, n x n.
fn orth_real(n: usize, z: &[f64]) -> f64 {
    let mut nrm = Nrm::new();
    for j in 0..n {
        let zj = &z[j * n..j * n + n];
        for i in 0..=j {
            let zi = &z[i * n..i * n + n];
            let mut a = Acc::default();
            for (p, q) in zi.iter().zip(zj) {
                a.add_prod(*p, *q);
            }
            if i == j {
                a.add(-1.0);
                nrm.push(a.value());
            } else {
                let v = a.value();
                nrm.push(v);
                nrm.push(v);
            }
        }
    }
    nrm.get()
}

/// ||Z^H Z - I||_F, complex, n x n.
fn orth_c(n: usize, z: &[C]) -> f64 {
    let mut nrm = Nrm::new();
    for j in 0..n {
        let zj = &z[j * n..j * n + n];
        for i in 0..=j {
            let zi = &z[i * n..i * n + n];
            let mut a = CAcc::default();
            for (p, q) in zi.iter().zip(zj) {
                a.add_prod(p.conj(), *q);
            }
            if i == j {
                a.add(C::new(-1.0, 0.0));
                nrm.pushc(a.value());
            } else {
                let v = a.value();
                nrm.pushc(v);
                nrm.pushc(v);
            }
        }
    }
    nrm.get()
}

/// Accurate 2-norm of a complex vector.
fn vnorm(x: &[C]) -> f64 {
    let s = amax_c(x);
    if s == 0.0 || !s.is_finite() {
        return s;
    }
    let sc = pow2_scale(s);
    let mut a = Acc::default();
    for v in x {
        let (r, i) = (v.re * sc, v.im * sc);
        a.add_prod(r, r);
        a.add_prod(i, i);
    }
    a.value().sqrt() / sc
}

fn check_measure(what: &str, m: f64) -> Result<(), String> {
    if m.is_nan() || m > THRESH {
        Err(format!("{what} = {m:.3e} exceeds THRESH = {THRESH}"))
    } else {
        Ok(())
    }
}

// ---------------------------------------------------------------------------------------------
// Schur and Hessenberg
// ---------------------------------------------------------------------------------------------

/// Real Schur form A = Z T Z^T: residual ||AZ - ZT||_F/(||A||_F n eps), orthogonality
/// ||Z^T Z - I||_F/(n eps), T quasi-triangular with standardized 2x2 blocks (SPEC §3).
pub fn real_schur(a: &[f64], n: usize, t: &[f64], z: &[f64]) -> Result<f64, String> {
    let nn = dims(n)?;
    need("a", a.len(), nn)?;
    need("t", t.len(), nn)?;
    need("z", z.len(), nn)?;
    let (a, t, z) = (&a[..nn], &t[..nn], &z[..nn]);
    finite("a", a)?;
    finite("t", t)?;
    finite("z", z)?;
    if n == 0 {
        return Ok(0.0);
    }
    quasi_triangular(t, n)?;
    let s = pow2_scale(amax_real(a));
    let as_: Vec<f64> = a.iter().map(|v| v * s).collect();
    let ts: Vec<f64> = t.iter().map(|v| v * s).collect();
    let nf = n as f64;
    let r = ratio(res_real(n, &as_, z, z, &ts), fro_real(&as_) * nf * EPS);
    check_measure("Schur residual ||AZ-ZT||_F/(||A||_F n eps)", r)?;
    let o = ratio(orth_real(n, z), nf * EPS);
    check_measure("orthogonality ||Z^T Z - I||_F/(n eps)", o)?;
    Ok(r.max(o))
}

/// T (n x n, n >= 1) is quasi-triangular with standardized 2x2 blocks: zero below the
/// subdiagonal, no two consecutive nonzero subdiagonals, and each block [[a, b], [c, a]], b c < 0.
fn quasi_triangular(t: &[f64], n: usize) -> Result<(), String> {
    for j in 0..n {
        for i in j + 2..n {
            if t[i + j * n] != 0.0 {
                return Err(format!("T[{i},{j}] = {:e} is nonzero below the subdiagonal", t[i + j * n]));
            }
        }
    }
    for j in 0..n.saturating_sub(1) {
        let sub = t[j + 1 + j * n];
        if sub == 0.0 {
            continue;
        }
        if j + 2 < n && t[j + 2 + (j + 1) * n] != 0.0 {
            return Err(format!(
                "T has consecutive nonzero subdiagonals T[{},{j}] and T[{},{}]",
                j + 1,
                j + 2,
                j + 1
            ));
        }
        let (d0, d1, sup) = (t[j + j * n], t[j + 1 + (j + 1) * n], t[j + (j + 1) * n]);
        if d0 != d1 {
            return Err(format!("2x2 block at {j} not standardized: unequal diagonal {d0:e} and {d1:e}"));
        }
        if sup == 0.0 || (sup > 0.0) == (sub > 0.0) {
            return Err(format!(
                "2x2 block at {j} not standardized: T[{},{j}]*T[{j},{}] >= 0 (real eigenvalues; must be split)",
                j + 1,
                j + 1
            ));
        }
    }
    Ok(())
}

/// dgees/dhseqr's (wr, wi) against the real Schur form T: T quasi-triangular as in `real_schur`,
/// (wr, wi) in dgeev's pair layout, and in T's order: a 1x1 block t_jj gives wr[j] = t_jj (to
/// 4 eps |t_jj|) and wi[j] = 0 exactly; a 2x2 block [[a, b], [c, a]] starting at j gives a pair
/// at j with wr[j] = a and wi[j] = sqrt(|b|) sqrt(|c|), each to 4 eps ||block||_F (plus the
/// reference's own rounding, 2 eps |wi|, and 2^-1073 for subnormal blocks). Each block is scaled by a
/// power of 2 first. Measure: the worst error over its allowance, times THRESH.
pub fn real_schur_eigs(t: &[f64], n: usize, wr: &[f64], wi: &[f64]) -> Result<f64, String> {
    let nn = dims(n)?;
    need("t", t.len(), nn)?;
    need("wr", wr.len(), n)?;
    need("wi", wi.len(), n)?;
    let (t, wr, wi) = (&t[..nn], &wr[..n], &wi[..n]);
    finite("t", t)?;
    finite("wr", wr)?;
    finite("wi", wi)?;
    if n == 0 {
        return Ok(0.0);
    }
    quasi_triangular(t, n)?;
    let (_, first) = parse_pairs(n, wr, wi)?;
    let tiny = f64::from_bits(1);
    let mut worst = 0.0f64;
    let mut j = 0;
    while j < n {
        let block2 = j + 1 < n && t[j + 1 + j * n] != 0.0;
        if block2 != first[j] {
            return Err(if block2 {
                format!("T has a 2x2 block at {j} but (wr, wi) has a real eigenvalue there (wi[{j}] = 0)")
            } else {
                format!("T has a 1x1 block at {j} but wi[{j}] = {:e} starts a complex pair", wi[j])
            });
        }
        if !block2 {
            let d = t[j + j * n];
            let s = pow2_scale(d.abs());
            let err = (wr[j] * s - d * s).abs();
            let m = THRESH * ratio(err, 4.0 * EPS * (d * s).abs() + 2.0 * tiny * s);
            if !(m <= THRESH) {
                return Err(format!("wr[{j}] = {:e} is not T[{j},{j}] = {d:e} (to 4 ulps)", wr[j]));
            }
            worst = worst.max(m);
            j += 1;
            continue;
        }
        let (a, c, b) = (t[j + j * n], t[j + 1 + j * n], t[j + (j + 1) * n]);
        let s = pow2_scale(a.abs().max(b.abs()).max(c.abs()));
        let (as_, bs, cs) = (a * s, b * s, c * s);
        let mut nr = Nrm::new();
        for x in [as_, bs, cs, as_] {
            nr.push(x);
        }
        let nb = nr.get();
        let im = bs.abs().sqrt() * cs.abs().sqrt();
        let allow_re = 4.0 * EPS * nb + 2.0 * tiny * s;
        let allow_im = allow_re + 2.0 * EPS * im;
        let mr = THRESH * ratio((wr[j] * s - as_).abs(), allow_re);
        let mi = THRESH * ratio((wi[j] * s - im).abs(), allow_im);
        if !(mr <= THRESH) || !(mi <= THRESH) {
            return Err(format!(
                "(wr, wi)[{j}] = ({:e}, {:e}) is not the eigenvalue {a:e} + i sqrt(|{b:e} * {c:e}|) of T's 2x2 block at {j} (to 4 ulps of the block)",
                wr[j], wi[j]
            ));
        }
        worst = worst.max(mr).max(mi);
        j += 2;
    }
    Ok(worst)
}

/// Complex Schur form A = Z T Z^H (interleaved): T exactly upper triangular, residual, unitarity.
pub fn complex_schur(a: &[f64], n: usize, t: &[f64], z: &[f64]) -> Result<f64, String> {
    let nn = dims(n)?;
    need("a", a.len(), 2 * nn)?;
    need("t", t.len(), 2 * nn)?;
    need("z", z.len(), 2 * nn)?;
    finite("a", &a[..2 * nn])?;
    finite("t", &t[..2 * nn])?;
    finite("z", &z[..2 * nn])?;
    if n == 0 {
        return Ok(0.0);
    }
    let (a, t, z) = (to_c(a, nn), to_c(t, nn), to_c(z, nn));
    for j in 0..n {
        for i in j + 1..n {
            if t[i + j * n] != C::ZERO {
                return Err(format!("complex T[{i},{j}] is nonzero below the diagonal"));
            }
        }
    }
    let s = pow2_scale(amax_c(&a));
    let as_: Vec<C> = a.iter().map(|v| v.scale(s)).collect();
    let ts: Vec<C> = t.iter().map(|v| v.scale(s)).collect();
    let nf = n as f64;
    let r = ratio(res_c(n, &as_, &z, &z, &ts), fro_c(&as_) * nf * EPS);
    check_measure("complex Schur residual ||AZ-ZT||_F/(||A||_F n eps)", r)?;
    let o = ratio(orth_c(n, &z), nf * EPS);
    check_measure("unitarity ||Z^H Z - I||_F/(n eps)", o)?;
    Ok(r.max(o))
}

/// Hessenberg form A = Q H Q^T: H exactly zero below the subdiagonal, residual, orthogonality.
pub fn hessenberg(a: &[f64], n: usize, h: &[f64], q: &[f64]) -> Result<f64, String> {
    let nn = dims(n)?;
    need("a", a.len(), nn)?;
    need("h", h.len(), nn)?;
    need("q", q.len(), nn)?;
    let (a, h, q) = (&a[..nn], &h[..nn], &q[..nn]);
    finite("a", a)?;
    finite("h", h)?;
    finite("q", q)?;
    for j in 0..n {
        for i in j + 2..n {
            if h[i + j * n] != 0.0 {
                return Err(format!("H[{i},{j}] = {:e} is nonzero below the subdiagonal", h[i + j * n]));
            }
        }
    }
    if n == 0 {
        return Ok(0.0);
    }
    let s = pow2_scale(amax_real(a));
    let as_: Vec<f64> = a.iter().map(|v| v * s).collect();
    let hs: Vec<f64> = h.iter().map(|v| v * s).collect();
    let nf = n as f64;
    let r = ratio(res_real(n, &as_, q, q, &hs), fro_real(&as_) * nf * EPS);
    check_measure("Hessenberg residual ||AQ-QH||_F/(||A||_F n eps)", r)?;
    let o = ratio(orth_real(n, q), nf * EPS);
    check_measure("orthogonality ||Q^T Q - I||_F/(n eps)", o)?;
    Ok(r.max(o))
}

// ---------------------------------------------------------------------------------------------
// eigenvectors
// ---------------------------------------------------------------------------------------------

/// Parses dgeev's (wr, wi) layout into complex eigenvalues; `first[j]` marks the first of a pair.
fn parse_pairs(n: usize, wr: &[f64], wi: &[f64]) -> Result<(Vec<C>, Vec<bool>), String> {
    let mut lam = vec![C::ZERO; n];
    let mut first = vec![false; n];
    let mut j = 0;
    while j < n {
        if wi[j] == 0.0 {
            lam[j] = C::new(wr[j], 0.0);
            j += 1;
            continue;
        }
        if wi[j] < 0.0 {
            return Err(format!("pair layout: wi[{j}] = {:e} < 0 starts a pair (must be > 0)", wi[j]));
        }
        if j + 1 >= n {
            return Err(format!("pair layout: wi[{j}] > 0 in the last position (no partner)"));
        }
        if wi[j + 1] != -wi[j] {
            return Err(format!("pair layout: wi[{}] = {:e} is not -wi[{j}] = {:e}", j + 1, wi[j + 1], -wi[j]));
        }
        if wr[j + 1] != wr[j] {
            return Err(format!("pair layout: wr[{}] = {:e} differs from wr[{j}] = {:e}", j + 1, wr[j + 1], wr[j]));
        }
        lam[j] = C::new(wr[j], wi[j]);
        lam[j + 1] = C::new(wr[j], -wi[j]);
        first[j] = true;
        j += 2;
    }
    Ok((lam, first))
}

/// d - r if d is finite (0 if negative), else infinity (an overflow or NaN in d is a refusal).
fn excess(d: f64, r: f64) -> f64 {
    if d.is_finite() {
        (d - r).max(0.0)
    } else {
        f64::INFINITY
    }
}

/// The eigenvalue-set test (see the crate doc): the trace and tr(A^2) against the claimed values
/// `lam` of the complex n x n `a` (unscaled). Returns the larger of the two measures.
fn eig_set(n: usize, a: &[C], lam: &[C]) -> Result<f64, String> {
    if n == 0 {
        return Ok(0.0);
    }
    let s = pow2_scale(amax_c(a).max(amax_c(lam)));
    let a: Vec<C> = a.iter().map(|z| z.scale(s)).collect();
    let lam: Vec<C> = lam.iter().map(|z| z.scale(s)).collect();
    let na = fro_c(&a);
    let mut t1 = CAcc::default();
    let mut t2 = CAcc::default();
    for i in 0..n {
        t1.add(a[i + i * n]);
        for k in 0..n {
            t2.add_prod(a[i + k * n], a[k + i * n]);
        }
    }
    // rounding allowance of each claimed value: r = 4 eps |lambda| + 2^-1074 (in scaled units)
    let eta = f64::from_bits(1) * s;
    let (mut r1, mut r2) = (0.0f64, 0.0f64);
    for l in &lam {
        t1.add(-*l);
        t2.add_prod(-*l, *l);
        let al = l.abs();
        let r = 4.0 * EPS * al + eta;
        r1 += r;
        r2 += r * (2.0 * al + r);
    }
    let nf = n as f64;
    let unit = 2.0 * nf * EPS * na;
    let d1 = excess(t1.value().abs(), r1);
    let m1 = ratio(d1, nf.sqrt() * unit);
    check_measure("eigenvalue set: |sum(lambda) - tr A| as a backward error /(2 n eps ||A||_F)", m1)?;
    let d2 = excess(t2.value().abs(), r2);
    // the smallest e >= 0 with d2 <= 2 ||A||_F e + e^2
    let e = if d2 == 0.0 {
        0.0
    } else if !d2.is_finite() {
        f64::INFINITY
    } else {
        d2 / (na + (na * na + d2).sqrt())
    };
    let m2 = ratio(e, unit);
    check_measure("eigenvalue set: |sum(lambda^2) - tr(A^2)| as a backward error /(2 n eps ||A||_F)", m2)?;
    Ok(m1.max(m2))
}

/// dgeev eigenvalues alone (`eigvals`): the pair layout (a complex pair adjacent, positive
/// imaginary part first, the second its exact conjugate) and the eigenvalue-set test (crate doc).
pub fn real_eigvals(a: &[f64], n: usize, wr: &[f64], wi: &[f64]) -> Result<f64, String> {
    let nn = dims(n)?;
    need("a", a.len(), nn)?;
    need("wr", wr.len(), n)?;
    need("wi", wi.len(), n)?;
    let (a, wr, wi) = (&a[..nn], &wr[..n], &wi[..n]);
    finite("a", a)?;
    finite("wr", wr)?;
    finite("wi", wi)?;
    if n == 0 {
        return Ok(0.0);
    }
    let (lam, _) = parse_pairs(n, wr, wi)?;
    let ac: Vec<C> = a.iter().map(|x| C::new(*x, 0.0)).collect();
    eig_set(n, &ac, &lam)
}

/// zgeev eigenvalues alone (`zeigvals`, interleaved A and w): the eigenvalue-set test (crate doc).
pub fn complex_eigvals(a: &[f64], n: usize, w: &[f64]) -> Result<f64, String> {
    let nn = dims(n)?;
    need("a", a.len(), 2 * nn)?;
    need("w", w.len(), 2 * n)?;
    finite("a", &a[..2 * nn])?;
    finite("w", &w[..2 * n])?;
    if n == 0 {
        return Ok(0.0);
    }
    eig_set(n, &to_c(a, nn), &to_c(w, n))
}

/// The component of largest modulus (up to a 10 n eps tie margin) is real (|im| <= n eps |v_k|),
/// and positive if `positive`.
fn largest_real(col: &[C], positive: bool, j: usize) -> Result<(), String> {
    let n = col.len() as f64;
    let maxsq = col.iter().fold(0.0f64, |m, v| m.max(v.norm2()));
    if maxsq == 0.0 {
        return Err(format!("eigenvector {j} is zero"));
    }
    let ok = col.iter().any(|v| {
        v.norm2() >= maxsq * (1.0 - 10.0 * n * EPS)
            && v.im.abs() <= n * EPS * v.abs()
            && (!positive || v.re > 0.0)
    });
    if ok {
        Ok(())
    } else if positive {
        Err(format!("eigenvector {j}: its largest component is not real and positive"))
    } else {
        Err(format!("eigenvector {j}: its largest component is not real"))
    }
}

fn unit_norm(v: &[C], j: usize) -> Result<f64, String> {
    let n = v.len() as f64;
    let nr = vnorm(v);
    let m = (nr - 1.0).abs() / (n * EPS);
    if !(m <= THRESH) {
        Err(format!("eigenvector {j} has 2-norm {nr:.17} (|norm-1|/(n eps) = {m:.3e} > {THRESH})"))
    } else {
        Ok(m)
    }
}

/// Residual ratio of eigenpairs: right ||AV - V L||_F, left ||A^H Y - Y conj(L)||_F
/// (= ||Y^H A - L Y^H||_F), over ||A||_F ||V||_F n eps. `a` and `lam` already scaled alike.
fn eig_residual(n: usize, a: &[C], lam: &[C], v: &[C], left: bool) -> f64 {
    let mut nrm = Nrm::new();
    let mut acc = vec![CAcc::default(); n];
    for j in 0..n {
        let vj = &v[j * n..j * n + n];
        acc.iter_mut().for_each(|x| *x = CAcc::default());
        if left {
            for (i, ai) in acc.iter_mut().enumerate() {
                for (p, q) in a[i * n..i * n + n].iter().zip(vj) {
                    ai.add_prod(p.conj(), *q);
                }
            }
        } else {
            for (k, vk) in vj.iter().enumerate() {
                if *vk == C::ZERO {
                    continue;
                }
                for (x, av) in acc.iter_mut().zip(&a[k * n..k * n + n]) {
                    x.add_prod(*av, *vk);
                }
            }
        }
        let l = if left { lam[j].conj() } else { lam[j] };
        for (x, vi) in acc.iter_mut().zip(vj) {
            x.add_prod(-l, *vi);
            nrm.pushc(x.value());
        }
    }
    ratio(nrm.get(), fro_c(a) * fro_c(v) * n as f64 * EPS)
}

fn real_eig_vecs(a: &[f64], n: usize, wr: &[f64], wi: &[f64], vr: &[f64], left: bool) -> Result<f64, String> {
    let nn = dims(n)?;
    need("a", a.len(), nn)?;
    need("wr", wr.len(), n)?;
    need("wi", wi.len(), n)?;
    need("v", vr.len(), nn)?;
    let (a, wr, wi, vr) = (&a[..nn], &wr[..n], &wi[..n], &vr[..nn]);
    finite("a", a)?;
    finite("wr", wr)?;
    finite("wi", wi)?;
    finite("v", vr)?;
    if n == 0 {
        return Ok(0.0);
    }
    let (lam, first) = parse_pairs(n, wr, wi)?;
    let mut v = vec![C::ZERO; nn];
    let mut j = 0;
    while j < n {
        if first[j] {
            for i in 0..n {
                let z = C::new(vr[i + j * n], vr[i + (j + 1) * n]);
                v[i + j * n] = z;
                v[i + (j + 1) * n] = z.conj();
            }
            j += 2;
        } else {
            for i in 0..n {
                v[i + j * n] = C::new(vr[i + j * n], 0.0);
            }
            j += 1;
        }
    }
    let mut worst = 0.0f64;
    for j in 0..n {
        let col = &v[j * n..j * n + n];
        worst = worst.max(unit_norm(col, j)?);
        if first[j] {
            largest_real(col, false, j)?;
        }
    }
    let s = pow2_scale(amax_real(a));
    let ac: Vec<C> = a.iter().map(|x| C::new(x * s, 0.0)).collect();
    let ls: Vec<C> = lam.iter().map(|x| x.scale(s)).collect();
    let r = eig_residual(n, &ac, &ls, &v, left);
    check_measure(
        if left {
            "left residual ||Y^H A - L Y^H||_F/(||A||_F ||Y||_F n eps)"
        } else {
            "right residual ||AV - VL||_F/(||A||_F ||V||_F n eps)"
        },
        r,
    )?;
    let ac: Vec<C> = a.iter().map(|x| C::new(*x, 0.0)).collect();
    let m = eig_set(n, &ac, &lam)?;
    Ok(worst.max(r).max(m))
}

/// dgeev right eigenvectors in the packed real layout (SPEC §3): pair layout, unit columns, a
/// pair's largest component real, the residual, and the eigenvalue-set test (crate doc).
pub fn real_eig_right(a: &[f64], n: usize, wr: &[f64], wi: &[f64], vr: &[f64]) -> Result<f64, String> {
    real_eig_vecs(a, n, wr, wi, vr, false)
}

/// dgeev left eigenvectors (u^H A = lambda u^H) in the packed real layout.
pub fn real_eig_left(a: &[f64], n: usize, wr: &[f64], wi: &[f64], vl: &[f64]) -> Result<f64, String> {
    real_eig_vecs(a, n, wr, wi, vl, true)
}

fn complex_eig_vecs(a: &[f64], n: usize, w: &[f64], v: &[f64], left: bool) -> Result<f64, String> {
    let nn = dims(n)?;
    need("a", a.len(), 2 * nn)?;
    need("w", w.len(), 2 * n)?;
    need("v", v.len(), 2 * nn)?;
    finite("a", &a[..2 * nn])?;
    finite("w", &w[..2 * n])?;
    finite("v", &v[..2 * nn])?;
    if n == 0 {
        return Ok(0.0);
    }
    let (a, w, v) = (to_c(a, nn), to_c(w, n), to_c(v, nn));
    let mut worst = 0.0f64;
    for j in 0..n {
        let col = &v[j * n..j * n + n];
        worst = worst.max(unit_norm(col, j)?);
        largest_real(col, true, j)?;
    }
    let s = pow2_scale(amax_c(&a));
    let ac: Vec<C> = a.iter().map(|x| x.scale(s)).collect();
    let ls: Vec<C> = w.iter().map(|x| x.scale(s)).collect();
    let r = eig_residual(n, &ac, &ls, &v, left);
    check_measure(if left { "complex left residual" } else { "complex right residual" }, r)?;
    let m = eig_set(n, &a, &w)?;
    Ok(worst.max(r).max(m))
}

/// zgeev right eigenvectors: unit norm, largest component real and positive, the residual, and
/// the eigenvalue-set test (crate doc).
pub fn complex_eig_right(a: &[f64], n: usize, w: &[f64], vr: &[f64]) -> Result<f64, String> {
    complex_eig_vecs(a, n, w, vr, false)
}

/// zgeev left eigenvectors (u^H A = lambda u^H), same normalization.
pub fn complex_eig_left(a: &[f64], n: usize, w: &[f64], vl: &[f64]) -> Result<f64, String> {
    complex_eig_vecs(a, n, w, vl, true)
}

// ---------------------------------------------------------------------------------------------
// symmetric / Hermitian
// ---------------------------------------------------------------------------------------------

/// z/|z| for z != 0, without overflow or underflow (z scaled by a power of 2 first).
fn unit_phase(z: C) -> C {
    let m = z.re.abs().max(z.im.abs());
    if m == 0.0 {
        return C::new(1.0, 0.0);
    }
    let w = z.scale(pow2_scale(m)); // max(|re|, |im|) >= 2^-51 even for the smallest subnormal
    w.scale(1.0 / w.abs())
}

/// Householder tridiagonalization of a full Hermitian matrix (both triangles filled, scaled so
/// that max |a_ij| is in [1, 2)); returns the diagonal and the squared subdiagonal.
///
/// Each column x below the diagonal is scaled by a power of 2 to max |x_i| in [1, 2) before the
/// reflector is formed (H = I - beta v v^H does not depend on the scale of v), so v^H v >= 1
/// never underflows and beta <= 2. A squared subdiagonal entry may still underflow; that is a
/// change below 2^-537 in a matrix of norm >= 1, far inside the Sturm tolerance.
fn tridiag_herm(mut a: Vec<C>, n: usize) -> (Vec<f64>, Vec<f64>) {
    let mut e2 = vec![0.0; n.saturating_sub(1)];
    let mut v = vec![C::ZERO; n];
    let mut p = vec![C::ZERO; n];
    for k in 0..n.saturating_sub(2) {
        let lo = k + 1;
        let m = n - lo;
        let x = &a[lo + k * n..n + k * n];
        let mut nr = Nrm::new();
        x.iter().for_each(|z| nr.pushc(*z));
        let xn = nr.get();
        if xn == 0.0 {
            continue;
        }
        let sx = pow2_scale(amax_c(x));
        for (vi, xi) in v[..m].iter_mut().zip(x) {
            *vi = xi.scale(sx); // exact unless an entry far below the column's max underflows
        }
        let mut nu = Nrm::new();
        v[..m].iter().for_each(|z| nu.pushc(*z));
        let alpha = unit_phase(v[0]).scale(-nu.get());
        v[0] = v[0] - alpha; // |v[0]| >= |alpha| >= 1: no cancellation
        let vhv: f64 = v[..m].iter().map(|z| z.norm2()).sum();
        let beta = 2.0 / vhv;
        p[..m].iter_mut().for_each(|z| *z = C::ZERO);
        for c in 0..m {
            let vc = v[c];
            let col = &a[lo + (lo + c) * n..n + (lo + c) * n];
            for (pi, bv) in p[..m].iter_mut().zip(col) {
                *pi = *pi + *bv * vc;
            }
        }
        let mut vhw = C::ZERO;
        for i in 0..m {
            p[i] = p[i].scale(beta);
            vhw = vhw + v[i].conj() * p[i];
        }
        let kk = 0.5 * beta * vhw.re;
        for i in 0..m {
            p[i] = p[i] - v[i].scale(kk);
        }
        for c in 0..m {
            let (vc, qc) = (v[c].conj(), p[c].conj());
            let base = lo + (lo + c) * n;
            for r in 0..m {
                let cur = a[base + r];
                a[base + r] = cur - v[r] * qc - p[r] * vc;
            }
        }
        e2[k] = xn * xn;
    }
    if n >= 2 {
        e2[n - 2] = a[n - 1 + (n - 2) * n].norm2();
    }
    let d = (0..n).map(|i| a[i + i * n].re).collect();
    (d, e2)
}

/// Number of eigenvalues of the symmetric tridiagonal (d, e2) that are < x (Sturm count).
fn sturm(d: &[f64], e2: &[f64], x: f64) -> usize {
    let pivmin = f64::MIN_POSITIVE * e2.iter().fold(1.0f64, |m, v| m.max(*v));
    let mut cnt = 0;
    let mut q = 1.0f64;
    for (i, di) in d.iter().enumerate() {
        q = if i == 0 { di - x } else { di - x - e2[i - 1] / q };
        if q.abs() <= pivmin {
            q = -pivmin;
        }
        if q < 0.0 {
            cnt += 1;
        }
    }
    cnt
}

/// Shared part of sym_eig / herm_eig once the full Hermitian A (scaled by s) is built.
fn herm_core(n: usize, a: Vec<C>, s: f64, w: &[f64], v: Option<Vec<C>>) -> Result<f64, String> {
    let nf = n as f64;
    let ws: Vec<f64> = w.iter().map(|x| x * s).collect();
    let na = fro_c(&a);
    match v {
        Some(v) => {
            let mut lam = vec![C::ZERO; n * n];
            for i in 0..n {
                lam[i + i * n] = C::new(ws[i], 0.0);
            }
            let r = ratio(res_c(n, &a, &v, &v, &lam), na * nf * EPS);
            check_measure("residual ||AV - V diag(w)||_F/(||A||_F n eps)", r)?;
            let o = ratio(orth_c(n, &v), nf * EPS);
            check_measure("orthogonality ||V^H V - I||_F/(n eps)", o)?;
            Ok(r.max(o))
        }
        None => {
            let mut tr = Acc::default();
            let mut ss = Acc::default();
            for i in 0..n {
                tr.add(a[i + i * n].re);
                tr.add(-ws[i]);
                ss.add_prod(ws[i], ws[i]);
            }
            for z in &a {
                ss.add_prod(-z.re, z.re);
                ss.add_prod(-z.im, z.im);
            }
            let m1 = ratio(tr.value().abs(), nf.sqrt() * nf * EPS * na);
            check_measure("trace |sum(w) - tr A|/(sqrt(n) n eps ||A||_F)", m1)?;
            let m2 = ratio(ss.value().abs(), 2.0 * nf.sqrt() * nf * EPS * na * na);
            check_measure("|sum(w^2) - ||A||_F^2|/(2 sqrt(n) n eps ||A||_F^2)", m2)?;
            if na == 0.0 {
                return Ok(m1.max(m2)); // A = 0: the sum of squares already forced every w_i = 0
            }
            // Weyl: the sorted eigenvalues lambda_i must satisfy |lambda_i - w_i| <= tol.
            let (d, e2) = tridiag_herm(a, n);
            let tol = THRESH * nf * EPS * na;
            for (i, wi) in ws.iter().enumerate() {
                if sturm(&d, &e2, wi - tol) > i || sturm(&d, &e2, wi + tol) < i + 1 {
                    return Err(format!(
                        "w[{i}] = {:e} is not within {THRESH} n eps ||A||_F of the {i}-th smallest eigenvalue (Sturm count)",
                        w[i]
                    ));
                }
            }
            Ok(m1.max(m2))
        }
    }
}

fn check_ascending(w: &[f64]) -> Result<(), String> {
    for i in 1..w.len() {
        if w[i] < w[i - 1] {
            return Err(format!("w not ascending: w[{}] = {:e} > w[{i}] = {:e}", i - 1, w[i - 1], w[i]));
        }
    }
    Ok(())
}

/// Symmetric eigenproblem: only the `lower` (else upper) triangle of A is read. w ascending;
/// with V: residual ||AV - V diag(w)||_F/(||A||_F n eps) and ||V^T V - I||_F/(n eps); without V:
/// trace, sum of squares, and a Sturm-count check (on our own tridiagonalization) that every w_i
/// is within THRESH n eps ||A||_F of the i-th smallest eigenvalue.
pub fn sym_eig(a: &[f64], n: usize, lower: bool, w: &[f64], v: Option<&[f64]>) -> Result<f64, String> {
    let nn = dims(n)?;
    need("a", a.len(), nn)?;
    need("w", w.len(), n)?;
    let w = &w[..n];
    finite("w", w)?;
    check_ascending(w)?;
    let mut full = vec![C::ZERO; nn];
    for j in 0..n {
        for i in 0..n {
            if (lower && i >= j) || (!lower && i <= j) {
                let x = a[i + j * n];
                if !x.is_finite() {
                    return Err(format!("a[{i},{j}] (in the read triangle) is not finite"));
                }
                full[i + j * n] = C::new(x, 0.0);
                full[j + i * n] = C::new(x, 0.0);
            }
        }
    }
    let vv = match v {
        Some(v) => {
            need("v", v.len(), nn)?;
            finite("v", &v[..nn])?;
            Some(v[..nn].iter().map(|x| C::new(*x, 0.0)).collect::<Vec<C>>())
        }
        None => None,
    };
    if n == 0 {
        return Ok(0.0);
    }
    let s = pow2_scale(amax_c(&full));
    full.iter_mut().for_each(|z| *z = z.scale(s));
    herm_core(n, full, s, w, vv)
}

/// Hermitian eigenproblem (A, V interleaved complex). The diagonal's imaginary parts are ignored.
pub fn herm_eig(a: &[f64], n: usize, lower: bool, w: &[f64], v: Option<&[f64]>) -> Result<f64, String> {
    let nn = dims(n)?;
    need("a", a.len(), 2 * nn)?;
    need("w", w.len(), n)?;
    let w = &w[..n];
    finite("w", w)?;
    check_ascending(w)?;
    let mut full = vec![C::ZERO; nn];
    for j in 0..n {
        for i in 0..n {
            if (lower && i >= j) || (!lower && i <= j) {
                let k = i + j * n;
                let x = if i == j { C::new(a[2 * k], 0.0) } else { C::new(a[2 * k], a[2 * k + 1]) };
                if !x.is_finite() {
                    return Err(format!("a[{i},{j}] (in the read triangle) is not finite"));
                }
                full[i + j * n] = x;
                full[j + i * n] = x.conj();
            }
        }
    }
    let vv = match v {
        Some(v) => {
            need("v", v.len(), 2 * nn)?;
            finite("v", &v[..2 * nn])?;
            Some(to_c(v, nn))
        }
        None => None,
    };
    if n == 0 {
        return Ok(0.0);
    }
    let s = pow2_scale(amax_c(&full));
    full.iter_mut().for_each(|z| *z = z.scale(s));
    herm_core(n, full, s, w, vv)
}

// ---------------------------------------------------------------------------------------------
// balance
// ---------------------------------------------------------------------------------------------

fn is_pow2(x: f64) -> bool {
    if !(x > 0.0) || !x.is_finite() {
        return false;
    }
    let bits = x.to_bits();
    let m = bits & ((1u64 << 52) - 1);
    if (bits >> 52) & 0x7ff == 0 {
        m.count_ones() == 1
    } else {
        m == 0
    }
}

/// MATLAB `[T,B] = balance(A)`: T = P D (exactly one nonzero per row and column, a positive power
/// of 2), and B = T^{-1} A T entrywise within 4 ulps (it is exact barring underflow). Measure: the
/// worst entry error in units of eps|expected| (plus the smallest subnormal), times THRESH/4, so a
/// measure of 10 means 4 ulps.
pub fn balance(a: &[f64], n: usize, t: &[f64], b: &[f64]) -> Result<f64, String> {
    let nn = dims(n)?;
    need("a", a.len(), nn)?;
    need("t", t.len(), nn)?;
    need("b", b.len(), nn)?;
    let (a, t, b) = (&a[..nn], &t[..nn], &b[..nn]);
    finite("a", a)?;
    finite("t", t)?;
    finite("b", b)?;
    let mut p = vec![0usize; n];
    let mut d = vec![0.0f64; n];
    let mut row_used = vec![false; n];
    for j in 0..n {
        let mut found = None;
        for i in 0..n {
            let x = t[i + j * n];
            if x != 0.0 {
                if found.is_some() {
                    return Err(format!("T column {j} has more than one nonzero (T is not P*D)"));
                }
                if !is_pow2(x) {
                    return Err(format!("T[{i},{j}] = {x:e} is not a positive power of 2"));
                }
                found = Some(i);
            }
        }
        let Some(i) = found else {
            return Err(format!("T column {j} is zero"));
        };
        if row_used[i] {
            return Err(format!("T row {i} has more than one nonzero (T is not P*D)"));
        }
        row_used[i] = true;
        p[j] = i;
        d[j] = t[i + j * n];
    }
    let mut worst = 0.0f64;
    let tiny = f64::from_bits(1);
    for j in 0..n {
        for i in 0..n {
            // (T^{-1} A T)[i,j] = A[p(i), p(j)] * d_j / d_i
            let e = exponent(d[j]) - exponent(d[i]);
            let expect = ldexp(a[p[i] + p[j] * n], e);
            let got = b[i + j * n];
            let err = if got == expect { 0.0 } else { (got - expect).abs() / (EPS * expect.abs() + tiny) };
            let m = err * THRESH / 4.0;
            if !(m <= THRESH) {
                return Err(format!(
                    "B[{i},{j}] = {got:e} differs from (T^-1 A T)[{i},{j}] = {expect:e} by {err:.3e} eps (> 4 ulps)"
                ));
            }
            worst = worst.max(m);
        }
    }
    Ok(worst)
}

// ---------------------------------------------------------------------------------------------
// condeig: a second method (inverse iteration with our own complex LU)
// ---------------------------------------------------------------------------------------------

struct Lu {
    n: usize,
    f: Vec<C>,
    piv: Vec<usize>,
}

/// LU with partial pivoting of M (n x n complex); exactly zero pivots are replaced by `tiny`
/// (equivalent to perturbing the shift by a tiny amount).
fn lu(mut f: Vec<C>, n: usize, tiny: f64) -> Lu {
    let mut piv = vec![0usize; n];
    for k in 0..n {
        let mut pk = k;
        let mut best = -1.0f64;
        for i in k..n {
            let m = f[i + k * n].abs();
            if m > best {
                best = m;
                pk = i;
            }
        }
        piv[k] = pk;
        if pk != k {
            for j in 0..n {
                f.swap(k + j * n, pk + j * n);
            }
        }
        if f[k + k * n].abs() == 0.0 {
            f[k + k * n] = C::new(tiny, 0.0);
        }
        let d = f[k + k * n];
        for i in k + 1..n {
            f[i + k * n] = f[i + k * n].div(d);
        }
        for j in k + 1..n {
            let ukj = f[k + j * n];
            if ukj == C::ZERO {
                continue;
            }
            for i in k + 1..n {
                let l = f[i + k * n];
                f[i + j * n] = f[i + j * n] - l * ukj;
            }
        }
    }
    Lu { n, f, piv }
}

impl Lu {
    /// Solves M x = b in place (P M = L U).
    fn solve(&self, x: &mut [C]) {
        let n = self.n;
        for k in 0..n {
            x.swap(k, self.piv[k]);
        }
        for j in 0..n {
            let xj = x[j];
            for i in j + 1..n {
                x[i] = x[i] - self.f[i + j * n] * xj;
            }
        }
        for j in (0..n).rev() {
            x[j] = x[j].div(self.f[j + j * n]);
            let xj = x[j];
            for i in 0..j {
                x[i] = x[i] - self.f[i + j * n] * xj;
            }
        }
    }
    /// Solves M^H y = b in place (M^H = U^H L^H P).
    fn solve_h(&self, y: &mut [C]) {
        let n = self.n;
        for i in 0..n {
            let mut s = y[i];
            for k in 0..i {
                s = s - self.f[k + i * n].conj() * y[k];
            }
            y[i] = s.div(self.f[i + i * n].conj());
        }
        for i in (0..n).rev() {
            let mut s = y[i];
            for k in i + 1..n {
                s = s - self.f[k + i * n].conj() * y[k];
            }
            y[i] = s;
        }
        for k in (0..n).rev() {
            y.swap(k, self.piv[k]);
        }
    }
}

fn normalize(x: &mut [C]) {
    let m = amax_c(x);
    if m > 0.0 && m.is_finite() {
        x.iter_mut().for_each(|z| *z = z.scale(1.0 / m));
    }
    let nr = vnorm(x);
    if nr > 0.0 && nr.is_finite() {
        x.iter_mut().for_each(|z| *z = z.scale(1.0 / nr));
    }
}

/// ||(A - mu I) x||_2 / ||x||_2 (compensated).
fn resid(a: &[C], n: usize, mu: C, x: &[C]) -> f64 {
    let mut nrm = Nrm::new();
    for i in 0..n {
        let mut acc = CAcc::default();
        for k in 0..n {
            acc.add_prod(a[i + k * n], x[k]);
        }
        acc.add_prod(-mu, x[i]);
        nrm.pushc(acc.value());
    }
    ratio(nrm.get(), vnorm(x))
}

fn start_vector(n: usize, seed: u64) -> Vec<C> {
    let mut st = seed.wrapping_mul(6364136223846793005).wrapping_add(1442695040888963407);
    let mut next = || {
        st = st.wrapping_mul(6364136223846793005).wrapping_add(1442695040888963407);
        ((st >> 11) as f64) / ((1u64 << 53) as f64) - 0.5
    };
    (0..n).map(|_| C::new(1.0 + next(), next())).collect()
}

/// c = ||x|| ||y|| / |y^H x| for the eigenvalue mu of the (scaled) complex A, by inverse iteration.
fn cond_by_inverse_iteration(a: &[C], n: usize, mu: C, na: f64, seed: u64) -> Result<f64, String> {
    let mut m = a.to_vec();
    for i in 0..n {
        m[i + i * n] = m[i + i * n] - mu;
    }
    let tiny = if na > 0.0 { EPS * na } else { f64::MIN_POSITIVE };
    let f = lu(m, n, tiny);
    let mut x = start_vector(n, seed);
    let mut y = start_vector(n, seed ^ 0x9e37_79b9_7f4a_7c15);
    for _ in 0..3 {
        normalize(&mut x);
        f.solve(&mut x);
        normalize(&mut y);
        f.solve_h(&mut y);
    }
    normalize(&mut x);
    normalize(&mut y);
    if !x.iter().chain(y.iter()).all(|z| z.is_finite()) {
        return Err("inverse iteration produced a non-finite vector".into());
    }
    let mut d = CAcc::default();
    for (p, q) in y.iter().zip(&x) {
        d.add_prod(p.conj(), *q);
    }
    let c = ratio(vnorm(&x) * vnorm(&y), d.value().abs());
    if !c.is_finite() {
        return Err("inverse iteration gives y^H x = 0 (a defective eigenvalue): c cannot be checked".into());
    }
    // sanity: mu is an eigenvalue of a nearby matrix. If mu is exact for A + E, then
    // sigma_min(A - mu I) <= ||E||_2, so some unit v has ||(A - mu I) v|| <= ||E||_F, which the
    // set test allows up to 2 THRESH n eps ||A||_F (plus mu's own rounding, 4 eps |mu|). Try the
    // eigenvector x first, then v from inverse iteration on (A - mu I)^H (A - mu I) (the smallest
    // singular vector: for an ill-conditioned eigenvalue a backward-stable mu can be far from
    // every eigenvalue, and x is then no good witness). The 1e-6 ||A||_F floor is the old rule.
    let allowed = (1e-6 * na).max(2.0 * THRESH * n as f64 * EPS * na + 4.0 * EPS * mu.abs());
    let mut rel = resid(a, n, mu, &x);
    if !(rel <= allowed) {
        let mut v = x.clone();
        for _ in 0..3 {
            // v := (A - mu I)^-1 (A - mu I)^-H v: toward the right singular vector of sigma_min
            f.solve_h(&mut v);
            normalize(&mut v);
            f.solve(&mut v);
            normalize(&mut v);
        }
        if v.iter().all(|z| z.is_finite()) {
            let rv = resid(a, n, mu, &v);
            if rv < rel || rel.is_nan() {
                rel = rv;
            }
        }
    }
    if !(rel <= allowed) {
        return Err(format!(
            "the given value is not an eigenvalue of A (||(A - mu I) v|| >= {:.2e} ||A||_F for the v tried, > {:.2e})",
            ratio(rel, na),
            ratio(allowed, na)
        ));
    }
    Ok(c)
}

/// `real_a`: A is real, so the c of a conjugate pair's second member is the first's (for complex A
/// conj(lambda) is an unrelated eigenvalue, if it is one at all, and each c is computed).
fn condeig_core(n: usize, a: Vec<C>, lam: Vec<C>, c: &[f64], real_a: bool) -> Result<f64, String> {
    let s = pow2_scale(amax_c(&a));
    let a: Vec<C> = a.iter().map(|z| z.scale(s)).collect();
    let lam: Vec<C> = lam.iter().map(|z| z.scale(s)).collect();
    let na = fro_c(&a);
    let nf = n as f64;
    for (i, ci) in c.iter().enumerate() {
        if ci.is_nan() {
            return Err(format!("c[{i}] is NaN"));
        }
        if *ci < 1.0 - 10.0 * nf * EPS {
            return Err(format!("c[{i}] = {ci:e} < 1 (a condition number is >= 1)"));
        }
    }
    // pass 1: our own c for every well-separated eigenvalue
    let mut mine: Vec<Option<f64>> = vec![None; n];
    for i in 0..n {
        let gap = (0..n)
            .filter(|&k| k != i)
            .map(|k| (lam[i] - lam[k]).abs())
            .fold(f64::INFINITY, f64::min);
        if gap < 1e-8 * na || (na == 0.0 && n > 1) {
            continue; // not well separated: skipped
        }
        if !c[i].is_finite() {
            return Err(format!("c[{i}] is infinite for a well-separated eigenvalue"));
        }
        let partner = if real_a { (0..i).find(|&k| lam[i].im != 0.0 && lam[k] == lam[i].conj()) } else { None };
        mine[i] = Some(match partner.and_then(|k| mine[k]) {
            Some(v) => v,
            None => cond_by_inverse_iteration(&a, n, lam[i], na, i as u64 + 1)
                .map_err(|e| format!("eigenvalue {i}: {e}"))?,
        });
    }
    // pass 2: the first-order tolerance (crate doc)
    let mut worst = 0.0f64;
    for i in 0..n {
        let Some(ci) = mine[i] else { continue };
        // sum_{j != i} c_j / |lambda_i - lambda_j| (terms > 0; a skipped c_j = inf makes it inf,
        // so the tolerance is infinite, never NaN)
        let mut sens = 0.0f64;
        for j in (0..n).filter(|&j| j != i) {
            let cj = mine[j].unwrap_or(c[j]);
            sens += cj / (lam[i] - lam[j]).abs();
        }
        let tol = 1e-6 + 4.0 * THRESH * nf * EPS * ci * na * sens;
        let rel = (c[i] - ci).abs() / ci;
        let m = THRESH * rel / tol;
        if !(m <= THRESH) {
            return Err(format!(
                "c[{i}] = {:e} but inverse iteration gives {ci:e} (relative difference {rel:.2e} > tolerance {tol:.2e})",
                c[i]
            ));
        }
        worst = worst.max(m);
    }
    Ok(worst)
}

/// MATLAB condeig for real A (eigenvalues in dgeev's packed layout): each well-separated eigenvalue's c_i = ||x|| ||y|| / |y^H x| is recomputed by
/// inverse iteration on A - lambda I and (A - lambda I)^H (our own complex LU) and must agree to
/// the first-order tolerance in the crate doc. Eigenvalues whose gap to the others is below
/// 1e-8 ||A||_F are skipped (and so the eigenvalue-set test of the crate doc follows, which
/// notices a lost or repeated eigenvalue). Measure: THRESH * rel/tolerance.
/// Cost O(n^4) (one LU per eigenvalue): meant for n up to a few hundred.
pub fn condeig(a: &[f64], n: usize, wr: &[f64], wi: &[f64], c: &[f64]) -> Result<f64, String> {
    let nn = dims(n)?;
    need("a", a.len(), nn)?;
    need("wr", wr.len(), n)?;
    need("wi", wi.len(), n)?;
    need("c", c.len(), n)?;
    finite("a", &a[..nn])?;
    finite("wr", &wr[..n])?;
    finite("wi", &wi[..n])?;
    if n == 0 {
        return Ok(0.0);
    }
    let (lam, _) = parse_pairs(n, &wr[..n], &wi[..n])?;
    let ac: Vec<C> = a[..nn].iter().map(|x| C::new(*x, 0.0)).collect();
    let m = condeig_core(n, ac.clone(), lam.clone(), &c[..n], true)?;
    Ok(m.max(eig_set(n, &ac, &lam)?))
}

/// condeig for complex A (interleaved A and w): as `condeig`, with every c_i computed on its own
/// (no conjugate symmetry).
pub fn complex_condeig(a: &[f64], n: usize, w: &[f64], c: &[f64]) -> Result<f64, String> {
    let nn = dims(n)?;
    need("a", a.len(), 2 * nn)?;
    need("w", w.len(), 2 * n)?;
    need("c", c.len(), n)?;
    finite("a", &a[..2 * nn])?;
    finite("w", &w[..2 * n])?;
    if n == 0 {
        return Ok(0.0);
    }
    let (ac, lam) = (to_c(a, nn), to_c(w, n));
    let m = condeig_core(n, ac.clone(), lam.clone(), &c[..n], false)?;
    Ok(m.max(eig_set(n, &ac, &lam)?))
}

#[cfg(test)]
mod unit {
    use super::*;

    #[test]
    fn pow2_and_exponent() {
        assert!(is_pow2(1.0) && is_pow2(0.5) && is_pow2(f64::from_bits(1)) && is_pow2(2f64.powi(1000)));
        assert!(!is_pow2(3.0) && !is_pow2(-2.0) && !is_pow2(0.0) && !is_pow2(f64::NAN));
        assert_eq!(exponent(1.0), 0);
        assert_eq!(exponent(0.75), -1);
        assert_eq!(exponent(f64::from_bits(1)), -1074);
        assert_eq!(ldexp(3.0, 10), 3072.0);
        assert_eq!(ldexp(1.0, -1074), f64::from_bits(1));
        assert_eq!(ldexp(1.0, 2000 - 1990), 1024.0);
        let s = pow2_scale(1e300);
        assert!((1.0..2.0).contains(&(1e300 * s)));
    }

    /// The correction of the compensated sum, by exact small cases: a dropped, doubled or wrongly signed error term fails.
    #[test]
    fn compensated_sum_keeps_the_error() {
        let sum = |v: &[f64]| {
            let mut a = Acc::default();
            v.iter().for_each(|&x| a.add(x));
            a.value()
        };
        assert_eq!(sum(&[1e16, 1.0, -1e16]), 1.0);
        // |a| < |b|: the other half of TwoSum
        assert_eq!(sum(&[1.0, 1e16, -1e16]), 1.0);
        assert_eq!(sum(&[1e16, 1.0, 1.0, 1.0, -1e16]), 3.0);
        assert_eq!(sum(&[-1.0, -1e16, 1e16]), -1.0);
        // (1 + u)(1 - u) - 1 = -u^2, u = 2^-30: the product's own error
        let u = 2f64.powi(-30);
        let mut a = Acc::default();
        a.add_prod(1.0 + u, 1.0 - u);
        a.add(-1.0);
        assert_eq!(a.value(), -u * u);
        // (1e8 + i)(1e8 - i) - 1e16 = 1, and (1e8 + i)(1 + 1e8 i) has the real part 1e8 - 1e8 = 0
        let mut z = CAcc::default();
        z.add_prod(C::new(1e8, 1.0), C::new(1e8, -1.0));
        z.add(C::new(-1e16, 0.0));
        assert_eq!((z.value().re, z.value().im), (1.0, 0.0));
        let mut z = CAcc::default();
        z.add_prod(C::new(1e8, 1.0), C::new(1.0, 1e8));
        assert_eq!((z.value().re, z.value().im), (0.0, 1e16 + 1.0));
        z.add(C::new(0.0, -1e16));
        assert_eq!(z.value().im, 1.0);
    }

    #[test]
    fn sturm_counts_diagonal() {
        let d = [1.0, 2.0, 3.0];
        let e2 = [0.0, 0.0];
        assert_eq!(sturm(&d, &e2, 0.5), 0);
        assert_eq!(sturm(&d, &e2, 2.5), 2);
        assert_eq!(sturm(&d, &e2, 3.5), 3);
    }

    #[test]
    fn tridiag_keeps_eigenvalues() {
        // [[2,1,1],[1,2,1],[1,1,2]] has eigenvalues 1, 1, 4.
        let n = 3;
        let a: Vec<C> = [2.0, 1.0, 1.0, 1.0, 2.0, 1.0, 1.0, 1.0, 2.0].iter().map(|x| C::new(*x, 0.0)).collect();
        let (d, e2) = tridiag_herm(a, n);
        assert_eq!(sturm(&d, &e2, 0.999), 0);
        assert_eq!(sturm(&d, &e2, 1.001), 2);
        assert_eq!(sturm(&d, &e2, 3.999), 2);
        assert_eq!(sturm(&d, &e2, 4.001), 3);
    }

    #[test]
    fn lu_solves_both_ways() {
        let n = 3;
        let m = vec![
            C::new(2.0, 1.0),
            C::new(1.0, 0.0),
            C::new(0.0, 3.0),
            C::new(0.5, 0.0),
            C::new(4.0, -1.0),
            C::new(1.0, 1.0),
            C::new(1.0, 2.0),
            C::new(0.0, 0.0),
            C::new(5.0, 0.0),
        ];
        let f = lu(m.clone(), n, 1e-300);
        let b = vec![C::new(1.0, 0.0), C::new(2.0, -1.0), C::new(0.0, 1.0)];
        let mut x = b.clone();
        f.solve(&mut x);
        for i in 0..n {
            let mut s = C::ZERO;
            for k in 0..n {
                s = s + m[i + k * n] * x[k];
            }
            assert!((s - b[i]).abs() < 1e-14);
        }
        let mut y = b.clone();
        f.solve_h(&mut y);
        for i in 0..n {
            let mut s = C::ZERO;
            for k in 0..n {
                s = s + m[k + i * n].conj() * y[k];
            }
            assert!((s - b[i]).abs() < 1e-14);
        }
        let _ = -C::ZERO;
    }
}
