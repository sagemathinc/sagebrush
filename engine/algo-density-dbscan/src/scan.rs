//! The two passes: core points, then the sequential scan of Ester et al. 1996, 4.1, where a claimed point leaves the index.
use crate::util::{filled, with_room, Ticker};
use crate::{Clustering, Error};

pub trait Index {
    /// The k-th query of the first pass: any order of the points that is good for the memory.
    fn order(&self, k: usize) -> usize {
        k
    }
    /// The number of points in the ball of `i`, or any number `>= stop` once that many are found.
    fn count(&mut self, i: usize, stop: usize, t: &mut Ticker) -> Result<usize, Error>;
    /// The sum of the weights in the ball of `i`, in any order (all partial sums are exact integers).
    fn total(&mut self, i: usize, w: &[f64], t: &mut Ticker) -> Result<f64, Error>;
    /// Appends the ball of `i` to `out`, in any order.
    fn ball(&mut self, i: usize, out: &mut Vec<u32>, t: &mut Ticker) -> Result<(), Error>;
    /// Appends the unclaimed points of the ball of `i` to `out`, and claims them.
    fn claim(&mut self, i: usize, out: &mut Vec<u32>, t: &mut Ticker) -> Result<(), Error>;
}

/// Every sum of a subset is an integer below 2^53 in size, so the order of adding doesn't matter.
pub fn integral(w: &[f64]) -> bool {
    let mut s = 0.0;
    for x in w {
        if x.fract() != 0.0 {
            return false;
        }
        s += x.abs();
        // `s` is exact while it is below 2^53. At 2^53 it is not known any more: 2^53 + 1 rounds to 2^53.
        if s >= 9007199254740992.0 {
            return false;
        }
    }
    true
}

/// Whether the sum of fewer than 2^33 finite numbers is >= 0, without rounding: each is added, as the integer number of
/// 2^-1074 that it is, to one integer of 68 digits of 32 bits.
fn not_negative(numbers: impl Iterator<Item = f64>) -> bool {
    let mut digits = [0i64; 68];
    let carry = |digits: &mut [i64; 68]| {
        for k in 0..67 {
            digits[k + 1] += digits[k] >> 32;
            digits[k] &= 0xffff_ffff;
        }
    };
    for (k, x) in numbers.enumerate() {
        // (a digit grows by less than 2^32 each time)
        if k % (1 << 30) == (1 << 30) - 1 {
            carry(&mut digits);
        }
        let (bits, exponent) = (x.to_bits(), (x.to_bits() >> 52 & 0x7ff) as usize);
        let mantissa = bits & ((1 << 52) - 1) | if exponent > 0 { 1 << 52 } else { 0 };
        let shift = exponent.max(1) - 1;
        let v = (mantissa as u128) << (shift % 32);
        for (d, part) in digits[shift / 32..].iter_mut().zip([v, v >> 32, v >> 64]) {
            let part = (part & 0xffff_ffff) as i64;
            *d += if x < 0.0 { -part } else { part };
        }
    }
    carry(&mut digits);
    digits[67] >= 0
}

pub fn run<I: Index>(index: &mut I, n: usize, min: usize, weights: Option<&[f64]>, t: &mut Ticker) -> Result<Clustering, Error> {
    let mut is_core = filled(n, false)?;
    let mut buf: Vec<u32> = with_room(n)?;
    let mut n_core = 0;
    let whole = weights.is_some_and(integral);
    for k in 0..n {
        t.tick(1)?;
        let i = index.order(k);
        let c = match weights {
            None => index.count(i, min, t)? >= min,
            Some(w) if whole => index.total(i, w, t)? >= min as f64,
            Some(w) => {
                buf.clear();
                index.ball(i, &mut buf, t)?;
                t.tick(buf.len())?;
                let (s, size) = buf.iter().fold((0.0, 0.0), |(s, a), &j| (s + w[j as usize], a + w[j as usize].abs()));
                // The rounded sum decides unless it is so near that its error could; both bounds are more than twice the true ones.
                let error = (buf.len() as f64 + 2.0) * f64::EPSILON * (size + min as f64);
                if (s - min as f64).abs() > error {
                    s > min as f64
                } else {
                    // (also if a sum above is infinite or NaN)
                    t.tick(buf.len())?;
                    not_negative(buf.iter().map(|&j| w[j as usize]).chain([-(min as f64)]))
                }
            }
        };
        is_core[i] = c;
        n_core += c as usize;
    }
    let mut labels = filled(n, -1i64)?;
    let mut clusters = 0;
    // `buf` is the stack: each point is claimed once, so it never holds more than n.
    buf.clear();
    for i in 0..n {
        if labels[i] >= 0 || !is_core[i] {
            continue;
        }
        let mut from = i;
        loop {
            t.tick(1)?;
            let old = buf.len();
            index.claim(from, &mut buf, t)?;
            let mut keep = old;
            for a in old..buf.len() {
                if (a - old) % 4096 == 4095 {
                    t.tick(4096)?;
                }
                let j = buf[a];
                labels[j as usize] = clusters;
                if is_core[j as usize] {
                    buf[keep] = j;
                    keep += 1;
                }
            }
            buf.truncate(keep);
            match buf.pop() {
                Some(j) => from = j as usize,
                None => break,
            }
        }
        clusters += 1;
    }
    let mut core = with_room(n_core)?;
    core.extend((0..n).filter(|&i| is_core[i]));
    Ok(Clustering { labels, core, n_clusters: clusters as usize })
}

#[cfg(test)]
mod tests {
    use super::not_negative;

    #[test]
    fn signs_of_exact_sums() {
        let (big, small) = (f64::MAX, f64::from_bits(1));
        for (sum, want) in [
            (vec![], true),
            (vec![0.0, -0.0], true),
            (vec![small], true),
            (vec![-small], false),
            (vec![big, big, big, -big, -big, -big], true),
            (vec![big, big, big, -big, -big, -big, -small], false),
            (vec![-big, small, big], true),
            (vec![-big, -big, -big], false),
            (vec![1.0, 1e-30, -1.0], true),
            (vec![1.0, -1e-30, -1.0], false),
            (vec![0.1; 10].into_iter().chain([-1.0]).collect(), true),
            // 0.7 is below 7/10
            (vec![0.7; 10].into_iter().chain([-7.0]).collect(), false),
            (vec![f64::MIN_POSITIVE, -f64::MIN_POSITIVE, -small], false),
        ] {
            assert_eq!(not_negative(sum.iter().copied()), want, "{sum:?}");
        }
    }
}
