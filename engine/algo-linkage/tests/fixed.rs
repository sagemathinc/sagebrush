//! Fixed numbers for every public function: tests/fixed.txt, computed from the definitions in 50 digits
//! (with mpmath), and limits and small cases by hand.

use linkage::*;

const ALL: [Method; 7] = [
    Method::Single,
    Method::Complete,
    Method::Average,
    Method::Weighted,
    Method::Centroid,
    Method::Median,
    Method::Ward,
];

fn go() -> impl FnMut() -> bool {
    || false
}

/// Relative error at most `t`; whole numbers and zeros must be equal.
fn near(got: &[f64], want: &[f64], t: f64, what: &str) {
    assert_eq!(got.len(), want.len(), "{what}");
    for (g, w) in got.iter().zip(want) {
        let same = if w.fract() == 0.0 { g == w } else { (g - w).abs() <= t * w.abs() };
        assert!(same, "{what}: {g:?} instead of {w:?}\n{got:?}\n{want:?}");
    }
}

fn ints(v: Vec<usize>) -> Vec<f64> {
    v.into_iter().map(|x| x as f64).collect()
}

/// The public fields, not `rows`, which is compared with them.
fn flat(t: &Tree) -> Vec<f64> {
    let v = t.merges().iter().flat_map(|m| [m.a as f64, m.b as f64, m.height, m.size as f64]).collect::<Vec<_>>();
    assert_eq!(v, t.rows().concat());
    assert_eq!(t.points(), t.merges().len() + 1);
    v
}

#[test]
fn fifty_digits() {
    let mut count = std::collections::BTreeMap::new();
    for line in include_str!("fixed.txt").lines() {
        let parts: Vec<&str> = line.split('|').map(str::trim).collect();
        let [op, given, options, want] = parts[..] else { panic!("{line}") };
        let numbers = |s: &str| s.split_whitespace().map(|x| x.parse().unwrap()).collect::<Vec<f64>>();
        let (v, want) = (numbers(given), numbers(want));
        *count.entry(op).or_insert(0) += 1;
        if op == "linkage" || op == "points" {
            let m = ALL.into_iter().find(|m| format!("{m:?}").to_lowercase() == options).unwrap();
            let t = if op == "linkage" { linkage(7, v, m, &mut go()) } else { linkage_points(2, &v, m, &mut go()) };
            near(&flat(&t.unwrap()), &want, 2e-15, line);
            continue;
        }
        let a = numbers(options);
        if op == "correlation" {
            near(&[correlation(&v, &a, &mut go()).unwrap().unwrap()], &want, 2e-15, line);
            continue;
        }
        let rows: Vec<[f64; 4]> = v.chunks(4).map(|r| [r[0], r[1], r[2], r[3]]).collect();
        let t = Tree::from_rows(&rows).unwrap();
        assert_eq!(flat(&t), v);
        let stats = |f| t.inconsistent(a[0] as usize, f, &mut go()).unwrap();
        match op {
            "leaves" => near(&ints(t.leaves()), &want, 0.0, line),
            "distance" => near(&ints(t.cut_distance(a[0]).unwrap()), &want, 0.0, line),
            "count" => near(&ints(t.cut_count(a[0] as usize).unwrap()), &want, 0.0, line),
            "last" => near(&ints(t.cut_last_merges(a[0] as usize).unwrap()), &want, 0.0, line),
            "cophenetic" => near(&t.cophenetic(&mut go()).unwrap(), &want, 0.0, line),
            "statistics" => {
                near(&stats(Formula::Centered).concat(), &want, 2e-15, line);
                // its subtraction loses digits
                near(&stats(Formula::SciPy).concat(), &want, 1e-13, line);
            }
            "inconsistent" => {
                for f in [Formula::Centered, Formula::SciPy] {
                    near(&ints(t.cut_inconsistent(&stats(f), a[1]).unwrap()), &want, 0.0, line);
                }
            }
            "order" => {
                let (o, sum) = t.optimal_order(&a, &mut go()).unwrap();
                near(&[flat(&o), vec![sum]].concat(), &want, 2e-15, line);
            }
            _ => panic!("{op}"),
        }
    }
    let want = [
        ("cophenetic", 1),
        ("correlation", 2),
        ("count", 10),
        ("distance", 7),
        ("inconsistent", 20),
        ("last", 9),
        ("leaves", 1),
        ("linkage", 7),
        ("order", 2),
        ("points", 7),
        ("statistics", 5),
    ];
    assert_eq!(count.into_iter().collect::<Vec<_>>(), want);
}

