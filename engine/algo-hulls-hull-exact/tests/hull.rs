//! Tests through the public interface.  The exact certificate and the brute force were programs of their own; tests/fixed.py is one of them.
use hull_exact::*;

struct Rng(u64);
impl Rng {
    fn next(&mut self) -> u64 {
        self.0 ^= self.0 << 13;
        self.0 ^= self.0 >> 7;
        self.0 ^= self.0 << 17;
        self.0
    }
    fn below(&mut self, m: u64) -> i64 {
        ((self.next() as u128 * m as u128) >> 64) as i64
    }
    fn unit(&mut self) -> f64 {
        (self.next() >> 11) as f64 / (1u64 << 53) as f64
    }
}

fn run(p: Coords, dim: usize) -> Hull {
    hull(p, dim, &Options::default(), &mut || false).unwrap()
}
fn q(n: i64, d: i64) -> BigRational {
    BigRational::new(BigInt::from(n), BigInt::from(d))
}
fn ints(v: &[i64]) -> Vec<BigInt> {
    v.iter().map(|&x| BigInt::from(x)).collect()
}

#[test]
fn a_cube_by_hand() {
    // the points of {0,1,2}^3 in the order z, y, x of the index
    let p: Vec<i64> = (0..27).flat_map(|i| [i % 3, i / 3 % 3, i / 9]).collect();
    let h = run(Coords::I64(&p), 3);
    assert_eq!((h.rank, &h.f_vector[..]), (3, &[1, 8, 12, 6, 1][..]));
    assert_eq!(h.vertices, [0, 18, 6, 24, 2, 20, 8, 26]);
    // first facet: x = 0, seen from outside
    assert_eq!(h.facets[0].cycle, [0, 1, 3, 2]);
    assert_eq!(h.facets[0].normal, ints(&[-1, 0, 0]));
    assert_eq!((h.facets[5].normal.clone(), h.facets[5].offset.clone()), (ints(&[1, 0, 0]), q(2, 1)));
    assert!(h.facets.iter().all(|f| f.area == 4.0 && f.area_squared == q(16, 1)));
    let m = h.measures.unwrap();
    assert_eq!((m.volume, m.volume_f64, m.centroid), (q(8, 1), 8.0, vec![q(1, 1); 3]));
    let b = h.boundary.unwrap();
    // 26 points on the boundary, 8 of them vertices; 12 in edges and 6 in facets
    assert_eq!(b.iter().filter(|x| x.dim == 1).count(), 12);
    assert_eq!(b.iter().filter(|x| x.dim == 2).count(), 6);
    assert_eq!(b.len(), 18);
    assert!(h.equations.is_empty());
}

#[test]
fn low_ranks_by_hand() {
    let none = run(Coords::F64(&[]), 3);
    assert_eq!((none.rank, none.f_vector, none.equations), (-1, vec![1], vec![vec![q(0, 1), q(0, 1), q(0, 1), q(1, 1)]]));
    assert_eq!(none.lattice.unwrap(), Lattice { levels: vec![vec![vec![]]], covers: vec![] });
    let one = run(Coords::I64(&[7, 5, 7, 5]), 2);
    assert_eq!((one.rank, &one.vertices[..], &one.f_vector[..]), (0, &[0][..], &[1, 1][..]));
    assert_eq!(one.boundary.unwrap(), [BoundaryPoint { index: 1, dim: 0, face: 0 }]);
    // a segment from (0,0,0) to (2,4,6), x = z/3, y = 2z/3
    let seg = run(Coords::I64(&[1, 2, 3, 2, 4, 6, 0, 0, 0, 0, 0, 0]), 3);
    assert_eq!((seg.rank, &seg.vertices[..]), (1, &[2, 1][..]));
    assert_eq!(seg.equations, vec![vec![q(1, 1), q(0, 1), q(-1, 3), q(0, 1)], vec![q(0, 1), q(1, 1), q(-2, 3), q(0, 1)]]);
    let m = seg.measures.unwrap();
    assert_eq!((m.volume, m.measure_squared, m.centroid), (q(0, 1), q(56, 1), vec![q(1, 1), q(2, 1), q(3, 1)]));
    // a triangle in the plane x + y + z = 1
    let tri = run(Coords::I64(&[0, 0, 1, 0, 1, 0, 1, 0, 0]), 3);
    assert_eq!((tri.rank, &tri.cycle[..], tri.normal), (2, &[0, 2, 1][..], Some(ints(&[1, 1, 1]))));
    assert_eq!(tri.equations, vec![vec![q(1, 1); 4]]);
    assert_eq!(tri.measures.unwrap().measure_squared, q(3, 4));
}

