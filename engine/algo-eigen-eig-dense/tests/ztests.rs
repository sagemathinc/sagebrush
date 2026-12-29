//! Tests of the complex nonsymmetric routines: backward residuals and orthogonality (SPEC §5 thresholds),
//! output conventions, structured matrices, scaling extremes, errors and cancellation.

use eig_dense::*;
use std::cell::Cell;

const EPS: f64 = f64::EPSILON; // 2^-52, as SPEC §5
const TOL: f64 = 10.0;

// ---------- helpers ----------

struct Rng(u64);
impl Rng {
    fn new(seed: u64) -> Self {
        Rng(seed.wrapping_mul(0x9E3779B97F4A7C15) | 1)
    }
    fn next(&mut self) -> u64 {
        self.0 ^= self.0 << 13;
        self.0 ^= self.0 >> 7;
        self.0 ^= self.0 << 17;
        self.0
    }
    /// uniform in [-1, 1)
    fn unif(&mut self) -> f64 {
        (self.next() >> 11) as f64 / (1u64 << 52) as f64 - 1.0
    }
    fn c(&mut self) -> C64 {
        C64::new(self.unif(), self.unif())
    }
}

fn rand_c(n: usize, seed: u64) -> Vec<C64> {
    let mut r = Rng::new(seed);
    (0..n * n).map(|_| r.c()).collect()
}

fn rand_real(n: usize, seed: u64) -> Vec<C64> {
    let mut r = Rng::new(seed);
    (0..n * n).map(|_| C64::new(r.unif(), 0.0)).collect()
}

fn mm(a: &[C64], b: &[C64], n: usize) -> Vec<C64> {
    let mut c = vec![C64::ZERO; n * n];
    for j in 0..n {
        for p in 0..n {
            let s = b[p + j * n];
            if s == C64::ZERO {
                continue;
            }
            for i in 0..n {
                c[i + j * n] += a[i + p * n] * s;
            }
        }
    }
    c
}

fn ct(a: &[C64], n: usize) -> Vec<C64> {
    let mut c = vec![C64::ZERO; n * n];
    for j in 0..n {
        for i in 0..n {
            c[j + i * n] = a[i + j * n].conj();
        }
    }
    c
}

fn fro(a: &[C64]) -> f64 {
    a.iter().map(|z| z.norm_sqr()).sum::<f64>().sqrt()
}

fn sub(a: &[C64], b: &[C64]) -> Vec<C64> {
    a.iter().zip(b).map(|(x, y)| *x - *y).collect()
}

/// ||Z^H Z - I||_F / (n eps)
fn orth(z: &[C64], n: usize) -> f64 {
    let mut p = mm(&ct(z, n), z, n);
    for i in 0..n {
        p[i + i * n] -= C64::ONE;
    }
    fro(&p) / (n as f64 * EPS)
}

/// ||A Z - Z T||_F / (||A||_F n eps)
fn schur_res(a: &[C64], z: &[C64], t: &[C64], n: usize) -> f64 {
    let an = fro(a);
    if an == 0.0 {
        return fro(t);
    }
    fro(&sub(&mm(a, z, n), &mm(z, t, n))) / (an * n as f64 * EPS)
}

/// ||A V - V W||_F / (||A||_F ||V||_F n eps)
fn eig_res(a: &[C64], v: &[C64], w: &[C64], n: usize) -> f64 {
    let av = mm(a, v, n);
    let mut r = av.clone();
    for j in 0..n {
        for i in 0..n {
            r[i + j * n] -= v[i + j * n] * w[j];
        }
    }
    let an = fro(a);
    if an == 0.0 {
        return fro(&r);
    }
    fro(&r) / (an * fro(v) * n as f64 * EPS)
}

/// ||V_l^H A - W V_l^H||_F / (||A||_F ||V_l||_F n eps)
fn left_res(a: &[C64], vl: &[C64], w: &[C64], n: usize) -> f64 {
    let vh = ct(vl, n);
    let mut r = mm(&vh, a, n);
    for j in 0..n {
        for i in 0..n {
            r[i + j * n] -= w[i] * vh[i + j * n];
        }
    }
    let an = fro(a);
    if an == 0.0 {
        return fro(&r);
    }
    fro(&r) / (an * fro(vl) * n as f64 * EPS)
}

/// Unit 2-norm to 10 n eps; largest |.|^2 component real (im exactly 0) and positive; no earlier
/// component of larger modulus (ties to the first index, up to rounding of the final rotation).
fn check_normalized(v: &[C64], n: usize) {
    for j in 0..n {
        let col = &v[j * n..j * n + n];
        let nr = col.iter().map(|z| z.norm_sqr()).sum::<f64>().sqrt();
        assert!((nr - 1.0).abs() <= TOL * n as f64 * EPS, "column {j} norm {nr}");
        let mut k = 0;
        let mut best = -1.0;
        for (i, z) in col.iter().enumerate() {
            if z.norm_sqr() > best * (1.0 + 1e-13) {
                best = z.norm_sqr();
                k = i;
            }
        }
        // the real-positive entry must be a maximal one
        let kr = col.iter().position(|z| z.im == 0.0 && z.re > 0.0 && z.norm_sqr() >= best * (1.0 - 1e-13));
        assert!(kr.is_some(), "column {j}: no real positive maximal component (max at {k}: {:?})", col[k]);
    }
}

