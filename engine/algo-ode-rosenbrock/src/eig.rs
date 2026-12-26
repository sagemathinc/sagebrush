//! Eigenvalues for the growth check (SPEC.md, "Growth"): all of a small matrix, block by
//! block, and the outer ones of a large operator by Arnoldi's method. Matrices are row-major.

use crate::lu::{unmetered, Meter};

/// Largest n whose eigenvalues are all computed (a set of indices is one u64).
pub(crate) const SMALL: usize = 32;

/// The modes of one block that are too slow beside its norm to be known from entries with the given error: a
/// basis v of their space and the rows `left` with left v = 1.
pub(crate) struct Slow {
    pub block: Vec<usize>,
    pub v: Vec<Vec<f64>>,
    pub left: Vec<Vec<f64>>,
    /// the largest real part among them, and the uncertainty of it
    pub rate: f64,
    pub off: f64,
    /// the largest real part that is larger than its own uncertainty, that added; or 0
    pub sure: f64,
}

/// The largest real part above `above` >= 0 of an eigenvalue of a that is certain if every entry of a has the relative
/// error `error` (0: none), and the blocks with slow modes whose real part and uncertainty together are above `above`.
/// None: an entry is not finite, or the iteration did not converge. Bit j of `idle`: y_j and its derivative are 0.
pub(crate) fn rightmost(n: usize, a: &[f64], idle: u64, above: f64, error: f64) -> Option<(f64, Vec<Slow>)> {
    let mut most = 0.0f64;
    let mut slow = vec![];
    let ok = all(n, a, idle, |values, size, units, block, index| {
        // the general bound for errors of a matrix of this norm, with much to spare
        let blur = 1e3 * error.max(1e-13) * size;
        for &(re, _) in values {
            if re > blur && re > above {
                most = most.max(re);
            }
        }
        if index.len() > 1 && blur > above && values.iter().any(|(re, im)| *re <= blur && re.hypot(*im) <= 10.0 * blur) {
            let s = Slow::new(values, blur, units, block, index, error);
            if s.rate + s.off > above {
                slow.push(s);
            }
        }
    });
    ok.then_some((most, slow))
}

/// Gram and Schmidt's process, twice. False: the vectors are dependent.
fn orthonormal(v: &mut [Vec<f64>]) -> bool {
    for k in 0..v.len() {
        let (done, rest) = v.split_at_mut(k);
        let x = &mut rest[0];
        for _ in 0..2 {
            let big = x.iter().fold(0.0f64, |b, x| b.max(x.abs()));
            if !(big > 0.0 && big.is_finite()) {
                return false;
            }
            x.iter_mut().for_each(|x| *x /= big);
            let before = dot(x, x);
            for q in done.iter() {
                let c = dot(q, x);
                x.iter_mut().zip(q).for_each(|(x, q)| *x -= c * q);
            }
            let norm = dot(x, x);
            if !(norm > 1e-26 * before) {
                return false;
            }
            let norm = norm.sqrt();
            x.iter_mut().for_each(|x| *x /= norm);
        }
    }
    true
}

fn dot(a: &[f64], b: &[f64]) -> f64 {
    a.iter().zip(b).map(|(x, y)| x * y).sum()
}

/// The space of the k eigenvalues of a nearest to 0, all within `radius`: inverse iteration with the shift -1.1 radius.
fn near_zero(a: &[f64], m: usize, k: usize, radius: f64, turned: bool) -> Option<Vec<Vec<f64>>> {
    let shifted: Vec<f64> = (0..m * m)
        .map(|q| {
            let (i, j) = (q / m, q % m);
            (if turned { a[j * m + i] } else { a[q] }) + if i == j { 1.1 * radius } else { 0.0 }
        })
        .collect();
    let mut lu = crate::lu::Lu::new(m);
    lu.factor_small(&shifted)?;
    let mut rng = 0x9E37_79B9_7F4A_7C15u64;
    let mut v: Vec<Vec<f64>> = (0..k).map(|_| (0..m).map(|_| 0.5 + (next(&mut rng) >> 12) as f64 / (1u64 << 52) as f64).collect()).collect();
    for _ in 0..40 {
        let old = v.clone();
        v.iter_mut().for_each(|x| lu.solve(x));
        if !orthonormal(&mut v) {
            return None;
        }
        // how far the new space is from the old one
        let off = v.iter().map(|x| {
            let mut x = x.clone();
            for q in &old {
                let c = dot(q, &x);
                x.iter_mut().zip(q).for_each(|(x, q)| *x -= c * q);
            }
            dot(&x, &x)
        });
        if off.fold(0.0, f64::max) < 1e-26 {
            break;
        }
    }
    Some(v)
}

/// (a - z) x = 0 for an eigenvalue z = re + i im of a, or of its transpose (`turned`): inverse iteration.
fn vector(k: usize, a: &[f64], re: f64, im: f64, turned: bool) -> Option<Vec<(f64, f64)>> {
    let m = if im == 0.0 { k } else { 2 * k };
    let re = re + 1e-13;
    let mut w = vec![0.0; m * m];
    for i in 0..m {
        for j in 0..m {
            w[i * m + j] = if i / k == j / k {
                (if turned { a[j % k * k + i % k] } else { a[i % k * k + j % k] }) - if i == j { re } else { 0.0 }
            } else if i % k == j % k {
                if i < j { im } else { -im }
            } else {
                0.0
            };
        }
    }
    let mut lu = crate::lu::Lu::new(m);
    lu.factor_small(&w)?;
    let mut rng = 0x9E37_79B9_7F4A_7C15u64;
    let mut x: Vec<f64> = (0..m).map(|_| 0.5 + (next(&mut rng) >> 12) as f64 / (1u64 << 52) as f64).collect();
    for _ in 0..3 {
        lu.solve(&mut x);
        let big = x.iter().fold(0.0f64, |b, x| b.max(x.abs()));
        if !(big > 0.0 && big.is_finite()) {
            return None;
        }
        x.iter_mut().for_each(|x| *x /= big);
    }
    Some((0..k).map(|i| (x[i], if im == 0.0 { 0.0 } else { x[k + i] })).collect())
}

