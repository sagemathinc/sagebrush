//! The named weights: certificate, moments, closed forms.
//! The long versions of three tests are left out of `cargo test`; they run with `cargo test -- --ignored`.
mod common;
use common::*;
use quad_golub_welsch::*;
use quad_golub_welsch_check as chk;
use quad_golub_welsch_check::{Big, Moments};
use std::f64::consts::{FRAC_PI_2, PI};

// tools/data.py
const HERMITE_200: (f64, f64) = (2.22909349628062775773978368313e-163, -374.519775159112563735495331805);
const LAGUERRE_3000: f64 = -11912.8431527051069501171922122;
const E720: f64 = 2.0322308024e-313;

const POLLACZEK_A0: f64 = 1.6081226496766366e-16;
const JACOBI_A5: [(f64, f64, f64); 4] = [(0.5, -0.3, -0.001285760205721633), (1e10, 1.0, -0.9999999976), (-0.999, 7.5, 0.18098497737856437), (0.1, 0.10000000000000002, 2.2304384133420857e-20)];
const E: f64 = 1.1102230246251565e-16; // 2^-53
/// (weight, rules to try)
fn list() -> Vec<(Weight, Vec<Ends>)> {
    use Ends::*;
    let jac = vec![Free, One(-1.0), One(1.0), Two(-1.0, 1.0), One(-1.25), One(1.0000000000000002), Two(-1.0, 2.0), Two(-3.0, 3.0), One(-1e6)];
    let mut v: Vec<(Weight, Vec<Ends>)> = vec![(Weight::Legendre, jac.clone()), (Weight::Chebyshev1, jac.clone()), (Weight::Chebyshev2, jac.clone())];
    for (s, t) in [(0.5, -0.3), (-0.5, 0.5), (-0.75, -0.75), (-1.0 + E, -1.0 + E), (-1.0 + E, 2.0), (2.0, -1.0 + 1e-9), (1e3, 1e3), (30.0, 1e6), (1e10, 1e10), (0.0, 1e10)] {
        v.push((Weight::Jacobi { s, t }, jac[..4].to_vec()));
    }
    for s in [0.0, -0.5, -1.0 + E, -0.999, 2.0, 1e3, 1e10, 1e12] {
        v.push((Weight::Laguerre { s }, vec![Free, One(0.0), One(-0.0), One(-2.0)]));
    }
    for s in [0.0, -0.5 + E / 2.0, -0.4, 3.0, 1e3, 1e10, 1e12] {
        v.push((Weight::Hermite { s }, vec![Free]));
    }
    for lambda in [0.5, 1e-9, 1e3, 1e10, 1e12] {
        v.push((Weight::MeixnerPollaczek { lambda, phi: FRAC_PI_2 }, vec![Free]));
    }
    v
}

#[test]
fn certificate_all_nodes_to_40() {
    let mut rules = 0;
    for (w, es) in list() {
        for e in es {
            for n in [1, 2, 3, 4, 5, 8, 13, 40] {
                if n > 1 || !matches!(e, Ends::Two(..)) {
                    check(w, n, e);
                    rules += 1;
                }
            }
        }
    }
    assert_eq!(rules, 869);
}

fn certificates_300(nodes: usize) {
    for (w, es) in list() {
        for e in es {
            check_some(w, 300, e, nodes);
        }
    }
}

#[test]
fn certificate_300() {
    certificates_300(2);
}

#[test]
#[ignore = "25 s"]
fn certificate_300_more_nodes() {
    certificates_300(40);
}

fn certificates_large(n: usize) {
    for (w, e) in [(Weight::Legendre, Ends::Free), (Weight::Legendre, Ends::Two(-1.5, 1.0)), (Weight::Laguerre { s: 0.0 }, Ends::One(0.0)), (Weight::Hermite { s: 0.0 }, Ends::Free)] {
        sound(&go(w, n, e), &matrix(w, n), e, [0, 1, n / 2, n - 1].into_iter());
    }
}

#[test]
fn certificate_1500() {
    certificates_large(1500);
}

#[test]
#[ignore = "5 s"]
fn certificate_4000() {
    certificates_large(4000);
}

#[test]
#[ignore = "10 s"]
fn certificate_20000() {
    sound(&go(Weight::Legendre, 20_000, Ends::Free), &matrix(Weight::Legendre, 20_000), Ends::Free, [0, 1, 10_000, 19_999].into_iter());
}