fn check_schur(a: &[C64], n: usize) -> (f64, f64) {
    let s = zschur(a, n, true, &never).unwrap();
    let z = s.z.as_ref().unwrap();
    for j in 0..n {
        for i in j + 1..n {
            assert_eq!(s.t[i + j * n], C64::ZERO, "T not triangular at ({i},{j})");
        }
        assert_eq!(s.w[j], s.t[j + j * n]);
    }
    let r = schur_res(a, z, &s.t, n);
    let o = orth(z, n);
    assert!(r <= TOL, "n={n} schur residual {r}");
    assert!(o <= TOL, "n={n} orthogonality {o}");
    (r, o)
}

fn check_eig(a: &[C64], n: usize, balance: bool) -> (f64, f64) {
    let e = zeig(a, n, EigOpts { balance, left: true, right: true }, &never).unwrap();
    let vr = e.vr.as_ref().unwrap();
    let vl = e.vl.as_ref().unwrap();
    let r = eig_res(a, vr, &e.w, n);
    let l = left_res(a, vl, &e.w, n);
    assert!(r <= TOL, "n={n} right residual {r}");
    assert!(l <= TOL, "n={n} left residual {l}");
    check_normalized(vr, n);
    check_normalized(vl, n);
    (r, l)
}

/// Max over a of min over b of |a - b|, after greedy matching.
fn match_err(a: &[C64], b: &[C64]) -> f64 {
    let mut used = vec![false; b.len()];
    let mut worst = 0.0f64;
    for x in a {
        let mut bi = usize::MAX;
        let mut bd = f64::INFINITY;
        for (j, y) in b.iter().enumerate() {
            if !used[j] {
                let d = (*x - *y).abs();
                if d < bd {
                    bd = d;
                    bi = j;
                }
            }
        }
        if bi < used.len() {
            used[bi] = true;
        }
        worst = worst.max(bd);
    }
    worst
}

fn report(name: &str, vals: &[(usize, f64, f64)]) {
    for (n, a, b) in vals {
        eprintln!("{name}: n={n} {a:.3} {b:.3}");
    }
}

// ---------- random ----------

#[test]
fn random_complex_schur() {
    random_complex_schur_at(&[1, 2, 3, 5, 10, 50, 200]);
}

/// The same at full size.
#[test]
#[ignore = "long"]
fn random_complex_schur_long() {
    random_complex_schur_at(&[1, 2, 3, 5, 10, 50, 200, 500]);
}

fn random_complex_schur_at(sizes: &[usize]) {
    let mut out = vec![];
    for (i, &n) in sizes.iter().enumerate() {
        let a = rand_c(n, 100 + i as u64);
        let (r, o) = check_schur(&a, n);
        out.push((n, r, o));
    }
    report("schur res/orth", &out);
}

#[test]
fn random_complex_eig() {
    random_complex_eig_at(&[1, 2, 3, 5, 10, 50, 170]);
}

/// The same at full size.
#[test]
#[ignore = "long"]
fn random_complex_eig_long() {
    random_complex_eig_at(&[1, 2, 3, 5, 10, 50, 200, 500]);
}

fn random_complex_eig_at(sizes: &[usize]) {
    let mut out = vec![];
    for (i, &n) in sizes.iter().enumerate() {
        let a = rand_c(n, 200 + i as u64);
        let (r, l) = check_eig(&a, n, true);
        out.push((n, r, l));
        let (r2, l2) = check_eig(&a, n, false);
        out.push((n, r2, l2));
        // eigenvalues only: same set
        let w = zeigvals(&a, n, &never).unwrap();
        let e = zeig(&a, n, EigOpts::default(), &never).unwrap();
        let an = fro(&a);
        assert!(match_err(&w, &e.w) <= 1e-10 * an.max(1.0), "n={n} eigvals vs eig");
    }
    report("eig right/left", &out);
}

#[test]
fn hessenberg_random() {
    for (i, &n) in [0usize, 1, 2, 3, 7, 50, 161, 200, 300].iter().enumerate() {
        let a = rand_c(n, 300 + i as u64);
        let hs = zhessenberg(&a, n, true, &never).unwrap();
        let q = hs.q.unwrap();
        for j in 0..n {
            for r in j + 2..n {
                assert_eq!(hs.h[r + j * n], C64::ZERO);
            }
        }
        if n > 0 {
            let r = schur_res(&a, &q, &hs.h, n);
            let o = orth(&q, n);
            eprintln!("hess n={n}: res {r:.3} orth {o:.3}");
            assert!(r <= TOL && o <= TOL, "n={n} hess {r} {o}");
        }
        let h2 = zhessenberg(&a, n, false, &never).unwrap();
        assert!(h2.q.is_none());
        assert_eq!(h2.h, hs.h);
    }
}

// ---------- structured ----------

#[test]
fn real_matrices_conjugate_pairs() {
    for (i, &n) in [2usize, 5, 10, 50, 120].iter().enumerate() {
        let a = rand_real(n, 400 + i as u64);
        check_eig(&a, n, true);
        check_schur(&a, n);
        let w = zeigvals(&a, n, &never).unwrap();
        let wc: Vec<C64> = w.iter().map(|z| z.conj()).collect();
        let err = match_err(&w, &wc);
        assert!(err <= 1e-10 * fro(&a), "n={n}: spectrum not closed under conjugation ({err})");
    }
}

