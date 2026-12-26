//! Fixed numbers for every public function, option and field. tests/fixed.txt is made by tools/make_fixed.py: exact rational arithmetic
//! and roots with 60 digits, window by window, independent of src/ and check/. These tests need no other crate.
mod common;
use common::never;
use roll_moments::*;

const X: [f64; 12] = [0.1, 2.5, -1.3, 7.75, 0.3, 4.2, -6.1, 3.3, 1.1, 9.4, 0.7, -2.2];
const Y: [f64; 12] = [1.9, -0.4, 3.6, 2.2, 8.1, -5.5, 0.6, 7.3, 2.9, 1.4, -3.7, 6.5];
const G: [f64; 12] = [0.1, f64::NAN, -1.3, 7.75, 0.3, f64::INFINITY, -6.1, 3.3, 1.1, f64::NEG_INFINITY, 0.7, -2.2];
const NAN: f64 = f64::NAN;
const INF: f64 = f64::INFINITY;

fn want(name: &str) -> Vec<f64> {
    let line = include_str!("fixed.txt").lines().find_map(|l| l.split_once(" | ").filter(|p| p.0 == name));
    line.unwrap_or_else(|| panic!("no line {name}")).1.split_whitespace().map(|v| v.parse().unwrap()).collect()
}
/// The same bits, or both NaN; -0.0 equals 0.0
fn same(name: &str, got: &[f64], want: &[f64]) {
    assert!(got.len() == want.len() && got.iter().zip(want).all(|(g, w)| g == w || g.is_nan() && w.is_nan()), "{name}\n got {got:?}\nwant {want:?}");
}
fn times(x: &[f64], k: i32) -> Vec<f64> {
    x.iter().map(|v| v * 2f64.powi(k)).collect()
}
const ONE: [(&str, Stat, i32); 13] = [
    ("sum", Stat::Sum, 1),
    ("mean", Stat::Mean, 1),
    ("var 0", Stat::Var { ddof: 0 }, 2),
    ("var 1", Stat::Var { ddof: 1 }, 2),
    ("var 2", Stat::Var { ddof: 2 }, 2),
    ("std 0", Stat::Std { ddof: 0 }, 1),
    ("std 1", Stat::Std { ddof: 1 }, 1),
    ("sem 0", Stat::Sem { ddof: 0 }, 1),
    ("sem 1", Stat::Sem { ddof: 1 }, 1),
    ("skew 0", Stat::Skew { unbiased: false }, 0),
    ("skew 1", Stat::Skew { unbiased: true }, 0),
    ("kurt 0", Stat::Kurt { unbiased: false }, 0),
    ("kurt 1", Stat::Kurt { unbiased: true }, 0),
];
const TWO: [(&str, PairStat, i32); 4] =
    [("cov 0", PairStat::Cov { ddof: 0 }, 2), ("cov 1", PairStat::Cov { ddof: 1 }, 2), ("cov 2", PairStat::Cov { ddof: 2 }, 2), ("corr", PairStat::Corr, 0)];

fn five() -> Bounds {
    Bounds::fixed(12, 5, false, Closed::Right, 1, &mut never()).unwrap()
}

/// Every statistic, with and without gaps; then the data times 2^k, which moves them to the arithmetic with its own exponents
#[test]
fn values() {
    let (b, o) = (five(), Options::new(0));
    for (name, stat, power) in ONE {
        for k in [0, -450, 450, -990] {
            // (what a power of 2 does to the result must be exact)
            if k == -990 && power != 1 && power != 0 {
                continue;
            }
            for (gaps, x) in [("", X), ("gaps ", G)] {
                let out = rolling(&times(&x, k), &b.start, &b.end, stat, &o, &mut never()).unwrap();
                same(&format!("{gaps}{name}, 2^{k}"), &out, &times(&want(&format!("{gaps}{name}")), k * power));
            }
        }
    }
    for (name, stat, power) in TWO {
        for (k, l) in [(0, 0), (-450, -450), (450, 450), (-600, 600), (600, 400)] {
            for (gaps, x) in [("", X), ("gaps ", G)] {
                let out = rolling_pair(&times(&x, k), &times(&Y, l), &b.start, &b.end, stat, &o, &mut never()).unwrap();
                same(&format!("{gaps}{name}, 2^{k}, 2^{l}"), &out, &times(&want(&format!("{gaps}{name}")), (k + l) / 2 * power));
                // the columns change places
                let out = rolling_pair(&times(&Y, l), &times(&x, k), &b.start, &b.end, stat, &o, &mut never()).unwrap();
                same(&format!("{gaps}{name}, exchanged"), &out, &times(&want(&format!("{gaps}{name}")), (k + l) / 2 * power));
            }
        }
    }
}

