//! Polynomials with coefficients of several words, for zeros that doubles can't tell apart (SPEC.md, section 6): fixed-point
//! numbers below 1, a sign and a size, whose errors are counted in units of the last place.

use crate::Error;

/// m * 2^e with the top bit of m set, or None for 0
fn parts(x: f64) -> Option<(u64, i64)> {
    let bits = x.abs().to_bits();
    let (e, m) = ((bits >> 52) as i64, bits & ((1 << 52) - 1));
    let (m, e) = if e == 0 { (m, -1074) } else { (m | 1 << 52, e - 1075) };
    (m != 0).then(|| (m << m.leading_zeros(), e - i64::from(m.leading_zeros())))
}

/// x * 2^e, without a detour over numbers that are too large or too small.
fn scaled(x: f64, e: i64) -> f64 {
    let half = (e / 2).clamp(-1000, 1000) as i32;
    x * 2f64.powi(half) * 2f64.powi((e - i64::from(half)).clamp(-1000, 1000) as i32)
}

/// a * m / 2^64, rounded down; `a` has the lowest word first.
fn times(a: &mut [u64], m: u64) {
    let mut carry = 0;
    for i in 0..a.len() {
        let p = u128::from(a[i]) * u128::from(m) + u128::from(carry);
        if i > 0 {
            a[i - 1] = p as u64;
        }
        carry = (p >> 64) as u64;
    }
    if let Some(top) = a.last_mut() {
        *top = carry;
    }
}

/// a / 2^by, rounded down.
fn right(a: &mut [u64], by: u64) {
    let n = a.len();
    let (words, bits) = ((by / 64).min(n as u64) as usize, by % 64);
    for i in 0..n {
        let at = |i: usize| a.get(i).copied().unwrap_or(0);
        a[i] = at(i + words) >> bits | if bits > 0 { at(i + words + 1) << (64 - bits) } else { 0 };
    }
}

fn left(a: &mut [u64], by: u32) {
    let (words, bits) = ((by / 64) as usize, by % 64);
    for i in (0..a.len()).rev() {
        let at = |back: usize| if i >= back { a[i - back] } else { 0 };
        a[i] = at(words) << bits | if bits > 0 { at(words + 1) >> (64 - bits) } else { 0 };
    }
}

fn leading_zeros(a: &[u64]) -> u32 {
    let empty = a.iter().rev().take_while(|w| **w == 0).count();
    empty as u32 * 64 + a.iter().rev().nth(empty).map_or(0, |w| w.leading_zeros())
}

/// (a, minus) += (b, other)
fn add(a: &mut [u64], minus: &mut bool, b: &[u64], other: bool) {
    let (mut carry, mut borrow) = (false, false);
    if *minus == other {
        for (a, b) in a.iter_mut().zip(b) {
            let (s, one) = a.overflowing_add(*b);
            let (s, two) = s.overflowing_add(u64::from(carry));
            (*a, carry) = (s, one || two);
        }
        return;
    }
    let less = a.iter().rev().cmp(b.iter().rev()).is_lt();
    for (a, b) in a.iter_mut().zip(b) {
        let (x, y) = if less { (*b, *a) } else { (*a, *b) };
        let (s, one) = x.overflowing_sub(y);
        let (s, two) = s.overflowing_sub(u64::from(borrow));
        (*a, borrow) = (s, one || two);
    }
    *minus ^= less;
}

/// sum_j a_j u^j * 2^`unit`, where a_j is `size[j]` (`words` words) with the sign `minus[j]`. The sum of all |a_j| is below 1.
#[derive(Clone)]
pub(crate) struct Fixed {
    words: usize,
    size: Vec<u64>,
    minus: Vec<bool>,
    unit: i64,
    /// The errors of the coefficients are at most `error` * 2^`grown` units of the last place.
    error: f64,
    grown: i64,
}

impl Fixed {
    /// From c[j] h^j, the lowest power first, with y taken from the first.
    pub(crate) fn new(c: &[f64], h: f64, y: f64, words: usize) -> Result<Fixed, Error> {
        let Some((h, step)) = parts(h) else { return Err(Error::Overflow) };
        // h^j is `power` * 2^at, with the top bit set; after j steps its error is below 2j units, as each loses 1 and shifts by 1 at most
        let mut power = vec![0u64; words];
        power[words - 1] = 1 << 63;
        let mut at = 1i64;
        // (the lengths of the terms, y first: |term| < 2^length)
        let mut terms: Vec<(usize, Vec<u64>, bool, i64)> = Vec::new();
        for (j, &c) in [y].iter().chain(c).enumerate() {
            if j > 1 {
                times(&mut power, h);
                let up = leading_zeros(&power);
                left(&mut power, up);
                at += step + 64 - i64::from(up);
            }
            if let Some((m, e)) = parts(c) {
                let mut term = power.clone();
                times(&mut term, m);
                terms.push((j.saturating_sub(1), term, (c < 0.0) != (j == 0), at + e + 64));
            }
        }
        let n = c.len();
        let unit = terms.iter().map(|t| t.3).max().unwrap_or(0) + i64::from((n + 1).ilog2()) + 1;
        let mut size = Vec::new();
        size.try_reserve_exact(n.saturating_mul(words)).map_err(|_| Error::TooLarge)?;
        size.resize(n * words, 0);
        let mut minus = vec![false; n];
        for (j, mut term, sign, length) in terms {
            right(&mut term, (unit - length) as u64);
            add(&mut size[j * words..][..words], &mut minus[j], &term, sign);
        }
        Ok(Fixed { words, size, minus, unit, error: 2.0 * n as f64 + 4.0, grown: 0 })
    }

