//! Measures of agreement of two partitions, from their contingency table.
use crate::labels::ids;
use crate::num::{ratio, Sum};
use crate::{alloc, emi, Error, Poll, MAX_POINTS};

/// The mean of the two entropies that normalizes the mutual information.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Mean {
    Arithmetic,
    Geometric,
    Min,
    Max,
}

/// What the adjusted mutual information is when numerator or denominator vanish.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Rule {
    /// 0, or 1 for equal partitions.
    Exact,
    /// Both are kept at least 2^-52 from 0, as in scikit-learn.
    ScikitLearn,
}

/// The nonempty cells of a table with their row and column sums.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Contingency {
    cells: Vec<(u32, u32, u64)>,
    rows: Vec<u64>,
    cols: Vec<u64>,
    total: u64,
}

/// `x - e` for rounded x and e: 0 when they agree in 46 bits.
fn gap(x: f64, e: f64) -> f64 {
    let d = x - e;
    if d.abs() <= 2f64.powi(-46) * x.max(e) {
        0.0
    } else {
        d
    }
}

impl Contingency {
    /// Rows are the distinct values of `truth`, columns those of `pred`, in rising order.
    pub fn from_labels(truth: &[i64], pred: &[i64], cancel: &mut dyn FnMut() -> bool) -> Result<Self, Error> {
        let n = truth.len();
        if pred.len() != n {
            return Err(Error::Length);
        }
        if n as u64 > MAX_POINTS {
            return Err(Error::TooMany);
        }
        let poll = &mut Poll::new(cancel);
        let (a, b) = (ids(truth, poll)?, ids(pred, poll)?);
        let width = b.size.len() as u64;
        let space = a.size.len() as u64 * width;
        let mut cells = Vec::new();
        let mut push = |key: u64, c: u64| -> Result<(), Error> {
            cells.try_reserve(1).map_err(|_| Error::Memory)?;
            cells.push(((key / width) as u32, (key % width) as u32, c));
            Ok(())
        };
        let key = |i: usize| a.id[i] as u64 * width + b.id[i] as u64;
        if space <= 2 * n as u64 + 1024 {
            let mut count = alloc(0u64, space as usize)?;
            for i in 0..n {
                count[key(i) as usize] += 1;
                poll.tick(1)?;
            }
            for (k, &c) in count.iter().enumerate().filter(|c| *c.1 > 0) {
                push(k as u64, c)?;
            }
        } else {
            let mut keys = alloc(0u64, n)?;
            for (i, k) in keys.iter_mut().enumerate() {
                *k = key(i);
            }
            poll.now()?;
            keys.sort_unstable();
            poll.now()?;
            for run in keys.chunk_by(|x, y| x == y) {
                push(run[0], run.len() as u64)?;
            }
        }
        poll.now()?;
        Ok(Contingency { cells, rows: a.size, cols: b.size, total: n as u64 })
    }

    /// From cells `(row, column, count)` of a table with the given shape. Repeated cells add up; empty rows and columns are dropped.
    pub fn from_counts(rows: usize, cols: usize, counts: &[(usize, usize, u64)]) -> Result<Self, Error> {
        if let Some(i) = counts.iter().position(|c| c.0 >= rows || c.1 >= cols) {
            return Err(Error::Table(i));
        }
        let total = counts.iter().fold(0u64, |s, c| s.saturating_add(c.2));
        if total > MAX_POINTS {
            return Err(Error::TooMany);
        }
        let mut list: Vec<(usize, usize, u64)> = Vec::new();
        list.try_reserve_exact(counts.len()).map_err(|_| Error::Memory)?;
        list.extend(counts.iter().filter(|c| c.2 > 0));
        // Names of the columns in use.
        let mut names = alloc(0usize, list.len())?;
        names.iter_mut().zip(&list).for_each(|(m, c)| *m = c.1);
        names.sort_unstable();
        names.dedup();
        list.sort_unstable();
        let mut out = Contingency { cells: Vec::new(), rows: Vec::new(), cols: alloc(0, names.len())?, total };
        out.cells.try_reserve_exact(list.len()).map_err(|_| Error::Memory)?;
        out.rows.try_reserve_exact(list.len()).map_err(|_| Error::Memory)?;
        let mut last = None;
        for (i, j, c) in list {
            let k = names.partition_point(|&m| m < j);
            if last.map(|l: (usize, usize)| l.0) != Some(i) {
                out.rows.push(0);
            }
            let r = out.rows.len() - 1;
            match out.cells.last_mut() {
                Some(cell) if last == Some((i, j)) => cell.2 += c,
                _ => out.cells.push((r as u32, k as u32, c)),
            }
            out.rows[r] += c;
            out.cols[k] += c;
            last = Some((i, j));
        }
        Ok(out)
    }

