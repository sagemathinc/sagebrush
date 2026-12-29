//! The symmetric/Hermitian and complex drivers verified by the independent checker (eig-check), on random,
//! structured, multiple-eigenvalue, defective and scaled matrices; plus the broken outputs the checker must
//! refuse when they come from this pack's real outputs.
mod common;
use common::*;
use eig_dense::*;

fn il(v: &[C64]) -> Vec<f64> {
    v.iter().flat_map(|c| [c.re, c.im]).collect()
}

fn cmat(n: usize, seed: u64) -> Vec<C64> {
    let mut r = Rng(seed);
    (0..n * n).map(|_| C64::new(r.normal(), r.normal())).collect()
}

fn verify_sym(name: &str, a: &[f64], n: usize) {
    for (uplo, lower) in [(Uplo::Lower, true), (Uplo::Upper, false)] {
        let e = eigh(a, n, uplo, true, &never).unwrap_or_else(|x| panic!("{name}: {x}"));
        eig_check::sym_eig(a, n, lower, &e.w, Some(e.v.as_ref().unwrap())).unwrap_or_else(|m| panic!("{name} {lower}: {m}"));
        let e2 = eigh(a, n, uplo, false, &never).unwrap();
        eig_check::sym_eig(a, n, lower, &e2.w, None).unwrap_or_else(|m| panic!("{name} values {lower}: {m}"));
    }
}

fn verify_herm(name: &str, a: &[C64], n: usize) {
    let ai = il(a);
    for (uplo, lower) in [(Uplo::Lower, true), (Uplo::Upper, false)] {
        let e = zeigh(a, n, uplo, true, &never).unwrap_or_else(|x| panic!("{name}: {x}"));
        eig_check::herm_eig(&ai, n, lower, &e.w, Some(&il(e.v.as_ref().unwrap()))).unwrap_or_else(|m| panic!("{name} {lower}: {m}"));
        let e2 = zeigh(a, n, uplo, false, &never).unwrap();
        eig_check::herm_eig(&ai, n, lower, &e2.w, None).unwrap_or_else(|m| panic!("{name} values {lower}: {m}"));
    }
}

fn verify_z(name: &str, a: &[C64], n: usize) {
    let ai = il(a);
    let e = zeig(a, n, EigOpts { balance: true, left: true, right: true }, &never).unwrap_or_else(|x| panic!("{name}: {x}"));
    eig_check::complex_eig_right(&ai, n, &il(&e.w), &il(e.vr.as_ref().unwrap())).unwrap_or_else(|m| panic!("{name} right: {m}"));
    eig_check::complex_eig_left(&ai, n, &il(&e.w), &il(e.vl.as_ref().unwrap())).unwrap_or_else(|m| panic!("{name} left: {m}"));
    let s = zschur(a, n, true, &never).unwrap_or_else(|x| panic!("{name}: {x}"));
    eig_check::complex_schur(&ai, n, &il(&s.t), &il(s.z.as_ref().unwrap())).unwrap_or_else(|m| panic!("{name} schur: {m}"));
    let h = zhessenberg(a, n, true, &never).unwrap();
    // the complex Hessenberg form is checked as a complex "Schur" residual plus its zero pattern
    for c in 0..n {
        for r in c + 2..n {
            assert_eq!(h.h[r + c * n], C64::ZERO, "{name}: hessenberg zero pattern");
        }
    }
    let (q, hh) = (h.q.unwrap(), h.h);
    let aq = zmul(a, &q, n);
    let qh = zmul(&q, &hh, n);
    let res: f64 = aq.iter().zip(&qh).map(|(x, y)| (*x - *y).norm_sqr()).sum::<f64>().sqrt();
    let an: f64 = a.iter().map(|x| x.norm_sqr()).sum::<f64>().sqrt().max(1e-300);
    assert!(res / (an * n.max(1) as f64 * EPS) < 10.0, "{name}: hessenberg residual");
}

fn zmul(a: &[C64], b: &[C64], n: usize) -> Vec<C64> {
    let mut c = vec![C64::ZERO; n * n];
    for j in 0..n {
        for k in 0..n {
            let s = b[k + j * n];
            for i in 0..n {
                c[i + j * n] += a[i + k * n] * s;
            }
        }
    }
    c
}

#[test]
fn symmetric_cases() {
    symmetric_cases_at(&[0, 1, 2, 3, 10, 25, 26, 100, 129]);
}

/// The same at full size.
#[test]
#[ignore = "long"]
fn symmetric_cases_long() {
    symmetric_cases_at(&[0, 1, 2, 3, 10, 25, 26, 100, 129, 300]);
}