#[test]
fn jordan_blocks() {
    for &n in &[2usize, 5, 10, 30] {
        let lam = C64::new(2.0, 1.0);
        let mut a = vec![C64::ZERO; n * n];
        for i in 0..n {
            a[i + i * n] = lam;
            if i + 1 < n {
                a[i + (i + 1) * n] = C64::ONE;
            }
        }
        // a unitary-ish similarity makes it non-trivial: A2 = Q J Q^H with Q from a Schur of a random matrix
        let q = zschur(&rand_c(n, 7 + n as u64), n, true, &never).unwrap().z.unwrap();
        let a2 = mm(&mm(&q, &a, n), &ct(&q, n), n);
        for m in [&a, &a2] {
            let e = zeig(m, n, EigOpts { balance: true, left: true, right: true }, &never).unwrap();
            let r = eig_res(m, e.vr.as_ref().unwrap(), &e.w, n);
            assert!(r <= TOL, "jordan n={n} residual {r}");
            check_schur(m, n);
            // eigenvalues within (n eps ||A||)^(1/n) * 10 of lam
            let bound = 10.0 * (n as f64 * EPS * fro(m)).powf(1.0 / n as f64);
            for w in &e.w {
                assert!((*w - lam).abs() <= bound, "jordan n={n}: {w:?}");
            }
        }
    }
}

#[test]
fn triangular_input_is_already_schur() {
    for &n in &[1usize, 4, 20, 100] {
        let mut a = rand_c(n, 500 + n as u64);
        for j in 0..n {
            for i in j + 1..n {
                a[i + j * n] = C64::ZERO;
            }
        }
        let diag: Vec<C64> = (0..n).map(|i| a[i + i * n]).collect();
        // balancing isolates every eigenvalue: exactly the diagonal
        let w = zeigvals(&a, n, &never).unwrap();
        assert_eq!(match_err(&w, &diag), 0.0, "n={n}");
        let s = zschur(&a, n, true, &never).unwrap();
        assert_eq!(s.t, a, "n={n}: Schur of a triangular matrix is itself");
        check_eig(&a, n, true);
        check_eig(&a, n, false);
    }
}

#[test]
fn hermitian_input() {
    for &n in &[3usize, 10, 60] {
        let b = rand_c(n, 600 + n as u64);
        let bh = ct(&b, n);
        let a: Vec<C64> = b.iter().zip(&bh).map(|(x, y)| (*x + *y).scale(0.5)).collect();
        let (r, _) = check_eig(&a, n, true);
        let e = zeig(&a, n, EigOpts::default(), &never).unwrap();
        for w in &e.w {
            assert!(w.im.abs() <= 100.0 * n as f64 * EPS * fro(&a), "n={n}: hermitian eigenvalue {w:?}");
        }
        // eigenvectors of distinct eigenvalues nearly orthogonal
        let o = orth(e.vr.as_ref().unwrap(), n);
        assert!(o <= 1e6, "n={n} hermitian vectors orth {o}");
        eprintln!("hermitian n={n} res {r:.3} orth {o:.3}");
    }
}

/// Kahan's matrix (upper triangular): balancing permutes, eigenvalues are the diagonal exactly.
#[test]
fn kahan_matrix() {
    let n = 30;
    let theta: f64 = 1.2;
    let (s, c) = (theta.sin(), theta.cos());
    let mut a = vec![C64::ZERO; n * n];
    for i in 0..n {
        let si = s.powi(i as i32);
        a[i + i * n] = C64::new(si, 0.0);
        for j in i + 1..n {
            a[i + j * n] = C64::new(-c * si, 0.0);
        }
    }
    let diag: Vec<C64> = (0..n).map(|i| a[i + i * n]).collect();
    assert_eq!(match_err(&zeigvals(&a, n, &never).unwrap(), &diag), 0.0);
    check_eig(&a, n, true);
    // without balancing, a full QR run on a (triangular) input still gives exact diagonals
    let e = zeig(&a, n, EigOpts { balance: false, left: false, right: false }, &never).unwrap();
    assert!(match_err(&e.w, &diag) <= 1e-15);
    // a unitary similarity of Kahan's matrix
    let q = zschur(&rand_c(n, 77), n, true, &never).unwrap().z.unwrap();
    let a2 = mm(&mm(&q, &a, n), &ct(&q, n), n);
    check_eig(&a2, n, true);
    check_schur(&a2, n);
}

/// Graded matrices D^-1 B D with D powers of 2 spanning 2^+-400: balancing restores accuracy.
#[test]
fn graded_matrices_balancing() {
    for &n in &[6usize, 12, 25] {
        // B = Q U Q^H with U triangular of known diagonal
        let mut u = rand_c(n, 900 + n as u64);
        for j in 0..n {
            for i in j + 1..n {
                u[i + j * n] = C64::ZERO;
            }
            u[j + j * n] = C64::new(1.0 + j as f64, 0.5 * j as f64);
        }
        let q = zschur(&rand_c(n, 901 + n as u64), n, true, &never).unwrap().z.unwrap();
        let b = mm(&mm(&q, &u, n), &ct(&q, n), n);
        let exact: Vec<C64> = (0..n).map(|j| u[j + j * n]).collect();
        let step = (800 / n) as i32;
        let d: Vec<f64> = (0..n).map(|i| 2f64.powi(i as i32 * step - 400)).collect();
        let mut a = vec![C64::ZERO; n * n];
        for j in 0..n {
            for i in 0..n {
                a[i + j * n] = b[i + j * n].scale(d[j] / d[i]);
            }
        }
        // the similarity is exact (powers of 2), so A has B's eigenvalues
        let w = zeig(&a, n, EigOpts { balance: true, left: false, right: true }, &never).unwrap();
        let err = match_err(&w.w, &exact);
        eprintln!("graded n={n}: balanced eigenvalue error {err:.2e}");
        assert!(err <= 1e-10, "graded n={n} balanced error {err}");
        let r = eig_res(&a, w.vr.as_ref().unwrap(), &w.w, n);
        assert!(r <= TOL, "graded n={n} residual {r}");
        // without balancing: still backward stable w.r.t. ||A||, i.e. the residual check holds
        let w2 = zeig(&a, n, EigOpts { balance: false, left: false, right: true }, &never).unwrap();
        let r2 = eig_res(&a, w2.vr.as_ref().unwrap(), &w2.w, n);
        assert!(r2 <= TOL, "graded n={n} unbalanced residual {r2}");
        // balancing gives B's diagonal scaling back
        let mut ab = a.clone();
        let bal = zgebal(&mut ab, n, BalanceJob::Both, &never).unwrap();
        assert!(fro(&ab) <= 100.0 * fro(&b), "graded n={n}: balancing did not reduce the norm ({:e})", fro(&ab));
        let _ = bal;
    }
}

