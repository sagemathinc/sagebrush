use super::*;

fn data(h: &[&[f64]], g: &[f64], l: &[f64], u: &[f64]) -> Data {
    Data { h: h.iter().map(|r| r.iter().copied().enumerate().collect()).collect(), g: g.to_vec(), l: l.to_vec(), u: u.to_vec() }
}

fn stated(d: &Data, x: &[f64], c: Convex) -> Stated {
    from(d, x, None, c)
}

fn from(d: &Data, x: &[f64], x0: Option<&[f64]>, c: Convex) -> Stated {
    let start: Vec<f64> = (0..x.len()).map(|j| x0.map_or(0.0, |v| v[j]).max(d.l[j]).min(d.u[j])).collect();
    let (t, f) = (d.numbers(x, c).unwrap(), d.numbers(&start, Convex::Unknown).unwrap());
    Stated {
        tol: 1e-8,
        objective: t.objective,
        start_objective: f.objective,
        pg_norm: t.pg_norm,
        start_pg_norm: f.pg_norm,
        reference: size_of(&t.parts[0], 1e-16 * f.pg_norm, 1e-15 * t.rounding[0] / 1e-8, t.none_left),
        scaled_pg_norm: t.scaled.0,
        scaled_reference: size_of(&t.parts[1], 1e-16 * f.scaled.0, 1e-15 * t.rounding[1] / 1e-8, t.none_left),
        gap: t.gap,
        projected_gradient: t.pg,
    }
}

/// min x1^2 + x2^2 - x1 x2 - 3 x1 + 4 x2 on 0 <= x <= 1: x = (1, 0), r = (-1, 3).
fn box2() -> Data {
    data(&[&[2.0, -1.0], &[-1.0, 2.0]], &[-3.0, 4.0], &[0.0; 2], &[1.0; 2])
}