/// the moments test on the rounded nodes and weights: y = 1 + x, 1 - x, x or x^2
fn moment_test(w: Weight, n: usize, e: Ends) {
    let r = go(w, n, e);
    let exact = |i: usize| &Big::new(r.nodes[i]) + &Big::new(r.node_tails[i]);
    let one = Big::int(1);
    let degree = 2 * n - 1 - ends(e).len();
    let mut tests: Vec<(Vec<Big>, Moments, usize)> = Vec::new();
    match w {
        Weight::Jacobi { s, t } => {
            tests.push(((0..n).map(|i| &one + &exact(i)).collect(), Moments::jacobi(s, t), degree));
            tests.push(((0..n).map(|i| &one - &exact(i)).collect(), Moments::jacobi(t, s), degree));
        }
        Weight::Laguerre { s } => tests.push(((0..n).map(exact).collect(), Moments::laguerre(s), degree)),
        Weight::Hermite { s } => tests.push(((0..n).map(|i| &exact(i) * &exact(i)).collect(), Moments::hermite(s), degree / 2)),
        _ => unreachable!(),
    }
    let free = ends(e).iter().all(|c| c.abs() <= 1.0);
    for (y, m, d) in &tests {
        let err = chk::moments(y, &r.weights, m, *d);
        assert!(err < 6.0 * E, "{w:?} {n} {e:?}: {err:e}");
        // the degree is sharp (visible in 16 digits for small N only)
        if n <= 4 && free {
            let next = chk::moments(y, &r.weights, m, d + 1);
            assert!(next > 1e-9, "{w:?} {n} {e:?}: degree {} too: {next:e}", d + 1);
        }
        // two different weights swapped
        if n >= 3 && (r.weights[0] - r.weights[1]).abs() > 1e-6 * r.weights[1] {
            let mut bad = r.weights.clone();
            bad.swap(0, 1);
            assert!(chk::moments(y, &bad, m, *d) > 1e-12, "{w:?} {n} {e:?}: swapped weights not seen");
        }
    }
}

#[test]
fn moments_to_40() {
    for n in [1, 2, 3, 4, 7, 20, 40] {
        for (s, t) in [(0.0, 0.0), (0.5, -0.25), (-0.5, -0.5), (-0.9375, 3.0), (6.0, 2.5)] {
            let w = Weight::Jacobi { s, t };
            moment_test(w, n, Ends::Free);
            moment_test(w, n, Ends::One(-1.0));
            moment_test(w, n, Ends::One(1.0));
            if n > 1 {
                moment_test(w, n, Ends::Two(-1.0, 1.0));
            }
        }
        for s in [0.0, -0.75, 4.5] {
            moment_test(Weight::Laguerre { s }, n, Ends::Free);
            moment_test(Weight::Laguerre { s }, n, Ends::One(0.0));
            moment_test(Weight::Hermite { s: s + 0.5 }, n, Ends::Free);
        }
    }
}

#[test]
fn certificate_refuses_a_damaged_rule() {
    for w in [Weight::Jacobi { s: 0.5, t: -0.3 }, Weight::Laguerre { s: 0.0 }] {
        for n in [5, 25] {
            let (r, m) = (go(w, n, Ends::Free), matrix(w, n));
            for i in 1..n {
                let mut c = claim(&r);
                c.weights.swap(i - 1, i);
                assert!(chk::certify(&m.0, &m.1, &[], &c, 0..n, TIGHT).is_err());
            }
        }
    }
}

fn near(x: f64, y: f64, ulps: f64) {
    assert!((x - y).abs() <= ulps * E * y.abs(), "{x} {y}");
}

