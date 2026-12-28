//! Infeasible and ill-posed problems, refused input, cancellation, and broken answers the checker must refuse.
mod common;
use common::*;
use nu_cone_sdp_ipm::*;

/// sup -x with [[0, x, 0], [x, y, 0], [0, 0, x + 1]] psd: this side has the value 0, the X side the value 1
fn gap(c: f64, a: f64, b: f64) -> Data {
    data(&[(3, false)], &[-a * b, 0.0], &[(0, 0, 2, 2, c), (1, 0, 0, 1, -a), (1, 0, 2, 2, -a), (2, 0, 1, 1, -1.0)])
}

#[test]
fn a_duality_gap_is_never_optimal() {
    for c in [1e-12, 1e-6, 1e-3, 1.0, 1e3, 1e6, 1e12] {
        for a in [1e-6, 1.0, 1e6] {
            for b in [1e-9, 1e-3, 1.0, 1e9] {
                let s = solved(&gap(c, a, b));
                assert!(matches!(s.status, Status::Stalled | Status::IllPosed | Status::IterationLimit), "{c} {a} {b}: {:?}", s.status);
            }
        }
    }
    // the two sides changed over: min X33, X11 = 0, X33 + 2 X12 = 1 has the value 1, its dual 0
    for t in [1.0, 1e-4, 1e4] {
        let s = solved(&data(&[(3, false)], &[0.0, t], &[(0, 0, 2, 2, 1.0), (1, 0, 0, 0, 1.0), (2, 0, 2, 2, 1.0), (2, 0, 0, 1, 1.0)]));
        assert!(matches!(s.status, Status::Stalled | Status::IllPosed | Status::IterationLimit), "{:?}", s.status);
    }
}

#[test]
fn infeasible_problems() {
    // trace X = -1
    let d = data(&[(2, false)], &[-1.0], &[(0, 0, 0, 0, 1.0), (1, 0, 0, 0, 1.0), (1, 0, 1, 1, 1.0)]);
    let s = solved(&d);
    assert!(matches!(s.certificate, Some(Certificate::Primal { proved: true, .. })));
    // X11 = -1: the certificate is singular
    let s = solved(&data(&[(2, false)], &[-1.0], &[(0, 0, 0, 0, 1.0), (1, 0, 0, 0, 1.0)]));
    assert_eq!(s.status, Status::PrimalInfeasible);
    // min -X11 with X22 = 1
    let s = solved(&data(&[(2, false)], &[1.0], &[(0, 0, 0, 0, -1.0), (1, 0, 1, 1, 1.0)]));
    assert_eq!(s.status, Status::DualInfeasible);
    // weakly infeasible on either side: no certificate exists, and nothing may be claimed as optimal
    let s = solved(&data(&[(2, false)], &[0.0, 1.0], &[(0, 0, 1, 1, 1.0), (1, 0, 0, 0, 1.0), (2, 0, 0, 1, 0.5)]));
    assert_ne!(s.status, Status::Optimal);
    let s = solved(&data(&[(2, false)], &[-1.0], &[(0, 0, 0, 1, 1.0), (1, 0, 0, 0, -1.0)]));
    assert_ne!(s.status, Status::Optimal);
}

#[test]
fn random_infeasible_problems() {
    let mut r = Rng(11);
    for round in 0..40 {
        let (n, m) = (2 + r.below(8), 2 + r.below(4));
        let mut items: Vec<Item> = Vec::new();
        let mut last = vec![vec![0.0; n]; n];
        // A_m = -G G' - I / 10 - sum of the others: y = (1, .., 1) gives -sum y_i A_i > 0
        let g: Vec<Vec<f64>> = (0..n).map(|_| (0..n).map(|_| r.unit()).collect()).collect();
        for k in 1..=m {
            for j in 0..n {
                for i in 0..=j {
                    let v = if k < m { r.unit() } else { -(0..n).map(|l| g[i][l] * g[j][l]).sum::<f64>() - if i == j { 0.1 } else { 0.0 } - last[i][j] };
                    if k < m { last[i][j] += v }
                    items.push((k, 0, i, j, v));
                }
            }
        }
        for j in 0..n {
            items.push((0, 0, j, j, r.unit() + if round % 2 == 0 { 0.0 } else { 3.0 }));
        }
        let mut b: Vec<f64> = (0..m).map(|_| r.unit()).collect();
        b[m - 1] = 1.0 - b[..m - 1].iter().sum::<f64>();
        let s = solved(&data(&[(n, false)], &b, &items));
        assert!(matches!(s.certificate, Some(Certificate::Primal { proved: true, .. })), "round {round}: {:?}", s.status);
    }
}

