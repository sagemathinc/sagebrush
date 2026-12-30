//! Sums in twice the working precision, and the final test of a basis against the original data.

use crate::work::{Fault, Step, Work, ROUND};
use crate::{Crossover, Status};

/// A sum hi + lo.
#[derive(Clone, Copy, Default)]
pub(crate) struct Acc {
    hi: f64,
    lo: f64,
}

impl From<f64> for Acc {
    fn from(v: f64) -> Self {
        Acc { hi: v, lo: 0.0 }
    }
}

impl Acc {
    /// Adds a b: the product is split into its rounded value and its error, the sum likewise (TwoSum of Knuth; Ogita, Rump and Oishi 2005, algorithms 3.1 and 3.5).
    pub fn add(&mut self, a: f64, b: f64) {
        let p = a * b;
        let e = if cfg!(target_arch = "wasm32") { error_by_parts(a, b, p) } else { a.mul_add(b, -p) };
        let s = self.hi + p;
        let t = s - self.hi;
        self.lo += (self.hi - (s - t)) + (p - t) + e;
        self.hi = s;
    }
    pub fn value(&self) -> f64 {
        self.hi + self.lo
    }
}

/// a b - p for p = a * b, the number that `a.mul_add(b, -p)` gives: WebAssembly has no such instruction, and the function in
/// its place takes many times as long as this. (Ogita, Rump and Oishi 2005, algorithms 3.2 and 3.3, by Veltkamp and
/// Dekker; exact as long as nothing over- or underflows, which the range makes sure of.)
fn error_by_parts(a: f64, b: f64, p: f64) -> f64 {
    let safe = |v: f64| (1e-120..=1e120).contains(&v.abs());
    if !(safe(a) && safe(b)) {
        return if p == 0.0 && (a == 0.0 || b == 0.0) { 0.0 } else { a.mul_add(b, -p) };
    }
    let split = |v: f64| {
        let c = 134_217_729.0 * v;
        let high = c - (c - v);
        (high, v - high)
    };
    let ((a1, a2), (b1, b2)) = (split(a), split(b));
    // (+ 0.0: an exact product has the error 0, not -0)
    a2 * b2 - (((p - a1 * b1) - a2 * b1) - a1 * b2) + 0.0
}

/// c'x in twice the working precision; an infinity of the right sign if it is beyond the doubles, never NaN.
fn dot(c: &[f64], x: &[f64]) -> f64 {
    let sum = |by: f64| {
        let mut s = Acc::default();
        c.iter().zip(x).for_each(|(&c, &x)| s.add(c * by, x * by));
        s.value()
    };
    let v = sum(1.0);
    if v.is_finite() {
        return v;
    }
    // some term or partial sum is too large, though not always c'x itself. With each factor times 2^-540 no sum of 2^32 terms is
    let by = 2f64.powi(-540);
    sum(by) / by / by
}

