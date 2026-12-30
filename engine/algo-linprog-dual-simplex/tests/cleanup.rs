//! The last clean-up of an OPTIMAL answer (SPEC.md, Method, 6), and the count of the iterations.
mod common;
use common::*;
use lp_dual::*;

fn each(mut f: impl FnMut(&Options)) {
    for (scale, perturb) in [(true, true), (true, false), (false, true), (false, false)] {
        f(&Options { scale, perturb, ..Options::default() });
    }
}

/// Solves, then again with a stop at each call of the cancel check. Returns the answer and those of the stopped runs.
fn stops(p: &Problem, o: &Options) -> (Solution, Vec<Solution>) {
    let mut calls = 0;
    let s = solve(p, o, None, &mut || {
        calls += 1;
        false
    })
    .unwrap();
    check_with(p, &s, o);
    let stopped = (1..=calls).map(|at| {
        let mut k = 0;
        let t = solve(p, o, None, &mut || {
            k += 1;
            k == at
        })
        .unwrap();
        check_with(p, &t, o);
        t
    });
    let stopped = stopped.collect();
    (s, stopped)
}

/// min 2 x1 + e x2, -4 x1 = -24, 0 <= x1 <= 9, x2 free: unbounded for every e that is not 0.
fn slope(e: f64) -> Problem {
    dense(&[vec![-4.0, 0.0]], &[2.0, e], &[-24.0], &[-24.0], &[0.0, -INF], &[9.0, INF])
}

#[test]
fn small_multipliers_on_open_sides() {
    // 1e-11 is the limit of the clean-up; below it the answer is OPTIMAL, within the dual tolerance
    for e in [2e-11, 1e-10, 1e-9, 1e-8, 5e-8, 1e-6, -2e-11, -1e-9] {
        each(|o| {
            let s = solve(&slope(e), o, None, &mut || false).unwrap();
            check_with(&slope(e), &s, o);
            assert_eq!(s.status, Status::Unbounded, "{e}");
        });
    }
    assert_eq!(run(&slope(5e-12)).status, Status::Optimal);
}

#[test]
fn a_stop_in_the_clean_up_keeps_the_answer() {
    each(|o| {
        let (s, stopped) = stops(&slope(1e-9), o);
        assert_eq!(s.status, Status::Unbounded);
        let first = stopped.iter().position(|t| t.status == Status::Optimal).expect("no stop in the clean-up");
        assert!(stopped[..first].iter().all(|t| t.status == Status::Cancelled));
        assert!(stopped[first..].iter().all(|t| t.status == Status::Optimal && t.objective == 12.0));
        // the search for a feasible point, which follows the ray, is among them
        assert!(stopped.len() - first > 1);
    });
}

#[test]
fn the_clean_up_counts_its_iterations() {
    // min 5 x0 - 1e-9 sum j x_j, x_j <= j, x >= 0: every column enters in the clean-up
    let n = 12;
    let rows: Vec<Vec<f64>> = (1..=n).map(|i| (0..=n).map(|j| (i == j) as u8 as f64).collect()).collect();
    let c: Vec<f64> = (0..=n).map(|j| if j == 0 { 5.0 } else { -1e-9 * j as f64 }).collect();
    let up: Vec<f64> = (1..=n).map(|j| j as f64).collect();
    let p = dense(&rows, &c, &vec![-INF; n], &up, &vec![0.0; n + 1], &vec![INF; n + 1]);
    let o = Options { perturb: false, ..Options::default() };
    let (s, stopped) = stops(&p, &o);
    let right = -1e-9 * (1..=n).map(|j| (j * j) as f64).sum::<f64>();
    assert!(s.status == Status::Optimal && (s.objective - right).abs() < 1e-20, "{} {right}", s.objective);
    assert_eq!(s.iterations, n);
    let last = stopped.last().unwrap();
    assert_eq!((last.status, last.iterations), (Status::Optimal, n));
    // the iteration limit keeps the answer as well
    let t = solve(&p, &Options { max_iterations: 5, ..o }, None, &mut || false).unwrap();
    check(&p, &t);
    assert_eq!((t.status, t.iterations, t.objective), (Status::Optimal, 5, 0.0));
}

#[test]
fn a_worse_result_of_the_clean_up_is_dropped() {
    // min -5e-8 x1 + (0.05 - 5e-6) x2 + x3, x1 - 1e6 x2 + 1e-6 x3 <= 1, x >= 0, x3 <= 1. At x = 0 the multiplier -5e-8 is within the
    // tolerance. With x1 in the basis that of x2 is -5e-6, which is only 5e-12 in the scaled problem.
    let p = dense(&[vec![1.0, -1e6, 1e-6]], &[-5e-8, 0.05 - 5e-6, 1.0], &[-INF], &[1.0], &[0.0; 3], &[INF, INF, 1.0]);
    each(|o| {
        let s = solve(&p, o, None, &mut || false).unwrap();
        check_with(&p, &s, o);
        if o.scale {
            assert_eq!((s.status, s.objective, s.residuals.dual), (Status::Optimal, 0.0, 5e-8));
        }
    });
}

#[test]
fn iterations_of_all_strategies_count() {
    // problems without an answer go through every strategy: the count never falls on the way
    let mut g = Rng(77);
    let (mut found, mut both) = (0, 0);
    while found < 10 {
        let n = g.int(4, 9) as usize;
        let (mut a, mut rl, mut ru) = (Vec::new(), Vec::new(), Vec::new());
        for i in 0..n {
            let (t, y) = (1.7e12 + 60_000.0 * i as f64 + g.int(0, 30_000), g.int(-20, 20) / 10.0);
            a.extend([vec![1.0, t, -1.0], vec![1.0, t, 1.0]]);
            rl.extend([-INF, y]);
            ru.extend([y, INF]);
        }
        let p = dense(&a, &[0.0, 0.0, 1.0], &rl, &ru, &[-INF, -INF, 0.0], &[INF; 3]);
        let o = Options::default();
        if run(&p).status != Status::Numerical {
            continue;
        }
        found += 1;
        let (s, stopped) = stops(&p, &o);
        assert!(stopped.windows(2).all(|w| w[0].iterations <= w[1].iterations), "{p:?}");
        assert_eq!(s.iterations, stopped.last().unwrap().iterations.max(s.iterations));
        both += (s.iterations > 0) as usize;
    }
    assert!(both > 0);
}
