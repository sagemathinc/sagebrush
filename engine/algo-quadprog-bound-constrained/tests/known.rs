//! Small problems with answers known by hand, and every corner of the input.
mod common;
use common::*;
use qp_box::*;
use std::cell::Cell;

fn std_opt() -> Options<'static> {
    Options::default()
}

#[test]
fn diagonal_is_clipping() {
    let mut rng = Rng(1);
    for n in [1, 2, 7, 100, 5000] {
        let h: Vec<f64> = (0..n).map(|_| 10f64.powi(rng.int(6) as i32) * (1.0 + rng.unit())).collect();
        let g: Vec<f64> = h.iter().map(|h| h * (4.0 * rng.unit() - 2.0)).collect();
        let l: Vec<f64> = (0..n).map(|_| -rng.unit()).collect();
        let u: Vec<f64> = l.iter().map(|l| l + 2.0 * rng.unit()).collect();
        let s = solved(&diagonal(&h, &g, &l, &u), None, &std_opt());
        assert_eq!(s.status, Status::Optimal);
        assert_eq!(s.convexity, Convexity::Proved);
        for j in 0..n {
            let e = (-g[j] / h[j]).max(l[j]).min(u[j]);
            assert!((s.x[j] - e).abs() <= 1e-9, "{n} {j}: {} {e}", s.x[j]);
        }
    }
    // H = I is the projection of -g
    let s = solved(&diagonal(&[1.0; 3], &[-5.0, 0.25, 9.0], &[0.0, -1.0, -2.0], &[1.0; 3]), None, &std_opt());
    assert_eq!(s.x, [1.0, -0.25, -2.0]);
}

#[test]
fn nothing_to_do() {
    let s = solved(&dense(&[], &[], &[], &[]), None, &std_opt());
    assert_eq!((s.status, s.objective, s.gap), (Status::Optimal, 0.0, 0.0));
    // all fixed
    let s = solved(&dense(&[&[2.0, 1.0], &[1.0, 2.0]], &[1e9, -7.0], &[3.0, -4.0], &[3.0, -4.0]), Some(&[8.0, 8.0]), &std_opt());
    assert_eq!((s.status, &s.x[..], s.gap), (Status::Optimal, &[3.0, -4.0][..], 0.0));
    // H = 0 and g = 0
    let s = solved(&diagonal(&[0.0; 2], &[0.0; 2], &[-INF, 1.0], &[INF; 2]), Some(&[5.0, 0.0]), &std_opt());
    assert_eq!((s.status, &s.x[..], s.gap), (Status::Optimal, &[5.0, 1.0][..], 0.0));
}

#[test]
fn without_curvature() {
    // H = 0: each variable goes to the bound its cost points to
    let s = solved(&diagonal(&[0.0; 3], &[1.0, -1e-5, 0.0], &[-3.0; 3], &[1e6, 1e12, 4.0]), None, &std_opt());
    assert_eq!((s.status, &s.x[..], s.gap), (Status::Optimal, &[-3.0, 1e12, 0.0][..], 0.0));
    // a bound that is finite but far away is a bound; without it there is a ray
    let far = |u: f64| dense(&[&[1.0, -1.0], &[-1.0, 1.0]], &[-1.0, 0.0], &[0.0; 2], &[INF, u]);
    for u in [1e3, 1e8, 1e15] {
        let s = solved(&far(u), None, &std_opt());
        assert_ne!(s.status, Status::Unbounded);
        assert_eq!(s.status, Status::Optimal, "{s:?}");
        assert!((s.x[1] - u).abs() <= 1.0 && (s.objective / -(u + 0.5) - 1.0).abs() < 1e-6, "{s:?}");
    }
    let s = solved(&far(INF), None, &std_opt());
    assert_eq!(s.status, Status::Unbounded);
    let r = s.ray.unwrap();
    assert!(r.d == [1.0, 1.0] && r.curvature == 0.0 && r.defect == 0.0);
    // the same through the other side of the box
    let s = solved(&dense(&[&[1.0, 1.0], &[1.0, 1.0]], &[0.0, 1.0], &[0.0, -INF], &[INF, 0.0]), None, &std_opt());
    assert_eq!(s.ray.unwrap().d, [1.0, -1.0]);
    // one variable without curvature: a half line
    let s = solved(&diagonal(&[1.0, 0.0], &[1.0, -1.0], &[-1.0; 2], &[INF; 2]), None, &std_opt());
    assert_eq!((s.status, s.ray.unwrap().d), (Status::Unbounded, vec![0.0, 1.0]));
}

#[test]
fn nearly_unbounded() {
    // (0.1, 0.3) (0.1, 0.3)' rounded: the direction (3, -1) has a curvature of the size of rounding
    let d = dense(&[&[0.1 * 0.1, 0.1 * 0.3], &[0.1 * 0.3, 0.3 * 0.3]], &[-1.0, 0.0], &[-INF; 2], &[INF; 2]);
    let s = solved(&d, None, &std_opt());
    assert!(matches!(s.status, Status::NearlyUnbounded | Status::Unbounded), "{s:?}");
}

#[test]
fn indefinite() {
    let o = std_opt();
    // the start is the greatest point: the search for negative curvature leaves it
    let s = solved(&diagonal(&[-1.0; 4], &[0.0; 4], &[-1.0; 4], &[1.0; 4]), None, &o);
    assert_eq!((s.status, s.objective), (Status::KktPoint, -2.0));
    // a saddle that no diagonal entry shows
    let d = dense(&[&[1.0, 2.0], &[2.0, 1.0]], &[0.0; 2], &[-1.0; 2], &[1.0; 2]);
    let s = solved(&d, None, &o);
    assert_eq!((s.status, s.objective), (Status::KktPoint, -1.0));
    assert_eq!(s.gap, INF);
    // a promise of convexity is overridden
    let s = solved(&diagonal(&[-1.0, 1.0], &[0.5, 0.0], &[-1.0; 2], &[1.0; 2]), None, &Options { curvature: Some(0.0), ..o });
    assert!(s.status == Status::KktPoint && matches!(s.convexity, Convexity::Negative { .. }));
    // a ray of negative curvature, also where the start has no slope; the bound on the other side doesn't matter
    for (l, u) in [(0.0, INF), (-INF, 0.0), (-INF, INF)] {
        let s = solved(&diagonal(&[1.0, -1e-3], &[0.0; 2], &[0.0, l], &[1.0, u]), None, &o);
        assert_eq!(s.status, Status::Unbounded);
        assert!(s.ray.unwrap().curvature < 0.0);
    }
    let s = solved(&diagonal(&[1.0, -1e-3], &[0.0; 2], &[0.0, -1e15], &[1.0, 1e15]), None, &o);
    assert_eq!((s.status, s.x[1].abs()), (Status::KktPoint, 1e15));
    // H_jj = 0 next to an entry
    let s = solved(&dense(&[&[0.0, 1.0], &[1.0, 5.0]], &[0.0; 2], &[-INF; 2], &[INF; 2]), None, &o);
    assert_eq!(s.status, Status::Unbounded);
}