    /// Nonempty cells `(row, column, count)` in rising order.
    pub fn cells(&self) -> &[(u32, u32, u64)] {
        &self.cells
    }
    pub fn row_sums(&self) -> &[u64] {
        &self.rows
    }
    pub fn col_sums(&self) -> &[u64] {
        &self.cols
    }
    pub fn total(&self) -> u64 {
        self.total
    }

    /// `[[TN, FP], [FN, TP]]` over ordered pairs of different points; "positive" is a common cluster, rows are the truth.
    pub fn pair_confusion(&self) -> [[u128; 2]; 2] {
        let squares = |v: &mut dyn Iterator<Item = u64>| v.map(|c| c as u128 * c as u128).sum::<u128>();
        let both = squares(&mut self.cells.iter().map(|c| c.2));
        let fp = squares(&mut self.cols.iter().copied()) - both;
        let fn_ = squares(&mut self.rows.iter().copied()) - both;
        let n = self.total as u128;
        [[n * n - both - fp - fn_, fp], [fn_, both - n]]
    }

    pub fn rand(&self) -> f64 {
        let [[tn, fp], [fn_, tp]] = self.pair_confusion();
        let all = tn + fp + fn_ + tp;
        if all == 0 {
            1.0
        } else {
            ratio(tp + tn, all)
        }
    }

    pub fn adjusted_rand(&self) -> f64 {
        let [[tn, fp], [fn_, tp]] = self.pair_confusion();
        if fn_ == 0 && fp == 0 {
            return 1.0;
        }
        // Every factor is at most N^2 <= 2^62, and the two products of the denominator have factors with sum N^2 - N.
        let (more, less) = (2 * tp * tn, 2 * fn_ * fp);
        let down = (tp + fn_) * (fn_ + tn) + (tp + fp) * (fp + tn);
        // At most 1 in size.
        if more >= less {
            ratio(more - less, down)
        } else {
            -ratio(less - more, down)
        }
    }

    pub fn fowlkes_mallows(&self) -> f64 {
        let [[_, fp], [fn_, tp]] = self.pair_confusion();
        if tp == 0 {
            return 0.0;
        }
        let tp_ = tp as f64;
        if fp == 0 && fn_ == 0 {
            return 1.0;
        }
        (tp_ / (tp + fp) as f64).sqrt() * (tp_ / (tp + fn_) as f64).sqrt()
    }

    /// Entropies of the rows and of the columns in nats; 1 for an empty table.
    pub fn entropies(&self) -> (f64, f64) {
        let h = |v: &[u64]| {
            if v.is_empty() {
                return 1.0;
            }
            let n = self.total as f64;
            let mut s = Sum::default();
            for &c in v {
                let p = c as f64 / n;
                // log near 1 from the exact complement
                s.add(-p * if 2 * c > self.total { (-((self.total - c) as f64 / n)).ln_1p() } else { p.ln() });
            }
            s.get().max(0.0)
        };
        (h(&self.rows), h(&self.cols))
    }

    /// Mutual information in nats.
    pub fn mutual_info(&self, cancel: &mut dyn FnMut() -> bool) -> Result<f64, Error> {
        let poll = &mut Poll::new(cancel);
        if self.rows.len() < 2 || self.cols.len() < 2 {
            return Ok(0.0);
        }
        let n = self.total;
        let mut covered = 0u128;
        let mut s = Sum::default();
        for &(i, j, c) in &self.cells {
            let e = self.rows[i as usize] * self.cols[j as usize];
            covered += e as u128;
            let dif = (c * n) as i64 - e as i64;
            s.add(e as f64 * emi::phi((c * n) as f64, e as f64, dif as f64));
            poll.tick(1)?;
        }
        let square = n as u128 * n as u128;
        // Every empty cell counts with phi(-1) = 1.
        s.add((square - covered) as f64);
        Ok(s.get() / square as f64)
    }

    /// Every column has one nonempty cell, every row has one.
    fn nested(&self) -> (bool, bool) {
        (self.cells.len() == self.cols.len(), self.cells.len() == self.rows.len())
    }

