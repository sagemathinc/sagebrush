//! Independent checks of a quadratic program's answer. No code is shared with the solver.
//! A checker only: it never ships, and it was not compared with any text.
//! It takes G as positive definite (the solver's factorisation says so; check/exact.py decides it in fractions).
//!
//! All sums are formed without rounding in a fixed-point accumulator that spans the whole range of products of two f64
//! (Kulisch's "long accumulator", written here from its definition: a sum of integers times 2^-2148).

use std::cmp::Ordering;

const WORDS: usize = 70;

/// An exact sum of f64 and of products of two f64: a two's complement integer times 2^-2148.
#[derive(Clone)]
pub struct Exact([u64; WORDS]);

impl Default for Exact {
    fn default() -> Self {
        Exact([0; WORDS])
    }
}

/// x = sign * mantissa * 2^exponent
fn parts(x: f64) -> (bool, u64, i32) {
    assert!(x.is_finite(), "not finite");
    let bits = x.to_bits();
    let e = ((bits >> 52) & 0x7ff) as i32;
    let f = bits & ((1 << 52) - 1);
    if e == 0 { (x < 0.0, f, -1074) } else { (x < 0.0, f | 1 << 52, e - 1075) }
}

impl Exact {
    pub fn product(&mut self, a: f64, b: f64) {
        let ((sa, ma, ea), (sb, mb, eb)) = (parts(a), parts(b));
        let m = ma as u128 * mb as u128;
        if m == 0 {
            return;
        }
        let at = (ea + eb + 2148) as usize;
        let (word, bit) = (at / 64, at % 64);
        let low = m << bit;
        let high = if bit == 0 { 0 } else { (m >> (128 - bit)) as u64 };
        self.combine(word, [low as u64, (low >> 64) as u64, high], sa != sb);
    }
    pub fn add(&mut self, a: f64) {
        self.product(a, 1.0);
    }
    fn combine(&mut self, word: usize, v: [u64; 3], minus: bool) {
        let mut carry = false;
        for (k, w) in self.0[word..].iter_mut().enumerate() {
            let t = v.get(k).copied().unwrap_or(0);
            if k >= 3 && !carry {
                break;
            }
            let (x, c1) = if minus { w.overflowing_sub(t) } else { w.overflowing_add(t) };
            let (y, c2) = if minus { x.overflowing_sub(carry as u64) } else { x.overflowing_add(carry as u64) };
            *w = y;
            carry = c1 | c2;
        }
    }
    pub fn sign(&self) -> Ordering {
        if self.0[WORDS - 1] >> 63 == 1 {
            Ordering::Less
        } else if self.0.iter().all(|&w| w == 0) {
            Ordering::Equal
        } else {
            Ordering::Greater
        }
    }
    /// The value, truncated to about 64 bits; 0 only when the sum is 0, else at least 2^-1074.
    pub fn value(&self) -> f64 {
        let neg = self.sign() == Ordering::Less;
        let mut w = self.0;
        if neg {
            let mut carry = true;
            for x in &mut w {
                let (y, c) = (!*x).overflowing_add(carry as u64);
                *x = y;
                carry = c;
            }
        }
        let Some(top) = w.iter().rposition(|&x| x != 0) else { return 0.0 };
        let scale = |k: usize| {
            let e = 64 * k as i32 - 2148;
            (2f64.powi(e / 2), 2f64.powi(e - e / 2)) // the exponent alone can leave the range
        };
        let word = |k: usize| w[k] as f64 * scale(k).0 * scale(k).1;
        let v = (word(top) + if top > 0 { word(top - 1) } else { 0.0 }).max(f64::from_bits(1));
        if neg { -v } else { v }
    }
}

/// minimise (1/2) x'Gx - a'x, c_i'x = b_i for i < me, c_i'x >= b_i for the others; g (n x n) and c (n x m) by columns.
#[derive(Clone, Debug, Default)]
pub struct Qp {
    pub n: usize,
    pub g: Vec<f64>,
    pub a: Vec<f64>,
    pub c: Vec<f64>,
    pub b: Vec<f64>,
    pub me: usize,
}

#[derive(Clone, Copy, Debug)]
pub struct Report {
    pub violation: f64,
    pub stationarity: f64,
    /// sum_i u_i (c_i'x - b_i)
    pub slackness: f64,
    pub objective: f64,
    /// Of [`Qp::check_optimal`]
    pub gap_ratio: f64,
}

impl Qp {
    pub fn m(&self) -> usize {
        self.b.len()
    }

