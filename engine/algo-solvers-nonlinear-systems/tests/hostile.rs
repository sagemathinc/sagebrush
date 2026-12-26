//! Random problems and options, many of them absurd: no panic, no wrong `Converged`, bounds and limits kept, counts right.
mod common;
use nu_opt_nonlinear_systems::*;

struct Rng(u64);
impl Rng {
    fn next(&mut self) -> u64 {
        self.0 ^= self.0 << 13;
        self.0 ^= self.0 >> 7;
        self.0 ^= self.0 << 17;
        self.0
    }
    fn below(&mut self, n: usize) -> usize {
        (self.next() >> 33) as usize % n
    }
    fn unit(&mut self) -> f64 {
        (self.next() >> 11) as f64 / (1u64 << 53) as f64
    }
    fn wild(&mut self) -> f64 {
        let v = 2.0 * self.unit() - 1.0;
        match self.below(12) {
            0 => 0.0,
            1 => v * 1e150,
            2 => v * 1e-150,
            3 => v * 1e300,
            4 => v * 1e8,
            5 => v.round(),
            _ => v * 3.0,
        }
    }
}

struct Nasty {
    kind: usize,
    c: Vec<f64>,
    lo: Vec<f64>,
    hi: Vec<f64>,
    calls: usize,
    outside: bool,
}

impl Nasty {
    fn value(&self, x: &[f64], out: &mut [f64]) -> Result<(), EvalError> {
        let n = x.len();
        for i in 0..n {
            let (a, b, c) = (x[i], x[(i + 1) % n], self.c[i]);
            out[i] = match self.kind {
                0 => a * a + 1.0,
                1 => c,
                2 => (a - c).signum(),
                3 => (a * c).exp() - 1.0 + b,
                4 => (a - c).sqrt() + b,
                5 => a.ln() + c,
                6 => c * (a - 1.0) + 0.1 * b * b,
                7 => a * a * a - 2.0 * a + 2.0 + c * b,
                8 => (a - c) * 1e200,
                9 => (a - c) * 1e-200,
                10 => 0.0,
                11 => x.iter().sum::<f64>() - c,
                12 => (1e3 * a).sin() + b * c,
                13 => 1.0 / a - c,
                14 => a.abs().sqrt() * a.signum() + 1e-3 * b,
                15 if a > c => return Err(EvalError::NotFinite),
                15 => a - c + b.tanh(),
                16 => f64::NAN,
                _ => a.atan() + 0.01 * b,
            };
        }
        Ok(())
    }
}

impl Problem for Nasty {
    fn f(&mut self, x: &[f64], out: &mut [f64]) -> Result<(), EvalError> {
        self.calls += 1;
        assert!(x.iter().all(|v| v.is_finite()));
        self.outside |= (0..x.len()).any(|i| x[i] < self.lo[i] || x[i] > self.hi[i]);
        self.value(x, out)
    }
    fn jv(&mut self, _x: &[f64], v: &[f64], out: &mut [f64]) -> Result<(), EvalError> {
        // a wrong product: must not lead to a wrong status
        out.iter_mut().zip(v).for_each(|(o, v)| *o = -2.0 * v);
        Ok(())
    }
    fn precondition(&mut self, _x: &[f64], v: &[f64], out: &mut [f64]) -> Result<(), EvalError> {
        out.iter_mut().enumerate().for_each(|(i, o)| *o = v[i] * self.c[i]);
        Ok(())
    }
}

