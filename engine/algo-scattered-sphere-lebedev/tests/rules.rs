//! Shape, symmetry, exactness on monomials and errors.  The proof of the rules is check/certify.py.
use quad_sphere_lebedev::*;
use std::collections::HashMap;

// (the public functions, never cancelled)
fn lebedev_rule(n: i64) -> Result<Rule> {
    quad_sphere_lebedev::lebedev_rule(n, &mut || false)
}
fn design(t: u32) -> Result<Rule> {
    quad_sphere_lebedev::design(t, &mut || false)
}
fn product_rule(polar: usize, azimuthal: usize) -> Result<Rule> {
    quad_sphere_lebedev::product_rule(polar, azimuthal, &mut || false)
}
fn product_rule_of_degree(d: u32) -> Result<Rule> {
    quad_sphere_lebedev::product_rule_of_degree(d, &mut || false)
}
fn gauss_legendre(n: usize) -> Result<(Vec<f64>, Vec<f64>)> {
    quad_sphere_lebedev::gauss_legendre(n, &mut || false)
}

const PI: f64 = std::f64::consts::PI;
const SIZES: [(i64, usize); 32] = [
    (3, 6), (5, 14), (7, 26), (9, 38), (11, 50), (13, 74), (15, 86), (17, 110), (19, 146), (21, 170), (23, 194), (25, 230),
    (27, 266), (29, 302), (31, 350), (35, 434), (41, 590), (47, 770), (53, 974), (59, 1202), (65, 1454), (71, 1730), (77, 2030),
    (83, 2354), (89, 2702), (95, 3074), (101, 3470), (107, 3890), (113, 4334), (119, 4802), (125, 5294), (131, 5810),
];

/// Neumaier's compensated sum
fn sum(it: impl Iterator<Item = f64>) -> f64 {
    let (mut s, mut c) = (0.0f64, 0.0f64);
    for v in it {
        let t = s + v;
        c += if s.abs() >= v.abs() { (s - t) + v } else { (v - t) + s };
        s = t;
    }
    s + c
}

/// integral of x^a y^b z^c over the sphere: 4 pi (a-1)!! (b-1)!! (c-1)!! / (a+b+c+1)!! for even a, b, c
fn monomial(a: u32, b: u32, c: u32) -> f64 {
    if a % 2 + b % 2 + c % 2 > 0 {
        return 0.0;
    }
    let mut v = 4.0 * PI;
    let mut d = 1;
    for e in [a, b, c] {
        for k in (1..e).step_by(2) {
            d += 2;
            v *= f64::from(k) / f64::from(d);
        }
    }
    v
}

/// largest error over monomials x^a y^b z^c of the given degree
fn worst(r: &Rule, degree: u32, step: usize) -> f64 {
    let mut w = 0.0f64;
    for a in (0..=degree).step_by(step) {
        for b in (0..=degree - a).step_by(step) {
            let c = degree - a - b;
            let s = sum((0..r.len()).map(|i| r.w[i] * r.x[i].powi(a as i32) * r.y[i].powi(b as i32) * r.z[i].powi(c as i32)));
            w = w.max((s - monomial(a, b, c)).abs());
        }
    }
    w
}

fn on_sphere(r: &Rule) {
    assert!([&r.x, &r.y, &r.z].iter().all(|v| v.iter().all(|c| c.to_bits() != (-0.0f64).to_bits())));
    assert!([&r.x, &r.y, &r.z].iter().all(|v| v.len() == r.len()));
    for i in 0..r.len() {
        assert!((r.x[i] * r.x[i] + r.y[i] * r.y[i] + r.z[i] * r.z[i] - 1.0).abs() < 1e-15);
    }
    assert!((sum(r.w.iter().copied()) - 4.0 * PI).abs() < 1e-14);
}

#[test]
fn monomial_formula() {
    assert!((monomial(2, 0, 0) - 4.0 * PI / 3.0).abs() < 1e-15);
    assert!((monomial(2, 2, 2) - 4.0 * PI / 105.0).abs() < 1e-15);
    assert!((monomial(4, 0, 0) - 4.0 * PI / 5.0).abs() < 1e-15);
}

#[test]
fn lebedev_shapes_and_exactness() {
    assert_eq!(lebedev_degrees().map(i64::from).collect::<Vec<_>>(), SIZES.map(|s| s.0));
    for (n, size) in SIZES {
        let r = lebedev_rule(n).unwrap();
        assert_eq!((i64::from(r.degree), r.len()), (n, size));
        on_sphere(&r);
        let step = if n < 30 { 1 } else { 7 };
        for d in [0, 1, 2, r.degree / 2, r.degree - 1, r.degree] {
            assert!(worst(&r, d, step) < 1e-14, "n = {n}, degree {d}: {}", worst(&r, d, step));
        }
        // not more than promised (at high degrees the error on monomials is too small to see)
        assert!(n > 35 || worst(&r, r.degree + 1, 1) > 1e-12, "n = {n}");
    }
}

/// SPEC.md: exactly the degrees 13, 25, 27 have negative weights
#[test]
fn negative_weights() {
    let neg: Vec<i64> = SIZES.iter().map(|s| s.0).filter(|&n| lebedev_rule(n).unwrap().w.iter().any(|&w| w <= 0.0)).collect();
    assert_eq!(neg, [13, 25, 27]);
}

