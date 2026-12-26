use dae_bdf_check::*;

type Row = (f64, Vec<f64>, Vec<f64>, f64, usize);

/// Backward Euler for y' = -y, 0 = z - y, with steps growing so slowly that the test passes.
fn euler(end: f64, steps: usize) -> Vec<Row> {
    let h = end / steps as f64;
    let mut out: Vec<Row> = vec![(0.0, vec![1.0; 2], vec![-1.0; 2], 0.0, 0)];
    for i in 1..=steps {
        let y = out[i - 1].1[0] / (1.0 + h);
        out.push((if i == steps { end } else { i as f64 * h }, vec![y; 2], vec![-y; 2], h, 1));
    }
    out
}
fn run(rows: &[Row], y0: f64, end: f64) -> Result<Found, Refusal> {
    let p: Vec<Point> = rows.iter().map(|r| Point { t: r.0, y: &r.1, yp: &r.2, h: r.3, order: r.4 }).collect();
    let mut f = |_: f64, y: &[f64], p: &[f64]| vec![p[0] + y[0], y[1] - y[0]];
    trajectory(&mut f, &Claim { start: (0.0, &[y0; 2], &[-y0; 2]), end, points: &p, rtol: 1e-3, atol: &[1e-6; 2], norm: Norm::Max, limit: 1.0 })
}

#[test]
fn broken_outputs() {
    let good = euler(1.0, 40);
    let q = run(&good, 1.0, 1.0).unwrap();
    assert!(q.error_test < 1.0 && q.error_test > 0.1 && q.residual < 1e-9, "{q:?}");
    let with = |k: usize, g: &dyn Fn(&mut Row)| { let mut b = good.clone(); g(&mut b[k]); run(&b, 1.0, 1.0) };
    assert!(matches!(with(9, &|r| r.1[1] += 1e-2), Err(Refusal::Slope(9, _))));
    assert!(matches!(with(9, &|r| r.2[0] = 0.0), Err(Refusal::Slope(9, _))));
    assert_eq!(with(0, &|r| r.1[0] = 1.0 + f64::EPSILON), Err(Refusal::Start));
    assert_eq!(with(3, &|r| r.1[0] = f64::NAN), Err(Refusal::NotFinite(3)));
    assert_eq!(with(3, &|r| r.0 = f64::NAN), Err(Refusal::Order(3)));
    assert_eq!(with(3, &|r| r.3 *= 2.0), Err(Refusal::Step(3)));
    assert_eq!(with(3, &|r| r.4 = 6), Err(Refusal::Step(3)));
    assert_eq!(with(3, &|r| r.0 = 0.0), Err(Refusal::Order(3)));
    // a y that isn't the root of F, with the y' that belongs to it by the formula
    let h = 1.0 / 40.0;
    let e = with(40, &|r| { r.1[0] += 5e-3; r.2[0] += 5e-3 / h; });
    assert!(matches!(e, Err(Refusal::ErrorTest(40, _)) | Err(Refusal::Residual(40, _))), "{e:?}");
}

/// Just outside each limit: y' off by 0.01 of its unit, an error test of 1.5, a residual above `limit`.
#[test]
fn the_limits_are_sharp() {
    let good = euler(1.0, 40);
    let mut b = good.clone();
    // (unit: a w = 40 (1e-3 y + 1e-6))
    b[9].2[0] += 0.01 * 40.0 * (1e-3 * b[8].1[0] + 1e-6);
    assert!(matches!(run(&b, 1.0, 1.0), Err(Refusal::Slope(9, x)) if (x - 0.01).abs() < 1e-3));
    let q = run(&good, 1.0, 1.0).unwrap().error_test;
    // (the test grows with h^2)
    let steps = (40.0 * (q / 1.5).sqrt()) as usize;
    assert!(matches!(run(&euler(1.0, steps), 1.0, 1.0), Err(Refusal::ErrorTest(_, x)) if x < 3.0));
    // the same outputs, held against F + 3 tolerances
    let p: Vec<Point> = good.iter().map(|r| Point { t: r.0, y: &r.1, yp: &r.2, h: r.3, order: r.4 }).collect();
    let at = |limit: f64| trajectory(&mut |_, y, p| vec![p[0] + y[0], y[1] - y[0] + 6e-3], &Claim { start: (0.0, &[1.0; 2], &[-1.0; 2]), end: 1.0, points: &p, rtol: 1e-3, atol: &[1e-6; 2], norm: Norm::Max, limit });
    assert!(at(20.0).is_ok());
    assert!(matches!(at(2.0), Err(Refusal::Residual(1, x)) if x > 2.9));
}

/// Outputs in which F = 0 everywhere, but which don't solve the problem from y(0) = 1.
#[test]
fn a_small_residual_is_not_enough() {
    let make = |g: &dyn Fn(f64) -> f64| -> Vec<Row> { (0..=40).map(|i| { let y = g(i as f64 / 40.0); (i as f64 / 40.0, vec![y; 2], vec![-y; 2], 1.0 / 40.0, 1) }).collect() };
    assert_eq!(run(&make(&|t| 2.0 * (-t).exp()), 1.0, 1.0), Err(Refusal::Start));
    assert!(matches!(run(&make(&|_| 1.0), 1.0, 1.0), Err(Refusal::Slope(1, _))));
    assert!(matches!(run(&make(&|t| 1.0 + (77.0 * t).sin()), 1.0, 1.0), Err(Refusal::Slope(..))));
    assert_eq!(run(&[], 1.0, 1.0), Err(Refusal::Empty));
    assert_eq!(run(&euler(1.0, 40)[..1], 1.0, 1.0), Err(Refusal::End));
    assert_eq!(run(&euler(1.0, 40)[..20], 1.0, 1.0), Err(Refusal::End));
    // the method, but with steps far too large: the error test
    assert!(matches!(run(&euler(1.0, 5), 1.0, 1.0), Err(Refusal::ErrorTest(..))));
}

/// The scale is NaN beside the point (sqrt at 0): refused, not dropped, also when another row is fine.
#[test]
fn nan_scale_is_refused() {
    let p = |y: &'static [f64], yp: &'static [f64]| Point { t: 0.0, y, yp, h: 0.1, order: 1 };
    assert_eq!(ratio(&mut |_, y, p| vec![p[0] + y[0].sqrt() + 100.0], &p(&[0.0], &[0.0]), 1e-6, &[1e-6]), None);
    assert_eq!(ratio(&mut |_, y, p| vec![p[0] + y[0].sqrt() + 100.0, p[1]], &p(&[0.0, 1.0], &[0.0, 0.0]), 1e-6, &[1e-6; 2]), None);
    // an equation that depends on nothing and isn't satisfied
    assert_eq!(ratio(&mut |_, _, _| vec![1.0], &p(&[0.0], &[0.0]), 1e-6, &[1e-6]), Some(f64::INFINITY));
}
