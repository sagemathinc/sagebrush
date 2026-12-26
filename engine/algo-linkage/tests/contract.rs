//! The rules of SPEC.md: errors, limits, conventions, extreme inputs, cancelling, and SciPy's recorded answers.

use linkage::{correlation as correlation_of, *};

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
fn correlation(x: &[f64], y: &[f64]) -> Option<f64> {
    correlation_of(x, y, &mut go()).unwrap()
}
fn link(n: usize, d: &[f64], m: Method) -> Result<Tree, Error> {
    linkage(n, d.to_vec(), m, &mut go())
}

struct Rng(u64);
impl Rng {
    fn next(&mut self) -> u64 {
        self.0 ^= self.0 << 13;
        self.0 ^= self.0 >> 7;
        self.0 ^= self.0 << 17;
        self.0
    }
    fn unit(&mut self) -> f64 {
        (self.next() >> 11) as f64 / (1u64 << 53) as f64
    }
}

#[test]
fn errors() {
    use Error::*;
    let nan = f64::NAN;
    for m in ALL {
        assert_eq!(link(0, &[], m), Err(TooFew));
        assert_eq!(link(1, &[], m), Err(TooFew));
        assert_eq!(link(MAX_LEAVES + 1, &[], m), Err(TooMany));
        assert_eq!(link(usize::MAX, &[], m), Err(TooMany));
        assert_eq!(link(MAX_LEAVES, &[], m), Err(BadShape));
        assert_eq!(link(3, &[1.0; 2], m), Err(BadShape));
        assert_eq!(link(3, &[1.0; 4], m), Err(BadShape));
        for bad in [nan, f64::INFINITY, -1.0, -f64::MIN_POSITIVE] {
            assert_eq!(link(3, &[1.0, 2.0, bad], m), Err(BadEntry(2)));
        }
        assert_eq!(linkage_points(0, &[], m, &mut go()), Err(BadShape));
        assert_eq!(linkage_points(2, &[1.0; 5], m, &mut go()), Err(BadShape));
        assert_eq!(linkage_points(2, &[1.0; 2], m, &mut go()), Err(TooFew));
        assert_eq!(linkage_points(1, &[0.0, nan], m, &mut go()), Err(BadEntry(1)));
        assert_eq!(linkage_points(1, &[f64::MAX, -f64::MAX], m, &mut go()), Err(TooLarge));
        // 2^1000 is the limit where squares are used
        let (a, b) = (2f64.powi(1000), 2f64.powi(1000) * 1.0000001);
        assert!(link(2, &[a], m).is_ok());
        let squares = matches!(m, Method::Centroid | Method::Median | Method::Ward);
        assert_eq!(link(2, &[b], m).err(), squares.then_some(TooLarge));
        assert_eq!(linkage_points(1, &[0.0, b], m, &mut go()).err(), squares.then_some(TooLarge));
    }
    let good = [[0.0, 1.0, 5.0, 2.0], [2.0, 3.0, 1.0, 2.0], [5.0, 4.0, 6.0, 4.0]];
    let t = Tree::from_rows(&good).unwrap();
    assert_eq!(Tree::from_rows(&[]), Err(TooFew));
    let bad = |i: usize, j: usize, x: f64| {
        let mut z = good;
        z[i][j] = x;
        assert_eq!(Tree::from_rows(&z), Err(BadMerge(i)), "{i} {j} {x}");
    };
    for x in [-1.0, 0.5, nan, f64::INFINITY, 1.0, 4.0, 1e300] {
        bad(0, 0, x);
    }
    bad(1, 1, 5.0); // itself
    bad(1, 0, 0.0); // used before
    bad(2, 0, 6.0);
    for x in [-1.0, nan, f64::INFINITY] {
        bad(1, 2, x);
    }
    for x in [1.0, 3.0, nan] {
        bad(1, 3, x);
    }
    assert_eq!(t.cut_distance(nan), Err(BadOption));
    assert_eq!(t.cut_count(0), Err(BadOption));
    assert_eq!(t.cut_last_merges(0), Err(BadOption));
    assert_eq!(t.cut_last_merges(5), Err(BadOption));
    let s = t.inconsistent(2, Formula::Centered, &mut go()).unwrap();
    assert_eq!(t.cut_inconsistent(&s[1..], 1.0), Err(BadShape));
    assert_eq!(t.cut_inconsistent(&s, nan), Err(BadOption));
    let mut s = s;
    s[1][3] = nan;
    assert_eq!(t.cut_inconsistent(&s, 1.0), Err(BadEntry(1)));
    assert_eq!(t.optimal_order(&[1.0; 5], &mut go()).err(), Some(BadShape));
    assert_eq!(t.optimal_order(&[1.0, 1.0, 1.0, 1.0, 1.0, nan], &mut go()).err(), Some(BadEntry(5)));
    // long chains: too long for the leaf order, and for condensed output
    let chain = |n: usize| {
        let z: Vec<[f64; 4]> = (0..n - 1)
            .map(|t| [if t == 0 { 0.0 } else { (n + t - 1) as f64 }, (t + 1) as f64, 1.0, (t + 2) as f64])
            .collect();
        Tree::from_rows(&z).unwrap()
    };
    assert_eq!(chain(6_000).optimal_order(&[], &mut go()).err(), Some(BadShape));
    assert_eq!(chain(300_000).leaves().len(), 300_000);
    assert_eq!(correlation(&[1.0], &[1.0]), None);
    assert_eq!(correlation(&[1.0, nan], &[1.0, 2.0]), None);
    // the extremes of the range; the coefficient is rounded
    assert!((correlation(&[0.0, 5e-324], &[f64::MAX, -f64::MAX]).unwrap() + 1.0).abs() < 1e-15);
    assert_eq!(correlation(&[1.0, 2.0], &[1.0]), None);
    assert_eq!(correlation(&[1.0, 2.0], &[3.0, 3.0]), None);
}

