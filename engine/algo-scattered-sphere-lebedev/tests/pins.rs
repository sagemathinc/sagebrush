//! Fixed numbers for every public function and every field.  tests/pins.txt is written by check/pins.py: values of an
//! independent calculation in 384 to 560 bits, rounded once (only the lines "own design" are this pack's own numbers, less than
//! 2^-52 from an exact design by check/certify.py).  All comparisons are bit for bit.
use quad_sphere_lebedev::*;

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

const PINS: &str = include_str!("pins.txt");

/// the same hash as in check/pins.py
fn digest(numbers: impl Iterator<Item = f64>) -> u64 {
    numbers.fold(0u64, |h, v| (h.rotate_left(5) ^ v.to_bits()).wrapping_mul(0x9E37_79B9_7F4A_7C15))
}

/// Compares the rules of one kind with their lines: degree, size, single points, digest of all numbers.
/// `make` gives the degree and the columns; returns the number of lines.
fn compare(kind: &str, make: impl Fn(&[usize]) -> (u32, Vec<Vec<f64>>)) -> usize {
    let mut lines = 0;
    for line in PINS.lines() {
        let t: Vec<&str> = line.trim_start_matches("own ").split(' ').collect();
        if t[0] != kind {
            continue;
        }
        lines += 1;
        let args = if kind == "product" { 2 } else { 1 };
        let arg: Vec<usize> = t[1..=args].iter().map(|s| s.parse().unwrap()).collect();
        let (degree, columns) = make(&arg);
        let name = format!("{kind} {arg:?}");
        let t = &t[args + 1..];
        assert_eq!(degree.to_string(), t[0], "{name}: degree");
        let n: usize = t[1].parse().unwrap();
        assert!(columns.iter().all(|c| c.len() == n), "{name}: number of points");
        for p in t[3..].chunks(columns.len() + 1) {
            let i: usize = p[0].parse().unwrap();
            for (c, want) in columns.iter().zip(&p[1..]) {
                assert_eq!(c[i].to_bits(), want.parse::<f64>().unwrap().to_bits(), "{name}, point {i}: {} is not {want}", c[i]);
            }
        }
        if t[2] != "-" {
            let all = digest((0..n).flat_map(|i| columns.iter().map(move |c| c[i])));
            assert_eq!(format!("{all:016x}"), t[2], "{name}: some number differs");
        }
    }
    lines
}

fn columns(r: Rule) -> (u32, Vec<Vec<f64>>) {
    (r.degree, vec![r.x, r.y, r.z, r.w])
}

#[test]
fn lebedev() {
    assert_eq!(compare("lebedev", |a| columns(lebedev_rule(a[0] as i64).unwrap())), 32);
}

#[test]
fn designs() {
    assert_eq!(compare("design", |a| columns(design(a[0] as u32).unwrap())), 40);
}

#[test]
fn gauss() {
    let lines = compare("gauss", |a| {
        let (x, w) = gauss_legendre(a[0]).unwrap();
        (2 * a[0] as u32 - 1, vec![x, w])
    });
    assert_eq!(lines, 22);
}

#[test]
fn products() {
    assert_eq!(compare("product", |a| columns(product_rule(a[0], a[1]).unwrap())), 18);
}

/// Closed forms: Lebedev's rules of degree 3, 5, 7 (weights over 4 pi: 1/6; 1/15, 3/40; 1/21, 4/105, 9/280), and Gauss's
/// rule with 3 nodes, (3/5)^(1/2) and 5/9, 8/9.  They follow from the moments x^2, x^4, x^2 y^2 z^2 by hand.
#[test]
fn closed_forms() {
    let near = |a: f64, b: f64| (a - b).abs() < 3e-16 * b.abs();
    let pi4 = 4.0 * std::f64::consts::PI;
    for (n, i, p, w) in [
        (3, 0, [1.0, 0.0, 0.0], 1.0 / 6.0),
        (5, 0, [1.0, 0.0, 0.0], 1.0 / 15.0),
        (5, 6, [1.0 / 3.0, 1.0 / 3.0, 1.0 / 3.0], 3.0 / 40.0),
        (7, 0, [1.0, 0.0, 0.0], 1.0 / 21.0),
        (7, 6, [0.0, 0.5, 0.5], 4.0 / 105.0),
        (7, 18, [1.0 / 3.0, 1.0 / 3.0, 1.0 / 3.0], 9.0 / 280.0),
    ] {
        let r = lebedev_rule(n).unwrap();
        for (c, square) in [r.x[i], r.y[i], r.z[i]].into_iter().zip(p) {
            assert!(c >= 0.0 && (c * c - square).abs() < 3e-16, "degree {n}, point {i}");
        }
        assert!(near(r.w[i], pi4 * w), "degree {n}, weight {i}");
    }
    let (x, w) = gauss_legendre(3).unwrap();
    assert!(x[1] == 0.0 && x[0] == -x[2] && near(x[2] * x[2], 0.6));
    assert!(near(w[0], 5.0 / 9.0) && near(w[1], 8.0 / 9.0) && near(w[2], 5.0 / 9.0));
}

