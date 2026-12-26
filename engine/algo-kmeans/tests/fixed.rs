//! Fixed numbers for every public function, option and output field, without random data and without engine/algo-kmeans-check.
//! Where nothing else is said they come from the rules of SPEC.md, Sections 3 and 4, worked out in exact fractions (Python's Fraction) and rounded once at the end.
//! No published values are used. "Black box": printed by scikit-learn 1.9.1.
use kmeans::*;

const SMALL: [f64; 36] = [
    1.1, 2.3, -0.4, 0.7, 1.9, 0.2, 1.4, 2.8, 0.1, 5.2, -1.3, 3.3, 4.8, -0.9, 2.7, 5.9, -1.7, 3.1, 6.1, 0.4, 2.2, -3.3, 0.6, 7.9, -2.7, 1.2, 8.4, -3.9, 0.1, 7.2, 2.9, 0.8, 1.6, 0.3, 1.1, 4.5,
];
const WEIGHT: [f64; 12] = [0.5, 1.5, 2.25, 0.75, 3.0, 1.0, 0.125, 2.0, 0.3, 1.7, 4.0, 0.6];
const EXACT: Options = Options { algorithm: Algorithm::Lloyd, max_iter: 300, tol: 0.0, center_columns: false, stop_on_equal_labels: false };

fn dense(x: &[f64], d: usize) -> Points<'_> {
    Points::Dense { values: Values::F64(x), rows: x.len() / d, columns: d }
}
struct Csr(Vec<usize>, Vec<u32>, Vec<f64>, usize);
impl Csr {
    fn new(x: &[f64], d: usize) -> Csr {
        let mut s = Csr(vec![0], vec![], vec![], d);
        for row in x.chunks(d) {
            for (f, v) in row.iter().enumerate().filter(|(_, v)| **v != 0.0) {
                s.1.push(f as u32);
                s.2.push(*v);
            }
            s.0.push(s.2.len());
        }
        s
    }
    fn points(&self) -> Points<'_> {
        Points::Csr { starts: &self.0, indices: &self.1, values: Values::F64(&self.2), columns: self.3 }
    }
}
fn close(a: f64, b: f64, relative: f64) -> bool {
    a == b || (a - b).abs() <= relative * b.abs()
}

struct Want<'a> {
    labels: &'a [u32],
    inertia: f64,
    centers: &'a [f64],
    iterations: u32,
    stop: Stop,
}
/// Lloyd and Elkan, dense and CSR: labels, count and reason exactly, centres to 2 units in the last place, the inertia to 1e-14.
fn all_ways(x: &[f64], d: usize, w: Option<&[f64]>, init: &[f64], o: Options, want: &Want) {
    let s = Csr::new(x, d);
    for algorithm in [Algorithm::Lloyd, Algorithm::Elkan] {
        for p in [dense(x, d), s.points()] {
            one_way(&p, w, init, Options { algorithm, ..o }, want);
        }
    }
}
fn one_way(p: &Points, w: Option<&[f64]>, init: &[f64], o: Options, want: &Want) {
    let d = match p { Points::Dense { columns, .. } | Points::Csr { columns, .. } => *columns };
    let f = kmeans(p, w, init, init.len() / d, &o, &mut || false).unwrap();
    assert_eq!((&f.labels[..], f.iterations, f.stop), (want.labels, want.iterations, want.stop), "{o:?} {f:?}");
    assert!(close(f.inertia, want.inertia, 1e-14), "inertia {:e}, not {:e}: {o:?}", f.inertia, want.inertia);
    assert_eq!(f.centers.len(), want.centers.len());
    assert!(f.centers.iter().zip(want.centers).all(|(a, b)| close(*a, *b, 4.5e-16)), "centres {:?}, not {:?}: {o:?}", f.centers, want.centers);
}

const PLAIN: Want = Want {
    labels: &[0, 0, 0, 2, 2, 2, 2, 1, 1, 1, 2, 1],
    inertia: 34.278,
    centers: &[1.0666666666666667, 2.333333333333333, -0.03333333333333333, -2.4, 0.75, 7.0, 4.98, -0.54, 2.58],
    iterations: 3,
    stop: Stop::Labels,
};
const WEIGHTED: Want = Want {
    labels: &[0, 0, 2, 1, 1, 1, 1, 1, 1, 1, 1, 1],
    inertia: 268.91492857142856,
    centers: &[0.8, 2.0, 0.05, 1.684786641929499, 0.019666048237476814, 3.97847866419295, 1.4, 2.8, 0.1],
    iterations: 3,
    stop: Stop::Labels,
};

