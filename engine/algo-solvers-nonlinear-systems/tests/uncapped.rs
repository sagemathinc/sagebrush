//! Sizes that had a limit once, the polls inside long loops, and the report of every step.

use nu_opt_nonlinear_systems::*;

fn cubic(n: usize) -> impl FnMut(&[f64], &mut [f64]) {
    move |x, f| {
        for i in 0..n {
            let (l, r) = (if i > 0 { x[i - 1] } else { 0.0 }, if i + 1 < n { x[i + 1] } else { 0.0 });
            f[i] = 2.0 * x[i] - l - r + 0.1 * x[i].powi(3) - 1e-3;
        }
    }
}

#[test]
fn a_long_krylov_space_solves_what_a_short_one_does_not() {
    // eigenvalues -199.5, -198.5, ..., 199.5: restarted GMRES makes little progress with both signs, the whole space is exact
    let n = 400;
    let run = |gmres_m| {
        let mut p = from_fn(|x: &[f64], f: &mut [f64]| (0..n).for_each(|i| f[i] = (i as f64 - 199.5) * x[i] - 1.0));
        let o = Options { method: Method::NewtonKrylov, gmres_m, gmres_cycles: 1, max_iter: 40, tol_f: 1e-9, ..Options::default() };
        solve(&mut p, &vec![0.0; n], &o, &mut || false).unwrap().status
    };
    assert_eq!(run(400), Status::Converged);
    assert_ne!(run(30), Status::Converged);
}

#[test]
fn anderson_with_more_than_twenty_differences() {
    // x = A x + b with n = 40 distinct eigenvalues: with a memory of n it ends after about n steps, in exact arithmetic after n + 1
    let n = 40;
    let run = |memory| {
        let mut g = from_fn(|x: &[f64], g: &mut [f64]| (0..n).for_each(|i| g[i] = (0.999 - 0.049 * i as f64) * x[i] + 1.0));
        let o = FixedPointOptions { memory, tol_f: 1e-9, max_iter: 60, max_condition: 1e14, ..Default::default() };
        fixed_point(&mut g, &vec![0.0; n], &o, &mut || false).unwrap()
    };
    assert_eq!((run(40).status, run(5).status), (Status::Converged, Status::IterationLimit));
    // more than there are variables: the same as n
    assert_eq!(run(usize::MAX).x, run(40).x);
}

/// F of `cubic`, and a count of the questions between two calls of F.
struct Steps {
    n: usize,
    seen: Vec<(Vec<f64>, Vec<f64>, f64)>,
    stop_after: usize,
    calls: usize,
    calls_at_stop: usize,
}

impl Problem for Steps {
    fn f(&mut self, x: &[f64], out: &mut [f64]) -> Result<(), EvalError> {
        self.calls += 1;
        cubic(self.n)(x, out);
        Ok(())
    }
    fn accepted(&mut self, x: &[f64], f: &[f64], control: f64) -> Result<(), EvalError> {
        self.seen.push((x.to_vec(), f.to_vec(), control));
        self.calls_at_stop = self.calls;
        if self.seen.len() == self.stop_after { Err(EvalError::Abort) } else { Ok(()) }
    }
}

const ALL: [Method; 5] = [Method::NewtonLineSearch, Method::NewtonDogleg, Method::Broyden, Method::BroydenLimited, Method::NewtonKrylov];

#[test]
fn every_step_is_reported_and_can_be_the_last() {
    let n = 6;
    let new = |stop_after| Steps { n, seen: Vec::new(), stop_after, calls: 0, calls_at_stop: 0 };
    for m in ALL {
        let o = Options { method: m, ..Options::default() };
        let mut p = new(usize::MAX);
        let s = solve(&mut p, &[1.0; 6], &o, &mut || false).unwrap();
        assert_eq!((s.status, p.seen.len()), (Status::Converged, s.iterations), "{m:?}");
        assert_eq!((&p.seen.last().unwrap().0, &p.seen.last().unwrap().1), (&s.x, &s.f), "{m:?}");
        assert!(p.seen.iter().zip(&s.trace[1..]).all(|(a, t)| a.2 == t.control), "{m:?}");
        // the first step, and the last one, which converged
        for k in [1, s.iterations] {
            let mut p = new(k);
            assert_eq!(solve(&mut p, &[1.0; 6], &o, &mut || false).unwrap_err(), Error::Aborted, "{m:?}");
            assert_eq!((p.seen.len(), p.calls), (k, p.calls_at_stop), "{m:?}");
        }
    }
    let mut p = new(2);
    assert_eq!(fixed_point(&mut p, &[0.0; 6], &FixedPointOptions::default(), &mut || false).unwrap_err(), Error::Aborted);
    assert_eq!((p.seen.len(), p.calls), (2, p.calls_at_stop));
}

#[test]
fn long_loops_ask() {
    // 300 vectors of 20 000 numbers: orthogonalising one of the last costs 5e7 operations, so it asks several times between two calls
    // of F. The matrix is diagonal with many eigenvalues, so all vectors are needed
    let n = 20_000;
    let (calls, asked, most) = (std::cell::Cell::new(0), std::cell::Cell::new(0), std::cell::Cell::new(0));
    let mut p = from_fn(|x: &[f64], f: &mut [f64]| {
        calls.set(calls.get() + 1);
        most.set(most.get().max(asked.replace(0)));
        (0..n).for_each(|i| f[i] = (1.0 + i as f64) * x[i] - 1.0);
    });
    let o = Options { method: Method::NewtonKrylov, gmres_m: 300, gmres_cycles: 1, max_evals: 302, eta0: 1e-12, ..Options::default() };
    let s = solve(&mut p, &vec![0.0; n], &o, &mut || { asked.set(asked.get() + 1); false }).unwrap();
    assert_eq!((s.status, calls.get()), (Status::EvaluationLimit, 302));
    // 300 vectors twice, 4 n each, asked after 2^22: 11 times and the questions of the call itself
    assert!(most.get() >= 11, "{}", most.get());
}
