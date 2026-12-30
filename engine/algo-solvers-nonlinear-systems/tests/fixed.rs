//! Fixed numbers. The rows in common/values.rs come from check/second.py: a second implementation in 40-digit
//! arithmetic with other linear algebra. The other numbers name their source.
mod common;
#[path = "common/values.rs"]
mod values;
use common::never;
use nu_opt_nonlinear_systems::*;
use values::*;

#[derive(Clone, Copy)]
enum Sys {
    Ds,
    Powell70,
    Flat,
    Tri,
    Atan,
    Wave(f64),
}

impl Problem for Sys {
    fn f(&mut self, x: &[f64], f: &mut [f64]) -> Result<(), EvalError> {
        match self {
            Sys::Ds => {
                f[0] = x[0] * x[0] + x[1] * x[1] - 2.0;
                f[1] = (x[0] - 1.0).exp() + x[1].powi(3) - 2.0;
            }
            Sys::Powell70 => {
                f[0] = x[0];
                f[1] = 10.0 * x[0] / (x[0] + 0.1) + 2.0 * x[1] * x[1];
            }
            Sys::Flat => {
                f[0] = x[0] * x[0] - 4.0;
                f[1] = x[0] + x[1] - 3.0;
            }
            Sys::Tri => common::mgh(12, x, f),
            Sys::Atan => f[0] = x[0].atan(),
            Sys::Wave(a) => {
                f[0] = x[0] + x[1] - 1.0;
                f[1] = f[0] + *a * (100.0 * x[1]).atan();
            }
        }
        Ok(())
    }
    fn jacobian(&mut self, x: &[f64], j: &mut [f64]) -> Result<(), EvalError> {
        match self {
            Sys::Ds => j.copy_from_slice(&[2.0 * x[0], (x[0] - 1.0).exp(), 2.0 * x[1], 3.0 * x[1] * x[1]]),
            Sys::Powell70 => j.copy_from_slice(&[1.0, 1.0 / (x[0] + 0.1).powi(2), 0.0, 4.0 * x[1]]),
            Sys::Flat => j.copy_from_slice(&[2.0 * x[0], 1.0, 0.0, 1.0]),
            Sys::Tri => {
                let n = x.len();
                for k in 0..n {
                    j[k * n + k] = 3.0 - 4.0 * x[k];
                    if k > 0 {
                        j[k * n + k - 1] = -2.0;
                    }
                    if k + 1 < n {
                        j[k * n + k + 1] = -1.0;
                    }
                }
            }
            Sys::Atan => j[0] = 1.0 / (1.0 + x[0] * x[0]),
            Sys::Wave(a) => j.copy_from_slice(&[1.0, 1.0, 1.0, 1.0 + 100.0 * *a / (1.0 + (100.0 * x[1]).powi(2))]),
        }
        Ok(())
    }
    fn jv(&mut self, x: &[f64], v: &[f64], out: &mut [f64]) -> Result<(), EvalError> {
        let n = x.len();
        let mut j = vec![0.0; n * n];
        self.jacobian(x, &mut j)?;
        (0..n).for_each(|i| out[i] = (0..n).map(|k| j[k * n + i] * v[k]).sum());
        Ok(())
    }
    fn precondition(&mut self, _x: &[f64], v: &[f64], out: &mut [f64]) -> Result<(), EvalError> {
        (0..v.len()).for_each(|i| out[i] = v[i] / (3 + i) as f64);
        Ok(())
    }
}

fn exact(method: Method) -> Options {
    Options { method, derivative: Derivative::User, user_jv: true, tol_f: 0.0, final_jacobian: false, ..Options::default() }
}

fn near(a: f64, b: f64, tol: f64) -> bool {
    (a - b).abs() <= tol * b.abs().max(1e-3)
}

