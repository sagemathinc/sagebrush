//! Orders, known solutions, conservation, and every error value.
mod values;
use nu_ode_exponential::*;
use std::cell::Cell;
use std::f64::consts::PI;

fn opt() -> Options<'static> {
    Options::default()
}
fn max_diff(a: &[f64], b: &[f64]) -> f64 {
    a.iter().zip(b).fold(0.0, |m, (x, y)| m.max((x - y).abs()))
}

#[test]
fn tables_satisfy_their_order_conditions() {
    // sums of the exponential weights at z = 0: b(0) is a classical method of the stated order
    let f = [1.0, 1.0, 0.5, 1.0 / 6.0, 1.0 / 24.0];
    for m in Method::ALL {
        let Some(t) = m.tableau() else { continue };
        let s = t.rows.len();
        let at0 = |r: &Row| {
            let mut a = vec![0.0; s];
            for (j, l) in &r.a {
                a[*j] = l.iter().map(|x| x.coef * f[x.k]).sum();
            }
            a
        };
        let a: Vec<Vec<f64>> = std::iter::once(vec![0.0; s]).chain(t.rows.iter().map(at0)).collect();
        let c: Vec<f64> = a.iter().map(|r| r.iter().sum()).collect();
        let b = &a[s];
        let dot = |x: &[f64], y: &[f64]| x.iter().zip(y).map(|(p, q)| p * q).sum::<f64>();
        let ac: Vec<f64> = a.iter().map(|r| dot(r, &c)).collect();
        let mut d = vec![(1.0, c[s])];
        if m.order() > 1 {
            d.push((0.5, dot(b, &c)));
        }
        if m.order() > 3 {
            let ac2: Vec<f64> = a.iter().map(|r| dot(r, &c.iter().map(|x| x * x).collect::<Vec<_>>())).collect();
            let aac: Vec<f64> = a.iter().map(|r| dot(r, &ac)).collect();
            let g = |h: &dyn Fn(usize) -> f64| (0..s).map(|i| b[i] * h(i)).sum::<f64>();
            d.extend([(1.0 / 3.0, g(&|i| c[i] * c[i])), (1.0 / 6.0, g(&|i| ac[i])), (0.25, g(&|i| c[i].powi(3))), (0.125, g(&|i| c[i] * ac[i])), (1.0 / 12.0, g(&|i| ac2[i])), (1.0 / 24.0, g(&|i| aac[i]))]);
        }
        for (want, got) in d {
            assert!((want - got).abs() < 1e-15, "{m:?}: {got} instead of {want}");
        }
        for (r, ci) in t.rows.iter().zip(&c[1..]) {
            assert!((r.c.value() - ci).abs() < 1e-15);
        }
    }
    assert!(Method::Sbdf2.tableau().is_none() && sbdf(1).is_none() && sbdf(5).is_none());
}

#[test]
fn constant_n_is_integrated_exactly_except_by_lawson() {
    // u' = -1000 u + 5: u = 0.005 + (u0 - 0.005) e^{-1000 t}
    let l = Diagonal::new(vec![-1000.0, 0.0, 2.0]).unwrap();
    for h in [1e-3, 0.3, 1.0] {
        for m in Method::ALL {
            let Some(_) = m.tableau() else { continue };
            let mut n = |_: f64, _: &[f64], o: &mut [f64]| o.fill(5.0);
            let s = integrate(m, &l, &mut n, 0.0, &[1.0, 1.0, 1.0], &[1.0], h, &opt()).unwrap();
            let want = [0.005 + 0.995 * (-1000.0f64).exp(), 6.0, 3.5 * 2f64.exp() - 2.5];
            let e = max_diff(&s.states[0], &want);
            if m == Method::Lawson4 {
                assert!(e > if h > 0.1 { 1e-2 } else { 1e-6 }, "{e:e}");
            } else {
                assert!(e < 1e-12, "{m:?} {h} {e:e}");
            }
        }
    }
}