#[test]
fn small_examples() {
    // n = 2
    for m in ALL {
        assert_eq!(link(2, &[3.0], m).unwrap().rows(), [[0.0, 1.0, 3.0, 2.0]]);
        assert_eq!(linkage_points(2, &[0.0, 0.0, 3.0, 4.0], m, &mut go()).unwrap().rows(), [[0.0, 1.0, 5.0, 2.0]]);
    }
    // the sides 3, 4, 5: second heights by hand
    let second = |m| link(3, &[3.0, 4.0, 5.0], m).unwrap().rows()[1][2];
    assert_eq!(second(Method::Single), 4.0);
    assert_eq!(second(Method::Complete), 5.0);
    assert_eq!(second(Method::Average), 4.5);
    assert_eq!(second(Method::Weighted), 4.5);
    let to_middle = (4.0f64 * 4.0 + 1.5 * 1.5).sqrt(); // from (0,4) to (1.5,0)
    assert!((second(Method::Centroid) - to_middle).abs() < 1e-15 * 8.0);
    assert!((second(Method::Median) - to_middle).abs() < 1e-15 * 8.0);
    assert!((second(Method::Ward) - (4.0f64 / 3.0).sqrt() * to_middle).abs() < 1e-15 * 8.0);
    // an inversion: a triangle with sides 1, 1.001, 1.001 has a height below 1
    for m in [Method::Centroid, Method::Median] {
        let z = link(3, &[1.0, 1.001, 1.001], m).unwrap().rows();
        assert!(z[1][2] < z[0][2] && z[1][2] > 0.86);
    }
    // walking order of the labels: children that are merges before children that are points
    let t = Tree::from_rows(&[[1.0, 2.0, 1.0, 2.0], [0.0, 4.0, 2.0, 3.0], [5.0, 3.0, 3.0, 4.0]]).unwrap();
    assert_eq!(t.leaves(), [0, 1, 2, 3]);
    assert_eq!(t.cut_distance(1.0).unwrap(), [2, 1, 1, 3]);
    assert_eq!(t.cut_distance(0.0).unwrap(), [3, 1, 2, 4]);
    assert_eq!(t.cut_distance(3.0).unwrap(), [1, 1, 1, 1]);
    assert_eq!(t.cut_count(4).unwrap(), [1, 2, 3, 4]);
    assert_eq!(t.cut_last_merges(1).unwrap(), [0, 0, 0, 0]);
    // the tree of SPEC.md with a maximum out of order
    let t = Tree::from_rows(&[[0.0, 1.0, 5.0, 2.0], [2.0, 3.0, 1.0, 2.0], [4.0, 5.0, 6.0, 4.0]]).unwrap();
    assert_eq!(t.cut_count(3).unwrap(), [1, 2, 3, 3]);
    // the leaf order of SPEC.md
    let d = [4.0, 8.0, 7.0, 1.0, 3.0, 6.0];
    assert_eq!(link(4, &d, Method::Average).unwrap().optimal_order(&d, &mut go()).unwrap().1, 11.0);
    // equal heights
    let t = link(6, &[0.1; 15], Method::Complete).unwrap();
    for r in t.inconsistent(5, Formula::Centered, &mut go()).unwrap() {
        assert_eq!((r[0], r[1], r[3]), (0.1, 0.0, 0.0));
    }
}

