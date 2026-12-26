//! A small k-means (Lloyd's iteration) with given starts.

use crate::data::{exponent, scale};
use crate::{filled, poll, Cancel, Error, Matrix, Meter};

#[derive(Debug, Clone, PartialEq)]
pub struct KMeans {
    /// 0..k; some can be missing, see SPEC.md section 4.
    pub labels: Vec<u32>,
    pub iterations: usize,
    /// Only then are equal rows certain to have equal labels.
    pub converged: bool,
}

/// x without a common offset, scaled by a power of two so that the largest result is in [1/2, 1).
/// The entry of smallest size is subtracted from a column whose entries have one sign and are at most twice that size;
/// then every difference is exact (SPEC.md section 4). Other columns stay as they are: a rounded difference could make
/// two different rows equal.
fn normalised(x: &Matrix, cancel: Cancel) -> Result<Vec<f64>, Error> {
    let p = x.cols();
    let mut meter = Meter::new(cancel);
    let mut y = filled(x.data().len(), 0f64, "k-means")?;
    poll(cancel)?;
    let mut top = 0f64;
    let (mut lo, mut hi) = (x.row(0).to_vec(), x.row(0).to_vec());
    for r in x.data().chunks_exact(p) {
        meter.spend(p)?;
        for ((l, h), &v) in lo.iter_mut().zip(&mut hi).zip(r) {
            *l = l.min(v);
            *h = h.max(v);
        }
    }
    let base = lo.iter().zip(&hi).map(|(&l, &h)| {
        if l > 0.0 && h <= 2.0 * l {
            l
        } else if h < 0.0 && l >= 2.0 * h {
            h
        } else {
            0.0
        }
    });
    let base: Vec<f64> = base.collect();
    for (r, o) in x.data().chunks_exact(p).zip(y.chunks_exact_mut(p)) {
        meter.spend(p)?;
        for ((&v, &b), o) in r.iter().zip(&base).zip(o) {
            *o = v - b;
            top = top.max(o.abs());
        }
    }
    if top > 0.0 {
        let e = exponent(top);
        for r in y.chunks_exact_mut(p) {
            meter.spend(p)?;
            r.iter_mut().for_each(|v| *v = scale(*v, -e));
        }
    }
    Ok(y)
}

fn dist2(a: &[f64], b: &[f64]) -> f64 {
    a.iter().zip(b).map(|(x, y)| (x - y) * (x - y)).sum()
}

