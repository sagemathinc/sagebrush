//! The exact sign of `sum (x_k-y_k)^2 - eps^2` and of `sum |x_k-y_k| - eps` for f64 numbers.

/// A two's complement integer in units of 2^-2148, the square of the smallest f64. A sum of `d` squares of differences is below
/// `2^2050 d`, so for `d < 2^64` it needs less than 2148 + 2050 + 64 + 1 = 4263 of the 4480 bits.
struct Acc([u64; 70]);

fn parts(x: f64) -> (bool, u64, u32) {
    let b = x.to_bits();
    let e = (b >> 52) as u32 & 0x7ff;
    let m = b & ((1 << 52) - 1);
    // x = m * 2^(e - 1074)
    if e == 0 {
        (x < 0.0, m, 0)
    } else {
        (x < 0.0, m | 1 << 52, e - 1)
    }
}

impl Acc {
    /// Adds `a * b * 2^twice`, or takes it away.
    fn add(&mut self, a: f64, b: f64, twice: u32, minus: bool) {
        let ((sa, ma, ea), (sb, mb, eb)) = (parts(a), parts(b));
        let m = ma as u128 * mb as u128;
        if m == 0 {
            return;
        }
        let shift = ea + eb + twice;
        let (word, bit) = ((shift / 64) as usize, shift % 64);
        let low = m << bit;
        let high = if bit == 0 { 0 } else { (m >> (128 - bit)) as u64 };
        let limbs = [low as u64, (low >> 64) as u64, high];
        let minus = minus ^ sa ^ sb;
        let mut carry = false;
        for (k, w) in self.0[word..].iter_mut().enumerate() {
            let v = limbs.get(k).copied().unwrap_or(0);
            if k >= 3 && !carry {
                break;
            }
            let (x, o1) = if minus { w.overflowing_sub(v) } else { w.overflowing_add(v) };
            let (x, o2) = if minus { x.overflowing_sub(carry as u64) } else { x.overflowing_add(carry as u64) };
            *w = x;
            carry = o1 | o2;
        }
    }
    fn at_most_zero(&self) -> bool {
        self.0[69] >> 63 == 1 || self.0.iter().all(|&w| w == 0)
    }
}

/// `sum (x_k-y_k)^2 <= eps^2`.
pub fn squares_within(x: &[f64], y: &[f64], eps: f64) -> bool {
    if let Some(r) = squares_without_error(x, y, eps) {
        return r;
    }
    let mut s = Acc([0; 70]);
    s.add(eps, eps, 0, true);
    for (&a, &b) in x.iter().zip(y) {
        s.add(a, a, 0, false);
        s.add(b, b, 0, false);
        s.add(a, b, 1, true);
    }
    s.at_most_zero()
}

/// `sum |x_k-y_k| <= eps`.
pub fn gaps_within(x: &[f64], y: &[f64], eps: f64) -> bool {
    let mut s = Acc([0; 70]);
    s.add(eps, 1.0, 0, true);
    for (&a, &b) in x.iter().zip(y) {
        s.add(a.max(b), 1.0, 0, false);
        s.add(a.min(b), 1.0, 0, true);
    }
    s.at_most_zero()
}

/// Ogita, Rump, Oishi (2005), Algorithm 3.1 (TwoSum, by Knuth): `a + b = x + y` exactly, `x = fl(a + b)`.
fn two_sum(a: f64, b: f64) -> (f64, f64) {
    let x = a + b;
    let z = x - a;
    (x, (a - (x - z)) + (b - z))
}

/// Ogita, Rump, Oishi (2005), Algorithm 3.2 (Split, by Dekker), with the factor 2^27 + 1.
fn split(a: f64) -> (f64, f64) {
    let c = 134217729.0 * a;
    let x = c - (c - a);
    (x, a - x)
}

/// Ogita, Rump, Oishi (2005), Algorithm 3.3 (TwoProduct, by Veltkamp) for equal factors: `a^2 = x + y` exactly, `x = fl(a^2)`.
/// For `2^-450 <= |a| < 2^450`: nothing overflows, and all products are multiples of 2^-1004, so nothing underflows.
fn square(a: f64) -> (f64, f64) {
    let x = a * a;
    let (a1, a2) = split(a);
    (x, a2 * a2 - (((x - a1 * a1) - a2 * a1) - a1 * a2))
}