fn run(seed: u64, count: usize) -> [usize; 8] {
    let mut r = Rng(seed);
    let mut seen = [0; 8];
    for _ in 0..count {
        let n = [1, 1, 2, 3, 5, 9][r.below(6)];
        let v = |r: &mut Rng| (0..n).map(|_| r.wild()).collect::<Vec<f64>>();
        let (x0, c) = (v(&mut r), v(&mut r));
        let method = [
            Method::NewtonLineSearch,
            Method::NewtonDogleg,
            Method::Broyden,
            Method::BroydenLimited,
            Method::NewtonKrylov,
        ][r.below(5)];
        let mut o = Options { method, max_iter: 60, max_evals: 1 + r.below(900), ..Options::default() };
        o.tol_f = [1e-10, 0.0, 1e-3, 1e100][r.below(4)];
        o.tol_x = [1e-14, 0.0, 1e-3][r.below(3)];
        o.batch = 1 + r.below(4);
        o.memory = 1 + r.below(5);
        o.gmres_m = 1 + r.below(4);
        o.auto_scale = r.below(2) == 0;
        o.final_jacobian = r.below(3) > 0;
        o.user_jv = r.below(4) == 0;
        o.use_preconditioner = r.below(4) == 0;
        o.broyden_restart = r.below(4);
        if r.below(3) == 0 {
            o.typx = (0..n).map(|_| 10f64.powi(r.below(30) as i32 - 15)).collect();
            o.typf = (0..n).map(|_| 10f64.powi(r.below(200) as i32 - 100)).collect();
        }
        if r.below(3) == 0 {
            // complete pattern, or one that is wrong for most problems
            o.pattern = Pattern::banded(n, r.below(n + 1), r.below(n + 1)).ok();
        }
        let (mut lo, mut hi) = (vec![f64::NEG_INFINITY; n], vec![f64::INFINITY; n]);
        if method == Method::NewtonLineSearch && r.below(2) == 0 {
            for i in 0..n {
                let (a, b) = (r.wild(), r.wild());
                if r.below(4) > 0 {
                    lo[i] = a.min(b);
                }
                if r.below(4) > 0 {
                    hi[i] = if r.below(8) == 0 { a.min(b) } else { a.max(b) };
                }
            }
            (o.lower, o.upper) = (lo.clone(), hi.clone());
        } else if method == Method::NewtonLineSearch && r.below(2) == 0 {
            o.deflate = (0..1 + r.below(3)).map(|_| v(&mut r)).collect();
            o.deflation_shift = [1.0, 0.0, 1e-3][r.below(3)];
            o.deflation_power = [2.0, 1.0, 3.5][r.below(3)];
        }
        let mut p = Nasty { kind: r.below(18), c, lo: lo.clone(), hi: hi.clone(), calls: 0, outside: false };
        let what = format!("{method:?} kind {} x0 {x0:?} c {:?} {o:?}", p.kind, p.c);
        match solve(&mut p, &x0, &o, &mut common::never) {
            Err(e) => assert!(matches!(e, Error::InvalidInput(_)), "{e:?} {what}"),
            Ok(s) => {
                seen[s.status as usize] += 1;
                assert_eq!(p.calls, s.counts.f, "{what}");
                assert!(s.counts.f <= o.max_evals && s.counts.f_for_jacobian <= s.counts.f, "{what}");
                assert!(!p.outside && s.x.iter().all(|v| v.is_finite()), "{what}");
                assert!((0..n).all(|i| s.x[i] >= lo[i] && s.x[i] <= hi[i]), "{what}");
                let mut f = vec![0.0; n];
                let typf = |i: usize| o.typf.get(i).copied().unwrap_or(1.0);
                if p.value(&s.x, &mut f).is_ok() && f.iter().all(|v| v.is_finite()) && s.residual.is_finite() {
                    assert_eq!(f, s.f, "{what}");
                    let res = (0..n).fold(0.0f64, |m, i| m.max(f[i].abs() / typf(i)));
                    assert_eq!(res, s.residual, "{what}");
                }
                if s.status == Status::Converged {
                    assert!(s.residual <= o.tol_f, "{what}");
                } else if o.deflate.is_empty() {
                    assert!(!(s.residual <= o.tol_f), "{:?} {} {what}", s.status, s.residual);
                }
                assert!(s.error_estimate.map_or(true, |e| e >= 0.0), "{what}");
                assert!(s.condition.map_or(true, |e| e >= 0.0), "{:?} {what}", s.condition);
                let mut t = s.trace.iter().map(|t| t.evaluations);
                assert!(t.clone().zip(t.by_ref().skip(1)).all(|(a, b)| a < b), "{what}");
            }
        }
    }
    seen
}

