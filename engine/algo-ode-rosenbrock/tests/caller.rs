//! What a caller sees of a run while it goes on: each step, the places where f is only tried, and the polls.
use ode_rosenbrock::*;

#[derive(Default)]
struct Watch {
    /// (from, to, y, y1, K1, K2) of the steps
    seen: Vec<(f64, f64, f64, f64, f64, f64)>,
    most: usize,
    asked: usize,
    tried: usize,
    polls: usize,
    stop_at: usize,
}

impl System for Watch {
    type Error = &'static str;
    fn rhs(&mut self, t: f64, y: &[f64], o: &mut [f64]) -> Result<(), Self::Error> {
        self.asked += 1;
        if y[0] < 0.0 {
            return Err("outside");
        }
        o.iter_mut().zip(y).for_each(|(o, y)| *o = -50.0 * (y - t.cos()));
        Ok(())
    }
    fn trial(&mut self, t: f64, y: &[f64], o: &mut [f64]) -> Result<(), Self::Error> {
        self.tried += 1;
        if y[0] < 0.0 {
            o.fill(f64::NAN);
            return Ok(());
        }
        o.iter_mut().zip(y).for_each(|(o, y)| *o = -50.0 * (y - t.cos()));
        Ok(())
    }
    fn step(&mut self, s: &Step) -> Result<bool, Self::Error> {
        assert!(s.k.len() == 3 && s.y.len() == s.y1.len());
        self.seen.push((s.from, s.to, s.y[0], s.y1[0], s.k[0][0], s.k[1][0]));
        Ok(self.seen.len() != self.most)
    }
    fn poll(&mut self) -> Result<(), Self::Error> {
        self.polls += 1;
        if self.polls == self.stop_at { Err("stop") } else { Ok(()) }
    }
}

#[test]
fn every_step_is_shown_and_the_run_can_end_there() {
    let o = Options::default();
    let mut w = Watch::default();
    let s = solve(&mut w, Method::Ode23s, 0.0, 1.0, &[0.0], &o).unwrap();
    // the start is 0: f is tried below 0 (the test of the Jacobian), where its own error would have ended the run
    assert!(w.tried > 0 && w.asked + w.tried == s.stats.rhs);
    assert_eq!(w.seen.len(), s.steps.len());
    for (i, (p, q)) in w.seen.iter().zip(&s.steps).enumerate() {
        assert_eq!((p.0, p.1, p.2, p.3), (q.from, q.to, s.y[i][0], s.y[i + 1][0]));
        // y1 = y + h (K1 + K2)
        assert!((p.2 + (p.1 - p.0) * (p.4 + p.5) - p.3).abs() < 1e-14);
    }
    // nothing kept: the same steps
    let mut v = Watch::default();
    let none = solve(&mut v, Method::Ode23s, 0.0, 1.0, &[0.0], &Options { output: Output::None, ..o.clone() }).unwrap();
    assert!(none.t.is_empty() && none.steps.is_empty() && v.seen == w.seen && none.stats == s.stats);
    // ended after the third
    let mut v = Watch { most: 3, ..Watch::default() };
    let s = solve(&mut v, Method::Ode23s, 0.0, 1.0, &[0.0], &o).unwrap();
    assert_eq!((v.seen.len(), s.stats.steps, s.t_end, s.y_end[0]), (3, 3, w.seen[2].1, w.seen[2].3));
}

#[test]
fn a_long_elimination_asks_whether_to_stop() {
    let y0 = vec![0.5; 300];
    let o = Options::default();
    let mut w = Watch::default();
    let s = solve(&mut w, Method::Ode23s, 0.0, 0.1, &y0, &o).unwrap();
    // n^3/3 operations each
    assert!(w.polls > 4 * s.stats.lu, "{} {}", w.polls, s.stats.lu);
    for stop_at in [1, 5, w.polls] {
        let mut w = Watch { stop_at, ..Watch::default() };
        assert_eq!(solve(&mut w, Method::Ode23s, 0.0, 0.1, &y0, &o), Err(Error::User("stop")));
    }
    // with a mass matrix too: its elimination, and the proof that it is positive definite
    let mass = Some((0..90_000).map(|k| if k % 301 == 0 { 2.0 } else if (k / 300usize).abs_diff(k % 300) == 1 { 0.5 } else { 0.0 }).collect());
    for stop_at in [1, 6, 11] {
        let mut w = Watch { stop_at, ..Watch::default() };
        assert_eq!(solve(&mut w, Method::Ode23s, 0.0, 0.1, &y0, &Options { mass: mass.clone(), ..o.clone() }), Err(Error::User("stop")));
        assert_eq!(w.polls, stop_at);
    }
}

