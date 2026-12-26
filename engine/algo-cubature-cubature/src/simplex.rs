//! Simplices: the Grundmann-Moeller rules of degree 2s + 1 with the nested rule of degree 2s - 1.
//!
//! A region is kept as its vertices in barycentric coordinates of the user's simplex, integers in units of
//! 2^-52, so bisection is exact.

use crate::engine::{adapt, check_control, max_regions, zero_outcome, zeroed, Cell, Integrand, Shape, NO_SPLIT};
use crate::num::{abs_det, frexp, long_sum, two_sum, Acc, Scaled, TINY, U};
use crate::{Control, CubatureError, Outcome};

const ONE: u64 = 1 << 52;

#[derive(Clone, Debug)]
pub struct SimplexOptions {
    pub control: Control,
    /// The rule has degree 2s + 1; s >= 1, at most `largest_s(n)`.
    pub s: usize,
}

impl Default for SimplexOptions {
    fn default() -> Self {
        SimplexOptions { control: Control::default(), s: 3 }
    }
}

struct Simplices<'a, F> {
    n: usize,
    s: usize,
    verts: &'a [f64],
    vols: Vec<Scaled>,
    f: Integrand<'a, F>,
    /// 2 beta + 1 for every point, n+1 per point, level 0 (|beta| = s) first
    odd: Vec<u8>,
    /// first point of each level, and the number of points
    level: Vec<usize>,
    /// weight of each level as a fraction of the volume, and high minus low rule
    high: Vec<f64>,
    diff: Vec<f64>,
    /// point numbers of 2e_i (i = j) and e_i + e_j in the level |beta| = 2
    second: Vec<usize>,
    sums: Vec<Acc>,
    abs: Vec<f64>,
    vals: Vec<f64>,
}

/// 2 beta + 1 for all beta >= 0 with k parts and the given sum, in lexicographic order.  False: `cancel` said so.
fn compositions(k: usize, sum: usize, prefix: &mut Vec<u8>, out: &mut Vec<u8>, cancel: &dyn Fn() -> bool) -> bool {
    if prefix.len() + 1 == k {
        out.extend(prefix.iter().map(|b| 2 * b + 1));
        out.push(2 * sum as u8 + 1);
        return true;
    }
    for b in 0..=sum {
        prefix.push(b as u8);
        // (asked about once for so many points that they take a millisecond or two)
        let go_on = !(k - prefix.len() == 6 && cancel()) && compositions(k, sum - b, prefix, out, cancel);
        prefix.pop();
        if !go_on {
            return false;
        }
    }
    true
}

/// The largest n: 22! is the last factorial that is an f64.
pub const MAX_SIMPLEX_N: usize = 22;

/// The largest s for which the weights' numerators and denominators are exact in 128 bits.
pub fn largest_s(n: usize) -> usize {
    let fits = |s: usize| {
        let d = 2 * s + 1;
        // (that of i = 0 is the largest: from i to i + 1 the denominator is multiplied by (i + 1) / (d + n - i) <= 1)
        let den = (n + 1..=d + n).try_fold(1u128 << (2 * s), |p, k| p.checked_mul(k as u128));
        ((d + n) as u128).checked_pow(d as u32).is_some() && den.is_some()
    };
    (1..).take_while(|&s| fits(s)).last().unwrap_or(0)
}

/// The number of points of the rule for s: C(n + s + 1, s).
pub fn simplex_points(n: usize, s: usize) -> u64 {
    (1..=s as u64).fold(1, |c, k| c * (n as u64 + 1 + k) / k)
}

/// n! (-1)^i 2^(-2s) (d+n-2i)^d / (i! (d+n-i)!), d = 2s+1.  Numerator and denominator are exact in u128.
fn level_weight(n: usize, s: usize, i: usize) -> f64 {
    let d = 2 * s + 1;
    let num = ((d + n - 2 * i) as u128).pow(d as u32);
    let mut den = 1u128 << (2 * s);
    for k in 1..=i {
        den *= k as u128;
    }
    for k in n + 1..=d + n - i {
        den *= k as u128;
    }
    // d + n - i >= n + s + 1, so n!/(d+n-i)! is the reciprocal of the product above
    let w = num as f64 / den as f64;
    if i % 2 == 0 { w } else { -w }
}

