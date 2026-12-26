//! Statuses, counts, derivatives, errors: what SPEC.md promises, with numbers that follow by hand unless a source is named.
mod common;
use common::{mgh, never, pattern, problem, start};
use nu_opt_nonlinear_systems::*;

const ALL: [Method; 5] = [
    Method::NewtonLineSearch,
    Method::NewtonDogleg,
    Method::Broyden,
    Method::BroydenLimited,
    Method::NewtonKrylov,
];

fn with(method: Method) -> Options {
    Options { method, ..Options::default() }
}

/// 4 x0 + x1 = 6, x0 + 3 x1 = 7: x = (1, 2).
fn linear() -> impl Problem {
    from_fn(|x: &[f64], f: &mut [f64]| {
        f[0] = 4.0 * x[0] + x[1] - 6.0;
        f[1] = x[0] + 3.0 * x[1] - 7.0;
    })
}

#[test]
fn a_linear_system_takes_one_newton_step() {
    for m in [Method::NewtonLineSearch, Method::NewtonDogleg, Method::Broyden] {
        let s = solve(&mut linear(), &[8.0, -4.0], &Options { tol_f: 1e-6, ..with(m) }, &mut never).unwrap();
        assert_eq!((s.status, s.iterations), (Status::Converged, 1));
        assert!((s.x[0] - 1.0).abs() < 1e-6 && (s.x[1] - 2.0).abs() < 1e-6);
        // the start, 2 for J, the step, 2 for J at the end
        let c = Counts { f: 6, f_for_jacobian: 4, jacobians: 2, jv: 0, colors: 2, restarts: 0 };
        assert_eq!(s.counts, c);
        // |J|_1 = 5, |J^-1|_1 = 5/11
        assert!((s.condition.unwrap() - 25.0 / 11.0).abs() < 1e-6);
        assert_eq!(s.trace.len(), 2);
        assert_eq!((s.trace[0].residual, s.trace[0].evaluations), (22.0, 1));
        assert_eq!((s.trace[1].iteration, s.trace[1].evaluations), (1, 4));
        // |(1, 2) - (8, -4)| relative to max(|x_i|, 1): max(7 / 1, 6 / 2)
        assert!((s.trace[1].step - 7.0).abs() < 1e-5);
        assert!(!s.at_bound);
    }
    let s = solve(&mut linear(), &[8.0, -4.0], &Options { final_jacobian: false, trace_max: 1, ..with(ALL[0]) }, &mut never);
    let s = s.unwrap();
    assert!(s.counts.jacobians == s.iterations && s.trace.len() == 1);
}

#[test]
fn no_solution_gives_the_local_minimum() {
    for m in ALL {
        let mut p = from_fn(|x: &[f64], f: &mut [f64]| f[0] = x[0] * x[0] + 1.0);
        let s = solve(&mut p, &[3.0], &with(m), &mut never).unwrap();
        assert_eq!(s.status, Status::LocalMinimum, "{m:?} {s:?}");
        assert!(s.x[0].abs() < 1e-2 && s.residual >= 1.0, "{m:?} {:?}", s.x);
    }
    // stationary at the start: a first-order test cannot see more
    let mut p = from_fn(|x: &[f64], f: &mut [f64]| f[0] = x[0] * x[0] - 1.0);
    let o = Options { derivative: Derivative::Complex, ..with(ALL[0]) };
    assert_eq!(solve(&mut p, &[0.0], &o, &mut never).unwrap_err(), Error::Unsupported("the problem has no f_complex"));
}

#[test]
fn small_steps_are_never_called_converged() {
    for m in ALL {
        // a jump: no zero, |F| >= 1
        let mut p = from_fn(|x: &[f64], f: &mut [f64]| f[0] = if x[0] > 0.3 { x[0] + 1.0 } else { x[0] - 1.6 });
        let s = solve(&mut p, &[1.0], &with(m), &mut never).unwrap();
        assert!(s.status != Status::Converged && s.residual >= 1.3, "{m:?} {s:?}");
        // a large tol_x stops early, with the residual that is there
        let o = Options { tol_x: 10.0, tol_f: 1e-10, ..with(m) };
        let s = solve(&mut { problem(0) }, &[-1.2, 1.0], &o, &mut never).unwrap();
        assert!(s.status == Status::StepTooSmall && s.residual > 1e-10 && s.iterations <= 1, "{m:?} {s:?}");
    }
}

#[test]
fn limits_domains_and_stops() {
    for m in ALL {
        let o = Options { max_evals: 7, ..with(m) };
        let s = solve(&mut { problem(0) }, &[-1.2, 1.0], &o, &mut never).unwrap();
        assert!(s.status == Status::EvaluationLimit && s.counts.f <= 7);
        let s = solve(&mut { problem(0) }, &[-1.2, 1.0], &Options { max_iter: 2, ..with(m) }, &mut never).unwrap();
        assert!(s.status == Status::IterationLimit && s.iterations == 2);
        let mut nan = from_fn(|_: &[f64], f: &mut [f64]| f[0] = f64::NAN);
        let s = solve(&mut nan, &[1.0], &with(m), &mut never).unwrap();
        assert!(s.status == Status::NonFinite && s.x == [1.0] && s.residual.is_nan() && s.trace.is_empty());
        // ln x = 0 from 3: the full Newton step 3 - 3 ln 3 < 0 leaves the domain
        let mut p = from_fn(|x: &[f64], f: &mut [f64]| f[0] = x[0].ln());
        let s = solve(&mut p, &[3.0], &with(m), &mut never).unwrap();
        assert!(s.status == Status::Converged && (s.x[0] - 1.0).abs() < 1e-9, "{m:?} {s:?}");
        let mut k = 0;
        let r = solve(&mut { problem(0) }, &[-1.2, 1.0], &with(m), &mut || {
            k += 1;
            k > 5
        });
        assert_eq!(r.unwrap_err(), Error::Cancelled);
        struct Stop(usize);
        impl Problem for Stop {
            fn f(&mut self, x: &[f64], f: &mut [f64]) -> Result<(), EvalError> {
                self.0 += 1;
                mgh(0, x, f);
                if self.0 > 5 { Err(EvalError::Abort) } else { Ok(()) }
            }
        }
        assert_eq!(solve(&mut Stop(0), &[-1.2, 1.0], &with(m), &mut never).unwrap_err(), Error::Aborted);
    }
}

/// x_i^2 + x_(i+1) - i with a complex continuation; `k` points at a time counted.
struct Squares {
    batches: Vec<usize>,
}

impl Problem for Squares {
    fn f(&mut self, x: &[f64], f: &mut [f64]) -> Result<(), EvalError> {
        let n = x.len();
        (0..n).for_each(|i| f[i] = x[i] * x[i] + if i + 1 < n { x[i + 1] } else { 0.0 } - i as f64);
        Ok(())
    }
    fn f_columns(&mut self, xs: &[f64], k: usize, out: &mut [f64]) -> Result<(), EvalError> {
        self.batches.push(k);
        let n = xs.len() / k;
        xs.chunks(n).zip(out.chunks_mut(n)).try_for_each(|(x, o)| self.f(x, o))
    }
    fn f_complex(&mut self, re: &[f64], im: &[f64], a: &mut [f64], b: &mut [f64]) -> Result<(), EvalError> {
        self.f(re, a)?;
        let n = re.len();
        (0..n).for_each(|i| {
            a[i] -= im[i] * im[i];
            b[i] = 2.0 * re[i] * im[i] + if i + 1 < n { im[i + 1] } else { 0.0 };
        });
        Ok(())
    }
}

#[test]
fn difference_jacobians() {
    let x = [3.0, -0.5, 0.0, 200.0, -7.0];
    let typx = vec![1.0, 1.0, 4.0, 1.0, 16.0];
    let o = Options { typx: typx.clone(), batch: 2, pattern: Pattern::banded(5, 0, 1).ok(), ..Options::default() };
    let mut p = Squares { batches: vec![] };
    let (j, c) = jacobian(&mut p, &x, &o, &mut never).unwrap();
    let j = j.unwrap();
    assert_eq!((c.f, c.f_for_jacobian, c.colors, c.jacobians), (3, 2, 2, 1));
    assert_eq!(p.batches, [2]);
    let (dense, c) = jacobian(&mut p, &x, &Options { pattern: None, ..o.clone() }, &mut never).unwrap();
    assert_eq!((c.f, c.colors), (6, 5));
    assert_eq!(p.batches, [2, 2, 2, 1]);
    assert_eq!(dense.unwrap(), j);
    for k in 0..5 {
        assert!((j[k * 5 + k] - 2.0 * x[k]).abs() < 2e-6 * x[k].abs().max(1.0), "{k}");
        assert!(k == 0 || (j[k * 5 + k - 1] - 1.0).abs() < 1e-3);
        assert!((0..5).all(|i| i == k || i + 1 == k || j[k * 5 + i] == 0.0));
    }
    // the points: x + h, h = sqrt(eps) max(|x|, typx) with the sign of x; the other side at a bound
    let r = f64::EPSILON.sqrt();
    let mut seen = vec![];
    let mut q = from_fn(|x: &[f64], f: &mut [f64]| {
        seen.push(x.to_vec());
        f.copy_from_slice(x);
    });
    let upper = vec![3.0, 9.0, 9.0, 900.0, 9.0];
    jacobian(&mut q, &x, &Options { pattern: None, upper, ..o.clone() }, &mut never).unwrap();
    drop(q);
    let h = [-3.0 * r, -r, 4.0 * r, 200.0 * r, -16.0 * r];
    for k in 0..5 {
        assert!((0..5).all(|i| seen[k + 1][i] == if i == k { x[i] + h[i] } else { x[i] }), "{k} {seen:?}");
    }
    let o = Options { derivative: Derivative::Complex, ..o };
    let (j, c) = jacobian(&mut p, &x, &o, &mut never).unwrap();
    let j = j.unwrap();
    assert_eq!((c.f, c.f_for_jacobian), (3, 2));
    (0..5).for_each(|k| assert!(j[k * 5 + k] == 2.0 * x[k] && (k == 0 || j[k * 5 + k - 1] == 1.0)));
    // the other side when F is not defined on the first one: sqrt(1 - x) at 1 - 1e-9
    let mut p = from_fn(|x: &[f64], f: &mut [f64]| f[0] = (1.0 - x[0]).sqrt());
    let (j, c) = jacobian(&mut p, &[1.0 - 1e-9], &Options::default(), &mut never).unwrap();
    let h = r * (1.0 - 1e-9);
    let want = ((1e-9f64 + h).sqrt() - 1e-9f64.sqrt()) / -h;
    assert!((j.unwrap()[0] / want - 1.0).abs() < 1e-6 && c.f == 3);
}

#[test]
fn coloured_equals_dense() {
    for (k, n) in [(8, 40), (12, 41), (13, 60)] {
        let x = start(k, n, 1.3);
        let o = Options { pattern: pattern(k, n), ..Options::default() };
        let (a, ca) = jacobian(&mut { problem(k) }, &x, &o, &mut never).unwrap();
        let (b, cb) = jacobian(&mut { problem(k) }, &x, &Options::default(), &mut never).unwrap();
        let (a, b) = (a.unwrap(), b.unwrap());
        assert!(a.iter().zip(&b).all(|(a, b)| (a - b).abs() < 1e-6));
        // bandwidth + 1 colours
        assert_eq!((ca.colors, cb.colors), (if k == 13 { 7 } else { 3 }, n));
    }
    // an arrow pointing down-right: 2 colours by the natural order; one full row needs n
    let n = 9;
    let (mut ptr, mut rows) = (vec![0], vec![]);
    (0..n - 1).for_each(|j| {
        rows.push(j);
        ptr.push(rows.len());
    });
    rows.extend(0..n);
    ptr.push(rows.len());
    let (c, k) = color_columns(&Pattern::new(n, ptr, rows).unwrap(), &mut never).unwrap();
    assert!(k == 2 && c[..n - 1].iter().all(|v| *v == c[0]) && c[n - 1] != c[0]);
    let full = Pattern::banded(4, 3, 3).unwrap();
    assert_eq!((color_columns(&full, &mut never).unwrap().1, full.len(), full.n(), full.rows()[5], full.is_empty()), (4, 16, 4, 1, false));
    // columns {0,1}, {2,3}, {1,2}, {0,3}: a cycle of length 4, which the greedy order 0, 1, 2, 3 colours with 2
    let p = Pattern::new(4, vec![0, 2, 4, 6, 8], vec![0, 1, 2, 3, 1, 2, 0, 3]).unwrap();
    assert_eq!(color_columns(&p, &mut never), Ok((vec![0, 0, 1, 1], 2)));
    assert_eq!(color_columns(&p, &mut || true), Err(Error::Cancelled));
    // the natural order gives 3 colours, the longest column first 2, which is the longest row
    let p = Pattern::new(4, vec![0, 1, 2, 4, 6], vec![0, 1, 0, 2, 1, 2]).unwrap();
    assert_eq!(color_columns(&p, &mut never).unwrap().1, 2);
}

#[test]
fn a_permuted_band_is_solved_as_a_band() {
    // broyden tridiagonal with the variables and equations in another order; n^2 would need 80 n^2 bytes
    let n = 5000;
    let at = |i: usize| i * 1237 % n;
    let mut cols = vec![vec![]; n];
    for i in 0..n {
        for j in [i.wrapping_sub(1), i, i + 1] {
            if j < n {
                cols[at(j)].push(at(i));
            }
        }
    }
    let (mut ptr, mut rows) = (vec![0], vec![]);
    for mut c in cols {
        c.sort();
        rows.extend(c);
        ptr.push(rows.len());
    }
    let mut p = from_fn(|x: &[f64], f: &mut [f64]| {
        let y: Vec<f64> = (0..n).map(|i| x[at(i)]).collect();
        let mut g = vec![0.0; n];
        mgh(12, &y, &mut g);
        (0..n).for_each(|i| f[at(i)] = g[i]);
    });
    let o = Options { pattern: Pattern::new(n, ptr, rows).ok(), max_memory: 100_000_000, ..Options::default() };
    let s = solve(&mut p, &vec![-1.0; n], &o, &mut never).unwrap();
    assert!(s.status == Status::Converged && s.counts.colors <= 5, "{:?}", s.counts);
    let t = Options { pattern: pattern(12, n), ..Options::default() };
    let t = solve(&mut { problem(12) }, &vec![-1.0; n], &t, &mut never).unwrap();
    assert!((0..n).all(|i| (s.x[at(i)] - t.x[i]).abs() < 1e-9));
}

#[test]
fn bounded_problems() {
    // More-Garbow-Hillstrom 1: the zero (1, 1) inside, on the edge, outside
    let run = |l: Vec<f64>, u: Vec<f64>| {
        solve(&mut { problem(0) }, &[-1.2, 1.0], &Options { lower: l, upper: u, ..Options::default() }, &mut never).unwrap()
    };
    let s = run(vec![-2.0, -2.0], vec![3.0, 3.0]);
    assert!(s.status == Status::Converged && !s.at_bound && (s.x[0] - 1.0).abs() < 1e-8);
    let s = run(vec![], vec![1.0, 1.0]);
    assert!(s.status == Status::Converged && s.at_bound && s.residual <= 1e-10, "{s:?}");
    // min (1 - x)^2 + 100 (y - x^2)^2 for x <= 1/2: x = 1/2, y = 1/4, residual 1/2
    let s = run(vec![], vec![0.5, f64::INFINITY]);
    assert!(s.status == Status::LocalMinimum && s.at_bound, "{s:?}");
    assert!(s.x[0] == 0.5 && (s.x[1] - 0.25).abs() < 1e-7 && (s.residual - 0.5).abs() < 1e-9, "{s:?}");
    // the start is moved into the box; l = u fixes a variable
    let s = run(vec![0.5, 0.25], vec![0.5, 9.0]);
    assert!(s.status == Status::LocalMinimum && s.x[0] == 0.5 && (s.x[1] - 0.25).abs() < 1e-7, "{s:?}");
}

#[test]
fn several_solutions() {
    // x^3 - 6 x^2 + 11 x - 6 = 0: 1, 2, 3
    let mut p = from_fn(|x: &[f64], f: &mut [f64]| f[0] = ((x[0] - 6.0) * x[0] + 11.0) * x[0] - 6.0);
    let all = find_solutions(&mut p, &[0.0], 4, &Options::default(), &mut never).unwrap();
    let mut x: Vec<f64> = all.iter().filter(|s| s.status == Status::Converged).map(|s| s.x[0]).collect();
    x.sort_by(f64::total_cmp);
    assert!(x.len() == 3 && x.iter().zip([1.0, 2.0, 3.0]).all(|(a, b)| (a - b).abs() < 1e-9), "{x:?}");
    assert!(all.len() == 4 && all[3].status != Status::Converged);
    // a double zero is not found twice
    let mut p = from_fn(|x: &[f64], f: &mut [f64]| f[0] = (x[0] - 1.0).powi(2));
    let all = find_solutions(&mut p, &[0.0], 3, &Options::default(), &mut never).unwrap();
    assert!(all.len() == 1 && all[0].status == Status::Converged, "{all:?}");
}

#[test]
fn anderson_solves_a_linear_map_in_n_plus_1_steps() {
    // Walker and Ni, Theorem 2.2: x_(n+1) = G(the GMRES solution)
    let mut p = from_fn(|x: &[f64], g: &mut [f64]| {
        g[0] = 0.4 * x[0] + 0.3 * x[1] - 1.0;
        g[1] = -0.2 * x[0] + 0.1 * x[1] + 0.5 * x[2] + 2.0;
        g[2] = 0.6 * x[1] - 0.7 * x[2] + 0.5;
    });
    let o = |memory| FixedPointOptions { memory, tol_f: 1e-12, ..FixedPointOptions::default() };
    for m in [3, 7] {
        let s = fixed_point(&mut p, &[1.0, -1.0, 4.0], &o(m), &mut never).unwrap();
        assert_eq!((s.status, s.iterations, s.counts.f, s.counts.restarts), (Status::Converged, 4, 5, 0));
    }
    assert!(fixed_point(&mut p, &[1.0, -1.0, 4.0], &o(0), &mut never).unwrap().iterations > 20);
}

