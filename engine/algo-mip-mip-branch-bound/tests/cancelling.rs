//! Objectives whose terms are far larger than their sum, large costs, and gap 0 to the last unit.
mod common;
use common::*;
use mip_bb::*;

/// min k x - k y + (cover), x - y = 0, x and y integers in [base, base + 1000]. The cover has n binaries with costs 1 to 9.
/// `more` further columns, each with cost 1 and bounds [0, 5], are continuous and stand in one row t >= 0.
fn pair(k: f64, base: f64, cover: &[Vec<f64>], need: &[f64], c: &[f64], more: usize) -> (Problem, Vec<bool>) {
    let n = c.len();
    let row = |head: [f64; 2], a: &[f64]| [&head[..], a, &vec![0.0; more]].concat();
    let mut a = vec![row([1.0, -1.0], &vec![0.0; n])];
    a.extend(cover.iter().map(|r| row([0.0, 0.0], r)));
    let (rl, mut ru) = ([&[0.0], need].concat(), vec![INF; need.len() + 1]);
    ru[0] = 0.0;
    let cost = [&[k, -k], c, &vec![1.0; more]].concat();
    let l = [&[base, base][..], &vec![0.0; n + more]].concat();
    let u = [&[base + 1000.0; 2][..], &vec![1.0; n], &vec![5.0; more]].concat();
    let integer = (0..n + 2 + more).map(|j| j < n + 2).collect();
    (dense(&a, &cost, &rl, &ru, &l, &u), integer)
}

fn covering(r: &mut Rng, n: usize) -> (Vec<Vec<f64>>, Vec<f64>, Vec<f64>, f64) {
    let a: Vec<Vec<f64>> = (0..3).map(|_| (0..n).map(|_| r.int(0, 9)).collect()).collect();
    let need: Vec<f64> = a.iter().map(|a| (a.iter().sum::<f64>() / 3.0).floor()).collect();
    let c: Vec<f64> = (0..n).map(|_| r.int(1, 9)).collect();
    let dot = |a: &[f64], bits: u32| (0..n).filter(|j| bits >> j & 1 == 1).map(|j| a[j]).sum::<f64>();
    let good = |b: &u32| a.iter().zip(&need).all(|(a, s)| dot(a, *b) >= *s);
    let best = (0..1u32 << n).filter(good).map(|b| dot(&c, b)).fold(INF, f64::min);
    (a, need, c, best)
}

/// The example of the first hostile review: 8 was called OPTIMAL.
#[test]
fn large_terms_that_cancel() {
    for more in [0, 1] {
        let (p, i) = pair(1000.0, 1e6, &[vec![9.0, 5.0, 8.0]], &[8.0], &[8.0, 1.0, 7.0], more);
        for o in [Options { tree: true, ..Options::default() }, Options { safe: true, ..exact() }] {
            let s = run_with(&p, &i, &o);
            assert!(s.objective >= 7.0 && s.objective < 7.0001, "{}", s.objective);
            if more == 0 {
                assert_eq!((s.status, s.bound, s.gap), (Status::Optimal, 7.0, 0.0));
            }
        }
    }
}

#[test]
fn cancelling_costs_against_enumeration() {
    let mut r = Rng(61);
    for (k, base) in [(100.0, 1e6), (1e3, 1e6), (1e4, 1e5), (1e4, 1e6), (1e5, 1e6), (1e7, 1e6), (1e9, 1e6), (1e10, 1e6), (1e12, 1e6)] {
        for more in [0, 1] {
            let (mut unproved, mut worst) = (0, 0);
            for t in 0..100 {
                let (a, need, c, best) = covering(&mut r, 10);
                let (p, i) = pair(k, base, &a, &need, &c, more);
                let o = if t % 2 == 0 { Options { tree: true, ..Options::default() } } else { Options { safe: t % 4 == 1, ..exact() } };
                let s = run_with(&p, &i, &Options { node_limit: 20000, ..o });
                assert!(s.bound <= best, "{} {best}", s.bound);
                match s.status {
                    Status::Optimal => assert!(s.objective <= best * 1.0001, "{k} {base} {more}: {} for {best}", s.objective),
                    _ => unproved += 1,
                }
                worst = worst.max(s.nodes);
            }
            println!("{k:e} {base:e} continuous {more}: {unproved} of 100 without OPTIMAL, at most {worst} nodes");
            assert!(more == 1 || unproved == 0);
        }
    }
}