    /// X: max_k sqrt(g_kk) |x_k|, or the smallest nonzero |a_j| / sqrt(g_jj) or |b_i| / sqrt(sum_j c_ij^2 / g_jj) if that is less.
    fn whole(&self, x: &[f64]) -> f64 {
        let root = |k: usize| self.g[k * self.n + k].sqrt();
        let most = x.iter().enumerate().map(|(k, x)| root(k) * x.abs()).fold(0.0, f64::max);
        let across = |i: usize| (0..self.n).map(|j| (self.c[i * self.n + j] / root(j)).powi(2)).sum::<f64>().sqrt();
        let sides = self.b.iter().enumerate().filter(|b| *b.1 != 0.0).map(|(i, b)| (b, across(i))).filter(|b| b.1 > 0.0).map(|(b, w)| b.abs() / w);
        sides.chain(self.a.iter().enumerate().filter(|a| *a.1 != 0.0).map(|(j, a)| a.abs() / root(j))).fold(most, f64::min)
    }

    /// Entry j of 2 (G x - a - C u) and, twice, the sum of the absolute values of its terms and of 2^-32 sqrt(g_jj) X.
    fn stationarity(&self, x: &[f64], u: &[f64], whole: f64, j: usize) -> (f64, f64) {
        let (n, mut s, mut size) = (self.n, Exact::default(), 2f64.powi(-31) * self.g[j * self.n + j].sqrt() * whole);
        let mut put = |p: f64, q: f64| {
            s.product(p, q);
            size += (p * q).abs();
        };
        for i in 0..n {
            put(self.g[i * n + j], x[i]);
            put(self.g[j * n + i], x[i]);
        }
        put(-2.0, self.a[j]);
        for (i, &u) in u.iter().enumerate() {
            put(-2.0 * self.c[i * n + j], u);
        }
        (s.value(), size)
    }

    /// The largest relative error of an entry of G x - a - C u, for any x and u.
    pub fn worst_stationarity(&self, x: &[f64], u: &[f64]) -> f64 {
        let whole = self.whole(x);
        (0..self.n).map(|j| self.stationarity(x, u, whole, j)).filter(|r| r.0 != 0.0).fold(0.0, |t, (r, size)| t.max(r.abs() / size))
    }

    /// b'w
    pub fn margin(&self, w: &[f64]) -> f64 {
        let mut s = Exact::default();
        self.b.iter().zip(w).for_each(|(&b, &w)| s.product(b, w));
        s.value()
    }

    fn slack(&self, x: &[f64], i: usize) -> (Exact, f64) {
        let (mut s, mut size) = (Exact::default(), self.b[i].abs());
        s.add(-self.b[i]);
        for (&c, &x) in self.c[i * self.n..].iter().zip(x) {
            s.product(c, x);
            size += (c * x).abs();
        }
        (s, size)
    }

    /// The optimality conditions, from the data alone: G x - a = C u, feasibility, u_i >= 0 and u_i = 0 or c_i'x = b_i,
    /// each up to `tol` times the sum of the absolute values of its own terms, and an entry of G x - a - C u also 2^-32 sqrt(g_jj) X, see `whole`. These terms contain x and u, so
    /// that an answer that is large enough would pass; therefore also `gap_ratio` <= `gap`, which is measured on the data and the objective.
    pub fn check_optimal(&self, x: &[f64], u: &[f64], tol: f64, gap: f64) -> Result<Report, String> {
        if x.len() != self.n || u.len() != self.m() {
            return Err("wrong length".into());
        }
        if x.iter().chain(u).chain(&self.g).chain(&self.a).chain(&self.c).chain(&self.b).any(|v| !v.is_finite()) {
            return Err("not finite".into());
        }
        if (0..self.n).any(|j| self.g[j * self.n + j] <= 0.0) {
            return Err("a diagonal entry of G is not positive".into());
        }
        // written so that a NaN tolerance or an infinite size refuses
        let within = |v: f64, size: f64| v.abs() <= tol * size && size < f64::INFINITY && tol < 1.0;
        let mut out = Report { violation: 0.0, stationarity: 0.0, slackness: 0.0, objective: 0.0, gap_ratio: 0.0 };
        let mut slackness = Exact::default();
        for i in 0..self.m() {
            let (s, size) = self.slack(x, i);
            let v = s.value();
            if i >= self.me && u[i] < 0.0 {
                return Err(format!("multiplier {i} is negative: {:e}", u[i]));
            }
            let off = if i < self.me || u[i] != 0.0 { v.abs() } else { (-v).max(0.0) };
            if !within(off, size) {
                return Err(format!("constraint {i}: off by {off:e}, size {size:e}"));
            }
            out.violation = out.violation.max(if off > 0.0 { off / size } else { 0.0 });
            slackness.product(v, u[i]);
        }
        let whole = self.whole(x);
        for j in 0..self.n {
            let (r, size) = self.stationarity(x, u, whole, j);
            if !within(r, size) {
                return Err(format!("stationarity {j}: {r:e}, size {size:e}"));
            }
            out.stationarity = out.stationarity.max(if r != 0.0 { r.abs() / size } else { 0.0 });
        }
        out.slackness = slackness.value();
        out.objective = self.objective(x);
        out.gap_ratio = self.gap_ratio(x, u, out.objective).ok_or("G is not positive definite")?;
        if !out.objective.is_finite() || out.gap_ratio.is_nan() || out.gap_ratio > gap {
            return Err(format!("gap ratio {:e}", out.gap_ratio));
        }
        Ok(out)
    }

