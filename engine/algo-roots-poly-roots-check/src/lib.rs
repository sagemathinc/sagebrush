//! An independent check of a set of polynomial roots, in exact integer arithmetic. It shares no code with the pack.
//!
//! * [`rebuild_error`]: multiplies out a_n prod (x - r_i) exactly and compares the coefficients with the input.
//! * [`count_in_disc`]: how many roots lie in a disc, by Pellet's test (Rouché's theorem) on the exact Taylor
//!   coefficients at the centre. The pack uses Gershgorin discs instead.
//! * [`pointwise`]: backward error and condition number of one root from exact values of p and p'.
//! * [`check_all`]: applies them to a complete answer and says what is wrong.
use std::cmp::Ordering;

/// A sign and a magnitude in base 2^32, lowest digit first, no leading zeros.
#[derive(Clone, Debug, Default, PartialEq, Eq)]
pub struct Int {
    neg: bool,
    mag: Vec<u32>,
}
impl Int {
    fn trim(mut self) -> Int {
        while self.mag.last() == Some(&0) {
            self.mag.pop();
        }
        if self.mag.is_empty() {
            self.neg = false;
        }
        self
    }
    fn from_u64(v: u64) -> Int {
        Int { neg: false, mag: vec![v as u32, (v >> 32) as u32] }.trim()
    }
    pub fn is_zero(&self) -> bool {
        self.mag.is_empty()
    }
    fn cmp_mag(a: &[u32], b: &[u32]) -> Ordering {
        a.len().cmp(&b.len()).then_with(|| a.iter().rev().cmp(b.iter().rev()))
    }
    pub fn add(&self, o: &Int) -> Int {
        if self.neg == o.neg {
            let (a, b) = if self.mag.len() >= o.mag.len() { (self, o) } else { (o, self) };
            let mut m = Vec::with_capacity(a.mag.len() + 1);
            let mut c = 0u64;
            for i in 0..a.mag.len() {
                c += a.mag[i] as u64 + *b.mag.get(i).unwrap_or(&0) as u64;
                m.push(c as u32);
                c >>= 32;
            }
            m.push(c as u32);
            return Int { neg: self.neg, mag: m }.trim();
        }
        let (a, b) = match Int::cmp_mag(&self.mag, &o.mag) {
            Ordering::Equal => return Int::default(),
            Ordering::Greater => (self, o),
            Ordering::Less => (o, self),
        };
        let mut m = Vec::with_capacity(a.mag.len());
        let mut br = 0i64;
        for i in 0..a.mag.len() {
            let mut t = a.mag[i] as i64 - *b.mag.get(i).unwrap_or(&0) as i64 - br;
            br = (t < 0) as i64;
            if t < 0 {
                t += 1 << 32;
            }
            m.push(t as u32);
        }
        Int { neg: a.neg, mag: m }.trim()
    }
    pub fn neg(&self) -> Int {
        Int { neg: !self.neg, mag: self.mag.clone() }.trim()
    }
    pub fn mul(&self, o: &Int) -> Int {
        if self.is_zero() || o.is_zero() {
            return Int::default();
        }
        let mut m = vec![0u32; self.mag.len() + o.mag.len()];
        for (i, &a) in self.mag.iter().enumerate() {
            let mut c = 0u64;
            for (j, &b) in o.mag.iter().enumerate() {
                c += a as u64 * b as u64 + m[i + j] as u64;
                m[i + j] = c as u32;
                c >>= 32;
            }
            m[i + o.mag.len()] = c as u32;
        }
        Int { neg: self.neg != o.neg, mag: m }.trim()
    }
    pub fn shl(&self, k: usize) -> Int {
        if self.is_zero() {
            return Int::default();
        }
        let (w, b) = (k / 32, k % 32);
        let mut m = vec![0u32; w];
        let mut c = 0u64;
        for &a in &self.mag {
            c |= (a as u64) << b;
            m.push(c as u32);
            c >>= 32;
        }
        m.push(c as u32);
        Int { neg: self.neg, mag: m }.trim()
    }
    /// |self| = f 2^e, f in [1, 2) (0 for 0), truncated to about 53 bits.
    fn approx(&self) -> (f64, i64) {
        let n = self.mag.len();
        if n == 0 {
            return (0.0, 0);
        }
        let mut f = 0.0f64;
        for k in 0..4.min(n) {
            f = f * 4294967296.0 + self.mag[n - 1 - k] as f64;
        }
        let mut e = 32 * (n as i64 - 4.min(n) as i64);
        while f >= 2.0 {
            f /= 2.0;
            e += 1;
        }
        (f, e)
    }
}