#[test]
fn fixed_point_options() {
    // the safeguard: G jumps to a far value where the accelerated step lands
    let far = |growth| {
        let mut k = 0;
        let mut p = from_fn(|x: &[f64], g: &mut [f64]| {
            k += 1;
            g[0] = if k == 3 { x[0] + 5.0 } else { 0.5 * x[0] };
        });
        let o = FixedPointOptions { growth, max_iter: 3, tol_f: 0.0, ..FixedPointOptions::default() };
        fixed_point(&mut p, &[2.0], &o, &mut never).unwrap()
    };
    // x: 2, 1 (F = -1/2), then the secant step lands on 0 where F reads 5 = 10 |F|
    let (kept, refused) = (far(10.0), far(9.9));
    assert_eq!((kept.counts.restarts, kept.trace[2].kind), (0, StepKind::Accelerated));
    assert_eq!((refused.counts.restarts, refused.trace[2].kind, refused.trace[2].residual), (1, StepKind::Plain, 0.25));
    assert_eq!(refused.trace[2].step, 0.5);
    // max_condition 1: one difference at a time, the same as memory 1
    let run = |memory, max_condition, typx: f64| {
        let mut p = from_fn(|x: &[f64], g: &mut [f64]| {
            g[0] = 0.5 * x[1].cos();
            g[1] = 0.3 * x[0].sin() + 1.0;
        });
        let typx = vec![typx; 2];
        let o = FixedPointOptions { memory, max_condition, max_iter: 4, tol_f: 0.0, typx, ..FixedPointOptions::default() };
        fixed_point(&mut p, &[2.0, 2.0], &o, &mut never).unwrap()
    };
    assert_eq!(run(2, 1.0, 1.0).x, run(1, 1e10, 1.0).x);
    assert_ne!(run(2, 1e10, 1.0).x, run(1, 1e10, 1.0).x);
    let s = run(2, 1e10, 8.0);
    assert_eq!(s.residual, s.f[0].abs().max(s.f[1].abs()) / 8.0);
    // outside the domain at x + F: shorter plain steps
    let mut p = from_fn(|x: &[f64], g: &mut [f64]| g[0] = if x[0] > 3.0 { f64::NAN } else { 2.0 });
    let s = fixed_point(&mut p, &[-9.0], &FixedPointOptions::default(), &mut never).unwrap();
    assert!(s.status == Status::Converged && s.x == [2.0]);
    let mut p = from_fn(|x: &[f64], g: &mut [f64]| g[0] = if x[0] > 0.0 { f64::NAN } else { x[0] + 1.0 });
    let s = fixed_point(&mut p, &[0.0], &FixedPointOptions::default(), &mut never).unwrap();
    assert_eq!((s.status, s.x[0]), (Status::NonFinite, 0.0));
}

#[test]
fn scalar_statuses() {
    let o = ScalarOptions::default();
    let mut g = |x: f64| x + 1.0;
    let s = steffensen(&mut g, 0.0, &ScalarOptions { max_iter: 5, ..o.clone() }, &mut never).unwrap();
    assert_eq!((s.status, s.x[0], s.iterations, s.counts.f), (Status::IterationLimit, 5.0, 5, 6));
    let mut g = |x: f64| if x > 1.0 { f64::NAN } else { x + 0.75 };
    for f in [steffensen, wegstein] {
        assert_eq!(f(&mut g, 0.0, &o, &mut never).unwrap().status, Status::NonFinite);
        assert_eq!(f(&mut g, 2.0, &o, &mut never).unwrap().status, Status::NonFinite);
        assert_eq!(f(&mut g, 0.0, &o, &mut || true).unwrap_err(), Error::Cancelled);
        for bad in [
            ScalarOptions { tol_f: -1.0, ..o.clone() },
            ScalarOptions { typx: 0.0, ..o.clone() },
            ScalarOptions { q_min: 1.0, q_max: 0.0, ..o.clone() },
            ScalarOptions { q_min: f64::NAN, ..o.clone() },
        ] {
            assert!(matches!(f(&mut g, 0.0, &bad, &mut never), Err(Error::InvalidInput(_))));
        }
        assert!(matches!(f(&mut g, f64::NAN, &o, &mut never), Err(Error::InvalidInput(_))));
        // the relative step 1/2 is within tol_x: a stop, not a zero
        let s = f(&mut |x: f64| x + 1.0, 1.0, &ScalarOptions { tol_x: 0.5, ..o.clone() }, &mut never).unwrap();
        assert_eq!((s.status, s.x[0], s.residual, s.trace[1].step), (Status::StepTooSmall, 2.0, 1.0, 0.5));
    }
}

#[test]
fn wrong_input() {
    let d = Options::default;
    let run = |x0: &[f64], o: Options| solve(&mut linear(), x0, &o, &mut never).map(|s| s.status);
    let x = [0.0, 0.0];
    let deflate = vec![vec![1.0, 2.0]];
    let invalid = [
        Options { typx: vec![1.0], ..d() },
        Options { typf: vec![1.0, -1.0], ..d() },
        Options { lower: vec![0.0], ..d() },
        Options { lower: vec![1.0, 0.0], upper: vec![0.0, 1.0], ..d() },
        Options { upper: vec![f64::NAN, 0.0], ..d() },
        Options { lower: vec![f64::INFINITY, 0.0], ..d() },
        Options { tol_f: f64::NAN, ..d() },
        Options { tol_x: -1.0, ..d() },
        Options { trust_factor: 0.0, ..d() },
        Options { batch: 0, ..d() },
        Options { memory: 0, ..d() },
        Options { gmres_m: 0, ..d() },
        Options { eta_max: 1.0, ..d() },
        Options { ew_alpha: 1.0, ..d() },
        Options { ew_gamma: 1.5, ..d() },
        Options { deflation_power: 0.5, ..d() },
        Options { deflation_shift: -1.0, ..d() },
        Options { deflate: vec![vec![0.0, 0.0]], ..d() },
        Options { deflate: vec![vec![1.0]], ..d() },
        Options { pattern: Pattern::banded(3, 1, 1).ok(), ..d() },
    ];
    for o in invalid {
        assert!(matches!(run(&x, o.clone()), Err(Error::InvalidInput(_))), "{o:?}");
    }
    assert!(matches!(run(&[], d()), Err(Error::InvalidInput(_))));
    assert!(matches!(run(&[f64::INFINITY, 0.0], d()), Err(Error::InvalidInput(_))));
    // a wide band: 10^5 rows of 2 10^4
    let mut rows = vec![vec![0, 20000]];
    rows.extend((1..100_000).map(|i| vec![i]));
    let ptr = std::iter::once(0).chain(rows.iter().scan(0, |t, r| { *t += r.len(); Some(*t) })).collect();
    let wide = Pattern::new(100_000, ptr, rows.concat()).unwrap();
    let narrow = Options { pattern: Some(wide), max_iter: 0, max_memory: 100_000_000, ..d() };
    // the order found for it has a small band, so it fits
    assert_eq!(run(&vec![0.0; 100_000], narrow), Ok(Status::NonFinite));
    let small = Options { max_memory: 100, ..d() };
    assert_eq!(run(&x, small), Err(Error::TooLarge));
    for m in &ALL[1..] {
        let b = Options { lower: vec![0.0, 0.0], ..with(*m) };
        assert!(matches!(run(&x, b), Err(Error::Unsupported(_))));
        assert!(matches!(run(&x, Options { deflate: deflate.clone(), ..with(*m) }), Err(Error::Unsupported(_))));
    }
    let missing = [
        Options { derivative: Derivative::User, ..d() },
        Options { user_jv: true, ..with(Method::NewtonKrylov) },
        Options { use_preconditioner: true, ..with(Method::BroydenLimited) },
    ];
    for (o, t) in missing.into_iter().zip(["jacobian", "jv", "preconditioner"]) {
        let e = run(&x, o).unwrap_err();
        assert_eq!(e.to_string(), format!("not supported: the problem has no {t}"));
    }
    // sizes are checked before anything is allocated
    let big = vec![0.0; 1 << 20];
    let two = Options { max_memory: 1 << 31, ..d() };
    let mut p = from_fn(|_: &[f64], _: &mut [f64]| panic!("not reached"));
    assert_eq!(solve(&mut p, &big, &two, &mut never).unwrap_err(), Error::TooLarge);
    assert_eq!(Pattern::banded(1 << 40, 1 << 39, 1 << 39), Err(Error::TooLarge));
    for (n, p, r) in [
        (0, vec![0], vec![]),
        (2, vec![0, 1], vec![0]),
        (2, vec![0, 2, 1], vec![0]),
        (2, vec![0, 1, 2], vec![0, 2]),
        (2, vec![0, 2, 2], vec![1, 1]),
        (usize::MAX, vec![0], vec![]),
    ] {
        assert!(Pattern::new(n, p, r).is_err());
    }
    assert!(fixed_point(&mut linear(), &x, &FixedPointOptions { beta: 0.0, ..Default::default() }, &mut never).is_err());
}

#[test]
fn powell_badly_scaled() {
    // published zero (More, Garbow, Hillstrom, problem 3): 1.098... 1e-5, 9.106...
    let s = solve(&mut { problem(2) }, &[0.0, 1.0], &Options::default(), &mut never).unwrap();
    assert!(s.status == Status::Converged && (s.x[0] * 1e5 - 1.098).abs() < 1e-3 && (s.x[1] - 9.106).abs() < 1e-3);
}

/// Broyden's tridiagonal system in the variables t_i z_i, divided by u_i, with a diagonal preconditioner and exact J v.
struct Scaled {
    t: Vec<f64>,
    u: Vec<f64>,
}

impl Problem for Scaled {
    fn f(&mut self, z: &[f64], f: &mut [f64]) -> Result<(), EvalError> {
        let x: Vec<f64> = z.iter().zip(&self.t).map(|(z, t)| z * t).collect();
        mgh(12, &x, f);
        f.iter_mut().zip(&self.u).for_each(|(f, u)| *f /= u);
        Ok(())
    }
    fn jv(&mut self, z: &[f64], v: &[f64], out: &mut [f64]) -> Result<(), EvalError> {
        let n = z.len();
        let w: Vec<f64> = v.iter().zip(&self.t).map(|(v, t)| v * t).collect();
        for i in 0..n {
            let (l, r) = (if i > 0 { w[i - 1] } else { 0.0 }, if i + 1 < n { w[i + 1] } else { 0.0 });
            out[i] = ((3.0 - 4.0 * z[i] * self.t[i]) * w[i] - l - 2.0 * r) / self.u[i];
        }
        Ok(())
    }
    fn precondition(&mut self, _z: &[f64], v: &[f64], out: &mut [f64]) -> Result<(), EvalError> {
        (0..v.len()).for_each(|i| out[i] = v[i] * self.u[i] / self.t[i] / (4.0 + i as f64));
        Ok(())
    }
}

#[test]
fn typical_sizes_are_a_change_of_variables() {
    // (the pattern is factorised as a band only for n >= 16; la.rs tests that part)
    // powers of two: every operation is the same up to the exponent, so the iterates agree to the last bit
    let (t, u) = (vec![4.0, 0.25, 1024.0, 1.0, 0.5], vec![0.125, 1.0, 64.0, 2.0, 0.5]);
    let one = vec![1.0; 5];
    let z0 = [-1.0, -0.875, -1.125, -1.0, -0.75];
    let x0: Vec<f64> = z0.iter().zip(&t).map(|(z, t)| z * t).collect();
    for m in ALL {
        for flag in [false, true] {
            let pattern = if flag { Pattern::banded(5, 1, 1).ok() } else { None };
            let o = Options { user_jv: flag, use_preconditioner: flag, pattern, tol_f: 1e-9, ..with(m) };
            let a = solve(&mut Scaled { t: t.clone(), u: u.clone() }, &z0, &o, &mut never).unwrap();
            let o = Options { typx: t.clone(), typf: u.clone(), ..o };
            let b = solve(&mut Scaled { t: one.clone(), u: one.clone() }, &x0, &o, &mut never).unwrap();
            // the matrix-free methods need not get there with scales like these
            assert!(a.status == Status::Converged || !ALL[..3].contains(&m), "{a:?}");
            assert_eq!((a.status, a.counts, a.residual, a.condition), (b.status, b.counts, b.residual, b.condition), "{m:?}");
            assert!((0..5).all(|i| a.x[i] * t[i] == b.x[i] && a.f[i] * u[i] == b.f[i]), "{m:?}");
        }
    }
}

#[test]
fn error_estimates_are_right_to_first_order() {
    let exact = solve(&mut { problem(12) }, &[-1.0; 8], &Options { tol_f: 1e-15, ..with(ALL[0]) }, &mut never).unwrap();
    for m in [ALL[0], ALL[1], ALL[2], ALL[4]] {
        let s = solve(&mut { problem(12) }, &[-1.0; 8], &Options { tol_f: 1e-3, ..with(m) }, &mut never).unwrap();
        let e = s.x.iter().zip(&exact.x).fold(0.0f64, |m, (a, b)| m.max((a - b).abs()));
        assert!(e > 1e-9 && (s.error_estimate.unwrap() / e - 1.0).abs() < 0.03, "{m:?} {e} {:?}", s.error_estimate);
    }
}

#[test]
fn a_preconditioner_helps_krylov_on_a_laplacian() {
    // discrete boundary value problem, n = 200; P solves the tridiagonal part (2, -1) exactly
    struct P;
    impl Problem for P {
        fn f(&mut self, x: &[f64], f: &mut [f64]) -> Result<(), EvalError> {
            mgh(8, x, f);
            Ok(())
        }
        fn precondition(&mut self, _x: &[f64], v: &[f64], out: &mut [f64]) -> Result<(), EvalError> {
            let n = v.len();
            let mut c = vec![0.0; n];
            let mut d = 2.0;
            out[0] = v[0] / d;
            for i in 1..n {
                c[i] = -1.0 / d;
                d = 2.0 + c[i];
                out[i] = (v[i] + out[i - 1]) / d;
            }
            (0..n - 1).rev().for_each(|i| out[i] -= c[i + 1] * out[i + 1]);
            Ok(())
        }
    }
    let x0 = start(8, 200, 10.0);
    for m in [Method::NewtonKrylov, Method::BroydenLimited] {
        let s = solve(&mut P, &x0, &Options { use_preconditioner: true, ..with(m) }, &mut never).unwrap();
        assert!(s.status == Status::Converged && s.counts.f < 60, "{m:?} {:?}", s.counts);
    }
}

#[test]
fn the_options_of_the_minimum_test() {
    let run = |o: &Options| {
        let mut p = from_fn(|x: &[f64], f: &mut [f64]| {
            f[0] = x[0] * x[0] + 1.0;
        });
        solve(&mut p, &[3.0], o, &mut never).unwrap().status
    };
    for m in ALL {
        assert_eq!(run(&with(m)), Status::LocalMinimum, "{m:?}");
        assert_ne!(run(&Options { tol_g: 0.0, ..with(m) }), Status::LocalMinimum, "{m:?}");
    }
    // the matrix-free methods need one Jacobian for it
    for m in &ALL[3..] {
        let s = run(&Options { diagnose_max_n: 0, ..with(*m) });
        assert!([Status::StepTooSmall, Status::LinearSolveFailed].contains(&s), "{m:?} {s:?}");
    }
}

#[test]
fn gmres_1_cannot_solve_a_rotation() {
    // J = (0 1; -1 0), F(0) = (-1, 0): J F is orthogonal to F, so GMRES(1) makes no progress and GMRES(2) is exact
    let run = |gmres_m| {
        let mut p = from_fn(|x: &[f64], f: &mut [f64]| (f[0], f[1]) = (x[1] - 1.0, -x[0]));
        solve(&mut p, &[0.0, 0.0], &Options { gmres_m, ..with(Method::NewtonKrylov) }, &mut never).unwrap()
    };
    let s = run(1);
    assert!(s.status == Status::LinearSolveFailed && s.iterations == 0 && s.residual == 1.0, "{s:?}");
    assert_eq!(run(2).status, Status::Converged);
}

#[test]
fn what_made_the_steps() {
    let kinds = |s: &Solution| s.trace.iter().map(|r| r.kind).collect::<Vec<_>>();
    use StepKind::*;
    for (m, k) in ALL.iter().zip([Newton, Dogleg, Newton, Broyden, Krylov]) {
        let s = solve(&mut { problem(12) }, &[-1.0; 6], &with(*m), &mut never).unwrap();
        assert!(s.status == Status::Converged && kinds(&s)[..2] == [Start, k], "{m:?} {:?}", kinds(&s));
        assert!(*m != Method::Broyden || kinds(&s)[2] == Broyden);
    }
    // J = 0 in the second row at the start: Levenberg's step, x0 as by Newton and x1 unmoved by its zero column
    let mut p = from_fn(|x: &[f64], f: &mut [f64]| (f[0], f[1]) = (x[0] - 2.0, x[1] * x[1] * x[0]));
    let s = solve(&mut p, &[0.0, 1.0], &with(ALL[0]), &mut never).unwrap();
    assert_eq!((s.status, kinds(&s)[1]), (Status::Converged, Perturbed), "{:?}", kinds(&s));
    // bounds: a projected Newton step; minimum of |F| on the bound x1 = 0 reached in the free variable
    let mut p = from_fn(|x: &[f64], f: &mut [f64]| (f[0], f[1]) = (x[0] + x[1] - 1.0, x[0] - x[1] - 3.0));
    let o = Options { lower: vec![-9.0, 0.0], ..with(ALL[0]) };
    let s = solve(&mut p, &[5.0, 4.0], &o, &mut never).unwrap();
    // F = (x0 - 1, x0 - 3) on it: x0 = 2
    assert!(s.status == Status::LocalMinimum && s.at_bound && (s.x[0] - 2.0).abs() < 1e-6 && s.x[1] == 0.0, "{s:?}");
    assert_eq!(kinds(&s), [Start, Projected]);
    // from (2.2, 0) the projected step only gives |F|^2 = 2 for 2.08: the step in the free variable is taken
    let s = solve(&mut p, &[2.2, 0.0], &o, &mut never).unwrap();
    assert!(s.status == Status::LocalMinimum && (s.x[0] - 2.0).abs() < 1e-6 && kinds(&s)[1] == Reduced, "{s:?}");
}

#[test]
fn limits_of_wegstein() {
    // g = x/2 + 1, zero 2: x = 0, 1, then q = 0.5 / (0.5 - 1) = -1 gives 2 at once, q = -0.5 gives -0.5 + 1.5 * 1.5
    let run = |q_min, q_max| {
        let o = ScalarOptions { q_min, q_max, ..ScalarOptions::default() };
        let s = wegstein(&mut |x| 0.5 * x + 1.0, 0.0, &o, &mut never).unwrap();
        (s.status, s.trace[2].control, s.trace[2].residual)
    };
    assert_eq!(run(f64::NEG_INFINITY, f64::INFINITY), (Status::Converged, -1.0, 0.0));
    // |g(1.75) - 1.75| = 0.125
    assert_eq!(run(-0.5, f64::INFINITY), (Status::Converged, -0.5, 0.125));
    // q = -1.5: x = -1.5 + 2.5 * 1.5 = 2.25
    assert_eq!(run(-9.0, -1.5), (Status::Converged, -1.5, 0.125));
}

