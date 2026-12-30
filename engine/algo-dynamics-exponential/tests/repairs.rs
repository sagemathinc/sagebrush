//! Faults found by reviews: each test fails on the code before its repair. The expected values are closed formulas,
//! named at each test.
mod values;
use nu_ode_exponential::*;
use std::f64::consts::PI;

const ROSENBROCK: [RosenbrockMethod; 3] = [RosenbrockMethod::Euler23, RosenbrockMethod::Exprb32, RosenbrockMethod::Exprb43];

/// u' = -u + sin s + cos s, s = t - t0, u(t0) = 0, has the solution sin s. Calls outside `range` of s give NaN.
fn shifted(m: RosenbrockMethod, t0: f64, end: f64, tol: f64, first_step: Option<f64>, max_step: f64, with_ft: bool, range: (f64, f64)) -> Result<(f64, AdaptiveSolution), Error> {
    let mut f = |t: f64, u: &[f64], o: &mut [f64]| {
        let s = t - t0;
        o[0] = if s < range.0 || s > range.1 { f64::NAN } else { -u[0] + s.sin() + s.cos() };
    };
    let mut j = |_: f64, _: &[f64], o: &mut [f64]| o[0] = -1.0;
    let mut g = |t: f64, _: &[f64], o: &mut [f64]| o[0] = (t - t0).cos() - (t - t0).sin();
    let opt = AdaptiveOptions { rtol: tol, atol: vec![tol], first_step, max_step, ..Default::default() };
    let r = integrate_rosenbrock(m, &mut f, &mut Jacobian::Dense(&mut j), if with_ft { Some(&mut g) } else { None }, t0, &[0.0], &[t0 + end], &opt)?;
    Ok(((r.states[0][0] - end.sin()).abs(), r))
}

/// The step of the difference for df/dt depends on h, not on |t|; f is called in [t0, last output] only.
#[test]
fn differenced_time_derivative_far_from_zero() {
    for t0 in [0.0, 1e5, 2459000.0, -1e6] {
        for m in ROSENBROCK {
            let (a, x) = shifted(m, t0, 10.0, 1e-6, Some(1e-3), f64::INFINITY, true, (0.0, 10.0)).unwrap();
            let (b, y) = shifted(m, t0, 10.0, 1e-6, Some(1e-3), f64::INFINITY, false, (0.0, 10.0)).unwrap();
            assert!(a < 3e-5 && b < 1.01 * a + 1e-9, "{m:?} {t0}: {a:e} with ft, {b:e} without");
            assert!(x.accepted.abs_diff(y.accepted) <= 2, "{m:?} {t0}: {} and {} steps", x.accepted, y.accepted);
        }
    }
}

/// The order in h stays 2, 3, 4 without `ft` at t0 = 1e5.
#[test]
fn orders_without_ft_at_large_t0() {
    for (m, p) in ROSENBROCK.into_iter().zip([2.0, 3.0, 4.0]) {
        let e = [1.0 / 8.0, 1.0 / 32.0].map(|h| shifted(m, 1e5, 1.0, 0.9, Some(h), h, false, (0.0, 1.0)).unwrap());
        assert_eq!((e[0].1.accepted, e[1].1.accepted), (8, 32));
        let q = (e[0].0 / e[1].0).log2() / 2.0;
        assert!((q - p).abs() < 0.25, "{m:?}: order {q}, errors {:e} {:e}", e[0].0, e[1].0);
    }
}

/// A Unix time as t0: the automatic (or a given) first step below the resolution of t is raised, not refused.
#[test]
fn first_step_below_the_resolution_of_t() {
    for m in ROSENBROCK {
        for (ft, first) in [(true, None), (false, None), (true, Some(1e-9))] {
            let e = shifted(m, 1.7e9, 10.0, 1e-6, first, f64::INFINITY, ft, (0.0, 10.0)).unwrap().0;
            assert!(e < 3e-5, "{m:?} {ft} {first:?}: {e:e}");
        }
    }
}

/// A step of two units in the last place of t still has room for the difference: u' = t - t0 gives h^2/2 exactly.
#[test]
fn differenced_time_derivative_in_the_shortest_step() {
    let (t0, h) = (2f64.powi(30), 2f64.powi(-21));
    let mut f = |t: f64, _: &[f64], o: &mut [f64]| o[0] = t - t0;
    let mut j = |_: f64, _: &[f64], o: &mut [f64]| o[0] = 0.0;
    let r = integrate_rosenbrock(RosenbrockMethod::Euler23, &mut f, &mut Jacobian::Dense(&mut j), None, t0, &[0.0], &[t0 + h], &AdaptiveOptions::default()).unwrap();
    assert_eq!((r.states[0][0], r.accepted), (0.5 * h * h, 1));
}

