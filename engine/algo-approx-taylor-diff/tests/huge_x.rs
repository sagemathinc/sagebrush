//! A given scale far below a huge x, where the variable is divided by a power of 2 first.
use taylor_diff::*;

#[test]
fn a_scale_given_for_a_huge_x() {
    // f(y) = exp((y - x) / L) with x = 2^500 and L = 2^480: y - x is exact, neighbours of x are 2^448 = 2^-32 L apart, and
    // the derivatives at x are L^-k. The scale L is what the caller knows
    let (x, l) = (2f64.powi(500), 2f64.powi(480));
    for (k, tol) in [(1, 1e-7), (2, 1e-5)] {
        for direction in [Direction::Auto, Direction::Forward, Direction::Backward] {
            let o = Options { scale: Some(l), direction, ..Options::default() };
            let r = derivative(&mut |y: f64| Ok::<f64, ()>(((y - x) / l).exp()), x, k, &o, &|| false).unwrap();
            let relative = r.value * l.powi(k as i32) - 1.0;
            assert!(r.reliable() && relative.abs() <= tol && relative.abs() <= r.error * l.powi(k as i32), "{k} {direction:?}: {relative:e} {r:?}");
            assert!(r.step > 0.0 && r.step <= l, "{k} {direction:?}: {r:?}");
        }
    }
}

#[test]
fn tolerances_that_are_no_numbers() {
    let at = |o: Options| derivative(&mut |y: f64| Ok::<f64, ()>(y), 1.0, 1, &o, &|| false).map(|r| r.value);
    for bad in [f64::NAN, -1.0] {
        assert_eq!(at(Options { atol: bad, ..Options::default() }), Err(Error::Option("atol")));
        assert_eq!(at(Options { rtol: bad, ..Options::default() }), Err(Error::Option("rtol")));
    }
}