/// xorshift, for vectors without a pattern
pub(crate) fn next(s: &mut u64) -> u64 {
    *s ^= *s << 13;
    *s ^= *s >> 7;
    *s ^= *s << 17;
    *s
}

impl Slow {
    fn new(values: &[(f64, f64)], blur: f64, units: Vec<f64>, a: &[f64], index: &[usize], error: f64) -> Slow {
        let m = index.len();
        let mut sizes: Vec<f64> = values.iter().map(|(re, im)| re.hypot(*im)).collect();
        sizes.sort_by(f64::total_cmp);
        // up to a gap
        let mut k = sizes.iter().take_while(|s| **s <= 10.0 * blur).count().max(1);
        while k < m && sizes[k] <= 4.0 * sizes[k - 1].max(blur) {
            k += 1;
        }
        let found = if k < m { Slow::space(a, m, k, sizes[k - 1].max(blur)) } else { None };
        let unit = |i: usize| (0..m).map(|j| if i == j { 1.0 } else { 0.0 }).collect::<Vec<f64>>();
        let (v, left) = found.unwrap_or_else(|| ((0..m).map(unit).collect(), (0..m).map(unit).collect()));
        let mut s = Slow { block: index.to_vec(), v, left, rate: 0.0, off: f64::INFINITY, sure: 0.0 };
        let times = |x: &[f64], size: bool| -> Vec<f64> { a.chunks_exact(m).map(|r| if size { r.iter().zip(x).map(|(a, x)| (a * x).abs()).sum() } else { dot(r, x) }).collect() };
        let q: Vec<Vec<f64>> = s.v.iter().map(|x| times(x, false)).collect();
        let e: Vec<Vec<f64>> = s.v.iter().map(|x| times(x, true).iter().map(|e| (error + 5e-16) * e).collect()).collect();
        s.judge(&q, &e);
        // y_j = units_j x_j
        s.v.iter_mut().for_each(|v| v.iter_mut().zip(&units).for_each(|(v, u)| *v *= u));
        s.left.iter_mut().for_each(|l| l.iter_mut().zip(&units).for_each(|(l, u)| *l /= u));
        s
    }

    /// Another basis of the same space, by elimination with complete pivoting: beside `scale`, each vector is 1 in a component where the
    /// others are 0. So a slow mode of a component that is hardly there is not mixed with those of the large ones.
    pub fn rebase(&mut self, scale: &[f64]) {
        let k = self.v.len();
        let mut free: Vec<usize> = (0..self.block.len()).collect();
        for p in 0..k {
            let (mut big, mut at) = (0.0f64, (p, 0));
            for c in p..k {
                for (q, &i) in free.iter().enumerate() {
                    let x = (self.v[c][i] / scale[self.block[i]]).abs();
                    if x > big {
                        (big, at) = (x, (c, q));
                    }
                }
            }
            if !(big > 0.0 && big.is_finite()) {
                return;
            }
            let i = free.swap_remove(at.1);
            self.v.swap(p, at.0);
            self.left.swap(p, at.0);
            let x = self.v[p][i] / scale[self.block[i]];
            self.v[p].iter_mut().for_each(|v| *v /= x);
            self.left[p].iter_mut().for_each(|l| *l *= x);
            let (v, l) = (self.v[p].clone(), &mut self.left);
            for c in (0..k).filter(|c| *c != p) {
                let f = self.v[c][i] / v[i];
                self.v[c].iter_mut().zip(&v).for_each(|(x, v)| *x -= f * v);
                self.v[c][i] = 0.0;
                let from = l[c].clone();
                l[p].iter_mut().zip(&from).for_each(|(l, x)| *l += f * x);
            }
        }
    }

    fn space(a: &[f64], m: usize, k: usize, radius: f64) -> Option<(Vec<Vec<f64>>, Vec<Vec<f64>>)> {
        let v = near_zero(a, m, k, radius, false)?;
        let w = near_zero(a, m, k, radius, true)?;
        // left = (W^T V)^-1 W^T
        let gram: Vec<f64> = w.iter().flat_map(|w| v.iter().map(|v| dot(w, v))).collect();
        let mut lu = crate::lu::Lu::new(k);
        if !(lu.factor_small(&gram)? > 1e-8) {
            return None;
        }
        let mut left = w.clone();
        let mut col = vec![0.0; k];
        for j in 0..m {
            (0..k).for_each(|i| col[i] = w[i][j]);
            lu.solve(&mut col);
            (0..k).for_each(|i| left[i][j] = col[i]);
        }
        Some((v, left))
    }

    /// The rate and its uncertainty from the images q of the vectors v, whose entries are uncertain by e.
    pub fn judge(&mut self, q: &[Vec<f64>], e: &[Vec<f64>]) {
        let k = self.v.len();
        let b: Vec<f64> = self.left.iter().flat_map(|l| q.iter().map(|q| dot(l, q))).collect();
        self.off = self.spread(e);
        self.sure = 0.0;
        let big = b.iter().fold(0.0f64, |m, x| m.max(x.abs()));
        if big == 0.0 {
            self.rate = 0.0;
            return;
        }
        self.rate = f64::INFINITY;
        if !big.is_finite() || !self.off.is_finite() {
            return;
        }
        let unit = crate::lu::inverse_power(big);
        let b: Vec<f64> = b.iter().map(|x| x * unit).collect();
        let (mut h, mut values) = (b.clone(), vec![]);
        hessenberg(k, &mut h);
        if !qr(k, &mut h, |re, im| values.push((re, im))) {
            return;
        }
        self.rate = values.iter().fold(f64::NEG_INFINITY, |m, v| m.max(v.0 / unit));
        if self.rate > self.off {
            self.sure = self.rate + self.off;
            return;
        }
        // each for itself: to first order an eigenvalue moves by |y|^T e |x| / |y^T x|, y and x its left and right vectors
        let errors: Vec<f64> = self.left.iter().flat_map(|l| e.iter().map(|e| l.iter().zip(e).map(|(l, e)| (l * e).abs()).sum::<f64>())).collect();
        for (re, im) in values.into_iter().filter(|v| v.0 > 0.0 && v.1 >= 0.0) {
            let (Some(x), Some(y)) = (vector(k, &b, re, im, false), vector(k, &b, re, im, true)) else { continue };
            let (mut p, mut q, mut moved) = (0.0, 0.0, 0.0);
            for i in 0..k {
                // both solve equations without conjugation
                p += y[i].0 * x[i].0 - y[i].1 * x[i].1;
                q += y[i].0 * x[i].1 + y[i].1 * x[i].0;
                for j in 0..k {
                    moved += y[i].0.hypot(y[i].1) * errors[i * k + j] * x[j].0.hypot(x[j].1);
                }
            }
            let (off, re) = ((moved / p.hypot(q)).min(self.off), re / unit);
            if re > off {
                self.sure = self.sure.max(re + off);
            }
        }
    }