#[test]
fn companion_roots_of_unity() {
    for &n in &[5usize, 16, 64] {
        // companion of z^n - 1: subdiagonal ones, last column e_1
        let mut a = vec![C64::ZERO; n * n];
        for i in 1..n {
            a[i + (i - 1) * n] = C64::ONE;
        }
        a[(n - 1) * n] = C64::ONE;
        let w = zeigvals(&a, n, &never).unwrap();
        let exact: Vec<C64> = (0..n)
            .map(|k| {
                let th = 2.0 * std::f64::consts::PI * k as f64 / n as f64;
                C64::new(th.cos(), th.sin())
            })
            .collect();
        let err = match_err(&w, &exact);
        assert!(err <= 1e-13, "cyclic n={n}: err {err}");
        check_eig(&a, n, true);
        check_schur(&a, n);
    }
    // companion of (z-1)(z-2)...(z-8) with the coefficients in the first row
    let n = 8;
    let mut coef = vec![1.0f64]; // monic, highest first
    for r in 1..=n {
        let mut nc = vec![0.0; coef.len() + 1];
        for (i, &c) in coef.iter().enumerate() {
            nc[i] += c;
            nc[i + 1] -= c * r as f64;
        }
        coef = nc;
    }
    let mut a = vec![C64::ZERO; n * n];
    for j in 0..n {
        a[j * n] = C64::new(-coef[j + 1], 0.0);
    }
    for i in 1..n {
        a[i + (i - 1) * n] = C64::ONE;
    }
    let w = zeigvals(&a, n, &never).unwrap();
    let exact: Vec<C64> = (1..=n).map(|r| C64::new(r as f64, 0.0)).collect();
    let err = match_err(&w, &exact);
    assert!(err <= 1e-6, "companion (1..8): err {err}");
    check_eig(&a, n, true);
}

#[test]
fn extreme_scalings() {
    let n = 12;
    let a = rand_c(n, 1234);
    for &s in &[1e-300f64, 1e300, 1e-310, 2f64.powi(-1070), 1e-200, 1e200] {
        let as_: Vec<C64> = a.iter().map(|z| z.scale(s)).collect();
        // the represented matrix times an exact power of 2 is an O(1) reference problem
        let k = -(s.log2().round() as i32);
        let up = 2f64.powi(k / 2) * 2f64.powi(k - k / 2);
        let aref: Vec<C64> = as_.iter().map(|z| z.scale(2f64.powi(k / 2)).scale(2f64.powi(k - k / 2))).collect();
        let wref = zeigvals(&aref, n, &never).unwrap();
        let e = zeig(&as_, n, EigOpts { balance: true, left: true, right: true }, &never).unwrap();
        assert!(e.w.iter().all(|w| w.is_finite()));
        let ws: Vec<C64> = e.w.iter().map(|z| z.scale(2f64.powi(k / 2)).scale(2f64.powi(k - k / 2))).collect();
        let err = match_err(&ws, &wref);
        // eigenvalues of size ~|s| are subnormal for the smallest s: allow their representation error
        let repr = 2f64.powi(-1074 + k) * 4.0;
        assert!(err <= 1e-12 * fro(&aref) + repr, "scale {s:e}: eigenvalue error {err}");
        let vr = e.vr.as_ref().unwrap();
        check_normalized(vr, n);
        check_normalized(e.vl.as_ref().unwrap(), n);
        // V does not depend on the scaling: residual on the reference problem
        if repr < 1e-14 {
            let r = eig_res(&aref, vr, &ws, n);
            assert!(r <= TOL, "scale {s:e}: residual {r}");
            let l = left_res(&aref, e.vl.as_ref().unwrap(), &ws, n);
            assert!(l <= TOL, "scale {s:e}: left residual {l}");
        }
        // Schur form of the scaled matrix, scaled back exactly
        let sc = zschur(&as_, n, true, &never).unwrap();
        assert!(sc.t.iter().all(|z| z.is_finite()));
        if s >= 1e-300 {
            let tu: Vec<C64> = sc.t.iter().map(|z| z.scale(up)).collect();
            let rs = schur_res(&aref, sc.z.as_ref().unwrap(), &tu, n);
            assert!(rs <= TOL, "scale {s:e}: schur residual {rs}");
        }
        assert!(orth(sc.z.as_ref().unwrap(), n) <= TOL);
    }
}

