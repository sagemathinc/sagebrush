//! Dense LU with partial pivoting after scaling rows and columns by powers of 2
//! (SPEC.md, "Linear algebra"). Matrices are row-major.

/// Counts the operations of long loops, and asks the caller after every 2 million of them whether to stop.
pub(crate) struct Meter<'a, E> {
    pub poll: &'a mut dyn FnMut() -> Result<(), E>,
    pub done: &'a mut usize,
}

impl<E> Meter<'_, E> {
    pub fn add(&mut self, operations: usize) -> Result<(), E> {
        *self.done += operations;
        if *self.done < 1 << 21 {
            return Ok(());
        }
        *self.done = 0;
        (self.poll)()
    }
}

/// Runs what takes a meter without one: for small matrices.
pub(crate) fn unmetered<T>(f: impl FnOnce(&mut Meter<std::convert::Infallible>) -> Result<T, std::convert::Infallible>) -> T {
    match f(&mut Meter { poll: &mut || Ok(()), done: &mut 0 }) {
        Ok(x) => x,
        Err(e) => match e {},
    }
}

pub(crate) struct Lu {
    n: usize,
    a: Vec<f64>,
    piv: Vec<usize>,
    /// row and column k of `a` are those of index order[k]
    order: Vec<usize>,
    /// the pattern `order` was made for, and room for the next one
    known: Vec<u64>,
    sets: Vec<u64>,
    work: Vec<f64>,
    row: Vec<f64>,
    col: Vec<f64>,
    negative: bool,
}

/// A power of 2 near 1/x for finite x > 0, within 2^-1000 to 2^1000.
pub(crate) fn inverse_power(x: f64) -> f64 {
    let e = ((x.to_bits() >> 52) & 0x7ff) as i32 - 1023; // -1023 for a subnormal x
    2f64.powi((-e).clamp(-1000, 1000))
}

/// For each row the set of columns with an entry that is not 0, the diagonal always.
fn pattern(n: usize, a: &[f64], sets: &mut Vec<u64>) {
    let words = n.div_ceil(64);
    sets.clear();
    sets.resize(n * words, 0);
    for (i, (r, q)) in a.chunks_exact(n).zip(sets.chunks_exact_mut(words)).enumerate() {
        for (r, q) in r.chunks(64).zip(q.iter_mut()) {
            *q = r.iter().rev().fold(0, |s, x| s << 1 | u64::from(*x != 0.0));
        }
        q[i / 64] |= 1 << (i % 64);
    }
}

/// reach[i]: the set of j that i leads to along entries a_ij that are not 0, i included (Warshall's
/// closure), `words` numbers of 64 bits for each i.
pub(crate) fn closure<E>(n: usize, a: &[f64], meter: &mut Meter<E>) -> Result<(usize, Vec<u64>), E> {
    let words = n.div_ceil(64);
    let mut reach = vec![];
    pattern(n, a, &mut reach);
    let mut from = vec![0; words];
    for k in 0..n {
        meter.add(n * words)?;
        from.copy_from_slice(&reach[k * words..(k + 1) * words]);
        for q in reach.chunks_exact_mut(words) {
            if q[k / 64] >> (k % 64) & 1 == 1 {
                q.iter_mut().zip(&from).for_each(|(q, f)| *q |= f);
            }
        }
    }
    Ok((words, reach))
}

impl Lu {
    pub fn new(n: usize) -> Lu {
        Lu { n, a: vec![0.0; n * n], piv: vec![0; n], order: vec![], known: vec![], sets: vec![], work: vec![0.0; n], row: vec![1.0; n], col: vec![1.0; n], negative: false }
    }

    /// `factor` for a small matrix.
    pub fn factor_small(&mut self, m: &[f64]) -> Option<f64> {
        unmetered(|meter| self.factor(m, meter))
    }