    /// Refuses when x must move by more than `limit` of its size if side i moves by eps t_i sign(u_i), t_i = sum_j |c_ij| (|x_j| + |x0_j|) + |b_i|, x0 = G^-1 a, for every i with
    /// u_i != 0. The working set isn't needed: whatever move d of x follows these sides, (C u)'d = sum_i |u_i| eps t_i. With |d_j| <= s (|x_j| + 1e-6 X) in the
    /// units 1 / sqrt(g_jj), X the largest |x_j| or |x0_j| there, s is at least that sum over sum_j |(C u)_j| (|x_j| + 1e-6 X). A lower bound: 0 says nothing.
    pub fn check_sensitivity(&self, x: &[f64], u: &[f64], limit: f64) -> Result<(), String> {
        let s = self.least_sensitivity(x, u);
        if s <= limit { Ok(()) } else { Err(format!("x moves by {s:e} of its size at least")) }
    }

    pub fn least_sensitivity(&self, x: &[f64], u: &[f64]) -> f64 {
        let n = self.n;
        let root: Vec<f64> = (0..n).map(|j| self.g[j * n + j].sqrt()).collect();
        if x.iter().chain(u).any(|v| !v.is_finite()) {
            return f64::NAN;
        }
        let start = self.solve(&self.a, &root);
        let top = (0..n).map(|j| root[j] * x[j].abs().max(start[j].abs())).fold(0.0, f64::max);
        let far: Vec<f64> = x.iter().zip(&start).map(|(x, s)| x.abs() + s.abs()).collect();
        let work: f64 = (0..self.m()).filter(|&i| u[i] != 0.0).map(|i| f64::EPSILON * self.slack(&far, i).1 * u[i].abs()).sum();
        let mut room = 0.0;
        for j in 0..n {
            let mut net = Exact::default();
            u.iter().enumerate().for_each(|(i, &u)| net.product(self.c[i * n + j], u));
            room += net.value().abs() / root[j] * (root[j] * x[j].abs() + 1e-6 * top);
        }
        if work == 0.0 { 0.0 } else if room.is_finite() { work / room } else { f64::NAN }
    }

    /// (sum |u_i (c_i'x - b_i)| + r'G^-1 r / 2) / (D + |objective|), r = G x - a - C u, D the largest a_j^2 / g_jj and b_i^2 / sum_j (c_ij^2 / g_jj),
    /// i over the equations and the constraints with u_i != 0: a bound that plays no part in the answer must not excuse a gap.
    /// For any z, z'r - z'G z / 2 is at most r'G^-1 r / 2, and equal for z = G^-1 r: evaluated without rounding at an approximate z.
    /// `None` when that z shows z'G z < 0.
    fn gap_ratio(&self, x: &[f64], u: &[f64], objective: f64) -> Option<f64> {
        let n = self.n;
        let root: Vec<f64> = (0..n).map(|j| self.g[j * n + j].sqrt()).collect();
        let mut size = (0..n).map(|j| self.a[j].abs() / root[j]).fold(0.0, f64::max);
        for (i, b) in self.b.iter().enumerate() {
            let across = (0..n).map(|j| (self.c[i * n + j] / root[j]).powi(2)).sum::<f64>().sqrt();
            if across > 0.0 && (i < self.me || u[i] != 0.0) {
                size = size.max(b.abs() / across);
            }
        }
        let r: Vec<f64> = (0..n).map(|j| self.stationarity(x, u, 0.0, j).0 / 2.0).collect();
        let z = self.solve(&r, &root);
        if (Qp { a: vec![0.0; n], ..self.clone() }).objective(&z) < 0.0 {
            return None;
        }
        let rest = -Qp { a: r, ..self.clone() }.objective(&z);
        if !rest.is_finite() || !size.is_finite() {
            return Some(f64::INFINITY); // a quotient by infinity, or the largest of 0 and -inf, would hide a gap
        }
        let top = (0..self.m()).filter(|&i| u[i] != 0.0).fold(rest.max(0.0), |t, i| t + (self.slack(x, i).0.value() * u[i]).abs());
        Some(if top == 0.0 { 0.0 } else { top / size / size / (1.0 + objective.abs() / size / size) })
    }

