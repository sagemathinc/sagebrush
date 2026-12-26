//! Every public function and output field against the 40-digit values of check/values.py.
mod values;
use nu_ode_exponential::*;
use values as v;

fn close(a: f64, b: f64, tol: f64, what: &str) {
    assert!((a - b).abs() <= tol * b.abs().max(1.0), "{what}: {a:e} instead of {b:e}");
}
fn all_close(a: &[f64], b: &[f64], tol: f64, what: &str) {
    assert_eq!(a.len(), b.len(), "{what}");
    for (i, (x, y)) in a.iter().zip(b).enumerate() {
        close(*x, *y, tol, &format!("{what} [{i}]"));
    }
}
fn method(name: &str) -> Method {
    *Method::ALL.iter().find(|m| format!("{m:?}") == name).unwrap()
}

#[test]
fn scalar_phi() {
    for &((x, y), want) in v::PHI {
        let p = phi(c64(x, y)).unwrap();
        for k in 0..5 {
            let d = c64(p[k].re - want[k].0, p[k].im - want[k].1).abs();
            let size = want[k].0.hypot(want[k].1);
            assert!(d <= 1e-15 * size, "phi_{k}({x}, {y}): relative error {:e}", d / size);
        }
    }
    assert_eq!(phi(c64(0.0, 0.0)).unwrap().map(|p| p.re), [1.0, 1.0, 0.5, 1.0 / 6.0, 1.0 / 24.0]);
}

#[test]
fn dense_phi() {
    let a = Matrix::new(3, v::A3.to_vec()).unwrap();
    for p in 0..5 {
        let f = phi_matrices(&a, p, None).unwrap();
        assert_eq!(f.len(), p + 1);
        for k in 0..=p {
            all_close(f[k].entries(), v::PHI_A3[k], 2e-14, &format!("phi_{k}(A), p = {p}"));
        }
    }
    // the engine's kernel (n > 24): the same matrix as 10 diagonal blocks
    let big = Matrix::from_fn(30, |i, j| if i / 3 == j / 3 { v::A3[i % 3 + 3 * (j % 3)] } else { 0.0 }).unwrap();
    assert_eq!(big.dim(), 30);
    let f = phi_matrices(&big, 4, None).unwrap();
    for k in 0..5 {
        for j in 0..30 {
            for i in 0..30 {
                let want = if i / 3 == j / 3 { v::PHI_A3[k][i % 3 + 3 * (j % 3)] } else { 0.0 };
                close(f[k].entries()[i + 30 * j], want, 2e-14, "blocks");
            }
        }
    }
}

#[test]
fn krylov_action() {
    let mut mv = |x: &[f64], y: &mut [f64]| {
        for i in 0..3 {
            y[i] = (0..3).map(|j| v::A3[i + 3 * j] * x[j]).sum();
        }
    };
    let b: [&[f64]; 5] = [&[1.0, -2.0, 0.5], &[0.25, 3.0, 1.0], &[-1.0, 1.0, 2.0], &[4.0, 0.5, -3.0], &[2.0, 2.0, -7.0]];
    let opt = KrylovOptions::default();
    let r = phi_action(&mut mv, 3, 0.7, &b, 1e-10, &opt, None).unwrap();
    all_close(&r.value, v::ACTION, 1e-13, "action");
    // the space of dimension 3 + 4 is invariant
    assert_eq!((r.products, r.substeps), (7, 1));
    assert!(r.error_estimate > 0.0 && r.error_estimate < 1e-12);
    // short spaces: substeps, and an estimate that covers the error
    for (tol, dim) in [(1e-3, 3), (1e-6, 4), (1e-9, 5)] {
        let r = phi_action(&mut mv, 3, 0.7, &b, tol, &KrylovOptions { max_dim: dim, ..opt }, None).unwrap();
        let e = r.value.iter().zip(v::ACTION).map(|(a, b)| (a - b).powi(2)).sum::<f64>().sqrt();
        assert!(e <= r.error_estimate && r.error_estimate <= 1.01 * tol && r.substeps > 1, "{e:e} {r:?}");
        assert!(r.products >= r.substeps * dim as u64);
    }
    let r = phi_action(&mut mv, 3, -0.25, &[&[], b[1], &[], b[3]], 1e-10, &opt, None).unwrap();
    all_close(&r.value, v::ACTION_NEGATIVE, 1e-13, "negative tau");
}