#[test]
fn what_converged_means() {
    // H nearly singular: the projected gradient is small far from the best point (-1e4, value -5e-5), and that is said
    let d = |c: f64| diagonal(&[1.0, 1e-10], &[1.0, 1e-6], &[-INF, -c], &[INF, c]);
    let o = Options { tol: 1e-5, ..std_opt() };
    let s = solved(&d(1e8), None, &o);
    assert!(s.status == Status::Optimal && s.gap < 1e-7, "{s:?}");
    // without a bound for the value it is only Converged, whatever tol says
    let h = csc(&dense(&[&[2.0, 1.0, 1.0], &[1.0, 2.0, 1.0], &[1.0, 1.0, 2.0]], &[], &[], &[]).h, false);
    let (g, l, u) = ([1.0, 0.5, -3.0], [-1.0; 3], [4.0; 3]);
    let p = Problem { h: Hessian::Sparse(&h), g: &g, l: &l, u: &u, x0: None };
    let s = solve(&p, &std_opt()).unwrap();
    assert!(s.status == Status::Converged || s.convexity == Convexity::Proved);
    let h2 = csc(&dense(&[&[2.0, 1.5, 1.5], &[1.5, 2.0, 1.5], &[1.5, 1.5, 2.0]], &[], &[], &[]).h, false);
    let p = Problem { h: Hessian::Sparse(&h2), ..p };
    let s = solve(&p, &std_opt()).unwrap();
    assert_eq!((s.status, s.gap, &s.convexity), (Status::Converged, INF, &Convexity::Unknown));
    let s = solve(&p, &Options { curvature: Some(0.5), ..std_opt() }).unwrap();
    assert_eq!((s.status, &s.convexity), (Status::Optimal, &Convexity::Promised));
    // the example of SPEC.md: the gradient test passes at (-1/2, -1/2), 1000 away from the best point
    let e = 1.0 - 1e-12;
    let near = dense(&[&[1.0, e], &[e, 1.0]], &[1.0 + 1e-9, 1.0 - 1e-9], &[-INF; 2], &[INF; 2]);
    let at = [-0.5, -0.5];
    let apply = |v: &[f64], out: &mut [f64]| {
        out[0] = v[0] + e * v[1];
        out[1] = e * v[0] + v[1];
    };
    let p = Problem { h: Hessian::Product(Product { apply: &apply, diagonal: Some(&[1.0; 2]), error: None }), g: &near.g, l: &near.l, u: &near.u, x0: Some(&at) };
    let s = solve(&p, &std_opt()).unwrap();
    assert!(s.status == Status::Converged && s.gap == INF && s.x == at, "{s:?}");
    let best = near.objective(&[-1000.5, 999.5]);
    assert!((s.objective - best - 1e-6).abs() < 1e-7);
    // as a matrix its dominance is seen, the gap is finite and too large at that point, and the solver goes on
    let t = solved(&near, Some(&at), &std_opt());
    assert!(t.status == Status::Optimal && (t.x[0] + 1000.5).abs() < 0.1);
    // with bounds the gap says how wrong the value can be
    let s = solved(&box_check::Data { l: vec![-1e4; 2], u: vec![1e4; 2], ..near }, Some(&at), &Options { curvature: Some(0.0), ..std_opt() });
    assert!(s.objective - s.gap <= best, "{s:?}");
    // a huge start doesn't loosen the test
    let e = dense(&[&[2.0, -1.0], &[-1.0, 2.0]], &[-1.0, -1.0], &[-INF; 2], &[INF; 2]);
    for t in [0.0, 1e10, -1e30, 1e100] {
        let s = solved(&e, Some(&[t, -t]), &std_opt());
        assert_eq!(s.status, Status::Optimal, "{t}: {s:?}");
        assert!((s.x[0] - 1.0).abs() < 1e-7 && (s.x[1] - 1.0).abs() < 1e-7);
        // nor does the answer as a start tighten it
        let again = solved(&e, Some(&s.x), &std_opt());
        assert!(again.status == Status::Optimal && again.x == s.x);
    }
    // g = 0: the best point is 0
    let s = solved(&dense(&[&[2.0, -1.0], &[-1.0, 2.0]], &[0.0; 2], &[-INF; 2], &[INF; 2]), Some(&[3.0, 1.0]), &std_opt());
    assert!(matches!(s.status, Status::Optimal | Status::Converged) && s.x[0].abs() < 1e-15, "{s:?}");
}

#[test]
fn degenerate_multipliers() {
    // r_j = 0 at a bound for every j: H = I, the best point is a corner of the box
    let s = solved(&diagonal(&[1.0; 5], &[-1.0; 5], &[1.0; 5], &[2.0; 5]), Some(&[2.0; 5]), &std_opt());
    assert_eq!((s.status, s.x), (Status::Optimal, vec![1.0; 5]));
    // the same on a grid: a random solution with half of the variables at bounds and no multiplier
    let mut rng = Rng(9);
    let m = 12;
    let h = grid(m);
    for _ in 0..20 {
        let x: Vec<f64> = (0..m * m).map(|_| if rng.below(2) == 0 { 0.0 } else { (1 + rng.below(4)) as f64 }).collect();
        let g = (0..m * m).map(|j| -h[j].iter().map(|&(i, a)| a * x[i]).sum::<f64>()).collect();
        let d = box_check::Data { h: h.clone(), g, l: vec![0.0; m * m], u: vec![5.0; m * m] };
        let s = solved(&d, None, &std_opt());
        assert_eq!(s.status, Status::Optimal);
        assert!(s.x.iter().zip(&x).all(|(a, b)| (a - b).abs() < 1e-5));
    }
}

#[test]
fn scales() {
    // the units of the objective and of the variables, over the range of the data
    for e in [-140, -60, 0, 60, 140] {
        for f in [-140, -30, 0, 30, 140] {
            let (a, b) = (10f64.powi(e), 10f64.powi(f));
            let d = dense(&[&[2.0 * a, -a], &[-a, 2.0 * a]], &[-b, -3.0 * b], &[-INF; 2], &[INF; 2]);
            let s = solved(&d, None, &std_opt());
            let x = 5.0 / 3.0 * (b / a);
            assert!(s.status != Status::Optimal || (s.x[0] / x - 1.0).abs() < 1e-7, "{e} {f} {s:?}");
            assert!(s.status == Status::Optimal || (f - e).abs() > 150 || (2 * f - e).abs() > 280, "{e} {f}: {s:?}");
        }
    }
    // twelve powers of ten between the variables
    let d = dense(&[&[2e12, -1.0], &[-1.0, 2e-12]], &[-3e12, -4e-6], &[0.0; 2], &[1.0, 1e9]);
    let s = solved(&d, None, &Options { curvature: Some(0.0), ..std_opt() });
    assert!(s.status == Status::Optimal, "{s:?}");
}

#[test]
fn refused_input() {
    let h = csc(&dense(&[&[2.0, 1.0], &[1.0, 2.0]], &[], &[], &[]).h, false);
    let ok = Problem { h: Hessian::Sparse(&h), g: &[1.0, 1.0], l: &[0.0; 2], u: &[1.0; 2], x0: None };
    let err = |p: Problem| solve(&p, &std_opt()).unwrap_err();
    assert!(solve(&ok, &std_opt()).is_ok());
    assert_eq!(err(Problem { l: &[0.0], ..ok }), Error::Size("l"));
    assert_eq!(err(Problem { u: &[0.0], ..ok }), Error::Size("u"));
    assert_eq!(err(Problem { x0: Some(&[0.0]), ..ok }), Error::Size("x0"));
    assert_eq!(err(Problem { x0: Some(&[0.0, f64::NAN]), ..ok }), Error::NotFinite("x0"));
    assert_eq!(err(Problem { x0: Some(&[0.0, INF]), u: &[1.0, INF], ..ok }), Error::NotFinite("x0"));
    assert!(solve(&Problem { x0: Some(&[-INF, INF]), ..ok }, &std_opt()).is_ok());
    assert_eq!(err(Problem { l: &[0.0, 1.5], ..ok }), Error::BadBounds(1));
    assert_eq!(err(Problem { l: &[f64::NAN, 0.0], ..ok }), Error::BadBounds(0));
    assert_eq!(err(Problem { l: &[0.0, INF], u: &[1.0, INF], ..ok }), Error::BadBounds(1));
    assert_eq!(err(Problem { l: &[-INF, 0.0], u: &[-INF, 1.0], ..ok }), Error::BadBounds(0));
    assert_eq!(err(Problem { g: &[f64::NAN, 1.0], ..ok }), Error::NotFinite("g"));
    assert_eq!(err(Problem { g: &[1e-200, 1.0], ..ok }), Error::Range("g"));
    assert_eq!(err(Problem { h: Hessian::Dense(&[1.0; 3]), ..ok }), Error::Size("H"));
    assert_eq!(err(Problem { h: Hessian::Dense(&[1.0, 2.0, 2.5, 9.0]), ..ok }), Error::NotSymmetric { row: 0, col: 1 });
    assert_eq!(err(Problem { h: Hessian::Dense(&[1.0, 2.0, 2.0, INF]), ..ok }), Error::NotFinite("H"));
    let bad = |f: &dyn Fn(&mut Csc)| {
        let mut c = h.clone();
        f(&mut c);
        solve(&Problem { h: Hessian::Sparse(&c), ..ok }, &std_opt()).unwrap_err()
    };
    assert_eq!(bad(&|c| c.values[1] = 1.5), Error::NotSymmetric { row: 1, col: 0 });
    assert_eq!(bad(&|c| c.rowind[1] = 0), Error::Duplicate { row: 0, col: 0 });
    assert_eq!(bad(&|c| c.rowind[1] = 2), Error::Structure);
    assert_eq!(bad(&|c| c.colptr[1] = 5), Error::Structure);
    assert_eq!(bad(&|c| c.colptr.clear()), Error::Structure);
    assert_eq!(bad(&|c| c.values[0] = 1e200), Error::Range("H"));
    assert_eq!(bad(&|c| c.nrows = 3), Error::Size("H"));
    for o in [
        Options { tol: -1.0, ..std_opt() }, Options { tol: f64::NAN, ..std_opt() }, Options { tol: 0.2, ..std_opt() }, Options { tol_abs: INF, ..std_opt() },
        Options { gap_rel: f64::NAN, ..std_opt() }, Options { gap_abs: -1.0, ..std_opt() }, Options { curvature: Some(-1.0), ..std_opt() }, Options { max_products: 0, ..std_opt() },
    ] {
        assert!(matches!(solve(&ok, &o), Err(Error::BadOption(_))));
    }
}

