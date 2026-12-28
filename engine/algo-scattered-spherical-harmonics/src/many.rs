//! Orthonormal Legendre functions for many arguments at once, with derivatives of the first and second order.
//!
//! The recursion is that of `legendre`, step for step, for eight colatitudes at a time, so the values are the same to the last bit.
//! The derivatives are sums over the neighbouring orders, without a division by sin q (SPEC.md, section 2).
use crate::legendre::{alpha, ring, sectoral, step, Column, Lane, W};
use crate::scaled::{Sc, DOWN};
use crate::{zeros, Cancel, Error, Pace, MAX_SINGLE_DEGREE};
use std::f64::consts::PI;

/// Values p 2^(STEP k) at eight colatitudes.
#[derive(Clone, Copy, Default)]
struct Wide {
    p: Lane,
    k: [i32; W],
}

/// The sum of a_i x_i at colatitude w, rounded to f64.
#[inline(always)]
fn sum(terms: [(f64, &Wide); 3], w: usize) -> f64 {
    let [(a, x), (b, y), (c, z)] = terms;
    if x.k[w] == 0 && y.k[w] == 0 && z.k[w] == 0 {
        return a * x.p[w] + b * y.p[w] + c * z.p[w];
    }
    terms.iter().fold(Sc::default(), |s, (a, x)| s.add(Sc::unstepped(x.p[w], x.k[w]).times(*a))).apply(1.0)
}

const NONE: Wide = Wide { p: [0.0; W], k: [0; W] };

/// Up to eight colatitudes: their halves, sines and 1 - |cos|.
struct Block {
    south: [bool; W],
    s: Lane,
    t: Lane,
}

impl Block {
    fn new(theta: impl Iterator<Item = f64>) -> Block {
        let mut b = Block { south: [false; W], s: [0.0; W], t: [0.0; W] };
        for (w, q) in theta.take(W).enumerate() {
            (b.south[w], b.s[w], b.t[w]) = ring(q);
        }
        b
    }

    /// Calls f(l, p_lm) for l = m..=last.
    fn run(&self, col: &Column, last: usize, mut f: impl FnMut(usize, &Wide)) {
        let (p, k) = col.start(&self.s);
        let (mut x, mut e) = (Wide { p, k }, [0.0; W]);
        let mut scaled = x.k != [0; W];
        for l in col.m..=last {
            let mut y = x;
            if (l - col.m) % 2 == 1 {
                for w in 0..W {
                    y.p[w] = if self.south[w] { -y.p[w] } else { y.p[w] };
                }
            }
            f(l, &y);
            let Some(c) = col.ruv.get(l - col.m).filter(|_| l < last) else { return };
            step(c, &self.t, &mut x.p, &mut e);
            if scaled {
                for w in 0..W {
                    if x.k[w] < 0 && x.p[w].abs() > 1.0 {
                        x.p[w] *= DOWN;
                        e[w] *= DOWN;
                        x.k[w] += 1;
                    }
                }
                scaled = x.k != [0; W];
            }
        }
    }
}

/// The value (`diff` = 0) or a derivative of p_lm at colatitude w from the functions of the same degree and the orders m - 2 to m + 2.
///   p'  = (1/2) (a1 p_(m-1) - b1 p_(m+1)),  a1 = alpha(l, m), b1 = alpha(l, m+1);  p' = -b1 p_1 for m = 0
/// and this twice.
#[inline(always)]
fn derivative(diff: usize, l: usize, m: usize, near: [&Wide; 5], w: usize) -> f64 {
    let [pp, p, x, n, nn] = near;
    let b = |m: usize| if m > l { 0.0 } else { alpha(l, m) };
    let square = |m: usize| if m > l { 0.0 } else { (l + m) as f64 * (l + 1 - m) as f64 };
    match (diff, m) {
        (0, _) => sum([(1.0, x), (0.0, &NONE), (0.0, &NONE)], w),
        (1, 0) => sum([(-b(1), n), (0.0, &NONE), (0.0, &NONE)], w),
        (1, _) => sum([(0.5 * b(m), p), (-0.5 * b(m + 1), n), (0.0, &NONE)], w),
        (_, 0) => sum([(-0.5 * square(1), x), (0.5 * b(1) * b(2), nn), (0.0, &NONE)], w),
        (_, 1) => sum([(-0.5 * square(1) - 0.25 * square(2), x), (0.25 * b(2) * b(3), nn), (0.0, &NONE)], w),
        _ => sum([(0.25 * b(m) * b(m - 1), pp), (-0.25 * (square(m) + square(m + 1)), x), (0.25 * b(m + 1) * b(m + 2), nn)], w),
    }
}