#[test]
fn a_rough_double_zero_is_reported_once() {
    // (x - 1)^2 with tol_f = 1e-6: known to about 1e-3 only, so 1e-5 (relative) does not tell the second search's
    // result from the first; the error estimates do
    let mut p = from_fn(|x: &[f64], f: &mut [f64]| f[0] = (x[0] - 1.0) * (x[0] - 1.0));
    let o = Options { tol_f: 1e-6, ..with(ALL[0]) };
    let s = find_solutions(&mut p, &[3.0], 5, &o, &mut never).unwrap();
    let again = solve(&mut p, &[3.0], &Options { deflate: vec![s[0].x.clone()], ..o }, &mut never).unwrap();
    assert!(again.status == Status::Converged && (again.x[0] - s[0].x[0]).abs() > 1e-4);
    assert_eq!((s.len(), s[0].status), (1, Status::Converged));
}

#[test]
fn broyden_with_a_band_makes_broyden_steps() {
    // the pattern makes only the differences cheaper: the same kinds of steps, 3 evaluations per Jacobian and not n
    let run = |n, pattern, broyden_restart| {
        let o = Options { pattern, broyden_restart, ..with(Method::Broyden) };
        solve(&mut { problem(12) }, &vec![-1.0; n], &o, &mut never).unwrap()
    };
    let kinds = |s: &Solution| s.trace.iter().map(|r| r.kind).collect::<Vec<_>>();
    for n in [20, 100] {
        let (a, b) = (run(n, None, 0), run(n, Pattern::banded(n, 1, 1).ok(), 0));
        assert!(a.status == Status::Converged && b.status == Status::Converged);
        assert_eq!((kinds(&a), a.iterations), (kinds(&b), b.iterations));
        assert!(kinds(&b)[1] == StepKind::Newton && kinds(&b)[2..].iter().all(|k| *k == StepKind::Broyden));
        // one Jacobian for the first step, one for the report
        assert_eq!((b.counts.jacobians, b.counts.restarts, b.counts.colors), (2, 0, 3));
        assert_eq!((a.counts.f_for_jacobian, b.counts.f_for_jacobian), (2 * n, 6));
        assert!(a.x.iter().zip(&b.x).all(|(p, q)| (p - q).abs() < 1e-9));
    }
    // the steps 1, 4, 7, ... with a new Jacobian
    let s = run(20, Pattern::banded(20, 1, 1).ok(), 3);
    assert!(s.trace[1..].iter().all(|r| (r.kind == StepKind::Newton) == (r.iteration % 3 == 1)), "{:?}", kinds(&s));
    assert_eq!(s.counts.restarts, (s.iterations - 1) / 3);
}

/// The scaled difference h that the solvers use at x > 0.
fn diff(x: f64) -> f64 {
    x + f64::EPSILON.sqrt() * x.max(1.0) - x
}

#[test]
fn a_group_whose_columns_need_different_sides() {
    let o = Options { pattern: Pattern::banded(3, 0, 0).ok(), ..Options::default() };
    // sqrt(1 - x0) needs the backward difference at 1, sqrt(x1) the forward one at 0; x2 is fine everywhere
    let edge = |x: &[f64], f: &mut [f64]| {
        f[0] = (1.0 - x[0]).sqrt() - 0.5;
        f[1] = x[1].sqrt() - 0.5;
        f[2] = x[2] * x[2] - 4.0;
    };
    let x = [1.0, 0.0, 3.0];
    let (j, c) = jacobian(&mut from_fn(edge), &x, &o, &mut never).unwrap();
    // sqrt(h) / h = 2^13 for h = 2^-26
    let h = diff(3.0);
    let j = j.unwrap();
    assert_eq!((j[0], j[4], j[8]), (-8192.0, 8192.0, ((3.0 + h) * (3.0 + h) - 9.0) / h));
    // the row that is not finite names its variable: one evaluation for the point, one for the group, one more
    assert_eq!((c.f, c.f_for_jacobian, c.colors), (3, 2, 1));
    let (dense, _) = jacobian(&mut from_fn(edge), &x, &Options::default(), &mut never).unwrap();
    assert_eq!(dense.unwrap(), j);
    let s = solve(&mut from_fn(edge), &x, &o, &mut never).unwrap();
    assert!(s.status == Status::Converged, "{s:?}");
    assert!(s.x.iter().zip([0.75, 0.25, 2.0]).all(|(a, b)| (a - b).abs() < 1e-9), "{s:?}");

    // a callback that refuses the whole point does not say which variable it was: then one at a time
    struct Whole;
    impl Problem for Whole {
        fn f(&mut self, x: &[f64], f: &mut [f64]) -> Result<(), EvalError> {
            if x[0] > 1.0 || x[1] < 0.0 {
                return Err(EvalError::NotFinite);
            }
            f[0] = (1.0 - x[0]).sqrt() - 0.5;
            f[1] = x[1].sqrt() - 0.5;
            f[2] = x[2] * x[2] - 4.0;
            Ok(())
        }
    }
    let (single, c) = jacobian(&mut Whole, &x, &o, &mut never).unwrap();
    // the point, the group, the group turned, then x0 twice, x1 and x2 once
    assert_eq!((single.unwrap(), c.f), (j, 7));
    let s = solve(&mut Whole, &x, &o, &mut never).unwrap();
    assert!(s.status == Status::Converged && (s.x[0] - 0.75).abs() < 1e-9 && (s.x[1] - 0.25).abs() < 1e-9);
    // no side at all
    let mut p = from_fn(|x: &[f64], f: &mut [f64]| {
        f.copy_from_slice(x);
        f[1] = if x[1] == 0.0 { 0.0 } else { f64::NAN };
    });
    assert_eq!(jacobian(&mut p, &x, &o, &mut never).unwrap().0, None);
}

#[test]
fn a_jacobian_with_bounds() {
    let p = || from_fn(|x: &[f64], f: &mut [f64]| (f[0], f[1]) = (x[0] * x[0] + x[1], x[0] - 3.0 * x[1]));
    let o = |l: [f64; 2], u: [f64; 2]| Options { lower: l.to_vec(), upper: u.to_vec(), ..Options::default() };
    let run = |o: &Options| jacobian(&mut p(), &[5.0, 2.0], o, &mut never);
    // J by columns: (2 x0, 1), (1, -3); at the bound x0 = 5 the difference is the backward one
    for (upper, sign) in [(9.0, 1.0), (5.0, -1.0)] {
        let j = run(&o([0.0, 0.0], [upper, 9.0])).unwrap().0.unwrap();
        let h = sign * 5.0 * f64::EPSILON.sqrt();
        assert!((j[0] - (10.0 + h)).abs() < 2e-7 && (j[0] - 10.0) * sign > 0.0, "{j:?}");
        assert!([1.0, 1.0, -3.0].iter().zip(&j[1..]).all(|(a, b)| (a - b).abs() < 2e-7), "{j:?}");
    }
    // outside the box, below and above
    let e = Err(Error::InvalidInput("x is outside the bounds"));
    assert_eq!(run(&o([0.0, 0.0], [1.0, 9.0])), e);
    assert_eq!(run(&o([0.0, 3.0], [9.0, 9.0])), e);
    // x1 cannot move
    let e = Err(Error::InvalidInput("no difference is possible for a variable with equal bounds"));
    assert_eq!(run(&o([0.0, 2.0], [9.0, 2.0])), e);
}

/// Rosenbrock's system with its Jacobian.
struct Rosen;
impl Problem for Rosen {
    fn f(&mut self, x: &[f64], f: &mut [f64]) -> Result<(), EvalError> {
        mgh(0, x, f);
        Ok(())
    }
    fn jacobian(&mut self, x: &[f64], j: &mut [f64]) -> Result<(), EvalError> {
        j.copy_from_slice(&[-1.0, -20.0 * x[0], 0.0, 10.0]);
        Ok(())
    }
}

#[test]
fn a_fixed_variable_leaves_no_estimates_by_differences() {
    // x1 = 1 fixed: the zero (1, 1) is regular
    let o = Options { lower: vec![-9.0, 1.0], upper: vec![9.0, 1.0], ..Options::default() };
    for final_jacobian in [true, false] {
        let s = solve(&mut Rosen, &[0.5, 0.0], &Options { final_jacobian, ..o.clone() }, &mut never).unwrap();
        assert!(s.status == Status::Converged && (s.x[0] - 1.0).abs() < 1e-9 && s.x[1] == 1.0 && s.at_bound, "{s:?}");
        assert_eq!((s.condition, s.error_estimate), (None, None));
    }
    // with J from the user they are there: |J|_1 = 21, J^-1 = (-1 0; -2 1/10), |J^-1|_1 = 3
    let s = solve(&mut Rosen, &[0.5, 0.0], &Options { derivative: Derivative::User, ..o }, &mut never).unwrap();
    assert!(s.status == Status::Converged && (s.condition.unwrap() - 63.0).abs() < 1e-6 && s.error_estimate.is_some());
}

#[test]
fn cancel_is_asked_often_enough() {
    // questions between two evaluations of F: the factorisation, Q (n / 8 of them) and the updates of the columns
    let n = 320;
    let (mut asked, mut calls) = (0usize, 0usize);
    let mut p = from_fn(|x: &[f64], f: &mut [f64]| {
        calls += 1;
        mgh(9, x, f);
    });
    let o = Options { max_iter: 1, final_jacobian: false, ..with(Method::Broyden) };
    solve(&mut p, &start(9, n, 1.0), &o, &mut || {
        asked += 1;
        false
    })
    .unwrap();
    drop(p);
    // one before every evaluation, 10 panels of 32 columns, 1 inside each of the first two blocks (288 and 256
    // columns to change), 40 for Q
    assert_eq!(asked - calls, 10 + 2 + 40);
    // a full pattern: n^3 entries are looked at, one question for 2^20
    let full = Pattern::banded(n, n, n).unwrap();
    let mut asked = 0;
    let c = color_columns(&full, &mut || {
        asked += 1;
        false
    });
    assert_eq!(c.unwrap().1, n);
    assert!((n * n * n >> 20..=(n * n * n >> 20) + 1).contains(&asked), "{asked}");
}

#[test]
fn the_size_is_checked_before_the_colouring() {
    let n = 200;
    for m in &ALL[..3] {
        // 440 n + 32 n^2 = 1 368 000 bytes for the vectors and the pattern are too much for 2^20: no question at all. With 2^21
        // the ordering looks at the entries once, 2 * 200^2 of them, one question; then 80 n^2 more are too much
        for (max_memory, questions) in [(1 << 20, 0), (1 << 21, 1)] {
            let mut asked = 0;
            let o = Options { pattern: Pattern::banded(n, n, n).ok(), max_memory, ..with(*m) };
            let r = solve(&mut { problem(9) }, &start(9, n, 1.0), &o, &mut || {
                asked += 1;
                false
            });
            assert_eq!((r.unwrap_err(), asked), (Error::TooLarge, questions), "{m:?}");
        }
    }
}

#[test]
fn a_dogleg_without_a_newton_step_uses_the_gradient() {
    // F = (1e160 + 1e-160 x0, x1 - 1e160): the least-squares step in x0 overflows; the best point on the gradient ray
    // is x1 = 1e160 (1 - 1e-320), x0 = -1
    struct Steep;
    impl Problem for Steep {
        fn f(&mut self, x: &[f64], f: &mut [f64]) -> Result<(), EvalError> {
            (f[0], f[1]) = (1e160 + 1e-160 * x[0], x[1] - 1e160);
            Ok(())
        }
        fn jacobian(&mut self, _: &[f64], j: &mut [f64]) -> Result<(), EvalError> {
            j.copy_from_slice(&[1e-160, 0.0, 0.0, 1.0]);
            Ok(())
        }
    }
    let o = Options { trust_factor: 1e161, auto_scale: false, max_iter: 1, ..with(Method::NewtonDogleg) };
    let o = Options { derivative: Derivative::User, ..o };
    let s = solve(&mut Steep, &[0.0, 0.0], &o, &mut never).unwrap();
    assert_eq!((s.status, s.iterations, s.trace[1].kind), (Status::IterationLimit, 1, StepKind::Dogleg), "{s:?}");
    assert!((s.x[1] / 1e160 - 1.0).abs() < 1e-7 && s.residual == 1e160, "{s:?}");
}

#[test]
fn a_maximum_between_two_zeros_is_no_minimum() {
    // the example of SPEC.md: x^2 - 4 from 0, where J = 0 but |F| falls on both sides
    for m in ALL {
        let mut p = from_fn(|x: &[f64], f: &mut [f64]| f[0] = x[0] * x[0] - 4.0);
        let s = solve(&mut p, &[0.0], &with(m), &mut never).unwrap();
        let status = if m == Method::NewtonKrylov { Status::LinearSolveFailed } else { Status::StepTooSmall };
        assert_eq!((s.status, s.x[0], s.residual), (status, 0.0, 4.0), "{m:?}");
    }
}

#[test]
fn a_preconditioner_without_a_finite_result() {
    struct Bad;
    impl Problem for Bad {
        fn f(&mut self, x: &[f64], f: &mut [f64]) -> Result<(), EvalError> {
            f[0] = x[0] - 1.0;
            Ok(())
        }
        fn precondition(&mut self, _: &[f64], _: &[f64], out: &mut [f64]) -> Result<(), EvalError> {
            out[0] = f64::INFINITY;
            Ok(())
        }
    }
    for (m, status) in [(Method::NewtonKrylov, Status::NonFinite), (Method::BroydenLimited, Status::LinearSolveFailed)] {
        let s = solve(&mut Bad, &[3.0], &Options { use_preconditioner: true, ..with(m) }, &mut never).unwrap();
        assert_eq!((s.status, s.iterations, s.x[0]), (status, 0, 3.0));
    }
}

#[test]
fn a_dogleg_whose_weights_were_huge_goes_on() {
    // x^101 = 1 from 50: J falls from 1e172 to 101, and D keeps the largest one, so D^-2 g is below the smallest double.
    // Newton's steps are always inside the radius (100 |D x0|) and x shrinks by the factor 100/101 at first
    let mut p = from_fn(|x: &[f64], f: &mut [f64]| f[0] = x[0].powi(101) - 1.0);
    let s = solve(&mut p, &[50.0], &Options { max_iter: 1000, ..with(ALL[1]) }, &mut never).unwrap();
    assert!(s.status == Status::Converged && (s.x[0] - 1.0).abs() < 1e-11, "{s:?}");
    assert!((s.trace[100].step - 0.01).abs() < 1e-6, "{:?}", s.trace[100]);
}

#[test]
fn limited_broyden_starts_where_f_is_huge() {
    // the same equation: F = 4e171 and J = 8e171, whose product is no double. The first step is Newton's for n = 1
    let mut p = from_fn(|x: &[f64], f: &mut [f64]| f[0] = x[0].powi(101) - 1.0);
    let s = solve(&mut p, &[50.0], &Options { max_iter: 1, ..with(ALL[3]) }, &mut never).unwrap();
    assert_eq!((s.status, s.iterations), (Status::IterationLimit, 1), "{s:?}");
    assert!((s.x[0] - 50.0 * 100.0 / 101.0).abs() < 1e-4, "{s:?}");
}

#[test]
fn the_defaults_are_those_of_the_documentation() {
    let o = Options::default();
    assert_eq!((o.method, o.derivative, o.tol_f, o.tol_x, o.tol_g), (ALL[0], Derivative::Forward, 1e-10, 1e-14, 1e-6));
    assert_eq!((o.max_iter, o.max_evals, o.batch, o.broyden_restart, o.memory), (400, 1_000_000, 1, 0, 20));
    assert_eq!((o.trust_factor, o.auto_scale, o.gmres_m, o.gmres_cycles, o.diagnose_max_n), (100.0, true, 30, 20, 200));
    assert_eq!((o.eta0, o.eta_max, o.ew_gamma, o.ew_alpha), (0.5, 0.9, 0.9, 2.0));
    assert_eq!((o.user_jv, o.use_preconditioner, o.final_jacobian), (false, false, true));
    assert_eq!((o.deflation_power, o.deflation_shift, o.trace_max, o.max_memory), (2.0, 1.0, 1000, usize::MAX));
    let o = FixedPointOptions::default();
    assert_eq!((o.memory, o.beta, o.restart, o.max_condition, o.growth, o.delay), (5, 1.0, 0, 1e10, 10.0, 0));
    assert_eq!((o.tol_f, o.tol_x, o.max_iter, o.max_evals, o.trace_max, o.max_memory), (1e-10, 1e-16, 1000, 1_000_000, 1000, usize::MAX));
    let o = ScalarOptions::default();
    assert_eq!((o.tol_f, o.tol_x, o.max_iter, o.typx, o.trace_max), (1e-12, 1e-16, 200, 1.0, 1000));
    assert_eq!((o.q_min, o.q_max), (f64::NEG_INFINITY, f64::INFINITY));
}

