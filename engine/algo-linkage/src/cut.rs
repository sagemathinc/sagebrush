//! Flat clusters.

use crate::{Error, Tree};

impl Tree {
    /// Clusters are the largest subtrees with all heights <= t.
    pub fn cut_distance(&self, t: f64) -> Result<Vec<usize>, Error> {
        if t.is_nan() {
            return Err(Error::BadOption);
        }
        Ok(self.label_where(&self.subtree_max(|i| self.merges[i].height), t))
    }

    /// At most k clusters, by the smallest height that gives so few.
    pub fn cut_count(&self, k: usize) -> Result<Vec<usize>, Error> {
        let n = self.points();
        if k == 0 {
            return Err(Error::BadOption);
        }
        if k >= n {
            return Ok((1..=n).collect());
        }
        let max = self.subtree_max(|i| self.merges[i].height);
        let mut sorted = max.clone();
        sorted.sort_by(f64::total_cmp);
        Ok(self.label_where(&max, sorted[n - k - 1]))
    }

    /// Clusters are the largest subtrees with all inconsistency coefficients <= t. `stats` is a result of
    /// `inconsistent`, or any four numbers per merge, of which the last one counts.
    pub fn cut_inconsistent(&self, stats: &[[f64; 4]], t: f64) -> Result<Vec<usize>, Error> {
        if stats.len() != self.merges.len() {
            return Err(Error::BadShape);
        }
        if t.is_nan() {
            return Err(Error::BadOption);
        }
        if let Some(i) = stats.iter().position(|r| r[3].is_nan()) {
            return Err(Error::BadEntry(i));
        }
        Ok(self.label_where(&self.subtree_max(|i| stats[i][3]), t))
    }

    /// Labels from 1; `value` does not decrease towards the root.
    fn label_where(&self, value: &[f64], t: f64) -> Vec<usize> {
        let n = self.points();
        let mut out = vec![0; n];
        let mut count = 0;
        // merge, next step (0: child a, 1: child b, 2: the points), label of the cluster around it or 0
        let mut stack = vec![(n - 2, 0, 0)];
        while let Some((at, step, mut label)) = stack.pop() {
            let m = &self.merges[at];
            if step == 0 && label == 0 && value[at] <= t {
                count += 1;
                label = count;
            }
            if step < 2 {
                stack.push((at, step + 1, label));
                let c = [m.a, m.b][step];
                if c >= n {
                    stack.push((c - n, 0, label));
                }
                continue;
            }
            for c in [m.a, m.b] {
                if c < n {
                    if label == 0 {
                        count += 1;
                    }
                    out[c] = if label == 0 { count } else { label };
                }
            }
        }
        out
    }

    /// The k clusters before the last k - 1 merges, labels from 0 in scikit-learn's numbering.
    pub fn cut_last_merges(&self, k: usize) -> Result<Vec<usize>, Error> {
        let n = self.points();
        if k == 0 || k > n {
            return Err(Error::BadOption);
        }
        // a heap with the largest id at the front
        let mut heap = vec![2 * n - 2];
        for _ in 1..k {
            let m = self.merges[heap[0] - n];
            heap.push(m.a);
            up(&mut heap, 0);
            // put b in front, then move the larger children up to the bottom, and b up from there
            heap[0] = m.b;
            let mut p = 0;
            while 2 * p + 1 < heap.len() {
                let mut c = 2 * p + 1;
                if c + 1 < heap.len() && heap[c + 1] > heap[c] {
                    c += 1;
                }
                heap.swap(p, c);
                p = c;
            }
            up(&mut heap, p);
        }
        let start = self.starts();
        let leaves = self.leaves();
        let mut out = vec![0; n];
        for (label, &c) in heap.iter().enumerate() {
            for &i in &leaves[start[c]..start[c] + self.size(c)] {
                out[i] = label;
            }
        }
        Ok(out)
    }
}

/// Moves the entry at place p (0: the last one) up to where it belongs.
fn up(heap: &mut [usize], p: usize) {
    let mut p = if p == 0 { heap.len() - 1 } else { p };
    while p > 0 && heap[p] > heap[(p - 1) / 2] {
        heap.swap(p, (p - 1) / 2);
        p = (p - 1) / 2;
    }
}
