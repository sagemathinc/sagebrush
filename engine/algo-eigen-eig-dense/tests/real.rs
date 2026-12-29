mod common;
use common::*;
use eig_dense::*;

fn check_eig(name: &str, a: &[f64], n: usize, tol: f64) {
    let e = eig(a, n, EigOpts { balance: true, left: true, right: true }, &never).unwrap_or_else(|err| panic!("{name}: {err}"));
    let vr = e.vr.as_ref().unwrap();
    let vl = e.vl.as_ref().unwrap();
    let (r, nd) = eig_res(a, n, &e.wr, &e.wi, vr);
    let rl = eig_res_left(a, n, &e.wr, &e.wi, vl);
    assert!(r <= tol, "{name}: right residual {r}");
    assert!(rl <= tol, "{name}: left residual {rl}");
    assert!(nd <= 10.0 * n as f64 * EPS, "{name}: norm deviation {nd}");
    // pair layout
    let mut j = 0;
    while j < n {
        if e.wi[j] != 0.0 {
            assert!(e.wi[j] > 0.0 && e.wi[j + 1] == -e.wi[j] && e.wr[j] == e.wr[j + 1], "{name}: pair layout at {j}");
            j += 2;
        } else {
            j += 1;
        }
    }
}

fn check_schur(name: &str, a: &[f64], n: usize, tol: f64) {
    let s = schur(a, n, true, &never).unwrap_or_else(|err| panic!("{name}: {err}"));
    let z = s.z.as_ref().unwrap();
    let (r, o) = schur_res(a, n, &s.t, z);
    assert!(r <= tol && o <= tol, "{name}: schur residual {r} orth {o}");
    quasi_ok(&s.t, n).unwrap_or_else(|m| panic!("{name}: {m}"));
}

#[test]
fn random_small_to_medium() {
    for &n in &[1usize, 2, 3, 4, 5, 8, 10, 16, 30, 50, 76, 100, 150] {
        let a = randn(n, 1000 + n as u64);
        check_schur(&format!("randn {n}"), &a, n, 10.0);
        check_eig(&format!("randn {n}"), &a, n, 10.0);
    }
}

#[test]
fn random_large() {
    for &n in &[200usize, 400] {
        let a = randn(n, 7 + n as u64);
        check_schur(&format!("randn {n}"), &a, n, 10.0);
        check_eig(&format!("randn {n}"), &a, n, 10.0);
    }
}

#[test]
fn hessenberg_blocked() {
    for &n in &[0usize, 1, 2, 5, 129, 200, 300] {
        let a = randn(n, 99 + n as u64);
        let h = hessenberg(&a, n, true, &never).unwrap();
        let q = h.q.unwrap();
        let (r, o) = schur_res(&a, n, &h.h, &q);
        assert!(r < 10.0 && o < 10.0, "hess {n}: {r} {o}");
        for c in 0..n {
            for rr in c + 2..n {
                assert_eq!(h.h[rr + c * n], 0.0);
            }
        }
    }
}
