//! Known results, errors and limits.
use minkowski_convex::*;
use std::cell::Cell;

fn q(n: i64, d: i64) -> BigRational {
    BigRational::new(BigInt::from(n), BigInt::from(d))
}
fn cube(h: i64) -> Vec<[i64; 3]> {
    (0..8).map(|i| [i & 1, i >> 1 & 1, i >> 2].map(|b| h * (2 * b - 1))).collect()
}
fn octa(h: i64) -> Vec<[i64; 3]> {
    (0..6).map(|i| { let mut p = [0; 3]; p[i / 2] = if i % 2 == 0 { h } else { -h }; p }).collect()
}
fn facets(p: &Polyhedron) -> &[Facet] {
    match &p.shape { Shape::Solid(f) => f, _ => panic!("{:?}", p.shape) }
}
fn xy(p: &Polygon) -> Vec<[f64; 2]> {
    p.vertices.iter().map(|v| v.approx).collect()
}

#[test]
fn face_counts() {
    let s = |a: &[[i64; 3]], b: &[[i64; 3]]| {
        let r = sum3(&Points::I64(a), &Points::I64(b), &never).unwrap();
        (r.vertices.len(), facets(&r).len())
    };
    assert_eq!(s(&cube(1), &cube(3)), (8, 6));
    assert_eq!(s(&cube(1), &octa(1)), (24, 26)); // small rhombicuboctahedron's type
    assert_eq!(s(&octa(1), &cube(1)), (24, 26));
    assert_eq!(s(&octa(2), &octa(5)), (6, 8));
    let tet = [[0, 0, 0], [1, 0, 0], [0, 1, 0], [0, 0, 1]];
    let r = difference_body3(&Points::I64(&tet), &never).unwrap();
    assert_eq!((r.vertices.len(), facets(&r).len()), (12, 14)); // cuboctahedron
}

/// The sum of n segments in general position is a zonotope with n(n-1) facets and n(n-1)+2 vertices.
#[test]
fn zonotopes() {
    let mut z: Vec<[BigRational; 3]> = vec![[q(0, 1), q(0, 1), q(0, 1)]];
    for n in 1..=9i64 {
        let seg = [[0; 3], [1, n, n * n]];
        let r = sum3(&Points::Rat(&z), &Points::I64(&seg), &never).unwrap();
        z = r.vertices.iter().map(|v| v.exact.clone()).collect();
        match (n, &r.shape) {
            (1, Shape::Segment) | (2, Shape::Flat(_)) => {}
            (3.., Shape::Solid(f)) => {
                assert_eq!(f.len() as i64, n * (n - 1));
                assert!(f.iter().all(|f| f.cycle.len() == 4));
                assert_eq!(z.len() as i64, n * (n - 1) + 2);
            }
            _ => panic!(),
        }
    }
}

/// Upper bound 4mn - 9m - 9n + 26 of Fogel, Halperin, Weibel, theorem 3, for m, n facets.
#[test]
fn facet_bound() {
    let mut s = 1u64;
    let mut best = 0f64;
    for _ in 0..300 {
        let mut pts = |n: usize| -> Vec<[i64; 3]> {
            (0..n).map(|_| [0; 3].map(|_: i64| { s = s.wrapping_mul(5u64.pow(27)).wrapping_add(1); (s >> 40) as i64 % 1000 })).collect()
        };
        let (a, b) = (pts(8), pts(9));
        let o = [[0i64; 3]];
        let f = |x: &[[i64; 3]], y: &[[i64; 3]]| facets(&sum3(&Points::I64(x), &Points::I64(y), &never).unwrap()).len() as i64;
        let (m, n, k) = (f(&a, &o), f(&b, &o), f(&a, &b));
        assert!(k >= m && k >= n && k <= 4 * m * n - 9 * m - 9 * n + 26);
        best = best.max(k as f64 / (4 * m * n - 9 * m - 9 * n + 26) as f64);
    }
    assert!(best > 0.1);
}

