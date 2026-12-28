//! Errors, callbacks that fail, and functions that make no sense: always an answer, never a panic, always an end.
use nu_nlp_sqp_filter::*;
use std::cell::Cell;

const INF: f64 = f64::INFINITY;

/// min (x1 - 2)^2 + x2^2 with x1 x2 = 1; `bad` says which call fails and how
struct Faulty {
    bad: Callback,
    how: Result<f64, Fail>,
    after: usize,
    seen: usize,
}

impl Faulty {
    fn check(&mut self, who: Callback, v: &mut [f64]) -> Result<(), Fail> {
        if who == self.bad {
            self.seen += 1;
            if self.seen > self.after {
                v[0] = self.how?;
            }
        }
        Ok(())
    }
}

impl Nlp for Faulty {
    fn objective(&mut self, x: &[f64]) -> Result<f64, Fail> {
        let mut f = [(x[0] - 2.0).powi(2) + x[1] * x[1]];
        self.check(Callback::Objective, &mut f)?;
        Ok(f[0])
    }
    fn gradient(&mut self, x: &[f64], g: &mut [f64]) -> Result<(), Fail> {
        g.copy_from_slice(&[2.0 * x[0] - 4.0, 2.0 * x[1]]);
        self.check(Callback::Gradient, g)
    }
    fn constraints(&mut self, x: &[f64], c: &mut [f64]) -> Result<(), Fail> {
        c[0] = x[0] * x[1];
        self.check(Callback::Constraints, c)
    }
    fn jacobian(&mut self, x: &[f64], j: &mut [f64]) -> Result<(), Fail> {
        j.copy_from_slice(&[x[1], x[0]]);
        self.check(Callback::Jacobian, j)
    }
    fn hessian(&mut self, _: &[f64], s: f64, y: &[f64], w: &mut [f64]) -> Result<(), Fail> {
        w.copy_from_slice(&[2.0 * s, -y[0], -y[0], 2.0 * s]);
        self.check(Callback::Hessian, w)
    }
}

fn faulty(bad: Callback, how: Result<f64, Fail>, after: usize) -> Solution {
    let mut p = Faulty { bad, how, after, seen: 0 };
    let b = Bounds { cl: &[1.0], cu: &[1.0], xl: &[-INF; 2], xu: &[INF; 2] };
    solve(&mut p, &b, &[1.0, 1.5], None, &Options::default(), &|| false).unwrap()
}

#[test]
fn callbacks_that_fail() {
    use Callback::*;
    for who in [Objective, Gradient, Constraints, Jacobian, Hessian] {
        // at the start nothing can be done without a value
        for how in [Ok(f64::NAN), Ok(INF), Err(Fail::Undefined), Err(Fail::Stop)] {
            let s = faulty(who, how, 0);
            assert_eq!(s.status, Status::CallbackError(who));
            assert_eq!((s.x.len(), s.y.len(), s.z.len(), s.c.len(), s.history.len()), (2, 1, 2, 1, 0));
            // no value of c: NaN, not 0; otherwise c = 1.5 and the violation 1/2
            if who == Constraints {
                assert!(s.c[0].is_nan() && s.residuals.violation.is_nan());
            } else {
                assert_eq!((s.c[0], s.residuals.violation), (1.5, 0.5));
            }
        }
        assert_eq!(faulty(who, Err(Fail::Stop), 2).status, Status::CallbackError(who));
        // a missing value later on only refuses that step; if all later ones are missing, no step is accepted, except in the
        // restoration phase, which does not need f
        let s = faulty(who, Err(Fail::Undefined), 1);
        assert_eq!(s.status, Status::Stalled);
        assert!(s.history[1..].iter().all(|r| r.kind == Kind::Restoring), "{who:?} {:?}", s.history);
        assert!(s.history.len() == 1 || matches!(who, Objective | Gradient | Hessian));
    }
    // the problem itself is sound
    let s = faulty(Objective, Ok(0.0), usize::MAX);
    assert_eq!(s.status, Status::Converged);
    assert!((s.x[0] * s.x[1] - 1.0).abs() < 1e-8);
}

struct Log;

impl Nlp for Log {
    fn objective(&mut self, x: &[f64]) -> Result<f64, Fail> {
        // NaN for x < 0
        Ok(x[0] - x[0].ln())
    }
    fn gradient(&mut self, x: &[f64], g: &mut [f64]) -> Result<(), Fail> {
        g[0] = 1.0 - 1.0 / x[0];
        Ok(())
    }
    fn constraints(&mut self, _: &[f64], _: &mut [f64]) -> Result<(), Fail> {
        Err(Fail::Stop) // m = 0: never called
    }
    fn jacobian(&mut self, _: &[f64], _: &mut [f64]) -> Result<(), Fail> {
        Err(Fail::Stop)
    }
}