#[test]
fn closed_forms() {
    let own = |w: Weight, n, e| rule(&w, n, e, Mass::Own, &mut || false).unwrap();
    let r = own(Weight::Legendre, 2, Ends::Free);
    assert_eq!((r.nodes[1], r.weights[0], r.weights[1]), (0.5773502691896257, 1.0, 1.0));
    let r = own(Weight::Legendre, 3, Ends::Free);
    near(r.nodes[2], 0.6f64.sqrt(), 2.0);
    near(r.weights[0], 5.0 / 9.0, 2.0);
    near(r.weights[1], 8.0 / 9.0, 2.0);
    let r = own(Weight::Legendre, 2, Ends::One(-1.0));
    assert_eq!(r.nodes, [-1.0, 1.0 / 3.0]);
    near(r.weights[0], 0.5, 2.0);
    near(r.weights[1], 1.5, 2.0);
    let r = own(Weight::Legendre, 5, Ends::Two(-1.0, 1.0));
    near(r.nodes[3], (3f64 / 7.0).sqrt(), 2.0);
    for (w, v) in r.weights.iter().zip([0.1, 49.0 / 90.0, 32.0 / 45.0, 49.0 / 90.0, 0.1]) {
        near(*w, v, 2.0);
    }
    // Chebyshev: equal weights pi/N; second kind pi/(N+1) sin^2
    for n in [1usize, 6, 7, 50] {
        let r = own(Weight::Chebyshev1, n, Ends::Free);
        let s = own(Weight::Chebyshev2, n, Ends::Free);
        for i in 0..n {
            near(r.weights[i], PI / n as f64, 4.0);
            let t = (i + 1) as f64 * PI / (n + 1) as f64;
            near(s.weights[i], PI / (n + 1) as f64 * t.sin().powi(2), 2e2);
            assert!((s.nodes[i] + t.cos()).abs() < 4.0 * E && (r.nodes[i] + ((2 * i + 1) as f64 * PI / (2 * n) as f64).cos()).abs() < 4.0 * E);
        }
    }
    // one node: the mean, with all the mass
    let r = own(Weight::Laguerre { s: 1.5 }, 1, Ends::Free);
    assert_eq!(r.nodes, [2.5]);
    near(r.weights[0], 0.75 * PI.sqrt(), 4.0); // Gamma(5/2)
    let r = own(Weight::MeixnerPollaczek { lambda: 0.5, phi: 1.0 }, 1, Ends::Free);
    near(r.weights[0], 1.0 / (2.0 * 1f64.sin()), 4.0); // Gamma(1) / (2 sin 1)
    near(r.nodes[0], -0.5 / 1f64.tan(), 4.0);
    let r = own(Weight::MeixnerPollaczek { lambda: 0.5, phi: PI - 1.0 }, 1, Ends::Free);
    near(r.nodes[0], 0.5 / 1f64.tan(), 4.0);
}

#[test]
fn masses() {
    let m = |w| rule(&w, 1, Ends::Free, Mass::Own, &mut || false).unwrap();
    // tools/data.py
    for (w, l) in [
        (Weight::Legendre, 0.693147180559945309417232121458),
        (Weight::Jacobi { s: 0.5, t: -0.3 }, 0.874914158777716874956503469019),
        (Weight::Jacobi { s: 1e10, t: 1e10 }, -10.9405605220830283330169935977),
        (Weight::Laguerre { s: 1e10 }, 220258509311.836432399982379964),
        (Weight::Laguerre { s: 1e12 }, 26631021115943.2826573070664864),
        (Weight::MeixnerPollaczek { lambda: 1e12, phi: 0.7 }, 54141479404511.6518862515528689),
        (Weight::MeixnerPollaczek { lambda: 2.5, phi: 1e-55 }, 632.923218500910782204628201871),
        (Weight::MeixnerPollaczek { lambda: 2.5, phi: PI }, 182.905862991093106287400485585),
        (Weight::Hermite { s: 0.0 }, 0.572364942924700087071713675677),
        (Weight::Hermite { s: 200.25 }, 861.906939296446409816432105101),
        (Weight::MeixnerPollaczek { lambda: 2.5, phi: 1e-10 }, 114.841572577250503091307700484),
    ] {
        let r = m(w);
        assert!((r.log_mass - l).abs() <= 2.0 * E * l.abs(), "{w:?}: {} {l}", r.log_mass);
        assert_eq!(r.log_mass, r.log_weights[0]);
        assert_eq!(r.out_of_range, usize::from(l > 709.78));
        assert_eq!(coefficients(&w, 3).unwrap().2, r.log_mass);
    }
}

