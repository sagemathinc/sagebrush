//! One dimension, one penalty for all pairs: the values of it at which pieces of the minimiser join.
use crate::line::exponent;
use crate::scale::{finite, quotient, whole, Step};
use crate::{admit, filled, room, Cancel, Clock, Error};
use std::cmp::Ordering;
use std::collections::BinaryHeap;

/// From the penalty num / den * 2^exponent on (that one included), until the next `Join`, the minimiser has `pieces` pieces.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Join {
    pub num: u128,
    pub den: u64,
    pub pieces: usize,
}

#[derive(Clone, Debug, PartialEq)]
pub struct Path {
    /// Pieces for a penalty of 0: the runs of equal samples.
    pub start: usize,
    /// In order of strictly growing penalty; the last has one piece.
    pub joins: Vec<Join>,
    /// For the pair k, k+1: the number of the `Join` from which on both have the same value, plus one; 0 for equal samples.
    pub joined: Vec<u32>,
    pub exponent: i32,
    /// No sample was rounded by more than this; 0 for `Step::Exact`. How far that moves the penalties is not known.
    pub rounded: f64,
}

impl Path {
    /// The penalty of join number i, correctly rounded: it can be slightly below the exact one.
    pub fn penalty(&self, i: usize) -> Option<f64> {
        self.joins.get(i).map(|j| quotient(i128::try_from(j.num).unwrap_or(i128::MAX), j.den, self.exponent))
    }
}

/// num / den, compared without rounding.
#[derive(Clone, Copy, Debug)]
struct Ratio(u128, u64);
impl Ratio {
    /// num * other.den in 192 bits
    fn cross(a: u128, b: u64) -> (u128, u64) {
        let low = (a as u64) as u128 * b as u128;
        let high = (a >> 64) * b as u128 + (low >> 64);
        (high, low as u64)
    }
    fn compare(self, o: Ratio) -> Ordering {
        Ratio::cross(self.0, o.1).cmp(&Ratio::cross(o.0, self.1))
    }
}

/// The pieces a..k and k..b meet at `at`.
#[derive(Clone, Copy)]
struct Meet {
    at: Ratio,
    a: u32,
    k: u32,
    b: u32,
}
impl Ord for Meet {
    // reversed: the heap gives the smallest first
    fn cmp(&self, o: &Meet) -> Ordering {
        o.at.compare(self.at).then(o.k.cmp(&self.k))
    }
}
impl PartialOrd for Meet {
    fn partial_cmp(&self, o: &Meet) -> Option<Ordering> {
        Some(self.cmp(o))
    }
}
impl PartialEq for Meet {
    fn eq(&self, o: &Meet) -> bool {
        self.cmp(o) == Ordering::Equal
    }
}
impl Eq for Meet {}

/// The most 64-bit words `path` takes for n samples, its answer included.
pub fn path_words(n: u64) -> u128 {
    let n = n as u128;
    // joins 4 and (32-bit) their numbers; sums 2; first sample of the piece before and after; the sign of a jump; the heap: 3 meetings
    // of 6 words
    4 * n + n.div_ceil(2) + 2 * (n + 1) + 2 * n.div_ceil(2) + n.div_ceil(8) + 18 * n
}

struct State {
    n: usize,
    r: Vec<i128>,
    next: Vec<u32>,
    prev: Vec<u32>,
    up: Vec<i8>,
}
impl State {
    /// Sum of the piece a..b, and what a unit of penalty adds to the sum of its values: +1 for each neighbour above, -1 below.
    fn piece(&self, a: usize, b: usize) -> (i128, i128) {
        let left = if a > 0 { -self.up[a] } else { 0 };
        let right = if b < self.n { self.up[b] } else { 0 };
        (self.r[b] - self.r[a], left as i128 + right as i128)
    }
    /// When the pieces beside the jump k meet, at a penalty of `now` or later.
    fn meet(&self, k: usize, now: Ratio) -> Option<Meet> {
        let (a, b) = (self.prev[k] as usize, self.next[k] as usize);
        let ((s, p), (t, q)) = (self.piece(a, k), self.piece(k, b));
        let (m, w, sign) = ((k - a) as i128, (b - k) as i128, self.up[k] as i128);
        // the jump times m w is gap - speed * penalty
        let (gap, speed) = (sign * (t * m - s * w), -sign * (q * m - p * w));
        // the lower piece never goes down and the upper one never up, so speed >= 0 (SPEC.md)
        let at = match speed {
            // already together, and it can't open again: join now
            0 if gap == 0 => now,
            0 => return None,
            _ => Ratio(gap.unsigned_abs(), speed as u64),
        };
        Some(Meet { at, a: a as u32, k: k as u32, b: b as u32 })
    }
}