impl<F, E> Shape<E> for Simplices<'_, F>
where
    F: FnMut(&[f64], &mut [f64]) -> Result<(), E>,
{
    type G = u64;
    fn geom_len(&self) -> usize {
        (self.n + 1) * (self.n + 1) + 2
    }
    fn points(&self) -> u64 {
        self.level[self.s + 1] as u64
    }
    fn low_degree(&self) -> i32 {
        2 * self.s as i32 - 1
    }

    fn eval(&mut self, g: &[u64], weight: &[f64], out: Cell) -> Result<u32, CubatureError<E>> {
        let (n, m, s) = (self.n, self.f.m, self.s);
        let q = n + 1;
        let which = g[q * q] as usize;
        let vol = self.vols[which].shifted(-(g[q * q + 1] as i64));
        let v = &self.verts[which * q * n..(which + 1) * q * n];
        self.sums.fill(Acc::default());
        self.abs.fill(0.0);
        let (odd, level, sums, abs, vals) = (&self.odd, &self.level, &mut self.sums, &mut self.abs, &mut self.vals);
        let level_of = |p: usize| level.partition_point(|&l| l <= p) - 1;
        let total = level[s + 1];
        // values at |beta| = 2 are kept for the choice of the edge
        let keep = if s >= 2 { level[s - 2]..level[s - 1] } else { 0..0 };
        let mut from = 0;
        while from < total {
            let to = (from + self.f.block).min(total);
            let place = |p: usize, x: &mut [f64]| {
                let den = (2 * (s - level_of(p)) + q) as u64;
                // exact barycentric coordinates in units of 1 / (den 2^52)
                let mut mu = [0u64; MAX_SIMPLEX_N + 1];
                for (j, &o) in odd[p * q..(p + 1) * q].iter().enumerate() {
                    for (a, b) in mu.iter_mut().zip(&g[j * q..(j + 1) * q]) {
                        *a += o as u64 * b;
                    }
                }
                let near = (0..q).max_by_key(|&k| mu[k]).unwrap_or(0);
                let unit = 1.0 / ONE as f64;
                for (c, x) in x.iter_mut().enumerate() {
                    let base = v[near * n + c];
                    let mut t = 0.0;
                    for k in 0..q {
                        t += (mu[k] as f64 / den as f64 * unit) * (v[k * n + c] - base);
                    }
                    *x = base + t;
                }
            };
            let take = |p: usize, y: &[f64]| {
                let l = level_of(p);
                for j in 0..m {
                    sums[l * m + j].add(y[j]);
                    abs[l * m + j] += y[j].abs();
                }
                if keep.contains(&p) {
                    vals[(p - keep.start) * m..(p - keep.start + 1) * m].copy_from_slice(y);
                }
                Ok(())
            };
            self.f.run(from, to, place, take)?;
            from = to;
        }
        for j in 0..m {
            let (mut e, mut d, mut a) = (0.0, 0.0, 0.0);
            for l in 0..=s {
                let t = sums[l * m + j].value();
                e += self.high[l] * t;
                d += self.diff[l] * t;
                a += self.high[l].abs() * abs[l * m + j];
            }
            out.est[j] = vol.apply(e);
            out.err[j] = vol.apply(d).abs();
            // not a == 0: the products can underflow
            out.rho[j] = if (0..=s).all(|l| abs[l * m + j] == 0.0) {
                0.0
            } else {
                vol.apply(((2 * s + 16) as f64 * U + long_sum(total)) * a + total as f64 * TINY) + 4.0 * TINY
            };
            if !(out.est[j].is_finite() && out.err[j].is_finite() && out.rho[j].is_finite()) {
                return Err(CubatureError::Overflow);
            }
        }
        // edge: the largest second difference; within 1% (or for s = 1) the longest
        let mut best = (NO_SPLIT, -1.0, 0.0);
        for i in 0..q {
            for j in i + 1..q {
                let (p, r) = (&g[i * q..(i + 1) * q], &g[j * q..(j + 1) * q]);
                if p.iter().zip(r).any(|(a, b)| (a + b) & 1 == 1) {
                    continue;
                }
                let mut score = 0.0;
                if s >= 2 {
                    let at = |i: usize, c: usize| vals[(self.second[i] - level[s - 2]) * m + c];
                    for c in 0..m {
                        let z = (at(i * q + i, c) - at(i * q + j, c)) + (at(j * q + j, c) - at(i * q + j, c));
                        score = f64::max(score, z.abs() * weight[c]);
                    }
                }
                let mut len = 0.0f64;
                for c in 0..n {
                    let t: f64 = (1..q).map(|k| (p[k] as f64 - r[k] as f64) / ONE as f64 * (v[k * n + c] - v[c])).sum();
                    len = len.hypot(t);
                }
                if best.0 == NO_SPLIT || score > 1.01 * best.1 || (score >= 0.99 * best.1 && len > best.2) {
                    best = ((i * q + j) as u32, score, len);
                }
            }
        }
        Ok(best.0)
    }

    fn can(&self, g: &[u64], hint: u32) -> bool {
        let q = self.n + 1;
        let (i, j) = (hint as usize / q, hint as usize % q);
        (0..q).all(|k| (g[i * q + k] + g[j * q + k]) & 1 == 0)
    }

    fn split(&self, g: &[u64], hint: u32, left: &mut [u64], right: &mut [u64]) {
        let q = self.n + 1;
        let (i, j) = (hint as usize / q, hint as usize % q);
        left.copy_from_slice(g);
        right.copy_from_slice(g);
        for k in 0..q {
            let mid = (g[i * q + k] + g[j * q + k]) / 2;
            left[j * q + k] = mid;
            right[i * q + k] = mid;
        }
        left[q * q + 1] += 1;
        right[q * q + 1] += 1;
    }
}

