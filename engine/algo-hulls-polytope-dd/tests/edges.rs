mod common;
use common::*;
use polytope_dd::*;
use std::cell::Cell;

const L: Limits = Limits { max_rays: 200_000, max_bytes: 1 << 30, max_faces: 1_000_000, max_simplices: 100_000 };

#[test]
fn canonical_small_cases() {
    // the whole space
    let p = h(&hin(3, &[], &[]));
    assert_eq!((p.points().len(), p.lines().len(), p.rays().len(), p.inequalities().len(), p.dim()), (1, 3, 0, 0, 3));
    assert_eq!(p.points()[0], qs(&[0, 0, 0]));
    assert_eq!(fv(&p), [1, 0, 0, 0, 1]);
    assert_eq!(p.volume(&L, &go), Err(Error::Unbounded));
    assert_eq!(p, h(&hin(3, &[vec![0; 4], vec![5, 0, 0, 0]], &[vec![0; 4]])));
    // empty, in four ways
    let e = v(&vin(2, &[], &[], &[]));
    assert_eq!(e.inequalities(), [[-1, 0, 0].map(BigInt::from).to_vec()]);
    assert_eq!((e.dim(), fv(&e)), (-1, vec![1]));
    assert_eq!(vol(&e).volume, q(0, 1));
    assert_eq!(e, h(&hin(2, &[vec![-1, 1, 0], vec![0, -1, 0]], &[])));
    assert_eq!(e, h(&hin(2, &[], &[vec![1, 0, 0]])));
    assert_eq!(e, h(&hin(2, &[], &[vec![1, 1, 0], vec![2, 1, 0]])));
    assert_eq!(e, h(&back(&e).0));
    // a ray without a point gets the origin; a zero ray means nothing more
    let (p, r) = from_v(&vin(2, &[], &[vec![0, 0]], &[]), &L, &go).unwrap();
    assert!(r.origin_added && r.points.is_empty() && r.rays == [RowStatus::Redundant]);
    assert_eq!((p.dim(), p.points().to_vec()), (0, vec![qs(&[0, 0])]));
    // x >= 0, -x >= 0 is an equation
    let (p, r) = from_h(&hin(2, &[vec![0, 1, 1], vec![0, -2, -2]], &[]), &L, &go).unwrap();
    assert_eq!(p.equations(), [qs(&[0, 1, 1])]);
    assert_eq!(r.inequalities, [RowStatus::Implicit; 2]);
    assert!(p.inequalities().is_empty());
    // opposite rays make a line
    let (p, r) = from_v(&vin(2, &[vec![0, 5]], &[vec![1, 1], vec![-2, -2], vec![1, 1]], &[]), &L, &go).unwrap();
    assert_eq!((p.lines().to_vec(), p.points().to_vec()), (vec![qs(&[1, 1])], vec![qs(&[0, 5])]));
    assert_eq!(r.rays, [RowStatus::Implicit; 3]);
}

/// Rows that only touch P at infinity, or not at all, are redundant, also when an equation hides that.
#[test]
fn face_at_infinity() {
    use RowStatus::*;
    let rows = [vec![0, 1, 0], vec![5, 0, 0], vec![0, 0, 1], vec![0, 0, 0], vec![0, 3, 0], vec![1, 1, 0]];
    let (p, r) = from_h(&hin(2, &rows, &[]), &L, &go).unwrap();
    assert_eq!(p.inequalities().len(), 2);
    assert_eq!(r.inequalities, [Needed, Redundant, Needed, Redundant, DuplicateOf(0), Redundant]);
    // on the line y = 1: y >= 0 and x + y >= 1 (the same as x >= 0)
    let rows = [vec![0, 0, 1], vec![-1, 1, 1], vec![0, 1, 0], vec![-2, 0, 2]];
    let (p, r) = from_h(&hin(2, &rows, &[vec![-1, 0, 1], vec![2, 0, -2]]), &L, &go).unwrap();
    assert_eq!(p.inequalities(), [[0, 1, 0].map(BigInt::from).to_vec()]);
    assert_eq!(r.inequalities, [Redundant, Needed, DuplicateOf(1), Redundant]);
    assert_eq!(r.equations, [Needed, Redundant]);
}

