//! Small vector kernels and safe powers of two.

/// Sum of a_i b_i, in eight lanes (a fixed order of summation).
pub fn dot(a: &[f64], b: &[f64]) -> f64 {
    let n = a.len().min(b.len());
    let (a, b) = (&a[..n], &b[..n]);
    let mut s = [0.0f64; 8];
    let (ca, cb) = (a.chunks_exact(8), b.chunks_exact(8));
    let mut tail = 0.0;
    for (x, y) in ca.remainder().iter().zip(cb.remainder()) {
        tail += x * y;
    }
    for (x, y) in ca.zip(cb) {
        for k in 0..8 {
            s[k] += x[k] * y[k];
        }
    }
    ((s[0] + s[4]) + (s[2] + s[6])) + ((s[1] + s[5]) + (s[3] + s[7])) + tail
}

/// Largest |a_i|; NaN if any entry is NaN.
pub fn inf_norm(a: &[f64]) -> f64 {
    let mut m = 0.0f64;
    for &v in a {
        let v = v.abs();
        if v.is_nan() {
            return f64::NAN;
        }
        if v > m {
            m = v;
        }
    }
    m
}

/// Euclidean norm without overflow or harmful underflow.
pub fn norm2(a: &[f64]) -> f64 {
    let s = dot(a, a);
    if s.is_finite() && s > 1e-280 {
        return s.sqrt();
    }
    let m = inf_norm(a);
    if m == 0.0 || !m.is_finite() {
        return m;
    }
    let e = exponent(m);
    let mut t = 0.0;
    for &v in a {
        let w = scale2(v, -e);
        t += w * w;
    }
    scale2(t.sqrt(), e)
}

/// Can one array of `v` numbers exist on this machine?
pub fn fits(v: usize) -> bool {
    v <= isize::MAX as usize / 8
}

/// y := y + a x
pub fn axpy(a: f64, x: &[f64], y: &mut [f64]) {
    for (yi, xi) in y.iter_mut().zip(x) {
        *yi += a * xi;
    }
}

/// floor(log2 |v|) for finite nonzero v (0 for v = 0).
pub fn exponent(v: f64) -> i32 {
    let bits = (v.to_bits() >> 52) & 0x7ff;
    if v == 0.0 {
        0
    } else if bits == 0 {
        let w = v * 18014398509481984.0; // 2^54
        ((w.to_bits() >> 52) & 0x7ff) as i32 - 1023 - 54
    } else {
        bits as i32 - 1023
    }
}

/// v 2^e, with overflow to infinity and underflow to zero (more than one rounding is possible below 2^-1022).
pub fn scale2(v: f64, e: i32) -> f64 {
    let p = |k: i32| f64::from_bits(((k + 1023) as u64) << 52);
    let (mut v, mut e) = (v, e.clamp(-8000, 8000));
    while e > 1023 {
        v *= p(1023);
        e -= 1023;
    }
    while e < -1022 {
        v *= p(-1022);
        e += 1022;
    }
    v * p(e)
}

/// A small deterministic generator for start vectors: multiples of the odd number next to 2^64 / golden ratio, mixed.
pub struct Rng(pub u64);

impl Rng {
    pub fn next(&mut self) -> u64 {
        const G: u64 = 0x9E37_79B9_7F4A_7C15;
        self.0 = self.0.wrapping_add(G);
        let mut z = self.0;
        for _ in 0..3 {
            z = (z ^ (z >> 32)).wrapping_mul(G);
        }
        z ^ (z >> 32)
    }
    /// Uniform on (-1, 1).
    pub fn sym(&mut self) -> f64 {
        ((self.next() >> 11) as f64 + 0.5) / 4503599627370496.0 - 1.0
    }
}
