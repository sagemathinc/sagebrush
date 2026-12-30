//! Results known by hand, errors, limits, cancellation. The wide testing is in check/run_checks.py.

use sb_cdt::*;
use std::cell::Cell;

fn tri(points: &[[f64; 2]], cons: &[[usize; 2]]) -> Triangulation {
    match triangulate(points, cons, &never) {
        Ok(Outcome::Triangulation(t)) => t,
        r => panic!("{r:?}"),
    }
}

const SQUARE: [[f64; 2]; 4] = [[0.0, 0.0], [1.0, 0.0], [1.0, 1.0], [0.0, 1.0]];

#[test]
fn square_is_fanned_from_the_smallest_corner() {
    let t = tri(&SQUARE, &[]);
    assert_eq!(t.triangles, [[0, 1, 2], [0, 2, 3]]);
    assert_eq!(t.neighbours, [[NONE, 1, NONE], [NONE, NONE, 0]]);
    assert_eq!((t.inside_rule, &t.inside[..]), (InsideRule::EvenOdd, &[false, false][..]));
    // the other diagonal as a constraint: the only one possible then
    let t = tri(&SQUARE, &[[3, 1]]);
    assert_eq!(t.triangles, [[0, 1, 3], [1, 2, 3]]);
    assert_eq!(t.constrained, [[true, false, false], [false, true, false]]);
    assert_eq!((t.inside_rule, &t.inside[..]), (InsideRule::Reachable, &[false, false][..]));
}

#[test]
fn constraint_reports() {
    // 4 is the centre, 5 repeats 0
    let mut p = SQUARE.to_vec();
    p.extend([[0.5, 0.5], [-0.0, 0.0]]);
    let t = tri(&p, &[[0, 2], [2, 5], [0, 5], [4, 2], [1, 3]]);
    assert_eq!(t.vertex_of, [0, 1, 2, 3, 4, 0]);
    let c = &t.constraints;
    assert_eq!(c.zero_length, [2]);
    assert_eq!(c.duplicates, [(1, 0)]);
    assert_eq!(c.runs().collect::<Vec<_>>(), [&[0, 4, 2][..], &[3, 4, 1]]);
    assert_eq!((c.split_vertices(0), c.split_vertices(3), c.split_vertices(2)), (&[4][..], &[][..], &[][..]));
    assert_eq!((c.vertices(3), c.vertices(99), c.piece_count()), (&[4, 2][..], &[][..], 4));
    assert_eq!(t.triangles.len(), 4);
}

#[test]
fn inside_rules() {
    let mut p = SQUARE.to_vec();
    p.extend([[0.25, 0.25], [0.75, 0.25], [0.5, 0.75], [2.0, 0.5]]);
    let outer = [[0, 1], [1, 2], [2, 3], [3, 0]];
    let hole = [[4, 5], [5, 6], [6, 4]];
    let t = tri(&p, &[&outer[..], &hole].concat());
    assert_eq!(t.inside_rule, InsideRule::EvenOdd);
    let area = |t: &Triangulation| -> f64 {
        let a = |v: &[u32; 3]| {
            let [a, b, c] = v.map(|i| p[i as usize]);
            ((b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])) / 2.0
        };
        t.triangles.iter().zip(&t.inside).filter(|x| *x.1).map(|x| a(x.0)).sum()
    };
    assert_eq!(area(&t), 0.875);
    // one dangling edge: the hole counts as inside now, what lies beyond the square does not
    let t = tri(&p, &[&outer[..], &hole, &[[1, 7]]].concat());
    assert_eq!((t.inside_rule, area(&t)), (InsideRule::Reachable, 1.0));
}

#[test]
fn crossings_are_exact() {
    let e = triangulate(&SQUARE, &[[0, 1], [2, 0], [2, 3], [1, 3], [0, 2]], &never).unwrap_err();
    assert_eq!(e.to_string(), "constraints 1 and 3 cross at (1/2, 1/2), which is not a vertex");
    let i = i64::MAX;
    let p = [[i, i], [-i, -i], [-i, i], [i, -i + 1]];
    let Err(Error::Crossing { first: 0, second: 1, x, y }) = triangulate_i64(&p, &[[0, 1], [3, 2]], &never) else {
        panic!();
    };
    // x = y on the first line; the second is (-i + 2 i s, i - (2 i - 1) s), so s = 2 i / (4 i - 1) and x = i / (4 i - 1)
    assert_eq!(x.to_string(), format!("{}/{}", i, 4 * i as i128 - 1));
    assert_eq!(x, y);
}