/// Example (6.2) of Hochbruck and Ostermann 2005: homogeneous Dirichlet conditions that N doesn't satisfy
#[test]
fn stiff_orders() {
    let m = 31;
    let d = 1.0 / (m + 1) as f64;
    let l = Matrix::from_fn(m, |i, j| if i == j { -2.0 / d / d } else if i.abs_diff(j) == 1 { 1.0 / d / d } else { 0.0 }).unwrap();
    let w: Vec<f64> = (1..=m).map(|i| i as f64 * d * (1.0 - i as f64 * d)).collect();
    let sum: f64 = w.iter().sum();
    let mut n = |t: f64, u: &[f64], o: &mut [f64]| {
        let s = d * (u.iter().sum::<f64>() - t.exp() * sum);
        for i in 0..m {
            o[i] = s + (w[i] + 2.0) * t.exp();
        }
    };
    let exact: Vec<f64> = w.iter().map(|x| x * 1f64.exp()).collect();
    let mut order = |method: Method| {
        let e: Vec<f64> = [16.0, 64.0].iter().map(|k| max_diff(&integrate(method, &l, &mut n, 0.0, &w, &[1.0], 1.0 / k, &opt()).unwrap().states[0], &exact)).collect();
        (e[0] / e[1]).log2() / 2.0
    };
    let table = [(Method::Etd1, 1.0, 1.2), (Method::EtdRk2, 1.6, 2.1), (Method::CoxMatthews4, 1.8, 3.0), (Method::Krogstad4, 2.5, 3.6), (Method::HochbruckOstermann5, 3.75, 4.2), (Method::Lawson4, 0.9, 1.4), (Method::Sbdf4, 3.7, 4.2), (Method::Ark436, 1.8, 2.3)];
    for (method, lo, hi) in table {
        let p = order(method);
        assert!(lo < p && p < hi, "{method:?}: observed order {p}");
    }
}

#[test]
fn kdv_soliton_travels_with_its_speed() {
    let g = Grid::line(256, -10.0 * PI, 20.0 * PI);
    let sol = |t: f64| g.sample(|x, _| 3.0 / (0.5 * (x - t)).cosh().powi(2));
    let p = kdv(g, Dealias::TwoThirds).unwrap();
    let s = p.solve(Method::HochbruckOstermann5, &[sol(0.0)], 0.0, &[0.505, 1.0], 0.01, &opt()).unwrap();
    assert!(max_diff(&s.values[0][0], &sol(0.505)) < 1e-7);
    assert!(max_diff(&s.values[1][0], &sol(1.0)) < 1e-7);
    // the mean is conserved to the last bit, the second moment to the accuracy of the method
    let c = p.coefficients(&[sol(0.0)]).unwrap();
    assert!(s.run.states.iter().all(|u| u[0] == c[0]));
    let sq = |v: &[f64]| v.iter().map(|x| x * x).sum::<f64>();
    let q = sq(&s.values[1][0]) / sq(&sol(0.0)) - 1.0;
    assert!(q.abs() < 1e-8, "{q:e}");
}

#[test]
fn schroedinger_soliton() {
    // a sech(a (x - w t)) e^{i (w x/2 + (a^2 - w^2/4) t)} for gamma = 2
    let g = Grid::line(512, -8.0 * PI, 16.0 * PI);
    let (a, w) = (1.0, 0.5);
    let part = |t: f64, f: fn(f64) -> f64| g.sample(|x, _| a / (a * (x - w * t)).cosh() * f(w * x / 2.0 + (a * a - w * w / 4.0) * t));
    let sol = |t: f64| [part(t, f64::cos), part(t, f64::sin)];
    let p = schroedinger(g, 2.0, Dealias::Full).unwrap();
    let s = p.solve(Method::Krogstad4, &sol(0.0), 0.0, &[1.0], 0.005, &opt()).unwrap();
    let e = max_diff(&s.values[0][0], &sol(1.0)[0]).max(max_diff(&s.values[0][1], &sol(1.0)[1]));
    assert!(e < 1e-8 && !s.notes.contains(&Note::Aliasing), "{e:e} {:?}", s.notes);
}