    /// Factors m. None: an entry is not finite, or a pivot is 0. Otherwise
    /// the smallest pivot divided by the largest.
    pub fn factor<E>(&mut self, m: &[f64], meter: &mut Meter<E>) -> Result<Option<f64>, E> {
        let n = self.n;
        meter.add(n * n)?;
        // An order in which m is block upper triangular: what i leads to contains what j leads to if i
        // leads to j. Elimination then never mixes the blocks, and zeros of a solution stay exact.
        pattern(n, m, &mut self.sets);
        if self.order.is_empty() || self.sets != self.known {
            self.order.clear();
            self.order.extend(0..n);
            if m.contains(&0.0) {
                let (words, reach) = closure(n, m, meter)?;
                let size: Vec<u32> = reach.chunks_exact(words).map(|q| q.iter().map(|x| x.count_ones()).sum()).collect();
                self.order.sort_by_key(|&i| std::cmp::Reverse(size[i]));
            }
            std::mem::swap(&mut self.known, &mut self.sets);
        }
        for (r, &i) in self.a.chunks_exact_mut(n).zip(&self.order) {
            r.iter_mut().zip(&self.order).for_each(|(x, &j)| *x = m[i * n + j]);
        }
        self.col.fill(0.0);
        for (r, s) in self.a.chunks_exact_mut(n).zip(&mut self.row) {
            let big = r.iter().fold(0.0f64, |b, x| if x.is_finite() { b.max(x.abs()) } else { f64::NAN });
            if !(big > 0.0) || r.iter().any(|x| !x.is_finite()) {
                return Ok(None);
            }
            *s = inverse_power(big);
            for (x, c) in r.iter_mut().zip(&mut self.col) {
                *x *= *s;
                *c = c.max(x.abs());
            }
        }
        for c in &mut self.col {
            if !(*c > 0.0) {
                return Ok(None);
            }
            *c = inverse_power(*c);
        }
        for r in self.a.chunks_exact_mut(n) {
            for (x, c) in r.iter_mut().zip(&self.col) {
                *x *= c;
            }
        }
        self.negative = false;
        let (mut small, mut large) = (f64::INFINITY, 0.0f64);
        for k in 0..n {
            meter.add((n - k) * (n - k))?;
            let mut p = k;
            for i in k + 1..n {
                if self.a[i * n + k].abs() > self.a[p * n + k].abs() {
                    p = i;
                }
            }
            self.piv[k] = p;
            if p != k {
                self.negative = !self.negative;
                let (top, bottom) = self.a.split_at_mut(p * n);
                top[k * n..(k + 1) * n].swap_with_slice(&mut bottom[..n]);
            }
            let d = self.a[k * n + k];
            if d == 0.0 || !d.is_finite() {
                return Ok(None);
            }
            self.negative ^= d < 0.0;
            small = small.min(d.abs());
            large = large.max(d.abs());
            let (top, bottom) = self.a.split_at_mut((k + 1) * n);
            let u = &top[k * n + k + 1..];
            for r in bottom.chunks_exact_mut(n) {
                if r[k] != 0.0 {
                    let l = r[k] / d;
                    r[k] = l;
                    for (x, y) in r[k + 1..].iter_mut().zip(u) {
                        *x -= l * y;
                    }
                }
            }
        }
        Ok(Some(small / large))
    }

    /// Whether the determinant is negative.
    pub fn negative(&self) -> bool {
        self.negative
    }