#[test]
fn every_field_and_form() {
    all_ways(&SMALL, 3, None, &SMALL[..9], EXACT, &PLAIN);
    all_ways(&SMALL, 3, Some(&WEIGHT), &SMALL[..9], EXACT, &WEIGHTED);
    // the numbers of the f32 values, which are not those above
    let narrow = SMALL.map(|x| x as f32);
    let start = narrow[..9].iter().map(|x| *x as f64).collect::<Vec<_>>();
    let want = Want {
        inertia: 34.27799858825432,
        centers: &[1.0666666626930237, 2.3333332935969033, -0.033333333830038704, -2.4000000208616257, 0.7500000242143869, 6.9999998807907104, 4.980000019073486, -0.5399999916553497, 2.5799999952316286],
        ..PLAIN
    };
    for algorithm in [Algorithm::Lloyd, Algorithm::Elkan] {
        one_way(&Points::Dense { values: Values::F32(&narrow), rows: 12, columns: 3 }, None, &start, Options { algorithm, ..EXACT }, &want);
        let starts: Vec<usize> = (0..=12).map(|i| 3 * i).collect();
        let indices: Vec<u32> = (0..36).map(|q| q % 3).collect();
        one_way(&Points::Csr { starts: &starts, indices: &indices, values: Values::F32(&narrow), columns: 3 }, None, &start, Options { algorithm, ..EXACT }, &want);
    }
}

#[test]
fn max_iter() {
    let once = Options { max_iter: 1, ..EXACT };
    let c = [1.1, 2.3, -0.4, 1.1, 0.19999999999999998, 4.322222222222222, 3.75, 1.5999999999999999, 1.1500000000000001];
    all_ways(&SMALL, 3, None, &SMALL[..9], once, &Want { inertia: 154.26697530864197, centers: &c, iterations: 1, stop: Stop::MaxIter, ..PLAIN });
    let c = [1.1, 2.3, -0.4, 1.5481481481481483, 0.20639730639730638, 3.6117845117845118, 1.6473684210526314, 2.6736842105263157, 0.2105263157894737];
    all_ways(&SMALL, 3, Some(&WEIGHT), &SMALL[..9], once, &Want { inertia: 272.41433874162783, centers: &c, iterations: 1, stop: Stop::MaxIter, ..WEIGHTED });
    all_ways(&SMALL, 3, Some(&WEIGHT), &SMALL[..9], Options { max_iter: 2, ..EXACT }, &Want { iterations: 2, stop: Stop::MaxIter, ..WEIGHTED });
}

/// The centres' squared moves over V, the unweighted variance, are 3.8565599717117562 and 3.8413773156235376, with the weights 2.101629878582772 and 0.09053788904038816.
#[test]
fn tol() {
    let run = |w: Option<&[f64]>, tol: f64, center_columns: bool| {
        let s = Csr::new(&SMALL, 3);
        let each = [dense(&SMALL, 3), s.points()].map(|p| {
            let f = kmeans(&p, w, &SMALL[..9], 3, &Options { tol, center_columns, ..EXACT }, &mut || false).unwrap();
            (f.iterations, f.stop)
        });
        assert_eq!(each[0], each[1]);
        each[0]
    };
    let e = 1e-12;
    for center in [false, true] {
        for (w, first, second) in [(None, 3.8565599717117562, 3.8413773156235376), (Some(&WEIGHT[..]), 2.101629878582772, 0.09053788904038816)] {
            assert_eq!(run(w, first * (1.0 + e), center), (1, Stop::Tolerance));
            assert_eq!(run(w, first * (1.0 - e), center), (2, Stop::Tolerance));
            assert_eq!(run(w, second * (1.0 + e), center), (2, Stop::Tolerance));
            assert_eq!(run(w, second * (1.0 - e), center), (3, Stop::Labels));
        }
    }
}

/// The same data with 0 in place of every entry with (3 row + column) mod 5 < 2: zeros count in V, stored or not.
#[test]
fn tol_with_zeros() {
    let x: Vec<f64> = SMALL.iter().enumerate().map(|(q, x)| if (3 * (q / 3) + q % 3) % 5 < 2 { 0.0 } else { *x }).collect();
    let want = Want {
        labels: &[1, 1, 1, 2, 0, 1, 2, 1, 1, 1, 1, 1],
        inertia: 112.75611111111111,
        centers: &[4.8, -0.9, 2.7, -0.6222222222222222, 0.7222222222222222, 2.166666666666667, 5.65, 0.2, 0.0],
        iterations: 4,
        stop: Stop::Labels,
    };
    all_ways(&x, 3, None, &SMALL[..9], EXACT, &want);
    let s = Csr::new(&x, 3);
    for (t, move_) in [(1, 9.940648560313182), (2, 0.41940049297196513), (3, 0.4052343378416284)] {
        for p in [dense(&x, 3), s.points()] {
            let count = |tol| kmeans(&p, None, &SMALL[..9], 3, &Options { tol, ..EXACT }, &mut || false).unwrap().iterations;
            assert_eq!((count(move_ * (1.0 + 1e-12)), count(move_ * (1.0 - 1e-12))), (t, t + 1));
        }
    }
}