/// Lloyd's iteration from the rows `starts` as centres. Rules for ties and empty clusters: SPEC.md section 4.
pub fn lloyd(x: &Matrix, starts: &[usize], max_iter: usize, cancel: Cancel) -> Result<KMeans, Error> {
    let (n, p, k) = (x.rows(), x.cols(), starts.len());
    if k == 0 || k > n {
        return Err(Error::BadParameter("number of starts must be 1..=n"));
    }
    if max_iter == 0 {
        return Err(Error::BadParameter("max_iter must be at least 1"));
    }
    if let Some(&s) = starts.iter().find(|&&s| s >= n) {
        return Err(Error::BadIndex(s));
    }
    let y = normalised(x, cancel)?;
    let mut centre = filled(k * p, 0f64, "k-means")?;
    for (c, &s) in centre.chunks_exact_mut(p).zip(starts) {
        c.copy_from_slice(&y[s * p..(s + 1) * p]);
    }
    let mut labels = filled(n, u32::MAX, "k-means")?;
    let mut dist = filled(n, 0f64, "k-means")?;
    let mut size = filled(k, 0usize, "k-means")?;
    let mut first = filled(k, usize::MAX, "k-means")?;
    let mut meter = Meter::new(cancel);
    for it in 1..=max_iter {
        let mut changed = false;
        size.fill(0);
        for (i, r) in y.chunks_exact(p).enumerate() {
            meter.spend(k * p)?;
            let (mut best, mut at) = (f64::INFINITY, 0usize);
            for (c, m) in centre.chunks_exact(p).enumerate() {
                let d = dist2(r, m);
                if d < best {
                    best = d;
                    at = c;
                }
            }
            changed |= labels[i] != at as u32;
            labels[i] = at as u32;
            dist[i] = best;
            size[at] += 1;
        }
        for c in 0..k {
            if size[c] > 0 {
                continue;
            }
            poll(cancel)?;
            let (mut far, mut at) = (0.0, usize::MAX);
            for i in 0..n {
                if dist[i] > far && size[labels[i] as usize] > 1 {
                    far = dist[i];
                    at = i;
                }
            }
            if at == usize::MAX {
                break;
            }
            size[labels[at] as usize] -= 1;
            size[c] = 1;
            labels[at] = c as u32;
            dist[at] = 0.0;
            changed = true;
        }
        if !changed {
            return Ok(KMeans { labels, iterations: it, converged: true });
        }
        // Centre = first row of the cluster + mean difference from it: exactly the row when all rows are equal. The plain
        // sum/size is not, and the tiny distance left would send equal rows to empty clusters again and again.
        centre.fill(0.0);
        first.fill(usize::MAX);
        for (i, (r, &l)) in y.chunks_exact(p).zip(&labels).enumerate() {
            meter.spend(p)?;
            let l = l as usize;
            if first[l] == usize::MAX {
                first[l] = i;
            }
            let base = &y[first[l] * p..(first[l] + 1) * p];
            for ((c, v), b) in centre[l * p..(l + 1) * p].iter_mut().zip(r).zip(base) {
                *c += v - b;
            }
        }
        for ((c, &s), &f) in centre.chunks_exact_mut(p).zip(&size).zip(&first) {
            // The centre of a cluster left empty stays at 0; any place will do.
            if s > 0 {
                c.iter_mut().zip(&y[f * p..(f + 1) * p]).for_each(|(c, b)| *c = b + *c / s as f64);
            }
        }
    }
    Ok(KMeans { labels, iterations: max_iter, converged: false })
}

/// `first`, then always the row farthest from the rows chosen so far (lowest index on ties).
pub fn maximin_starts(x: &Matrix, k: usize, first: usize, cancel: Cancel) -> Result<Vec<usize>, Error> {
    let (n, p) = (x.rows(), x.cols());
    if k == 0 || k > n {
        return Err(Error::BadParameter("number of starts must be 1..=n"));
    }
    if first >= n {
        return Err(Error::BadIndex(first));
    }
    let y = normalised(x, cancel)?;
    let mut near = filled(n, f64::INFINITY, "starts")?;
    let mut meter = Meter::new(cancel);
    let mut out = Vec::new();
    let mut at = first;
    loop {
        poll(cancel)?;
        out.push(at);
        // Chosen rows are never taken again, also when all others coincide with one.
        near[at] = -1.0;
        if out.len() == k {
            return Ok(out);
        }
        let c = at;
        let mut far = -1.0;
        for i in 0..n {
            if near[i] < 0.0 {
                continue;
            }
            meter.spend(p)?;
            near[i] = near[i].min(dist2(&y[i * p..(i + 1) * p], &y[c * p..(c + 1) * p]));
            if near[i] > far {
                far = near[i];
                at = i;
            }
        }
    }
}

/// k different rows out of n from k uniforms in [0,1]: position t takes a uniform choice among the rows
/// not yet taken (the first k steps of a shuffle).
pub fn starts_from_uniforms(n: usize, u: &[f64]) -> Result<Vec<usize>, Error> {
    if u.is_empty() || u.len() > n {
        return Err(Error::BadParameter("number of starts must be 1..=n"));
    }
    let mut row = filled(n, 0usize, "starts")?;
    row.iter_mut().enumerate().for_each(|(i, r)| *r = i);
    for (t, &v) in u.iter().enumerate() {
        if !(0.0..=1.0).contains(&v) {
            return Err(Error::BadDraw(0));
        }
        let left = n - t;
        row.swap(t, t + ((v * left as f64) as usize).min(left - 1));
    }
    row.truncate(u.len());
    Ok(row)
}