/// The integral of exp(x) over the sphere, 14.7680137457653 in the documentation of SciPy's `lebedev_rule`.
#[test]
fn published_integral() {
    let integral = |r: Rule| r.x.iter().zip(&r.w).map(|(x, w)| w * x.exp()).sum::<f64>();
    for r in [lebedev_rule(19), lebedev_rule(35), design(20), product_rule(10, 20)] {
        let v = integral(r.unwrap());
        assert!((v - 14.7680137457653).abs() < 1e-13, "{v}");
    }
}

#[test]
fn degrees() {
    let all = [3, 5, 7, 9, 11, 13, 15, 17, 19, 21, 23, 25, 27, 29, 31, 35, 41, 47, 53, 59, 65, 71, 77, 83, 89, 95, 101, 107, 113, 119, 125, 131];
    assert!(lebedev_degrees().eq(all));
    for d in 0..=131 {
        assert_eq!(lebedev_degree_at_least(d), all.into_iter().find(|&n| n >= d), "{d}");
    }
    // product_rule_of_degree(d) is product_rule(d/2 + 1, d + 1)
    for (d, p, m) in [(0, 1, 1), (1, 1, 2), (2, 2, 3), (3, 2, 4), (8, 5, 9), (131, 66, 132)] {
        assert_eq!(product_rule_of_degree(d), product_rule(p, m), "{d}");
        assert_eq!(product_rule_of_degree(d).unwrap().degree, d);
    }
}

/// The limits are the arithmetic's, and refused at once; sizes above the former caps (4096 nodes, 2^22 points) are taken.
#[test]
fn limits() {
    assert_eq!((POLAR_MAX, AZIMUTHAL_MAX, DESIGN_MAX), (1 << 24, (1 << 31) - 1, 40));
    assert_eq!(gauss_legendre(POLAR_MAX + 1).unwrap_err(), Error::TooLarge);
    assert_eq!(product_rule(POLAR_MAX + 1, 1).unwrap_err(), Error::TooLarge);
    assert_eq!(product_rule(1, AZIMUTHAL_MAX + 1).unwrap_err(), Error::TooLarge);
    assert_eq!(design(41).unwrap_err(), Error::TooLarge);
    assert_eq!(gauss_legendre(4097).unwrap().0.len(), 4097);
    // the longitudes of 2^23 are those of 2^22 and others between them
    let (one, two) = (product_rule(1, 1 << 22).unwrap(), product_rule(1, 1 << 23).unwrap());
    assert!((0..1 << 22).all(|i| (one.x[i], one.y[i], one.w[i]) == (two.x[2 * i], two.y[2 * i], 2.0 * two.w[2 * i])));
}

#[test]
fn rule_and_error() {
    let r = design(3).unwrap();
    assert_eq!((r.len(), r.is_empty()), (6, false));
    let none = Rule { degree: 0, x: vec![], y: vec![], z: vec![], w: vec![] };
    assert_eq!((none.len(), none.is_empty()), (0, true));
    let text = [Error::Degree(-4), Error::Empty, Error::TooLarge, Error::Memory, Error::Cancelled].map(|e| e.to_string());
    assert_eq!(text[0], "no Lebedev rule of degree -4; the degrees are 3, 5, ..., 31, 35, 41, ..., 131 (every sixth from 35)");
    assert_eq!(text[1..], ["the size of a rule must be positive", "the rule is too large", "out of memory", "cancelled"]);
}