/// A power of two on all distances only scales the heights, also where squares leave the range of f64.
#[test]
fn scales() {
    let mut r = Rng(11);
    for _ in 0..300 {
        let n = 2 + (r.next() % 12) as usize;
        let d: Vec<f64> = (0..n * (n - 1) / 2).map(|_| 0.5 + r.unit()).collect();
        for m in ALL {
            let t = link(n, &d, m).unwrap();
            let (o, sum) = t.optimal_order(&d, &mut go()).unwrap();
            let c = t.cophenetic(&mut go()).unwrap();
            let s = t.inconsistent(3, Formula::Centered, &mut go()).unwrap();
            for e in [-1000, -700, -560, -460, -300, 440, 560, 700, 998] {
                let f = 2f64.powi(e);
                let by = |v: &[f64]| v.iter().map(|x| x * f).collect::<Vec<f64>>();
                let u = link(n, &by(&d), m).unwrap();
                let want: Vec<[f64; 4]> = t.rows().iter().map(|r| [r[0], r[1], r[2] * f, r[3]]).collect();
                assert_eq!(u.rows(), want, "{m:?} {e}");
                let (p, scaled) = u.optimal_order(&by(&d), &mut go()).unwrap();
                assert_eq!((p.leaves(), scaled), (o.leaves(), sum * f));
                for (x, y) in s.iter().zip(u.inconsistent(3, Formula::Centered, &mut go()).unwrap()) {
                    assert_eq!([x[0] * f, x[1] * f, x[2], x[3]], y);
                }
                if n > 2 {
                    assert_eq!(correlation(&c, &d), correlation(&by(&c), &by(&d)));
                }
            }
        }
    }
    // tiny distances beside a huge one, in the leaf order; then sums beyond the range of f64
    let tiny = 5e-324;
    let d = [f64::MAX, tiny, 3.0 * tiny];
    let t = Tree::from_rows(&[[0.0, 1.0, 1.0, 2.0], [2.0, 3.0, 1.0, 3.0]]).unwrap();
    assert_eq!(t.optimal_order(&d, &mut go()).unwrap().1, f64::MAX);
    let t = Tree::from_rows(&[[0.0, 2.0, 1.0, 2.0], [1.0, 3.0, 1.0, 3.0]]).unwrap();
    let (o, sum) = t.optimal_order(&d, &mut go()).unwrap();
    assert_eq!((o.leaves(), sum), (vec![1, 2, 0], 4.0 * tiny));
    let m = f64::MAX;
    let d = [m, m, 0.6 * m, 0.7 * m, m, m];
    let t = link(4, &d, Method::Single).unwrap();
    let (o, sum) = t.optimal_order(&d, &mut go()).unwrap();
    assert_eq!(sum, f64::INFINITY);
    let best = o.leaves();
    let has = |a: usize, b: usize| best.windows(2).any(|p| p == [a, b] || p == [b, a]);
    assert!(has(0, 3) && has(1, 2), "{best:?}");
    // the largest numbers
    for m in [Method::Single, Method::Complete, Method::Average, Method::Weighted] {
        let t = link(5, &[f64::MAX; 10], m).unwrap();
        assert!(t.rows().iter().all(|r| r[2] == f64::MAX), "{m:?}");
        assert_eq!(t.inconsistent(4, Formula::Centered, &mut go()).unwrap()[3], [f64::MAX, 0.0, 4.0, 0.0]);
    }
}

