//! The plain E-step: for each point the smallest index with the least D.
use crate::data::{around, distance_below, Centers, Data};
use crate::num::{filled, Meter};
use crate::Error;

pub fn assign(data: &Data, c: &Centers, labels: &mut [u32], meter: &mut Meter) -> Result<(), Error> {
    if let Some(at) = data.sparse {
        let mut dot = filled(0f64, c.k, meter)?;
        for (i, label) in labels.iter_mut().enumerate() {
            dot.fill(0.0);
            let (f, x) = data.entries(i, at);
            for (f, x) in f.iter().zip(x) {
                let row = &c.turned[*f as usize * c.k..(*f as usize + 1) * c.k];
                for (s, c) in dot.iter_mut().zip(row) {
                    *s += x * c;
                }
            }
            let (norm, e) = data.quick_terms(i, at);
            let least = dot.iter().zip(&c.norms).fold(f64::INFINITY, |m, (s, cc)| m.min(around(norm, *cc, *s, e).1));
            let near = |j: &usize| around(norm, c.norms[*j], dot[*j], e).0 <= least;
            let mut close = (0..c.k).filter(near);
            let mut best = close.next().unwrap_or(0);
            let mut second = close.next();
            if second.is_some() {
                let mut d = data.distance(i, c, best);
                while let Some(j) = second {
                    let t = data.distance(i, c, j);
                    if t < d {
                        (best, d) = (j, t);
                    }
                    meter.add(c.d)?;
                    second = close.next();
                }
            }
            *label = best as u32;
            meter.add((f.len() + 2) * c.k)?;
        }
        return Ok(());
    }
    match c.d {
        1 => few::<1>(data, c, labels, meter),
        2 => few::<2>(data, c, labels, meter),
        3 => few::<3>(data, c, labels, meter),
        4 => few::<4>(data, c, labels, meter),
        5 => few::<5>(data, c, labels, meter),
        6 => few::<6>(data, c, labels, meter),
        7 => few::<7>(data, c, labels, meter),
        d => {
            for (x, label) in data.x.chunks_exact(d).zip(labels) {
                let (mut best, mut least) = (0, f64::INFINITY);
                for (j, c) in c.v.chunks_exact(d).enumerate() {
                    let t = distance_below(x, c, least);
                    if t < least {
                        (best, least) = (j, t);
                    }
                }
                *label = best as u32;
                meter.add(c.v.len())?;
            }
            Ok(())
        }
    }
}

const LANES: usize = 8;

/// For few columns: eight centres at a time. The same numbers as `distance`, since each of its eight sums has one term at most.
fn few<const D: usize>(data: &Data, c: &Centers, labels: &mut [u32], meter: &mut Meter) -> Result<(), Error> {
    // groups of eight centres, column by column, filled up with infinities (which are never nearest)
    let mut groups = filled([[f64::INFINITY; LANES]; D], c.k.div_ceil(LANES), meter)?;
    for (j, row) in c.v.chunks_exact(D).enumerate() {
        for f in 0..D {
            groups[j / LANES][f][j % LANES] = row[f];
        }
    }
    for (x, label) in data.x.chunks_exact(D).zip(labels) {
        let (mut best, mut least) = (0, f64::INFINITY);
        for (g, group) in groups.iter().enumerate() {
            let mut sums = [[0f64; LANES]; 8];
            for f in 0..D {
                for q in 0..LANES {
                    let t = x[f] - group[f][q];
                    sums[f][q] = t * t;
                }
            }
            let d = sum_tree(&sums);
            let m = d.iter().fold(f64::INFINITY, |m, t| if *t < m { *t } else { m });
            if m < least {
                least = m;
                best = g * LANES + d.iter().position(|t| *t == m).unwrap_or(0);
            }
        }
        *label = best as u32;
        meter.add(c.v.len())?;
    }
    Ok(())
}

/// `tree` for each of the eight centres.
#[inline(always)]
fn sum_tree(s: &[[f64; LANES]; 8]) -> [f64; LANES] {
    let add = |a: &[f64; LANES], b: &[f64; LANES]| -> [f64; LANES] { std::array::from_fn(|q| a[q] + b[q]) };
    add(&add(&add(&s[0], &s[1]), &add(&s[2], &s[3])), &add(&add(&s[4], &s[5]), &add(&s[6], &s[7])))
}
