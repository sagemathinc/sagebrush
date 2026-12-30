//! Fixed numbers. `fixed.txt` was calculated from the definitions by check/fixed.py (exact fractions, roots to 400 bits, no Delaunay
//! algorithm, nothing from src/). The other numbers here are small enough to be followed by hand; each says how.
use al_c_alpha_shape::*;
use sagebrush_bigint::BigInt;
use std::cell::Cell;
use std::fmt::Debug;
use std::str::FromStr;

const O: ShapeOptions = ShapeOptions { hole_threshold: 0.0, region_threshold: 0.0 };

fn num<T: FromStr>(s: &str) -> T
where
    T::Err: Debug,
{
    s.parse().unwrap()
}
fn nums<T: FromStr>(s: &[&str]) -> Vec<T>
where
    T::Err: Debug,
{
    s.iter().map(|x| num(x)).collect()
}
/// "NUM DEN EXP" with an odd coprime NUM and DEN.
fn frac(f: Frac) -> [String; 3] {
    let f = f.reduce();
    [f.num().to_string(), f.den().to_string(), f.exp().to_string()]
}
/// Sorted, with the last two exchanged if that takes an odd permutation: equal for equal orientations.
fn oriented(v: &[u32]) -> Vec<u32> {
    let mut w = v.to_vec();
    let odd = (0..w.len()).flat_map(|i| (0..i).map(move |j| (j, i))).filter(|&(j, i)| v[j] > v[i]).count() % 2 == 1;
    w.sort();
    if odd {
        let n = w.len();
        w.swap(n - 1, n - 2);
    }
    w
}
fn sorted<T: Ord>(mut v: Vec<T>) -> Vec<T> {
    v.sort();
    v
}

/// Compares one shape with the lines from `sum` on; returns how many lines were used.
fn same_shape(s: &Shape, dim: usize, lines: &[Vec<&str>], what: &str) -> usize {
    let n = lines.iter().skip(1).take_while(|l| ["region", "keep", "side"].contains(&l[0])).count() + 1;
    let sum = &lines[0];
    assert_eq!(sum[0], "sum");
    assert_eq!((s.dim, s.degenerate), (dim, false), "{what}");
    assert_eq!(s.measure, num::<f64>(sum[1]), "{what}");
    assert_eq!(frac(s.measure_exact())[..], sum[2..5], "{what}");
    let want: f64 = num(sum[5]);
    let facets = s.num_facets() as f64;
    assert!((s.boundary_measure - want).abs() <= 1e-14 * want + facets * 2e-323, "{what}: {:e} {want:e}", s.boundary_measure);
    assert_eq!([s.holes_filled, s.regions_dropped], [num::<usize>(sum[6]), num(sum[7])], "{what}");
    let of = |k: &str| lines[1..n].iter().filter(|l| l[0] == k).cloned().collect::<Vec<_>>();
    assert_eq!(s.region_measure, of("region").iter().map(|l| num(l[1])).collect::<Vec<f64>>(), "{what}");
    let w = dim + 1;
    assert_eq!((s.simplices.len(), s.simplex_region.len()), (w * s.num_simplices(), s.num_simplices()));
    assert_eq!(s.facets.len(), dim * s.num_facets());
    // Regions of equal measure: the program numbers them by the smallest simplex number, the file by the smallest sorted vertex list.
    let r = s.num_regions();
    let low = |k: usize| s.simplex_ids.iter().zip(&s.simplex_region).filter(|x| *x.1 == k as u32).map(|x| *x.0).min().unwrap();
    assert!((1..r).all(|k| s.region_measure[k - 1] > s.region_measure[k] || low(k - 1) < low(k)), "{what}: equal regions");
    let first = |k: usize| s.simplices.chunks(w).zip(&s.simplex_region).filter(|x| *x.1 == k as u32).map(|x| sorted(x.0.to_vec())).min().unwrap();
    let mut order: Vec<usize> = (0..r).collect();
    order.sort_by(|&a, &b| s.region_measure[b].total_cmp(&s.region_measure[a]).then_with(|| first(a).cmp(&first(b))));
    let name = |k: u32| order.iter().position(|&x| x == k as usize).unwrap() as u32;
    let file = |k: &str| sorted(of(k).iter().map(|l| (num(l[1]), oriented(&nums(&l[2..])))).collect::<Vec<(u32, Vec<u32>)>>());
    let ours = |v: &[u32], w: usize, r: &[u32]| sorted(v.chunks(w).zip(r).map(|(v, &k)| (name(k), oriented(v))).collect::<Vec<_>>());
    assert_eq!(ours(&s.simplices, w, &s.simplex_region), file("keep"), "{what}");
    assert_eq!(ours(&s.facets, dim, &s.facet_region), file("side"), "{what}");
    n
}

