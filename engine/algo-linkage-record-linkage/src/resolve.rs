use crate::blocking::pair_set;
use crate::{reserve, sort, tick, Cancel, Error, Sum};
use std::cmp::Reverse;
use std::collections::{BinaryHeap, HashSet};

#[derive(Debug, Clone, Copy, PartialEq)]
pub struct ScoredPair {
    pub i: u32,
    pub j: u32,
    pub weight: f64,
}

/// A one-to-one set of pairs of largest total weight, with its proof.
#[derive(Debug, Clone, PartialEq)]
pub struct Assignment {
    /// In increasing i.
    pub pairs: Vec<ScoredPair>,
    pub total: f64,
    /// The weights used are the integers round(w 2^scale).
    pub scale: i32,
    /// Sum of the integer weights = sum of all duals.
    pub integer_total: i128,
    /// Duals >= 0 of the records with a pair; u_i + v_j >= w_ij.
    pub left_duals: Vec<(u32, i64)>,
    pub right_duals: Vec<(u32, i64)>,
    /// `total` is within this of the largest total.
    pub gap_bound: f64,
}

fn check_threshold(t: f64) -> Result<(), Error> {
    if t.is_nan() {
        return Err(Error::Range("NaN as threshold"));
    }
    Ok(())
}

/// Every pair once and no NaN.
pub(crate) fn check_pairs(pairs: &[ScoredPair], cancel: Cancel) -> Result<(), Error> {
    if pairs.iter().any(|p| p.weight.is_nan()) {
        return Err(Error::Range("NaN as weight"));
    }
    if pairs.windows(2).all(|w| (w[0].i, w[0].j) < (w[1].i, w[1].j)) {
        return Ok(());
    }
    let v: Vec<(u32, u32)> = pairs.iter().map(|p| (p.i, p.j)).collect();
    pair_set(&v, None, cancel).map(|_| ())
}

const FREE: u32 = u32::MAX;

/// The pairs that `f` takes, counted first so that their list has its size at once.
fn keep(pairs: &[ScoredPair], f: impl Fn(&ScoredPair) -> bool) -> Result<Vec<ScoredPair>, Error> {
    let mut v = reserve(pairs.iter().filter(|p| f(p)).count())?;
    v.extend(pairs.iter().filter(|p| f(p)));
    Ok(v)
}