#[test]
fn collinear_and_tiny_inputs() {
    let run = |p: &[[f64; 2]], c: &[[usize; 2]]| match triangulate(p, c, &never) {
        Ok(Outcome::Collinear(c)) => c,
        r => panic!("{r:?}"),
    };
    assert_eq!(run(&[], &[]), Collinear { chain: vec![], vertex_of: vec![], constraints: run(&[], &[]).constraints });
    assert_eq!(run(&[[1.0, 2.0]; 3], &[[0, 2]]).chain, [0]);
    let r = run(&[[3.0, 3.0], [0.0, 0.0], [1.0, 1.0], [2.0, 2.0]], &[[0, 2], [1, 2]]);
    assert_eq!(r.chain, [1, 2, 3, 0]);
    assert_eq!(r.constraints.runs().collect::<Vec<_>>(), [&[1, 2, 3, 0]]);
    assert_eq!(r.constraints.split_vertices(0), [3]);
}

#[test]
fn bad_input_is_an_error() {
    let p = [[0.0, 0.0], [1.0, f64::NAN], [f64::INFINITY, 0.0]];
    assert_eq!(triangulate(&p, &[], &never), Err(Error::NonFinite { index: 1 }));
    assert_eq!(triangulate(&p[2..], &[], &never), Err(Error::NonFinite { index: 0 }));
    assert_eq!(triangulate(&SQUARE, &[[0, 1], [1, 4]], &never), Err(Error::IndexOutOfRange { constraint: 1 }));
    assert_eq!(triangulate(&[], &[[usize::MAX, 0]], &never), Err(Error::IndexOutOfRange { constraint: 0 }));
}

#[test]
fn polygon_errors() {
    let run = |r: &[&[[i64; 2]]]| triangulate_polygon_i64(r, &never);
    let sq = |x: i64, y: i64, s: i64| [[x, y], [x + s, y], [x + s, y + s], [x, y + s]];
    let outer = sq(0, 0, 10);
    assert_eq!(run(&[]), Err(Error::NoRings));
    assert_eq!(run(&[&[]]), Err(Error::RingTooShort { ring: 0 }));
    assert_eq!(run(&[&outer, &[[1, 1], [2, 2], [1, 1], [2, 2]]]), Err(Error::RingTooShort { ring: 1 }));
    assert_eq!(run(&[&outer, &sq(0, 0, 2)]), Err(Error::RingsTouch { edge: 0, point: 4 }));
    assert_eq!(run(&[&outer, &sq(5, 5, 5)]), Err(Error::RingsTouch { edge: 2, point: 6 }));
    // T-touches: from outside, from inside, and a ring with a spike
    assert_eq!(run(&[&outer, &[[10, 5], [12, 4], [12, 6]]]), Err(Error::RingsTouch { edge: 1, point: 4 }));
    assert_eq!(run(&[&outer, &[[10, 5], [8, 4], [8, 6]]]), Err(Error::RingsTouch { edge: 1, point: 4 }));
    assert_eq!(run(&[&[[0, 0], [4, 0], [2, 0]]]), Err(Error::RingsTouch { edge: 0, point: 2 }));
    assert_eq!(run(&[&outer, &sq(20, 0, 3)]), Err(Error::HoleOutside { ring: 1 }));
    assert_eq!(run(&[&outer, &sq(-5, -5, 30)]), Err(Error::HoleOutside { ring: 1 }));
    assert_eq!(run(&[&outer, &sq(3, 3, 2), &sq(1, 1, 8)]), Err(Error::HoleInHole { ring: 1 }));
    // the outer ring lies inside hole 2, so hole 1 is inside the outer ring and inside hole 2
    assert_eq!(run(&[&outer, &sq(3, 3, 2), &sq(-5, -5, 30)]), Err(Error::HoleInHole { ring: 1 }));
    assert!(matches!(run(&[&outer, &sq(8, 8, 5)]), Err(Error::Crossing { first: 1, second: 4, .. })));
    // bow tie
    let e = run(&[&[[0, 0], [4, 4], [4, 0], [0, 4]]]).unwrap_err();
    assert_eq!(e.to_string(), "constraints 0 and 2 cross at (2/1, 2/1), which is not a vertex");
}

