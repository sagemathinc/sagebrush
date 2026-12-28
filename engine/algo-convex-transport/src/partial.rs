//! Transport of a part of the mass (SPEC.md, section 7).

use crate::exact::{solve_float, Entry};
use crate::grid::{check_weights, mass_shift, put, to_grid, Unit};
use crate::{all_finite, exact_cells, fin, sum, Cancel, Error};

/// [`partial_transport`]
#[derive(Debug, Clone)]
pub struct PartialPlan {
    /// The positive entries, by (i, j).
    pub entries: Vec<Entry>,
    /// <P, C>
    pub value: f64,
    /// The transported mass s.
    pub mass: f64,
    /// alpha <= 0, beta <= 0 and alpha_i + beta_j + lambda <= C_ij
    pub alpha: Vec<f64>,
    pub beta: Vec<f64>,
    pub lambda: f64,
    /// <a, alpha> + <b, beta> + s lambda, equal to `value` up to rounding
    pub dual_value: f64,
}

/// min <P, C> with row sums <= a, column sums <= b and total mass s.
pub fn partial_transport(a: &[f64], b: &[f64], c: &[f64], s: f64, cancel: Cancel) -> Result<PartialPlan, Error> {
    let (n, m) = (a.len(), b.len());
    if exact_cells(n, m)? != c.len() {
        return Err(Error::Shape);
    }
    exact_cells(n + 1, m + 1)?;
    check_weights(a)?;
    check_weights(b)?;
    all_finite(c)?;
    if !(s.is_finite() && s >= 0.0) {
        return Err(Error::BadParameter("s"));
    }
    let least = fin(sum(a.iter().copied()))?.min(fin(sum(b.iter().copied()))?);
    if s > least * (1.0 + 1e-9) {
        return Err(Error::BadParameter("s"));
    }
    if s == 0.0 {
        let lambda = c.iter().fold(f64::INFINITY, |t: f64, &x| t.min(x));
        let (alpha, beta) = (vec![0.0; n], vec![0.0; m]);
        return Ok(PartialPlan { entries: Vec::new(), value: 0.0, mass: 0.0, alpha, beta, lambda, dual_value: 0.0 });
    }
    // no line carries more than s: a weight above 2 s changes nothing and has dual 0 (it is never used up)
    let cut = |w: &[f64]| w.iter().map(|&x| x.min(2.0 * s)).collect::<Vec<f64>>();
    let (ca, cb) = (cut(a), cut(b));
    let k = mass_shift(&ca).min(mass_shift(&cb));
    let ((mut qa, _), (mut qb, _)) = (put(&ca, k), put(&cb, k));
    let (sa, sb): (i128, i128) = (qa.iter().sum(), qb.iter().sum());
    let qs = to_grid(s, k).min(sa).min(sb);
    // the lines of positive weight, then the dummies
    let some = |q: &[i128]| (0..q.len()).filter(|&i| q[i] > 0).collect::<Vec<usize>>();
    let (rows, cols) = (some(&qa), some(&qb));
    let (n1, m1) = (rows.len(), cols.len());
    qa.retain(|&q| q > 0);
    qb.retain(|&q| q > 0);
    qa.push(sb - qs);
    qb.push(sa - qs);
    // the cost between the dummies: anything above max(0, -min C); where that is 0, the least cost, so that the integers get
    // no wider and the duals no larger
    let (mut low, mut least) = (0.0f64, f64::INFINITY);
    let mut big = Vec::with_capacity((n1 + 1) * (m1 + 1));
    for &i in &rows {
        cancel.row(i, m)?;
        for &j in &cols {
            let x = c[i * m + j];
            low = low.min(x);
            least = if x > 0.0 { least.min(x) } else { least };
            big.push(x);
        }
        big.push(0.0);
    }
    big.resize(big.len() + m1, 0.0);
    big.push(if low < 0.0 {
        fin(-2.0 * low)?
    } else if least < f64::INFINITY {
        least
    } else {
        1.0
    });
    let unit = Unit::Pow(k);
    let p = solve_float(&qa, &qb, unit, true, &big, cancel)?;
    let (u0, v0) = (p.u[n1], p.v[m1]);
    let lambda = -(u0 + v0);
    let (mut alpha, mut beta) = (vec![0.0f64; n], vec![0.0f64; m]);
    rows.iter().zip(&p.u).for_each(|(&i, x)| alpha[i] = (x + v0).min(0.0));
    cols.iter().zip(&p.v).for_each(|(&j, x)| beta[j] = (x + u0).min(0.0));
    // a line of weight 0: as large as the costs allow, first the rows (against the columns above), then the columns
    let mut row = rows.iter().copied().peekable();
    for i in 0..n {
        if row.next_if_eq(&i).is_none() {
            cancel.row(i, m)?;
            alpha[i] = cols.iter().fold(0.0, |t: f64, &j| t.min(c[i * m + j] - beta[j] - lambda));
        }
    }
    let mut col = cols.iter().copied().peekable();
    for j in 0..m {
        if col.next_if_eq(&j).is_none() {
            cancel.row(j, n)?;
            beta[j] = (0..n).fold(0.0, |t: f64, i| t.min(c[i * m + j] - alpha[i] - lambda));
        }
    }
    if alpha.iter().chain(&beta).any(|x| !x.is_finite()) {
        return Err(Error::Overflow);
    }
    let real = p.entries.into_iter().filter(|e| e.i < n1 && e.j < m1);
    let entries: Vec<Entry> = real.map(|e| Entry { i: rows[e.i], j: cols[e.j], mass: e.mass }).collect();
    let value = fin(sum(entries.iter().map(|e| e.mass * c[e.i * m + e.j])))?;
    let mass = unit.mass(qs);
    let dual = a.iter().zip(&alpha).chain(b.iter().zip(&beta)).map(|(w, x)| w * x);
    let dual_value = fin(sum(dual.chain([mass * lambda])))?;
    Ok(PartialPlan { entries, value, mass, alpha, beta, lambda, dual_value })
}
