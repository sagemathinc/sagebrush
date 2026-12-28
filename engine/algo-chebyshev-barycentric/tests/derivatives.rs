//! Derivatives at any point, and Hermite interpolation: against the certificate and Taylor coefficients.
mod common;
use common::*;
use int_barycentric::*;
use int_barycentric_check as check;

fn near(x: &[f64], r: &mut Rng) -> Vec<f64> {
    let mut at: Vec<f64> = (0..4).map(|_| r.unit() * 1.5).collect();
    for _ in 0..2 {
        let a = x[r.below(x.len())];
        at.extend([a, a.next_up(), a - 1e-13, a + 1e-7]);
    }
    at
}

fn hermite<T: Number>(x: &[T], s: &[usize], f: &[T], columns: usize) -> Hermite<T> {
    Hermite::new(x, s, f, columns, ALL, &mut go()).unwrap()
}

#[test]
fn lagrange_derivatives() {
    let mut r = Rng(21);
    for round in 0..24 {
        let n = 1 + r.below(18);
        let x: Vec<f64> = if round % 2 == 0 { (0..n).map(|_| r.unit()).collect() } else { (0..n).map(|j| j as f64 / 8.0 - 1.0).collect() };
        let f: Vec<f64> = (0..2 * n).map(|_| r.unit()).collect();
        let at = near(&x, &mut r);
        let order = r.below(6);
        let d = lagrange(&x, &f, 2).derivatives(&at, order, ALL, &mut go()).unwrap();
        assert_eq!((d.order, d.columns), (order, 2));
        let report = certify(&x, &vec![1; n], &f, 2, &at, order, &d.values, &d.bounds);
        assert_eq!(report.unknown, 0);
        // at most two units of the value (then the second way isn't tried), or a cancellation far below double-double accuracy
        assert!(d.values.iter().zip(&d.bounds).all(|(v, b)| *b <= 2.01 * 2f64.powi(-53) * v.abs() + 1e-18), "{n} {order}");
        if n <= order {
            // from the n-th derivative on: 0, exactly
            for p in d.values.chunks(2 * (order + 1)).zip(d.bounds.chunks(2 * (order + 1))) {
                assert!(p.0[2 * n..].iter().all(|v| *v == 0.0) && p.1[2 * n..].iter().all(|b| *b == 0.0));
            }
        }
    }
}

#[test]
fn derivatives_of_closed_forms() {
    let mut r = Rng(22);
    for kind in FAMILIES {
        for n in [2, 9, 26] {
            let p = family(kind, n, -1.0, 1.0);
            let f: Vec<f64> = p.points().iter().map(|_| r.unit()).collect();
            let at = near(p.points(), &mut r);
            let d = Lagrange::new(p, &f, 1, ALL, &mut go()).unwrap().derivatives(&at, 3, ALL, &mut go()).unwrap();
            let report = certify_family(kind, n, (-1.0, 1.0), &f, &at, 3, &d.values, &d.bounds);
            assert_eq!(report.unknown, 0);
            assert!(d.bounds.iter().zip(&d.values).all(|(b, v)| *b <= 2e-16 * v.abs() + 1e-13));
        }
    }
}