#[test]
fn matlab_s_weight_and_bound_of_the_first_step() {
    // y' = 1 + t^2 / c: the estimate over the sum of the two parts of the tolerance is at most the one over the larger part, and at least half of it
    let f = |_: f64, y: &[f64], o: &mut [f64]| o[0] = -y[0];
    let run = |weight| solve(&mut Fun(f), Method::Ode23s, 0.0, 1.0, &[1.0], &Options { weight, atol: Tol::Scalar(1e-3), first_step: Some(0.1), ..Options::default() }).unwrap();
    let (a, b) = (run(Weight::Sum).steps[0], run(Weight::Larger).steps[0]);
    assert_eq!(a.to, b.to);
    assert!((b.error / a.error - 2.0).abs() < 1e-12, "{} {}", a.error, b.error);
    // the bound holds, and a bound above our own choice changes nothing
    let first = |first_step_most| solve(&mut Fun(f), Method::Ode23s, 0.0, 1.0, &[1.0], &Options { first_step_most, ..Options::default() }).unwrap().steps[0].to;
    let own = first(None);
    assert!(first(Some(own / 7.0)) == own / 7.0 && first(Some(0.9)) == own);
}

/// An interval of a few of the smallest steps: none is longer than `max_step`, the last ones neither.
#[test]
fn no_step_is_longer_than_the_longest() {
    let mut shorter = 0;
    for i in 17..400 {
        let (tf, most) = (1.0 + i as f64 * f64::EPSILON, 18.0 * f64::EPSILON);
        let o = Options { max_step: Some(most), ..Options::default() };
        let s = solve(&mut Fun(|_: f64, y: &[f64], o: &mut [f64]| o[0] = 1e-9 * y[0]), Method::Ode23s, 1.0, tf, &[1.0], &o).unwrap();
        assert!(s.t_end == tf && s.steps.iter().all(|s| s.to - s.from <= most && s.to > s.from), "{i} {:?}", s.steps);
        shorter += s.steps.iter().any(|s| s.to - s.from < 16.0 * f64::EPSILON) as usize;
    }
    assert!(shorter > 0);
}

/// An unstable state in which nothing changes costs few steps, and one that is left on the way is followed at its rate.
#[test]
fn a_state_at_rest() {
    for m in [Method::Ode23s, Method::Ros3p, Method::Rodas5p] {
        for n in [1, 40] {
            let y0 = vec![1.0; n];
            let o = Options { output: Output::None, ..Options::default() };
            let s = solve(&mut Fun(|_: f64, y: &[f64], o: &mut [f64]| o.iter_mut().zip(y).for_each(|(o, y)| *o = 1e6 * (y - 1.0))), m, 0.0, 1.0, &y0, &o).unwrap();
            assert!(s.stats.steps < 30 && s.y_end == y0, "{m:?} {n} {:?}", s.stats);
            // pushed by 1e-9 s^2, s = t - 0.9 > 0: 1 + 2e-15 (exp(100 s) - 1 - 100 s - (100 s)^2 / 2), far below atol at first.  The rate is kept to 10 %, so
            // over 30 units of growth its size to a factor of 20
            let f = |t: f64, y: &[f64], o: &mut [f64]| o.iter_mut().zip(y).for_each(|(o, y)| *o = 100.0 * (y - 1.0) + 1e-9 * (t - 0.9).max(0.0).powi(2));
            let s = solve(&mut Fun(f), m, 0.0, 1.2, &y0, &Options { max_step: Some(0.05), ..o.clone() }).unwrap();
            let right = 2e-15 * (30f64.exp() - 481.0);
            assert!(s.y_end.iter().all(|y| (y - 1.0) / right > 0.05 && (y - 1.0) / right < 20.0), "{m:?} {n} {} {right}", s.y_end[0] - 1.0);
        }
    }
}