/// The answer when f64 makes no rounding error on the left, as for integers and short binary fractions; otherwise None.
fn squares_without_error(x: &[f64], y: &[f64], eps: f64) -> Option<bool> {
    let range = crate::metric::two_pow(-450)..crate::metric::two_pow(450);
    if !range.contains(&eps) {
        return None;
    }
    let mut s = 0.0;
    for (&a, &b) in x.iter().zip(y) {
        let (h, l) = two_sum(a, -b);
        if h == 0.0 && l == 0.0 {
            continue;
        }
        if l != 0.0 || !range.contains(&h.abs()) {
            return None;
        }
        let (p, e) = square(h);
        let (q, f) = two_sum(s, p);
        if e != 0.0 || f != 0.0 {
            return None;
        }
        s = q;
    }
    // eps^2 = t + e with t its nearest f64, and s is a f64: s < t gives s <= eps^2, s > t gives s > eps^2.
    let (t, e) = square(eps);
    Some(s < t || (s == t && e >= 0.0))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn ties_and_neighbours_of_ties() {
        assert!(squares_within(&[3.0, 4.0], &[0.0, 0.0], 5.0));
        assert!(!squares_within(&[3.0, 4.0], &[0.0, 0.0], 5.0f64.next_down()));
        // 0.6^2 + 0.8^2 > 1 for the f64 numbers, though the rounded sum is 1.
        assert_eq!(0.6 * 0.6 + 0.8 * 0.8, 1.0);
        assert!(!squares_within(&[0.6, 0.8], &[0.0, 0.0], 1.0));
        let tiny = f64::from_bits(1);
        assert!(squares_within(&[tiny], &[0.0], tiny));
        assert!(!squares_within(&[tiny, tiny], &[0.0, 0.0], tiny));
        // The difference 1 + 2^-60 rounds to 1.
        assert!(!squares_within(&[1.0], &[-(2f64.powi(-60))], 1.0));
        // Both squares are exact, their sum 1 + 2^-60 rounds to 1.
        assert!(!squares_within(&[1.0, 2f64.powi(-30)], &[0.0, 0.0], 1.0));
        assert!(squares_within(&[f64::MAX], &[0.0], f64::MAX));
        assert!(!squares_within(&[f64::MAX, tiny], &[0.0, 0.0], f64::MAX));
        assert!(!squares_within(&[f64::MAX, f64::MAX], &[-f64::MAX, -f64::MAX], f64::MAX));
        assert!(gaps_within(&[1e300, 0.0], &[1e300, -1.0], 1.0));
        assert!(!gaps_within(&[1e300, tiny], &[1e300, -1.0], 1.0));
        assert!(!gaps_within(&[f64::MAX], &[-tiny], f64::MAX));
    }

    /// The rounding error of a square, from rational arithmetic (Python's fractions). A factor other than 2^27 + 1 in `split` gets it wrong.
    #[test]
    fn rounding_errors_exactly() {
        assert_eq!(square(1.5692035049097488), (2.46239963982104, -1.1776532411160846e-16));
        assert_eq!(square(1.4722456450377102), (2.167507239332503, 4.1038520453057306e-17));
        assert_eq!(two_sum(1.0, 2f64.powi(-60)), (1.0, 2f64.powi(-60)));
        assert_eq!(two_sum(2f64.powi(-60), 1.0), (1.0, 2f64.powi(-60)));
        // A normal and a subnormal number: 2^-1022 + 2 * 2^-1074 against 2^-1022 + 2^-1074, and with 2^-1074 a tie.
        let (one, tiny) = (f64::MIN_POSITIVE, f64::from_bits(1));
        for (y, near) in [(-2.0 * tiny, false), (-tiny, true)] {
            assert_eq!(gaps_within(&[one], &[y], one + tiny), near);
            assert_eq!(squares_within(&[one], &[y], one + tiny), near);
        }
        // (2^-540)^2 is no f64, but the point is outside.
        assert!(!squares_within(&[2f64.powi(-530), 2f64.powi(-540)], &[0.0, 0.0], 2f64.powi(-530)));
    }

    #[test]
    fn both_ways_agree() {
        let mut r = 1u64;
        let mut next = || {
            r = r.wrapping_mul(6364136223846793005).wrapping_add(1442695040888963407);
            (r >> 40) as f64
        };
        let mut seen = [0; 2];
        for _ in 0..20000 {
            let v: Vec<f64> = (0..5).map(|_| (next() % 13.0 - 6.0) * 0.25).collect();
            if let Some(a) = squares_without_error(&v[..2], &v[2..4], v[4].abs()) {
                let mut s = Acc([0; 70]);
                s.add(v[4], v[4], 0, true);
                for k in 0..2 {
                    s.add(v[k], v[k], 0, false);
                    s.add(v[k + 2], v[k + 2], 0, false);
                    s.add(v[k], v[k + 2], 1, true);
                }
                assert_eq!(a, s.at_most_zero(), "{v:?}");
                seen[a as usize] += 1;
            }
        }
        assert!(seen[0] > 1000 && seen[1] > 1000);
    }
}
