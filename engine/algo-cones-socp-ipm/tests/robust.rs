//! Errors, cancellation, and arbitrary data: no panic, and every returned claim is true.
mod common;
use common::*;
use nu_cone_socp_ipm::*;
use std::cell::Cell;

#[test]
fn refused_input() {
    let ok = prob(&[1.0], &[&[-1.0], &[0.0]], &[0.0, 1.0], &[Cone::Soc(2)], &[&[1.0]], &[2.0]);
    let o = Options::default();
    assert!(solve(&ok, &o, &never).is_ok());
    let err = |f: &dyn Fn(&mut Problem)| {
        let mut p = ok.clone();
        f(&mut p);
        solve(&p, &o, &never).unwrap_err()
    };
    assert!(matches!(err(&|p| p.c.push(0.0)), Error::Dimension(_)));
    assert!(matches!(err(&|p| p.h.push(0.0)), Error::Dimension(_)));
    assert!(matches!(err(&|p| p.b.clear()), Error::Dimension(_)));
    for c in [vec![], vec![Cone::Soc(3)], vec![Cone::Soc(0), Cone::Soc(2)], vec![Cone::Rotated(1), Cone::NonNeg(1)], vec![Cone::NonNeg(usize::MAX), Cone::NonNeg(3)]] {
        assert!(matches!(err(&|p| p.cones = c.clone()), Error::BadCone(_)));
    }
    for v in [f64::NAN, f64::INFINITY, f64::NEG_INFINITY] {
        assert_eq!(err(&|p| p.c[0] = v), Error::NotFinite);
        assert_eq!(err(&|p| p.h[1] = v), Error::NotFinite);
        assert_eq!(err(&|p| p.b[0] = v), Error::NotFinite);
        assert_eq!(err(&|p| p.g.values[0] = v), Error::NotFinite);
        assert_eq!(err(&|p| p.a.values[0] = v), Error::NotFinite);
    }
    assert!(matches!(err(&|p| p.g.colptr = vec![0]), Error::BadMatrix(_)));
    assert!(matches!(err(&|p| p.g.colptr = vec![1, 1]), Error::BadMatrix(_)));
    assert!(matches!(err(&|p| p.g.colptr = vec![0, 9]), Error::BadMatrix(_)));
    assert!(matches!(err(&|p| p.g.rowidx[0] = 2), Error::BadMatrix(_)));
    assert!(matches!(err(&|p| p.g = Csc { nrows: 2, ncols: 1, colptr: vec![0, 2], rowidx: vec![1, 1], values: vec![1.0, 1.0] }), Error::BadMatrix(_)));
    assert!(matches!(err(&|p| p.g.nrows = usize::MAX), Error::TooLarge(_)));
    assert!(matches!(err(&|p| p.g.ncols = usize::MAX), Error::TooLarge(_)));
    assert!(matches!(Csc::from_triplets(1, 1, &[(1, 0, 1.0)]), Err(Error::BadMatrix(_))));
    assert!(matches!(Csc::from_triplets(1, usize::MAX, &[]), Err(Error::TooLarge(_))));
    for f in [f64::NAN, 0.0, -1.0, 1.0, 1e-13] {
        assert!(matches!(solve(&ok, &Options { tol: f, ..o.clone() }, &never), Err(Error::BadOption(_))));
    }
    assert!(matches!(solve(&ok, &Options { nearly_tol: 1e-9, ..o.clone() }, &never), Err(Error::BadOption(_))));
    assert!(matches!(solve(&ok, &Options { max_factor_entries: 3, ..o.clone() }, &never), Err(Error::TooLarge(_))));
    let s = solve(&ok, &Options { max_iter: 0, ..o.clone() }, &never).unwrap();
    assert_eq!((s.stop, s.iterations), (Stop::IterationLimit, 0));
    claims(&ok, &s, &o);
}

#[test]
fn row_order_does_not_matter() {
    let mut r = Rng(3);
    let (p, v) = known_pair(&mut r, 8, 20, 2, 0.8);
    let mut q = p.clone();
    for j in 0..8 {
        let c = q.g.colptr[j]..q.g.colptr[j + 1];
        q.g.rowidx[c.clone()].reverse();
        q.g.values[c].reverse();
    }
    assert_value(&run(&p), v, 1e-7);
    assert_value(&run(&q), v, 1e-7);
}

