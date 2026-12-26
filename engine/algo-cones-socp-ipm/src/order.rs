//! Approximate minimum degree ordering on the quotient graph.
//!
//! Written from the description of the method of Amestoy, Davis and Duff given in Chang, Buluc and Demmel,
//! "Parallelizing the Approximate Minimum Degree Ordering Algorithm", Sections 2.1, 2.2, 2.4 (Algorithm 2.1), with
//! element absorption, mass elimination and merging of indistinguishable variables.

use crate::{Cancel, Error};

const NONE: u32 = u32::MAX;
/// Steps between two polls of `cancel`: about a millisecond.
pub(crate) const POLL: usize = 200_000;

/// Doubly linked lists of variables by approximate degree.
struct Buckets {
    head: Vec<u32>,
    next: Vec<u32>,
    prev: Vec<u32>,
    at: Vec<u32>,
    min: usize,
}

impl Buckets {
    fn new(n: usize) -> Self {
        Buckets { head: vec![NONE; n + 1], next: vec![NONE; n], prev: vec![NONE; n], at: vec![NONE; n], min: 0 }
    }
    fn insert(&mut self, i: usize, d: usize) {
        let d = d.min(self.head.len() - 1);
        let h = self.head[d];
        self.next[i] = h;
        self.prev[i] = NONE;
        if h != NONE {
            self.prev[h as usize] = i as u32;
        }
        self.head[d] = i as u32;
        self.at[i] = d as u32;
        self.min = self.min.min(d);
    }
    fn remove(&mut self, i: usize) {
        if self.at[i] == NONE {
            return;
        }
        let (p, n) = (self.prev[i], self.next[i]);
        if p != NONE {
            self.next[p as usize] = n;
        } else {
            self.head[self.at[i] as usize] = n;
        }
        if n != NONE {
            self.prev[n as usize] = p;
        }
        self.at[i] = NONE;
    }
    fn pop_min(&mut self) -> Option<usize> {
        while self.min < self.head.len() {
            let h = self.head[self.min];
            if h != NONE {
                self.remove(h as usize);
                return Some(h as usize);
            }
            self.min += 1;
        }
        None
    }
}

