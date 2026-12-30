//! Roots of polynomials with known or counted roots.
use sagebrush_chebfun1d::*;

const GO: Cancel = &|| false;

/// The number of random cases: a tenth in `cargo test`, all of them if CHEBFUN1D_FULL is set (the numbers in RESULTS.md).
fn cases(n: usize) -> usize {
    if std::env::var_os("CHEBFUN1D_FULL").is_some() { n } else { n / 10 }
}

fn unit(s: &mut u64) -> f64 {
    *s = s.wrapping_mul(6364136223846793005).wrapping_add(1442695040888963407);
    (*s >> 11) as f64 / (1u64 << 52) as f64 - 1.0
}

/// Sign changes on n Chebyshev points, counting only values above the proved bound: a proved lower bound for the number of roots.
fn sign_changes(p: &Cheb<f64>, n: usize) -> usize {
    let (mut last, mut k) = (0.0, 0);
    for j in 0..=n {
        let (v, e) = p.eval_bound((std::f64::consts::PI * j as f64 / n as f64).cos()).unwrap();
        if v.abs() > e {
            if v * last < 0.0 {
                k += 1;
            }
            last = v;
        }
    }
    k
}

#[test]
fn from_known_roots() {
    let mut s = 3;
    for case in 0..cases(400) {
        let n = 1 + case % 12;
        let mut r: Vec<f64> = (0..n).map(|_| unit(&mut s)).collect();
        if case % 4 == 0 {
            // a group 1e-3 wide
            for i in 1..n.min(4) {
                r[i] = r[0] * 0.9 + 1e-3 * i as f64;
            }
        }
        r.sort_by(f64::total_cmp);
        if r.windows(2).any(|w| w[1] - w[0] < 5e-4) {
            continue;
        }
        let mut p = Cheb::from_coeffs(-1.0, 1.0, vec![1.0]).unwrap();
        for x in &r {
            p = p.mul(&Cheb::from_coeffs(-1.0, 1.0, vec![-x, 1.0]).unwrap(), GO).unwrap();
        }
        let q = p.roots(GO).unwrap();
        assert_eq!(q.iter().map(|q| q.count).sum::<usize>(), n, "{r:?} {q:?}");
        if case % 4 != 0 {
            for x in &r {
                assert!(q.iter().any(|q| (q.x - x).abs() < 1e-3), "{r:?} {q:?}");
            }
        }
    }
}

#[test]
fn random_series_against_sign_changes() {
    let mut s = 11;
    for (case, n) in [5usize, 30, 51, 52, 77, 200, 700, 2500].into_iter().cycle().take(cases(160)).enumerate() {
        let decay = [0.0, 0.002, 0.05][case % 3];
        let c: Vec<f64> = (0..=n).map(|k| unit(&mut s) * (-decay * k as f64).exp()).collect();
        let p = Cheb::from_coeffs(-1.0, 1.0, c).unwrap();
        let r = p.roots(GO).unwrap();
        let least = sign_changes(&p, 16 * n);
        let certified = r.iter().filter(|r| r.certified).count();
        assert!(certified >= least && certified <= n, "n {n}: {certified} certified, {least} sign changes");
    }
}

#[test]
fn close_pairs() {
    // (x - e)^2 - d^2: separate for d well above 1e-8, one cluster below, none for a positive minimum
    for e in [0.0, 0.3, -0.99, 1.0 / 3.0] {
        for (d, want) in [(1e-3, 2), (1e-6, 2), (1e-7, 2), (1e-10, 1), (0.0, 1)] {
            let c = vec![e * e - d * d + 0.5, -2.0 * e, 0.5];
            let r = Cheb::from_coeffs(-1.0, 1.0, c).unwrap().roots(GO).unwrap();
            assert_eq!(r.len(), want, "{e} {d} {r:?}");
            assert_eq!(r.iter().map(|r| r.count).sum::<usize>(), 2, "{e} {d} {r:?}");
        }
        let r = Cheb::from_coeffs(-1.0, 1.0, vec![e * e + 1e-12 + 0.5, -2.0 * e, 0.5]).unwrap().roots(GO).unwrap();
        assert!(r.is_empty(), "{r:?}");
    }
}

#[test]
fn roots_at_the_cut_points() {
    // the first subdivision point of a degree 60 series, made a root
    let m = -0.012718467;
    let mut c = vec![0.0; 61];
    c[60] = 1.0;
    let t60 = Cheb::from_coeffs(-1.0, 1.0, c).unwrap();
    for k in 1..=3 {
        let mut p = t60.clone();
        for _ in 0..k {
            p = p.mul(&Cheb::from_coeffs(-1.0, 1.0, vec![-m, 1.0]).unwrap(), GO).unwrap();
        }
        let r = p.roots(GO).unwrap();
        assert_eq!(r.len(), 61, "{k}");
        let q: Vec<_> = r.iter().filter(|r| (r.x - m).abs() < 1e-4).collect();
        assert!(q.len() == 1 && q[0].count == k, "{k} {q:?}");
    }
}