    /// The largest sum over a row of |left| e.
    pub fn spread(&self, e: &[Vec<f64>]) -> f64 {
        self.left.iter().map(|l| e.iter().map(|e| l.iter().zip(e).map(|(l, e)| (l * e).abs()).sum::<f64>()).sum::<f64>()).fold(0.0, f64::max)
    }
}

/// Proves that no eigenvalue of dir a has a real part of s > 0 or more, for every a whose entries differ from the given ones
/// by the relative `error` at most: with c_ii = dir a_ii and c_ij = |a_ij|, the eigenvalues of a lie to the left of the
/// largest real one of c (Perron and Frobenius), and s is beyond that exactly if elimination of s - c without
/// exchanges has positive pivots only.
pub(crate) fn below(n: usize, dir: f64, a: &[f64], s: f64, error: f64, w: &mut Vec<f64>) -> bool {
    w.clear();
    w.extend(a.iter().map(|x| -x.abs() * (1.0 + error)));
    for i in 0..n {
        let x = a[i * n + i];
        w[i * n + i] = s - (dir * x + error * x.abs());
    }
    for k in 0..n {
        let (top, bottom) = w.split_at_mut((k + 1) * n);
        let r = &top[k * n..];
        // a pivot that is mostly rounding proves nothing
        if !(r[k] > 1e-12 * (s + a[k * n + k].abs()) && r[k].is_finite()) {
            return false;
        }
        for q in bottom.chunks_exact_mut(n) {
            if q[k] != 0.0 {
                let l = q[k] / r[k];
                q[k + 1..].iter_mut().zip(&r[k + 1..]).for_each(|(x, y)| *x -= l * y);
            }
        }
    }
    true
}

/// Proves the same of m^-1 a for a symmetric positive definite m: Re(lambda) x^H m x = x^H (a + a^T) x / 2 for an eigenvector x, so it is enough
/// that s m - dir (a + a^T) / 2 is positive definite, by Cholesky's elimination.
#[allow(clippy::too_many_arguments)]
pub(crate) fn below_with_mass<E>(n: usize, dir: f64, a: &[f64], m: &[f64], s: f64, error: f64, w: &mut Vec<f64>, meter: &mut Meter<E>) -> Result<bool, E> {
    meter.add(n * n)?;
    w.clear();
    w.resize(n * n, 0.0);
    // the errors of a and of rounding, moved to the diagonal
    let mut extra = vec![0.0f64; n];
    let round = 1e-15 * (n + 10) as f64;
    for i in 0..n {
        for j in 0..=i {
            let (x, y) = (a[i * n + j], a[j * n + i]);
            let e = (error + round) * 0.5 * (x.abs() + y.abs()) + round * s * m[i * n + j].abs();
            w[j * n + i] = s * m[i * n + j] - dir * 0.5 * (x + y);
            extra[i] += e;
            if j < i {
                extra[j] += e;
            }
        }
    }
    (0..n).for_each(|i| w[i * n + i] -= extra[i]);
    // upper triangle, by rows
    for k in 0..n {
        meter.add((n - k) * (n - k) / 2)?;
        let (top, bottom) = w.split_at_mut((k + 1) * n);
        let r = &top[k * n..];
        if !(r[k] > 0.0 && r[k].is_finite()) {
            return Ok(false);
        }
        for (i, q) in bottom.chunks_exact_mut(n).enumerate() {
            let i = i + k + 1;
            if r[i] != 0.0 {
                let l = r[i] / r[k];
                q[i..].iter_mut().zip(&r[i..]).for_each(|(x, y)| *x -= l * y);
            }
        }
    }
    Ok(true)
}

/// Calls `found(values, norm, units, balanced block, its indices)` for every diagonal block of a, except blocks in which all is idle.
/// False: an entry is not finite, or the iteration did not converge.
fn all(n: usize, a: &[f64], idle: u64, mut found: impl FnMut(&[(f64, f64)], f64, Vec<f64>, &[f64], &[usize])) -> bool {
    if a.iter().any(|x| !x.is_finite()) {
        return false;
    }
    if n == 0 {
        return true;
    }
    // Indices that lead to each other form a diagonal block; between blocks a is triangular.
    let (_, reach) = unmetered(|meter| crate::lu::closure(n, a, meter));
    let mut done = 0u64;
    for i in 0..n {
        if done >> i & 1 == 1 {
            continue;
        }
        let block: Vec<usize> = (0..n).filter(|&j| reach[i] >> j & 1 == 1 && reach[j] >> i & 1 == 1).collect();
        for &j in &block {
            done |= 1 << j;
        }
        let m = block.len();
        // everything it depends on is 0 and stays 0: nothing can grow
        if reach[i] & !idle == 0 {
            continue;
        }
        if m == 1 {
            let x = a[i * n + i];
            found(&[(x, 0.0)], x.abs(), vec![1.0], &[x], &block);
            continue;
        }
        let mut h: Vec<f64> = block.iter().flat_map(|&r| block.iter().map(move |&c| a[r * n + c])).collect();
        // sums of 32 entries must not overflow; after balancing, units near 1
        let largest = |h: &[f64]| h.iter().fold(0.0f64, |b, x| b.max(x.abs()));
        let first = if largest(&h) > 1e300 { 2f64.powi(-10) } else { 1.0 };
        h.iter_mut().for_each(|x| *x *= first);
        let (units, size) = unmetered(|meter| balance(m, &mut h, meter));
        let balanced = h.clone();
        let mut values = vec![];
        let unit = crate::lu::inverse_power(largest(&h));
        h.iter_mut().for_each(|x| *x *= unit);
        hessenberg(m, &mut h);
        if !qr(m, &mut h, |re, im| values.push((re / unit, im / unit))) {
            return false;
        }
        if first == 1.0 {
            found(&values, size, units, &balanced, &block);
        } else {
            values.iter_mut().for_each(|(re, im)| (*re, *im) = (*re / first, *im / first));
            found(&values, size / first, units, &balanced.iter().map(|x| x / first).collect::<Vec<f64>>(), &block);
        }
    }
    true
}