#[test]
fn refused_input() {
    let e = |mat, block, row, col, value| Entry { mat, block, row, col, value };
    let new = |b: &[f64], l: &[Entry]| Problem::new(&[Block::Dense(2), Block::Diag(2)], b, l).map(|_| ());
    assert_eq!(new(&[], &[]), Err(Error::Empty));
    assert_eq!(Problem::new(&[], &[1.0], &[]).map(|_| ()), Err(Error::Empty));
    assert_eq!(Problem::new(&[Block::Dense(0)], &[1.0], &[]).map(|_| ()), Err(Error::Empty));
    assert_eq!(new(&[f64::NAN], &[]), Err(Error::NotFinite { mat: 1 }));
    assert_eq!(new(&[1.0], &[e(0, 0, 0, 0, f64::INFINITY)]), Err(Error::NotFinite { mat: 0 }));
    assert_eq!(new(&[1.0], &[e(1, 0, 0, 0, 1e101)]), Err(Error::OutOfRange { mat: 1 }));
    assert_eq!(new(&[1e-101], &[]), Err(Error::OutOfRange { mat: 1 }));
    for bad in [e(2, 0, 0, 0, 1.0), e(1, 2, 0, 0, 1.0), e(1, 0, 2, 0, 1.0), e(1, 1, 0, 1, 1.0), e(usize::MAX, 0, 0, 0, 1.0)] {
        assert_eq!(new(&[1.0], &[bad]), Err(Error::BadIndex { entry: 0 }));
    }
    assert_eq!(new(&[1.0], &[e(1, 0, 0, 1, 1.0), e(1, 0, 1, 0, 1.5)]), Err(Error::Unsymmetric { mat: 1, block: 0, row: 0, col: 1 }));
    assert_eq!(new(&[1.0], &[e(1, 0, 0, 1, 1.0), e(1, 0, 0, 1, 1.0)]), Err(Error::Duplicate { mat: 1, block: 0, row: 0, col: 1 }));
    assert_eq!(new(&[1.0], &[e(1, 0, 0, 1, 1.0), e(1, 0, 1, 0, 1.0)]), Ok(()));

    let go = |b: &[f64], l: &[Entry], o: Options| solve(&Problem::new(&[Block::Dense(2), Block::Diag(2)], b, l).unwrap(), &o, &|| false).map(|s| s.status);
    let two = [e(1, 0, 0, 0, 1.0), e(2, 0, 0, 0, 1.0), e(2, 1, 0, 0, 1e-12)];
    assert!(matches!(go(&[1.0, 1.0], &two, Options::default()), Err(Error::Dependent { index: 2, .. })));
    assert_eq!(go(&[1.0, 1.0], &two[..1], Options::default()), Err(Error::Dependent { index: 2, distance: 0.0 }));
    assert!(matches!(go(&[1.0], &two[..1], Options { memory_cap: 1000, ..Options::default() }), Err(Error::Memory { cap: 1000, .. })));
    for tolerance in [0.0, 1.0, f64::NAN, -1.0] {
        assert!(matches!(go(&[1.0], &two[..1], Options { tolerance, ..Options::default() }), Err(Error::BadArgument(_))));
    }
    // sizes that overflow
    for b in [Block::Dense(usize::MAX), Block::Diag(usize::MAX), Block::Dense(1 << 32), Block::Dense(100_000)] {
        let p = Problem::new(&[b, Block::Dense(3)], &[1.0], &[e(1, 0, 0, 0, 1.0)]).unwrap();
        let refused = |e: &Error| matches!(e, Error::Memory { .. } | Error::OutOfMemory);
        assert!(solve(&p, &Options::default(), &|| false).is_err_and(|e| refused(&e)), "{b:?}");
        // (100000 x 100000 is only large: a system may have the memory)
        if b.size() > 100_000 {
            assert!(lower_bound(&p, &[1.0], &[1.0, 1.0], &|| false).is_err_and(|e| refused(&e)), "{b:?}");
        }
    }
    let p = Problem::new(&[Block::Dense(2)], &[1.0], &[e(1, 0, 0, 0, 1.0)]).unwrap();
    for (y, t) in [(vec![], vec![1.0]), (vec![f64::NAN], vec![1.0]), (vec![1.0], vec![]), (vec![1.0], vec![-1.0]), (vec![1.0], vec![f64::NAN])] {
        assert!(matches!(lower_bound(&p, &y, &t, &|| false), Err(Error::BadArgument(_))));
    }
}

