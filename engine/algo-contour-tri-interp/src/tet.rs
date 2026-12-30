//! Linear interpolation on tetrahedra.

use crate::boxes::Tree;
use crate::exact::{exponent, pow2, volume, weights3};
use crate::interp::combine;
use crate::tri::{check_points, hull, lazily, NONE};
use crate::{add_up, copied, filled, numbers, pause, table_len, tick, Cancel, Error, MAX_TETRAHEDRA};
use std::sync::OnceLock;

/// Checked points and tetrahedra (either orientation).
pub struct TetMesh {
    pts: Vec<[f64; 3]>,
    tet: Vec<[u32; 4]>,
    sign: Vec<i8>,
    used: Vec<bool>,
    flat: usize,
    tree: Tree<3>,
    vertex_tree: OnceLock<Tree<3>>,
}

#[derive(Debug, Clone, Copy, PartialEq)]
pub enum TetOutside {
    Fill(f64),
    Nearest,
}

impl TetMesh {
    pub fn new(points: &[[f64; 3]], tets: &[[u32; 4]], cancel: Cancel) -> Result<TetMesh, Error> {
        if tets.is_empty() {
            return Err(Error::Empty);
        }
        if tets.len() > MAX_TETRAHEDRA {
            return Err(Error::TooLarge("tetrahedra"));
        }
        check_points(points, cancel)?;
        let n = points.len();
        let mut used = filled(n, false)?;
        let mut sign = filled(tets.len(), 0i8)?;
        let mut flat = 0;
        for (cell, t) in tets.iter().enumerate() {
            tick(cell, cancel)?;
            if let Some(corner) = t.iter().position(|&v| v as usize >= n) {
                return Err(Error::Index { cell, corner });
            }
            if (0..4).any(|i| (0..i).any(|j| t[i] == t[j])) {
                return Err(Error::Degenerate { cell });
            }
            t.iter().for_each(|&v| used[v as usize] = true);
            let p = t.map(|v| points[v as usize]);
            let m = volume(p[0], p[1], p[2], p[3]).m;
            sign[cell] = i8::from(m > 0.0) - i8::from(m < 0.0);
            flat += usize::from(m == 0.0);
        }
        check_faces(points, tets, cancel)?;
        let ids = numbers(tets.len(), &|t| sign[t] != 0, cancel)?;
        let tree = Tree::new(ids, &|t| hull(&tets[t as usize].map(|v| points[v as usize])), cancel)?;
        Ok(TetMesh { pts: copied(points)?, tet: copied(tets)?, sign, used, flat, tree, vertex_tree: OnceLock::new() })
    }

    /// Number of tetrahedra of volume zero; `locate` never returns them.
    pub fn flat_count(&self) -> usize {
        self.flat
    }

    fn corners(&self, t: usize) -> [[f64; 3]; 4] {
        self.tet[t].map(|v| self.pts[v as usize])
    }

    fn find(&self, q: [f64; 3], stack: &mut Vec<u32>, work: &mut usize, cancel: Cancel) -> Result<Option<usize>, Error> {
        if q.iter().any(|x| !x.is_finite()) {
            return Ok(None);
        }
        let mut best = NONE;
        self.tree.containing(q, stack, work, cancel, &mut |t| {
            if t < best {
                let p = self.corners(t as usize);
                let s = f64::from(self.sign[t as usize]);
                let inside = s * volume(q, p[1], p[2], p[3]).m >= 0.0
                    && s * volume(p[0], q, p[2], p[3]).m >= 0.0
                    && s * volume(p[0], p[1], q, p[3]).m >= 0.0
                    && s * volume(p[0], p[1], p[2], q).m >= 0.0;
                if inside {
                    best = t;
                }
            }
        })?;
        Ok((best != NONE).then_some(best as usize))
    }

    /// For each query the least tetrahedron containing it, or -1.
    pub fn locate(&self, queries: &[[f64; 3]], cancel: Cancel) -> Result<Vec<i32>, Error> {
        table_len(queries.len(), 1, "queries")?;
        let mut out = filled(queries.len(), -1i32)?;
        let (mut stack, mut work) = (Vec::new(), 0);
        for (i, (&q, r)) in queries.iter().zip(&mut out).enumerate() {
            tick(i, cancel)?;
            if let Some(t) = self.find(q, &mut stack, &mut work, cancel)? {
                *r = t as i32;
            }
        }
        Ok(out)
    }