/// alpha near -1/2, where alpha - 1/2 isn't a double (mpmath, 60 digits)
#[test]
fn gegenbauer_near_minus_a_half() {
    let own = |alpha, n| rule(&Weight::Gegenbauer { alpha }, n, Ends::Free, Mass::Own, &mut || false).unwrap();
    for (alpha, mass, middle, inner) in [
        (-0.5 + 1e-13, 10002442259569.395178, 1.3333333333332515259, 0.84519177394703990287),
        (-0.49999999999999983, 6004799503160662.7196, 1.3333333333333331971, 0.84519177394736349007),
        (-0.499999, 1000001.3863204325791, 1.333332515059872692, 0.84518853189184240205),
        (-0.4999, 10001.38622596509464, 1.3332515131592339354, 0.84486763969776054728),
    ] {
        let (one, three, twenty) = (own(alpha, 1), own(alpha, 3), own(alpha, 20));
        for r in [&one, &three, &twenty] {
            near(r.mass, mass, 2.0);
            near(r.weights.iter().sum(), mass, 4.0);
        }
        near(one.weights[0], mass, 2.0);
        near(three.weights[1], middle, 2.0);
        near(twenty.weights[1], inner, 2.0);
    }
    // elsewhere it is the Jacobi rule
    for (alpha, n) in [(0.25, 7), (3.0, 20), (1000.5, 40)] {
        check(Weight::Gegenbauer { alpha }, n, Ends::Free);
        let (g, j) = (own(alpha, n), rule(&Weight::Jacobi { s: alpha - 0.5, t: alpha - 0.5 }, n, Ends::Free, Mass::Own, &mut || false).unwrap());
        assert!(g.nodes == j.nodes && g.weights == j.weights && g.mass == j.mass);
    }
    for alpha in [-0.5, -0.6, 1.1e10, f64::NAN, f64::INFINITY] {
        assert_eq!(rule(&Weight::Gegenbauer { alpha }, 2, Ends::Free, Mass::Own, &mut || false).map(|_| ()), Err(Error::Parameter));
    }
}

/// `mass` up to the largest double (mpmath), where e^log_mass is infinite or off in the 13th digit
#[test]
fn a_mass_near_the_largest_double() {
    for (s, t, mass) in [(1033.013, 0.0, 1.7963994258885569807e308), (1000.5, 0.3, 4.2066768889835399981e297), (5000.0, 5001.0, 0.025064402970913805575)] {
        let r = rule(&Weight::Jacobi { s, t }, 3, Ends::Free, Mass::Own, &mut || false).unwrap();
        near(r.mass, mass, 2.0);
    }
    assert_eq!(rule(&Weight::Jacobi { s: 1033.02, t: 0.0 }, 3, Ends::Free, Mass::Own, &mut || false).unwrap().mass, f64::INFINITY);
}

#[test]
fn symmetric_rules_are_exactly_symmetric() {
    for n in [1, 2, 3, 10, 11, 200, 201] {
        for w in [Weight::Legendre, Weight::Chebyshev1, Weight::Jacobi { s: 0.3, t: 0.3 }, Weight::Hermite { s: 0.0 }, Weight::Hermite { s: 2.5 }, Weight::MeixnerPollaczek { lambda: 0.7, phi: FRAC_PI_2 }] {
            assert!(mirrored(&go(w, n, Ends::Free)), "{w:?} {n}");
        }
        if n > 1 {
            assert!(mirrored(&go(Weight::Legendre, n, Ends::Two(-1.0, 1.0))) && mirrored(&go(Weight::Legendre, n, Ends::Two(-7.0, 7.0))));
        }
        // the two Radau rules of a symmetric weight are mirror images
        for c in [1.0, 1.75] {
            let (l, r) = (go(Weight::Legendre, n, Ends::One(-c)), go(Weight::Legendre, n, Ends::One(c)));
            assert!((0..n).all(|i| l.nodes[i] == -r.nodes[n - 1 - i]));
            assert!((0..n).all(|i| (l.weights[i] - r.weights[n - 1 - i]).abs() <= 8.0 * E * l.weights[i]));
        }
    }
}

#[test]
fn nodes_interlace() {
    for w in [Weight::Legendre, Weight::Laguerre { s: -0.5 }, Weight::MeixnerPollaczek { lambda: 1.0, phi: 0.7 }] {
        for n in [1, 5, 77] {
            let (p, q) = (go(w, n, Ends::Free), go(w, n + 1, Ends::Free));
            assert!((0..n).all(|i| q.nodes[i] < p.nodes[i] && p.nodes[i] < q.nodes[i + 1]));
        }
    }
}