/// Swift-Hohenberg, u_t = r u - (1 + Lap)^2 u - u^3. With the modes |m| <= 3 of a period 4 pi the rolls that remain
/// are one mode, a cos(x + c) with r a = (3/4) a^3 (cos^3 = (3 cos + cos 3)/4, and cos 3x is a removed mode).
#[test]
fn two_dimensional_real_fields_stay_real() {
    let r = 0.9;
    let g = Grid::plane(16, 16, 4.0 * PI, 4.0 * PI);
    let l = |_: usize, k: f64, l: f64| c64(r - (1.0 - k * k - l * l).powi(2), 0.0);
    let n = |_: f64, u: &[Vec<f64>], o: &mut [Vec<f64>]| o[0].iter_mut().zip(&u[0]).for_each(|(o, u)| *o = -u * u * u);
    let p = Spectral::new(g, &[Field::Real], &l, &|_, _, _| c64(1.0, 0.0), Some(3), Dealias::Full, Box::new(n)).unwrap();
    let a = (4.0 * r / 3.0f64).sqrt();
    for m in [Method::CoxMatthews4, Method::Sbdf2, Method::Ark436] {
        for swap in [false, true] {
            let u0 = g.sample(|x, y| {
                let (x, y) = if swap { (y, x) } else { (x, y) };
                0.1 * x.cos() + 0.05 * (x + 0.5 * y).cos() + 0.03 * (0.5 * x - y).sin()
            });
            // 200.05 also takes a cut step
            let s = p.solve(m, &[u0], 0.0, &[200.05, 220.0], 0.1, &Options::default()).unwrap();
            for c in &s.run.states {
                let (w, i) = (9, if swap { 2 * 9 } else { 2 });
                assert!((2.0 * c[i].abs() - a).abs() < 1e-9, "{m:?} {swap}: amplitude {} instead of {a}", 2.0 * c[i].abs());
                // c(m, -m') = conj c(m, m') to the bit for m = 0 and nx/2
                for x in [0, 8] {
                    for y in 0..16 {
                        assert_eq!(c[x + w * y], c[x + w * ((16 - y) % 16)].conj());
                    }
                }
            }
        }
    }
}

/// The same symmetry to the bit in both columns that hold c(k) and c(-k), with every mode kept.
#[test]
fn stored_twice_is_equal_to_the_bit() {
    let g = Grid::plane(8, 16, 1.0, 1.0);
    let n = |_: f64, u: &[Vec<f64>], o: &mut [Vec<f64>]| o[0].iter_mut().zip(&u[0]).for_each(|(o, u)| *o = u * u);
    let p = Spectral::new(g, &[Field::Real, Field::Real], &|_, k, _| c64(0.5, k), &|_, _, _| c64(1.0, 0.0), Some(2), Dealias::Off, Box::new(n)).unwrap();
    let u0 = g.sample(|x, y| (17.0 * x * x + 5.0 * y).sin() + (3.0 * x * y).cos());
    for out in [0.3, 0.25] {
        let s = p.solve(Method::Krogstad4, &[u0.clone(), u0.clone()], 0.0, &[0.0, out], 0.1, &Options::default()).unwrap();
        for c in s.run.states.iter().flat_map(|c| c.chunks(5 * 16)) {
            for x in [0, 4] {
                for y in 0..16 {
                    assert_eq!(c[x + 5 * y], c[x + 5 * ((16 - y) % 16)].conj(), "{x} {y}");
                }
            }
        }
    }
}

/// The conservative chain of 12 cells of check/values.py with conductance k on two links.
fn chain(k: f64) -> Csr {
    let n = 12;
    let g = |i: usize| if i == 2 || i == 7 { k } else { 1.0 };
    let (mut start, mut col, mut val) = (vec![0], vec![], vec![]);
    for i in 0..n {
        let (a, b) = (if i > 0 { g(i - 1) } else { 0.0 }, if i + 1 < n { g(i) } else { 0.0 });
        for (j, v) in [(i.wrapping_sub(1), a), (i, -a - b), (i + 1, b)] {
            if j < n {
                col.push(j);
                val.push(v);
            }
        }
        start.push(col.len());
    }
    Csr::new(n, start, col, val).unwrap()
}

fn chain_start() -> Vec<f64> {
    (0..12).map(|i| if i % 2 == 0 { 1.0 } else { -1.0 } * (i + 1) as f64).collect()
}

