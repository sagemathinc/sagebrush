//! Fixed results.  tests/fixed.txt was computed by check/fixed.py, exactly and without this crate; it has every
//! vertex, pair, rounded coordinate and facet field of its calls.
use minkowski_convex::*;
use std::cell::Cell;
use std::str::SplitWhitespace;

enum List<const D: usize> {
    I(Vec<[i64; D]>),
    F(Vec<[f64; D]>),
    Q(Vec<[BigRational; D]>),
}
impl<const D: usize> List<D> {
    fn read(s: &str) -> List<D> {
        fn all<T, const D: usize>(t: SplitWhitespace, n: usize, f: impl Fn(&str) -> T) -> Vec<[T; D]> {
            let mut t = t.map(f);
            let v: Vec<[T; D]> = (0..n).map(|_| std::array::from_fn(|_| t.next().unwrap())).collect();
            assert!(t.next().is_none());
            v
        }
        let mut t = s.split_whitespace();
        let (kind, n) = (t.next().unwrap(), t.next().unwrap().parse().unwrap());
        match kind {
            "i" => List::I(all(t, n, |x| x.parse().unwrap())),
            "f" => List::F(all(t, n, |x| f64::from_bits(u64::from_str_radix(x, 16).unwrap()))),
            _ => List::Q(all(t, n, |x| {
                let (n, d) = x.split_once('/').unwrap();
                BigRational::new_raw(n.parse().unwrap(), d.parse().unwrap())
            })),
        }
    }
    fn pts(&self) -> Points<'_, D> {
        match self {
            List::I(v) => Points::I64(v),
            List::F(v) => Points::F64(v),
            List::Q(v) => Points::Rat(v),
        }
    }
}

fn com<T: ToString>(v: impl IntoIterator<Item = T>) -> String {
    v.into_iter().map(|x| x.to_string()).collect::<Vec<_>>().join(",")
}
fn value<const D: usize>(e: &[BigRational; D], a: &[f64; D]) -> String {
    format!("{}:{}", com(e), com(a.iter().map(|x| format!("{:016x}", x.to_bits()))))
}
fn vertices<const D: usize>(v: &[Vertex<D>]) -> String {
    v.iter().map(|v| format!("{}:{},{}", value(&v.exact, &v.approx), v.pair.0, v.pair.1)).collect::<Vec<_>>().join(" ")
}
fn facet(f: &Facet) -> String {
    // (SPEC.md does not say where the list of a face starts)
    let ring = |v: &[usize]| {
        let at = (0..v.len()).min_by_key(|&i| v[i]).unwrap();
        com(v[at..].iter().chain(&v[..at]))
    };
    format!("{}:{}:{}:{}:{}", com(&f.cycle), com(&f.normal), f.offset, ring(&f.face_a), ring(&f.face_b))
}
fn solid(p: Polyhedron) -> String {
    let v = vertices(&p.vertices);
    match &p.shape {
        Shape::Point => format!("point {v}"),
        Shape::Segment => format!("segment {v}"),
        Shape::Flat(f) => format!("flat {v} / {}", facet(f)),
        Shape::Solid(f) => format!("solid {v} / {}", f.iter().map(facet).collect::<Vec<_>>().join(" ")),
    }
}
fn eroded(r: Result<Erosion, Error>) -> String {
    match r {
        Err(e) => format!("{e:?}"),
        Ok(e) if e.vertices.is_empty() && e.approx.is_empty() => "empty".into(),
        Ok(e) => {
            assert_eq!(e.vertices.len(), e.approx.len());
            e.vertices.iter().zip(&e.approx).map(|(v, a)| value(v, a)).collect::<Vec<_>>().join(" ")
        }
    }
}