#[test]
fn doubles_are_exact() {
    // 0.1 + 0.2 != 0.3: the point is not on the line, by 2^-54
    let h = run(Coords::F64(&[0.0, 0.0, 1.0, 1.0, 0.3, 0.1 + 0.2]), 2);
    assert_eq!(h.rank, 2);
    let h = run(Coords::F64(&[0.0, 0.0, 1.0, 1.0, 0.3, 0.3]), 2);
    assert_eq!(h.rank, 1);
}

#[test]
fn errors() {
    let e = |p: Coords, d| hull(p, d, &Options::default(), &mut || false).unwrap_err();
    assert_eq!(e(Coords::I64(&[1]), 0), HullError::Dimension(0));
    assert_eq!(e(Coords::I64(&[1]), usize::MAX), HullError::Dimension(usize::MAX));
    assert_eq!(e(Coords::F64(&[1.0, f64::NAN, 1.0]), 2), HullError::Length);
    assert_eq!(e(Coords::F64(&[1.0, 2.0, f64::NEG_INFINITY]), 3), HullError::NotFinite(2));
    let bad = [q(1, 2), BigRational::new_raw(BigInt::from(1), BigInt::from(0))];
    assert_eq!(e(Coords::Rat(&bad), 2), HullError::Denominator(1));
    assert_eq!(hull(Coords::I64(&[1, 2]), 2, &Options::default(), &mut || true).unwrap_err(), HullError::Cancelled);
}

fn sphere(n: usize, r: &mut Rng) -> Vec<f64> {
    let mut v = Vec::new();
    while v.len() < 3 * n {
        let p = [r.unit() * 2.0 - 1.0, r.unit() * 2.0 - 1.0, r.unit() * 2.0 - 1.0];
        let s = (p[0] * p[0] + p[1] * p[1] + p[2] * p[2]).sqrt();
        if s > 0.1 && s < 1.0 {
            v.extend(p.map(|x| x / s));
        }
    }
    v
}

/// Every cancel check, answered with "stop", ends the call with the error; and there are enough of them.
#[test]
fn cancelled_at_every_check() {
    let mut r = Rng(5);
    let ball = sphere(3000, &mut r);
    let grid: Vec<i64> = (0..13 * 13 * 13).flat_map(|i| [i % 13, i / 13 % 13, i / 169]).collect();
    let rat: Vec<BigRational> = (0..120).map(|i| q(i * i % 101, i + 1)).collect();
    for (p, d) in [(Coords::F64(&ball), 3), (Coords::F64(&ball), 2), (Coords::I64(&grid), 3), (Coords::Rat(&rat), 3)] {
        let mut total = 0;
        hull(p, d, &Options::default(), &mut || {
            total += 1;
            false
        })
        .unwrap();
        assert!(total > 20, "{total}");
        for stop in (0..total).step_by((total / 150).max(1)) {
            let mut k = 0;
            let e = hull(p, d, &Options::default(), &mut || {
                k += 1;
                k > stop
            });
            assert_eq!(e.unwrap_err(), HullError::Cancelled, "check {stop} of {total}");
        }
    }
}

fn asks(p: Coords, d: usize, o: &Options) -> (u64, Hull, Work) {
    let mut n = 0;
    let (h, w) = hull_counted(p, d, o, &mut || {
        n += 1;
        false
    })
    .unwrap();
    (n, h, w)
}

/// SPEC.md, "Cancel": the asks are at least the steps of the loops, counted from below, over 1024.
#[test]
fn asks_keep_up_with_the_steps() {
    let mut r = Rng(37);
    let bare = Options { measures: false, lattice: false, boundary: false, ..Options::default() };
    // 8 corners and n points inside, which one pass drops: before it one pass for non-finite numbers (3n), two for
    // each axis, one to copy, 26 for the directions; then that one.  Almost nothing is left to do afterwards.
    let n = 1 << 18;
    let mut p: Vec<f64> = (0..8).flat_map(|i| [i & 1, i >> 1 & 1, i >> 2 & 1].map(|b| b as f64 * 4.0 - 2.0)).collect();
    p.extend((0..3 * n).map(|_| r.unit()));
    let (k, h, _) = asks(Coords::F64(&p), 3, &bare);
    assert_eq!(h.vertices.len(), 8);
    assert!(k >= (3 + 6 + 1 + 26 + 1) * n / 1024, "box: {k}");
    // many insertions with short inner loops: each triangle is made, linked, and later removed, each point moved
    let ball = sphere(20000, &mut r);
    let (k, h, w) = asks(Coords::F64(&ball), 3, &bare);
    let (m, e) = (h.vertices.len() as u64, h.edges.len() as u64);
    // a new triangle: horizon, new, unlink, link; each removed one twice; six passes over the points, three over the
    // half-edges of the last triangulation (2 m - 4) and the cycles, two over the edges
    let least = 4 * w.triangles + 2 * (w.triangles - 2 * m) + w.relocations + 6 * m + 3 * 2 * e;
    assert!(k >= least / 1024, "ball: {k} for {least} steps");
    // the lattice: one step for each vertex, edge and facet at least
    let (l, ..) = asks(Coords::F64(&ball), 3, &Options { lattice: true, ..bare });
    assert!(l >= k + (m + 2 * e + h.facets.len() as u64) / 1024, "lattice: {l} after {k}");
}

