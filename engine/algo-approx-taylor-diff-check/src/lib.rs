//! Independent checks for the outputs of `taylor_diff`. Nothing here comes from the crate it checks.
//!
//! Weights: in exact arithmetic. Every double is an integer times a power of 2, and so is everything below; there is no division and no rounding.
//! The exact weights are found by Cramer's rule from the moment equations, not by the product formulas of the crate.

use std::cmp::Ordering;

/// m 2^e, exactly
#[derive(Clone, Debug)]
pub struct Dyadic {
    neg: bool,
    mag: Vec<u32>, // little-endian, no leading zeros
    exp: i64,
}
fn trim(v: &mut Vec<u32>) {
    while v.last() == Some(&0) {
        v.pop();
    }
}
fn cmp_mag(a: &[u32], b: &[u32]) -> Ordering {
    a.len().cmp(&b.len()).then_with(|| a.iter().rev().cmp(b.iter().rev()))
}
fn add_mag(a: &[u32], b: &[u32]) -> Vec<u32> {
    let mut out = Vec::with_capacity(a.len().max(b.len()) + 1);
    let mut c = 0u64;
    for i in 0..a.len().max(b.len()) {
        let t = c + *a.get(i).unwrap_or(&0) as u64 + *b.get(i).unwrap_or(&0) as u64;
        out.push(t as u32);
        c = t >> 32;
    }
    out.push(c as u32);
    trim(&mut out);
    out
}
/// a - b, a >= b
fn sub_mag(a: &[u32], b: &[u32]) -> Vec<u32> {
    let mut out = Vec::with_capacity(a.len());
    let mut borrow = 0i64;
    for i in 0..a.len() {
        let mut t = a[i] as i64 - borrow - *b.get(i).unwrap_or(&0) as i64;
        borrow = (t < 0) as i64;
        if t < 0 {
            t += 1 << 32;
        }
        out.push(t as u32);
    }
    trim(&mut out);
    out
}
fn shl(a: &[u32], k: u64) -> Vec<u32> {
    let mut out = vec![0u32; (k / 32) as usize];
    let b = k % 32;
    let mut c = 0u64;
    for x in a {
        let t = ((*x as u64) << b) | c;
        out.push(t as u32);
        c = t >> 32;
    }
    out.push(c as u32);
    trim(&mut out);
    out
}
impl Dyadic {
    pub fn zero() -> Self {
        Dyadic { neg: false, mag: vec![], exp: 0 }
    }
    pub fn int(n: u64) -> Self {
        let mut mag = vec![n as u32, (n >> 32) as u32];
        trim(&mut mag);
        Dyadic { neg: false, mag, exp: 0 }
    }
    /// None for NaN and infinities
    pub fn from_f64(x: f64) -> Option<Self> {
        if !x.is_finite() {
            return None;
        }
        let b = x.to_bits();
        let (e, m) = ((b >> 52 & 0x7ff) as i64, b & ((1 << 52) - 1));
        let (m, e) = if e == 0 { (m, -1074) } else { (m | 1 << 52, e - 1075) };
        let mut d = Dyadic::int(m >> m.trailing_zeros().min(63));
        d.exp = e + m.trailing_zeros().min(63) as i64;
        d.neg = x < 0.0;
        Some(d)
    }
    pub fn is_zero(&self) -> bool {
        self.mag.is_empty()
    }
    pub fn neg(&self) -> Self {
        Dyadic { neg: !self.neg, ..self.clone() }
    }
    pub fn abs(&self) -> Self {
        Dyadic { neg: false, ..self.clone() }
    }
    pub fn mul(&self, o: &Self) -> Self {
        if self.is_zero() || o.is_zero() {
            return Dyadic::zero();
        }
        let mut out = vec![0u32; self.mag.len() + o.mag.len()];
        for (i, a) in self.mag.iter().enumerate() {
            let mut c = 0u64;
            for (j, b) in o.mag.iter().enumerate() {
                let t = *a as u64 * *b as u64 + out[i + j] as u64 + c;
                out[i + j] = t as u32;
                c = t >> 32;
            }
            out[i + o.mag.len()] = c as u32;
        }
        trim(&mut out);
        Dyadic { neg: self.neg != o.neg, mag: out, exp: self.exp + o.exp }
    }
    pub fn add(&self, o: &Self) -> Self {
        if self.is_zero() {
            return o.clone();
        }
        if o.is_zero() {
            return self.clone();
        }
        let e = self.exp.min(o.exp);
        let (a, b) = (shl(&self.mag, (self.exp - e) as u64), shl(&o.mag, (o.exp - e) as u64));
        let (neg, mag) = if self.neg == o.neg {
            (self.neg, add_mag(&a, &b))
        } else if cmp_mag(&a, &b) != Ordering::Less {
            (self.neg, sub_mag(&a, &b))
        } else {
            (o.neg, sub_mag(&b, &a))
        };
        Dyadic { neg, mag, exp: e }
    }
    pub fn sub(&self, o: &Self) -> Self {
        self.add(&o.neg())
    }
    /// self <= o
    pub fn le(&self, o: &Self) -> bool {
        let d = self.sub(o);
        d.is_zero() || d.neg
    }
}