/// Linkage of two tables: each record at most once, largest total weight.
pub fn one_to_one(pairs: &[ScoredPair], threshold: f64, cancel: Cancel) -> Result<Assignment, Error> {
    check_threshold(threshold)?;
    check_pairs(pairs, cancel)?;
    let mut used = keep(pairs, |p| p.weight >= threshold && p.weight > 0.0)?;
    if used.iter().any(|p| p.weight.is_infinite()) {
        return Err(Error::Range("infinite weight; smooth the model"));
    }
    if used.len() >= FREE as usize {
        return Err(Error::TooLarge("pairs"));
    }
    sort(&mut used, &|a, b| (a.i, a.j).cmp(&(b.i, b.j)), cancel)?;
    let ids = |f: fn(&ScoredPair) -> u32| -> Result<Vec<u32>, Error> {
        let mut v: Vec<u32> = reserve(used.len())?;
        v.extend(used.iter().map(f));
        sort(&mut v, &|a, b| a.cmp(b), cancel)?;
        v.dedup();
        v.shrink_to_fit();
        Ok(v)
    };
    let (rows, cols) = (ids(|p| p.i)?, ids(|p| p.j)?);

    // 2^scale brings the largest weight to at most 2^50
    let top = used.iter().fold(0.0, |a: f64, p| a.max(p.weight));
    let mut scale = 1000;
    while scale > -1000 && top * 2f64.powi(scale) > (1u64 << 50) as f64 {
        scale -= 1;
    }
    let factor = 2f64.powi(scale);
    let mut start = vec![0usize];
    let mut edges: Vec<(u32, i64)> = reserve(used.len())?;
    for (n, p) in used.iter().enumerate() {
        tick(n, cancel)?;
        if n > 0 && p.i != used[n - 1].i {
            start.push(n);
        }
        let c = cols.partition_point(|j| *j < p.j) as u32;
        edges.push((c, (p.weight * factor).round() as i64));
    }
    start.push(used.len());
    let row = |r: usize| start[r]..start[r + 1];

    let mut u: Vec<i64> = (0..rows.len()).map(|r| edges[row(r)].iter().map(|e| e.1).max().unwrap_or(0)).collect();
    let mut v = vec![0i64; cols.len()];
    // edge by which a row is matched, row by which a column is matched
    let mut row_edge = vec![FREE; rows.len()];
    let mut col_row = vec![FREE; cols.len()];
    let mut dist = vec![i64::MAX; cols.len()];
    // edge and row by which a column was reached
    let mut via = vec![(FREE, FREE); cols.len()];
    let mut touched: Vec<u32> = Vec::new();
    let mut heap: BinaryHeap<Reverse<(i64, u32)>> = BinaryHeap::new();
    let mut steps = 0u32;
    // heaviest rows first: they are seldom moved again
    let mut by_weight: Vec<usize> = (0..rows.len()).collect();
    sort(&mut by_weight, &|a, b| u[*b].cmp(&u[*a]).then(a.cmp(b)), cancel)?;
    for r in by_weight {
        heap.clear();
        let mut done_rows: Vec<(u32, i64)> = Vec::new();
        let mut done_cols: Vec<(u32, i64)> = Vec::new();
        // the path may end at a row, which becomes free, or at a free column
        let mut best = (u[r], r);
        let mut end_col = None;
        let mut scan = Some((r, 0));
        loop {
            if let Some((i, d)) = scan.take() {
                done_rows.push((i as u32, d));
                if d + u[i] < best.0 {
                    best = (d + u[i], i);
                    end_col = None;
                }
                for e in row(i) {
                    steps = steps.wrapping_add(1);
                    if steps % 4096 == 0 && cancel() {
                        return Err(Error::Cancelled);
                    }
                    let (c, w) = (edges[e].0 as usize, edges[e].1);
                    let nd = d + (u[i] + v[c] - w);
                    if nd < dist[c] && nd < best.0 {
                        if dist[c] == i64::MAX {
                            touched.push(c as u32);
                        }
                        dist[c] = nd;
                        via[c] = (e as u32, i as u32);
                        if col_row[c] == FREE {
                            best.0 = nd;
                            end_col = Some(c);
                        } else {
                            heap.push(Reverse((nd, c as u32)));
                        }
                    }
                }
            }
            match heap.pop() {
                Some(Reverse((d, c))) if d < best.0 => {
                    if d > dist[c as usize] {
                        continue;
                    }
                    done_cols.push((c, d));
                    scan = Some((col_row[c as usize] as usize, d));
                }
                _ => break,
            }
        }
        let delta = best.0;
        done_rows.iter().for_each(|(i, d)| u[*i as usize] -= (delta - d).max(0));
        done_cols.iter().for_each(|(c, d)| v[*c as usize] += (delta - d).max(0));
        // exchange along the path back to r
        let mut at = match end_col {
            Some(c) => Some(c),
            None if best.1 == r => None,
            None => {
                let e = std::mem::replace(&mut row_edge[best.1], FREE);
                Some(edges[e as usize].0 as usize)
            }
        };
        while let Some(c) = at {
            let (e, i) = via[c];
            let before = std::mem::replace(&mut row_edge[i as usize], e);
            col_row[c] = i;
            at = (i as usize != r).then(|| edges[before as usize].0 as usize);
        }
        for c in touched.drain(..) {
            dist[c as usize] = i64::MAX;
        }
    }

    let chosen: Vec<usize> = row_edge.iter().filter(|e| **e != FREE).map(|e| *e as usize).collect();
    let integer_total: i128 = chosen.iter().map(|e| edges[*e].1 as i128).sum();
    let dual: i128 = u.iter().chain(&v).map(|x| *x as i128).sum();
    let covered = (0..rows.len()).all(|r| edges[row(r)].iter().all(|(c, w)| u[r] + v[*c as usize] >= *w));
    let distinct: HashSet<u32> = chosen.iter().map(|e| edges[*e].0).collect();
    if dual != integer_total || !covered || u.iter().chain(&v).any(|x| *x < 0) || distinct.len() != chosen.len() {
        return Err(Error::Numerical("the assignment is not proved"));
    }
    let out: Vec<ScoredPair> = chosen.iter().map(|e| used[*e]).collect();
    let mut total = Sum::default();
    out.iter().for_each(|p| total.add(p.weight));
    if !total.get().is_finite() {
        return Err(Error::Range("the total weight passes the f64 range"));
    }
    Ok(Assignment {
        total: total.get(),
        scale,
        integer_total,
        gap_bound: rows.len().min(cols.len()) as f64 / factor,
        left_duals: rows.into_iter().zip(u).collect(),
        right_duals: cols.into_iter().zip(v).collect(),
        pairs: out,
    })
}