/// `adj` holds, for each vertex, its neighbours (symmetric, no loops, no repeats).
/// Returns `perm` with `perm[k]` = the vertex eliminated k-th.
pub(crate) fn amd(mut adj: Vec<Vec<u32>>, cancel: Cancel) -> Result<Vec<u32>, Error> {
    let n = adj.len();
    // weight of a live supervariable; 0 once it is merged, eliminated or an element
    let mut nv = vec![1u32; n];
    let mut elems: Vec<Vec<u32>> = vec![Vec::new(); n]; // E_v
    let mut le: Vec<Vec<u32>> = vec![Vec::new(); n]; // L_e
    let mut lsize = vec![0usize; n]; // weight of L_e
    let mut live = vec![false; n]; // live elements
    let mut members: Vec<Vec<u32>> = vec![Vec::new(); n]; // merged into this one
    if cancel() {
        return Err(Error::Cancelled);
    }
    let mut deg: Vec<usize> = adj.iter().map(|a| a.len()).collect();
    let mut b = Buckets::new(n);
    let mut order: Vec<u32> = Vec::with_capacity(n);

    // rows that are nearly full are ordered last
    let dense = ((10.0 * (n as f64).sqrt()) as usize).max(16);
    let mut last: Vec<u32> = Vec::new();
    for i in 0..n {
        if deg[i] > dense {
            last.push(i as u32);
            nv[i] = 0;
        }
    }
    if !last.is_empty() {
        last.sort_by_key(|&i| deg[i as usize]);
        for i in 0..n {
            if nv[i] == 0 {
                adj[i] = Vec::new();
            } else {
                adj[i].retain(|&j| nv[j as usize] != 0);
                deg[i] = adj[i].len();
            }
        }
    }
    for i in (0..n).rev() {
        if nv[i] != 0 {
            b.insert(i, deg[i]);
        }
    }

    let mut w = vec![-1i64; n]; // |L_e \ L_p| while a pivot is processed, else -1
    let mut in_lp = vec![0u64; n]; // stamp
    let mut mark = vec![0u64; n];
    let mut stamp = 0u64;
    let mut left: usize = n - last.len();
    let mut work = 0usize; // list entries read since the last poll
    let mut touched: Vec<u32> = Vec::new();
    let mut hashes: Vec<(u64, u32)> = Vec::new();

    while let Some(p) = b.pop_min() {
        work += 100;
        if work > POLL {
            work = 0;
            if cancel() {
                return Err(Error::Cancelled);
            }
        }
        // L_p = (A_p union of L_e, e in E_p) \ {p}
        stamp += 1;
        in_lp[p] = stamp;
        let mut lp: Vec<u32> = Vec::new();
        for v in std::mem::take(&mut adj[p]) {
            if nv[v as usize] != 0 && in_lp[v as usize] != stamp {
                in_lp[v as usize] = stamp;
                lp.push(v);
            }
        }
        for e in std::mem::take(&mut elems[p]) {
            if !live[e as usize] {
                continue;
            }
            live[e as usize] = false; // absorbed into p
            for v in std::mem::take(&mut le[e as usize]) {
                if nv[v as usize] != 0 && in_lp[v as usize] != stamp {
                    in_lp[v as usize] = stamp;
                    lp.push(v);
                }
            }
        }
        left -= nv[p] as usize;
        nv[p] = 0;
        let mut lpw: usize = lp.iter().map(|&v| nv[v as usize] as usize).sum();

        // w[e] = |L_e \ L_p|
        touched.clear();
        for &v in &lp {
            let vw = nv[v as usize] as i64;
            work += 2 * (elems[v as usize].len() + adj[v as usize].len()) + 10;
            for &e in &elems[v as usize] {
                let e = e as usize;
                if live[e] {
                    if w[e] < 0 {
                        w[e] = lsize[e] as i64;
                        touched.push(e as u32);
                    }
                    w[e] -= vw;
                }
            }
        }

        // new degrees, clean lists, hashes
        hashes.clear();
        let mut mass: Vec<u32> = Vec::new();
        for &v in &lp {
            let v = v as usize;
            b.remove(v);
            let mut h = 0u64;
            let mut d = 0usize;
            let mut ev = std::mem::take(&mut elems[v]);
            ev.retain(|&e| live[e as usize] && w[e as usize] > 0);
            for &e in &ev {
                d += w[e as usize] as usize;
                h = h.wrapping_add(u64::from(e).wrapping_mul(0x9E37_79B9_7F4A_7C15));
            }
            let mut av = std::mem::take(&mut adj[v]);
            // an edge inside L_p is covered by the new element
            av.retain(|&j| nv[j as usize] != 0 && in_lp[j as usize] != stamp);
            for &j in &av {
                d += nv[j as usize] as usize;
                h = h.wrapping_add(u64::from(j).wrapping_mul(0xD1B5_4A32_D192_ED03));
            }
            if ev.is_empty() && av.is_empty() {
                mass.push(v as u32); // its neighbourhood is L_p: eliminate it with p
                continue;
            }
            let vw = nv[v] as usize;
            let ext = lpw.saturating_sub(vw);
            deg[v] = (d + ext).min(deg[v] + ext).min(left.saturating_sub(vw));
            ev.push(p as u32);
            elems[v] = ev;
            adj[v] = av;
            hashes.push((h, v as u32));
        }
        for &e in &touched {
            // an element contained in L_p is absorbed as well
            if w[e as usize] <= 0 {
                live[e as usize] = false;
                le[e as usize] = Vec::new();
            }
            w[e as usize] = -1;
        }
        for &v in &mass {
            let v = v as usize;
            left -= nv[v] as usize;
            lpw -= nv[v] as usize;
            nv[v] = 0;
            members[p].push(v as u32);
        }

        // merge variables with the same A_v and E_v
        hashes.sort_unstable();
        let mut i = 0;
        while i < hashes.len() {
            let mut j = i + 1;
            while j < hashes.len() && hashes[j].0 == hashes[i].0 {
                j += 1;
            }
            // compare each with the first few representatives of its hash class
            let mut reps: Vec<u32> = Vec::new();
            for &(_, v) in &hashes[i..j] {
                let vu = v as usize;
                let mut merged = false;
                for &r in reps.iter().take(8) {
                    let ru = r as usize;
                    if adj[ru].len() != adj[vu].len() || elems[ru].len() != elems[vu].len() {
                        continue;
                    }
                    stamp += 1;
                    for &x in adj[ru].iter().chain(&elems[ru]) {
                        mark[x as usize] = stamp;
                    }
                    if adj[vu].iter().chain(&elems[vu]).all(|&x| mark[x as usize] == stamp) {
                        let vw = nv[vu] as usize;
                        nv[ru] += nv[vu];
                        nv[vu] = 0;
                        deg[ru] = deg[ru].saturating_sub(vw);
                        adj[vu] = Vec::new();
                        elems[vu] = Vec::new();
                        members[ru].push(v);
                        merged = true;
                        break;
                    }
                }
                if !merged {
                    reps.push(v);
                }
            }
            i = j;
        }
        lp.retain(|&v| nv[v as usize] != 0);
        for &v in &lp {
            b.insert(v as usize, deg[v as usize]);
        }
        if !lp.is_empty() {
            live[p] = true;
            lsize[p] = lpw;
            le[p] = lp;
        }
        order.push(p as u32);
    }

    // expand the merged variables
    let mut perm = Vec::with_capacity(n);
    let mut stack: Vec<u32> = Vec::new();
    for &p in &order {
        stack.push(p);
        while let Some(v) = stack.pop() {
            perm.push(v);
            stack.extend_from_slice(&members[v as usize]);
        }
    }
    perm.extend_from_slice(&last);
    Ok(perm)
}

