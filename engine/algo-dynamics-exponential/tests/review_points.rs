//! The last remarks of the reviews, and what the second list of check/etd_changes.py showed to be missing. The expected
//! numbers are 40-digit values of check/values.py (`values`) or worked out by hand from SPEC.md, as each test says.
mod values;
use nu_ode_exponential::*;

fn close(a: f64, b: f64, tol: f64, what: &str) {
    assert!((a - b).abs() <= tol * b.abs(), "{what}: {a:e} instead of {b:e}");
}

/// `TooManySteps` means more than `max_steps` grid steps: 0.1 * 3 is 3 steps, though the quotient is 3.0000000000000004.
/// And an output that rounding puts beside a grid point counts as that point.
#[test]
fn max_steps_counts_grid_steps() {
    let l = Diagonal::new(vec![-1.0]).unwrap();
    let run = |out: f64, max_steps: u64| {
        let mut n = |_: f64, _: &[f64], o: &mut [f64]| o[0] = 0.0;
        integrate(Method::Etd1, &l, &mut n, 0.0, &[1.0], &[out], 0.1, &Options { max_steps, cancel: None }).map(|s| (s.steps, s.cut_steps))
    };
    for k in 1..=300u64 {
        assert_eq!(run(0.1 * k as f64, k), Ok((k, 0)), "{k}");
        assert_eq!(run(0.1 * k as f64, k - 1), Err(Error::TooManySteps { t: 0.0 }), "{k}");
    }
    // 0.3 is not 0 + 3 * 0.1 in f64
    assert_eq!(run(0.3, 3), Ok((3, 0)));
    // three grid steps and a cut one
    assert_eq!(run(0.35, 3), Ok((3, 1)));
    assert_eq!(run(f64::MAX, u64::MAX), Err(Error::TooManySteps { t: 0.0 }));
}

/// f(t0, u0) = 0: the first step is a thousandth of the whole interval. u' = t has the solution u0 + t^2/2.
#[test]
fn first_step_from_rest() {
    for m in [RosenbrockMethod::Euler23, RosenbrockMethod::Exprb32, RosenbrockMethod::Exprb43] {
        let mut f = |t: f64, _: &[f64], o: &mut [f64]| o[0] = t;
        let mut j = |_: f64, _: &[f64], o: &mut [f64]| o[0] = 0.0;
        let r = integrate_rosenbrock(m, &mut f, &mut Jacobian::Dense(&mut j), None, 0.0, &[1.0], &[10.0], &AdaptiveOptions::default()).unwrap();
        close(r.smallest_step, 0.01, 1e-15, "first step");
        close(r.states[0][0], 51.0, 1e-14, "1 + 10^2/2");
    }
}

/// Step control by hand. u' = -u is exact for these methods, so err counts as 1e-10. The first trial step 0.3 meets a NaN
/// and is cut to 0.3/5; the factor after it is at most 1; then it is min(5, 0.9 (1e-10)^(-0.7/4) (1e-4)^(0.4/4) = 20) = 5:
/// steps 0.06, 0.06, 0.3 and the rest 0.58, and 5 * 0.58 is proposed.
#[test]
fn factors_after_a_rejection_and_after_exact_steps() {
    let mut calls = 0;
    let mut f = |_: f64, u: &[f64], o: &mut [f64]| {
        calls += 1;
        o[0] = if calls == 2 { f64::NAN } else { -u[0] };
    };
    let mut j = |_: f64, _: &[f64], o: &mut [f64]| o[0] = -1.0;
    let mut ft = |_: f64, _: &[f64], o: &mut [f64]| o[0] = 0.0;
    let opt = AdaptiveOptions { first_step: Some(0.3), ..Default::default() };
    let r = integrate_rosenbrock(RosenbrockMethod::Exprb43, &mut f, &mut Jacobian::Dense(&mut j), Some(&mut ft), 0.0, &[1.0], &[1.0], &opt).unwrap();
    assert_eq!((r.accepted, r.rejected), (4, 1), "{r:?}");
    for (a, b) in [(r.smallest_step, 0.06), (r.largest_step, 0.58), (r.next_step, 2.9), (r.states[0][0], (-1f64).exp())] {
        close(a, b, 1e-14, "step control");
    }
}

/// A step that would leave less than 1e-4 of itself is stretched to the output, one that would leave more isn't.
#[test]
fn a_step_takes_a_tiny_rest_along() {
    for (out, steps) in [(1.00005, 1), (1.0002, 2)] {
        let mut f = |_: f64, u: &[f64], o: &mut [f64]| o[0] = -u[0];
        let mut j = |_: f64, _: &[f64], o: &mut [f64]| o[0] = -1.0;
        let opt = AdaptiveOptions { first_step: Some(1.0), max_step: 1.0, ..Default::default() };
        let r = integrate_rosenbrock(RosenbrockMethod::Exprb32, &mut f, &mut Jacobian::Dense(&mut j), None, 0.0, &[1.0], &[out], &opt).unwrap();
        assert_eq!(r.accepted, steps, "{out}");
        close(r.states[0][0], (-out).exp(), 1e-14, "e^-t");
    }
}

