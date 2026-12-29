//! Extreme magnitudes (review lessons 1 to 3): every front end on A scaled by 1e-300, 1e-160, 1e160 and
//! 1e300, and on matrices whose entries span 1e-300..1e300. Each output goes through the independent
//! checker (eig-check), which recomputes its own norms. The eigenvalues must also equal s times the
//! eigenvalues of the unscaled matrix, to within 50 n eps ||sA||_F times the condition number of each
//! eigenvalue: a deflation or underflow cutoff that is absolute, not relative to the data, fails this
//! at some scale. Sizes 8, 40 and 150 reach the small-matrix QR (lahqr), and the multishift QR with
//! aggressive early deflation (n >= 75), plus the divide-and-conquer tridiagonal solver.
mod common;
use common::*;
use eig_dense::*;

const SCALES: [f64; 4] = [1e-300, 1e-160, 1e160, 1e300];
const SIZES: [usize; 3] = [8, 40, 90];
const SIZES_LONG: [usize; 3] = [8, 40, 150];

fn il(v: &[C64]) -> Vec<f64> {
    v.iter().flat_map(|c| [c.re, c.im]).collect()
}

fn fro_c(a: &[C64]) -> f64 {
    let m = a.iter().fold(0.0f64, |m, z| m.max(z.re.abs()).max(z.im.abs()));
    if m == 0.0 {
        return 0.0;
    }
    let s: f64 = a.iter().map(|z| (z.re / m).powi(2) + (z.im / m).powi(2)).sum();
    m * s.sqrt()
}

/// Every computed eigenvalue mu_j (as a multiset) is within tol_i of s * lambda_i.
fn match_eigs(name: &str, lam: &[(f64, f64)], tol: &[f64], mu: &[(f64, f64)], s: f64) {
    assert_eq!(lam.len(), mu.len(), "{name}: count");
    let mut used = vec![false; mu.len()];
    for (i, &(lr, li)) in lam.iter().enumerate() {
        let (tr, ti) = (lr * s, li * s);
        let mut best = (f64::INFINITY, usize::MAX);
        for (j, &(mr, mi)) in mu.iter().enumerate() {
            if used[j] {
                continue;
            }
            // distance computed relative to s, so it cannot overflow
            let d = ((mr - tr) / s).hypot((mi - ti) / s);
            if d < best.0 {
                best = (d, j);
            }
        }
        assert!(best.1 != usize::MAX, "{name}: no eigenvalue left for {i}");
        used[best.1] = true;
        assert!(
            best.0 <= tol[i],
            "{name}: eigenvalue {i} = ({lr:e}, {li:e}) * {s:e} is off by {:e} * s, tolerance {:e} * s",
            best.0,
            tol[i]
        );
    }
}

fn real_case(name: &str, a: &[f64], n: usize) {
    let ce = condeig(a, n, &never).unwrap_or_else(|e| panic!("{name}: condeig {e}"));
    let lam: Vec<(f64, f64)> = ce.wr.iter().zip(&ce.wi).map(|(&r, &i)| (r, i)).collect();
    let tol: Vec<f64> = ce.c.iter().map(|c| 50.0 * n as f64 * f64::EPSILON * fro(a) * c).collect();
    for &s in &SCALES {
        let nm = format!("{name} n={n} s={s:e}");
        let sa: Vec<f64> = a.iter().map(|x| x * s).collect();
        for bal in [true, false] {
            let e = eig(&sa, n, EigOpts { balance: bal, left: true, right: true }, &never)
                .unwrap_or_else(|e| panic!("{nm}: eig {e}"));
            eig_check::real_eig_right(&sa, n, &e.wr, &e.wi, e.vr.as_ref().unwrap())
                .unwrap_or_else(|m| panic!("{nm} bal={bal} right: {m}"));
            eig_check::real_eig_left(&sa, n, &e.wr, &e.wi, e.vl.as_ref().unwrap())
                .unwrap_or_else(|m| panic!("{nm} bal={bal} left: {m}"));
            let mu: Vec<(f64, f64)> = e.wr.iter().zip(&e.wi).map(|(&r, &i)| (r, i)).collect();
            match_eigs(&format!("{nm} eig bal={bal}"), &lam, &tol, &mu, s);
        }
        let (wr, wi) = eigvals(&sa, n, &never).unwrap_or_else(|e| panic!("{nm}: eigvals {e}"));
        let mu: Vec<(f64, f64)> = wr.iter().zip(&wi).map(|(&r, &i)| (r, i)).collect();
        match_eigs(&format!("{nm} eigvals"), &lam, &tol, &mu, s);

        let sc = schur(&sa, n, true, &never).unwrap_or_else(|e| panic!("{nm}: schur {e}"));
        eig_check::real_schur(&sa, n, &sc.t, sc.z.as_ref().unwrap()).unwrap_or_else(|m| panic!("{nm} schur: {m}"));
        let mu: Vec<(f64, f64)> = sc.wr.iter().zip(&sc.wi).map(|(&r, &i)| (r, i)).collect();
        match_eigs(&format!("{nm} schur"), &lam, &tol, &mu, s);
        let sc0 = schur(&sa, n, false, &never).unwrap_or_else(|e| panic!("{nm}: schur T {e}"));
        let mu: Vec<(f64, f64)> = sc0.wr.iter().zip(&sc0.wi).map(|(&r, &i)| (r, i)).collect();
        match_eigs(&format!("{nm} schur T only"), &lam, &tol, &mu, s);

        let (tc, zc) = rsf2csf(&sc.t, sc.z.as_ref().unwrap(), n).unwrap_or_else(|e| panic!("{nm}: rsf2csf {e}"));
        let sac: Vec<f64> = sa.iter().flat_map(|&x| [x, 0.0]).collect();
        eig_check::complex_schur(&sac, n, &il(&tc), &il(&zc)).unwrap_or_else(|m| panic!("{nm} rsf2csf: {m}"));

        let h = hessenberg(&sa, n, true, &never).unwrap_or_else(|e| panic!("{nm}: hess {e}"));
        eig_check::hessenberg(&sa, n, &h.h, h.q.as_ref().unwrap()).unwrap_or_else(|m| panic!("{nm} hess: {m}"));

        let c2 = condeig(&sa, n, &never).unwrap_or_else(|e| panic!("{nm}: condeig {e}"));
        eig_check::condeig(&sa, n, &c2.wr, &c2.wi, &c2.c).unwrap_or_else(|m| panic!("{nm} condeig: {m}"));

        let (t, b) = balance_matlab(&sa, n, &never).unwrap_or_else(|e| panic!("{nm}: balance {e}"));
        eig_check::balance(&sa, n, &t, &b).unwrap_or_else(|m| panic!("{nm} balance: {m}"));
    }
}