/// Where rounding in the products may exceed the tolerance, the fixed-step methods refuse.
#[test]
fn krylov_tolerance_is_met_or_refused() {
    let run = |k: f64, rel_tol: f64| {
        let l = Sparse { matrix: chain(k), rel_tol, krylov: KrylovOptions { max_dim: 8, ..Default::default() } };
        integrate(Method::Krogstad4, &l, &mut |_, _, o: &mut [f64]| o.fill(0.0), 0.0, &chain_start(), &[2.0], 1.0, &Options::default())
    };
    for k in [1e10, 1e12, 1e14] {
        assert_eq!(run(k, 1e-8).unwrap_err(), Error::Krylov, "{k:e}");
    }
    // 40-digit values of check/values.py
    for tol in [1e-4, 1e-8] {
        let e = run(1e4, tol).unwrap().states[0].iter().zip(values::CHAIN_E4).map(|(x, y)| (x - y).powi(2)).sum::<f64>().sqrt();
        assert!(e < 2.0 * tol * chain_start().iter().map(|x| x * x).sum::<f64>().sqrt(), "{tol:e}: {e:e}");
    }
    assert!(run(1e10, 1e-3).is_ok());
}

/// The adaptive methods shorten the step instead: with h = 1 rounding in the Krylov path made errors above 1 here.
#[test]
fn adaptive_krylov_steps_meet_their_tolerance() {
    for (k, want) in [(1e4, values::CHAIN_E4), (1e8, values::CHAIN_E8)] {
        let l = chain(k);
        for m in [RosenbrockMethod::Exprb32, RosenbrockMethod::Exprb43] {
            let mut f = |_: f64, u: &[f64], o: &mut [f64]| l.mul(u, o);
            let mut jv = |_: f64, _: &[f64], d: &[f64], o: &mut [f64]| l.mul(d, o);
            let opt = AdaptiveOptions { rtol: 1e-8, atol: vec![1e-8], first_step: Some(1.0), max_step: 1.0, ..Default::default() };
            let r = integrate_rosenbrock(m, &mut f, &mut Jacobian::Action(&mut jv, KrylovOptions::default()), None, 0.0, &chain_start(), &[2.0], &opt).unwrap();
            let e = r.states[0].iter().zip(want).map(|(x, y)| (x - y).abs()).fold(0.0, f64::max);
            assert!(e < 1e-9 && r.rejected > 0, "{m:?} {k:e}: {e:e}");
        }
    }
}

/// Finite coefficients whose values overflow: an error, not NaN.
#[test]
fn values_that_overflow_are_refused() {
    let g = Grid::line(16, 0.0, 2.0 * PI);
    let p = Spectral::new(g, &[Field::Real], &|_, _, _| c64(709.0, 0.0), &|_, _, _| C64::default(), Some(1), Dealias::Off, Box::new(|_, _, o| o[0].fill(0.0))).unwrap();
    let u0 = g.sample(|x, _| 2.0 * (x.cos() + (2.0 * x).cos() + (3.0 * x).cos()));
    assert_eq!(p.solve(Method::Etd1, &[u0], 0.0, &[1.0], 1.0, &Options::default()).err(), Some(Error::Overflow));
    assert_eq!(p.values(&[c64(1e308, 0.0); 9]), Err(Error::Overflow));
    assert_eq!(p.coefficients(&[vec![1e308; 16]]), Err(Error::Overflow));
    assert!(matches!(p.coefficients(&[vec![f64::NAN; 16]]), Err(Error::BadInput(_))));
}

/// All five values are finite up to Re z = 709.78 (60-digit values of mpmath), and beside the largest |z|.
#[test]
fn phi_near_the_largest_numbers() {
    let p = phi(c64(709.5, 0.0)).unwrap();
    let e = 709.5f64.exp();
    for k in 0..5 {
        let want = e / 709.5f64.powi(k as i32);
        assert!((p[k].re / want - 1.0).abs() < 1e-14 && p[k].im == 0.0, "{k} {:?}", p[k]);
    }
    assert!(phi(c64(709.7, 3.0)).is_ok() && phi(c64(709.7, 0.8)).is_ok());
    // phi_1 = -1/z, phi_2 = -(1 + 1/z)/z here: 1/(1 - i) = (1 + i)/2
    let p = phi(c64(-1e308, 1e308)).unwrap();
    for q in &p[1..3] {
        assert!((q.re / 5e-309 - 1.0).abs() < 1e-14 && (q.im / 5e-309 - 1.0).abs() < 1e-14, "{q:?}");
    }
    // quotients whose parts would overflow on the way
    assert_eq!(c64(1.5e308, 1.5e308).div(c64(2.0, 2.0)), c64(7.5e307, 0.0));
    assert_eq!(c64(1.5e308, 0.0).div(c64(1.5e308, 1.5e308)), c64(0.5, -0.5));
}