    /// About G^-1 r, by elimination in the units of the diagonal; pivots of a nearly singular G are kept above 1e-17.
    fn solve(&self, r: &[f64], root: &[f64]) -> Vec<f64> {
        let n = self.n;
        let mut t: Vec<Vec<f64>> = (0..n).map(|i| (0..n).map(|j| (0.5 * self.g[i * n + j] + 0.5 * self.g[j * n + i]) / root[i] / root[j]).chain([r[i] / root[i]]).collect()).collect();
        for k in 0..n {
            let row = t[k].clone();
            for line in &mut t[k + 1..] {
                let f = line[k] / row[k].max(1e-17);
                line[k..].iter_mut().zip(&row[k..]).for_each(|(v, p)| *v -= f * p);
            }
        }
        let mut z = vec![0.0; n];
        for k in (0..n).rev() {
            let rest: f64 = (k + 1..n).map(|j| t[k][j] * z[j]).sum();
            z[k] = (t[k][n] - rest) / t[k][k].max(1e-17);
        }
        z.iter().zip(root).map(|(z, s)| z / s).collect()
    }

    /// (1/2) x'Gx - a'x: the products x_i x_j are split so that every term is exact, but for the last bit of a product of two lower halves (27 bits each).
    pub fn objective(&self, x: &[f64]) -> f64 {
        let mut s = Exact::default();
        for j in 0..self.n {
            s.product(-self.a[j], x[j]);
            for i in 0..self.n {
                // g x_j = p exactly in two halves of x_j and g
                for g in halves(self.g[j * self.n + i]) {
                    for v in halves(x[j]) {
                        s.product(0.5 * (g * v), x[i]);
                    }
                }
            }
        }
        s.value()
    }

    /// The three relations of an infeasibility vector: w_i >= 0 for inequalities, b'w > 0, and C w = 0 as far as it goes:
    /// a feasible x satisfies b'w <= x'C w <= max |x_j| sum_j |(C w)_j|, so max |x_j| >= b'w / sum_j |(C w)_j| >= radius.
    pub fn check_infeasible(&self, w: &[f64], radius: f64) -> Result<(), String> {
        if w.len() != self.m() || w.iter().chain(&self.c).chain(&self.b).any(|v| !v.is_finite()) {
            return Err("wrong length or not finite".into());
        }
        if let Some(i) = (self.me..self.m()).find(|&i| w[i] < 0.0) {
            return Err(format!("entry {i} is negative"));
        }
        let mut margin = Exact::default();
        self.b.iter().zip(w).for_each(|(&b, &w)| margin.product(b, w));
        if margin.sign() != Ordering::Greater {
            return Err("b'w is not positive".into());
        }
        let mut total = 0.0;
        for j in 0..self.n {
            let mut s = Exact::default();
            w.iter().enumerate().filter(|(_, &v)| v != 0.0).for_each(|(i, &v)| s.product(self.c[i * self.n + j], v));
            total += s.value().abs();
        }
        // outside the normal range `value` is no longer the sum, and inf / inf would refuse nothing
        let margin_ok = margin.value() >= f64::MIN_POSITIVE && margin.value() < f64::INFINITY;
        if radius.is_nan() || radius <= 0.0 || (total > 0.0 && !(margin_ok && margin.value() / total >= radius)) {
            return Err(format!("b'w = {:e}, |C w| = {total:e} do not give radius {radius:e}", margin.value()));
        }
        Ok(())
    }

