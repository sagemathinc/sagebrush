//! The cancel clock, checked allocation, sorting, scaling, checks of the input, and double-double sums.
use crate::{Cancel, Error, WEIGHTS};
use std::cmp::Ordering;

/// Work is counted in elementary steps; the callback is asked after this many.
const POLL: usize = 1 << 20;
/// Loops are cut into pieces of this size, with a tick for each.
pub(crate) const PIECE: usize = 1 << 14;
/// Half the distance from 1 to the next double.
pub(crate) const U: f64 = f64::EPSILON / 2.0;

pub(crate) struct Clock<'c> {
    left: usize,
    cancel: Cancel<'c>,
}

impl<'c> Clock<'c> {
    pub fn new(cancel: Cancel<'c>) -> Self {
        Clock { left: 0, cancel }
    }
    pub fn tick(&mut self, work: usize) -> Result<(), Error> {
        if self.left > work {
            self.left -= work;
            return Ok(());
        }
        self.left = POLL;
        if (self.cancel)() { Err(Error::Cancelled) } else { Ok(()) }
    }
}

/// Every allocation of the crate is made here.
pub(crate) fn with_room<T>(n: usize) -> Result<Vec<T>, Error> {
    #[cfg(test)]
    crate::refusals::ask()?;
    let mut v = Vec::new();
    v.try_reserve_exact(n).map_err(|_| Error::OutOfMemory)?;
    Ok(v)
}

pub(crate) fn filled<T: Clone>(value: T, n: usize, clock: &mut Clock) -> Result<Vec<T>, Error> {
    let mut v = with_room(n)?;
    while v.len() < n {
        let to = n.min(v.len() + PIECE);
        clock.tick(4 * (to - v.len()))?;
        v.resize(to, value.clone());
    }
    Ok(v)
}

/// Bounds the number of rows, so that sums of ranks fit in 128 bits.
pub(crate) fn check_rows(n: u64) -> Result<(), Error> {
    match n {
        0 => Err(Error::BadShape),
        n if n >= 1 << 40 => Err(Error::TooLarge),
        _ => Ok(()),
    }
}

/// The labels of `n` rows with `classes` columns each.
pub(crate) fn check_labels(len: usize, classes: usize, labels: &[usize], limit: usize, clock: &mut Clock) -> Result<(), Error> {
    if classes == 0 || labels.is_empty() || labels.len().checked_mul(classes) != Some(len) {
        return Err(Error::BadShape);
    }
    for (i, piece) in labels.chunks(PIECE).enumerate() {
        clock.tick(piece.len())?;
        if let Some(j) = piece.iter().position(|&y| y >= limit) {
            return Err(Error::BadLabel { row: i * PIECE + j });
        }
    }
    Ok(())
}

/// One value per element, computed in pieces.
pub(crate) fn mapped<T>(n: usize, work: usize, clock: &mut Clock, mut f: impl FnMut(usize) -> Result<T, Error>) -> Result<Vec<T>, Error> {
    let mut v = with_room(n)?;
    for from in (0..n).step_by(PIECE) {
        let to = n.min(from + PIECE);
        clock.tick(work * (to - from))?;
        for i in from..to {
            v.push(f(i)?);
        }
    }
    Ok(v)
}

/// Sorts pieces, then merges them, so that no step is longer than a piece.
pub(crate) fn sort<T: Copy>(v: &mut Vec<T>, clock: &mut Clock, cmp: impl Fn(&T, &T) -> Ordering) -> Result<(), Error> {
    for piece in v.chunks_mut(PIECE) {
        clock.tick(32 * piece.len())?;
        piece.sort_unstable_by(&cmp);
    }
    let (n, mut run) = (v.len(), PIECE);
    if n <= run {
        return Ok(());
    }
    let mut to: Vec<T> = with_room(n)?;
    while run < n {
        to.clear();
        for pair in v.chunks(run.saturating_mul(2)) {
            let (mut a, mut b) = pair.split_at(run.min(pair.len()));
            while !a.is_empty() && !b.is_empty() {
                clock.tick(8 * PIECE)?;
                for _ in 0..PIECE {
                    let ([x, ..], [y, ..]) = (a, b) else { break };
                    if cmp(y, x).is_lt() {
                        to.push(*y);
                        b = &b[1..];
                    } else {
                        to.push(*x);
                        a = &a[1..];
                    }
                }
            }
            for piece in a.chunks(PIECE).chain(b.chunks(PIECE)) {
                clock.tick(2 * piece.len())?;
                to.extend_from_slice(piece);
            }
        }
        std::mem::swap(v, &mut to);
        run = run.saturating_mul(2);
    }
    Ok(())
}