/// H as a function.
#[test]
fn products() {
    let d = torsion(20, 5.0);
    let apply = |v: &[f64], out: &mut [f64]| out.iter_mut().zip(&d.h).for_each(|(o, col)| *o = col.iter().map(|&(i, a)| a * v[i]).sum());
    let product = Product { apply: &apply, diagonal: None, error: None };
    let p = Problem { h: Hessian::Product(product), g: &d.g, l: &d.l, u: &d.u, x0: None };
    let exact = solved(&d, None, &std_opt());
    let s = solve(&p, &std_opt()).unwrap();
    assert_eq!((s.status, &s.convexity, s.gap), (Status::Converged, &Convexity::Unknown, INF));
    assert!((s.objective - exact.objective).abs() < 1e-8);
    let o = Options { curvature: Some(0.0), ..std_opt() };
    let s = solve(&p, &o).unwrap();
    assert!(s.status == Status::Optimal && s.objective - s.gap <= exact.objective + 1e-15);
    // an error bound enters the gap and the projected gradient
    let t = solve(&Problem { h: Hessian::Product(Product { error: Some(1e-12), ..product }), ..p }, &o).unwrap();
    assert!(t.status == Status::Optimal && t.gap > s.gap && t.pg_norm > 1e-13);
    let t = solve(&Problem { h: Hessian::Product(Product { error: Some(1e-3), ..product }), ..p }, &o).unwrap();
    assert_eq!(t.status, Status::Stalled);
    // not symmetric
    let skew = |v: &[f64], out: &mut [f64]| {
        apply(v, out);
        out[7] += 1e-3 * v[9];
    };
    assert_eq!(solve(&Problem { h: Hessian::Product(Product { apply: &skew, ..product }), ..p }, &o).unwrap_err(), Error::ProductNotSymmetric);
    // NaN at the k-th product, an entry never set, infinity
    for k in 1..12 {
        let count = Cell::new(0);
        let nan = |v: &[f64], out: &mut [f64]| {
            apply(v, out);
            count.set(count.get() + 1);
            if count.get() >= k {
                out[3] = f64::NAN;
            }
        };
        let s = solve(&Problem { h: Hessian::Product(Product { apply: &nan, ..product }), ..p }, &o).unwrap();
        assert_eq!(s.status, Status::NotFinite, "{k}");
        assert!(s.x.iter().zip(d.l.iter().zip(&d.u)).all(|(x, (l, u))| l <= x && x <= u) && s.gap.is_nan());
    }
    let unset = |v: &[f64], out: &mut [f64]| {
        let mut t = vec![0.0; v.len()];
        apply(v, &mut t);
        out[1..].copy_from_slice(&t[1..]);
    };
    assert_eq!(solve(&Problem { h: Hessian::Product(Product { apply: &unset, ..product }), ..p }, &o).unwrap().status, Status::NotFinite);
    // a ray and negative curvature through a product
    let zero = |_: &[f64], out: &mut [f64]| out.fill(0.0);
    let q = Problem { h: Hessian::Product(Product { apply: &zero, error: Some(0.0), ..product }), g: &[-1.0, 0.0], l: &[0.0; 2], u: &[INF; 2], x0: None };
    let s = solve(&q, &std_opt()).unwrap();
    assert_eq!((s.status, s.ray.unwrap().d), (Status::Unbounded, vec![1.0, 0.0]));
    let swap = |v: &[f64], out: &mut [f64]| { out[0] = v[1]; out[1] = v[0] };
    let q = Problem { h: Hessian::Product(Product { apply: &swap, ..product }), g: &[0.0; 2], l: &[-1.0; 2], u: &[1.0; 2], x0: None };
    let s = solve(&q, &std_opt()).unwrap();
    assert_eq!((s.status, s.objective), (Status::KktPoint, -1.0));
}

/// Faults that an earlier version of these tests missed.
#[test]
fn finer_points() {
    // the least point one unit in the last place inside the bound: x + a t must not land outside
    let mut rng = Rng(3);
    for _ in 0..30000 {
        let (h, u) = (0.1 + rng.unit(), 0.1 + rng.unit());
        let start = [-3.0 * rng.unit()];
        let s = solved(&diagonal(&[h], &[-h * u.next_down()], &[-INF], &[u]), Some(&start), &std_opt());
        assert!(s.status == Status::Optimal && s.x[0] <= u);
    }
    // a projected gradient that is allowed by tol_abs, at the top of a hill: the way down is the one with the slope
    let s = solved(&diagonal(&[-1.0], &[0.1], &[-1.0], &[1.0]), None, &Options { tol_abs: 1.0, ..std_opt() });
    assert!(s.status == Status::KktPoint && s.x == [-1.0], "{s:?}");
    // the reference of a product with fixed variables is that of the matrix
    let d = dense(&[&[2.0, 8.0], &[8.0, 50.0]], &[0.0, 0.0], &[-9.0, 1.0], &[9.0, 1.0]);
    let apply = |v: &[f64], out: &mut [f64]| {
        out[0] = 2.0 * v[0] + 8.0 * v[1];
        out[1] = 8.0 * v[0] + 50.0 * v[1];
    };
    let p = Problem { h: Hessian::Product(Product { apply: &apply, diagonal: Some(&[2.0, 50.0]), error: None }), g: &d.g, l: &d.l, u: &d.u, x0: None };
    let (s, t) = (solve(&p, &std_opt()).unwrap(), solved(&d, None, &std_opt()));
    assert!(s.reference == 8.0 && t.reference == 8.0 && s.scaled_reference == t.scaled_reference && s.x == t.x && s.x[0] == -4.0);
    // small curvature is not none: the best point is 1e9 away
    let apply = |v: &[f64], out: &mut [f64]| {
        out[0] = v[0];
        out[1] = 1e-9 * v[1];
    };
    let p = Problem { h: Hessian::Product(Product { apply: &apply, diagonal: None, error: None }), g: &[1.0, -1.0], l: &[-INF; 2], u: &[INF; 2], x0: None };
    let s = solve(&p, &std_opt()).unwrap();
    assert!(s.status == Status::Converged && (s.x[1] / 1e9 - 1.0).abs() < 1e-6, "{s:?}");
    // rank one in decimals, unbounded, and a variable without curvature beside it: found by the way from the start, and with a bound near
    for (h, g, l, u) in [
        ([[0.2 * 0.2, -0.2 * 0.6, 0.0], [-0.2 * 0.6, 0.6 * 0.6, 0.0], [0.0, 0.0, 1.0]], [0.4, 0.5, 0.008], [-INF, -INF, -1.0], [1.0, INF, INF]),
        ([[0.25, 0.4, 0.0], [0.4, 0.8 * 0.8, 0.0], [0.0, 0.0, 1.0]], [-0.1, -0.2, 0.001], [-INF, -1.0, -INF], [1.0, INF, 1.0]),
        ([[0.25, 0.05, 0.0], [0.05, 0.1 * 0.1, 0.0], [0.0, 0.0, 0.0]], [0.3, 0.9, -6.0], [-INF, -INF, -1.0], [1.0, 1.0, INF]),
        ([[0.25, 0.0, 0.0], [0.0, 0.0, 0.0], [0.0, 0.0, 1e-9]], [-0.2, 0.8, -8e-6], [-INF; 3], [1.0, 1.0, INF]),
        ([[0.25, 0.5 * 0.3, 0.0], [0.5 * 0.3, 0.3 * 0.3, 0.0], [0.0; 3]], [0.5, -0.3, 9.0 * 1e-3], [-INF, -1.0, -1.0], [1.0, INF, INF]),
        ([[0.3 * 0.3, -0.3 * 0.5, 0.0], [-0.3 * 0.5, 0.25, 0.0], [0.0; 3]], [-0.3, -0.5, -5.0], [-1.0, -1.0, -INF], [INF, INF, 1.0]),
        ([[0.6 * 0.6, -0.6 * 0.5, 0.0], [-0.6 * 0.5, 0.25, 0.0], [0.0; 3]], [0.6, 0.5, 3e-6], [-INF, -INF, -1.0], [1.0; 3]),
        ([[0.6 * 0.6, 0.0, 0.0], [0.0; 3], [0.0; 3]], [-0.2, -0.2, -7e-6], [-1.0, -INF, -1.0], [1.0, INF, 1.0]),
    ] {
        let s = solved(&dense(&[&h[0], &h[1], &h[2]], &g, &l, &u), None, &std_opt());
        assert!(matches!(s.status, Status::Unbounded | Status::NearlyUnbounded) && s.products < 100, "{s:?}");
        // the ray is given from the start, not from a point far out
        assert!(s.x.iter().all(|v| v.abs() <= 1.0), "{s:?}");
    }
    // condition 1e10 with x near 1e10: rounding in Hx is above the tolerance, and that is noticed soon
    let d = dense(&[&[0.32004380577844976, 0.1530908631927169], &[0.1530908631927169, 0.07323001404910351]], &[0.7385649047791958, 0.40451442264020443], &[-INF; 2], &[INF; 2]);
    let s = solved(&d, None, &std_opt());
    assert!(s.products < 1000 && matches!(s.status, Status::Stalled | Status::Converged | Status::NearlyUnbounded), "{s:?}");
}