impl Work<'_> {
    /// The basic solutions of the present basis, measured against the original program. The flag tells whether every
    /// violation is within its allowance.
    pub fn result(&mut self, input: &[f64], infeasible: usize) -> Step<(Crossover, bool)> {
        let (m, n) = (self.m, self.n);
        self.cwork.copy_from_slice(&self.cost);
        self.solve_primal()?;
        let mut y = self.solve_dual()?;
        let p = self.p;
        for (i, v) in y.iter_mut().enumerate() {
            *v /= self.scale[n + i];
        }
        let status = |j: usize| {
            if self.is_basic(j) {
                Status::Basic
            } else if self.x[j] == self.lo[j] {
                Status::Lower
            } else if self.x[j] == self.up[j] {
                Status::Upper
            } else {
                Status::Free
            }
        };
        let cols: Vec<Status> = (0..n).map(status).collect();
        // s_i = -(Ax)_i: the bounds change places
        let rows: Vec<Status> = (0..m)
            .map(|i| match status(n + i) {
                Status::Lower if self.lo[n + i] != self.up[n + i] => Status::Upper,
                Status::Upper => Status::Lower,
                s => s,
            })
            .collect();
        let x: Vec<f64> = (0..n).map(|j| self.x[j] * self.scale[j]).collect();
        let mut acts = vec![(Acc::default(), 0.0f64); m];
        let mut z = Vec::with_capacity(n);
        let mut good = true;
        let (mut primal, mut dual) = (0.0f64, 0.0f64);
        // violations are taken against the tolerance plus ROUND times the size of the terms
        let mut note = |violation: f64, size: f64, worst: &mut f64| {
            *worst = if violation.is_nan() { f64::NAN } else { worst.max(violation) };
            // also false for NaN
            good &= violation <= self.opts.tol + ROUND * size && size.is_finite();
        };
        for j in 0..n {
            let (idx, val) = p.a.column(j).unwrap_or((&[], &[]));
            let mut d = Acc::from(p.c[j]);
            let mut size = p.c[j].abs();
            for (&i, &v) in idx.iter().zip(val) {
                let i = i as usize;
                acts[i].0.add(v, x[j]);
                acts[i].1 += (v * x[j]).abs();
                d.add(-v, y[i]);
                size += (v * y[i]).abs();
            }
            let d = d.value();
            note(signs(d, cols[j], p.l[j] == p.u[j]), size, &mut dual);
            let (out, bound) = beyond(x[j], p.l[j], p.u[j]);
            note(out, bound, &mut primal);
            z.push(d);
        }
        let mut activity = Vec::with_capacity(m);
        for i in 0..m {
            let (w, size) = (acts[i].0.value(), acts[i].1);
            let (out, bound) = match rows[i] {
                Status::Lower => ((w - p.rl[i]).abs(), p.rl[i].abs()),
                Status::Upper => ((w - p.ru[i]).abs(), p.ru[i].abs()),
                Status::Free => (w.abs(), 0.0),
                Status::Basic => beyond(w, p.rl[i], p.ru[i]),
            };
            note(out, size + bound, &mut primal);
            note(signs(y[i], rows[i], p.rl[i] == p.ru[i]), 0.0, &mut dual);
            activity.push(w);
        }
        let total = n + m;
        let share = if total == 0 { 0.0 } else { infeasible as f64 / total as f64 };
        let r = Crossover {
            objective: dot(&p.c, &x),
            input_objective: dot(&p.c, input),
            cols, rows, x, activity, y, z,
            primal_pushes: self.primal_pushes,
            primal_pivots: self.primal_pivots,
            dual_pushes: self.dual_pushes,
            dual_pivots: self.dual_pivots,
            cleanup_pivots: self.cleanup,
            cleanup_share: share,
            far: share > self.opts.far_share,
            primal_violation: primal,
            dual_violation: dual,
        };
        if [r.primal_violation, r.dual_violation].iter().chain(&r.x).chain(&r.y).any(|v| !v.is_finite()) {
            return Err(Fault::Trouble);
        }
        Ok((r, good))
    }
}

/// How far v is outside [l, u], and the size of the bound it is measured against.
fn beyond(v: f64, l: f64, u: f64) -> (f64, f64) {
    if v < l {
        (l - v, l.abs())
    } else if v > u {
        (v - u, u.abs())
    } else {
        (if v.is_nan() { v } else { 0.0 }, 0.0)
    }
}

/// How far the reduced cost d is from the sign that the status asks for.
fn signs(d: f64, s: Status, fixed: bool) -> f64 {
    match s {
        _ if d.is_nan() => d,
        Status::Basic | Status::Free => d.abs(),
        _ if fixed => 0.0,
        Status::Lower => (-d).max(0.0),
        Status::Upper => d.max(0.0),
    }
}

#[cfg(test)]
mod tests {
    use super::{error_by_parts, Acc};

    #[test]
    fn the_error_of_a_product_is_that_of_a_fused_multiply_add() {
        let mut state = 1u64;
        let mut next = |wide: bool| {
            state ^= state << 13;
            state ^= state >> 7;
            state ^= state << 17;
            // any exponent, or one near 0; now and then few bits
            let bits = if state % 5 == 0 { state & !0xFFFF_FFFF } else { state };
            f64::from_bits(if wide { bits } else { bits & !(0x7FF << 52) | (1023 - 20 + state % 41) << 52 })
        };
        let special = [0.0, -0.0, 1.0, -1.0, 1e120, 1e-120, -1.1e120, 0.9e-120, f64::MAX, f64::MIN_POSITIVE, 5e-324];
        let given = special.iter().flat_map(|&a| special.map(|b| (a, b)));
        let drawn: Vec<(f64, f64)> = (0..200_000).map(|k| (next(k % 2 == 0), next(k % 2 == 0))).collect();
        for (a, b) in given.chain(drawn).filter(|e| (e.0 * e.1).is_finite()) {
            let p = a * b;
            assert_eq!(error_by_parts(a, b, p).to_bits(), a.mul_add(b, -p).to_bits(), "{a:e} {b:e}");
        }
    }

    #[test]
    fn sums_keep_what_doubles_lose() {
        let mut s = Acc::from(1e16);
        s.add(1.0, 1.0);
        s.add(-1.0, 1e16);
        assert_eq!(s.value(), 1.0);
        // (1 + 2^-30)^2 - 1 - 2^-29 = 2^-60
        let v = 1.0 + 2f64.powi(-30);
        let mut s = Acc::from(-1.0 - 2f64.powi(-29));
        s.add(v, v);
        assert_eq!(s.value(), 2f64.powi(-60));
    }
}