pub(crate) fn all_finite(v: &[f64], clock: &mut Clock) -> Result<(), Error> {
    for piece in v.chunks(PIECE) {
        clock.tick(piece.len())?;
        if !piece.iter().all(|v| v.is_finite()) {
            return Err(Error::NotFinite);
        }
    }
    Ok(())
}

/// Checks the weights of `n` rows.
pub(crate) fn check_weights(n: usize, w: Option<&[f64]>, clock: &mut Clock) -> Result<(), Error> {
    let Some(w) = w else { return Ok(()) };
    if w.len() != n {
        return Err(Error::BadShape);
    }
    let mut positive = false;
    for piece in w.chunks(PIECE) {
        clock.tick(2 * piece.len())?;
        if !piece.iter().all(|&w| w == 0.0 || (WEIGHTS.0..=WEIGHTS.1).contains(&w)) {
            return Err(Error::BadWeight);
        }
        positive |= piece.iter().any(|&w| w > 0.0);
    }
    if positive { Ok(()) } else { Err(Error::BadWeight) }
}

/// The k with 2^k <= |v| < 2^(k+1); 0 for v = 0.
pub(crate) fn exponent(v: f64) -> i32 {
    let bits = |v: f64| (v.to_bits() >> 52 & 0x7ff) as i32;
    match bits(v) {
        0 if v == 0.0 => 0,
        0 => bits(v * 2f64.powi(64)) - 1023 - 64,
        e => e - 1023,
    }
}

/// v 2^k for |k| <= 1100, rounded once unless the result is subnormal.
pub(crate) fn scaled(v: f64, k: i32) -> f64 {
    let power = |k: i32| f64::from_bits(((1023 + k) as u64) << 52);
    let half = k / 2;
    v * power(half) * power(k - half)
}

/// (s, t) with s = a + b rounded and s + t = a + b exactly, for |a| >= |b| or a = 0. Algorithm 1 (Fast2Sum) of Joldes, Muller and Popescu, see PROVENANCE.md.
fn fast_two_sum(a: f64, b: f64) -> Two {
    let s = a + b;
    Two(s, b - (s - a))
}

/// The same for any a and b. Algorithm 2 (2Sum) there.
fn two_sum(a: f64, b: f64) -> Two {
    let s = a + b;
    let a1 = s - b;
    let b1 = s - a1;
    Two(s, (a - a1) + (b - b1))
}

/// The product and its rounding error, if nothing underflows. Algorithm 3 (Fast2Mult) there.
pub(crate) fn two_product(a: f64, b: f64) -> Two {
    let p = a * b;
    Two(p, a.mul_add(b, -p))
}

/// An unevaluated sum of two doubles.
#[derive(Clone, Copy, Default, Debug, PartialEq)]
pub(crate) struct Two(pub f64, pub f64);