/// A point that has passed the gradient test is not lost while the solver goes on for the sake of the gap.
#[test]
fn a_limit_after_the_test_was_passed() {
    let d = obstacle(16);
    let all = solved(&d, None, &std_opt());
    assert_eq!(all.status, Status::Optimal);
    let status: Vec<Status> = (1..all.products).map(|k| solved(&d, None, &Options { max_products: k, ..std_opt() }).status).collect();
    let first = status.iter().position(|s| *s != Status::IterationLimit).unwrap();
    assert!(status[first..].iter().all(|s| matches!(s, Status::Converged | Status::Optimal)) && status[first] == Status::Converged);
}

/// One product of the run is wrong, the others are right: a claim that is made must still be true.
#[test]
fn one_bad_product() {
    let d = torsion(12, 5.0);
    let best = solved(&d, None, &std_opt()).objective;
    let mut lost = 0;
    for k in 1..60 {
        let count = Cell::new(0);
        let apply = |v: &[f64], out: &mut [f64]| {
            out.iter_mut().zip(&d.h).for_each(|(o, col)| *o = col.iter().map(|&(i, a)| a * v[i]).sum());
            count.set(count.get() + 1);
            if count.get() == k {
                out[5] = f64::NAN;
            }
        };
        let p = Problem { h: Hessian::Product(Product { apply: &apply, diagonal: None, error: None }), g: &d.g, l: &d.l, u: &d.u, x0: None };
        let s = solve(&p, &Options { curvature: Some(0.0), ..std_opt() }).unwrap();
        assert!(matches!(s.status, Status::Optimal | Status::NotFinite), "{k} {:?}", s.status);
        assert!(s.status != Status::Optimal || (s.objective - best).abs() < 1e-8);
        lost += (s.status == Status::NotFinite && s.objective.is_finite()) as usize;
    }
    assert!(lost > 0);
}

#[test]
fn cancel_and_limit() {
    let d = torsion(30, 5.0);
    let h = csc(&d.h, true);
    let p = Problem { h: Hessian::Sparse(&h), g: &d.g, l: &d.l, u: &d.u, x0: None };
    for k in [1, 2, 3, 10, 40] {
        let (asked, after) = (Cell::new(0), Cell::new(0));
        let stop = || {
            asked.set(asked.get() + 1);
            if asked.get() > k { after.set(after.get() + 1) }
            asked.get() >= k
        };
        let s = solve(&p, &Options { cancel: Some(&stop), ..std_opt() }).unwrap();
        assert_eq!((s.status, after.get()), (Status::Cancelled, 0));
        assert!(judge(&d, None, &std_opt(), &s).is_ok());
    }
    // a slow product that sees the signal: nothing is called after it, and what it left in `out` isn't used
    for k in [1, 2, 3, 4, 9, 30] {
        let (count, on) = (Cell::new(0), Cell::new(false));
        let apply = |v: &[f64], out: &mut [f64]| {
            assert!(!on.get());
            count.set(count.get() + 1);
            if count.get() == k {
                on.set(true);
                return;
            }
            out.iter_mut().zip(&d.h).for_each(|(o, col)| *o = col.iter().map(|&(i, a)| a * v[i]).sum());
        };
        let stop = || on.get();
        let q = Problem { h: Hessian::Product(Product { apply: &apply, diagonal: None, error: None }), ..p };
        assert_eq!(solve(&q, &Options { cancel: Some(&stop), ..std_opt() }).unwrap().status, Status::Cancelled);
    }
    let mut last = INF;
    for k in [1, 2, 5, 20, 60] {
        let s = solved(&d, None, &Options { max_products: k, ..std_opt() });
        assert!(s.status == Status::IterationLimit && s.products <= k + 10 && s.objective <= last, "{k} {s:?}");
        last = s.objective;
    }
}

/// Tolerances so large that their product overflows, and a promise that the diagonal contradicts.
#[test]
fn no_optimal_without_a_gap() {
    let saddle = dense(&[&[1.0, 2.0], &[2.0, 1.0]], &[1.0, 1.0], &[-3.0; 2], &[3.0; 2]);
    let open = dense(&[&[1.0, 0.9], &[0.9, 0.81]], &[1.0, 0.9], &[-INF; 2], &[INF; 2]);
    for d in [&saddle, &open] {
        for o in [Options { gap_abs: f64::MAX, gap_rel: f64::MAX, ..std_opt() }, Options { gap_rel: f64::MAX, ..std_opt() }] {
            let s = solved(d, Some(&[2.0, 1.0]), &o);
            assert!(s.gap == INF && s.status != Status::Optimal, "{s:?}");
        }
    }
    // h_jj = 2 and 1: no c above 1 can be true
    let d = diagonal(&[2.0, 1.0], &[1.0, 1.0], &[-INF; 2], &[INF; 2]);
    let s = solve(&Problem { h: Hessian::Dense(&[2.0, 0.0, 0.0, 1.0]), g: &d.g, l: &d.l, u: &d.u, x0: None }, &Options { curvature: Some(1e300), max_products: 1, ..std_opt() }).unwrap();
    assert!(s.objective - s.gap <= -0.75, "{s:?}");
}

/// The values of a function are its own: for the true H, x can be worse than the start, by no more than SPEC.md says.
#[test]
fn descent_of_a_function() {
    let e = 0.0100001;
    let apply = |v: &[f64], out: &mut [f64]| (out[0], out[1]) = (v[0], 0.01 * v[1]);
    let start = [1.0, 0.5];
    let p = Problem { h: Hessian::Product(Product { apply: &apply, diagonal: None, error: Some(e) }), g: &[-1.0, -0.01], l: &[0.0; 2], u: &[4.0; 2], x0: Some(&start) };
    let s = solve(&p, &Options { tol: 0.1, curvature: Some(0.0), ..std_opt() }).unwrap();
    let q = |x: &[f64], h: f64| 0.5 * (x[0] * x[0] + h * x[1] * x[1]) - x[0] - 0.01 * x[1];
    let size = |x: &[f64]| (x[0].abs() + x[1].abs()) * x[0].abs().max(x[1].abs());
    assert!(s.objective <= s.start_objective && (s.objective - q(&s.x, 0.01)).abs() < 1e-15, "{s:?}");
    assert!(q(&s.x, 0.02) > q(&start, 0.02), "the example of the claim that does not hold: {s:?}");
    assert!((q(&s.x, 0.02) - s.objective).abs() <= 0.5 * e * size(&s.x));
    // the start is the best point: the gap holds for the true H
    assert!(q(&s.x, 0.02) - s.gap <= q(&start, 0.02));
}

