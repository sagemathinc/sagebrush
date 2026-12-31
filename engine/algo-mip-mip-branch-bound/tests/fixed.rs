//! Fixed numbers for every field of the answer and every option. "Published": [CGS], arXiv 1611.08832, examples 1 to 3, and
//! the example in the documentation of scipy.optimize.milp (SciPy 1.18.1).
//! "Computed": by check/fixed.py in fractions, from the doubles of the data. Counts of nodes are in tests/path.rs.
mod common;
use common::*;
use mip_bb::*;
use std::time::Duration;

fn close(a: f64, b: f64) -> bool {
    (a - b).abs() <= 1e-14 * b.abs()
}

/// Published: the three examples of [CGS].
#[test]
fn published_examples() {
    // example 1, an LP: optimum 1 with the multipliers 1 and -1
    let p = dense(&[vec![5.0, -1.0], vec![3.0, -2.0]], &[2.0, 1.0], &[2.0, -INF], &[INF, 1.0], &[-INF; 2], &[INF; 2]);
    let s = run(&p, &[false; 2]);
    assert_eq!((s.status, s.bound, s.proved, s.nodes), (Status::Optimal, 1.0, true, 1));
    let x = s.x.unwrap();
    assert!(close(s.objective, 1.0) && close(x[0], 3.0 / 7.0) && close(x[1], 1.0 / 7.0) && s.violation < 1e-15);
    let t = s.tree.unwrap();
    assert_eq!(t.vectors, [[1.0, -1.0]]);
    assert_eq!(t.nodes, [TreeNode { fixing: None, body: Body::Leaf { y: Some(0), infeasible: false, bound: 1.0 } }]);
    // example 2: optimum 1 in integers; the LP value is 1/4 after y >= 0
    let p = dense(&[vec![4.0, 1.0], vec![4.0, -1.0]], &[1.0, 1.0], &[1.0, -INF], &[INF, 2.0], &[-INF; 2], &[INF; 2]);
    let s = run(&p, &[true; 2]);
    assert_eq!((s.status, s.objective, s.bound, s.violation, s.gap, s.proved), (Status::Optimal, 1.0, 1.0, 0.0, 0.0, true));
    // example 3: no integer point, although the relaxation has one
    let a = [vec![2.0, 3.0], vec![3.0, -4.0], vec![-1.0, 6.0]];
    let p = dense(&a, &[0.0; 2], &[1.0, -INF, -INF], &[INF, 2.0, 3.0], &[-INF; 2], &[INF; 2]);
    let s = run(&p, &[true; 2]);
    assert_eq!((s.status, s.proved, s.x.is_none()), (Status::Infeasible, true, true));
    assert_eq!((s.objective, s.bound, s.gap, s.violation), (INF, INF, INF, 0.0));
    assert_eq!(run(&p, &[false; 2]).status, Status::Optimal);
}

/// Published: the example of scipy.optimize.milp, max x_1: the point (1, 2), so the value -2.
#[test]
fn example_of_scipy() {
    let a = [vec![-1.0, 1.0], vec![3.0, 2.0], vec![2.0, 3.0]];
    let p = dense(&a, &[0.0, -1.0], &[-INF; 3], &[1.0, 12.0, 12.0], &[0.0; 2], &[INF; 2]);
    let s = run(&p, &[true; 2]);
    assert_eq!((s.status, s.objective, s.bound, s.proved), (Status::Optimal, -2.0, -2.0, true));
    // (2, 2) is as good
    let x = s.x.unwrap();
    assert!(x == [1.0, 2.0] || x == [2.0, 2.0]);
}