/// Row i, column c of the moment matrix: the c-th datum of the polynomial (t - z)^i. A repeated node stands for the next derivative.
fn moments(z: f64, x: &[f64]) -> Option<Vec<Vec<Dyadic>>> {
    let z = Dyadic::from_f64(z)?;
    let mut rows = vec![Vec::new(); x.len()];
    for (c, t) in x.iter().enumerate() {
        let l = x[..c].iter().filter(|s| *s == t).count();
        let d = Dyadic::from_f64(*t)?.sub(&z);
        let mut p = Dyadic::int(1);
        for (i, row) in rows.iter_mut().enumerate() {
            // i (i-1) .. (i-l+1) d^(i-l)
            if i < l {
                row.push(Dyadic::zero());
            } else {
                let f = (i - l + 1..=i).fold(Dyadic::int(1), |a, k| a.mul(&Dyadic::int(k as u64)));
                row.push(f.mul(&p));
                p = p.mul(&d);
            }
        }
    }
    Some(rows)
}
/// Determinant without division: by columns subsets, 2^n n products.
fn det(rows: &[&Vec<Dyadic>], cols: &[usize]) -> Dyadic {
    let n = cols.len();
    let mut table = vec![Dyadic::zero(); 1 << n];
    table[0] = Dyadic::int(1);
    for s in 1usize..1 << n {
        let r = s.count_ones() as usize - 1;
        let mut sum = Dyadic::zero();
        let mut after = 0;
        for c in (0..n).rev().filter(|c| s >> c & 1 == 1) {
            let t = rows[r][cols[c]].mul(&table[s & !(1 << c)]);
            sum = if after % 2 == 0 { sum.add(&t) } else { sum.sub(&t) };
            after += 1;
        }
        table[s] = sum;
    }
    table[(1 << n) - 1].clone()
}

/// |weight - exact| <= bound for every weight of the k-th derivative? For at most 11 data. `x` may have repeated nodes (then: Hermite data).
pub fn weights_within(z: f64, x: &[f64], k: usize, weight: &[f64], bound: &[f64]) -> Result<(), String> {
    let n = x.len();
    if n == 0 || n > 11 || k >= n || weight.len() != n || bound.len() != n {
        return Err("shape".into());
    }
    let m = moments(z, x).ok_or("a node isn't finite")?;
    let all: Vec<usize> = (0..n).collect();
    let d = det(&m.iter().collect::<Vec<_>>(), &all);
    if d.is_zero() {
        return Err("singular".into());
    }
    let others: Vec<&Vec<Dyadic>> = (0..n).filter(|i| *i != k).map(|i| &m[i]).collect();
    let fact = (1..=k).fold(Dyadic::int(1), |a, i| a.mul(&Dyadic::int(i as u64)));
    for j in 0..n {
        let cols: Vec<usize> = (0..n).filter(|c| *c != j).collect();
        let mut c = fact.mul(&det(&others, &cols));
        if (k + j) % 2 == 1 {
            c = c.neg();
        }
        // exact weight = c / d
        let (w, b) = (Dyadic::from_f64(weight[j]).ok_or("weight not finite")?, Dyadic::from_f64(bound[j]).ok_or("bound not finite")?);
        if !w.mul(&d).sub(&c).abs().le(&b.mul(&d.abs())) {
            return Err(format!("weight {j} of derivative {k}: {:e} is further than {:e} from the exact one", weight[j], bound[j]));
        }
    }
    Ok(())
}