#[test]
fn small_and_large_weights() {
    let own = |w: Weight, n, e| rule(&w, n, e, Mass::Own, &mut || false).unwrap();
    // Hermite N = 200: nothing lost; the smallest weight from mpmath
    let r = own(Weight::Hermite { s: 0.0 }, 200, Ends::Free);
    assert_eq!(r.out_of_range, 0);
    near(r.weights[0], HERMITE_200.0, 4.0);
    near(r.log_weights[0], HERMITE_200.1, 4.0);
    // Laguerre N = 3000: most weights are below the smallest double, their logarithms are there
    let r = own(Weight::Laguerre { s: 0.0 }, 3000, Ends::Free);
    assert!(r.out_of_range > 2000 && r.weights[2999] == 0.0);
    near(r.log_weights[2999], LAGUERRE_3000, 4.0);
    // a total mass over the largest double: infinite weights, counted; divided by the mass they are ordinary numbers
    let r = own(Weight::Laguerre { s: 1e6 }, 5, Ends::Free);
    assert!(r.out_of_range == 5 && r.weights.iter().all(|w| w.is_infinite()) && r.log_weights.iter().all(|l| *l > 1e7));
    let u = go(Weight::Laguerre { s: 1e6 }, 5, Ends::Free);
    assert!(u.out_of_range == 0 && (u.weights.iter().sum::<f64>() - 1.0).abs() < 1e-15 && u.log_mass == 0.0);
    // a subnormal weight is counted, too, and rounded once
    let l = -720.0;
    let r = rule(&Weight::Legendre, 1, Ends::Free, Mass::Log(l), &mut || false).unwrap();
    assert!(r.weights[0] > 0.0 && r.weights[0] < f64::MIN_POSITIVE && r.out_of_range == 1 && r.log_weights[0] == l);
    assert_eq!(r.weights[0], E720);
}

#[test]
fn angles_near_0_and_pi() {
    // mpmath: the eigenvalues and first components of the 4 x 4 matrix, 60 digits; the double PI is 1.2e-16 below pi
    for (phi, want) in [
        (1e-55, [(-7.675640704535345e55, 0.0039121588843423535), (-4.6004456744862155e55, 0.14751186209866468), (-2.5643359968005898e55, 0.5747334660175253), (-1.1595776241778498e55, 0.27384251299946766)]),
        (PI, [(9468669864529046.0, 0.27384251299946766), (2.093939247288263e16, 0.5747334660175253), (3.756548972070335e16, 0.14751186209866468), (6.267636276744793e16, 0.0039121588843423535)]),
    ] {
        let r = go(Weight::MeixnerPollaczek { lambda: 2.5, phi }, 4, Ends::Free);
        for (i, (x, w)) in want.into_iter().enumerate() {
            assert!((r.nodes[i] / x - 1.0).abs() < 4.0 * E && (r.weights[i] / w - 1.0).abs() < 8.0 * E, "{phi} {i}: {} {}", r.nodes[i], r.weights[i]);
        }
    }
}

#[test]
fn random_parameters() {
    // s + 1 (or s + 1/2, lambda) from 2^-53 to 1e12, evenly in the logarithm (Jacobi: to 1e10)
    let mut z = 1u64;
    let mut next = || {
        use std::hash::Hasher;
        z += 1;
        let mut h = std::collections::hash_map::DefaultHasher::new();
        h.write_u64(z);
        (h.finish() >> 11) as f64 / 2f64.powi(53)
    };
    for round in 0..400 {
        let n = 1 + (next() * 20.0) as usize;
        let (top, most) = if round % 4 < 2 { (64.3, MAX_PARAMETER) } else { (59.7, MAX_JACOBI) };
        let mut p = |end: f64| (end + (-36.7 + top * next()).exp()).max(end + E).min(most);
        let (s, t) = (p(-1.0), p(-1.0));
        let (w, ends): (Weight, Vec<Ends>) = match round % 4 {
            0 => (Weight::Laguerre { s }, vec![Ends::Free, Ends::One(0.0)]),
            1 => (Weight::Hermite { s: s + 0.5 }, vec![Ends::Free]),
            2 => (Weight::Jacobi { s, t: s }, vec![Ends::Free, Ends::One(1.0), Ends::Two(-1.0, 1.0)]),
            _ => (Weight::Jacobi { s, t }, vec![Ends::Free, Ends::One(-1.0), Ends::One(1.0), Ends::Two(-1.0, 1.0)]),
        };
        for e in ends {
            if n > 1 || !matches!(e, Ends::Two(..)) {
                check(w, n, e);
            }
        }
    }
}