#[test]
fn kuramoto_sivashinsky_converges() {
    let g = Grid::line(128, 0.0, 32.0 * PI);
    let u0 = vec![g.sample(|x, _| (x / 16.0).cos() * (1.0 + (x / 16.0).sin()))];
    let p = kuramoto_sivashinsky(g, Dealias::Off).unwrap();
    let run = |h: f64| p.solve(Method::CoxMatthews4, &u0, 0.0, &[30.0], h, &opt()).unwrap();
    let s = run(0.25);
    assert!(max_diff(&s.values[0][0], &run(0.25 / 16.0).values[0][0]) < 1e-4);
    assert_eq!(s.notes, [Note::Aliasing]);
    // the values of the NumPy program in check/bench.py for the same grid and step
    assert!((s.values[0][0][1] - 3.234885770618982e-01).abs() < 1e-11);
    assert!((s.values[0][0][33] + 1.088292396526850).abs() < 1e-11);
}

/// Kassam and Trefethen (5.2): the hump between 0 and 1 is still there at t = 30 and gone at t = 70
#[test]
fn allen_cahn_with_a_dense_chebyshev_matrix() {
    let n = 20usize;
    let x: Vec<f64> = (0..=n).map(|i| (PI * i as f64 / n as f64).cos()).collect();
    let c = |i: usize| if i == 0 || i == n { 2.0 } else { 1.0 } * if i % 2 == 0 { 1.0 } else { -1.0 };
    let mut d = vec![vec![0.0; n + 1]; n + 1];
    for i in 0..=n {
        for j in 0..=n {
            if i != j {
                d[i][j] = c(i) / c(j) / (x[i] - x[j]);
            }
        }
        d[i][i] = -d[i].iter().sum::<f64>();
    }
    let d2 = |i: usize, j: usize| (0..=n).map(|k| d[i][k] * d[k][j]).sum::<f64>();
    // the unknown w = u - x vanishes at the ends
    let l = Matrix::from_fn(n - 1, |i, j| 0.01 * d2(i + 1, j + 1)).unwrap();
    let w0: Vec<f64> = x[1..n].iter().map(|x| 0.53 * x + 0.47 * (-1.5 * PI * x).sin() - x).collect();
    let mut f = |_: f64, w: &[f64], o: &mut [f64]| {
        for i in 0..n - 1 {
            let u = w[i] + x[i + 1];
            o[i] = u - u * u * u;
        }
    };
    let s = integrate(Method::CoxMatthews4, &l, &mut f, 0.0, &w0, &[30.0, 70.0], 0.25, &opt()).unwrap();
    for (s, want) in s.states.iter().zip(values::CHEBYSHEV) {
        for (j, w) in [5, 10, 13].into_iter().zip(want) {
            assert!((s[j - 1] + x[j] - w).abs() < 1e-4, "{} {w}", s[j - 1] + x[j]);
        }
    }
}

#[test]
fn rosenbrock_orders() {
    let mut f = |t: f64, u: &[f64], o: &mut [f64]| {
        o[0] = -u[0] + 0.3 * u[1] * u[1] + t.sin();
        o[1] = -5.0 * u[1] + u[0] * u[1] + (2.0 * t).cos();
    };
    let mut j = |_: f64, u: &[f64], o: &mut [f64]| o.copy_from_slice(&[-1.0, u[1], 0.6 * u[1], -5.0 + u[0]]);
    for (m, p) in [(RosenbrockMethod::Euler23, 2.0), (RosenbrockMethod::Exprb32, 3.0), (RosenbrockMethod::Exprb43, 4.0)] {
        let mut run = |h: f64| {
            let o = AdaptiveOptions { rtol: 0.0, atol: vec![1e3], first_step: Some(h), max_step: h, ..Default::default() };
            integrate_rosenbrock(m, &mut f, &mut Jacobian::Dense(&mut j), None, 0.0, &[1.0, 0.5], &[2.0], &o).unwrap().states[0].clone()
        };
        let r = run(1.0 / 512.0);
        let q = (max_diff(&run(1.0 / 16.0), &r) / max_diff(&run(1.0 / 32.0), &r)).log2();
        assert!((q - p).abs() < 0.2, "{m:?}: {q}");
    }
}