fn n_real(t: f64, u: &[f64], o: &mut [f64]) {
    o[0] = u[0] * u[1] + t.cos();
    o[1] = 3.0 * u[0] - u[1] * u[1] + (2.0 * t).sin();
}

fn check_run<L: LinearPart<f64>>(lin: &L, want: &[(&str, &[f64], u64, f64, f64)], tol: f64, what: &str) {
    for &(name, states, evals, embedded, lip) in want {
        let m = method(name);
        let mut count = 0;
        let mut n = |t: f64, u: &[f64], o: &mut [f64]| {
            count += 1;
            n_real(t, u, o)
        };
        let s = integrate(m, lin, &mut n, 0.5, &[1.0, 0.5], &[0.5, 1.5, 1.6], 0.25, &Options::default()).unwrap();
        all_close(&s.states.concat(), states, tol, &format!("{what} {name}"));
        assert_eq!((s.steps, s.cut_steps, s.evaluations), (4, 1, evals), "{what} {name}");
        assert_eq!(count, evals);
        assert_eq!(s.coefficient_builds, if name.starts_with("Sbdf") { 3 } else { 2 }, "{what} {name}");
        match s.embedded_error {
            Some(e) => close(e / embedded, 1.0, 1e-9_f64.max(tol), "embedded error"),
            None => assert_eq!(embedded, -1.0),
        }
        close(s.lipschitz, lip, 1e-9_f64.max(100.0 * tol), &format!("{what} {name}: lipschitz"));
        let limit = [2.0, 2.0, 2.785293563405282, 2.785293563405282, 2.785293563405282, 2.785293563405282, 4.0 / 3.0, 0.9523809523809523, 0.7111111111111111, 2.14315938657365, 4.234498399636937][Method::ALL.iter().position(|&x| x == m).unwrap()];
        assert_eq!(m.real_limit(), limit);
        if lip == 0.0 {
            assert_eq!(s.step_limit, f64::INFINITY);
        } else {
            close(s.step_limit, limit / s.lipschitz, 1e-15, "step limit");
        }
    }
}

const L2: [f64; 4] = [-3.0, 0.5, 1.0, -20.0];

#[test]
fn fixed_steps_dense_and_diagonal() {
    check_run(&Matrix::new(2, L2.to_vec()).unwrap(), v::DENSE, 1e-14, "dense");
    check_run(&Diagonal::new(vec![-3.0, -20.0]).unwrap(), v::DIAGONAL, 1e-14, "diagonal");
}

#[test]
fn fixed_steps_sparse() {
    let csr = Csr::new(2, vec![0, 2, 4], vec![0, 1, 0, 1], vec![-3.0, 1.0, 0.5, -20.0]).unwrap();
    let mut y = [0.0; 2];
    csr.mul(&[2.0, -1.0], &mut y);
    assert_eq!(y, [-7.0, 21.0]);
    let sparse = Sparse { matrix: csr, rel_tol: 1e-12, krylov: KrylovOptions::default() };
    // (I - g L)^-1 by Cramer's rule
    let solver = |g: f64, b: &mut [f64]| {
        let (a, c, d, e) = (1.0 - g * L2[0], -g * L2[2], -g * L2[1], 1.0 - g * L2[3]);
        let det = a * e - c * d;
        let (x, y) = ((e * b[0] - c * b[1]) / det, (a * b[1] - d * b[0]) / det);
        b[0] = x;
        b[1] = y;
        true
    };
    let s = integrate(Method::Krogstad4, &sparse, &mut n_real, 0.5, &[1.0, 0.5], &[1.5], 0.25, &Options::default()).unwrap();
    assert!(s.products > 0);
    assert_eq!(integrate(Method::Ark436, &sparse, &mut n_real, 0.5, &[1.0, 0.5], &[1.5], 0.25, &Options::default()).unwrap_err(), Error::NeedSolver);
    check_run(&WithSolver { linear: sparse, solver }, v::DENSE, 1e-11, "sparse");
}

