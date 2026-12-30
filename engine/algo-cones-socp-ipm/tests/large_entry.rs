//! One large entry of h, b or c must not loosen the limits of the other rows and columns.
mod common;
use common::*;
use nu_cone_socp_ipm::*;

const LARGE: [f64; 7] = [1e6, 1e7, 1e8, 3e8, 1e9, 1e10, 1e12];

/// No `Optimal` with a wrong value; `NearlyOptimal` only within 1e-3.
fn value(p: &Problem, v: f64, what: &str) -> Status {
    let s = run(p);
    let e = (s.primal_objective - v).abs() / (1.0 + v.abs());
    match s.status {
        Status::Optimal => assert!(e < 1e-6, "{what}: {} for {v}", s.primal_objective),
        Status::NearlyOptimal => assert!(e < 1e-3, "{what}: {} for {v}", s.primal_objective),
        Status::Stalled => {}
        _ => panic!("{what}: {s:?}"),
    }
    s.status
}

fn never_optimal(p: &Problem, what: &str) -> Status {
    let s = run(p);
    assert!(!matches!(s.status, Status::Optimal | Status::NearlyOptimal), "{what}: {s:?}");
    s.status
}

#[test]
fn large_bound() {
    for u in LARGE {
        // min x2 with 2 x1 - x2 <= 2, 0 <= x <= u: value 0
        let g: [&[f64]; 5] = [&[2.0, -1.0], &[1.0, 0.0], &[0.0, 1.0], &[-1.0, 0.0], &[0.0, -1.0]];
        let a = value(&prob(&[0.0, 1.0], &g, &[2.0, u, u, 0.0, 0.0], &[Cone::NonNeg(5)], &[], &[]), 0.0, "value 0");
        // 2x >= 1, 3x <= 1, 0 <= x <= u: infeasible
        let b = never_optimal(&prob(&[-2.0], &[&[-2.0], &[3.0], &[1.0], &[-1.0]], &[-1.0, 1.0, u, 0.0], &[Cone::NonNeg(4)], &[], &[]), "infeasible");
        // two unit discs with centres 3 apart, x <= u: infeasible
        let g: [&[f64]; 8] = [&[0.0, 0.0], &[-1.0, 0.0], &[0.0, -1.0], &[0.0, 0.0], &[-1.0, 0.0], &[0.0, -1.0], &[1.0, 0.0], &[0.0, 1.0]];
        let cones = [Cone::Soc(3), Cone::Soc(3), Cone::NonNeg(2)];
        let c = never_optimal(&prob(&[1.0, 1.0], &g, &[1.0, 0.0, 0.0, 1.0, -3.0, 0.0, u, u], &cones, &[], &[]), "discs");
        // the large entry in b: x1 = u, x2 = 1 and x2 <= 0
        let d = never_optimal(&prob(&[0.0, 1.0], &[&[0.0, 1.0]], &[0.0], &[Cone::NonNeg(1)], &[&[1.0, 0.0], &[0.0, 1.0]], &[u, 1.0]), "equations");
        // inside one cone: min x with 2 x (u + 0 x) >= 1, value 1 / (2u)
        let e = value(&prob(&[1.0], &[&[-1.0], &[0.0], &[0.0]], &[0.0, u, 1.0], &[Cone::Rotated(3)], &[], &[]), 0.5 / u, "rotated");
        if u <= 1e8 {
            // with refinement ended after the first correction that did not halve the residual, these were `Stalled`
            assert_eq!((a, b), (Status::Optimal, Status::PrimalInfeasible), "{u}");
        }
        eprintln!("bound {u:e}: {a:?} {b:?} {c:?} {d:?} {e:?}");
    }
}