#[test]
fn every_error() {
    let e = |i: HInput| from_h(&i, &L, &go).map(|_| ()).unwrap_err();
    assert_eq!(e(hin(0, &[], &[])), Error::BadDimension(0));
    assert_eq!(e(hin(usize::MAX, &[], &[])), Error::BadDimension(usize::MAX));
    assert_eq!(e(hin(2, &[vec![1, 2, 3], vec![1, 2]], &[])), Error::BadLength { list: "inequalities", row: 1, found: 2, expected: 3 });
    let zero = Q::new_raw(BigInt::from(1), BigInt::from(0));
    let i = VInput { dim: 1, points: vec![vec![zero]], ..Default::default() };
    assert_eq!(from_v(&i, &L, &go).unwrap_err(), Error::ZeroDenominator { list: "points", row: 0 });
    // an unreduced fraction with a negative denominator is a number like any other
    let odd = Q::new_raw(BigInt::from(-4), BigInt::from(-2));
    let p = v(&VInput { dim: 1, points: vec![vec![odd]], ..Default::default() });
    assert_eq!(p.points(), [qs(&[2])]);
    let c = cube(6);
    assert_eq!(from_h(&c, &Limits { max_rays: 63, ..L }, &go).unwrap_err(), Error::TooManyRays { count: 64 });
    assert!(from_h(&c, &Limits { max_rays: 64, ..L }, &go).is_ok());
    assert!(matches!(from_h(&c, &Limits { max_bytes: 5000, ..L }, &go).unwrap_err(), Error::TooMuchMemory { .. }));
    let p = h(&c);
    assert_eq!(p.f_vector(&Limits { max_faces: 100, ..L }, &go).unwrap_err(), Error::TooManyFaces { count: 101 });
    assert_eq!(p.volume(&Limits { max_faces: 10, ..L }, &go).unwrap_err(), Error::TooManyFaces { count: 11 });
    assert_eq!(p.triangulation(&Limits { max_simplices: 719, ..L }, &go).unwrap_err(), Error::TooManySimplices { count: 720 });
    assert_eq!(p.triangulation(&L, &go).unwrap().len(), 720);
    let flat = h(&hin(2, &[], &[vec![0, 1, 0]]));
    assert_eq!(flat.triangulation(&L, &go).unwrap_err(), Error::NotFullDimensional { dim: 1 });
    assert_eq!(h(&hin(2, &[], &[])).triangulation(&L, &go).unwrap_err(), Error::Unbounded);
}

/// Stopping at the k-th question gives Cancelled for every k, and the count is finite.
#[test]
fn cancel_everywhere() {
    let pts: Vec<Vec<i64>> = (0..12).map(|t: i64| (1..=4).map(|k| t.pow(k)).collect()).collect();
    let input = vin(4, &pts, &[], &[]);
    let p = v(&input);
    let hinput = back(&p).0;
    let run: [&dyn Fn(&dyn Fn() -> bool) -> Option<Error>; 6] = [
        &|c| from_v(&input, &L, c).err(),
        &|c| from_h(&hinput, &L, c).err(),
        &|c| p.f_vector(&L, c).err(),
        &|c| p.volume(&L, c).err(),
        &|c| p.triangulation(&L, c).err(),
        &|c| p.vertex_adjacency(c).err(),
    ];
    for f in run {
        let n = Cell::new(0usize);
        assert_eq!(f(&|| { n.set(n.get() + 1); false }), None);
        let total = n.get();
        assert!(total > 5);
        for k in 0..total.min(400) {
            let n = Cell::new(0usize);
            assert_eq!(f(&|| { n.set(n.get() + 1); n.get() > k }), Some(Error::Cancelled));
            assert_eq!(n.get(), k + 1);
        }
    }
}

