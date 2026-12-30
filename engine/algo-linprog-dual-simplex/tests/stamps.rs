//! Ordinary data with an offset (Unix times), tiny coefficients or small costs, against answers that are known exactly.
//! check/offsets.py compares more of the kind with an exact simplex method.
mod common;
use common::*;
use lp_dual::*;

const TIMES: [f64; 3] = [1.7e9, 1.7e12, 1.7e15];

fn each(mut f: impl FnMut(&Options)) {
    for (scale, perturb) in [(true, true), (true, false), (false, true), (false, false)] {
        f(&Options { scale, perturb, ..Options::default() });
    }
}

fn answer(p: &Problem, o: &Options) -> Solution {
    let s = solve(p, o, None, &mut || false).unwrap();
    check_with(p, &s, o);
    s
}

#[test]
fn a_chain_of_three() {
    // min x3, x2 - x1 >= 3, x3 - x2 >= 4, x >= T: T + 7
    for t in TIMES {
        let a = [vec![-1.0, 1.0, 0.0], vec![0.0, -1.0, 1.0]];
        let p = dense(&a, &[0.0, 0.0, 1.0], &[3.0, 4.0], &[INF; 2], &[t; 3], &[INF; 3]);
        each(|o| {
            let s = answer(&p, o);
            assert_eq!((s.status, s.objective), (Status::Optimal, t + 7.0));
        });
    }
}

#[test]
fn schedules() {
    // min w'x, x_j - x_i >= p_ij for i < j, x_j >= r_j near T: with w >= 0 the earliest times are an optimum
    let mut g = Rng(12);
    for round in 0..600 {
        let t = TIMES[round % 3];
        let n = g.int(2, 25) as usize;
        let release: Vec<i64> = (0..n).map(|_| t as i64 + g.below(500)).collect();
        let weight: Vec<f64> = (0..n).map(|_| g.int(0, 9)).collect();
        let mut first = release.clone();
        let (mut a, mut least) = (Vec::new(), Vec::new());
        for j in 1..n {
            for i in 0..j {
                if g.below(4) == 0 {
                    let mut r = vec![0.0; n];
                    (r[j], r[i]) = (1.0, -1.0);
                    a.push(r);
                    let gap = g.int(1, 60);
                    least.push(gap);
                    first[j] = first[j].max(first[i] + gap as i64);
                }
            }
        }
        // in a third of them a due date, one too early by 1 in half of these
        let mut due = vec![INF; n];
        let late = round % 6 == 3;
        if round % 3 == 0 {
            let j = g.below(n as i64) as usize;
            due[j] = first[j] as f64 - late as i64 as f64;
        }
        let from: Vec<f64> = release.iter().map(|r| *r as f64).collect();
        if (0..n).any(|j| from[j] > due[j]) {
            continue;
        }
        let p = dense(&a, &weight, &least, &vec![INF; least.len()], &from, &due);
        let best: i128 = first.iter().zip(&weight).map(|(x, w)| *x as i128 * *w as i128).sum();
        each(|o| {
            let s = answer(&p, o);
            if late {
                assert_eq!(s.status, Status::Infeasible);
            } else {
                assert_eq!((s.status, s.objective), (Status::Optimal, best as f64));
            }
        });
    }
}

#[test]
fn tiny_coefficients() {
    // min -x1, a x1 + x2 <= 1, x >= 0: -1 / a, not unbounded; -b x1 as the cost of x1 may be small as well
    for a in [5e-9, 1e-8, 3e-10, 1e-11] {
        for b in [1.0, 1e-3, 1e-9, 1e-12] {
            let p = dense(&[vec![a, 1.0]], &[-b, 0.0], &[-INF], &[1.0], &[0.0; 2], &[INF; 2]);
            let s = run(&p);
            assert_eq!(s.status, Status::Optimal);
            assert!((s.objective + b / a).abs() <= 1e-9 * b / a, "{a} {b} {}", s.objective);
        }
    }
}

#[test]
fn small_costs() {
    // the same problem with costs in other units has the same solution
    let mut g = Rng(5);
    for _ in 0..200 {
        let (m, n) = (g.int(2, 8) as usize, g.int(2, 9) as usize);
        let a: Vec<Vec<f64>> = (0..m).map(|_| (0..n).map(|_| g.int(-2, 4)).collect()).collect();
        let c: Vec<f64> = (0..n).map(|_| g.int(-3, 9)).collect();
        let rl: Vec<f64> = (0..m).map(|_| g.int(-9, 9)).collect();
        let top = vec![INF; n];
        let p = dense(&a, &c, &rl, &vec![INF; m], &vec![0.0; n], &top);
        let s = run(&p);
        for k in [20, 40, 400] {
            let small = Problem { c: c.iter().map(|v| v * 0.5f64.powi(k)).collect(), ..p.clone() };
            let t = run(&small);
            assert_eq!(s.status, t.status);
            let back = t.objective * 2f64.powi(k);
            assert!(s.status != Status::Optimal || (back - s.objective).abs() <= 1e-9 * (1.0 + s.objective.abs()));
        }
    }
}

#[test]
fn line_fits_over_time_stamps() {
    // min e, |a + b t_i - y_i| <= e. In seconds the fit is found; with raw milliseconds no f64 may satisfy the rows to
    // 1e-7, and the answer is NUMERICAL, never a wrong line. With the first time taken off all is well.
    let mut g = Rng(21);
    let mut missing = [0; 3];
    for _ in 0..100 {
        let n = g.int(4, 20) as usize;
        let ticks: Vec<f64> = (0..n).map(|i| 60.0 * i as f64 + g.int(0, 30)).collect();
        let y: Vec<f64> = (0..n).map(|i| 0.5 * i as f64 + g.int(-20, 20) / 10.0).collect();
        let fit = |start: f64, unit: f64| {
            let (mut a, mut rl, mut ru) = (Vec::new(), Vec::new(), Vec::new());
            for i in 0..n {
                let t = start + unit * ticks[i];
                a.push(vec![1.0, t, -1.0]);
                a.push(vec![1.0, t, 1.0]);
                rl.extend([-INF, y[i]]);
                ru.extend([y[i], INF]);
            }
            run(&dense(&a, &[0.0, 0.0, 1.0], &rl, &ru, &[-INF, -INF, 0.0], &[INF; 3]))
        };
        let right = fit(0.0, 1.0);
        assert_eq!(right.status, Status::Optimal);
        for (k, (start, unit)) in [(0.0, 1000.0), (1.7e9, 1.0), (1.7e12, 1000.0)].into_iter().enumerate() {
            let s = fit(start, unit);
            if s.status == Status::Optimal {
                assert!((s.objective - right.objective).abs() < 1e-6, "{start} {} {}", s.objective, right.objective);
            } else {
                assert_eq!(s.status, Status::Numerical);
                missing[k] += 1;
            }
        }
    }
    println!("fits without an answer: shifted {}, seconds {}, milliseconds {}", missing[0], missing[1], missing[2]);
    assert_eq!(missing[0], 0);
}
