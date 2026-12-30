//! check/ refuses a false step in y on an interval of one rounding unit (review round 4, point C1).
use bvp_check::{certify, Claim, Refused};
use bvp_collocation::*;

#[test]
fn a_false_step_on_the_shortest_interval_is_refused() {
    // y' = 0 before z = a + 0.3 and 1 after it, y(a) = 0
    let o = Options::solve_bvp();
    for a in [1e6, 1.7e9] {
        let z = a + 0.3;
        let f = |x: f64| if x < z { 0.0 } else { 1.0 };
        let mut c = FnProblem::<()>::new(|x, _, _, _, o| { o[0] = f(x); Ok(()) }, |a, _, _, g| { g[0] = a[0]; Ok(()) });
        let x = (0..10).map(|i| a + i as f64 / 9.0).collect();
        let s = solve(&mut c, &Guess::constant(x, &[0.0], vec![]).unwrap(), &o).unwrap();
        assert!(s.converged());
        // the jump is enclosed by two neighbouring floating-point numbers
        let i = s.x().iter().position(|x| *x >= z).unwrap() - 1;
        assert_eq!(s.x()[i].to_bits() + 1, s.x()[i + 1].to_bits());
        // both weights and norms of check/, that of `bvp4c` with atol = rtol
        let run = |step: f64, floor: Option<&[f64]>| {
            let y: Vec<f64> = s.y().iter().enumerate().map(|(j, y)| if j > i { y + step } else { *y }).collect();
            let claim = Claim { x: s.x(), y: &y, yp: s.yp(), n: 1, g: &y[..1], k: 0, rtol: o.rtol, bc_tol: o.rtol, floor };
            certify(&claim, 1.5, |x, _, _, o| o[0] = f(x))
        };
        for floor in [None, Some(&[1.0][..])] {
            assert!(run(0.0, floor).is_ok(), "{:?}", run(0.0, floor));
            for step in [1.0, -1.0, 1e6] {
                let got = run(step, floor);
                assert!(matches!(got, Err(Refused::Residual(j, _)) if j == i), "a {a:e} step {step:e} {floor:?}: {got:?}");
            }
        }
    }
}
