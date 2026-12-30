//! New complexes from old.  Every result is built from facets alone.

use crate::complex::{binomial, next_subset, repeated, simplex, Complex};
use crate::{Ctx, Error, Result};

/// A vertex in both increasing lists.
fn common(ctx: &mut Ctx, a: &[u32], b: &[u32]) -> Result<Option<u32>> {
    for x in a {
        ctx.tick(32)?;
        if b.binary_search(x).is_ok() {
            return Ok(Some(*x));
        }
    }
    Ok(None)
}

fn join(ctx: &mut Ctx, a: &[Vec<u32>], b: &[Vec<u32>]) -> Result<Complex> {
    // (at most 2^64 pairs of slices in memory: no overflow in u128)
    let n = a.len() as u128 * b.len() as u128;
    let n = u64::try_from(n).unwrap_or(u64::MAX);
    ctx.check_faces(n)?;
    let mut out = ctx.vec(usize::try_from(n).map_err(|_| Error::TooLarge)?)?;
    for f in a {
        for g in b {
            let mut s: Vec<u32> = ctx.vec(f.len() + g.len())?;
            let (mut x, mut y) = (f.iter().peekable(), g.iter().peekable());
            while let Some(&v) = match (x.peek(), y.peek()) {
                (Some(p), Some(q)) if p > q => y.next(),
                (Some(_), _) => x.next(),
                _ => y.next(),
            } {
                s.push(v);
                ctx.tick(1)?;
            }
            ctx.tick(4)?;
            out.push(s);
        }
    }
    Complex::normal(ctx, out)
}

impl Complex {
    /// Faces s + t, s in self and t in other; the vertex sets are disjoint.
    pub fn join(&self, other: &Complex, ctx: &mut Ctx) -> Result<Complex> {
        ctx.start()?;
        let (v, w) = (self.vertex_list(ctx)?, other.vertex_list(ctx)?);
        match common(ctx, &v, &w)? {
            Some(x) => Err(Error::VertexClash(x)),
            None => join(ctx, &self.facets, &other.facets),
        }
    }

    /// The join with the new vertex `apex`.
    pub fn cone(&self, apex: u32, ctx: &mut Ctx) -> Result<Complex> {
        ctx.start()?;
        self.join_points(&[apex], ctx)
    }

    /// The join with the two new vertices a != b.
    pub fn suspension(&self, a: u32, b: u32, ctx: &mut Ctx) -> Result<Complex> {
        ctx.start()?;
        if a == b {
            return Err(Error::VertexClash(a));
        }
        self.join_points(&[a, b], ctx)
    }

    fn join_points(&self, points: &[u32], ctx: &mut Ctx) -> Result<Complex> {
        for f in &self.facets {
            ctx.tick(64)?;
            if let Some(&p) = points.iter().find(|p| f.binary_search(p).is_ok()) {
                return Err(Error::VertexClash(p));
            }
        }
        let points: Vec<Vec<u32>> = points.iter().map(|&p| vec![p]).collect();
        join(ctx, &self.facets, &points)
    }

    /// Renames vertices by pairs (old, new).  Pairs for other old names are
    /// ignored.
    pub fn relabel(&self, names: &[(u32, u32)], ctx: &mut Ctx) -> Result<Complex> {
        ctx.start()?;
        let vertices = self.vertex_list(ctx)?;
        let mut map: Vec<(u32, u32)> = ctx.vec(names.len())?;
        for &(a, b) in names {
            if vertices.binary_search(&a).is_ok() {
                map.push((a, b));
            }
            ctx.tick(8)?;
        }
        ctx.sort_by(&mut map, 1, Ord::cmp)?;
        for (i, &v) in vertices.iter().enumerate() {
            // (so far map[..i] are the names of vertices[..i])
            if map.get(i).map(|x| x.0) != Some(v) || map.get(i + 1).map(|x| x.0) == Some(v) {
                return Err(Error::MissingLabel(v));
            }
            ctx.tick(1)?;
        }
        let mut new: Vec<u32> = ctx.vec(map.len())?;
        ctx.fill(&mut new, 1, map.iter().map(|x| x.1))?;
        ctx.sort_by(&mut new, 1, u32::cmp)?;
        if let Some(v) = repeated(ctx, &new)? {
            return Err(Error::NotInjective(v));
        }
        let mut out = ctx.vec(self.facets.len())?;
        for f in &self.facets {
            let mut g: Vec<u32> = ctx.vec(f.len())?;
            // (every vertex is in the map)
            ctx.fill(&mut g, 32, f.iter().filter_map(|v| map.binary_search_by_key(v, |x| x.0).ok()).map(|i| map[i].1))?;
            ctx.sort_by(&mut g, 1, u32::cmp)?;
            out.push(g);
            ctx.tick(1)?;
        }
        Complex::normal(ctx, out)
    }