    pub(crate) fn len(&self) -> usize {
        self.minus.len()
    }

    pub(crate) fn words(&self) -> usize {
        self.words
    }

    /// 2^unit, or the largest double
    pub(crate) fn size(&self) -> f64 {
        scaled(1.0, self.unit).min(f64::MAX)
    }

    /// The polynomial with its coefficients in the other order: u^degree p(1/u), and the degree is that of the highest one that isn't 0.
    pub(crate) fn reversed(&self, len: usize) -> Fixed {
        let mut r = self.clone();
        r.minus.truncate(len);
        r.minus.reverse();
        r.size.clear();
        for a in self.size.chunks_exact(self.words).take(len).rev() {
            r.size.extend_from_slice(a);
        }
        r
    }

    /// The sum at |u| <= 1 and a bound for its error.
    pub(crate) fn value(&self, u: f64) -> (f64, f64) {
        let Some((m, e)) = parts(u) else {
            let first = self.double(&self.size[..self.words.min(self.size.len())]);
            return (if self.minus.first() == Some(&true) { -first } else { first }, self.bound(1.0));
        };
        let (mut v, mut minus) = (vec![0u64; self.words], false);
        for (a, &sign) in self.size.chunks_exact(self.words).zip(&self.minus).rev() {
            // (u = m 2^e, and e >= -63 only for |u| = 1)
            if e <= -64 {
                times(&mut v, m);
                right(&mut v, (-64 - e) as u64);
            }
            minus ^= u < 0.0;
            add(&mut v, &mut minus, a, sign);
        }
        let v = self.double(&v);
        // (1 + |u| + u^2 + ..., and a unit lost with each step)
        (if minus { -v } else { v }, self.bound(1.0 / (1.0 - u.abs()).max(1.0 / (self.len() + 1) as f64)))
    }

    fn bound(&self, sum: f64) -> f64 {
        scaled((self.error + 2.0) * sum * 1.01, self.unit + self.grown - 64 * self.words as i64)
    }

    /// A number of this length as a double.
    fn double(&self, a: &[u64]) -> f64 {
        let Some(top) = a.iter().rposition(|w| *w != 0) else { return 0.0 };
        let two = a[top] as f64 * 2f64.powi(64) + if top > 0 { a[top - 1] as f64 } else { 0.0 };
        scaled(two, self.unit + 64 * (top as i64 - 1 - self.words as i64))
    }

