//! Complexes by facets, their faces and boundary matrices.

use crate::{bare_vec, index, words_of, Ctx, Error, Result};
use std::cmp::Ordering;

/// A finite simplicial complex: its facets, each increasing, in
/// lexicographic order.  No facet: the void complex.  The facet [] alone:
/// the complex with only the empty face.
#[derive(Clone, Debug, PartialEq, Eq, Hash)]
pub struct Complex {
    pub(crate) facets: Vec<Vec<u32>>,
}

/// An integer matrix by columns: (row, value), rows increasing, no zeros.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct SparseMatrix {
    pub rows: usize,
    pub cols: usize,
    pub columns: Vec<Vec<(u32, i64)>>,
}

/// The faces with `size` vertices, one after the other, in lexicographic order.
pub(crate) struct Level {
    pub size: usize,
    pub v: Vec<u32>,
}

impl Level {
    pub fn len(&self) -> usize {
        self.v.len() / self.size
    }

    pub fn face(&self, i: usize) -> &[u32] {
        &self.v[i * self.size..(i + 1) * self.size]
    }

    /// The position of the face `f` with its vertex number `omit` left out.
    pub fn find_without(&self, f: &[u32], omit: usize) -> Option<usize> {
        let (mut lo, mut hi) = (0, self.len());
        while lo < hi {
            let mid = lo + (hi - lo) / 2;
            let g = self.face(mid);
            let c = g[..omit].cmp(&f[..omit]).then_with(|| g[omit..].cmp(&f[omit + 1..]));
            match c {
                Ordering::Less => lo = mid + 1,
                Ordering::Greater => hi = mid,
                Ordering::Equal => return Some(mid),
            }
        }
        None
    }
}

/// The next k-subset of 0..n in lexicographic order; false after the last.
pub(crate) fn next_subset(ctx: &mut Ctx, c: &mut [usize], n: usize) -> Result<bool> {
    let k = c.len();
    let mut i = k;
    while i > 0 {
        i -= 1;
        ctx.tick(1)?;
        if c[i] < n - k + i {
            c[i] += 1;
            for j in i + 1..k {
                c[j] = c[j - 1] + 1;
                ctx.tick(1)?;
            }
            return Ok(true);
        }
    }
    Ok(false)
}

/// n choose k, or None from 2^64 on.
pub(crate) fn binomial(n: usize, k: usize) -> Option<u64> {
    if k > n {
        return Some(0);
    }
    let mut b = 1u128;
    for i in 0..k.min(n - k) {
        // (b < 2^64 and n - i < 2^64: no overflow; the division is exact)
        b = b * (n - i) as u128 / (i + 1) as u128;
        if b >> 64 != 0 {
            return None;
        }
    }
    Some(b as u64)
}

/// A copy in increasing order; a repeated vertex is an error.
pub(crate) fn simplex(ctx: &mut Ctx, s: &[u32]) -> Result<Vec<u32>> {
    let mut v = ctx.vec(s.len())?;
    ctx.fill(&mut v, 1, s.iter().copied())?;
    ctx.sort_by(&mut v, 1, u32::cmp)?;
    match repeated(ctx, &v)? {
        Some(x) => Err(Error::RepeatedVertex(x)),
        None => Ok(v),
    }
}

/// The first number that occurs twice in a sorted list.
pub(crate) fn repeated(ctx: &mut Ctx, v: &[u32]) -> Result<Option<u32>> {
    for w in v.windows(2) {
        ctx.tick(1)?;
        if w[0] == w[1] {
            return Ok(Some(w[0]));
        }
    }
    Ok(None)
}

/// Sorts a list of simplices and drops repetitions.
fn sort_list(ctx: &mut Ctx, mut list: Vec<Vec<u32>>) -> Result<Vec<Vec<u32>>> {
    let mut order: Vec<u32> = ctx.vec(list.len())?;
    ctx.fill(&mut order, 1, 0..index(list.len())?)?;
    ctx.merge_sort(&mut order, 1, &mut |ctx, a, b| ctx.compare(&list[*a as usize], &list[*b as usize]))?;
    let mut out: Vec<Vec<u32>> = ctx.vec(list.len())?;
    for &i in &order {
        let f = std::mem::take(&mut list[i as usize]);
        ctx.tick(4)?;
        if let Some(last) = out.last() {
            if ctx.compare(last, &f)? == Ordering::Equal {
                continue;
            }
        }
        out.push(f);
    }
    Ok(out)
}