/// One window of 2^17 + 1 rows: the powers of n are computed in another way
#[test]
fn long_window() {
    let n = (1usize << 17) + 1;
    let x: Vec<f64> = (0..n).map(|i| (i * i) as f64).collect();
    let y: Vec<f64> = (0..n).map(|i| (i * (i % 7)) as f64).collect();
    let one = |s| rolling(&x, &[0], &[n], s, &Options::new(1), &mut never()).unwrap()[0];
    let two = |s| rolling_pair(&x, &y, &[0], &[n], s, &Options::new(1), &mut never()).unwrap()[0];
    let got = [
        one(Stat::Sum),
        one(Stat::Mean),
        one(Stat::Var { ddof: 1 }),
        one(Stat::Std { ddof: 0 }),
        one(Stat::Sem { ddof: 1 }),
        one(Stat::Skew { unbiased: false }),
        one(Stat::Skew { unbiased: true }),
        one(Stat::Kurt { unbiased: false }),
        one(Stat::Kurt { unbiased: true }),
        two(PairStat::Cov { ddof: 1 }),
        two(PairStat::Corr),
    ];
    same("long", &got, &want("long"));
}

#[test]
fn weighted_values() {
    let (w, signed) = ([0.3, 1.1, 0.0, 0.7], [0.3, -1.1, 0.4, 0.7]);
    let o = Options::new(0);
    let all = [
        ("sum", WeightedStat::Sum, 1),
        ("mean", WeightedStat::Mean, 1),
        ("var 0", WeightedStat::Var { ddof: 0 }, 2),
        ("var 1", WeightedStat::Var { ddof: 1 }, 2),
        ("var 2", WeightedStat::Var { ddof: 2 }, 2),
        ("std 0", WeightedStat::Std { ddof: 0 }, 1),
        ("std 1", WeightedStat::Std { ddof: 1 }, 1),
    ];
    for (name, stat, power) in all {
        // x times 2^k, the weights times 2^l
        for (k, l) in [(0, 0), (-300, 0), (300, 0), (0, 200), (300, -200)] {
            let scale = k * power + if name == "sum" { l } else { 0 };
            for (gaps, x) in [("", X), ("gaps ", G)] {
                let out = weighted(&times(&x, k), &times(&w, l), 2, 1, stat, &o, &mut never()).unwrap();
                same(&format!("{gaps}{name}, 2^{k}, 2^{l}"), &out, &times(&want(&format!("weights {gaps}{name}")), scale));
            }
            if name == "sum" || name == "mean" {
                let out = weighted(&times(&X, k), &times(&signed, l), 2, 1, stat, &o, &mut never()).unwrap();
                same(&format!("signed {name}, 2^{k}, 2^{l}"), &out, &times(&want(&format!("signed {name}")), scale));
            }
        }
        let every_third: Vec<f64> = want(&format!("weights {name}")).into_iter().step_by(3).collect();
        same(name, &weighted(&X, &w, 2, 3, stat, &o, &mut never()).unwrap(), &every_third);
    }
}