fn sym_case(name: &str, a: &[f64], n: usize) {
    let w0 = eigh(a, n, Uplo::Lower, false, &never).unwrap().w;
    let tol = 50.0 * n as f64 * f64::EPSILON * fro(a);
    for &s in &SCALES {
        let nm = format!("{name} n={n} s={s:e}");
        let sa: Vec<f64> = a.iter().map(|x| x * s).collect();
        for (uplo, lower) in [(Uplo::Lower, true), (Uplo::Upper, false)] {
            for want in [true, false] {
                let e = eigh(&sa, n, uplo, want, &never).unwrap_or_else(|e| panic!("{nm}: eigh {e}"));
                eig_check::sym_eig(&sa, n, lower, &e.w, e.v.as_deref())
                    .unwrap_or_else(|m| panic!("{nm} lower={lower} v={want}: {m}"));
                for (i, (&x, &y)) in e.w.iter().zip(&w0).enumerate() {
                    assert!((x / s - y).abs() <= tol, "{nm}: w[{i}] = {x:e} vs {:e}", y * s);
                }
            }
        }
        // the tridiagonal entry point on the scaled diagonal and off-diagonal of a
        let d: Vec<f64> = (0..n).map(|i| sa[i + i * n]).collect();
        let e: Vec<f64> = (0..n.saturating_sub(1)).map(|i| sa[i + 1 + i * n]).collect();
        let mut t = vec![0.0; n * n];
        for i in 0..n {
            t[i + i * n] = d[i];
            if i + 1 < n {
                t[i + 1 + i * n] = e[i];
                t[i + (i + 1) * n] = e[i];
            }
        }
        for want in [true, false] {
            let (w, z) = tridiag_eig(&d, &e, want, &never).unwrap_or_else(|x| panic!("{nm}: tridiag {x}"));
            eig_check::sym_eig(&t, n, true, &w, z.as_deref()).unwrap_or_else(|m| panic!("{nm} tridiag v={want}: {m}"));
        }
    }
}

/// ||AQ - QH||_F/(||A||_F n eps) and ||Q^H Q - I||_F/(n eps) for complex matrices, after scaling A and H
/// by the same power of 2 so that no product overflows. (eig-check has no complex Hessenberg check.)
fn zhess_ok(nm: &str, a: &[C64], n: usize, h: &[C64], q: &[C64]) {
    for j in 0..n {
        for i in j + 2..n {
            assert!(h[i + j * n] == C64::ZERO, "{nm}: H[{i},{j}] nonzero");
        }
    }
    let m = a.iter().fold(0.0f64, |m, z| m.max(z.re.abs()).max(z.im.abs()));
    let p = 2f64.powi(-(m.log2().floor() as i32));
    let (a, h): (Vec<C64>, Vec<C64>) =
        (a.iter().map(|z| C64::new(z.re * p, z.im * p)).collect(), h.iter().map(|z| C64::new(z.re * p, z.im * p)).collect());
    let mut r = vec![C64::ZERO; n * n];
    let mut g = vec![C64::ZERO; n * n];
    for j in 0..n {
        for k in 0..n {
            let (qkj, hkj) = (q[k + j * n], h[k + j * n]);
            for i in 0..n {
                r[i + j * n] += a[i + k * n] * qkj - q[i + k * n] * hkj;
                g[i + j * n] += q[k + i * n].conj() * qkj;
            }
        }
        g[j + j * n] -= C64::ONE;
    }
    let ne = n as f64 * f64::EPSILON;
    let res = fro_c(&r) / (fro_c(&a) * ne);
    let orth = fro_c(&g) / ne;
    assert!(res <= 10.0 && orth <= 10.0, "{nm}: zhessenberg residual {res:e}, orthogonality {orth:e}");
}

