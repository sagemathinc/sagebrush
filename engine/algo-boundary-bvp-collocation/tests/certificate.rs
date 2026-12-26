//! What check/ accepts and refuses, with values that can be found by hand: both of its parts are needed.
use bvp_check::{certify, gauss, Claim, Refused};
use bvp_collocation::*;

/// One interval [a, b] with n = 1, y(a) = y0, y(b) = y1 and the slopes f(a), f(b).
fn one(a: f64, b: f64, y: [f64; 2], floor: Option<f64>, rtol: f64, f: impl Fn(f64) -> f64) -> Result<f64, Refused> {
    let floor = floor.map(|t| [t]);
    let c = Claim { x: &[a, b], y: &y, yp: &[f(a), f(b)], n: 1, g: &[0.0], k: 0, rtol, bc_tol: 1.0, floor: floor.as_ref().map(|t| &t[..]) };
    certify(&c, 1.0, |x, _, _, o| o[0] = f(x))
}

#[test]
fn the_integral_is_needed_where_the_midpoint_is_satisfied() {
    // y' = t^4, t = x/4, on [0, 4] by the collocation formula: y(4) = 4 * 5/24. s' = 7/4 t^2 - 3/4 t, so the residual is
    // 0 at t = 1/2, and the integral of its square over t is 7/1440
    let f = |x: f64| (x / 4.0).powi(4);
    let y = [0.0, 5.0 / 6.0];
    // weight max(|f|, 2) = 2, not divided by the length 4
    let want = (4.0f64 * 7.0 / 1440.0 / 4.0).sqrt();
    assert!((one(0.0, 4.0, y, Some(2.0), 0.1, f).unwrap() - want).abs() < 1e-14);
    // weight 1 + |f|, mean: mpmath's quad with 30 digits
    let want = 0.058296321342494717;
    assert!((one(0.0, 4.0, y, None, 0.1, f).unwrap() - want).abs() < 1e-11);
    assert!(matches!(one(0.0, 4.0, y, Some(2.0), 0.03, f), Err(Refused::Residual(0, _))));
    assert!(matches!(one(0.0, 4.0, y, None, 0.03, f), Err(Refused::Residual(0, _))));
}

#[test]
fn the_midpoint_on_an_interval_of_one_rounding_unit() {
    // f = 0 and a step d in y: r = (3/2) d/h at the middle with weight 1; all 20 points fall on the ends, where r = 0
    for a in [1e6f64, 1.7e9] {
        let b = f64::from_bits(a.to_bits() + 1);
        let h = b - a;
        let want = (16.0f64 / 45.0).sqrt() * 1.5 * 0.01;
        assert!((one(a, b, [0.0, 0.01 * h], None, 1.0, |_| 0.0).unwrap() / want - 1.0).abs() < 1e-12);
        assert!((one(a, b, [0.0, 0.01 * h], Some(1.0), 1.0, |_| 0.0).unwrap() / (want * h.sqrt()) - 1.0).abs() < 1e-12);
        // the values of the ramp max(x - b, 0) are exact at both ends, but its slope jumps at b: not the collocation equation
        assert!(matches!(one(a, b, [0.0, 0.0], None, 0.1, |x| if x < b { 0.0 } else { 1.0 }), Err(Refused::Residual(0, _))));
    }
}

#[test]
fn a_nan_at_any_point_refuses() {
    let point = gauss(20)[3].0;
    for bad in [0.5, point] {
        for floor in [None, Some(1.0)] {
            for v in [f64::NAN, f64::INFINITY] {
                let got = one(0.0, 1.0, [0.0, 0.0], floor, 1.0, |x| if x == bad { v } else { 0.0 });
                assert!(matches!(got, Err(Refused::Residual(0, _))), "{bad} {got:?}");
            }
        }
    }
    assert_eq!(one(0.0, 1.0, [0.0, 0.0], None, 1.0, |_| 0.0), Ok(0.0));
}

#[test]
fn two_regions() {
    // y1' = -3 y2 + r x, y2' = 3 y1 - (r + 1) y2^2/4 in region r, a jump at 1/2; then region 1 moved by 1e-3
    let f = |x: f64, y: &[f64], r: usize, f: &mut [f64]| { f[0] = -3.0 * y[1] + r as f64 * x; f[1] = 3.0 * y[0] - (r + 1) as f64 * y[1] * y[1] / 4.0 };
    let g = |a: &[f64], b: &[f64], g: &mut [f64]| g.copy_from_slice(&[a[0] - 1.0, a[2] - b[0] / 2.0, a[3] - b[1] - 1.0, b[2] + b[3] - 0.5]);
    let guess = Guess::constant(vec![0.0, 0.25, 0.5, 0.5, 0.75, 1.0], &[1.0, 1.0], vec![]).unwrap();
    for (o, floor) in [(Options { rtol: 1e-6, ..Options::solve_bvp() }, None), (Options { rtol: 1e-6, ..Options::bvp4c(2) }, Some([1.0, 1.0]))] {
        let mut c = FnProblem::<()>::new(move |x, y, _, r, o| { f(x, y, r, o); Ok(()) }, move |a, b, _, o| { g(a, b, o); Ok(()) });
        let s = solve(&mut c, &guess, &o).unwrap();
        assert!(s.converged());
        let cut = 2 * (1 + s.x().windows(2).position(|w| w[0] == w[1]).unwrap());
        let run = |y: &[f64]| {
            let mut yp = vec![0.0; y.len()];
            for (i, x) in s.x().iter().enumerate() {
                f(*x, &y[2 * i..2 * i + 2], usize::from(2 * i >= cut), &mut yp[2 * i..2 * i + 2]);
            }
            let (l, r) = ([&y[..2], &y[cut..cut + 2]].concat(), [&y[cut - 2..cut], &y[y.len() - 2..]].concat());
            let mut b = [0.0; 4];
            g(&l, &r, &mut b);
            certify(&Claim { x: s.x(), y, yp: &yp, n: 2, g: &b, k: 0, rtol: 1e-6, bc_tol: 1e-6, floor: floor.as_ref().map(|t| &t[..]) }, 1.5, |x, y, r, o| f(x, y, r, o))
        };
        assert!(run(s.y()).is_ok(), "{:?}", run(s.y()));
        let mut y = s.y().to_vec();
        y[cut + 2] += 1e-3;
        assert!(matches!(run(&y), Err(Refused::Residual(..))));
        for t in &mut y[cut..] {
            *t += 1e-3;
        }
        assert!(matches!(run(&y), Err(Refused::Boundary(_))));
    }
}
