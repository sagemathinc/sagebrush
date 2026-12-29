//! Self-contained tests of eigh / zeigh / tridiag_eig: residual, orthogonality, ascending order, trace and
//! Frobenius identities, known spectra, edge cases and errors. Thresholds as SPEC §5 (ε = 2^-52):
//! ‖A V − V diag(w)‖_F/(‖A‖_F n ε) ≤ 10 and ‖VᴴV − I‖_F/(n ε) ≤ 10.

use eig_dense::{eigh, never, tridiag_eig, zeigh, EigError, Uplo, C64, MAX_N};
use std::cell::Cell;

const EPS: f64 = f64::EPSILON; // 2^-52
const TOL: f64 = 10.0;

// ---------------------------------------------------------------- helpers

/// The 2-norm, scaled against overflow and underflow (test-side, independent of src/).
fn nrm2(x: &[f64]) -> f64 {
    let m = x.iter().fold(0.0f64, |m, v| m.max(v.abs()));
    if m == 0.0 || !m.is_finite() {
        return m;
    }
    let s: f64 = x.iter().map(|v| (v / m) * (v / m)).sum();
    m * s.sqrt()
}

/// C := alpha op(A) op(B) + beta C for square-ish column-major views (test-side reference product:
/// column axpy order for op = N, column dot products for Aᵀ).
#[allow(clippy::too_many_arguments)]
fn gemm(ta: bool, tb: bool, m: usize, n: usize, k: usize, alpha: f64, a: &[f64], lda: usize, b: &[f64], ldb: usize, beta: f64, c: &mut [f64], ldc: usize) {
    for j in 0..n {
        let cj = &mut c[j * ldc..j * ldc + m];
        if beta == 0.0 {
            cj.iter_mut().for_each(|x| *x = 0.0);
        } else if beta != 1.0 {
            cj.iter_mut().for_each(|x| *x *= beta);
        }
        for p in 0..k {
            let bpj = if tb { b[j + p * ldb] } else { b[p + j * ldb] };
            if !ta {
                let s = alpha * bpj;
                if s != 0.0 {
                    for (x, &y) in cj.iter_mut().zip(&a[p * lda..p * lda + m]) {
                        *x += s * y;
                    }
                }
            }
        }
        if ta {
            for i in 0..m {
                let ai = &a[i * lda..i * lda + k];
                let s: f64 = if tb { (0..k).map(|p| ai[p] * b[j + p * ldb]).sum() } else { ai.iter().zip(&b[j * ldb..j * ldb + k]).map(|(x, y)| x * y).sum() };
                cj[i] += alpha * s;
            }
        }
    }
}

struct Rng(u64);
impl Rng {
    fn new(seed: u64) -> Rng {
        Rng(seed.wrapping_mul(0x9E37_79B9_7F4A_7C15) | 1)
    }
    fn next_u64(&mut self) -> u64 {
        let mut x = self.0;
        x ^= x >> 12;
        x ^= x << 25;
        x ^= x >> 27;
        self.0 = x;
        x.wrapping_mul(0x2545_F491_4F6C_DD1D)
    }
    /// uniform in [-1, 1)
    fn uni(&mut self) -> f64 {
        ((self.next_u64() >> 11) as f64) / ((1u64 << 53) as f64) * 2.0 - 1.0
    }
}

fn rand_sym(n: usize, seed: u64) -> Vec<f64> {
    let mut r = Rng::new(seed);
    let mut a = vec![0.0; n * n];
    for j in 0..n {
        for i in j..n {
            let x = r.uni();
            a[i + j * n] = x;
            a[j + i * n] = x;
        }
    }
    a
}

fn rand_herm(n: usize, seed: u64) -> Vec<C64> {
    let mut r = Rng::new(seed);
    let mut a = vec![C64::ZERO; n * n];
    for j in 0..n {
        for i in j..n {
            let x = if i == j { C64::new(r.uni(), 0.0) } else { C64::new(r.uni(), r.uni()) };
            a[i + j * n] = x;
            a[j + i * n] = x.conj();
        }
    }
    a
}

/// A random orthogonal matrix (modified Gram–Schmidt applied twice to a random matrix).
fn rand_orth(n: usize, seed: u64) -> Vec<f64> {
    let mut r = Rng::new(seed);
    let mut q: Vec<f64> = (0..n * n).map(|_| r.uni()).collect();
    for _pass in 0..2 {
        for j in 0..n {
            for k in 0..j {
                let dot: f64 = (0..n).map(|i| q[i + k * n] * q[i + j * n]).sum();
                for i in 0..n {
                    q[i + j * n] -= dot * q[i + k * n];
                }
            }
            let nr = nrm2(&q[j * n..(j + 1) * n]);
            for i in 0..n {
                q[i + j * n] /= nr;
            }
        }
    }
    q
}

fn rand_unitary(n: usize, seed: u64) -> Vec<C64> {
    let mut r = Rng::new(seed);
    let mut q: Vec<C64> = (0..n * n).map(|_| C64::new(r.uni(), r.uni())).collect();
    for _pass in 0..2 {
        for j in 0..n {
            for k in 0..j {
                let mut dot = C64::ZERO;
                for i in 0..n {
                    dot += q[i + k * n].conj() * q[i + j * n];
                }
                for i in 0..n {
                    let t = q[i + k * n] * dot;
                    q[i + j * n] -= t;
                }
            }
            let nr = q[j * n..(j + 1) * n].iter().map(|z| z.norm_sqr()).sum::<f64>().sqrt();
            for i in 0..n {
                q[i + j * n] = q[i + j * n].scale(1.0 / nr);
            }
        }
    }
    q
}