#[test]
fn random_nonsense() {
    // HOSTILE_SEED and HOSTILE_RUNS: longer runs by hand
    let var = |k: &str, d: u64| std::env::var(k).ok().and_then(|v| v.parse().ok()).unwrap_or(d);
    let seen = run(var("HOSTILE_SEED", 20261225), var("HOSTILE_RUNS", 6000) as usize);
    // every status occurs
    assert!(seen[..7].iter().all(|k| *k > 0), "{seen:?}");
}

#[test]
fn random_fixed_points() {
    let mut r = Rng(99);
    for _ in 0..3000 {
        let n = [1, 2, 3, 6][r.below(4)];
        let (x0, c): (Vec<f64>, Vec<f64>) = (0..n).map(|_| (r.wild(), r.wild())).unzip();
        let o = FixedPointOptions {
            memory: r.below(7),
            beta: [1.0, 0.5, 1e-3][r.below(3)],
            restart: r.below(4),
            max_condition: [1e10, 1.0, 50.0][r.below(3)],
            growth: [10.0, 1.0, 1e300][r.below(3)],
            delay: r.below(3),
            max_iter: 80,
            max_evals: 1 + r.below(200),
            ..FixedPointOptions::default()
        };
        let free = |s: f64| vec![s * f64::INFINITY; n];
        let mut p = Nasty { kind: r.below(18), c, lo: free(-1.0), hi: free(1.0), calls: 0, outside: false };
        let s = fixed_point(&mut p, &x0, &o, &mut common::never).unwrap();
        let what = format!("kind {} {x0:?} {:?} {o:?}", p.kind, p.c);
        assert_eq!(p.calls, s.counts.f, "{what}");
        assert!(s.counts.f <= o.max_evals, "{what}");
        assert_eq!(s.status == Status::Converged, s.residual <= o.tol_f, "{what}");
        if n == 1 {
            let c = p.c[0];
            for f in [steffensen, wegstein] {
                let so = ScalarOptions { max_iter: 50, ..ScalarOptions::default() };
                let mut calls = 0;
                let mut g = |x: f64| {
                    calls += 1;
                    x * c - 0.3 * (x * x) / (1.0 + c)
                };
                let s = f(&mut g, x0[0], &so, &mut common::never).unwrap();
                assert_eq!(calls, s.counts.f);
                assert_eq!(s.status == Status::Converged, s.residual <= so.tol_f);
            }
        }
    }
}

/// `run` in its own thread; it has 5 s, so that an endless loop fails the test and does not hang it.
fn in_time<T: Send + 'static>(run: impl FnOnce() -> T + Send + 'static) -> T {
    let (send, receive) = std::sync::mpsc::channel();
    std::thread::spawn(move || send.send(run()));
    receive.recv_timeout(std::time::Duration::from_secs(5)).expect("no answer after 5 s")
}

/// F = (a x0 - r, a x1 - r, x2 - 1); the zero x0 = x1 = r / a.
fn far_zero(a: f64, r: f64) -> impl Problem {
    from_fn(move |x: &[f64], f: &mut [f64]| {
        assert!(x.iter().all(|v| v.is_finite()));
        (f[0], f[1], f[2]) = (a * x[0] - r, a * x[1] - r, x[2] - 1.0);
    })
}

#[test]
fn a_dogleg_step_that_overflows_is_shortened() {
    // round 5, input A: the zero 2.6e308 is no double, and |x + s| overflows. With 1.5e303 the zero is 1.5e308
    let run = |r: f64| {
        in_time(move || {
            let o = Options { method: Method::NewtonDogleg, auto_scale: false, ..Options::default() };
            solve(&mut far_zero(1e-5, r), &[1e308, 1e308, 2.0], &o, &mut common::never).unwrap()
        })
    };
    let s = run(2.6e303);
    assert_eq!(s.status, Status::StepTooSmall, "{s:?}");
    assert!(s.trace.iter().all(|t| t.control.is_finite()) && s.residual < 1.6e303, "{s:?}");
    let s = run(1.5e303);
    assert!((s.x[0] / 1.5e308 - 1.0).abs() < 1e-7 && s.trace.iter().all(|t| t.control.is_finite()), "{s:?}");
}