#[test]
fn outputs_do_not_change_the_grid() {
    let l = Diagonal::new(vec![-3.0]).unwrap();
    for m in Method::ALL {
        let mut n = |t: f64, u: &[f64], o: &mut [f64]| o[0] = (t * u[0]).cos();
        let a = integrate(m, &l, &mut n, 0.0, &[1.0], &[2.0], 0.1, &opt()).unwrap();
        let b = integrate(m, &l, &mut n, 0.0, &[1.0], &[0.0, 0.033, 0.77, 0.78, 2.0], 0.1, &opt()).unwrap();
        assert_eq!((a.steps, a.cut_steps, b.steps, b.cut_steps), (20, 0, 20, 3));
        assert_eq!(a.states[0], b.states[4]);
        assert_eq!(b.states[0], [1.0]);
    }
}

fn bad(e: Error) -> bool {
    matches!(e, Error::BadInput(_))
}

#[test]
fn errors_of_the_functions() {
    assert!(bad(phi(c64(f64::NAN, 0.0)).unwrap_err()));
    assert_eq!(phi(c64(710.0, 0.0)), Err(Error::Overflow));
    assert!(phi(c64(-1e300, 1e300)).is_ok());
    for (n, a) in [(0, vec![]), (2, vec![1.0; 3]), (1, vec![f64::INFINITY])] {
        assert!(bad(Matrix::new(n, a).unwrap_err()));
    }
    assert_eq!(Matrix::from_fn(1 << 40, |_, _| 0.0).unwrap_err(), Error::TooLarge);
    assert_eq!(Matrix::from_fn(1 << 31, |_, _| 0.0).unwrap_err(), Error::TooLarge);
    let one = Matrix::new(1, vec![800.0]).unwrap();
    assert_eq!(phi_matrices(&one, 2, None).unwrap_err(), Error::Overflow);
    assert!(bad(phi_matrices(&one, 5, None).unwrap_err()));
    let small = Matrix::new(1, vec![1.0]).unwrap();
    assert_eq!(phi_matrices(&small, 2, Some(&|| true)).unwrap_err(), Error::Cancelled);
    assert!(bad(Diagonal::<f64>::new(vec![]).unwrap_err()) && bad(Diagonal::new(vec![f64::NAN]).unwrap_err()));
    for (n, s, c, v) in [(0, vec![0], vec![], vec![]), (2, vec![0, 1], vec![0], vec![1.0]), (2, vec![0, 2, 1], vec![0], vec![1.0]), (1, vec![0, 1], vec![1], vec![1.0]), (1, vec![0, 1], vec![0], vec![f64::NAN]), (1, vec![1, 1], vec![0], vec![1.0]), (usize::MAX, vec![0], vec![], vec![])] {
        assert!(Csr::new(n, s, c, v).is_err());
    }
    assert!(bad(Fft::new(0).unwrap_err()));
    assert_eq!(Fft::new(usize::MAX).unwrap_err(), Error::TooLarge);
}

#[test]
fn errors_of_krylov() {
    let mut mv = |x: &[f64], y: &mut [f64]| {
        for i in 0..x.len() {
            y[i] = -(i as f64) * x[i];
        }
    };
    let b = vec![1.0; 50];
    let o = KrylovOptions::default();
    let mut go = |tau: f64, b: &[&[f64]], tol: f64, o: KrylovOptions, c: Cancel| phi_action(&mut mv, 50, tau, b, tol, &o, c);
    assert!(bad(go(1.0, &[], 1e-6, o, None).unwrap_err()));
    assert!(bad(go(1.0, &[&b[1..]], 1e-6, o, None).unwrap_err()));
    assert!(bad(go(1.0, &[&[f64::NAN; 50]], 1e-6, o, None).unwrap_err()));
    assert!(bad(go(f64::NAN, &[&b], 1e-6, o, None).unwrap_err()));
    assert!(bad(go(1.0, &[&b], 0.0, o, None).unwrap_err()));
    assert!(bad(go(1.0, &[&b], 1e-6, KrylovOptions { max_dim: 1, ..o }, None).unwrap_err()));
    assert_eq!(go(1e3, &[&b], 1e-9, KrylovOptions { max_products: 40, ..o }, None).unwrap_err(), Error::Krylov);
    assert_eq!(go(-1e3, &[&b], 1e-6, o, None).unwrap_err(), Error::Overflow);
    assert_eq!(go(1.0, &[&b], 1e-6, o, Some(&|| true)).unwrap_err(), Error::Cancelled);
    let z = go(1.0, &[&[], &[0.0; 50]], 1e-6, o, None).unwrap();
    assert_eq!((z.value, z.error_estimate, z.products, z.substeps), (vec![0.0; 50], 0.0, 0, 0));
    let mut nan = |_: &[f64], y: &mut [f64]| y.fill(f64::NAN);
    assert_eq!(phi_action(&mut nan, 50, 1.0, &[&b], 1e-6, &o, None).unwrap_err(), Error::NonFinite { t: 0.0 });
}