#[test]
fn large_cost() {
    for u in LARGE {
        // the duals of the first two problems above, as minimisation over z >= 0 with equations
        let eye: Vec<Vec<f64>> = (0..5).map(|i| (0..5).map(|j| if i == j { -1.0 } else { 0.0 }).collect()).collect();
        let eye: Vec<&[f64]> = eye.iter().map(|r| &r[..]).collect();
        let rows: [&[f64]; 2] = [&[2.0, 1.0, 0.0, -1.0, 0.0], &[-1.0, 0.0, 1.0, 0.0, -1.0]];
        let a = value(&prob(&[2.0, u, u, 0.0, 0.0], &eye, &[0.0; 5], &[Cone::NonNeg(5)], &rows, &[0.0, -1.0]), 0.0, "dual value 0");
        let i4: [&[f64]; 4] = [&[-1.0, 0.0, 0.0, 0.0], &[0.0, -1.0, 0.0, 0.0], &[0.0, 0.0, -1.0, 0.0], &[0.0, 0.0, 0.0, -1.0]];
        let b = never_optimal(&prob(&[-1.0, 1.0, u, 0.0], &i4, &[0.0; 4], &[Cone::NonNeg(4)], &[&[-2.0, 3.0, 1.0, -1.0]], &[2.0]), "unbounded");
        eprintln!("cost {u:e}: {a:?} {b:?}");
    }
}

/// Random integer programs 0 <= x <= u with a planted certificate z >= 0, G'z = 0, h'z < 0.
#[test]
fn infeasible_programs_with_large_bounds() {
    let mut r = Rng(31);
    let mut tally = std::collections::BTreeMap::new();
    for case in 0..2100 {
        let u = LARGE[case % 7];
        let (n, k) = (1 + r.below(4), 1 + r.below(3));
        let mut rows: Vec<Vec<f64>> = (0..k).map(|_| (0..n).map(|_| r.below(7) as f64 - 3.0).collect()).collect();
        let mut h: Vec<f64> = (0..k).map(|_| r.below(7) as f64 - 3.0).collect();
        // minus the sum of the rows, with a right-hand side one too small
        rows.push((0..n).map(|j| -rows.iter().map(|g| g[j]).sum::<f64>()).collect());
        h.push(-h.iter().sum::<f64>() - 1.0);
        for j in 0..n {
            for (s, b) in [(1.0, u), (-1.0, 0.0)] {
                rows.push((0..n).map(|i| if i == j { s } else { 0.0 }).collect());
                h.push(b);
            }
        }
        let c: Vec<f64> = (0..n).map(|_| r.below(7) as f64 - 3.0).collect();
        let g: Vec<&[f64]> = rows.iter().map(|v| &v[..]).collect();
        let s = never_optimal(&prob(&c, &g, &h, &[Cone::NonNeg(h.len())], &[], &[]), "planted");
        *tally.entry((case % 7, format!("{s:?}"))).or_insert(0) += 1;
    }
    for ((i, s), v) in tally {
        eprintln!("planted, bound {:e} {s}: {v}", LARGE[i]);
    }
}

/// Cone programs with a known optimal value, to which bounds -u <= x <= u are added that are not active.
#[test]
fn cone_programs_with_large_bounds() {
    let mut r = Rng(32);
    let mut tally = std::collections::BTreeMap::new();
    for case in 0..1400 {
        let u = LARGE[case % 7];
        let n = 2 + r.below(8);
        let (mut p, v) = known_pair(&mut r, n, 2 * n, 1, 0.8);
        let mut t = vec![];
        for j in 0..n {
            t.extend((p.g.colptr[j]..p.g.colptr[j + 1]).map(|q| (p.g.rowidx[q], j, p.g.values[q])));
            t.extend([(2 * n + 2 * j, j, 1.0), (2 * n + 2 * j + 1, j, -1.0)]);
        }
        p.g = Csc::from_triplets(4 * n, n, &t).unwrap();
        p.h.extend(vec![u; 2 * n]);
        p.cones.push(Cone::NonNeg(2 * n));
        let s = value(&p, v, "bounded cone program");
        *tally.entry((case % 7, format!("{s:?}"))).or_insert(0) += 1;
    }
    for ((i, s), v) in tally {
        eprintln!("cone programs, bound {:e} {s}: {v}", LARGE[i]);
    }
}