/// Computed: decimals, integers and continuous variables, fast and safe.
#[test]
fn mixed_decimals() {
    let a = [vec![2.5, 1.3, 3.7, 1.0, -1.0], vec![1.1, 2.9, 0.7, 1.0, 1.0]];
    let u = [4.0, 4.0, 4.0, 1.5, 2.5];
    let p = dense(&a, &[3.1, 2.7, 4.3, 1.9, 0.6], &[7.3, 6.1], &[INF; 2], &[0.0; 5], &u);
    let small = dense(&[vec![3.0, 2.0, 1.0], vec![1.0, 4.0, 2.0]], &[3.3e-5, 7e-5, 1e-5], &[7.5, 6.5], &[INF; 2], &[0.0; 3], &[9.0, 9.0, 1.25]);
    for safe in [false, true] {
        let o = Options { safe, ..exact() };
        let s = run_with(&p, &[true, true, true, false, false], &o);
        assert_eq!((s.status, s.proved), (Status::Optimal, true));
        assert!(close(s.objective, 10.8) && close(s.bound, 10.8) && s.gap < 1e-14 && s.violation < 1e-15);
        assert_eq!(s.x.unwrap()[..3], [2.0, 1.0, 0.0]);
        let s = run_with(&small, &[true, true, false], &o);
        assert_eq!((s.status, s.proved), (Status::Optimal, true));
        assert!(close(s.objective, 1.385e-4) && close(s.bound, 1.385e-4));
        assert_eq!(s.x.unwrap(), [2.0, 1.0, 0.25]);
    }
}

fn binaries() -> (Problem, Vec<bool>) {
    let n = 16;
    let w = |i: usize, j: usize| (5 + (37 * (i + 1) * (j + 3) + 11 * j * j) % 96) as f64;
    let a: Vec<Vec<f64>> = (0..3).map(|i| (0..n).map(|j| w(i, j)).collect()).collect();
    let c: Vec<f64> = (0..n).map(|j| -(0..3).map(|i| w(i, j)).sum::<f64>() / 4.0 - (7 * j % 20) as f64).collect();
    let ru: Vec<f64> = a.iter().map(|a| (a.iter().sum::<f64>() / 2.0).floor()).collect();
    (dense(&a, &c, &[-INF; 3], &ru, &vec![0.0; n], &vec![1.0; n]), vec![true; n])
}

/// Computed, 2^16 points: the optimum is -385.5. What an option may change is the way to it, or how near the answer is.
#[test]
fn every_option_once() {
    let (p, i) = binaries();
    let best = -385.5;
    let s = run(&p, &i);
    let x: Vec<f64> = [1, 1, 1, 0, 1, 1, 0, 0, 1, 0, 0, 1, 1, 0, 1, 0].map(f64::from).to_vec();
    assert_eq!((s.status, s.objective, s.bound, s.gap, s.violation, s.proved), (Status::Optimal, best, best, 0.0, 0.0, true));
    assert_eq!(s.x.as_ref(), Some(&x));
    assert!(s.ray.is_none() && s.iterations > s.nodes && s.nodes > 10);
    assert_eq!(s.tree.as_ref().unwrap().nodes.iter().filter(|n| matches!(n.body, Body::Split { .. })).count() * 2 + 1, s.tree.unwrap().nodes.len());
    for o in [
        Options { safe: true, ..exact() },
        Options { tree: false, ..exact() },
        Options { start: Some(x.clone()), ..exact() },
        Options { time_limit: Some(Duration::from_secs(1000)), ..exact() },
        Options { node_limit: 100000, memory_limit: 1 << 24, ..exact() },
        Options { reliability: 0, ..exact() },
        Options { strong_pivots: 1, ..exact() },
        Options { lookahead: 1, ..exact() },
    ] {
        let s = run_with(&p, &i, &o);
        assert_eq!((s.status, s.objective, s.bound, s.tree.is_some()), (Status::Optimal, best, best, o.tree));
    }
    for (o, most) in [(Options { gap_rel: 0.02, ..exact() }, 0.02 * -best), (Options { gap_abs: 5.0, ..exact() }, 5.0)] {
        let t = run_with(&p, &i, &o);
        assert!(t.status == Status::Optimal && t.nodes < s.nodes);
        assert!(t.objective >= best && t.bound <= best && t.objective - t.bound <= most && t.gap > 0.0);
        assert_eq!(t.gap, (t.objective - t.bound) / -t.objective);
    }
    for (o, stop) in [
        (Options { node_limit: 7, ..exact() }, Stop::Nodes),
        (Options { time_limit: Some(Duration::ZERO), ..exact() }, Stop::Time),
        (Options { memory_limit: 2000, ..exact() }, Stop::Memory),
    ] {
        let t = run_with(&p, &i, &o);
        assert!(t.status == Status::Limit(stop) && t.nodes <= 7 && t.objective >= best && t.bound <= best);
        assert!(stop != Stop::Nodes || t.nodes == 7);
    }
    let t = solve(&p, &i, &exact(), &mut || true).unwrap();
    assert_eq!((t.status, t.nodes, t.bound), (Status::Limit(Stop::Cancelled), 0, -INF));
}