/// Drops the simplices contained in another one; the list is sorted, without
/// repetitions.
fn absorb(ctx: &mut Ctx, mut list: Vec<Vec<u32>>) -> Result<Vec<Vec<u32>>> {
    let (mut total, mut same) = (0usize, true);
    for f in &list {
        total += f.len(); // (they are all in memory)
        same &= f.len() == list[0].len();
        ctx.tick(1)?;
    }
    if same {
        return Ok(list);
    }
    // who contains a vertex: (vertex, simplex), sorted
    let mut who: Vec<(u32, u32)> = ctx.vec(total)?;
    for (i, f) in list.iter().enumerate() {
        ctx.fill(&mut who, 1, f.iter().map(|&v| (v, i as u32)))?;
        ctx.tick(1)?;
    }
    ctx.sort_by(&mut who, 1, Ord::cmp)?;
    let mut keep = ctx.filled(list.len(), true)?;
    for (i, f) in list.iter().enumerate() {
        // compare with the simplices at its rarest vertex
        let mut rarest: Option<&[(u32, u32)]> = None;
        for &v in f {
            let lo = who.partition_point(|x| x.0 < v);
            let hi = who.partition_point(|x| x.0 <= v);
            if rarest.is_none_or(|r| hi - lo < r.len()) {
                rarest = Some(&who[lo..hi]);
            }
            ctx.tick(32)?;
        }
        // (the empty simplex: the list has another one)
        keep[i] = rarest.is_some();
        for &(_, j) in rarest.unwrap_or(&[]) {
            let g = &list[j as usize];
            ctx.tick(1)?;
            if g.len() > f.len() && ctx.subset(f, g)? {
                keep[i] = false;
                break;
            }
        }
    }
    let mut kept = keep.iter();
    list.retain(|_| kept.next() == Some(&true));
    Ok(list)
}

impl Complex {
    /// The complex generated by these simplices, in any order, with
    /// repetitions and inclusions allowed.
    pub fn from_facets(facets: &[Vec<u32>], ctx: &mut Ctx) -> Result<Complex> {
        ctx.start()?;
        index(facets.len())?;
        let mut list = ctx.vec(facets.len())?;
        for f in facets {
            let s = simplex(ctx, f)?;
            list.push(s);
            ctx.tick(4)?;
        }
        Complex::normal(ctx, list)
    }

    /// From increasing simplices.
    pub(crate) fn normal(ctx: &mut Ctx, list: Vec<Vec<u32>>) -> Result<Complex> {
        let list = sort_list(ctx, list)?;
        Ok(Complex { facets: absorb(ctx, list)? })
    }

    pub fn facets(&self) -> &[Vec<u32>] {
        &self.facets
    }

    /// None for the void complex, -1 for {empty face}.
    pub fn dim(&self) -> Option<i64> {
        self.facets.iter().map(|f| f.len() as i64 - 1).max()
    }

    pub fn is_void(&self) -> bool {
        self.facets.is_empty()
    }

    /// Whether the simplex, in any order, is a face.
    pub fn contains(&self, simplex_: &[u32], ctx: &mut Ctx) -> Result<bool> {
        ctx.start()?;
        let s = simplex(ctx, simplex_)?;
        for f in &self.facets {
            ctx.tick(1)?;
            if ctx.subset(&s, f)? {
                return Ok(true);
            }
        }
        Ok(false)
    }

    /// The vertices, increasing.
    pub fn vertices(&self, ctx: &mut Ctx) -> Result<Vec<u32>> {
        ctx.start()?;
        self.vertex_list(ctx)
    }