/// The cost of a variable that is held says nothing about the others: penalties from 1e6 to 1e12, also at a bound that isn't 0, and from
/// starts that are far or right.
#[test]
fn a_large_cost_does_not_hide_the_others() {
    let d = dense(&[&[1.5, 1.0, 1.0], &[1.0, 1.5, 1.0], &[1.0, 1.0, 1.5]], &[1e9, -1.0, -1.0], &[0.0; 3], &[10.0; 3]);
    let s = solved(&d, None, &std_opt());
    assert!(s.status == Status::Converged && (s.objective + 0.4).abs() < 1e-7 && s.reference < 2.0, "{s:?}");
    let s = solved(&d, None, &Options { curvature: Some(0.0), ..std_opt() });
    assert!(s.status == Status::Optimal && (s.objective + 0.4).abs() < 1e-7, "{s:?}");
    // the best point is (1, 1, 1, bound)
    let h: &[&[f64]] = &[&[2.0, 1.0, 1.0, 0.0], &[1.0, 2.0, 1.0, 0.0], &[1.0, 1.0, 2.0, 0.0], &[0.0, 0.0, 0.0, 1.0]];
    for (cost, bound) in [(1e6, 0.0), (1e8, 0.0), (1e9, 0.0), (1e12, 0.0), (1e100, 0.0), (1e9, 1.0), (0.0, 1e9), (1e12, -7.0)] {
        let d = dense(h, &[-4.0, -4.0, -4.0, cost], &[0.0, 0.0, 0.0, bound], &[INF; 4]);
        for x0 in [None, Some([1e10, 1e10, 0.0, 1e10]), Some([1.0, 1.0, 1.0, bound]), Some([0.0, 0.0, 0.0, bound])] {
            for o in [std_opt(), Options { curvature: Some(0.0), ..std_opt() }] {
                let s = solved(&d, x0.as_ref().map(|x| &x[..]), &o);
                assert!(matches!(s.status, Status::Converged | Status::Optimal) && s.x[3] == bound && s.x[..3].iter().all(|x| (x - 1.0).abs() < 1e-7), "{cost:e} {x0:?} {s:?}");
            }
        }
    }
    // nonnegative least squares with a penalty on one column
    let mut rng = Rng(5);
    for t in 0..400 {
        let n = 5 + rng.below(30) as usize;
        let b: Vec<Vec<f64>> = (0..n + 5).map(|_| (0..n).map(|_| 2.0 * rng.unit() - 1.0).collect()).collect();
        let y: Vec<f64> = (0..n + 5).map(|_| 2.0 * rng.unit() - 1.0).collect();
        let h: Vec<Vec<f64>> = (0..n).map(|i| (0..n).map(|j| b.iter().map(|r| r[i.min(j)] * r[i.max(j)]).sum()).collect()).collect();
        let mut g: Vec<f64> = (0..n).map(|j| -b.iter().zip(&y).map(|(r, y)| r[j] * y).sum::<f64>()).collect();
        g[0] += 1e4;
        let rows: Vec<&[f64]> = h.iter().map(|r| &r[..]).collect();
        let base = solved(&dense(&rows, &g, &vec![0.0; n], &vec![INF; n]), None, &std_opt());
        g[0] += [1e6, 1e8, 1e10, 1e12][t % 4];
        let s = solved(&dense(&rows, &g, &vec![0.0; n], &vec![INF; n]), None, &std_opt());
        assert!(matches!(s.status, Status::Converged | Status::Optimal) && (s.objective - base.objective).abs() <= 1e-9 * (1.0 + base.objective.abs()), "{t}: {} {s:?}", base.objective);
    }
}

/// A convex problem with a least value, given as a function that rounds: never Unbounded, and not indefinite.
#[test]
fn rounding_of_a_function_is_no_curvature() {
    let inf = ([-INF; 3], [INF; 3]);
    for t in 0..1331 {
        let w = [1 + t % 11, 1 + t / 11 % 11, 1 + t / 121].map(|v| v as f64);
        let size = w.iter().map(|v| v * v).sum::<f64>().sqrt();
        let w = w.map(|v| v / size);
        let apply = |v: &[f64], out: &mut [f64]| {
            let s: f64 = w.iter().zip(v).map(|(a, b)| a * b).sum();
            (0..3).for_each(|j| out[j] = v[j] - w[j] * s);
        };
        let mut g = [0.0; 3];
        apply(&[1.0, 0.0, 0.0], &mut g);
        let least = -0.5 * g[0];
        for curvature in [None, Some(0.0)] {
            for (l, u) in [inf, ([-9.0; 3], [9.0; 3])] {
                let p = Problem { h: Hessian::Product(Product { apply: &apply, diagonal: None, error: None }), g: &g, l: &l, u: &u, x0: None };
                let s = solve(&p, &Options { curvature, ..std_opt() }).unwrap();
                assert!(matches!(s.status, Status::Converged | Status::Optimal) && (s.objective - least).abs() < 1e-7, "{w:?} {s:?}");
            }
        }
    }
    // no slope but rounding, curvature exactly 0
    let mean = |v: &[f64], out: &mut [f64]| {
        let m = v.iter().sum::<f64>() / v.len() as f64;
        out.iter_mut().zip(v).for_each(|(o, v)| *o = v - m);
    };
    let mut rng = Rng(8);
    for _ in 0..4000 {
        let n = 2 + rng.below(8) as usize;
        let x: Vec<f64> = (0..n).map(|_| 2.0 * rng.unit() - 1.0).collect();
        let mut g = vec![0.0; n];
        mean(&x, &mut g);
        let p = Problem { h: Hessian::Product(Product { apply: &mean, diagonal: None, error: None }), g: &g, l: &vec![-INF; n], u: &vec![INF; n], x0: None };
        for curvature in [None, Some(0.0)] {
            let s = solve(&p, &Options { curvature, ..std_opt() }).unwrap();
            assert!(matches!(s.status, Status::Converged | Status::Optimal), "{s:?}");
        }
    }
    // what is there is still found: a slope along a null direction, and curvature; without `error` it is no proof
    let down = |v: &[f64], out: &mut [f64]| out.iter_mut().zip(v).for_each(|(o, v)| *o = -v);
    for (apply, g) in [(&mean as &dyn Fn(&[f64], &mut [f64]), [-1.0, 0.5]), (&down, [0.0, 0.0])] {
        for (error, status) in [(None, Status::NearlyUnbounded), (Some(1e-15), if g[0] == 0.0 { Status::Unbounded } else { Status::NearlyUnbounded })] {
            let s = solve(&Problem { h: Hessian::Product(Product { apply, diagonal: None, error }), g: &g, l: &[-INF; 2], u: &[INF; 2], x0: None }, &std_opt()).unwrap();
            assert!(s.status == status && s.ray.as_ref().is_some_and(|r| (r.defect == 0.0) == (status == Status::Unbounded)), "{s:?}");
        }
    }
}

/// The error of a function counts in the test of symmetry; a diagonal below 0 refutes a promise.
#[test]
fn single_precision_and_a_given_diagonal() {
    let mut rng = Rng(9);
    let mut answers = 0;
    for _ in 0..500 {
        let n = 2 + rng.below(20) as usize;
        let mut a = vec![0f32; n * n];
        for i in 0..n { for j in 0..=i { let v = (2.0 * rng.unit() - 1.0) as f32 + if i == j { n as f32 } else { 0.0 }; (a[i * n + j], a[j * n + i]) = (v, v) } }
        let apply = |v: &[f64], out: &mut [f64]| (0..n).for_each(|i| out[i] = (0..n).map(|j| a[i * n + j] * v[j] as f32).sum::<f32>() as f64);
        let g: Vec<f64> = (0..n).map(|_| 2.0 * rng.unit() - 1.0).collect();
        let error = Some(1e-6 * (n * n) as f64);
        let p = Problem { h: Hessian::Product(Product { apply: &apply, diagonal: None, error }), g: &g, l: &vec![-1.0; n], u: &vec![1.0; n], x0: None };
        let s = solve(&p, &Options { tol: 1e-2, ..std_opt() }).unwrap();
        answers += (s.status == Status::Converged) as usize;
    }
    assert!(answers > 450, "{answers}");
    let apply = |v: &[f64], out: &mut [f64]| (out[0], out[1]) = (v[0], -v[1]);
    let p = Problem { h: Hessian::Product(Product { apply: &apply, diagonal: Some(&[1.0, -1.0]), error: None }), g: &[0.0; 2], l: &[-1.0; 2], u: &[1.0; 2], x0: None };
    let s = solve(&p, &Options { curvature: Some(0.0), ..std_opt() }).unwrap();
    assert!(s.status == Status::KktPoint && s.objective == -0.5, "{s:?}");
    // and it limits one: H = I with curvature 100 is cut to 1
    let same = |v: &[f64], out: &mut [f64]| out.copy_from_slice(v);
    let p = Problem { h: Hessian::Product(Product { apply: &same, diagonal: Some(&[1.0, 1.0]), error: None }), g: &[-1.0; 2], l: &[-INF; 2], u: &[INF; 2], x0: None };
    let s = solve(&p, &Options { curvature: Some(100.0), max_products: 1, ..std_opt() }).unwrap();
    assert!(s.gap >= 1.0 && s.gap < 1.001, "{s:?}");
}