/// An exact complex dyadic number (re + i im) 2^e.
#[derive(Clone, Debug, Default)]
pub struct Dy {
    re: Int,
    im: Int,
    e: i64,
}
fn parts(x: f64) -> (Int, i64) {
    let b = x.to_bits();
    let e = ((b >> 52) & 0x7ff) as i64;
    let m = b & ((1 << 52) - 1);
    let (m, e) = if e == 0 { (m, -1074) } else { (m | 1 << 52, e - 1075) };
    if m == 0 {
        return (Int::default(), 0);
    }
    let t = m.trailing_zeros();
    let mut i = Int::from_u64(m >> t);
    i.neg = x < 0.0;
    (i, e + t as i64)
}
impl Dy {
    pub fn new(re: f64, im: f64) -> Dy {
        let ((a, ea), (b, eb)) = (parts(re), parts(im));
        let e = match (a.is_zero(), b.is_zero()) {
            (true, true) => 0,
            (true, false) => eb,
            (false, true) => ea,
            _ => ea.min(eb),
        };
        let up = |i: Int, k: i64| if i.is_zero() { i } else { i.shl((k - e) as usize) };
        Dy { re: up(a, ea), im: up(b, eb), e }
    }
    fn is_zero(&self) -> bool {
        self.re.is_zero() && self.im.is_zero()
    }
    fn add(&self, o: &Dy) -> Dy {
        if self.is_zero() {
            return o.clone();
        }
        if o.is_zero() {
            return self.clone();
        }
        let e = self.e.min(o.e);
        let (a, b) = ((self.e - e) as usize, (o.e - e) as usize);
        Dy { re: self.re.shl(a).add(&o.re.shl(b)), im: self.im.shl(a).add(&o.im.shl(b)), e }
    }
    fn neg(&self) -> Dy {
        Dy { re: self.re.neg(), im: self.im.neg(), e: self.e }
    }
    fn mul(&self, o: &Dy) -> Dy {
        Dy {
            re: self.re.mul(&o.re).add(&self.im.mul(&o.im).neg()),
            im: self.re.mul(&o.im).add(&self.im.mul(&o.re)),
            e: self.e + o.e,
        }
    }
    /// log2 of the modulus, to about 1e-15 relative in the modulus; -inf for 0.
    fn lg(&self) -> f64 {
        let ((a, ea), (b, eb)) = (self.re.approx(), self.im.approx());
        if a == 0.0 && b == 0.0 {
            return f64::NEG_INFINITY;
        }
        let m = if a == 0.0 { eb } else if b == 0.0 { ea } else { ea.max(eb) };
        let s = |f: f64, e: i64| if f == 0.0 || e - m < -200 { 0.0 } else { f * 2f64.powi((e - m) as i32) };
        s(a, ea).hypot(s(b, eb)).log2() + (m + self.e) as f64
    }
}

/// log2(sum 2^v)
fn lsum(v: impl Iterator<Item = f64> + Clone) -> f64 {
    let m = v.clone().fold(f64::NEG_INFINITY, f64::max);
    if m == f64::NEG_INFINITY {
        return m;
    }
    m + v.map(|x| (x - m).exp2()).sum::<f64>().log2()
}

fn poly(coeffs: &[(f64, f64)]) -> Vec<Dy> {
    let mut c: Vec<Dy> = coeffs.iter().map(|&(a, b)| Dy::new(a, b)).skip_while(|d| d.is_zero()).collect();
    c.reverse();
    c
}