#[test]
fn undefined_regions_and_a_missing_hessian() {
    let b = Bounds { cl: &[], cu: &[], xl: &[-INF], xu: &[INF] };
    let bfgs = Options { hessian: Hessian::Bfgs, ..Options::default() };
    for x0 in [1e-3, 0.2, 30.0] {
        let s = solve(&mut Log, &b, &[x0], None, &bfgs, &|| false).unwrap();
        assert_eq!(s.status, Status::Converged);
        assert!((s.x[0] - 1.0).abs() < 1e-7 && (s.objective - 1.0).abs() < 1e-14);
        assert_eq!((s.counts.constraints, s.counts.jacobian, s.counts.hessian), (0, 0, 0));
    }
    // the default of `hessian` gives up
    let s = solve(&mut Log, &b, &[0.2], None, &Options::default(), &|| false).unwrap();
    assert_eq!(s.status, Status::CallbackError(Callback::Hessian));
    let s = solve(&mut Log, &b, &[-1.0], None, &bfgs, &|| false).unwrap();
    assert_eq!(s.status, Status::CallbackError(Callback::Objective));
    assert!(s.objective.is_nan() && s.residuals.stationarity.is_nan());
}

struct Skew;

impl Nlp for Skew {
    fn objective(&mut self, x: &[f64]) -> Result<f64, Fail> {
        Ok(x[0] + x[1])
    }
    fn gradient(&mut self, _: &[f64], g: &mut [f64]) -> Result<(), Fail> {
        g.fill(1.0);
        Ok(())
    }
    fn constraints(&mut self, _: &[f64], _: &mut [f64]) -> Result<(), Fail> {
        Ok(())
    }
    fn jacobian(&mut self, _: &[f64], _: &mut [f64]) -> Result<(), Fail> {
        Ok(())
    }
    fn hessian(&mut self, _: &[f64], _: f64, _: &[f64], w: &mut [f64]) -> Result<(), Fail> {
        w.copy_from_slice(&[1.0, 1.0, 0.0, 1.0]);
        Ok(())
    }
}