/// Q diag(lam) Qᵀ
fn sym_from(q: &[f64], lam: &[f64], n: usize) -> Vec<f64> {
    let mut ql = q.to_vec();
    for j in 0..n {
        for i in 0..n {
            ql[i + j * n] *= lam[j];
        }
    }
    let mut a = vec![0.0; n * n];
    gemm(false, true, n, n, n, 1.0, &ql, n, q, n, 0.0, &mut a, n);
    // exact symmetry
    for j in 0..n {
        for i in j + 1..n {
            let x = 0.5 * (a[i + j * n] + a[j + i * n]);
            a[i + j * n] = x;
            a[j + i * n] = x;
        }
    }
    a
}

fn frob(a: &[f64]) -> f64 {
    nrm2(a)
}

/// (residual, orthogonality) measures of SPEC §5 for real full symmetric `a`.
/// k with m * 2^k in [1, 2): an exact normalizer for scale-invariant measures (0 for m = 0).
fn normalizer(m: f64) -> i32 {
    if m == 0.0 || !m.is_finite() {
        return 0;
    }
    let mut k = 0i32;
    let mut x = m;
    while x >= 2.0 {
        x *= 0.5;
        k -= 1;
    }
    while x < 1.0 {
        x *= 2.0;
        k += 1;
    }
    k
}

/// x * 2^k without intermediate overflow (k within ±2100)
fn mul2k(x: f64, k: i32) -> f64 {
    let h = k / 2;
    x * 2f64.powi(h) * 2f64.powi(k - h)
}

fn measures(a: &[f64], n: usize, w: &[f64], v: &[f64]) -> (f64, f64) {
    let s = normalizer(a[..n * n].iter().fold(0.0f64, |m, x| m.max(x.abs())));
    let a: Vec<f64> = a[..n * n].iter().map(|&x| mul2k(x, s)).collect();
    let w: Vec<f64> = w.iter().map(|&x| mul2k(x, s)).collect();
    let (a, w) = (&a[..], &w[..]);
    let mut r = vec![0.0; n * n];
    gemm(false, false, n, n, n, 1.0, a, n, v, n, 0.0, &mut r, n);
    for j in 0..n {
        for i in 0..n {
            r[i + j * n] -= v[i + j * n] * w[j];
        }
    }
    let an = frob(a);
    let res = if an == 0.0 { frob(&r) } else { frob(&r) / (an * n as f64 * EPS) };
    let mut g = vec![0.0; n * n];
    gemm(true, false, n, n, n, 1.0, v, n, v, n, 0.0, &mut g, n);
    for i in 0..n {
        g[i + i * n] -= 1.0;
    }
    (res, frob(&g) / (n as f64 * EPS))
}

fn zmeasures(a: &[C64], n: usize, w: &[f64], v: &[C64]) -> (f64, f64) {
    let sc = normalizer(a[..n * n].iter().fold(0.0f64, |m, x| m.max(x.re.abs()).max(x.im.abs())));
    let a: Vec<C64> = a[..n * n].iter().map(|x| C64::new(mul2k(x.re, sc), mul2k(x.im, sc))).collect();
    let w: Vec<f64> = w.iter().map(|&x| mul2k(x, sc)).collect();
    let (a, w) = (&a[..], &w[..]);
    let mut res2 = 0.0f64;
    let mut an2 = 0.0f64;
    for z in a {
        an2 += z.norm_sqr();
    }
    for j in 0..n {
        for i in 0..n {
            let mut s = C64::ZERO;
            for k in 0..n {
                s += a[i + k * n] * v[k + j * n];
            }
            s -= v[i + j * n].scale(w[j]);
            res2 += s.norm_sqr();
        }
    }
    let mut orth2 = 0.0f64;
    for j in 0..n {
        for i in 0..n {
            let mut s = C64::ZERO;
            for k in 0..n {
                s += v[k + i * n].conj() * v[k + j * n];
            }
            if i == j {
                s -= C64::ONE;
            }
            orth2 += s.norm_sqr();
        }
    }
    let an = an2.sqrt();
    let res = if an == 0.0 { res2.sqrt() } else { res2.sqrt() / (an * n as f64 * EPS) };
    (res, orth2.sqrt() / (n as f64 * EPS))
}

fn ascending(w: &[f64]) -> bool {
    w.windows(2).all(|p| p[0] <= p[1])
}

thread_local! {
    static WORST: Cell<(f64, f64)> = const { Cell::new((0.0, 0.0)) };
}

fn record(res: f64, orth: f64) {
    WORST.with(|c| {
        let (r, o) = c.get();
        c.set((r.max(res), o.max(orth)));
    });
}

