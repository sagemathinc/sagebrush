//! Every family of pencils, real and complex, through every routine, judged by the checker.
mod common;
use common::*;
use qz::*;

fn one(k: usize, n: usize, r: &mut Rng, worst: &mut [f64; 6]) {
    let (a, b) = family(k, n, r);
    let opts = EigOpts { left: true, right: true, normalize: if r.unit() < 0.5 { Normalize::Two } else { Normalize::Max } };
    let ctx = format!("family {k}, n {n}");
    let s = qz::qz(&a, &b, n, &never).unwrap_or_else(|e| panic!("{ctx}: {e:?}"));
    check_real(&a, &b, &s).unwrap_or_else(|e| panic!("{ctx}: {e}"));
    let u = n.max(1) as f64 * f64::EPSILON;
    for (w, x) in worst.iter_mut().zip([s.backward.a, s.backward.b, s.backward.q, s.backward.z]) {
        *w = w.max(x / u);
    }
    let e = eig(&a, &b, n, opts, &never).unwrap_or_else(|e| panic!("{ctx}: {e:?}"));
    let (ma, mb) = (qz_check::Mat::real(n, &a), qz_check::Mat::real(n, &b));
    check_eig(&ma, &mb, &e, opts).unwrap_or_else(|e| panic!("{ctx}: {e}"));
    for x in e.residual_right.iter().chain(&e.residual_left) {
        worst[4] = worst[4].max(x / u);
    }
    let tol = 10.0 * n as f64 * f64::EPSILON;
    qz_check::verdict(&ma, &mb, e.regularity.singular, tol).unwrap_or_else(|x| panic!("{ctx}: {x}, claimed {:e}", e.regularity.distance));
    if (20..23).contains(&k) && n > 1 && !(k == 22 && n == 2) {
        assert!(e.regularity.singular, "{ctx}: singular, distance {:e}", e.regularity.distance);
    }
    assert_eq!((&s.alpha, &s.beta), (&e.alpha, &e.beta), "{ctx}");
    // complex
    let (a, b) = (complexify(n, &a, r), complexify(n, &b, r));
    let s = zqz(&a, &b, n, &never).unwrap_or_else(|e| panic!("complex {ctx}: {e:?}"));
    check_complex(&a, &b, &s).unwrap_or_else(|e| panic!("complex {ctx}: {e}"));
    let e = zeig(&a, &b, n, opts, &never).unwrap_or_else(|e| panic!("complex {ctx}: {e:?}"));
    check_eig(&zmat(n, &a), &zmat(n, &b), &e, opts).unwrap_or_else(|e| panic!("complex {ctx}: {e}"));
    qz_check::verdict(&zmat(n, &a), &zmat(n, &b), e.regularity.singular, tol).unwrap_or_else(|e| panic!("complex {ctx}: {e}"));
    for x in e.residual_right.iter().chain(&e.residual_left) {
        worst[5] = worst[5].max(x / u);
    }
}

fn sizes(ns: &[usize], times: usize, seed: u64) {
    let mut worst = [0.0; 6];
    for k in 0..FAMILIES {
        for &n in ns {
            for t in 0..times {
                one(k, n, &mut Rng(seed + (k * 1000 + n * 100_000 + t) as u64), &mut worst);
            }
        }
    }
    println!("sizes {ns:?}: worst residuals in n ulp: A, B, Q, Z, real vectors, complex vectors: {worst:.2?}");
}

#[test]
fn tiny() {
    sizes(&[0, 1, 2, 3, 4], 60, 1);
}
#[test]
fn small() {
    sizes(&[5, 6, 7, 8, 9, 10, 12], 10, 2);
}
#[test]
fn medium() {
    sizes(&[15, 20, 31, 40], 1, 3);
}
#[test]
fn larger() {
    sizes(&[55], 1, 5);
}
/// The long run behind the table in RESULTS.md: `cargo test --test families -- --ignored`
#[test]
#[ignore = "takes up to a minute"]
fn long() {
    sizes(&[5, 6, 7, 8, 9, 10, 12], 25, 2);
    sizes(&[15, 20, 31, 40], 5, 3);
    sizes(&[70, 100], 1, 4);
}
