//! Fixed answers. `fixed.txt` was printed by check/fixed.py: exact fractions, all subsets of rows, no code of the pack.
mod common;
use common::*;
use polytope_dd::*;
use std::fmt::Display;

const TABLE: &str = include_str!("fixed.txt");

/// "1 2/3; 4 5"
fn numbers(s: &str) -> Vec<Vec<Q>> {
    s.split(';').filter(|r| !r.trim().is_empty()).map(|r| r.split_whitespace().map(|x| x.parse().unwrap()).collect()).collect()
}
fn words<T: Display>(rows: &[Vec<T>]) -> String {
    rows.iter().map(|r| r.iter().map(|x| x.to_string()).collect::<Vec<_>>().join(" ")).collect::<Vec<_>>().join("; ")
}
fn bits(rows: Vec<Vec<bool>>) -> String {
    words(&rows.iter().map(|r| r.iter().map(|&x| x as u8).collect()).collect::<Vec<Vec<_>>>())
}
fn status(r: &[RowStatus]) -> String {
    r.iter().map(|s| format!("{s:?}")).collect::<Vec<_>>().join(" ")
}

/// Every method of the result and every field of the reports, on 25 inputs.
#[test]
fn table() {
    let lim = Limits::default();
    let mut cases = 0;
    for block in TABLE.split("\n\n").filter(|b| b.contains("name:")) {
        let field = |k: &str| block.lines().find_map(|l| l.strip_prefix(k)?.strip_prefix(':')).unwrap_or_else(|| panic!("{k}")).trim();
        let name = field("name");
        let dim: usize = field("d").parse().unwrap();
        let (p, report) = if field("kind") == "H" {
            let i = HInput { dim, inequalities: numbers(field("ineqs")), equations: numbers(field("eqs")) };
            let (p, r) = from_h(&i, &lim, &go).unwrap();
            let f = vec![("report inequalities", status(&r.inequalities)), ("report equations", status(&r.equations)), ("peak_rays", r.peak_rays.to_string())];
            (p, f)
        } else {
            let i = VInput { dim, points: numbers(field("points")), rays: numbers(field("rays")), lines: numbers(field("lines")) };
            let (p, r) = from_v(&i, &lim, &go).unwrap();
            let f = vec![
                ("report points", status(&r.points)),
                ("report rays", status(&r.rays)),
                ("report lines", status(&r.lines)),
                ("origin_added", r.origin_added.to_string()),
                ("peak_rays", r.peak_rays.to_string()),
            ];
            (p, f)
        };
        let (volume, centroid) = match p.volume(&lim, &go) {
            Ok(v) => (v.volume.to_string(), v.centroid.map_or("none".into(), |c| words(&[c]))),
            Err(e) => (format!("{e:?}"), "none".into()),
        };
        let triangulation = match p.triangulation(&lim, &go) {
            Ok(mut t) => {
                // (the order of the simplices, and inside one, is not promised)
                t.iter_mut().for_each(|s| s.sort_unstable());
                t.sort_unstable();
                words(&t)
            }
            Err(Error::NotFullDimensional { dim }) => format!("NotFullDimensional {dim}"),
            Err(e) => format!("{e:?}"),
        };
        let got = [
            ("d", p.ambient_dim().to_string()),
            ("dim", p.dim().to_string()),
            ("bounded", p.is_bounded().to_string()),
            ("E", words(p.equations())),
            ("H", words(p.inequalities())),
            ("P", words(p.points())),
            ("R", words(p.rays())),
            ("L", words(p.lines())),
            ("incidence_points", bits(p.incidence_points())),
            ("incidence_rays", bits(p.incidence_rays())),
            ("adjacency", words(&p.vertex_adjacency(&go).unwrap())),
            ("f", words(&[p.f_vector(&lim, &go).unwrap()])),
            ("volume", volume),
            ("centroid", centroid),
            ("triangulation", triangulation),
        ];
        for (k, x) in got.into_iter().chain(report) {
            // (empty rows at the end leave "; ; " behind)
            assert_eq!(x.trim(), field(k), "{name}: {k}");
        }
        assert_eq!(p.is_empty(), field("dim") == "-1", "{name}");
        cases += 1;
    }
    assert_eq!(cases, 25);
}

