//! Clenshaw-Curtis and Fejer rules: Waldvogel's sums (BIT 46, 2006, (2.3), (2.4)) as discrete Fourier transforms in double-word
//! arithmetic.
use crate::dd::{cos_sin_pi, two_prod, Dd, Word, V4};
use crate::{ask, filled, Error, Rule};

const CHUNK: usize = 1024;

#[derive(Clone, Copy)]
struct Cx<T = f64> {
    re: Dd<T>,
    im: Dd<T>,
}
impl<T: Word> Cx<T> {
    #[inline(always)]
    fn times(self, o: Self) -> Self {
        Cx { re: self.re * o.re - self.im * o.im, im: self.re * o.im + self.im * o.re }
    }
    #[inline(always)]
    fn conj(self) -> Self {
        let m = T::all(-1.0);
        Cx { re: self.re, im: Dd { hi: self.im.hi * m, lo: self.im.lo * m } }
    }
    #[inline(always)]
    fn plus(self, o: Self) -> Self {
        Cx { re: self.re + o.re, im: self.im + o.im }
    }
    #[inline(always)]
    fn minus(self, o: Self) -> Self {
        Cx { re: self.re - o.re, im: self.im - o.im }
    }
}
/// A complex vector, its four words apart
struct Vector([Vec<f64>; 4]);
impl Vector {
    fn new(n: usize) -> Result<Vector, Error> {
        Ok(Vector([filled(0.0, n)?, filled(0.0, n)?, filled(0.0, n)?, filled(0.0, n)?]))
    }
    #[inline(always)]
    fn get(&self, i: usize) -> Cx {
        let v = &self.0;
        Cx { re: Dd { hi: v[0][i], lo: v[1][i] }, im: Dd { hi: v[2][i], lo: v[3][i] } }
    }
    #[inline(always)]
    fn set(&mut self, i: usize, x: Cx) {
        self.0[0][i] = x.re.hi;
        self.0[1][i] = x.re.lo;
        self.0[2][i] = x.im.hi;
        self.0[3][i] = x.im.lo;
    }
    #[inline(always)]
    fn get4(&self, i: usize) -> Cx<V4> {
        let l = |k: usize| V4(self.0[k][i..i + 4].try_into().unwrap_or([0.0; 4]));
        Cx { re: Dd { hi: l(0), lo: l(1) }, im: Dd { hi: l(2), lo: l(3) } }
    }
    #[inline(always)]
    fn set4(&mut self, i: usize, x: Cx<V4>) {
        self.0[0][i..i + 4].copy_from_slice(&x.re.hi.0);
        self.0[1][i..i + 4].copy_from_slice(&x.re.lo.0);
        self.0[2][i..i + 4].copy_from_slice(&x.im.hi.0);
        self.0[3][i..i + 4].copy_from_slice(&x.im.lo.0);
    }
}

/// e^(pi i j/q) for any j < 2q, from two short tables
struct Roots {
    mask: u64,
    bits: u32,
    fine: Vec<Cx>,
    coarse: Vec<Cx>,
}
impl Roots {
    fn new(q: u64) -> Roots {
        let bits = (64 - (2 * q).leading_zeros()).div_ceil(2);
        let one = |j: u64| {
            let (re, im) = cos_sin_pi(j, q);
            Cx { re, im }
        };
        let fine = (0..1u64 << bits).map(one).collect();
        let coarse = (0..=(2 * q) >> bits).map(|j| one(j << bits)).collect();
        Roots { mask: (1 << bits) - 1, bits, fine, coarse }
    }
    fn at(&self, j: u64) -> Cx {
        self.coarse[(j >> self.bits) as usize].times(self.fine[(j & self.mask) as usize])
    }
}