    pub(crate) fn vertex_list(&self, ctx: &mut Ctx) -> Result<Vec<u32>> {
        let mut total = 0;
        for f in &self.facets {
            total += f.len(); // (they are all in memory)
            ctx.tick(1)?;
        }
        let mut v = ctx.vec(total)?;
        for f in &self.facets {
            ctx.fill(&mut v, 1, f.iter().copied())?;
            ctx.tick(1)?;
        }
        ctx.sort_by(&mut v, 1, u32::cmp)?;
        ctx.dedup(&mut v, 1, u32::eq)?;
        Ok(v)
    }

    /// The faces of dimension `lowest` and up, by dimension, from `lowest` on.
    pub(crate) fn levels(&self, ctx: &mut Ctx, lowest: usize) -> Result<Vec<Level>> {
        let limit = ctx.limits.max_faces;
        let top = self.facets.iter().map(Vec::len).max().unwrap_or(0);
        // A facet with s vertices has 2^s - 1 nonempty faces.
        if top >= 64 || (1u64 << top) - 1 > limit {
            return Err(Error::TooManyFaces { limit });
        }
        let mut out: Vec<Level> = ctx.vec(top)?;
        let mut total = 0u64;
        for size in (lowest + 1..=top).rev() {
            // Candidates, with repetitions: from the facets directly, or the
            // facets of this size and the boundaries of the larger faces.
            let (mut direct, mut here) = (Some(0u64), 0u64);
            for f in &self.facets {
                here += (f.len() == size) as u64;
                direct = direct.zip(binomial(f.len(), size)).and_then(|(a, b)| a.checked_add(b));
                ctx.tick(size)?;
            }
            let above = out.last().map_or(0, |l| l.v.len() as u64);
            let by_boundary = direct.is_none_or(|d| here + above < d);
            let n = if by_boundary { here + above } else { direct.unwrap_or(u64::MAX) };
            let n = u32::try_from(n).map_err(|_| Error::TooLarge)? as usize;
            let mark = ctx.used;
            let mut all: Vec<u32> = ctx.vec(n.checked_mul(size).ok_or(Error::TooLarge)?)?;
            if by_boundary {
                for f in &self.facets {
                    if f.len() == size {
                        all.extend_from_slice(f); // (at most 63)
                    }
                    ctx.tick(size)?;
                }
                for f in out.last().iter().flat_map(|l| l.v.chunks_exact(l.size)) {
                    for omit in 0..f.len() {
                        all.extend_from_slice(&f[..omit]);
                        all.extend_from_slice(&f[omit + 1..]);
                    }
                    ctx.tick(size * f.len())?;
                }
            } else {
                for f in self.facets.iter().filter(|f| f.len() >= size) {
                    let mut c: Vec<usize> = (0..size).collect(); // (at most 63)
                    loop {
                        all.extend(c.iter().map(|&i| f[i]));
                        ctx.tick(size)?;
                        if !next_subset(ctx, &mut c, f.len())? {
                            break;
                        }
                    }
                }
            }
            let face = |i: u32| &all[i as usize * size..(i as usize + 1) * size];
            let mut order: Vec<u32> = ctx.vec(n)?;
            ctx.fill(&mut order, 1, 0..n as u32)?;
            ctx.sort_by(&mut order, size, |a, b| face(*a).cmp(face(*b)))?;
            ctx.dedup(&mut order, size, |a, b| face(*a) == face(*b))?;
            total = total.saturating_add(order.len() as u64);
            ctx.check_faces(total)?;
            let len = order.len() * size;
            ctx.charge(words_of::<u32>(len))?;
            let mut v: Vec<u32> = bare_vec(len)?;
            for &i in &order {
                v.extend_from_slice(face(i));
                ctx.tick(size)?;
            }
            drop((all, order));
            ctx.reset(mark);
            ctx.charge(words_of::<u32>(len))?;
            out.push(Level { size, v });
        }
        out.reverse();
        Ok(out)
    }