    /// The exact solution of a small problem with integer data, by trying every working set (all equations plus some
    /// inequalities) in integer arithmetic. `None` when the problem is infeasible. The minimiser of a feasible strictly convex
    /// problem has multipliers supported on independent normals, so the search is complete. Of dependent equations a largest independent
    /// set takes part; the others are only tested.
    pub fn brute(&self) -> Option<Vec<(i128, i128)>> {
        let (n, m, me) = (self.n, self.m(), self.me);
        assert!(m <= 16);
        let int = |v: f64| {
            assert!(v.fract() == 0.0 && v.abs() < 1e6);
            v as i128
        };
        let mut basis: Vec<usize> = Vec::new();
        for i in 0..me {
            // independent of the rows so far: their Gram determinant isn't 0
            let try_: Vec<usize> = basis.iter().copied().chain([i]).collect();
            let row = |i: usize| self.c[i * n..(i + 1) * n].iter().map(|&v| int(v));
            let mut gram: Vec<Vec<i128>> = try_.iter().map(|&p| try_.iter().map(|&q| row(p).zip(row(q)).map(|(a, b)| a * b).sum()).chain([0]).collect()).collect();
            if bareiss(&mut gram).is_some() {
                basis = try_;
            }
        }
        'sets: for mask in 0u32..1 << (m - me) {
            let set: Vec<usize> = basis.iter().copied().chain((me..m).filter(|i| mask >> (i - me) & 1 == 1)).collect();
            if set.len() > n {
                continue;
            }
            // [G -A; A' 0] (x, u) = (a, b)
            let size = n + set.len();
            let mut t = vec![vec![0i128; size + 1]; size];
            for i in 0..n {
                for j in 0..n {
                    t[i][j] = int(self.g[j * n + i]);
                }
                t[i][size] = int(self.a[i]);
                for (k, &c) in set.iter().enumerate() {
                    t[i][n + k] = -int(self.c[c * n + i]);
                    t[n + k][i] = int(self.c[c * n + i]);
                }
            }
            for (k, &c) in set.iter().enumerate() {
                t[n + k][size] = int(self.b[c]);
            }
            let Some(det) = bareiss(&mut t) else { continue };
            let sol: Vec<i128> = t.iter().map(|r| r[size] * det.signum()).collect();
            let det = det.abs();
            for (k, &c) in set.iter().enumerate() {
                if c >= me && sol[n + k] < 0 {
                    continue 'sets;
                }
            }
            for i in 0..m {
                let v: i128 = (0..n).map(|j| int(self.c[i * n + j]) * sol[j]).sum::<i128>() - int(self.b[i]) * det;
                if v < 0 || (i < me && v != 0) {
                    continue 'sets;
                }
            }
            return Some(sol[..n].iter().map(|&v| (v, det)).collect());
        }
        None
    }
}

/// x as a sum of two numbers of at most 27 significant bits.
fn halves(x: f64) -> [f64; 2] {
    let top = f64::from_bits(x.to_bits() & !((1 << 27) - 1));
    [top, x - top]
}