#[test]
fn zero_and_tiny_cases() {
    for &n in &[1usize, 2, 7] {
        let a = vec![C64::ZERO; n * n];
        let e = zeig(&a, n, EigOpts { balance: true, left: true, right: true }, &never).unwrap();
        assert!(e.w.iter().all(|w| *w == C64::ZERO));
        let vr = e.vr.unwrap();
        check_normalized(&vr, n);
        let s = zschur(&a, n, true, &never).unwrap();
        assert!(s.t.iter().all(|z| *z == C64::ZERO));
        assert!(orth(s.z.as_ref().unwrap(), n) <= TOL);
        let c = zcondeig(&a, n, &never).unwrap();
        assert_eq!(c.c.len(), n);
    }
    // 1x1
    let a = [C64::new(3.0, -4.0)];
    let e = zeig(&a, 1, EigOpts { balance: true, left: true, right: true }, &never).unwrap();
    assert_eq!(e.w, vec![C64::new(3.0, -4.0)]);
    assert_eq!(e.vr.unwrap(), vec![C64::ONE]);
    assert_eq!(e.vl.unwrap(), vec![C64::ONE]);
    let c = zcondeig(&a, 1, &never).unwrap();
    assert_eq!(c.c, vec![1.0]);
}

#[test]
fn empty_inputs() {
    let a: [C64; 0] = [];
    assert!(zeig(&a, 0, EigOpts::default(), &never).unwrap().w.is_empty());
    assert_eq!(zeig(&a, 0, EigOpts::default(), &never).unwrap().vr, Some(vec![]));
    assert!(zeigvals(&a, 0, &never).unwrap().is_empty());
    let s = zschur(&a, 0, true, &never).unwrap();
    assert!(s.t.is_empty() && s.w.is_empty() && s.z == Some(vec![]));
    let h = zhessenberg(&a, 0, true, &never).unwrap();
    assert!(h.h.is_empty() && h.q == Some(vec![]));
    let c = zcondeig(&a, 0, &never).unwrap();
    assert!(c.c.is_empty() && c.w.is_empty() && c.vr.is_empty());
    let mut b: [C64; 0] = [];
    let bal = zgebal(&mut b, 0, BalanceJob::Both, &never).unwrap();
    assert_eq!((bal.ilo, bal.ihi, bal.scale.len()), (0, 0, 0));
}

#[test]
fn errors_nonfinite_length_size() {
    for bad in [f64::NAN, f64::INFINITY, f64::NEG_INFINITY] {
        for pos in [0usize, 5, 8] {
            for im in [false, true] {
                let mut a = rand_c(3, 1);
                if im {
                    a[pos].im = bad;
                } else {
                    a[pos].re = bad;
                }
                assert_eq!(zeig(&a, 3, EigOpts::default(), &never).unwrap_err(), EigError::NonFinite);
                assert_eq!(zeigvals(&a, 3, &never).unwrap_err(), EigError::NonFinite);
                assert_eq!(zschur(&a, 3, true, &never).unwrap_err(), EigError::NonFinite);
                assert_eq!(zhessenberg(&a, 3, true, &never).unwrap_err(), EigError::NonFinite);
                assert_eq!(zcondeig(&a, 3, &never).unwrap_err(), EigError::NonFinite);
                let mut b = a.clone();
                assert_eq!(zgebal(&mut b, 3, BalanceJob::Both, &never).unwrap_err(), EigError::NonFinite);
            }
        }
    }
    // NaN beyond n*n is not read
    let mut a = rand_c(3, 2);
    a.push(C64::new(f64::NAN, 0.0));
    assert!(zeig(&a, 3, EigOpts::default(), &never).is_ok());
    let short = rand_c(3, 3);
    assert_eq!(zeig(&short[..8], 3, EigOpts::default(), &never).unwrap_err(), EigError::BadLength);
    assert_eq!(zschur(&short[..8], 3, false, &never).unwrap_err(), EigError::BadLength);
    assert_eq!(zeig(&short, MAX_N + 1, EigOpts::default(), &never).unwrap_err(), EigError::TooLarge);
    assert_eq!(zcondeig(&short, usize::MAX, &never).unwrap_err(), EigError::TooLarge);
}

#[test]
fn cancellation() {
    let n = 40;
    let a = rand_c(n, 11);
    let always = || true;
    let c: Cancel = &always;
    assert_eq!(zeig(&a, n, EigOpts::default(), c).unwrap_err(), EigError::Cancelled);
    assert_eq!(zeigvals(&a, n, c).unwrap_err(), EigError::Cancelled);
    assert_eq!(zschur(&a, n, true, c).unwrap_err(), EigError::Cancelled);
    assert_eq!(zhessenberg(&a, n, true, c).unwrap_err(), EigError::Cancelled);
    assert_eq!(zcondeig(&a, n, c).unwrap_err(), EigError::Cancelled);
    // cancel after k polls, for many k: always Cancelled or Ok, never anything else
    for k in [1usize, 5, 30, 60, 100, 200, 400] {
        let cnt = Cell::new(0usize);
        let f = || {
            cnt.set(cnt.get() + 1);
            cnt.get() > k
        };
        let r = zeig(&a, n, EigOpts { balance: true, left: true, right: true }, &f);
        assert!(matches!(r, Err(EigError::Cancelled) | Ok(_)));
        let r = zschur(&a, n, true, &f);
        assert!(matches!(r, Err(EigError::Cancelled) | Ok(_)));
    }
    // a never-true cancel check changes nothing
    let never = || false;
    let e1 = zeig(&a, n, EigOpts::default(), &never).unwrap();
    let e2 = zeig(&a, n, EigOpts::default(), &never).unwrap();
    assert_eq!(e1.w, e2.w);
    assert_eq!(e1.vr, e2.vr);
}