    fn nearest(&self, q: [f64; 3], work: &mut usize, cancel: Cancel) -> Result<Option<usize>, Error> {
        let tree = lazily(&self.vertex_tree, || {
            let ids = numbers(self.pts.len(), &|v| self.used[v], cancel)?;
            Tree::new(ids, &|v| (self.pts[v as usize], self.pts[v as usize]), cancel)
        })?;
        let (lo, hi) = tree.whole();
        let top = [q, lo, hi].iter().flatten().fold(0.0f64, |m, x| m.max(x.abs()));
        let s = pow2((-exponent(top) - 1).clamp(-1022, 1023));
        let best = tree.nearest(q, s, 1.0, work, cancel, &|v| {
            let p = self.pts[v as usize];
            let mut t = 0.0;
            for d in 0..3 {
                let g = q[d] * s - p[d] * s;
                t += g * g;
            }
            t
        })?;
        Ok(best.map(|v| v as usize))
    }
}

/// Each face belongs to one tetrahedron, or to two on different sides.
fn check_faces(points: &[[f64; 3]], tets: &[[u32; 4]], cancel: Cancel) -> Result<(), Error> {
    let n = points.len();
    let mut start = filled(n + 1, 0u32)?;
    let face = |t: &[u32; 4], i: usize| {
        let mut f = [t[(i + 1) % 4], t[(i + 2) % 4], t[(i + 3) % 4]];
        f.sort_unstable();
        f
    };
    for (c, t) in tets.iter().enumerate() {
        tick(c, cancel)?;
        (0..4).for_each(|i| start[face(t, i)[0] as usize + 1] += 1);
    }
    add_up(&mut start, cancel)?;
    let mut at = copied(&start)?;
    let mut list = filled(4 * tets.len(), (0u32, 0u32, 0u32))?;
    for (c, t) in tets.iter().enumerate() {
        tick(c, cancel)?;
        for i in 0..4 {
            let f = face(t, i);
            let k = &mut at[f[0] as usize];
            list[*k as usize] = (f[1], f[2], (4 * c + i) as u32);
            *k += 1;
        }
    }
    let p = |v: u32| points[v as usize];
    for v in 0..n {
        tick(v, cancel)?;
        let l = &mut list[start[v] as usize..start[v + 1] as usize];
        l.sort_unstable();
        for k in 1..l.len() {
            tick(k, cancel)?;
            let (x, y) = (l[k - 1], l[k]);
            if (x.0, x.1) != (y.0, y.1) {
                continue;
            }
            let side = |c: u32| volume(p(v as u32), p(x.0), p(x.1), p(tets[c as usize / 4][c as usize % 4])).m;
            let third = k >= 2 && (l[k - 2].0, l[k - 2].1) == (x.0, x.1);
            let (a, b) = (side(x.2), side(y.2));
            if third || (a > 0.0 && b > 0.0) || (a < 0.0 && b < 0.0) {
                return Err(Error::EdgeOverlap { first: x.2 as usize / 4, second: y.2 as usize / 4 });
            }
        }
    }
    Ok(())
}

/// Continuous, linear on each tetrahedron.
pub struct TetLinear<'a> {
    m: &'a TetMesh,
    f: Vec<f64>,
    k: usize,
}

impl<'a> TetLinear<'a> {
    /// `values`: n x k, row by row.
    pub fn new(m: &'a TetMesh, values: &[f64], k: usize) -> Result<Self, Error> {
        let expected = table_len(m.pts.len(), k, "values")?;
        if values.len() != expected {
            return Err(Error::Shape { what: "values", expected, got: values.len() });
        }
        Ok(TetLinear { m, f: copied(values)?, k })
    }

    /// Values at the queries, m x k, row by row.
    pub fn eval(&self, queries: &[[f64; 3]], outside: TetOutside, cancel: Cancel) -> Result<Vec<f64>, Error> {
        let k = self.k;
        let mut out = filled(table_len(queries.len(), k, "results")?, f64::NAN)?;
        if k == 0 {
            return Ok(out);
        }
        let (mut stack, mut work) = (Vec::new(), 0);
        for (n, (&q, row)) in queries.iter().zip(out.chunks_exact_mut(k)).enumerate() {
            tick(n, cancel)?;
            work += k;
            pause(&mut work, cancel)?;
            if let Some(c) = self.m.find(q, &mut stack, &mut work, cancel)? {
                let b = weights3(&self.m.corners(c), q, f64::from(self.m.sign[c]));
                let v = self.m.tet[c].map(|v| v as usize * k);
                for (j, r) in row.iter_mut().enumerate() {
                    tick(j + 1, cancel)?;
                    *r = combine(&b, &v.map(|v| self.f[v + j]), true);
                }
            } else if q.iter().all(|x| x.is_finite()) {
                match outside {
                    TetOutside::Fill(v) => row.fill(v),
                    TetOutside::Nearest => {
                        if let Some(v) = self.m.nearest(q, &mut work, cancel)? {
                            row.copy_from_slice(&self.f[v * k..(v + 1) * k]);
                        }
                    }
                }
            }
        }
        Ok(out)
    }
}