/// A node that is a small difference of large numbers is known to 2^-100 of these only. Next to it the derivatives' bounds must have that
/// uncertainty in them: with the value 0 at the node, p there is hardly more than the uncertainty times p'.
#[test]
fn next_to_an_uncertain_node() {
    let mut r = Rng(32);
    let mut felt = 0;
    let mut one = |kind, n: usize, (a, b): (f64, f64), felt: &mut usize| {
        let Ok(nodes) = Nodes::family(kind, n, a, b, ALL, &mut go()) else { return };
        let x = nodes.points().to_vec();
        let near = (0..n).min_by(|i, j| x[*i].abs().total_cmp(&x[*j].abs())).unwrap();
        let f: Vec<f64> = (0..n).map(|j| if j == near { 0.0 } else { 1.0 + r.unit() / 2.0 }).collect();
        let c = x[near];
        let at = [c, c.next_up(), c.next_down(), c + 1e-30, c - 1e-25, 0.0];
        let d = Lagrange::new(nodes, &f, 1, ALL, &mut go()).unwrap().derivatives(&at, 2, ALL, &mut go()).unwrap();
        let report = certify_family(kind, n, (a, b), &f, &at, 2, &d.values, &d.bounds);
        assert_eq!(report.unknown, 0);
        *felt += usize::from(d.bounds[3] > 1e-14 * d.values[3].abs());
    };
    one(Family::ChebyshevFirst, 4, (-1.6061843053093126, 0.7171013690723107), &mut felt);
    for i in 0..300 {
        // an interval whose node j is 0 but for rounding: a + (b - a) t = 0
        let (kind, n) = (FAMILIES[i % 3], 4 + i % 9);
        let j = 1 + i % (n - 2);
        let t = match kind {
            Family::ChebyshevFirst => (1.0 - ((2 * j + 1) as f64 * std::f64::consts::PI / (2 * n) as f64).cos()) / 2.0,
            Family::ChebyshevSecond => (1.0 - (j as f64 * std::f64::consts::PI / (n - 1) as f64).cos()) / 2.0,
            Family::Equispaced => j as f64 / (n - 1) as f64,
        };
        let a = -1.0 - i as f64 / 77.0;
        one(kind, n, (a, a - a / t), &mut felt);
    }
    assert!(felt > 50, "{felt}");
}

#[test]
fn hermite_against_the_certificate() {
    let mut r = Rng(23);
    for round in 0..30 {
        let n = 1 + r.below(6);
        let widest = [3, 10, 5][round % 3];
        let x: Vec<f64> = (0..n).map(|_| r.unit()).collect();
        let s: Vec<usize> = (0..n).map(|_| 1 + r.below(widest)).collect();
        let rows: usize = s.iter().sum();
        let columns = 1 + r.below(2);
        let f: Vec<f64> = (0..rows * columns).map(|_| r.unit() * 3.0).collect();
        let p = hermite(&x, &s, &f, columns);
        let w = p.weights(ALL, &mut go()).unwrap();
        check::check_weights(&check::exact(&zs(&x)), &s, &zs(&w.mantissas), &w.exponents, &w.errors).unwrap();
        let at = near(&x, &mut r);
        let order = r.below(4);
        let d = p.derivatives(&at, order, ALL, &mut go()).unwrap();
        assert_eq!(certify(&x, &s, &f, columns, &at, order, &d.values, &d.bounds).unknown, 0);
        assert!((0..n).all(|j| p.multiplicity(j) == Some(s[j])) && p.multiplicity(n).is_none() && p.multiplicity(usize::MAX).is_none());
    }
    // complex, and near the ends of the range
    let x: Vec<C64> = (0..4).map(|_| C64::random(&mut r)).collect();
    let f: Vec<C64> = (0..10).map(|_| C64::random(&mut r)).collect();
    let mut at: Vec<C64> = (0..4).map(|_| C64::random(&mut r)).collect();
    at.push(x[2]);
    for big in [1.0, 2f64.powi(800), 2f64.powi(-800)] {
        let x: Vec<C64> = x.iter().map(|x| x.scaled(big)).collect();
        let at: Vec<C64> = at.iter().map(|x| x.scaled(big)).collect();
        let p = hermite(&x, &[1, 4, 2, 3], &f, 1);
        let d = p.derivatives(&at, 1, ALL, &mut go()).unwrap();
        certify(&x, &[1, 4, 2, 3], &f, 1, &at, 1, &d.values, &d.bounds);
        let w = p.weights(ALL, &mut go()).unwrap();
        check::check_weights(&check::exact(&zs(&x)), &[1, 4, 2, 3], &zs(&w.mantissas), &w.exponents, &w.errors).unwrap();
    }
}

/// exp and all its derivatives at some nodes: between them the interpolant is exp up to the remainder, at them the data.
#[test]
fn hermite_exp() {
    for s in 1..=12 {
        let x = [-1.0, -0.25, 0.5, 1.0];
        let f: Vec<f64> = x.iter().flat_map(|x: &f64| std::iter::repeat_n(x.exp(), s)).collect();
        let p = hermite(&x, &[s; 4], &f, 1);
        let at = [-1.0, 0.5, 0.0, 0.9];
        let d = p.derivatives(&at, s - 1, ALL, &mut go()).unwrap();
        assert!(d.values[..s].iter().all(|v| *v == (-1f64).exp()) && d.bounds[..2 * s].iter().all(|b| *b == 0.0));
        // |prod (x - x_j)|^s e / (4 s)!
        let rows = (4 * s) as i32;
        for (i, x) in [(2, 0.0f64), (3, 0.9)] {
            let product: f64 = [-1.0, -0.25, 0.5, 1.0].iter().map(|n| (x - n).abs()).product();
            let remainder = product.powi(s as i32) * 1f64.exp() / (1..=rows).map(|k| k as f64).product::<f64>();
            assert!((d.values[i * s] - x.exp()).abs() <= remainder + 1e-15, "{s} {x}");
        }
    }
}