#[test]
fn fixed_steps_complex() {
    let lin = Diagonal::new(vec![c64(-1.0, 5.0), c64(-30.0, 2.0)]).unwrap();
    for &(name, states, evals, embedded, lip) in v::COMPLEX {
        let mut n = |t: f64, u: &[C64], o: &mut [C64]| {
            o[0] = u[0] * u[1] + c64(t.cos(), 0.0);
            o[1] = c64(3.0, 0.0) * u[0] - u[1] * u[1] + c64((2.0 * t).sin(), 0.0);
        };
        let s = integrate(method(name), &lin, &mut n, 0.5, &[c64(1.0, 0.0), c64(0.5, 0.25)], &[0.5, 1.5, 1.6], 0.25, &Options::default()).unwrap();
        let flat: Vec<f64> = s.states.concat().iter().flat_map(|z| [z.re, z.im]).collect();
        all_close(&flat, states, 1e-14, name);
        assert_eq!(s.evaluations, evals);
        close(s.embedded_error.unwrap_or(-1.0), embedded, 1e-14, "embedded error");
        close(s.lipschitz, lip, 1e-11, "lipschitz");
    }
}

#[test]
fn adaptive_steps() {
    fn f(t: f64, u: &[f64], o: &mut [f64]) {
        o[0] = -u[0] + 0.3 * u[1] * u[1] + (3.0 * t).sin();
        o[1] = -25.0 * u[1] + 4.0 * u[0] * u[1] + 9.0 * (2.0 * t).cos();
    }
    for &(name, first, max_step, states, [evals, acc, rej, jac, builds], [lo, hi, next]) in v::ADAPTIVE {
        let m = match name {
            "Euler23" => RosenbrockMethod::Euler23,
            "Exprb32" => RosenbrockMethod::Exprb32,
            _ => RosenbrockMethod::Exprb43,
        };
        for (krylov, derivative) in [(false, true), (true, true), (false, false)] {
            let opt = AdaptiveOptions { rtol: 1e-3, atol: vec![1e-4, 1e-3], first_step: (first > 0.0).then_some(first), max_step, ..Default::default() };
            let mut dense = |_: f64, u: &[f64], o: &mut [f64]| o.copy_from_slice(&[-1.0, 4.0 * u[1], 0.6 * u[1], -25.0 + 4.0 * u[0]]);
            let mut action = |_: f64, u: &[f64], d: &[f64], o: &mut [f64]| {
                o[0] = -d[0] + 0.6 * u[1] * d[1];
                o[1] = 4.0 * u[1] * d[0] + (-25.0 + 4.0 * u[0]) * d[1];
            };
            let mut j = if krylov { Jacobian::Action(&mut action, KrylovOptions::default()) } else { Jacobian::Dense(&mut dense) };
            let mut ft = |t: f64, _: &[f64], o: &mut [f64]| o.copy_from_slice(&[3.0 * (3.0 * t).cos(), -18.0 * (2.0 * t).sin()]);
            let ft: Option<TimeDerivative> = if derivative { Some(&mut ft) } else { None };
            let r = integrate_rosenbrock(m, &mut f, &mut j, ft, 0.0, &[1.0, 0.5], &[0.0, 0.7, 2.5], &opt).unwrap();
            // the differenced df/dt has an error of about (h/1024)^2, the Krylov tolerance is 2 percent of the step tolerance
            let tol = if krylov { 1e-6 } else if derivative { 1e-12 } else { 1e-7 };
            let what = format!("{name} {first} krylov {krylov} derivative {derivative}");
            all_close(&r.states.concat(), states, tol, &what);
            assert_eq!((r.accepted, r.rejected), (acc, rej), "{what}");
            assert_eq!(r.evaluations, evals + if derivative { 0 } else { 2 * (acc + rej) }, "{what}");
            assert_eq!((r.jacobians, r.coefficient_builds), if krylov { (0, 0) } else { (jac, builds) }, "{what}");
            assert_eq!(r.products > 0, krylov);
            all_close(&[r.smallest_step, r.largest_step, r.next_step], &[lo, hi, next], 1e3 * tol, &what);
        }
    }
}