#[test]
fn results() {
    let mut count = 0;
    for line in include_str!("fixed.txt").lines() {
        let f: Vec<&str> = line.split(" | ").collect();
        let [op, a, b, want] = f[..] else { panic!("{line}") };
        let got = if op == "near" {
            let List::<1>::Q(x) = List::read(a) else { panic!("{line}") };
            com(x.iter().map(|x| format!("{:016x}", nearest(&x[0]).to_bits())))
        } else if op.ends_with('2') {
            let (a, b) = (List::<2>::read(a), List::<2>::read(if b == "-" { "i 0" } else { b }));
            let (a, b) = (a.pts(), b.pts());
            match op {
                "sum2" => vertices(&sum2(&a, &b, &never).unwrap().vertices),
                "obs2" => vertices(&obstacle2(&a, &b, &never).unwrap().vertices),
                "dif2" => vertices(&difference_body2(&a, &never).unwrap().vertices),
                "meet2" => format!("{:?}", meet2(&a, &b, &never).unwrap()),
                "ero2" => eroded(erode2(&a, &b, &never)),
                _ => panic!("{op}"),
            }
        } else {
            let (a, b) = (List::<3>::read(a), List::<3>::read(if b == "-" { "i 0" } else { b }));
            let (a, b) = (a.pts(), b.pts());
            match op {
                "sum3" => solid(sum3(&a, &b, &never).unwrap()),
                "obs3" => solid(obstacle3(&a, &b, &never).unwrap()),
                "dif3" => solid(difference_body3(&a, &never).unwrap()),
                "meet3" => format!("{:?}", meet3(&a, &b, &never).unwrap()),
                _ => panic!("{op}"),
            }
        };
        assert_eq!(got, want, "{op} | {a} | {b}");
        count += 1;
    }
    assert_eq!(count, 315);
}

fn int(x: i64) -> BigRational {
    BigRational::from_integer(BigInt::from(x))
}
/// 2^k / 2^k, not reduced: 2 (k + 1) bits
fn one(k: usize) -> BigRational {
    BigRational::new_raw(BigInt::from(1) << k, BigInt::from(1) << k)
}
/// Points of a paraboloid, all of them vertices.
fn bowl(n: i64) -> Vec<[i64; 3]> {
    (0..n).map(|i| (i % 100, i / 100)).map(|(x, y)| [x, y, x * x + y * y]).collect()
}
fn rat3(p: &[[i64; 3]]) -> Vec<[BigRational; 3]> {
    p.iter().map(|p| p.map(int)).collect()
}

#[test]
fn constants_and_lengths() {
    assert_eq!((MAX_POINTS, MAX_PAIRS), (1 << 30, u32::MAX as u64));
    assert!(!never());
    let (i, f, q) = (bowl(3), [[0.5f64; 2]; 2], [[int(1), int(2)]]);
    assert_eq!((Points::I64(&i).len(), Points::F64(&f).len(), Points::Rat(&q).len()), (3, 2, 1));
    assert_eq!((Points::<2>::I64(&[]).len(), Points::<2>::F64(&[]).is_empty(), Points::I64(&i).is_empty()), (0, true, false));
}

/// More than 10^5 pairs of hull vertices, with and without a point inside whose numbers are long and not reduced (its
/// coordinate 2^k / 2^k is 1): the same sum, on big integers and on machine integers.
#[test]
fn long_numbers_and_many_pairs() {
    let (a, b) = (bowl(400), bowl(300));
    let b = Points::I64(&b);
    let short = sum3(&Points::I64(&a), &b, &never).unwrap();
    let mut long = rat3(&a);
    long.push([one(70_000), int(1), int(9)]);
    long.push([int(1) / int(3), int(1) / int(1_000_003), int(9)]);
    assert_eq!(sum3(&Points::Rat(&long), &b, &never).unwrap(), short);
}