#[test]
fn plane_by_hand() {
    let sq = [[0i64, 0], [1, 0], [1, 1], [0, 1], [0, 0]];
    let tri = [[0.0, 0.0], [0.5, 0.0], [0.0, 0.5]];
    let r = sum2(&Points::I64(&sq), &Points::F64(&tri), &never).unwrap();
    assert_eq!(xy(&r), [[0.0, 0.0], [1.5, 0.0], [1.5, 1.0], [1.0, 1.5], [0.0, 1.5]]);
    assert_eq!(r.vertices.iter().map(|v| v.pair).collect::<Vec<_>>(), [(0, 0), (1, 1), (2, 1), (2, 2), (3, 2)]);
    let o = obstacle2(&Points::I64(&sq), &Points::F64(&tri), &never).unwrap();
    assert_eq!(xy(&o), [[-0.5, 0.0], [0.0, -0.5], [1.0, -0.5], [1.0, 1.0], [-0.5, 1.0]]);
}

#[test]
fn meeting() {
    let m = |a: &[[i64; 2]], b: &[[i64; 2]]| meet2(&Points::I64(a), &Points::I64(b), &never).unwrap();
    let s = [[0, 0], [2, 0], [0, 2], [2, 2]];
    assert_eq!(m(&s, &[[1, 1]]), Side::In);
    assert_eq!(m(&s, &[[2, 1]]), Side::On);
    assert_eq!(m(&s, &[[3, 1]]), Side::Out);
    assert_eq!(m(&[[0, 0], [2, 2]], &[[0, 2], [2, 0]]), Side::In);
    assert_eq!(m(&[[0, 0], [2, 2]], &[[1, 1], [5, 5]]), Side::On);
    assert_eq!(m(&[[0, 0], [2, 2]], &[[3, 3], [5, 5]]), Side::Out);
    assert_eq!(m(&[[1, 1]], &[[1, 1]]), Side::On);
    let m = |a: &[[i64; 3]], b: &[[i64; 3]]| meet3(&Points::I64(a), &Points::I64(b), &never).unwrap();
    assert_eq!(m(&[[0, 0, 0], [2, 2, 0]], &[[0, 2, 0], [2, 0, 0]]), Side::On);
    assert_eq!(m(&[[0, 0, 0], [2, 2, 0]], &[[0, 2, 1], [2, 0, 1]]), Side::Out);
    assert_eq!(m(&cube(1), &[[0, 0, 0], [9, 9, 9]]), Side::In);
    assert_eq!(m(&cube(1), &[[1, 1, 1], [9, 9, 9]]), Side::On);
    assert_eq!(m(&cube(1), &[[2, 1, 1], [9, 9, 9]]), Side::Out);
}

#[test]
fn erosion_by_hand() {
    let e = |a: &[[i64; 2]], b: &[[i64; 2]]| erode2(&Points::I64(a), &Points::I64(b), &never).map(|e| e.approx);
    let r = [[0, 0], [6, 0], [6, 4], [0, 4]];
    assert_eq!(e(&r, &[[0, 0], [1, 1]]).unwrap(), [[0.0, 0.0], [5.0, 0.0], [5.0, 3.0], [0.0, 3.0]]);
    assert_eq!(e(&r, &[[0, 0], [0, 4]]).unwrap(), [[0.0, 0.0], [6.0, 0.0]]); // a segment
    assert_eq!(e(&r, &[[0, 0], [6, 0]]).unwrap(), [[0.0, 0.0], [0.0, 4.0]]); // an upright one
    assert_eq!(e(&r, &r).unwrap(), [[0.0, 0.0]]); // a point
    assert_eq!(e(&r, &[[0, 0], [0, 5]]).unwrap(), [[0.0; 2]; 0]); // nothing
    assert_eq!(e(&r, &[[0, 0], [7, 0]]).unwrap(), [[0.0; 2]; 0]);
    assert_eq!(e(&[[0, 0], [3, 3], [1, 1]], &r), Err(Error::NoArea));
    // a triangle loses a side: x + y <= 3 is redundant after the shift by a long B
    let t = [[0, 0], [4, 0], [4, 1], [1, 4], [0, 4]];
    assert_eq!(e(&t, &[[0, 0], [3, 0], [0, 3]]).unwrap(), [[0.0, 0.0], [1.0, 0.0], [1.0, 1.0], [0.0, 1.0]]);
}