/// `products` is the number of calls, whatever happens: rays, fixed variables, limits, negative curvature.
#[test]
fn every_call_is_counted() {
    let mut rng = Rng(77);
    for t in 0..3000 {
        let n = 1 + rng.below(5) as usize;
        let mut a = vec![0.0; n * n];
        for i in 0..n { for j in 0..=i { let v = rng.int(2) as f64 + if i == j { 2.0 } else { 0.0 }; (a[i * n + j], a[j * n + i]) = (v, v); } }
        let calls = Cell::new(0);
        let apply = |v: &[f64], out: &mut [f64]| {
            calls.set(calls.get() + 1);
            for i in 0..n { out[i] = (0..n).map(|j| a[i * n + j] * v[j]).sum() }
        };
        let g: Vec<f64> = (0..n).map(|_| rng.int(4) as f64).collect();
        let l: Vec<f64> = (0..n).map(|_| if rng.below(2) == 0 { -INF } else { rng.int(2) as f64 }).collect();
        let u: Vec<f64> = l.iter().map(|l| if rng.below(2) == 0 { INF } else { l.max(-3.0) + rng.below(3) as f64 }).collect();
        let k = if t % 3 == 0 { 1 + rng.below(12) as usize } else { 1000 };
        let cancel = || t % 7 == 0 && calls.get() >= 6;
        let o = Options { max_products: k, curvature: (t % 2 == 0).then_some(0.0), cancel: Some(&cancel), ..std_opt() };
        let s = solve(&Problem { h: Hessian::Product(Product { apply: &apply, diagonal: None, error: None }), g: &g, l: &l, u: &u, x0: None }, &o).unwrap();
        assert!(s.products == calls.get() && calls.get() <= k + 20, "{t}: {} calls, {k} allowed: {s:?}", calls.get());
    }
}

/// tol = 0 asks for a projected gradient of exactly 0; the numbers stay numbers.
#[test]
fn no_tolerance_at_all() {
    let o = Options { tol: 0.0, ..std_opt() };
    let s = solved(&diagonal(&[2.0, 1.0], &[-1.0, 3.0], &[-2.0; 2], &[2.0; 2]), None, &o);
    assert!(s.status == Status::Optimal && s.x == [0.5, -2.0] && s.reference.is_finite(), "{s:?}");
    let s = solved(&diagonal(&[2.0], &[-5.0], &[0.0], &[1.0]), None, &o);
    assert!(s.status == Status::Optimal && s.x == [1.0] && s.reference.is_finite() && s.scaled_reference.is_finite(), "{s:?}");
}

/// Faults that the tests of round 2 missed at first.
#[test]
fn more_finer_points() {
    // the ray (3, 1) is exact only in whole numbers: as (1, 1/3) its curvature is not 0
    let s = solved(&dense(&[&[1.0, -3.0], &[-3.0, 9.0]], &[-1.0, 0.0], &[-INF; 2], &[INF; 2]), None, &std_opt());
    assert_eq!((s.status, s.ray.unwrap().curvature), (Status::Unbounded, 0.0));
    // a promised error above rounding: the null direction may have curvature, so it is no ray of any kind
    let mean = |v: &[f64], out: &mut [f64]| (out[0], out[1]) = (0.5 * (v[0] - v[1]), 0.5 * (v[1] - v[0]));
    for (error, ray) in [(None, true), (Some(0.0), true), (Some(1e-6), false)] {
        let p = Problem { h: Hessian::Product(Product { apply: &mean, diagonal: None, error }), g: &[-1.0, 0.5], l: &[-INF; 2], u: &[INF; 2], x0: None };
        let s = solve(&p, &Options { max_products: 500, ..std_opt() }).unwrap();
        assert_eq!(s.ray.is_some(), ray, "{s:?}");
    }
    // which of the two bounds the gap is
    let d = dense(&[&[2.0, 1.5], &[1.5, 2.0]], &[0.3, -0.7], &[-INF; 2], &[INF; 2]);
    let s = solved(&d, None, &Options { curvature: Some(0.4), max_products: 1, ..std_opt() });
    assert!(s.convexity == Convexity::Proved && s.gap < INF && !s.gap_promised, "{s:?}");
    let s = solved(&d, None, &Options { curvature: Some(0.5000001), max_products: 1, ..std_opt() });
    assert!(s.convexity == Convexity::Proved && s.gap < INF && s.gap_promised, "{s:?}");
}

/// The start is the best point, every variable is at a bound, and one multiplier is 0 up to rounding: that is no reason to go on.
#[test]
fn right_from_the_start_with_a_multiplier_of_zero() {
    let d = dense(&[&[6.363808348309249, -3.655609833076595e-112], &[-3.655609833076595e-112, 3.0]], &[0.8871719762682915, 3.0], &[1.0, -INF], &[INF, -1.0]);
    let s = solved(&d, None, &std_opt());
    assert!(s.status == Status::Optimal && s.x == [1.0, -1.0], "{s:?}");
    let mut rng = Rng(21);
    for t in 0..2000 {
        let n = 1 + rng.below(6) as usize;
        let b: Vec<Vec<f64>> = (0..n + 1).map(|_| (0..n).map(|_| 2.0 * rng.unit() - 1.0).collect()).collect();
        let h: Vec<Vec<f64>> = (0..n).map(|i| (0..n).map(|j| b.iter().map(|r| r[i.min(j)] * r[i.max(j)]).sum()).collect()).collect();
        let x: Vec<f64> = (0..n).map(|_| 2.0 * rng.unit() - 1.0).collect();
        // every multiplier only rounding, or some of them clear
        let g: Vec<f64> = (0..n).map(|j| (if t % 2 == 0 || rng.below(2) == 0 { 0.0 } else { rng.unit() }) - (0..n).map(|i| h[i][j] * x[i]).sum::<f64>()).collect();
        let rows: Vec<&[f64]> = h.iter().map(|r| &r[..]).collect();
        let s = solved(&dense(&rows, &g, &x, &vec![INF; n]), Some(&x), &std_opt());
        assert!(matches!(s.status, Status::Optimal | Status::Converged) && s.products < 40, "{t}: {s:?}");
    }
}

/// Sums of sizes that are above the largest f64 while everything else is finite: they must not let anything pass. The first problem is
/// that of the check review of round 2: the value 2e307 above the best one was called Optimal.
#[test]
fn sizes_that_overflow() {
    for (far, end) in [(1.2e158, "size above f64"), (1.2e157, "size within f64")] {
        let h: &[&[f64]] = &[&[0.0; 5], &[0.0; 5], &[0.0, 0.0, 1.0, 0.0, 0.0], &[0.0, 0.0, 0.0, 1.0, -1.0], &[0.0, 0.0, 0.0, -1.0, 1.0]];
        let g = [-1e150, 1e150, -1e150, 1e141, 1e141];
        let (l, u) = ([0.0, far, -1e155, -1e166, -1e166], [far, 2.0 * far, 1e155, 1e166, 1e166]);
        let x0 = [far, far, 1e150, 0.0, 0.0];
        let d = dense(h, &g, &l, &u);
        let best = [far, far, 1e150, -1e166, -1e166];
        let flat: Vec<f64> = h.concat();
        let apply = |v: &[f64], out: &mut [f64]| (0..5).for_each(|i| out[i] = (0..5).map(|j| h[i][j] * v[j]).sum());
        let o = Options { curvature: Some(0.0), ..std_opt() };
        let c = csc(&d.h, false);
        let kinds = [Hessian::Dense(&flat), Hessian::Sparse(&c), Hessian::Product(Product { apply: &apply, diagonal: None, error: None })];
        for (k, h) in kinds.into_iter().enumerate() {
            for o in [std_opt(), o] {
                let s = solve(&Problem { h, g: &g, l: &l, u: &u, x0: Some(&x0) }, &o).unwrap();
                // (without a promise nothing is known of a function's gap: Converged at the start is right)
                let right = s.objective <= d.objective(&best) * (1.0 - 1e-8) && s.x == best;
                assert!(right || k == 2 && o.curvature.is_none() && s.status == Status::Converged && s.gap == INF, "{end} {k}: {s:?}");
            }
            // stopped at the start: the gradient is small, the gap is not
            let s = solve(&Problem { h, g: &g, l: &l, u: &u, x0: Some(&x0) }, &Options { max_products: 1, ..o }).unwrap();
            assert!(s.status == Status::Converged && s.gap > 1e307, "{end} {k}: {s:?}");
        }
        solved(&d, Some(&x0), &std_opt());
    }
    // the rounding term of the gradient test: 1e150 * (7.5e157 - 7.5e157 (1 + 1e-13)) is no rounding, but the norm of the terms is infinite
    let (a, b) = (7.5e157, 7.5e157 * (1.0 + 1e-13));
    // (the last variable makes the whole problem large)
    let h: &[&[f64]] = &[&[0.0, 0.0, 1e150, 1e150, 1e149], &[0.0, 0.0, -1e150, -1e150, 0.0], &[1e150, -1e150, 1.0, 0.0, 0.0], &[1e150, -1e150, 0.0, 1.0, 0.0], &[1e149, 0.0, 0.0, 0.0, 1.0]];
    let d = dense(h, &[0.0; 5], &[a, b, -1.0, -1.0, 0.0], &[a, b, 1.0, 1.0, 1.0]);
    let s = solved(&d, None, &Options { max_products: 1, ..std_opt() });
    assert!(s.status == Status::IterationLimit && s.pg_norm > 1e294 && s.reference < 2e301, "{s:?}");
    // the test of symmetry
    let shift = |v: &[f64], out: &mut [f64]| (0..60).for_each(|i| out[i] = 1e307 * v[(i + 1) % 60]);
    let p = Problem { h: Hessian::Product(Product { apply: &shift, diagonal: None, error: None }), g: &[1.0; 60], l: &[0.0; 60], u: &[1.0; 60], x0: None };
    assert_eq!(solve(&p, &std_opt()).unwrap_err(), Error::ProductNotSymmetric);
}