#[test]
fn errors_of_the_fixed_step_integrator() {
    let l = Diagonal::new(vec![1.0]).unwrap();
    let zero = |_: f64, _: &[f64], o: &mut [f64]| o[0] = 0.0;
    let go = |m: Method, l: &Diagonal<f64>, t0: f64, u: &[f64], outs: &[f64], h: f64, o: Options| {
        let mut n = zero;
        integrate(m, l, &mut n, t0, u, outs, h, &o).map(|s| s.states)
    };
    let m = Method::CoxMatthews4;
    for (t0, u, outs, h) in [
        (0.0, &[][..], &[1.0][..], 0.1),
        (0.0, &[f64::NAN], &[1.0], 0.1),
        (f64::INFINITY, &[1.0], &[1.0], 0.1),
        (0.0, &[1.0], &[], 0.1),
        (0.0, &[1.0], &[-1.0], 0.1),
        (0.0, &[1.0], &[1.0, 1.0], 0.1),
        (0.0, &[1.0], &[f64::NAN], 0.1),
        (0.0, &[1.0], &[1.0], 0.0),
        (0.0, &[1.0], &[1.0], -0.1),
        (0.0, &[1.0], &[1.0], f64::NAN),
    ] {
        assert!(bad(go(m, &l, t0, u, outs, h, opt()).unwrap_err()));
    }
    assert_eq!(go(m, &l, 0.0, &[1.0], &[1.0], 1e-16, opt()).unwrap_err(), Error::TooManySteps { t: 0.0 });
    assert_eq!(go(m, &l, 0.0, &[1.0], &[1.0], 1e-320, opt()).unwrap_err(), Error::TooManySteps { t: 0.0 });
    assert_eq!(go(m, &l, 0.0, &[1.0], &[1.0], 0.25, Options { max_steps: 3, cancel: None }).unwrap_err(), Error::TooManySteps { t: 0.0 });
    assert!(go(m, &l, 0.0, &[1.0], &[1.0], 0.25, Options { max_steps: 4, cancel: None }).is_ok());
    let calls = Cell::new(0);
    let stop = || {
        calls.set(calls.get() + 1);
        calls.get() > 3
    };
    assert_eq!(go(Method::Ars443, &l, 0.0, &[1.0], &[1.0], 0.1, Options { max_steps: 100, cancel: Some(&stop) }).unwrap_err(), Error::Cancelled);
    // eigenvalues with a large positive real part
    assert_eq!(go(m, &Diagonal::new(vec![1e4]).unwrap(), 0.0, &[1.0], &[1.0], 0.1, opt()).unwrap_err(), Error::Overflow);
    assert_eq!(go(m, &Diagonal::new(vec![1e308]).unwrap(), 0.0, &[1.0], &[100.0], 100.0, opt()).unwrap_err(), Error::Overflow);
    // 1 - (h/4) lambda = 0
    assert_eq!(go(Method::Ark436, &Diagonal::new(vec![4.0]).unwrap(), 0.0, &[1.0], &[1.0], 1.0, opt()).unwrap_err(), Error::Singular);
    let mut n = zero;
    assert_eq!(integrate(Method::Ark436, &Matrix::new(1, vec![4.0]).unwrap(), &mut n, 0.0, &[1.0], &[1.0], 1.0, &opt()).unwrap_err(), Error::Singular);
    let refuse = WithSolver { linear: Diagonal::new(vec![4.0]).unwrap(), solver: |_: f64, _: &mut [f64]| false };
    assert_eq!(integrate(Method::Ark436, &refuse, &mut n, 0.0, &[1.0], &[1.0], 1.0, &opt()).unwrap_err(), Error::Singular);
    // blow-up of u' = u^2 at t = 1
    for m in Method::ALL {
        let mut sq = |_: f64, u: &[f64], o: &mut [f64]| o[0] = u[0] * u[0];
        let e = integrate(m, &Diagonal::new(vec![0.0]).unwrap(), &mut sq, 0.0, &[1.0], &[4.0], 0.01, &opt()).unwrap_err();
        assert!(matches!(e, Error::NonFinite { t } if t > 0.9), "{m:?} {e:?}");
    }
    let s = |tol: f64| Sparse { matrix: Csr::new(1, vec![0, 1], vec![0], vec![-1.0]).unwrap(), rel_tol: tol, krylov: KrylovOptions::default() };
    assert!(bad(integrate(m, &s(0.0), &mut n, 0.0, &[1.0], &[1.0], 0.1, &opt()).unwrap_err()));
}

