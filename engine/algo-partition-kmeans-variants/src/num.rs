//! Compensated sums, powers of two, the cancel meter, checked allocation. From the author's pack al.l-kmeans.
use crate::Error;

/// TwoSum (Knuth; Ogita, Rump and Oishi, Algorithm 3.1): (rounded sum, exact error).
#[inline(always)]
pub fn two_sum(a: f64, b: f64) -> (f64, f64) {
    let s = a + b;
    let z = s - a;
    (s, (a - (s - z)) + (b - z))
}

/// TwoProduct (Dekker, Veltkamp; Ogita, Rump and Oishi, Algorithms 3.2 and 3.3): (rounded product, exact error), barring over- and underflow.
#[inline(always)]
pub fn two_product(a: f64, b: f64) -> (f64, f64) {
    let split = |x: f64| {
        let c = 134_217_729.0 * x;
        let h = c - (c - x);
        (h, x - h)
    };
    let p = a * b;
    let ((ah, al), (bh, bl)) = (split(a), split(b));
    (p, al * bl - (((p - ah * bh) - al * bh) - ah * bl))
}

/// Sum2 and Dot2 (Ogita, Rump and Oishi, Algorithms 4.1 and 5.3), the last addition left to `value`: a sum and the sum of its errors.
#[derive(Clone, Copy, Default)]
pub struct Sum {
    hi: f64,
    lo: f64,
}

impl Sum {
    #[inline(always)]
    pub fn add(&mut self, x: f64) {
        let (h, e) = two_sum(self.hi, x);
        self.hi = h;
        self.lo += e;
    }
    #[inline(always)]
    pub fn add_product(&mut self, a: f64, b: f64) {
        let (p, r) = two_product(a, b);
        let (h, q) = two_sum(self.hi, p);
        self.hi = h;
        self.lo += q + r;
    }
    /// The product a b as a sum of one term.
    pub fn product(a: f64, b: f64) -> Self {
        let (hi, lo) = two_product(a, b);
        Sum { hi, lo }
    }
    pub fn add_sum(&mut self, o: Sum) {
        self.add(o.hi);
        self.lo += o.lo;
    }
    #[inline(always)]
    pub fn value(self) -> f64 {
        self.hi + self.lo
    }
    /// self / w, corrected once by the residual, so that in every test a mean of equal numbers was that number.
    pub fn over(self, w: Sum) -> f64 {
        let q = self.value() / w.value();
        let (p, e) = two_product(q, w.hi);
        let r = ((self.hi - p) - e) + (self.lo - q * w.lo);
        q + r / w.value()
    }
}

/// The e with |x| in [2^e, 2^(e+1)); x finite and not 0.
pub fn exponent(x: f64) -> i32 {
    let e = |x: f64| (x.to_bits() >> 52 & 0x7ff) as i32 - 1023;
    if x.abs() < f64::MIN_POSITIVE { e(x * 2f64.powi(64)) - 64 } else { e(x) }
}

/// x * 2^e, rounded once.
pub fn scaled(x: f64, e: i32) -> f64 {
    if x == 0.0 || !x.is_finite() {
        return x;
    }
    let power = |e: i32| f64::from_bits(((e + 1023) as u64) << 52); // -1022 <= e <= 1023
    // x = m 2^q with 1 <= |m| < 2
    let q = exponent(x);
    let m = if q < -1000 { x * power(200) * power(-(q + 200)) } else { x * power(-(q / 2)) * power(-(q - q / 2)) };
    match q + e {
        t if t > 1023 => f64::INFINITY.copysign(x),
        t if t >= -1022 => m * power(t),
        t if t >= -1080 => m * power(t + 100) * power(-100),
        _ => 0.0f64.copysign(x),
    }
}

/// Polls `cancel` after every 2^16 units of work.
pub struct Meter<'a> {
    cancel: &'a mut dyn FnMut() -> bool,
    done: usize,
}

impl<'a> Meter<'a> {
    pub fn new(cancel: &'a mut dyn FnMut() -> bool) -> Result<Self, Error> {
        if cancel() {
            return Err(Error::Cancelled);
        }
        Ok(Meter { cancel, done: 0 })
    }
    // (in the innermost loops: always inlined, and the question itself never)
    #[inline(always)]
    pub fn add(&mut self, work: usize) -> Result<(), Error> {
        self.done = self.done.saturating_add(work);
        if self.done >= 1 << 16 { self.ask() } else { Ok(()) }
    }
    #[cold]
    #[inline(never)]
    fn ask(&mut self) -> Result<(), Error> {
        self.done = 0;
        if (self.cancel)() { Err(Error::Cancelled) } else { Ok(()) }
    }
}

/// Long passes over an array report to the meter after so many entries.
pub const PIECE: usize = 1 << 16;

/// Goes over the d columns of a row, all at once if there are few, and otherwise piece by piece with a poll after each.
#[inline(always)]
pub fn by_piece(d: usize, meter: &mut Meter, mut f: impl FnMut(std::ops::Range<usize>)) -> Result<(), Error> {
    if d <= PIECE {
        f(0..d);
        return Ok(());
    }
    for from in (0..d).step_by(PIECE) {
        let to = d.min(from + PIECE);
        f(from..to);
        meter.add(to - from)?;
    }
    Ok(())
}

/// Adds w times the row to the sums, column by column.
#[inline(always)]
pub fn add_row(sums: &mut [Sum], row: &[f64], w: f64, meter: &mut Meter) -> Result<(), Error> {
    by_piece(row.len(), meter, |r| sums[r.clone()].iter_mut().zip(&row[r]).for_each(|(s, x)| s.add_product(*x, w)))
}

/// `to.copy_from_slice(from)` for slices of equal length, polling.
pub fn copy<T: Copy>(to: &mut [T], from: &[T], meter: &mut Meter) -> Result<(), Error> {
    for (a, b) in to.chunks_mut(PIECE).zip(from.chunks(PIECE)) {
        a.copy_from_slice(b);
        meter.add(a.len())?;
    }
    Ok(())
}

/// `vec![x; n]` that reports a refused allocation, and polls while a long one is filled.
pub fn filled<T: Clone>(x: T, n: usize, meter: &mut Meter) -> Result<Vec<T>, Error> {
    let mut v = Vec::new();
    v.try_reserve_exact(n).map_err(|_| Error::OutOfMemory)?;
    while v.len() < n {
        let to = n.min(v.len() + (1 << 20));
        meter.add(to - v.len())?;
        v.resize(to, x.clone());
    }
    Ok(v)
}

#[cfg(test)]
mod tests {
    use super::*;

    /// The product of two whole numbers of 53 bits, exactly.
    #[test]
    fn products_are_exact() {
        let mut z = 9u64;
        for _ in 0..1000 {
            let mut next = || {
                z = z.wrapping_mul(6364136223846793005).wrapping_add(1442695040888963407);
                (z >> 11) | 1 << 52 | 1
            };
            let (a, b) = (next(), next());
            let (p, e) = two_product(a as f64, b as f64);
            assert_eq!(p as i128 + e as i128, a as i128 * b as i128);
        }
    }

    /// 1 + 2^-60 twice, less 2.
    #[test]
    fn sums_keep_their_errors() {
        let mut s = Sum::default();
        s.add(1.0);
        s.add(2f64.powi(-60));
        s.add_sum(s);
        s.add(-2.0);
        assert_eq!(s.value(), 2f64.powi(-59));
    }
}