#[test]
fn the_number_of_the_minimum_test() {
    // F = (-0.9, 1.1) at the start and twice that everywhere else, and J = (k k; 0 0) by columns: no step helps. |F|^2 = 2.02, J^T F = (0.2 k, 0):
    // a = 0.2 k max(|x0|, 1) / 2.02, b = 0.2 / sqrt(2 * 2.02) = 0.0995037..., t = min(a, b)
    // the second number: x0 of the start; NaN: F is constant; infinity: F depends on x1 alone
    struct Still(f64, f64);
    impl Problem for Still {
        fn f(&mut self, x: &[f64], f: &mut [f64]) -> Result<(), EvalError> {
            let t = if self.1.is_nan() || x[1] == 7.0 && (x[0] == self.1 || self.1.is_infinite()) { 1.0 } else { 2.0 };
            (f[0], f[1]) = (-0.9 * t, 1.1 * t);
            Ok(())
        }
        fn jacobian(&mut self, _: &[f64], j: &mut [f64]) -> Result<(), EvalError> {
            j.copy_from_slice(&[self.0, self.0, 0.0, 0.0]);
            Ok(())
        }
        fn jv(&mut self, _: &[f64], v: &[f64], out: &mut [f64]) -> Result<(), EvalError> {
            out.fill(self.0 * v[0]);
            Ok(())
        }
    }
    // F constant (no x is NaN): GMRES reaches only 0.995 |F|, so the bound (1 - 1e-4 t (1 - 0.995)) |F| rounds to |F| for a short step t,
    // which must not be taken
    let o = Options { derivative: Derivative::User, user_jv: true, ..with(ALL[4]) };
    let s = solve(&mut Still(100.0, f64::NAN), &[5.0, 7.0], &o, &mut never).unwrap();
    assert_eq!((s.status, s.iterations, s.x), (Status::StepTooSmall, 0, vec![5.0, 7.0]));
    // F does not change with x0; a = 0.002 / 2.02 and b^2 = 0.04 / 4.04 = 0.0099...: x0 is in doubt when tol_g is below b^2 (not b), and
    // then F must rise along it. It does along x1, the direction with J d = 0; where F is constant it does not, whatever tol_g is
    for (tol_g, status) in [(0.0098, Status::StepTooSmall), (0.01, Status::LocalMinimum)] {
        for m in &ALL[..3] {
            let o = Options { derivative: Derivative::User, tol_g, ..with(*m) };
            assert_eq!(solve(&mut Still(0.01, f64::INFINITY), &[0.5, 7.0], &o, &mut never).unwrap().status, status, "{m:?} {tol_g}");
            assert_eq!(solve(&mut Still(0.01, f64::NAN), &[0.5, 7.0], &o, &mut never).unwrap().status, Status::StepTooSmall, "{m:?} {tol_g}");
        }
    }
    let b = 0.2 / 4.04f64.sqrt();
    for (k, x0, t) in [(100.0, 5.0, b), (0.01, 0.5, 0.002 / 2.02), (0.01, -5.0, 0.01 / 2.02)] {
        for m in ALL {
            let run = |tol_g| {
                let o = Options { derivative: Derivative::User, tol_g, ..with(m) };
                solve(&mut Still(k, x0), &[x0, 7.0], &o, &mut never).unwrap().status
            };
            assert_eq!(run(t * 1.0001), Status::LocalMinimum, "{m:?} {k} {x0}");
            let other = if m == Method::NewtonKrylov { Status::LinearSolveFailed } else { Status::StepTooSmall };
            assert_eq!(run(t * 0.9999), other, "{m:?} {k} {x0}");
        }
        for (tol_g, status) in [(t * 1.0001, Status::LocalMinimum), (t * 0.9999, Status::StepTooSmall)] {
            // GMRES with the products of J has a step, 0.995 |F| for the linear model, but no part of it reduces F
            let o = Options { derivative: Derivative::User, user_jv: true, tol_g, ..with(ALL[4]) };
            let s = solve(&mut Still(k, x0), &[x0, 7.0], &o, &mut never).unwrap();
            assert_eq!((s.status, s.iterations), (status, 0), "{k} {x0}");
            // the same with bounds that are not reached
            let o = Options { derivative: Derivative::User, tol_g, lower: vec![-1e9; 2], ..with(ALL[0]) };
            assert_eq!(solve(&mut Still(k, x0), &[x0, 7.0], &o, &mut never).unwrap().status, status, "{k} {x0}");
        }
    }
}

#[test]
fn all_directions_are_tried_before_giving_up() {
    // Chebyquad, n = 7, 100 times the start: at step 59 |F| falls along no multiple of the step for mu = 100 (up to rounding),
    // but along those for smaller mu
    for m in [ALL[0], ALL[2]] {
        let o = Options { max_iter: 70, ..with(m) };
        let s = solve(&mut { problem(6) }, &start(6, 7, 100.0), &o, &mut never).unwrap();
        assert_eq!((s.status, s.iterations), (Status::IterationLimit, 70), "{m:?}");
    }
}

#[test]
fn the_reduction_that_a_step_must_bring() {
    // F(1) = 1, F'(1) = 1, F = 1 - d near 0, where the full step leads, and 1 everywhere else. The least d: from
    // F+^2 <= F^2 (1 - 2e-4) and |F+| <= (1 - 1e-4) |F| both 1e-4; for the dogleg F^2 - F+^2 >= 1e-4 (F^2 - 0): 0.5e-4
    struct Dent(f64);
    impl Problem for Dent {
        fn f(&mut self, x: &[f64], f: &mut [f64]) -> Result<(), EvalError> {
            f[0] = if x[0].abs() < 1e-3 { 1.0 - self.0 } else { 1.0 };
            Ok(())
        }
        fn jacobian(&mut self, _: &[f64], j: &mut [f64]) -> Result<(), EvalError> {
            j[0] = 1.0;
            Ok(())
        }
        fn jv(&mut self, _: &[f64], v: &[f64], out: &mut [f64]) -> Result<(), EvalError> {
            out[0] = v[0];
            Ok(())
        }
    }
    for (m, bounds, least) in
        [(ALL[0], false, 1e-4), (ALL[0], true, 1e-4), (ALL[1], false, 0.5e-4), (ALL[2], false, 1e-4), (ALL[3], false, 1e-4), (ALL[4], false, 1e-4)]
    {
        let lower = if bounds { vec![-9.0] } else { vec![] };
        let o = Options { derivative: Derivative::User, user_jv: true, max_iter: 1, lower, ..with(m) };
        let run = |d| solve(&mut Dent(d), &[1.0], &o, &mut never).unwrap();
        assert_eq!(run(0.99 * least).iterations, 0, "{m:?} {bounds}");
        // F = 1 everywhere: however short the step is, |F| stays, and that is no step
        assert_eq!(run(0.0).iterations, 0, "{m:?} {bounds}");
        let s = run(1.01 * least);
        assert!(s.iterations == 1 && s.x[0].abs() < 1e-7 && s.residual == 1.0 - 1.01 * least, "{m:?} {bounds} {s:?}");
    }
}

#[test]
fn a_trial_outside_the_domain_halves_the_factor() {
    // ln x from 3: 3 - 3 ln 3 < 0, so half the step: 3 - 1.5 ln 3
    let o = Options { max_iter: 1, ..with(ALL[0]) };
    let s = solve(&mut from_fn(|x: &[f64], f: &mut [f64]| f[0] = x[0].ln()), &[3.0], &o, &mut never).unwrap();
    assert!(s.trace[1].control == 0.5 && (s.x[0] - (3.0 - 1.5 * 3f64.ln())).abs() < 1e-7, "{s:?}");
}

#[test]
fn the_residual_that_deflation_asks_for() {
    // F = c everywhere, one known zero r = 0, M = 1/x^2 + sigma: converged when c max(1, min(M, 1000)) <= tol_f, without the
    // limit 1000 when x is within 1e-5 of r
    for (x, shift, c, tol) in [(0.1, 1.0, 1e-4, 1.01e-2), (1e-3, 1.0, 1e-4, 0.1), (1e-6, 1.0, 1e-12, 1.0), (2.0, 0.0, 1e-4, 1e-4)] {
        let run = |tol_f| {
            let o = Options { deflate: vec![vec![0.0]], deflation_shift: shift, tol_f, max_iter: 0, ..with(ALL[0]) };
            solve(&mut from_fn(|_: &[f64], f: &mut [f64]| f[0] = c), &[x], &o, &mut never).unwrap().status
        };
        assert_eq!((run(tol * 1.0001), run(tol * 0.9999)), (Status::Converged, Status::IterationLimit), "{x}");
    }
}

#[test]
fn an_accelerated_step_that_raises_the_residual_is_replaced() {
    // f = g(x) - x: f(0) = 1, f(1) = 1/2 lead to x = 2, where f = 3. Steffensen: back to g(0) = 1; Wegstein: g(1) = 3/2
    let mut g = |x: f64| x + if x == 2.0 { 3.0 } else { 1.0 - x / 2.0 };
    let o = |max_iter| ScalarOptions { max_iter, ..ScalarOptions::default() };
    let s = steffensen(&mut g, 0.0, &o(1), &mut never).unwrap();
    assert_eq!((s.x[0], s.residual, s.trace[1].kind, s.counts.f), (1.0, 0.5, StepKind::Plain, 3));
    let s = wegstein(&mut g, 0.0, &o(2), &mut never).unwrap();
    assert_eq!((s.x[0], s.residual, s.trace[2].kind, s.counts.f), (1.5, 0.25, StepKind::Plain, 4));
}

#[test]
fn a_plain_step_out_of_the_domain_is_halved() {
    // G = 4 up to 3: the step of beta 4 from 0 leaves the domain for beta = 1 and 0.8
    for (beta, control, x) in [(1.0, 0.5, 2.0), (0.8, 0.4, 1.6)] {
        let mut p = from_fn(|x: &[f64], g: &mut [f64]| g[0] = if x[0] > 3.0 { f64::NAN } else { 4.0 });
        let o = FixedPointOptions { beta, max_iter: 1, ..FixedPointOptions::default() };
        let s = fixed_point(&mut p, &[0.0], &o, &mut never).unwrap();
        assert_eq!((s.trace[1].control, s.x[0], s.trace[1].kind), (control, x, StepKind::Plain));
    }
}

#[test]
fn steps_of_the_derivatives() {
    // (2 + ih)^3 = 8 - 6 h^2 + i (12 h - h^3): 12 to the last bit when h is small enough
    struct Cube;
    impl Problem for Cube {
        fn f(&mut self, x: &[f64], f: &mut [f64]) -> Result<(), EvalError> {
            f[0] = x[0].powi(3);
            Ok(())
        }
        fn f_complex(&mut self, a: &[f64], b: &[f64], re: &mut [f64], im: &mut [f64]) -> Result<(), EvalError> {
            re[0] = a[0] * (a[0] * a[0] - 3.0 * b[0] * b[0]);
            im[0] = b[0] * (3.0 * a[0] * a[0] - b[0] * b[0]);
            Ok(())
        }
    }
    let o = Options { derivative: Derivative::Complex, ..Options::default() };
    assert_eq!(jacobian(&mut Cube, &[2.0], &o, &mut never).unwrap().0, Some(vec![12.0]));
    // a box narrower than the step: the bound that is farther away
    for (l, u, far) in [(1e-10, 2e-10, 1.0 + 2e-10), (2e-10, 1e-10, 1.0 - 2e-10)] {
        let o = Options { lower: vec![1.0 - l], upper: vec![1.0 + u], ..Options::default() };
        let mut seen = vec![];
        let mut p = from_fn(|x: &[f64], f: &mut [f64]| {
            seen.push(x[0]);
            f[0] = 3.0 * x[0];
        });
        let j = jacobian(&mut p, &[1.0], &o, &mut never).unwrap().0.unwrap();
        drop(p);
        assert!((j[0] - 3.0).abs() < 1e-5 && seen == [1.0, far], "{j:?} {seen:?}");
    }
}

#[test]
fn when_a_band_is_factorised_as_one() {
    // (kl + 1)(kl + ku + 1) = 6 <= n^2 / 16 from n = 10 on: then 9616 bytes, and 11384 for n = 9 (the_bytes_of_every_method)
    for (n, fits) in [(9, false), (10, true)] {
        let o = Options { pattern: Pattern::banded(n, 1, 1).ok(), max_memory: 10_000, ..Options::default() };
        let s = solve(&mut { problem(12) }, &vec![-1.0; n], &o, &mut never);
        assert_eq!(s.map(|s| s.status), if fits { Ok(Status::Converged) } else { Err(Error::TooLarge) }, "{n}");
    }
}

#[test]
fn zeros_that_are_too_close_count_as_one() {
    // 1 and 1 + 2^-18 are both exact zeros; their distance 3.8e-6 is below the 1e-5 of SPEC.md, 2^-10 is above it
    for (d, count) in [(2f64.powi(-18), 1), (2f64.powi(-10), 2)] {
        let mut p = from_fn(|x: &[f64], f: &mut [f64]| f[0] = (x[0] - 1.0) * (x[0] - 1.0 - d));
        let o = Options { tol_f: 0.0, ..Options::default() };
        let all = find_solutions(&mut p, &[0.0], 5, &o, &mut never).unwrap();
        let found = all.iter().filter(|s| s.status == Status::Converged).count();
        assert_eq!(found, count, "{:?}", all.iter().map(|s| (s.status, s.x[0] - 1.0)).collect::<Vec<_>>());
    }
}

/// exp(x)/c - 1 with its derivative: F' > 0 everywhere, the zero is ln c.
struct Flat(f64);
impl Problem for Flat {
    fn f(&mut self, x: &[f64], f: &mut [f64]) -> Result<(), EvalError> {
        f[0] = x[0].exp() / self.0 - 1.0;
        Ok(())
    }
    fn jacobian(&mut self, x: &[f64], j: &mut [f64]) -> Result<(), EvalError> {
        j[0] = x[0].exp() / self.0;
        Ok(())
    }
}

#[test]
fn a_flat_place_is_no_local_minimum() {
    let user = |m| Options { derivative: Derivative::User, ..with(m) };
    for m in &ALL[..4] {
        // ln 3.2e8 = 19.58383155375...; at the start J^T F is 3e-9 but the cosine is 1
        let s = solve(&mut Flat(3.2e8), &[0.0], &user(*m), &mut never).unwrap();
        assert!(s.status == Status::Converged && (s.x[0] - 19.58383155375).abs() < 1e-9, "{m:?} {s:?}");
    }
    let o = Options { lower: vec![-1.0], ..user(ALL[0]) };
    let s = solve(&mut Flat(3.2e8), &[0.0], &o, &mut never).unwrap();
    assert!(s.status == Status::Converged && (s.x[0] - 19.58383155375).abs() < 1e-9, "{s:?}");
    // never the wrong diagnosis, also where exp(x)/c is below the last digit of 1 and where the steps overflow
    for k in 1..21 {
        for m in ALL {
            let s = solve(&mut Flat(10f64.powi(k)), &[0.0], &user(m), &mut never).unwrap().status;
            assert!(s != Status::LocalMinimum && s != Status::NonFinite, "{m:?} {k} {s:?}");
        }
    }
    // a diode, 1e-15 (exp(v / 0.02585) - 1) = 1: at v = 0 the difference is rounded to 0
    for m in ALL {
        let mut p = from_fn(|v: &[f64], f: &mut [f64]| f[0] = 1e-15 * ((v[0] / 0.02585).exp() - 1.0) - 1.0);
        let s = solve(&mut p, &[0.0], &with(m), &mut never).unwrap();
        assert!([Status::StepTooSmall, Status::LinearSolveFailed].contains(&s.status), "{m:?} {s:?}");
        let s = solve(&mut p, &[1.0], &with(m), &mut never).unwrap();
        // v = 0.02585 ln(1e15 + 1)
        assert!(s.status == Status::Converged && (s.x[0] - 0.02585 * (1e15f64 + 1.0).ln()).abs() < 1e-11, "{m:?} {s:?}");
    }
}

#[test]
fn minima_are_still_recognised() {
    // |F| least at x = a: ((x - a)/w)^2 + c
    struct Bowl(f64, f64, f64);
    impl Problem for Bowl {
        fn f(&mut self, x: &[f64], f: &mut [f64]) -> Result<(), EvalError> {
            f[0] = ((x[0] - self.0) / self.1).powi(2) + self.2;
            Ok(())
        }
        fn jacobian(&mut self, x: &[f64], j: &mut [f64]) -> Result<(), EvalError> {
            j[0] = 2.0 * (x[0] - self.0) / (self.1 * self.1);
            Ok(())
        }
    }
    for (a, w, c, x0) in [(0.0, 1.0, 1.0, 0.0), (0.0, 1.0, 1e-3, 3.0), (7.0, 1.0, 1e3, 2.0), (300.0, 10.0, 1.0, 1.0), (-2.0, 0.1, 5.0, 1.0)] {
        for m in &ALL[..3] {
            let o = Options { derivative: Derivative::User, ..with(*m) };
            let s = solve(&mut Bowl(a, w, c), &[x0], &o, &mut never).unwrap();
            assert!(s.status == Status::LocalMinimum && (s.residual / c - 1.0).abs() < 1e-3, "{m:?} {a} {w} {c} {s:?}");
        }
    }
    // |F| = sqrt(2) on the whole line x0 = 0, because x1 does not occur in F: no minimum is claimed
    for m in &ALL[..3] {
        let mut p = from_fn(|x: &[f64], f: &mut [f64]| (f[0], f[1]) = (x[0] - 1.0, x[0] + 1.0));
        let s = solve(&mut p, &[3.0, 5.0], &with(*m), &mut never).unwrap();
        assert!(s.status == Status::StepTooSmall && s.x[0].abs() < 1e-6 && s.x[1] == 5.0, "{m:?} {s:?}");
        // F constant: nothing shows a minimum
        let mut p = from_fn(|_: &[f64], f: &mut [f64]| f.fill(2.0));
        let s = solve(&mut p, &[3.0, 5.0], &with(*m), &mut never).unwrap();
        assert_eq!((s.status, s.residual), (Status::StepTooSmall, 2.0), "{m:?}");
    }
}

#[test]
fn a_slope_that_f_does_not_show_is_no_minimum() {
    // x1 = 0 is a minimum of 1 + x1^2, but J says that F0 falls slowly along x0, and F0 shows no change: nothing is claimed
    struct Hidden;
    impl Problem for Hidden {
        fn f(&mut self, x: &[f64], f: &mut [f64]) -> Result<(), EvalError> {
            (f[0], f[1]) = (1.0, 1.0 + x[1] * x[1]);
            Ok(())
        }
        fn jacobian(&mut self, x: &[f64], j: &mut [f64]) -> Result<(), EvalError> {
            j.copy_from_slice(&[1e-20, 0.0, 0.0, 2.0 * x[1]]);
            Ok(())
        }
    }
    for m in &ALL[..3] {
        let o = Options { derivative: Derivative::User, ..with(*m) };
        assert_eq!(solve(&mut Hidden, &[5.0, 0.0], &o, &mut never).unwrap().status, Status::StepTooSmall, "{m:?}");
    }
}