/// No eigenvalue of dir a (dir = 1 or -1) has a larger real part, also if every entry is off by the relative `error`:
/// Gershgorin's circles for the rows and for the columns.
pub(crate) fn bound(n: usize, dir: f64, a: &[f64], error: f64) -> f64 {
    let mut rows = f64::NEG_INFINITY;
    let mut cols = vec![0.0; n];
    for (i, r) in a.chunks_exact(n).enumerate() {
        let mut sum = 0.0;
        for (j, x) in r.iter().enumerate() {
            let x = if j == i { dir * x + error * x.abs() } else { (1.0 + error) * x.abs() };
            sum += x;
            cols[j] += x;
        }
        rows = rows.max(sum);
    }
    rows.min(cols.into_iter().fold(f64::NEG_INFINITY, f64::max))
}

/// D^-1 H D with powers of 2 that bring the sums of row i and column i (without the diagonal)
/// near each other. Returns D and the smaller of the largest row sum and the largest column sum.
pub(crate) fn balance<E>(n: usize, h: &mut [f64], meter: &mut Meter<E>) -> Result<(Vec<f64>, f64), E> {
    let mut units = vec![1.0f64; n];
    let sums = |h: &[f64], i: usize| {
        let r: f64 = (0..n).filter(|&j| j != i).map(|j| h[i * n + j].abs()).sum();
        let c: f64 = (0..n).filter(|&j| j != i).map(|j| h[j * n + i].abs()).sum();
        (r, c)
    };
    for _ in 0..20 {
        let mut changed = false;
        for i in 0..n {
            // (a column is read across the rows, which costs several times a row)
            meter.add(8 * n)?;
            let (r, c) = sums(h, i);
            if !(r > 0.0 && c > 0.0) {
                continue;
            }
            // c f = r / f
            let f = 2f64.powi((0.5 * (r.log2() - c.log2())).round() as i32);
            if c * f + r / f < 0.95 * (c + r) {
                changed = true;
                units[i] *= f;
                for j in 0..n {
                    h[i * n + j] /= f;
                    h[j * n + i] *= f;
                }
            }
        }
        if !changed {
            break;
        }
    }
    let (mut rows, mut cols) = (0.0f64, 0.0f64);
    for i in 0..n {
        let (r, c) = sums(h, i);
        rows = rows.max(r + h[i * n + i].abs());
        cols = cols.max(c + h[i * n + i].abs());
    }
    Ok((units, rows.min(cols)))
}

/// (1 - tau v v^T) x = (beta, 0, ..) with v_0 = 1: overwrites x_1.. by v and returns (beta, tau).
fn reflector(x: &mut [f64]) -> (f64, f64) {
    let big = x[1..].iter().fold(0.0f64, |b, v| b.max(v.abs()));
    if big == 0.0 {
        return (x[0], 0.0);
    }
    let big = big.max(x[0].abs());
    let norm = big * x.iter().map(|v| (v / big) * (v / big)).sum::<f64>().sqrt();
    let beta = if x[0] > 0.0 { -norm } else { norm };
    let d = x[0] - beta;
    let tau = -d / beta;
    x[1..].iter_mut().for_each(|v| *v /= d);
    (beta, tau)
}

/// Upper Hessenberg form by reflections.
fn hessenberg(n: usize, h: &mut [f64]) {
    for k in 0..n.saturating_sub(2) {
        let mut v: Vec<f64> = (k + 1..n).map(|i| h[i * n + k]).collect();
        let (beta, tau) = reflector(&mut v);
        v[0] = 1.0;
        for i in k + 1..n {
            h[i * n + k] = 0.0;
        }
        h[(k + 1) * n + k] = beta;
        if tau == 0.0 {
            continue;
        }
        for j in k + 1..n {
            let s = tau * v.iter().enumerate().map(|(i, v)| v * h[(k + 1 + i) * n + j]).sum::<f64>();
            v.iter().enumerate().for_each(|(i, v)| h[(k + 1 + i) * n + j] -= s * v);
        }
        for r in h.chunks_exact_mut(n) {
            let s = tau * v.iter().zip(&r[k + 1..]).map(|(v, x)| v * x).sum::<f64>();
            r[k + 1..].iter_mut().zip(&v).for_each(|(x, v)| *x -= s * v);
        }
    }
}

/// The eigenvalues of [a b; c d] as (re, im), (re, im).
fn two(a: f64, b: f64, c: f64, d: f64) -> [(f64, f64); 2] {
    let s = a.abs() + b.abs() + c.abs() + d.abs();
    if s == 0.0 {
        return [(0.0, 0.0); 2];
    }
    let (p, q) = (0.5 * (a / s - d / s), (b / s) * (c / s));
    let disc = p * p + q;
    if disc < 0.0 {
        let (re, im) = (0.5 * a + 0.5 * d, s * (-disc).sqrt());
        return [(re, im), (re, -im)];
    }
    // d - x with x the root of smaller size, without cancellation
    let z = p + disc.sqrt().copysign(p);
    if z == 0.0 { [(a, 0.0), (d, 0.0)] } else { [(d + s * z, 0.0), (d - s * (q / z), 0.0)] }
}