/// Points: a power of two on all coordinates only scales the heights; equal and close points with large coordinates.
#[test]
fn scales_of_points() {
    let mut r = Rng(12);
    for _ in 0..300 {
        let n = 2 + (r.next() % 9) as usize;
        let x: Vec<f64> = (0..3 * n).map(|_| (r.next() % 6) as f64).collect();
        for m in ALL {
            let t = linkage_points(3, &x, m, &mut go()).unwrap();
            for e in [-1000, -700, -460, -300, 300, 424, 440, 700, 990] {
                let f = 2f64.powi(e);
                let y: Vec<f64> = x.iter().map(|x| x * f).collect();
                let want: Vec<[f64; 4]> = t.rows().iter().map(|r| [r[0], r[1], r[2] * f, r[3]]).collect();
                assert_eq!(linkage_points(3, &y, m, &mut go()).unwrap().rows(), want, "{m:?} {e}");
            }
        }
    }
    for b in [2f64.powi(424), 1e130, 1e200, 1e300] {
        for m in ALL {
            assert_eq!(linkage_points(1, &[b, b], m, &mut go()).unwrap().rows(), [[0.0, 1.0, 0.0, 2.0]]);
            let z = linkage_points(2, &[b, 0.0, b, 1e-150, b, 3e-150], m, &mut go()).unwrap().rows();
            assert_eq!(z, link(3, &[1e-150, 3e-150, 3e-150 - 1e-150], m).unwrap().rows());
            let z = linkage_points(1, &[b, b, 0.0], m, &mut go()).unwrap().rows();
            assert_eq!(z, link(3, &[0.0, b, b], m).unwrap().rows());
            assert_eq!(z[0], [0.0, 1.0, 0.0, 2.0]);
        }
        // by hand
        let z = linkage_points(1, &[b, b, 0.0, 0.25 * b], Method::Complete, &mut go()).unwrap().rows();
        assert_eq!(z, [[0.0, 1.0, 0.0, 2.0], [2.0, 3.0, 0.25 * b, 2.0], [4.0, 5.0, b, 4.0]]);
    }
    // sums of two distances that overflow
    for m in [Method::Average, Method::Weighted] {
        let h = link(3, &[1e308, 1.6e308, 1.2e308], m).unwrap().rows()[1][2];
        assert!((h / 1.4e308 - 1.0).abs() < 1e-15, "{m:?} {h}");
    }
    let h = link(4, &[1e307, 1e307, 1.7e308, 1e307, 1.4e308, 1.4e308], Method::Average).unwrap().rows()[2][2];
    assert!((h / 1.5e308 - 1.0).abs() < 1e-15, "{h}");
}

/// Ties in the leaf order: all distances 1, so every arrangement has the same sum. The rule: smallest ends of the root by the
/// old places, then the smallest inner ends of each merge.
#[test]
fn ties_of_the_leaf_order() {
    let t = link(4, &[1.0, 1.0, 1.0, 1.0, 1.0, 1.0], Method::Complete).unwrap();
    let balanced = Tree::from_rows(&[[0.0, 1.0, 1.0, 2.0], [2.0, 3.0, 1.0, 2.0], [4.0, 5.0, 1.0, 4.0]]).unwrap();
    let (o, sum) = balanced.optimal_order(&[1.0; 6], &mut go()).unwrap();
    // ends 0 and 2, so 1 and 3 meet
    assert_eq!((o.leaves(), sum), (vec![0, 1, 3, 2], 3.0));
    let (o, sum) = t.optimal_order(&[1.0; 6], &mut go()).unwrap();
    assert_eq!((o.leaves()[0], sum), (t.leaves()[0], 3.0));
}