#[test]
fn floats() {
    assert_eq!(rational_from_f64(0.1).unwrap(), Q::new(BigInt::from(3602879701896397i64), BigInt::from(36028797018963968i64)));
    assert_eq!(rational_from_f64(-2.5).unwrap(), q(-5, 2));
    assert_eq!(rational_from_f64(-0.0).unwrap(), q(0, 1));
    assert_eq!(rational_from_f64(5e-324).unwrap(), Q::new(BigInt::from(1), BigInt::from(1) << 1074usize));
    assert_eq!(rational_from_f64(f64::MAX).unwrap(), Q::from_integer(BigInt::from((1u64 << 53) - 1) << 971usize));
    for x in [f64::NAN, f64::INFINITY, f64::NEG_INFINITY] {
        assert_eq!(rational_from_f64(x), Err(Error::NotFinite));
    }
    // the warning in SPEC.md: a rotated square prism, rounded, has more than its 6 facets
    let mut pts = vec![];
    for k in 0..4 {
        let a = 0.3 + k as f64 * std::f64::consts::FRAC_PI_2;
        for z in [0.1, 0.7] {
            let x = [a.cos() + 0.3 * z, a.sin() - 0.7 * z, z + 0.1 * a.cos()];
            pts.push(x.map(|t| rational_from_f64(t).unwrap()).to_vec());
        }
    }
    let p = v(&VInput { dim: 3, points: pts, ..Default::default() });
    assert_eq!(p.points().len(), 8);
    assert!(p.inequalities().len() > 6);
}

/// Badly scaled: the same cube with axes scaled by 2^-1074 ... 2^1023 and by 2^20000.
#[test]
fn scales() {
    let s = [rational_from_f64(5e-324).unwrap(), rational_from_f64(f64::MAX).unwrap(), Q::from_integer(BigInt::from(1) << 20000usize)];
    let mut c = cube(3);
    for r in &mut c.inequalities {
        for i in 0..3 {
            r[i + 1] = &r[i + 1] / &s[i];
        }
    }
    let p = h(&c);
    assert_eq!(fv(&p), [1, 8, 12, 6, 1]);
    assert_eq!(vol(&p).volume, q(8, 1) * &s[0] * &s[1] * &s[2]);
    assert_eq!(v(&back(&p).1), p);
}

/// Deleting what the report calls redundant changes nothing if an added origin is kept as a point; without it the set can
/// become empty (SPEC.md, "Deleting together").
#[test]
fn deleting_with_added_origin() {
    let prune = |i: &VInput, keep_origin: bool| {
        let (p, r) = from_v(i, &L, &go).unwrap();
        let kept = |x: &[Vec<Q>], s: &[RowStatus]| -> Vec<Vec<Q>> {
            let gone = |s: &RowStatus| matches!(s, RowStatus::Redundant | RowStatus::DuplicateOf(_));
            x.iter().zip(s).filter(|(_, s)| !gone(s)).map(|(x, _)| x.clone()).collect()
        };
        let mut j = VInput {
            dim: i.dim,
            points: kept(&i.points, &r.points),
            rays: kept(&i.rays, &r.rays),
            lines: kept(&i.lines, &r.lines),
        };
        assert_eq!(r.origin_added, i.points.is_empty());
        if r.origin_added && keep_origin {
            j.points.push(vec![q(0, 1); i.dim]);
        }
        (p, v(&j))
    };
    for d in 1..=5 {
        let o = vec![0; d];
        for i in [vin(d, &[], &[o.clone()], &[]), vin(d, &[], &[], &[o.clone()]), vin(d, &[], &[o.clone(), o.clone()], &[o.clone()])] {
            let (p, x) = prune(&i, true);
            assert_eq!((p.dim(), &x), (0, &p));
            assert!(prune(&i, false).1.is_empty());
        }
    }
    let mut r = Rng(13 << 40);
    for t in 0..2000 {
        let d = 1 + t % 3;
        let mut rows = |k: u64| -> Vec<Vec<i64>> { (0..r.below(k)).map(|_| r.row(d, 1)).collect() };
        let i = vin(d, &rows(3), &rows(5), &rows(2));
        if i.points.len() + i.rays.len() + i.lines.len() > 0 {
            let (p, x) = prune(&i, true);
            assert_eq!(x, p, "{i:?}");
        }
    }
}

/// A number of exactly `bits` bits.
fn long(r: &mut Rng, bits: usize) -> BigInt {
    let mut x = BigInt::from(1);
    let mut have = 1;
    while have < bits {
        let k = (bits - have).min(32);
        x = (x << k) + BigInt::from(r.below(1 << k));
        have += k;
    }
    x
}
fn long_rows(r: &mut Rng, rows: usize, len: usize, bits: usize, fractions: bool) -> Vec<Vec<Q>> {
    let mut one = || {
        let n = long(r, bits);
        let n = if r.below(2) == 0 { -n } else { n };
        // unreduced, as a caller can give them
        Q::new_raw(n, if fractions { long(r, bits) } else { BigInt::from(1) })
    };
    (0..rows).map(|_| (0..len).map(|_| one()).collect()).collect()
}