fn same_set<S: Scalar + FromStr, const D: usize>(name: &str, lines: &[Vec<&str>])
where
    S::Err: Debug,
{
    let of = |k: &str| lines.iter().filter(|l| l[0] == k).cloned().collect::<Vec<_>>();
    let p: Vec<[S; D]> = of("point").iter().map(|l| nums(&l[1..]).try_into().unwrap()).collect();
    let f = Filtration::new(&p, &Limits::default(), &never).unwrap();
    let info = nums::<usize>(&of("info")[0][1..]);
    assert!(!f.is_degenerate());
    assert_eq!([f.num_distinct_points(), f.critical_all_points().unwrap(), f.critical_one_region().unwrap()], info[..], "{name}");
    let rep: Vec<u32> = (0..p.len()).map(|i| f.representative(i).unwrap()).collect();
    assert_eq!(rep, nums::<u32>(&of("rep")[0][1..]), "{name}");

    let crit = of("crit");
    assert_eq!(f.num_critical(), crit.len(), "{name}");
    let all = f.critical_alphas(&never).unwrap();
    assert_eq!(all, crit.iter().map(|l| num(l[1])).collect::<Vec<f64>>(), "{name}");
    for (k, l) in crit.iter().enumerate() {
        assert_eq!(f.critical_alpha(k), Ok(all[k]), "{name}");
        assert_eq!(frac(f.critical_squared(k).unwrap())[..], l[2..], "{name} {k}");
    }
    let ours = (0..f.num_simplices()).map(|t| (oriented(&f.simplex(t).unwrap()[..=D]), f.simplex_rank(t).unwrap())).collect();
    let file = of("simplex").iter().map(|l| (oriented(&nums(&l[2..])), num(l[1]))).collect();
    assert_eq!(sorted::<(Vec<u32>, u32)>(ours), sorted(file), "{name}");

    let c = f.alpha_complex(&never).unwrap();
    let level = of("level");
    assert_eq!(c.thresholds, level.iter().map(|l| num(l[1])).collect::<Vec<f64>>(), "{name}");
    for (t, l) in level.iter().enumerate() {
        assert_eq!(frac(c.threshold_squared(t).unwrap())[..], l[2..], "{name} {t}");
    }
    assert_eq!(c.threshold_squared(level.len()).err(), Some(Error::BadIndex));
    for l in of("count") {
        let a = num(l[1]);
        assert_eq!((f.count_critical(a), c.threshold_index(a)), (Ok(num(l[2])), Ok(num(l[3]))), "{name} {a:e}");
    }
    assert_eq!(c.faces.len(), D + 1);
    for (k, g) in c.faces.iter().enumerate() {
        assert_eq!((g.dim, g.vertices.len(), g.is_empty()), (k, (k + 1) * g.len(), false));
        let ours = (0..g.len())
            .map(|i| (sorted(g.vertices[(k + 1) * i..][..=k].to_vec()), [g.attached[i] as u32, g.on_hull[i] as u32, g.value[i], g.mu_lo[i], g.mu_hi[i]]))
            .collect();
        let dim = k.to_string();
        let lines = of("face").into_iter().filter(|l| l[1] == dim);
        let file = lines.map(|l| (sorted(nums(&l[7..])), nums(&l[2..7]).try_into().unwrap())).collect();
        assert_eq!(sorted::<(Vec<u32>, [u32; 5])>(ours), sorted(file), "{name} {k}");
    }

    let mut i = 0;
    while i < lines.len() {
        let l = &lines[i];
        i += 1;
        if l[0] != "at" && l[0] != "shape" {
            continue;
        }
        let o = ShapeOptions { hole_threshold: num(l[2]), region_threshold: num(l[3]) };
        let s = if l[0] == "at" { f.shape_at(num(l[1]), &o, &never) } else { f.shape(num(l[1]), &o, &never) }.unwrap();
        i += same_shape(&s, D, &lines[i..], &format!("{name} {}", l.join(" ")));
    }
}