/// For any number of data: the moment equations sum_j w_j D_j (t-z)^i = k! [i = k], i < n, hold within what the bounds allow (necessary, not sufficient).
pub fn moments_within(z: f64, x: &[f64], k: usize, weight: &[f64], bound: &[f64]) -> Result<(), String> {
    if weight.len() != x.len() || bound.len() != x.len() || k >= x.len() {
        return Err("shape".into());
    }
    let w: Option<Vec<_>> = weight.iter().map(|v| Dyadic::from_f64(*v)).collect();
    let b: Option<Vec<_>> = bound.iter().map(|v| Dyadic::from_f64(*v)).collect();
    let (w, b) = (w.ok_or("weight not finite")?, b.ok_or("bound not finite")?);
    for (i, row) in moments(z, x).ok_or("a node isn't finite")?.iter().enumerate() {
        let mut s = if i == k { (1..=k).fold(Dyadic::int(1), |a, i| a.mul(&Dyadic::int(i as u64))).neg() } else { Dyadic::zero() };
        let mut allowed = Dyadic::zero();
        for ((m, w), b) in row.iter().zip(&w).zip(&b) {
            s = s.add(&m.mul(w));
            allowed = allowed.add(&m.abs().mul(b));
        }
        if !s.abs().le(&allowed) {
            return Err(format!("moment {i} of derivative {k} is off by more than the bounds allow"));
        }
    }
    Ok(())
}

/// The error claimed covers the true one. `reference` is correctly rounded; its own error is allowed for.
pub fn covers(value: f64, error: f64, reference: f64) -> bool {
    value.is_finite() && error >= 0.0 && (value - reference).abs() <= error * (1.0 + 1e-15) + reference.abs() * f64::EPSILON
}

/// Exactly symmetric, square, and right shape.
pub fn symmetric(m: usize, v: &[f64]) -> bool {
    v.len() == m * m && (0..m).all(|i| (0..m).all(|j| v[i * m + j].to_bits() == v[j * m + i].to_bits()))
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn arithmetic() {
        let f = |x: f64| Dyadic::from_f64(x).unwrap();
        for (a, b) in [(1.5, -2.25), (1e300, 1e-300), (5e-324, -5e-324), (0.0, 3.0), (-7.0, -9.0), (4294967295.0, 1.0)] {
            assert!(f(a).add(&f(b)).sub(&f(b)).sub(&f(a)).is_zero());
            assert!(f(a).add(&f(b)).mul(&f(a).sub(&f(b))).sub(&f(a).mul(&f(a)).sub(&f(b).mul(&f(b)))).is_zero());
            assert_eq!(f(a).le(&f(b)), a <= b);
        }
        assert!(Dyadic::from_f64(f64::NAN).is_none());
    }
    #[test]
    fn known_weights_and_broken_ones() {
        // second derivative on -1, 0, 1, and the five-point first derivative
        assert!(weights_within(0.0, &[-1.0, 0.0, 1.0], 2, &[1.0, -2.0, 1.0], &[0.0; 3]).is_ok());
        assert!(moments_within(0.0, &[-1.0, 0.0, 1.0], 2, &[1.0, -2.0, 1.0], &[0.0; 3]).is_ok());
        let x = [-2.0, -1.0, 0.0, 1.0, 2.0];
        let w = [1.0 / 12.0, -2.0 / 3.0, 0.0, 2.0 / 3.0, -1.0 / 12.0];
        assert!(weights_within(0.0, &x, 1, &w, &[1e-16; 5]).is_ok());
        assert!(weights_within(0.0, &x, 1, &w, &[0.0; 5]).is_err(), "2/3 isn't a double");
        for j in 0..5 {
            let mut v = w;
            v[j] += 1e-14;
            assert!(weights_within(0.0, &x, 1, &v, &[1e-16; 5]).is_err());
            assert!(moments_within(0.0, &x, 1, &v, &[1e-16; 5]).is_err());
        }
        assert!(weights_within(0.0, &x, 2, &w, &[1e-16; 5]).is_err());
        assert!(weights_within(0.0, &x, 1, &[f64::NAN; 5], &[1.0; 5]).is_err());
        // Hermite: f(0), f'(0), f(1) give f''(0) = 2 (f(1) - f(0) - f'(0))
        assert!(weights_within(0.0, &[0.0, 0.0, 1.0], 2, &[-2.0, -2.0, 2.0], &[0.0; 3]).is_ok());
        assert!(weights_within(0.0, &[0.0, 0.0, 1.0], 2, &[-2.0, 2.0, 2.0], &[0.0; 3]).is_err());
    }
    #[test]
    fn others_refuse() {
        assert!(covers(1.0, 0.1, 1.05) && !covers(1.0, 0.01, 1.05) && !covers(f64::NAN, f64::INFINITY, 1.0) && !covers(1.0, f64::NAN, 1.0));
        assert!(symmetric(2, &[1.0, 2.0, 2.0, 3.0]) && !symmetric(2, &[1.0, 2.0, 2.0000000000000004, 3.0]) && !symmetric(2, &[1.0; 3]));
    }
}