/// The options, by hand from SPEC.md's rules: small integers
#[test]
fn options() {
    let x = [1.0, NAN, 5.0, INF, 7.0, 9.0];
    let y = [2.0, 1.0, NAN, 4.0, 3.0, 7.0];
    let b = Bounds::fixed(6, 3, false, Closed::Right, 1, &mut never()).unwrap();
    let base = Options::new(1);
    assert_eq!(
        base,
        Options { min_periods: 1, min_rows: 0, missing: Missing::Skip, infinite: Infinite::AsMissing, single_is_zero: false, max_work: u64::MAX }
    );
    let one = |s, o: &Options| rolling(&x, &b.start, &b.end, s, o, &mut never()).unwrap();
    let two = |s, o: &Options| rolling_pair(&x, &y, &b.start, &b.end, s, o, &mut never()).unwrap();
    let w = |s, o: &Options| weighted(&x, &[1.0, 2.0, 1.0], 2, 1, s, o, &mut never()).unwrap();
    let mp2 = Options::new(2);
    let rows = Options { min_rows: 3, ..base };
    let whole = Options { missing: Missing::Propagate, ..base };
    let ieee = Options { infinite: Infinite::Propagate, ..base };
    let zero = Options { single_is_zero: true, ..base };
    for (o, sum, mean, wsum, wmean, cov) in [
        (base, [1.0, 1.0, 6.0, 5.0, 12.0, 16.0], [1.0, 1.0, 3.0, 5.0, 6.0, 8.0], [1.0, 2.0, 6.0, 10.0, 12.0, 23.0], [1.0, 1.0, 3.0, 5.0, 6.0, 23.0 / 3.0], [NAN, NAN, NAN, NAN, NAN, 4.0]),
        (mp2, [NAN, NAN, 6.0, NAN, 12.0, 16.0], [NAN, NAN, 3.0, NAN, 6.0, 8.0], [NAN, NAN, 6.0, NAN, 12.0, 23.0], [NAN, NAN, 3.0, NAN, 6.0, 23.0 / 3.0], [NAN, NAN, NAN, NAN, NAN, 4.0]),
        (rows, [NAN, NAN, 6.0, 5.0, 12.0, 16.0], [NAN, NAN, 3.0, 5.0, 6.0, 8.0], [NAN, NAN, 6.0, 10.0, 12.0, 23.0], [NAN, NAN, 3.0, 5.0, 6.0, 23.0 / 3.0], [NAN, NAN, NAN, NAN, NAN, 4.0]),
        // (an infinity counts as missing here)
        (whole, [1.0, NAN, NAN, NAN, NAN, NAN], [1.0, NAN, NAN, NAN, NAN, NAN], [1.0, NAN, NAN, NAN, NAN, NAN], [1.0, NAN, NAN, NAN, NAN, NAN], [NAN; 6]),
        (ieee, [1.0, 1.0, 6.0, INF, INF, INF], [1.0, 1.0, 3.0, INF, INF, INF], [1.0, 2.0, 6.0, INF, INF, INF], [1.0, 1.0, 3.0, INF, INF, INF], [NAN; 6]),
        (zero, [1.0, 1.0, 6.0, 5.0, 12.0, 16.0], [1.0, 1.0, 3.0, 5.0, 6.0, 8.0], [1.0, 2.0, 6.0, 10.0, 12.0, 23.0], [1.0, 1.0, 3.0, 5.0, 6.0, 23.0 / 3.0], [0.0, 0.0, 0.0, NAN, 0.0, 4.0]),
    ] {
        same(&format!("sum {o:?}"), &one(Stat::Sum, &o), &sum);
        same(&format!("mean {o:?}"), &one(Stat::Mean, &o), &mean);
        same(&format!("weighted sum {o:?}"), &w(WeightedStat::Sum, &o), &wsum);
        same(&format!("weighted mean {o:?}"), &w(WeightedStat::Mean, &o), &wmean);
        same(&format!("cov {o:?}"), &two(PairStat::Cov { ddof: 1 }, &o), &cov);
    }
    // one value: 0 only for ddof = 1, and only if asked
    let root = 2f64.sqrt();
    for (s, v) in [(Stat::Var { ddof: 1 }, [8.0, 2.0, 2.0]), (Stat::Std { ddof: 1 }, [2.0 * root, root, root]), (Stat::Sem { ddof: 1 }, [2.0, 1.0, 1.0])] {
        same("one value", &one(s, &base), &[NAN, NAN, v[0], NAN, v[1], v[2]]);
        same("one value, 0", &one(s, &zero), &[0.0, 0.0, v[0], 0.0, v[1], v[2]]);
        same("min_rows", &one(s, &Options { min_rows: 3, ..zero }), &[NAN, NAN, v[0], 0.0, v[1], v[2]]);
        same("infinite", &one(s, &Options { infinite: Infinite::Propagate, ..zero }), &[0.0, 0.0, v[0], NAN, NAN, NAN]);
    }
    same("ddof 2", &one(Stat::Var { ddof: 2 }, &zero), &[NAN; 6]);
    same("cov, ddof 2", &two(PairStat::Cov { ddof: 2 }, &zero), &[NAN; 6]);
    for s in [WeightedStat::Var { ddof: 1 }, WeightedStat::Std { ddof: 1 }] {
        let one = |x: &[f64], o: &Options| weighted(x, &[1.0, 0.0], 1, 1, s, o, &mut never()).unwrap();
        same("weighted, no weight or one", &one(&[4.0, 6.0], &zero), &[NAN, 0.0]);
        same("weighted, not asked", &one(&[4.0, 6.0], &base), &[NAN, NAN]);
    }
    // Count: values that aren't NaN, min_periods compared with rows
    same("count", &one(Stat::Count, &Options::new(2)), &[NAN, 1.0, 2.0, 2.0, 3.0, 3.0]);
    same("count, min_rows", &one(Stat::Count, &rows), &[NAN, NAN, 2.0, 2.0, 3.0, 3.0]);
    // both infinities, and a negative one
    let z = [1.0, -INF, INF, 2.0];
    let b = Bounds::fixed(4, 2, false, Closed::Right, 1, &mut never()).unwrap();
    for s in [Stat::Sum, Stat::Mean] {
        same("signs", &rolling(&z, &b.start, &b.end, s, &ieee, &mut never()).unwrap(), &[1.0, -INF, NAN, INF]);
    }
    for s in [WeightedStat::Sum, WeightedStat::Mean] {
        same("signs, weighted", &weighted(&z, &[1.0; 2], 1, 1, s, &ieee, &mut never()).unwrap(), &[1.0, -INF, NAN, INF]);
    }
}

