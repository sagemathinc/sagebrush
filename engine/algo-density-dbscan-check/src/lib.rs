//! Checks a DBSCAN result against the definitions, in O(n^2) pair tests, and decides `d <= eps` in its own exact integer arithmetic.
//! Shares no code with the crate it checks.

pub struct Claim<'a> {
    pub labels: &'a [i64],
    pub core: &'a [usize],
    pub n_clusters: usize,
}

#[derive(Debug, PartialEq, Eq, Clone)]
pub enum Fault {
    Length,
    /// The core list is not exactly the core points in ascending order; the first wrong point.
    Core(usize),
    LabelRange(usize),
    /// Two core points within eps have different labels.
    Split(usize, usize),
    /// A cluster's core points are not connected.
    Merged(usize),
    /// Clusters are not numbered by smallest core index, or a number has no core point.
    Numbering(usize),
    Border(usize),
    Noise(usize),
}

/// Whether the sum is >= `min` without rounding: the sum is kept as parts that don't overlap, the smallest first (Shewchuk 1997,
/// Grow-Expansion), so the largest part that isn't 0 has its sign. For sums below 1e300.
fn reaches(weights: impl Iterator<Item = f64>, min: f64) -> bool {
    let mut parts: Vec<f64> = vec![];
    for w in weights.chain([-min]) {
        let mut q = w;
        for p in &mut parts {
            let s = q + *p;
            let b = s - q;
            *p = (q - (s - b)) + (*p - b);
            q = s;
        }
        parts.push(q);
        parts.retain(|&p| p != 0.0);
    }
    parts.last().is_none_or(|&p| p > 0.0)
}

/// `near(i, j)` is asked for i != j only: a point is always in its own ball.
pub fn verify(n: usize, near: &dyn Fn(usize, usize) -> bool, weights: Option<&[f64]>, min: usize, claim: &Claim) -> Result<(), Fault> {
    let Claim { labels, core, n_clusters } = *claim;
    if labels.len() != n || n_clusters > n {
        return Err(Fault::Length);
    }
    let ball: Vec<Vec<usize>> = (0..n).map(|i| (0..n).filter(|&j| j == i || near(i, j)).collect()).collect();
    let mut is_core = vec![false; n];
    for i in 0..n {
        is_core[i] = match weights {
            None => ball[i].len() >= min,
            Some(w) => reaches(ball[i].iter().map(|&j| w[j]), min as f64),
        };
    }
    let expect: Vec<usize> = (0..n).filter(|&i| is_core[i]).collect();
    if expect != core {
        let wrong = (0..n).find(|&i| is_core[i] != core.contains(&i)).unwrap_or(0);
        return Err(Fault::Core(wrong));
    }
    for i in 0..n {
        if labels[i] < -1 || labels[i] >= n_clusters as i64 {
            return Err(Fault::LabelRange(i));
        }
        if is_core[i] {
            if labels[i] < 0 {
                return Err(Fault::Noise(i));
            }
            if let Some(&j) = ball[i].iter().find(|&&j| is_core[j] && labels[j] != labels[i]) {
                return Err(Fault::Split(i, j));
            }
        } else {
            match ball[i].iter().filter(|&&j| is_core[j]).map(|&j| labels[j]).min() {
                None if labels[i] != -1 => return Err(Fault::Noise(i)),
                Some(l) if labels[i] != l => return Err(Fault::Border(i)),
                _ => {}
            }
        }
    }
    let mut last_first = None;
    for c in 0..n_clusters {
        let members: Vec<usize> = expect.iter().copied().filter(|&i| labels[i] == c as i64).collect();
        let Some(&first) = members.first() else { return Err(Fault::Numbering(c)) };
        if last_first.is_some_and(|f| f > first) {
            return Err(Fault::Numbering(c));
        }
        last_first = Some(first);
        let mut seen = vec![false; n];
        seen[first] = true;
        let mut queue = std::collections::VecDeque::from([first]);
        let mut reached = 0;
        while let Some(i) = queue.pop_front() {
            reached += 1;
            for &j in &ball[i] {
                if is_core[j] && !seen[j] {
                    seen[j] = true;
                    queue.push_back(j);
                }
            }
        }
        if reached != members.len() {
            return Err(Fault::Merged(c));
        }
    }
    Ok(())
}

