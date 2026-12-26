//! The real zeros of Ai, Ai', Bi, Bi', all negative, by their index, with Ai'(a_k), Ai(a'_k), Bi'(b_k), Bi(b'_k): SPEC.md, "Zeros".
use crate::db::{pow2, S};
use crate::fast::{self, Scale};
use crate::{round, slow, Error, Real, Status};
use sagebrush_ball::{Ball, CBall};

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum ZeroOf {
    Ai,
    AiPrime,
    Bi,
    BiPrime,
}

/// A zero x, and there the value that isn't zero: the derivative (`Ai`, `Bi`) or the function (`AiPrime`, `BiPrime`).
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Zero {
    pub x: Real,
    pub value: Real,
}

/// Largest index.
pub const MAX_INDEX: u64 = 1 << 39;

fn f64_of(s: S) -> f64 {
    s.m.m.hi * pow2(s.e)
}

/// The expansions DLMF 9.9.6-9.9.12 to t^-4: good to a few hundredths and better for each index but two, for which the first digits of
/// Tables 9.9.1 and 9.9.2 stand here. `zero` proves the result, wherever it starts.
fn guess(of: ZeroOf, k: u64) -> f64 {
    let c = match of {
        ZeroOf::Ai | ZeroOf::BiPrime => 0.25,
        _ => 0.75,
    };
    let t = 1.5 * std::f64::consts::PI * (k as f64 - c);
    let (a, b) = match of {
        ZeroOf::Ai | ZeroOf::Bi => (5.0 / 48.0, -5.0 / 36.0),
        _ => (-7.0 / 48.0, 35.0 / 288.0),
    };
    match (of, k) {
        (ZeroOf::AiPrime, 1) => -1.0188,
        (ZeroOf::Bi, 1) => -1.1737,
        _ => {
            let r = 1.0 / (t * t);
            -(t * t).cbrt() * (1.0 + r * (a + r * b))
        }
    }
}

/// The four functions at x: by balls where asked, which a second try does. It is needed for the largest indices, where the phase has so many
/// radians that the double path doesn't leave the 62 good bits that are wanted.
fn values(x: f64, balls: bool) -> [S; 4] {
    if balls {
        if let Some(v) = Ball::from_f64_exact(x).and_then(|b| slow::all(&CBall::real(b), 200, Scale::None)) {
            return v.map(|c| slow::to_s(&c.re));
        }
    }
    fast::real(S::f(x), Scale::None)
}

/// The k-th zero, k = 1, 2, ..., MAX_INDEX, counted from 0 to the left.
pub fn zero(of: ZeroOf, k: u64) -> Result<Zero, Error> {
    if !(1..=MAX_INDEX).contains(&k) {
        return Err(Error::Range);
    }
    let z = find(of, k, false);
    Ok(if z.x.status == Status::Uncertain || z.value.status == Status::Uncertain { find(of, k, true) } else { z })
}

/// What one step says.
enum Step {
    /// the zero and the other value there
    Done(S, S),
    /// not near enough: go on from here
    Next(f64),
    Lost,
}

/// Newton's step from x0 with f, f' there, for a zero of f (`simple`) or of f'. The proofs are in SPEC.md, "Zeros".
fn step(simple: bool, x: f64, f: S, d: S) -> Step {
    let (x0, one, size) = (S::f(x), S::f(1.0), x.abs());
    if simple {
        // r = f/f' has r' = 1 - x r^2 >= 1: the zero is within |r| of x0, and x0 - r is off by at most |r|^3 (|x0| + |r|)
        let r = f.div(d);
        let rf = f64_of(r).abs();
        if !(rf < 0.3) {
            return Step::Lost;
        }
        // (tested on the relative error: 2^-66)
        if !(rf * rf * rf * (1.0 + rf / size) < 1.3e-20) {
            return Step::Next(f64_of(x0.sub(r)));
        }
        let r2 = r.sqr();
        let root = x0.sub(r).widen(r2.mul(r).mul(S::f((size + rf) * (1.0 + 1e-9))));
        // f'^2 - x f^2 has the derivative -f^2
        return Step::Done(root, d.mul(one.sub(x0.mul(r2)).widen(r2.mul(r).mul(S::f(1.0 + 1e-9))).sqrt()));
    }
    // s = f'/f has s' = x - s^2 <= x: x0^2 - root^2 = 2 s + 2 int s^2, the integral at most |s|^3/|x| for the smaller |x|
    let s = d.div(f);
    let sf = f64_of(s).abs();
    if !(sf < 0.3 * size * size.min(1.0)) {
        return Step::Lost;
    }
    let q = x0.sqr().sub(s.shl(1));
    let move_ = sf / size;
    if !(sf * move_ * move_ / size < 5e-21 * size && move_ * move_ * move_ < 1e-20) {
        return Step::Next(-f64_of(q.sqrt()));
    }
    // |x| >= size/2 on the way there, which is at most 2 |s|/size long
    let root = q.widen(s.sqr().mul(s).mul(S::f(4.0 / size))).sqrt().neg();
    // the same identity: f(root)^2 = (f^2 - f'^2/x0)/(1 + e), |e| <= (2 move)^3 |x|/size
    Step::Done(root, f.mul(one.sub(s.sqr().div(x0)).widen(S::f(17.0 * move_ * move_ * move_)).sqrt()))
}

/// Newton's iteration and the proof of its result; NaN with `Uncertain` where that fails.
fn find(of: ZeroOf, k: u64, balls: bool) -> Zero {
    from(guess(of, k), of, k, balls)
}