/// Rows of SPEC.md's table "Where pandas differs" that need few values
#[test]
fn beside_pandas() {
    let all = |x: &[f64], start: &[usize], end: &[usize], s| rolling(x, start, end, s, &Options::new(1), &mut never()).unwrap();
    // windows that shrink to one value: pandas gives 1.8e-7
    let x = [7.0, 7.0, 7.0, 0.1, 0.3];
    for s in [Stat::Var { ddof: 0 }, Stat::Std { ddof: 0 }, Stat::Sem { ddof: 0 }] {
        assert_eq!(all(&x, &[0, 1, 2, 3, 4], &[5; 5], s)[4], 0.0);
    }
    // an infinity isn't counted under the root either
    for gap in [INF, -INF, NAN] {
        same("sem", &all(&[1.0, gap, 3.0], &[0; 3], &[1, 2, 3], Stat::Sem { ddof: 1 }), &[NAN, NAN, 1.0]);
    }
}

#[test]
fn bounds() {
    // the first row and the number of rows of each window
    let look = |name: &str, b: Result<Bounds, Error>| {
        let b = b.unwrap();
        let got: Vec<f64> = b.start.iter().zip(&b.end).flat_map(|(s, e)| if s < e { [*s as f64, (e - s) as f64] } else { [0.0, 0.0] }).collect();
        same(name, &got, &want(name));
    };
    let c = &mut never();
    let t = [0, 1, 1, 3, 4, 7, 8, 8, 12];
    let falling = t.map(|v| 12 - v);
    for closed in [Closed::Right, Closed::Left, Closed::Both, Closed::Neither] {
        for w in [3, 4] {
            look(&format!("fixed {w} {closed:?}"), Bounds::fixed(7, w, false, closed, 1, c));
            look(&format!("fixed {w} centred {closed:?}"), Bounds::fixed(7, w, true, closed, 2, c));
        }
        look(&format!("time 3 {closed:?}"), Bounds::time(&t, 3, false, closed, 1, c));
        look(&format!("time 3 centred {closed:?}"), Bounds::time(&t, 3, true, closed, 2, c));
        look(&format!("time 4 centred {closed:?}"), Bounds::time(&t, 4, true, closed, 1, c));
        look(&format!("time 3 falling {closed:?}"), Bounds::time(&falling, 3, false, closed, 1, c));
    }
    look("around 2 1", Bounds::around(7, 2, 1, 1, c));
    look("around 0 3 step 2", Bounds::around(7, 0, 3, 2, c));
    look("expanding", Bounds::expanding(5, 1, c));
    look("expanding step 3", Bounds::expanding(8, 3, c));
    let g = Bounds::grouped(&[(3, Bounds { start: vec![0, 0, 1], end: vec![1, 2, 3] }), (0, Bounds::default()), (2, Bounds { start: vec![0, 1], end: vec![1, 2] })]);
    assert_eq!(g, Ok(Bounds { start: vec![0, 0, 1, 3, 4], end: vec![1, 2, 3, 4, 5] }));
}