#[test]
fn a_right_answer_and_broken_ones() {
    let d = box2();
    d.check().unwrap();
    let x = [1.0, 0.0];
    let c = Convex::Dominant;
    let s = stated(&d, &x, c);
    assert!(s.objective == -2.0 && s.gap == 0.0 && s.pg_norm == 0.0);
    let opt = |x: &[f64], x0: Option<&[f64]>, s: &Stated| d.optimal(x, x0, c, s, 1e-8, 0.0, 1e-8, 0.0);
    opt(&x, None, &s).unwrap();
    // a wrong sign of a multiplier: r_1 = -3 at the lower bound
    let bad = [0.0, 0.0];
    assert!(matches!(opt(&bad, None, &stated(&d, &bad, c)), Err(Refused::Gradient(..))));
    // at the upper bound with r_2 = 5
    let bad = [1.0, 1.0];
    assert!(matches!(d.converged(&bad, Some(&bad), c, &from(&d, &bad, Some(&bad), c), 1e-8, 0.0), Err(Refused::Gradient(..))));
    // above the start
    let bad = [0.5, 0.0];
    assert!(matches!(d.point(&bad, Some(&x), c, &from(&d, &bad, Some(&x), c)), Err(Refused::Above(..))));
    // one bit outside
    assert!(matches!(opt(&[1.0 + f64::EPSILON, 0.0], None, &s), Err(Refused::Outside(0))));
    assert!(matches!(opt(&[1.0, -5e-324], None, &s), Err(Refused::Outside(1))));
    assert!(matches!(opt(&[f64::NAN, 0.0], None, &s), Err(Refused::Outside(0))));
    // small beside the gradient of another variable, but not in its own units: x_2 is off by all of its size
    let e = data(&[&[1e14, 0.0], &[0.0, 1.0]], &[-1e14, -1.0], &[-9.0; 2], &[9.0; 2]);
    assert!(matches!(e.converged(&[1.0, 0.0], None, c, &stated(&e, &[1.0, 0.0], c), 1e-8, 0.0), Err(Refused::Gradient(v, _)) if v == 1.0));
    e.converged(&[1.0, 0.0], None, c, &stated(&e, &[1.0, 0.0], c), 1e-8, 1.0).unwrap();
    // numbers that are stated wrongly
    assert!(matches!(opt(&x, None, &Stated { objective: -2.000001, ..s.clone() }), Err(Refused::Stated("objective", ..))));
    assert!(matches!(opt(&x, None, &Stated { reference: 6.0, ..s.clone() }), Err(Refused::Stated("reference", ..))));
    assert!(matches!(opt(&x, None, &Stated { pg_norm: 1.0, ..s.clone() }), Err(Refused::Stated("pg_norm", ..))));
    let near = [1.0, 1e-9];
    let t = stated(&d, &near, c);
    assert!(t.gap > 0.0 && t.pg_norm > 0.0);
    assert!(matches!(d.point(&near, None, c, &Stated { gap: 0.5 * t.gap, ..t.clone() }), Err(Refused::Stated("gap", ..))));
    assert!(matches!(d.point(&near, None, c, &Stated { pg_norm: 0.5 * t.pg_norm, ..t.clone() }), Err(Refused::Stated("pg_norm", ..))));
    assert!(matches!(d.point(&near, None, c, &Stated { gap: f64::NAN, ..t.clone() }), Err(Refused::Stated("gap", ..))));
    // a small projected gradient with a large gap: H = 1e-9 I, x = 0 for the best point -1 (value -5e-10)
    let e = data(&[&[1e-9]], &[1e-9], &[-10.0], &[10.0]);
    let s = stated(&e, &[0.0], c);
    assert!((s.gap - 5e-10).abs() < 1e-20);
    e.converged(&[0.0], None, c, &s, 1e-8, 1e-8).unwrap();
    assert!(matches!(e.optimal(&[0.0], None, c, &s, 1e-8, 1e-8, 1e-8, 0.0), Err(Refused::Gap(..))));
    // nothing known about convexity: no gap
    assert_eq!(stated(&d, &x, Convex::Unknown).gap, INF);
    let n = data(&[&[1.0, 2.0], &[2.0, 1.0]], &[0.0; 2], &[-1.0; 2], &[1.0; 2]);
    assert!(matches!(n.numbers(&[0.0; 2], c), Err(Refused::NotDominant(0))));
    assert_eq!(data(&[&[1.0, 2.0], &[0.0, 1.0]], &[0.0; 2], &[0.0; 2], &[0.0; 2]).check(), Err(Refused::NotSymmetric(1, 0)));
    assert_eq!(Data { g: vec![1.0], ..Default::default() }.check(), Err(Refused::Malformed));
}