/// A natural number, base 2^32, lowest digit first, no leading zeros.
#[derive(Clone, PartialEq, Eq, Debug)]
struct Nat(Vec<u32>);

impl Nat {
    fn new(mut v: u128) -> Nat {
        let mut d = vec![];
        while v > 0 {
            d.push(v as u32);
            v >>= 32;
        }
        Nat(d)
    }
    fn trim(mut self) -> Nat {
        while self.0.last() == Some(&0) {
            self.0.pop();
        }
        self
    }
    fn shl(&self, by: usize) -> Nat {
        let mut d = vec![0u32; by / 32];
        let mut carry = 0u64;
        for &x in &self.0 {
            let v = ((x as u64) << (by % 32)) | carry;
            d.push(v as u32);
            carry = v >> 32;
        }
        d.push(carry as u32);
        Nat(d).trim()
    }
    fn plus(&self, o: &Nat) -> Nat {
        let mut carry = 0u64;
        let mut d = vec![];
        for k in 0..self.0.len().max(o.0.len()) + 1 {
            let v = carry + *self.0.get(k).unwrap_or(&0) as u64 + *o.0.get(k).unwrap_or(&0) as u64;
            d.push(v as u32);
            carry = v >> 32;
        }
        Nat(d).trim()
    }
    fn times(&self, o: &Nat) -> Nat {
        let mut d = vec![0u32; self.0.len() + o.0.len() + 1];
        for (i, &a) in self.0.iter().enumerate() {
            let mut carry = 0u64;
            for (j, &b) in o.0.iter().enumerate() {
                let v = a as u64 * b as u64 + d[i + j] as u64 + carry;
                d[i + j] = v as u32;
                carry = v >> 32;
            }
            d[i + o.0.len()] = carry as u32;
        }
        Nat(d).trim()
    }
    fn at_most(&self, o: &Nat) -> bool {
        if self.0.len() != o.0.len() {
            return self.0.len() < o.0.len();
        }
        self.0.iter().rev().le(o.0.iter().rev())
    }
    /// |self - o|
    fn apart(&self, o: &Nat) -> Nat {
        let (a, b) = if o.at_most(self) { (self, o) } else { (o, self) };
        let mut borrow = 0i64;
        let mut d = vec![];
        for (k, &x) in a.0.iter().enumerate() {
            let v = x as i64 - *b.0.get(k).unwrap_or(&0) as i64 - borrow;
            borrow = (v < 0) as i64;
            d.push(v as u32);
        }
        Nat(d).trim()
    }
    fn pow(&self, p: u32) -> Nat {
        (0..p).fold(Nat::new(1), |r, _| r.times(self))
    }
}

/// `sum gap^p <= bound`.
fn within(gaps: &[Nat], p: u32, bound: &Nat) -> bool {
    gaps.iter().fold(Nat::new(0), |s, g| s.plus(&g.pow(p))).at_most(bound)
}

fn split(x: f64) -> (bool, u64, i32) {
    let b = x.to_bits();
    let (m, e) = (b << 12 >> 12, (b >> 52 & 2047) as i32);
    if e == 0 {
        (x.is_sign_negative(), m, -1074)
    } else {
        (x.is_sign_negative(), m + (1 << 52), e - 1075)
    }
}