/// Gap 0 with whole costs means the optimum itself, also where one unit is 1e-11 of the objective.
#[test]
fn gap_zero_is_zero() {
    let mut r = Rng(62);
    for t in 0..2000 {
        let n = r.int(2, 4) as usize;
        let top = [1000, 100000][t % 2];
        let base = 1e6;
        let a: Vec<f64> = (0..n).map(|_| r.int(1, 9)).collect();
        let c: Vec<f64> = (0..n).map(|_| r.int(1, top)).collect();
        // offsets from the base in 0..=4
        let need = r.int(3, 9);
        let sum = a.iter().sum::<f64>();
        let p = dense(&[a.clone()], &c, &[sum * base + need], &[INF], &vec![base; n], &vec![base + 4.0; n]);
        let mut best = INF;
        for code in 0..5usize.pow(n as u32) {
            let d = |j: usize| (code / 5usize.pow(j as u32) % 5) as f64;
            if (0..n).map(|j| a[j] * d(j)).sum::<f64>() >= need {
                best = best.min((0..n).map(|j| c[j] * (base + d(j))).sum());
            }
        }
        let s = run_with(&p, &vec![true; n], &Options { safe: t % 4 > 1, ..exact() });
        if best < INF {
            assert_eq!((s.status, s.objective, s.bound), (Status::Optimal, best, best), "{p:?}");
        } else {
            assert_eq!(s.status, Status::Infeasible);
        }
    }
}

/// Without `safe` the value of the LP counts where the safe bound fails, here on the free w of 3 x = 7 w, 9 y <= 21 w, that is
/// y <= x: the error of the LP grows with the terms that cancel, and a bound rounded up from it must not pass the optimum.
#[test]
fn the_error_of_the_lp_counts() {
    let mut r = Rng(63);
    let (mut unproved, mut leaning) = (0, 0);
    for t in 0..900 {
        let k = [1e3, 1e5, 1e7, 1e8, 1e9, 1e10][t % 6];
        let (a, need, c, best) = covering(&mut r, 8);
        let n = c.len();
        let mut rows = vec![vec![0.0; n + 3]; 2];
        (rows[0][0], rows[0][n + 2]) = (3.0, -7.0);
        (rows[1][1], rows[1][n + 2]) = (9.0, -21.0);
        rows.extend(a.iter().map(|a| [&[0.0, 0.0], &a[..], &[0.0]].concat()));
        let rl = [&[0.0, -INF], &need[..]].concat();
        let ru = [&[0.0, 0.0], &vec![INF; need.len()][..]].concat();
        let cost = [&[k, -k], &c[..], &[0.0]].concat();
        let l = [&[1e6, 1e6], &vec![0.0; n][..], &[-INF]].concat();
        let u = [&[1e6 + 1000.0; 2], &vec![1.0; n][..], &[INF]].concat();
        let p = dense(&rows, &cost, &rl, &ru, &l, &u);
        let integer: Vec<bool> = (0..n + 3).map(|j| j < n + 2).collect();
        let o = if t % 2 == 0 { exact() } else { Options { tree: true, ..Options::default() } };
        let s = run_with(&p, &integer, &Options { node_limit: 3000, ..o });
        assert!(s.bound <= best, "bound {} above {best}: {p:?}", s.bound);
        assert!(s.status != Status::Optimal || s.objective <= best * 1.0001, "{} for {best}", s.objective);
        unproved += (s.status != Status::Optimal) as usize;
        leaning += (!s.proved) as usize;
    }
    println!("{unproved} of 900 without OPTIMAL, {leaning} lean on the LP");
    assert!(leaning > 100 && unproved == 0);
}