#[test]
fn cancellation() {
    use std::cell::Cell;
    let n = 12;
    let mut it: Vec<Item> = (0..n).flat_map(|j| (0..=j).map(move |i| (0, 0, i, j, ((i * j + i) as f64).sin()))).collect();
    it.extend((0..n).map(|i| (i + 1, 0, i, i, 1.0)));
    let p = problem(&data(&[(n, false)], &vec![1.0; n], &it));
    let calls = Cell::new(0u64);
    let run = |limit: u64| {
        calls.set(0);
        solve(&p, &Options::default(), &|| {
            calls.set(calls.get() + 1);
            calls.get() > limit
        })
    };
    run(u64::MAX).unwrap();
    let all = calls.get();
    for k in 0..all {
        assert_eq!(run(k).map(|s| s.status), Err(Error::Cancelled), "after {k} of {all}");
        assert_eq!(calls.get(), k + 1);
    }
}

#[test]
fn iteration_limits() {
    let d = data(&[(2, false)], &[1.0], &[(0, 0, 0, 1, 1.0), (1, 0, 0, 0, 1.0), (1, 0, 1, 1, 1.0)]);
    for max_iterations in 0..5 {
        let s = solve(&problem(&d), &Options { max_iterations, ..Options::default() }, &|| false).unwrap();
        assert_eq!((s.status, s.iterations), (Status::IterationLimit, max_iterations));
    }
}

#[test]
fn the_checker_refuses_broken_answers() {
    // least eigenvalue of [[2, 1], [1, 2]]
    let d = data(&[(2, false)], &[1.0], &[(0, 0, 0, 0, 2.0), (0, 0, 0, 1, 1.0), (0, 0, 1, 1, 2.0), (1, 0, 0, 0, 1.0), (1, 0, 1, 1, 1.0)]);
    let s = solved(&d);
    let ok = |x: &[Vec<f64>], y: &[f64], z: &[Vec<f64>]| d.check_optimal(x, y, z, 1e-8).is_ok();
    assert!(ok(&s.x, &s.y, &s.s));
    // y too large by 1e-4: S = C - y I gets the eigenvalue -1e-4
    let y = [1.0 + 1e-4];
    let z = vec![vec![2.0 - y[0], 1.0, 1.0, 2.0 - y[0]]];
    assert!(!ok(&s.x, &y, &z));
    assert!(!ok(&s.x, &y, &s.s));
    let e = d.check_optimal(&[vec![0.5, -0.5, -0.5, 0.5]], &y, &z, 1.0).unwrap_err();
    assert!(e.contains("least eigenvalue of S"), "{e}");
    // X off by a little, unsymmetric X, a wrong shape, X = I / 2 (feasible, not optimal)
    let mut x = s.x.clone();
    x[0][0] += 1e-6;
    assert!(!ok(&x, &s.y, &s.s));
    let mut x = s.x.clone();
    x[0][1] += 1e-12;
    assert!(!ok(&x, &s.y, &s.s));
    assert!(!ok(&[vec![1.0]], &s.y, &s.s));
    assert!(!ok(&[vec![0.5, 0.0, 0.0, 0.5]], &s.y, &s.s));
    assert!(!ok(&s.x, &[f64::NAN], &s.s));
    // a bound above the value 1 of a feasible point
    assert!(d.check_bound(1.0 + 1e-9, 1.0).is_err());
    assert!(d.check_bound(f64::NAN, 1.0).is_err());
    // false certificates
    assert!(d.check_primal_infeasible(&[1.0], 1e-8).is_err());
    assert!(d.check_dual_infeasible(&[vec![0.5, -0.5, -0.5, 0.5]], 1e-8).is_err());
}