#[test]
fn bad_input() {
    let go = |cl: &[f64], cu: &[f64], xl: &[f64], xu: &[f64], x0: &[f64], w: Option<&Warm>, o: &Options| {
        solve(&mut Skew, &Bounds { cl, cu, xl, xu }, x0, w, o, &|| false)
    };
    let (d, z, i) = (Options::default(), [0.0; 2], [INF; 2]);
    let e = |r: Result<Solution, Error>| r.unwrap_err();
    assert_eq!(e(go(&[], &[], &[], &[], &[], None, &d)), Error::Dimension("n = 0"));
    assert_eq!(e(go(&[], &[], &z, &[1.0], &z, None, &d)), Error::Dimension("xu"));
    assert_eq!(e(go(&[1.0], &[], &z, &i, &z, None, &d)), Error::Dimension("cu"));
    assert_eq!(e(go(&[], &[], &z, &i, &[1.0], None, &d)), Error::Dimension("x0"));
    assert_eq!(e(go(&[], &[], &z, &i, &[0.0, INF], None, &d)), Error::NotFinite("x0"));
    assert_eq!(e(go(&[], &[], &[0.0, f64::NAN], &i, &z, None, &d)), Error::NotFinite("bounds"));
    assert_eq!(e(go(&[], &[], &[0.0, 2.0], &[1.0, 1.0], &z, None, &d)), Error::BoundsCrossed { index: 1 });
    assert_eq!(e(go(&[2.0], &[1.0], &z, &i, &z, None, &d)), Error::BoundsCrossed { index: 2 });
    assert_eq!(e(go(&[INF], &[INF], &z, &i, &z, None, &d)), Error::InfiniteBound { index: 2 });
    assert_eq!(e(go(&[], &[], &[-INF, -INF], &[1.0, -INF], &z, None, &d)), Error::InfiniteBound { index: 1 });
    assert_eq!(e(go(&[], &[], &z, &i, &z, None, &Options { tol_stat: 0.0, ..d })), Error::BadOption("tol_stat"));
    assert_eq!(e(go(&[], &[], &z, &i, &z, None, &Options { tol_feas: f64::NAN, ..d })), Error::BadOption("tol_feas"));
    assert_eq!(e(go(&[], &[], &z, &i, &z, None, &Options { tol_comp: 2.0, ..d })), Error::BadOption("tol_comp"));
    assert_eq!(e(go(&[], &[], &z, &i, &z, None, &Options { delta0: Some(0.0), ..d })), Error::BadOption("delta0"));
    let w = |y: &[f64], a: &[(usize, Side)]| Warm { y: y.to_vec(), active: a.to_vec() };
    assert_eq!(e(go(&[], &[], &z, &i, &z, Some(&w(&[1.0], &[])), &d)), Error::Dimension("warm.y"));
    assert_eq!(e(go(&[0.0], &[1.0], &z, &i, &z, Some(&w(&[INF], &[])), &d)), Error::NotFinite("warm.y"));
    assert_eq!(e(go(&[], &[], &z, &i, &z, Some(&w(&[], &[(2, Side::Lower)])), &d)), Error::BadWarm);
    assert_eq!(e(go(&[], &[], &z, &i, &z, Some(&w(&[], &[(1, Side::Lower), (1, Side::Upper)])), &d)), Error::BadWarm);
    for (e, t) in [
        (Error::Dimension("xu"), "wrong length: xu"),
        (Error::NotFinite("x0"), "NaN or infinite entry in x0"),
        (Error::BoundsCrossed { index: 3 }, "lower bound above upper bound at constraint 3"),
        (Error::InfiniteBound { index: 1 }, "infinite bound on the wrong side at constraint 1"),
        (Error::BadOption("delta0"), "bad option: delta0"),
        (Error::BadWarm, "bad active set in the warm start"),
        (Error::Cancelled, "cancelled"),
    ] {
        assert_eq!(e.to_string(), t);
    }
    // a Hessian that is not symmetric
    assert_eq!(go(&[], &[], &z, &i, &[1.0; 2], None, &d).unwrap().status, Status::CallbackError(Callback::Hessian));
    // the start is moved into the bounds; sides that make no sense in `warm.active` do no harm
    let b = Options { hessian: Hessian::Bfgs, ..d };
    let s = go(&[], &[], &z, &i, &[-5.0, 3.0], Some(&w(&[], &[(0, Side::Upper), (1, Side::Equal)])), &b).unwrap();
    assert_eq!((s.status, s.x, s.z), (Status::Converged, vec![0.0; 2], vec![1.0; 2]));
    // fixed variables: nothing to do, z is the gradient
    let s = go(&[], &[], &[1.0, 2.0], &[1.0, 2.0], &z, None, &b).unwrap();
    assert_eq!((s.status, s.x, s.z, s.objective), (Status::Converged, vec![1.0, 2.0], vec![1.0; 2], 3.0));
}

#[test]
fn cancel() {
    // the answer is the same error whenever the question is answered with yes
    let asked = Cell::new(0usize);
    let mut p = Faulty { bad: Callback::Objective, how: Ok(0.0), after: usize::MAX, seen: 0 };
    let b = Bounds { cl: &[1.0], cu: &[1.0], xl: &[-INF; 2], xu: &[INF; 2] };
    let mut run = |stop: usize| {
        asked.set(0);
        solve(&mut p, &b, &[1.0, 1.5], None, &Options::default(), &|| {
            asked.set(asked.get() + 1);
            asked.get() > stop
        })
    };
    assert!(run(usize::MAX).is_ok());
    let all = asked.get();
    assert!(all > 20);
    for stop in 0..all {
        let r = Cell::new(None);
        r.set(Some(run(stop)));
        assert_eq!(r.take().map(|r| r.unwrap_err()), Some(Error::Cancelled));
    }
}

/// Numbers from a generator: values, derivatives and Hessian have nothing to do with each other.
struct Noise(u64, u32);

impl Noise {
    fn next(&mut self) -> f64 {
        self.0 ^= self.0 << 13;
        self.0 ^= self.0 >> 7;
        self.0 ^= self.0 << 17;
        let u = (self.0 >> 11) as f64 / 9_007_199_254_740_992.0 - 0.5;
        match self.1 {
            0 => u,
            1 => u * 10f64.powi((self.0 % 600) as i32 - 300),
            2 => (u * 6.0).trunc(),
            _ => match self.0 % 40 {
                0 => f64::NAN,
                1 => INF,
                2 => f64::MAX,
                3 => 5e-324,
                _ => u,
            },
        }
    }
}

