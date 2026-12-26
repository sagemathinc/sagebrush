//! A function integrated by a fixed rule.
use crate::dd::{exponent, ldexp, two_diff, two_sum, Dd};
use crate::{ask, clenshaw_curtis, fejer1, fejer2, filled, Error, Rule};

/// Between two questions to `cancel`
const CHUNK: usize = 4096;

#[derive(Clone, Copy, PartialEq, Debug)]
pub enum Family {
    ClenshawCurtis,
    Fejer1,
    Fejer2,
}
impl Family {
    /// The rule with n nodes on [-1, 1]
    pub fn rule(self, n: usize, cancel: &dyn Fn() -> bool) -> Result<Rule, Error> {
        match self {
            Family::ClenshawCurtis => clenshaw_curtis(n, cancel),
            Family::Fejer1 => fejer1(n, cancel),
            Family::Fejer2 => fejer2(n, cancel),
        }
    }
}

/// The limits over 2^k, about 1, and k
fn limits(a: f64, b: f64) -> Result<(f64, f64, i64), Error> {
    if !(a.is_finite() && b.is_finite()) {
        return Err(Error::NonFinite);
    }
    let big = a.abs().max(b.abs());
    let k = if big == 0.0 { 0 } else { exponent(big) as i64 };
    Ok((ldexp(a, -k), ldexp(b, -k), k))
}
/// The nodes x of a rule on [-1, 1], moved to [a, b]
pub fn points_on(x: &[f64], a: f64, b: f64, cancel: &dyn Fn() -> bool) -> Result<Vec<f64>, Error> {
    let (p, q, k) = limits(a, b)?;
    let mut t = filled(0.0, x.len())?;
    for (i, (t, &x)) in t.iter_mut().zip(x).enumerate() {
        if i % CHUNK == 0 {
            ask(cancel)?;
        }
        let v = two_diff(1.0, x).times(p) + two_sum(1.0, x).times(q);
        *t = ldexp(v.scale(0.5).hi, k).clamp(a.min(b), a.max(b));
    }
    Ok(t)
}
/// The integrals from a to b by the weights w of a rule on [-1, 1]; y: a value for each point, component after component
pub fn weighted(w: &[f64], y: &[f64], a: f64, b: f64, cancel: &dyn Fn() -> bool) -> Result<Vec<f64>, Error> {
    let (p, q, k) = limits(a, b)?;
    let n = w.len();
    if n == 0 {
        return Err(Error::Domain);
    }
    if y.len() % n != 0 {
        return Err(Error::Values);
    }
    let half = two_diff(q, p).scale(0.5);
    let mut out = filled(0.0, y.len() / n)?;
    for (o, y) in out.iter_mut().zip(y.chunks_exact(n)) {
        ask(cancel)?;
        let most = y.iter().fold(0.0, |m: f64, v| m.max(v.abs()));
        let fine = most.is_finite() && !y.iter().any(|v| v.is_nan());
        if !fine {
            // (the interval's length over 2^k: its sign counts, and it is 0 only for a = b)
            *o = half.hi * y.iter().zip(w).map(|(y, w)| w * y).sum::<f64>();
            continue;
        }
        let j = if most == 0.0 { 0 } else { exponent(most) as i64 };
        let mut s = Dd::of(0.0);
        for (i, (&y, &w)) in y.iter().zip(w).enumerate() {
            if i % CHUNK == 0 {
                ask(cancel)?;
            }
            s = s + Dd::of(ldexp(y, -j)).times(w);
        }
        *o = ldexp((s * half).hi, j + k);
    }
    Ok(out)
}

/// The integral of f from a to b by the rule with n nodes. f gets all points and returns their values, or for c components c times
/// as many, component after component; the result has c numbers. (`Family::rule`, `points_on` and `weighted`, for a caller that
/// keeps the rule, are its three steps.)
pub fn fixed_quad(f: &mut dyn FnMut(&[f64]) -> Vec<f64>, a: f64, b: f64, n: usize, family: Family, cancel: &dyn Fn() -> bool) -> Result<Vec<f64>, Error> {
    limits(a, b)?;
    let rule = family.rule(n, cancel)?;
    let y = f(&points_on(&rule.x, a, b, cancel)?);
    weighted(&rule.w, &y, a, b, cancel)
}