#[test]
fn errors_of_every_call() {
    let no2: Points<2> = Points::I64(&[]);
    let no3: Points<3> = Points::F64(&[]);
    let (o2, o3) = (Points::I64(&[[0; 2]]), Points::I64(&[[0; 3]]));
    let (a, b) = (Some(Error::Empty(Which::A)), Some(Error::Empty(Which::B)));
    assert_eq!([sum2(&no2, &o2, &never).err(), obstacle2(&no2, &o2, &never).err(), difference_body2(&no2, &never).err(), meet2(&no2, &o2, &never).err(), erode2(&no2, &o2, &never).err()], [0; 5].map(|_| a.clone()));
    assert_eq!([sum2(&o2, &no2, &never).err(), obstacle2(&o2, &no2, &never).err(), meet2(&o2, &no2, &never).err(), erode2(&o2, &no2, &never).err()], [0; 4].map(|_| b.clone()));
    assert_eq!([sum3(&no3, &o3, &never).err(), obstacle3(&no3, &o3, &never).err(), difference_body3(&no3, &never).err(), meet3(&no3, &o3, &never).err()], [0; 4].map(|_| a.clone()));
    assert_eq!([sum3(&o3, &no3, &never).err(), obstacle3(&o3, &no3, &never).err(), meet3(&o3, &no3, &never).err()], [0; 3].map(|_| b.clone()));
    for x in [f64::NAN, f64::INFINITY] {
        let p = [[0.0; 3], [0.0; 3], [1.0, 2.0, x]];
        let e = Some(Error::NotFinite { which: Which::A, index: 2 });
        assert_eq!((sum3(&Points::F64(&p), &o3, &never).err(), difference_body3(&Points::F64(&p), &never).err()), (e.clone(), e));
        assert_eq!(meet3(&o3, &Points::F64(&p), &never).err(), Some(Error::NotFinite { which: Which::B, index: 2 }));
    }
    let q = [[int(1), int(1)], [int(0), BigRational::new_raw(BigInt::from(0), BigInt::from(0))]];
    assert_eq!(erode2(&o2, &Points::Rat(&q), &never).err(), Some(Error::ZeroDenominator { which: Which::B, index: 1 }));
}

#[test]
fn messages() {
    let all = [
        (Error::Empty(Which::A), "A has no points"),
        (Error::NotFinite { which: Which::B, index: 7 }, "point 7 of B is not finite"),
        (Error::ZeroDenominator { which: Which::A, index: 3 }, "point 3 of A has denominator 0"),
        (Error::TooManyPoints, "more than 1073741824 points"),
        (Error::TooManyPairs, "more than 4294967295 pairs of hull vertices"),
        (Error::TooManyVertices, "more vertices than allowed"),
        (Error::NoArea, "A has no area"),
        (Error::Cancelled, "cancelled"),
        (Error::Internal("x"), "internal error: x"),
    ];
    for (e, s) in all {
        assert_eq!(e.to_string(), s);
    }
}

/// Every call asks `cancel`, and stops at the first yes.
#[test]
fn every_call_can_be_cancelled() {
    let a = bowl(3000);
    let b: Vec<[i64; 2]> = a.iter().map(|p| [p[0], p[2]]).collect();
    let (a, b, c) = (Points::I64(&a), Points::I64(&b), Points::I64(&[[0, 0, 0]]));
    let asked = Cell::new(0);
    let yes = || { asked.set(asked.get() + 1); true };
    let r = [
        sum2(&b, &b, &yes).err(), obstacle2(&b, &b, &yes).err(), difference_body2(&b, &yes).err(), meet2(&b, &b, &yes).err(), erode2(&b, &b, &yes).err(),
        sum3(&a, &c, &yes).err(), obstacle3(&a, &c, &yes).err(), difference_body3(&a, &yes).err(), meet3(&a, &c, &yes).err(),
    ];
    assert_eq!(r, [0; 9].map(|_| Some(Error::Cancelled)));
    assert_eq!(asked.get(), 9);
}

/// A list so long that it is sorted in parts: each of the 90 x 50 points occurs twice, and the first position counts.
#[test]
fn first_positions_in_a_long_list() {
    let a: Vec<[i64; 2]> = (0..9000).map(|i| [i % 90, i / 90 % 50]).collect();
    let r = sum2(&Points::I64(&a), &Points::I64(&[[0, 0]]), &never).unwrap();
    assert_eq!(vertices(&r.vertices).replace(":0000000000000000", ":0"), "0,0:0,0000000000000000:0,0 89,0:4056400000000000,0000000000000000:89,0 89,49:4056400000000000,4048800000000000:4499,0 0,49:0,4048800000000000:4410,0");
    let a: Vec<[i64; 3]> = a.iter().enumerate().map(|(i, p)| [p[0], p[1], (i % 4500 == 7) as i64]).collect();
    let r = sum3(&Points::I64(&a), &Points::I64(&[[0, 0, 0]]), &never).unwrap();
    assert_eq!(r.vertices.iter().map(|v| v.pair.0).collect::<Vec<_>>(), [0, 4410, 7, 89, 4499]);
}