/// Full check of a real eigh result against the full symmetric matrix `a`; returns (res, orth).
fn check_real(name: &str, a: &[f64], n: usize, uplo: Uplo) -> (f64, f64) {
    let r = eigh(a, n, uplo, true, &never).unwrap_or_else(|e| panic!("{name}: {e:?}"));
    let v = r.v.as_ref().expect("vectors");
    assert_eq!(r.w.len(), n);
    assert_eq!(v.len(), n * n);
    assert!(ascending(&r.w), "{name}: not ascending");
    let (res, orth) = measures(a, n, &r.w, v);
    eprintln!("{name}: n={n} res={res:.3} orth={orth:.3}");
    record(res, orth);
    assert!(res <= TOL, "{name}: residual {res}");
    assert!(orth <= TOL, "{name}: orthogonality {orth}");
    // values only agree with the values from the vector path
    let r2 = eigh(a, n, uplo, false, &never).unwrap_or_else(|e| panic!("{name}: {e:?}"));
    assert!(r2.v.is_none());
    assert!(ascending(&r2.w), "{name}: values-only not ascending");
    // compare in a normalized scale (exact powers of two) so that huge and tiny inputs work too
    let k = normalizer(a[..n * n].iter().fold(0.0f64, |m, x| m.max(x.abs())));
    let asc: Vec<f64> = a[..n * n].iter().map(|&x| mul2k(x, k)).collect();
    let w1: Vec<f64> = r.w.iter().map(|&x| mul2k(x, k)).collect();
    let w2: Vec<f64> = r2.w.iter().map(|&x| mul2k(x, k)).collect();
    let an = frob(&asc);
    for (x, y) in w1.iter().zip(w2.iter()) {
        assert!((x - y).abs() <= 20.0 * n as f64 * EPS * an, "{name}: values-only differ {x} {y}");
    }
    // trace and Frobenius identities
    if an > 0.0 {
        let tr: f64 = (0..n).map(|i| asc[i + i * n] / an).sum();
        let sw: f64 = w1.iter().map(|x| x / an).sum();
        assert!((tr - sw).abs() <= 50.0 * n as f64 * EPS, "{name}: trace {tr} vs {sw}");
        let fw: f64 = w1.iter().map(|x| (x / an) * (x / an)).sum();
        assert!((fw - 1.0).abs() <= 100.0 * n as f64 * EPS, "{name}: frobenius {fw}");
    }
    (res, orth)
}

fn check_tridiag(name: &str, d: &[f64], e: &[f64]) -> Vec<f64> {
    let n = d.len();
    let mut t = vec![0.0; n * n];
    for i in 0..n {
        t[i + i * n] = d[i];
        if i + 1 < n {
            t[i + 1 + i * n] = e[i];
            t[i + (i + 1) * n] = e[i];
        }
    }
    let (w, z) = tridiag_eig(d, e, true, &never).unwrap_or_else(|er| panic!("{name}: {er:?}"));
    let z = z.expect("z");
    assert!(ascending(&w), "{name}: not ascending");
    let (res, orth) = measures(&t, n, &w, &z);
    eprintln!("{name} (tridiag): n={n} res={res:.3} orth={orth:.3}");
    record(res, orth);
    assert!(res <= TOL, "{name}: residual {res}");
    assert!(orth <= TOL, "{name}: orthogonality {orth}");
    let (w2, z2) = tridiag_eig(d, e, false, &never).unwrap_or_else(|er| panic!("{name}: {er:?}"));
    assert!(z2.is_none());
    let tn = frob(&t);
    for (x, y) in w.iter().zip(w2.iter()) {
        assert!((x - y).abs() <= 20.0 * n as f64 * EPS * tn.max(f64::MIN_POSITIVE), "{name}: sterf differs {x} {y}");
    }
    // the dense path on the same matrix
    check_real(&format!("{name} dense"), &t, n, Uplo::Lower);
    w
}

fn check_herm(name: &str, a: &[C64], n: usize, uplo: Uplo) -> Vec<f64> {
    let r = zeigh(a, n, uplo, true, &never).unwrap_or_else(|e| panic!("{name}: {e:?}"));
    let v = r.v.as_ref().expect("vectors");
    assert!(ascending(&r.w), "{name}: not ascending");
    let (res, orth) = zmeasures(a, n, &r.w, v);
    eprintln!("{name}: n={n} res={res:.3} orth={orth:.3}");
    record(res, orth);
    assert!(res <= TOL, "{name}: residual {res}");
    assert!(orth <= TOL, "{name}: orthogonality {orth}");
    let r2 = zeigh(a, n, uplo, false, &never).unwrap_or_else(|e| panic!("{name}: {e:?}"));
    let sc = normalizer(a.iter().fold(0.0f64, |m, x| m.max(x.re.abs()).max(x.im.abs())));
    let an = mul2k(a.iter().map(|z| C64::new(mul2k(z.re, sc), mul2k(z.im, sc)).norm_sqr()).sum::<f64>().sqrt(), -sc);
    for (x, y) in r.w.iter().zip(r2.w.iter()) {
        assert!((x - y).abs() <= 20.0 * n as f64 * EPS * an, "{name}: values-only differ");
    }
    let tr: f64 = (0..n).map(|i| a[i + i * n].re).sum();
    let sw: f64 = r.w.iter().sum();
    assert!((tr - sw).abs() <= 50.0 * n as f64 * EPS * an.max(1e-300), "{name}: trace");
    r.w
}

fn wilkinson_plus(m: usize) -> (Vec<f64>, Vec<f64>) {
    // W(2m+1)+: d_i = |m - i|, e = 1
    let n = 2 * m + 1;
    let d: Vec<f64> = (0..n).map(|i| (m as f64 - i as f64).abs()).collect();
    (d, vec![1.0; n - 1])
}

// ---------------------------------------------------------------- real symmetric

#[test]
fn random_symmetric_sizes() {
    random_symmetric_sizes_at(&[1, 2, 3, 5, 10, 24, 25, 26, 50, 127, 128, 129, 200, 300]);
}

/// The same at full size.
#[test]
#[ignore = "long"]
fn random_symmetric_sizes_long() {
    random_symmetric_sizes_at(&[1, 2, 3, 5, 10, 24, 25, 26, 50, 127, 128, 129, 200, 1000]);
}