/// Every error, with its text; more rows than there can be are a matter of memory
#[test]
fn refusals() {
    let c = &mut never();
    let o = Options::new(1);
    let text = |e: Result<Vec<f64>, Error>| e.unwrap_err().to_string();
    let fixed = |n, step| Bounds::fixed(n, 2, false, Closed::Right, step, &mut never()).map(|_| vec![]);
    let time = |t: &[i64], span| Bounds::time(t, span, false, Closed::Right, 1, &mut never()).map(|_| vec![]);
    assert_eq!(text(rolling(&[1.0], &[0, 0], &[1], Stat::Sum, &o, c)), "the columns or bounds have different lengths");
    assert_eq!(text(rolling(&[1.0], &[0, 0], &[1, 2], Stat::Sum, &o, c)), "window 1 ends after the last row");
    assert_eq!(text(time(&[0, 2, 1], 1)), "times must be sorted (row 2 is out of order)");
    assert_eq!(text(fixed(2, 0)), "step must be at least 1");
    assert_eq!(text(time(&[0], 0)), "the time span must be positive");
    assert_eq!(text(fixed(usize::MAX, 1)), "not enough memory");
    assert_eq!(Error::TooLong.to_string(), "too many rows (more than 268435456 in a window whose covariance is near the limit of a double)");
    assert_eq!(text(rolling(&[1.0; 9], &[0], &[9], Stat::Sum, &Options { max_work: 8, ..o }, c)), "the windows need more work than the limit allows");
    assert_eq!(text(weighted(&[1.0], &[1.0, INF], 0, 1, WeightedStat::Sum, &o, c)), "weight 1 is not finite, or is negative for a variance");
    assert_eq!(text(rolling(&[1.0], &[0], &[1], Stat::Sum, &o, &mut || true)), "cancelled");
    // the other functions
    assert_eq!(rolling_pair(&[1.0], &[1.0], &[0], &[2], PairStat::Corr, &o, c), Err(Error::Bounds { row: 0 }));
    assert_eq!(rolling_pair(&[1.0], &[1.0], &[0], &[1, 1], PairStat::Corr, &o, c), Err(Error::Length));
    assert_eq!(rolling_pair(&[1.0; 9], &[1.0; 9], &[0], &[9], PairStat::Corr, &Options { max_work: 8, ..o }, c), Err(Error::Work));
    assert_eq!(weighted(&[1.0; 9], &[1.0; 9], 8, 1, WeightedStat::Sum, &Options { max_work: 20, ..o }, c), Err(Error::Work));
    assert_eq!(weighted(&[1.0], &[1.0, -1.0], 0, 1, WeightedStat::Std { ddof: 0 }, &o, c), Err(Error::Weight { index: 1 }));
    assert_eq!(Bounds::around(usize::MAX, 1, 1, 1, c), Err(Error::Memory));
    assert_eq!(Bounds::around(3, 1, 1, 0, c), Err(Error::Step));
    // (no limit on the rows but memory: two windows of a column of 2^28 + 1)
    assert_eq!(Bounds::expanding((1 << 28) + 1, 1 << 28, c), Ok(Bounds { start: vec![0, 0], end: vec![1, (1 << 28) + 1] }));
    assert_eq!(Bounds::expanding(3, 0, c), Err(Error::Step));
    assert_eq!(Bounds::time(&[0], 1, false, Closed::Right, 0, c), Err(Error::Step));
    assert_eq!(Bounds::grouped(&[(3, Bounds { start: vec![0], end: vec![] })]), Err(Error::Length));
    assert_eq!(Bounds::grouped(&[(usize::MAX, Bounds::default()), (1, Bounds::default())]), Err(Error::TooLong));
}