/// Eigenvalues of an upper Hessenberg matrix with entries near 1 or below: the double-shift QR
/// iteration, adapted from dlahqr.f, LAPACK 3.12.0 (without the Schur form and vectors).
fn qr(n: usize, h: &mut [f64], mut found: impl FnMut(f64, f64)) -> bool {
    let at = |i: usize, j: usize| i * n + j;
    let ulp = f64::EPSILON;
    let tiny = f64::MIN_POSITIVE * (n as f64 / ulp);
    let mut deflations = 0; // tries since the last eigenvalue
    let mut end = n; // the active block ends at end - 1
    while end > 0 {
        let i = end - 1;
        let mut l = i;
        let mut converged = false;
        for _ in 0..=30 * n.max(10) {
            // a negligible entry below the diagonal
            l = i;
            while l > 0 {
                let below = h[at(l, l - 1)].abs();
                if below <= tiny {
                    break;
                }
                let (a, d) = (h[at(l - 1, l - 1)], h[at(l, l)]);
                let mut near = a.abs() + d.abs();
                if near == 0.0 {
                    if l >= 2 {
                        near += h[at(l - 1, l - 2)].abs();
                    }
                    if l + 1 < n {
                        near += h[at(l + 1, l)].abs();
                    }
                }
                if below <= ulp * near {
                    // the test of Ahues and Tisseur
                    let above = h[at(l - 1, l)].abs();
                    let (ab, ba) = (below.max(above), below.min(above));
                    let (aa, bb) = (d.abs().max((a - d).abs()), d.abs().min((a - d).abs()));
                    let s = aa + ab;
                    if ba * (ab / s) <= tiny.max(ulp * (bb * (aa / s))) {
                        break;
                    }
                }
                l -= 1;
            }
            if l > 0 {
                h[at(l, l - 1)] = 0.0;
            }
            if l + 1 >= i {
                converged = true;
                break;
            }
            deflations += 1;
            // shifts
            let odd = |s: f64, d: f64| (0.75 * s + d, -0.4375 * s, s, 0.75 * s + d);
            let (a, b, c, d) = if deflations % 20 == 0 {
                odd(h[at(i, i - 1)].abs() + h[at(i - 1, i - 2)].abs(), h[at(i, i)])
            } else if deflations % 10 == 0 {
                odd(h[at(l + 1, l)].abs() + h[at(l + 2, l + 1)].abs(), h[at(l, l)])
            } else {
                (h[at(i - 1, i - 1)], h[at(i - 1, i)], h[at(i, i - 1)], h[at(i, i)])
            };
            let mut e = two(a, b, c, d);
            if e[0].1 == 0.0 {
                // the one nearer to d, twice
                let r = if (e[0].0 - d).abs() <= (e[1].0 - d).abs() { e[0] } else { e[1] };
                e = [r, r];
            }
            let [(r1, i1), (r2, i2)] = e;
            // two consecutive small entries below the diagonal
            let mut m = i - 2;
            let mut v;
            loop {
                let (p, q) = (h[at(m, m)], h[at(m + 1, m)]);
                let s = (p - r2).abs() + i2.abs() + q.abs();
                let q = q / s;
                v = [
                    q * h[at(m, m + 1)] + (p - r1) * ((p - r2) / s) - i1 * (i2 / s),
                    q * (p + h[at(m + 1, m + 1)] - r1 - r2),
                    q * h[at(m + 2, m + 1)],
                ];
                let s = v[0].abs() + v[1].abs() + v[2].abs();
                if s != 0.0 {
                    v.iter_mut().for_each(|x| *x /= s);
                }
                if m == l {
                    break;
                }
                let left = h[at(m, m - 1)].abs() * (v[1].abs() + v[2].abs());
                if left <= ulp * v[0].abs() * (h[at(m - 1, m - 1)].abs() + p.abs() + h[at(m + 1, m + 1)].abs()) {
                    break;
                }
                m -= 1;
            }
            for k in m..i {
                let w = 3.min(i - k + 1);
                if k > m {
                    for q in 0..w {
                        v[q] = h[at(k + q, k - 1)];
                    }
                }
                let (beta, tau) = reflector(&mut v[..w]);
                if k > m {
                    h[at(k, k - 1)] = beta;
                    for q in 1..w {
                        h[at(k + q, k - 1)] = 0.0;
                    }
                } else if m > l {
                    h[at(k, k - 1)] *= 1.0 - tau;
                }
                v[0] = 1.0;
                for j in k..=i {
                    let s = tau * (0..w).map(|q| v[q] * h[at(k + q, j)]).sum::<f64>();
                    (0..w).for_each(|q| h[at(k + q, j)] -= s * v[q]);
                }
                for j in l..=(k + 3).min(i) {
                    let s = tau * (0..w).map(|q| v[q] * h[at(j, k + q)]).sum::<f64>();
                    (0..w).for_each(|q| h[at(j, k + q)] -= s * v[q]);
                }
            }
        }
        if !converged {
            return false;
        }
        if l == i {
            found(h[at(i, i)], 0.0);
        } else {
            for (re, im) in two(h[at(l, l)], h[at(l, i)], h[at(i, l)], h[at(i, i)]) {
                found(re, im);
            }
        }
        deflations = 0;
        end = l;
    }
    true
}