    /// Homogeneity, completeness and their weighted harmonic mean V.
    pub fn homogeneity_completeness_v(&self, beta: f64, cancel: &mut dyn FnMut() -> bool) -> Result<(f64, f64, f64), Error> {
        if !(0.0..f64::INFINITY).contains(&beta) {
            return Err(Error::Beta);
        }
        let mi = self.mutual_info(cancel)?;
        let (hr, hc) = self.entropies();
        let (pure, whole) = self.nested();
        let h = if pure || self.rows.len() < 2 { 1.0 } else { (mi / hr).min(1.0) };
        let c = if whole || self.cols.len() < 2 { 1.0 } else { (mi / hc).min(1.0) };
        let v = if h == 0.0 || c == 0.0 {
            0.0
        } else if h == 1.0 && c == 1.0 {
            1.0
        } else {
            // (1 + beta) h c / (beta h + c) without overflow for large beta
            let q = 1.0 / (1.0 + beta);
            let p = beta / (1.0 + beta);
            (h * c / (p * h + q * c)).min(1.0)
        };
        Ok((h, c, v))
    }

    fn mean(&self, mean: Mean) -> f64 {
        let (a, b) = self.entropies();
        match mean {
            Mean::Arithmetic => 0.5 * (a + b),
            Mean::Geometric => a.sqrt() * b.sqrt(),
            Mean::Min => a.min(b),
            Mean::Max => a.max(b),
        }
    }

    pub fn normalized_mutual_info(&self, mean: Mean, cancel: &mut dyn FnMut() -> bool) -> Result<f64, Error> {
        let (r, c) = (self.rows.len(), self.cols.len());
        if r < 2 && c < 2 {
            return Ok(1.0);
        }
        if r < 2 || c < 2 {
            return Ok(0.0);
        }
        let (pure, whole) = self.nested();
        let (hr, hc) = self.entropies();
        // MI is the smaller entropy when the table is nested.
        let one = (pure && whole) || (mean == Mean::Min && ((pure && hr <= hc) || (whole && hc <= hr)));
        if one {
            Ok(1.0)
        } else {
            Ok((self.mutual_info(cancel)? / self.mean(mean)).min(1.0))
        }
    }

    /// Expected mutual information of two random partitions with these cluster sizes.
    pub fn expected_mutual_info(&self, cancel: &mut dyn FnMut() -> bool) -> Result<f64, Error> {
        if self.rows.len() < 2 || self.cols.len() < 2 {
            return Ok(0.0);
        }
        let poll = &mut Poll::new(cancel);
        poll.now()?;
        let sizes = |v: &[u64]| -> Result<Vec<(u64, f64)>, Error> {
            let mut sorted = alloc(0u64, v.len())?;
            sorted.copy_from_slice(v);
            sorted.sort_unstable();
            let mut out = Vec::new();
            for r in sorted.chunk_by(|x, y| x == y) {
                out.try_reserve(1).map_err(|_| Error::Memory)?;
                out.push((r[0], r.len() as f64));
            }
            Ok(out)
        };
        let (rows, cols) = (sizes(&self.rows)?, sizes(&self.cols)?);
        let mut s = Sum::default();
        for &(a, k) in &rows {
            for &(b, m) in &cols {
                s.add(k * m * emi::cell(a, b, self.total, poll)?);
            }
        }
        Ok(s.get())
    }

    pub fn adjusted_mutual_info(&self, mean: Mean, rule: Rule, cancel: &mut dyn FnMut() -> bool) -> Result<f64, Error> {
        let (r, c) = (self.rows.len(), self.cols.len());
        if self.nested() == (true, true) {
            return Ok(1.0);
        }
        if r < 2 || c < 2 {
            return Ok(0.0);
        }
        let mi = self.mutual_info(cancel)?;
        let e = self.expected_mutual_info(cancel)?;
        let (up, down) = (gap(mi, e), gap(self.mean(mean), e));
        Ok(match rule {
            Rule::Exact if up == 0.0 || down == 0.0 => 0.0,
            Rule::Exact => up / down,
            Rule::ScikitLearn => {
                let away = |d: f64| if d < 0.0 { d.min(-f64::EPSILON) } else { d.max(f64::EPSILON) };
                away(up) / away(down)
            }
        })
    }
}

#[cfg(test)]
mod tests {
    /// Partitions with MI - E this small are too rare to be found, so the limit in SPEC.md is tested here.
    #[test]
    fn differences_that_count_as_zero() {
        for x in [1.0, 3e-9] {
            for s in [1.0, -1.0] {
                assert_eq!(super::gap(x, x * (1.0 + s * 0.9 * 2f64.powi(-46))), 0.0);
                assert!(super::gap(x, x * (1.0 + s * 1.1 * 2f64.powi(-46))) * s < 0.0);
            }
        }
        assert_eq!(super::gap(0.0, 0.0), 0.0);
    }
}
