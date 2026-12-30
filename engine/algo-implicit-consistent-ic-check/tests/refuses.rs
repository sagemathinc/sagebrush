use consistent_ic_check::*;

// 4 y1' + y2 = 3 and y1 = 2 y2: from y1 = 1 kept, y2 = 1/2 and y1' = 5/8, all exact in binary
fn f(_: f64, y: &[f64], p: &[f64]) -> Vec<f64> {
    vec![4.0 * p[0] + y[1] - 3.0, y[0] - 2.0 * y[1]]
}

fn claim(y: &[f64], yp: &[f64], keep: [bool; 4]) -> Result<f64, Refusal> {
    let c = Claim { t0: 0.0, guess: (&[1.0, 0.0], &[0.0, 0.0]), keep: (&keep[..2], &keep[2..]), rtol: 1e-6, atol: &[1e-9; 2], result: (y, yp) };
    verify(&mut f, &c)
}

#[test]
fn good_and_broken() {
    let k = [true, false, false, false];
    assert_eq!(claim(&[1.0, 0.5], &[0.625, 0.0], k), Ok(0.0));
    // a kept component moved by one unit in the last place
    assert_eq!(claim(&[1.0 + f64::EPSILON, 0.5], &[0.625, 0.0], k), Err(Refusal::KeptChanged(0)));
    // the guess itself; only the second equation broken; a residual of 4e-5
    assert!(matches!(claim(&[1.0, 0.0], &[0.0, 0.0], k), Err(Refusal::Residual(0, _))));
    assert!(matches!(claim(&[1.0, 0.0], &[0.75, 0.0], k), Err(Refusal::Residual(1, _))));
    assert!(matches!(claim(&[1.0, 0.5], &[0.62501, 0.0], k), Err(Refusal::Residual(0, _))));
    // n + 1 kept; NaN; a missing component
    assert_eq!(claim(&[1.0, 0.5], &[0.625, 0.0], [true, true, true, false]), Err(Refusal::TooManyKept(3)));
    assert_eq!(claim(&[1.0, f64::NAN], &[0.625, 0.0], k), Err(Refusal::NotFinite));
    assert_eq!(claim(&[1.0], &[0.625, 0.0], k), Err(Refusal::Length));
    // -0 for a kept 0 is a change
    let c = Claim { t0: 0.0, guess: (&[0.0], &[0.0]), keep: (&[true], &[false]), rtol: 0.0, atol: &[1.0], result: (&[-0.0], &[0.0]) };
    assert_eq!(verify(&mut |_, y, p| vec![p[0] - y[0]], &c), Err(Refusal::KeptChanged(0)));
}

#[test]
fn no_solution() {
    // y^2 + 1 = 0: every claim is refused
    for i in -100..=100 {
        let y = i as f64 / 10.0;
        let c = Claim { t0: 0.0, guess: (&[y], &[0.0]), keep: (&[false], &[false]), rtol: 1e-3, atol: &[1e-6], result: (&[y], &[0.0]) };
        assert!(matches!(verify(&mut |_, y, _| vec![y[0] * y[0] + 1.0], &c), Err(Refusal::Residual(0, _))));
    }
}
