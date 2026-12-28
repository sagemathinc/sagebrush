//! Hand-computed cases, recorded SciPy results, and cancellation.

mod common;

use bspline::{Band, Error, Knots, Outside, SymBand};
use common::{answer, number};

/// Compares token by token; a decimal in the expected text is turned into bits first.
fn compare(file: &str) -> usize {
    let mut count = 0;
    for line in file.lines() {
        if line.starts_with('#') || line.trim().is_empty() {
            continue;
        }
        let (input, want) = line.split_once('|').expect("|");
        let got = answer(input);
        let want: Vec<String> = if want.trim_start().starts_with("ERR") {
            want.split_whitespace().map(str::to_string).collect()
        } else {
            want.split_whitespace().map(|w| if w.contains(['.', 'n']) { format!("x{:016x}", number(w).to_bits()) } else { w.to_string() }).collect()
        };
        assert_eq!(got, want.join(" "), "{input}");
        count += 1;
    }
    count
}

#[test]
fn hand_computed() {
    assert_eq!(compare(include_str!("data/edge.txt")), 93);
}

#[test]
fn recorded_scipy() {
    assert_eq!(compare(include_str!("data/scipy.txt")), 600);
}

/// The natural quintic spline (third and fourth derivatives 0 at both ends) through 1, 1, -1, -1, 1, ... at 60 days, in seconds, milliseconds
/// and nanoseconds since 1970: its value halfway between the first two is 1.4283387336924946 (exact rational solution) in every unit.
#[test]
fn natural_ends_on_time_stamps() {
    let y: Vec<f64> = (0..60).map(|i| if i % 4 < 2 { 1.0 } else { -1.0 }).collect();
    let rhs = [&[0.0; 2][..], &y, &[0.0; 2]].concat();
    for unit in [1.0, 1e3, 1e9] {
        let xs: Vec<f64> = (0..60).map(|i| (1.7e9 + 86400.0 * f64::from(i)) * unit).collect();
        let kn = Knots::new(&[&[xs[0]; 5][..], &xs, &[xs[59]; 5]].concat(), 5).unwrap();
        let go = &mut || false;
        let c = kn.collocation(&xs, &[3, 4], &[3, 4], go).unwrap().factor(go).unwrap().solve(&rhs, 1, go).unwrap();
        let (o, v) = kn.basis((xs[0] + xs[1]) / 2.0, 0, false).unwrap();
        let s: f64 = v.iter().zip(&c[o..]).map(|(a, b)| a * b).sum();
        assert!((s - 1.4283387336924946).abs() < 1e-14, "{unit} {s}");
    }
}

#[test]
fn cancel_is_an_error() {
    let t: Vec<f64> = (0..400).map(f64::from).collect();
    let kn = Knots::new(&t, 20).unwrap();
    let xs = vec![200.0; 5000];
    let mut stop = || true;
    assert_eq!(kn.design(&xs, 0, Outside::Error, &mut stop), Err(Error::Cancelled));
    assert_eq!(kn.gram(0, &mut stop), Err(Error::Cancelled));
    let mut calls = 0;
    let mut later = || {
        calls += 1;
        calls > 3
    };
    assert_eq!(kn.design(&xs, 0, Outside::Error, &mut later), Err(Error::Cancelled));
    assert_eq!(calls, 4);
    let dense = Band::new(300, 299, 299, (0..300 * 898).map(|i| f64::from(i * 7919 % 1009)).collect()).unwrap();
    assert!(matches!(dense.factor(&mut || true), Err(Error::Cancelled)));
}

#[test]
fn sizes_beyond_an_address_space_are_refused() {
    let kn = Knots::new(&(0..300).map(f64::from).collect::<Vec<_>>(), 100).unwrap();
    assert_eq!(kn.basis_all(150.0, usize::MAX, false), Err(Error::TooLarge));
    assert_eq!(kn.basis_all(150.0, usize::MAX - 1, false), Err(Error::TooLarge));
    assert_eq!(Band::new(usize::MAX, usize::MAX - 1, 0, vec![]), Err(Error::TooLarge));
    assert_eq!(Band::new(usize::MAX / 8, 0, 0, vec![]), Err(Error::TooLarge));
}