    /// The staircase triangulation of the product, and the pair of vertices
    /// that each new vertex 0, 1, .. stands for.
    pub fn product(&self, other: &Complex, ctx: &mut Ctx) -> Result<(Complex, Vec<(u32, u32)>)> {
        ctx.start()?;
        if self.is_void() || other.is_void() {
            return Ok((Complex { facets: vec![] }, vec![]));
        }
        let (v, w) = (self.vertex_list(ctx)?, other.vertex_list(ctx)?);
        if v.is_empty() || w.is_empty() {
            return Ok((Complex { facets: vec![vec![]] }, vec![]));
        }
        // Now every facet has a vertex.
        let count = (v.len() as u64).checked_mul(w.len() as u64).ok_or(Error::TooLarge)?;
        let count = u32::try_from(count).map_err(|_| Error::TooLarge)? as usize;
        let limit = ctx.limits.max_faces;
        let mut n = 0u64;
        for f in &self.facets {
            for g in &other.facets {
                let paths = binomial(f.len() + g.len() - 2, f.len() - 1);
                n = paths.and_then(|p| n.checked_add(p)).ok_or(Error::TooManyFaces { limit })?;
                ctx.check_faces(n)?;
                ctx.tick(f.len().min(g.len()))?;
            }
        }
        let mut pairs = ctx.vec(count)?;
        for &a in &v {
            ctx.fill(&mut pairs, 1, w.iter().map(|&b| (a, b)))?;
        }
        let place = |list: &[u32], x: &u32| list.binary_search(x).unwrap_or(0);
        let mut out = ctx.vec(usize::try_from(n).map_err(|_| Error::TooLarge)?)?;
        for f in &self.facets {
            for g in &other.facets {
                let mark = ctx.used;
                let mut rows: Vec<usize> = ctx.vec(f.len())?;
                ctx.fill(&mut rows, 32, f.iter().map(|x| place(&v, x) * w.len()))?;
                let mut cols: Vec<usize> = ctx.vec(g.len())?;
                ctx.fill(&mut cols, 32, g.iter().map(|y| place(&w, y)))?;
                let steps = f.len() + g.len() - 2;
                // the steps that advance in f
                let mut c: Vec<usize> = ctx.vec(f.len() - 1)?;
                ctx.fill(&mut c, 1, 0..f.len() - 1)?;
                let extra = ctx.used - mark;
                loop {
                    let mut s: Vec<u32> = ctx.vec(steps + 1)?;
                    let (mut i, mut j) = (0, 0);
                    s.push((rows[0] + cols[0]) as u32);
                    for step in 0..steps {
                        if c.get(i) == Some(&step) {
                            i += 1;
                        } else {
                            j += 1;
                        }
                        s.push((rows[i] + cols[j]) as u32);
                        ctx.tick(1)?;
                    }
                    ctx.tick(4)?;
                    out.push(s);
                    if !next_subset(ctx, &mut c, steps)? {
                        break;
                    }
                }
                drop((rows, cols, c));
                ctx.release(extra);
            }
        }
        Ok((Complex::normal(ctx, out)?, pairs))
    }

    /// The faces t disjoint from the simplex with t + simplex a face.
    pub fn link(&self, of: &[u32], ctx: &mut Ctx) -> Result<Complex> {
        self.around(of, true, ctx)
    }

    /// The faces t with t + simplex a face.
    pub fn star(&self, of: &[u32], ctx: &mut Ctx) -> Result<Complex> {
        self.around(of, false, ctx)
    }

    fn around(&self, of: &[u32], remove: bool, ctx: &mut Ctx) -> Result<Complex> {
        ctx.start()?;
        let s = simplex(ctx, of)?;
        let mut out = vec![];
        for f in &self.facets {
            ctx.tick(1)?;
            if ctx.subset(&s, f)? {
                let mut g: Vec<u32> = ctx.vec(f.len())?;
                let mut skip = s.iter().peekable();
                for v in f {
                    ctx.tick(1)?;
                    // (s is a subset of f, both increasing)
                    if skip.peek() == Some(&v) {
                        skip.next();
                        if remove {
                            continue;
                        }
                    }
                    g.push(*v);
                }
                ctx.push(&mut out, g)?;
            }
        }
        Complex::normal(ctx, out)
    }
}
