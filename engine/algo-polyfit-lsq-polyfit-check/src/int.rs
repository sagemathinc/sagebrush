//! Signed integers of any size, the few operations the checks need, written for clarity: magnitudes are little-endian u32 digits.
#[derive(Clone, Debug, PartialEq, Eq, Default)]
pub struct Int { neg: bool, d: Vec<u32> }
fn trim(d: &mut Vec<u32>) { while d.last() == Some(&0) { d.pop(); } }
fn cmp(a: &[u32], b: &[u32]) -> std::cmp::Ordering { a.len().cmp(&b.len()).then_with(|| a.iter().rev().cmp(b.iter().rev())) }
fn plus(a: &[u32], b: &[u32]) -> Vec<u32> { let mut r = Vec::new(); let mut c = 0u64; for i in 0..a.len().max(b.len()) { c += *a.get(i).unwrap_or(&0) as u64 + *b.get(i).unwrap_or(&0) as u64; r.push(c as u32); c >>= 32; } if c > 0 { r.push(c as u32); } r }
fn minus(a: &[u32], b: &[u32]) -> Vec<u32> { let mut r = Vec::new(); let mut c = 0i64; for i in 0..a.len() { c += a[i] as i64 - *b.get(i).unwrap_or(&0) as i64; r.push(c as u32); c >>= 32; } trim(&mut r); r }
impl Int {
    pub fn of(v: i64) -> Int { let m = v.unsigned_abs(); let mut d = vec![m as u32, (m >> 32) as u32]; trim(&mut d); Int { neg: v < 0, d } }
    pub fn is_zero(&self) -> bool { self.d.is_empty() }
    pub fn is_neg(&self) -> bool { self.neg && !self.is_zero() }
    pub fn neg(&self) -> Int { Int { neg: !self.neg, d: self.d.clone() } }
    pub fn add(&self, o: &Int) -> Int {
        if self.neg == o.neg { return Int { neg: self.neg, d: plus(&self.d, &o.d) }; }
        if cmp(&self.d, &o.d).is_ge() { Int { neg: self.neg, d: minus(&self.d, &o.d) } } else { Int { neg: o.neg, d: minus(&o.d, &self.d) } }
    }
    pub fn sub(&self, o: &Int) -> Int { self.add(&o.neg()) }
    pub fn mul(&self, o: &Int) -> Int {
        let mut r = vec![0u32; self.d.len() + o.d.len()];
        for (i, &a) in self.d.iter().enumerate() { let mut c = 0u64; for (j, &b) in o.d.iter().enumerate() { c += r[i + j] as u64 + a as u64 * b as u64; r[i + j] = c as u32; c >>= 32; } r[i + o.d.len()] = c as u32; }
        trim(&mut r); Int { neg: self.neg != o.neg, d: r }
    }
    pub fn shl(&self, k: usize) -> Int { let mut r = vec![0u32; k / 32]; let s = k % 32; let mut c = 0u64; for &a in &self.d { c |= (a as u64) << s; r.push(c as u32); c >>= 32; } r.push(c as u32); trim(&mut r); Int { neg: self.neg, d: r } }
    /// The quotient, for an exact division (Knuth, The Art of Computer Programming 2, 4.3.1, algorithm D). Panics on a remainder: then the elimination above it is wrong.
    pub fn div_exact(&self, o: &Int) -> Int {
        assert!(!o.is_zero()); if self.is_zero() { return Int::default(); }
        let s = o.d[o.d.len() - 1].leading_zeros() as usize; let b = o.shl(s).d; let mut a = self.shl(s).d; a.push(0); let n = b.len(); if a.len() <= n { panic!("not divisible"); }
        let mut q = vec![0u32; a.len() - n]; let top = b[n - 1] as u64; let next = if n > 1 { b[n - 2] as u64 } else { 0 };
        for j in (0..a.len() - n).rev() {
            let u = (a[j + n] as u64) << 32 | a[j + n - 1] as u64; let (mut t, mut r) = (u / top, u % top); let low = if n > 1 { a[j + n - 2] as u64 } else { 0 };
            while t >> 32 != 0 || t * next > (r << 32 | low) { t -= 1; r += top; if r >> 32 != 0 { break; } }
            let mut c = 0i64; let mut m = 0u64; for i in 0..n { m += t * b[i] as u64; c += a[j + i] as i64 - (m & 0xffff_ffff) as i64; a[j + i] = c as u32; c >>= 32; m >>= 32; }
            c += a[j + n] as i64 - m as i64; a[j + n] = c as u32;
            if c < 0 { t -= 1; let mut c = 0u64; for i in 0..n { c += a[j + i] as u64 + b[i] as u64; a[j + i] = c as u32; c >>= 32; } a[j + n] = a[j + n].wrapping_add(c as u32); }
            q[j] = t as u32;
        }
        assert!(a.iter().all(|&v| v == 0), "not divisible"); trim(&mut q); Int { neg: self.neg != o.neg, d: q }
    }
    /// (m, e) with |self| = m 2^e to about 2^-53, m in [1, 2); (0, 0) for 0.
    fn float(&self) -> (f64, i64) { let n = self.d.len(); if n == 0 { return (0.0, 0); } let mut m = 0.0; for i in (n.saturating_sub(4)..n).rev() { m = m * 4294967296.0 + self.d[i] as f64; } let e = m.log2().floor() as i64; (m / 2f64.powi(e as i32), e + 32 * n.saturating_sub(4) as i64) }
    /// self / o * 2^e as a double, to a few units in the last place.
    pub fn ratio(&self, o: &Int, e: i64) -> f64 { let ((a, i), (b, j)) = (self.float(), o.float()); let mut r = a / b; let mut k = i - j + e; while k > 0 { let s = k.min(1000); r *= 2f64.powi(s as i32); k -= s; } while k < 0 { let s = (-k).min(1000); r /= 2f64.powi(s as i32); k += s; } if self.neg != o.neg { -r } else { r } }
}
/// v = m 2^e exactly.
pub fn split(v: f64) -> (i64, i64) { let b = v.to_bits(); let e = ((b >> 52) & 0x7ff) as i64; let f = (b & ((1 << 52) - 1)) as i64; let (m, e) = if e == 0 { (f, -1074) } else { (f | 1 << 52, e - 1075) }; if m == 0 { return (0, 0); } let z = m.trailing_zeros(); (if v < 0.0 { -(m >> z) } else { m >> z }, e + z as i64) }
