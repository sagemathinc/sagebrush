//! Selection of several order statistics at once, and a sort that can be cancelled.

use crate::{ask, filled, room, Cancel, Error, NanPolicy, BLOCK};

/// Segments up to this length go to the standard library in one call.
const SMALL: usize = 1 << 20;
/// Partitions of one element's segments with a pivot from a sample.  After
/// that the pivot is a median of medians, which always cuts off 1/16 or more.
const ROUNDS: u32 = 40;
/// The length of the pieces whose medians are taken then.
const PIECE: usize = 1 << 10;

/// An integer with the order of the f64 (-0.0 taken as 0.0).
pub(crate) fn key(x: f64) -> i64 {
    let b = (x + 0.0).to_bits() as i64;
    b ^ ((b >> 63) as u64 >> 1) as i64
}

pub(crate) fn unkey(k: i64) -> f64 {
    f64::from_bits((k ^ ((k >> 63) as u64 >> 1) as i64) as u64)
}

/// The keys of the data without NaN, and the number of NaN.
pub(crate) fn keys(x: &[f64], nan: NanPolicy, cancel: Cancel) -> Result<(Vec<i64>, usize), Error> {
    crate::check_len(x.len())?;
    ask(cancel)?;
    let mut out = room(x.len())?;
    for (b, part) in x.chunks(BLOCK).enumerate() {
        ask(cancel)?;
        if part.iter().any(|v| v.is_nan()) {
            if nan == NanPolicy::Error {
                let i = part.iter().position(|v| v.is_nan()).unwrap_or(0);
                return Err(Error::NanInData(b * BLOCK + i));
            }
            out.extend(part.iter().filter(|v| !v.is_nan()).map(|&v| key(v)));
        } else {
            out.extend(part.iter().map(|&v| key(v)));
        }
    }
    let dropped = x.len() - out.len();
    Ok((out, dropped))
}

/// Moves the elements with `small(v)` to the front (Lomuto); returns their number.
fn partition(a: &mut [i64], small: impl Fn(i64) -> bool, cancel: Cancel) -> Result<usize, Error> {
    let mut j = 0;
    let mut i = 0;
    while i < a.len() {
        ask(cancel)?;
        let end = (i + BLOCK).min(a.len());
        while i < end {
            let v = a[i];
            a[i] = a[j];
            a[j] = v;
            j += small(v) as usize;
            i += 1;
        }
    }
    Ok(j)
}

/// The pivot: the order statistic of a sample that matches rank `want`.
fn sampled(seg: &[i64], want: usize) -> Result<i64, Error> {
    let step = seg.len() / 1023;
    let mut sample: Vec<i64> = room(seg.len().div_ceil(step))?;
    sample.extend(seg.iter().step_by(step));
    sample.sort_unstable();
    let at = (want as u128 * sample.len() as u128 / seg.len() as u128) as usize;
    // (not among the first or last: a wanted rank near an end would else be peeled off in thin slices)
    let margin = sample.len() / 64;
    Ok(sample[at.clamp(margin, sample.len() - 1 - margin)])
}

/// The median of the medians of pieces.  At least a quarter of the segment is
/// not above it and at least a quarter not below it, up to one piece.
fn median_of_medians(seg: &mut [i64], cancel: Cancel) -> Result<i64, Error> {
    let mut medians: Vec<i64> = room(seg.len().div_ceil(PIECE))?;
    for part in seg.chunks_mut(BLOCK) {
        ask(cancel)?;
        medians.extend(part.chunks_mut(PIECE).map(|c| *c.select_nth_unstable(c.len() / 2).1));
    }
    let mid = medians.len() / 2;
    select_from(&mut medians, &[mid], ROUNDS, cancel)?;
    Ok(medians[mid])
}

/// Puts, for every r in `ranks` (not decreasing, 0-based, below a.len()), the
/// element of rank r at a[r].
pub(crate) fn select(a: &mut [i64], ranks: &[usize], cancel: Cancel) -> Result<(), Error> {
    select_from(a, ranks, 0, cancel)
}

fn select_from(a: &mut [i64], ranks: &[usize], round: u32, cancel: Cancel) -> Result<(), Error> {
    // (segment lo..hi of a, ranks rl..rh inside it, partitions so far)
    let mut stack = room(1)?;
    stack.push((0usize, a.len(), 0usize, ranks.len(), round));
    while let Some((lo, hi, rl, rh, round)) = stack.pop() {
        if rl >= rh || hi - lo < 2 {
            continue;
        }
        ask(cancel)?;
        stack.try_reserve(2).map_err(|_| Error::OutOfMemory)?;
        let mid = rl + (rh - rl) / 2;
        let want = ranks[mid] - lo;
        let seg = &mut a[lo..hi];
        if seg.len() <= SMALL {
            seg.select_nth_unstable(want);
            // (a rank wanted twice is done with)
            let r1 = rl + ranks[rl..rh].partition_point(|&r| r < lo + want);
            let r2 = rl + ranks[rl..rh].partition_point(|&r| r <= lo + want);
            stack.push((lo, lo + want, rl, r1, round));
            stack.push((lo + want + 1, hi, r2, rh, round));
            continue;
        }
        let pivot = if round < ROUNDS { sampled(seg, want)? } else { median_of_medians(seg, cancel)? };
        let below = partition(seg, |v| v < pivot, cancel)?;
        // with few below, the pivot's own copies are split off too (all of them equal, for instance)
        let upto = if below < seg.len() / 16 { below + partition(&mut seg[below..], |v| v <= pivot, cancel)? } else { below };
        // lo..below | below..upto (equal to the pivot) | upto..hi
        let r1 = rl + ranks[rl..rh].partition_point(|&r| r < lo + below);
        let r2 = rl + ranks[rl..rh].partition_point(|&r| r < lo + upto);
        stack.push((lo, lo + below, rl, r1, round + 1));
        stack.push((lo + upto, hi, r2, rh, round + 1));
    }
    Ok(())
}

