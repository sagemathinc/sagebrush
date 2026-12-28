//! Approximate minimum degree ordering on the quotient graph
//! (Amestoy, Davis, Duff 1996, Algorithms 1 and 2, equations (4) and (5), with aggressive absorption).

use crate::poll::Poll;

const NONE: usize = usize::MAX;
/// Steps for an index whose list is short: its places in the memory, and the list's own.
const EACH: usize = 256;

struct Buckets {
    head: Vec<usize>,
    next: Vec<usize>,
    prev: Vec<usize>,
    min: usize,
}

impl Buckets {
    fn new(n: usize) -> Self {
        Buckets { head: vec![NONE; n + 1], next: vec![NONE; n], prev: vec![NONE; n], min: 0 }
    }
    fn insert(&mut self, i: usize, d: usize) {
        let h = self.head[d];
        self.next[i] = h;
        self.prev[i] = NONE;
        if h != NONE {
            self.prev[h] = i;
        }
        self.head[d] = i;
        self.min = self.min.min(d);
    }
    fn remove(&mut self, i: usize, d: usize) {
        let (p, q) = (self.prev[i], self.next[i]);
        if p == NONE {
            self.head[d] = q;
        } else {
            self.next[p] = q;
        }
        if q != NONE {
            self.prev[q] = p;
        }
    }
    fn first(&mut self) -> Option<(usize, usize)> {
        while self.min < self.head.len() {
            if self.head[self.min] != NONE {
                return Some((self.head[self.min], self.min));
            }
            self.min += 1;
        }
        None
    }
}