/// Nodes symmetric about 0: every second weight of the node 0 is 0, reached by cancellation, so `errors` has to hold more than a
/// rounding.
#[test]
fn weights_that_cancel() {
    let mut r = Rng(25);
    for _ in 0..10 {
        let half: Vec<f64> = (0..5).map(|_| r.unit()).collect();
        let x: Vec<f64> = half.iter().copied().chain([0.0]).chain(half.iter().map(|x| -x)).collect();
        let s: Vec<usize> = (0..11).map(|j| if j == 5 { 6 } else { 2 }).collect();
        let w = hermite(&x, &s, &[1.0; 26], 1).weights(ALL, &mut go()).unwrap();
        check::check_weights(&check::exact(&zs(&x)), &s, &zs(&w.mantissas), &w.exponents, &w.errors).unwrap();
    }
}

/// Large real parts cancel and leave the smallest number there is.
#[test]
fn tiny_component() {
    let tiny = 5e-324;
    let (x, f) = ([C64::new(0.0, 0.0), C64::new(1.0, 0.0)], [C64::new(1.0, tiny), C64::new(1.0, 0.0)]);
    let d = lagrange(&x, &f, 1).derivatives(&[x[0]], 1, ALL, &mut go()).unwrap();
    assert_eq!(d.values, [f[0], C64::new(0.0, -tiny)]);
}

/// One node with everything: the Taylor polynomial.
#[test]
fn one_node() {
    let f = [1.0, 2.0, 6.0, 24.0];
    // 1 + 2 h + 3 h^2 + 4 h^3
    let d = hermite(&[10.0], &[4], &f, 1).derivatives(&[12.0, 10.0], 5, ALL, &mut go()).unwrap();
    assert_eq!(&d.values, &[49.0, 62.0, 54.0, 24.0, 0.0, 0.0, 1.0, 2.0, 6.0, 24.0, 0.0, 0.0]);
}

#[test]
fn growing_hermite() {
    let mut r = Rng(24);
    let x: Vec<f64> = (0..9).map(|_| r.unit()).collect();
    let s = [2, 1, 5, 3, 1, 1, 4, 2, 10];
    let f: Vec<f64> = (0..58).map(|_| r.unit()).collect();
    let mut p = hermite(&x[..1], &s[..1], &f[..4], 2);
    let mut from = 4;
    for j in 1..9 {
        p.add_node(x[j], s[j], &f[from..from + 2 * s[j]], ALL, &mut go()).unwrap();
        from += 2 * s[j];
    }
    let fresh = hermite(&x, &s, &f, 2);
    let look = |p: &Hermite<f64>| (p.weights(ALL, &mut go()).unwrap(), p.derivatives(&[0.3, -0.7, x[4]], 3, ALL, &mut go()).unwrap());
    assert_eq!(look(&p), look(&fresh));
    p.replace_values(&f[..29], 1, ALL, &mut go()).unwrap();
    assert_eq!(look(&p), look(&hermite(&x, &s, &f[..29], 1)));
    assert_eq!((p.columns(), p.values().len(), p.points().len()), (1, 29, 9));
}

/// Next to the node 0 p' and p'' are 3.75e300 and -7e300, but the terms of the direct way are about 1e500, and what they leave when they
/// cancel is above the range: infinite, with an infinite bound. The way from the nearest node knows better.
#[test]
fn overflow_on_the_direct_way() {
    let x = [0.0, 1.0, 2.0, 3.0];
    for up in [1e300, -1e290] {
        let f = [1.0, 2.0, 0.5, 1.0].map(|f| f * up);
        let d = lagrange(&x, &f, 1).derivatives(&[1e-200, 5e-324, -1e-150], 3, ALL, &mut go()).unwrap();
        assert_eq!(certify(&x, &[1; 4], &f, 1, &[1e-200, 5e-324, -1e-150], 3, &d.values, &d.bounds).unknown, 0);
        assert!((d.values[1] / (3.75 * up) - 1.0).abs() < 1e-15 && d.bounds.iter().all(|b| *b < 1e-15 * up.abs()), "{d:?}");
    }
}

