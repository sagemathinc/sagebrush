//! Zeros of the event functions on one step.

/// Does going from `a` (not 0) to `b` cross or reach zero, in the wanted direction?
pub(crate) fn crosses(a: f64, b: f64, direction: i8) -> bool {
    let hit = (a < 0.0 && b >= 0.0) || (a > 0.0 && b <= 0.0);
    hit && (direction == 0 || (direction > 0) == (a < 0.0))
}

/// g has the sign `rising` says at a (negative if true) and the other sign, or 0, at b: the bracket is halved until it
/// is at most 4 eps max(|a|, |b|) wide (the tolerance is SciPy's, see PROVENANCE.md), and its far end returned. About 45
/// halvings in a usual step, about 2100 at most (a zero next to 0 in a step of 1e308: 2^1024 down to 2^-1074).
/// Ok(None): g gave NaN.
pub(crate) fn locate<X>(mut a: f64, mut b: f64, rising: bool, mut g: impl FnMut(f64) -> Result<f64, X>) -> Result<Option<f64>, X> {
    while b - a > 4.0 * f64::EPSILON * a.abs().max(b.abs()) {
        let x = a + 0.5 * (b - a);
        if !(x > a && x < b) {
            break;
        }
        let v = g(x)?;
        if v.is_nan() {
            return Ok(None);
        }
        if (rising && v < 0.0) || (!rising && v > 0.0) { a = x } else { b = x }
    }
    Ok(Some(b))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn brackets() {
        for (f, a, b, z) in [
            ((|x| x * x - 2.0) as fn(f64) -> f64, 0.0, 2.0, 2f64.sqrt()),
            (|x| (x - 1.0).powi(9), -5.0, 30.0, 1.0),
            (|x| if x < 0.3 { -1e-300 } else { 1e300 }, -1.0, 1.0, 0.3),
            (|x| 1.0 - x, 0.0, 1.0, 1.0),
        ] {
            let mut calls = 0;
            let r = locate(a, b, f(a) < 0.0, |x| { calls += 1; Ok::<f64, ()>(f(x)) }).unwrap().unwrap();
            assert!((r - z).abs() < 1e-14 && calls < 60, "{r} {z} {calls}");
            assert!(f(r) == 0.0 || (f(r) > 0.0) != (f(a) > 0.0));
        }
        assert_eq!(locate(0.0, 1.0, true, |_| Ok::<f64, ()>(f64::NAN)), Ok(None));
    }
}