/// The error of a function above the tolerance: Stalled, not all of the products.
#[test]
fn a_large_error_stalls() {
    let h = [[6f32, 3.0, -9.0], [3.0, 16.0, -1.0], [-9.0, -1.0, 22.0]];
    let apply = |v: &[f64], out: &mut [f64]| (0..3).for_each(|i| out[i] = (0..3).map(|j| h[i][j] * v[j] as f32).sum::<f32>() as f64);
    let p = Problem { h: Hessian::Product(Product { apply: &apply, diagonal: None, error: Some(4.6e-5) }), g: &[8.0, 5.0, -9.0], l: &[-INF, -3.0, -INF], u: &[INF; 3], x0: None };
    let s = solve(&p, &std_opt()).unwrap();
    assert!(s.status == Status::Stalled && s.products < 1000, "{s:?}");
}

/// H as rows, for a function.
fn times(h: &[Vec<f64>], v: &[f64], out: &mut [f64]) {
    out.iter_mut().zip(h).for_each(|(o, r)| *o = r.iter().zip(v).map(|(a, b)| a * b).sum());
}

/// A large value of a variable that is fixed or held must not hide the others, whose load it is balanced by g: the input of the hostile
/// review of round 2, where the start x_2 = 0 was called Optimal; expected is x_2 = 1/2.
#[test]
fn a_large_load_does_not_hide_the_others() {
    let mut seen = 0;
    for v in [1e6, 1e9, 1e10] {
        // coupling 1 and a large value, or the other way round; the last one: held at a bound with a multiplier of 0
        for (at, h12, h11, g1, u1) in [(v, 1.0, 2.0, 0.0, v), (v, 1.0, 2.0, 0.0, INF), (1.0, v, v * v, 0.0, 1.0), (v, 1.0, 2.0, -2.0 * v, INF)] {
            let h = vec![vec![h11, h12], vec![h12, 2.0]];
            for (l2, u2) in [(-INF, INF), (0.0, 1.0)] {
                let d = dense(&[&h[0], &h[1]], &[g1, -v - 1.0], &[at, l2], &[u1, u2]);
                for curvature in [None, Some(0.0), Some(1.0)] {
                    let o = Options { curvature, ..std_opt() };
                    let s = solved(&d, None, &o);
                    assert!((s.x[1] - 0.5).abs() < 1e-5 + 1e-14 * v && matches!(s.status, Status::Optimal | Status::Converged), "{v} {at} {u1}: {s:?}");
                    assert!(s.reference < 1e-6 * v + 10.0, "{s:?}");
                    let apply = |v: &[f64], out: &mut [f64]| times(&h, v, out);
                    for error in [None, Some(0.0)] {
                        let p = Problem { h: Hessian::Product(Product { apply: &apply, diagonal: None, error }), g: &d.g, l: &d.l, u: &d.u, x0: None };
                        let s = solve(&p, &o).unwrap();
                        assert!((s.x[1] - 0.5).abs() < 1e-5 + 1e-14 * v || !matches!(s.status, Status::Optimal | Status::Converged), "{v} {at}: {s:?}");
                        seen += (s.status == Status::Optimal || s.status == Status::Converged) as usize;
                    }
                }
            }
        }
    }
    assert_eq!(seen, 144);
    // a chain with a boundary value; the solution does not depend on it
    let n = 100;
    let mut h = vec![Vec::new(); n];
    for j in 0..n {
        if j > 0 { h[j].push((j - 1, -1.0)) }
        h[j].push((j, 3.0));
        if j + 1 < n { h[j].push((j + 1, -1.0)) }
    }
    let mut first: Option<Vec<f64>> = None;
    for v in [0.0, 1e7, 1e8, 1e9] {
        let (mut g, mut l, mut u) = (vec![-1.0; n], vec![-10.0; n], vec![10.0; n]);
        (l[0], u[0], g[1]) = (v, v, -1.0 + v);
        let s = solved(&box_check::Data { h: h.clone(), g, l, u }, None, &std_opt());
        assert!(s.status == Status::Optimal, "{s:?}");
        let x = first.get_or_insert(s.x.clone());
        assert!((1..n).all(|j| (x[j] - s.x[j]).abs() <= 1e-15 * v + 1e-7), "{v}: {s:?}");
    }
}

/// The same with random convex problems: with the variable substituted by hand the answer is the same.
#[test]
fn a_large_load_at_random() {
    let mut rng = Rng(31);
    let (mut right, mut functions) = (0, 0);
    for t in 0..12000 {
        let n = 2 + rng.below(4) as usize;
        let mut h = vec![vec![0.0; n]; n];
        for _ in 0..n + 1 {
            let b: Vec<f64> = (0..n).map(|_| rng.int(3) as f64).collect();
            for i in 0..n { for j in 0..n { h[i][j] += b[i] * b[j] } }
        }
        (0..n).for_each(|j| h[j][j] += 1.0);
        let v = 10f64.powi(rng.below(5) as i32 * 2 + 1);
        let b: Vec<f64> = (0..n).map(|_| rng.int(9) as f64).collect();
        let bound = |rng: &mut Rng| if rng.below(2) == 0 { INF } else { rng.below(4) as f64 };
        let mut l: Vec<f64> = (0..n).map(|_| -bound(&mut rng)).collect();
        let mut u: Vec<f64> = (0..n).map(|_| bound(&mut rng)).collect();
        let small: Vec<&[f64]> = h[1..].iter().map(|r| &r[1..]).collect();
        let o = Options { curvature: (t % 2 == 0).then_some(1.0), ..std_opt() };
        let want = solved(&dense(&small, &b[1..], &l[1..], &u[1..]), None, &Options { tol: 1e-12, ..o });
        // fixed, or held with a multiplier of 1e3 or more
        let mut g: Vec<f64> = (0..n).map(|j| b[j] - h[j][0] * v).collect();
        (l[0], u[0]) = (v, if t % 3 == 0 { INF } else { v });
        if t % 3 == 0 { g[0] = 1e3 }
        let rows: Vec<&[f64]> = h.iter().map(|r| &r[..]).collect();
        let d = dense(&rows, &g, &l, &u);
        let off = |s: &Solution| (1..n).map(|j| (s.x[j] - want.x[j - 1]).abs()).fold(0.0, f64::max);
        let s = solved(&d, None, &o);
        assert!(matches!(s.status, Status::Optimal | Status::Converged), "{t}: {s:?} {d:?}");
        assert!(off(&s) <= 1e-6 + 2e-14 * v * n as f64, "{t}: {} {v} {s:?} {want:?} {d:?}", off(&s));
        right += (off(&s) <= 1e-6) as usize;
        let apply = |v: &[f64], out: &mut [f64]| times(&h, v, out);
        let p = Problem { h: Hessian::Product(Product { apply: &apply, diagonal: None, error: None }), g: &g, l: &l, u: &u, x0: None };
        let s = solve(&p, &o).unwrap();
        if matches!(s.status, Status::Optimal | Status::Converged) {
            functions += 1;
            assert!(off(&s) <= 1e-6 + 1e-13 * v * n as f64, "{t}: {} {v} {s:?} {want:?} {d:?}", off(&s));
        }
    }
    println!("{right} {functions}");
    assert!(right > 9000 && functions > 11000, "{right} {functions}");
}

/// What is left after a load is subtracted needs twice the precision where tol is large: check/ compares the reference to 1e-9.
#[test]
fn a_load_is_subtracted_in_twice_the_precision() {
    let mut rng = Rng(41);
    for _ in 0..500 {
        let (c, v) = (rng.unit(), 1e12 * (1.0 + rng.unit()));
        let d = dense(&[&[2.0, c], &[c, 2.0]], &[0.0, -c * v], &[v, -INF], &[v, INF]);
        let s = solved(&d, Some(&[0.0, 1.0 + rng.unit()]), &Options { tol: 0.1, max_products: 1, ..std_opt() });
        assert!(s.reference < 5.0, "{s:?}");
    }
}

const EXACT: [Option<f64>; 2] = [None, Some(0.0)];

