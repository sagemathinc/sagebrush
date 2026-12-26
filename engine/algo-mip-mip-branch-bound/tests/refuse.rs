//! Broken outputs that mip-check must refuse.
mod common;
use common::*;
use mip_bb::*;
use mip_check as chk;

/// Several problems whose trees have splits, fixings and both kinds of leaves.
fn samples() -> Vec<(Problem, Vec<bool>, Solution)> {
    let mut r = Rng(31);
    let mut v = Vec::new();
    while v.len() < 60 {
        let n = r.int(5, 12) as usize;
        let a: Vec<Vec<f64>> = (0..3).map(|_| (0..n).map(|_| r.int(1, 30)).collect()).collect();
        let c: Vec<f64> = (0..n).map(|_| -r.int(1, 30)).collect();
        let ru: Vec<f64> = a.iter().map(|a| (a.iter().sum::<f64>() / 2.0).floor()).collect();
        let mut u = vec![1.0; n];
        u[0] = 3.0;
        let p = dense(&a, &c, &[-INF; 3], &ru, &vec![0.0; n], &u);
        let integer = vec![true; n];
        let s = run(&p, &integer);
        if s.nodes > 5 {
            v.push((p, integer, s));
        }
    }
    v
}

#[test]
fn broken_points() {
    for (p, integer, s) in samples() {
        let m = model(&p, &integer);
        let (x, v) = (s.x.unwrap(), s.objective);
        chk::point(&m, &x, v, 0.0).unwrap();
        for j in 0..p.n {
            for d in [1e-4, -1e-4, 1e-12, 0.5] {
                let mut y = x.clone();
                y[j] += d;
                let w = v + p.c[j] * d;
                assert!(chk::point(&m, &y, w, 1e-3).unwrap_err().contains("not an integer"), "x_j = {}", y[j]);
            }
            let mut y = x.clone();
            y[j] = p.u[j] + 1.0;
            assert!(chk::point(&m, &y, v + p.c[j] * (y[j] - x[j]), 1e-7).unwrap_err().contains("bounds"));
            y[j] = f64::NAN;
            assert!(chk::point(&m, &y, v, 1e-7).is_err());
        }
        for w in [v + 1.0, v - 1.0, v.next_up().next_up(), v.next_down().next_down(), f64::NAN, INF] {
            assert!(chk::point(&m, &x, w, 1e-7).is_err());
        }
        assert!(chk::point(&m, &x[1..], v, 1e-7).is_err());
        // everything taken: a row is violated
        let w = p.c.iter().zip(&p.u).map(|(c, u)| c * u).sum();
        assert!(chk::point(&m, &p.u, w, 1e-7).unwrap_err().contains("row"));
    }
}

