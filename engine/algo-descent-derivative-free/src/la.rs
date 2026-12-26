//! Small dense linear algebra on row-major vectors of rows.

pub(crate) fn dot(a: &[f64], b: &[f64]) -> f64 {
    a.iter().zip(b).map(|(x, y)| x * y).sum()
}

/// Euclidean norm without avoidable overflow or underflow.
pub(crate) fn norm(a: &[f64]) -> f64 {
    let big = a.iter().fold(0.0f64, |m, v| if v.is_nan() { f64::NAN } else { m.max(v.abs()) });
    if big == 0.0 || !big.is_finite() {
        return big;
    }
    if big > 1e-140 && big < 1e140 {
        return dot(a, a).sqrt();
    }
    // A power of two as unit: the digits are those of the direct formula.
    let k = exponent(a);
    shifted(a.iter().map(|v| shifted(*v, -k) * shifted(*v, -k)).sum::<f64>().sqrt(), k)
}

/// The k with 2^k <= largest |v| < 2^(k+1) (at least -1022); 0 for the zero vector.
pub(crate) fn exponent(a: &[f64]) -> i32 {
    let big = a.iter().fold(0.0f64, |m, v| m.max(v.abs()));
    if big == 0.0 {
        0
    } else {
        ((big.to_bits() >> 52) as i32).max(1) - 1023
    }
}

/// v 2^k, exact unless the result leaves the normal range.
pub(crate) fn shifted(mut v: f64, mut k: i32) -> f64 {
    while k != 0 {
        let s = k.clamp(-1000, 1000);
        v *= f64::from_bits(((1023 + s) as u64) << 52);
        k -= s;
    }
    v
}

pub(crate) fn dist(a: &[f64], b: &[f64]) -> f64 {
    let d: Vec<f64> = a.iter().zip(b).map(|(x, y)| x - y).collect();
    norm(&d)
}

/// LU factors with partial pivoting of a square matrix given by rows.
pub(crate) struct Lu {
    a: Vec<Vec<f64>>,
    perm: Vec<usize>,
}

impl Lu {
    /// None if a pivot is zero or not finite, or if `cancel` said yes.
    pub(crate) fn new(mut a: Vec<Vec<f64>>, cancel: &dyn Fn() -> bool) -> Option<Lu> {
        let n = a.len();
        let mut perm: Vec<usize> = (0..n).collect();
        for k in 0..n {
            let mut p = k;
            for i in k + 1..n {
                if a[i][k].abs() > a[p][k].abs() {
                    p = i;
                }
            }
            let piv = a[p][k];
            if piv == 0.0 || !piv.is_finite() || cancel() {
                return None;
            }
            a.swap(k, p);
            perm.swap(k, p);
            let (head, tail) = a.split_at_mut(k + 1);
            let rk = &head[k];
            for ri in tail.iter_mut() {
                let l = ri[k] / piv;
                ri[k] = l;
                if l != 0.0 {
                    for j in k + 1..n {
                        ri[j] -= l * rk[j];
                    }
                }
            }
        }
        if a.iter().flatten().any(|v| !v.is_finite()) {
            return None;
        }
        Some(Lu { a, perm })
    }

    /// ln |det|.
    pub(crate) fn ln_abs_det(&self) -> f64 {
        self.a.iter().enumerate().map(|(i, r)| r[i].abs().ln()).sum()
    }

    pub(crate) fn solve(&self, b: &[f64]) -> Vec<f64> {
        let n = self.a.len();
        let mut x: Vec<f64> = self.perm.iter().map(|&i| b[i]).collect();
        for i in 0..n {
            let s = dot(&self.a[i][..i], &x[..i]);
            x[i] -= s;
        }
        for i in (0..n).rev() {
            let s = dot(&self.a[i][i + 1..], &x[i + 1..]);
            x[i] = (x[i] - s) / self.a[i][i];
        }
        x
    }