/// After k iterations x, the control value and the kind must be those of row k.
fn compare(name: &str, rows: &[Row], tol: f64, control: bool, run: &mut dyn FnMut(usize) -> Solution) {
    for (k, (x, c, kind)) in rows.iter().enumerate() {
        let s = run(k + 1);
        assert_eq!(s.iterations, k + 1, "{name} {k} {:?}", s.status);
        let t = s.trace[k + 1];
        assert_eq!(t.kind, *kind, "{name} {k}");
        assert!(s.x.iter().zip(*x).all(|(a, b)| near(*a, *b, tol)), "{name} {k}: {:?} not {x:?}", s.x);
        assert!(!control || near(t.control, *c, tol), "{name} {k}: {} not {c}", t.control);
        assert_eq!((t.iteration, t.residual), (k + 1, s.residual));
        let before = s.trace[k].evaluations;
        assert!(t.evaluations > before && t.evaluations <= s.counts.f);
    }
}

fn steps(name: &str, rows: &[Row], sys: Sys, x0: &[f64], o: &Options, tol: f64) {
    compare(name, rows, tol, true, &mut |k| {
        let o = Options { max_iter: k, ..o.clone() };
        solve(&mut sys.clone(), x0, &o, &mut never).unwrap()
    });
}

#[test]
fn newton_line_search() {
    let o = exact(Method::NewtonLineSearch);
    steps("ds", NEWTON_DS, Sys::Ds, &[2.0, 0.5], &o, 1e-9);
    steps("atan", NEWTON_ATAN, Sys::Atan, &[20.0], &o, 1e-9);
    steps("far", NEWTON_FAR, Sys::Atan, &[1e4], &o, 1e-9);
    steps("powell", NEWTON_POWELL, Sys::Powell70, &[3.0, 1.0], &o, 1e-9);
    // least squares with a large residual: a double computation can lose half its digits
    steps("singular", NEWTON_SINGULAR, Sys::Flat, &[0.0, 0.0], &o, 1e-7);
    let s = Options { typx: vec![4.0, 0.5], typf: vec![1.0, 8.0], ..o.clone() };
    steps("scaled", NEWTON_SCALED, Sys::Powell70, &[3.0, 1.0], &s, 1e-9);
    steps("wave 0", NEWTON_WAVE_0, Sys::Wave(0.2), &[-9.0, 10.0], &o, 1e-6);
    steps("wave 1", NEWTON_WAVE_1, Sys::Wave(3.0), &[-9.0, 10.0], &o, 1e-6);
    steps("wave 2", NEWTON_WAVE_2, Sys::Wave(3.0), &[-3.0, 3.0], &o, 1e-6);
    steps("wave 3", NEWTON_WAVE_3, Sys::Wave(10.0), &[-3.0, 3.0], &o, 1e-6);
    steps("wave 4", NEWTON_WAVE_4, Sys::Wave(100.0), &[-5.0, 1.0], &o, 1e-6);
}

#[test]
fn deflation() {
    let mut o = exact(Method::NewtonLineSearch);
    o.deflate = vec![vec![1.0, 1.0]];
    steps("deflated", DEFLATED, Sys::Ds, &[2.0, 0.5], &o, 1e-9);
    // J singular at the start: the Levenberg step is turned round, away from (1, 1)
    steps("flat", DEFLATED_FLAT, Sys::Flat, &[0.0, 0.0], &o, 1e-7);
    o.deflate.push(vec![3.0, 3.0]);
    (o.typx, o.deflation_power, o.deflation_shift) = (vec![2.0, 0.5], 3.0, 0.25);
    steps("options", DEFLATED_OPTIONS, Sys::Ds, &[2.0, 0.5], &o, 1e-9);
}

#[test]
fn dogleg() {
    let o = |factor, auto_scale| Options { trust_factor: factor, auto_scale, ..exact(Method::NewtonDogleg) };
    steps("powell", DOGLEG, Sys::Powell70, &[3.0, 1.0], &o(0.25, true), 1e-9);
    steps("plain", DOGLEG_PLAIN, Sys::Ds, &[2.0, 0.5], &o(0.125, false), 1e-9);
    let s = Options { typx: vec![4.0], ..o(100.0, true) };
    steps("atan", DOGLEG_SCALED, Sys::Atan, &[20.0], &s, 1e-9);
    steps("singular", DOGLEG_SINGULAR, Sys::Flat, &[0.0, 0.0], &o(100.0, true), 1e-7);
}

