use fresnel_check::*;

/// Counts for the first zeros: C has 1 zero at 0 and 8 for each number, S 3 and 8, C - iS 1 and 4. The square of half side
/// sqrt(4N - c + 2) holds the numbers 1 to N.
fn counts(kind: Kind, c: f64, at_zero: i64, each: i64) {
    for n in 0..=10 {
        assert_eq!(count_square(kind, (4.0 * n as f64 - c + 2.0f64).sqrt()), Some(at_zero + each * n), "{kind:?} {n}");
    }
}
#[test]
fn first_zeros_of_c() {
    counts(Kind::C, 1.0, 1, 8);
}
#[test]
fn first_zeros_of_s() {
    counts(Kind::S, 0.0, 3, 8);
}
#[test]
fn first_zeros_of_the_difference() {
    counts(Kind::Difference, 0.5, 1, 4);
}

#[test]
fn no_square() {
    for r in [0.0, -0.0, -1.0, f64::NAN, f64::INFINITY, f64::NEG_INFINITY] {
        assert_eq!(count_square(Kind::C, r), None, "{r}");
    }
}