    /// The k-faces in lexicographic order.
    pub fn faces(&self, k: i32, ctx: &mut Ctx) -> Result<Vec<Vec<u32>>> {
        ctx.start()?;
        let mut out = vec![];
        if k == -1 && !self.is_void() {
            out.push(vec![]);
        }
        let Ok(k) = usize::try_from(k) else { return Ok(out) };
        if self.dim().is_none_or(|d| k as i64 > d) {
            return Ok(out);
        }
        let levels = self.levels(ctx, k)?;
        if let Some(l) = levels.first() {
            out = ctx.vec(l.len())?;
            for f in l.v.chunks_exact(l.size) {
                let mut g = ctx.vec(l.size)?;
                g.extend_from_slice(f);
                out.push(g);
                ctx.tick(l.size)?;
            }
        }
        Ok(out)
    }

    /// [f_-1, f_0, .., f_d]; empty for the void complex.
    pub fn f_vector(&self, ctx: &mut Ctx) -> Result<Vec<u64>> {
        ctx.start()?;
        if self.is_void() {
            return Ok(vec![]);
        }
        let levels = self.levels(ctx, 0)?;
        Ok(std::iter::once(1).chain(levels.iter().map(|l| l.len() as u64)).collect())
    }

    /// The Euler characteristic; the reduced one counts the empty face too.
    pub fn euler(&self, reduced: bool, ctx: &mut Ctx) -> Result<i64> {
        let f = self.f_vector(ctx)?;
        let sum = f.iter().enumerate().map(|(i, &n)| if i % 2 == 1 { n as i64 } else { -(n as i64) }).sum::<i64>();
        Ok(if reduced || f.is_empty() { sum } else { sum + 1 })
    }

    /// The matrix of the boundary map C_k -> C_(k-1).
    pub fn boundary(&self, k: i32, reduced: bool, ctx: &mut Ctx) -> Result<SparseMatrix> {
        ctx.start()?;
        let empty = (reduced && !self.is_void()) as usize; // the rank of C_-1
        let d = self.dim().unwrap_or(-1);
        let zero = |rows, cols| SparseMatrix { rows, cols, columns: vec![vec![]; cols] };
        if k < 0 || k as i64 > d + 1 {
            return Ok(zero(0, if k == -1 { empty } else { 0 }));
        }
        if k as i64 == d + 1 {
            let rows = match self.levels(ctx, (k as usize).saturating_sub(1))?.first() {
                Some(l) => l.len(),
                None => empty,
            };
            return Ok(zero(rows, 0));
        }
        let levels = self.levels(ctx, (k as usize).saturating_sub(1))?;
        if k == 0 {
            let cols = levels.first().map_or(0, Level::len);
            let mut columns = ctx.vec(cols)?;
            for _ in 0..cols {
                let mut c = ctx.vec(empty)?;
                c.extend((0..empty).map(|_| (0, 1)));
                columns.push(c);
                ctx.tick(4)?;
            }
            return Ok(SparseMatrix { rows: empty, cols, columns });
        }
        let [low, high, ..] = &levels[..] else { return Ok(zero(0, 0)) };
        let columns = columns(ctx, low, high, &[])?;
        Ok(SparseMatrix { rows: low.len(), cols: high.len(), columns })
    }
}

/// The columns of the boundary map from `high` to `low`, without those marked
/// in `skip` (empty: none).
pub(crate) fn columns(ctx: &mut Ctx, low: &Level, high: &Level, skip: &[bool]) -> Result<Vec<Vec<(u32, i64)>>> {
    let mut out = ctx.vec(high.len())?;
    let mut col: Vec<(u32, i64)> = Vec::with_capacity(high.size); // (at most 63)
    for (j, f) in high.v.chunks_exact(high.size).enumerate() {
        ctx.tick(1)?;
        if skip.get(j) == Some(&true) {
            continue;
        }
        col.clear();
        // leaving out a later vertex gives an earlier face
        for omit in (0..f.len()).rev() {
            // (every facet of a face is listed)
            let Some(r) = low.find_without(f, omit) else { continue };
            col.push((index(r)?, if omit % 2 == 0 { 1 } else { -1 }));
        }
        let mut c = ctx.vec(col.len())?;
        c.extend_from_slice(&col);
        out.push(c);
        ctx.tick(32 * f.len())?;
    }
    Ok(out)
}