/// Whether order m + j - 2 is needed for the derivatives of order 0 to `diff` at m.
fn needed(diff: usize, j: usize) -> bool {
    j == 2 || (diff >= 1 && (j == 1 || j == 3)) || (diff >= 2 && (j == 0 || j == 4))
}

fn check(degrees: impl Iterator<Item = u32>, theta: &[f64], diff: usize) -> Result<(), Error> {
    if diff > 2 {
        return Err(Error::Parameter("derivatives up to the second"));
    }
    if let Some(l) = degrees.max().filter(|&l| l as usize > MAX_SINGLE_DEGREE) {
        return Err(Error::Degree { max: MAX_SINGLE_DEGREE, got: l as usize });
    }
    match theta.iter().position(|q| !(0.0..=PI).contains(q)) {
        Some(index) => Err(Error::Colatitude { index }),
        None => Ok(()),
    }
}

/// Sorts by a key, equal keys in their order. (By 16 bits at a time, so that it can be stopped.)
fn sort(at: &mut Vec<u32>, key: impl Fn(u32) -> u64, pace: &mut Pace) -> Result<(), Error> {
    let mut to = zeros::<u32>(at.len())?;
    let mut count = zeros::<usize>(1 << 16)?;
    for shift in [0, 16, 32, 48] {
        let digit = |i: u32| (key(i) >> shift) as usize & 0xffff;
        count.fill(0);
        for part in at.chunks(4096) {
            pace.step(4 * part.len())?;
            part.iter().for_each(|&i| count[digit(i)] += 1);
        }
        if at.first().is_none_or(|&i| count[digit(i)] == at.len()) {
            continue;
        }
        let mut before = 0;
        count.iter_mut().for_each(|c| (*c, before) = (before, before + *c));
        for part in at.chunks(4096) {
            pace.step(8 * part.len())?;
            for &i in part {
                let c = &mut count[digit(i)];
                to[*c] = i;
                *c += 1;
            }
        }
        std::mem::swap(at, &mut to);
    }
    Ok(())
}

/// The orthonormal Legendre function of degree l[i] and order m[i] >= 0, without the sign (-1)^m, at the colatitude theta[i], and its
/// derivatives up to order `diff` <= 2 with respect to theta: all values, then all first derivatives, then all second ones. An order
/// above the degree gives 0. Values are rounded once, below the range of f64 too.
pub fn legendre_at(l: &[u32], m: &[u32], theta: &[f64], diff: usize, cancel: Cancel) -> Result<Vec<f64>, Error> {
    let n = theta.len();
    for v in [l, m] {
        if v.len() != n {
            return Err(Error::Length { expected: n, got: v.len() });
        }
    }
    check(l.iter().copied(), theta, diff)?;
    let mut out = zeros::<f64>(n * (diff + 1))?;
    let mut pace = Pace::new(cancel);
    // elements of one order together, and in them near degrees: a block of eight runs to its largest degree
    let mut at = zeros::<u32>(n)?;
    at.iter_mut().enumerate().for_each(|(i, x)| *x = i as u32);
    at.retain(|&i| m[i as usize] <= l[i as usize]);
    sort(&mut at, |i| (u64::from(m[i as usize]) << 32) | u64::from(l[i as usize]), &mut pace)?;
    let top = at.last().map_or(0, |&i| m[i as usize] as usize) + diff;
    let seeds = sectoral(top)?;
    let same = |a: &u32, b: &u32| m[*a as usize] == m[*b as usize];
    for group in at.chunk_by(same) {
        let (order, last) = (m[group[0] as usize] as usize, l[group[group.len() - 1] as usize] as usize);
        let mut near: [Vec<Wide>; 5] = Default::default();
        for (j, x) in near.iter_mut().enumerate() {
            *x = zeros(if needed(diff, j) { group.len().div_ceil(W) } else { 0 })?;
        }
        for (j, near) in near.iter_mut().enumerate() {
            // (the orders -1 and -2 are never asked for, and one above the degree gives 0)
            let Some(q) = (order + j).checked_sub(2).filter(|&q| needed(diff, j) && q <= last) else { continue };
            pace.step(16 * (last - q))?;
            let col = Column::new(last, seeds[q], q)?;
            for (block, x) in group.chunks(W).zip(near) {
                let degree = |w: usize| block.get(w).map_or(usize::MAX, |&i| l[i as usize] as usize);
                let highest = degree(block.len() - 1);
                pace.step(12 * (highest.max(q) - q) + 256)?;
                let mut w = 0;
                Block::new(block.iter().map(|&i| theta[i as usize])).run(&col, highest, |l, y| {
                    // (the degrees of a block increase; one below q has no function of order q)
                    while degree(w) < l {
                        w += 1;
                    }
                    while degree(w) == l {
                        (x.p[w], x.k[w]) = (y.p[w], y.k[w]);
                        w += 1;
                    }
                });
            }
        }
        for (b, block) in group.chunks(W).enumerate() {
            pace.step(256 * (diff + 1))?;
            let near = [0, 1, 2, 3, 4].map(|j| near[j].get(b).unwrap_or(&NONE));
            for (w, &i) in block.iter().enumerate() {
                for d in 0..=diff {
                    out[d * n + i as usize] = derivative(d, l[i as usize] as usize, order, near, w);
                }
            }
        }
    }
    Ok(out)
}