    /// Rows of the transposed inverse: row j is A^-1 e_j.  None if `cancel` said yes.
    pub(crate) fn inverse_columns(&self, cancel: &dyn Fn() -> bool) -> Option<Vec<Vec<f64>>> {
        let n = self.a.len();
        (0..n)
            .map(|j| {
                if cancel() {
                    return None;
                }
                let mut e = vec![0.0; n];
                e[j] = 1.0;
                Some(self.solve(&e))
            })
            .collect()
    }
}

/// Orthonormal vectors spanning the given ones (Gram-Schmidt, each vector orthogonalised twice),
/// with the triangular coefficients.  A vector whose remainder is at most `tol` times its norm is
/// dependent: its entry of the returned list is false and it adds no basis vector.
pub(crate) struct Basis {
    pub(crate) q: Vec<Vec<f64>>,
    /// r[k] holds the coefficients of independent vector k on q[0..=k].
    pub(crate) r: Vec<Vec<f64>>,
}

impl Basis {
    pub(crate) fn new() -> Basis {
        Basis { q: Vec::new(), r: Vec::new() }
    }

    /// The part of v orthogonal to the basis, and the coefficients.
    pub(crate) fn split(&self, v: &[f64]) -> (Vec<f64>, Vec<f64>) {
        let mut z = v.to_vec();
        let mut c = vec![0.0; self.q.len()];
        for _ in 0..2 {
            for (k, q) in self.q.iter().enumerate() {
                let s = dot(q, &z);
                c[k] += s;
                for (zi, qi) in z.iter_mut().zip(q) {
                    *zi -= s * qi;
                }
            }
        }
        (z, c)
    }

    pub(crate) fn push(&mut self, v: &[f64], tol: f64) -> bool {
        let (mut z, mut c) = self.split(v);
        let len = norm(&z);
        if !(len > tol * norm(v)) || !len.is_finite() {
            return false;
        }
        for zi in z.iter_mut() {
            *zi /= len;
        }
        c.push(len);
        self.q.push(z);
        self.r.push(c);
        true
    }

    /// Solve R y = c for the upper triangular matrix whose columns are `r`.
    pub(crate) fn back_solve(&self, c: &[f64]) -> Vec<f64> {
        let k = self.q.len();
        let mut y = c.to_vec();
        for i in (0..k).rev() {
            for j in i + 1..k {
                y[i] -= self.r[j][i] * y[j];
            }
            y[i] /= self.r[i][i];
        }
        y
    }
}

/// The nearest point to p on the planes rows[i].d = rhs[i], i in `set`: free of the errors that a chain of updates
/// from p collects, which are of the size of p and not of d.  None if the rows are dependent.
fn nearest(p: &[f64], rows: &[Vec<f64>], rhs: &[f64], set: &[usize], cancel: &dyn Fn() -> bool) -> Option<Vec<f64>> {
    let mut basis = Basis::new();
    let mut z: Vec<f64> = Vec::new();
    for &i in set {
        if cancel() || !basis.push(&rows[i], 0.0) {
            return None;
        }
        let r = &basis.r[z.len()];
        let t = (rhs[i] - dot(&r[..z.len()], &z)) / r[z.len()];
        z.push(t);
    }
    let mut d = basis.split(p).0;
    for (t, q) in z.iter().zip(&basis.q) {
        for (a, b) in d.iter_mut().zip(q) {
            *a += t * b;
        }
    }
    Some(d)
}