fn complex_case(name: &str, a: &[C64], n: usize) {
    let ce = zcondeig(a, n, &never).unwrap_or_else(|e| panic!("{name}: zcondeig {e}"));
    let lam: Vec<(f64, f64)> = ce.w.iter().map(|z| (z.re, z.im)).collect();
    let tol: Vec<f64> = ce.c.iter().map(|c| 50.0 * n as f64 * f64::EPSILON * fro_c(a) * c).collect();
    for &s in &SCALES {
        let nm = format!("{name} n={n} s={s:e}");
        let sa: Vec<C64> = a.iter().map(|z| C64::new(z.re * s, z.im * s)).collect();
        let sai = il(&sa);
        for bal in [true, false] {
            let e = zeig(&sa, n, EigOpts { balance: bal, left: true, right: true }, &never)
                .unwrap_or_else(|e| panic!("{nm}: zeig {e}"));
            eig_check::complex_eig_right(&sai, n, &il(&e.w), &il(e.vr.as_ref().unwrap()))
                .unwrap_or_else(|m| panic!("{nm} bal={bal} right: {m}"));
            eig_check::complex_eig_left(&sai, n, &il(&e.w), &il(e.vl.as_ref().unwrap()))
                .unwrap_or_else(|m| panic!("{nm} bal={bal} left: {m}"));
            let mu: Vec<(f64, f64)> = e.w.iter().map(|z| (z.re, z.im)).collect();
            match_eigs(&format!("{nm} zeig bal={bal}"), &lam, &tol, &mu, s);
        }
        let w = zeigvals(&sa, n, &never).unwrap_or_else(|e| panic!("{nm}: zeigvals {e}"));
        let mu: Vec<(f64, f64)> = w.iter().map(|z| (z.re, z.im)).collect();
        match_eigs(&format!("{nm} zeigvals"), &lam, &tol, &mu, s);

        let sc = zschur(&sa, n, true, &never).unwrap_or_else(|e| panic!("{nm}: zschur {e}"));
        eig_check::complex_schur(&sai, n, &il(&sc.t), &il(sc.z.as_ref().unwrap()))
            .unwrap_or_else(|m| panic!("{nm} zschur: {m}"));
        let mu: Vec<(f64, f64)> = sc.w.iter().map(|z| (z.re, z.im)).collect();
        match_eigs(&format!("{nm} zschur"), &lam, &tol, &mu, s);

        let h = zhessenberg(&sa, n, true, &never).unwrap_or_else(|e| panic!("{nm}: zhess {e}"));
        zhess_ok(&nm, &sa, n, &h.h, h.q.as_ref().unwrap());

        let c2 = zcondeig(&sa, n, &never).unwrap_or_else(|e| panic!("{nm}: zcondeig {e}"));
        eig_check::complex_condeig(&sai, n, &il(&c2.w), &c2.c).unwrap_or_else(|m| panic!("{nm} zcondeig: {m}"));
    }
}

fn herm_case(name: &str, a: &[C64], n: usize) {
    let w0 = zeigh(a, n, Uplo::Lower, false, &never).unwrap().w;
    let tol = 50.0 * n as f64 * f64::EPSILON * fro_c(a);
    for &s in &SCALES {
        let nm = format!("{name} n={n} s={s:e}");
        let sa: Vec<C64> = a.iter().map(|z| C64::new(z.re * s, z.im * s)).collect();
        let sai = il(&sa);
        for (uplo, lower) in [(Uplo::Lower, true), (Uplo::Upper, false)] {
            for want in [true, false] {
                let e = zeigh(&sa, n, uplo, want, &never).unwrap_or_else(|e| panic!("{nm}: zeigh {e}"));
                let v = e.v.as_ref().map(|v| il(v));
                eig_check::herm_eig(&sai, n, lower, &e.w, v.as_deref())
                    .unwrap_or_else(|m| panic!("{nm} lower={lower} v={want}: {m}"));
                for (i, (&x, &y)) in e.w.iter().zip(&w0).enumerate() {
                    assert!((x / s - y).abs() <= tol, "{nm}: w[{i}] = {x:e} vs {:e}", y * s);
                }
            }
        }
    }
}

#[test]
fn scaled_real_general() {
    scaled_real_general_at(&SIZES);
}

/// The same at full size.
#[test]
#[ignore = "long"]
fn scaled_real_general_long() {
    scaled_real_general_at(&SIZES_LONG);
}

fn scaled_real_general_at(sizes: &[usize]) {
    for &n in sizes {
        real_case("random", &randn(n, 11 + n as u64), n);
        // a matrix with a large real block, conjugate pairs and a multiple eigenvalue: random orthogonal
        // similarity of a block-diagonal matrix
        let mut d = vec![0.0; n * n];
        for i in 0..n {
            d[i + i * n] = if i % 3 == 0 { 1.0 } else { (i as f64 * 0.37).sin() };
        }
        let mut i = 1;
        while i + 1 < n {
            d[i + (i + 1) * n] = 0.5;
            d[i + 1 + i * n] = -0.5;
            d[i + 1 + (i + 1) * n] = d[i + i * n];
            i += 4;
        }
        real_case("orth-similar", &similar_orth(&d, n, 5 + n as u64), n);
    }
}