/// Transforms of length n, a power of 2, with e^(+2 pi i jk/n)
struct Radix2 {
    n: usize,
    /// for each half length h = 1, 2, 4, .., n/2 at h - 1 + j: e^(pi i j/h)
    w: Vector,
}
impl Radix2 {
    fn new(n: usize, cancel: &dyn Fn() -> bool) -> Result<Radix2, Error> {
        let mut w = Vector::new(n)?;
        let top = n / 2;
        let roots = Roots::new(top.max(1) as u64);
        for j in 0..top {
            if j % CHUNK == 0 {
                ask(cancel)?;
            }
            w.set(top - 1 + j, roots.at(j as u64));
        }
        let mut h = top / 2;
        while h > 0 {
            for j in 0..h {
                let x = w.get(2 * h - 1 + 2 * j);
                w.set(h - 1 + j, x);
            }
            ask(cancel)?;
            h /= 2;
        }
        Ok(Radix2 { n, w })
    }
    /// Butterflies of one half length over the whole vector
    #[inline(always)]
    fn stage(&self, a: &mut Vector, h: usize, cancel: &dyn Fn() -> bool, four: impl Fn(Cx<V4>, Cx<V4>, Cx<V4>) -> (Cx<V4>, Cx<V4>), one: impl Fn(Cx, Cx, Cx) -> (Cx, Cx)) -> Result<(), Error> {
        let mut since = 0;
        for start in (0..self.n).step_by(2 * h) {
            let mut j = 0;
            while j < h {
                if since >= CHUNK {
                    ask(cancel)?;
                    since = 0;
                }
                let end = (j + CHUNK).min(h);
                since += end - j;
                if h >= 4 {
                    while j < end {
                        let (u, v) = four(a.get4(start + j), a.get4(start + h + j), self.w.get4(h - 1 + j));
                        a.set4(start + j, u);
                        a.set4(start + h + j, v);
                        j += 4;
                    }
                } else {
                    while j < end {
                        let (u, v) = one(a.get(start + j), a.get(start + h + j), self.w.get(h - 1 + j));
                        a.set(start + j, u);
                        a.set(start + h + j, v);
                        j += 1;
                    }
                }
            }
        }
        Ok(())
    }
    /// sum a_j e^(2 pi i jk/n), at the place of k with its bits reversed
    fn forward(&self, a: &mut Vector, cancel: &dyn Fn() -> bool) -> Result<(), Error> {
        let mut h = self.n / 2;
        while h > 0 {
            self.stage(a, h, cancel, |u, v, w| (u.plus(v), u.minus(v).times(w)), |u, v, w| (u.plus(v), u.minus(v).times(w)))?;
            h /= 2;
        }
        Ok(())
    }
    /// The inverse of `forward`, times n
    fn back(&self, a: &mut Vector, cancel: &dyn Fn() -> bool) -> Result<(), Error> {
        let mut h = 1;
        while h < self.n {
            self.stage(
                a,
                h,
                cancel,
                |u, v, w| {
                    let v = v.times(w.conj());
                    (u.plus(v), u.minus(v))
                },
                |u, v, w| {
                    let v = v.times(w.conj());
                    (u.plus(v), u.minus(v))
                },
            )?;
            h *= 2;
        }
        Ok(())
    }
}

/// The real parts of sum_j v_j e^(2 pi i jk/n) for k < count, n = the length of v
fn transform(v: Vector, n: usize, count: usize, cancel: &dyn Fn() -> bool) -> Result<Vec<Dd>, Error> {
    let mut out = filled(Dd::of(0.0), count)?;
    if n == 1 {
        out.fill(v.get(0).re);
        return Ok(out);
    }
    if n.is_power_of_two() {
        let mut a = v;
        Radix2::new(n, cancel)?.forward(&mut a, cancel)?;
        let bits = n.trailing_zeros();
        for (k, o) in out.iter_mut().enumerate() {
            *o = a.get(k.reverse_bits() >> (usize::BITS - bits)).re;
        }
        return Ok(out);
    }
    // Bluestein: jk = (j^2 + k^2 - (k - j)^2)/2, a convolution with c_j = e^(pi i j^2/n)
    let len = (2 * n - 1).next_power_of_two();
    let fft = Radix2::new(len, cancel)?;
    let roots = Roots::new(n as u64);
    let mut chirp = Vector::new(n)?;
    let (mut a, mut b) = (Vector::new(len)?, Vector::new(len)?);
    for j in 0..n {
        if j % CHUNK == 0 {
            ask(cancel)?;
        }
        let c = roots.at((j as u64 * j as u64) % (2 * n as u64));
        chirp.set(j, c);
        a.set(j, v.get(j).times(c));
        b.set(j, c.conj());
        if j > 0 {
            b.set(len - j, c.conj());
        }
    }
    drop(v);
    fft.forward(&mut a, cancel)?;
    fft.forward(&mut b, cancel)?;
    for i in 0..len {
        if i % CHUNK == 0 {
            ask(cancel)?;
        }
        let x = a.get(i).times(b.get(i));
        a.set(i, x);
    }
    drop(b);
    fft.back(&mut a, cancel)?;
    for (k, o) in out.iter_mut().enumerate() {
        if k % CHUNK == 0 {
            ask(cancel)?;
        }
        *o = a.get(k).times(chirp.get(k)).re.scale(1.0 / len as f64);
    }
    Ok(out)
}

