//! Pinned paths of the search. The counts below are our own output, no independent values: they notice a change in the choice of
//! nodes and variables, which leaves the answers right. The answers are checked as everywhere. When nu.lp-dual-simplex changes
//! its pivots, or the rules of the search are changed on purpose, look at the other tests first, then renew them.
mod common;
use common::*;
use mip_bb::*;

fn knapsacks(r: &mut Rng) -> (Problem, Vec<bool>) {
    let n = r.int(12, 20) as usize;
    let a: Vec<Vec<f64>> = (0..3).map(|_| (0..n).map(|_| r.int(5, 100)).collect()).collect();
    let c: Vec<f64> = (0..n).map(|j| -(0..3).map(|i| a[i][j]).sum::<f64>() / 4.0 - r.int(0, 20)).collect();
    let ru: Vec<f64> = a.iter().map(|a| (a.iter().sum::<f64>() / 2.0).floor()).collect();
    (dense(&a, &c, &[-INF; 3], &ru, &vec![0.0; n], &vec![1.0; n]), vec![true; n])
}

/// Decimals, general integers, every third variable continuous, no upper bounds.
fn decimals(r: &mut Rng) -> (Problem, Vec<bool>) {
    let (m, n) = (r.int(2, 5) as usize, r.int(4, 9) as usize);
    let a: Vec<Vec<f64>> = (0..m).map(|_| (0..n).map(|_| r.int(0, 90) / 10.0).collect()).collect();
    let c: Vec<f64> = (0..n).map(|_| r.int(10, 90) / 10.0).collect();
    let need: Vec<f64> = (0..m).map(|_| r.int(10, 300) / 10.0).collect();
    let most: Vec<f64> = need.iter().map(|b| if r.below(2) == 0 { INF } else { b + r.int(0, 9) / 10.0 }).collect();
    (dense(&a, &c, &need, &most, &vec![0.0; n], &vec![INF; n]), (0..n).map(|j| j % 3 != 2).collect())
}

/// Free variables with decimals.
fn free(r: &mut Rng) -> (Problem, Vec<bool>) {
    let (mut p, integer) = decimals(r);
    for j in (2..p.n).step_by(3) {
        p.l[j] = -INF;
        p.c[j] = 0.1;
    }
    (p, integer)
}

/// 2 x + 2 y = 3 without bounds, min t with t >= |x| / 1000. There is no incumbent, so only the length limit of a dive, 100
/// steps and one for each integer variable, sends the search back to open nodes with less |x|. Pinned is the depth of the tree.
#[test]
fn length_of_a_dive() {
    let p = dense(
        &[vec![2.0, 2.0, 0.0], vec![-0.001, 0.0, 1.0], vec![0.001, 0.0, 1.0]],
        &[0.0, 0.0, 1.0], &[3.0, 0.0, 0.0], &[3.0, INF, INF], &[-INF, -INF, 0.0], &[INF; 3],
    );
    let depth = |node_limit| {
        let s = run_with(&p, &[true, true, false], &Options { node_limit, ..exact() });
        assert_eq!((s.status, s.nodes), (Status::Limit(Stop::Nodes), node_limit));
        let t = s.tree.unwrap();
        let mut depth = vec![0; t.nodes.len()];
        for (k, n) in t.nodes.iter().enumerate() {
            if let Body::Split { down, up, .. } = n.body {
                (depth[down], depth[up]) = (depth[k] + 1, depth[k] + 1);
            }
        }
        depth.into_iter().max().unwrap()
    };
    assert_eq!([50, 90, 150, 300].map(depth), [50, 90, 102, 197]);
}

type Family = fn(&mut Rng) -> (Problem, Vec<bool>);

#[test]
fn counts() {
    let options = [
        exact(),
        Options { safe: true, ..exact() },
        Options { reliability: 1, ..exact() },
        Options { reliability: 0, ..exact() },
        Options { strong_pivots: 2, ..exact() },
        Options { lookahead: 1, ..exact() },
        Options { gap_rel: 0.02, ..exact() },
        Options { gap_abs: 0.5, ..exact() },
    ];
    let families: [(&str, u64, Family); 3] = [("knapsacks", 71, knapsacks), ("decimals", 72, decimals), ("free", 73, free)];
    let mut all = Vec::new();
    for (name, seed, family) in families {
        for (k, o) in options.iter().enumerate() {
            let mut r = Rng(seed);
            let (mut nodes, mut iterations, mut optimal, mut proved) = (0, 0, 0, 0);
            for _ in 0..25 {
                let (p, integer) = family(&mut r);
                let s = run_with(&p, &integer, &Options { node_limit: 1500, ..o.clone() });
                nodes += s.nodes;
                iterations += s.iterations;
                optimal += (s.status == Status::Optimal) as usize;
                proved += s.proved as usize;
            }
            println!("    (\"{name}\", {k}, [{nodes}, {iterations}, {optimal}, {proved}]),");
            all.push((name, k, [nodes, iterations, optimal, proved]));
        }
    }
    assert_eq!(all, PINNED);
}

/// Family, option set, and the sums over 25 problems: nodes, iterations, OPTIMAL, `proved`.
const PINNED: [(&str, usize, [usize; 4]); 24] = [
    ("knapsacks", 0, [3206, 10899, 25, 25]),
    ("knapsacks", 1, [3206, 10899, 25, 25]),
    ("knapsacks", 2, [4508, 8478, 25, 25]),
    ("knapsacks", 3, [4976, 8141, 25, 25]),
    ("knapsacks", 4, [3466, 10858, 25, 25]),
    ("knapsacks", 5, [2846, 10138, 25, 25]),
    ("knapsacks", 6, [669, 4080, 25, 25]),
    ("knapsacks", 7, [2959, 10388, 25, 25]),
    ("decimals", 0, [130, 340, 14, 25]),
    ("decimals", 1, [130, 340, 14, 25]),
    ("decimals", 2, [144, 283, 14, 25]),
    ("decimals", 3, [200, 259, 14, 25]),
    ("decimals", 4, [129, 344, 14, 25]),
    ("decimals", 5, [130, 340, 14, 25]),
    ("decimals", 6, [126, 334, 14, 25]),
    ("decimals", 7, [124, 327, 14, 25]),
    ("free", 0, [125, 330, 19, 0]),
    ("free", 1, [2663, 2236, 0, 22]),
    ("free", 2, [147, 273, 19, 0]),
    ("free", 3, [212, 279, 19, 0]),
    ("free", 4, [137, 343, 19, 0]),
    ("free", 5, [125, 325, 19, 0]),
    ("free", 6, [121, 325, 19, 0]),
    ("free", 7, [121, 325, 19, 0]),
];
