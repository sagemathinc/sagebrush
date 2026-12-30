//! Stabilities, the choice of clusters, labels and memberships.
use crate::util::{filled, with_room, Ticker};
use crate::{Convention, Error, Params, Row, Selection};

pub struct Flat {
    pub labels: Vec<i64>,
    pub memberships: Vec<f64>,
    pub stabilities: Vec<f64>,
    pub selected: Vec<usize>,
}

/// inf - inf is 0 here.
fn life(lambda: f64, birth: f64) -> f64 {
    if lambda == birth {
        0.0
    } else {
        lambda - birth
    }
}

/// Clusters are numbered from 0, the root, in this module.
struct Clusters {
    parent: Vec<usize>,
    /// Height and lambda at birth.
    height: Vec<f64>,
    birth: Vec<f64>,
    size: Vec<usize>,
    /// The largest lambda of a row.
    last: Vec<f64>,
    stability: Vec<f64>,
}

fn clusters(rows: &[Row], n: usize, merged: bool) -> Result<Clusters, Error> {
    let count = 1 + rows.iter().filter(|r| r.child >= n).count();
    let mut c = Clusters {
        parent: filled(count, 0)?,
        height: filled(count, f64::INFINITY)?,
        birth: filled(count, 0.0)?,
        size: filled(count, n)?,
        last: filled(count, 0.0)?,
        stability: filled(count, 0.0)?,
    };
    // Rows of equal lambda not yet added; the rows of a cluster come by ascending lambda.
    let mut open = filled(if merged { count } else { 0 }, (0.0, 0usize))?;
    for r in rows {
        let p = r.parent - n;
        if r.child >= n {
            let k = r.child - n;
            (c.parent[k], c.height[k], c.birth[k], c.size[k]) = (p, r.height, r.lambda, r.size);
        }
        c.last[p] = c.last[p].max(r.lambda);
        if !merged {
            c.stability[p] += life(r.lambda, c.birth[p]) * r.size as f64;
        } else if open[p].0 == r.lambda {
            open[p].1 += r.size;
        } else {
            // The first row of a cluster has nothing before it.
            if open[p].1 > 0 {
                c.stability[p] += life(open[p].0, c.birth[p]) * open[p].1 as f64;
            }
            open[p] = (r.lambda, r.size);
        }
    }
    for (p, (lambda, size)) in open.into_iter().enumerate() {
        if size > 0 {
            c.stability[p] += life(lambda, c.birth[p]) * size as f64;
        }
    }
    Ok(c)
}