#[test]
fn the_moves_of_the_minimum_test() {
    // F = 1 at x = 5 and J = 0 there: x is moved by 5e-3, 5e-2, 0.5 and 5 to both sides until |F| changes by more than 1e-14.
    // Then it is the direction with J d = 0 and is moved by 5e-4, 5e-2, 0.5, ... to both sides; F that never changes ends all this
    let scaled = |typx: Vec<f64>, lower: Vec<f64>, f0: &dyn Fn(f64) -> f64| {
        let mut seen = vec![];
        let mut p = from_fn(|x: &[f64], f: &mut [f64]| {
            seen.push(x[0]);
            f[0] = f0(x[0]);
        });
        let s = solve(&mut p, &[5.0], &Options { final_jacobian: false, typx, lower, ..with(ALL[0]) }, &mut never).unwrap();
        drop(p);
        // without the start and the point of the difference
        (s.status, seen.split_off(2))
    };
    let run = |lower, f0: &dyn Fn(f64) -> f64| scaled(vec![], lower, f0);
    let up: Vec<f64> = [5e-3, 5e-2, 0.5, 5.0].iter().map(|h| 5.0 + h).collect();
    let down: Vec<f64> = [5e-3, 5e-2, 0.5, 5.0].iter().map(|h| 5.0 - h).collect();
    // where all this rises, the second-order part follows: x alone by 5e-3 to both sides, where |F|^2 changes by 1e-14. Last, the size of
    // F at x + 5 and x - 5 (cut off at the bounds)
    let near = |a: &[f64], b: &[f64]| a.len() == b.len() && a.iter().zip(b).all(|(a, b)| (a - b).abs() < 1e-12);
    let (s, x) = run(vec![], &|_| 1.0);
    assert!(s == Status::StepTooSmall && near(&x, &up), "{s:?} {x:?}");
    // typx = 8 > |x|: 8e-3, ...
    let (_, x) = scaled(vec![8.0], vec![], &|_| 1.0);
    assert!(near(&x, &[5.008, 5.08, 5.8, 13.0]), "{x:?}");
    // a rise by 5e-15 does not count, one by 2e-14 does
    let (s, x) = run(vec![], &|x| 1.0 + if (x - 5.0).abs() > 0.04 { 2e-14 } else if (x - 5.0).abs() > 0.004 { 5e-15 } else { 0.0 });
    assert!(s == Status::LocalMinimum && near(&x, &[up[0], up[1], down[0], down[1], 5.0005, 5.05, 4.9995, 4.95, up[0], down[0], 10.0, 0.0]), "{s:?} {x:?}");
    // a fall on the second side ends it
    let (s, x) = run(vec![], &|x| if x < 4.99 { 0.5 } else if x > 5.001 { 2.0 } else { 1.0 });
    assert!(s == Status::StepTooSmall && near(&x, &[up[0], down[0], down[1]]), "{s:?} {x:?}");
    // not below a bound
    let (s, x) = run(vec![5.0], &|x| if x < 5.0 { 0.0 } else if x > 5.001 { 2.0 } else { 1.0 });
    assert!(s == Status::LocalMinimum && near(&x, &[up[0], 5.0005, 5.05, up[0], 10.0, 5.0]), "{s:?} {x:?}");
}

#[test]
fn scalar_steps_out_of_the_domain_are_halved() {
    // g = sqrt(2 - x) from -7: g(-7) = 3 is outside, half of the step 10 leads to -2, where g - x = 4
    let mut g = |x: f64| (2.0 - x).sqrt();
    for f in [steffensen, wegstein] {
        let s = f(&mut g, -7.0, &ScalarOptions::default(), &mut never).unwrap();
        assert!(s.status == Status::Converged && (s.x[0] - 1.0).abs() < 1e-12, "{s:?}");
        let t = s.trace[1];
        assert_eq!((t.kind, t.control, t.residual, t.step, t.evaluations), (StepKind::Plain, 0.5, 4.0, 2.5, 3));
        // only 0 is in the domain; the last factor tried is 2^-39
        let mut calls = 0;
        let mut only = |x: f64| {
            calls += 1;
            if x == 0.0 { 1.0 } else { f64::NAN }
        };
        let s = f(&mut only, 0.0, &ScalarOptions::default(), &mut never).unwrap();
        assert_eq!((s.status, s.x[0], s.counts.f, calls), (Status::NonFinite, 0.0, 41, 41));
        // the step 2^-30 at 1 is lost in rounding after 24 halvings: still no finite value anywhere
        let mut only = |x: f64| if x == 1.0 { 1.0 + 2f64.powi(-30) } else { f64::NAN };
        assert_eq!(f(&mut only, 1.0, &ScalarOptions::default(), &mut never).unwrap().status, Status::NonFinite);
    }
    // f = 1e300 at 0 and 1e300 (1 - 2^-40) at 1e300: the accelerated step 1e300 * 2^40 is no double, and g is not asked there
    for f in [steffensen, wegstein] {
        let mut finite = true;
        let mut g = |x: f64| {
            finite &= x.is_finite();
            if x == 0.0 { 1e300 } else { x + 1e300 * (1.0 - 2f64.powi(-40)) }
        };
        let s = f(&mut g, 0.0, &ScalarOptions { max_iter: 2, ..ScalarOptions::default() }, &mut never).unwrap();
        assert_eq!((s.status, s.trace[1].kind, s.x[0] > 1e300), (Status::IterationLimit, StepKind::Plain, true));
        assert!(finite);
    }
    let mut p = from_fn(|x: &[f64], g: &mut [f64]| g[0] = if x[0] == 1.0 { 1.0 + 2f64.powi(-30) } else { f64::NAN });
    let s = fixed_point(&mut p, &[1.0], &FixedPointOptions::default(), &mut never).unwrap();
    assert_eq!((s.status, s.x[0]), (Status::NonFinite, 1.0));
    // a refused accelerated point and a tiny beta: the plain step is still tried
    let mut k = 0;
    let mut p = from_fn(|x: &[f64], g: &mut [f64]| {
        k += 1;
        g[0] = if k == 3 { x[0] + 50.0 } else { 0.5 * x[0] };
    });
    let o = FixedPointOptions { beta: 2f64.powi(-41), max_iter: 2, ..FixedPointOptions::default() };
    let s = fixed_point(&mut p, &[2.0], &o, &mut never).unwrap();
    assert_eq!((s.status, s.trace[2].kind, s.trace[2].control), (Status::IterationLimit, StepKind::Plain, 2f64.powi(-41)));
}

#[test]
fn when_a_jacobian_counts_as_singular() {
    // J = diag(1, ..., 1, 1/c), condition number c. The limit is 0.1 / (min(n, 100) eps): 2.2518e14 for n = 2, 4.5036e12 from 100 on
    struct Diagonal(f64);
    impl Problem for Diagonal {
        fn f(&mut self, x: &[f64], f: &mut [f64]) -> Result<(), EvalError> {
            f.copy_from_slice(x);
            let n = x.len();
            f[n - 1] /= self.0;
            f.iter_mut().for_each(|f| *f -= 1.0);
            Ok(())
        }
        fn jacobian(&mut self, x: &[f64], j: &mut [f64]) -> Result<(), EvalError> {
            j.fill(1.0);
            j[x.len() - 1] /= self.0;
            Ok(())
        }
    }
    for (n, limit) in [(2, 2.251799813685248e14), (100, 4.503599627370496e12), (300, 4.503599627370496e12)] {
        for (c, kind) in [(0.99 * limit, StepKind::Newton), (1.01 * limit, StepKind::Perturbed)] {
            let pattern = Pattern::banded(n, 0, 0).ok();
            let o = Options { derivative: Derivative::User, max_iter: 1, pattern, ..with(ALL[0]) };
            let s = solve(&mut Diagonal(c), &vec![0.0; n], &o, &mut never).unwrap();
            assert!(s.trace[1].kind == kind && (s.condition.unwrap() / c - 1.0).abs() < 1e-12, "{n} {c} {s:?}");
            assert_eq!(s.error_estimate.is_some(), kind == StepKind::Newton);
        }
    }
    // the second difference, 2 x_i - x_(i-1) - x_(i+1) = 0 with the boundary values 1 and 0: x_i = 1 - i / (n + 1).
    // |J|_1 = 4, |J^-1|_1 = (n + 1)^2 / 8 for odd n: 5.0002e9
    let n = 100_001;
    let mut p = from_fn(|x: &[f64], f: &mut [f64]| {
        for i in 0..n {
            f[i] = 2.0 * x[i] - if i > 0 { x[i - 1] } else { 1.0 } - if i + 1 < n { x[i + 1] } else { 0.0 };
        }
    });
    let o = Options { pattern: Pattern::banded(n, 1, 1).ok(), final_jacobian: false, ..with(ALL[0]) };
    let s = solve(&mut p, &vec![0.0; n], &o, &mut never).unwrap();
    assert_eq!((s.status, s.iterations), (Status::Converged, 1));
    assert!((s.condition.unwrap() / (100_002f64 * 100_002.0 / 2.0) - 1.0).abs() < 1e-6, "{:?}", s.condition);
    assert!((0..n).all(|i| (s.x[i] - (1.0 - (i + 1) as f64 / 100_002.0)).abs() < 1e-8));
}

/// Row 0, column 0 and the diagonal.
fn arrow(n: usize) -> Pattern {
    let (mut ptr, mut rows) = (vec![0, n], (0..n).collect::<Vec<_>>());
    for j in 1..n {
        rows.extend([0, j]);
        ptr.push(rows.len());
    }
    Pattern::new(n, ptr, rows).unwrap()
}

#[test]
fn a_pattern_costs_nothing_where_it_is_not_used() {
    // the colouring of an arrow looks at n^2 entries, 4 questions for n = 2000
    let n = 2000;
    struct Arrow;
    impl Problem for Arrow {
        fn f(&mut self, x: &[f64], f: &mut [f64]) -> Result<(), EvalError> {
            (0..x.len()).for_each(|i| f[i] = 2.0 * x[i] + 0.1 * x[0] - 1.0);
            f[0] = 3.0 * x[0] + x[1..].iter().sum::<f64>() / x.len() as f64 - 1.0;
            Ok(())
        }
    }
    let run = |m, pattern, max_memory| {
        let mut asked = 0;
        let o = Options { pattern, max_memory, max_iter: 3, ..with(m) };
        let s = solve(&mut Arrow, &vec![0.0; n], &o, &mut || {
            asked += 1;
            false
        });
        s.map(|s| (asked, s.counts, s.x))
    };
    for m in &ALL[3..] {
        // 2^20 bytes are less than two copies of the pattern and the vectors
        assert_eq!(run(*m, Some(arrow(n)), 1 << 20).unwrap(), run(*m, None, 1 << 20).unwrap(), "{m:?}");
    }
    // with J from the user there is nothing to colour: one question for the order, one for F, one for J
    struct Eye;
    impl Problem for Eye {
        fn f(&mut self, x: &[f64], f: &mut [f64]) -> Result<(), EvalError> {
            f.copy_from_slice(x);
            Ok(())
        }
        fn jacobian(&mut self, _: &[f64], j: &mut [f64]) -> Result<(), EvalError> {
            j.fill(0.0);
            j[0] = 1.0;
            (0..299).for_each(|k| j[300 + 2 * k + 1] = 1.0);
            Ok(())
        }
    }
    let o = Options { pattern: Some(arrow(300)), derivative: Derivative::User, ..Options::default() };
    let mut asked = 0;
    let (j, c) = jacobian(&mut Eye, &[0.0; 300], &o, &mut || {
        asked += 1;
        false
    })
    .unwrap();
    assert_eq!(asked, 3);
    assert!((0..90_000).all(|k| j.as_ref().unwrap()[k] == if k % 301 == 0 { 1.0 } else { 0.0 }));
    assert_eq!((c.f, c.jacobians, c.colors), (1, 1, 0));
    // the function `jacobian` uses the pattern whatever the method is
    for m in ALL {
        let o = Options { pattern: Pattern::banded(6, 1, 1).ok(), ..with(m) };
        assert_eq!(jacobian(&mut { problem(12) }, &[-1.0; 6], &o, &mut never).unwrap().1.colors, 3);
    }
}

#[test]
fn the_bytes_of_every_method() {
    // the formulas of SPEC.md, "Memory", by hand: the number of bytes is accepted, one less is not
    let band = |n, l, u| Pattern::banded(n, l, u).ok();
    let u = Derivative::User;
    for (n, bytes, o) in [
        // 320 n + 80 n^2 + 16 n min(batch, n)
        (7, 2240 + 3920 + 112, with(ALL[0])),
        (7, 2240 + 3920 + 336, Options { batch: 3, ..with(ALL[1]) }),
        (7, 2240 + 3920 + 784, Options { batch: usize::MAX, ..with(ALL[2]) }),
        (7, 2240 + 3920, Options { derivative: u, batch: 3, ..with(ALL[0]) }),
        // 440 n + 32 * 298 + n (96 * 3 + 128) + 16 n min(batch, 3)
        (100, 44_000 + 9536 + 41_600 + 1600, Options { pattern: band(100, 1, 1), ..with(ALL[0]) }),
        (100, 44_000 + 9536 + 41_600 + 4800, Options { pattern: band(100, 1, 1), batch: 50, ..with(ALL[1]) }),
        (100, 44_000 + 9536 + 41_600, Options { pattern: band(100, 1, 1), derivative: u, ..with(ALL[1]) }),
        // Broyden, and a band that is too wide for n: dense factors
        (100, 44_000 + 9536 + 800_000 + 1600, Options { pattern: band(100, 1, 1), ..with(ALL[2]) }),
        (9, 3960 + 800 + 6480 + 144, Options { pattern: band(9, 1, 1), ..with(ALL[0]) }),
        // 8 n (2 memory + 20), and 8 n (m + 23) + 16 m^2; a pattern does not count
        (1200, 9600 * 60, Options { pattern: band(1200, 9, 9), ..with(ALL[3]) }),
        (1200, 9600 * 26, Options { memory: 3, ..with(ALL[3]) }),
        (1200, 9600 * 53 + 14_400, Options { pattern: band(1200, 9, 9), ..with(ALL[4]) }),
        (1200, 9600 * 25 + 64, Options { gmres_m: 2, batch: 9, ..with(ALL[4]) }),
    ] {
        let mut p = from_fn(|x: &[f64], f: &mut [f64]| f.copy_from_slice(x));
        let mut run = |max_memory| solve(&mut p, &vec![0.0; n], &Options { max_memory, max_evals: 1, ..o.clone() }, &mut never).err();
        let ok = if o.derivative == u { Some(Error::Unsupported("the problem has no jacobian")) } else { None };
        assert_eq!((run(bytes), run(bytes - 1)), (ok, Some(Error::TooLarge)), "{n} {o:?}");
    }
    // `jacobian`: 24 n^2 for J and the result besides the vectors of the method, here 8 * 5 * 28 + 16 * 25: m is at most n = 5
    let run = |max_memory| {
        let o = Options { max_memory, ..with(ALL[4]) };
        jacobian(&mut linear5(), &[0.0; 5], &o, &mut never).err()
    };
    assert_eq!((run(1120 + 400 + 600 + 80), run(1120 + 400 + 600 + 79)), (None, Some(Error::TooLarge)));
    // `fixed_point`: 8 n (2 memory + 20)
    let run = |max_memory| {
        let o = FixedPointOptions { memory: 2, max_memory, ..FixedPointOptions::default() };
        fixed_point(&mut linear5(), &[0.0; 3], &o, &mut never).err()
    };
    assert_eq!((run(576), run(575)), (None, Some(Error::TooLarge)));
    // the matrix-free methods do without the test for a minimum when J and its factors are too large, dense or by the pattern (one entry)
    for (pattern, more) in [(None, 80 + 16), (band(1, 0, 0), 120 + 32 + 224 + 16)] {
        let run = |max_memory| {
            let mut p = from_fn(|x: &[f64], f: &mut [f64]| f[0] = x[0] * x[0] + 1.0);
            let o = Options { pattern: pattern.clone(), max_memory, ..with(ALL[3]) };
            solve(&mut p, &[3.0], &o, &mut never).unwrap().status
        };
        assert_eq!((run(480 + more), run(480 + more - 1)), (Status::LocalMinimum, Status::StepTooSmall));
        // not even room for the pattern
        assert_eq!(run(480), Status::StepTooSmall);
    }
}

fn linear5() -> impl Problem {
    from_fn(|x: &[f64], f: &mut [f64]| f.copy_from_slice(x))
}

#[test]
fn several_solutions_need_the_right_method() {
    // refused before the first evaluation; one solution is found by every method and with bounds
    let bounded = Options { lower: vec![-9.0], upper: vec![9.0], ..with(ALL[0]) };
    for o in ALL[1..].iter().map(|m| with(*m)).chain([bounded, Options { upper: vec![9.0], ..with(ALL[0]) }]) {
        let mut calls = 0;
        let mut p = from_fn(|x: &[f64], f: &mut [f64]| {
            calls += 1;
            f[0] = x[0] * x[0] - 4.0;
        });
        assert!(matches!(find_solutions(&mut p, &[1.0], 2, &o, &mut never), Err(Error::Unsupported(_))));
        drop(p);
        assert_eq!(calls, 0);
        let mut p = from_fn(|x: &[f64], f: &mut [f64]| f[0] = x[0] * x[0] - 4.0);
        let s = find_solutions(&mut p, &[1.0], 1, &o, &mut never).unwrap();
        assert!(s.len() == 1 && s[0].status == Status::Converged && (s[0].x[0] - 2.0).abs() < 1e-9);
    }
}

#[test]
fn a_multiple_zero_can_be_found_again() {
    // SPEC.md says so: (x - 1)^3 from 3, `solve` with the known zero ends at 1 again; `find_solutions` leaves it out
    let mut p = from_fn(|x: &[f64], f: &mut [f64]| f[0] = (x[0] - 1.0).powi(3));
    let all = find_solutions(&mut p, &[3.0], 5, &with(ALL[0]), &mut never).unwrap();
    assert!(all.len() == 1 && all[0].status == Status::Converged && (all[0].x[0] - 1.0).abs() < 5e-4, "{all:?}");
    let o = Options { deflate: vec![all[0].x.clone()], ..with(ALL[0]) };
    let s = solve(&mut p, &[3.0], &o, &mut never).unwrap();
    assert!(s.status == Status::Converged && s.x != all[0].x && (s.x[0] - 1.0).abs() < 5e-4, "{s:?}");
}