/// Numbers that a plain sum loses: 2^53 and then ones, below a merge of height 0.
#[test]
fn compensated_sums() {
    let n = 3001;
    let height = |t| if t == 0 { 2f64.powi(53) } else if t == n - 2 { 0.0 } else { 1.0 };
    let rows: Vec<[f64; 4]> = (0..n - 1)
        .map(|t| [if t == 0 { 0.0 } else { (n + t - 1) as f64 }, (t + 1) as f64, height(t), (t + 2) as f64])
        .collect();
    let s = Tree::from_rows(&rows).unwrap().inconsistent(n, Formula::Centered, &mut go()).unwrap();
    let want = ((1i64 << 53) + 2998) as f64 / 3000.0;
    assert!((s[n - 2][0] / want - 1.0).abs() < 1e-15, "{} {want}", s[n - 2][0]);
}

/// Raw bits as input: an error or a tree, never a panic.
#[test]
fn random_bits() {
    let mut r = Rng(3);
    let mut good = 0;
    for _ in 0..30_000 {
        let n = (r.next() % 12) as usize;
        let mode = r.next() % 4;
        let mut real = || {
            let b = r.next();
            match mode {
                0 => f64::from_bits(b),
                1 => f64::from_bits(b >> 1),
                2 => f64::from_bits(b % 5),
                _ => f64::from_bits(b >> 12 | (900 + b % 200) << 52),
            }
        };
        let d: Vec<f64> = (0..n * n.saturating_sub(1) / 2).map(|_| real()).collect();
        let x: Vec<f64> = (0..n * 3).map(|_| real()).collect();
        let rows: Vec<[f64; 4]> = (0..n).map(|_| [real(), real(), real(), real()]).collect();
        let _ = Tree::from_rows(&rows);
        let m = ALL[(r.next() % 7) as usize];
        for t in [link(n, &d, m), linkage_points(3, &x, m, &mut go())].into_iter().flatten() {
            assert_eq!(Tree::from_rows(&t.rows()).unwrap(), t);
            assert!(t.rows().iter().all(|r| r[0] < r[1]));
            for f in [Formula::Centered, Formula::SciPy] {
                let s = t.inconsistent(3, f, &mut go()).unwrap();
                let _ = t.cut_inconsistent(&s, 0.5);
                assert!(f == Formula::SciPy || s.concat().iter().all(|x| x.is_finite()), "{s:?} {t:?}");
            }
            let c = t.cophenetic(&mut go()).unwrap();
            assert!(!correlation(&c, &d).is_some_and(|x| !(-1.0..=1.0).contains(&x)));
            let _ = (t.cut_distance(1.0), t.cut_count(3), t.cut_last_merges(2));
            if link(n, &d, m).is_ok() {
                assert!(t.optimal_order(&d, &mut go()).is_ok());
            }
            good += 1;
        }
    }
    assert!(good > 10_000, "{good}");
}