#[test]
fn numbers_calculated_from_the_definitions() {
    let lines: Vec<Vec<&str>> = include_str!("fixed.txt").lines().map(|l| l.split(' ').collect()).collect();
    let start: Vec<usize> = (0..lines.len()).filter(|&i| lines[i][0] == "set").chain([lines.len()]).collect();
    assert_eq!(start.len(), 14);
    for w in start.windows(2) {
        let (l, rest) = (&lines[w[0]], &lines[w[0] + 1..w[1]]);
        match (l[2], l[3]) {
            ("2", "i") => same_set::<i64, 2>(l[1], rest),
            ("2", "f") => same_set::<f64, 2>(l[1], rest),
            ("3", "i") => same_set::<i64, 3>(l[1], rest),
            ("3", "f") => same_set::<f64, 3>(l[1], rest),
            _ => panic!("{l:?}"),
        }
    }
}

/// The public arithmetic of `Frac`. By hand, R^2 = (product of the squared sides) / (4 (twice the area)^2):
/// (0,0), (3,0), (0,4): 9 * 16 * 25 / (4 * 12^2) = 25/4;  (0,0), (3,1), (1,3): 10 * 10 * 8 / (4 * 8^2) = 25/8.
#[test]
fn fractions() {
    let square = |p: [[i64; 2]; 3]| Filtration::new(&p, &Limits::default(), &never).unwrap().critical_squared(0).unwrap();
    let (a, b) = (square([[0, 0], [3, 0], [0, 4]]), square([[0, 0], [3, 1], [1, 3]]));
    assert_eq!((frac(a.clone()).join(" "), frac(b.clone()).join(" ")), ("25 1 -2".to_string(), "25 1 -3".to_string()));
    assert_eq!((a.compare(&b), b.compare(&a), a.compare(&a)), (std::cmp::Ordering::Greater, std::cmp::Ordering::Less, std::cmp::Ordering::Equal));
    // sides^2 5, 5, 2 and twice the area 3: R^2 = 50/36 = 25/18
    let c = square([[0, 0], [2, 1], [1, 2]]);
    assert_eq!(frac(c.clone()).join(" "), "25 9 -1");
    // 25/18 = 1.3888..., root 1.1785113019775792073... (mpmath, 40 digits)
    assert_eq!([Round::Down, Round::Nearest, Round::Up].map(|m| c.round(m)), [1.3888888888888888, 1.3888888888888888, 1.388888888888889]);
    assert_eq!((c.sqrt_up(), a.sqrt_up()), (1.1785113019775793, 2.5));
    let t = c.clone().strip_twos();
    assert!(t.num().bit(0) && t.den().bit(0) && t.compare(&c).is_eq());
    let z = Frac::zero();
    assert!(z.is_zero() && !a.is_zero());
    assert_eq!((z.num(), z.den(), z.exp(), z.round(Round::Up), z.sqrt_up()), (&BigInt::from(0), &BigInt::from(1), 0, 0.0, 0.0));
}