#[test]
fn find_solutions_leaves_out_the_zeros_that_are_known() {
    // (x - 1)^3 with the zero known as 0.9998: 2e-4 is a third of the distance as the error estimate of the known one, 1e-5 that of the new one
    let o = |r: f64| Options { deflate: vec![vec![r]], ..with(ALL[0]) };
    let mut cube = from_fn(|x: &[f64], f: &mut [f64]| f[0] = (x[0] - 1.0).powi(3));
    let s = solve(&mut cube, &[-1.9], &o(0.9998), &mut never).unwrap();
    assert!(s.status == Status::Converged && (s.x[0] - 0.9998).abs() > 1e-4, "{s:?}");
    assert_eq!(find_solutions(&mut cube, &[-1.9], 3, &o(0.9998), &mut never).unwrap().len(), 0);
    // also as the only one asked for, and after another zero: x (x - 1)^3, 0 first
    assert_eq!(find_solutions(&mut cube, &[-1.9], 1, &o(0.9998), &mut never).unwrap().len(), 0);
    let mut two = from_fn(|x: &[f64], f: &mut [f64]| f[0] = (x[0] + 2.0) * (x[0] - 1.0).powi(3));
    let all = find_solutions(&mut two, &[-1.9], 5, &o(0.9998), &mut never).unwrap();
    assert!(!all.is_empty() && all[0].status == Status::Converged && (all[0].x[0] + 2.0).abs() < 1e-9, "{all:?}");
    assert!(all.iter().all(|s| s.status != Status::Converged || (s.x[0] - 1.0).abs() > 0.1), "{all:?}");
    // a zero that is not the known one is new
    let mut line = from_fn(|x: &[f64], f: &mut [f64]| f[0] = (x[0] - 1.0) * (x[0] - 2.0));
    let all = find_solutions(&mut line, &[3.0], 1, &o(1.0), &mut never).unwrap();
    assert!(all.len() == 1 && (all[0].x[0] - 2.0).abs() < 1e-9, "{all:?}");
    // 1.4 is no zero: |F / F'| = 1.2 there says nothing, and the zeros 1 and 2 are both new
    for x0 in [0.0, 3.0] {
        let all = find_solutions(&mut line, &[x0], 1, &o(1.4), &mut never).unwrap();
        assert!(all.len() == 1 && all[0].status == Status::Converged, "{x0} {all:?}");
    }
    // the error estimate of the known one is used up to 1e-3: at 1 + d it is d / 3 for the triple zero, and with typx = 10 up to 1e-2
    for (d, typx, count) in [(0.0029, vec![], 0), (0.0031, vec![], 1), (0.0031, vec![10.0], 0)] {
        let all = find_solutions(&mut cube, &[-1.9], 1, &Options { typx, ..o(1.0 + d) }, &mut never).unwrap();
        assert_eq!(all.len(), count, "{d} {all:?}");
    }
    // a double zero, 2e-4 beside it, where F = 4e-8 is above tol_f
    let mut square = from_fn(|x: &[f64], f: &mut [f64]| f[0] = (x[0] - 1.0).powi(2));
    assert_eq!(find_solutions(&mut square, &[3.0], 3, &o(1.0002), &mut never).unwrap().len(), 0);
    // cancel is obeyed there, too
    let (mut calls, mut last) = (0, usize::MAX);
    for expected in [None, Some(Error::Cancelled)] {
        // the second time at the last question of the first, which is asked for the error estimate of the known zero
        let mut stop = || {
            calls += 1;
            calls >= last
        };
        assert_eq!(find_solutions(&mut cube, &[-1.9], 3, &o(0.9998), &mut stop).err(), expected);
        (calls, last) = (0, calls);
    }
}

#[test]
fn texts_and_small_answers() {
    for (e, t) in [
        (Error::InvalidInput("abc"), "invalid input: abc"),
        (Error::Unsupported("abc"), "not supported: abc"),
        (Error::TooLarge, "the workspace would exceed max_memory"),
        (Error::Cancelled, "cancelled"),
        (Error::Aborted, "stopped by the callback"),
    ] {
        assert_eq!(e.to_string(), t);
    }
    let empty = Pattern::new(2, vec![0, 0, 0], vec![]).unwrap();
    assert!(empty.is_empty() && empty.len() == 0 && empty.n() == 2);
    assert_eq!(color_columns(&empty, &mut never), Ok((vec![0, 0], 1)));
    // limited Broyden has no matrix to give estimates from
    let s = solve(&mut { problem(12) }, &[-1.0; 6], &with(Method::BroydenLimited), &mut never).unwrap();
    assert_eq!((s.status, s.error_estimate, s.condition, s.at_bound), (Status::Converged, None, None, false));
}

#[test]
fn trials_that_decide_between_two_statuses() {
    // Wegstein: g(0) = 1, g(1) = 3/2, the accelerated point 2 is finite but worse, and x + 2^-k / 2 is never in the domain
    let mut g = |x: f64| match x {
        0.0 => 1.0,
        1.0 => 1.5,
        2.0 => 5.0,
        _ => f64::NAN,
    };
    let s = wegstein(&mut g, 0.0, &ScalarOptions::default(), &mut never).unwrap();
    assert_eq!((s.status, s.x[0], s.residual), (Status::StepTooSmall, 1.0, 0.5));
    // Anderson: G(0, 0) = (1, 0) and G(1, 0) = (2, 1), so df = (0, 1), dG = (1, 1), gamma = 1: the accelerated point is x itself.
    // Every plain step is outside the domain
    let mut p = from_fn(|x: &[f64], g: &mut [f64]| {
        (g[0], g[1]) = if x == [0.0, 0.0] { (1.0, 0.0) } else if x == [1.0, 0.0] { (2.0, 1.0) } else { (f64::NAN, 0.0) };
    });
    let s = fixed_point(&mut p, &[0.0, 0.0], &FixedPointOptions::default(), &mut never).unwrap();
    assert_eq!((s.status, s.iterations, &s.x[..]), (Status::NonFinite, 1, &[1.0, 0.0][..]));
    // g = 4 up to 3/2: the steps 4 and 2 leave the domain, 1 does not: x = 3/4 x + 1/4 g
    for f in [steffensen, wegstein] {
        let mut g = |x: f64| if x > 1.5 { f64::NAN } else { 4.0 };
        let s = f(&mut g, 0.0, &ScalarOptions { max_iter: 1, ..ScalarOptions::default() }, &mut never).unwrap();
        assert_eq!((s.x[0], s.trace[1].control, s.counts.f), (1.0, 0.75, 4));
    }
}

#[test]
fn products_from_the_other_side_and_short_complex_steps() {
    // sqrt(1 - x) = 1/2 from x = 1: the first product J v can only be formed backwards. Its quotient over h = 2^-26 is 2^13
    let mut seen = vec![];
    let mut p = from_fn(|x: &[f64], f: &mut [f64]| {
        seen.push(x[0]);
        f[0] = (1.0 - x[0]).sqrt() - 0.5;
    });
    let s = solve(&mut p, &[1.0], &Options { max_iter: 1, ..with(Method::NewtonKrylov) }, &mut never).unwrap();
    drop(p);
    let h = 2f64.powi(-26);
    assert_eq!(seen[..3], [1.0, 1.0 + h, 1.0 - h]);
    assert!(s.status == Status::IterationLimit && s.iterations == 1, "{s:?}");
    // Im exp(1000 (x + ih - 1/2)) / h at 1/2 is sin(1000 h) / h = 1000 (1 - (1000 h)^2 / 6)
    struct Steep;
    impl Problem for Steep {
        fn f(&mut self, x: &[f64], f: &mut [f64]) -> Result<(), EvalError> {
            f[0] = (1000.0 * (x[0] - 0.5)).exp();
            Ok(())
        }
        fn f_complex(&mut self, a: &[f64], b: &[f64], re: &mut [f64], im: &mut [f64]) -> Result<(), EvalError> {
            let e = (1000.0 * (a[0] - 0.5)).exp();
            (re[0], im[0]) = (e * (1000.0 * b[0]).cos(), e * (1000.0 * b[0]).sin());
            Ok(())
        }
    }
    let o = Options { derivative: Derivative::Complex, ..Options::default() };
    let j = jacobian(&mut Steep, &[0.5], &o, &mut never).unwrap().0.unwrap();
    assert!((j[0] - 1000.0).abs() < 1e-11, "{j:?}");
}

/// F and J (by rows) at x, for the examples of the second-order part of the minimum test.
struct Both<C>(C);
impl<C: FnMut(&[f64]) -> (Vec<f64>, Vec<f64>)> Problem for Both<C> {
    fn f(&mut self, x: &[f64], f: &mut [f64]) -> Result<(), EvalError> {
        f.copy_from_slice(&(self.0)(x).0);
        Ok(())
    }
    fn jacobian(&mut self, x: &[f64], j: &mut [f64]) -> Result<(), EvalError> {
        let (n, rows) = (x.len(), (self.0)(x).1);
        if j.len() == n * n {
            j.iter_mut().enumerate().for_each(|(k, v)| *v = rows[k % n * n + k / n]);
        } else {
            // the diagonal and its neighbours, by columns
            let places = (0..n).flat_map(|c| (c.saturating_sub(1)..(c + 2).min(n)).map(move |r| r * n + c));
            j.iter_mut().zip(places).for_each(|(v, k)| *v = rows[k]);
        }
        Ok(())
    }
}

type Pair = fn(&[f64]) -> (Vec<f64>, Vec<f64>);

#[test]
fn a_saddle_that_j_does_not_show_is_no_minimum() {
    let cases: [(Pair, &[f64]); 6] = [
        // the Hessian of |F|^2 / 2 at 0 is diag(6, -9); (0, -1) is a zero
        (|v| {
            let (x, y) = (v[0], v[1]);
            (vec![3.0 + x * x - 3.0 * y * y, 3.0 * y + x * x - 2.0 * x * y + 3.0 * y * y], vec![2.0 * x, -6.0 * y, 2.0 * x - 2.0 * y, 3.0 - 2.0 * x + 6.0 * y])
        }, &[0.0, 0.0]),
        // walks from (0, 1) to the saddle (0, 0), diag(-1, 2); zeros (2, +-sqrt 3)
        (|v| (vec![v[0] * (2.0 - v[0]) / 2.0, 1.0 + v[1] * v[1] - v[0] * v[0]], vec![1.0 - v[0], 0.0, -2.0 * v[0], 2.0 * v[1]]), &[0.0, 1.0]),
        // 3 + 2 x^2 - 3 y^2 and 3 y, Hessian diag(12, -9), in variables turned by 45 degrees: x and y alone rise by 1.5 t^2
        (|v| {
            let (h, k) = (0.5f64.sqrt(), 18f64.sqrt());
            let (x, y) = (h * (v[0] - v[1]), h * (v[0] + v[1]));
            (vec![3.0 + 2.0 * x * x - 3.0 * y * y, 3.0 * y], vec![h * (4.0 * x - 6.0 * y), h * (-4.0 * x - 6.0 * y), k / 2.0, k / 2.0])
        }, &[0.0, 0.0]),
        // J = 0; |F| rises along x, y and (0.5, 1.118) and falls along (1, -1)
        (|v| {
            let (x, y) = (v[0], v[1]);
            let c = 3.0 * (x + y).powi(2);
            (vec![1.0 + x * x + y * y + 3.0 * x * y, (x + y).powi(3)], vec![2.0 * x + 3.0 * y, 2.0 * y + 3.0 * x, c, c])
        }, &[0.0, 0.0]),
        // the Hessian [1, 20, -20; 20, 400, -342; -20, -342, 400] at (10, 0, 0): after x is eliminated y and z have the diagonal 0
        (|v| {
            let (x, y, z) = (v[0], v[1], v[2]);
            (vec![-5.0 * y * z - 10.0, 2.0 * y * z + 4.0, x - 2.0 * x * z + 2.0 * x * y - 10.0], vec![0.0, -5.0 * z, -5.0 * y, 0.0, 2.0 * z, 2.0 * y, 1.0 - 2.0 * z + 2.0 * y, 2.0 * x, -2.0 * x])
        }, &[10.0, 0.0, 0.0]),
        // |F| = 1e-8: the second derivatives show only up to moves of about 1e-4. |F|^2 = 1e-16 - 3e-8 y^2 + 9 y^4 on the y axis
        (|v| {
            let (x, y, c) = (v[0], v[1], 3e-8f64.sqrt());
            (vec![1e-8 + x * x - 3.0 * y * y, c * y], vec![2.0 * x, -6.0 * y, 0.0, c])
        }, &[0.0, 0.0]),
    ];
    for (k, (f, x0)) in cases.into_iter().enumerate() {
        for m in ALL {
            for derivative in [Derivative::User, Derivative::Forward] {
                let o = Options { derivative, tol_f: 1e-10, ..with(m) };
                let s = solve(&mut Both(f), x0, &o, &mut never).unwrap();
                // the second system can also end at (1, 0), where |F| falls only along a curve (the next test but one)
                let there = k == 1 && (s.x[0] - 1.0).abs() < 1e-3;
                assert!(there || s.status != Status::LocalMinimum, "{k} {m:?} {derivative:?} {s:?}");
            }
        }
    }
    // F = (3 + x^2 - a y^2, 3 y): |F|^2 = 9 + 6 x^2 + (9 - 6 a) y^2 + ... is least at 0 when a < 1.5, although F.F falls along y
    for (a, minimum) in [(1.49, true), (1.51, false), (-1.0, true)] {
        for m in ALL {
            let mut p = Both(|v: &[f64]| (vec![3.0 + v[0] * v[0] - a * v[1] * v[1], 3.0 * v[1]], vec![2.0 * v[0], -2.0 * a * v[1], 0.0, 3.0]));
            let o = Options { derivative: Derivative::User, ..with(m) };
            let s = solve(&mut p, &[0.0, 0.0], &o, &mut never).unwrap();
            assert_eq!(s.status == Status::LocalMinimum, minimum, "{a} {m:?} {s:?}");
        }
    }
}

#[test]
fn the_points_of_the_second_order_part() {
    // F = (1/4) (1 + (x0 / 4)^2 + (x1 - 3)^2), typx = (4, 1), x = (0, 3): the first move is sqrt(1/4) 1e-3 = 5e-4 times (4, 3)
    let mut seen = vec![];
    let mut p = Both(|x: &[f64]| {
        seen.push(x.to_vec());
        let (a, b) = (x[0] / 4.0, x[1] - 3.0);
        (vec![0.25 + 0.25 * (a * a + b * b), 0.0], vec![a / 8.0, b / 2.0, 0.0, 0.0])
    });
    let o = Options { derivative: Derivative::User, final_jacobian: false, typx: vec![4.0, 1.0], ..with(ALL[0]) };
    let s = solve(&mut p, &[0.0, 3.0], &o, &mut never).unwrap().status;
    let (u, v) = (2e-3, 1.5e-3);
    // and the two points one length away: (4, 3) to both sides
    let end = [[u, 0.0], [-u, 0.0], [0.0, v], [0.0, -v], [u, v], [-u, -v], [4.0, 3.0], [-4.0, -3.0]];
    assert!(s == Status::LocalMinimum && seen.len() > 8);
    let last = &seen[seen.len() - 8..];
    assert!(last.iter().zip(&end).all(|(a, b)| (a[0] - b[0]).abs() + (a[1] - 3.0 - b[1]).abs() < 1e-12), "{last:?}");
    // F = 1 + (x + y)^2 - (x - y)^4: only the eigenvalue 0 of the second-order part, with the direction (1, -1), leads to the fall
    let quartic = |c: f64| {
        let mut p = Both(|v: &[f64]| {
            let (s, d) = (v[0] + v[1], v[0] - v[1]);
            (vec![1.0 + s * s + c * d.powi(4); 2], [2.0 * s + 4.0 * c * d.powi(3), 2.0 * s - 4.0 * c * d.powi(3)].repeat(2))
        });
        let o = Options { derivative: Derivative::User, ..with(ALL[0]) };
        solve(&mut p, &[0.0, 0.0], &o, &mut never).unwrap().status
    };
    assert_eq!((quartic(1.0), quartic(-1.0)), (Status::LocalMinimum, Status::StepTooSmall));
}

#[test]
fn a_limit_of_the_minimum_test() {
    // the example of SPEC.md: F0 = 1 + x^2 + y^2 + 3xy, F1 = (x + y)^3 and Fi = xi. The fall along (1, -1) is seen up to n = 20
    for (n, status) in [(20, Status::StepTooSmall), (21, Status::LocalMinimum)] {
        let mut p = Both(|v: &[f64]| {
            let (x, y) = (v[0], v[1]);
            let (mut f, mut j) = (v.to_vec(), vec![0.0; n * n]);
            (0..n).for_each(|i| j[i * n + i] = 1.0);
            (f[0], f[1]) = (1.0 + x * x + y * y + 3.0 * x * y, (x + y).powi(3));
            let c = 3.0 * (x + y).powi(2);
            (j[0], j[1], j[n], j[n + 1]) = (2.0 * x + 3.0 * y, 2.0 * y + 3.0 * x, c, c);
            (f, j)
        });
        let o = Options { derivative: Derivative::User, ..with(ALL[0]) };
        assert_eq!(solve(&mut p, &vec![0.0; n], &o, &mut never).unwrap().status, status, "{n}");
    }
    // F = (x (2 - x) / 2, 1 + y^2 - x^2): |F|^2 is 1/4 at (1, 0), does not fall on a line through it, and is 1/4 - y^4 / 8 + ... at (1 + y^2 / 2, y)
    let mut p = from_fn(|v: &[f64], f: &mut [f64]| (f[0], f[1]) = (v[0] * (2.0 - v[0]) / 2.0, 1.0 + v[1] * v[1] - v[0] * v[0]));
    let s = solve(&mut p, &[0.0, 1.0], &with(ALL[1]), &mut never).unwrap();
    assert!(s.status == Status::LocalMinimum && (s.x[0] - 1.0).abs() < 1e-3 && s.x[1].abs() < 1e-3, "{s:?}");
}