/// The neighbours of i are `ind[ptr[i]..ptr[i + 1]]`, without i, without repeats, symmetric. Returns the order of elimination.
/// `wait[i]`: i has no diagonal entry of its own, so it must not come before all of its neighbours.
pub fn amd(ptr: &[usize], ind: &[u32], wait: &[bool], stop: &Poll) -> Option<Vec<usize>> {
    let n = wait.len();
    let of = |i: usize| &ind[ptr[i]..ptr[i + 1]];
    // indices with the same neighbours, themselves included, are one from the start: a dense block costs nothing then
    let mix = |j: usize| (j as u64 ^ 0x5555_5555).wrapping_mul(0x9e37_79b9_7f4a_7c15);
    let mut keys: Vec<(u64, usize)> = Vec::with_capacity(n);
    for i in 0..n {
        if stop.tick(EACH + 8 * of(i).len()) {
            return None;
        }
        keys.push((of(i).iter().fold(mix(i), |h, &j| h.wrapping_add(mix(j as usize))), i));
    }
    keys.sort_unstable();
    let mut rep: Vec<usize> = (0..n).collect();
    let mut seen = vec![NONE; n];
    let mut k = 0;
    while k < n {
        let i = keys[k].1;
        of(i).iter().for_each(|&j| seen[j as usize] = i);
        seen[i] = i;
        let mut t = k + 1;
        while t < n && keys[t].0 == keys[k].0 {
            let j = keys[t].1;
            if of(j).len() != of(i).len() || wait[j] != wait[i] || seen[j] != i || !of(j).iter().all(|&x| seen[x as usize] == i) {
                break;
            }
            rep[j] = i;
            t += 1;
            if stop.tick(of(j).len()) {
                return None;
            }
        }
        if stop.tick(EACH + 8 * of(i).len()) {
            return None;
        }
        k = t;
    }
    drop(keys);
    let mut nv = vec![0usize; n]; // weight of a principal variable; 0: absorbed or eliminated
    let mut next = vec![NONE; n]; // members of a supervariable, as a list
    let mut last: Vec<usize> = (0..n).collect();
    for i in 0..n {
        nv[rep[i]] += 1;
        if rep[i] != i {
            next[last[rep[i]]] = i;
            last[rep[i]] = i;
        }
    }
    // Nearly dense variables go last: they would make every degree update expensive.
    let near = |i: usize| of(i).iter().filter(|&&j| nv[j as usize] > 0).count();
    let mut dense = (10.0 * (n as f64).sqrt()).max(16.0) as usize;
    let mut late: Vec<(usize, usize)> = (0..n).filter(|&i| nv[i] > 0).map(|i| (near(i), i)).filter(|t| t.0 > dense).collect();
    // but not many of them: what couples most of the matrix is not an exception, and among themselves they are not ordered
    while late.len() > dense {
        dense *= 2;
        late.retain(|t| t.0 > dense);
    }
    late.sort_unstable();
    if stop.tick(ind.len()) {
        return None;
    }
    let mut far = 0usize;
    for &(_, i) in &late {
        far += nv[i];
        nv[i] = 0;
    }
    let mut adj: Vec<Vec<usize>> = Vec::with_capacity(n);
    for i in 0..n {
        adj.push(if nv[i] > 0 { of(i).iter().map(|&j| j as usize).filter(|&j| nv[j] > 0).collect() } else { Vec::new() });
        if stop.tick(EACH + 8 * of(i).len()) {
            return None;
        }
    }
    let mut elems: Vec<Vec<usize>> = vec![Vec::new(); n]; // elements next to a variable
    let mut le: Vec<Vec<usize>> = vec![Vec::new(); n]; // variables of an element
    let mut le_size = vec![0usize; n];
    let mut alive = vec![false; n]; // elements
    let mut deg: Vec<usize> = adj.iter().map(|a| a.iter().map(|&j| nv[j]).sum()).collect();
    let mut mark = vec![0usize; n];
    let mut stamp = 0usize;
    let mut w = vec![0usize; n];
    let mut wst = vec![0usize; n];
    let mut order = Vec::with_capacity(n);
    let mut b = Buckets::new(n);
    let mut listed = vec![false; n]; // variables in the buckets
    for i in 0..n {
        if nv[i] > 0 && !wait[i] {
            listed[i] = true;
            b.insert(i, deg[i]);
        }
    }
    let total = n - far;
    let mut done = 0usize;
    let mut hashes: Vec<(usize, usize)> = Vec::new();
    while done < total {
        let Some((p, dp)) = b.first() else {
            // only waiting variables are left, and none of their neighbours will be eliminated before them
            let mut any = false;
            for i in 0..n {
                if nv[i] > 0 && !listed[i] {
                    listed[i] = true;
                    any = true;
                    b.insert(i, deg[i]);
                }
            }
            if any && !stop.tick(n) {
                continue;
            }
            break;
        };
        b.remove(p, dp);
        // the new element
        stamp += 1;
        let tag = stamp;
        mark[p] = tag;
        let mut lp = Vec::new();
        for i in std::mem::take(&mut adj[p]) {
            if nv[i] > 0 && mark[i] != tag {
                mark[i] = tag;
                lp.push(i);
            }
        }
        for e in std::mem::take(&mut elems[p]) {
            if alive[e] {
                alive[e] = false;
                for i in std::mem::take(&mut le[e]) {
                    if nv[i] > 0 && mark[i] != tag {
                        mark[i] = tag;
                        lp.push(i);
                    }
                }
            }
        }
        let reach: usize = lp.iter().map(|&i| elems[i].len() + adj[i].len()).sum();
        if stop.tick(32 * (reach + lp.len()) + 4 * EACH) {
            return None;
        }
        let mut size: usize = lp.iter().map(|&i| nv[i]).sum();
        // |Le \ Lp| for the elements in reach
        for &i in &lp {
            for &e in &elems[i] {
                if alive[e] {
                    if wst[e] != tag {
                        wst[e] = tag;
                        w[e] = le_size[e];
                    }
                    w[e] = w[e].saturating_sub(nv[i]);
                }
            }
        }
        let mut npiv = nv[p];
        hashes.clear();
        let lp_all = size;
        for &i in &lp {
            if listed[i] {
                b.remove(i, deg[i]);
            }
            listed[i] = true; // it is next to an element now
            let mut d = 0usize;
            let mut h = p;
            let mut el = std::mem::take(&mut elems[i]);
            el.retain(|&e| {
                if !alive[e] {
                    return false;
                }
                if w[e] == 0 {
                    alive[e] = false;
                    le[e] = Vec::new();
                    return false;
                }
                d += w[e];
                h = h.wrapping_add(e);
                true
            });
            adj[i].retain(|&j| {
                if nv[j] == 0 || mark[j] == tag {
                    return false;
                }
                d += nv[j];
                h = h.wrapping_add(j);
                true
            });
            if el.is_empty() && adj[i].is_empty() {
                // the same pattern as the pivot: eliminate it now
                npiv += nv[i];
                size -= nv[i];
                nv[i] = 0;
                next[last[p]] = i;
                last[p] = last[i];
                continue;
            }
            el.push(p);
            elems[i] = el;
            deg[i] = (d + lp_all - nv[i]).min(deg[i] + lp_all - nv[i]);
            hashes.push((h, i));
        }
        // indistinguishable variables
        hashes.sort_unstable();
        let mut s = 0;
        while s < hashes.len() {
            let mut t = s + 1;
            while t < hashes.len() && hashes[t].0 == hashes[s].0 {
                t += 1;
            }
            for a in s..t {
                let i = hashes[a].1;
                if a + 1 == t || nv[i] == 0 {
                    continue;
                }
                stamp += 1;
                for &x in adj[i].iter().chain(&elems[i]) {
                    mark[x] = stamp; // variables and elements never share a number here: an element was a variable
                }
                for &(_, j) in &hashes[a + 1..t] {
                    if nv[j] > 0
                        && adj[j].len() == adj[i].len()
                        && elems[j].len() == elems[i].len()
                        && adj[j].iter().chain(&elems[j]).all(|&x| mark[x] == stamp)
                    {
                        nv[i] += nv[j];
                        deg[i] = deg[i].saturating_sub(nv[j]);
                        nv[j] = 0;
                        next[last[i]] = j;
                        last[i] = last[j];
                        adj[j] = Vec::new();
                        elems[j] = Vec::new();
                    }
                }
            }
            s = t;
        }
        done += npiv;
        lp.retain(|&i| nv[i] > 0);
        for &i in &lp {
            deg[i] = deg[i].min((total - done).saturating_sub(nv[i]));
            b.insert(i, deg[i]);
        }
        nv[p] = 0;
        le_size[p] = size;
        alive[p] = !lp.is_empty();
        le[p] = lp;
        let mut i = p;
        while i != NONE {
            order.push(i);
            i = next[i];
        }
    }
    for (_, i) in late {
        let mut i = i;
        while i != NONE {
            order.push(i);
            i = next[i];
        }
    }
    Some(order)
}