#[test]
fn limits_and_messages() {
    // (what a usize can count: no limit below that)
    assert_eq!((MAX_POINTS, MAX_LEAVES), (usize::MAX.isqrt(), 1 << 30));
    let text = |e: Error| e.to_string();
    assert_eq!(text(Error::TooFew), "at least 2 points are needed");
    assert_eq!(text(Error::TooMany), "too many points for the address space");
    assert_eq!(text(Error::BadShape), "the array has the wrong length");
    assert_eq!(text(Error::BadEntry(7)), "entry 7 is NaN, infinite or negative");
    assert_eq!(text(Error::TooLarge), "a distance is too large");
    assert_eq!(text(Error::BadMerge(3)), "row 3 is not a merge of a valid tree");
    assert_eq!(text(Error::BadOption), "number of clusters or threshold out of range");
    assert_eq!(text(Error::Cancelled), "cancelled");
}

/// Two points whose distance has a full mantissa and a square far below, at and above the ends of the direct branch.
/// The root of the rounded square of a number is that number, so the distance is exact.
#[test]
fn distances_with_a_full_mantissa() {
    for e in [-1000, -600, -535, -451, -450, -449, 0, 449, 450, 451, 535, 990] {
        let x = 1.1 * 2f64.powi(e);
        for m in ALL {
            assert_eq!(linkage_points(1, &[0.0, x], m, &mut go()).unwrap().rows(), [[0.0, 1.0, x, 2.0]], "{m:?} {e}");
        }
    }
}

/// 300 points, all distances the largest number but for one of half of it, between the first and the last point: these two
/// must be neighbours, though every sum overflows. Fails if the sums are scaled down by less than the number of points.
#[test]
fn overflowing_sums_of_many_leaves() {
    let n = 300;
    let mut d = vec![f64::MAX; n * (n - 1) / 2];
    d[n - 2] = f64::MAX / 2.0;
    let rows: Vec<[f64; 4]> = (0..n - 1)
        .map(|t| [if t == 0 { 0.0 } else { (n + t - 1) as f64 }, (t + 1) as f64, 1.0, (t + 2) as f64])
        .collect();
    let (o, sum) = Tree::from_rows(&rows).unwrap().optimal_order(&d, &mut go()).unwrap();
    assert_eq!(sum, f64::INFINITY);
    let w = o.leaves();
    assert!(w.windows(2).any(|p| p == [0, n - 1] || p == [n - 1, 0]), "{w:?}");
}

/// Ties at the inner ends: 4 + 1 leaves on the left, all distances 1. The rule gives the smallest inner end by the old places.
#[test]
fn ties_of_inner_ends() {
    // left child: (0 1) with (2 3); right child: point 4. The root's ends are 0 and 4; the end inside is then 2 or 3
    let rows = [[0.0, 1.0, 1.0, 2.0], [2.0, 3.0, 1.0, 2.0], [5.0, 6.0, 1.0, 4.0], [7.0, 4.0, 1.0, 5.0]];
    let (o, sum) = Tree::from_rows(&rows).unwrap().optimal_order(&[1.0; 10], &mut go()).unwrap();
    assert_eq!((o.leaves(), sum), (vec![0, 1, 3, 2, 4], 4.0));
}