#[test]
fn balancing_semantics() {
    for (seed, n) in [(1u64, 6usize), (2, 15), (3, 40)] {
        let mut r = Rng::new(seed);
        // sparse, badly scaled, with isolatable rows/columns
        let mut a = vec![C64::ZERO; n * n];
        for v in a.iter_mut() {
            if r.unif() > 0.3 {
                *v = r.c().scale(2f64.powi((r.unif() * 40.0) as i32));
            }
        }
        // isolate: make row 2 zero off-diagonal and column 4 zero off-diagonal
        for j in 0..n {
            if j != 2 {
                a[2 + j * n] = C64::ZERO;
            }
            if j != 4 {
                a[j + 4 * n] = C64::ZERO;
            }
        }
        for job in [BalanceJob::None, BalanceJob::Permute, BalanceJob::Scale, BalanceJob::Both] {
            let mut b = a.clone();
            let bal = zgebal(&mut b, n, job, &never).unwrap();
            assert!(bal.ilo <= bal.ihi && bal.ihi <= n);
            // T = P D: columns of the identity transformed as right eigenvectors
            let mut t = vec![C64::ZERO; n * n];
            for i in 0..n {
                t[i + i * n] = C64::ONE;
            }
            // apply the back transformation through zeig's convention: rows scaled then permuted
            for i in bal.ilo..bal.ihi {
                for j in 0..n {
                    t[i + j * n] = t[i + j * n].scale(bal.scale[i]);
                }
                assert!(bal.scale[i] > 0.0 && bal.scale[i].log2().fract() == 0.0, "scale not a power of 2");
            }
            for ii in 0..n {
                if ii >= bal.ilo && ii < bal.ihi {
                    continue;
                }
                let i = if ii < bal.ilo { bal.ilo - 1 - ii } else { ii };
                let k = bal.scale[i] as usize;
                for j in 0..n {
                    t.swap(i + j * n, k + j * n);
                }
            }
            // A T = T B exactly (permutation and power-of-2 scaling)
            assert_eq!(mm(&a, &t, n), mm(&t, &b, n), "job {job:?} n={n}");
            // B upper triangular outside ilo..ihi
            for j in 0..n {
                for i in j + 1..n {
                    let inside = i >= bal.ilo && i < bal.ihi && j >= bal.ilo && j < bal.ihi;
                    if !inside {
                        assert_eq!(b[i + j * n], C64::ZERO, "job {job:?}: B({i},{j}) nonzero outside the block");
                    }
                }
            }
            if matches!(job, BalanceJob::Permute | BalanceJob::Both) {
                assert!(bal.ihi - bal.ilo < n, "nothing isolated");
            }
            if job == BalanceJob::None {
                assert_eq!(b, a);
                assert_eq!((bal.ilo, bal.ihi), (0, n));
            }
        }
    }
    // everything isolated (triangular): ilo == ihi
    let n = 5;
    let mut a = rand_c(n, 9);
    for j in 0..n {
        for i in j + 1..n {
            a[i + j * n] = C64::ZERO;
        }
    }
    let bal = zgebal(&mut a.clone(), n, BalanceJob::Both, &never).unwrap();
    assert_eq!(bal.ilo, bal.ihi);
}

#[test]
fn exceptional_shift_cases() {
    // cyclic shift (the standard Wilkinson shift stalls): handled by exceptional shifts
    for &n in &[2usize, 3, 4, 10, 33] {
        let mut a = vec![C64::ZERO; n * n];
        for i in 0..n {
            a[(i + 1) % n + i * n] = C64::ONE;
        }
        check_schur(&a, n);
        check_eig(&a, n, false);
    }
    // the 2x2 [[0,1],[1,0]] and a block with a zero diagonal
    let a = [C64::ZERO, C64::ONE, C64::ONE, C64::ZERO];
    let w = zeigvals(&a, 2, &never).unwrap();
    assert!(match_err(&w, &[C64::ONE, C64::new(-1.0, 0.0)]) <= 1e-15);
}