/// `coeffs` highest power first. The largest, over k and over several sigma, of
/// |q_k - a_k| sigma^k / sum_j |a_j| sigma^j, where q = a_n prod (x - r_i) exactly. Infinite if the number of roots is wrong.
pub fn rebuild_error(coeffs: &[(f64, f64)], roots: &[(f64, f64)]) -> f64 {
    let a = poly(coeffs);
    if a.len() != roots.len() + 1 {
        return f64::INFINITY;
    }
    let mut q = vec![a[a.len() - 1].clone()];
    for &(x, y) in roots {
        let m = Dy::new(-x, -y);
        q.insert(0, Dy::default());
        for k in 0..q.len() - 1 {
            let t = q[k + 1].mul(&m);
            q[k] = q[k].add(&t);
        }
    }
    let d: Vec<f64> = a.iter().zip(&q).map(|(x, y)| x.add(&y.neg()).lg()).collect();
    let l: Vec<f64> = a.iter().map(|x| x.lg()).collect();
    // sigma = 1 and the moduli of the roots: where the weighted norms balance
    let mut sig = vec![0.0];
    sig.extend(roots.iter().map(|&(x, y)| Dy::new(x, y).lg()).filter(|x| x.is_finite()));
    let mut worst = f64::NEG_INFINITY;
    for s in sig {
        let n = lsum(l.iter().enumerate().map(|(k, v)| v + s * k as f64));
        for (k, v) in d.iter().enumerate() {
            worst = worst.max(v + s * k as f64 - n);
        }
    }
    worst.exp2()
}

/// Exact Taylor coefficients at c.
fn taylor(a: &[Dy], c: &Dy) -> Vec<Dy> {
    let mut b = a.to_vec();
    for k in 0..b.len() {
        for j in (k..b.len() - 1).rev() {
            let t = b[j + 1].mul(c);
            b[j] = b[j].add(&t);
        }
    }
    b
}

/// The number of roots in |x - c| < r if Pellet's test decides it: |t_m| r^m > sum of the other |t_k| r^k.
pub fn count_in_disc(coeffs: &[(f64, f64)], c: (f64, f64), r: f64) -> Option<usize> {
    let t = taylor(&poly(coeffs), &Dy::new(c.0, c.1));
    let lr = Dy::new(r, 0.0).lg();
    let v: Vec<f64> = t.iter().enumerate().map(|(k, x)| if k == 0 { x.lg() } else { x.lg() + lr * k as f64 }).collect();
    let m = (0..v.len()).max_by(|&a, &b| v[a].total_cmp(&v[b]))?;
    let rest = lsum(v.iter().enumerate().filter(|(k, _)| *k != m).map(|(_, x)| *x));
    (v[m] > rest + 1e-9).then_some(m)
}

/// The multiplicity of c as an exact root (0 if it is not one).
pub fn exact_multiplicity(coeffs: &[(f64, f64)], c: (f64, f64)) -> usize {
    taylor(&poly(coeffs), &Dy::new(c.0, c.1)).iter().take_while(|x| x.is_zero()).count()
}

/// (backward error, condition number) of the root z, for the polynomial without its factor x^z0 (as SPEC.md defines it;
/// for a point that is not a root the factor would change p').
pub fn pointwise(coeffs: &[(f64, f64)], z: (f64, f64)) -> (f64, f64) {
    let a: Vec<Dy> = poly(coeffs).into_iter().skip_while(|x| x.is_zero()).collect();
    let c = Dy::new(z.0, z.1);
    let (mut p, mut d) = (Dy::default(), Dy::default());
    for x in a.iter().rev() {
        d = d.mul(&c).add(&p);
        p = p.mul(&c).add(x);
    }
    let s = lsum(a.iter().enumerate().map(|(k, x)| if k == 0 { x.lg() } else { x.lg() + c.lg() * k as f64 }));
    ((p.lg() - s).exp2(), (s - d.lg() - c.lg()).exp2())
}