/// u + v = 5e297, u + (1 + 1e-10) v = -5e297 with u = x0 / 1e10, v = x1 / 1e10, and x2 = 1.
struct Skew;
impl Problem for Skew {
    fn f(&mut self, x: &[f64], f: &mut [f64]) -> Result<(), EvalError> {
        assert!(x.iter().all(|v| v.is_finite()));
        let (u, v) = (x[0] / 1e10, x[1] / 1e10);
        (f[0], f[1], f[2]) = (u + v - 5e297, u + (1.0 + 1e-10) * v + 5e297, x[2] - 1.0);
        Ok(())
    }
    fn jacobian(&mut self, _: &[f64], j: &mut [f64]) -> Result<(), EvalError> {
        j.copy_from_slice(&[1e-10, 1e-10, 0.0, 1e-10, (1.0 + 1e-10) * 1e-10, 0.0, 0.0, 0.0, 1.0]);
        Ok(())
    }
}

#[test]
fn the_first_radius_is_a_double() {
    // round 5, input B: trust_factor |D x0| overflows
    let run = |yes_from: usize| {
        in_time(move || {
            let o = Options {
                method: Method::NewtonDogleg,
                derivative: Derivative::User,
                trust_factor: 1.7e308,
                typx: vec![1e10, 1e10, 1.0],
                max_iter: 20,
                max_evals: 1000,
                final_jacobian: false,
                ..Options::default()
            };
            let mut asked = 0;
            solve(&mut Skew, &[0.0, 0.0, 2.0], &o, &mut || {
                asked += 1;
                asked > yes_from
            })
        })
    };
    let s = run(usize::MAX).unwrap();
    assert!(s.status != Status::Converged && s.counts.f <= 1000, "{s:?}");
    assert!(s.trace.iter().all(|t| t.control.is_finite()), "{s:?}");
    assert!((0..8).all(|k| matches!(run(k), Err(Error::Cancelled))));
}

#[test]
fn differences_near_the_largest_double() {
    // F is not finite below MAX and there is no double above it: no Jacobian
    let mut p = from_fn(|x: &[f64], f: &mut [f64]| {
        assert!(x[0].is_finite());
        f[0] = (x[0] - f64::MAX).sqrt().atan() + 1.0;
    });
    let j = |p: &mut dyn Problem, lower: Vec<f64>| jacobian(p, &[f64::MAX], &Options { lower, ..Options::default() }, &mut common::never);
    assert_eq!(j(&mut p, vec![]).unwrap().0, None);
    // a lower bound nearer than h, and no upper bound: from 1e308 less than h below MAX, MAX is the farther side
    let mut line = from_fn(|x: &[f64], f: &mut [f64]| {
        assert!(x[0].is_finite());
        f[0] = x[0] / 1e300;
    });
    assert!(matches!(j(&mut line, vec![f64::MAX]), Err(Error::InvalidInput(_))));
    let x = f64::MAX * (1.0 - 1e-9);
    let o = Options { lower: vec![x], ..Options::default() };
    let (d, _) = jacobian(&mut line, &[x], &o, &mut common::never).unwrap();
    assert!((d.unwrap()[0] * 1e300 - 1.0).abs() < 1e-5);
}

#[test]
fn every_method_shortens_a_step_that_overflows() {
    // F = x / 1e305 - 2600 from 1e308 (one variable, exact slope): the zero 2.6e308 is no double. x + s = inf must not look like a step
    // of length 0: half the step, 1.8e308, is above MAX as well, a quarter, 1.4e308, is not
    for method in [Method::NewtonLineSearch, Method::NewtonDogleg, Method::Broyden, Method::BroydenLimited, Method::NewtonKrylov] {
        for bounds in [false, true] {
            if bounds && method != Method::NewtonLineSearch {
                continue;
            }
            let mut p = from_fn(|x: &[f64], f: &mut [f64]| f[0] = x[0] / 1e305 - 2600.0);
            let lower = if bounds { vec![0.0] } else { vec![] };
            let o = Options { method, lower, max_iter: 1, ..Options::default() };
            let s = solve(&mut p, &[1e308], &o, &mut common::never).unwrap();
            assert!(s.iterations == 1 && s.x[0] > 1.1e308 && s.residual < 1500.0, "{method:?} {bounds} {s:?}");
        }
    }
}