#[test]
fn rays() {
    let h: &[&[f64]] = &[&[1.0, -1.0], &[-1.0, 1.0]];
    let d = data(h, &[-1.0, 0.0], &[0.0; 2], &[INF; 2]);
    d.ray(&[0.0; 2], &[1.0, 1.0], 0.0, -1.0, 0.0).unwrap();
    assert!(matches!(d.ray(&[0.0; 2], &[1.0, 1.0], -1.0, -1.0, 0.0), Err(Refused::Stated("curvature", ..))));
    assert!(matches!(d.ray(&[0.0; 2], &[1.0, 1.0], 0.0, -2.0, 0.0), Err(Refused::Stated("slope", ..))));
    // curvature 1 with a slope: a least point exists on it
    assert!(matches!(d.ray(&[0.0; 2], &[1.0, 0.0], 1.0, -1.0, 0.0), Err(Refused::NoProof(..))));
    assert!(matches!(d.ray(&[0.0; 2], &[1.0, 0.0], 1.0, -1.0, 1e-15), Err(Refused::NoProof(..))));
    // d'Hd = 0 but Hd isn't: the slope depends on the point
    let z = data(&[&[0.0, 4.0], &[4.0, 2.0]], &[7.0, 0.0], &[-INF, -3.0], &[INF, 3.0]);
    z.ray(&[0.0, 3.0], &[-1.0, 0.0], 0.0, -19.0, 0.0).unwrap();
    assert!(matches!(z.ray(&[0.0, -3.0], &[-1.0, 0.0], 0.0, 5.0, 0.0), Err(Refused::NoProof(..))));
    assert!(matches!(z.ray(&[0.0, -3.0], &[-1.0, 0.0], 0.0, -19.0, 0.0), Err(Refused::Stated("slope", ..))));
    // finite, but far away, on either side
    let mut far = d.clone();
    far.u[1] = 1e300;
    assert_eq!(far.ray(&[0.0; 2], &[1.0, 1.0], 0.0, -1.0, 0.0), Err(Refused::Direction(1)));
    assert_eq!(d.ray(&[0.0; 2], &[-1.0, -1.0], 0.0, 1.0, 0.0), Err(Refused::Direction(0)));
    // no slope, or upwards
    let up = data(h, &[1.0, 0.0], &[0.0; 2], &[INF; 2]);
    assert!(matches!(up.ray(&[0.0; 2], &[1.0, 1.0], 0.0, 1.0, 0.0), Err(Refused::NoProof(..))));
    // a defect of the size of rounding is accepted as a defect, not as a proof
    let e = f64::EPSILON;
    let near = data(&[&[1.0 + e, -1.0], &[-1.0, 1.0]], &[-1.0, 0.0], &[0.0; 2], &[INF; 2]);
    assert!(matches!(near.ray(&[0.0; 2], &[1.0, 1.0], e, -1.0, 0.0), Err(Refused::NoProof(..))));
    near.ray(&[0.0; 2], &[1.0, 1.0], e, -1.0, 0.6e-16).unwrap();
    assert!(matches!(near.ray(&[0.0; 2], &[1.0, 1.0], e, -1.0, 1e-17), Err(Refused::NoProof(..))));
    let up = Data { g: vec![1.0, 0.0], ..near };
    assert!(matches!(up.ray(&[0.0; 2], &[1.0, 1.0], e, 1.0, 0.6e-16), Err(Refused::NoProof(..))));
    let n = data(&[&[1.0, 2.0], &[2.0, 1.0]], &[0.0; 2], &[-1.0; 2], &[1.0; 2]);
    n.negative(&[1.0, -1.0], -2.0).unwrap();
    assert!(n.negative(&[1.0, 1.0], -6.0).is_err() && n.negative(&[1.0, -1.0], -3.0).is_err() && n.negative(&[0.0, 0.0], 0.0).is_err());
}

#[test]
fn enumeration() {
    let (l, u) = (vec![Some(0); 2], vec![Some(1); 2]);
    let (f, x) = exact::least(&[vec![2, -1], vec![-1, 2]], &[-3, 4], &l, &u).unwrap();
    assert!(f == (-2, 1) && x == [vec![(1, 1), (0, 1)]]);
    // concave: both ends
    let (f, x) = exact::least(&[vec![-2]], &[0], &[Some(-3)], &[Some(3)]).unwrap();
    assert!(f == (-9, 1) && x.len() == 2);
    let (f, x) = exact::least(&[vec![4]], &[-3], &[None], &[None]).unwrap();
    assert!(f == (-9, 8) && x == [vec![(3, 4)]] && exact::float(f) == -1.125);
}

#[test]
fn sor() {
    let (x, c) = box2().sor(1.2, 1000, 1e-15);
    assert!(x == [1.0, 0.0] && c <= 1e-15);
}