fn random_symmetric_sizes_at(sizes: &[usize]) {
    for (k, &n) in sizes.iter().enumerate() {
        let a = rand_sym(n, 100 + k as u64);
        check_real(&format!("random L {n}"), &a, n, Uplo::Lower);
        if n <= 200 {
            check_real(&format!("random U {n}"), &a, n, Uplo::Upper);
        }
    }
    let (r, o) = WORST.with(|c| c.get());
    eprintln!("WORST random: res={r:.3} orth={o:.3}");
}

#[test]
#[ignore = "long"]
fn random_symmetric_2000_long() {
    let n = 2000;
    let a = rand_sym(n, 2000);
    check_real("random 2000", &a, n, Uplo::Lower);
}

#[test]
fn upper_and_lower_agree() {
    let n = 150;
    let a = rand_sym(n, 7);
    let l = eigh(&a, n, Uplo::Lower, false, &never).unwrap();
    let u = eigh(&a, n, Uplo::Upper, false, &never).unwrap();
    for (x, y) in l.w.iter().zip(u.w.iter()) {
        assert!((x - y).abs() <= 1e-12);
    }
}

#[test]
fn nan_in_unread_triangle_is_ignored() {
    for &n in &[4usize, 40, 160] {
        let a = rand_sym(n, 11 + n as u64);
        let mut al = a.clone();
        let mut au = a.clone();
        for j in 0..n {
            for i in 0..j {
                al[i + j * n] = f64::NAN; // strictly upper: unread for Lower
                au[j + i * n] = f64::NAN; // strictly lower: unread for Upper
            }
        }
        let rl = eigh(&al, n, Uplo::Lower, true, &never).unwrap();
        let ru = eigh(&au, n, Uplo::Upper, true, &never).unwrap();
        let (res, orth) = measures(&a, n, &rl.w, rl.v.as_ref().unwrap());
        assert!(res <= TOL && orth <= TOL);
        let (res, orth) = measures(&a, n, &ru.w, ru.v.as_ref().unwrap());
        assert!(res <= TOL && orth <= TOL);
        let r0 = eigh(&a, n, Uplo::Lower, true, &never).unwrap();
        assert_eq!(r0.w, rl.w);
    }
}

#[test]
fn nonfinite_in_read_triangle() {
    let n = 6;
    let mut a = rand_sym(n, 3);
    a[4 + 1 * n] = f64::NAN; // lower
    assert_eq!(eigh(&a, n, Uplo::Lower, true, &never), Err(EigError::NonFinite));
    assert_eq!(eigh(&a, n, Uplo::Lower, false, &never), Err(EigError::NonFinite));
    assert!(eigh(&a, n, Uplo::Upper, false, &never).is_ok());
    let mut b = rand_sym(n, 4);
    b[1 + 4 * n] = f64::INFINITY; // upper
    assert_eq!(eigh(&b, n, Uplo::Upper, true, &never), Err(EigError::NonFinite));
    assert!(eigh(&b, n, Uplo::Lower, true, &never).is_ok());
    let mut c = rand_sym(n, 5);
    c[2 + 2 * n] = f64::NEG_INFINITY;
    assert_eq!(eigh(&c, n, Uplo::Upper, true, &never), Err(EigError::NonFinite));
    assert_eq!(tridiag_eig(&[1.0, f64::NAN], &[0.5], true, &never), Err(EigError::NonFinite));
    assert_eq!(tridiag_eig(&[1.0, 2.0], &[f64::INFINITY], false, &never), Err(EigError::NonFinite));
    // Hermitian: the diagonal's imaginary part is not read (zheevd's convention): NaN, Inf or a finite value
    // there gives the same result as 0; a NaN in the diagonal's real part is refused
    for (k, bad) in [f64::NAN, f64::INFINITY, f64::NEG_INFINITY, 1e300].into_iter().enumerate() {
        for j in 0..n {
            let h0 = rand_herm(n, 6 + k as u64);
            let mut h = h0.clone();
            h[j + j * n].im = bad;
            for uplo in [Uplo::Lower, Uplo::Upper] {
                for want in [true, false] {
                    assert_eq!(zeigh(&h, n, uplo, want, &never), zeigh(&h0, n, uplo, want, &never), "j={j} {bad}");
                }
            }
            if bad.is_nan() {
                let mut r = h0.clone();
                r[j + j * n].re = bad;
                assert_eq!(zeigh(&r, n, Uplo::Lower, false, &never).map(|_| ()), Err(EigError::NonFinite));
            }
        }
    }
}