#[test]
fn many_variables_are_moved_together() {
    // F0 = 3 + x0^2 - a x1^2, F1 = 3 x1, Fi = 100 xi, 30 variables: a minimum for a < 1.5 as above. With the pattern x1 is moved together with
    // x4, x7, ..., x28, which raise |F| far more, and only its own rows count
    let bounded = |a: f64, pattern: Option<Pattern>, hole: bool, derivative, lower: Vec<f64>| {
        let mut p = Both(|v: &[f64]| {
            let (mut f, mut j) = (v.to_vec(), vec![0.0; 900]);
            for i in 0..30 {
                f[i] *= 100.0;
                j[31 * i] = 100.0;
            }
            (f[0], f[1]) = (3.0 + v[0] * v[0] - a * v[1] * v[1], 3.0 * v[1]);
            (j[0], j[1], j[31]) = (2.0 * v[0], -2.0 * a * v[1], 3.0);
            if hole && v[28] < -1e-6 {
                f[28] = f64::NAN;
            }
            (f, j)
        });
        let o = Options { derivative, pattern, lower, final_jacobian: false, ..with(ALL[0]) };
        let s = solve(&mut p, &[0.0; 30], &o, &mut never).unwrap();
        (s.status, s.counts.f - s.counts.f_for_jacobian)
    };
    let run = |a: f64, pattern: Option<Pattern>, hole: bool, derivative| bounded(a, pattern, hole, derivative, vec![]);
    // x28 at its bound stays there in one of the two moves of its group, which need not be split
    let mut lower = vec![-9.0; 30];
    lower[28] = 0.0;
    assert_eq!(bounded(1.49, Pattern::banded(30, 1, 1).ok(), false, Derivative::User, lower), (Status::LocalMinimum, 13));

    let band = || Pattern::banded(30, 1, 1).ok();
    // 1 at the start, 2 and 2 for x0 (its column is 0), then 2 for each variable or for each of 3 colours, 2 one length away
    assert_eq!(run(1.49, None, false, Derivative::User), (Status::LocalMinimum, 67));
    assert_eq!(run(1.49, band(), false, Derivative::User), (Status::LocalMinimum, 13));
    // x28 cannot go below 0: its group of 10 is asked once and then one by one
    assert_eq!(run(1.49, band(), true, Derivative::User), (Status::LocalMinimum, 33));
    // with differences the groups are there already
    assert_eq!(run(1.49, band(), false, Derivative::Forward).0, Status::LocalMinimum);
    for hole in [false, true] {
        assert_eq!(run(1.51, band(), hole, Derivative::User).0, Status::StepTooSmall);
        assert_eq!(run(1.51, None, hole, Derivative::User).0, Status::StepTooSmall);
    }
}

#[test]
fn second_order_at_a_bound() {
    // boxes [0, 3]^2 and, with the variables turned round, [-3, 0]^2; only one side is possible for a variable at 0
    let cases: [(Pair, Status); 5] = [
        // |F|^2 = 82 - 52 x^2 + ... on the x axis; y is held. J rounds the x column to (0, -h), whose sign is wrong
        (|v| (vec![9.0 - 3.0 * v[0] * v[0] - v[0] * v[1] + 2.0 * v[1], -1.0 - v[0] * v[0] - v[0] * v[1] - 2.0 * v[1]], vec![-6.0 * v[0] - v[1], 2.0 - v[0], -2.0 * v[0] - v[1], -2.0 - v[0]]), Status::StepTooSmall),
        // |F|^2 = 8 + 4 x^2 + ...; y is held
        (|v| (vec![2.0 + 2.0 * v[0] * v[0] + 2.0 * v[1], -2.0 + v[0] * v[0] - 3.0 * v[1]], vec![4.0 * v[0], 2.0, 2.0 * v[0], -3.0]), Status::LocalMinimum),
        // y goes to 2.27 with F = (0, -8). There F0 rises along x alone by more than F1 falls, but not when y falls with it
        (|v| {
            let (x, y) = (v[0], v[1]);
            (vec![12.0 - 3.0 * x * x - 2.0 * x * y - y * y - 3.0 * y, -8.0 + 2.0 * x * x], vec![-6.0 * x - 2.0 * y, -2.0 * x - 2.0 * y - 3.0, 4.0 * x, 0.0])
        }, Status::StepTooSmall),
        // the same with +2 x^2: a minimum
        (|v| {
            let (x, y) = (v[0], v[1]);
            (vec![12.0 - 3.0 * x * x - 2.0 * x * y - y * y - 3.0 * y, 8.0 + 2.0 * x * x], vec![-6.0 * x - 2.0 * y, -2.0 * x - 2.0 * y - 3.0, 4.0 * x, 0.0])
        }, Status::LocalMinimum),
        // the slope 6e-7 / |F|^2 along x is below tol_g and the curvature is -2: |F|^2 = 1 + 6e-7 x - 2 x^2 + ...
        (|v| (vec![1.0 + 3e-7 * v[0] - v[0] * v[0], v[1]], vec![3e-7 - 2.0 * v[0], 0.0, 0.0, 1.0]), Status::StepTooSmall),
    ];
    for (k, (f, status)) in cases.into_iter().enumerate() {
        for derivative in [Derivative::User, Derivative::Forward] {
            let up = Options { lower: vec![0.0; 2], upper: vec![3.0; 2], derivative, ..with(ALL[0]) };
            let s = solve(&mut Both(f), &[0.0, 0.0], &up, &mut never).unwrap();
            assert_eq!(s.status, status, "{k} {derivative:?} {s:?}");
            let mut turned = Both(|v: &[f64]| {
                let (f, j) = f(&[-v[0], -v[1]]);
                (f, j.iter().map(|t| -t).collect())
            });
            let down = Options { lower: vec![-3.0; 2], upper: vec![0.0; 2], ..up };
            let s = solve(&mut turned, &[0.0, 0.0], &down, &mut never).unwrap();
            assert_eq!(s.status, status, "turned {k} {derivative:?} {s:?}");
        }
    }
    // |F|^2 = 1 + 2 (s x + a x^2 + b y^2 + c x y) + ... in x >= 0. The slope s = 1e-5 > tol_g holds x: 0 is a minimum, although |F| falls from x = 1e-5 on.
    // s = 4e-7 does not, but at the first move x = 1e-3 |F| is still above 1, along x and along (1, -1)
    for (s, a, b, c) in [(1e-5, -1.0, 1.0, 0.0), (4e-7, -1e-4, 1.0, 0.0), (4e-7, 1e-4, 1e-4, 3e-4)] {
        let mut p = Both(|v: &[f64]| {
            let (x, y) = (v[0], v[1]);
            (vec![1.0 + s * x + a * x * x + b * y * y + c * x * y, 0.0], vec![s + 2.0 * a * x + c * y, 2.0 * b * y + c * x, 0.0, 0.0])
        });
        let o = Options { lower: vec![0.0, -3.0], upper: vec![3.0; 2], derivative: Derivative::User, ..with(ALL[0]) };
        assert_eq!(solve(&mut p, &[0.0, 0.0], &o, &mut never).unwrap().status, Status::LocalMinimum, "{s} {a}");
    }
    // F0 = 1 + x^2 + y^2 + c x y in x >= 0, y <= 0, where x y <= 0: it falls along (1, -1) for c = 3 and rises everywhere for c = -3
    for (c, status) in [(3.0, Status::StepTooSmall), (-3.0, Status::LocalMinimum)] {
        let mut p = Both(|v: &[f64]| (vec![1.0 + v[0] * v[0] + v[1] * v[1] + c * v[0] * v[1], 0.0], vec![2.0 * v[0] + c * v[1], 2.0 * v[1] + c * v[0], 0.0, 0.0]));
        let o = Options { lower: vec![0.0, -3.0], upper: vec![3.0, 0.0], derivative: Derivative::User, ..with(ALL[0]) };
        assert_eq!(solve(&mut p, &[0.0, 0.0], &o, &mut never).unwrap().status, status, "{c}");
    }
}

/// Coupled systems F = (h(x0), x1 - k x0) with their J. (1, k) is the direction along which only h changes.
struct Coupled(f64, fn(f64) -> (f64, f64));
impl Problem for Coupled {
    fn f(&mut self, x: &[f64], f: &mut [f64]) -> Result<(), EvalError> {
        (f[0], f[1]) = (self.1(x[0]).0, x[1] - self.0 * x[0]);
        Ok(())
    }
    fn jacobian(&mut self, x: &[f64], j: &mut [f64]) -> Result<(), EvalError> {
        j.copy_from_slice(&[self.1(x[0]).1, -self.0, 0.0, 1.0]);
        Ok(())
    }
}

#[test]
fn a_flat_place_of_coupled_variables_is_no_local_minimum() {
    // zeros: ln 1e6, ln 1e4 and 100; J^T F is small and no single variable is in doubt
    let flat6 = |x: f64| (x.exp() / 1e6 - 1.0, x.exp() / 1e6);
    let flat4 = |x: f64| (x.exp() / 1e4 - 1.0, x.exp() / 1e4);
    let fourth = |x: f64| (x.powi(4) / 1e8 - 1.0, x.powi(3) / 2.5e7);
    let flat20 = |x: f64| (x.exp() / 1e20 - 1.0, x.exp() / 1e20);
    let cases: [(f64, fn(f64) -> (f64, f64), [f64; 2]); 6] = [
        (5.0, flat6, [0.0, 0.0]),
        (0.5, flat6, [0.0, 0.0]),
        (1000.0, flat4, [0.0, 0.0]),
        (5.0, fourth, [0.1, 0.5]),
        // the change of F is below its last digit
        (5.0, flat20, [0.0, 0.0]),
        (0.0, flat20, [0.0, 0.0]),
    ];
    for (k, h, x0) in cases {
        for m in ALL {
            for derivative in [Derivative::User, Derivative::Forward] {
                let o = Options { derivative, ..with(m) };
                let s = solve(&mut Coupled(k, h), &x0, &o, &mut never).unwrap();
                assert_ne!(s.status, Status::LocalMinimum, "{m:?} {derivative:?} {k} {x0:?}");
            }
        }
    }
    for m in [ALL[0], ALL[1], ALL[2], ALL[4]] {
        let s = solve(&mut Coupled(5.0, flat6), &[0.0, 0.0], &with(m), &mut never).unwrap();
        // ln 1e6 and 5 ln 1e6
        let near = (s.x[0] - 13.815510557964274).abs() < 1e-8 && (s.x[1] - 69.07755278982137).abs() < 1e-8;
        assert!(s.status == Status::Converged && near, "{m:?} {s:?}");
    }
    // two flat equations with mixed variables: u = x0 + 0.5 x1 must rise and v = x1 - 0.3 x0 must fall
    let mut p = from_fn(|x: &[f64], f: &mut [f64]| {
        (f[0], f[1]) = ((x[0] + 0.5 * x[1]).exp() / 1e9 - 1.0, (0.3 * x[0] - x[1]).exp() / 1e9 - 1.0);
    });
    for m in ALL {
        assert_ne!(solve(&mut p, &[0.0, 0.0], &with(m), &mut never).unwrap().status, Status::LocalMinimum, "{m:?}");
    }
    // Brown's almost linear system, zero (1, ..., 1), on the line through it on which only the product changes; at the first three points it changes
    // |F| by more than 1e-14 only after long moves
    for a in [0.3, 0.1, 0.01, 0.0343, -0.2138] {
        let mut x = vec![a; 40];
        x[39] = 41.0 - 40.0 * a;
        for m in ALL {
            assert_ne!(solve(&mut problem(7), &x, &with(m), &mut never).unwrap().status, Status::LocalMinimum, "{m:?} {a}");
        }
    }
    // the curved valley x0 x1 = 1e-4 of Powell's badly scaled function: |F| falls by 9 % along it
    let s = solve(&mut problem(2), &[1e-6, 100.0], &with(ALL[3]), &mut never).unwrap();
    assert_eq!(s.status, Status::StepTooSmall);
}

#[test]
fn coupled_minima_are_still_recognised() {
    // |F| is least at (2, 2 k): h = (x0 - 2)^2 + 1
    for k in [0.0, 0.5, 5.0, 1000.0] {
        for m in &ALL[..3] {
            let o = Options { derivative: Derivative::User, ..with(*m) };
            let s = solve(&mut Coupled(k, |x| ((x - 2.0).powi(2) + 1.0, 2.0 * (x - 2.0))), &[3.0, 1.0], &o, &mut never).unwrap();
            assert!(s.status == Status::LocalMinimum && (s.x[0] - 2.0).abs() < 1e-2 && (s.residual - 1.0).abs() < 1e-4, "{m:?} {k} {s:?}");
        }
    }
    // Chebyquad has no zero for n = 8; the least |F|^2 is 0.0035168737256779 (check/chebyquad8.py, 40 digits)
    for m in &ALL[..3] {
        let s = solve(&mut problem(6), &start(6, 8, 1.0), &with(*m), &mut never).unwrap();
        let square: f64 = s.f.iter().map(|v| v * v).sum();
        assert!(s.status == Status::LocalMinimum && (square - 0.0035168737256779).abs() < 1e-11, "{m:?} {square}");
    }
}

#[test]
fn the_joint_moves_of_the_minimum_test() {
    // after the moves the solver tries steps of the size of a rounding error where the status is not given: only the first points are compared.
    // J = (0 0; 5 -1) by rows, F = (h, 0) on the line x1 = 5 x0: J d = 0 for d = (1, 5). From (1, 5) the moves are t (1, 5)
    let run = |lower: Vec<f64>, h: &dyn Fn(f64) -> f64| {
        struct Line<'a>(&'a dyn Fn(f64) -> f64, Vec<f64>, bool);
        impl Problem for Line<'_> {
            fn f(&mut self, x: &[f64], f: &mut [f64]) -> Result<(), EvalError> {
                // the second-order part looks at points off the line, too: there |F| is larger
                let on = (x[1] / x[0] - 5.0).abs() < 1e-6 || x == [0.0, 0.0];
                if on && self.2 {
                    self.1.push(x[0]);
                }
                self.2 &= on;
                (f[0], f[1]) = if on { (self.0(x[0]), 0.0) } else { (1.0, x[1] - 5.0 * x[0]) };
                Ok(())
            }
            fn jacobian(&mut self, _: &[f64], j: &mut [f64]) -> Result<(), EvalError> {
                j.copy_from_slice(&[0.0, 5.0, 0.0, -1.0]);
                Ok(())
            }
        }
        let mut p = Line(h, vec![], true);
        let o = Options { derivative: Derivative::User, final_jacobian: false, lower, ..with(ALL[0]) };
        let s = solve(&mut p, &[1.0, 5.0], &o, &mut never).unwrap();
        (s.status, p.1.split_off(1))
    };
    let near = |a: &[f64], b: &[f64]| a.len() == b.len() && a.iter().zip(b).all(|(a, b)| (a - b).abs() < 1e-6 * (b - 1.0).abs());
    let t = [1e-4, 1e-2, 0.1, 0.25, 0.5, 0.75, 1.0];
    let (up, down): (Vec<f64>, Vec<f64>) = (t.iter().map(|t| 1.0 + t).collect(), t.iter().map(|t| 1.0 - t).collect());
    let (s, x) = run(vec![], &|_| 1.0);
    assert!(s == Status::StepTooSmall && near(&x[..7], &up), "{s:?} {x:?}");
    let (s, x) = run(vec![], &|x| if (x - 1.0).abs() > 0.6 { 2.0 } else { 1.0 });
    assert!(s == Status::LocalMinimum && near(&x, &[&up[..6], &down[..6]].concat()), "{s:?} {x:?}");
    let (s, x) = run(vec![], &|x| if x > 1.0 { 2.0 } else if x < 0.95 { 0.9 } else { 1.0 });
    assert!(s == Status::StepTooSmall && near(&x[..4], &[up[0], down[0], down[1], down[2]]), "{s:?} {x:?}");
    // F has no value on one side: the other one decides
    let (s, x) = run(vec![], &|x| if x > 1.0 { 2.0 } else if x < 1.0 { f64::NAN } else { 1.0 });
    assert!(s == Status::LocalMinimum && near(&x, &[&up[..1], &down[..]].concat()), "{s:?} {x:?}");
    // on both sides: nothing is shown
    assert_ne!(run(vec![], &|x| if x == 1.0 { 1.0 } else { f64::NAN }).0, Status::LocalMinimum);
    // F changes its sign but not its size: it passes 0
    let (s, x) = run(vec![], &|x| if x > 1.05 { -2.0 } else { 1.0 });
    assert!(s == Status::StepTooSmall && near(&x[..3], &up[..3]), "{s:?} {x:?}");
    // both variables at their bounds: one side only
    let (s, x) = run(vec![1.0, 5.0], &|x| if x > 1.0 { 2.0 } else { 1.0 });
    assert!(s == Status::LocalMinimum && near(&x, &up[..1]), "{s:?} {x:?}");
}

#[test]
fn a_direction_between_two_variables() {
    // J = 0 and F = 1 + |x0 - 5|^3 + |x1 - 5|^3: after both variables alone the direction (0.5, 0.5 + 0.6180339887...) is looked at (SPEC.md)
    let mut seen = vec![];
    let mut p = from_fn(|x: &[f64], f: &mut [f64]| {
        seen.push(x.to_vec());
        f.fill(1.0 + (x[0] - 5.0).abs().powi(3) + (x[1] - 5.0).abs().powi(3));
    });
    let o = Options { final_jacobian: false, ..with(ALL[0]) };
    // the differences are rounded to 0
    let s = solve(&mut p, &[5.0, 5.0], &o, &mut never).unwrap();
    drop(p);
    let e = 5e-4 * 0.5 / 1.118033988749895;
    // then the second-order part: each alone, and both; then both one length away
    let (a, b) = (5.005, 4.995);
    let expected = [[a, 5.0], [b, 5.0], [5.0, a], [5.0, b], [5.0 + e, 5.0005], [5.0 - e, 4.9995], [a, 5.0], [b, 5.0], [5.0, a], [5.0, b], [a, a], [b, b], [10.0, 10.0], [0.0, 0.0]];
    assert_eq!((s.status, seen.len()), (Status::LocalMinimum, 17));
    assert!(seen[3..].iter().zip(&expected).all(|(a, b)| (a[0] - b[0]).abs() + (a[1] - b[1]).abs() < 1e-12), "{seen:?}");
}

#[test]
fn when_j_itself_shows_the_rise() {
    // F = (1, x1 + x2, e (x1 - x2)) with x0 fixed: |J d| / |D d| = sqrt(2) e / sqrt(1 + e^2) for d = (0, 1, -1). Up to sqrt(tol_g) = 1e-3
    // F is asked, and F0 does not change
    // Otherwise only the second-order part is looked at: x1 and x2 alone to both sides and both together, and
    // (1, -1) again, because e^2 is below 1e-6; then the size of F one length away: 1 + 4 + 2 + 2 + 2 evaluations
    for (e, status, evaluations) in [(7.0e-4, Status::StepTooSmall, 8), (7.14e-4, Status::LocalMinimum, 11)] {
        struct Slab(f64);
        impl Problem for Slab {
            fn f(&mut self, x: &[f64], f: &mut [f64]) -> Result<(), EvalError> {
                f.copy_from_slice(&[1.0, x[1] + x[2], self.0 * (x[1] - x[2])]);
                Ok(())
            }
            fn jacobian(&mut self, _: &[f64], j: &mut [f64]) -> Result<(), EvalError> {
                j.copy_from_slice(&[0.0, 0.0, 0.0, 0.0, 1.0, self.0, 0.0, 1.0, -self.0]);
                Ok(())
            }
        }
        let bounds = (vec![2.0, -9.0, -9.0], vec![2.0, 9.0, 9.0]);
        let o = Options { derivative: Derivative::User, lower: bounds.0, upper: bounds.1, ..with(ALL[0]) };
        let s = solve(&mut Slab(e), &[2.0, 0.0, 0.0], &o, &mut never).unwrap();
        assert_eq!(s.status, status, "{e} {s:?}");
        assert!(s.counts.f == evaluations, "{e} {s:?}");
    }
}