/// Every stated number, too small or too large.
#[test]
fn numbers_that_are_stated_wrongly() {
    let d = box2();
    let (x, x0) = ([1.0, 1e-9], [0.5, 0.5]);
    let c = Convex::Dominant;
    let s = from(&d, &x, Some(&x0), c);
    d.point(&x, Some(&x0), c, &s).unwrap();
    assert!((s.gap - 3e-9).abs() < 1e-15, "{}", s.gap);
    let refused = |t: Stated| matches!(d.point(&x, Some(&x0), c, &t), Err(Refused::Stated(..)));
    // (at most the simple bound: what a solver can state, not twice the exact maximum)
    assert!(refused(Stated { gap: 1.9 * s.gap, ..s.clone() }));
    for gap in [9e-9, 1e300, INF, 2.9e-9, -1.0, f64::NAN] {
        assert!(refused(Stated { gap, ..s.clone() }), "{gap}");
    }
    for f in [0.0, 0.99, 1.01, INF, f64::NAN] {
        assert!(refused(Stated { objective: f * s.objective, ..s.clone() }));
        assert!(refused(Stated { start_objective: f * s.start_objective, ..s.clone() }));
        assert!(refused(Stated { pg_norm: f * s.pg_norm, ..s.clone() }));
        assert!(refused(Stated { start_pg_norm: f * s.start_pg_norm, ..s.clone() }));
        assert!(refused(Stated { reference: f * s.reference, ..s.clone() }));
        assert!(refused(Stated { scaled_pg_norm: f * s.scaled_pg_norm, ..s.clone() }));
        assert!(refused(Stated { scaled_reference: f * s.scaled_reference, ..s.clone() }));
        assert!(refused(Stated { projected_gradient: vec![0.0, f * s.projected_gradient[1]], ..s.clone() }));
    }
    assert_eq!(d.point(&x, Some(&x0), c, &Stated { projected_gradient: vec![0.0], ..s.clone() }).unwrap_err(), Refused::Malformed);
    assert_eq!(d.point(&x, Some(&[0.5]), c, &s).unwrap_err(), Refused::Malformed);
    // a bound and a curvature that both matter: the exact maximum is 3/8 of r^2, both simple bounds are r^2 / 2
    let e = data(&[&[1.0]], &[0.0], &[0.5], &[2.0]);
    let t = from(&e, &[1.0], Some(&[1.0]), c);
    assert_eq!(t.gap, 0.375);
    e.point(&[1.0], Some(&[1.0]), c, &Stated { gap: 0.5, ..t.clone() }).unwrap();
    assert!(e.point(&[1.0], Some(&[1.0]), c, &Stated { gap: 0.51, ..t }).is_err());
    // a ray from a point outside the box, or from none
    let r = data(&[&[0.0]], &[-1.0], &[0.0], &[INF]);
    r.ray(&[0.0], &[1.0], 0.0, -1.0, 0.0).unwrap();
    assert_eq!(r.ray(&[-5.0], &[1.0], 0.0, -1.0, 0.0), Err(Refused::Outside(0)));
    assert_eq!(r.ray(&[f64::NAN], &[1.0], 0.0, -1.0, 0.0), Err(Refused::Outside(0)));
    assert_eq!(r.ray(&[INF], &[1.0], 0.0, -1.0, 0.0), Err(Refused::Outside(0)));
}

/// A cost of a variable that is held does not count, its load on the others does.
#[test]
fn what_the_gradient_is_compared_with() {
    let c = Convex::Assumed(0.0);
    let h: &[&[f64]] = &[&[2.0, 1.0, 0.0], &[1.0, 2.0, 1.0], &[0.0, 1.0, 2.0]];
    let d = data(h, &[-4.0, -4.0, 1e9], &[0.0; 3], &[INF; 3]);
    let s = stated(&d, &[0.0; 3], c);
    assert_eq!(s.reference, 32f64.sqrt());
    assert!(matches!(d.converged(&[0.0; 3], None, c, &s, 1e-8, 0.0), Err(Refused::Gradient(..))));
    // held at 5: the load on x_2 is 5, and the product of the other two is (3, 3)
    let d = data(h, &[0.0, 0.0, 1e9], &[0.0, 0.0, 5.0], &[INF; 3]);
    assert_eq!(stated(&d, &[1.0, 1.0, 5.0], c).reference, 5.0);
    assert!((stated(&d, &[2.0, 2.0, 5.0], c).reference - 72f64.sqrt()).abs() < 1e-14);
}