/// Heaviest pair first, ties by (i, j), if both records are free. With
/// `one_table` i and j are rows of the same table. In increasing (i, j).
pub fn greedy(pairs: &[ScoredPair], threshold: f64, one_table: bool, cancel: Cancel) -> Result<Vec<ScoredPair>, Error> {
    check_threshold(threshold)?;
    check_pairs(pairs, cancel)?;
    if one_table && pairs.iter().any(|p| p.i >= p.j) {
        return Err(Error::Shape("pairs of one table need i < j"));
    }
    let mut v = keep(pairs, |p| p.weight >= threshold)?;
    // + 0.0 makes -0 and 0 a tie
    sort(&mut v, &|a, b| (b.weight + 0.0).total_cmp(&(a.weight + 0.0)).then((a.i, a.j).cmp(&(b.i, b.j))), cancel)?;
    let mut used: HashSet<(bool, u32)> = HashSet::new();
    let (mut seen, mut stopped) = (0, false);
    v.retain(|p| {
        stopped = stopped || tick(seen, cancel).is_err();
        seen += 1;
        if stopped {
            return false;
        }
        let (a, b) = ((false, p.i), (!one_table, p.j));
        let free = !used.contains(&a) && !used.contains(&b);
        if free {
            used.insert(a);
            used.insert(b);
        }
        free
    });
    if stopped {
        return Err(Error::Cancelled);
    }
    sort(&mut v, &|a, b| (a.i, a.j).cmp(&(b.i, b.j)), cancel)?;
    Ok(v)
}

#[derive(Debug, Clone, PartialEq)]
pub struct Clusters {
    /// Cluster of each record of the first and of the second table (empty for one table).
    pub left: Vec<u32>,
    pub right: Vec<u32>,
    /// Number of records of each cluster.
    pub sizes: Vec<u32>,
    /// (size, number of clusters of this size), sizes increasing.
    pub histogram: Vec<(u32, u32)>,
    /// Clusters that are more than one pair or one record.
    pub not_one_to_one: usize,
}

/// Connected components of the pairs of weight at least `threshold`.
pub fn clusters(rows_a: usize, rows_b: Option<usize>, pairs: &[ScoredPair], threshold: f64, cancel: Cancel) -> Result<Clusters, Error> {
    check_threshold(threshold)?;
    check_pairs(pairs, cancel)?;
    let n = rows_a.checked_add(rows_b.unwrap_or(0)).filter(|n| *n < FREE as usize).ok_or(Error::TooLarge("records"))?;
    let bad = |p: &ScoredPair| p.i as usize >= rows_a || p.j as usize >= rows_b.unwrap_or(rows_a) || (rows_b.is_none() && p.i >= p.j);
    if pairs.iter().any(bad) {
        return Err(Error::Shape("a pair outside the tables, or not i < j"));
    }
    let mut parent: Vec<u32> = reserve(n)?;
    parent.extend(0..n as u32);
    fn root(parent: &mut [u32], mut x: u32) -> u32 {
        while parent[x as usize] != x {
            let up = parent[parent[x as usize] as usize];
            parent[x as usize] = up;
            x = up;
        }
        x
    }
    let shift = if rows_b.is_some() { rows_a as u32 } else { 0 };
    for (k, p) in pairs.iter().filter(|p| p.weight >= threshold).enumerate() {
        tick(k, cancel)?;
        let (a, b) = (root(&mut parent, p.i), root(&mut parent, p.j + shift));
        // the smallest record stays the root
        parent[a.max(b) as usize] = a.min(b);
    }
    let mut label: Vec<u32> = reserve(n)?;
    let mut sizes: Vec<u32> = Vec::new();
    let mut sides: Vec<[u32; 2]> = Vec::new();
    for x in 0..n as u32 {
        tick(x as usize, cancel)?;
        let r = root(&mut parent, x);
        let l = if r == x {
            sizes.try_reserve(1).and_then(|_| sides.try_reserve(1)).map_err(|_| Error::Memory)?;
            sizes.push(0);
            sides.push([0; 2]);
            sizes.len() as u32 - 1
        } else {
            label[r as usize]
        };
        label.push(l);
        sizes[l as usize] += 1;
        sides[l as usize][(x as usize >= rows_a) as usize] += 1;
    }
    let mut sorted = reserve(sizes.len())?;
    sorted.extend_from_slice(&sizes);
    sort(&mut sorted, &|a, b| a.cmp(b), cancel)?;
    let histogram = sorted.chunk_by(|a, b| a == b).map(|c| (c[0], c.len() as u32)).collect();
    let most = if rows_b.is_some() { 1 } else { 2 };
    Ok(Clusters {
        not_one_to_one: sides.iter().filter(|s| s[0] > most || s[1] > most).count(),
        right: label.split_off(rows_a),
        left: label,
        sizes,
        histogram,
    })
}