/// Taking the column means off changes nothing here but the last places; where it does change the result: black box.
#[test]
fn center_columns() {
    let o = Options { center_columns: true, ..EXACT };
    let f = kmeans(&dense(&SMALL, 3), Some(&WEIGHT), &SMALL[..9], 3, &o, &mut || false).unwrap();
    assert_eq!((&f.labels[..], f.iterations, f.stop), (WEIGHTED.labels, 3, Stop::Labels));
    assert!(close(f.inertia, WEIGHTED.inertia, 1e-14) && f.centers.iter().zip(WEIGHTED.centers).all(|(a, b)| (a - b).abs() < 2e-15), "{f:?}");
    let x = [1.0, 2.0, 4.0, 1.0, 1.0];
    all_ways(&x, 1, None, &[2.0, 1.0], EXACT, &Want { labels: &[1, 0, 0, 1, 1], inertia: 2.0, centers: &[3.0, 1.0], iterations: 2, stop: Stop::Labels });
    let f = kmeans(&dense(&x, 1), None, &[2.0, 1.0], 2, &o, &mut || false).unwrap();
    assert!(f.labels == [1, 1, 0, 1, 1] && close(f.inertia, 0.75, 1e-15) && close(f.centers[0], 4.0, 1e-15) && close(f.centers[1], 1.25, 1e-15), "{f:?}");
    // SPEC.md, Section 3: beside 1e20 the shifted values 0, 1, 10, 11 are one number (by hand: the mean is 2e19, spacing 4096)
    let x = [0.0, 1.0, 10.0, 11.0, 1e20];
    for (o, centers, inertia) in [(EXACT, [0.5, 10.5, 1e20], 1.0), (o, [0.0, 0.0, 1e20], 0.0)] {
        let f = kmeans(&dense(&x, 1), None, &[0.0, 10.0, 1e20], 3, &o, &mut || false).unwrap();
        assert_eq!((&f.centers[..], f.inertia), (&centers[..], inertia));
    }
}

#[test]
fn stop_on_equal_labels() {
    let x = [20.0, 20.0, 0.0, 1.0, 5.0];
    let want = Want { labels: &[0, 0, 1, 1, 2], inertia: 0.5, centers: &[20.0, 0.5, 5.0], iterations: 3, stop: Stop::Tolerance };
    all_ways(&x, 1, None, &[15.0, 2.0, 100.0], EXACT, &want);
    let other = Options { stop_on_equal_labels: true, ..EXACT };
    all_ways(&x, 1, None, &[15.0, 2.0, 100.0], other, &Want { labels: &[0, 0, 1, 1, 1], inertia: 20.75, iterations: 2, stop: Stop::Labels, ..want });
    all_ways(&SMALL, 3, Some(&WEIGHT), &SMALL[..9], other, &WEIGHTED);
}

#[test]
fn empty_clusters() {
    let init = [1.0, 1.0, 3.0, 90.0, 90.0, 90.0, 80.0, 80.0, 80.0];
    let c = [2.260129659643436, 0.5837925445705024, 2.308914100486224, -2.7, 1.2, 8.4, -3.3, 0.6, 7.9];
    let want = Want { labels: &[0, 0, 0, 0, 0, 0, 0, 2, 1, 2, 0, 0], inertia: 110.71619651342696, centers: &c, iterations: 1, stop: Stop::MaxIter };
    all_ways(&SMALL, 3, Some(&WEIGHT), &init, Options { max_iter: 1, ..EXACT }, &want);
    // the mean of the heaviest cluster, not its sum
    let want = Want { labels: &[1, 1, 0, 0, 0], inertia: 0.0, centers: &[4.0, 0.0, 4.0], iterations: 2, stop: Stop::Tolerance };
    all_ways(&[0.0, 0.0, 4.0, 4.0, 4.0], 1, None, &[100.0, 0.0, 4.0], EXACT, &want);
}