/// The sum of |g_j x_j| is above the largest f64, the gap is not: 1e-8 times infinity allows nothing.
#[test]
fn a_size_that_overflows() {
    let h: &[&[f64]] = &[&[0.0; 4], &[0.0; 4], &[0.0, 0.0, 1.0, -1.0], &[0.0, 0.0, -1.0, 1.0]];
    let d = data(h, &[-1e150, 1e150, 1e141, 1e141], &[0.0, 1.2e158, -1e166, -1e166], &[1.2e158, 2.4e158, 1e166, 1e166]);
    let x = [1.2e158, 1.2e158, 0.0, 0.0];
    let s = from(&d, &x, Some(&x), Convex::Dominant);
    assert!(s.gap > 1.9e307 && s.gap < INF && d.numbers(&x, Convex::Dominant).unwrap().size == f64::MAX);
    let opt = |gap_rel, tol_abs| d.optimal(&x, Some(&x), Convex::Dominant, &s, 1e-8, tol_abs, gap_rel, 0.0);
    assert!(matches!(opt(1e-8, 1e142), Err(Refused::Gap(..))));
    opt(0.2, 1e142).unwrap();
}

/// Of the variables that are left the load of a held one is no part of their product: here x_1 = 1e9 is fixed and x_2 wrong by 1/2.
#[test]
fn a_large_load() {
    let e = |g1: f64, u1: f64| data(&[&[2.0, 1.0], &[1.0, 2.0]], &[g1, -1e9 - 1.0], &[1e9, -INF], &[u1, INF]);
    // fixed; held; held with a multiplier of 0
    for d in [e(0.0, 1e9), e(0.0, INF), e(-2e9, INF)] {
        let s = stated(&d, &[1e9, 0.0], Convex::Dominant);
        assert!(s.pg_norm == 1.0 && s.reference < 1e3, "{}", s.reference);
        assert!(matches!(d.converged(&[1e9, 0.0], None, Convex::Dominant, &s, 1e-8, 0.0), Err(Refused::Gradient(..))));
    }
    let d = e(0.0, 1e9);
    let s = stated(&d, &[1e9, 0.5], Convex::Dominant);
    d.optimal(&[1e9, 0.5], None, Convex::Dominant, &s, 1e-8, 0.0, 1e-8, 0.0).unwrap();
}

/// A ray with a defect needs a slope below -1e-8 of its terms; an entry that is there twice is not a matrix.
#[test]
fn a_ray_with_a_weak_slope() {
    let e = f64::EPSILON;
    let d = |t: f64| data(&[&[1.0, -1.0], &[-1.0, 1.0 + 4.0 * e]], &[1.0, -1.0 - t], &[-INF; 2], &[INF; 2]);
    let (weak, clear) = (d(1e-12), d(1e-6));
    let slope = |d: &Data| d.g[0] + d.g[1];
    assert!(matches!(weak.ray(&[0.0; 2], &[1.0, 1.0], 4.0 * e, slope(&weak), 1e-14), Err(Refused::NoProof(..))));
    clear.ray(&[0.0; 2], &[1.0, 1.0], 4.0 * e, slope(&clear), 1e-14).unwrap();
    // a clear slope, but a curvature that is no rounding, whatever defect is stated
    let round = data(&[&[1.0]], &[-1.0], &[-INF], &[INF]);
    assert!(matches!(round.ray(&[0.0], &[1.0], 1.0, -1.0, 1.0), Err(Refused::NoProof(..))));
    let mut twice = box2();
    twice.h[0] = vec![(0, 2.0), (1, -1.0), (1, -1.0)];
    assert_eq!(twice.check(), Err(Refused::Malformed));
}

/// Tolerances whose product overflows allow no infinite gap: nothing is known about the value then.
#[test]
fn an_infinite_gap_is_never_enough() {
    let d = data(&[&[1e-3]], &[1.0], &[-INF], &[INF]);
    let s = stated(&d, &[-1.0], Convex::Unknown);
    for (gap_rel, gap_abs) in [(f64::MAX, 0.0), (0.0, f64::MAX), (f64::MAX, f64::MAX)] {
        assert!(matches!(d.optimal(&[-1.0], None, Convex::Unknown, &s, 1e-8, 2.0, gap_rel, gap_abs), Err(Refused::Gap(..))));
    }
}