#[test]
fn limits_and_their_errors() {
    assert_eq!((MAX_POINTS, Limits::default().max_simplices), (2147483646, 2147483647));
    let o = ShapeOptions::default();
    assert_eq!((o.hole_threshold, o.region_threshold), (0.0, 0.0));
    // one triangle and its three ghosts: four places; a tetrahedron: five
    let t = [[0i64, 0], [3, 0], [0, 4]];
    let max = |m| Limits { max_simplices: m, ..Limits::default() };
    assert!(Filtration::new(&t, &max(4), &never).is_ok());
    assert_eq!(Filtration::new(&t, &max(3), &never).err(), Some(Error::TooManySimplices));
    let t = [[0i64, 0, 0], [1, 0, 0], [0, 1, 0], [0, 0, 1]];
    assert!(Filtration::new(&t, &max(5), &never).is_ok());
    assert_eq!(Filtration::new(&t, &max(4), &never).err(), Some(Error::TooManySimplices));
    // refused before anything is read: these zeros are never touched, so they take no memory
    let text = |e: Error| e.to_string();
    assert_eq!(text(Error::NotFinite { index: 7 }), "point 7 has a coordinate that is not finite");
    assert_eq!(text(Error::TooManyPoints), "more than 2^31 - 2 points");
    let all = [Error::BadDimension, Error::TooManySimplices, Error::OutOfMemory, Error::BadAlpha, Error::BadThreshold, Error::BadIndex,
        Error::Degenerate, Error::Cancelled, Error::Internal];
    let mut seen: Vec<String> = all.map(text).to_vec();
    seen.dedup();
    assert!(seen.len() == 9 && seen.iter().all(|s| s.len() > 8));
}

/// `cancel` stops every public call that takes it, wherever it answers true. The complex is large enough for one sort in pieces.
#[test]
fn every_call_can_be_cancelled() {
    fn all_stops<T>(least: u32, most: u32, f: impl Fn(&dyn Fn() -> bool) -> Result<T, Error>) {
        let calls = Cell::new(0u32);
        let run = |stop: u32| {
            calls.set(0);
            f(&|| {
                calls.set(calls.get() + 1);
                calls.get() == stop
            })
            .err()
        };
        assert_eq!(run(u32::MAX), None);
        let total = calls.get();
        assert!(total >= least, "{total}");
        for stop in (1..=total).step_by((total / most + 1) as usize).chain([total]) {
            assert_eq!((run(stop), calls.get()), (Some(Error::Cancelled), stop));
        }
    }
    let p: Vec<[i64; 2]> = (0..10000).map(|i| [i % 100, i / 100 * 100 + i % 7]).collect();
    let f = Filtration::new(&p, &Limits::default(), &never).unwrap();
    let k = f.num_critical() / 2;
    let o = ShapeOptions { hole_threshold: 100.0, region_threshold: 100.0 };
    all_stops(20, 40, |c| Filtration::new(&p, &Limits::default(), c));
    all_stops(10, 40, |c| f.shape_at(k, &o, c));
    all_stops(5, 40, |c| f.shape(f64::INFINITY, &O, c));
    all_stops(20, 40, |c| f.alpha_complex(c).map(|_| ()));
    // one call for each 4096 critical values
    let q: Vec<[i64; 2]> = (0..6000).map(|i| [i * i % 100003, i * i % 99991 * 7]).collect();
    let f = Filtration::new(&q, &Limits::default(), &never).unwrap();
    all_stops(2, 40, |c| f.critical_alphas(c));
}

/// `status` for every state: the triangle 3-4-5 has thresholds 0, 1.5, 2, 2.5, and its hypotenuse only 2.5.
#[test]
fn states() {
    let f = Filtration::new(&[[0i64, 0], [3, 0], [0, 4], [3, 4]], &Limits::default(), &never).unwrap();
    // a rectangle: the diagonal is inside, has radius 2.5 itself and is never singular; the points are on the hull
    let c = f.alpha_complex(&never).unwrap();
    assert_eq!(c.thresholds, [0.0, 1.5, 2.0, 2.5]);
    let states = |k: usize, v: &[u32]| {
        let g = &c.faces[k];
        let i = g.vertices.chunks(k + 1).position(|w| sorted(w.to_vec()) == v).unwrap();
        [0, 1, 2, 3].map(|t| g.status(i, t).unwrap())
    };
    use Status::*;
    assert_eq!(states(1, &[0, 1]), [Absent, Singular, Singular, Regular]);
    assert_eq!(states(1, &[0, 2]), [Absent, Absent, Singular, Regular]);
    assert_eq!(states(1, &[0, 3]), [Absent, Absent, Absent, Interior]);
    assert_eq!(states(0, &[0]), [Singular, Regular, Regular, Regular]);
}