/// h^2 = infinity in the first trial step is an overflow, that is, a rejected step.
#[test]
fn a_huge_first_step_is_cut_not_refused() {
    let mut f = |_: f64, u: &[f64], o: &mut [f64]| o[0] = -u[0];
    let mut j = |_: f64, _: &[f64], d: &[f64], o: &mut [f64]| o[0] = -d[0];
    let opt = AdaptiveOptions { first_step: Some(1e200), max_steps: 2000, ..Default::default() };
    let r = integrate_rosenbrock(RosenbrockMethod::Exprb32, &mut f, &mut Jacobian::Action(&mut j, KrylovOptions::default()), None, 0.0, &[1.0], &[1e200], &opt);
    assert!(!matches!(r, Err(Error::BadInput(_))), "{r:?}");
}

// ---- round 2

const EXPONENTIAL: [Method; 6] = [Method::Etd1, Method::EtdRk2, Method::CoxMatthews4, Method::Krogstad4, Method::HochbruckOstermann5, Method::Lawson4];

/// c times the second differences with zero boundary values, as rows and as a matrix.
fn heat(n: usize, c: f64) -> (Csr, Matrix) {
    let (mut start, mut col, mut val) = (vec![0], vec![], vec![]);
    for i in 0..n {
        for (j, v) in [(i.wrapping_sub(1), c), (i, -2.0 * c), (i + 1, c)] {
            if j < n {
                col.push(j);
                val.push(v);
            }
        }
        start.push(col.len());
    }
    let dense = Matrix::from_fn(n, |i, j| if i == j { -2.0 * c } else if i.abs_diff(j) == 1 { c } else { 0.0 }).unwrap();
    (Csr::new(n, start, col, val).unwrap(), dense)
}

fn sparse(matrix: Csr, rel_tol: f64) -> Sparse {
    Sparse { matrix, rel_tol, krylov: KrylovOptions::default() }
}

/// u0 = 0 and N(0, u0) = 0: the tolerance of an action is relative to zero vectors.
#[test]
fn sparse_starts_from_rest() {
    let (s, d) = heat(9, 100.0);
    let s = sparse(s, 1e-8);
    for m in EXPONENTIAL {
        let mut source = |t: f64, _: &[f64], o: &mut [f64]| o.fill(t.sin());
        let a = integrate(m, &s, &mut source, 0.0, &[0.0; 9], &[1.0], 0.1, &Options::default()).unwrap().states;
        let b = integrate(m, &d, &mut source, 0.0, &[0.0; 9], &[1.0], 0.1, &Options::default()).unwrap().states;
        for (x, y) in a[0].iter().zip(&b[0]) {
            assert!((x - y).abs() < 1e-8, "{m:?}: {x} {y}");
        }
        if m == Method::CoxMatthews4 {
            // the number of the review that found this
            assert!((a[0][4] - 9.7045979644e-2).abs() < 1e-9, "{}", a[0][4]);
        }
        let mut cubic = |_: f64, u: &[f64], o: &mut [f64]| o.iter_mut().zip(u).for_each(|(o, u)| *o = u - u * u * u);
        let r = integrate(m, &s, &mut cubic, 0.0, &[0.0; 9], &[1.0], 0.1, &Options::default()).unwrap();
        assert_eq!((r.states[0].as_slice(), r.products), (&[0.0; 9][..], 0));
        // the product of rel_tol and the size underflows
        let r = integrate(m, &s, &mut cubic, 0.0, &[1e-320; 9], &[1.0], 0.1, &Options::default()).unwrap();
        assert!(r.states[0].iter().all(|x| x.abs() <= 1e-319), "{r:?}");
    }
}

/// The same for the tolerance of the adaptive integrator's actions: atol so small or so large that it leaves the numbers.
#[test]
fn extreme_absolute_tolerances() {
    let mut f = |_: f64, u: &[f64], o: &mut [f64]| o.iter_mut().zip(u).for_each(|(o, u)| *o = -u);
    let mut j = |_: f64, _: &[f64], d: &[f64], o: &mut [f64]| o.iter_mut().zip(d).for_each(|(o, d)| *o = -d);
    // 0.02 sqrt(n) atol is 0 for the first and infinite for the second
    for (atol, u0, n) in [(5e-324, 0.0, 1), (1.7e308, 1.0, 3000)] {
        let opt = AdaptiveOptions { atol: vec![atol], first_step: Some(1.0), ..Default::default() };
        let r = integrate_rosenbrock(RosenbrockMethod::Exprb32, &mut f, &mut Jacobian::Action(&mut j, KrylovOptions::default()), None, 0.0, &vec![u0; n], &[1.0], &opt).unwrap();
        assert!(r.states[0].iter().all(|x| (x - u0 * (-1.0f64).exp()).abs() < 1e-14));
    }
}

