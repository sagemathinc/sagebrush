//! Infeasible, unattained, weakly infeasible, empty, rank deficient and badly scaled problems.
mod common;
use common::*;
use nu_cone_socp_ipm::*;

fn is_primal_inf(p: &Problem) {
    let s = run(p);
    assert_eq!(s.status, Status::PrimalInfeasible, "{s:?}");
}
fn is_dual_inf(p: &Problem) {
    let s = run(p);
    assert_eq!(s.status, Status::DualInfeasible, "{s:?}");
}

#[test]
fn infeasible() {
    // t <= -1, (t, u) in Q_2
    is_primal_inf(&prob(&[1.0, 0.0], &[&[1.0, 0.0], &[-1.0, 0.0], &[0.0, -1.0]], &[-1.0, 0.0, 0.0], &[Cone::NonNeg(1), Cone::Soc(2)], &[], &[]));
    // x >= 1, x <= 0
    is_primal_inf(&prob(&[0.0], &[&[-1.0], &[1.0]], &[-1.0, 0.0], &[Cone::NonNeg(2)], &[], &[]));
    // two circles of radius 1 with centres 3 apart
    let g: [&[f64]; 6] = [&[0.0, 0.0], &[-1.0, 0.0], &[0.0, -1.0], &[0.0, 0.0], &[-1.0, 0.0], &[0.0, -1.0]];
    is_primal_inf(&prob(&[1.0, 1.0], &g, &[1.0, 0.0, 0.0, 1.0, -3.0, 0.0], &[Cone::Soc(3); 2], &[], &[]));
    // min x, x <= 0
    is_dual_inf(&prob(&[1.0], &[&[1.0]], &[0.0], &[Cone::NonNeg(1)], &[], &[]));
    // max t with (t, u) in Q_3
    is_dual_inf(&prob(&[-1.0, 0.0, 0.0], &[&[-1.0, 0.0, 0.0], &[0.0, -1.0, 0.0], &[0.0, 0.0, -1.0]], &[0.0; 3], &[Cone::Soc(3)], &[], &[]));
    // neither: min -x1 with x2 >= 1, x2 <= 0, x1 >= 0
    let s = run(&prob(&[-1.0, 0.0], &[&[0.0, -1.0], &[0.0, 1.0], &[-1.0, 0.0]], &[-1.0, 0.0, 0.0], &[Cone::NonNeg(3)], &[], &[]));
    assert!(matches!(s.status, Status::PrimalInfeasible | Status::DualInfeasible));
}

#[test]
fn equations_only_and_empty() {
    // no cone at all
    let s = run(&prob(&[1.0, 2.0], &[], &[], &[], &[&[1.0, 2.0]], &[3.0]));
    assert_value(&s, 3.0, 1e-8);
    is_dual_inf(&prob(&[1.0, 0.0], &[], &[], &[], &[&[1.0, 2.0]], &[3.0]));
    // redundant rows, consistent and inconsistent
    let s = run(&prob(&[1.0, 2.0], &[], &[], &[], &[&[1.0, 2.0], &[2.0, 4.0], &[0.0, 0.0]], &[3.0, 6.0, 0.0]));
    assert_value(&s, 3.0, 1e-8);
    is_primal_inf(&prob(&[1.0, 2.0], &[], &[], &[], &[&[1.0, 2.0], &[2.0, 4.0]], &[3.0, 7.0]));
    is_primal_inf(&prob(&[1.0], &[], &[], &[], &[&[0.0]], &[1.0]));
    // no variables: 0 in h - K or not
    let s = run(&prob(&[], &[&[], &[]], &[1.0, 0.5], &[Cone::Soc(2)], &[], &[]));
    assert_value(&s, 0.0, 1e-8);
    is_primal_inf(&prob(&[], &[&[], &[]], &[1.0, 1.5], &[Cone::Soc(2)], &[], &[]));
    // nothing at all, and only zeros
    assert_value(&run(&prob(&[], &[], &[], &[], &[], &[])), 0.0, 1e-8);
    assert_value(&run(&prob(&[0.0], &[&[0.0]], &[0.0], &[Cone::NonNeg(1)], &[], &[])), 0.0, 1e-8);
    assert_value(&run(&prob(&[0.0], &[], &[], &[Cone::NonNeg(0)], &[], &[])), 0.0, 1e-8);
    is_dual_inf(&prob(&[1.0], &[], &[], &[], &[], &[]));
    // a column of zeros in a problem with a value
    let s = run(&prob(&[1.0, 0.0], &[&[-1.0, 0.0]], &[-2.0], &[Cone::NonNeg(1)], &[], &[]));
    assert_value(&s, 2.0, 1e-8);
}