/// Fraction-free elimination (Gauss-Jordan-Bareiss) of [T | rhs]: afterwards T = det I and the last column is det * solution.
fn bareiss(t: &mut [Vec<i128>]) -> Option<i128> {
    let n = t.len();
    let mut last = 1i128;
    for c in 0..n {
        let p = (c..n).find(|&r| t[r][c] != 0)?;
        if p != c {
            t.swap(p, c);
            t[c].iter_mut().for_each(|v| *v = -*v);
        }
        let row = t[c].clone();
        for (r, line) in t.iter_mut().enumerate() {
            if r != c {
                let f = line[c];
                line.iter_mut().zip(&row).for_each(|(v, q)| *v = (*v * row[c] - f * q) / last);
            }
        }
        last = row[c];
    }
    Some(last)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn exact_sums() {
        let mut s = Exact::default();
        for v in [1e300, 1.0, 5e-324, -1e300, -1.0] {
            s.add(v);
        }
        assert_eq!((s.value(), s.sign()), (5e-324, Ordering::Greater));
        s.product(-5e-324, 1.0);
        assert_eq!(s.sign(), Ordering::Equal);
        s.product(1e-200, -1e-200);
        assert_eq!(s.sign(), Ordering::Less);
        s.product(1e200, 1e200);
        s.product(-1e200, 1e200);
        s.product(0.1, 3.0);
        assert!((s.value() - 0.30000000000000004).abs() < 1e-16);
        s.product(-1e10, 1e-3);
        assert!((s.value() + 1e7 - 0.3).abs() < 1e-8);
    }

    /// The point nearest to (1, 2, -1) in three half-spaces; two of them hold with equality, 6u + v = 4 and u + 5v = 1.
    pub fn small() -> Qp {
        Qp {
            n: 3,
            g: vec![1., 0., 0., 0., 1., 0., 0., 0., 1.],
            a: vec![1., 2., -1.],
            c: vec![1., 1., 1., 2., -1., 1., 0., 1., 2.],
            b: vec![-4., 3., 1.],
            me: 0,
        }
    }

    #[test]
    fn broken_answers_are_refused() {
        let q = small();
        let exact = q.brute().unwrap();
        let x: Vec<f64> = exact.iter().map(|&(p, d)| p as f64 / d as f64).collect();
        assert_eq!(exact.iter().map(|&(p, d)| (p * 29, d)).map(|(p, d)| p / d).collect::<Vec<_>>(), [67, 41, -6]);
        // G x - a = C u with c_1 not active
        let u = vec![0.0, 19.0 / 29.0, 2.0 / 29.0];
        let r = q.check_optimal(&x, &u, 1e-14, 1.0).unwrap();
        assert!((r.objective + 48.0 / 29.0).abs() < 1e-15);
        // a negative multiplier, for the opposite constraint
        let mut t = q.clone();
        t.c[3..6].iter_mut().for_each(|v| *v = -*v);
        t.b[1] = -t.b[1];
        assert!(t.check_optimal(&x, &[0.0, -u[1], u[2]], 1e-14, 1.0).unwrap_err().contains("negative"));
        t.me = 3; // allowed for equations, but then the first constraint is violated
        assert!(t.check_optimal(&x, &[0.0, -u[1], u[2]], 1e-14, 1.0).unwrap_err().contains("constraint 0"));
        // one active constraint shifted: feasible, but not where its multiplier says
        let mut t = q.clone();
        t.b[1] -= 1e-3;
        assert!(t.check_optimal(&x, &u, 1e-10, 1.0).unwrap_err().contains("constraint 1"));
        t.b[1] += 2e-3;
        assert!(t.check_optimal(&x, &u, 1e-10, 1.0).is_err());
        // a point and a multiplier slightly off; a multiplier too many
        assert!(q.check_optimal(&[x[0] + 1e-9, x[1], x[2]], &u, 1e-10, 1.0).is_err());
        assert!(q.check_optimal(&x, &[0.0, u[1] * (1.0 + 1e-8), u[2]], 1e-10, 1.0).unwrap_err().contains("stationarity"));
        assert!(q.check_optimal(&x, &[1e-20, u[1], u[2]], 1e-10, 1.0).unwrap_err().contains("constraint 0"));
        assert!(q.check_optimal(&x, &u[..2], 1e-10, 1.0).is_err());
        assert!(q.check_optimal(&[f64::NAN, 1.0, 1.0], &u, 1e-10, 1.0).is_err());
        // the unconstrained minimiser violates a constraint
        assert!(q.check_optimal(&q.a, &[0.0; 3], 1e-10, 1.0).is_err());
    }

    #[test]
    fn the_limits_are_sharp() {
        // x >= 1 with x = 1 - k 2^-53: off by k 2^-53 of 2 - k 2^-53
        let q = Qp { n: 1, g: vec![1.0], a: vec![0.0], c: vec![1.0], b: vec![1.0], me: 0 };
        let e = 2f64.powi(-53);
        for k in [1.0, 3.0, 8.0, 1000.0] {
            let x = [1.0 - k * e];
            let tol = k * e / (2.0 - k * e);
            assert!(q.check_optimal(&x, &x, tol * (1.0 + 1e-9), 1.0).is_ok(), "{k}");
            assert!(q.check_optimal(&x, &x, tol * (1.0 - 1e-9), 1.0).is_err(), "{k}");
        }
        // a light constraint beside a heavy one, and a light term beside a heavy one in the same row
        let q = Qp { n: 2, g: vec![1., 0., 0., 1.], a: vec![1e9, 0.0], c: vec![1., 0., 0., 1.], b: vec![1e9, 1e-3], me: 0 };
        assert!(q.check_optimal(&[1e9, 1e-3], &[0.0, 1e-3], 1e-15, 1.0).is_ok());
        assert!(q.check_optimal(&[1e9, 0.9999e-3], &[0.0, 0.9999e-3], 1e-15, 1.0).unwrap_err().contains("constraint 1"));
        for tol in [f64::NAN, f64::INFINITY] {
            assert!(q.check_optimal(&[1e9, 1e-3], &[0.0, 1e-3], tol, 1.0).is_err());
        }
        for at in 0..4 {
            let mut t = q.clone();
            [&mut t.g, &mut t.a, &mut t.c, &mut t.b][at][0] = f64::NAN;
            assert!(t.check_optimal(&[1e9, 1e-3], &[0.0, 1e-3], 1e-10, 1.0).is_err());
            assert!(at < 2 || t.check_infeasible(&[1.0, 1.0], 1.0).is_err());
        }
        assert!(Qp { g: vec![1., 0., 0., -1.], ..q }.check_optimal(&[1e9, 1e-3], &[0.0, 1e-3], 1e-10, 1.0).is_err());
    }

    /// Each row is judged against its own terms: a small multiplier beside a large cost may be off by 4 eps of the cost, however large a part of itself that is.
    #[test]
    fn a_small_multiplier_may_be_off() {
        let q = Qp { n: 1, g: vec![1.0], a: vec![5.0], c: vec![1.0], b: vec![5.0 + 1e-6], me: 0 };
        let (x, e) = (5.0 + 1e-6, 4.0 * f64::EPSILON);
        for (part, good) in [(0.0, true), (1e-11, true), (3e-9, true), (1e-8, false)] {
            assert_eq!(q.check_optimal(&[x], &[(x - 5.0) * (1.0 + part)], e, 1e-10).is_ok(), good, "{part:e}");
        }
    }

    #[test]
    fn large_answers_are_refused() {
        // x_1 - x_2 = 1 stated twice, once rounded; the wrong point has every row and entry right to the rounding of its own terms
        let (h, e) = (2f64.powi(100), 2f64.powi(-52));
        let q = Qp { n: 2, g: vec![1., 0., 0., 1.], a: vec![0.; 2], c: vec![1., -1., 1., -1. + e], b: vec![1., 1.], me: 2 };
        q.check_optimal(&[0.5, -0.5], &[0.5, 0.0], 4.0 * e, 1e-10).unwrap();
        // x = h (1, 1): both rows are off by 1 or h e of terms 2 h; u = (h (2 - e) / e, -2 h / e)
        let u = [h * (2.0 - e) / e, -2.0 * h / e];
        assert!(q.check_optimal(&[h, h], &u, 4.0 * e, f64::INFINITY).is_ok());
        assert!(q.check_optimal(&[h, h], &u, 4.0 * e, 1e-10).unwrap_err().contains("gap ratio"));
        // two bounds that aren't active don't excuse a wrong point, however far they are
        for far in [-1e3, -1e6, -1e9, -1.7e9, -1e20] {
            let q = Qp { n: 2, g: vec![1., 0., 0., 1.], a: vec![0.; 2], c: vec![1., -1., 1., -1., 1., 0., 0., 1.], b: vec![1., 1., far, far], me: 2 };
            q.check_optimal(&[0.5, -0.5], &[0.5, 0., 0., 0.], 4.0 * e, 1e-10).unwrap();
            let r = q.check_optimal(&[100.5, 99.5], &[1e18, -1e18, 0., 0.], 4.0 * e, 1e-10);
            assert!(r.unwrap_err().contains("gap ratio"), "{far}");
        }
        // sharp: x = 1 - d for x >= 1, G = 1: |u s| = (1 - d) d against 1 + (1 - d)^2 / 2; and r'G^-1 r / 2 = d^2 / 2 for u off by d
        let q = Qp { n: 1, g: vec![1.0], a: vec![0.0], c: vec![1.0], b: vec![1.0], me: 0 };
        let d = 2f64.powi(-20);
        for (x, u, top) in [(1.0 - d, 1.0 - d, (1.0 - d) * d), (1.0, 1.0 + d, 0.5 * d * d)] {
            let limit = top / (1.0 + 0.5 * x * x);
            assert!(q.check_optimal(&[x], &[u], 1e-5, limit * (1.0 + 1e-9)).is_ok());
            assert!(q.check_optimal(&[x], &[u], 1e-5, limit * (1.0 - 1e-9)).unwrap_err().contains("gap ratio"));
        }
        // an objective, a size of the data or a change of x beyond f64 can't be judged: a quotient by infinity would be 0
        let q = Qp { n: 1, g: vec![1.0], a: vec![0.0], c: vec![1.0], b: vec![1e155], me: 0 };
        assert!(q.check_optimal(&[1e155], &[1e155], 1e-10, 1.0).is_err() && q.check_sensitivity(&[1e155], &[1e155], 1.0).is_err());
        let q = Qp { g: vec![1e-300], a: vec![1e200], b: vec![1.0], me: 1, ..q };
        assert!(q.check_optimal(&[1.0 + 1e-11], &[-1e200], 1e-10, 1.0).unwrap_err().contains("gap ratio"));
        // units: G = 4^k, C and b in other units
        for (k, l) in [(1e120, 1e-80), (1e-90, 1e70)] {
            let q = Qp { n: 1, g: vec![k], a: vec![0.0], c: vec![l], b: vec![l], me: 0 };
            let x = 1.0 - d;
            let r = q.check_optimal(&[x], &[k / l * x], 1e-5, 1.0).unwrap();
            assert!((r.gap_ratio / ((1.0 - d) * d / (1.0 + 0.5 * x * x)) - 1.0).abs() < 1e-9, "{r:?}");
        }
    }

    #[test]
    fn shaky_answers_are_refused() {
        // x >= 1, G = 4, a = 0: x = 1, u = 4, the side moves by 2 eps, and so does x; a = 2: x0 = 1/2, u = 2, the side moves by 5/2 eps
        let q = Qp { n: 1, g: vec![4.0], a: vec![0.0], c: vec![1.0], b: vec![1.0], me: 0 };
        let want = 2.0 * f64::EPSILON / (1.0 + 1e-6);
        assert!((q.least_sensitivity(&[1.0], &[4.0]) / want - 1.0).abs() < 1e-12);
        assert!(q.check_sensitivity(&[1.0], &[4.0], want * (1.0 + 1e-9)).is_ok() && q.check_sensitivity(&[1.0], &[4.0], want * (1.0 - 1e-9)).is_err());
        assert_eq!(q.least_sensitivity(&[0.0], &[0.0]), 0.0);
        let q = Qp { a: vec![2.0], ..q };
        assert!((q.least_sensitivity(&[1.0], &[2.0]) / (1.25 * want) - 1.0).abs() < 1e-12);
        // two huge multipliers that cancel, beside an unknown of 1e6 in no constraint: every row and the gap ratio pass
        let e = f64::EPSILON;
        let q = Qp { n: 3, g: vec![1., 0., 0., 0., 1., 0., 0., 0., 1.], a: vec![0., 0., 1e6], c: vec![1., 1., 0., 1., 1. + e, 0.], b: vec![1., 1.], me: 2 };
        q.check_optimal(&[1.0, 0.0, 1e6], &[1.0 + 1.0 / e, -1.0 / e], 4.0 * e, 1e-10).unwrap();
        assert!(q.check_sensitivity(&[1.0, 0.0, 1e6], &[1.0 + 1.0 / e, -1.0 / e], 1e-3).is_err());
        assert!(q.check_sensitivity(&[0.5, 0.5, 1e6], &[0.5, 0.0], 1e-6).is_ok());
        assert!(q.check_sensitivity(&[f64::NAN, 0.5, 1e6], &[0.5, 0.0], 1e-6).is_err());
    }

    #[test]
    fn broken_vectors_are_refused() {
        // x >= 1, -x >= 0, y >= 0
        let q = Qp { n: 2, g: vec![1., 0., 0., 1.], a: vec![0.; 2], c: vec![1., 0., -1., 0., 0., 1.], b: vec![1., 0., 0.], me: 0 };
        assert!(q.brute().is_none());
        let inf = f64::INFINITY;
        q.check_infeasible(&[1.0, 1.0, 0.0], inf).unwrap();
        assert!(q.check_infeasible(&[0.0, 1.0, 1.0], 1.0).unwrap_err().contains("not positive")); // b'w = 0
        assert!(q.check_infeasible(&[-1.0, -1.0, 0.0], 1.0).unwrap_err().contains("negative"));
        assert!(q.check_infeasible(&[1.0, 0.5, 0.0], 3.0).unwrap_err().contains("radius")); // C w = (1/2, 0): radius 2
        q.check_infeasible(&[1.0, 0.5, 0.0], 2.0).unwrap();
        assert!(q.check_infeasible(&[1.0, 1.0, 1e-300], inf).is_err());
        assert!(q.check_infeasible(&[1.0, 1.0], inf).is_err());
        // sums outside the range of f64: the radius is 1e-10 and 1e-70
        let one = Qp { n: 1, g: vec![1.0], a: vec![0.0], c: vec![1e100, -1e90], b: vec![1e90, 1e90], me: 0 };
        for (w, radius, good) in [(1.0, 0.9e-10, true), (1.0, 1e6, false), (1e290, 1e6, false), (1e200, 1e6, false)] {
            assert_eq!(one.check_infeasible(&[w, 0.0], radius).is_ok(), good, "{w:e}");
        }
        assert!(Qp { b: vec![1e-10, 0.0], ..one.clone() }.check_infeasible(&[1e290, 0.0], 1e-200).is_err()); // only |C w| overflows
        let one = Qp { c: vec![1e-20], b: vec![1e-90], ..one };
        for (w, radius, good) in [(1.0, 0.9e-70, true), (1.0, 1e-20, false), (1e-300, 1e-20, false)] {
            assert_eq!(one.check_infeasible(&[w], radius).is_ok(), good, "{w:e}");
        }
        // C w = (0, 2^-1132): below the range of f64, but not 0; and a row off by 2^-1100
        let (h, t) = (2f64.powi(-332), 2f64.powi(-800));
        let q = Qp { c: vec![h, 0., -1., t], b: vec![h, 0.], ..q };
        assert!(q.check_infeasible(&[1.0, h], inf).is_err());
        let q = Qp { c: vec![0., 2f64.powi(-600)], b: vec![0.], me: 1, ..q };
        assert!(q.check_optimal(&[0.0, 2f64.powi(-500)], &[0.0], 1e-10, 1.0).unwrap_err().contains("constraint 0"));
    }
}
