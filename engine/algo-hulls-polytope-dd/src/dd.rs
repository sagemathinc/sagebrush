//! The double description method for a cone {x : e.x = 0, h.x >= 0} (SPEC.md, "Method and proofs").

use crate::bits::{count, full, ones, BitMat};
use crate::meter::Meter;
use crate::num::{Row, Val};
use crate::{Error, Limits};

pub struct Cone {
    /// A basis of the lineality space.
    pub lines: Vec<Row>,
    /// One representative of each extreme ray modulo the lines.
    pub rays: Vec<Row>,
    /// Rays by inequalities: equality holds.
    pub zero: BitMat,
    pub peak: usize,
}

/// `eqs` must be linearly independent.
pub fn cone(n: usize, eqs: &[Row], ineqs: &[&Row], lim: &Limits, m: &Meter) -> Result<Cone, Error> {
    cone_with(n, eqs, ineqs, lim, m, &|live| (2 * live).next_multiple_of(64).max(64))
}

/// `room(k)`: how many slots the table gets when k are in use; more than k.
fn cone_with(
    n: usize,
    eqs: &[Row],
    ineqs: &[&Row],
    lim: &Limits,
    m: &Meter,
    room: &dyn Fn(usize) -> usize,
) -> Result<Cone, Error> {
    let mut lines: Vec<Row> = (0..n).map(|i| Row::unit(i, n)).collect();
    let mut rays: Vec<Row> = vec![];
    // Rays by slots. Only rows that define the current cone need one (SPEC.md, "Rows left out").
    let mut zero = BitMat::new(0, room(0));
    // the slots of the rows that raised the rank
    let mut base = vec![0u64; zero.stride()];
    let mut used = 0;
    let mut peak = 0;
    for e in eqs {
        m.ask()?;
        // (there are no rays yet, and independence gives a line off e)
        line_step(n, e, &mut lines, &mut rays, zero.stride(), lim, m)?;
    }
    // the rank of the inserted inequalities on the subspace cut out by the equations
    let mut rank = 0usize;
    for h in ineqs {
        m.ask()?;
        if used == zero.cols() {
            (zero, used) = compact(&zero, &mut base, room, m)?;
        }
        if let Some(l) = line_step(n, h, &mut lines, &mut rays, zero.stride(), lim, m)? {
            for i in 0..rays.len() {
                zero.set(i, used);
            }
            let mut z = vec![0u64; zero.stride()];
            for j in 0..used {
                z[j / 64] |= 1 << (j % 64);
            }
            rays.push(l);
            zero.push_row(&z);
            base[used / 64] |= 1 << (used % 64);
            rank += 1;
            used += 1;
        } else if insert(n, used, h, rank, heap(&lines, m)?, &mut rays, &mut zero, lim, m)? {
            used += 1;
        }
        peak = peak.max(rays.len());
        limits(rays.len(), heap(&lines, m)? + heap(&rays, m)?, zero.stride(), lim)?;
    }
    // the tight rows of the final rays, all input rows included
    let mut all = BitMat::new(0, ineqs.len());
    limits(rays.len(), heap(&lines, m)? + heap(&rays, m)?, all.stride(), lim)?;
    for r in &rays {
        m.tick(all.stride())?;
        let mut z = vec![0u64; all.stride()];
        for (j, h) in ineqs.iter().enumerate() {
            if h.dot(r, n, m)?.sign() == 0 {
                z[j / 64] |= 1 << (j % 64);
            }
        }
        all.push_row(&z);
    }
    Ok(Cone { lines, rays, zero: all, peak })
}

/// The matrix without its empty columns outside `base`, and with room for as many again. (No rays: all stay.)
fn compact(z: &BitMat, base: &mut Vec<u64>, room: &dyn Fn(usize) -> usize, m: &Meter) -> Result<(BitMat, usize), Error> {
    let mut live = if z.rows() == 0 { full(z.cols()) } else { base.clone() };
    for i in 0..z.rows() {
        m.tick(4 * z.stride() + 4)?;
        live.iter_mut().zip(z.row(i)).for_each(|(l, x)| *l |= x);
    }
    let mut slot = vec![0; z.cols()];
    let mut n = 0usize;
    for j in ones(&live) {
        slot[j] = n;
        n += 1;
    }
    let mut out = BitMat::new(z.rows(), room(n));
    for i in 0..z.rows() {
        m.tick(8 * z.stride() + count(z.row(i)))?;
        for j in ones(z.row(i)) {
            out.set(i, slot[j]);
        }
    }
    let mut b = vec![0u64; out.stride()];
    for j in ones(base) {
        b[slot[j] / 64] |= 1 << (slot[j] % 64);
    }
    *base = b;
    Ok((out, n))
}