/// The length of the output, as SPEC.md, "Cost" says; the bound for integers does not hold for fractions.
#[test]
fn length_of_output() {
    let mut r = Rng(17 << 40);
    let bits = 200usize;
    let longest = |p: &Polyhedron| {
        let whole = p.inequalities().iter().chain(p.rays()).flatten().map(|x| x.bits());
        let parts = p.points().iter().chain(p.equations()).chain(p.lines()).flatten().map(|x| x.numer().bits().max(x.denom().bits()));
        whole.chain(parts).max().unwrap() as usize
    };
    for d in 1..=8usize {
        // d * log2(d) from above
        let extra = d * (usize::BITS - (d - 1).leading_zeros()) as usize;
        for fractions in [false, true] {
            let points = long_rows(&mut r, d + 1, d, bits, fractions);
            let p = v(&VInput { dim: d, points, ..Default::default() });
            let inequalities = long_rows(&mut r, d, d + 1, bits, fractions);
            let h = h(&HInput { dim: d, inequalities, ..Default::default() });
            let (fv, fh) = if fractions { (d, d + 1) } else { (1, 1) };
            assert!(longest(&p) <= d * fv * bits + extra && longest(&h) <= d * fh * bits + extra, "{d}");
            if fractions && d > 2 {
                assert!(longest(&p) > (d + 1) * bits + extra);
            }
        }
    }
}

fn questions(f: &dyn Fn(&dyn Fn() -> bool)) -> usize {
    let n = Cell::new(0usize);
    f(&|| {
        n.set(n.get() + 1);
        false
    });
    n.get()
}

/// With long numbers the questions follow the length, not only the number of rows.
#[test]
fn questions_with_long_numbers() {
    let mut r = Rng(19 << 40);
    // reading the input: the limit ends the run at the first insertion that leaves two rays
    let tight = Limits { max_rays: 1, ..L };
    let points = long_rows(&mut r, 10, 4, 60_000, true);
    let i = VInput { dim: 4, points: points.clone(), ..Default::default() };
    let n = questions(&|c| assert!(matches!(from_v(&i, &tight, c), Err(Error::TooManyRays { .. }))));
    assert!(n > 100, "{n}");
    let i = HInput { dim: 3, inequalities: points, ..Default::default() };
    let n = questions(&|c| assert!(matches!(from_h(&i, &tight, c), Err(Error::TooManyRays { .. }))));
    assert!(n > 100, "{n}");
    // inserting, and the volume
    let i = VInput { dim: 3, points: long_rows(&mut r, 8, 3, 20_000, false), ..Default::default() };
    let n = questions(&|c| assert!(from_v(&i, &L, c).is_ok()));
    assert!(n > 100, "{n}");
    let p = v(&i);
    let n = questions(&|c| assert!(p.volume(&L, c).is_ok()));
    assert!(n > 100, "{n}");
}

/// The working lists of one face with many faces above it count as memory. (Its silences: a unit test in src/faces.rs.)
#[test]
fn memory_of_one_large_face() {
    let n = 1000i64;
    let p = v(&vin(2, &(0..n).map(|i| vec![i, i * i]).collect::<Vec<_>>(), &[], &[]));
    // the empty face and the vertices, then the limit; their storage alone is below the limit on bytes
    let lim = Limits { max_faces: n as usize + 1, ..L };
    assert_eq!(p.f_vector(&lim, &go), Err(Error::TooManyFaces { count: n as usize + 2 }));
    let r = p.f_vector(&Limits { max_bytes: 400_000, ..lim }, &go);
    assert!(matches!(r, Err(Error::TooMuchMemory { .. })), "{r:?}");
}