/// What SPEC.md says about H as a function, with its own examples.
#[test]
fn functions_as_in_the_specification() {
    let run = |h: &[Vec<f64>], diag: Option<&[f64]>, error: Option<f64>, g: &[f64], l: &[f64], x0: Option<&[f64]>, o: &Options| {
        let apply = |v: &[f64], out: &mut [f64]| times(h, v, out);
        solve(&Problem { h: Hessian::Product(Product { apply: &apply, diagonal: diag, error }), g, l, u: &vec![INF; g.len()], x0 }, o).unwrap()
    };
    let flat = |a: f64, b: f64| vec![vec![a, 0.0], vec![0.0, b]];
    let free = [-INF; 2];
    // curvatures far apart: without `error` a ray; with an `error` below the small curvature none; with the diagonal the solution
    for (a, b) in [(5e8, 1e-8), (1e7, 1e-7), (1e8, 1e-7), (1.0, 1e-15)] {
        for g in [[-1.0, -b], [-1.0, -1.0]] {
            for curvature in [None, Some(b)] {
                let o = Options { curvature, ..std_opt() };
                for error in [Some(0.0), Some(1e-3 * b)] {
                    let s = run(&flat(a, b), None, error, &g, &free, None, &o);
                    assert!(s.ray.is_none() && s.status != Status::NotFinite, "{a} {b} {g:?}: {s:?}");
                }
                for error in [None, Some(0.0), Some(1e-3 * b)] {
                    let s = run(&flat(a, b), Some(&[a, b]), error, &g, &free, None, &o);
                    let right = (s.x[0] * a + g[0]).abs() < 1e-7 && (s.x[1] * b + g[1]).abs() < 1e-7 * g[1].abs();
                    assert!(s.ray.is_none() && right, "{a} {b} {g:?} {error:?}: {s:?}");
                }
            }
        }
    }
    let s = run(&flat(5e8, 1e-8), None, None, &[-1.0, -1e-8], &free, None, &std_opt());
    assert!(s.status == Status::NearlyUnbounded && s.ray.unwrap().defect == 1e-10);
    // an error above the curvature: the function can't be told from one with a ray, with the diagonal neither
    assert_eq!(run(&flat(5e8, 1e-8), Some(&[5e8, 1e-8]), Some(5e-8), &[-1.0, -1e-8], &free, None, &std_opt()).status, Status::NearlyUnbounded);
    let s = run(&flat(5e8, 1e-8), None, Some(6e-8), &[-1.0, -1e-8], &free, None, &std_opt());
    assert!(s.status == Status::NearlyUnbounded && s.ray.unwrap().defect <= 1e-14);
    assert!(run(&flat(5e8, 1e-8), None, Some(1e-11), &[-1.0, -1e-8], &free, None, &std_opt()).ray.is_none());
    // (with the diagonal the error is above the tolerance in the units of x_2: the right point, but Stalled)
    for (diagonal, x2, status) in [(None, 0.0, Status::Converged), (Some(&[5e8, 1e-8][..]), 0.5, Status::Stalled)] {
        let s = run(&flat(5e8, 1e-8), diagonal, Some(1e-11), &[-1.0, -5e-9], &free, Some(&[2e-9, 0.0]), &std_opt());
        assert!(s.status == status && (s.x[1] - x2).abs() < 1e-7, "{s:?}");
    }
    // a true ray with a small curvature
    assert_eq!(run(&flat(1.0, -1e-11), None, None, &[0.0, -1.0], &free, None, &std_opt()).status, Status::Stalled);
    assert_eq!(run(&flat(1.0, -1e-11), None, Some(0.0), &[0.0, -1.0], &free, None, &std_opt()).status, Status::Unbounded);
    // the examples of the gradient test: neither the load nor the cost of a held variable hides the others
    for error in EXACT {
        for u in [1e9, 2e9] {
            let h = vec![vec![2.0, 1.0], vec![1.0, 2.0]];
            let apply = |v: &[f64], out: &mut [f64]| times(&h, v, out);
            let p = Problem { h: Hessian::Product(Product { apply: &apply, diagonal: None, error }), g: &[0.0, -1e9 - 1.0], l: &[1e9, -INF], u: &[u, INF], x0: None };
            let s = solve(&p, &Options { max_products: 1, ..std_opt() }).unwrap();
            assert!(s.status == Status::IterationLimit && (s.pg_norm - 1.0).abs() < 1e-12, "{s:?}");
        }
        let h = [[2.0, 1.0, 1.0, 0.0], [1.0, 2.0, 1.0, 0.0], [1.0, 1.0, 2.0, 0.0], [0.0, 0.0, 0.0, 1.0]].map(|r| r.to_vec());
        let s = run(&h, None, error, &[-4.0, -4.0, -4.0, 1e9], &[0.0; 4], None, &Options { max_products: 1, ..std_opt() });
        assert!(s.status == Status::IterationLimit && (s.reference - 48f64.sqrt()).abs() < 1e-12, "{s:?}");
        // the units: only with the diagonal
        let g = [-1e14, -1.0];
        assert_eq!(run(&flat(1e14, 1.0), None, error, &g, &free, Some(&[1.0, 0.0]), &std_opt()).x, [1.0, 0.0]);
        assert_eq!(run(&flat(1e14, 1.0), Some(&[1e14, 1.0]), error, &g, &free, Some(&[1.0, 0.0]), &std_opt()).x, [1.0, 1.0]);
    }
}

/// A held variable that has nothing to do with the others, the inputs of the check review of round 3: a run that is ended early was Converged,
/// because the function's size times that variable counted as rounding.
#[test]
fn a_held_variable_does_not_hide_an_unfinished_run() {
    for error in EXACT {
        for bound in [1e8, INF] {
            let h = [[1e8, 0.0, 0.0, 0.0], [0.0, 3.0, 1.0, 1.0], [0.0, 1.0, 4.0, 1.0], [0.0, 1.0, 1.0, 6.0]].map(|r| r.to_vec());
            let apply = |v: &[f64], out: &mut [f64]| times(&h, v, out);
            for diagonal in [None, Some(&[1e8, 3.0, 4.0, 6.0][..])] {
                // held with a clear multiplier; with one of 0 its own terms, 2e16, count in the rounding term
                for (g1, most) in [(1.0, 10.0), (-1e16, 2.01e9)] {
                    let p = Problem { h: Hessian::Product(Product { apply: &apply, diagonal, error }), g: &[g1, -3.0, 5.0, -7.0], l: &[1e8, -INF, -INF, -INF], u: &[bound, INF, INF, INF], x0: Some(&[1e8, 0.0, 0.0, 0.0]) };
                    let s = solve(&p, &Options { max_products: 1, ..std_opt() }).unwrap();
                    assert!((s.status == Status::IterationLimit || g1 < 0.0) && s.reference < most, "{s:?}");
                    let s = solve(&p, &std_opt()).unwrap();
                    assert!(s.status == Status::Converged && (s.x[2] + 1.869).abs() < 1e-3, "{s:?}");
                }
            }
        }
        // the input of the hostile review of round 3
        for max_products in 1..=6 {
            let apply = |v: &[f64], out: &mut [f64]| (out[0], out[1]) = (1e8 * v[0], v[1]);
            let p = Problem { h: Hessian::Product(Product { apply: &apply, diagonal: None, error }), g: &[1e8, -1.0], l: &[1e8, -5.0], u: &[2e8, 5.0], x0: None };
            let s = solve(&p, &Options { max_products, curvature: Some(1.0), ..std_opt() }).unwrap();
            assert!(s.x[1] == 1.0 || s.status == Status::IterationLimit, "{max_products}: {s:?}");
        }
        for (h11, x1) in [(1e8, 1e8), (1e12, 1e3)] {
            let n = 201;
            let apply = |v: &[f64], out: &mut [f64]| {
                out[0] = h11 * v[0];
                for i in 1..n { out[i] = 2.0 * v[i] - if i > 1 { v[i - 1] } else { 0.0 } - if i + 1 < n { v[i + 1] } else { 0.0 } }
            };
            let (mut g, mut l) = (vec![-1.0; n], vec![-INF; n]);
            (g[0], l[0]) = (1.0, x1);
            for max_products in [20, 100, 5000] {
                let p = Problem { h: Hessian::Product(Product { apply: &apply, diagonal: None, error }), g: &g, l: &l, u: &vec![INF; n], x0: None };
                let s = solve(&p, &Options { max_products, ..std_opt() }).unwrap();
                // the best x_i is i (n - i) / 2
                let off = (1..n).map(|i| (s.x[i] - 0.5 * (i * (n - i)) as f64).abs()).fold(0.0, f64::max);
                assert!(off < 1e-2 || s.status == Status::IterationLimit || s.status == Status::Stalled, "{max_products}: off by {off} {:?} {} {}", s.status, s.pg_norm, s.reference);
                assert!(max_products < 5000 || off < 1e-2, "{off} {:?}", s.status);
            }
        }
    }
}