/// x' = -x + a y, y' = -2 y from (1, 1): x(1) = e^-1 + a (e^-1 - e^-2). Rounding of order eps a in the projected matrix
/// is amplified by |e^{sA}|, about a/4 on either side: where that may exceed the tolerance the answer is `Krylov`.
#[test]
fn sparse_refuses_what_rounding_spoils() {
    let run = |a: f64, tol: f64, h: f64| {
        let m = Csr::new(2, vec![0, 2, 3], vec![0, 1, 1], vec![-1.0, a, -2.0]).unwrap();
        let want = (-1f64).exp() + a * ((-1f64).exp() - (-2f64).exp());
        integrate(Method::Krogstad4, &sparse(m, tol), &mut |_, _, o: &mut [f64]| o.fill(0.0), 0.0, &[1.0, 1.0], &[1.0], h, &Options::default()).map(|s| (s.states[0][0] / want - 1.0).abs())
    };
    for (a, tol) in [(1e5, 1e-8), (1e6, 1e-8), (1e7, 1e-8), (1e8, 1e-8), (1e8, 1e-4)] {
        for h in [1.0, 0.1] {
            assert_eq!(run(a, tol, h), Err(Error::Krylov), "{a:e} {tol:e} {h}");
        }
    }
    // and nothing is refused where the coupling is moderate
    for h in [1.0, 0.1] {
        let e = run(100.0, 1e-8, h).unwrap();
        assert!(e < 1e-8, "{e:e}");
    }
}

/// The estimate of `phi_action` covers what growth inside a substep makes of truncation and rounding.
#[test]
fn krylov_estimate_sees_growth() {
    // [[-1, a], [0, -2]]: e^{tau A} (1, 1) in closed form
    for (a, tau) in [(1e2, 1.0), (1e4, 1.0), (1e6, 1.0), (1e6, 30.0), (1e7, 1.0), (1e8, 0.1)] {
        let mut mv = |x: &[f64], y: &mut [f64]| {
            y[0] = -x[0] + a * x[1];
            y[1] = -2.0 * x[1];
        };
        let (p, q) = ((-tau as f64).exp(), (-2.0 * tau as f64).exp());
        match phi_action(&mut mv, 2, tau, &[&[1.0, 1.0]], 1e-8, &KrylovOptions::default(), None) {
            Ok(r) => {
                let e = (r.value[0] - p - a * (p - q)).hypot(r.value[1] - q);
                assert!(e <= r.error_estimate, "{a:e} {tau}: error {e:e}, estimate {:e}", r.error_estimate);
            }
            Err(e) => assert!(matches!(e, Error::Overflow), "{e:?}"),
        }
    }
    // allowances by hand: 4 eps |b| (1 + |A|) times the growth g = 1 for decay, e for A = 1, and 1 + g/64
    for (a, growth) in [(-2.0f64, 1.0), (1.0, 1f64.exp())] {
        let r = phi_action(&mut |x: &[f64], y: &mut [f64]| y[0] = a * x[0], 1, 1.0, &[&[3.0]], 1.0, &KrylovOptions::default(), None).unwrap();
        let want = 4.0 * f64::EPSILON * 3.0 * (1.0 + a.abs()) * growth * (1.0 + growth / 64.0);
        assert!((r.error_estimate / want - 1.0).abs() < 1e-12, "{a}: {:e} instead of {want:e}", r.error_estimate);
    }
}

/// Two unknowns, x' = a y, y' = 0 from (0, 1): in the space e^{sH} is [[1, 0], [s a, 1]] with the 2-norm
/// (s a + sqrt(s^2 a^2 + 4))/2, and |A v| = a. The whole allowance by its formula in SPEC.md.
#[test]
fn krylov_allowance_by_its_formula() {
    for a in [3.0f64, 100.0, 1e4] {
        let mut mv = |x: &[f64], y: &mut [f64]| y.copy_from_slice(&[a * x[1], 0.0]);
        let r = phi_action(&mut mv, 2, 1.0, &[&[0.0, 1.0]], 1e3, &KrylovOptions::default(), None).unwrap();
        assert_eq!((r.products, r.substeps), (2, 1));
        assert!((r.value[0] / a - 1.0).abs() < 1e-13 && r.value[1] == 1.0);
        let norm = |c: f64| 0.5 * (c + (c * c + 4.0).sqrt());
        let twice = (norm(0.5 * a) * (1.0 + 0.25 * a * a).sqrt()).max(norm(a));
        let want = 4.0 * f64::EPSILON * (1.0 + a) * twice * (1.0 + norm(a) / 64.0);
        assert!((r.error_estimate / want - 1.0).abs() < 1e-6, "{a}: {:e} instead of {want:e}", r.error_estimate);
    }
}