#[cfg(test)]
mod tests {
    use super::*;
    fn graph(n: usize, edges: &[(usize, usize)]) -> Vec<Vec<u32>> {
        let mut s = vec![std::collections::BTreeSet::new(); n];
        for &(i, j) in edges {
            if i != j {
                s[i].insert(j as u32);
                s[j].insert(i as u32);
            }
        }
        s.into_iter().map(|x| x.into_iter().collect()).collect()
    }
    /// Fill of an ordering, by eliminating vertices in the plain graph.
    fn fill(g: &[Vec<u32>], perm: &[u32]) -> usize {
        let mut s: Vec<std::collections::BTreeSet<u32>> = g.iter().map(|x| x.iter().copied().collect()).collect();
        let mut f = 0;
        for &p in perm {
            let nb: Vec<u32> = s[p as usize].iter().copied().collect();
            f += nb.len();
            for &i in &nb {
                s[i as usize].remove(&p);
                for &j in &nb {
                    if i != j {
                        s[i as usize].insert(j);
                    }
                }
            }
        }
        f
    }
    #[test]
    fn polls_follow_the_work_and_not_the_pivots() {
        // few pivots with long lists: 1500 vertices of degree about 300
        let mut seed = 1u64;
        let mut rnd = move || {
            seed = seed.wrapping_mul(6364136223846793005).wrapping_add(1442695040888963407);
            (seed >> 33) as usize % 1500
        };
        let e: Vec<_> = (0..225_000).map(|_| (rnd(), rnd())).collect();
        let polls = std::cell::Cell::new(0);
        amd(graph(1500, &e), &|| {
            polls.set(polls.get() + 1);
            false
        })
        .unwrap();
        assert!(polls.get() >= 10, "{}", polls.get()); // one per 256 pivots would be 5
    }
    #[test]
    fn permutations_and_fill() {
        let mut seed = 12345u64;
        let mut rnd = move |k: usize| {
            seed = seed.wrapping_mul(6364136223846793005).wrapping_add(1442695040888963407);
            ((seed >> 33) as usize) % k
        };
        for n in [0usize, 1, 2, 5, 30, 200] {
            for m in [0, n / 2, n, 3 * n] {
                let e: Vec<_> = if n == 0 { vec![] } else { (0..m).map(|_| (rnd(n), rnd(n))).collect() };
                let perm = amd(graph(n, &e), &|| false).unwrap();
                let mut q = perm.clone();
                q.sort();
                assert_eq!(q, (0..n as u32).collect::<Vec<_>>());
            }
        }
        // a tree has an ordering without fill, and minimum degree finds it
        let e: Vec<_> = (1..300).map(|i| (i, rnd(i))).collect();
        let g = graph(300, &e);
        assert_eq!(fill(&g, &amd(g.clone(), &|| false).unwrap()), 299);
        // 20 x 20 grid: far below the banded ordering
        let mut e = vec![];
        for i in 0..20 {
            for j in 0..20 {
                if i > 0 { e.push((20 * i + j, 20 * (i - 1) + j)) }
                if j > 0 { e.push((20 * i + j, 20 * i + j - 1)) }
            }
        }
        let g = graph(400, &e);
        let natural: Vec<u32> = (0..400).collect();
        let (a, b) = (fill(&g, &amd(g.clone(), &|| false).unwrap()), fill(&g, &natural));
        assert!(2 * a < b, "{a} {b}");
    }
}