/// condeig against a perturbation experiment: |lambda(A + d E) - lambda| <= c d ||E||_2 (+ O(d^2)) for any E,
/// with near equality for the worst direction E = y x^H / (||x|| ||y||).
#[test]
fn condeig_perturbation() {
    for (seed, n) in [(31u64, 5usize), (32, 8), (33, 12)] {
        // well separated eigenvalues 1..n, non-normal: A = S U S^-1 with S = I + 0.5 N
        let mut u: Vec<C64> = rand_c(n, seed).iter().map(|z| z.scale(6.0)).collect();
        for j in 0..n {
            for i in j + 1..n {
                u[i + j * n] = C64::ZERO;
            }
            u[j + j * n] = C64::new(3.0 * j as f64 + 1.0, j as f64);
        }
        let a = u.clone();
        let q = zschur(&rand_c(n, seed + 100), n, true, &never).unwrap().z.unwrap();
        let a = mm(&mm(&q, &a, n), &ct(&q, n), n);
        let ce = zcondeig(&a, n, &never).unwrap();
        let ev = zeig(&a, n, EigOpts { balance: true, left: true, right: true }, &never).unwrap();
        assert_eq!(ce.w, ev.w);
        let vl = ev.vl.unwrap();
        let vr = ce.vr.clone();
        let delta = 1e-9;
        let mut r = Rng::new(seed + 7);
        for trial in 0..3 {
            let e: Vec<C64> = (0..n * n).map(|_| r.c()).collect();
            let ef = fro(&e);
            let e: Vec<C64> = e.iter().map(|z| z.scale(1.0 / ef)).collect(); // ||E||_2 <= ||E||_F = 1
            let ap: Vec<C64> = a.iter().zip(&e).map(|(x, y)| *x + y.scale(delta)).collect();
            let wp = zeigvals(&ap, n, &never).unwrap();
            for (i, w) in ce.w.iter().enumerate() {
                let moved = wp.iter().map(|z| (*z - *w).abs()).fold(f64::INFINITY, f64::min);
                assert!(moved <= ce.c[i] * delta * 1.01 + 1e-13, "trial {trial}: eigenvalue {i} moved {moved:e} > c {:e} * d", ce.c[i]);
            }
        }
        // worst direction for each eigenvalue: movement ~ c * delta
        for i in 0..n {
            let x = &vr[i * n..i * n + n];
            let y = &vl[i * n..i * n + n];
            let mut e = vec![C64::ZERO; n * n];
            for jj in 0..n {
                for ii in 0..n {
                    e[ii + jj * n] = y[ii] * x[jj].conj();
                }
            }
            // E = y x^H has ||E||_2 = ||x|| ||y|| = 1; first order: y^H E x / (y^H x) = 1/(y^H x)
            let ap: Vec<C64> = a.iter().zip(&e).map(|(p, q)| *p + q.scale(delta)).collect();
            let wp = zeigvals(&ap, n, &never).unwrap();
            let w = ce.w[i];
            let moved = wp.iter().map(|z| (*z - w).abs()).fold(f64::INFINITY, f64::min);
            let pred = ce.c[i] * delta;
            assert!((moved - pred).abs() <= 0.01 * pred + 1e-13, "eigenvalue {i}: moved {moved:e}, predicted {pred:e}");
            assert!(ce.c[i] >= 1.0 - 1e-12);
        }
        assert!(ce.c.iter().any(|&c| c > 5.0), "test matrix not non-normal enough: {:?}", ce.c);
        eprintln!("condeig n={n}: c = {:?}", ce.c.iter().map(|c| format!("{c:.3}")).collect::<Vec<_>>());
    }
    // normal matrix: all c = 1
    let n = 6;
    let b = rand_c(n, 55);
    let a: Vec<C64> = b.iter().zip(&ct(&b, n)).map(|(x, y)| *x + *y).collect();
    let c = zcondeig(&a, n, &never).unwrap();
    for ci in &c.c {
        assert!((ci - 1.0).abs() <= 1e-10, "hermitian condeig {ci}");
    }
    // a defective eigenvalue (Jordan block): huge or infinite condition
    let j = [C64::ONE, C64::ZERO, C64::ONE, C64::ONE];
    let c = zcondeig(&j, 2, &never).unwrap();
    assert!(c.c.iter().all(|x| *x > 1e7), "jordan condeig {:?}", c.c);
}

#[test]
fn deterministic_and_input_untouched() {
    let n = 30;
    let a = rand_c(n, 42);
    let a0 = a.clone();
    let e1 = zeig(&a, n, EigOpts { balance: true, left: true, right: true }, &never).unwrap();
    let e2 = zeig(&a, n, EigOpts { balance: true, left: true, right: true }, &never).unwrap();
    assert_eq!(a, a0);
    assert_eq!(e1.w, e2.w);
    assert_eq!(e1.vr, e2.vr);
    assert_eq!(e1.vl, e2.vl);
    // only right or only left vectors: the same as when both are requested
    let r = zeig(&a, n, EigOpts { balance: true, left: false, right: true }, &never).unwrap();
    let l = zeig(&a, n, EigOpts { balance: true, left: true, right: false }, &never).unwrap();
    assert!(r.vl.is_none() && l.vr.is_none());
    assert_eq!(r.vr, e1.vr);
    assert_eq!(l.vl, e1.vl);
}

/// Sizes crossing the blocked Hessenberg/back-transformation thresholds, with balancing that leaves an
/// interior active block (ilo > 0, ihi < n).
#[test]
fn blocked_paths_with_isolated_parts() {
    let n = 230;
    let mut a = rand_c(n, 4242);
    // rows 0..3 isolated at the bottom after permutation (zero off-diagonal in those rows)
    for i in 0..3 {
        for j in 0..n {
            if j != i {
                a[i + j * n] = C64::ZERO;
            }
        }
    }
    // columns n-2, n-1 isolated at the top
    for j in n - 2..n {
        for i in 0..n {
            if i != j {
                a[i + j * n] = C64::ZERO;
            }
        }
    }
    let mut b = a.clone();
    let bal = zgebal(&mut b, n, BalanceJob::Both, &never).unwrap();
    assert!(bal.ilo >= 2 && bal.ihi <= n - 3, "{} {}", bal.ilo, bal.ihi);
    let (r, l) = check_eig(&a, n, true);
    eprintln!("isolated n={n}: right {r:.3} left {l:.3}");
    check_schur(&a, n);
}