#[test]
fn broken_trees() {
    let mut counts = [0usize; 8];
    for (p, integer, s) in samples() {
        let m = model(&p, &integer);
        let good = convert(s.tree.as_ref().unwrap());
        chk::tree(&m, &good, s.bound).unwrap();
        // a claim above the optimum, also just above
        for b in [s.bound + 1.0, s.bound.next_up(), INF, f64::NAN] {
            assert!(chk::tree(&m, &good, b).is_err());
        }
        // the same with every leaf saying so
        let mut t = good.clone();
        for n in &mut t.nodes {
            if let chk::Body::Leaf { bound, infeasible: false, .. } = &mut n.body {
                *bound = bound.max(s.bound + 1.0);
            }
        }
        assert!(chk::tree(&m, &t, s.bound + 1.0).is_err());
        for id in 0..good.nodes.len() {
            let mut t = good.clone();
            match &mut t.nodes[id].body {
                chk::Body::Split { at, down, up, var } => {
                    // a missing branch: one child in both places, or no child, or a gap between the children
                    let (d, u, k, j) = (*down, *up, *at, *var);
                    for (nd, nu) in [(d, d), (u, u), (d, 1 << 40), (d, 0), (id, u)] {
                        (t.nodes[id].body) = chk::Body::Split { var: j, at: k, down: nd, up: nu };
                        assert!(chk::tree(&m, &t, s.bound).is_err());
                        counts[0] += 1;
                    }
                    for (j, k) in [(j, k + 0.5), (j, INF), (j, 1e300), (j, f64::NAN), (p.n, k)] {
                        t.nodes[id].body = chk::Body::Split { var: j, at: k, down: d, up: u };
                        assert!(chk::tree(&m, &t, s.bound).is_err());
                        counts[1] += 1;
                    }
                }
                chk::Body::Leaf { y, infeasible, bound } => {
                    let old = (*y, *infeasible, *bound);
                    for new in [(None, old.1, old.2), (Some(1 << 40), old.1, old.2), (old.0, false, INF), (old.0, false, s.bound - 1.0), (old.0, false, f64::NAN)] {
                        t.nodes[id].body = chk::Body::Leaf { y: new.0, infeasible: new.1, bound: new.2 };
                        assert!(chk::tree(&m, &t, s.bound).is_err());
                        counts[2] += 1;
                    }
                    if !old.1 {
                        // claims more than its own vector proves, although the global bound is right
                        t.nodes[id].body = chk::Body::Leaf { y: old.0, infeasible: false, bound: old.2 + 1e3 };
                        assert!(chk::tree(&m, &t, s.bound).is_err());
                        // an optimal leaf called infeasible
                        t.nodes[id].body = chk::Body::Leaf { y: old.0, infeasible: true, bound: INF };
                        counts[3] += chk::tree(&m, &t, s.bound).is_err() as usize;
                        counts[4] += 1;
                    }
                }
            }
            if let Some((y, cuts)) = &good.nodes[id].fixing {
                for k in 0..cuts.len() {
                    // the wrong side, or half an integer
                    let mut t = good.clone();
                    let mut c = cuts.clone();
                    c[k].1 = !c[k].1;
                    t.nodes[id].fixing = Some((*y, c.clone()));
                    counts[5] += chk::tree(&m, &t, s.bound).is_err() as usize;
                    counts[6] += 1;
                    c[k] = (cuts[k].0, cuts[k].1, cuts[k].2 + 0.5);
                    t.nodes[id].fixing = Some((*y, c));
                    assert!(chk::tree(&m, &t, s.bound).is_err());
                    counts[7] += 1;
                }
            }
        }
        // vectors of the wrong length or with NaN; all vectors 0
        let mut t = good.clone();
        t.vectors[0].pop();
        assert!(chk::tree(&m, &t, s.bound).is_err());
        let mut t = good.clone();
        t.vectors[0][0] = f64::NAN;
        assert!(chk::tree(&m, &t, s.bound).is_err());
        let mut t = good.clone();
        t.vectors.iter_mut().for_each(|v| v.fill(0.0));
        assert!(chk::tree(&m, &t, s.bound).is_err());
        assert!(chk::tree(&m, &chk::Tree::default(), s.bound).is_err());
    }
    println!("{counts:?}");
    assert!(counts.iter().all(|&c| c > 30));
    // a fixing on the wrong side is refused unless it is true as well (`accepted_means_true` tests what is accepted)
    assert!(counts[5] * 10 > counts[6] * 7 && counts[3] == counts[4]);
}

/// Changes at random: whatever the checker accepts must be true, as the optimum is known.
#[test]
fn accepted_means_true() {
    let mut r = Rng(32);
    let (mut yes, mut no) = (0, 0);
    for (p, integer, s) in samples() {
        let m = model(&p, &integer);
        let good = convert(s.tree.as_ref().unwrap());
        for _ in 0..300 {
            let mut t = good.clone();
            for _ in 0..r.int(1, 3) as usize {
                let v = r.below(t.vectors.len() as i64) as usize;
                let i = r.below(3) as usize;
                match r.below(3) {
                    0 => t.vectors[v][i] *= 1.0 + r.int(-3, 3) / 1e3,
                    1 => t.vectors[v][i] = r.int(-2, 2),
                    _ => t.vectors[v].swap(0, i),
                }
            }
            let claim = s.bound + r.int(-3, 3);
            for n in &mut t.nodes {
                if let chk::Body::Leaf { bound, infeasible: false, .. } = &mut n.body {
                    *bound = claim;
                }
            }
            if chk::tree(&m, &t, claim).is_ok() {
                assert!(claim <= s.objective);
                yes += 1;
            } else {
                no += 1;
            }
        }
    }
    println!("{yes} accepted, {no} refused");
    assert!(yes > 1000 && no > 1000);
}

/// By hand, min -x: every part but one is right.
#[test]
fn one_false_step() {
    let leaf = |bound: f64| chk::Body::Leaf { y: Some(0), infeasible: false, bound };
    let tree = |fixing, bound| chk::Tree { nodes: vec![chk::Node { fixing, body: leaf(bound) }], vectors: vec![vec![]] };
    let p = dense(&[], &[-1.0], &[], &[], &[0.0], &[3.0]);
    let m = model(&p, &[true]);
    chk::tree(&m, &tree(None, -3.0), -3.0).unwrap();
    // x <= 1 is a claim about the part x >= 2, where -x goes down to -3
    assert!(chk::tree(&m, &tree(Some((0, vec![(0, true, 1.0)])), -1.0), -1.0).unwrap_err().contains("fixing"));
    // x >= 1 is right: the part x <= 0 has nothing below 0
    chk::tree(&m, &tree(Some((0, vec![(0, false, 1.0)])), -3.0), -3.0).unwrap();
    // z = -1 meets an infinite bound
    let p = dense(&[], &[-1.0], &[], &[], &[0.0], &[INF]);
    let m = model(&p, &[true]);
    for b in [0.0, -3.0, -1e300] {
        assert!(chk::tree(&m, &tree(None, b), b).is_err());
    }
}