/// Comparing long equal rows is work that follows their number and their length.
#[test]
fn questions_when_comparing_long_rows() {
    let mut r = Rng(23 << 40);
    let (k, d, bits) = (2000usize, 11usize, 60_000usize);
    let mut row = long_rows(&mut r, 1, d + 1, bits, false).remove(0);
    // (so that reading a row needs no gcd)
    row[0] = q(1, 1);
    let hrep = |k: usize| {
        let i = HInput { dim: d, inequalities: vec![row.clone(); k], ..Default::default() };
        questions(&|c| assert!(from_h(&i, &L, c).is_ok()))
    };
    let vrep = |k: usize| {
        let i = VInput { dim: d + 1, rays: vec![row.clone(); k], ..Default::default() };
        questions(&|c| assert!(from_v(&i, &L, c).is_ok()))
    };
    // the cone is that of one row; k log2(k) / 2 comparisons at least, each of d numbers; a question after 2^20 words
    let more = (k * 10 / 2 * d * (bits / 64)) >> 20;
    assert!(more > 90);
    let (a, b) = (hrep(k) - hrep(1), vrep(k) - vrep(1));
    assert!(a > more && b > more, "{a} {b} {more}");
}

fn too_much(r: Result<Polyhedron, Error>) -> usize {
    match r {
        Err(Error::TooMuchMemory { bytes }) => bytes,
        r => panic!("{:?}", r.map(|p| p.points().len())),
    }
}

/// The numbers become longer while lines leave the basis; the limit on bytes is noticed there, not at the end.
#[test]
fn memory_while_lines_leave() {
    let mut r = Rng(29 << 40);
    let d = 12;
    let mut points: Vec<Vec<Q>> = (0..150i64)
        .map(|i| {
            let mut p = vec![q(0, 1); d];
            (p[d - 2], p[d - 1]) = (q(i * i, 1), q(i, 1));
            p
        })
        .collect();
    for z in (0..d - 2).rev() {
        let mut p = long_rows(&mut r, 1, d, 6000, false).remove(0);
        // (positive, so that these points come after the others and in this order)
        p.iter_mut().for_each(|x| *x = if *x < q(0, 1) { -x.clone() } else { x.clone() });
        p[..z].fill(q(0, 1));
        points.push(p);
    }
    let i = VInput { dim: d, points, ..Default::default() };
    let cap = 1 << 20;
    // one vector more than the limit at most: 13 numbers of at most 12 (6000 + 4) bits
    let bytes = too_much(from_v(&i, &Limits { max_bytes: cap, ..L }, &go).map(|x| x.0));
    assert!(bytes <= cap + 13 * (32 + 12 * 6004 / 8), "{bytes}");
}

/// Other lists that can be longer than the rays of the cone.
#[test]
fn memory_of_other_lists() {
    let cap = |max_bytes| Limits { max_bytes, ..L };
    let mut r = Rng(31 << 40);
    // the integer rows of the input: equal points, whose cone is small
    let p = long_rows(&mut r, 1, 12, 4000, true).remove(0);
    let i = VInput { dim: 12, points: vec![p; 40], ..Default::default() };
    assert!(from_v(&i, &L, &go).is_ok());
    assert!(too_much(from_v(&i, &cap(1_000_000), &go).map(|x| x.0)) < 1_200_000);
    // the values of a long redundant row at the 256 vertices of a cube
    let mut i = cube(8);
    let mut row = vec![q(1, 1); 9];
    row[0] = Q::from_integer(BigInt::from(1) << 60_000usize);
    i.inequalities.push(row);
    assert!(from_h(&i, &L, &go).is_ok());
    assert!(too_much(from_h(&i, &cap(500_000), &go).map(|x| x.0)) < 520_000);
    // facets that become long when they are reduced modulo a long equation: a cross-polytope in a hyperplane
    let d = 8;
    let inequalities = (0..1i64 << (d - 1))
        .map(|s| {
            let mut a: Vec<i64> = (0..d - 1).map(|j| 1 - 2 * (s >> j & 1)).collect();
            a.insert(0, 1);
            a.push(0);
            qs(&a)
        })
        .collect();
    let i = HInput { dim: d, inequalities, equations: long_rows(&mut r, 1, d + 1, 60_000, false) };
    let p = from_h(&i, &L, &go).unwrap().0;
    assert_eq!((p.inequalities().len(), p.points().len()), (128, 14));
    assert!(too_much(from_h(&i, &cap(4_000_000), &go).map(|x| x.0)) < 4_100_000);
}