/// Every penalty l at which the minimiser of 1/2 sum (y_k - x_k)^2 + l sum |x_{k+1} - x_k| loses pieces.
pub fn path(y: &[f64], step: Step, max_words: usize, cancel: Cancel) -> Result<Path, Error> {
    let n = y.len();
    admit(n as u128, path_words(n as u64), max_words)?;
    let mut clock = Clock::new(cancel);
    finite(y, false, &mut clock)?;
    let (exponent, rounded, _) = exponent(y, &[], step, &mut clock)?;
    let size = n as u128;
    let mut s = State { n, r: room(size + 1)?, next: filled(size, 0, cancel)?, prev: filled(size, 0, cancel)?, up: filled(size, 0, cancel)? };
    let mut joined = filled(size.saturating_sub(1), 0u32, cancel)?;
    let mut joins: Vec<Join> = room(size)?;
    let mut heap = BinaryHeap::new();
    heap.try_reserve_exact(3 * n).map_err(|_| Error::Memory)?;
    s.r.push(0);
    let (mut sum, mut last, mut pieces, mut before) = (0, 0usize, usize::from(n > 0), 0);
    for (k, x) in y.iter().enumerate() {
        clock.tick()?;
        let v = whole(*x, exponent).map_or(0, |v| v.0);
        sum += v;
        s.r.push(sum);
        if k > 0 && v != before {
            s.up[k] = if v > before { 1 } else { -1 };
            s.prev[k] = last as u32;
            s.next[last] = k as u32;
            last = k;
            pieces += 1;
        }
        before = v;
    }
    if n > 0 {
        s.next[last] = n as u32;
    }
    let start = pieces;
    let mut now = Ratio(0, 1);
    let mut k = if n > 0 { s.next[0] as usize } else { 0 };
    while k < n {
        clock.tick()?;
        heap.extend(s.meet(k, now));
        k = s.next[k] as usize;
    }
    while let Some(m) = heap.pop() {
        clock.tick()?;
        let (a, k, b) = (m.a as usize, m.k as usize, m.b as usize);
        // one of the two has grown since: a newer meeting is in the heap. No meeting is there twice
        if s.prev[k] != m.a || s.next[k] != m.b {
            continue;
        }
        s.next[a] = m.b;
        pieces -= 1;
        let new = joins.is_empty() || m.at.compare(now) != Ordering::Equal;
        now = m.at;
        if new {
            joins.push(Join { num: now.0, den: now.1, pieces });
        } else if let Some(j) = joins.last_mut() {
            j.pieces = pieces;
        }
        joined[k - 1] = joins.len() as u32;
        if b < n {
            s.prev[b] = m.a;
            heap.extend(s.meet(b, now));
        }
        if a > 0 {
            heap.extend(s.meet(a, now));
        }
    }
    Ok(Path { start, joins, joined, exponent, rounded })
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Products of 192 bits as two parts, from Python's integers, and two fractions that differ only in the part carried over.
    #[test]
    fn long_products() {
        assert_eq!(Ratio::cross((1 << 127) - 3, u64::MAX), (170141183460469231722463931679029329917, 3));
        assert_eq!(Ratio::cross(u64::MAX as u128, u64::MAX), (u64::MAX as u128 - 1, 1));
        // 2^64 / 3 is less than (2^64 - 1) / 2, by the high parts 2 and 2 with the carry, 2 and 0 without it
        assert_eq!(Ratio(1 << 64, 3).compare(Ratio(u64::MAX as u128, 2)), Ordering::Less);
        assert_eq!(Ratio(6 << 64, 9).compare(Ratio(2 << 64, 3)), Ordering::Equal);
    }
}