#[test]
fn sizes_and_lengths() {
    let r = eigh(&[], 0, Uplo::Lower, true, &never).unwrap();
    assert!(r.w.is_empty() && r.v.as_ref().is_some_and(|v| v.is_empty()));
    let r = eigh(&[], 0, Uplo::Upper, false, &never).unwrap();
    assert!(r.w.is_empty() && r.v.is_none());
    let r = zeigh(&[], 0, Uplo::Lower, true, &never).unwrap();
    assert!(r.w.is_empty());
    let (w, z) = tridiag_eig(&[], &[], true, &never).unwrap();
    assert!(w.is_empty() && z.is_some_and(|z| z.is_empty()));
    assert_eq!(eigh(&[1.0, 2.0, 3.0], 2, Uplo::Lower, true, &never), Err(EigError::BadLength));
    assert_eq!(eigh(&[1.0], MAX_N + 1, Uplo::Lower, true, &never), Err(EigError::TooLarge));
    assert_eq!(zeigh(&[C64::ONE], MAX_N + 1, Uplo::Lower, true, &never).map(|_| ()), Err(EigError::TooLarge));
    assert_eq!(zeigh(&[C64::ONE; 3], 2, Uplo::Lower, true, &never).map(|_| ()), Err(EigError::BadLength));
    assert_eq!(tridiag_eig(&[1.0, 2.0, 3.0], &[1.0], true, &never), Err(EigError::BadLength));
    // the values of a tridiagonal matrix need no n x n array: no bound on n but the vectors' own
    let (w, z) = tridiag_eig(&vec![1.0; 20_000], &vec![0.0; 19_999], false, &never).unwrap();
    assert!(w.len() == 20_000 && w.iter().all(|&x| x == 1.0) && z.is_none());
    // a longer buffer is fine, only n*n is read
    let mut a = vec![2.0, 1.0, 1.0, 2.0, f64::NAN];
    a.push(f64::NAN);
    let r = eigh(&a, 2, Uplo::Lower, true, &never).unwrap();
    assert!((r.w[0] - 1.0).abs() < 1e-15 && (r.w[1] - 3.0).abs() < 1e-15);
    // n = 1
    let r = eigh(&[-7.5], 1, Uplo::Upper, true, &never).unwrap();
    assert_eq!(r.w, vec![-7.5]);
    assert_eq!(r.v, Some(vec![1.0]));
    let (w, z) = tridiag_eig(&[3.0], &[], true, &never).unwrap();
    assert_eq!((w, z), (vec![3.0], Some(vec![1.0])));
}

#[test]
fn multiple_eigenvalues() {
    for &n in &[30usize, 100, 300] {
        let q = rand_orth(n, 77 + n as u64);
        let lam: Vec<f64> = (0..n).map(|i| [1.0, 1.0, 1.0, 2.0, 2.0, 3.0][i % 6] + (i / 6) as f64 * 0.0).collect();
        let a = sym_from(&q, &lam, n);
        check_real(&format!("multiple {n}"), &a, n, Uplo::Lower);
        let r = eigh(&a, n, Uplo::Upper, false, &never).unwrap();
        let mut want = lam.clone();
        want.sort_by(|a, b| a.total_cmp(b));
        for (x, y) in r.w.iter().zip(want.iter()) {
            assert!((x - y).abs() <= 50.0 * n as f64 * EPS * 3.0, "multiple {n}: {x} vs {y}");
        }
    }
    // a cluster of 40 equal values among distinct ones
    let n = 200;
    let q = rand_orth(n, 5);
    let lam: Vec<f64> = (0..n).map(|i| if i < 40 { 0.5 } else { i as f64 / n as f64 }).collect();
    let a = sym_from(&q, &lam, n);
    check_real("cluster 200", &a, n, Uplo::Lower);
}

#[test]
fn identity_zero_rank_one() {
    for &n in &[1usize, 7, 50, 300] {
        let mut id = vec![0.0; n * n];
        for i in 0..n {
            id[i + i * n] = 1.0;
        }
        check_real(&format!("identity {n}"), &id, n, Uplo::Lower);
        let r = eigh(&id, n, Uplo::Lower, false, &never).unwrap();
        assert!(r.w.iter().all(|&x| x == 1.0));
        let z = vec![0.0; n * n];
        let r = eigh(&z, n, Uplo::Lower, true, &never).unwrap();
        assert!(r.w.iter().all(|&x| x == 0.0));
        let (_, orth) = measures(&z, n, &r.w, r.v.as_ref().unwrap());
        assert!(orth <= TOL);
        // rank one u uᵀ: eigenvalues 0 (n-1 times) and |u|²
        let mut rg = Rng::new(n as u64);
        let u: Vec<f64> = (0..n).map(|_| rg.uni()).collect();
        let mut a = vec![0.0; n * n];
        for j in 0..n {
            for i in 0..n {
                a[i + j * n] = u[i] * u[j];
            }
        }
        check_real(&format!("rank one {n}"), &a, n, Uplo::Upper);
        let r = eigh(&a, n, Uplo::Lower, false, &never).unwrap();
        let un2: f64 = u.iter().map(|x| x * x).sum();
        assert!((r.w[n - 1] - un2).abs() <= 20.0 * n as f64 * EPS * un2);
        for &x in &r.w[..n - 1] {
            assert!(x.abs() <= 20.0 * n as f64 * EPS * un2);
        }
    }
}

#[test]
fn wilkinson() {
    wilkinson_at(&[3, 50, 125]);
}

/// The same at full size.
#[test]
#[ignore = "long"]
fn wilkinson_long() {
    wilkinson_at(&[3, 50, 250, 500]);
}

fn wilkinson_at(sizes: &[usize]) {
    // W21+: the famous close pairs
    let (d, e) = wilkinson_plus(10);
    let w = check_tridiag("W21+", &d, &e);
    // largest pair agrees to ~1e-14 relative: λ20 ≈ λ21 ≈ 10.746194182903...
    assert!((w[20] - 10.746_194_182_903_393).abs() < 1e-12, "W21 top {}", w[20]);
    assert!((w[20] - w[19]).abs() < 1e-13);
    for &m in sizes {
        let (d, e) = wilkinson_plus(m);
        check_tridiag(&format!("W{}+", 2 * m + 1), &d, &e);
    }
    // W(2m+1)-: d_i = m - i (antisymmetric diagonal)
    let m = 60;
    let n = 2 * m + 1;
    let d: Vec<f64> = (0..n).map(|i| m as f64 - i as f64).collect();
    check_tridiag("W121-", &d, &vec![1.0; n - 1]);
}