#[test]
fn scaled_symmetric_and_tridiagonal() {
    scaled_symmetric_and_tridiagonal_at(&SIZES);
}

/// The same at full size.
#[test]
#[ignore = "long"]
fn scaled_symmetric_and_tridiagonal_long() {
    scaled_symmetric_and_tridiagonal_at(&SIZES_LONG);
}

fn scaled_symmetric_and_tridiagonal_at(sizes: &[usize]) {
    for &n in sizes {
        let r = randn(n, 21 + n as u64);
        let mut a = vec![0.0; n * n];
        for j in 0..n {
            for i in 0..n {
                a[i + j * n] = 0.5 * (r[i + j * n] + r[j + i * n]);
            }
        }
        sym_case("random", &a, n);
        sym_case("wilkinson", &wilkinson(n), n);
        // many equal eigenvalues: Q diag(1,1,..,2,2,..) Q^T
        let mut d = vec![0.0; n * n];
        for i in 0..n {
            d[i + i * n] = if i < n / 2 { 1.0 } else { 2.0 };
        }
        let q = rand_orth(n, 31 + n as u64);
        let qd = matmul(&q, &d, n, n, n);
        let a2 = matmul(&qd, &transpose(&q, n), n, n, n);
        let mut a2s = a2.clone();
        for j in 0..n {
            for i in 0..n {
                a2s[i + j * n] = 0.5 * (a2[i + j * n] + a2[j + i * n]);
            }
        }
        sym_case("multiple", &a2s, n);
    }
}

#[test]
fn scaled_complex_and_hermitian() {
    scaled_complex_and_hermitian_at(&SIZES);
}

/// The same at full size.
#[test]
#[ignore = "long"]
fn scaled_complex_and_hermitian_long() {
    scaled_complex_and_hermitian_at(&SIZES_LONG);
}

fn scaled_complex_and_hermitian_at(sizes: &[usize]) {
    for &n in sizes {
        let mut r = Rng(41 + n as u64);
        let a: Vec<C64> = (0..n * n).map(|_| C64::new(r.normal(), r.normal())).collect();
        complex_case("random", &a, n);
        let mut h = vec![C64::ZERO; n * n];
        for j in 0..n {
            for i in 0..n {
                h[i + j * n] = (a[i + j * n] + a[j + i * n].conj()) * C64::new(0.5, 0.0);
            }
        }
        herm_case("random", &h, n);
    }
}

/// D A D^-1 with D spanning 10^-150..10^150: entries from about 1e-300 to 1e300. Balancing must undo the
/// grading: with it, the eigenvalues match those of A to 1000 n eps ||A||_F c_i, although ||D A D^-1||
/// is about 1e300 ||A||. Without balancing, the checker's backward-error test must still pass.
#[test]
fn graded_spanning_the_range() {
    for &n in &[8usize, 40, 150] {
        let a = randn(n, 51 + n as u64);
        let ce = condeig(&a, n, &never).unwrap();
        let lam: Vec<(f64, f64)> = ce.wr.iter().zip(&ce.wi).map(|(&r, &i)| (r, i)).collect();
        let tol: Vec<f64> = ce.c.iter().map(|c| 1000.0 * n as f64 * f64::EPSILON * fro(&a) * c).collect();
        let e10 = |i: usize| -150.0 + 300.0 * i as f64 / (n - 1) as f64;
        let mut g = vec![0.0; n * n];
        for j in 0..n {
            for i in 0..n {
                g[i + j * n] = a[i + j * n] * 10f64.powf(e10(i) - e10(j));
            }
        }
        assert!(g.iter().all(|x| x.is_finite()));
        let nm = format!("graded n={n}");
        let e = eig(&g, n, EigOpts { balance: true, left: true, right: true }, &never).unwrap();
        eig_check::real_eig_right(&g, n, &e.wr, &e.wi, e.vr.as_ref().unwrap()).unwrap_or_else(|m| panic!("{nm}: {m}"));
        let mu: Vec<(f64, f64)> = e.wr.iter().zip(&e.wi).map(|(&r, &i)| (r, i)).collect();
        match_eigs(&nm, &lam, &tol, &mu, 1.0);
        let (wr, wi) = eigvals(&g, n, &never).unwrap();
        let mu: Vec<(f64, f64)> = wr.iter().zip(&wi).map(|(&r, &i)| (r, i)).collect();
        match_eigs(&format!("{nm} eigvals"), &lam, &tol, &mu, 1.0);
        let e0 = eig(&g, n, EigOpts { balance: false, left: false, right: true }, &never).unwrap();
        eig_check::real_eig_right(&g, n, &e0.wr, &e0.wi, e0.vr.as_ref().unwrap())
            .unwrap_or_else(|m| panic!("{nm} nobalance: {m}"));
        let sc = schur(&g, n, true, &never).unwrap();
        eig_check::real_schur(&g, n, &sc.t, sc.z.as_ref().unwrap()).unwrap_or_else(|m| panic!("{nm} schur: {m}"));
        let h = hessenberg(&g, n, true, &never).unwrap();
        eig_check::hessenberg(&g, n, &h.h, h.q.as_ref().unwrap()).unwrap_or_else(|m| panic!("{nm} hess: {m}"));
        let (t, b) = balance_matlab(&g, n, &never).unwrap();
        eig_check::balance(&g, n, &t, &b).unwrap_or_else(|m| panic!("{nm} balance: {m}"));
        // complex: the same grading
        let gc: Vec<C64> = g.iter().map(|&x| C64::new(x, 0.5 * x)).collect();
        let ze = zeig(&gc, n, EigOpts { balance: true, left: false, right: true }, &never).unwrap();
        eig_check::complex_eig_right(&il(&gc), n, &il(&ze.w), &il(ze.vr.as_ref().unwrap()))
            .unwrap_or_else(|m| panic!("{nm} complex: {m}"));
        // (1 + 0.5i) * lambda
        let lamc: Vec<(f64, f64)> = lam.iter().map(|&(r, i)| (r - 0.5 * i, 0.5 * r + i)).collect();
        let tolc: Vec<f64> = tol.iter().map(|t| t * 1.2).collect();
        let mu: Vec<(f64, f64)> = ze.w.iter().map(|z| (z.re, z.im)).collect();
        match_eigs(&format!("{nm} complex"), &lamc, &tolc, &mu, 1.0);
    }
}

