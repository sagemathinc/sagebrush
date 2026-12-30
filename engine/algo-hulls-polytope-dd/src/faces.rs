//! Vertex adjacency and face numbers, from the incidences alone.

use std::collections::HashSet;

use crate::bits::{count, full, ones, subset, BitMat};
use crate::meter::Meter;
use crate::{Error, Limits, Polyhedron};

fn memory(bytes: usize, lim: &Limits) -> Result<(), Error> {
    if bytes > lim.max_bytes {
        return Err(Error::TooMuchMemory { bytes });
    }
    Ok(())
}

impl Polyhedron {
    /// For each point the increasing list of the points adjacent to it.
    pub fn vertex_adjacency(&self, cancel: &dyn Fn() -> bool) -> Result<Vec<Vec<usize>>, Error> {
        let m = &Meter::new(cancel);
        m.ask()?;
        let np = self.points.len();
        let ng = self.inc.rows();
        let col = self.inc.transpose(m)?;
        let all = full(ng);
        let mut adj = vec![vec![]; np];
        let mut members: Vec<usize> = vec![];
        for p in 0..np {
            m.ask()?;
            let own = self.inc.stride() + count(self.inc.row(p)) + 1;
            for q in p + 1..np {
                m.tick(own)?;
                members.clear();
                members.extend(ones(self.inc.row(p)).filter(|&j| self.inc.get(q, j)));
                // an edge of the homogenized cone lies on facets of rank dim - 1
                if (members.len() as isize) < self.dim() - self.lines.len() as isize - 1 {
                    continue;
                }
                let mut found = 0;
                let mut work = all.len();
                for (b, &a) in all.iter().enumerate() {
                    let mut x = a;
                    for &j in &members {
                        x &= col.row(j)[b];
                        work += 1;
                        if x == 0 {
                            break;
                        }
                    }
                    found += x.count_ones();
                    if found > 2 {
                        break;
                    }
                }
                m.tick(work)?;
                if found == 2 {
                    adj[p].push(q);
                    adj[q].push(p);
                }
            }
        }
        for a in &mut adj {
            m.tick(16 * a.len())?;
            a.sort_unstable();
        }
        Ok(adj)
    }