/// Truncation instead of rounding: 40 cells in a row, u_i' = -u_i + 20 u_{i+1}, whose exponential is
/// e^{-s} (20 s)^k/k! on diagonal k.
#[test]
fn krylov_truncation_estimate_sees_growth() {
    let n = 40;
    let mut mv = |x: &[f64], y: &mut [f64]| (0..n).for_each(|i| y[i] = -x[i] + if i + 1 < n { 20.0 * x[i + 1] } else { 0.0 });
    let b: Vec<f64> = (0..n).map(|i| if i % 3 == 0 { 1.0 } else { -0.5 }).collect();
    for tau in [0.1f64, 0.2, 0.5] {
        for tol in [1e-1, 1e-3, 1e-6] {
            let r = phi_action(&mut mv, n, tau, &[&b], tol, &KrylovOptions { max_dim: 12, ..Default::default() }, None).unwrap();
            let mut e = 0.0;
            for i in 0..n {
                let (mut s, mut c) = (0.0, (-tau).exp());
                for k in 0..n - i {
                    s += c * b[i + k];
                    c *= 20.0 * tau / (k + 1) as f64;
                }
                e += (s - r.value[i]).powi(2);
            }
            let e = e.sqrt();
            assert!(r.error_estimate <= tol, "{tau} {tol:e}: {r:?}");
            // from tau = 0.5 on there are 5 to 10 substeps, and the estimate misses the growth from one to the next
            assert!(e <= if tau < 0.5 { 1.0 } else { 4.0 } * r.error_estimate, "{tau} {tol:e}: {e:e} {:e}", r.error_estimate);
        }
    }
}

/// u_t = u_xx - u^3 decays to 1e-129 and further to 0: N is subnormal on the way.
#[test]
fn sparse_follows_a_decay_to_zero() {
    let n = 20;
    let (s, d) = heat(n, 441.0);
    let s = sparse(s, 1e-6);
    let u0: Vec<f64> = (1..=n).map(|i| (PI * i as f64 / 21.0).sin()).collect();
    let mut cubic = |_: f64, u: &[f64], o: &mut [f64]| o.iter_mut().zip(u).for_each(|(o, u)| *o = -u * u * u);
    for m in EXPONENTIAL {
        let a = integrate(m, &s, &mut cubic, 0.0, &u0, &[30.0, 80.0], 0.05, &Options::default()).unwrap().states;
        let b = integrate(m, &d, &mut cubic, 0.0, &u0, &[30.0], 0.05, &Options::default()).unwrap().states;
        let max = |u: &[f64]| u.iter().fold(0.0f64, |m, x| m.max(x.abs()));
        let (x, y) = (max(&a[0]), max(&b[0]));
        assert!(y > 1e-130 && y < 1e-128 && (x / y - 1.0).abs() < 1e-3, "{m:?}: {x:e} {y:e}");
        assert!(max(&a[1]) < 1e-300, "{m:?}: {:e}", max(&a[1]));
    }
}

/// `phi_action` with vectors of any size: phi_0(A) b_0 + phi_1(A) b_1 for A = diag(-1, -2) by the closed formulas.
#[test]
fn krylov_scales_with_its_vectors() {
    let mut mv = |x: &[f64], y: &mut [f64]| {
        y[0] = -x[0];
        y[1] = -2.0 * x[1];
    };
    let e = |l: f64| (l.exp(), l.exp_m1() / l);
    for (p, q) in [(5e-324f64, 5e-324f64), (1e-105, 1e-310), (1e-105, 1e-320), (1e-107, 0.0), (1.0, 5e-324), (0.0, 1e-315), (1e-310, 1e-3), (1e307, 1e307), (1e300, 1e-300), (1e-200, 1e200)] {
        let size: f64 = p.max(q);
        let r = phi_action(&mut mv, 2, 1.0, &[&[p, p], &[q, q]], (1e-10 * size).max(f64::MIN_POSITIVE), &KrylovOptions::default(), None).unwrap();
        for i in 0..2 {
            let (a, b) = e(-1.0 - i as f64);
            let want = a * p + b * q;
            assert!((r.value[i] - want).abs() <= 1e-14 * size + 1e-323, "{p:e} {q:e}: {:e} instead of {want:e}", r.value[i]);
        }
        assert!(r.error_estimate <= 1e-13 * size + 1e-323, "{p:e} {q:e}: estimate {:e}", r.error_estimate);
    }
}