#[test]
fn defaults() {
    let o = Options::default();
    assert_eq!((o.gap_rel, o.gap_abs, o.safe, o.tree, o.start), (1e-4, 0.0, false, false, None));
    assert_eq!((o.node_limit, o.time_limit, o.memory_limit), (usize::MAX, None, 1073741824));
    assert_eq!((o.reliability, o.strong_pivots, o.lookahead), (8, 100, 8));
}

/// By hand: x_0 = 1 and x_1 <= 0, offered with x_1 = 5e-8, which is within 1e-7, and with 2e-7, which is not.
#[test]
fn violation() {
    let p = dense(&[vec![1.0, 1.0]], &[0.0, -1.0], &[-INF], &[1.0], &[1.0, 0.0], &[1.0, 1.0]);
    let go = |e: f64| run_with(&p, &[true, false], &Options { start: Some(vec![1.0, e]), node_limit: 0, ..exact() });
    let s = go(5e-8);
    assert_eq!((s.objective, s.x), (-5e-8, Some(vec![1.0, 5e-8])));
    assert!(s.violation >= 5e-8 && s.violation < 5.0000001e-8);
    assert_eq!((go(2e-7).objective, go(2e-7).violation), (0.0, 0.0));
}

/// By hand: 40/7 <= x_2 <= 6 makes x_2 = 6, then -15 <= -7 x_0 + 4 x_1 <= -10, so the objective (-7 x_0 + 4 x_1) / 10 + 3 is at least 1.5, and it
/// is that at (1, -2, 6). In the proof the multiplier of a variable without an upper bound is 0 while another one is repaired.
#[test]
fn a_multiplier_of_zero_at_a_missing_bound() {
    let a = [vec![-8.0, -2.0, 0.0], vec![-7.0, 4.0, 5.0], vec![0.0, 0.0, -7.0]];
    let p = dense(&a, &[-7.0, 4.0, 5.0].map(|v| v * 0.1), &[-INF, 15.0, -42.0], &[-4.0, 20.0, -40.0], &[-6.0, -2.0, 1.0], &[1e6, INF, INF]);
    for safe in [false, true] {
        let s = run_with(&p, &[false, true, true], &Options { safe, ..exact() });
        assert!(s.status == Status::Optimal && s.proved && close(s.objective, 1.5) && (s.bound - 1.5).abs() < 1e-9, "{safe}: {s:?}");
    }
}

/// By hand: 15 <= -3 x_1 <= 18 and 42 <= -7 x_0 <= 45 with x_0 >= -6 leave x_0 = -6 and x_1 = -5 or -6, so the least value of x_1 - x_0 is 0. The
/// bound is 0 up to rounding errors, and only what those can be ends the search.
#[test]
fn an_optimum_of_zero_beside_a_far_bound() {
    let p = dense(&[vec![0.0, -0.003], vec![-0.007, 0.0]], &[-9e-7, 9e-7], &[0.015, 0.042], &[0.018, 0.045], &[-6.0, -1e9], &[INF, -4.0]);
    for safe in [false, true] {
        let s = run_with(&p, &[true, true], &Options { safe, ..exact() });
        assert_eq!((&s.status, s.x.as_deref(), s.objective), (&Status::Optimal, Some(&[-6.0, -6.0][..]), 0.0), "{safe}");
    }
}