/// Sums of fractions with unrelated denominators grow: an ask before every operation on them.
#[test]
fn asks_between_long_operations() {
    let mut r = Rng(41);
    let mut c = |x: f64| {
        let d = (1i64 << 59) + r.below(1 << 59);
        q((x * d as f64) as i64, d)
    };
    let ball: Vec<BigRational> = sphere(100, &mut Rng(43)).into_iter().map(&mut c).collect();
    let bare = Options { measures: false, lattice: false, boundary: false, ..Options::default() };
    let (k, h, _) = asks(Coords::Rat(&ball), 3, &bare);
    let (l, ..) = asks(Coords::Rat(&ball), 3, &Options { measures: true, ..bare });
    // four sums over the triangles away from vertex 0: about one addition for each term
    let terms = h.facets.iter().filter(|f| f.cycle[0] != 0).count() as u64;
    assert!(l >= k + 4 * (terms - 1) + 12, "{l} after {k}, {terms} terms");
}

/// The hull described by coordinates instead of indices, to compare different orders of the input.
fn by_points(h: &Hull, p: &[i64]) -> impl PartialEq + std::fmt::Debug {
    let at = |i: usize| p[i * h.dim..(i + 1) * h.dim].to_vec();
    let v: Vec<_> = h.vertices.iter().map(|&i| at(i)).collect();
    let mut b: Vec<_> = h.boundary.iter().flatten().map(|b| (at(b.index), b.dim, b.face)).collect();
    b.sort();
    (v, h.cycle.clone(), h.facets.clone(), h.edges.clone(), h.measures.clone(), (b, h.equations.clone(), h.lattice.clone()))
}

#[test]
fn order_seed_and_kind_do_not_matter() {
    let mut r = Rng(11);
    for round in 0..300 {
        let dim = 2 + round % 2;
        let m = [2, 3, 5, 40][r.below(4) as usize];
        let n = 1 + r.below(if round % 10 == 0 { 600 } else { 40 }) as usize;
        let p: Vec<i64> = (0..n * dim).map(|_| r.below(m)).collect();
        let a = run(Coords::I64(&p), dim);
        let mut ord: Vec<usize> = (0..n).collect();
        for i in (1..n).rev() {
            ord.swap(i, r.below(i as u64 + 1) as usize);
        }
        let s: Vec<i64> = ord.iter().flat_map(|&i| p[i * dim..(i + 1) * dim].to_vec()).collect();
        let o = Options { seed: r.next(), ..Options::default() };
        let b = hull(Coords::I64(&s), dim, &o, &mut || false).unwrap();
        assert_eq!(by_points(&a, &p), by_points(&b, &s));
        // the smallest index of every vertex
        for &i in &b.vertices {
            let v = &s[i * dim..(i + 1) * dim];
            assert_eq!(s.chunks(dim).position(|x| x == v), Some(i));
        }
        // the same numbers as doubles, and as unreduced rationals, whole and with a denominator beyond the grid
        let f: Vec<f64> = p.iter().map(|&x| x as f64).collect();
        assert_eq!(a, run(Coords::F64(&f), dim));
        for k in [BigInt::from(6), BigInt::from(7).pow(40)] {
            let t: Vec<BigRational> = p.iter().map(|&x| BigRational::new_raw(BigInt::from(x) * &k, k.clone())).collect();
            assert_eq!(a, run(Coords::Rat(&t), dim));
        }
    }
}

/// The three ways to an exact sign (exact doubles, 192 bits, big integers) on one shape: a grid spread by large
/// odd factors.
#[test]
fn all_tiers_agree() {
    let mut r = Rng(17);
    for round in 0..60 {
        let n = 30 + r.below(200) as usize;
        let p: Vec<i64> = (0..3 * n).map(|_| r.below(5)).collect();
        let a = run(Coords::I64(&p), 3);
        let big = [(1i64 << 40) + 1, (1i64 << 57) - 1, i64::MAX / 4][round % 3];
        let s: Vec<i64> = p.iter().map(|&x| (x - 2) * big).collect();
        let b = run(Coords::I64(&s), 3);
        assert_eq!((&a.vertices, &a.edges, &a.lattice, &a.boundary), (&b.vertices, &b.edges, &b.lattice, &b.boundary));
        if a.rank == 3 {
            let k = BigRational::from_integer(BigInt::from(big));
            let (x, y) = (a.measures.unwrap().volume, b.measures.unwrap().volume);
            assert_eq!(x * &k * &k * &k, y);
            assert!(a.facets.iter().zip(&b.facets).all(|(f, g)| f.normal == g.normal && f.cycle == g.cycle));
        }
    }
}