#[cfg(test)]
mod tests {
    use super::*;
    fn amd(adj: Vec<Vec<usize>>, wait: &[bool]) -> Vec<usize> {
        let mut ptr = vec![0];
        adj.iter().for_each(|a| ptr.push(ptr[ptr.len() - 1] + a.len()));
        let ind: Vec<u32> = adj.iter().flatten().map(|&j| j as u32).collect();
        super::amd(&ptr, &ind, wait, &Poll::new(&|| false)).unwrap()
    }
    #[test]
    fn asks() {
        // a grid: no part of the work but the elimination itself is long
        let k: usize = 400;
        let adj: Vec<Vec<u32>> = (0..k * k)
            .map(|t| [(t >= k, t.wrapping_sub(k)), (t % k > 0, t.wrapping_sub(1)), (t % k + 1 < k, t + 1), (t + k < k * k, t + k)].iter().filter(|a| a.0).map(|a| a.1 as u32).collect())
            .collect();
        let mut ptr = vec![0];
        adj.iter().for_each(|a| ptr.push(ptr[ptr.len() - 1] + a.len()));
        let ind = adj.concat();
        let run = |last: usize| {
            let asked = std::cell::Cell::new(0);
            let stop = || {
                asked.set(asked.get() + 1);
                asked.get() == last
            };
            let done = super::amd(&ptr, &ind, &vec![false; k * k], &Poll::new(&stop)).is_some();
            (done, asked.get())
        };
        let (done, all) = run(usize::MAX);
        assert!(done && all >= 3, "{all}");
        assert_eq!(run(2), (false, 2));
    }
    fn fill(adj: &[Vec<usize>], order: &[usize]) -> usize {
        let n = adj.len();
        let mut g: Vec<std::collections::BTreeSet<usize>> = adj.iter().map(|a| a.iter().copied().collect()).collect();
        let mut f = 0;
        let mut gone = vec![false; n];
        for &p in order {
            assert!(!gone[p]);
            gone[p] = true;
            let nb: Vec<usize> = std::mem::take(&mut g[p]).into_iter().collect();
            f += nb.len();
            for &i in &nb {
                g[i].remove(&p);
                for &j in &nb {
                    if i != j {
                        g[i].insert(j);
                    }
                }
            }
        }
        f
    }
    #[test]
    fn grid_and_arrow() {
        let k = 20;
        let id = |i: usize, j: usize| i * k + j;
        let mut adj = vec![Vec::new(); k * k];
        for i in 0..k {
            for j in 0..k {
                if i + 1 < k {
                    adj[id(i, j)].push(id(i + 1, j));
                    adj[id(i + 1, j)].push(id(i, j));
                }
                if j + 1 < k {
                    adj[id(i, j)].push(id(i, j + 1));
                    adj[id(i, j + 1)].push(id(i, j));
                }
            }
        }
        let o = amd(adj.clone(), &vec![false; adj.len()]);
        assert_eq!(o.len(), k * k);
        let natural: Vec<usize> = (0..k * k).collect();
        let (a, b) = (fill(&adj, &o), fill(&adj, &natural));
        assert!(2 * a < b, "{a} {b}");
        // a chain of dense blocks, shuffled: the fill stays inside the blocks
        let (blocks, size) = (30, 40);
        let n = blocks * size;
        let name = |t: usize| t * 7 % n; // 7 has no factor in common with n
        let mut adj = vec![Vec::new(); n];
        for s in 0..n {
            for t in 0..n {
                if s != t && (s / size == t / size || (s + 1 == t && t % size == 0) || (t + 1 == s && s % size == 0)) {
                    adj[name(s)].push(name(t));
                }
            }
        }
        let o = amd(adj.clone(), &vec![false; n]);
        let inside = blocks * size * (size - 1) / 2 + blocks - 1;
        let all = fill(&adj, &o);
        assert!(inside <= all && all <= inside + size, "{all} {inside}");
        // a star has no fill when the centre goes last
        let n = 50;
        let mut adj: Vec<Vec<usize>> = vec![vec![0]; n];
        adj[0] = (1..n).collect();
        let o = amd(adj.clone(), &vec![false; adj.len()]);
        assert_eq!(fill(&adj, &o), n - 1);
        assert!(amd(Vec::new(), &[]).is_empty());
        // the centre of a star waits for one leaf; two waiting variables that only see each other still get a place
        let mut wait = vec![true; n];
        wait[7] = false;
        assert_eq!(amd(adj, &wait)[0], 7);
        assert_eq!(amd(vec![vec![1], vec![0], vec![]], &[true; 3]).len(), 3);
    }
}