/// By hand: 4 x >= 2^47 + 1 has the least integer 2^45 + 1; the LP value 2^45 + 1/4 has to be split, which is done below 2^52.
#[test]
fn large_integers_are_split() {
    for e in [30, 45] {
        let b = 2f64.powi(e);
        let p = dense(&[vec![4.0]], &[1.0], &[4.0 * b + 1.0], &[INF], &[0.0], &[INF]);
        let s = run(&p, &[true]);
        assert_eq!((s.status, s.objective, s.bound, s.x), (Status::Optimal, b + 1.0, b + 1.0, Some(vec![b + 1.0])));
    }
    // from about 2^47 on the search may not end (SPEC.md, "Not claimed"), but its bound holds
    let b = 2f64.powi(49);
    let p = dense(&[vec![4.0]], &[1.0], &[4.0 * b + 1.0], &[INF], &[0.0], &[INF]);
    let s = run_with(&p, &[true], &Options { node_limit: 50, ..exact() });
    assert!(s.proved && s.bound <= b + 1.0 && s.objective >= b + 1.0);
}

/// By hand: the only rays of x_0 <= 2 x_1 + 1 that improve -x_0 are near (2, 1).
#[test]
fn rays() {
    let p = dense(&[vec![1.0, -2.0]], &[-1.0, 0.0], &[-INF], &[1.0], &[0.0; 2], &[INF; 2]);
    let s = run(&p, &[true; 2]);
    let (d, cost, defect) = s.ray.unwrap();
    assert_eq!((s.status, s.bound, s.objective, s.gap, s.nodes), (Status::UnboundedRelaxation, -INF, INF, INF, 1));
    assert!(cost == -d[0] && defect == 0.0 && d[0] > 0.0 && 2.0 * d[1] >= d[0] && !s.proved && s.x.is_none() && s.tree.is_none());
    // Computed: 0.1 x = 0.3 y and 0.7 x = 2.1 y have only the point 0, as the doubles are not in these ratios. (3, 1) is a ray
    // but for 1e-16. Nothing is claimed.
    let p = dense(&[vec![0.1, -0.3], vec![0.7, -2.1]], &[-1.0, 0.0], &[0.0; 2], &[0.0; 2], &[0.0; 2], &[INF; 2]);
    let s = run(&p, &[true; 2]);
    let (d, cost, defect) = s.ray.unwrap();
    assert_eq!((s.status, s.proved, s.bound), (Status::NearUnbounded, false, -INF));
    assert!(close(d[0], 3.0 * d[1]) && cost == -d[0] && defect > 0.0 && defect < 1e-15);
}

/// SPEC.md, "Statuses": without `proved` OPTIMAL can be wrong on badly scaled data; safe mode says UNPROVED. Computed: the
/// optimum is 2972000000 at x = 1e12.
#[test]
fn safe_mode_on_bad_scaling() {
    let a = [vec![1.0, 1.0, 0.0], vec![0.0, 0.0, 620000.0], vec![0.0, 0.0, 0.001]];
    let c = [3e9, 8199999999.999999, -2.8e-5];
    let p = dense(&a, &c, &[1.0, 3100000.0, -INF], &[INF, INF, 1e9], &[0.0; 3], &[2.0, 2.0, INF]);
    let i = [true, true, false];
    let s = run_with(&p, &i, &Options { safe: true, ..exact() });
    assert_eq!((s.status, s.proved), (Status::Unproved, true));
    assert!(s.bound <= 2972000000.0 && s.bound > 2.97e9 && s.objective >= 2972000000.0);
    let s = run(&p, &i);
    assert!(s.proved == (s.bound <= 2972000000.0), "a wrong bound with a proof");
}