#[test]
fn cancelled_at_every_poll() {
    let mut r = Rng(4);
    let (p, _) = known_pair(&mut r, 30, 80, 5, 0.3);
    let count = Cell::new(0usize);
    let total = {
        solve(&p, &Options::default(), &|| {
            count.set(count.get() + 1);
            false
        })
        .unwrap();
        count.get()
    };
    assert!(total > 5);
    for k in 1..=total {
        count.set(0);
        let r = solve(&p, &Options::default(), &|| {
            count.set(count.get() + 1);
            count.get() >= k
        });
        assert_eq!(r.unwrap_err(), Error::Cancelled);
        assert_eq!(count.get(), k, "no work after a cancellation");
    }
}

#[test]
fn absurd_sizes_allocate_nothing() {
    let z = Csc::zeros(3, usize::MAX);
    let p = Problem { c: vec![], g: z, h: vec![0.0; 3], a: Csc::zeros(0, 0), b: vec![], cones: vec![Cone::NonNeg(3)] };
    assert!(matches!(solve(&p, &Options::default(), &never), Err(Error::TooLarge(_))));
    // 2^29 rows are allowed, but h does not have them
    let p = Problem { g: Csc::zeros(MAX_DIM, 0), ..p };
    assert!(matches!(solve(&p, &Options::default(), &never), Err(Error::Dimension(_))));
}

#[test]
fn dense_problem_and_time_between_polls() {
    // 700 dense columns, 900 rows in two cones: the factor is mostly one dense block
    let mut r = Rng(9);
    let (n, k) = (700, 450);
    let mut t = Vec::with_capacity(2 * k * n);
    for j in 0..n {
        (0..2 * k).for_each(|i| t.push((i, j, r.f())));
    }
    // s = (2, 0, ...) and z = (1, 0, ...) are strictly inside, x = 0
    let mut h = vec![0.0; 2 * k];
    (h[0], h[k]) = (2.0, 2.0);
    let c = (0..n).map(|j| -t[2 * k * j].2 - t[2 * k * j + k].2).collect();
    let p = Problem { c, g: Csc::from_triplets(2 * k, n, &t).unwrap(), h, a: Csc::zeros(0, n), b: vec![], cones: vec![Cone::Soc(k); 2] };
    let (last, worst) = (Cell::new(std::time::Instant::now()), Cell::new(0.0f64));
    let t0 = std::time::Instant::now();
    let s = solve(&p, &Options::default(), &|| {
        worst.set(worst.get().max(last.replace(std::time::Instant::now()).elapsed().as_secs_f64()));
        false
    })
    .unwrap();
    eprintln!("dense: {:?} iterations {} seconds {:.2} longest time between polls {:.3}", s.status, s.iterations, t0.elapsed().as_secs_f64(), worst.get());
    assert_eq!(s.status, Status::Optimal);
    claims(&p, &s, &Options::default());
}

#[test]
fn arbitrary_data() {
    let mut r = Rng(6);
    let mut tally = std::collections::BTreeMap::new();
    for case in 0..6000 {
        let (n, pa) = (r.below(6), r.below(3));
        let mut cones = vec![];
        for _ in 0..r.below(4) {
            cones.push(match r.below(3) {
                0 => Cone::NonNeg(r.below(4)),
                1 => Cone::Soc(1 + r.below(5)),
                _ => Cone::Rotated(2 + r.below(4)),
            });
        }
        let m: usize = cones.iter().map(|c| c.dim()).sum();
        // ranges of the exponents: integers, 1e+-3, 1e+-20, 1e+-300, subnormal numbers
        let e = [0.0, 3.0, 20.0, 300.0, 320.0][case % 5];
        let mut val = || match r.below(5) {
            0 => 0.0,
            1 => (r.below(5) as f64) - 2.0,
            _ if e == 0.0 => (r.below(3) as f64) - 1.0,
            _ => (r.f().signum() * 10f64.powf(e * r.f())).clamp(-1e308, 1e308),
        };
        let mut tg = vec![];
        let mut ta = vec![];
        for j in 0..n {
            (0..m).for_each(|i| tg.push((i, j, val())));
            (0..pa).for_each(|i| ta.push((i, j, val())));
        }
        let p = Problem {
            c: (0..n).map(|_| val()).collect(),
            h: (0..m).map(|_| val()).collect(),
            b: (0..pa).map(|_| val()).collect(),
            g: Csc::from_triplets(m, n, &tg).unwrap(),
            a: Csc::from_triplets(pa, n, &ta).unwrap(),
            cones,
        };
        let s = solve(&p, &Options::default(), &never).unwrap();
        contract(&p, &s);
        if e <= 20.0 {
            claims(&p, &s, &Options::default());
        }
        *tally.entry((case % 5, format!("{:?}", s.status))).or_insert(0) += 1;
    }
    for (k, v) in tally {
        eprintln!("range {} {}: {v}", k.0, k.1);
    }
}