/// 40 rows of 131 columns, so three blocks and a rest; a third of the entries are 0.
#[test]
fn many_columns() {
    let entry = |i: usize, f: usize| if (i + f) % 3 == 0 { 0.0 } else { ((i * 37 + f * 11 + i * i * f) % 101) as f64 / 8.0 + (i % 4 * 5) as f64 };
    let x: Vec<f64> = (0..40 * 131).map(|q| entry(q / 131, q % 131)).collect();
    let s = Csr::new(&x, 131);
    for algorithm in [Algorithm::Lloyd, Algorithm::Elkan] {
        for p in [dense(&x, 131), s.points()] {
            let f = kmeans(&p, None, &x[..4 * 131], 4, &Options { algorithm, ..EXACT }, &mut || false).unwrap();
            let labels = [0, 1, 2, 3, 0, 2, 3, 1, 0, 0, 1, 2].iter().cycle().take(40).copied().collect::<Vec<u32>>();
            assert_eq!((f.labels, f.iterations, f.stop), (labels, 3, Stop::Labels));
            assert!(close(f.inertia, 97334.0057348901, 1e-14), "{}", f.inertia);
            for (q, c) in [(0, 3.4615384615384617), (1, 5.519230769230769), (2, 4.9423076923076925), (521, 20.089285714285715), (522, 0.0), (523, 19.482142857142858)] {
                assert!(close(f.centers[q], c, 4.5e-16), "{q}: {}", f.centers[q]);
            }
            assert!(close(f.centers.iter().sum(), 5087.306868131868, 1e-14));
        }
    }
}

/// Powers of two in values (2^e) and weights (2^ew) on both sides of where scaling begins (2^400 and 2^-100): the numbers above times powers of two.
#[test]
fn far_magnitudes() {
    let times = |v: &[f64], e: i32| v.iter().map(|x| x * 2f64.powi(e / 2) * 2f64.powi(e - e / 2)).collect::<Vec<_>>();
    for (e, ew) in [(395, 0), (400, 0), (410, -400), (515, -20), (900, -1000), (-95, 0), (-105, 0), (-300, 400), (-495, 0), (-505, 100), (-900, 900)] {
        let (x, w, c) = (times(&SMALL, e), times(&WEIGHT, ew), times(WEIGHTED.centers, e));
        let inertia = times(&times(&[WEIGHTED.inertia], e), e + ew)[0];
        all_ways(&x, 3, Some(&w), &x[..9], EXACT, &Want { inertia, centers: &c, ..WEIGHTED });
    }
    // a subnormal centre: 3 * 2^-1074 is the mean of 2 and 4 of them
    let t = f64::from_bits;
    let f = kmeans(&dense(&[t(2), t(4)], 1), None, &[0.0], 1, &EXACT, &mut || false).unwrap();
    assert_eq!((f.centers, f.inertia), (vec![t(3)], 0.0));
}

const DRAWS: [f64; 9] = [0.13, 0.77, 0.42, 0.91, 0.08, 0.66, 0.35, 0.58, 0.97];

#[test]
fn seeding() {
    let s = Csr::new(&SMALL, 3);
    let rows: [(Option<&[f64]>, usize, [[usize; 4]; 3]); 6] = [
        (None, 1, [[0, 4, 9, 10], [4, 1, 9, 10], [11, 1, 8, 5]]),
        (None, 2, [[0, 9, 5, 11], [4, 9, 1, 11], [11, 1, 5, 9]]),
        (None, 3, [[0, 7, 3, 11], [4, 7, 2, 11], [11, 4, 8, 2]]),
        (Some(&WEIGHT), 1, [[1, 4, 9, 10], [4, 2, 9, 10], [10, 4, 9, 2]]),
        (Some(&WEIGHT), 2, [[1, 9, 4, 10], [4, 9, 10, 2], [10, 9, 3, 2]]),
        (Some(&WEIGHT), 3, [[1, 7, 3, 10], [4, 7, 10, 2], [10, 7, 4, 2]]),
    ];
    for (w, trials, want) in rows {
        for (first, want) in [0.05, 0.4, 0.93].into_iter().zip(want) {
            for p in [dense(&SMALL, 3), s.points()] {
                assert_eq!(plus_plus(&p, w, 4, trials, first, &DRAWS[..3 * trials], &mut || false).unwrap(), want, "trials {trials} first {first}");
            }
        }
    }
}