fn check_vertices<E>(n: usize, verts: &[f64]) -> Result<usize, CubatureError<E>> {
    if n == 0 || n > MAX_SIMPLEX_N {
        return Err(CubatureError::Invalid("simplices need 1 <= n <= 22"));
    }
    let size = n * (n + 1);
    if verts.is_empty() || verts.len() % size != 0 {
        return Err(CubatureError::Invalid("each simplex needs n+1 vertices of n coordinates"));
    }
    if verts.iter().any(|x| !x.is_finite()) {
        return Err(CubatureError::Invalid("a vertex is not finite"));
    }
    for t in verts.chunks_exact(size) {
        for c in 0..n {
            let col = (0..=n).map(|k| t[k * n + c]);
            let (lo, hi) = col.fold((f64::MAX, f64::MIN), |(l, h), x| (l.min(x), h.max(x)));
            if !(hi - lo).is_finite() {
                return Err(CubatureError::Overflow);
            }
        }
    }
    Ok(verts.len() / size)
}

/// The volume, rounded twice: the determinant to f64, and its quotient by n!.
fn volume(n: usize, t: &[f64], work: &mut Vec<u64>, cancel: &dyn Fn() -> bool) -> Option<Scaled> {
    let mut a = vec![(0.0, 0.0); n * n];
    for k in 1..=n {
        for c in 0..n {
            a[(k - 1) * n + c] = two_sum(t[k * n + c], -t[c]);
        }
    }
    let det = abs_det(&a, n, work, cancel)?;
    let fact: f64 = (1..=n).map(|k| k as f64).product();
    let (m, e) = frexp(det.m / fact);
    Some(Scaled { m, e: det.e + e })
}

/// The volume of the simplex with n+1 vertices of n coordinates.
pub fn simplex_volume(n: usize, vertices: &[f64]) -> Result<f64, CubatureError<std::convert::Infallible>> {
    if check_vertices(n, vertices)? != 1 {
        return Err(CubatureError::Invalid("one simplex expected"));
    }
    let v = volume(n, vertices, &mut Vec::new(), &|| false).ok_or(CubatureError::OutOfMemory)?.apply(1.0);
    if v.is_finite() { Ok(v) } else { Err(CubatureError::Overflow) }
}