/// Balancing near the ends of the range: D A D^-1 with D spanning 10^-40..10^40, scaled by 1e-220 and
/// 1e220, so entries span 1e-300..1e-140 or 1e140..1e300. dgebal's safety limits (sfmin1, sfmax1) are
/// absolute; if they stopped the balancing at one end of the range, the eigenvalues would lose the accuracy
/// that the unscaled graded matrix gets. They must match s times those of A to 1000 n eps ||A||_F c_i.
#[test]
fn graded_balancing_at_the_ends_of_the_range() {
    for &n in &[8usize, 40, 150] {
        let a = randn(n, 57 + n as u64);
        let ce = condeig(&a, n, &never).unwrap();
        let lam: Vec<(f64, f64)> = ce.wr.iter().zip(&ce.wi).map(|(&r, &i)| (r, i)).collect();
        let tol: Vec<f64> = ce.c.iter().map(|c| 1000.0 * n as f64 * f64::EPSILON * fro(&a) * c).collect();
        let e10 = |i: usize| -40.0 + 80.0 * i as f64 / (n - 1) as f64;
        for &s in &[1e-220, 1.0, 1e220] {
            let mut g = vec![0.0; n * n];
            for j in 0..n {
                for i in 0..n {
                    g[i + j * n] = a[i + j * n] * 10f64.powf(e10(i) - e10(j)) * s;
                }
            }
            let nm = format!("graded 1e±40 n={n} s={s:e}");
            let (wr, wi) = eigvals(&g, n, &never).unwrap_or_else(|e| panic!("{nm}: {e}"));
            let mu: Vec<(f64, f64)> = wr.iter().zip(&wi).map(|(&r, &i)| (r, i)).collect();
            match_eigs(&nm, &lam, &tol, &mu, s);
            let gc: Vec<C64> = g.iter().map(|&x| C64::new(x, 0.5 * x)).collect();
            let w = zeigvals(&gc, n, &never).unwrap_or_else(|e| panic!("{nm} complex: {e}"));
            let lamc: Vec<(f64, f64)> = lam.iter().map(|&(r, i)| (r - 0.5 * i, 0.5 * r + i)).collect();
            let tolc: Vec<f64> = tol.iter().map(|t| t * 1.2).collect();
            let mu: Vec<(f64, f64)> = w.iter().map(|z| (z.re, z.im)).collect();
            match_eigs(&format!("{nm} complex"), &lamc, &tolc, &mu, s);
            let (t, b) = balance_matlab(&g, n, &never).unwrap();
            eig_check::balance(&g, n, &t, &b).unwrap_or_else(|m| panic!("{nm} balance: {m}"));
        }
    }
}

