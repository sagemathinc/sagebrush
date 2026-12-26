//! Fixed numbers for every public function, every field of the answer and every option. They come from an independent calculation in 60 to
//! 220 digits (tools/fixed.py, mpmath, from the moments of the measures), not from this crate. Nothing here needs check/.
mod data;
use data::*;
use quad_golub_welsch::*;

const U: f64 = 1.1102230246251565e-16; // 2^-53

fn compare(what: &str, r: &Rule, n: usize, log_mass: f64, out: usize, rows: &[Row]) {
    assert_eq!((r.nodes.len(), r.node_tails.len(), r.weights.len(), r.log_weights.len()), (n, n, n, n), "{what}");
    assert!((r.log_mass - log_mass).abs() <= 2.0 * U * log_mass.abs() + 1e-26, "{what}: log_mass {}", r.log_mass);
    assert_eq!(r.out_of_range, out, "{what}: out_of_range");
    for &(i, x, t, w, l) in rows {
        let (y, s) = (r.nodes[i], r.node_tails[i]);
        assert!((y - x).abs() <= 2.0 * U * x.abs(), "{what}: node {i} {y}");
        assert!(((y - x) + (s - t)).abs() <= 3e-30 * x.abs().max(1.0), "{what}: tail {i} {s:e} for {t:e}");
        // (5e-324: a subnormal weight)
        assert!(r.weights[i] == w || (r.weights[i] - w).abs() <= 5.0 * U * w + 5e-324, "{what}: weight {i} {:e} for {w:e}", r.weights[i]);
        assert!((r.log_weights[i] - l).abs() <= 4.0 * U * l.abs().max(1.0), "{what}: log weight {i} {} for {l}", r.log_weights[i]);
    }
}

#[test]
fn rule_gives_the_fixed_numbers() {
    for &(w, n, e, m, log_mass, out, rows) in NAMED {
        let r = rule(&w, n, e, m, &mut || false).unwrap();
        compare(&format!("{w:?} {n} {e:?} {m:?}"), &r, n, log_mass, out, rows);
    }
}

#[test]
fn rule_from_recurrence_gives_the_fixed_numbers() {
    for &(a, b, e, m, log_mass, out, rows) in GIVEN {
        let r = rule_from_recurrence(a, b, e, m, &mut || false).unwrap();
        compare(&format!("{a:?} {b:?} {e:?} {m:?}"), &r, a.len(), log_mass, out, rows);
    }
}

#[test]
fn coefficients_gives_the_fixed_numbers() {
    for (w, a, b, log_mass) in COEFFICIENTS {
        let (x, y, l) = coefficients(w, 5).unwrap();
        assert_eq!((&x[..], &y[1..]), (&a[..], &b[1..]), "{w:?}");
        assert!(y[0] == b[0] || (y[0] - b[0]).abs() <= 2.0 * U * b[0], "{w:?}: {}", y[0]);
        assert!((l - log_mass).abs() <= 2.0 * U * log_mass.abs(), "{w:?}: {l}");
    }
}

#[test]
fn limits_and_messages() {
    assert_eq!((MAX_N, MAX_PARAMETER, MAX_JACOBI), (1 << 30, 1e12, 1e10));
    assert!(rule(&Weight::Hermite { s: MAX_PARAMETER }, 2, Ends::Free, Mass::Unit, &mut || false).is_ok());
    for (e, text) in [
        (Error::TooFew, "too few nodes"),
        (Error::TooMany, "too many nodes"),
        (Error::Length, "a and b differ in length"),
        (Error::NotFinite(7), "an input isn't finite (index 7)"),
        (Error::NotPositive(7), "b[7] isn't positive"),
        (Error::Parameter, "a parameter of the weight is out of range"),
        (Error::EndPoint, "an end point is inside the support, or the end points aren't in order"),
        (Error::Range(7), "the coefficients span too wide a range (index 7)"),
        (Error::Coincide(7), "nodes at index 7 coincide in double precision"),
        (Error::NoConvergence, "no convergence"),
        (Error::Cancelled, "cancelled"),
    ] {
        assert_eq!(e.to_string(), text);
    }
}
