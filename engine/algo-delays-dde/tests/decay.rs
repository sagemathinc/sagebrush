//! Fast decay at the start. The pair's own estimate is 0 for y' = -L y at h = 1/L, exactly where the rule for the first step ends for large L, so a step
//! that was wrong by 100 tolerances and more was accepted, with status `Done`.
use nu_ode_dde::*;

type R = Result<(), ()>;

/// y' = -l y + c y(t - lag), phi = 1, up to the lag: errors of the first step and of the worst mesh point, in tolerances.
fn errors(l: f64, share: f64, o: &Options) -> (f64, f64, f64) {
    let c = share * l;
    let mut f = |_: f64, y: &[f64], z: &[f64], d: &mut [f64]| -> R { d[0] = -l * y[0] + c * z[0]; Ok(()) };
    let s = solve(Rhs::Lagged(&mut f), Problem::new(1, &[20.0 / l], History::Constant(&[1.0]), 0.0, 15.0 / l), o).unwrap();
    assert_eq!(s.status, Status::Done);
    let m = s.mesh();
    let e = |i: usize| {
        let exact = share + (1.0 - share) * (-l * m.t[i]).exp();
        // (for a share below 0 the solution passes through 0, where a relative tolerance means nothing)
        (m.y[i] - exact).abs() / (o.rtol * exact.abs().max(-share)).max(o.atol[0])
    };
    (m.t[1] * l, e(1), (1..m.t.len()).map(e).fold(0.0, f64::max))
}

#[test]
fn the_first_step_of_a_decay() {
    for l in [1.0, 1e2, 1e4, 1e5, 1e6, 1e8, 1e12] {
        // (a share of 1/2 has |y|/|y'| = 2/L at the start: a rule that only avoids 1/L would meet h = 1/L there)
        for share in [0.0, 0.01, 0.1, 0.3, 0.5, 0.9, -0.5] {
            for norm in [Norm::Max, Norm::Two, Norm::Rms] {
                let (h, first, worst) = errors(l, share, &Options { norm, ..Options::default() });
                assert!(first < 2.0 && worst < 20.0, "L {l:e} c/L {share} {norm:?}: h L {h}, {first} {worst}");
            }
            for (rtol, atol) in [(1e-6, 1e-9), (1e-8, 1e-8)] {
                let (h, first, worst) = errors(l, share, &Options { rtol, atol: vec![atol], max_step: Some(f64::INFINITY), ..Options::default() });
                assert!(first < 2.0 && worst < 20.0, "L {l:e} c/L {share} rtol {rtol}: h L {h}, {first} {worst}");
            }
        }
    }
}

/// The statement of SPEC.md, Method 5: an accepted step |h L| <= 1 of y' = -L y or y' = L y is wrong by at most 2 tolerances, wherever its length comes from.
#[test]
fn every_length_of_a_first_step() {
    let mut largest = 0.0f64;
    for i in 1..=2000 {
        for sign in [-1.0, 1.0] {
            let z = sign * i as f64 / 1000.0;
            for rtol in [1e-2, 1e-3, 1e-5] {
                let mut f = |_: f64, y: &[f64], _: &[f64], d: &mut [f64]| -> R { d[0] = sign * y[0]; Ok(()) };
                let o = Options { rtol, atol: vec![0.0], initial_step: Some(z.abs()), max_step: Some(f64::INFINITY), ..Options::default() };
                let mut only_one = |_: f64, _: &[f64]| -> Result<bool, ()> { Ok(false) };
                let mut p = Problem::new(1, &[], History::Constant(&[1.0]), 0.0, 100.0);
                p.on_step = Some(&mut only_one);
                let s = solve(Rhs::Lagged(&mut f), p, &o).unwrap();
                let m = s.mesh();
                let x = sign * m.t[1];
                // (rtol 1e-2 is met up to |z| = 0.78, the others earlier)
                assert!(x.abs() <= 1.0);
                largest = largest.max((m.y[1] - x.exp()).abs() / (rtol * m.y[1].abs().max(1.0)));
            }
        }
    }
    assert!(largest > 1.0 && largest <= 2.0, "{largest}");
}