/// bit for bit: every sign change and exchange of axes maps the rule to itself
#[test]
fn lebedev_symmetry() {
    for (n, _) in SIZES {
        let r = lebedev_rule(n).unwrap();
        let key = |p: [f64; 3]| p.map(|v| (v + 0.0).to_bits());
        let map: HashMap<_, _> = (0..r.len()).map(|i| (key([r.x[i], r.y[i], r.z[i]]), r.w[i])).collect();
        assert_eq!(map.len(), r.len());
        for i in 0..r.len() {
            let (x, y, z, w) = (r.x[i], r.y[i], r.z[i], Some(&r.w[i]));
            for q in [[-x, y, z], [y, x, z], [y, z, x]] {
                assert_eq!(map.get(&key(q)), w);
            }
        }
    }
}

#[test]
fn lebedev_errors() {
    for n in [i64::MIN, -3, -1, 0, 1, 2, 4, 33, 37, 130, 132, 133, i64::from(u32::MAX) + 4, i64::MAX] {
        assert_eq!(lebedev_rule(n), Err(Error::Degree(n)));
    }
    assert_eq!(lebedev_degree_at_least(0), Some(3));
    assert_eq!(lebedev_degree_at_least(32), Some(35));
    assert_eq!(lebedev_degree_at_least(131), Some(131));
    assert_eq!(lebedev_degree_at_least(132), None);
    assert_eq!(lebedev_degree_at_least(u32::MAX), None);
}

#[test]
fn designs() {
    assert_eq!(design(0), Err(Error::Empty));
    assert_eq!(design(DESIGN_MAX + 1), Err(Error::TooLarge));
    assert_eq!(design(u32::MAX), Err(Error::TooLarge));
    for t in 1..=DESIGN_MAX {
        let r = design(t).unwrap();
        assert!(r.degree >= t);
        on_sphere(&r);
        assert!(r.w.iter().all(|&w| w == r.w[0]));
        for d in 0..=r.degree {
            assert!(worst(&r, d, 1) < 1e-14, "t = {t}, degree {d}: {}", worst(&r, d, 1));
        }
        assert!(t > 20 || worst(&r, r.degree + 1, 1) > 1e-9, "t = {t}");
    }
}

#[test]
fn products() {
    for (p, m) in [(1, 1), (1, 2), (2, 1), (1, 7), (2, 4), (3, 6), (4, 7), (8, 16), (9, 17), (20, 41), (64, 128)] {
        let r = product_rule(p, m).unwrap();
        assert_eq!((r.len(), r.degree as usize), (p * m, (2 * p - 1).min(m - 1)));
        on_sphere(&r);
        assert!(r.w.iter().all(|&w| w > 0.0));
        let step = if r.degree < 30 { 1 } else { 9 };
        for d in [0, r.degree / 2, r.degree.saturating_sub(1), r.degree] {
            assert!(worst(&r, d, step) < 1e-14, "{p} x {m}, degree {d}");
        }
    }
    for d in 0..40 {
        let r = product_rule_of_degree(d).unwrap();
        assert!(r.degree >= d);
        assert!(r.w.len() == (d as usize / 2 + 1) * (d as usize + 1));
    }
}

#[test]
fn product_errors() {
    assert_eq!(product_rule(0, 5), Err(Error::Empty));
    assert_eq!(product_rule(5, 0), Err(Error::Empty));
    assert_eq!(product_rule(usize::MAX, usize::MAX), Err(Error::TooLarge));
    assert_eq!(product_rule(usize::MAX / 2 + 1, 2), Err(Error::TooLarge));
    assert_eq!(product_rule(POLAR_MAX + 1, 1), Err(Error::TooLarge));
    assert_eq!(product_rule_of_degree(u32::MAX), Err(Error::TooLarge));
    assert_eq!(gauss_legendre(0), Err(Error::Empty));
    assert_eq!(gauss_legendre(usize::MAX), Err(Error::TooLarge));
}

#[test]
fn gauss_small() {
    let (x, w) = gauss_legendre(1).unwrap();
    assert_eq!((x[0].to_bits(), w[0]), (0, 2.0)); // +0
    let (x, w) = gauss_legendre(2).unwrap();
    assert_eq!((x, w), (vec![-0.5773502691896257, 0.5773502691896257], vec![1.0, 1.0]));
    for n in 1..200 {
        let (x, w) = gauss_legendre(n).unwrap();
        assert!(x.windows(2).all(|p| p[0] < p[1]) && x[0] > -1.0);
        assert!((0..n).all(|i| x[i] == -x[n - 1 - i] && w[i] == w[n - 1 - i] && w[i] > 0.0));
        let k = (2 * n - 2) as i32;
        assert!((sum((0..n).map(|i| w[i] * x[i].powi(k))) - 2.0 / f64::from(k + 1)).abs() < 1e-15);
    }
}

#[test]
fn errors_print() {
    for e in [Error::Degree(4), Error::Empty, Error::TooLarge, Error::Memory] {
        assert!(!e.to_string().is_empty());
    }
}