#[test]
fn glued_wilkinson() {
    // 20 copies of W21+ glued by delta: strong deflation in the merges
    for &delta in &[1e-14, 1e-10, 1e-6] {
        let (d0, _) = wilkinson_plus(10);
        let k = 20;
        let n = 21 * k;
        let mut d = Vec::with_capacity(n);
        let mut e = Vec::with_capacity(n - 1);
        for b in 0..k {
            d.extend_from_slice(&d0);
            e.extend(std::iter::repeat_n(1.0, 20));
            if b + 1 < k {
                e.push(delta);
            }
        }
        check_tridiag(&format!("glued W21+ x20 delta={delta:e}"), &d, &e);
    }
}

#[test]
fn graded_diagonal() {
    let n = 61;
    let mut a = vec![0.0; n * n];
    for i in 0..n {
        a[i + i * n] = 10f64.powf(-300.0 + 600.0 * i as f64 / (n - 1) as f64) * if i % 2 == 0 { 1.0 } else { -1.0 };
    }
    let r = eigh(&a, n, Uplo::Lower, true, &never).unwrap();
    assert!(ascending(&r.w));
    let (res, orth) = measures(&a, n, &r.w, r.v.as_ref().unwrap());
    eprintln!("graded diag: res={res:.3} orth={orth:.3}");
    assert!(res <= TOL && orth <= TOL);
    // the large eigenvalues are exact (diagonal input, only the tiny ones may be flushed by the scaling)
    let mut want: Vec<f64> = (0..n).map(|i| a[i + i * n]).collect();
    want.sort_by(|a, b| a.total_cmp(b));
    for (x, y) in r.w.iter().zip(want.iter()) {
        assert!((x - y).abs() <= 4.0 * EPS * 1e300, "{x} vs {y}");
        if y.abs() > 1e-100 {
            assert!((x - y).abs() <= 4.0 * EPS * y.abs(), "{x} vs {y}");
        }
    }
    // graded and coupled (a symmetric "Kahan-like" graded matrix)
    let n = 40;
    let mut g = vec![0.0; n * n];
    for j in 0..n {
        for i in j..n {
            let x = 10f64.powf(-((i + j) as f64) * 3.0);
            g[i + j * n] = x;
            g[j + i * n] = x;
        }
    }
    check_real("graded dense 40", &g, n, Uplo::Lower);
}

#[test]
fn tiny_and_huge_scalings() {
    let n = 100;
    let a = rand_sym(n, 99);
    let base = eigh(&a, n, Uplo::Lower, false, &never).unwrap().w;
    let an = frob(&a);
    for &s in &[1e-300, 1e-200, 1e-150, 1e150, 1e200, 1e300] {
        let b: Vec<f64> = a.iter().map(|x| x * s).collect();
        let (res, orth) = check_real(&format!("scaled {s:e}"), &b, n, Uplo::Lower);
        assert!(res <= TOL && orth <= TOL);
        let w = eigh(&b, n, Uplo::Upper, false, &never).unwrap().w;
        if s > 1e-300 {
            for (x, y) in w.iter().zip(base.iter()) {
                assert!((x / s - y).abs() <= 50.0 * n as f64 * EPS * an, "scaled {s:e}: {} vs {y}", x / s);
            }
        }
    }
    // subnormal entries: the matrix is scaled exactly into range, but eigenvalues are stored on the
    // subnormal grid (spacing 2^-1074), so only absolute accuracy at that grid can be asked for
    let s = 2f64.powi(-1000) * 2f64.powi(-60);
    let b: Vec<f64> = a.iter().map(|x| x * s).collect();
    let r = eigh(&b, n, Uplo::Lower, true, &never).unwrap();
    let (_, orth) = measures(&b, n, &r.w, r.v.as_ref().unwrap());
    assert!(orth <= TOL);
    let bexact: Vec<f64> = b.iter().map(|&x| x * 2f64.powi(1000) * 2f64.powi(60)).collect();
    let wb = eigh(&bexact, n, Uplo::Lower, false, &never).unwrap().w;
    for (x, y) in r.w.iter().zip(wb.iter()) {
        assert!((x - y * s).abs() <= 2.0 * 2f64.powi(-1074) + 50.0 * n as f64 * EPS * an * s, "subnormal: {x} vs {}", y * s);
    }
    // a matrix with entries near overflow
    let b: Vec<f64> = a.iter().map(|x| x * 1e307).collect();
    check_real("near overflow", &b, n, Uplo::Lower);
}