/// Polls of every loop, and an error at whichever poll says stop.
#[test]
fn cancel() {
    const STEP: usize = 1 << 14;
    let mut r = Rng(8);
    let n = 900;
    let d: Vec<f64> = (0..n * (n - 1) / 2).map(|_| r.unit()).collect();
    let x: Vec<f64> = (0..3 * n).map(|_| r.unit()).collect();
    let chain: Vec<[f64; 4]> = (0..n - 1)
        .map(|t| [if t == 0 { 0.0 } else { (n + t - 1) as f64 }, (t + 1) as f64, 1.0, (t + 2) as f64])
        .collect();
    let chain = Tree::from_rows(&chain).unwrap();
    let e = 200;
    let ward = link(e, &d[..e * (e - 1) / 2], Method::Ward).unwrap();
    type Job<'a> = Box<dyn Fn(&mut dyn FnMut() -> bool) -> Result<(), Error> + 'a>;
    let (d, x, chain) = (&d, &x, &chain);
    let mut jobs: Vec<(String, u64, Job)> = vec![];
    for m in ALL {
        // the numbers of polls do not depend on the machine; they are recorded, so that a loop without polls and a
        // change of the steps between two polls are noticed
        let [want, want_points] = match m {
            Method::Single => [73, 71],
            Method::Complete | Method::Ward => [190, 202],
            Method::Average => [189, 200],
            Method::Weighted => [188, 200],
            Method::Centroid => [170, 177],
            Method::Median => [171, 178],
        };
        jobs.push((format!("{m:?}"), want, Box::new(move |c| linkage(n, d.clone(), m, c).map(drop))));
        jobs.push((format!("points {m:?}"), want_points, Box::new(move |c| linkage_points(3, x, m, c).map(drop))));
    }
    for f in [Formula::Centered, Formula::SciPy] {
        jobs.push((format!("{f:?}"), 50, Box::new(move |c| chain.inconsistent(n, f, c).map(drop))));
    }
    jobs.push(("cophenetic".into(), 25, Box::new(|c| chain.cophenetic(c).map(drop))));
    jobs.push(("order".into(), 126, Box::new(|c| ward.optimal_order(&d[..e * (e - 1) / 2], c).map(drop))));
    // 7 passes over n^2/2 numbers
    jobs.push(("correlation".into(), 168, Box::new(move |c| correlation_of(d, d, c).map(drop))));
    // checking the input: stopped before the bad entry at the end is seen
    let mut bad = d.clone();
    *bad.last_mut().unwrap() = f64::NAN;
    for m in ALL {
        assert_eq!(linkage(n, bad.clone(), m, &mut || true), Err(Error::Cancelled));
        assert_eq!(link(n, &bad, m), Err(Error::BadEntry(bad.len() - 1)));
    }
    // many coordinates: a poll for every distance
    let wide = vec![1.0; 10 * STEP];
    let mut polls = 0;
    linkage_points(STEP, &wide, Method::Single, &mut || {
        polls += 1;
        false
    })
    .unwrap();
    assert!(polls >= 45, "{polls}");
    for (name, want, job) in &jobs {
        let mut polls = 0;
        job(&mut || {
            polls += 1;
            false
        })
        .unwrap();
        assert_eq!(polls, *want, "{name}");
        for stop in (0..polls).step_by((polls / 5).max(1) as usize) {
            let mut left = stop as i64;
            let end = job(&mut || {
                left -= 1;
                left < 0
            });
            assert_eq!(end, Err(Error::Cancelled), "{name}");
        }
    }
}

/// Answers of SciPy 1.18.1 and scikit-learn 1.9.1, run as black boxes: equal to the last bit.
#[test]
fn recorded_answers() {
    let mut count = 0;
    for line in include_str!("scipy.txt").lines() {
        let (request, want) = line.split_once(" = ").unwrap();
        let mut w = request.split(' ');
        let op = w.next().unwrap();
        let method = if op == "l" { w.next() } else { None };
        let n: usize = w.next().unwrap().parse().unwrap();
        let v: Vec<f64> = w.map(|x| x.parse().unwrap()).collect();
        let want: Vec<f64> = want.split(' ').map(|x| x.parse().unwrap()).collect();
        let ints = |v: Vec<usize>| v.into_iter().map(|x| x as f64).collect::<Vec<f64>>();
        let got = if let Some(m) = method {
            let m = ALL.into_iter().find(|x| format!("{x:?}").to_lowercase() == m).unwrap();
            link(n, &v, m).unwrap().rows().concat()
        } else {
            let rows: Vec<[f64; 4]> = v[..4 * n - 4].chunks(4).map(|r| [r[0], r[1], r[2], r[3]]).collect();
            let (t, a) = (Tree::from_rows(&rows).unwrap(), &v[4 * n - 4..]);
            let stats = || t.inconsistent(a[0] as usize, Formula::SciPy, &mut go()).unwrap();
            match op {
                "dist" => ints(t.cut_distance(a[0]).unwrap()),
                "count" => ints(t.cut_count(a[0] as usize).unwrap()),
                "last" => ints(t.cut_last_merges(a[0] as usize).unwrap()),
                "stats" => stats().concat(),
                "inc" => ints(t.cut_inconsistent(&stats(), a[2]).unwrap()),
                "coph" => t.cophenetic(&mut go()).unwrap(),
                "leaves" => ints(t.leaves()),
                _ => panic!("{op}"),
            }
        };
        assert_eq!(got, want, "{request}");
        count += 1;
    }
    assert_eq!(count, 680);
}