#[test]
fn broyden() {
    let o = |r| Options { broyden_restart: r, ..exact(Method::Broyden) };
    steps("ds", BROYDEN, Sys::Ds, &[2.0, 0.5], &o(4), 1e-8);
    steps("atan", BROYDEN_ATAN, Sys::Atan, &[3.0], &o(0), 1e-9);
    steps("tri", BROYDEN_TRI, Sys::Tri, &[-1.0; 6], &o(0), 1e-9);
    let s = solve(&mut { Sys::Ds }, &[2.0, 0.5], &Options { max_iter: 9, ..o(4) }, &mut never).unwrap();
    let fresh = BROYDEN.iter().filter(|r| r.2 == StepKind::Newton).count();
    assert_eq!((s.counts.jacobians, s.counts.restarts), (fresh, fresh - 1));
    let o = Options { memory: 3, ..exact(Method::BroydenLimited) };
    steps("limited", LIMITED, Sys::Tri, &[-1.0; 6], &o, 1e-9);
    let s = solve(&mut { Sys::Tri }, &[-1.0; 6], &Options { max_iter: 7, ..o.clone() }, &mut never).unwrap();
    // starts at the steps 1, 4 and 7
    assert_eq!((s.counts.jv, s.counts.restarts), (3, 2));
    let o = Options { memory: 20, use_preconditioner: true, ..o };
    steps("preconditioned", LIMITED_PRECONDITIONED, Sys::Tri, &[1.0; 6], &o, 1e-9);
}

#[test]
fn newton_krylov() {
    let o = Options { gmres_m: 2, gmres_cycles: 2, ..exact(Method::NewtonKrylov) };
    // tol_f enters the forcing term
    let o = Options { tol_f: 1e-10, ..o };
    steps("tri", KRYLOV, Sys::Tri, &[1.0; 6], &o, 1e-8);
    let s = solve(&mut { Sys::Tri }, &[1.0; 6], &Options { max_iter: 4, ..o.clone() }, &mut never).unwrap();
    assert!(near(s.condition.unwrap(), KRYLOV_CONDITION, 1e-8), "{:?}", s.condition);
    steps("atan", KRYLOV_ATAN, Sys::Atan, &[20.0], &Options { gmres_m: 1, gmres_cycles: 1, ..o.clone() }, 1e-9);
    // m, cycles, eta0, eta_max, gamma, alpha, tol_f as in second.py
    for (rows, x, m, c, e, [g, a, tol_f]) in [
        (KRYLOV_FORCING_0, -1.0, 8, 1, [0.9, 0.95], [0.5, 1.2, 1e-2]),
        (KRYLOV_FORCING_1, 1.0, 8, 1, [0.5, 0.9], [0.5, 1.2, 1e-10]),
        (KRYLOV_FORCING_2, 1.0, 8, 1, [0.3, 0.3], [1.0, 1.5, 1e-10]),
        (KRYLOV_FORCING_3, -3.0, 2, 2, [0.3, 0.3], [0.9, 2.0, 1e-10]),
    ] {
        let o = Options { gmres_m: m, gmres_cycles: c, eta0: e[0], eta_max: e[1], ew_gamma: g, ew_alpha: a, tol_f, ..o.clone() };
        steps("forcing", rows, Sys::Tri, &[x; 8], &o, 1e-8);
    }
    let o = Options {
        gmres_m: 6,
        gmres_cycles: 1,
        eta0: 0.1,
        eta_max: 0.2,
        ew_gamma: 0.5,
        ew_alpha: 1.5,
        use_preconditioner: true,
        ..o
    };
    steps("options", KRYLOV_OPTIONS, Sys::Tri, &[1.0; 6], &o, 1e-8);
}

#[test]
fn bounds() {
    let o = |l: [f64; 2], u: [f64; 2]| Options {
        lower: l.to_vec(),
        upper: u.to_vec(),
        ..exact(Method::NewtonLineSearch)
    };
    steps("a", BOUNDED_DS, Sys::Ds, &[0.2, 0.5], &o([0.1, f64::NEG_INFINITY], [0.8, 3.0]), 1e-9);
    steps("b", BOUNDED_PRG, Sys::Ds, &[0.9, -0.5], &o([0.3, -2.0], [2.1, 1.3]), 1e-9);
    steps("c", BOUNDED_POWELL, Sys::Powell70, &[-2.9, -1.0], &o([-4.0, -2.6], [-1.3, 0.1]), 1e-9);
    steps("d", BOUNDED_GRR, Sys::Ds, &[2.2, 0.5], &o([1.6, 0.3], [3.8, 0.8]), 1e-9);
}