/// Entries of random size 10^k, k uniform in [-300, 300], in every front end. Only the normwise checks
/// apply (the tiny entries are below the backward error), but nothing may overflow, return a non-finite
/// value, or fail to converge.
#[test]
fn mixed_magnitudes() {
    for &n in &[8usize, 40, 150] {
        let mut r = Rng(61 + n as u64);
        let a: Vec<f64> = (0..n * n).map(|_| r.normal() * 10f64.powf(300.0 * r.unif())).collect();
        let nm = format!("mixed n={n}");
        // Without balancing, both residuals are bounded with respect to A (SPEC §4).
        let e = eig(&a, n, EigOpts { balance: false, left: true, right: true }, &never).unwrap();
        eig_check::real_eig_right(&a, n, &e.wr, &e.wi, e.vr.as_ref().unwrap()).unwrap_or_else(|m| panic!("{nm}: {m}"));
        eig_check::real_eig_left(&a, n, &e.wr, &e.wi, e.vl.as_ref().unwrap()).unwrap_or_else(|m| panic!("{nm}: {m}"));
        // With balancing (the default), the bound holds for the balanced matrix D^-1 A D, and for A only up to
        // the factor ||D|| ||D^-1|| (SPEC §4). For n = 8, LAPACK's dgeev (SciPy 1.18.1, OpenBLAS 0.3.33) gives
        // a left residual of 2.0e14 in the checker's units on this matrix, and so do we (its right residual
        // happens to be small; at n = 40 ours is 2.8e6). So only success and finiteness are asserted here.
        let eb = eig(&a, n, EigOpts { balance: true, left: true, right: true }, &never).unwrap();
        assert!(eb.wr.iter().chain(&eb.wi).all(|x| x.is_finite()), "{nm}: balanced eig");
        let sc = schur(&a, n, true, &never).unwrap();
        eig_check::real_schur(&a, n, &sc.t, sc.z.as_ref().unwrap()).unwrap_or_else(|m| panic!("{nm} schur: {m}"));
        let mut s = a.clone();
        for j in 0..n {
            for i in 0..j {
                s[i + j * n] = s[j + i * n];
            }
        }
        let es = eigh(&s, n, Uplo::Lower, true, &never).unwrap();
        eig_check::sym_eig(&s, n, true, &es.w, es.v.as_deref()).unwrap_or_else(|m| panic!("{nm} eigh: {m}"));
        let es0 = eigh(&s, n, Uplo::Lower, false, &never).unwrap();
        eig_check::sym_eig(&s, n, true, &es0.w, None).unwrap_or_else(|m| panic!("{nm} eigvalsh: {m}"));
        let ac: Vec<C64> = a.iter().zip(a.iter().rev()).map(|(&x, &y)| C64::new(x, y)).collect();
        // as above: with balancing the complex residual against A is not bounded (n = 8: zgeev through SciPy
        // gives 2.5e12 in the checker's units, we give 1.4e14); without it both sides are
        let ze = zeig(&ac, n, EigOpts { balance: false, left: true, right: true }, &never).unwrap();
        eig_check::complex_eig_right(&il(&ac), n, &il(&ze.w), &il(ze.vr.as_ref().unwrap()))
            .unwrap_or_else(|m| panic!("{nm} complex: {m}"));
        eig_check::complex_eig_left(&il(&ac), n, &il(&ze.w), &il(ze.vl.as_ref().unwrap()))
            .unwrap_or_else(|m| panic!("{nm} complex left: {m}"));
        let zb = zeig(&ac, n, EigOpts { balance: true, left: false, right: true }, &never).unwrap();
        assert!(zb.w.iter().all(|z| z.re.is_finite() && z.im.is_finite()), "{nm}: balanced zeig");
        let zs = zschur(&ac, n, true, &never).unwrap();
        eig_check::complex_schur(&il(&ac), n, &il(&zs.t), &il(zs.z.as_ref().unwrap()))
            .unwrap_or_else(|m| panic!("{nm} zschur: {m}"));
    }
}

