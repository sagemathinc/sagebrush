//! Blocks larger than one panel (64) of the factorization, and a certificate whose constraints have very different norms.
mod common;
use common::*;
use nu_cone_sdp_ipm::{Certificate, Status};

#[test]
fn dense_blocks_of_more_than_one_panel() {
    // M_ij = min(i, j), i, j = 1..n, is the inverse of the second difference matrix T (2 on the diagonal, 1 in the last
    // place, -1 beside it). T has the eigenvectors sin((2k-1) pi i / (2n+1)) with the eigenvalues 4 sin^2((2k-1) pi / (4n+2)),
    // so the largest eigenvalue of M is 1 / (4 sin^2(pi / (4n+2))). It is the maximum of <M, X> over trace X = 1.
    // C and S = C - y I are full matrices.
    for n in [65, 80, 130] {
        let mut items: Vec<Item> = vec![];
        for i in 0..n {
            items.extend((i..n).map(|j| (0, 0, i, j, -((i + 1) as f64))));
            items.push((1, 0, i, i, 1.0));
        }
        let top = 0.25 / (std::f64::consts::PI / (4 * n + 2) as f64).sin().powi(2);
        let s = optimal(&data(&[(n, false)], &[1.0], &items), -top);
        assert!((s.y[0] / -top - 1.0).abs() < 1e-7, "{n}: {} {top}", s.y[0]);
        assert!(s.iterations <= 25, "{n}: {} iterations", s.iterations);
    }
}

#[test]
fn the_shortfall_does_not_depend_on_the_units_of_the_constraints() {
    // minimise -5 X11 with a (X22 + t X11) = 0 and b (X33 + 2 t X11) = 0. <C, X> = -1 gives X11 = 1/5. The norms are a and b
    // (t^2 is below the rounding), so the shortfall is |(X22 + t/5, X33 + 2t/5)|, whatever a and b are
    let t = 1e-9;
    for (a, b) in [(1.0, 1.0), (1e3, 1e3), (1e3, 1e-3), (1e-4, 1e5)] {
        let d = data(&[(3, false)], &[0.0, 0.0], &[
            (0, 0, 0, 0, -5.0), (1, 0, 1, 1, a), (1, 0, 0, 0, a * t), (2, 0, 2, 2, b), (2, 0, 0, 0, 2.0 * b * t),
        ]);
        let s = solved(&d);
        assert_eq!(s.status, Status::DualInfeasible, "{a} {b}");
        let Some(Certificate::Dual { x, shortfall }) = &s.certificate else { panic!() };
        let want = (x[0][4] + t * x[0][0]).hypot(x[0][8] + 2.0 * t * x[0][0]);
        assert!((x[0][0] - 0.2).abs() < 1e-14 && want >= 0.2 * t * 5f64.sqrt(), "{a} {b}: {x:?}");
        assert!((shortfall - want).abs() <= 1e-6 * want + 1e-15, "{a} {b}: {shortfall:e} {want:e}");
    }
}