impl Nlp for Noise {
    fn objective(&mut self, _: &[f64]) -> Result<f64, Fail> {
        Ok(self.next())
    }
    fn gradient(&mut self, _: &[f64], g: &mut [f64]) -> Result<(), Fail> {
        g.fill_with(|| self.next());
        Ok(())
    }
    fn constraints(&mut self, _: &[f64], c: &mut [f64]) -> Result<(), Fail> {
        c.fill_with(|| self.next());
        Ok(())
    }
    fn jacobian(&mut self, _: &[f64], j: &mut [f64]) -> Result<(), Fail> {
        j.fill_with(|| self.next());
        Ok(())
    }
    fn hessian(&mut self, x: &[f64], _: f64, _: &[f64], w: &mut [f64]) -> Result<(), Fail> {
        let n = x.len();
        for i in 0..n {
            for j in 0..=i {
                let v = self.next();
                w[i * n + j] = v;
                w[j * n + i] = v;
            }
        }
        Ok(())
    }
}

#[test]
fn noise() {
    let mut r = Noise(0x9e37_79b9_7f4a_7c15, 0);
    for t in 0..192u32 {
        let (n, m) = (1 + t as usize % 4, t as usize / 4 % 4);
        let mut side = |k: usize| -> (Vec<f64>, Vec<f64>) {
            (0..k)
                .map(|_| {
                    let (a, b) = (r.next() * 10.0, r.next().abs() * 4.0);
                    match (r.next() * 10.0) as i32 {
                        0 => (a, a),
                        1 => (-INF, a),
                        2 => (-f64::MAX, f64::MAX),
                        3 => (-INF, INF),
                        _ => (a, a + b),
                    }
                })
                .unzip()
        };
        let ((cl, cu), (xl, xu)) = (side(m), side(n));
        let mut p = Noise(0x1234_5678_9abc_def1 ^ u64::from(t) << 20, t / 16 % 4);
        let hessian = if t % 3 == 0 { Hessian::Bfgs } else { Hessian::Exact };
        let opt = Options { hessian, max_iter: 60, ..Options::default() };
        let x0 = vec![if t % 7 == 0 { 1e300 } else { 0.3 }; n];
        let s = solve(&mut p, &Bounds { cl: &cl, cu: &cu, xl: &xl, xu: &xu }, &x0, None, &opt, &|| false).unwrap();
        assert!(s.x.iter().zip(xl.iter().zip(&xu)).all(|(x, (l, u))| l <= x && x <= u), "{t}: {:?}", s.x);
        assert!(s.counts.iterations <= 60);
        for (i, a) in s.filter.iter().enumerate() {
            assert!(s.filter.iter().enumerate().all(|(k, b)| i == k || !(a.0 <= b.0 && a.1 <= b.1)));
        }
    }
}

/// x^2 + 1 = 0, whose linearisations have no solution in the trust region: the way goes to the restoration phase at once
#[test]
fn room_for_the_restoration_phase() {
    struct Bounded(usize, Vec<(usize, usize)>);
    impl Nlp for Bounded {
        fn objective(&mut self, x: &[f64]) -> Result<f64, Fail> {
            Ok(x[0])
        }
        fn gradient(&mut self, _: &[f64], g: &mut [f64]) -> Result<(), Fail> {
            g[0] = 1.0;
            Ok(())
        }
        fn constraints(&mut self, x: &[f64], c: &mut [f64]) -> Result<(), Fail> {
            c.copy_from_slice(&[x[0] * x[0] + 1.0, x[0]]);
            Ok(())
        }
        fn jacobian(&mut self, x: &[f64], j: &mut [f64]) -> Result<(), Fail> {
            j.copy_from_slice(&[2.0 * x[0], 1.0]);
            Ok(())
        }
        fn room(&mut self, variables: usize, rows: usize) -> bool {
            self.1.push((variables, rows));
            self.1.len() <= self.0
        }
    }
    // (the second constraint can't be violated: it is not in the phase's programs)
    let b = Bounds { cl: &[0.0, -1e9], cu: &[0.0, INF], xl: &[-INF], xu: &[INF] };
    let o = Options { hessian: Hessian::Bfgs, ..Options::default() };
    let mut p = Bounded(usize::MAX, Vec::new());
    let s = solve(&mut p, &b, &[1.0], None, &o, &|| false).unwrap();
    assert!(matches!(s.status, Status::LocallyInfeasible(_)));
    assert!(!p.1.is_empty() && p.1.iter().all(|&r| r == (2, 2)), "{:?}", p.1);
    for most in 0..p.1.len().min(3) {
        let mut p = Bounded(most, Vec::new());
        assert_eq!(solve(&mut p, &b, &[1.0], None, &o, &|| false), Err(Error::Cancelled));
        assert_eq!(p.1.len(), most + 1);
    }
}