/// Integrate `f`: R^n -> R^m over a list of simplices, (n+1) n coordinates each; their integrals are added.
///
/// `f` and `cancel` are used as in [`crate::integrate_box`].  Orientation does not matter: volumes are positive.
pub fn integrate_simplices<E, F>(f: F, m: usize, n: usize, vertices: &[f64], opts: &SimplexOptions, cancel: &dyn Fn() -> bool) -> Result<Outcome, CubatureError<E>>
where
    F: FnMut(&[f64], &mut [f64]) -> Result<(), E>,
{
    check_control(&opts.control, m)?;
    let count = check_vertices(n, vertices)?;
    let s = opts.s;
    if !(1..=largest_s(n)).contains(&s) {
        return Err(CubatureError::Invalid("the rule parameter s must be at least 1, and its weights exact in 128 bits"));
    }
    let q = n + 1;
    let mut odd = Vec::new();
    if usize::try_from(simplex_points(n, s) * q as u64).map_or(true, |k| odd.try_reserve_exact(k).is_err()) {
        return Err(CubatureError::OutOfMemory);
    }
    let mut level = vec![0];
    for i in 0..=s {
        if !compositions(q, s - i, &mut Vec::new(), &mut odd, cancel) {
            return Err(CubatureError::Cancelled);
        }
        level.push(odd.len() / q);
    }
    let points = level[s + 1] as u64;
    let mut second = Vec::new();
    if s >= 2 {
        second = vec![0; q * q];
        for p in level[s - 2]..level[s - 1] {
            let row = &odd[p * q..(p + 1) * q];
            let i = row.iter().position(|&o| o > 1).unwrap_or(0);
            let j = row.iter().rposition(|&o| o > 1).unwrap_or(0);
            second[i * q + j] = p;
        }
    }
    let high: Vec<f64> = (0..=s).map(|i| level_weight(n, s, i)).collect();
    // the points of level i are those of level i-1 of the rule for s-1
    let diff = (0..=s).map(|i| if i == 0 { high[0] } else { high[i] - level_weight(n, s - 1, i - 1) }).collect();
    let mut vols = Vec::new();
    vols.try_reserve_exact(count).map_err(|_| CubatureError::OutOfMemory)?;
    let mut work = Vec::new();
    for (k, t) in vertices.chunks_exact(q * n).enumerate() {
        if k % 64 == 0 && cancel() {
            return Err(CubatureError::Cancelled);
        }
        vols.push(match volume(n, t, &mut work, cancel) {
            Some(v) => v,
            None if work.is_empty() => return Err(CubatureError::OutOfMemory),
            None => return Err(CubatureError::Cancelled),
        });
    }
    let used = vols.iter().filter(|v| v.m != 0.0).count();
    if used == 0 {
        return Ok(zero_outcome(m, opts.control.keep_regions));
    }
    let needed = points.saturating_mul(used as u64);
    if needed > opts.control.max_evals {
        return Err(CubatureError::BudgetTooSmall { needed });
    }
    let glen = q * q + 2;
    if used > max_regions(&opts.control, glen, m) {
        return Err(CubatureError::OutOfMemory);
    }
    let mut start = Vec::new();
    start.try_reserve_exact(used * glen).map_err(|_| CubatureError::OutOfMemory)?;
    for k in (0..count).filter(|&k| vols[k].m != 0.0) {
        start.extend((0..q * q).map(|z| if z % (q + 1) == 0 { ONE } else { 0 }));
        start.extend([k as u64, 0]);
    }
    let f = Integrand::new(f, cancel, n, m, points)?;
    let kept = if s >= 2 { level[s - 1] - level[s - 2] } else { 0 };
    let mut shape = Simplices {
        n, s, verts: vertices, vols, f, odd, level, high, diff, second,
        sums: zeroed((s + 1) * m)?, abs: zeroed((s + 1) * m)?, vals: zeroed(kept * m)?,
    };
    adapt(&mut shape, start, m, &opts.control, cancel)
}