    /// The derivative, without coefficients that are 0 at its high end, divided by the second number (a power of 2: the
    /// derivatives of high order would be too large for a double).
    pub(crate) fn derivative(&self) -> Result<(Fixed, f64), Error> {
        let w = self.words;
        let mut size = Vec::new();
        size.try_reserve_exact(self.size.len()).map_err(|_| Error::TooLarge)?;
        size.extend_from_slice(self.size.get(w..).unwrap_or(&[]));
        let mut minus = self.minus.get(1..).unwrap_or(&[]).to_vec();
        // (times j / 2^most: the sum of the sizes stays below 1; then as far up as there is room)
        let most = self.len().next_power_of_two().ilog2().max(1);
        for (j, a) in size.chunks_exact_mut(w).enumerate() {
            times(a, ((j + 1) as u64) << (64 - most));
        }
        let used = size.chunks_exact(w).rposition(|a| a.iter().any(|x| *x != 0)).map_or(0, |i| i + 1);
        size.truncate(used * w);
        minus.truncate(used);
        let room = size.chunks_exact(w).map(leading_zeros).min().unwrap_or(0);
        let up = room.saturating_sub(most + 1);
        size.chunks_exact_mut(w).for_each(|a| left(a, up));
        let by = scaled(1.0, self.unit + i64::from(most) - i64::from(up));
        Ok((Fixed { words: w, size, minus, unit: 0, error: self.error + 1.0, grown: self.grown + i64::from(up) }, by))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn values_and_derivatives_are_those_of_whole_numbers() {
        // 3 - 5u + 7u^3 in u = x/2, minus 1, at multiples of 1/8 and with three lengths
        for words in [1, 2, 5] {
            let p = Fixed::new(&[3.0, -10.0, 0.0, 56.0, 0.0], 0.5, 1.0, words).unwrap();
            let (d, by) = p.derivative().unwrap();
            assert_eq!((p.len(), d.len()), (5, 3));
            for i in -8..=8 {
                let u = f64::from(i) / 8.0;
                for ((v, bound), want) in [(p.value(u), 2.0 - 5.0 * u + 7.0 * u.powi(3)), (d.value(u), (-5.0 + 21.0 * u * u) / by)] {
                    assert!((v - want).abs() <= bound + 1e-15 * want.abs() && bound < if words > 1 { 1e-30 } else { 1e-14 }, "{words} {u} {v} {want} {bound}");
                }
            }
        }
        // sizes at the ends of the range, and numbers without all their digits
        for c in [f64::MAX / 4.0, 1.0, f64::MIN_POSITIVE, f64::from_bits(3)] {
            let p = Fixed::new(&[c, -c], 1.0, 0.0, 2).unwrap();
            assert_eq!((p.value(0.0).0, p.value(1.0).0, p.value(-1.0).0), (c, 0.0, 2.0 * c));
        }
        assert_eq!(Fixed::new(&[0.0, 0.0], 1.0, 0.0, 2).unwrap().derivative().unwrap().0.len(), 0);
    }

    #[test]
    fn carries_go_through_full_words() {
        const M: u64 = u64::MAX;
        let sum = |a: [u64; 3], minus: bool, b: [u64; 3], other: bool| {
            let (mut a, mut minus) = (a, minus);
            add(&mut a, &mut minus, &b, other);
            (a, minus)
        };
        assert_eq!(sum([M, 5, 0], false, [1, M - 5, 0], false), ([0, 0, 1], false));
        assert_eq!(sum([M, M, 1], true, [M, M, 1], true), ([M - 1, M, 3], true));
        assert_eq!(sum([0, 0, 1], false, [1, 0, 0], true), ([M, M, 0], false));
        assert_eq!(sum([1, 0, 0], false, [0, 0, 1], true), ([M, M, 0], true));
    }

    #[test]
    fn bounds_hold_for_all_derivatives() {
        // coefficients of a sine that cancel, of both signs, and all equal ones, whose sum is as large as it can be; also in the other order
        let mut sine = vec![0.0; 100];
        let mut term = 1.0;
        for (j, c) in sine.iter_mut().enumerate().skip(1) {
            term *= 40.0 / j as f64;
            *c = [0.3, 1.0, 0.0, -1.0][j % 4] * term;
        }
        for c in [sine, vec![1.0; 8], vec![-1.0; 65]] {
            let of = |words, back: bool| {
                let p = Fixed::new(&c, 1.0, 0.0, words).unwrap();
                if back { p.reversed(c.len()) } else { p }
            };
            let (mut a, mut b) = (of(1, false), of(20, false));
            while a.len() > 0 {
                let ((v, e), (w, _)) = (a.value(0.7), b.value(0.7));
                assert!((v - w).abs() <= e, "{} {v} {w} {e}", a.len());
                (a, b) = (a.derivative().unwrap().0, b.derivative().unwrap().0);
            }
            for back in [false, true] {
                let (mut a, mut b, mut by) = (of(4, back), of(20, back), 1.0);
                while a.len() > 0 {
                    for i in -10..=10 {
                        let u = f64::from(i) / 10.0;
                        let ((v, e), (w, f)) = (a.value(u), b.value(u));
                        // (the numbers printed are doubles)
                        assert!((v - w).abs() <= e + f + 1e-15 * w.abs() && e < 1e-20 * a.size() && f < 1e-200, "{} {u} {v} {w} {e} {f}", a.len());
                        if a.len() == 1 {
                            assert!(c.len() == 100 || e < 1e-60 * v.abs(), "{v} {e}");
                        }
                        if c.len() == 8 && u == 1.0 && a.len() == 7 {
                            assert_eq!((v * by, w * by), (28.0, 28.0));
                        }
                    }
                    let ((c, p), (d, q)) = (a.derivative().unwrap(), b.derivative().unwrap());
                    assert_eq!(p, q);
                    (a, b, by) = (c, d, p);
                }
            }
        }
        let r = Fixed::new(&[3.0, -2.0, -1.0, 0.0], 1.0, 0.0, 2).unwrap().reversed(3);
        assert_eq!((r.len(), r.value(0.5).0), (3, -1.0 - 2.0 * 0.5 + 3.0 * 0.25));
    }
}