/// 2 + floor(ln k) on both sides of each step up to e^7 (e^x to 5 digits: 2.7183, 7.3891, 20.086, 54.598, 148.41, 403.43, 1096.6).
#[test]
fn trials() {
    let k = [0, 1, 2, 3, 7, 8, 20, 21, 54, 55, 148, 149, 403, 404, 1096, 1097];
    assert_eq!(k.map(default_trials), [2, 2, 2, 3, 3, 4, 4, 5, 5, 6, 6, 7, 7, 8, 8, 9]);
}

/// The defaults, the limits and the messages, as SPEC.md has them.
#[test]
fn constants_and_messages() {
    assert_eq!(Options::default(), Options { tol: 1e-4, ..EXACT });
    // (what the index types can count: no limit below that)
    assert_eq!((MAX_ROWS, MAX_COLUMNS, MAX_TABLE), (1 << 31, 1 << 31, usize::MAX / 8));
    let words = [
        (Error::Shape, "shapes"), (Error::NotFinite, "NaN"), (Error::NoClusters, "number of clusters"), (Error::TooFewPoints, "fewer points"), (Error::BadWeight, "negative or not finite"), (Error::ZeroWeight, "all weights are zero"),
        (Error::WeightRange, "500"), (Error::BadOption, "max_iter"), (Error::BadDraw, "[0, 1)"), (Error::TooLarge, "size limit"), (Error::OutOfMemory, "memory"), (Error::Cancelled, "cancelled"),
    ];
    for (e, word) in words {
        assert!(e.to_string().contains(word), "{e:?}: {e}");
    }
}

/// The spread of the weights, down to subnormal ones: 500 powers of two are admitted, 501 are not (by definition).
#[test]
fn weight_range() {
    let least = f64::from_bits(1); // 2^-1074
    let run = |w: [f64; 2]| kmeans(&dense(&[0.0, 1.0], 1), Some(&w), &[0.0], 1, &EXACT, &mut || false).map(|f| f.centers);
    assert_eq!(run([2f64.powi(-574), least]), Ok(vec![2f64.powi(-500)]));
    assert_eq!(run([2f64.powi(-573), least]), Err(Error::WeightRange));
}

/// SPEC.md, Section 3, "Cycles": rounding of a centre at huge weights. The point 21 is as far from 11 as from 31, and nearer to 30: it goes to and fro.
#[test]
fn cycle_by_rounding() {
    let u = 2f64.powi(-23); // the spacing at 10^9
    let x = [28.0, 33.0, 11.0, 21.0, 31.0].map(|q| 1e9 + q * u);
    let w = [1e30, 1e30, 1e30, 1.0, 1.0];
    let run = |max_iter, tol, center_columns| kmeans(&dense(&x, 1), Some(&w), &x[..2], 2, &Options { max_iter, tol, center_columns, ..EXACT }, &mut || false).unwrap();
    for tol in [0.0, 1e-4] {
        let (a, b) = (run(300, tol, false), run(301, tol, false));
        assert_eq!((a.stop, b.stop, a.iterations, b.iterations), (Stop::MaxIter, Stop::MaxIter, 300, 301));
        let mut labels = [a.labels, b.labels];
        labels.sort();
        assert_eq!(labels, [[1, 1, 0, 0, 1], [1, 1, 0, 1, 1]]);
        assert_eq!(a.inertia, b.inertia);
        assert_ne!(run(300, tol, true).stop, Stop::MaxIter);
    }
}

/// SPEC.md, Section 3: an outlier makes V large, so the default tol can stop far too early.
#[test]
fn outlier_and_tol() {
    let x = [0.0, 1.0, 2.0, 3.0, 10.0, 11.0, 12.0, 13.0, 1e8];
    let run = |tol| kmeans(&dense(&x, 1), None, &[0.0, 1.0, 1e8], 3, &Options { tol, ..EXACT }, &mut || false).unwrap();
    let f = run(0.0);
    assert_eq!((&f.centers[..], f.inertia, f.iterations), (&[1.5, 11.5, 1e8][..], 10.0, 3)); // by hand
    let f = run(1e-4);
    // by hand: 0 alone, and 1, 2, 3, 10, 11, 12, 13 with mean 52/7; then 0, 1, 2, 3 are nearer to 0
    assert_eq!((&f.labels[..], f.iterations, f.stop), (&[0, 0, 0, 0, 1, 1, 1, 1, 2][..], 1, Stop::Tolerance));
    assert!(close(f.centers[1], 52.0 / 7.0, 4.5e-16) && close(f.inertia, 14.0 + (18.0f64.powi(2) + 25.0f64.powi(2) + 32.0f64.powi(2) + 39.0f64.powi(2)) / 49.0, 1e-14));
}