/// Bytes of the numbers of these rows.
fn heap(rows: &[Row], m: &Meter) -> Result<usize, Error> {
    m.tick(16 * rows.len())?;
    Ok(rows.iter().map(Row::heap).sum())
}

fn limits(count: usize, heap: usize, stride: usize, lim: &Limits) -> Result<(), Error> {
    if count > lim.max_rays {
        return Err(Error::TooManyRays { count });
    }
    // (vector, set, transposed set)
    let bytes = count.saturating_mul(std::mem::size_of::<Row>() + 16 * stride).saturating_add(heap);
    if bytes > lim.max_bytes {
        return Err(Error::TooMuchMemory { bytes });
    }
    Ok(())
}

/// If some line is off h = 0: move all other generators onto h = 0 along it, take it out and return it, h > 0.
/// `stride` is that of the zero sets, for the estimate of the memory.
fn line_step(
    n: usize,
    h: &Row,
    lines: &mut Vec<Row>,
    rays: &mut [Row],
    stride: usize,
    lim: &Limits,
    m: &Meter,
) -> Result<Option<Row>, Error> {
    let mut found = None;
    for (k, l) in lines.iter().enumerate() {
        let c = h.dot(l, n, m)?;
        if c.sign() != 0 {
            found = Some((k, c));
            break;
        }
    }
    let Some((k, mut c)) = found else { return Ok(None) };
    let mut l = lines.remove(k);
    if c.sign() < 0 {
        l = l.neg(m)?;
        c = c.neg(m)?;
    }
    // (the numbers become longer here: the limit is tested before each new vector is stored)
    let mut bytes = heap(lines, m)? + heap(rays, m)? + l.heap();
    let count = rays.len();
    for g in lines.iter_mut().chain(rays.iter_mut()) {
        let s = h.dot(g, n, m)?;
        if s.sign() != 0 {
            let new = Row::combine(&c, g, &s.neg(m)?, &l, n, m)?;
            bytes = bytes - g.heap() + new.heap();
            limits(count, bytes, stride, lim)?;
            *g = new;
        }
    }
    Ok(Some(l))
}