/// Computed: least absolute deviations with at most two of four coefficients, which are free variables. The fast mode finds the
/// optimum; safe mode finds it too but proves nothing (SPEC.md, "Not claimed").
#[test]
fn least_absolute_deviations() {
    let x = [[3, -7, 1, 4], [-2, 5, 8, 1], [6, 1, -3, 7], [9, -4, 2, -5], [-8, 2, 6, 3], [1, 9, -6, 2], [4, 3, 5, -9], [-5, -1, 7, 8]];
    let y = [31, -17, 42, 58, -39, 12, 8, -20];
    // columns: 4 coefficients, 4 switches, 8 deviations
    let (mut a, mut rl, mut ru) = (Vec::new(), Vec::new(), Vec::new());
    for q in 0..8 {
        for s in [1, -1] {
            let mut r = vec![0.0; 16];
            (0..4).for_each(|j| r[j] = (s * x[q][j]) as f64);
            r[8 + q] = 1.0;
            (a.push(r), rl.push((s * y[q]) as f64), ru.push(INF));
        }
    }
    for j in 0..4 {
        for s in [1.0, -1.0] {
            let mut r = vec![0.0; 16];
            (r[j], r[4 + j]) = (s, -100.0);
            (a.push(r), rl.push(-INF), ru.push(0.0));
        }
    }
    a.push((0..16).map(|j| (4..8).contains(&j) as i32 as f64).collect());
    (rl.push(-INF), ru.push(2.0));
    let c: Vec<f64> = (0..16).map(|j| (j >= 8) as i32 as f64).collect();
    let l: Vec<f64> = (0..16).map(|j| if j < 4 { -INF } else { 0.0 }).collect();
    let u: Vec<f64> = (0..16).map(|j| if (4..8).contains(&j) { 1.0 } else { INF }).collect();
    let i: Vec<bool> = (0..16).map(|j| (4..8).contains(&j)).collect();
    let p = dense(&a, &c, &rl, &ru, &l, &u);
    let s = run(&p, &i);
    assert_eq!(s.status, Status::Optimal);
    assert!((s.objective - 40.56818181818182).abs() < 1e-9 && (s.bound - 40.56818181818182).abs() < 1e-6);
    assert_eq!(s.x.unwrap()[4..8], [1.0, 0.0, 0.0, 1.0]);
    let s = run_with(&p, &i, &Options { safe: true, ..exact() });
    assert_eq!((s.status, s.proved), (Status::Unproved, true));
    assert!((s.objective - 40.56818181818182).abs() < 1e-9 && s.bound < 40.57);
}

#[test]
fn error_texts() {
    let p = Problem { c: vec![f64::NAN], ..dense(&[], &[1.0], &[], &[], &[0.0], &[1.0]) };
    let e = solve(&p, &[true], &Options::default(), &mut || false).unwrap_err();
    let MipError::Lp(inner) = e.clone() else { panic!("{e:?}") };
    assert_eq!(e, MipError::from(inner.clone()));
    assert_eq!(e.to_string(), inner.to_string());
    for (e, text) in [
        (MipError::Size("start"), "the length of start is not the number of columns"),
        (MipError::CrossedCol(4), "the lower bound of column 4 exceeds its upper bound"),
        (MipError::CrossedRow(5), "the lower bound of row 5 exceeds its upper bound"),
        (MipError::NoInteger(6), "there is no integer between the bounds of integer column 6"),
        (MipError::Start(7), "entry 7 of the start point is not finite"),
        (MipError::Gap, "a gap target is out of range"),
        (MipError::NoClock, "this target has no clock for a time limit; use the cancel check"),
    ] {
        assert_eq!(e.to_string(), text);
    }
}