#[test]
fn polygon_counts_and_neighbours() {
    // closed rings, a repeated point, a vertex with 180 degrees
    let outer = [[0.0, 0.0], [5.0, 0.0], [9.0, 0.0], [9.0, 9.0], [9.0, 9.0], [0.0, 9.0], [0.0, 0.0]];
    let hole = [[3.0, 3.0], [3.0, 6.0], [6.0, 6.0], [6.0, 3.0]];
    let r = triangulate_polygon(&[&outer, &hole], &never).unwrap();
    assert_eq!((r.vertices, r.triangles.len()), (9, 9 + 2 - 2));
    assert_eq!(r.vertex_of, [0, 1, 2, 3, 3, 5, 0, 7, 8, 9, 10]);
    assert_eq!(r.neighbours.iter().flatten().filter(|&&n| n == NONE).count(), 9);
}

#[test]
fn cancellation_at_every_stage() {
    // a dense strip crossed by a segment, next to many short constraints
    let mut p: Vec<[f64; 2]> = (0..30000).map(|i| [(i as f64 * 0.61803398875).fract(), if i % 2 == 0 { 0.1 } else { -0.1 } * (1.0 + (i % 97) as f64)]).collect();
    p.extend([[-1.0, 0.0], [2.0, 0.0]]);
    let n = p.len();
    let cons = [[n - 2, n - 1]];
    let polls = Cell::new(0u32);
    let count = || {
        polls.set(polls.get() + 1);
        false
    };
    let full = triangulate(&p, &cons, &count).unwrap();
    let total = polls.get();
    assert!(total > 100);
    for k in 0..40 {
        let stop_at = k * (total - 1) / 39;
        polls.set(0);
        let stop = || {
            polls.set(polls.get() + 1);
            polls.get() > stop_at
        };
        assert_eq!(triangulate(&p, &cons, &stop), Err(Error::Cancelled));
        assert_eq!(polls.get(), stop_at + 1);
    }
    assert_eq!(triangulate(&p, &cons, &never), Ok(full));
}

#[test]
fn every_pass_over_the_input_polls() {
    // on a line no triangle is ever made: only the passes over points and constraints can poll
    let polls = Cell::new(0usize);
    let count = |p: &[[i64; 2]], c: &[[usize; 2]]| {
        polls.set(0);
        let look = || {
            polls.set(polls.get() + 1);
            false
        };
        assert!(matches!(triangulate_i64(p, c, &look), Ok(Outcome::Collinear(_))));
        polls.get()
    };
    let n = 1usize << 18;
    let line: Vec<[i64; 2]> = (0..n as i64).map(|i| [i, 2 * i]).collect();
    assert!(count(&line, &[]) >= 4 * n / 2048);
    let cons: Vec<[usize; 2]> = (0..n).map(|i| [i * 7919 % 101, i * 104729 % 103]).collect();
    assert!(count(&line[..103], &cons) >= 10 * n / 2048);
}

#[test]
fn hidden_big_exponents() {
    // the whole f64 range in one input
    let m = f64::MAX;
    let e = 5e-324;
    let p = [[-m, -m], [m, -m], [m, m], [-m, m], [0.0, 0.0], [e, 0.0], [0.0, e], [e, e]];
    let t = tri(&p, &[[4, 7]]);
    assert_eq!(t.triangles.len(), 2 * 8 - 2 - 4);
    assert!(t.triangles.contains(&[4, 5, 7]) && t.triangles.contains(&[4, 7, 6]));
}

#[test]
fn the_example_of_scipy() {
    // points and result printed in the documentation of scipy.spatial.Delaunay (1.18): triangles [2, 3, 0], [3, 1, 0],
    // "triangle 0 is the only neighbor of triangle 1, and it's opposite to vertex 1 of triangle 1"
    let p = [[0.0, 0.0], [0.0, 1.1], [1.0, 0.0], [1.0, 1.0]];
    let t = tri(&p, &[]);
    assert_eq!(t.triangles, [[0, 2, 3], [0, 3, 1]]);
    assert_eq!(t.neighbours, [[NONE, 1, NONE], [NONE, NONE, 0]]);
}