/// -1/(4j^2 - 1). (In 64 bits: usize is too short on 32-bit machines from j = 32768 on. j is a u32 so that a test on any machine
/// notices a product in short integers.)
fn term(j: u32) -> Dd {
    let j = u64::from(j);
    Dd::of(-1.0).over((4 * j * j - 1) as f64)
}
/// The even sequence 1, term(1), term(2), .. with `last` at p = floor(n/2) (and at n - p)
fn even(n: usize, last: Dd, cancel: &dyn Fn() -> bool) -> Result<Vector, Error> {
    let mut v = Vector::new(n)?;
    let p = n / 2;
    v.set(0, Cx { re: Dd::of(1.0), im: Dd::of(0.0) });
    for j in 1..=p {
        if j % CHUNK == 0 {
            ask(cancel)?;
        }
        let x = Cx { re: if j < p { term(j as u32) } else { last }, im: Dd::of(0.0) };
        v.set(j, x);
        v.set(n - j, x);
    }
    Ok(v)
}
/// The rule with m nodes whose first half (the nodes near 1 first) has the nodes cos(pi p/q), (p, q) = angle(k), and the weights
/// values[k] times factor(k)/n
fn assemble(m: usize, n: usize, values: &[Dd], factor: impl Fn(usize) -> f64, angle: impl Fn(usize) -> (u64, u64), cancel: &dyn Fn() -> bool) -> Result<Rule, Error> {
    let (mut x, mut w) = (filled(0.0, m)?, filled(0.0, m)?);
    for k in 0..m.div_ceil(2) {
        if k % CHUNK == 0 {
            ask(cancel)?;
        }
        let v = two_prod(values[k].hi, factor(k)) + Dd::of(values[k].lo * factor(k));
        let v = v.over(n as f64).hi;
        let (p, q) = angle(k);
        let c = cos_sin_pi(p, q).0.hi;
        w[k] = v;
        w[m - 1 - k] = v;
        x[k] = 0.0 - c;
        x[m - 1 - k] = c;
    }
    if m % 2 == 1 {
        x[m / 2] = 0.0;
    }
    Ok(Rule { x, w })
}
fn size(m: usize) -> Result<(), Error> {
    match m {
        0 => Err(Error::Domain),
        // (`term` takes an index of 32 bits)
        _ if u32::try_from(m).is_err() => Err(Error::TooLarge),
        _ => Ok(()),
    }
}

/// The Clenshaw-Curtis rule with m nodes: the extrema of T_(m-1)
pub fn clenshaw_curtis(m: usize, cancel: &dyn Fn() -> bool) -> Result<Rule, Error> {
    size(m)?;
    match m {
        1 => return Ok(Rule { x: vec![0.0], w: vec![2.0] }),
        2 => return Ok(Rule { x: vec![-1.0, 1.0], w: vec![1.0, 1.0] }),
        _ => {}
    }
    let n = m - 1;
    // (for even n the last term stands once, not twice: Waldvogel's b_j)
    let values = transform(even(n, term((n / 2) as u32), cancel)?, n, m.div_ceil(2), cancel)?;
    assemble(m, n, &values, |k| if k == 0 { 1.0 } else { 2.0 }, |k| (k as u64, n as u64), cancel)
}

/// Fejer's first rule with m nodes: the zeros of T_m
pub fn fejer1(m: usize, cancel: &dyn Fn() -> bool) -> Result<Rule, Error> {
    size(m)?;
    let mut v = Vector::new(m)?;
    v.set(0, Cx { re: Dd::of(1.0), im: Dd::of(0.0) });
    let roots = Roots::new(m as u64);
    for j in 1..m.div_ceil(2) {
        if j % CHUNK == 0 {
            ask(cancel)?;
        }
        let t = Cx { re: term(j as u32), im: Dd::of(0.0) };
        let x = roots.at(j as u64).times(t);
        v.set(j, x);
        v.set(m - j, x.conj());
    }
    let values = transform(v, m, m.div_ceil(2), cancel)?;
    assemble(m, m, &values, |_| 2.0, |k| (2 * k as u64 + 1, 2 * m as u64), cancel)
}

/// Fejer's second rule with m nodes: the zeros of U_m
pub fn fejer2(m: usize, cancel: &dyn Fn() -> bool) -> Result<Rule, Error> {
    size(m)?;
    let n = m + 1;
    let last = if n % 2 == 0 { Dd::of(-1.0).over((n - 1) as f64) } else { Dd::of(-0.5).over((n - 2) as f64) };
    let values = transform(even(n, last, cancel)?, n, m.div_ceil(2) + 1, cancel)?;
    assemble(m, n, &values[1..], |_| 2.0, |k| (k as u64 + 1, n as u64), cancel)
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn terms_beyond_32_bits() {
        // exact: 4 (2^15 + 1)^2 - 1 = 4295229443, 4 (2^19)^2 - 1 = 2^40 - 1
        assert_eq!(term(1).hi, -1.0 / 3.0);
        assert_eq!(term(32769).hi, -1.0 / 4295229443.0);
        assert_eq!(term(1 << 19).hi, -1.0 / 1099511627775.0);
    }
}