#[test]
fn prescribed_nodes_come_back_as_given() {
    for n in [1, 2, 3, 5] {
        for s in [0.0, 1e10] {
            for c in [-5e-324, -1e-310, -1e-308, -1e-300, -0.1, -1e20] {
                let r = go(Weight::Laguerre { s }, n, Ends::One(c));
                assert_eq!((r.nodes[0], r.node_tails[0]), (c, 0.0));
            }
        }
    }
    for c in [1.1, 1e7 + 0.3, 1e60] {
        let w = Weight::Jacobi { s: 0.3, t: 1e5 };
        let (r, l, both) = (go(w, 3, Ends::One(c)), go(w, 3, Ends::One(-c)), go(w, 3, Ends::Two(-c, c)));
        assert_eq!((r.nodes[2], l.nodes[0], both.nodes[0], both.nodes[2]), (c, -c, -c, c));
        assert_eq!((r.node_tails[2], l.node_tails[0], both.node_tails[0], both.node_tails[2]), (0.0, 0.0, 0.0, 0.0));
    }
}

const H: f64 = -1.0 + E;
const LARGE: [(Weight, Ends); 5] = [
    (Weight::Laguerre { s: 0.0 }, Ends::One(-3.0)),
    (Weight::Laguerre { s: H }, Ends::One(-1e-300)),
    (Weight::Jacobi { s: H, t: 1e10 }, Ends::Two(-1.25, 1.0)),
    (Weight::Jacobi { s: 0.0, t: 1e10 }, Ends::Two(-1.0, 1.0000000000000002)),
    (Weight::Legendre, Ends::Two(-1.0000000000000002, 1.0000000000000002)),
];

#[test]
fn prescribed_nodes_in_large_rules() {
    // the error bound of the recurrence at the point must not grow like a power of N
    for (w, e) in LARGE {
        check_some(w, 300, e, 5);
        // The recurrence at the points asks 5 or 19 times for each; stopped soon after it: a refused point would be `EndPoint`
        for (n, asks, before) in [(3000, 5, 0), (10_000, 19, 2)] {
            // (`before`: while the coefficients are computed)
            let (mut k, all) = (0, before + asks * ends(e).len());
            let r = rule(&w, n, e, Mass::Unit, &mut || {
                k += 1;
                k == all + 1
            });
            assert_eq!((r, k), (Err(Error::Cancelled), all + 1), "{w:?} {n} {e:?}");
        }
    }
}

#[test]
#[ignore = "25 s"]
fn prescribed_nodes_in_large_rules_to_the_end() {
    for (w, e) in LARGE {
        check(w, 300, e);
        assert_eq!(go(w, 3000, e).nodes.len(), 3000);
    }
    assert_eq!(go(Weight::Laguerre { s: 0.0 }, 10_000, Ends::One(-1e-300)).nodes[0], -1e-300);
}

#[test]
fn coefficients_are_rounded() {
    let c = |w| coefficients(&w, 6).unwrap();
    let j = |s, t| c(Weight::Jacobi { s, t });
    assert_eq!(j(0.5, -0.5).0, [-0.5, 0.0, 0.0, 0.0, 0.0, 0.0]);
    let r = j(5e-324, 1e-300);
    assert!((r.0[0] / 5e-301 - 1.0).abs() < 1e-15 && r.0[1] == 0.0 && r.1[1] == 1.0 / 3.0);
    assert_eq!(j(-0.5, -0.5).1[1..], [0.5, 0.25, 0.25, 0.25, 0.25]);
    // tools/data.py
    assert_eq!(c(Weight::MeixnerPollaczek { lambda: 1.0, phi: 1.5707963267948968 }).0[0], POLLACZEK_A0);
    for (s, t, k) in JACOBI_A5 {
        assert_eq!(j(s, t).0[5], k);
    }
}

#[test]
fn one_node_is_the_mean() {
    // a_0 = -lambda cot phi, subnormal, too
    let c = std::f64::consts::PI / 6.0;
    let r = go(Weight::MeixnerPollaczek { lambda: 5e-324, phi: 3.1 }, 1, Ends::Free);
    assert_eq!((r.nodes[0], r.weights[0]), (1.2e-322, 1.0)); // -cot = 24.03, 24 units
    let r = go(Weight::MeixnerPollaczek { lambda: 0.5, phi: c }, 1, Ends::Free);
    assert!((r.nodes[0] + 0.75f64.sqrt()).abs() < 1e-15);
}