    /// [f_-1, f_0, ..., f_dim].
    pub fn f_vector(&self, lim: &Limits, cancel: &dyn Fn() -> bool) -> Result<Vec<u64>, Error> {
        if self.is_empty() {
            return Ok(vec![1]);
        }
        let m = &Meter::new(cancel);
        m.ask()?;
        let dim = self.dim() as usize;
        let mut f = vec![0u64; dim + 2];
        f[0] = 1;
        let np = self.points.len();
        let ng = self.inc.rows();
        // the facets of the homogenized cone, and maybe x_0 >= 0 where it is not one
        let extra = usize::from(np < ng);
        let nf = self.inc.cols() + extra;
        let mut gens = BitMat::new(ng, nf);
        for g in 0..ng {
            m.tick(8 * gens.stride() + count(self.inc.row(g)))?;
            for j in ones(self.inc.row(g)) {
                gens.set(g, j);
            }
            if g >= np {
                gens.set(g, nf - 1);
            }
        }
        let mut finite = vec![0u64; ng.div_ceil(64)];
        for g in 0..np {
            finite[g / 64] |= 1 << (g % 64);
        }
        let meets = |a: &[u64], b: &[u64]| a.iter().zip(b).any(|(x, y)| x & y != 0);
        let by_gens = ng <= nf;
        let turned = gens.transpose(m)?;
        let (atoms, back, other) = if by_gens { (&gens, &turned, nf) } else { (&turned, &gens, ng) };
        let s = atoms.rows();
        let mut level: HashSet<Vec<u64>> = HashSet::new();
        level.insert(vec![0u64; s.div_ceil(64)]);
        let mut total = 1usize;
        let mut step = 0usize;
        while !level.is_empty() {
            let mut next: HashSet<Vec<u64>> = HashSet::new();
            for x in &level {
                m.ask()?;
                m.tick(other / 64 + 8 * x.len() + count(x) * atoms.stride() + 8)?;
                let mut ext = full(other);
                for a in ones(x) {
                    ext.iter_mut().zip(atoms.row(a)).for_each(|(e, r)| *e &= r);
                }
                if by_gens {
                    if meets(x, &finite) {
                        // (step - 1 is the dimension modulo the lines)
                        f[self.lines.len() + step] += 1;
                    }
                } else {
                    if !meets(&ext, &finite) {
                        continue;
                    }
                    f[dim + 1 - step] += 1;
                }
                let rest: Vec<usize> = (0..s).filter(|&a| x[a / 64] >> (a % 64) & 1 == 0).collect();
                // (deep down most words of ext are zero)
                let words: Vec<usize> = (0..ext.len()).filter(|&w| ext[w] != 0).collect();
                // the two lists below, and the faces stored so far
                let list = rest.len().saturating_mul(8 * (words.len() + x.len()) + 64);
                let faces = |total: usize| total.saturating_mul(8 * x.len() + 64);
                memory(list.saturating_add(faces(total)), lim)?;
                m.tick(list / 8)?;
                let near: Vec<Vec<u64>> =
                    rest.iter().map(|&a| words.iter().map(|&w| ext[w] & atoms.row(a)[w]).collect()).collect();
                let mut cl: Vec<Vec<u64>> = Vec::with_capacity(rest.len());
                for e in &near {
                    // the atoms that contain e: by the few members of e, or by looking at all of them
                    let few = count(e).saturating_mul(x.len());
                    if few < 4 * rest.len() {
                        m.tick(few + x.len() + e.len())?;
                        let mut c = full(s);
                        for i in ones(e) {
                            let g = 64 * words[i / 64] + i % 64;
                            c.iter_mut().zip(back.row(g)).for_each(|(c, r)| *c &= r);
                        }
                        cl.push(c);
                        continue;
                    }
                    m.tick(4 * rest.len())?;
                    let mut c = x.clone();
                    for (&b, r) in rest.iter().zip(&near) {
                        if subset(e, r) {
                            c[b / 64] |= 1 << (b % 64);
                        }
                    }
                    cl.push(c);
                }
                // where a member of rest stands in it
                let mut place = vec![usize::MAX; s];
                for (i, &b) in rest.iter().enumerate() {
                    place[b] = i;
                }
                for c in &cl {
                    // minimal iff every new member has the same closure (cl.get is None for the old members)
                    let mut min = true;
                    for b in ones(c) {
                        m.tick(c.len() + 1)?;
                        if cl.get(place[b]).is_some_and(|o| o != c) {
                            min = false;
                            break;
                        }
                    }
                    m.tick(8 * c.len())?;
                    // (equal closures are one face)
                    if min && !next.contains(c) {
                        total += 1;
                        if total > lim.max_faces {
                            return Err(Error::TooManyFaces { count: total });
                        }
                        memory(list.saturating_add(faces(total)), lim)?;
                        next.insert(c.clone());
                    }
                }
            }
            level = next;
            step += 1;
        }
        Ok(f)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::cell::Cell;
    use std::time::Instant;

    /// The incidences of a polygon with many vertices: no long silence inside the first face (the empty one), by the clock and
    /// by the number of questions.
    #[test]
    fn silence_in_one_face() {
        let n = 6_000;
        let mut inc = BitMat::new(n, n);
        for i in 0..n {
            inc.set(i, i);
            inc.set(i, (i + 1) % n);
        }
        let p = Polyhedron {
            ambient: 2,
            equations: vec![],
            inequalities: vec![],
            points: vec![vec![]; n],
            rays: vec![],
            lines: vec![],
            inc,
        };
        // the limit stops this run inside the empty face, so the number of questions is always the same
        let asked = Cell::new(0);
        let r = p.f_vector(&Limits { max_faces: n, ..Limits::default() }, &|| {
            asked.set(asked.get() + 1);
            false
        });
        assert_eq!(r, Err(Error::TooManyFaces { count: n + 1 }));
        assert!(asked.get() >= 17, "{} questions", asked.get());
        // the empty face and the vertices, then the limit
        let lim = Limits { max_faces: n + 1, ..Limits::default() };
        let silence = || {
            let start = Instant::now();
            let (last, worst) = (Cell::new(start), Cell::new(0f64));
            let r = p.f_vector(&lim, &|| {
                worst.set(worst.get().max(last.get().elapsed().as_secs_f64()));
                last.set(Instant::now());
                false
            });
            assert_eq!(r, Err(Error::TooManyFaces { count: n + 2 }));
            worst.get()
        };
        // (the best of a few, since other processes disturb the clock)
        let mut best = f64::MAX;
        for _ in 0..5 {
            best = best.min(silence());
            if best < 0.2 {
                return;
            }
        }
        panic!("{best} s without a question");
    }
}