#[test]
fn clement_toeplitz_graded_tridiagonals() {
    // Clement: d = 0, e_i = sqrt(i (n - i)); eigenvalues ±(n-1), ±(n-3), ...
    for &n in &[2usize, 11, 26, 100, 501] {
        let d = vec![0.0; n];
        let e: Vec<f64> = (1..n).map(|i| ((i * (n - i)) as f64).sqrt()).collect();
        let w = check_tridiag(&format!("Clement {n}"), &d, &e);
        for (k, &x) in w.iter().enumerate() {
            let want = -(n as f64 - 1.0) + 2.0 * k as f64;
            assert!((x - want).abs() <= 20.0 * n as f64 * EPS * n as f64, "Clement {n}: {x} vs {want}");
        }
    }
    // Toeplitz (2, -1): 2 - 2 cos(k π / (n+1))
    for &n in &[30usize, 400] {
        let d = vec![2.0; n];
        let e = vec![-1.0; n - 1];
        let w = check_tridiag(&format!("Toeplitz {n}"), &d, &e);
        for (k, &x) in w.iter().enumerate() {
            let want = 2.0 - 2.0 * ((k + 1) as f64 * std::f64::consts::PI / (n + 1) as f64).cos();
            assert!((x - want).abs() <= 20.0 * n as f64 * EPS * 4.0);
        }
    }
    // graded: d_i = r^i, e_i = r^(i+1/2), both directions
    for &r in &[0.1f64, 10.0] {
        let n = 60;
        let d: Vec<f64> = (0..n).map(|i| r.powi(i as i32)).collect();
        let e: Vec<f64> = (0..n - 1).map(|i| r.powf(i as f64 + 0.5)).collect();
        check_tridiag(&format!("graded tridiag r={r}"), &d, &e);
    }
    // splits: exact zeros in e, zero matrix, a 1-2-1 with a zero diagonal block
    let n = 90;
    let mut rg = Rng::new(4);
    let d: Vec<f64> = (0..n).map(|_| rg.uni()).collect();
    let e: Vec<f64> = (0..n - 1).map(|i| if i % 31 == 30 { 0.0 } else { rg.uni() }).collect();
    check_tridiag("split tridiag", &d, &e);
    check_tridiag("zero tridiag", &vec![0.0; 40], &vec![0.0; 39]);
    // all equal diagonal with tiny coupling
    check_tridiag("constant + tiny", &vec![1.0; 64], &vec![1e-200; 63]);
}

#[test]
fn random_tridiagonals() {
    random_tridiagonals_at(&[1, 2, 3, 25, 26, 51, 100, 333]);
}

/// The same at full size.
#[test]
#[ignore = "long"]
fn random_tridiagonals_long() {
    random_tridiagonals_at(&[1, 2, 3, 25, 26, 51, 100, 333, 1000]);
}

fn random_tridiagonals_at(sizes: &[usize]) {
    for (k, &n) in sizes.iter().enumerate() {
        let mut rg = Rng::new(1000 + k as u64);
        let d: Vec<f64> = (0..n).map(|_| rg.uni()).collect();
        let e: Vec<f64> = (0..n.saturating_sub(1)).map(|_| rg.uni()).collect();
        check_tridiag(&format!("random tridiag {n}"), &d, &e);
    }
}

// ---------------------------------------------------------------- Hermitian

#[test]
fn hermitian_random() {
    for (k, &n) in [1usize, 2, 3, 5, 26, 50, 130, 200].iter().enumerate() {
        let a = rand_herm(n, 500 + k as u64);
        let w = check_herm(&format!("herm L {n}"), &a, n, Uplo::Lower);
        let w2 = check_herm(&format!("herm U {n}"), &a, n, Uplo::Upper);
        for (x, y) in w.iter().zip(w2.iter()) {
            assert!((x - y).abs() <= 1e-12);
        }
    }
}

#[test]
fn hermitian_multiple_and_garbage() {
    let n = 60;
    let u = rand_unitary(n, 9);
    let lam: Vec<f64> = (0..n).map(|i| [-1.0, -1.0, 2.0, 2.0, 2.0, 5.0][i % 6]).collect();
    let mut a = vec![C64::ZERO; n * n];
    for j in 0..n {
        for i in 0..n {
            let mut s = C64::ZERO;
            for k in 0..n {
                s += u[i + k * n].scale(lam[k]) * u[j + k * n].conj();
            }
            a[i + j * n] = s;
        }
    }
    for j in 0..n {
        a[j + j * n].im = 0.0;
        for i in j + 1..n {
            let x = a[i + j * n];
            a[j + i * n] = x.conj();
        }
    }
    let w = check_herm("herm multiple", &a, n, Uplo::Lower);
    let mut want = lam.clone();
    want.sort_by(|a, b| a.total_cmp(b));
    for (x, y) in w.iter().zip(want.iter()) {
        assert!((x - y).abs() <= 1e-12, "{x} vs {y}");
    }
    // garbage: NaN in the unread triangle and in the diagonal's imaginary parts
    let mut g = a.clone();
    for j in 0..n {
        g[j + j * n].im = f64::NAN;
        for i in 0..j {
            g[i + j * n] = C64::new(f64::NAN, f64::INFINITY);
        }
    }
    let r = zeigh(&g, n, Uplo::Lower, true, &never).unwrap();
    let (res, orth) = zmeasures(&a, n, &r.w, r.v.as_ref().unwrap());
    assert!(res <= TOL && orth <= TOL, "{res} {orth}");
    // NaN in the read triangle
    let mut b = a.clone();
    b[5 + 2 * n] = C64::new(0.0, f64::NAN);
    assert_eq!(zeigh(&b, n, Uplo::Lower, false, &never).map(|_| ()), Err(EigError::NonFinite));
    assert!(zeigh(&b, n, Uplo::Upper, false, &never).is_ok());
    // a real symmetric matrix as Hermitian gives the real eigenvalues
    let ar = rand_sym(40, 1);
    let ac: Vec<C64> = ar.iter().map(|&x| C64::new(x, 0.0)).collect();
    let wr = eigh(&ar, 40, Uplo::Lower, false, &never).unwrap().w;
    let wc = zeigh(&ac, 40, Uplo::Lower, false, &never).unwrap().w;
    for (x, y) in wr.iter().zip(wc.iter()) {
        assert!((x - y).abs() <= 1e-13);
    }
    // huge and tiny Hermitian
    for &s in &[1e-300, 1e300] {
        let h: Vec<C64> = rand_herm(30, 3).iter().map(|z| z.scale(s)).collect();
        check_herm(&format!("herm scaled {s:e}"), &h, 30, Uplo::Upper);
    }
}