/// Near the overflow threshold the eigenvalues themselves may not be representable. A result must then
/// be the error value `Overflow`, never a "success" with an Inf or NaN in it; and when it is Ok it must
/// pass the checker. (Before the output guard, zeig of [[m, m], [m, m]](1 - i) with m = MAX/2 returned
/// Ok with an infinite eigenvalue.)
#[test]
fn near_overflow_is_ok_or_an_error() {
    for &n in &[2usize, 8, 40] {
        for &m in &[f64::MAX / 4.0, f64::MAX / 2.0, f64::MAX] {
            let a: Vec<f64> = randn(n, 71 + n as u64).iter().map(|x| (x / 4.0).clamp(-1.0, 1.0) * m).collect();
            let all = vec![m; n * n];
            for (k, a) in [a, all].iter().enumerate() {
                let nm = format!("near overflow n={n} m={m:e} case {k}");
                match eig(a, n, EigOpts { balance: true, left: true, right: true }, &never) {
                    Ok(e) => {
                        eig_check::real_eig_right(a, n, &e.wr, &e.wi, e.vr.as_ref().unwrap())
                            .unwrap_or_else(|x| panic!("{nm}: Ok but refused: {x}"));
                    }
                    Err(EigError::Overflow) => {}
                    Err(x) => panic!("{nm}: unexpected error {x}"),
                }
                match eigvals(a, n, &never) {
                    Ok((wr, wi)) => assert!(wr.iter().chain(&wi).all(|x| x.is_finite()), "{nm}: eigvals non-finite"),
                    Err(EigError::Overflow) => {}
                    Err(x) => panic!("{nm}: unexpected error {x}"),
                }
                match schur(a, n, true, &never) {
                    Ok(s) => {
                        eig_check::real_schur(a, n, &s.t, s.z.as_ref().unwrap())
                            .unwrap_or_else(|x| panic!("{nm}: schur Ok but refused: {x}"));
                    }
                    Err(EigError::Overflow) => {}
                    Err(x) => panic!("{nm}: unexpected error {x}"),
                }
                let mut s = a.clone();
                for j in 0..n {
                    for i in 0..j {
                        s[i + j * n] = s[j + i * n];
                    }
                }
                match eigh(&s, n, Uplo::Lower, true, &never) {
                    Ok(e) => {
                        eig_check::sym_eig(&s, n, true, &e.w, e.v.as_deref())
                            .unwrap_or_else(|x| panic!("{nm}: eigh Ok but refused: {x}"));
                    }
                    Err(EigError::Overflow) => {}
                    Err(x) => panic!("{nm}: unexpected error {x}"),
                }
                match hessenberg(a, n, true, &never) {
                    Ok(h) => {
                        eig_check::hessenberg(a, n, &h.h, h.q.as_ref().unwrap())
                            .unwrap_or_else(|x| panic!("{nm}: hessenberg Ok but refused: {x}"));
                    }
                    Err(EigError::Overflow) => {}
                    Err(x) => panic!("{nm}: unexpected error {x}"),
                }
                let ac: Vec<C64> = a.iter().map(|&x| C64::new(x, -x)).collect();
                match zhessenberg(&ac, n, true, &never) {
                    Ok(h) => zhess_ok(&nm, &ac, n, &h.h, h.q.as_ref().unwrap()),
                    Err(EigError::Overflow) => {}
                    Err(x) => panic!("{nm}: unexpected error {x}"),
                }
                match zschur(&ac, n, true, &never) {
                    Ok(e) => {
                        eig_check::complex_schur(&il(&ac), n, &il(&e.t), &il(e.z.as_ref().unwrap()))
                            .unwrap_or_else(|x| panic!("{nm}: zschur Ok but refused: {x}"));
                    }
                    Err(EigError::Overflow) => {}
                    Err(x) => panic!("{nm}: unexpected error {x}"),
                }
                match zeig(&ac, n, EigOpts { balance: true, left: false, right: true }, &never) {
                    Ok(e) => {
                        eig_check::complex_eig_right(&il(&ac), n, &il(&e.w), &il(e.vr.as_ref().unwrap()))
                            .unwrap_or_else(|x| panic!("{nm}: zeig Ok but refused: {x}"));
                    }
                    Err(EigError::Overflow) => {}
                    Err(x) => panic!("{nm}: unexpected error {x}"),
                }
            }
        }
    }
}

/// The checker at every scale: correct outputs pass, and outputs perturbed by a relative 1e-8 (well
/// above the threshold, far below what an infinite or overflowed tolerance would notice) are refused.
#[test]
fn checker_tolerance_is_finite_at_every_scale() {
    let n = 30;
    let a = randn(n, 81);
    let mut sym = a.clone();
    for j in 0..n {
        for i in 0..j {
            sym[i + j * n] = sym[j + i * n];
        }
    }
    for &s in &[1e-300, 1e-160, 1.0, 1e160, 1e300] {
        let sa: Vec<f64> = a.iter().map(|x| x * s).collect();
        let ss: Vec<f64> = sym.iter().map(|x| x * s).collect();
        let nm = format!("s={s:e}");
        {
            let e = eig(&sa, n, EigOpts { balance: true, left: false, right: true }, &never).unwrap();
            let vr = e.vr.unwrap();
            eig_check::real_eig_right(&sa, n, &e.wr, &e.wi, &vr).unwrap();
            let mut wr = e.wr.clone();
            wr[3] += 1e-8 * wr[3].abs().max(s);
            assert!(eig_check::real_eig_right(&sa, n, &wr, &e.wi, &vr).is_err(), "{nm}: perturbed eigenvalue accepted");
            let mut v2 = vr.clone();
            v2[5 + 4 * n] *= 1.0 + 1e-8;
            assert!(eig_check::real_eig_right(&sa, n, &e.wr, &e.wi, &v2).is_err(), "{nm}: perturbed vector accepted");
            let mut wn = e.wr.clone();
            wn[0] = f64::NAN;
            assert!(eig_check::real_eig_right(&sa, n, &wn, &e.wi, &vr).is_err(), "{nm}: NaN accepted");

            let sc = schur(&sa, n, true, &never).unwrap();
            let z = sc.z.unwrap();
            eig_check::real_schur(&sa, n, &sc.t, &z).unwrap();
            let mut t2 = sc.t.clone();
            t2[n * n - 1] *= 1.0 + 1e-8;
            assert!(eig_check::real_schur(&sa, n, &t2, &z).is_err(), "{nm}: perturbed T accepted");
            let mut z2 = z.clone();
            z2[0] *= 1.0 + 1e-8;
            assert!(eig_check::real_schur(&sa, n, &sc.t, &z2).is_err(), "{nm}: perturbed Z accepted");
        }
        let es = eigh(&ss, n, Uplo::Lower, true, &never).unwrap();
        eig_check::sym_eig(&ss, n, true, &es.w, es.v.as_deref()).unwrap_or_else(|m| panic!("{nm}: {m}"));
        eig_check::sym_eig(&ss, n, true, &es.w, None).unwrap_or_else(|m| panic!("{nm}: {m}"));
        {
            let mut w2 = es.w.clone();
            w2[10] += 1e-8 * w2[10].abs();
            assert!(eig_check::sym_eig(&ss, n, true, &w2, None).is_err(), "{nm}: perturbed eigvalsh accepted");
            assert!(eig_check::sym_eig(&ss, n, true, &w2, es.v.as_deref()).is_err(), "{nm}: perturbed eigh accepted");
        }
        let mut wi = es.w.clone();
        wi[n - 1] = f64::INFINITY;
        assert!(eig_check::sym_eig(&ss, n, true, &wi, None).is_err(), "{nm}: Inf accepted");
    }
}