#[test]
fn banded_patterns() {
    // (0, 1), (1, 2), (2, 3) on the diagonal and below; entries are counted by hand: 5 + 4 + 3 + 4 for n = 5, lower 2, upper 1
    let p = Pattern::banded(5, 2, 1).unwrap();
    assert_eq!((p.n(), p.len(), p.is_empty()), (5, 16, false));
    assert_eq!(p.rows(), [0, 1, 2, 0, 1, 2, 3, 1, 2, 3, 4, 2, 3, 4, 3, 4]);
    assert_eq!(Pattern::banded(3, usize::MAX, usize::MAX).unwrap().rows(), [0, 1, 2, 0, 1, 2, 0, 1, 2]);
    assert!(matches!(Pattern::banded(0, 0, 0), Err(Error::InvalidInput(_))));
    // more bytes than an address can have: refused before anything is allocated
    for (n, l, u) in [(1 << 62, 0, 0), (usize::MAX, 0, 0), (1 << 33, 1 << 33, 1 << 33), (usize::MAX, usize::MAX, 0), (usize::MAX, 0, usize::MAX)] {
        assert_eq!(Pattern::banded(n, l, u), Err(Error::TooLarge), "{n} {l} {u}");
    }
}

#[test]
fn how_small_j_d_must_be_in_the_minimum_test() {
    // F = (1 + x2^2 - 10 p^2, x0 + x1, e p), p = x0 - x1, at 0: J maps x2 to 0 and p to e p, e = 1e-5. e^2 is far below mu = sqrt(3 eps) = 2.6e-8, so
    // both are in the direction that is looked at, d = (-0.309, 0.309, 0.736): |F| falls by 1 - 10 (0.618 / 0.736)^2 < 0. Along x2 alone it rises
    struct Two;
    impl Problem for Two {
        fn f(&mut self, x: &[f64], f: &mut [f64]) -> Result<(), EvalError> {
            let p = x[0] - x[1];
            f.copy_from_slice(&[1.0 + x[2] * x[2] - 10.0 * p * p, x[0] + x[1], 1e-5 * p]);
            Ok(())
        }
        fn jacobian(&mut self, x: &[f64], j: &mut [f64]) -> Result<(), EvalError> {
            let p = 20.0 * (x[0] - x[1]);
            j.copy_from_slice(&[-p, 1.0, 1e-5, p, 1.0, -1e-5, 2.0 * x[2], 0.0, 0.0]);
            Ok(())
        }
    }
    for m in &ALL[..3] {
        let o = Options { derivative: Derivative::User, ..with(*m) };
        assert_eq!(solve(&mut Two, &[0.0; 3], &o, &mut never).unwrap().status, Status::StepTooSmall, "{m:?}");
    }
}

#[test]
fn single_variables_in_the_minimum_test() {
    // J = 1e-7 I and F = (1, 1) at 0: Newton's and all Levenberg steps are multiples of (-1, -1), where |F| doubles, and J maps nothing to nearly 0.
    // b_j^2 = 1/2, so x0 and x1 are also moved alone, to the negative side
    struct Alone(f64, f64, f64);
    impl Problem for Alone {
        fn f(&mut self, x: &[f64], f: &mut [f64]) -> Result<(), EvalError> {
            let t = match (x[0], x[1]) {
                (a, b) if a == 0.0 && b == 0.0 => 1.0,
                (a, b) if b == 0.0 => if a < 0.0 { self.0 } else { self.1 },
                (a, b) if a * b > 0.0 => self.2,
                _ => 2.0,
            };
            f.fill(t);
            Ok(())
        }
        fn jacobian(&mut self, _: &[f64], j: &mut [f64]) -> Result<(), EvalError> {
            j.copy_from_slice(&[1e-7, 0.0, 0.0, 1e-7]);
            Ok(())
        }
    }
    for (below, above, status) in [(0.5, 2.0, Status::StepTooSmall), (1.0, 2.0, Status::StepTooSmall), (2.0, 0.5, Status::LocalMinimum)] {
        for m in &ALL[..3] {
            let o = Options { derivative: Derivative::User, ..with(*m) };
            let run = |both| solve(&mut Alone(below, above, both), &[0.0, 0.0], &o, &mut never).unwrap().status;
            assert_eq!(run(2.0), status, "{m:?} {below} {above}");
            // |F| does not change along Newton's step
            assert_eq!(run(1.0), Status::StepTooSmall, "{m:?} {below} {above}");
        }
    }
}

#[test]
fn newton_and_levenberg_directions_of_the_minimum_test() {
    // F = (t, t, 0, 0), J has the rows 1e-9 p, 1e-5 q, x0 + x1, x2 + x3 with p = x0 - x1, q = x2 - x3. Newton's step has q / p = 1e-4 and the
    // Levenberg step with mu = 3e-8 p / q = 1e-4; the direction with J d nearly 0 has p = q. t = 1 where |F| is not to change, else 2
    struct Pairs(fn(f64, f64) -> bool);
    impl Problem for Pairs {
        fn f(&mut self, x: &[f64], f: &mut [f64]) -> Result<(), EvalError> {
            let (p, q) = ((x[0] - x[1]).abs(), (x[2] - x[3]).abs());
            let t = if p + q == 0.0 || self.0(p, q) { 1.0 } else { 2.0 };
            f.copy_from_slice(&[t, t, 0.0, 0.0]);
            Ok(())
        }
        fn jacobian(&mut self, _: &[f64], j: &mut [f64]) -> Result<(), EvalError> {
            j.copy_from_slice(&[1e-9, 0.0, 1.0, 0.0, -1e-9, 0.0, 1.0, 0.0, 0.0, 1e-5, 0.0, 1.0, 0.0, -1e-5, 0.0, 1.0]);
            Ok(())
        }
    }
    let run = |same| {
        let o = Options { derivative: Derivative::User, tol_g: 1e-4, ..with(ALL[0]) };
        solve(&mut Pairs(same), &[0.0; 4], &o, &mut never).unwrap().status
    };
    assert_eq!(run(|_, _| false), Status::LocalMinimum);
    assert_eq!(run(|p, q| q < 0.01 * p), Status::StepTooSmall);
    assert_eq!(run(|p, q| p < 0.01 * q), Status::StepTooSmall);
    assert_eq!(run(|p, q| p < 2.0 * q && q < 2.0 * p), Status::StepTooSmall);
}

/// F = (h(x), linear, linear) with a constant J given by columns; keeps the points.
struct Slope<H>(H, [f64; 9], Vec<Vec<f64>>);
impl<H: Fn(&[f64]) -> f64> Problem for Slope<H> {
    fn f(&mut self, x: &[f64], f: &mut [f64]) -> Result<(), EvalError> {
        let row = |i: usize| (0..3).map(|j| self.1[3 * j + i] * x[j]).sum::<f64>();
        (f[0], f[1], f[2]) = ((self.0)(x), row(1), row(2));
        self.2.push(x.to_vec());
        Ok(())
    }
    fn jacobian(&mut self, _: &[f64], j: &mut [f64]) -> Result<(), EvalError> {
        j.copy_from_slice(&self.1);
        Ok(())
    }
}

#[test]
fn the_direction_that_j_maps_to_nearly_zero() {
    let o = Options { derivative: Derivative::User, final_jacobian: false, tol_g: 1e-5, ..with(ALL[0]) };
    let bowl = |x: &[f64]| 1.0 + x.iter().map(|v| v * v).sum::<f64>();
    let near = |x: &[f64], y: [f64; 3]| x.iter().zip(y).all(|(a, b)| (a - b).abs() < 1e-10);
    // J has the row (1, 10, 100): D = (1, 10, 100), D d = z - mean of z, z = (0.5, 1.1180340, 0.7360680), so D d = (-0.2847007, 0.3333333, -0.0486327)
    // and d is a multiple of (-1, 0.1170820, -0.0017082)
    let mut p = Slope(bowl, [0.0, 1.0, 0.0, 0.0, 10.0, 0.0, 0.0, 100.0, 0.0], vec![]);
    assert_eq!(solve(&mut p, &[0.0; 3], &o, &mut never).unwrap().status, Status::LocalMinimum);
    // then 6 points with one variable moved, 6 with two and 2 one length away
    assert_eq!(p.2.len(), 3 + 14);
    assert!(near(&p.2[1], [-1e-4, 1.170820e-5, -1.70821e-7]) && near(&p.2[2], [1e-4, -1.170820e-5, 1.70821e-7]), "{:?}", p.2);
    // J has the rows x0 + x1 and e (x0 - x1) with e^2 = mu = sqrt(3 eps): the part along x0 - x1 is multiplied by mu / (2 e^2 + mu) = 1/3 three
    // times. It is (0.5 - 1.1180340) / 2 = -0.3090170 at first and 0.7360680 along x2: -0.3090170 / 27 / 0.7360680 = -0.0155489
    let e = (3.0 * f64::EPSILON).sqrt().sqrt();
    let mut p = Slope(bowl, [0.0, 1.0, e, 0.0, 1.0, -e, 0.0, 0.0, 0.0], vec![]);
    assert_eq!(solve(&mut p, &[0.0; 3], &o, &mut never).unwrap().status, Status::LocalMinimum);
    assert_eq!(p.2.len(), 5 + 14);
    assert!(near(&p.2[1], [0.0, 0.0, 1e-3]) && near(&p.2[2], [0.0, 0.0, -1e-3]), "{:?}", p.2);
    assert!(near(&p.2[3], [-1.55489e-6, 1.55489e-6, 1e-4]) && near(&p.2[4], [1.55489e-6, -1.55489e-6, -1e-4]), "{:?}", p.2);
    // J has the rows 1e-6 (x0 - x1) and x0 + x1: the Levenberg step is along x0 - x1 and makes J s tiny, but it points exactly against F, so the
    // model reduces |F| by all of it. |F| does not change unless x2 moves
    let mut p = Slope(|x: &[f64]| if x[2] == 0.0 { 1.0 } else { 2.0 }, [1e-6, 1.0, 0.0, -1e-6, 1.0, 0.0, 0.0, 0.0, 0.0], vec![]);
    assert_eq!(solve(&mut p, &[0.0; 3], &o, &mut never).unwrap().status, Status::StepTooSmall);
}

/// Systems with a zero at (1, 1) (one variable: at 1) where J is singular, written out so that F is rounded. F by equations, J by rows.
const SINGULAR_ZEROS: [(usize, Pair); 5] = [
    // the input of the review of round 6: J has the rank 1
    (2, |v| {
        let (x, y) = (v[0], v[1]);
        (vec![2.0 * x * y - 2.0 * x - 2.0 * y + 2.0, x * y - 2.0 * x - 2.0 * y + 3.0], vec![2.0 * y - 2.0, 2.0 * x - 2.0, y - 2.0, x - 2.0])
    }),
    // a circle and its tangent
    (2, |v| (vec![v[0] * v[0] + v[1] * v[1] - 2.0, v[0] + v[1] - 2.0], vec![2.0 * v[0], 2.0 * v[1], 1.0, 1.0])),
    // (x - 1)^2 and x + y^2 - 2
    (2, |v| (vec![v[0] * v[0] - 2.0 * v[0] + 1.0, v[0] + v[1] * v[1] - 2.0], vec![2.0 * v[0] - 2.0, 0.0, 1.0, 2.0 * v[1]])),
    // (x - 1)^2 - (y - 1)^2 and (x - 1) (y - 1): J is 0
    (2, |v| {
        let (x, y) = (v[0], v[1]);
        (vec![x * x - 2.0 * x + 1.0 - (y * y - 2.0 * y + 1.0), x * y - x - y + 1.0], vec![2.0 * x - 2.0, 2.0 - 2.0 * y, y - 1.0, x - 1.0])
    }),
    // (x - 1)^4
    (1, |v| {
        let x = v[0];
        (vec![(((x - 4.0) * x + 6.0) * x - 4.0) * x + 1.0], vec![((4.0 * x - 12.0) * x + 12.0) * x - 4.0])
    }),
];

fn singular_zero(k: usize, factor: f64) -> impl Problem {
    Both(move |v: &[f64]| {
        let (f, j) = SINGULAR_ZEROS[k].1(v);
        (f.iter().map(|a| a * factor).collect(), j.iter().map(|a| a * factor).collect())
    })
}

#[test]
fn no_local_minimum_beside_the_zero_of_the_review() {
    // rounding keeps the residual above tol_f, and x is about 2e-8 away from the zero
    for m in &ALL[..2] {
        let s = solve(&mut singular_zero(0, 1e6), &[0.05, 0.9452], &with(*m), &mut never).unwrap();
        assert_eq!(s.status, Status::StepTooSmall, "{m:?} {s:?}");
        assert!(s.residual < 1e-8 && s.x.iter().all(|v| (v - 1.0).abs() < 1e-6), "{m:?} {s:?}");
    }
}

#[test]
fn no_local_minimum_beside_zeros_with_a_singular_jacobian() {
    // None of these systems has a minimum of |F| with |F| > 0 at which a run from these starts ends. The input of the review from all 1000
    // starts, the others from every 10th one; with SINGULAR_ALL set all of them, also with the factor 1 (about 80 s in the debug profile)
    let all = std::env::var("SINGULAR_ALL").is_ok();
    let mut wrong = vec![];
    for k in 0..SINGULAR_ZEROS.len() {
        for (factor, tol_f) in [(1e6, 1e-10), (1.0, 0.0)].into_iter().take(if all { 2 } else { 1 }) {
            for (derivative, m) in [Derivative::Forward, Derivative::User].into_iter().flat_map(|d| ALL.map(|m| (d, m))) {
                let every = if all || (k == 0 && derivative == Derivative::Forward) { 1 } else { 10 };
                let o = Options { derivative, tol_f, final_jacobian: false, ..with(m) };
                let mut count = 0;
                for i in (0..1000).step_by(every) {
                    // every 10th start has all 40 values of a, and 5 of the 25 values of b
                    let (a, b) = (0.05 + 0.05 * (i / 25) as f64, 0.02 + 1.85 / 24.0 * (i % 25) as f64);
                    let x = if SINGULAR_ZEROS[k].0 == 1 { vec![a + 0.0013 * (i % 25) as f64] } else { vec![a, b] };
                    count += usize::from(solve(&mut singular_zero(k, factor), &x, &o, &mut never).unwrap().status == Status::LocalMinimum);
                }
                if count > 0 {
                    wrong.push((k, factor, derivative, m, count));
                }
            }
        }
    }
    assert!(wrong.is_empty(), "{wrong:?}");
}

#[test]
fn a_residual_at_the_level_of_rounding_is_no_minimum() {
    let o = |typx| Options { derivative: Derivative::User, final_jacobian: false, tol_f: 0.0, typx, ..with(ALL[0]) };
    for (part, status) in [(9.99, Status::StepTooSmall), (10.01, Status::LocalMinimum)] {
        // F = r + x^2 for x > 0 and r + 5 x^2 for x < 0 at 0 with typx = 2: |F| is 4 and 20 at the distance 2, J is 0, so the limit is 10 eps 4
        let r = part * f64::EPSILON * 4.0;
        let mut p = Both(|v: &[f64]| (vec![r + v[0] * v[0] * if v[0] > 0.0 { 1.0 } else { 5.0 }], vec![0.0]));
        assert_eq!(solve(&mut p, &[0.0], &o(vec![2.0]), &mut never).unwrap().status, status, "{part}");
        let mut p = Both(|v: &[f64]| (vec![r + v[0] * v[0] * if v[0] > 0.0 { 5.0 } else { 1.0 }], vec![0.0]));
        assert_eq!(solve(&mut p, &[0.0], &o(vec![2.0]), &mut never).unwrap().status, status, "{part}");
        // F = (r + x^2, 1e5 (y - z), 7e4 (y + z - 20)) at (0, 10, 10): the terms are 2e6 and 1.4e6. The bounds keep F small one length away
        let r = part * f64::EPSILON * 2e6;
        let mut p = Both(|v: &[f64]| {
            let (y, z) = (v[1], v[2]);
            (vec![r + v[0] * v[0], 1e5 * (y - z), 7e4 * (y + z - 20.0)], vec![0.0, 0.0, 0.0, 0.0, 1e5, -1e5, 0.0, 7e4, 7e4])
        });
        let o = Options { lower: vec![-1.0, 9.999, 9.999], upper: vec![1.0, 10.001, 10.001], ..o(vec![1.0, 3.0, 0.5]) };
        assert_eq!(solve(&mut p, &[0.0, 10.0, 10.0], &o, &mut never).unwrap().status, status, "{part}");
    }
}

#[test]
fn a_short_step_that_promises_much_is_no_minimum() {
    // 8 (1 + x0^2, q + k |x1 - a|) with the row (0, 8 k) of J: by J the step -q / k reduces |F|^2 by the part q^2 / (1 + q^2), but no step does.
    // This refuses a minimum when the part is above 0.1 (q > 1/3) and the step shorter than 1e-4 max(|a|, typx)
    let (yes, no) = (Status::LocalMinimum, Status::StepTooSmall);
    let cases = [
        (0.332, 1e6, 0.0, 1.0, yes), (0.335, 1e6, 0.0, 1.0, no),
        (0.4, 3990.0, 0.0, 1.0, yes), (0.4, 4010.0, 0.0, 1.0, no),
        (0.4, 1995.0, 0.0, 2.0, yes), (0.4, 2005.0, 0.0, 2.0, no),
        (0.4, 1330.0, 3.0, 2.0, yes), (0.4, 1337.0, 3.0, 2.0, no),
    ];
    for (q, k, a, typ, status) in cases {
        let mut p = Both(|v: &[f64]| (vec![8.0 * (1.0 + v[0] * v[0]), 8.0 * (q + k * (v[1] - a).abs())], vec![0.0, 0.0, 0.0, 8.0 * k]));
        for m in &ALL[..3] {
            let o = Options { derivative: Derivative::User, tol_g: 0.5, typx: vec![1.0, typ], ..with(*m) };
            assert_eq!(solve(&mut p, &[0.0, a], &o, &mut never).unwrap().status, status, "{m:?} {q} {k} {a}");
        }
    }
}