#[test]
fn redundant_rows_in_a_cone_problem() {
    let mut r = Rng(5);
    for _ in 0..200 {
        let n = 3 + r.below(12);
        let (mut p, v) = known_pair(&mut r, n, 2 * n, 2, 0.7);
        // every row of A three times, once with a factor
        let mut t = vec![];
        for j in 0..n {
            for q in p.a.colptr[j]..p.a.colptr[j + 1] {
                let (i, x) = (p.a.rowidx[q], p.a.values[q]);
                t.extend([(i, j, x), (2 + i, j, x), (4 + i, j, -4.0 * x)]);
            }
        }
        p.a = Csc::from_triplets(6, n, &t).unwrap();
        p.b = [&p.b[..], &p.b[..], &p.b.iter().map(|x| -4.0 * x).collect::<Vec<_>>()[..]].concat();
        let s = run(&p);
        assert!((s.primal_objective - v).abs() <= 1e-6 * (1.0 + v.abs()), "{:?} {} {v}", s.status, s.primal_objective);
        assert!(matches!(s.status, Status::Optimal | Status::NearlyOptimal), "{:?}", s.status);
        // a contradiction with one of them
        p.b[2] += 1.0;
        let s = run(&p);
        if p.a.rowidx.contains(&0) {
            assert_eq!(s.status, Status::PrimalInfeasible, "{s:?}");
        }
    }
}

#[test]
fn no_attained_optimum_and_weak_infeasibility() {
    // min u with 2uv >= 1: infimum 0, not attained. Any status, but the numbers are checked by `run`.
    let s = run(&prob(&[1.0, 0.0], &[&[-1.0, 0.0], &[0.0, -1.0], &[0.0, 0.0]], &[0.0, 0.0, 1.0], &[Cone::Rotated(3)], &[], &[]));
    eprintln!("unattained: {:?} {} {} gap {} residuals {} {}", s.status, s.primal_objective, s.dual_objective, s.gap, s.primal_residual, s.dual_residual);
    if s.status == Status::Optimal {
        assert!(s.primal_objective.abs() < 1e-7);
    }
    // (t, t, 1) in Q_3: no feasible point, distance 0
    let s = run(&prob(&[0.0], &[&[-1.0], &[-1.0], &[0.0]], &[0.0, 0.0, 1.0], &[Cone::Soc(3)], &[], &[]));
    eprintln!("weakly infeasible: {:?} residuals {} {} |z| {:?} x {:?}", s.status, s.primal_residual, s.dual_residual, s.z, s.x);
    // a gap of 1: min x2 with (x1, x1, x2) in Q_3 forces x2 = 0; and x2 >= -1. The dual value is -1.
    let g: [&[f64]; 4] = [&[-1.0, 0.0], &[-1.0, 0.0], &[0.0, -1.0], &[0.0, -1.0]];
    let s = run(&prob(&[0.0, 1.0], &g, &[0.0, 0.0, 0.0, 1.0], &[Cone::Soc(3), Cone::NonNeg(1)], &[], &[]));
    eprintln!("duality gap 1: {:?} {} {} x {:?}", s.status, s.primal_objective, s.dual_objective, s.x);
}

#[test]
fn far_away_solutions_are_not_infeasible() {
    // the certificate z = 1e-9 of "x >= 1e9" has a residual of 1e-9 and must not be believed
    for e in [6, 8, 9, 12, 15, 30] {
        let v = 10f64.powi(e);
        let s = run(&prob(&[1.0], &[&[-1.0]], &[-v], &[Cone::NonNeg(1)], &[], &[]));
        assert_value(&s, v, 1e-8);
        // together with a cone of ordinary size
        let s = run(&prob(&[1.0, 1.0], &[&[-1.0, 0.0], &[0.0, -1.0], &[0.0, 0.0]], &[-v, 0.0, 1.0], &[Cone::NonNeg(1), Cone::Soc(2)], &[], &[]));
        assert!(matches!(s.status, Status::Optimal | Status::NearlyOptimal | Status::Stalled), "{s:?}");
    }
}

#[test]
fn scaled_data() {
    // rows, columns, cost and right-hand side multiplied by powers of ten
    let mut r = Rng(11);
    let mut other = 0;
    for i in 0..300 {
        let n = 2 + r.below(10);
        let (mut p, v) = known_pair(&mut r, n, 2 * n + 2, 1, 0.8);
        let top = [2, 4, 8][i % 3] as f64;
        let col: Vec<f64> = (0..n).map(|_| 10f64.powf(top * r.f())).collect();
        for j in 0..n {
            for m in [&mut p.g, &mut p.a] {
                for q in m.colptr[j]..m.colptr[j + 1] {
                    m.values[q] *= col[j];
                }
            }
            p.c[j] *= col[j];
        }
        let s = run(&p);
        match s.status {
            Status::Optimal | Status::NearlyOptimal => {
                assert!((s.primal_objective - v).abs() <= 1e-3 * (1.0 + v.abs()), "{i} {:?} {} {v}", s.status, s.primal_objective);
                other += usize::from(s.status == Status::NearlyOptimal);
            }
            Status::Stalled => other += 1,
            _ => panic!("{i} {s:?}"),
        }
    }
    eprintln!("columns scaled: {other} of 300 not Optimal");
    assert!(other < 60, "{other}");
}