#[test]
fn errors_of_the_adaptive_integrator() {
    let run = |f: &mut dyn FnMut(f64, &[f64], &mut [f64]), u: &[f64], outs: &[f64], o: AdaptiveOptions| {
        let mut j = |_: f64, u: &[f64], o: &mut [f64]| o[0] = 2.0 * u[0];
        integrate_rosenbrock(RosenbrockMethod::Exprb43, f, &mut Jacobian::Dense(&mut j), None, 0.0, u, outs, &o)
    };
    let mut sq = |_: f64, u: &[f64], o: &mut [f64]| o[0] = u[0] * u[0];
    let d = AdaptiveOptions::default;
    assert!(bad(run(&mut sq, &[], &[1.0], d()).unwrap_err()));
    assert!(bad(run(&mut sq, &[1.0], &[-1.0], d()).unwrap_err()));
    for o in [
        AdaptiveOptions { rtol: -1.0, ..d() },
        AdaptiveOptions { rtol: f64::NAN, ..d() },
        AdaptiveOptions { atol: vec![0.0], ..d() },
        AdaptiveOptions { atol: vec![1.0; 2], ..d() },
        AdaptiveOptions { atol: vec![], ..d() },
        AdaptiveOptions { max_step: 0.0, ..d() },
        AdaptiveOptions { max_step: f64::NAN, ..d() },
        AdaptiveOptions { first_step: Some(0.0), ..d() },
    ] {
        assert!(bad(run(&mut sq, &[1.0], &[0.5], o).unwrap_err()));
    }
    let r = run(&mut sq, &[1.0], &[0.5], d()).unwrap();
    assert!((r.states[0][0] - 2.0).abs() < 1e-3);
    // u = 1/(1 - t): the steps shrink toward t = 1
    let e = run(&mut sq, &[1.0], &[2.0], d()).unwrap_err();
    assert!(matches!(e, Error::StepTooSmall { t } | Error::NonFinite { t } if (t - 1.0).abs() < 1e-3), "{e:?}");
    assert!(matches!(run(&mut sq, &[1.0], &[0.9], AdaptiveOptions { max_steps: 3, ..d() }).unwrap_err(), Error::TooManySteps { t } if t < 0.9));
    assert_eq!(run(&mut sq, &[1.0], &[0.9], AdaptiveOptions { cancel: Some(&|| true), ..d() }).unwrap_err(), Error::Cancelled);
    let mut nan = |_: f64, _: &[f64], o: &mut [f64]| o[0] = f64::NAN;
    assert_eq!(run(&mut nan, &[1.0], &[0.5], d()).unwrap_err(), Error::NonFinite { t: 0.0 });
    // only the start is asked for; an equilibrium; f = 0
    assert_eq!(run(&mut sq, &[1.0], &[0.0], d()).unwrap().states, [[1.0]]);
    assert_eq!(run(&mut sq, &[0.0], &[1.0, 1e6], d()).unwrap().states, [[0.0], [0.0]]);
}