/// No cap but the caller's: many rows, long numbers, many dimensions.
#[test]
fn no_caps_of_our_own() {
    let none = usize::MAX;
    let lim = Limits::default();
    assert_eq!(lim, Limits { max_rays: none, max_bytes: none, max_faces: none, max_simplices: none });
    let rows = HInput { dim: 1, inequalities: vec![qs(&[1, 1]); 70_000], equations: vec![qs(&[0, 0]); 50_000] };
    assert_eq!(from_h(&rows, &lim, &go).unwrap().0.points(), [qs(&[-1])]);
    let gens = VInput { dim: 1, points: vec![qs(&[1]); 70_000], rays: vec![qs(&[0]); 30_000], lines: vec![qs(&[0]); 30_000] };
    assert_eq!(from_v(&gens, &lim, &go).unwrap().0.points(), [qs(&[1])]);
    let long = BigInt::from(1) << 200_000usize;
    let p = |x: Q| v(&VInput { dim: 1, points: vec![vec![q(0, 1)], vec![x]], ..Default::default() });
    assert_eq!(vol(&p(Q::from_integer(long.clone()))).volume, Q::from_integer(long.clone()));
    assert_eq!(vol(&p(Q::new(BigInt::from(1), long.clone()))).volume, Q::new(BigInt::from(1), long));
    // vectors of more than 13 numbers are never kept in machine words
    for d in [12usize, 13, 14, 16] {
        let simplex: Vec<Vec<i64>> = (0..=d).map(|i| (0..d).map(|j| i64::from(i == j + 1)).collect()).collect();
        let p = v(&vin(d, &simplex, &[], &[]));
        assert_eq!(p.inequalities().len(), d + 1);
        assert_eq!(vol(&p).volume, Q::new(BigInt::from(1), (1..=d as u64).fold(BigInt::from(1), |f, i| f * BigInt::from(i))));
        assert_eq!(fv(&p), (0..=d as u64 + 1).map(|k| binom(d as u64 + 1, k)).collect::<Vec<_>>());
        assert_eq!(h(&back(&p).0), p);
        // the same polytope of dimension 3 in every space: a cube bent into it by x_j = x_0 + j x_1 - x_2
        let bent = |d: usize| -> Vec<Vec<i64>> {
            let at = |s: i64, j: i64| if j < 3 { s >> j & 1 } else { (s & 1) + j * (s >> 1 & 1) - (s >> 2 & 1) };
            (0..8i64).map(|s| (0..d as i64).map(|j| at(s, j)).collect()).collect()
        };
        let (p, small) = (v(&vin(d, &bent(d), &[], &[])), v(&vin(3, &bent(3), &[], &[])));
        assert_eq!((p.dim(), p.equations().len()), (3, d - 3));
        assert_eq!((fv(&p), p.vertex_adjacency(&go)), (fv(&small), small.vertex_adjacency(&go)));
        assert_eq!(p.incidence_points().len(), 8);
        assert_eq!(h(&back(&p).0), p);
    }
}

/// Dyadic values of floats: Python's `Fraction(x)`.
#[test]
fn floats_by_value() {
    let two = |k: usize| BigInt::from(1) << k;
    let n = |x: u64| BigInt::from(x);
    for (x, want) in [
        (1.0, q(1, 1)),
        (-0.75, q(-3, 4)),
        (3.141592653589793, q(884279719003555, 281474976710656)),
        (1e23, Q::from_integer(n(11_920_928_955_078_124) * two(23))),
        // the smallest normal number, minus the one below it, 3 * 2^-1074
        (f64::MIN_POSITIVE, Q::new(n(1), two(1022))),
        (-f64::from_bits((1 << 52) - 1), -Q::new(n((1 << 52) - 1), two(1074))),
        (f64::from_bits(3), Q::new(n(3), two(1074))),
    ] {
        assert_eq!(rational_from_f64(x).unwrap(), want, "{x}");
    }
}

#[test]
fn error_texts() {
    let list = "rays";
    for (e, want) in [
        (Error::BadDimension(0), "the dimension must be at least 1, and small enough for a square matrix in memory, not 0"),
        (Error::BadLength { list, row: 4, found: 2, expected: 3 }, "rays, row 4: 2 numbers instead of 3"),
        (Error::ZeroDenominator { list, row: 5 }, "rays, row 5: a denominator is zero"),
        (Error::NotFinite, "a number is not finite"),
        (Error::TooManyRays { count: 7 }, "the limit on rays is exceeded: at least 7 are needed"),
        (Error::TooMuchMemory { bytes: 8 }, "the limit on memory is exceeded: about 8 bytes are needed"),
        (Error::TooManyFaces { count: 9 }, "the limit on faces is exceeded: at least 9"),
        (Error::TooManySimplices { count: 10 }, "the limit on simplices is exceeded: at least 10"),
        (Error::Cancelled, "cancelled"),
        (Error::Unbounded, "the polyhedron is unbounded"),
        (Error::NotFullDimensional { dim: -1 }, "the polyhedron is not full-dimensional (dimension -1)"),
    ] {
        assert_eq!(e.to_string(), want);
    }
}

/// `max_faces` in `f_vector` also counts the faces at infinity it meets on its way, which are not in the answer (SPEC.md).
#[test]
fn faces_at_infinity_count_against_the_limit() {
    // the quadrant x, y >= 0: faces of the closed cone are {}, 1 point, 2 directions, 2 edges, the edge at infinity, all
    let p = h(&hin(2, &[vec![0, 1, 0], vec![0, 0, 1]], &[]));
    let run = |max_faces| p.f_vector(&Limits { max_faces, ..Limits::default() }, &go);
    assert_eq!(fv(&p), [1, 1, 2, 1]);
    assert_eq!(run(5), Err(Error::TooManyFaces { count: 6 }));
    assert_eq!(run(7), Err(Error::TooManyFaces { count: 8 }));
    assert_eq!(run(8), Ok(vec![1, 1, 2, 1]));
}
