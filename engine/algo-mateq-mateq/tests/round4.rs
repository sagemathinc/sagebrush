//! The faults found by the reviews of round 3 (hash aa6cf8744ce0fd0a). The numbers are from check/round4_values.py (mpmath: roots
//! in 900 digits, matrices in 120), which shares nothing with src/.
mod common;
use common::*;
use mateq::*;

type Scalar = (&'static str, bool, [f64; 5], f64, f64);
/// name, discrete, (A, B, Q, R, E), X, K; X = 0 where it is below the smallest number
const SCALAR: [Scalar; 9] = [
    ("K1", true, [1e-40, 1e20, 1e280, 1e-300, 1e290], 1e-300, 1e-60),
    ("K2", true, [1e-140, 1e110, 1e130, 1e-130, 1e120], 1e-110, 1e-250),
    ("K4", true, [1e-130, 1e140, 1e90, 1e-10, 1e130], 1e-170, 1e-270),
    ("K5", true, [1.6183435314720527e-241, 1.2753157883441029e51, 6.194878870342234e159, 1.0466387316836347e-136, 1.0], 6.194878870342234e159, 1.2689747482647763408e-292),
    ("X1", true, [1e-10, 1e90, 1e-150, 1e100, 1e130], 0.0, 0.0),
    ("X2", true, [1e70, 1e90, 1e-140, 1e130, 1e120], 0.0, 0.0),
    ("K3", true, [1e230, 1.0, 1.0, 1e-190, 1e260], 0.0, 1e-100),
    ("X3", false, [-1e290, 1e20, 1.0, 1e-200, 1e140], 0.0, 5e-71),
    ("small K", false, [-1e20, 1e-90, 1e-90, 1e80, 1e110], 5e-221, 5e-281),
];
fn scalar(v: &[f64; 5], discrete: bool, balance: bool) -> Result<Riccati<f64>, Error> {
    let [a, b, q, r, e] = v.map(|x| [x]);
    f64::ric(discrete, &RiccatiInput { n: 1, m: 1, a: &a, b: &b, q: &q, r: &r, e: Some(&e), s: None, balance }, &never)
}

/// Check review, F1 and F2: K, or X, is lost by underflow in the scaled coordinates, and its bound with it.
#[test]
fn what_underflows_has_no_bound_0() {
    for (name, discrete, v, x, k) in SCALAR {
        for balance in [true, false] {
            match scalar(&v, discrete, balance) {
                Ok(s) => {
                    assert!(x > 0.0 && name != "K1", "{name} {balance}: {s:?}");
                    // (the decimals above are rounded: 2^-52 of them)
                    assert!((s.x[0] - x).abs() <= (s.error_bound + 2.3e-16) * x, "{name} {balance}: {s:?}");
                    assert!((s.k[0] - k).abs() <= s.gain_error + 2.3e-16 * k && s.gain_error <= 1e-3 * k, "{name} {balance}: {s:?}");
                    // the error of X counts in that of K (it was left out: 2.2e-16 K remained, the true error is 4.0e-16 K)
                    assert!(name != "small K" || s.gain_error >= 4e-16 * k, "{name} {balance}: {s:?}");
                }
                Err(e) if x == 0.0 => assert_eq!(e, Error::Underflow, "{name} {balance}"),
                Err(e) => assert!((name == "K1" || name == "K5") && matches!(e, Error::Inaccurate { .. }), "{name} {balance}: {e:?}"),
            }
        }
    }
}

/// Check review, remark 3: K is below the smallest number (3.4e-499, 4.4e-688, 6.2e-563); 0 is right, but not without an error.
#[test]
fn a_gain_below_the_smallest_number() {
    for v in [[1e-211, 1e62, 1e165, 1e188, 1.7029242e163], [-1e-286, 4.4e-112, 1e19, 1e205, 1e52], [-1e-251, 3.1e-99, 2e-3, 1e130, 1e40]] {
        for balance in [true, false] {
            let s = scalar(&v, true, balance).unwrap();
            assert!(s.k[0] == 0.0 && s.gain_error >= 5e-324 && s.gain_error < 1e-322, "{v:?}: {s:?}");
        }
    }
}

/// The same for every size of the data: for A = 0, E = 1 the DARE has X = Q and K = 0; for A = 2^p, Q = 2^q, B = R = 1 and large q
/// K is 2^p to the last digits. So neither may be 0 or have a bound that hides a loss.
#[test]
fn gains_of_every_size() {
    let mut answered = 0;
    for p in (-1070..=-10).step_by(53) {
        for q in [60, 200, 400, 700, 1000] {
            let two = |e: i32| 2f64.powi(e / 2) * 2f64.powi(e - e / 2);
            for balance in [true, false] {
                if let Ok(s) = scalar(&[two(p), 1.0, two(q), 1.0, 1.0], true, balance) {
                    answered += 1;
                    // K = a x / (1 + x) = a (1 - 2^-q): half a unit of a at most
                    assert!((s.k[0] - two(p)).abs() <= s.gain_error && s.gain_error <= 1e-3 * two(p) + 5e-323, "{p} {q}: {s:?}");
                }
            }
        }
    }
    assert!(answered >= 150, "{answered}");
}

type Unstable = ([f64; 9], [f64; 3], [f64; 6], [f64; 3], [f64; 3]);
/// A (columns), B, X (x11 x12 x13 x22 x23 x33), K, the closed loop; Q = I, R = 1
const UNSTABLE: [Unstable; 4] = [
    (
        [9.0, 10.0, 2.0, 8.0, -9.0, 3.0, 8.0, -2.0, 5.0], [-3.0, 2.0, 3.0],
        [131149145.80332259986, 57383287.862619361733, 96572902.41128810942, 25107840.845251243827, 42254901.538566933734, 71112504.382016631395],
        [175.60977196320104529, 74.157463915156667936, 127.80463533371642534], [-0.0646870964515027088, 0.0680415456061122883, 0.0971276089859143985],
    ),
    (
        [-2.0, 9.0, -1.0, 8.0, -8.0, 1.0, 9.0, 8.0, -2.0], [-3.0, -2.0, 3.0],
        [33342431.640329027905, -44175048.492807524682, 4749991.695497242846, 58527237.159252906187, -6292976.9944864221817, 677041.28664983817096],
        [-181.39073883003317534, 241.68424740872715038, -24.28747334755215714], [-0.070961890542689655, -0.0319144202659830867, 0.161574680819918889],
    ),
    (
        [-3.0, -9.0, 30.0, -25.0, -15.0, 18.0, 26.0, 5.0, 29.0], [-3.0, 1.0, -2.0],
        [85641134.356372080951, 144066545.85542989449, -39811368.861128902754, 242351144.22393188482, -66972072.943720816474, 18508064.659445360752],
        [82.612878782323575586, 150.89212682254247881, -53.902576798444805968], [-0.0286872580549874542, 0.0221316042095914105, 0.147911581384032059],
    ),
    (
        [34.0, 9.0, 28.0, -58.0, -20.0, 90.0, 34.0, 19.0, 39.0], [0.0, -1.0, 0.0],
        [5323466099.4317527834, 3581632037.9013503699, 6334547876.7449798408, 2410281085.4638324871, 4261932835.9719964979, 7537667252.9178229356],
        [-109.03381350039888335, -52.953855069733138717, -138.48435038963461898], [-0.0257457119445031663, 0.0133790435623198025, 0.0585115986490446473],
    ),
];

/// Hostile review, F1: DAREs that are not sensitive, but whose X has eigenvalues from 1 to 1e8 and more, so that even the exact X
/// rounded to f64 fails the certificate.
#[test]
fn unstable_a_and_x_of_a_large_condition() {
    for (a, b, x, k, w) in UNSTABLE {
        for balance in [true, false] {
            let s = dare(&RiccatiInput { n: 3, m: 1, a: &a, b: &b, q: &eye(3, 1.0), r: &[1.0], e: None, s: None, balance }, &never).unwrap_or_else(|e| panic!("{a:?}: {e:?}"));
            let size = x[0] + x[3].abs() + x[5].abs();
            for (p, y) in [(0, 0), (1, 1), (2, 2), (3, 1), (4, 3), (5, 4), (6, 2), (7, 4), (8, 5)] {
                assert!((s.x[p] - x[y]).abs() <= 2.3e-16 * size, "{a:?}: {:?}", s.x);
            }
            let e = s.k.iter().zip(&k).map(|(u, v)| (u - v) * (u - v)).sum::<f64>().sqrt();
            assert!(e <= s.gain_error + 1e-15 * size.sqrt() && e <= 1e-12 * k[0].abs(), "{:?} {:e}", s.k, s.gain_error);
            let mut l: Vec<f64> = s.closed_loop.iter().map(|z| z.re).collect();
            l.sort_by(f64::total_cmp);
            assert!(l.iter().zip(&w).all(|(u, v)| (u - v).abs() < 1e-6), "{l:?}");
            // (not 0: X, where it is a sum of two, was rounded)
            assert!(s.residual > 1e-18 && s.residual < 1e-10 && s.error_bound > 1e-18 && s.error_bound < 1e-13 && s.kappa < 1e-2, "{s:?}");
        }
    }
}

/// A and B with entries in (-3, 3), one input, Q = I, R = 1: the version of round 3 refused most of these with n = 12.
#[test]
fn few_refusals_for_unstable_a() {
    for (n, cx) in [(8, false), (12, false), (10, true)] {
        let run = |seed: u64| -> bool {
            let mut g = Rng(seed);
            let q = |d: f64| C64 { re: d, im: 0.0 };
            if cx {
                let (a, b): (Vec<C64>, Vec<C64>) = (random::<C64>(&mut g, n, n).iter().map(|z| z.scale(1.5)).collect(), random(&mut g, n, 1));
                let i = eye::<C64>(n, 1.0);
                zdare(&RiccatiInput { n, m: 1, a: &a, b: &b, q: &i, r: &[q(1.0)], e: None, s: None, balance: true }, &never).is_ok()
            } else {
                let (a, b): (Vec<f64>, Vec<f64>) = (random::<f64>(&mut g, n, n).iter().map(|z| z * 1.7).collect(), random(&mut g, n, 1));
                dare(&RiccatiInput { n, m: 1, a: &a, b: &b, q: &eye(n, 1.0), r: &[1.0], e: None, s: None, balance: true }, &never).is_ok()
            }
        };
        let refused = (1..=30).filter(|&s| !run(1000 * s + 7)).count();
        assert!(refused <= 1, "n = {n}, complex {cx}: {refused} of 30");
    }
}

/// A closed loop so far from normal that the pivots of its Lyapunov equation look singular (Schur form with off-diagonal entries 1e14
/// apart). A first answer is certified with an error of 9e-6; it must not end the search.
#[test]
fn a_mediocre_answer_is_improved() {
    let a = [-40.0, 21.0, -73.0, 58.0, -14.0, 59.0, -64.0, -58.0, -84.0];
    let s = dare(&RiccatiInput { n: 3, m: 1, a: &a, b: &[0.0, 1.0, 3.0], q: &eye(3, 1.0), r: &[1.0], e: None, s: None, balance: true }, &never).unwrap();
    assert!((s.x[0] / 21089639387301.076093 - 1.0).abs() < 4e-16 && (s.x[8] / 2819173712593.0247448 - 1.0).abs() < 1e-14, "{:?}", s.x);
    assert!((s.k[0] / -2706.1152252766562 - 1.0).abs() < 1e-12 && s.error_bound < 1e-7, "{s:?}");
}

/// The certificate fails so badly at the first X that Newton's step from it leads to an X that does not stabilize; in coordinates that
/// balance the closed loop the same X is good. (Round 3 solved this one, a first version of round 4 did not.) K is from bench/exact.py, 40 digits.
#[test]
fn a_useless_step_is_not_taken() {
    let a = [0.0, 0.0, -1675.3571444161205, 0.0];
    let e = [413.61335214739586, 114.79400976549343, 269.7047718891822, 251.71045531521062];
    let s = care(&RiccatiInput { n: 2, m: 1, a: &a, b: &[-0.000981743757816986, 0.0004032282216487715], q: &[0.0006364303658642494, 0.00043159566376947477, 0.00043159566376947477, 0.0020126336310583052], r: &[1e5], e: Some(&e), s: None, balance: true }, &never).unwrap();
    assert!((s.k[0] - (-7.97765859049038e-05)).abs() < 1e-9 && (s.k[1] / 1376282.6379542716 - 1.0).abs() < 1e-14 && s.error_bound < 1e-12, "{s:?}");
}

/// The bounds of answers whose X was carried as a sum of two. X, K and the relative error of the rounded X (2-norm) are from
/// check/round4_values.py in 120 digits; the bound, kappa and the residual (of X as
/// returned, not of the sum) are recorded from the crate itself (they count its rounding errors).
#[test]
fn the_bounds_of_a_sum_of_two() {
    let cases = [
        // (the first attempt is certified, and its rounding is most of the bound)
        ([-14.0, 21.0, -24.0, 7.0, -20.0, 25.0, -16.0, 6.0, 9.0], [-2.0, -1.0, 0.0],
         [10056655.316045219371, -12677705.383573514763, -13291828.48767752991, 15983936.43128094892, 16764864.750953361068, 17605450.864708605003],
         [11.863916262669098959, 1.0893397225241748531, 47.923682948353634362], [2.9685e-17, 4.828e-17, 2.001e-9, 2.048e-16]),
        // (its kappa is the one measured in the coordinates of P; the first X, as f64, is not good enough)
        ([-159.0, -240.0, -249.0, 5.0, 254.0, -182.0, 239.0, 269.0, 103.0], [1.0, 3.0, -2.0],
         [459652889255.31837162, 1469862203333.9137877, -2104305364693.218128, 4710445896682.2352135, -6741561904492.9515902, 9648905255450.5675876],
         [10.810835772713573075, 83.575651960812070163, 31.771846207445030951], [6.6963e-17, 1.1315e-13, 5.191e-12, 2.961e-17]),
    ];
    for (a, b, x, k, [lost, bound, kappa, residual]) in cases {
        let s = dare(&RiccatiInput { n: 3, m: 1, a: &a, b: &b, q: &eye(3, 1.0), r: &[1.0], e: None, s: None, balance: true }, &never).unwrap();
        for (p, y) in [(0, 0), (1, 1), (2, 2), (3, 1), (4, 3), (5, 4), (6, 2), (7, 4), (8, 5)] {
            assert!((s.x[p] / x[y] - 1.0).abs() < 4.5e-16, "{:?}", s.x);
        }
        let e = s.k.iter().zip(&k).map(|(u, v): (&f64, &f64)| (u - v).powi(2)).sum::<f64>().sqrt();
        assert!(e <= s.gain_error && s.gain_error < 1e-11, "{e:e} {s:?}");
        assert!(s.error_bound >= lost, "{s:?}");
        for (got, want) in [(s.error_bound, bound), (s.kappa, kappa), (s.residual, residual)] {
            assert!((got / want - 1.0).abs() < 0.3, "{got:e} {want:e} {s:?}");
        }
    }
}

/// K = 1.3 * 2^(p - 999) (to 30 digits and more, by the formula for quadratic equations) is subnormal. That is harmless for E = 2^-40, but E^-1 B turns one unit
/// 2^-1074 of K into 2^-6 of the closed loop for E = 2^-68.
#[test]
fn a_loss_of_k_must_not_move_the_loop() {
    let run = |p: i32, balance: bool| {
        let two = |e: i32| 2f64.powi(e);
        scalar(&[1.3 * two(p + 1), two(1000), two(-1000), two(900), two(p)], true, balance)
    };
    for balance in [true, false] {
        let s = run(-40, balance).unwrap();
        assert!(s.k[0] == 1.3 * 2f64.powi(-500) * 2f64.powi(-539) && s.gain_error >= 5e-324 && s.gain_error < 5e-323, "{s:?}");
        assert_eq!(run(-68, balance).unwrap_err(), Error::Underflow);
    }
}