#[test]
fn broken_rays() {
    let p = dense(&[vec![1.0, -2.0]], &[-1.0, 0.0], &[-INF], &[1.0], &[0.0; 2], &[INF; 2]);
    let m = model(&p, &[true, true]);
    chk::ray(&m, &[2.0, 1.0]).unwrap();
    for d in [[2.0, 0.999], [0.0, 1.0], [-1.0, 1.0], [2.0, -1.0], [f64::NAN, 1.0], [INF, INF]] {
        assert!(chk::ray(&m, &d).is_err());
    }
    assert!(chk::ray(&m, &[2.0]).is_err());
    // without rows only the bounds stand in the way
    let p = dense(&[], &[-1.0, 1.0], &[], &[], &[0.0; 2], &[INF, 3.0]);
    let m = model(&p, &[false; 2]);
    chk::ray(&m, &[1.0, 0.0]).unwrap();
    assert!(chk::ray(&m, &[1.0, -1.0]).is_err() && chk::ray(&m, &[4.0, 1.0]).is_err());
}

/// Three claims that were accepted before the first hostile review.
#[test]
fn numbers_at_the_end_of_the_range() {
    // min -x + t, t = 2^53, x <= 2^53 + 2 + w, w = 1: the optimum is -3 at x = 2^53 + 3, which is no double
    let b = 9007199254740992.0;
    let p = dense(&[vec![1.0, 0.0, -1.0]], &[-1.0, 1.0, 0.0], &[-INF], &[b + 2.0], &[0.0, b, 1.0], &[2.0 * b, b, 1.0]);
    let m = model(&p, &[true, false, false]);
    let tree = |cuts: Vec<(usize, bool, f64)>, bound: f64| chk::Tree {
        nodes: vec![chk::Node { fixing: Some((0, cuts)), body: chk::Body::Leaf { y: Some(1), infeasible: false, bound } }],
        vectors: vec![vec![-1.0], vec![0.0]],
    };
    assert!(chk::tree(&m, &tree(vec![(0, true, b + 2.0)], -2.0), -2.0).unwrap_err().contains("not on an integer"));
    // the same from below, max x + ..., mirrored
    let p = dense(&[vec![1.0, 0.0, 1.0]], &[1.0, 1.0, 0.0], &[-b - 2.0], &[INF], &[-2.0 * b, b, 1.0], &[0.0, b, 1.0]);
    let mut t = tree(vec![(0, false, -b - 2.0)], -2.0);
    t.vectors[0][0] = 1.0;
    assert!(chk::tree(&model(&p, &[true, false, false]), &t, -2.0).unwrap_err().contains("not on an integer"));
    // the last fixings that are allowed: the next integer is 2^53, a double
    let p = dense(&[], &[-1.0], &[], &[], &[0.0], &[b]);
    let t = |v: f64, bound: f64| chk::Tree {
        nodes: vec![chk::Node { fixing: Some((0, vec![(0, true, v)])), body: chk::Body::Leaf { y: Some(0), infeasible: false, bound } }],
        vectors: vec![vec![]],
    };
    chk::tree(&model(&p, &[true]), &t(b - 1.0, -b), -b).unwrap();
    assert!(chk::tree(&model(&p, &[true]), &t(b, -b), -b).is_err());

    // min 1e308 x over 8 integers from 2^50 on is feasible: no fixing proves infinity
    let q = 1125899906842624.0;
    for c in [1e308, -1e308, 1.0] {
        let p = dense(&[], &[c], &[], &[], &[q], &[q + 8.0]);
        let t = chk::Tree {
            nodes: vec![chk::Node {
                fixing: Some((0, vec![(0, true, q + 3.0), (0, false, q + 4.0)])),
                body: chk::Body::Leaf { y: None, infeasible: true, bound: INF },
            }],
            vectors: vec![vec![]],
        };
        assert!(chk::tree(&model(&p, &[true]), &t, INF).unwrap_err().contains("not proved"));
    }

    // the unit in the last place of the largest double is finite
    let p = dense(&[], &[1.0], &[], &[], &[0.0], &[f64::MAX]);
    let m = model(&p, &[false]);
    for v in [f64::MAX, -f64::MAX] {
        assert!(chk::point(&m, &[0.0], v, 1e-7).unwrap_err().contains("objective"));
    }
    chk::point(&m, &[f64::MAX], f64::MAX, 0.0).unwrap();
    chk::point(&m, &[f64::MAX.next_down()], f64::MAX, 0.0).unwrap();
    assert!(chk::point(&m, &[f64::MAX.next_down().next_down()], f64::MAX, 0.0).is_err());
}
