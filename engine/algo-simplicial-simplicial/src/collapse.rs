//! Elementary collapses (SPEC.md 3.7).

use crate::complex::Complex;
use crate::{index, Ctx, Error, Result};

/// The result of collapsing.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Collapse {
    pub complex: Complex,
    /// (s, t): t was the only face properly containing s, and both went.
    pub pairs: Vec<(Vec<u32>, Vec<u32>)>,
}

impl Complex {
    /// Collapses until no free face is left.
    pub fn collapse(&self, ctx: &mut Ctx) -> Result<Collapse> {
        ctx.start()?;
        let levels = self.levels(ctx, 0)?;
        if levels.is_empty() {
            return Ok(Collapse { complex: self.clone(), pairs: vec![] });
        }
        // Faces are numbered by dimension, then position.
        let mut start: Vec<usize> = vec![0];
        let mut total = 0usize;
        for l in &levels {
            total = total.checked_add(l.len()).ok_or(Error::TooLarge)?;
            start.push(total);
        }
        index(total)?;
        let place = |id: usize| {
            let k = start.partition_point(|&s| s <= id) - 1;
            (k, id - start[k])
        };
        let facet = |k: usize, i: usize, omit: usize| levels[k - 1].find_without(levels[k].face(i), omit).map(|j| start[k - 1] + j);
        // The number of faces one dimension up that contain a face, and the
        // exclusive or of their numbers: the face itself when there is one.
        let mut above: Vec<(u32, u32)> = ctx.filled(total, (0, 0))?;
        for id in start[1]..total {
            let (k, i) = place(id);
            for id2 in (0..=k).filter_map(|omit| facet(k, i, omit)) {
                above[id2].0 += 1;
                above[id2].1 ^= id as u32;
            }
            ctx.tick(32 * (k + 1))?;
        }
        let mut gone = ctx.filled(total, false)?;
        // A face enters the queue when its count is or becomes 1: once.
        let mut queue: Vec<u32> = ctx.vec(total)?;
        for k in (0..levels.len()).rev() {
            for (i, a) in above[start[k]..start[k + 1]].iter().enumerate() {
                if a.0 == 1 {
                    queue.push((start[k] + i) as u32);
                }
                ctx.tick(1)?;
            }
        }
        let mut pairs = vec![];
        let mut next = 0;
        while let Some(&s) = queue.get(next) {
            next += 1;
            let s = s as usize;
            ctx.tick(4)?;
            if gone[s] || above[s].0 != 1 {
                continue;
            }
            let t = above[s].1 as usize;
            for id in [t, s] {
                gone[id] = true;
                let (k, i) = place(id);
                if k == 0 {
                    continue;
                }
                for id2 in (0..=k).filter_map(|omit| facet(k, i, omit)) {
                    above[id2].0 -= 1;
                    above[id2].1 ^= id as u32;
                    if above[id2].0 == 1 && !gone[id2] {
                        queue.push(id2 as u32);
                    }
                }
                ctx.tick(32 * (k + 1))?;
            }
            let copy = |ctx: &mut Ctx, id: usize| -> Result<Vec<u32>> {
                let (k, i) = place(id);
                let mut v = ctx.vec(k + 1)?;
                v.extend_from_slice(levels[k].face(i));
                Ok(v)
            };
            let pair = (copy(ctx, s)?, copy(ctx, t)?);
            ctx.push(&mut pairs, pair)?;
        }
        let mut facets = vec![];
        for id in 0..total {
            ctx.tick(1)?;
            if gone[id] || above[id].0 != 0 {
                continue;
            }
            let (k, i) = place(id);
            let mut v = ctx.vec(k + 1)?;
            v.extend_from_slice(levels[k].face(i));
            ctx.push(&mut facets, v)?;
        }
        Ok(Collapse { complex: Complex::normal(ctx, facets)?, pairs })
    }
}