/// An output 1e-320 after the start: h N is subnormal beside u, and so is h L.
#[test]
fn sparse_takes_a_subnormal_step() {
    let a = vec![1.0, 0.9288742345378915, -6.634524058555741e-298, 0.26532199070659424];
    let l = sparse(Csr::new(2, vec![0, 2, 4], vec![0, 1, 0, 1], a).unwrap(), 1e-6);
    let u = [-0.25252120431902125, 0.16558513406956532];
    for m in EXPONENTIAL {
        let s = integrate(m, &l, &mut |_, _, o: &mut [f64]| o.fill(0.752354934758594), 0.0, &u, &[1e-320], 0.97, &Options::default()).unwrap();
        assert!((s.states[0][0] - u[0]).abs() < 1e-15 && (s.states[0][1] - u[1]).abs() < 1e-15, "{m:?} {s:?}");
    }
}

/// Scaling the vectors and the tolerance by a power of two scales the result and the estimate, with the same work; and
/// vectors b_1.. of zeros cost nothing (12 products span the space of 12 unknowns, not 13).
#[test]
fn krylov_work_does_not_depend_on_the_size() {
    let l = heat(12, 40.0).0;
    let mut mv = |x: &[f64], y: &mut [f64]| l.mul(x, y);
    let b: Vec<f64> = (0..12).map(|i| 1.0 + (i * i) as f64).collect();
    let mut run = |k: i32, dim: usize, second: f64| {
        let s = 2f64.powi(k);
        let (p, q): (Vec<f64>, Vec<f64>) = b.iter().map(|x| (x * s, second * s)).unzip();
        phi_action(&mut mv, 12, 1.0, &[&p, &q], 1e-6 * s, &KrylovOptions { max_dim: dim, ..Default::default() }, None).unwrap()
    };
    let one = run(0, 5, 1.0);
    assert!(one.error_estimate <= 1e-6 && one.substeps > 1);
    for k in [-900, 900] {
        let r = run(k, 5, 1.0);
        assert_eq!((r.products, r.substeps), (one.products, one.substeps));
        assert!((r.error_estimate / 2f64.powi(k) / one.error_estimate - 1.0).abs() < 1e-9);
        for (x, y) in r.value.iter().zip(&one.value) {
            assert!((x / 2f64.powi(k) - y).abs() < 1e-12);
        }
    }
    assert_eq!((run(0, 30, 0.0).products, run(0, 30, 1.0).products), (12, 13));
}

/// A product that overflows inside an action: the time in the error is that of the step.
#[test]
fn non_finite_products_name_the_step() {
    let m = Csr::new(1, vec![0, 2], vec![0, 0], vec![1e308, 1e308]).unwrap();
    let mut n = |t: f64, _: &[f64], o: &mut [f64]| o[0] = if t < 7.9 { 0.0 } else { 1.0 };
    let r = integrate(Method::Etd1, &sparse(m, 1e-8), &mut n, 7.0, &[0.0], &[9.0], 0.5, &Options::default());
    assert_eq!(r.unwrap_err(), Error::NonFinite { t: 8.0 });
}

/// n + p beyond the largest integer.
#[test]
fn sizes_are_added_with_care() {
    let none: [&[f64]; 5] = [&[]; 5];
    for (n, k) in [(usize::MAX, 2), (usize::MAX - 1, 3), (usize::MAX - 3, 5), (usize::MAX, 1)] {
        let r = phi_action(&mut |_, _| (), n, 1.0, &none[..k], 1.0, &KrylovOptions::default(), None);
        assert_eq!(r.unwrap_err(), Error::TooLarge, "{n} {k}");
    }
}

// ---- round 4

/// One row with one term coef 1, phi_k at `c`, for stage `j`.
fn one_term(j: usize, k: usize) -> ExpTableau {
    ExpTableau { rows: vec![Row { c: Node::One, a: vec![(j, vec![Term { coef: 1.0, k, c: Node::One }])] }] }
}