/// The degree has no bound of its own: Bernstein polynomials of degree 1500, whose values add up to 1 and whose first is (1-x)^1500.
#[test]
fn a_high_degree() {
    let k = 1500;
    let kn = Knots::new(&[vec![0.0; k + 1], vec![1.0; k + 1]].concat(), k).unwrap();
    let (o, v) = kn.basis(0.25, 0, false).unwrap();
    assert!(o == 0 && (v.iter().sum::<f64>() - 1.0).abs() < 1e-12 && (v[0] / 0.75f64.powi(k as i32) - 1.0).abs() < 1e-12);
    // one row is 1501^2 units, more than 34 * 2^16: it is asked within a row too
    assert_eq!(asks(|c| kn.design(&[0.25], 0, Outside::Error, c).is_ok()), (34, true));
}

/// How often `f` asks its cancel callback.
fn asks<T>(f: impl FnOnce(&mut dyn FnMut() -> bool) -> T) -> (usize, T) {
    let mut count = 0;
    let out = f(&mut || {
        count += 1;
        false
    });
    (count, out)
}

/// One question at entry and one per 2^16 units (SPEC.md, "Cancelling"); each number changes when any one tick is removed.
#[test]
fn cancel_is_asked_regularly() {
    let n = 200_000;
    let steps: Vec<f64> = (0..=n).map(|i| i as f64).collect();
    let mut sites: Vec<f64> = (0..n).map(|i| i as f64 + 0.5).collect();
    sites[n - 1] = sites[n - 2];
    let kn = Knots::new(&steps, 0).unwrap();
    // 200,000 sites, 1 each
    assert_eq!(asks(|c| kn.collocation(&sites, &[], &[], c)), (4, Err(Error::Unsorted(n - 1))));
    // 199,999 empty intervals, 1 each
    let mut repeated = vec![1.0; n + 2];
    (repeated[0], repeated[n + 1]) = (0.0, 2.0);
    assert_eq!(asks(|c| Knots::new(&repeated, 0).unwrap().gram(0, c).is_ok()), (4, true));

    let n = 20_000;
    let kn = Knots::new(&(0..n + 4).map(|i| i as f64).collect::<Vec<_>>(), 3).unwrap();
    let sites: Vec<f64> = (0..n).map(|i| 3.0 + (n - 3) as f64 * i as f64 / (n - 1) as f64).collect();
    // 20,000 sites, then 16 per row
    assert_eq!(asks(|c| kn.collocation(&sites, &[], &[], c).is_ok()), (6, true));
    // 19,997 intervals with 4 nodes, 32 each
    assert_eq!(asks(|c| kn.gram(0, c).is_ok()), (40, true));
    // 1 per point and 16 per row; then 16 per row
    let (count, design) = asks(|c| kn.design(&sites, 0, Outside::Error, c).unwrap());
    assert_eq!(count, 6);
    assert_eq!(asks(|c| design.normal(None, c).is_ok()), (5, true));
    // 2 * 7 to scale the rows, then 7 + 9 per column; 4 forward and 7 back
    let band = Band::new(n, 3, 3, (0..10 * n).map(|i| if i % 10 == 6 { 10.0 } else { 1.0 }).collect()).unwrap();
    let (count, lu) = asks(|c| band.factor(c).unwrap());
    assert_eq!(count, 10);
    let b = vec![1.0; n];
    assert_eq!(asks(|c| lu.solve(&b, 1, c).is_ok()), (4, true));
    // 4 + 6 per column; 4 forward and 4 back
    let sym = SymBand::new(n, 3, (0..4 * n).map(|i| if i % 4 == 0 { 10.0 } else { 1.0 }).collect()).unwrap();
    let (count, chol) = asks(|c| sym.cholesky(c).unwrap());
    assert_eq!(count, 4);
    assert_eq!(asks(|c| chol.solve(&b, 1, c).is_ok()), (3, true));
}