fn mix() -> impl Problem {
    from_fn(|x: &[f64], g: &mut [f64]| {
        g[0] = x[1].cos() / 2.0 + x[2] / 5.0;
        g[1] = x[0].sin() + x[1] / 4.0;
        g[2] = (-x[0] - x[1]).exp();
    })
}

#[test]
fn anderson() {
    let o = FixedPointOptions { memory: 2, tol_f: 0.0, ..FixedPointOptions::default() };
    let run = |o: &FixedPointOptions, k| {
        fixed_point(&mut mix(), &[1.0, 2.0, 3.0], &FixedPointOptions { max_iter: k, ..o.clone() }, &mut never).unwrap()
    };
    compare("plain", ANDERSON, 1e-8, true, &mut |k| run(&o, k));
    let o = FixedPointOptions { beta: 0.75, delay: 1, restart: 4, ..o };
    compare("options", ANDERSON_OPTIONS, 1e-8, true, &mut |k| run(&o, k));
}

#[test]
fn scalars() {
    let o = ScalarOptions { tol_f: 0.0, ..ScalarOptions::default() };
    let at = |k| ScalarOptions { max_iter: k, ..o.clone() };
    let mut cos = |x: f64| x.cos();
    compare("steffensen", STEFFENSEN, 1e-12, false, &mut |k| steffensen(&mut cos, 0.5, &at(k), &mut never).unwrap());
    let mut kinds = WEGSTEIN.to_vec();
    kinds[0].2 = StepKind::Plain;
    compare("wegstein", &kinds, 1e-12, false, &mut |k| wegstein(&mut cos, 0.5, &at(k), &mut never).unwrap());
    let mut kinds = WEGSTEIN_BOUNDED.to_vec();
    kinds[0].2 = StepKind::Plain;
    let b = |k| ScalarOptions { q_min: -0.2, q_max: 0.3, ..at(k) };
    compare("bounded", &kinds, 1e-12, false, &mut |k| wegstein(&mut cos, 0.5, &b(k), &mut never).unwrap());
}

#[test]
fn estimates() {
    let o = Options { max_iter: 0, final_jacobian: true, ..exact(Method::NewtonLineSearch) };
    for method in [Method::NewtonLineSearch, Method::NewtonDogleg, Method::Broyden] {
        let s = solve(&mut { Sys::Ds }, &[2.0, 0.5], &Options { method, ..o.clone() }, &mut never).unwrap();
        assert_eq!(s.status, Status::IterationLimit);
        assert!(near(s.error_estimate.unwrap(), DS_ERROR, 1e-12) && near(s.condition.unwrap(), DS_CONDITION, 1e-12));
        assert!(s.f[0] == 2.25 && s.residual == 2.25 && near(s.f[1], 1f64.exp() - 1.875, 1e-14));
    }
    let o = Options { typx: vec![4.0, 0.5], typf: vec![1.0, 8.0], ..o };
    let s = solve(&mut { Sys::Ds }, &[2.0, 0.5], &o, &mut never).unwrap();
    // the error is in the units of x whatever the scales; the condition number is that of the scaled matrix
    assert!(near(s.error_estimate.unwrap(), DS_ERROR, 1e-12));
    assert!(near(s.condition.unwrap(), DS_CONDITION_SCALED, 1e-12), "{:?}", s.condition);
    let s = solve(&mut { Sys::Flat }, &[0.0, 0.0], &Options { typx: vec![], typf: vec![], ..o }, &mut never).unwrap();
    assert_eq!((s.error_estimate, s.condition), (None, Some(f64::INFINITY)));
}