#[test]
fn errors_and_notes_of_the_spectral_driver() {
    let make = |g: Grid, fields: &[Field], l: C64, degree: Option<usize>, d: Dealias| {
        Spectral::new(g, fields, &|_, k, _| c64(l.re, l.im * k), &|_, _, _| c64(1.0, 0.0), degree, d, Box::new(|_, u, o| o[0].copy_from_slice(&u[0])))
    };
    let g = Grid::line(16, 0.0, 1.0);
    let minus = c64(-1.0, 0.0);
    for bad_grid in [Grid::line(0, 0.0, 1.0), Grid::line(16, 0.0, 0.0), Grid::line(16, 0.0, f64::NAN), Grid::line(15, 0.0, 1.0), Grid::plane(4, 0, 1.0, 1.0)] {
        assert!(bad(make(bad_grid, &[Field::Real], minus, None, Dealias::Off).err().unwrap()));
    }
    assert_eq!(make(Grid::plane(1 << 40, 1 << 40, 1.0, 1.0), &[Field::Real], minus, None, Dealias::Off).err(), Some(Error::TooLarge));
    assert!(bad(make(g, &[], minus, None, Dealias::Off).err().unwrap()));
    assert!(bad(make(g, &[Field::Real], minus, None, Dealias::Full).err().unwrap()));
    assert!(bad(make(g, &[Field::Real], c64(f64::NAN, 0.0), None, Dealias::Off).err().unwrap()));
    // i |..|: not the conjugate at -k; a constant i isn't one either
    assert!(bad(Spectral::new(g, &[Field::Real], &|_, _, _| c64(0.0, 1.0), &|_, _, _| C64::default(), None, Dealias::Off, Box::new(|_, _, _| ())).err().unwrap()));
    // the notes: (degree, rule) -> aliasing
    let u = vec![g.sample(|x, _| (2.0 * PI * x).cos())];
    for (degree, rule, aliased) in [
        (Some(1), Dealias::Off, false),
        (Some(2), Dealias::Off, true),
        (Some(2), Dealias::TwoThirds, false),
        (Some(3), Dealias::TwoThirds, true),
        (Some(3), Dealias::Full, false),
        (None, Dealias::TwoThirds, true),
    ] {
        let p = make(g, &[Field::Real], c64(-1.0, 1.0), degree, rule).unwrap();
        let s = p.solve(Method::Etd1, &u, 0.0, &[0.1], 0.1, &opt()).unwrap();
        assert_eq!(s.notes.contains(&Note::Aliasing), aliased, "{degree:?} {rule:?}");
    }
    let p = make(g, &[Field::Real], minus, Some(1), Dealias::Off).unwrap();
    assert!(bad(p.solve(Method::Etd1, &[vec![1.0; 15]], 0.0, &[0.1], 0.1, &opt()).unwrap_err()));
    assert!(bad(p.solve(Method::Etd1, &[vec![f64::NAN; 16]], 0.0, &[0.1], 0.1, &opt()).unwrap_err()));
    assert!(bad(p.values(&[C64::default()]).unwrap_err()));
}

#[test]
fn quadratic_products_are_free_of_aliasing_with_the_two_thirds_rule() {
    // u = cos(2 pi 5 x) on 16 points: u^2 has mode 10, aliased to 6; both exceed K = 5
    let g = Grid::line(16, 0.0, 1.0);
    let u = vec![g.sample(|x, _| (10.0 * PI * x).cos())];
    let one = |d| {
        let p = Spectral::new(g, &[Field::Real], &|_, _, _| C64::default(), &|_, _, _| c64(1.0, 0.0), Some(2), d, Box::new(|_, u, o| o[0].iter_mut().zip(&u[0]).for_each(|(o, u)| *o = u * u))).unwrap();
        p.solve(Method::Etd1, &u, 0.0, &[1.0], 1.0, &opt()).unwrap().run.states[0].clone()
    };
    assert!((one(Dealias::Off)[6].re - 0.25).abs() < 1e-15);
    assert_eq!(one(Dealias::TwoThirds)[6], C64::default());
    assert!((one(Dealias::TwoThirds)[5].re - 0.5).abs() < 1e-15 && (one(Dealias::TwoThirds)[0].re - 0.5).abs() < 1e-15);
}