/// ln|z| without overflow or underflow (|z| itself overflows for components near f64::MAX).
fn ln_abs(z: C64) -> f64 {
    let (x, y) = (z.re.abs(), z.im.abs());
    let (m, r) = if x >= y { (x, y / x) } else { (y, x / y) };
    m.ln() + 0.5 * (r * r).ln_1p()
}

fn arg_diff(a: f64, b: f64) -> f64 {
    let d = (a - b).rem_euclid(2.0 * std::f64::consts::PI);
    d.min(2.0 * std::f64::consts::PI - d)
}

/// Complex division and square root over the whole range (review lesson 6): components from about 1e-308
/// (and subnormals) up to 1.7e308. Whenever |a/d| lies inside the normal range with a margin, the quotient
/// must be finite and nonzero, with |q| and arg q right to 1e-14 (as logarithms and angles, which are
/// computed without overflow). sqrt likewise, for every z. Plain Smith division fails this: it gives 0 for
/// 1.2e308(1+i) / 1.2e308(1+i).
#[test]
fn complex_division_and_sqrt_over_the_range() {
    let mags = [
        0.0, 4.9e-324, 1e-320, 1e-308, 2.2250738585072014e-308, 3.1e-200, 1e-150, 0.7, 1.0, 3.7, 1e150, 2.9e200,
        1.2e308, 1.7e308, f64::MAX,
    ];
    let mut vals = Vec::new();
    for &x in &mags {
        vals.push(x);
        if x != 0.0 {
            vals.push(-x);
        }
    }
    let zs: Vec<C64> = vals.iter().flat_map(|&r| vals.iter().map(move |&i| C64::new(r, i))).collect();
    let (lo, hi) = ((f64::MIN_POSITIVE).ln() + 1.0, f64::MAX.ln() - 1.0);
    let mut checked = 0usize;
    for &a in &zs {
        for &d in &zs {
            if (a.re == 0.0 && a.im == 0.0) || (d.re == 0.0 && d.im == 0.0) {
                continue;
            }
            let want = ln_abs(a) - ln_abs(d);
            if !(want > lo && want < hi) {
                continue;
            }
            let q = a.div(d);
            assert!(q.re.is_finite() && q.im.is_finite(), "{a:?} / {d:?} = {q:?}");
            assert!(q.re != 0.0 || q.im != 0.0, "{a:?} / {d:?} = 0");
            let got = ln_abs(q);
            // ln|a| and ln|d| (up to 744 in size) each carry a rounding error of ~1e-16 of their own size
            let tol = 1e-14 + 1e-15 * (ln_abs(a).abs() + ln_abs(d).abs());
            assert!((got - want).abs() <= tol, "{a:?} / {d:?}: |q| = e^{got}, want e^{want}");
            let wa = a.im.atan2(a.re) - d.im.atan2(d.re);
            // the angle of a component below 2^-1022 relative to the other is only known absolutely
            let small = |z: C64| {
                let (x, y) = (z.re.abs(), z.im.abs());
                let (m, r) = if x >= y { (x, y) } else { (y, x) };
                r != 0.0 && r / m < 1e-290
            };
            if !small(a) && !small(d) && !small(q) {
                assert!(arg_diff(q.im.atan2(q.re), wa) <= 1e-14, "{a:?} / {d:?} = {q:?}: angle");
            }
            checked += 1;
        }
        let s = a.sqrt();
        if a.re != 0.0 || a.im != 0.0 {
            assert!(s.re.is_finite() && s.im.is_finite() && (s.re != 0.0 || s.im != 0.0), "sqrt {a:?} = {s:?}");
            assert!(s.re >= 0.0, "sqrt {a:?} = {s:?} not principal");
            let (got, want) = (ln_abs(s), 0.5 * ln_abs(a));
            assert!((got - want).abs() <= 1e-14 * want.abs().max(1.0), "sqrt {a:?}: |s| = e^{got}, want e^{want}");
        }
    }
    assert!(checked > 10_000, "only {checked} quotients checked");
    // the reported case, and reciprocals at both ends
    let z = C64::new(1.2e308, 1.2e308);
    let q = z.div(z);
    assert!((q.re - 1.0).abs() <= 4.0 * f64::EPSILON && q.im.abs() <= 4.0 * f64::EPSILON, "{q:?}");
    for &x in &[1e-308, 2.2250738585072014e-308, 1.7e308, f64::MAX / 2.0] {
        let r = C64::ONE.div(C64::new(x, x));
        let want = -(x.ln() + 0.5 * 2f64.ln());
        assert!(r.re.is_finite() && r.re != 0.0 && (ln_abs(r) - want).abs() <= 1e-14 * want.abs(), "1/({x}(1+i)) = {r:?}");
    }
}