pub fn select(rows: &[Row], n: usize, p: &Params, t: &mut Ticker) -> Result<Flat, Error> {
    let merged = p.convention == Convention::Merged;
    t.tick(4 * n)?;
    let c = clusters(rows, n, merged)?;
    let count = c.parent.len();
    let split = count > 1;
    let mut on = filled(count, false)?;
    match p.selection {
        Selection::Leaf => {
            on.fill(true);
            for k in 1..count {
                on[c.parent[k]] = false;
            }
            on[0] &= p.allow_single_cluster && merged;
        }
        Selection::Eom => {
            // Siblings have consecutive numbers, all higher than their parent's.
            let mut family = filled(count, (0usize, 0usize))?;
            for k in 1..count {
                let f = &mut family[c.parent[k]];
                *f = if f.1 == 0 { (k, k + 1) } else { (f.0, k + 1) };
            }
            let mut value = c.stability.clone();
            let mut terms: Vec<f64> = Vec::new();
            let first = !p.allow_single_cluster as usize;
            for k in (first..count).rev() {
                let (start, end) = family[k];
                terms.clear();
                terms.try_reserve(end - start).map_err(|_| Error::OutOfMemory)?;
                terms.extend_from_slice(&value[start..end]);
                if merged {
                    terms.sort_unstable_by(f64::total_cmp);
                }
                let below = terms.iter().fold(0.0, |s, v| s + v);
                let size = if k == 0 && !merged { c.size[start..end].iter().sum() } else { c.size[k] };
                if below > c.stability[k] || p.max_cluster_size.is_some_and(|m| size > m) {
                    value[k] = below;
                } else {
                    on[k] = true;
                }
            }
            // Drop what lies below a selected cluster.
            let mut covered = filled(count, false)?;
            for k in 1..count {
                let up = c.parent[k];
                covered[k] = covered[up] || on[up];
                if covered[k] {
                    on[k] = false;
                }
            }
        }
    }
    if p.epsilon > 0.0 && split && !on[0] {
        let mut kept = filled(count, false)?;
        let last_stop = |k: usize| c.parent[k] == 0 && !p.allow_single_cluster;
        // Where a climb that has arrived at k ends.
        let mut goal = filled(count, 0usize)?;
        for k in 1..count {
            let far = if merged { c.height[k] >= p.epsilon } else { 1.0 / c.birth[k] > p.epsilon };
            goal[k] = if far || last_stop(k) { k } else { goal[c.parent[k]] };
        }
        for k in (1..count).filter(|&k| on[k]) {
            let stays = if merged { c.height[k] >= p.epsilon } else { 1.0 / c.birth[k] >= p.epsilon };
            kept[if stays || last_stop(k) { k } else { goal[c.parent[k]] }] = true;
        }
        on = kept;
    }
    let mut selected = with_room(on.iter().filter(|x| **x).count())?;
    selected.extend((0..count).filter(|&k| on[k]));
    // The label of a point that falls out of k, and the cluster it then belongs to.
    let mut label = filled(count, (-1i64, 0usize))?;
    for (l, &k) in selected.iter().enumerate() {
        label[k] = (l as i64, k);
    }
    for k in 1..count {
        if !on[k] {
            label[k] = label[c.parent[k]];
        }
    }
    let alone = selected == [0];
    let mut labels = filled(n, -1i64)?;
    let mut memberships = filled(n, 0.0)?;
    for r in rows.iter().filter(|r| r.child < n) {
        let (l, k) = label[r.parent - n];
        if l < 0 {
            continue;
        }
        if k == 0 {
            let inside = if p.epsilon == 0.0 {
                r.lambda >= c.last[0]
            } else if merged {
                r.height <= p.epsilon
            } else {
                r.lambda >= 1.0 / p.epsilon
            };
            if !(alone && inside) {
                continue;
            }
        }
        labels[r.child] = l;
        let last = c.last[k];
        memberships[r.child] = if last == 0.0 || r.lambda.is_infinite() { 1.0 } else { r.lambda.min(last) / last };
    }
    selected.iter_mut().for_each(|k| *k += n);
    Ok(Flat { labels, memberships, stabilities: c.stability, selected })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn sums_do_not_depend_on_the_order_of_children() {
        // The root has stability 0.6 and three children with 0.1, 0.2, 0.3, whose f64 sum is 0.6 or the number after it, depending on the order.
        let n = 7;
        let row = |parent, child, lambda: f64, size| Row { parent, child, height: 1.0 / lambda, lambda, size };
        for lives in [[0.1, 0.2, 0.3], [0.3, 0.2, 0.1], [0.2, 0.3, 0.1]] {
            let mut rows: Vec<Row> = (0..3).map(|k| row(n, n + 1 + k, 0.0, 2)).collect();
            rows.push(row(n, 6, 0.6, 1));
            for (k, life) in lives.into_iter().enumerate() {
                rows.extend([row(n + 1 + k, 2 * k, 0.0, 1), row(n + 1 + k, 2 * k + 1, life, 1)]);
            }
            let p = Params { min_cluster_size: 2, allow_single_cluster: true, ..Params::default() };
            let flat = select(&rows, n, &p, &mut Ticker::new(&mut || false)).unwrap();
            assert_eq!(flat.stabilities[0], 0.6);
            assert_eq!(flat.selected, [8, 9, 10], "{lives:?}");
        }
    }
}