/// The check review's example, and mixed problems with their costs multiplied: the answer does not depend on the factor.
#[test]
fn large_costs() {
    for safe in [false, true] {
        let p = dense(&[vec![-2.0, 7.0]], &[-4e9, -4e9], &[-INF], &[11.0], &[0.0; 2], &[4.0; 2]);
        let s = run_with(&p, &[true, false], &Options { safe, ..exact() });
        assert_eq!(s.status, Status::Optimal);
        assert!((s.objective + 26857142857.142857).abs() < 1e-3);
    }
    let mut r = Rng(64);
    let mut lost = 0;
    for _ in 0..150 {
        let (m, n) = (r.int(1, 3) as usize, r.int(2, 6) as usize);
        let a: Vec<Vec<f64>> = (0..m).map(|_| (0..n).map(|_| r.int(-9, 9)).collect()).collect();
        let c: Vec<f64> = (0..n).map(|_| r.int(-9, 9)).collect();
        let ru: Vec<f64> = (0..m).map(|_| r.int(0, 20)).collect();
        let integer: Vec<bool> = (0..n).map(|j| j % 2 == 0).collect();
        let go = |f: f64| {
            let c: Vec<f64> = c.iter().map(|c| c * f).collect();
            run(&dense(&a, &c, &vec![-INF; m], &ru, &vec![0.0; n], &vec![4.0; n]), &integer)
        };
        let one = go(1.0);
        for f in [1e3, 1e8, 1e9, 1e12, 1e15, 1e100, 1e300] {
            let s = go(f);
            if one.status == Status::Optimal && s.status != Status::Optimal {
                lost += 1;
                println!("factor {f:e}: {:?} {} {}", s.status, s.objective, s.bound);
            }
            assert!((s.objective / f - one.objective).abs() <= 1e-6 * one.objective.abs().max(1.0), "{f:e}: {} {}", s.objective, one.objective);
        }
    }
    println!("{lost} of 1050 lost by the factor");
    assert!(lost < 20);
    // with infinite bounds the proof needs a second vector, which is for the scaled costs as well
    let (mut proofs, mut scaled) = (0, 0);
    for k in 0..300 {
        let (m, n) = (r.int(1, 3) as usize, r.int(2, 6) as usize);
        let a: Vec<Vec<f64>> = (0..m).map(|_| (0..n).map(|_| r.int(1, 90) / 10.0).collect()).collect();
        let c: Vec<f64> = (0..n).map(|_| r.int(1, 90)).collect();
        let need: Vec<f64> = (0..m).map(|_| r.int(1, 20)).collect();
        let integer: Vec<bool> = (0..n).map(|j| j % 2 == 0).collect();
        for (f, count) in [(1.0, &mut proofs), (2f64.powi(40), &mut scaled)] {
            let c: Vec<f64> = c.iter().map(|c| c * f).collect();
            let p = if k % 2 == 0 {
                dense(&a, &c, &need, &vec![INF; m], &vec![0.0; n], &vec![INF; n])
            } else {
                let c: Vec<f64> = c.iter().map(|c| -c).collect();
                dense(&a, &c, &vec![-INF; m], &need, &vec![0.0; n], &vec![INF; n])
            };
            let s = run_with(&p, &integer, &Options { safe: true, ..exact() });
            *count += (s.status == Status::Optimal) as usize;
        }
    }
    println!("{proofs} and {scaled} of 300 proved");
    assert!(proofs > 280 && scaled > 280);
    // the ray and its cost are those of the costs as given
    let p = dense(&[vec![1.0, -2.0]], &[-1e12, 0.0], &[-INF], &[1.0], &[0.0; 2], &[INF; 2]);
    let s = run(&p, &[true; 2]);
    let (d, cost, _) = s.ray.unwrap();
    assert_eq!((s.status, cost), (Status::UnboundedRelaxation, -1e12 * d[0]));
}

/// The optimum is 0 with costs off the grid, and only x = 0 is feasible: at that point c'x is known without the LP's y, whose
/// rounding errors would leave a gap of 5e-19 and UNPROVED.
#[test]
fn fixed_costs_need_no_multipliers() {
    let p = dense(&[vec![-0.8, 8e4, 7e9, 1e9]], &[8e7, 7e3, -4e-5, 6e-6], &[-INF], &[9e-5], &[0.0; 4], &[2.0, 1.0, 1.0, 3.0]);
    for safe in [false, true] {
        let s = run_with(&p, &[true; 4], &Options { safe, ..exact() });
        assert_eq!((s.status, s.objective, s.bound, s.proved), (Status::Optimal, 0.0, 0.0, true));
    }
}