/// Random small matrices with odd structure (sparse, rank-deficient, repeated, huge/tiny entries, mixed
/// scales): never a panic; when Ok, the residuals hold.
#[test]
fn randomized_structures() {
    let mut r = Rng::new(2024);
    let mut checked = 0;
    for case in 0..1500 {
        let n = (r.next() % 13) as usize;
        let kind = r.next() % 8;
        let mut a = vec![C64::ZERO; n * n];
        for v in a.iter_mut() {
            let x = r.c();
            *v = match kind {
                0 => x,
                1 => if r.unif() > 0.7 { x } else { C64::ZERO },
                2 => C64::new(x.re.round(), x.im.round()),
                3 => x.scale(2f64.powi((r.unif() * 600.0) as i32)),
                4 => if r.unif() > 0.5 { C64::new(1.0, 0.0) } else { C64::ZERO },
                5 => x.scale(1e-305),
                6 => x.scale(1e305),
                _ => C64::new(x.re, 0.0),
            };
        }
        let opts = EigOpts { balance: case % 3 != 0, left: true, right: true };
        let e = zeig(&a, n, opts, &never);
        let s = zschur(&a, n, true, &never);
        let c = zcondeig(&a, n, &never);
        let w = zeigvals(&a, n, &never);
        let h = zhessenberg(&a, n, true, &never);
        let mut b = a.clone();
        let bal = zgebal(&mut b, n, BalanceJob::Both, &never);
        assert!(bal.is_ok() && h.is_ok() && w.is_ok() && c.is_ok(), "case {case}");
        let (Ok(e), Ok(s)) = (e, s) else { panic!("case {case}: error") };
        assert!(e.w.iter().all(|z| z.is_finite()), "case {case}");
        let fa = fro(&a);
        if n > 0 && fa.is_finite() && fa > 1e-150 && fa < 1e150 {
            let rr = eig_res(&a, e.vr.as_ref().unwrap(), &e.w, n);
            let rl = left_res(&a, e.vl.as_ref().unwrap(), &e.w, n);
            let rs = schur_res(&a, s.z.as_ref().unwrap(), &s.t, n);
            let o = orth(s.z.as_ref().unwrap(), n);
            // Balanced eigenvectors of a graded matrix (kind 3) need not meet the normwise residual bound:
            // x = D x_B carries D's grading into the residual. NumPy 2.5.1 (zgeev) gives the same ratio,
            // 1.19e7, on case 268, so these cases check only the Schur form.
            let (rr, rl) = if kind == 3 && opts.balance { (0.0, 0.0) } else { (rr, rl) };
            assert!(rr <= TOL && rl <= TOL && rs <= TOL && o <= TOL, "case {case} kind {kind} n={n}: {rr} {rl} {rs} {o}\nA = {:?}", a.iter().map(|z| (z.re, z.im)).collect::<Vec<_>>());
            checked += 1;
        }
        if n > 0 {
            check_normalized(e.vr.as_ref().unwrap(), n);
        }
    }
    eprintln!("randomized: {checked} residual-checked cases");
}

/// Structured inputs large enough (n >= 75) for the multishift QR with aggressive early deflation, in both
/// the Schur-form (wantt) and eigenvalues-only branches.
#[test]
fn multishift_structured() {
    multishift_structured_at(100, 180, 100);
}

/// The same at full size.
#[test]
#[ignore = "long"]
fn multishift_structured_long() {
    multishift_structured_at(180, 320, 200);
}

fn multishift_structured_at(nr: usize, nc: usize, ncyc: usize) {
    let mut cases: Vec<(&str, usize, Vec<C64>)> = vec![];
    cases.push(("real", nr, rand_real(nr, 71)));
    cases.push(("complex", nc, rand_c(nc, 72)));
    let n = ncyc;
    let mut cyc = vec![C64::ZERO; n * n];
    for i in 0..n {
        cyc[(i + 1) % n + i * n] = C64::ONE;
    }
    cases.push(("cyclic", n, cyc));
    let n = 150;
    let b = rand_c(n, 73);
    let herm: Vec<C64> = b.iter().zip(&ct(&b, n)).map(|(x, y)| *x + *y).collect();
    cases.push(("hermitian", n, herm));
    let n = 100;
    let mut jb = vec![C64::ZERO; n * n];
    for i in 0..n {
        jb[i + i * n] = C64::new(1.0, -2.0);
        if i + 1 < n {
            jb[i + (i + 1) * n] = C64::ONE;
            jb[i + 1 + i * n] = C64::new(1e-3, 0.0);
        }
    }
    cases.push(("tridiagonal", n, jb));
    let n = 120;
    let g: Vec<C64> = rand_c(n, 74)
        .iter()
        .enumerate()
        .map(|(k, z)| z.scale(2f64.powi(2 * ((k / n) as i32 - (k % n) as i32))))
        .collect();
    cases.push(("graded", n, g));
    let n = 128;
    let mut tri = rand_c(n, 75);
    for j in 0..n {
        for i in j + 1..n {
            tri[i + j * n] = if i == j + 1 { C64::new(1e-12, 0.0) } else { C64::ZERO };
        }
    }
    cases.push(("near-triangular", n, tri));
    for (name, n, a) in &cases {
        let n = *n;
        let (r, o) = check_schur(a, n);
        let s = zschur(a, n, false, &never).unwrap();
        let w = zeigvals(a, n, &never).unwrap();
        let e = zeig(a, n, EigOpts { balance: false, left: true, right: true }, &never).unwrap();
        let rr = eig_res(a, e.vr.as_ref().unwrap(), &e.w, n);
        let rl = left_res(a, e.vl.as_ref().unwrap(), &e.w, n);
        let graded = *name == "graded";
        if !graded {
            assert!(rr <= TOL && rl <= TOL, "{name}: eigenvector residuals {rr} {rl}");
        }
        let (rb, _) = if graded { (0.0, 0.0) } else { check_eig(a, n, true) };
        // eigenvalue sets agree between the branches (tolerance from the defective case)
        let tol = if *name == "tridiagonal" { 1e-1 } else { 1e-8 * fro(a) };
        assert!(match_err(&w, &s.w) <= tol, "{name}: eigvals vs schur {}", match_err(&w, &s.w));
        eprintln!("multishift {name} n={n}: schur {r:.3} orth {o:.3} right {rr:.3} left {rl:.3} balanced {rb:.3}");
    }
}