/// Whether the p-norm distance (0: the maximum norm) of two f64 points is `<= eps`, as real numbers.
pub fn near_exact(x: &[f64], y: &[f64], eps: f64, p: u32) -> bool {
    // Everything as an integer times the smallest power of two present.
    let low = x.iter().chain(y).chain([&eps]).filter(|v| **v != 0.0).map(|&v| split(v).2).min().unwrap_or(0);
    let whole = |v: f64| {
        let (neg, m, e) = split(v);
        (neg, if m == 0 { Nat::new(0) } else { Nat::new(m as u128).shl((e - low) as usize) })
    };
    let gaps: Vec<Nat> = x
        .iter()
        .zip(y)
        .map(|(&a, &b)| {
            let ((sa, a), (sb, b)) = (whole(a), whole(b));
            if sa == sb {
                a.apart(&b)
            } else {
                a.plus(&b)
            }
        })
        .collect();
    let eps = whole(eps).1;
    // One coordinate alone can be too far; this avoids huge powers.
    gaps.iter().all(|g| g.at_most(&eps)) && (p == 0 || within(&gaps, p, &eps.pow(p)))
}

/// The same for integer points, with `eps^p = num/den`.
pub fn near_int(x: &[i64], y: &[i64], p: u32, num: u128, den: u128) -> bool {
    let den = Nat::new(den);
    let gaps: Vec<Nat> = x.iter().zip(y).map(|(&a, &b)| Nat::new((a as i128 - b as i128).unsigned_abs())).collect();
    if p == 0 {
        gaps.iter().all(|g| g.times(&den).at_most(&Nat::new(num)))
    } else {
        gaps.iter().fold(Nat::new(0), |s, g| s.plus(&g.pow(p))).times(&den).at_most(&Nat::new(num))
    }
}

/// The rounded test for a p-norm, `p >= 1`, written from SPEC.md.
pub fn near_power(x: &[f64], y: &[f64], eps: f64, p: f64) -> bool {
    let gaps: Vec<f64> = x.iter().zip(y).map(|(a, b)| (a - b).abs()).collect();
    if gaps.iter().any(|&g| g > eps) {
        return false;
    }
    if p > 512.0 {
        return gaps.iter().map(|g| (g / eps).powf(p)).fold(0.0, |s, v| s + v) <= 1.0;
    }
    // Halve or double until eps is in [1, 2).
    let (mut e, mut k) = (eps, 0i32);
    while e >= 2.0 {
        e /= 2.0;
        k -= 1;
    }
    while e < 1.0 {
        e *= 2.0;
        k += 1;
    }
    let unit = |g: f64| (0..k.abs()).fold(g, |v, _| if k > 0 { v * 2.0 } else { v / 2.0 });
    let raise = |a: f64| {
        if p.fract() != 0.0 {
            return a.powf(p);
        }
        // Binary powering from the lowest bit.
        let bits = format!("{:b}", p as u32);
        let mut square = a;
        let mut r = 1.0;
        for (i, b) in bits.bytes().rev().enumerate() {
            if i > 0 {
                square *= square;
            }
            if b == b'1' {
                r *= square;
            }
        }
        r
    };
    gaps.iter().fold(0.0, |s, &g| s + raise(unit(g))) <= raise(e)
}

/// A second method for the p-norm distance, by logarithms: the answer unless the distance is within 1e-9 (relative) of eps.
pub fn near_power_clear(x: &[f64], y: &[f64], eps: f64, p: f64) -> Option<bool> {
    let logs: Vec<f64> = x.iter().zip(y).map(|(a, b)| (a / 2.0 - b / 2.0).abs().ln() + std::f64::consts::LN_2).filter(|l| l.is_finite()).collect();
    let top = logs.iter().copied().fold(f64::NEG_INFINITY, f64::max);
    if top == f64::NEG_INFINITY {
        return None;
    }
    let norm = top + logs.iter().map(|l| (p * (l - top)).exp()).sum::<f64>().ln() / p;
    let off = norm - eps.ln();
    (off.abs() > 1e-9).then_some(off < 0.0)
}

/// Which test decides `d <= eps` for f64 points; the number is the p of `near_exact`.
#[derive(Clone, Copy, Debug)]
pub enum Test {
    Exact(u32),
    Rounded(u32),
    Power(f64),
}