/// Values, estimates and the work of many substeps against the 40-digit model of check/values.py.
#[test]
fn krylov_substeps() {
    let mut mv = |x: &[f64], y: &mut [f64]| (0..3).for_each(|i| y[i] = (0..3).map(|j| values::A3[i + 3 * j] * x[j]).sum());
    let b: [&[f64]; 5] = [&[1.0, -2.0, 0.5], &[0.25, 3.0, 1.0], &[-1.0, 1.0, 2.0], &[4.0, 0.5, -3.0], &[2.0, 2.0, -7.0]];
    for &(tol, max_dim, want, estimate, products, substeps) in values::SUBSTEPS {
        let r = phi_action(&mut mv, 3, 0.2, &b, tol, &KrylovOptions { max_dim, ..Default::default() }, None).unwrap();
        assert_eq!((r.products, r.substeps), (products, substeps), "{tol:e}");
        close(r.error_estimate, estimate, 1e-9, "estimate");
        for (x, y) in r.value.iter().zip(want) {
            close(*x, *y, 1e-13, "value");
        }
    }
}

/// Simpson's rule in the estimate, by hand: x_0' = -x_0, x_k' = x_{k-1} - x_k from e_0. The space of dimension 8 is
/// spanned by unit vectors, [e^{sH}]_{8,1} = e^-s s^7/7!, |e^{sH}| <= 1, |A v| = sqrt 2, and Simpson's value of the integral,
/// (4 e^{-1/2}/2^7 + e^-1)/(6 7!) = 1.279e-5, is above the integral itself, 1.025e-5.
#[test]
fn simpson_part_of_the_krylov_estimate() {
    let mut mv = |x: &[f64], y: &mut [f64]| (0..12).for_each(|k| y[k] = if k > 0 { x[k - 1] } else { 0.0 } - x[k]);
    let mut b = [0.0; 12];
    b[0] = 1.0;
    let r = phi_action(&mut mv, 12, 1.0, &[&b], 1e-3, &KrylovOptions { max_dim: 8, ..Default::default() }, None).unwrap();
    assert_eq!((r.products, r.substeps), (8, 1));
    let simpson = (4.0 * (-0.5f64).exp() / 128.0 + (-1f64).exp()) / (6.0 * 5040.0);
    let allowance = 4.0 * f64::EPSILON * (1.0 + 2f64.sqrt()) * (1.0 + 1.0 / 64.0);
    close(r.error_estimate, simpson + allowance, 1e-12, "estimate");
    // x_k(1) = e^-1/k! for k < 8, then the correction term: 1 - e^-1 (1 + 1 + 1/2 + ... + 1/7!)
    let mut fact = 1.0;
    let mut sum = 0.0;
    for k in 0..8 {
        fact *= if k > 0 { k as f64 } else { 1.0 };
        sum += 1.0 / fact;
        close(r.value[k], (-1f64).exp() / fact, 1e-13, "value");
    }
    assert!((r.value[8] - (1.0 - (-1f64).exp() * sum)).abs() < 1e-15 && r.value[9] == 0.0, "{:?}", r.value);
}

/// Products with L and J, by hand. Etd1, u' = -u + 1: phi_0 u + phi_1 h N needs a space of dimension 1 + 1, so 2 a step.
/// Euler23, u' = 2, J = 0: the space of h phi_1 f + h^2 phi_2 0 closes at dimension 2, the defect takes one product, and
/// its action on a zero vector none.
#[test]
fn products_are_counted() {
    let l = Sparse { matrix: Csr::new(1, vec![0, 1], vec![0], vec![-1.0]).unwrap(), rel_tol: 1e-8, krylov: KrylovOptions::default() };
    let s = integrate(Method::Etd1, &l, &mut |_, _, o: &mut [f64]| o[0] = 1.0, 0.0, &[3.0], &[1.5], 0.5, &Options::default()).unwrap();
    assert_eq!((s.steps, s.products), (3, 6));
    close(s.states[0][0], 1.0 + 2.0 * (-1.5f64).exp(), 1e-14, "1 + 2 e^-t");
    let mut f = |_: f64, _: &[f64], o: &mut [f64]| o[0] = 2.0;
    let mut j = |_: f64, _: &[f64], _: &[f64], o: &mut [f64]| o[0] = 0.0;
    let opt = AdaptiveOptions { first_step: Some(1.0), ..Default::default() };
    let r = integrate_rosenbrock(RosenbrockMethod::Euler23, &mut f, &mut Jacobian::Action(&mut j, KrylovOptions::default()), None, 0.0, &[0.0], &[1.0], &opt).unwrap();
    assert_eq!((r.accepted, r.products, r.jacobians, r.coefficient_builds), (1, 3, 0, 0));
    close(r.states[0][0], 2.0, 1e-15, "2 t");
}