/// The same from any x: a zero that isn't the k-th is no result.
fn from(mut x: f64, of: ZeroOf, k: u64, balls: bool) -> Zero {
    let nothing = Real { value: f64::NAN, err: f64::INFINITY, status: Status::Uncertain };
    let nothing = Zero { x: nothing, value: nothing };
    for _ in 0..12 {
        let v = values(x, balls);
        let (f, d) = if matches!(of, ZeroOf::Ai | ZeroOf::AiPrime) { (v[0], v[1]) } else { (v[2], v[3]) };
        match step(matches!(of, ZeroOf::Ai | ZeroOf::Bi), x, f, d) {
            Step::Lost => return nothing,
            Step::Next(y) => x = y,
            Step::Done(root, value) => {
                // the index: (2/3)|x|^(3/2) lies within 0.2 of pi (k - 1/4) (a_k, b'_k) or pi (k - 3/4) (a'_k, b_k), and these are pi apart
                let c = if matches!(of, ZeroOf::Ai | ZeroOf::BiPrime) { 0.25 } else { 0.75 };
                let t = f64_of(root).abs();
                let off = t * t.sqrt() * (2.0 / 3.0) - std::f64::consts::PI * (k as f64 - c);
                return if off.abs() < 0.2 { Zero { x: round(root), value: round(value) } } else { nothing };
            }
        }
    }
    nothing
}

/// The first n zeros. Before each one it asks `stop` (true: `Error::Stopped`) and the engine's stop flag.
pub fn zeros(of: ZeroOf, n: usize, stop: &dyn Fn() -> bool) -> Result<Vec<Zero>, Error> {
    let mut v = Vec::new();
    each(of, n, stop, |z| {
        if v.is_empty() {
            room(&mut v, n)?;
        }
        v.push(z);
        Ok(())
    })?;
    Ok(v)
}

/// Room for n entries, or `Error::Memory` (never an abort).
pub(crate) fn room<T>(v: &mut Vec<T>, n: usize) -> Result<(), Error> {
    v.try_reserve_exact(n).map_err(|_| Error::Memory)
}

/// The first n zeros in turn, each given to `take`; an error of `take` ends it.
pub(crate) fn each(of: ZeroOf, n: usize, stop: &dyn Fn() -> bool, mut take: impl FnMut(Zero) -> Result<(), Error>) -> Result<(), Error> {
    if n as u64 > MAX_INDEX {
        return Err(Error::Range);
    }
    for k in 1..=n as u64 {
        sagebrush_interrupt::check();
        if stop() {
            return Err(Error::Stopped);
        }
        take(zero(of, k)?)?;
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    /// More than the memory there is: an error, not an abort.
    #[test]
    fn no_room() {
        assert_eq!(room(&mut Vec::<Zero>::new(), usize::MAX / 64), Err(Error::Memory));
        assert_eq!(room(&mut Vec::<f64>::new(), 100), Ok(()));
    }

    /// Both ways to the values give the same zeros, and the second try is rare below 2^28.
    #[test]
    fn two_ways() {
        let mut second = 0;
        for of in [ZeroOf::Ai, ZeroOf::AiPrime, ZeroOf::Bi, ZeroOf::BiPrime] {
            for i in (0..600u64).step_by(4) {
                let k = if i < 300 { i + 1 } else { (1.0578f64.powi(i as i32 - 200)) as u64 };
                let (a, b) = (find(of, k, false), find(of, k, true));
                assert!(b.x.status == Status::Ok && b.value.status == Status::Ok, "{of:?} {k}: {b:?}");
                if a.x.status == Status::Ok && a.value.status == Status::Ok {
                    assert!(a.x.value == b.x.value && a.value.value == b.value.value, "{of:?} {k}: {a:?} {b:?}");
                } else {
                    second += (k < 1 << 28) as i32;
                }
            }
        }
        assert!(second < 6, "{second}");
    }

    /// From a start next to another zero the iteration ends there, and that isn't taken for the k-th.
    #[test]
    fn only_the_right_index() {
        for of in [ZeroOf::Ai, ZeroOf::AiPrime, ZeroOf::Bi, ZeroOf::BiPrime] {
            for k in [1, 2, 3, 50, 1 << 20] {
                for j in [k - 1, k, k + 1, k + 2] {
                    if j > 0 {
                        let z = from(guess(of, j), of, k, false);
                        assert_eq!(z.x.status == Status::Ok, j == k, "{of:?} {k} from {j}");
                    }
                }
            }
        }
    }

    /// The bound for Newton's error covers it: steps from up to 2e-7 beside the zero, against the result from the double next to it.
    #[test]
    fn step_errors() {
        let gap = |a: S, b: S| {
            let d = a.sub(b);
            (d.m.m.hi.abs() * pow2(d.e), d.m.r * pow2(d.e))
        };
        for (of, i) in [(ZeroOf::Ai, 0), (ZeroOf::AiPrime, 0), (ZeroOf::Bi, 2), (ZeroOf::BiPrime, 2)] {
            for k in [1, 2, 5, 40] {
                let x = zero(of, k).unwrap().x.value;
                let simple = matches!(of, ZeroOf::Ai | ZeroOf::Bi);
                let at = |x: f64| {
                    let v = values(x, true);
                    match step(simple, x, v[i], v[i + 1]) {
                        Step::Done(a, b) => Some((a, b)),
                        _ => None,
                    }
                };
                let (a, b) = at(x).unwrap();
                let mut seen = 0;
                for h in [2e-7, -2e-7, 1e-7, 3e-8, 1e-8] {
                    if let Some((c, d)) = at(x + h) {
                        // (without the allowance the radii are near 1e-30)
                        for (e, r) in [gap(a, c), gap(b, d)] {
                            assert!(e <= r, "{of:?} {k} {h}: {e} {r}");
                        }
                        seen += (gap(a, c).0 > 1e-28) as i32;
                    }
                }
                assert!(seen > 0, "{of:?} {k}");
            }
        }
    }
}