/// The whole check for points with f64 coordinates.
#[allow(clippy::too_many_arguments)]
pub fn verify_points(points: &[f64], d: usize, test: Test, eps: f64, weights: Option<&[f64]>, min: usize, claim: &Claim) -> Result<(), Fault> {
    let row = |i: usize| &points[i * d..(i + 1) * d];
    let near = |i: usize, j: usize| match test {
        Test::Exact(p) => near_exact(row(i), row(j), eps, p),
        Test::Rounded(p) => near_rounded(row(i), row(j), eps, p),
        Test::Power(p) => near_power(row(i), row(j), eps, p),
    };
    verify(points.len() / d.max(1), &near, weights, min, claim)
}

/// The same for integer points; `p` as in `near_int`.
pub fn verify_int(points: &[i64], d: usize, p: u32, num_den: (u128, u128), weights: Option<&[f64]>, min: usize, claim: &Claim) -> Result<(), Fault> {
    let row = |i: usize| &points[i * d..(i + 1) * d];
    verify(points.len() / d.max(1), &|i, j| near_int(row(i), row(j), p, num_den.0, num_den.1), weights, min, claim)
}

/// The same for a distance matrix. It is taken as symmetric; that is not tested here (the crate refuses other input).
pub fn verify_matrix(dist: &[f64], n: usize, eps: f64, weights: Option<&[f64]>, min: usize, claim: &Claim) -> Result<(), Fault> {
    verify(n, &|i, j| dist[i * n + j] <= eps, weights, min, claim)
}

/// The same for neighbour lists; without `dist` every listed pair is near. They are taken as symmetric; that is not tested here (the crate refuses other input).
pub fn verify_graph(indptr: &[usize], indices: &[usize], dist: Option<(&[f64], f64)>, weights: Option<&[f64]>, min: usize, claim: &Claim) -> Result<(), Fault> {
    let near = |i: usize, j: usize| (indptr[i]..indptr[i + 1]).any(|e| indices[e] == j && dist.map_or(true, |(v, eps)| v[e] <= eps));
    verify(indptr.len() - 1, &near, weights, min, claim)
}

/// The `Rounded` mode of SPEC.md, written from there.
pub fn near_rounded(x: &[f64], y: &[f64], eps: f64, p: u32) -> bool {
    let mut s: f64 = 0.0;
    for k in 0..x.len() {
        let g = (x[k] - y[k]).abs();
        match p {
            0 => s = s.max(g),
            1 => s += g,
            _ => s += g * g,
        }
    }
    s <= if p == 2 { eps * eps } else { eps }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn naturals() {
        let (a, b) = (0xffff_ffff_ffff_ffff_u128, 0x1_0000_0001_u128);
        assert_eq!(Nat::new(a).times(&Nat::new(b)), Nat::new(a * b));
        assert_eq!(Nat::new(a).plus(&Nat::new(b)), Nat::new(a + b));
        assert_eq!(Nat::new(b).apart(&Nat::new(a)), Nat::new(a - b));
        assert_eq!(Nat::new(b).shl(70), Nat::new(b << 70));
        assert_eq!(Nat::new(7).pow(5), Nat::new(16807));
        assert!(Nat::new(b).at_most(&Nat::new(a)) && !Nat::new(a).at_most(&Nat::new(b)) && Nat::new(a).at_most(&Nat::new(a)));
    }

    #[test]
    fn distances() {
        assert!(near_exact(&[3.0, 4.0], &[0.0, 0.0], 5.0, 2));
        assert!(!near_exact(&[0.6, 0.8], &[0.0, 0.0], 1.0, 2));
        assert!(near_rounded(&[0.6, 0.8], &[0.0, 0.0], 1.0, 2));
        assert!(!near_exact(&[-f64::MAX], &[f64::MAX], f64::MAX, 0));
        assert!(near_exact(&[-1.5], &[1.5], 3.0, 1));
        assert!(near_int(&[1, 1], &[0, 0], 2, 2, 1) && !near_int(&[1, 1], &[0, 0], 2, 3, 2));
    }
}