#[test]
fn errors() {
    let (o, no) = ([[0i64; 2]], &[] as &[[i64; 2]]);
    let f = |x: f64| [[0.0, 0.0], [x, 1.0]];
    assert_eq!(sum2(&Points::I64(no), &Points::I64(&o), &never), Err(Error::Empty(Which::A)));
    assert_eq!(sum2(&Points::I64(&o), &Points::I64(no), &never), Err(Error::Empty(Which::B)));
    for x in [f64::NAN, f64::INFINITY, f64::NEG_INFINITY] {
        let e = Err(Error::NotFinite { which: Which::B, index: 1 });
        assert_eq!(sum2(&Points::I64(&o), &Points::F64(&f(x)), &never), e);
    }
    let bad = [[BigRational::new_raw(BigInt::from(1), BigInt::from(0)), q(0, 1)]];
    assert_eq!(meet2(&Points::Rat(&bad), &Points::I64(&o), &never), Err(Error::ZeroDenominator { which: Which::A, index: 0 }));
    // not reduced, negative denominator: 2/-4 = -1/2
    let odd = [[BigRational::new_raw(BigInt::from(2), BigInt::from(-4)), BigRational::new_raw(BigInt::from(0), BigInt::from(-9))]];
    let r = sum2(&Points::Rat(&odd), &Points::I64(&o), &never).unwrap();
    assert_eq!(r.vertices[0].exact, [q(-1, 2), q(0, 1)]);
}

#[test]
fn above_the_former_limits() {
    let line = |n: usize| (0..n as i64).map(|i| [i, 0]).collect::<Vec<_>>();
    let r = sum2(&Points::I64(&line(1_200_000)), &Points::I64(&line(2)), &never).unwrap();
    assert_eq!(xy(&r), [[0.0, 0.0], [1_200_000.0, 0.0]]);
    // hull vertices of a paraboloid piece: all points
    let par = |n: i64| (0..n * n).map(|i| [i % n, i / n, (i % n).pow(2) + (i / n).pow(2)]).collect::<Vec<_>>();
    let (a, b) = (par(18), par(20)); // 324 * 400 = 129600 pairs
    let (a, b) = (Points::I64(&a), Points::I64(&b));
    let r = sum3(&a, &b, &never).unwrap();
    // the caller's bound: exactly the vertices, and one less
    let n = r.vertices.len() as u64;
    assert_eq!(sum3_within(&a, &b, n, &never), Ok(r));
    assert_eq!(sum3_within(&a, &b, n - 1, &never), Err(Error::TooManyVertices));
    // long numbers
    let long = |k: usize| [[BigRational::from_integer(BigInt::from(1) << k), q(0, 1)]];
    let r = sum2(&Points::Rat(&long(200_000)), &Points::I64(&line(100_000)), &never).unwrap();
    assert_eq!(r.vertices[1].exact, [long(200_000)[0][0].clone() + q(99_999, 1), q(0, 1)]);
    assert_eq!(r.vertices[1].pair, (0, 99_999));
}

