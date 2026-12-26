#![allow(dead_code)]
//! Test helpers: a small PRNG, exact integer-data recomputation of features.

use al_l_birch::*;

pub struct Rng(pub u64);
impl Rng {
    pub fn next(&mut self) -> u64 {
        // splitmix64
        self.0 = self.0.wrapping_add(0x9E3779B97F4A7C15);
        let mut z = self.0;
        z = (z ^ (z >> 30)).wrapping_mul(0xBF58476D1CE4E5B9);
        z = (z ^ (z >> 27)).wrapping_mul(0x94D049BB133111EB);
        z ^ (z >> 31)
    }
    pub fn unif(&mut self) -> f64 {
        (self.next() >> 11) as f64 / (1u64 << 53) as f64
    }
    pub fn int(&mut self, lo: i64, hi: i64) -> i64 {
        lo + (self.next() % ((hi - lo + 1) as u64)) as i64
    }
    pub fn normal(&mut self) -> f64 {
        let u = self.unif().max(1e-300);
        let v = self.unif();
        (-2.0 * u.ln()).sqrt() * (2.0 * std::f64::consts::PI * v).cos()
    }
}

pub fn no() -> bool {
    false
}

pub fn dense(data: &[f64], d: usize) -> Points<'_> {
    Points::Dense { data, rows: data.len() / d, cols: d }
}

/// Exact sums of integer points: (W, LS, SS) in i128.
#[derive(Clone)]
pub struct ExactI {
    pub w: i128,
    pub ls: Vec<i128>,
    pub ss: i128,
    pub cnt: usize,
}
impl ExactI {
    pub fn new(d: usize) -> Self {
        ExactI { w: 0, ls: vec![0; d], ss: 0, cnt: 0 }
    }
    pub fn add_point(&mut self, x: &[i64], w: i64) {
        self.w += w as i128;
        for (l, &v) in self.ls.iter_mut().zip(x) {
            *l += (w as i128) * (v as i128);
        }
        self.ss += (w as i128) * x.iter().map(|&v| (v as i128) * (v as i128)).sum::<i128>();
        self.cnt += 1;
    }
    pub fn add(&mut self, o: &ExactI) {
        self.w += o.w;
        for (l, v) in self.ls.iter_mut().zip(&o.ls) {
            *l += v;
        }
        self.ss += o.ss;
        self.cnt += o.cnt;
    }
    /// N * S exactly.
    pub fn ns(&self) -> i128 {
        self.w * self.ss - self.ls.iter().map(|v| v * v).sum::<i128>()
    }
}

/// Check every structural and feature invariant of `tree` against integer points `pts`
/// (weights `w`) whose absorbing ids are `ids`. Returns an error message on failure.
pub fn check_tree_exact(tree: &Tree, pts: &[Vec<i64>], w: &[i64], ids: &[usize], rel: f64) -> Result<(), String> {
    let p = tree.params();
    let nodes = tree.nodes();
    let d = pts.first().map(|x| x.len()).unwrap_or(1);
    let le = tree.leaf_entries();
    let res = tree.resolve_all(ids).map_err(|e| e.to_string())?;
    let mut ex = vec![ExactI::new(d); le.len()];
    for (i, r) in res.iter().enumerate() {
        let k = r.ok_or("unresolved id")?;
        ex[k].add_point(&pts[i], w[i]);
    }
    let mut pos = std::collections::HashMap::new();
    for (k, e) in le.iter().enumerate() {
        if pos.insert(e.id, k).is_some() {
            return Err("duplicate leaf id".into());
        }
    }
    // structure + features by DFS
    let mut leaf_depth = None;
    let mut seen = vec![false; nodes.len()];
    fn walk(
        i: usize, dep: usize, tree: &Tree, ex: &[ExactI], pos: &std::collections::HashMap<usize, usize>, d: usize, rel: f64,
        leaf_depth: &mut Option<usize>, seen: &mut [bool],
    ) -> Result<ExactI, String> {
        let nodes = tree.nodes();
        let p = tree.params();
        if seen[i] {
            return Err("node seen twice".into());
        }
        seen[i] = true;
        let nd = &nodes[i];
        if nd.entries.len() > p.branching {
            return Err(format!("node {i} has {} > B entries", nd.entries.len()));
        }
        if nd.entries.is_empty() {
            return Err(format!("node {i} empty"));
        }
        let mut tot = ExactI::new(d);
        for e in &nd.entries {
            let x = if nd.leaf {
                match leaf_depth {
                    Some(ld) if *ld != dep => return Err("leaves at different depths".into()),
                    _ => *leaf_depth = Some(dep),
                }
                ex[*pos.get(&e.link).ok_or("leaf id not in leaf list")?].clone()
            } else {
                walk(e.link, dep + 1, tree, ex, pos, d, rel, leaf_depth, seen)?
            };
            if x.cnt == 0 {
                return Err("entry without points".into());
            }
            if (e.cf.n - x.w as f64).abs() > 0.0 {
                return Err(format!("n {} != {}", e.cf.n, x.w));
            }
            let wf = x.w as f64;
            let scale = x.ls.iter().map(|v| (*v as f64 / wf).abs()).fold(1.0, f64::max);
            for (m, l) in e.cf.mean.iter().zip(&x.ls) {
                if (m - *l as f64 / wf).abs() > rel * scale {
                    return Err(format!("mean {m} vs {}", *l as f64 / wf));
                }
            }
            let s_exact = x.ns() as f64 / wf;
            let s = e.cf.sum_sq_dev(p.form);
            if (s - s_exact).abs() > rel * (s_exact + scale * (wf * s_exact.max(0.0)).sqrt()) {
                return Err(format!("S {s} vs exact {s_exact}"));
            }
            tot.add(&x);
        }
        Ok(tot)
    }
    if !le.is_empty() {
        let tot = walk(tree.root(), 1, tree, &ex, &pos, d, rel, &mut leaf_depth, &mut seen)?;
        if tot.cnt != pts.len() {
            return Err("total count".into());
        }
        if leaf_depth != Some(tree.height()) {
            return Err("height".into());
        }
        if seen.iter().any(|s| !s) {
            return Err("unreachable node".into());
        }
    }
    // the reported radius: not negative (a test of squares cannot see the sign), and sqrt(S/n)
    // of the exact S and n
    for (k, (e, x)) in le.iter().zip(ex.iter()).enumerate() {
        let want = (x.ns() as f64 / (x.w as f64 * x.w as f64)).sqrt();
        if !(e.radius >= 0.0 && (e.radius - want).abs() <= rel * want) {
            return Err(format!("leaf entry {k} radius {} != exact {want}", e.radius));
        }
    }
    // radius <= T for multi-point entries (exact, with the relative tolerance)
    for (k, x) in ex.iter().enumerate() {
        if x.cnt >= 2 {
            let r2 = x.ns() as f64 / (x.w as f64 * x.w as f64);
            if r2 > p.threshold * p.threshold * (1.0 + rel) {
                return Err(format!("leaf entry {k} radius^2 {r2} > T^2"));
            }
        }
    }
    Ok(())
}

pub fn flat_f64(pts: &[Vec<i64>]) -> Vec<f64> {
    pts.iter().flat_map(|r| r.iter().map(|&v| v as f64)).collect()
}