/// Arnoldi's method: `steps` products x -> `apply`(x) from `start`, then `found(re, im, residual)` for the
/// Ritz values, residual = |A x - theta x| / |x|. Ritz values with a small residual are near eigenvalues
/// unless the matrix is far from normal; eigenvalues can be missed. False: a product was not finite.
pub(crate) fn arnoldi<E>(steps: usize, start: &[f64], mut apply: impl FnMut(&mut [f64]) -> Result<(), E>, mut found: impl FnMut(f64, f64, f64)) -> Result<bool, E> {
    let m = steps.min(start.len());
    let mut basis: Vec<Vec<f64>> = vec![];
    let mut next = start.to_vec();
    let mut norm = dot(&next, &next).sqrt();
    let mut full = vec![0.0; m * m];
    let mut size = 0;
    for k in 0..m {
        if !(norm.is_finite() && norm > 0.0) {
            return Ok(false);
        }
        next.iter_mut().for_each(|x| *x /= norm);
        basis.push(next.clone());
        apply(&mut next)?;
        let before = dot(&next, &next).sqrt();
        // twice, for orthogonality to rounding
        for _ in 0..2 {
            for (i, b) in basis.iter().enumerate() {
                let c = dot(&next, b);
                full[i * m + k] += c;
                next.iter_mut().zip(b).for_each(|(x, b)| *x -= c * b);
            }
        }
        norm = dot(&next, &next).sqrt();
        size = k + 1;
        if norm <= 1e-14 * before {
            norm = 0.0;
            break; // an invariant subspace
        }
        if k + 1 < m {
            full[(k + 1) * m + k] = norm;
        }
    }
    let hess: Vec<f64> = (0..size).flat_map(|i| full[i * m..i * m + size].to_vec()).collect();
    let big = hess.iter().fold(0.0f64, |b, x| b.max(x.abs()));
    if !big.is_finite() || !norm.is_finite() {
        return Ok(false);
    }
    if big == 0.0 {
        return Ok(true);
    }
    let unit = crate::lu::inverse_power(big);
    let hess: Vec<f64> = hess.iter().map(|x| x * unit).collect();
    let mut work = hess.clone();
    let mut values = vec![];
    if !qr(size, &mut work, |re, im| values.push((re, im))) {
        return Ok(false);
    }
    for (re, im) in values {
        // (H - theta) x = 0 with x_last = 1, from the last row upwards; only |x_last| / |x| is needed
        let mut x = vec![(0.0f64, 0.0f64); size];
        x[size - 1] = (1.0, 0.0);
        let mut sum = 1.0f64;
        for i in (1..size).rev() {
            let (mut p, mut q) = (-re * x[i].0 + im * x[i].1, -re * x[i].1 - im * x[i].0);
            for j in i..size {
                p += hess[i * size + j] * x[j].0;
                q += hess[i * size + j] * x[j].1;
            }
            let s = hess[i * size + i - 1];
            x[i - 1] = (-p / s, -q / s);
            sum = sum.hypot(x[i - 1].0.hypot(x[i - 1].1));
        }
        // an overflow means that x_last is negligible
        let last = if sum.is_nan() { 1.0 } else { 1.0 / sum };
        found(re / unit, im / unit, norm * last);
    }
    Ok(true)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn proved(n: usize, dir: f64, a: &[f64], m: &[f64], s: f64, error: f64, w: &mut Vec<f64>) -> bool {
        unmetered(|meter| below_with_mass(n, dir, a, m, s, error, w, meter))
    }

    fn sorted(mut v: Vec<(f64, f64)>) -> Vec<(f64, f64)> {
        v.sort_by(|a, b| a.0.total_cmp(&b.0).then(a.1.total_cmp(&b.1)));
        v
    }

    /// every eigenvalue: found(re, im, norm of its block)
    fn each(n: usize, a: &[f64], mut found: impl FnMut(f64, f64, f64)) -> bool {
        all(n, a, 0, |v, size, _, _, _| v.iter().for_each(|(re, im)| found(*re, *im, size)))
    }

    /// The rate, slow modes included if they are known to a half; 0 if there is none above `above`.
    fn known(n: usize, a: &[f64], idle: u64, above: f64, error: f64) -> f64 {
        let (r, slow) = rightmost(n, a, idle, above, error).unwrap();
        slow.iter().filter(|s| s.off < 0.5 * s.rate && s.rate > above).fold(r, |r, s| r.max(s.rate))
    }

    fn random(s: &mut u64) -> f64 {
        *s = s.wrapping_mul(6364136223846793005).wrapping_add(1442695040888963407);
        (*s >> 11) as f64 / (1u64 << 52) as f64 - 1.0
    }

    /// Q diag(blocks) Q^-1 with elementary similarities, whose eigenvalues are known.
    fn mixed(n: usize, values: &[(f64, f64)], s: &mut u64) -> Vec<f64> {
        let mut a = vec![0.0; n * n];
        let mut i = 0;
        while i < n {
            let (re, im) = values[i];
            a[i * n + i] = re;
            if im != 0.0 {
                a[(i + 1) * n + i + 1] = re;
                a[i * n + i + 1] = im;
                a[(i + 1) * n + i] = -im;
                i += 1;
            }
            i += 1;
        }
        for _ in 0..3 * n {
            // row p += c row q, column q -= c column p
            let (p, q, c) = ((random(s).abs() * n as f64) as usize % n, (random(s).abs() * n as f64) as usize % n, random(s));
            if p != q {
                (0..n).for_each(|j| a[p * n + j] += c * a[q * n + j]);
                (0..n).for_each(|j| a[j * n + q] -= c * a[j * n + p]);
            }
        }
        a
    }

    #[test]
    fn known_eigenvalues() {
        let mut s = 5;
        for n in 1..=SMALL {
            for case in 0..40 {
                let mut want = vec![];
                while want.len() < n {
                    let re = random(&mut s) * 10.0;
                    if want.len() + 2 <= n && case % 2 == 0 && random(&mut s) > 0.0 {
                        let im = 0.1 + random(&mut s).abs();
                        want.extend([(re, im), (re, -im)]);
                    } else {
                        want.push((re, 0.0));
                    }
                }
                let a = mixed(n, &want, &mut s);
                let scale = [1.0, 1e200, 1e-200][case % 3];
                let b: Vec<f64> = a.iter().map(|x| x * scale).collect();
                let (mut got, mut size) = (vec![], 0.0f64);
                assert!(each(n, &b, |re, im, z| {
                    got.push((re / scale, im / scale));
                    size = size.max(z / scale);
                }));
                // trace, and every wanted value is near a computed one
                assert_eq!(got.len(), n);
                for (re, im) in sorted(want) {
                    let near = got.iter().map(|g| (g.0 - re).hypot(g.1 - im)).fold(f64::INFINITY, f64::min);
                    assert!(near < 1e-6 * (1.0 + size), "{n} {case} {re} {im} {near:e} {size}");
                }
            }
        }
    }

    #[test]
    fn hard_cases() {
        // cyclic: the shifts must be changed now and then
        for n in [2usize, 3, 4, 5, 8, 32] {
            let mut a = vec![0.0; n * n];
            (0..n).for_each(|i| a[i * n + (i + 1) % n] = 1.0);
            let mut worst = 0.0f64;
            assert!(each(n, &a, |re, im, _| worst = worst.max((re.hypot(im) - 1.0).abs())));
            assert!(worst < 1e-12);
        }
        // blocks are told apart: the small ones are exact beside a large one
        let a = [1e9, 5.0, 3.0, 0.0, -2.0, 7.0, 0.0, 0.0, 1e-9];
        let mut got = vec![];
        assert!(each(3, &a, |re, im, _| got.push((re, im))));
        assert_eq!(sorted(got), [(-2.0, 0.0), (1e-9, 0.0), (1e9, 0.0)]);
        // units from 1e-100 to 1e100: D [2 1; 1 2] D^-1
        let mut got = vec![];
        assert!(each(2, &[2.0, 1e200, 1e-200, 2.0], |re, _, _| got.push(re)));
        assert!((got[0].max(got[1]) - 3.0).abs() < 1e-14 && (got[0].min(got[1]) - 1.0).abs() < 1e-14);
        assert!(each(0, &[], |_, _, _| panic!()));
        assert!(!each(1, &[f64::NAN], |_, _, _| {}));
        assert!(each(2, &[f64::MAX, f64::MAX, -f64::MAX, f64::MAX], |_, _, _| {}));
        assert!(each(2, &[5e-324, 5e-324, 5e-324, 5e-324], |_, _, _| {}));
    }

    #[test]
    fn small_beside_large() {
        // A -> B -> C -> A with rates 1e8, 1, 1e4 and C + X -> 2 X, X -> B: a conserved sum gives an eigenvalue 0
        let a = [-1e8, 0.0, 1e4, 1e8, -1.0, 0.0, 0.0, 1.0, -1e4];
        for error in [1e-14, 1e-9, 1e-7] {
            assert_eq!(known(3, &a, 0, 0.0, error), 0.0);
            // the same beside growth at the rate 1e-3 in B
            let mut b = a;
            b[4] = -1.0 + 1e-3;
            if error < 1e-8 {
                let got = known(3, &b, 0, 0.0, error);
                assert!((got / 1e-3 - 1.0).abs() < 0.01, "{error:e} {got:e}");
            } else {
                // too small beside such errors: reported as uncertain
                let (sure, slow) = rightmost(3, &b, 0, 0.0, error).unwrap();
                assert!(sure == 0.0 && slow.len() == 1 && slow[0].off > slow[0].rate && slow[0].v.len() < 3);
            }
            assert_eq!(known(3, &b, 0, 2e-3, error), 0.0);
        }
        // absent (0 with derivative 0), it does not grow; with one of the three present it does
        assert_eq!(known(1, &[5.0], 1, 0.0, 1e-9), 0.0);
        assert_eq!(known(2, &[5.0, 0.0, 1.0, -1.0], 2, 0.0, 1e-9), 5.0);
        // 0 now, but fed by the other
        assert_eq!(known(2, &[5.0, 1.0, 0.0, -1.0], 1, 0.0, 1e-9), 5.0);
        // what is within the error of the entries is not reported: two rows that nearly cancel
        let c = [-1.0, 1.0, 1.0, -1.0 + 1e-8];
        assert_eq!(known(2, &c, 0, 0.0, 1e-7), 0.0);
        assert!((known(2, &c, 0, 0.0, 1e-9) / 5e-9 - 1.0).abs() < 0.01);
    }

    #[test]
    fn certain_and_uncertain() {
        // [-1 1; 1 -1 + x]: the norm is 2, an eigenvalue x/2
        let look = |x: f64| rightmost(2, &[-1.0, 1.0, 1.0, -1.0 + x], 0, 0.0, 1e-9).unwrap();
        // a hundred times the errors, but this matrix may be ill-conditioned: judged by its vectors
        let (sure, slow) = look(4e-7);
        assert!(sure == 0.0 && slow.len() == 1 && (slow[0].rate / 2e-7 - 1.0).abs() < 1e-3 && slow[0].off < 1e-8);
        // 10^4 times the errors: certain
        let (sure, _) = look(4e-5);
        assert!((sure / 2e-5 - 1.0).abs() < 1e-3);
        // a pair 1 +- i beside an exchange at 1e7
        let k = 1e7;
        let (sure, slow) = rightmost(3, &[2.0 - k, -2.0, k, 1.0, 1.0, 0.0, k, 0.0, -k], 0, 0.0, 1e-9).unwrap();
        assert!(sure == 0.0 && slow.len() == 1 && slow[0].v.len() == 2 && (slow[0].rate - 1.0).abs() < 1e-5, "{}", slow[0].rate);
    }

    /// Rates, uncertainties and what is certain, by hand: |y|^T E |x| / |y^T x| for each eigenvalue.
    #[test]
    fn judged_by_hand() {
        let unit = |k: usize| (0..k).map(|i| (0..k).map(|j| (i == j) as u8 as f64).collect::<Vec<f64>>()).collect::<Vec<_>>();
        // b and e by columns
        let judge = |b: &[Vec<f64>], e: &[Vec<f64>]| {
            let k = b.len();
            let mut s = Slow { block: (0..k).collect(), v: unit(k), left: unit(k), rate: 0.0, off: 0.0, sure: 0.0 };
            s.judge(b, e);
            (s.rate, s.off, s.sure)
        };
        let near = |a: (f64, f64, f64), b: (f64, f64, f64)| assert!((a.0 - b.0).abs() + (a.1 - b.1).abs() + (a.2 - b.2).abs() < 1e-9, "{a:?} {b:?}");
        near(judge(&[vec![2.0]], &[vec![0.5]]), (2.0, 0.5, 2.5));
        // the doubt belongs to the other mode
        near(judge(&[vec![1.0, 0.0], vec![0.0, -5.0]], &[vec![0.1, 0.0], vec![0.0, 3.0]]), (1.0, 3.0, 1.1));
        // [1 10; 0 -1]: x = (1, 0), y = (1, 5), so 0.01 in the first column counts 6 times
        near(judge(&[vec![1.0, 0.0], vec![10.0, -1.0]], &[vec![0.01, 0.01], vec![2.0, 0.0]]), (1.0, 2.01, 1.06));
        // 1 +- 2 i beside -5
        near(judge(&[vec![1.0, -2.0, 0.0], vec![2.0, 1.0, 0.0], vec![0.0, 0.0, -5.0]], &[vec![0.1, 0.0, 0.0], vec![0.0, 0.1, 0.0], vec![0.0, 0.0, 3.0]]), (1.0, 3.0, 1.1));
        // nothing is certain
        near(judge(&[vec![1.0]], &[vec![1.5]]), (1.0, 1.5, 0.0));
    }

    /// The slow modes are taken up to a gap of a factor 4.
    #[test]
    fn slow_modes_up_to_a_gap() {
        for (sizes, k) in [([8.0, 30.0, 1000.0], 2), ([8.0, 40.0, 1000.0], 1), ([8.0, 30.0, 110.0], 3)] {
            let values = sizes.map(|x| (x, 0.0));
            let a = [sizes[0], 0.0, 0.0, 0.0, sizes[1], 0.0, 0.0, 0.0, sizes[2]];
            assert_eq!(Slow::new(&values, 1.0, vec![1.0; 3], &a, &[0, 1, 2], 1e-9).v.len(), k);
        }
    }

    /// Not balanced: a small entry below the diagonal matters if the one above is large.
    #[test]
    fn negligible_or_not() {
        let mut got = vec![];
        assert!(qr(2, &mut [1.0, 1e8, 1e-17, 1.0], |re, _| got.push(re)));
        got.sort_by(f64::total_cmp);
        assert!((got[1] - 1.0 - 1e-9f64.sqrt()).abs() < 1e-12 && (1.0 - got[0] - 1e-9f64.sqrt()).abs() < 1e-12, "{got:?}");
    }

    #[test]
    fn proofs_are_right() {
        let mut s = 3;
        let (mut held, mut room) = ([0; 2], vec![]);
        for case in 0..4000 {
            let n = 1 + case % 6;
            let a: Vec<f64> = (0..n * n).map(|k| random(&mut s) * 10f64.powf(3.0 * random(&mut s)) - if k % (n + 1) == 0 { 30.0 } else { 0.0 }).collect();
            let dir = if case % 5 == 0 { -1.0 } else { 1.0 };
            let turned: Vec<f64> = a.iter().map(|x| dir * x).collect();
            let mut most = f64::NEG_INFINITY;
            assert!(each(n, &turned, |re, _, _| most = most.max(re)));
            // m = 1 + v v^T; m^-1 a = a - v (v^T a) / (1 + v^T v)
            let v: Vec<f64> = (0..n).map(|_| random(&mut s)).collect();
            let m: Vec<f64> = (0..n * n).map(|k| v[k / n] * v[k % n] + if k / n == k % n { 1.0 } else { 0.0 }).collect();
            let q = 1.0 + dot(&v, &v);
            let b: Vec<f64> = (0..n * n).map(|k| turned[k] - v[k / n] * (0..n).map(|i| v[i] * turned[i * n + k % n]).sum::<f64>() / q).collect();
            let mut with = f64::NEG_INFINITY;
            assert!(each(n, &b, |re, _, _| with = with.max(re)));
            for x in [1e-3, 1.0, 30.0, 1e3] {
                if below(n, dir, &a, x, 0.0, &mut room) {
                    held[0] += 1;
                    assert!(most < x * (1.0 + 1e-9), "{n} {a:?} {x}");
                }
                if proved(n, dir, &a, &m, x, 0.0, &mut room) {
                    held[1] += 1;
                    assert!(with < x * (1.0 + 1e-9), "{n} {a:?} {m:?} {x}");
                }
            }
        }
        assert!(held[0] > 4000 && held[1] > 4000, "{held:?}");
        // the errors of the entries count
        assert!(bound(2, 1.0, &[-1e6, 1e6, 1e6, -1e6], 0.0) == 0.0 && (bound(2, 1.0, &[-1e6, 1e6, 1e6, -1e6], 1e-6) - 2.0).abs() < 1e-6);
        assert!(below(2, 1.0, &[-1e6, 1e6, 1e6, -1e6], 1.0, 1e-8, &mut room) && !below(2, 1.0, &[-1e6, 1e6, 1e6, -1e6], 1.0, 1e-6, &mut room));
        assert!(proved(1, 1.0, &[-1.0], &[1.0], 1.0, 0.0, &mut room) && !proved(1, 1.0, &[-1e6], &[1.0], 1e6, 3.0, &mut room));
        assert!(!below(1, 1.0, &[-1e6], 1.0, 2.0, &mut room));
        assert!(!below(1, 1.0, &[f64::NAN], 1.0, 0.0, &mut room) && !proved(1, 1.0, &[f64::NAN], &[1.0], 1.0, 0.0, &mut room));
    }

    #[test]
    fn outer_values_of_a_large_matrix() {
        // decay from 0 to -1e6 and one growing mode of rate 3e4
        let n = 200;
        let d: Vec<f64> = (0..n).map(|i| if i == 77 { 3e4 } else { -1e6 * (i as f64 / n as f64).powi(2) }).collect();
        let mut s = 9;
        let start: Vec<f64> = (0..n).map(|_| random(&mut s)).collect();
        // seen through 1 / (1 - h x)
        let h = 1e-4;
        let mut seen = vec![];
        assert!(arnoldi(12, &start, |x| Ok::<(), ()>(x.iter_mut().zip(&d).for_each(|(x, d)| *x /= 1.0 - h * d)), |re, _, r| if r < 1e-3 * re.abs() { seen.push((1.0 - 1.0 / re) / h) }).unwrap());
        assert!(seen.iter().any(|x| (x / 3e4 - 1.0).abs() < 1e-6), "{seen:?}");
        assert!(!arnoldi(5, &start, |x| Ok::<(), ()>(x.fill(f64::NAN)), |_, _, _| {}).unwrap());
        let mut zero = vec![];
        assert!(arnoldi(5, &start, |x| Ok::<(), ()>(x.fill(0.0)), |re, im, _| zero.push((re, im))).unwrap());
        assert!(zero.iter().all(|z| *z == (0.0, 0.0)));
    }
}
