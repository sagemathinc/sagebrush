//! Independent checks of an integral or a sum: nothing here comes from the pack's src/. True values are balls (the engine's `ball`
//! crate): closed forms, or enclosures made here for convex functions, with proofs. SPEC.md, "The check".
use sagebrush_ball::Ball;

/// Bits of all balls.
pub const PREC: u64 = 200;

/// What the pack says.
#[derive(Clone, Copy, Debug)]
pub struct Claim {
    pub value: f64,
    pub error: f64,
    /// atol and rtol, if the status is `Converged`
    pub converged: Option<(f64, f64)>,
}

fn exact(x: f64, what: &str) -> Result<Ball, String> {
    Ball::from_f64_exact(x).ok_or_else(|| format!("{what} is {x}"))
}

/// a <= b for sure
fn at_most(a: &Ball, b: &Ball) -> bool {
    !b.sub(a, PREC).is_negative() && b.sub(a, PREC).add(&Ball::one().mul_2exp(-1100), PREC).is_positive()
}

/// Is the claim right, given a ball with the true value? The true error may be `slack` times the estimate (it is an estimate, no bound) and one unit
/// in the last place more; and `Converged` must go with the tolerance. A ball with a radius above `wide` times its middle is refused: it could not tell.
pub fn against(c: &Claim, truth: &Ball, slack: f64, wide: f64) -> Result<(), String> {
    let (value, error) = (exact(c.value, "the value")?, exact(c.error, "the error")?);
    if c.error < 0.0 {
        return Err("a negative error".into());
    }
    if let Some((atol, rtol)) = c.converged {
        if !(atol >= 0.0 && atol.is_finite() && rtol >= 0.0 && rtol.is_finite()) {
            return Err("tolerances that are none".into());
        }
        let goal = (rtol * c.value.abs()).max(atol);
        if !(c.error <= goal * (1.0 + 1e-12)) {
            return Err(format!("converged with the error {:e}, allowed {goal:e}", c.error));
        }
    }
    if !truth.is_finite() {
        return Err("no true value".into());
    }
    if !(truth.rad_f64_approx() <= wide * truth.to_f64_approx().abs()) {
        return Err(format!("the true value is known to {:e} only", truth.rad_f64_approx()));
    }
    let off = Ball::exact(value.sub(truth, PREC).abs().lower().0, value.sub(truth, PREC).abs().lower().1);
    let room = error.mul(&exact(slack, "slack")?, PREC).add(&truth.abs().mul_2exp(-52), PREC);
    if at_most(&off, &room) { Ok(()) } else { Err(format!("off by {:e} at least, claimed {:e}", off.to_f64_approx(), c.error)) }
}

/// The terms f(k) of the balls given, three or more, must be positive, fall, and be convex as far as these can tell.
fn convex(f: &[Ball]) -> Result<(), String> {
    if f.len() < 3 {
        return Err("fewer than three terms".into());
    }
    for w in f.windows(3) {
        if !w[2].is_positive() || w[1].sub(&w[0], PREC).is_positive() || w[0].add(&w[2], PREC).sub(&w[1].mul_2exp(1), PREC).is_negative() {
            return Err("the terms are not positive, falling and convex".into());
        }
    }
    Ok(())
}

fn hull(a: &Ball, b: &Ball) -> Ball {
    Ball::hull(a, b)
}

/// f(0) + f(1) + ... for a positive, falling, convex f on x >= n - 1/2, n = f.len() - 1. `rest(j)` is the integral of f from j/2 on.
///
/// **That `rest` is the integral of this f is for the caller to know:** a wrong one is refused only if the lower bound comes out above the upper one.
///
/// By Hermite and Hadamard's inequality for a convex f: f(k) <= integral over k - 1/2 .. k + 1/2, and integral over k .. k + 1 <= (f(k) + f(k + 1))/2.
/// Summed over k >= n: rest(2n) + f(n)/2 <= f(n) + f(n + 1) + ... <= rest(2n - 1).
pub fn sum(f: &[Ball], rest: &dyn Fn(u64) -> Option<Ball>) -> Result<Ball, String> {
    convex(f)?;
    let n = f.len() as u64 - 1;
    let head = f[..n as usize].iter().fold(Ball::zero(), |s, v| s.add(v, PREC));
    let none = || "no integral".to_string();
    let low = rest(2 * n).ok_or_else(none)?.add(&f[n as usize].mul_2exp(-1), PREC);
    let high = rest(2 * n - 1).ok_or_else(none)?;
    if !at_most(&low, &high) {
        return Err("the integral does not go with the terms".into());
    }
    Ok(head.add(&hull(&low, &high), PREC))
}

/// f(0) - f(1) + f(2) - ... for a positive, falling, convex f with limit 0; n = f.len() - 2 terms are added.
///
/// **That the limit is 0 is for the caller to know:** no finite number of terms can show it, and for 1 + 1/k, whose series diverges, this returns a ball.
///
/// The rest is half of f(n) + (f(n) - f(n + 1)) - (f(n + 1) - f(n + 2)) + ..., where the differences fall and alternate in sign: it lies between f(n)/2
/// and f(n)/2 + (f(n) - f(n + 1))/2.
pub fn alternating_sum(f: &[Ball]) -> Result<Ball, String> {
    convex(f)?;
    let n = f.len() - 2;
    let signed = |k: usize, v: &Ball| if k % 2 == 0 { v.clone() } else { v.neg() };
    let head = f[..n].iter().enumerate().fold(Ball::zero(), |s, (k, v)| s.add(&signed(k, v), PREC));
    let low = f[n].mul_2exp(-1);
    let high = low.add(&f[n].sub(&f[n + 1], PREC).mul_2exp(-1), PREC);
    Ok(head.add(&signed(n, &hull(&low, &high)), PREC))
}

/// The integral of a convex f from a to b, by n panels: the midpoint rule is below it and the trapezoidal rule above.
pub fn convex_integral(f: &dyn Fn(&Ball) -> Option<Ball>, a: f64, b: f64, n: i64) -> Result<Ball, String> {
    if !(1..=1 << 24).contains(&n) {
        return Err("from 1 to 2^24 panels".into());
    }
    let (a, b) = (exact(a, "a")?, exact(b, "b")?);
    let h = b.sub(&a, PREC).div_i64(n, PREC);
    // at a + j h/2
    let at = |j: i64| f(&a.add(&h.mul_i64(j, PREC).mul_2exp(-1), PREC)).ok_or_else(|| "f fails".to_string());
    let (mut low, mut high) = (Ball::zero(), at(0)?.add(&at(2 * n)?, PREC).mul_2exp(-1));
    for j in 0..n {
        low = low.add(&at(2 * j + 1)?, PREC);
        if j > 0 {
            high = high.add(&at(2 * j)?, PREC);
        }
    }
    let (low, high) = (low.mul(&h, PREC), high.mul(&h, PREC));
    if !at_most(&low, &high) {
        return Err("f is not convex".into());
    }
    Ok(hull(&low, &high))
}