/// Case 2 of SPEC.md; `t` is the slot of h, `lines` the bytes of the numbers in the lines. False if h cuts nothing off (then nothing is changed).
#[allow(clippy::too_many_arguments)]
fn insert(
    n: usize,
    t: usize,
    h: &Row,
    rank: usize,
    lines: usize,
    rays: &mut Vec<Row>,
    zero: &mut BitMat,
    lim: &Limits,
    m: &Meter,
) -> Result<bool, Error> {
    let stride = zero.stride();
    // (the values can be longer than the rays, if h is)
    let mut heap = lines + heap(rays, m)?;
    let mut s: Vec<Val> = Vec::with_capacity(rays.len());
    for r in rays.iter() {
        let v = h.dot(r, n, m)?;
        heap += v.heap();
        limits(rays.len(), heap, stride, lim)?;
        s.push(v);
    }
    let (mut pos, mut neg) = (vec![], vec![]);
    for (i, v) in s.iter().enumerate() {
        match v.sign() {
            0 => {}
            1 => pos.push(i),
            _ => neg.push(i),
        }
    }
    if neg.is_empty() {
        return Ok(false);
    }
    for (i, v) in s.iter().enumerate() {
        if v.sign() == 0 {
            zero.set(i, t);
        }
    }
    let kept = rays.len() - neg.len();
    let mut new: Vec<Row> = vec![];
    let mut nz: Vec<u64> = vec![];
    if !pos.is_empty() {
        let used = t / 64 + 1;
        // inequalities by rays
        let col = zero.transpose(m)?;
        let blocks = rays.len().div_ceil(64);
        let negz: Vec<u64> = neg.iter().flat_map(|&q| zero.row(q)[..used].iter().copied()).collect();
        let mut common = vec![0u64; stride];
        let mut members: Vec<usize> = vec![];
        for &p in &pos {
            m.tick(used)?;
            let zp = &zero.row(p)[..used];
            if count(zp) + 2 < rank {
                continue;
            }
            for (&q, zq) in neg.iter().zip(negz.chunks_exact(used)) {
                m.tick(used)?;
                let c: usize = zp.iter().zip(zq).map(|(x, y)| (x & y).count_ones() as usize).sum();
                if c + 2 < rank {
                    continue;
                }
                for (z, (x, y)) in common.iter_mut().zip(zp.iter().zip(zq)) {
                    *z = x & y;
                }
                members.clear();
                members.extend(ones(&common[..used]));
                // p and q always lie in all of them; adjacent iff nothing else does
                let mut found = 0;
                let mut work = blocks;
                for b in 0..blocks {
                    let mut x = u64::MAX;
                    if members.is_empty() && b + 1 == blocks && rays.len() % 64 != 0 {
                        x = (1 << (rays.len() % 64)) - 1;
                    }
                    for &i in &members {
                        x &= col.row(i)[b];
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
                if found > 2 {
                    continue;
                }
                let r = Row::combine(&s[p], &rays[q], &s[q].neg(m)?, &rays[p], n, m)?;
                heap += r.heap();
                limits(kept + new.len() + 1, heap, stride, lim)?;
                new.push(r);
                nz.extend_from_slice(&common);
                let k = nz.len() - stride;
                nz[k + t / 64] |= 1 << (t % 64);
            }
        }
    }
    let mut z = BitMat::new(0, zero.cols());
    let mut out = Vec::with_capacity(kept + new.len());
    for (i, r) in std::mem::take(rays).into_iter().enumerate() {
        m.tick(stride + 8)?;
        if s[i].sign() >= 0 {
            z.push_row(zero.row(i));
            out.push(r);
        }
    }
    for (i, r) in new.into_iter().enumerate() {
        m.tick(stride + 8)?;
        z.push_row(&nz[i * stride..(i + 1) * stride]);
        out.push(r);
    }
    *rays = out;
    *zero = z;
    Ok(true)
}

#[cfg(test)]
mod tests {
    use super::*;
    use sagebrush_bigint::BigInt;

    /// Leaving rows out at every step gives the same rays as never leaving any out.
    #[test]
    fn compaction_changes_nothing() {
        let no = || false;
        let m = &Meter::new(&no);
        let mut seed = 1u64;
        let mut int = |m: u64| {
            seed += 1;
            let mut h = std::collections::hash_map::DefaultHasher::new();
            std::hash::Hasher::write_u64(&mut h, seed);
            (std::hash::Hasher::finish(&h) % (2 * m + 1)) as i64 - m as i64
        };
        let mut sizes = [0; 4];
        for t in 0..60_000 {
            let n = 2 + t % 4;
            let k = 3 + (int(4) + 4) as usize;
            let mut rows: Vec<Vec<i64>> = (0..k)
                .map(|_| {
                    // often inside a subspace first, so that cones collapse before the rank is full
                    let z = (int(2) + 2) as usize;
                    (0..n).map(|i| if i < z { 0 } else { int(2) }).collect()
                })
                .collect();
            if t % 2 == 0 {
                rows.sort();
            }
            let rows: Vec<Row> = rows.iter().map(|r| Row::primitive(r.iter().map(|&x| BigInt::from(x)).collect(), m).unwrap()).collect();
            let rows: Vec<&Row> = rows.iter().collect();
            let run = |room: &dyn Fn(usize) -> usize| {
                let c = cone_with(n, &[], &rows, &Limits::default(), m, room).unwrap();
                let mut r: Vec<Vec<BigInt>> = c.rays.iter().map(|r| r.big(n, m).unwrap()).collect();
                r.sort();
                (c.lines, r)
            };
            let a = run(&|k| k + 1);
            assert_eq!(a, run(&|k| k + 64), "{rows:?}");
            sizes[a.1.len().min(3)] += 1;
        }
        assert!(sizes.iter().all(|&k| k > 1000), "{sizes:?}");
    }
}