impl Two {
    /// Algorithm 4 (DWPlusFP) there: relative error at most 2 * 2^-106 (Theorem 2.2).
    pub fn plus(self, y: f64) -> Two {
        let s = two_sum(self.0, y);
        fast_two_sum(s.0, self.1 + s.1)
    }
    /// Algorithm 6 (AccurateDWPlusDW) there: relative error at most 3 * 2^-106 + 13 * 2^-159 (Theorem 3.1).
    pub fn add(self, b: Two) -> Two {
        let s = two_sum(self.0, b.0);
        let t = two_sum(self.1, b.1);
        let v = fast_two_sum(s.0, s.1 + t.0);
        fast_two_sum(v.0, t.1 + v.1)
    }
    /// Algorithm 7 (DWTimesFP1) there: relative error at most 1.5 * 2^-106 + 4 * 2^-159 (Theorem 4.1).
    fn times(self, y: f64) -> Two {
        let c = two_product(self.0, y);
        let t = fast_two_sum(c.0, self.1 * y);
        fast_two_sum(t.0, t.1 + c.1)
    }
    pub fn value(self) -> f64 {
        self.0 + self.1
    }
    /// The high part of the quotient by a positive number. Algorithm 17 (DWDivDW2) there: relative error of both parts at most 15 * 2^-106 + 56 * 2^-159 (Theorem 7.1).
    pub fn over(self, d: Two) -> f64 {
        let q = self.0 / d.0;
        let r = d.times(q);
        let rest = (self.0 - r.0) + (self.1 - r.1);
        fast_two_sum(q, rest / d.0).0
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn exponents_and_scaling() {
        for (v, e) in [(1.0, 0), (1.999, 0), (-2.0, 1), (0.3, -2), (f64::MAX, 1023), (f64::MIN_POSITIVE, -1022), (5e-324, -1074), (0.0, 0)] {
            assert_eq!(exponent(v), e);
            assert_eq!(scaled(scaled(v, -e), e), v);
        }
    }

    #[test]
    fn rows_are_limited() {
        assert_eq!(check_rows(0), Err(Error::BadShape));
        assert_eq!(check_rows((1 << 40) - 1), Ok(()));
        assert_eq!(check_rows(1 << 40), Err(Error::TooLarge));
    }

    #[test]
    fn sorting_over_many_pieces() {
        let mut never = || false;
        let mut clock = Clock::new(&mut never);
        for n in [0, 1, PIECE - 1, PIECE, PIECE + 1, 2 * PIECE + 1, 5 * PIECE + 77] {
            let mut v: Vec<u64> = (0..n as u64).map(|i| i.wrapping_mul(0x9e3779b97f4a7c15) >> 50).collect();
            let mut want = v.clone();
            want.sort();
            sort(&mut v, &mut clock, |a, b| a.cmp(b)).unwrap();
            assert_eq!(v, want);
        }
    }

    #[test]
    fn memory_that_is_not_there_is_an_error() {
        // (black_box: an optimized build leaves out a request whose memory nobody uses, and then nothing refuses it)
        assert_eq!(std::hint::black_box(with_room::<u64>(usize::MAX / 16)).err(), Some(Error::OutOfMemory));
    }

    /// Sums and products against exact arithmetic, within the bounds of their theorems, also where the high parts cancel.
    #[test]
    fn errors_of_double_double_steps() {
        let mut s = 3u64;
        let mut random = |range: i32| {
            s = s.wrapping_mul(6364136223846793005).wrapping_add(1442695040888963407);
            let v = (s >> 11) as f64 / 2f64.powi(53) - 0.5;
            s = s.wrapping_mul(6364136223846793005).wrapping_add(1442695040888963407);
            v * 2f64.powi((s >> 33) as i32 % range)
        };
        // Whether r is the sum of the products, up to c 2^-106 of it.
        let near = |r: Two, terms: &[(f64, f64)], c: f64| {
            [1.0, -1.0].iter().all(|side| {
                let mut d = calibration_check::Exact::default();
                for &(a, b) in terms {
                    d.add(*side * a, b);
                }
                d.add(-side * r.0, 1.0);
                d.add(-side * r.1, 1.0);
                d.add(r.0.abs(), c * U * U);
                !d.negative()
            })
        };
        for i in 0..20000 {
            let a = two_sum(random(20), random(20) * U);
            let y = if i % 2 == 0 { random(20) } else { -a.0 * (1.0 + random(3) * 8.0 * U) };
            let b = two_sum(y, random(20) * U);
            assert!(near(a.plus(y), &[(a.0, 1.0), (a.1, 1.0), (y, 1.0)], 2.01), "{a:?} {y}");
            assert!(near(a.add(b), &[(a.0, 1.0), (a.1, 1.0), (b.0, 1.0), (b.1, 1.0)], 3.01), "{a:?} {b:?}");
            assert!(near(a.times(y), &[(a.0, y), (a.1, y)], 1.51), "{a:?} {y}");
        }
    }

    #[test]
    fn quotients_of_equal_values_are_exact() {
        for y in [0.1, 0.3, 1.7, -1.1] {
            for w in [3.0, 0.1, 1e-100, 7e99] {
                let (mut s, mut t) = (Two::default(), Two::default());
                for _ in 0..1000 {
                    s = s.add(two_product(y, w));
                    t = t.plus(w);
                    assert_eq!(s.over(t), y);
                }
            }
        }
    }
}