#[test]
fn roots_by_every_method() {
    // x of the Broyden tridiagonal system, n = 6, and x = cos x: 40-digit Newton (second.py)
    let all = [
        Method::NewtonLineSearch,
        Method::NewtonDogleg,
        Method::Broyden,
        Method::BroydenLimited,
        Method::NewtonKrylov,
    ];
    for method in all {
        let o = Options { method, tol_f: 1e-13, ..Options::default() };
        let s = solve(&mut { Sys::Tri }, &[-1.0; 6], &o, &mut never).unwrap();
        assert_eq!(s.status, Status::Converged, "{method:?}");
        assert!(s.x.iter().zip(TRI_ROOT[0].0).all(|(a, b)| (a - b).abs() < 1e-13), "{method:?} {:?}", s.x);
        let mut p = from_fn(|x: &[f64], f: &mut [f64]| f[0] = x[0] - x[0].cos());
        let s = solve(&mut p, &[0.5], &o, &mut never).unwrap();
        assert!((s.x[0] - COS_FIXED).abs() < 1e-13, "{method:?} {:?}", s.x);
    }
    let mut cos = |x: f64| x.cos();
    let o = ScalarOptions { tol_f: 1e-15, ..ScalarOptions::default() };
    // 0.7390851332151607 is also the published value (Dottie number)
    assert_eq!(COS_FIXED, 0.7390851332151607);
    for s in [steffensen(&mut cos, 0.5, &o, &mut never), wegstein(&mut cos, 0.5, &o, &mut never)] {
        let s = s.unwrap();
        assert!(s.status == Status::Converged && (s.x[0] - COS_FIXED).abs() < 1e-15);
        assert!(s.f[0].abs() <= 1e-15 && s.residual == s.f[0].abs());
    }
    for memory in [0, 1, 5] {
        let o = FixedPointOptions { memory, tol_f: 1e-15, ..FixedPointOptions::default() };
        let mut p = from_fn(|x: &[f64], g: &mut [f64]| g[0] = x[0].cos());
        let s = fixed_point(&mut p, &[0.5], &o, &mut never).unwrap();
        assert!(s.status == Status::Converged && (s.x[0] - COS_FIXED).abs() < 2e-15, "{memory} {s:?}");
    }
}

#[test]
fn error_estimates_of_fixed_points() {
    // the distance to the fixed point, to first order
    let o = |k| ScalarOptions { max_iter: k, ..ScalarOptions::default() };
    let mut cos = |x: f64| x.cos();
    let s = steffensen(&mut cos, 0.5, &ScalarOptions { tol_f: 1e-4, ..o(9) }, &mut never).unwrap();
    assert!(s.status == Status::Converged && s.error_estimate.is_some(), "{s:?}");
    assert!((s.error_estimate.unwrap() / (s.x[0] - COS_FIXED).abs() - 1.0).abs() < 0.1, "{s:?}");
    let s = wegstein(&mut cos, 0.5, &ScalarOptions { tol_f: 1e-3, typx: 2.0, ..o(9) }, &mut never).unwrap();
    assert!((s.error_estimate.unwrap() / (s.x[0] - COS_FIXED).abs() - 1.0).abs() < 0.1, "{s:?}");
    assert_eq!(s.residual, s.f[0].abs() / 2.0);
    // the third step's estimate is the length of the fourth step
    let o = FixedPointOptions { memory: 2, tol_f: 0.0, max_iter: 3, ..FixedPointOptions::default() };
    let s = fixed_point(&mut mix(), &[1.0, 2.0, 3.0], &o, &mut never).unwrap();
    let step = (0..3).fold(0.0f64, |m, i| m.max((ANDERSON[3].0[i] - ANDERSON[2].0[i]).abs()));
    assert!(near(s.error_estimate.unwrap(), step, 1e-8), "{s:?} {step}");
    // the condition number of the matrix of the two differences of G(x) - x
    let mut p = from_fn(|x: &[f64], g: &mut [f64]| {
        g[0] = 0.5 * x[0] + 1.0;
        g[1] = -2.0 * x[1] + 1.0;
    });
    let s = fixed_point(&mut p, &[0.0, 0.0], &FixedPointOptions { max_iter: 2, ..o }, &mut never).unwrap();
    assert!(near(s.condition.unwrap(), ANDERSON_CONDITION, 1e-9), "{s:?}");
}