/// `weights` and `combine` of one linear part of order 2 with a table, a row, stages and lengths that don't fit: always `BadInput`.
fn refuses_what_does_not_fit<L: LinearPart<f64>>(l: &L, other: Option<&L>, what: &str) {
    let bad = |r: Result<u64, Error>, case: &str| assert!(matches!(r, Err(Error::BadInput(_))), "{what}, {case}: {r:?}");
    let (u, n) = ([1.0, 1.0], vec![vec![1.0, 1.0]]);
    bad(l.weights(&one_term(0, 5), 0.1, None).map(|_| 0), "phi_5");
    let good = one_term(0, 4);
    let w = l.weights(&good, 0.1, None).unwrap();
    let mut out = [0.0; 2];
    assert!(l.combine(&w, &good, 0, 0.1, &u, &n, &mut out, None).is_ok(), "{what}");
    // e^z + h phi_4(z), z = h l = -0.1, phi_4 = 1/24 - 0.1/120 + 0.01/720 - ...
    assert!((out[0] - 0.908_922_120_662_199_4).abs() < 1e-12, "{what}: {out:?}");
    bad(l.combine(&w, &good, 9, 0.1, &u, &n, &mut out, None), "row 9");
    bad(l.combine(&w, &good, 0, 0.1, &u, &[], &mut out, None), "no stage");
    bad(l.combine(&w, &good, 0, 0.1, &u, &[vec![1.0]], &mut out, None), "short stage");
    bad(l.combine(&w, &good, 0, 0.1, &u[..1], &n, &mut out, None), "short u");
    bad(l.combine(&w, &good, 0, 0.1, &u, &n, &mut out[..1], None), "short out");
    // the weights belong to `good`; the table handed to combine is another one
    bad(l.combine(&w, &one_term(0, 5), 0, 0.1, &u, &n, &mut out, None), "phi_5 in combine");
    bad(l.combine(&w, &one_term(1, 4), 0, 0.1, &u, &n, &mut out, None), "stage 1 of 1");
    if let Some(o) = other {
        let two = vec![vec![1.0, 1.0]; 2];
        bad(l.combine(&w, &one_term(1, 4), 0, 0.1, &u, &two, &mut out, None), "weights of another table");
        bad(o.combine(&w, &good, 0, 0.1, &[1.0; 3], &[vec![1.0; 3]], &mut [0.0; 3], None), "weights of another order");
    }
}

/// Tables built by the caller reach `weights` and `combine`: wrong ones are refused (they were a panic).
#[test]
fn foreign_tables_are_refused() {
    let d = |n: usize| Diagonal::new(vec![-1.0; n]).unwrap();
    let m = |n: usize| Matrix::from_fn(n, |i, j| if i == j { -1.0 } else { 0.0 }).unwrap();
    let s = sparse(Csr::new(2, vec![0, 1, 2], vec![0, 1], vec![-1.0; 2]).unwrap(), 1e-8);
    refuses_what_does_not_fit(&d(2), Some(&d(3)), "Diagonal");
    refuses_what_does_not_fit(&m(2), Some(&m(3)), "Matrix");
    refuses_what_does_not_fit(&s, None, "Sparse");
    refuses_what_does_not_fit(&WithSolver { linear: d(2), solver: |_: f64, _: &mut [f64]| true }, None, "WithSolver");
}

/// `solve` and `apply` with a length that isn't the order of L.
#[test]
fn solve_and_apply_check_lengths() {
    let d = Diagonal::new(vec![-1.0, -2.0]).unwrap();
    let m = Matrix::new(2, vec![-1.0, 0.0, 0.0, -2.0]).unwrap();
    let m3 = Matrix::from_fn(3, |i, j| if i == j { -1.0 } else { 0.0 }).unwrap();
    let c = Csr::new(2, vec![0, 1, 2], vec![0, 1], vec![-1.0, -2.0]).unwrap();
    let s = WithSolver { linear: sparse(c.clone(), 1e-8), solver: |_: f64, _: &mut [f64]| true };
    let (fd, fm) = (d.factor(0.5, None).unwrap(), m.factor(0.5, None).unwrap());
    let mut x = [3.0, 4.0];
    m.solve(&fm, &mut x).unwrap();
    assert_eq!(x, [2.0, 2.0]);
    for len in [1usize, 3] {
        let mut b = vec![1.0; len];
        for r in [d.solve(&fd, &mut b), m.solve(&fm, &mut b), s.solve(&0.5, &mut b)] {
            assert!(matches!(r, Err(Error::BadInput(_))), "{len}: {r:?}");
        }
        for (u, o) in [(2, len), (len, 2)] {
            let (u, o) = (vec![1.0; u], vec![0.0; o]);
            let run = |f: &dyn Fn(&[f64], &mut [f64])| {
                let mut o = o.clone();
                f(&u, &mut o);
                assert!(o.iter().all(|v| v.is_nan()), "{len}: {o:?}");
            };
            run(&|u, o| d.apply(u, o));
            run(&|u, o| m.apply(u, o));
            run(&|u, o| s.apply(u, o));
            run(&|u, o| c.mul(u, o));
        }
    }
    // factors of another order
    assert!(matches!(m3.solve(&fm, &mut [1.0; 3]), Err(Error::BadInput(_))));
    let d3 = Diagonal::new(vec![-1.0; 3]).unwrap();
    for len in [2, 3] {
        assert!(matches!(d3.solve(&fd, &mut vec![1.0; len]), Err(Error::BadInput(_))));
    }
}