/// Whatever the data, x, s, y and z have the lengths that the status promises and finite entries, a claim comes with
/// finite numbers, and infinite objectives belong to certificates only.
fn contract(p: &Problem, s: &Solution) {
    let primal = !matches!(s.status, Status::PrimalInfeasible | Status::NearlyPrimalInfeasible);
    let dual = !matches!(s.status, Status::DualInfeasible | Status::NearlyDualInfeasible);
    let (n, m, pa) = (p.c.len(), p.h.len(), p.b.len());
    assert_eq!((s.x.len(), s.s.len()), if primal { (n, m) } else { (0, 0) }, "{p:?} {s:?}");
    assert_eq!((s.y.len(), s.z.len()), if dual { (pa, m) } else { (0, 0) }, "{p:?} {s:?}");
    assert!(s.x.iter().chain(&s.s).chain(&s.y).chain(&s.z).all(|v| v.is_finite()), "{p:?} {s:?}");
    if matches!(s.status, Status::Optimal | Status::NearlyOptimal) {
        let v = [s.primal_objective, s.dual_objective, s.gap, s.primal_residual, s.dual_residual];
        assert!(v.iter().all(|v| v.is_finite()), "{p:?} {s:?}");
    }
}

#[test]
fn overflow_gives_no_claim_and_a_usable_point() {
    let go = |p: &Problem| {
        let s = solve(p, &Options::default(), &never).unwrap();
        contract(p, &s);
        s
    };
    // c'x = 1e310 - 1e310 cannot be computed
    let s = go(&prob(&[1e300, -1e300], &[], &[], &[], &[&[1.0, 0.0], &[0.0, 1.0]], &[1e10, 1e10]));
    assert_eq!(s.status, Status::Stalled, "{s:?}");
    // only certificates have finite errors in the iteration
    let s = go(&prob(&[0.0], &[&[-5.880217766333465e223]], &[8.670335113519276e181], &[Cone::NonNeg(1)], &[&[7.724112833678346e-100]], &[-3.061458904263999e277]));
    assert!(s.status != Status::Stalled || s.primal_objective == 0.0, "{s:?}");
    go(&prob(&[1e150, 0.0], &[&[-1e-320, 0.0], &[0.0, -1.0], &[-1.0, 1.0]], &[-1.7e308, 1.0, 2.0], &[Cone::Soc(3)], &[], &[]));
    // the norm of (h, b) overflows: a residual must not be divided by infinity
    let s = go(&prob(&[1.0, 1.0], &[], &[], &[], &[&[1.0, 0.0], &[0.0, 1.0]], &[1.7e308, 1.7e308]));
    assert_eq!(s.status, Status::Stalled, "{s:?}");
}

#[test]
fn extreme_magnitudes_keep_the_contract() {
    let mut r = Rng(17);
    for case in 0..40000 {
        let e = [150.0, 200.0, 300.0, 320.0][case % 4];
        let (n, pa, k) = (1 + r.below(3), r.below(3), r.below(4));
        let cones = match r.below(3) {
            _ if k == 0 => vec![],
            0 => vec![Cone::NonNeg(k)],
            1 => vec![Cone::Soc(k)],
            _ => vec![Cone::Rotated(k + 1)],
        };
        let m: usize = cones.iter().map(|c| c.dim()).sum();
        let mut val = || if r.below(5) == 0 { 0.0 } else { (r.f().signum() * 10f64.powf(e * r.f())).clamp(-1.7e308, 1.7e308) };
        let mut mat = |rows: usize| {
            let t: Vec<_> = (0..rows * n).map(|q| (q / n, q % n, val())).collect();
            Csc::from_triplets(rows, n, &t).unwrap()
        };
        let (g, a) = (mat(m), mat(pa));
        let p = Problem { c: (0..n).map(|_| val()).collect(), g, h: (0..m).map(|_| val()).collect(), a, b: (0..pa).map(|_| val()).collect(), cones };
        contract(&p, &solve(&p, &Options::default(), &never).unwrap());
    }
}