/// Every function that takes `cancel` asks at its start, and again about every 4096 steps
#[test]
fn every_cancel_is_asked() {
    let n = 20_000;
    let x: Vec<f64> = (0..n).map(|i| (i % 10) as f64).collect();
    let t: Vec<i64> = (0..n as i64).collect();
    let (b, o) = (Bounds::fixed(n, 50, false, Closed::Right, 1, &mut never()).unwrap(), Options::new(1));
    let ways: [(&str, &dyn Fn(&mut dyn FnMut() -> bool) -> Option<Error>); 7] = [
        ("fixed", &|c| Bounds::fixed(n, 5, true, Closed::Both, 1, c).err()),
        ("around", &|c| Bounds::around(n, 5, 5, 1, c).err()),
        ("expanding", &|c| Bounds::expanding(n, 1, c).err()),
        ("time", &|c| Bounds::time(&t, 5, true, Closed::Both, 1, c).err()),
        ("rolling", &|c| rolling(&x, &b.start, &b.end, Stat::Kurt { unbiased: true }, &o, c).err()),
        ("rolling_pair", &|c| rolling_pair(&x, &x, &b.start, &b.end, PairStat::Corr, &o, c).err()),
        ("weighted", &|c| weighted(&x, &[1.0; 9], 8, 1, WeightedStat::Std { ddof: 1 }, &o, c).err()),
    ];
    for (name, f) in ways {
        let mut asked = 0;
        assert_eq!(f(&mut || { asked += 1; false }), None, "{name}");
        assert!(asked >= n / 4096, "{name}: {asked}");
        for stop in 1..=asked {
            let mut k = 0;
            assert_eq!(f(&mut || { k += 1; k == stop }), Some(Error::Cancelled), "{name} {stop}");
            assert_eq!(k, stop, "{name}: goes on after it was cancelled");
        }
    }
}

/// By hand (`--ignored`): it reads 2 GB. There is no limit on the rows of a weighted call.
#[cfg(target_pointer_width = "64")]
#[test]
#[ignore = "2 GB"]
fn weighted_takes_long_columns() {
    let rows = 1 << 28;
    let long = vec![0.0; rows + 1];
    let o = Options::new(1);
    assert_eq!(weighted(&long, &[1.0], 0, rows, WeightedStat::Sum, &o, &mut never()), Ok(vec![0.0, 0.0]));
    assert_eq!(weighted(&[1.0], &long, 0, 1, WeightedStat::Sum, &o, &mut never()), Ok(vec![0.0]));
}
