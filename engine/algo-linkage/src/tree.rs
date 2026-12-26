//! The tree of merges.

use crate::Error;

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Merge {
    pub a: usize,
    pub b: usize,
    pub height: f64,
    pub size: usize,
}

/// n - 1 valid merges of n >= 2 points.
#[derive(Clone, Debug, PartialEq)]
pub struct Tree {
    pub(crate) merges: Vec<Merge>,
}

impl Tree {
    /// Reads rows [a, b, height, size].
    pub fn from_rows(rows: &[[f64; 4]]) -> Result<Tree, Error> {
        if rows.is_empty() {
            return Err(Error::TooFew);
        }
        if rows.len() >= crate::MAX_LEAVES {
            return Err(Error::TooMany);
        }
        let n = rows.len() + 1;
        let mut used = vec![false; 2 * n - 1];
        let mut merges: Vec<Merge> = Vec::with_capacity(n - 1);
        for (t, r) in rows.iter().enumerate() {
            let mut size = 0;
            for &x in &r[..2] {
                // false for NaN
                if !(x >= 0.0 && x < (n + t) as f64 && x.fract() == 0.0) {
                    return Err(Error::BadMerge(t));
                }
                let c = x as usize;
                if std::mem::replace(&mut used[c], true) {
                    return Err(Error::BadMerge(t));
                }
                size += if c < n { 1 } else { merges[c - n].size };
            }
            if !(r[2] >= 0.0 && r[2].is_finite()) || r[3] != size as f64 {
                return Err(Error::BadMerge(t));
            }
            merges.push(Merge { a: r[0] as usize, b: r[1] as usize, height: r[2], size });
        }
        Ok(Tree { merges })
    }

    pub fn rows(&self) -> Vec<[f64; 4]> {
        self.merges.iter().map(|m| [m.a as f64, m.b as f64, m.height, m.size as f64]).collect()
    }
    pub fn merges(&self) -> &[Merge] {
        &self.merges
    }
    /// The number of points.
    pub fn points(&self) -> usize {
        self.merges.len() + 1
    }

    pub(crate) fn size(&self, c: usize) -> usize {
        let n = self.points();
        if c < n {
            1
        } else {
            self.merges[c - n].size
        }
    }

    /// For every cluster id, the place of its first leaf in the left to right order.
    pub(crate) fn starts(&self) -> Vec<usize> {
        let n = self.points();
        let mut start = vec![0; 2 * n - 1];
        for (t, m) in self.merges.iter().enumerate().rev() {
            start[m.a] = start[n + t];
            start[m.b] = start[n + t] + self.size(m.a);
        }
        start
    }

    /// The points from left to right.
    pub fn leaves(&self) -> Vec<usize> {
        let n = self.points();
        let mut out = vec![0; n];
        for (c, &s) in self.starts()[..n].iter().enumerate() {
            out[s] = c;
        }
        out
    }

    /// For every merge the largest value among the merges of its subtree.
    pub(crate) fn subtree_max(&self, value: impl Fn(usize) -> f64) -> Vec<f64> {
        let n = self.points();
        let mut out: Vec<f64> = Vec::with_capacity(n - 1);
        for (t, m) in self.merges.iter().enumerate() {
            let mut v = value(t);
            for c in [m.a, m.b] {
                if c >= n && out[c - n] > v {
                    v = out[c - n];
                }
            }
            out.push(v);
        }
        out
    }
}