    pub fn solve(&mut self, y: &mut [f64]) {
        let n = self.n;
        let b = &mut self.work;
        for (b, &i) in b.iter_mut().zip(&self.order) {
            *b = y[i];
        }
        for (x, s) in b.iter_mut().zip(&self.row) {
            *x *= s;
        }
        // whole rows were exchanged, so all exchanges come before the substitution
        for (k, &p) in self.piv.iter().enumerate() {
            b.swap(k, p);
        }
        let dot = |a: &[f64], b: &[f64]| a.iter().zip(b).map(|(x, y)| x * y).sum::<f64>();
        for k in 1..n {
            b[k] -= dot(&self.a[k * n..k * n + k], &b[..k]);
        }
        for k in (0..n).rev() {
            let r = &self.a[k * n..(k + 1) * n];
            b[k] = (b[k] - dot(&r[k + 1..], &b[k + 1..])) / r[k];
        }
        for ((x, s), &i) in b.iter().zip(&self.col).zip(&self.order) {
            y[i] = x * s;
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn solves_badly_scaled_systems() {
        // D1 A D2 with units from 1e-150 to 1e150
        let a = [2.0, 1.0, -1.0, 1.0, 3.0, 2.0, 1.0, -1.0, 4.0];
        let x = [1.0, -2.0, 0.5];
        let (r, c) = ([1e-150, 1.0, 1e150], [1e100, 1e-100, 1.0]);
        let m: Vec<f64> = (0..9).map(|k| a[k] * r[k / 3] * c[k % 3]).collect();
        let mut b: Vec<f64> = (0..3).map(|i| (0..3).map(|j| a[3 * i + j] * x[j]).sum::<f64>() * r[i]).collect();
        let mut lu = Lu::new(3);
        assert!(lu.factor_small(&m).unwrap() > 0.1);
        assert!(!lu.negative());
        lu.solve(&mut b);
        for i in 0..3 {
            assert!((b[i] * c[i] - x[i]).abs() < 1e-14, "{b:?}");
        }
    }

    /// Two unknowns that nothing feeds stay exactly 0 whatever the rounding, in any order.
    #[test]
    fn zeros_stay_exact() {
        let a = [0.3, 1e3 / 7.0, 0.1, 0.0, 2.1, 0.0, -1.7e3 / 3.0, 5e4 / 9.0, 0.7, 0.9, 11.0 / 13.0, 0.0, 1e2 / 3.0, 0.0, 0.0, 1.9];
        // rows 1 and 3 have entries only in columns 1 and 3
        let a = [a[0], a[1], a[2], a[6], 0.0, a[4], 0.0, a[10], a[8], a[7], a[9], a[12], 0.0, a[15], 0.0, a[3] + 0.6];
        let mut lu = Lu::new(4);
        for turn in [[0, 1, 2, 3], [1, 0, 3, 2], [3, 1, 2, 0], [2, 3, 0, 1]] {
            let m: Vec<f64> = (0..16).map(|k| a[turn[k / 4] * 4 + turn[k % 4]]).collect();
            let mut b: Vec<f64> = turn.iter().map(|i| [1.0 / 3.0, 0.0, 0.77, 0.0][*i]).collect();
            assert!(lu.factor_small(&m).is_some());
            lu.solve(&mut b);
            for (x, i) in b.iter().zip(turn) {
                assert_eq!(*x == 0.0, i % 2 == 1, "{turn:?} {b:?}");
            }
        }
    }

    #[test]
    fn sign_and_singular() {
        let mut lu = Lu::new(2);
        assert!(lu.factor_small(&[0.0, 1.0, 1.0, 0.0]).is_some() && lu.negative());
        assert!(lu.factor_small(&[-1.0, 0.0, 0.0, -1.0]).is_some() && !lu.negative());
        assert!(lu.factor_small(&[1.0, 2.0, 2.0, 4.0]).is_none());
        assert!(lu.factor_small(&[1.0, f64::NAN, 0.0, 1.0]).is_none());
        assert!(lu.factor_small(&[1.0, f64::INFINITY, 0.0, 1.0]).is_none());
        assert!(lu.factor_small(&[1.0, 0.0, 1.0, 0.0]).is_none());
        let mut one = Lu::new(1);
        let mut b = [6e-310];
        assert!(one.factor_small(&[3e-310]).is_some());
        one.solve(&mut b);
        assert!((b[0] - 2.0).abs() < 1e-12);
    }
}