#[test]
fn big_and_rational() {
    // the numbers come from Python's integers
    let (a, b) = (Big::shifted(-7, 130), Big::shifted(12345678901234567, 64));
    assert_eq!(a.to_decimal(), "-9527906273786276976974489008089509920768");
    assert_eq!(b.to_decimal(), "227737579107269797604959482409910272");
    assert_eq!(a.add(&b).to_decimal(), "-9527678536207169707176884048607100010496");
    assert_eq!(a.sub(&b).to_decimal(), "-9528134011365384246772093967571919831040");
    assert_eq!(b.sub(&a).to_decimal(), "9528134011365384246772093967571919831040");
    assert_eq!(b.mul(&b).to_decimal(), "51864404937639969024253751312461073013671242688976103799224639091113984");
    assert_eq!(a.mul(&b).to_decimal(), "-2169862308753054459747686472010126465705931290749743701764651534144709328896");
    assert_eq!(Big::shifted(i64::MIN, 64).to_decimal(), "-170141183460469231731687303715884105728");
    // 2^128 - 1 and back: a borrow and a carry through every limb
    let (one, top) = (Big::shifted(1, 0), Big::shifted(1, 128));
    let ones = top.sub(&one);
    assert_eq!(ones.to_decimal(), "340282366920938463463374607431768211455");
    assert_eq!(ones.add(&one), top);
    assert_eq!((a.signum(), Big::zero().signum(), b.signum(), a.neg().signum()), (-1, 0, 1, 1));
    assert_eq!((a.neg().add(&a), Big::zero().to_decimal(), Big::zero().neg()), (Big::zero(), "0".to_string(), Big::zero()));
    // the lines y = x / 3 and y = 1 - x meet at (3/4, 1/4)
    let r = triangulate_i64(&[[0, 0], [3, 1], [0, 1], [1, 0]], &[[0, 1], [2, 3]], &never);
    let Err(Error::Crossing { x, y, .. }) = r else { panic!() };
    let parts = |r: &Rational| (r.num.to_decimal(), r.den.to_decimal());
    assert_eq!((parts(&x), parts(&y)), (("3".into(), "4".into()), ("1".into(), "4".into())));
}

#[test]
fn texts_and_limits() {
    assert_eq!((MAX_POINTS, MAX_CONSTRAINTS, NONE, never()), (357913941, 4294967295, 4294967295, false));
    for (e, text) in [
        (Error::TooManyPoints, "more than 357913941 points"),
        (Error::TooManyConstraints, "more than 4294967295 constraints"),
        (Error::NonFinite { index: 3 }, "point 3 has a coordinate that is not finite"),
        (Error::IndexOutOfRange { constraint: 4 }, "constraint 4 names a point that does not exist"),
        (Error::Cancelled, "cancelled"),
        (Error::NoRings, "a polygon needs an outer ring"),
        (Error::RingTooShort { ring: 1 }, "ring 1 has fewer than three distinct vertices"),
        (Error::RingsTouch { edge: 5, point: 6 }, "point 6 touches the ring at edge 5"),
        (Error::HoleOutside { ring: 2 }, "hole 2 is not inside the outer ring"),
        (Error::HoleInHole { ring: 2 }, "hole 2 is inside another hole"),
        (Error::Internal("x"), "internal error: x"),
    ] {
        assert_eq!(e.to_string(), text);
    }
}

#[test]
fn polygons_refuse_and_stop_too() {
    let ring = [[0.0, 0.0], [1.0, 0.0], [f64::NEG_INFINITY, 1.0]];
    assert_eq!(triangulate_polygon(&[&ring[..2], &ring], &never), Err(Error::NonFinite { index: 4 }));
    // y = x^2 at 0..20000, closed from the last point to the first
    let bowl: Vec<[i64; 2]> = (0..20000).map(|i| [i, i * i]).collect();
    let polls = Cell::new(0u32);
    let count = |stop_at: u32| {
        polls.set(0);
        let look = || {
            polls.set(polls.get() + 1);
            polls.get() > stop_at
        };
        triangulate_polygon_i64(&[&bowl], &look)
    };
    assert_eq!(count(u32::MAX).unwrap().triangles.len(), 19998);
    let total = polls.get();
    for k in 0..20 {
        let stop_at = k * (total - 1) / 19;
        assert_eq!((count(stop_at), polls.get()), (Err(Error::Cancelled), stop_at + 1));
    }
}