// ---------------------------------------------------------------- cancel

#[test]
fn cancel_stops() {
    let yes = || true;
    let c: &dyn Fn() -> bool = &yes;
    let n = 200;
    let a = rand_sym(n, 1);
    assert_eq!(eigh(&a, n, Uplo::Lower, true, c), Err(EigError::Cancelled));
    assert_eq!(eigh(&a, n, Uplo::Lower, false, c), Err(EigError::Cancelled));
    let h = rand_herm(n, 1);
    assert_eq!(zeigh(&h, n, Uplo::Lower, true, c).map(|_| ()), Err(EigError::Cancelled));
    let mut rg = Rng::new(2);
    let d: Vec<f64> = (0..n).map(|_| rg.uni()).collect();
    let e: Vec<f64> = (0..n - 1).map(|_| rg.uni()).collect();
    assert_eq!(tridiag_eig(&d, &e, true, c), Err(EigError::Cancelled));
    assert_eq!(tridiag_eig(&d, &e, false, c), Err(EigError::Cancelled));
    // a cancel check that fires late (during divide and conquer / back-transformation)
    for limit in [3usize, 10, 40] {
        let count = Cell::new(0usize);
        let late = || {
            count.set(count.get() + 1);
            count.get() > limit
        };
        let c: &dyn Fn() -> bool = &late;
        assert_eq!(eigh(&a, n, Uplo::Lower, true, c), Err(EigError::Cancelled));
    }
    // never cancelling gives the plain result
    let no = || false;
    let c: &dyn Fn() -> bool = &no;
    let r = eigh(&a, n, Uplo::Lower, true, c).unwrap();
    assert_eq!(r, eigh(&a, n, Uplo::Lower, true, &never).unwrap());
}

// ---------------------------------------------------------------- adversarial entries

fn weird(r: &mut Rng) -> f64 {
    let u = r.uni();
    let k = (r.next_u64() % 10) as u32;
    match k {
        0 => 0.0,
        1 => 1.0,
        2 => -1.0,
        3 => u * 1e-310,
        4 => u * 1e300,
        5 => u * 1e-150,
        6 => (u * 8.0).round(),
        7 => f64::MIN_POSITIVE * u,
        8 => u * f64::MAX * 0.5,
        _ => u,
    }
}

#[test]
fn adversarial_entries() {
    adversarial(31337, 600, 13);
}

/// A longer run: `cargo test --release -- --ignored adversarial_long`
#[test]
#[ignore]
fn adversarial_long() {
    for seed in 1..=8u64 {
        adversarial(seed * 7777, 3000, 60);
    }
}

fn adversarial(seed: u64, trials: usize, nmax: usize) {
    let mut r = Rng::new(seed);
    for trial in 0..trials {
        let n = 1 + (trial % nmax);
        let n = if trial % 50 == 0 { 40 + trial % 150 } else { n };
        let mut a = vec![0.0; n * n];
        for j in 0..n {
            for i in j..n {
                let x = weird(&mut r);
                a[i + j * n] = x;
                a[j + i * n] = x;
            }
        }
        let uplo = if trial % 2 == 0 { Uplo::Lower } else { Uplo::Upper };
        // entries near f64::MAX may give an eigenvalue above MAX: then the result is Err(Overflow), never
        // an Ok holding an infinity
        if let Some(res) = ok_or_overflow(eigh(&a, n, uplo, true, &never)) {
            assert!(ascending(&res.w));
            assert!(res.w.iter().all(|x| x.is_finite()));
            let v = res.v.as_ref().expect("v");
            let (rs, orth) = measures(&a, n, &res.w, v);
            assert!(orth <= TOL, "trial {trial}: orth {orth}");
            // tiny entries flushed to zero by the scaling are within the backward error
            assert!(rs <= TOL, "trial {trial}: res {rs}");
        }
        // tridiagonal from the same entries
        let d: Vec<f64> = (0..n).map(|i| a[i + i * n]).collect();
        let e: Vec<f64> = (0..n.saturating_sub(1)).map(|i| a[i + 1 + i * n]).collect();
        if let Some(t) = ok_or_overflow(tridiag_eig(&d, &e, trial % 3 != 0, &never)) {
            assert!(ascending(&t.0));
            assert!(t.0.iter().all(|x| x.is_finite()));
        }
        // Hermitian with weird entries
        let mut h = vec![C64::ZERO; n * n];
        for j in 0..n {
            for i in j..n {
                let x = if i == j { C64::new(weird(&mut r), 0.0) } else { C64::new(weird(&mut r), weird(&mut r)) };
                h[i + j * n] = x;
                h[j + i * n] = x.conj();
            }
        }
        if let Some(hr) = ok_or_overflow(zeigh(&h, n, uplo, true, &never)) {
            assert!(ascending(&hr.w));
            assert!(hr.w.iter().all(|x| x.is_finite()));
            if n <= 60 {
                let (rs, orth) = zmeasures(&h, n, &hr.w, hr.v.as_ref().expect("v"));
                assert!(orth <= TOL && rs <= TOL, "herm trial {trial}: {rs} {orth}");
            }
        }
    }
}

/// Ok(x) gives Some(x), Err(Overflow) gives None; any other error fails the test.
fn ok_or_overflow<T>(r: Result<T, EigError>) -> Option<T> {
    match r {
        Ok(x) => Some(x),
        Err(EigError::Overflow) => None,
        Err(e) => panic!("unexpected error on finite input: {e:?}"),
    }
}