/// What the pack returned.
pub struct Answer<'a> {
    pub roots: &'a [(f64, f64)],
    pub radius: &'a [f64],
    pub multiplicity: &'a [usize],
    pub backward_error: &'a [f64],
    pub condition: &'a [f64],
    pub set_backward_error: f64,
}
/// What could be confirmed.
#[derive(Debug, Default)]
pub struct Report {
    /// isolated discs confirmed to hold exactly one root (with the radius enlarged by 2%)
    pub isolated: usize,
    /// exact multiple roots confirmed
    pub exact: usize,
    /// discs for which Pellet's test decides nothing
    pub open: usize,
    pub rebuild: f64,
}

/// Every claim of the answer that exact arithmetic can decide. Err: a claim that is false.
pub fn check_all(coeffs: &[(f64, f64)], a: &Answer) -> Result<Report, String> {
    if poly(coeffs).is_empty() {
        // the zero polynomial: no roots are listed
        return if a.roots.is_empty() { Ok(Report::default()) } else { Err("roots of the zero polynomial".into()) };
    }
    let n = poly(coeffs).len() - 1;
    let l = [a.roots.len(), a.radius.len(), a.multiplicity.len(), a.backward_error.len(), a.condition.len()];
    if l != [n; 5] {
        return Err(format!("degree {n}, lengths {l:?}"));
    }
    let mut rep = Report { rebuild: rebuild_error(coeffs, a.roots), ..Default::default() };
    if rep.rebuild > a.set_backward_error * (1.0 + 1e-6) {
        return Err(format!("rebuilt coefficients are off by {:e}, claimed {:e}", rep.rebuild, a.set_backward_error));
    }
    for i in 0..n {
        let (z, r, m) = (a.roots[i], a.radius[i], a.multiplicity[i]);
        if r.is_nan() || r < 0.0 {
            return Err(format!("root {i}: radius {r}"));
        }
        if r == 0.0 {
            let k = exact_multiplicity(coeffs, z);
            let listed = a.roots.iter().zip(a.radius).filter(|(w, r)| **w == z && **r == 0.0).count();
            if k != listed {
                return Err(format!("root {i}: listed {listed} times as exact, multiplicity {k}"));
            }
            rep.exact += 1;
            continue;
        }
        if m == 1 && r.is_finite() {
            match count_in_disc(coeffs, z, r * 1.02) {
                Some(1) => rep.isolated += 1,
                Some(k) => return Err(format!("root {i}: its disc holds {k} roots, claimed 1")),
                None => {
                    // is the disc free of roots? then the claim is false
                    let t = taylor(&poly(coeffs), &Dy::new(z.0, z.1));
                    let lr = Dy::new(r, 0.0).lg();
                    let rest = lsum(t.iter().enumerate().skip(1).map(|(k, x)| x.lg() + lr * k as f64));
                    if t[0].lg() > rest {
                        return Err(format!("root {i}: its disc holds no root"));
                    }
                    rep.open += 1;
                }
            }
        } else {
            rep.open += 1;
        }
        if z != (0.0, 0.0) {
            let (e, k) = pointwise(coeffs, z);
            let u = f64::EPSILON;
            let tol = 1e-9 * e + 40.0 * (n as f64 + 4.0) * u * u;
            if (e - a.backward_error[i]).abs() > tol {
                return Err(format!("root {i}: backward error {:e}, exactly {e:e}", a.backward_error[i]));
            }
            // the pack evaluates p' in binary64 up to a condition of about 1e9 and in double-word arithmetic above
            let n2 = 4.0 * (n as f64 + 2.0).powi(2);
            let slack = n2 * u * k.min(2e9) + 10.0 * n2 * u * u * k;
            if slack < 0.5 && (a.condition[i] / k - 1.0).abs() > slack + 1e-9 {
                return Err(format!("root {i}: condition {:e}, exactly {k:e}", a.condition[i]));
            }
        }
    }
    Ok(rep)
}