/// The functions of `legendre_at` for all degrees l <= `lmax` and orders m <= `mmax`: entry
/// ((d (lmax+1) + l) (mmax+1) + m) n + i is the derivative of order d at theta[i], i < n.
pub fn legendre_table(lmax: usize, mmax: usize, theta: &[f64], diff: usize, cancel: Cancel) -> Result<Vec<f64>, Error> {
    check(std::iter::once(u32::try_from(lmax).unwrap_or(u32::MAX)), theta, diff)?;
    let n = theta.len();
    let size = [lmax + 1, n, diff + 1].iter().try_fold(mmax.checked_add(1).ok_or(Error::TooLarge)?, |a, &b| a.checked_mul(b)).ok_or(Error::TooLarge)?;
    let mut out = zeros::<f64>(size)?;
    if n == 0 {
        return Ok(out);
    }
    let mut pace = Pace::new(cancel);
    let seeds = sectoral(mmax.min(lmax) + diff)?;
    // the orders m - 2 to m + 2, a degree after the other
    let mut window: [Vec<Wide>; 5] = Default::default();
    for x in window.iter_mut() {
        *x = zeros((lmax + 1) * CHUNK)?;
    }
    for (c, theta) in theta.chunks(CHUNK * W).enumerate() {
        let blocks: Vec<Block> = theta.chunks(W).map(|q| Block::new(q.iter().copied())).collect();
        let mut fill = |q: usize, x: &mut [Wide]| -> Result<(), Error> {
            x.fill(NONE);
            if q > lmax {
                return Ok(());
            }
            let col = Column::new(lmax, seeds[q], q)?;
            for (b, block) in blocks.iter().enumerate() {
                pace.step(16 * (lmax - q) + 256)?;
                block.run(&col, lmax, |l, y| x[l * CHUNK + b] = *y);
            }
            Ok(())
        };
        for x in &mut window[..2] {
            x.fill(NONE);
        }
        for j in 2..=2 + diff {
            fill(j - 2, &mut window[j])?;
        }
        for m in 0..=mmax.min(lmax) {
            if m > 0 {
                window.rotate_left(1);
                fill(m + diff, &mut window[2 + diff])?;
            }
            for l in m..=lmax {
                for d in 0..=diff {
                    let row = &mut out[((d * (lmax + 1) + l) * (mmax + 1) + m) * n + c * CHUNK * W..][..theta.len()];
                    for (b, row) in row.chunks_mut(W).enumerate() {
                        let near = [0, 1, 2, 3, 4].map(|j| &window[j][l * CHUNK + b]);
                        row.iter_mut().enumerate().for_each(|(w, x)| *x = derivative(d, l, m, near, w));
                    }
                }
            }
        }
    }
    Ok(out)
}

/// The number of blocks of eight colatitudes that a table treats together.
const CHUNK: usize = 16;