/// Any bit pattern: an answer or an error, no panic (this profile has overflow checks).
#[test]
fn random_bit_patterns() {
    let mut r = Rng(23);
    let special = [0.0, -0.0, 5e-324, -5e-324, f64::MAX, f64::MIN, f64::MIN_POSITIVE, 1.0, -1.0, 1.0 + f64::EPSILON];
    let edge = [i64::MIN, i64::MAX, i64::MIN + 1, 0, -1, 1, 1 << 59, 1 << 60, -(1 << 60), (1 << 61) + 1];
    let mut errors = 0;
    for round in 0..4000 {
        let dim = 2 + round % 2;
        let n = r.below(14) as usize * dim;
        let f: Vec<f64> = (0..n)
            .map(|_| if r.below(3) > 0 { special[r.below(10) as usize] } else { f64::from_bits(r.next()) })
            .collect();
        match hull(Coords::F64(&f), dim, &Options::default(), &mut || false) {
            Ok(h) => assert!(h.rank <= dim as i32),
            Err(HullError::NotFinite(i)) => {
                errors += 1;
                assert!(!f[i].is_finite());
            }
            Err(e) => panic!("{e}"),
        }
        let v: Vec<i64> = (0..n).map(|_| if r.below(3) > 0 { edge[r.below(10) as usize] } else { r.next() as i64 }).collect();
        run(Coords::I64(&v), dim);
    }
    assert!(errors > 0);
}

/// SPEC.md, "Cost": bounds that hold for the expectation, with room; also with many coplanar points.
#[test]
fn work_grows_as_promised() {
    let mut r = Rng(29);
    let n = 40000usize;
    let ln = (n as f64).ln();
    let ball = sphere(n, &mut r);
    // a cone: one vertex with n neighbours
    let mut cone: Vec<i64> = (0..n as i64).flat_map(|i| [i, i * i, 0]).collect();
    cone.extend([5, 5, 1 << 20]);
    // two parabolas on two lines' planes: large flat facets on both sides
    let slab: Vec<i64> = (0..n as i64).flat_map(|i| [i / 2, (i / 2) * (i / 2), i % 2]).collect();
    // a tetrahedron's worth of points on two skew lines: edges with many points in them
    let skew: Vec<i64> = (0..n as i64).flat_map(|i| if i % 2 == 0 { [i, 0, 0] } else { [0, i, 1] }).collect();
    for (name, p) in [("ball", Coords::F64(&ball)), ("cone", Coords::I64(&cone)), ("slab", Coords::I64(&slab)), ("skew", Coords::I64(&skew))] {
        let (h, w) = hull_counted(p, 3, &Options::default(), &mut || false).unwrap();
        println!("{name}: {:?} {w:?}", h.f_vector);
        assert!(w.triangles <= 15 * n as u64, "{name} {w:?}");
        assert!((w.relocations as f64) < 9.0 * n as f64 * (1.0 + ln), "{name} {w:?}");
    }
}

/// Euler's relation in the lattice of a large hull, and every covering relation is a containment.
#[test]
fn lattice_of_a_large_hull() {
    let mut r = Rng(31);
    let p: Vec<i64> = sphere(4000, &mut r).iter().map(|x| (x * 300.0).round() as i64).collect();
    let h = run(Coords::I64(&p), 3);
    let l = h.lattice.unwrap();
    assert_eq!(l.levels.iter().map(|x| x.len() as u64).collect::<Vec<_>>(), h.f_vector);
    for (k, c) in l.covers.iter().enumerate() {
        assert!(c.windows(2).all(|w| w[0] < w[1]));
        for [i, j] in c {
            let (a, b) = (&l.levels[k][*i as usize], &l.levels[k + 1][*j as usize]);
            assert!(a.iter().all(|x| b.binary_search(x).is_ok()));
        }
    }
    // the diamond property: between faces two dimensions apart there are exactly two
    for k in 0..l.covers.len() - 1 {
        let mut n = std::collections::HashMap::new();
        for [i, j] in &l.covers[k] {
            let s = l.covers[k + 1].partition_point(|c| c[0] < *j);
            for c in l.covers[k + 1][s..].iter().take_while(|c| c[0] == *j) {
                *n.entry((*i, c[1])).or_insert(0) += 1;
            }
        }
        assert!(n.values().all(|&x| x == 2));
    }
}