/// The nearest point to p in {d : row.d <= rhs} for unit rows, by a dual active-set iteration of the kind known under the names of
/// Goldfarb and Idnani (their paper was not read, see PROVENANCE.md), with the unit matrix as Hessian.  SPEC.md justifies the answer by
/// the optimality conditions.  None: no feasible point was found.
pub(crate) fn project(p: &[f64], rows: &[Vec<f64>], rhs: &[f64], cancel: &dyn Fn() -> bool) -> Option<Vec<f64>> {
    let mut d = p.to_vec();
    let mut work: Vec<usize> = Vec::new();
    let mut u: Vec<f64> = Vec::new();
    // d can be far shorter than p; what is left of p then is its rounding error after two orthogonalisations.
    let dust = 1e-28 * norm(p);
    let limit = 50 * (rows.len() + p.len() + 1);
    let mut steps = 0usize;
    loop {
        let size = norm(&d);
        let mut worst = 0.0;
        let mut q = usize::MAX;
        for (i, r) in rows.iter().enumerate() {
            if work.contains(&i) {
                continue;
            }
            let v = dot(r, &d) - rhs[i];
            if v > 1e-13 * (size + rhs[i].abs()) + dust && v > worst {
                worst = v;
                q = i;
            }
        }
        if q == usize::MAX {
            return Some(d);
        }
        let mut uq = 0.0;
        loop {
            steps += 1;
            if steps > limit || cancel() {
                return None;
            }
            let mut basis = Basis::new();
            for &i in &work {
                // Independence was tested when the row entered; a zero tolerance keeps the sizes equal.
                if cancel() || !basis.push(&rows[i], 0.0) {
                    return None;
                }
            }
            let (z, c) = basis.split(&rows[q]);
            let r = basis.back_solve(&c);
            let zz = dot(&z, &z);
            let mut t1 = f64::INFINITY;
            let mut drop = usize::MAX;
            for (j, &rj) in r.iter().enumerate() {
                if rj > 1e-14 && u[j] / rj < t1 {
                    t1 = u[j] / rj;
                    drop = j;
                }
            }
            let viol = dot(&rows[q], &d) - rhs[q];
            let t2 = if zz > 1e-20 { (viol / zz).max(0.0) } else { f64::INFINITY };
            let t = t1.min(t2);
            if !t.is_finite() {
                return None;
            }
            if t2.is_finite() {
                for (di, zi) in d.iter_mut().zip(&z) {
                    *di -= t * zi;
                }
            }
            for (uj, rj) in u.iter_mut().zip(&r) {
                *uj = (*uj - t * rj).max(0.0);
            }
            uq += t;
            if t2 <= t1 {
                work.push(q);
                u.push(uq);
                if let Some(e) = nearest(p, rows, rhs, &work, cancel) {
                    d = e;
                }
                break;
            }
            work.remove(drop);
            u.remove(drop);
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// d is the projection of p on the convex set C exactly if d is in C and (p - d).(v - d) <= 0 for all v in C.
    /// 0 lies in C, so points v on the boundary are found along rays.
    #[test]
    fn projection_satisfies_the_variational_inequality() {
        let mut seed = 1u64;
        let mut rnd = || {
            seed = seed.wrapping_mul(6364136223846793005).wrapping_add(1442695040888963407);
            (seed >> 11) as f64 / (1u64 << 52) as f64 - 1.0
        };
        let mut active = 0;
        for case in 0..300 {
            let (n, m) = (2 + case % 4, 1 + case % 9);
            let rows: Vec<Vec<f64>> = (0..m)
                .map(|_| {
                    let r: Vec<f64> = (0..n).map(|_| rnd()).collect();
                    let l = norm(&r);
                    r.iter().map(|v| v / l).collect()
                })
                .collect();
            let rhs: Vec<f64> = (0..m).map(|_| 0.5 * rnd().abs()).collect();
            let p: Vec<f64> = (0..n).map(|_| 3.0 * rnd()).collect();
            let d = project(&p, &rows, &rhs, &|| false).unwrap();
            assert!(rows.iter().zip(&rhs).all(|(r, b)| dot(r, &d) <= b + 1e-12));
            active = active.max(rows.iter().zip(&rhs).filter(|(r, b)| dot(r, &d) > *b - 1e-12).count());
            for _ in 0..200 {
                let w: Vec<f64> = (0..n).map(|_| rnd()).collect();
                let t = rows.iter().zip(&rhs).map(|(r, b)| (dot(r, &w), b)).filter(|q| q.0 > 0.0).fold(10.0f64, |t, (g, b)| t.min(b / g));
                let s: f64 = (0..n).map(|i| (p[i] - d[i]) * (t * w[i] - d[i])).sum();
                assert!(s <= 1e-10, "case {case}: {s}");
            }
        }
        assert!(active >= 3);
        // By hand: (3, 3) on {x <= 1, x + y <= 3/2}: the corner (1, 1/2)? The multipliers of p - d = (2, 5/2) would be
        // -1/2 for the first row, so only x + y = 3/2 is active: (3/4, 3/4).
        let r = 0.5f64.sqrt();
        let d = project(&[3.0, 3.0], &[vec![1.0, 0.0], vec![r, r]], &[1.0, 1.5 * r], &|| false).unwrap();
        assert!((d[0] - 0.75).abs() < 1e-14 && (d[1] - 0.75).abs() < 1e-14);
        // (4, 1) on {x <= -1, 3x - 4y <= 5, 3x + 4y <= -10}: the second row enters and has to leave again.  The answer
        // (-1, -7/4) meets the first and the third, and (5, 11/4) = 47/16 (1, 0) + 55/16 (3/5, 4/5).
        let d = project(&[4.0, 1.0], &[vec![1.0, 0.0], vec![0.6, -0.8], vec![0.6, 0.8]], &[-1.0, 1.0, -2.0], &|| false).unwrap();
        assert!((d[0] + 1.0).abs() < 1e-14 && (d[1] + 1.75).abs() < 1e-14, "{d:?}");
        // x <= -1 and -x <= -1 have no common point.
        assert_eq!(project(&[0.0], &[vec![1.0], vec![-1.0]], &[-1.0, -1.0], &|| false), None);
    }

    /// Norms far outside the range of the squares have the digits of the direct formula: the unit is a power of two.
    #[test]
    fn norm_and_units() {
        let v = [0.3, -0.7, 1.1];
        for k in [-1000, -500, 500, 1000] {
            let w: Vec<f64> = v.iter().map(|a| shifted(*a, k)).collect();
            assert_eq!(norm(&w), shifted(norm(&v), k));
            assert_eq!(exponent(&w), k);
        }
        assert_eq!((exponent(&[0.0]), exponent(&[-0.75, 0.1]), exponent(&[5e-324])), (0, -1, -1022));
        assert_eq!((shifted(1.0, 1500), shifted(3.0, -1), shifted(5e-324, 1074)), (f64::INFINITY, 1.5, 1.0));
    }

    /// The planes x = 0 (as two rows), and 2x - y + 2z <= 0, z <= 0, y >= 0 meet in 0 only; the points projected are
    /// long, so an error of the size of p would leave the rows broken and no answer.
    #[test]
    fn projection_on_a_vertex() {
        let unit = |v: [f64; 3]| v.iter().map(|a| a / norm(&v)).collect::<Vec<f64>>();
        let rows = [[1.0, 0.3, 0.2], [-1.0, -0.3, -0.2], [2.0, -1.0, 2.0], [0.1, 0.3, 1.0], [0.0, -1.0, 0.1]].map(unit);
        let mut seed = 3u64;
        for _ in 0..200 {
            let p: Vec<f64> = (0..3)
                .map(|_| {
                    seed = seed.wrapping_mul(6364136223846793005).wrapping_add(1442695040888963407);
                    1e3 * ((seed >> 11) as f64 / (1u64 << 52) as f64 - 1.0)
                })
                .collect();
            let d = project(&p, &rows, &[0.0; 5], &|| false).unwrap();
            assert!(rows.iter().all(|r| dot(r, &d) <= 1e-13 * norm(&d) + 1e-25));
        }
    }
}