#[test]
fn coefficients_are_reused_when_h_and_j_repeat() {
    // u' = -u: linear, so the error estimate is 0 and the step stays at its maximum
    let mut f = |_: f64, u: &[f64], o: &mut [f64]| o[0] = -u[0];
    let mut j = |_: f64, _: &[f64], o: &mut [f64]| o[0] = -1.0;
    let opt = AdaptiveOptions { first_step: Some(0.25), max_step: 0.25, ..Default::default() };
    let r = integrate_rosenbrock(RosenbrockMethod::Exprb43, &mut f, &mut Jacobian::Dense(&mut j), None, 0.0, &[1.0], &[2.0], &opt).unwrap();
    assert_eq!((r.accepted, r.coefficient_builds, r.jacobians), (8, 1, 8));
    close(r.states[0][0], (-2.0f64).exp(), 1e-15, "exp(-2)");
}

fn two_steps(p: &Spectral, (u0, want): (&[f64], &[f64]), what: &str) -> SpectralSolution {
    let n = p.grid().points();
    let u: Vec<Vec<f64>> = u0.chunks(n).map(|c| c.to_vec()).collect();
    let s = p.solve(Method::CoxMatthews4, &u, 0.0, &[0.125], 0.0625, &Options::default()).unwrap();
    all_close(&s.values[0].concat(), want, 1e-13, what);
    assert_eq!((s.run.steps, s.run.evaluations), (2, 8));
    let back = p.values(&s.run.states[0]).unwrap();
    assert_eq!(back, s.values[0]);
    s
}

#[test]
fn periodic_equations() {
    use Dealias::*;
    let line = |n| Grid::line(n, 0.0, 5.0);
    let s = two_steps(&kdv(line(8), TwoThirds).unwrap(), v::KDV, "KdV");
    assert_eq!(s.notes, [Note::InitialModesRemoved]);
    for (c, w) in s.run.states[0].iter().zip(v::KDV_MODES) {
        all_close(&[c.re, c.im], &[w.0, w.1], 1e-14, "KdV modes");
    }
    assert_eq!(two_steps(&kuramoto_sivashinsky(line(8), Off).unwrap(), v::KS, "KS").notes, [Note::Aliasing]);
    two_steps(&burgers(line(10), 0.05, Full).unwrap(), v::BURGERS, "Burgers");
    let s = two_steps(&allen_cahn(Grid::plane(10, 5, 5.0, 3.0), 0.05, Full).unwrap(), v::ALLEN_CAHN, "Allen-Cahn");
    assert_eq!(s.notes, [Note::InitialModesRemoved]);
    let s = two_steps(&schroedinger(Grid::plane(9, 4, 5.0, 3.0), 1.5, TwoThirds).unwrap(), v::SCHROEDINGER, "Schroedinger");
    assert_eq!(s.notes, [Note::Aliasing, Note::InitialModesRemoved]);
    two_steps(&gray_scott(Grid::plane(6, 4, 5.0, 3.0), 0.2, 0.1, 0.04, 0.06, Off).unwrap(), v::GRAY_SCOTT, "Gray-Scott");
}