/// Sorts, with a question to `cancel` at least once per 2^20 elements.
pub(crate) fn sort<T: Copy + Ord + Default>(a: &mut Vec<T>, cancel: Cancel) -> Result<(), Error> {
    for part in a.chunks_mut(SMALL) {
        ask(cancel)?;
        part.sort_unstable();
    }
    let n = a.len();
    if n <= SMALL {
        return Ok(());
    }
    let mut b = filled(n, T::default(), cancel)?;
    let mut width = SMALL;
    while width < n {
        for (src, dst) in a.chunks(2 * width).zip(b.chunks_mut(2 * width)) {
            let (l, r) = src.split_at(width.min(src.len()));
            let (mut i, mut j) = (0, 0);
            for out in dst.chunks_mut(BLOCK) {
                ask(cancel)?;
                for o in out {
                    let left = j >= r.len() || (i < l.len() && l[i] <= r[j]);
                    *o = if left { l[i] } else { r[j] };
                    i += left as usize;
                    j += !left as usize;
                }
            }
        }
        std::mem::swap(a, &mut b);
        width *= 2;
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::cell::Cell;

    fn never() -> bool {
        false
    }

    /// Test data only: a multiplicative scrambling of 0..n.
    fn data(n: usize, modulus: u64) -> Vec<i64> {
        (0..n as u64).map(|i| (i.wrapping_mul(0x9E37_79B9_7F4A_7C15) >> 20) % modulus) .map(|v| v as i64 - 1000).collect()
    }

    #[test]
    fn keys_keep_the_order() {
        let v = [f64::NEG_INFINITY, -1.0, -f64::from_bits(1), 0.0, f64::from_bits(1), 2.0, f64::INFINITY];
        assert!(v.windows(2).all(|w| key(w[0]) < key(w[1])));
        assert!(v.iter().all(|&x| unkey(key(x)) == x));
        assert_eq!(key(-0.0), key(0.0));
    }

    #[test]
    fn large_selection_and_sort_agree_with_the_standard_sort() {
        let n = 2_500_000;
        for modulus in [1, 2, 1 << 40] {
            let v = data(n, modulus);
            let mut s = v.clone();
            s.sort_unstable();
            let ranks = [0, 0, 1, n / 10, n / 10, n / 2, n / 2 + 1, n - 1];
            let mut a = v.clone();
            assert_eq!(select(&mut a, &ranks, &never), Ok(()));
            assert!(ranks.iter().all(|&r| a[r] == s[r]));
            // the same with medians of medians only, and a question for every 2^16 elements
            let asked = Cell::new(0);
            let count = || {
                asked.set(asked.get() + 1);
                false
            };
            a.copy_from_slice(&v);
            assert_eq!(select_from(&mut a, &ranks, ROUNDS, &count), Ok(()));
            assert!(ranks.iter().all(|&r| a[r] == s[r]));
            assert!(asked.get() >= 2 * n / BLOCK);
            let mut b = v;
            assert_eq!(sort(&mut b, &never), Ok(()));
            assert!(b == s);
        }
    }

    #[test]
    fn median_of_medians_is_near_the_middle() {
        // in order, small values in the middle, and scrambled
        let n = 1 << 18;
        let turned = |by: i64| (0..n as i64).map(|i| (i + by) % n as i64).collect();
        for v in [turned(0), turned(5 * n as i64 / 8), data(n, 1 << 40)] {
            let m = median_of_medians(&mut v.clone(), &never).unwrap();
            let below = v.iter().filter(|&&u| u < m).count();
            assert!((n / 4..3 * n / 4).contains(&below), "{below}");
        }
    }

    #[test]
    fn both_stop_in_the_middle() {
        let asked = Cell::new(0);
        let later = || {
            asked.set(asked.get() + 1);
            asked.get() > 5
        };
        let mut v = data(2_500_000, 1 << 40);
        assert_eq!(select(&mut v, &[1_000_000], &later), Err(Error::Cancelled));
        asked.set(0);
        assert_eq!(sort(&mut v, &later), Err(Error::Cancelled));
    }
}