/// An overflow in one column doesn't change what is known of another.
#[test]
fn overflow_in_one_column() {
    let x: Vec<f64> = (0..8).map(f64::from).collect();
    let mut r = Rng(33);
    let (mut lost, mut felt) = (0, 0);
    for _ in 0..200 {
        let f: Vec<f64> = (0..8).map(|_| r.unit()).collect();
        let both: Vec<f64> = f.iter().enumerate().flat_map(|(i, f)| [*f, if i % 2 == 0 { f64::MAX } else { -f64::MAX }]).collect();
        let at = [r.unit() * 4.0 + 4.0];
        let one = lagrange(&x, &f, 1).derivatives(&at, 2, ALL, &mut go()).unwrap();
        let two = lagrange(&x, &both, 2).derivatives(&at, 2, ALL, &mut go()).unwrap();
        // (where the first way leaves something to be desired for the first column, both are tried anyway)
        lost += two.bounds.iter().filter(|b| **b == f64::INFINITY).count();
        felt += usize::from(one.values.iter().zip(&one.bounds).any(|(v, b)| *b > 1.0101 * 2f64.powi(-53) * v.abs()));
        for k in 0..3 {
            assert_eq!((one.values[k].to_bits(), one.bounds[k].to_bits()), (two.values[2 * k].to_bits(), two.bounds[2 * k].to_bits()));
        }
    }
    assert!(lost > 100, "{lost} {felt}");
}

/// A weight that is 0 by cancellation, between nodes of size 1e-185: its terms are about 2^3672, and the error is stated beside them.
#[test]
fn a_zero_weight_among_small_nodes() {
    for up in [1.0, 5.9e-185, 3e180] {
        let x = [up, 0.0, 2.0 * up];
        // the node up lies in the middle: every second weight of its three is 0
        let w = hermite(&x, &[3; 3], &[1.0; 9], 1).weights(ALL, &mut go()).unwrap();
        assert!(w.mantissas[1] == 0.0 && w.errors.iter().all(|e| *e < 1e-15), "{w:?}");
        assert_eq!(check::check_weights(&check::exact(&zs(&x)), &[3; 3], &zs(&w.mantissas), &w.exponents, &w.errors).unwrap().unknown, 0);
        assert!(w.exponents[1] == 0 || up < 1e-100);
    }
}

/// The terms of the first node's second weight cancel far beyond double-double accuracy: it is found as 0, the true one isn't, and the
/// error must say so.
#[test]
fn a_weight_lost_in_its_terms() {
    let up = 2f64.powi(-500);
    let x = [0.0, 1.0, 2f64.powi(60), 2f64.powi(200), -1.0, -2f64.powi(60)].map(|x| x * up);
    let s = [2, 1, 1, 1, 1, 1];
    let w = hermite(&x, &s, &[1.0; 7], 1).weights(ALL, &mut go()).unwrap();
    assert!(w.mantissas[1] == 0.0 && (1e-61..1e-25).contains(&w.errors[1]), "{w:?}");
    assert_eq!(check::check_weights(&check::exact(&zs(&x)), &s, &zs(&w.mantissas), &w.exponents, &w.errors).unwrap().unknown, 0);
}

/// What was given at a node comes back bit by bit, the sign of a zero too, which no computed number would have.
#[test]
fn given_data_come_back() {
    let mut r = Rng(42);
    for _ in 0..20 {
        let f: Vec<f64> = (0..24).map(|i| if i % 5 == 2 { -0.0 } else { r.unit() * 1e3 }).collect();
        let d = hermite(&[0.3, -0.7], &[12, 12], &f, 1).derivatives(&[-0.7, 0.3], 11, ALL, &mut go()).unwrap();
        assert!(same(&d.values[..12], &f[12..]) && same(&d.values[12..], &f[..12]) && d.bounds.iter().all(|b| *b == 0.0));
    }
}