#[test]
fn fourier_transforms() {
    for (n, (x, y)) in [(12, v::DFT12), (15, v::DFT15)] {
        let p = Fft::new(n).unwrap();
        assert_eq!((p.len(), p.is_empty()), (n, false));
        let z: Vec<C64> = x.chunks(2).map(|c| c64(c[0], c[1])).collect();
        let mut w = z.clone();
        assert!(p.transform(&mut w, false));
        all_close(&w.iter().flat_map(|c| [c.re, c.im]).collect::<Vec<_>>(), y, 1e-15 * 8.0, "transform");
        assert!(p.transform(&mut w, true));
        for (a, b) in w.iter().zip(&z) {
            assert!((*a - c64(b.re * n as f64, b.im * n as f64)).abs() < 1e-14 * n as f64);
        }
        assert!(!p.transform(&mut vec![C64::default(); n + 1], false));
    }
    // cos(2 pi (3 x + y)) has the coefficient 1/2 at (3, 1): one mode of the stored half
    let g = Grid::plane(12, 10, 1.0, 1.0);
    let p = allen_cahn(g, 1.0, Dealias::Off).unwrap();
    let c = p.coefficients(&[g.sample(|x, y| (2.0 * std::f64::consts::PI * (3.0 * x + y)).cos())]).unwrap();
    for (i, z) in c.iter().enumerate() {
        assert!((*z - c64(if i == 3 + 7 { 0.5 } else { 0.0 }, 0.0)).abs() < 1e-15, "{i} {z:?}");
    }
    let l = Grid { x0: -1.0, y0: 2.0, ..Grid::plane(2, 2, 4.0, 6.0) };
    assert_eq!(l.sample(|x, y| x + 10.0 * y), [19.0, 21.0, 49.0, 51.0]);
    assert_eq!(Grid::line(2, 5.0, 1.0).sample(|x, y| x + y), [5.0, 5.5]);
}

#[test]
fn numbers() {
    let (a, b) = (c64(3.0, -4.0), c64(1.0, 2.0));
    assert_eq!((a + b, a - b, a * b, -a), (c64(4.0, -2.0), c64(2.0, -6.0), c64(11.0, 2.0), c64(-3.0, 4.0)));
    assert_eq!((a.conj(), a.abs(), a.div(b)), (c64(3.0, 4.0), 5.0, c64(-1.0, -2.0)));
    assert_eq!(b.div(c64(4.0, 2.0)), c64(0.4, 0.3));
    assert!(a.is_finite() && !c64(0.0, f64::NAN).is_finite());
    assert_eq!((a.times(2.0), a.modulus(), Scalar::finite(a)), (c64(6.0, -8.0), 5.0, true));
    assert_eq!(((-2.0f64).times(2.0), (-2.0f64).modulus(), Scalar::finite(f64::INFINITY)), (-4.0, 2.0, false));
    assert_eq!((2.0f64.to_c(), f64::from_c(b), 2.0f64.product(3.0)), (c64(2.0, 0.0), 1.0, 6.0));
    assert_eq!((b.to_c(), C64::from_c(b), a.product(b)), (b, b, a * b));
    assert_eq!([Node::Zero, Node::Half, Node::One].map(Node::value), [0.0, 0.5, 1.0]);
    assert_eq!(Method::ALL.map(Method::order), [1, 2, 4, 4, 4, 4, 2, 3, 4, 3, 4]);
    assert_eq!(MAX_ELEMENTS, isize::MAX as usize / 8);
    assert_eq!(Error::Singular.to_string(), "Singular");
    let mut y = [0.0; 2];
    LinearPart::apply(&Matrix::new(2, L2.to_vec()).unwrap(), &[1.0, 2.0], &mut y);
    assert_eq!(y, [-1.0, -39.5]);
}