/// Cancelling at the first, second, ... question always gives `Cancelled` and nothing else.
#[test]
fn cancel() {
    let a: Vec<[f64; 3]> = (0..3000).map(|i| { let t = i as f64; [t.sin(), (1.7 * t).cos(), (0.3 * t).sin()] }).collect();
    let b: Vec<[f64; 2]> = a.iter().map(|p| [p[0], p[1]]).collect();
    let run = |stop: &dyn Fn() -> bool, k: usize| match k {
        0 => sum2(&Points::F64(&b), &Points::F64(&b), stop).err(),
        1 => erode2(&Points::F64(&b), &Points::F64(&b[..9]), stop).err(),
        _ => sum3(&Points::F64(&a), &Points::F64(&a[..9]), stop).err(),
    };
    for k in 0..3 {
        let asked = Cell::new(0);
        assert_eq!(run(&|| { asked.set(asked.get() + 1); false }, k), None);
        let n = asked.get();
        assert!(n > 3);
        for j in (1..=n).step_by(1 + n / 12) {
            let c = Cell::new(0);
            assert_eq!(run(&|| { c.set(c.get() + 1); c.get() == j }, k), Some(Error::Cancelled));
            assert_eq!(c.get(), j);
        }
    }
}

#[test]
fn rounding() {
    let two = |k: i32| if k >= 0 { BigRational::from_integer(BigInt::from(1) << k as usize) } else { BigRational::new(BigInt::from(1), BigInt::from(1) << (-k) as usize) };
    assert_eq!(nearest(&two(-1074)), 5e-324);
    assert_eq!(nearest(&two(-1075)), 0.0); // a tie, to even
    assert_eq!(nearest(&(two(-1075) + two(-2000))), 5e-324);
    assert_eq!(nearest(&(two(-1074) + two(-1075))), 1e-323);
    assert_eq!(nearest(&two(-5000)), 0.0);
    assert_eq!(nearest(&two(1023)), 2f64.powi(1023));
    assert_eq!(nearest(&two(1024)), f64::INFINITY);
    assert_eq!(nearest(&-(two(1024) - two(970))), f64::NEG_INFINITY); // the tie at the end of the range
    assert_eq!(nearest(&(two(1024) - two(970) - two(0))), f64::MAX);
    assert_eq!(nearest(&(two(53) + two(0))), 2f64.powi(53));
    assert_eq!(nearest(&(two(53) + two(0) + two(-60))), 2f64.powi(53) + 2.0);
    assert_eq!(nearest(&(two(-1022) - two(-1074))), f64::from_bits((1 << 52) - 1));
    let raw = |n: i64, d: i64| nearest(&BigRational::new_raw(BigInt::from(n), BigInt::from(d)));
    assert_eq!((raw(3, -6), raw(-4, -8), raw(0, -1)), (-0.5, 0.5, 0.0));
    assert!(raw(1, 0).is_nan() && raw(0, 0).is_nan());
    let m = [[f64::MAX, -0.0]];
    let r = sum2(&Points::F64(&m), &Points::F64(&m), &never).unwrap();
    assert_eq!(r.vertices[0].approx, [f64::INFINITY, 0.0]);
}

/// The work on a prism grows about in proportion to its vertices, counted in questions to `cancel` (about 4 times
/// for 4 times the points; 6 to 13 times when the newest triangle was taken first).
#[test]
fn prisms_are_not_quadratic() {
    let round = |i: i64, n: i64| { let t = std::f64::consts::TAU * i as f64 / n as f64; [t.cos(), t.sin()] };
    let parabola = |i: i64, _: i64| [i as f64, (i * i) as f64];
    let reciprocal = |i: i64, _: i64| [i as f64, 1.0 / (i + 1) as f64];
    let base: [&dyn Fn(i64, i64) -> [f64; 2]; 3] = [&round, &parabola, &reciprocal];
    for f in base {
        let asked = |n: i64| {
            let p: Vec<[f64; 3]> = (0..n).flat_map(|i| [0.0, 1.0].map(|z| { let [x, y] = f(i, n); [x, y, z] })).collect();
            let c = Cell::new(0u32);
            let r = sum3(&Points::F64(&p), &Points::I64(&[[0; 3]]), &|| { c.set(c.get() + 1); false }).unwrap();
            assert_eq!((r.vertices.len(), facets(&r).len()), (2 * n as usize, n as usize + 2));
            c.get()
        };
        let (few, many) = (asked(2500), asked(10_000));
        assert!(many < 5 * few, "{few} {many}");
    }
}