fn symmetric_cases_at(sizes: &[usize]) {
    for &n in sizes {
        let a = randn(n, 600 + n as u64);
        let s: Vec<f64> = (0..n * n).map(|k| a[k] + a[(k % n.max(1)) * n + k / n.max(1)]).collect();
        verify_sym(&format!("sym randn {n}"), &s, n);
    }
    verify_sym("wilkinson 21", &wilkinson(21), 21);
    verify_sym("wilkinson 201", &wilkinson(201), 201);
    // multiple eigenvalues: Q diag(1,1,1,2,2,3,...) Q^T
    let n = 60;
    let mut d = vec![0.0; n * n];
    for i in 0..n {
        d[i + i * n] = (i / 7) as f64;
    }
    verify_sym("multiple", &similar_orth(&d, n, 41), n);
    let mut id = vec![0.0; 50 * 50];
    for i in 0..50 {
        id[i + i * 50] = 1.0;
    }
    verify_sym("identity", &id, 50);
    verify_sym("zero", &vec![0.0; 40 * 40], 40);
    // rank one
    let v: Vec<f64> = (0..30).map(|i| (i as f64).sin()).collect();
    let r1: Vec<f64> = (0..900).map(|k| v[k % 30] * v[k / 30]).collect();
    verify_sym("rank one", &r1, 30);
    for &sc in &[1e-300, 1e300] {
        let a = randn(20, 3);
        let s: Vec<f64> = (0..400).map(|k| (a[k] + a[(k % 20) * 20 + k / 20]) * sc).collect();
        verify_sym(&format!("scaled {sc:e}"), &s, 20);
    }
    // NaN in the unread triangle is ignored; in the read one it is an error
    let mut s = vec![2.0, 1.0, 1.0, 3.0];
    s[2] = f64::NAN; // upper (0,1)
    let e = eigh(&s, 2, Uplo::Lower, true, &never).unwrap();
    eig_check::sym_eig(&s, 2, true, &e.w, Some(e.v.as_ref().unwrap())).unwrap();
    assert_eq!(eigh(&s, 2, Uplo::Upper, true, &never).unwrap_err(), EigError::NonFinite);
}

#[test]
fn hermitian_cases() {
    for &n in &[1usize, 2, 5, 40, 150] {
        let a = cmat(n, 700 + n as u64);
        let h: Vec<C64> = (0..n * n).map(|k| a[k] + a[(k % n) * n + k / n].conj()).collect();
        verify_herm(&format!("herm {n}"), &h, n);
    }
}

#[test]
fn complex_cases() {
    complex_cases_at(&[0, 1, 2, 3, 8, 30, 80]);
}

/// The same at full size.
#[test]
#[ignore = "long"]
fn complex_cases_long() {
    complex_cases_at(&[0, 1, 2, 3, 8, 30, 80, 200]);
}

fn complex_cases_at(sizes: &[usize]) {
    for &n in sizes {
        verify_z(&format!("complex randn {n}"), &cmat(n, 800 + n as u64), n);
    }
    // real matrices as complex
    let f = frank(10);
    verify_z("frank 10 as complex", &f.iter().map(|&x| C64::new(x, 0.0)).collect::<Vec<_>>(), 10);
    let j = similar_orth(&jordan(&[(5, 1.0), (3, -2.0)]), 8, 4);
    verify_z("jordan rotated as complex", &j.iter().map(|&x| C64::new(x, 0.0)).collect::<Vec<_>>(), 8);
    let g = grcar(100, 3);
    verify_z("grcar 100 as complex", &g.iter().map(|&x| C64::new(x, 0.0)).collect::<Vec<_>>(), 100);
    // upper triangular complex (already Schur)
    let mut t = cmat(40, 9);
    for c in 0..40 {
        for r in c + 1..40 {
            t[r + c * 40] = C64::ZERO;
        }
    }
    verify_z("triangular", &t, 40);
    // condeig: second method in the checker
    let a = cmat(12, 31);
    let c = zcondeig(&a, 12, &never).unwrap();
    eig_check::complex_condeig(&il(&a), 12, &il(&c.w), &c.c).unwrap();
}

/// The checker refuses this pack's outputs once they are broken (a sanity check of the harness wiring).
#[test]
fn broken_outputs_refused() {
    let n = 20;
    let a = randn(n, 5);
    let e = eig(&a, n, EigOpts::default(), &never).unwrap();
    let mut v = e.vr.clone().unwrap();
    eig_check::real_eig_right(&a, n, &e.wr, &e.wi, &v).unwrap();
    v[3] += 1e-6;
    assert!(eig_check::real_eig_right(&a, n, &e.wr, &e.wi, &v).is_err());
    let mut wr = e.wr.clone();
    wr[0] += 1e-9;
    assert!(eig_check::real_eig_right(&a, n, &wr, &e.wi, e.vr.as_ref().unwrap()).is_err());
    let s = schur(&a, n, true, &never).unwrap();
    let mut z = s.z.clone().unwrap();
    z[0] *= 1.0 + 1e-10;
    assert!(eig_check::real_schur(&a, n, &s.t, &z).is_err());
    let mut t = s.t.clone();
    t[n - 1] = 1e-3; // below the subdiagonal (row n-1, column 0)
    assert!(eig_check::real_schur(&a, n, &t, s.z.as_ref().unwrap()).is_err());
    let sy: Vec<f64> = (0..n * n).map(|k| a[k] + a[(k % n) * n + k / n]).collect();
    let h = eigh(&sy, n, Uplo::Lower, true, &never).unwrap();
    let mut w = h.w.clone();
    w.swap(0, 1);
    assert!(eig_check::sym_eig(&sy, n, true, &w, Some(h.v.as_ref().unwrap())).is_err());
}
