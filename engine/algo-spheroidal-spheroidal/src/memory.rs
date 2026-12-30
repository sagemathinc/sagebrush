// SPDX-License-Identifier: MIT OR Apache-2.0
//! How much memory a value takes at most, from n, |c| and the levels of precision allowed. The loops here are those that
//! choose the lengths of the lists in `coef.rs` and `eval.rs`, with every ratio replaced by its largest value over all
//! modes up to n and both kinds, so each length is at most the one found here.
use crate::eval::{ANCHOR_OBL, ANCHOR_PRO};
use crate::num::{Big, Fix};
use crate::{bits, tail, What, C_MAX, N_MAX};
use std::mem::size_of;

/// (all, the largest list) in bytes.
#[derive(Clone, Copy, Debug)]
pub struct Need {
    pub all: f64,
    pub largest: f64,
}

/// The degree l at which the sum of -log2 ratio(l), from `l` on in steps of 2, reaches `goal`.
fn length(mut l: f64, goal: f64, ratio: impl Fn(f64) -> f64) -> f64 {
    let mut got = 0.0;
    while got < goal {
        let r = ratio(l);
        if r < 0.95 {
            got -= r.max(1e-300).log2();
        }
        l += 2.0;
    }
    l
}

/// The smallest k >= from (whole) with `done(k)`, which stays true once it is.
fn first(from: f64, done: impl Fn(f64) -> bool) -> f64 {
    let (mut lo, mut step) = (from, 1.0);
    while !done(lo + step) {
        lo += step;
        step *= 2.0;
    }
    let mut hi = lo + step;
    while hi - lo > 1.0 {
        let mid = ((lo + hi) / 2.0).floor();
        if done(mid) { hi = mid } else { lo = mid }
    }
    hi
}

/// What one value of a mode with degree at most n and |c| at most c takes with the first `levels` levels, the kept lists of
/// all of them included. Infinite if n or c is above `N_MAX` or `C_MAX`. `x` matters for the second kind only: the smallest
/// argument from 1.1 (prolate) or 1.5 (oblate) on, where its series is used; below, it is used at the anchor.
pub fn need(what: What, oblate: bool, n: f64, c: f64, x: f64, levels: usize) -> Need {
    if !(n <= N_MAX as f64 && c <= C_MAX) {
        return Need { all: f64::INFINITY, largest: f64::INFINITY };
    }
    let g = c * c * (1.0 + 1e-9);
    // the largest characteristic value, and the bound for the tail's pivots that goes with it
    let mu = (n * (n + 1.0) + if oblate { 0.0 } else { g }) * (1.0 + 1e-8) + 1.0;
    let q = |l: f64| l * (l + 1.0) - mu - 0.7 * g;
    // the first row of the tail: at most the last row of the bisection's section
    let top = (mu + 1.6 * g + 2.0).sqrt() + 40.0;
    // (l+m+1)(l+m+2)/((2l+1)(2l+3)) for m = n
    let half = |l: f64| (l + n.min(l) + 1.0) * (l + n.min(l) + 2.0) / ((2.0 * l + 1.0) * (2.0 * l + 3.0));
    let near = what == What::Radial2;
    let (mut all, mut largest) = (0.0, 0.0f64);
    for i in 0..levels {
        let tb = tail(i) as f64;
        let e = |l: f64| half(l) * g / q(l + 2.0);
        let l0 = length(top, tb + 15.0, |l| (0.3 * g / q(l)).powi(2));
        let l = l0.max(match what {
            What::Characteristic => 0.0,
            What::Angular => length(top, tb, |l| {
                let m = n.min(l - 4.0);
                let g1 = (l + 2.0 - m) * (l + m + 3.0) / ((l - m) * (l + m + 1.0));
                e(l) * g1 * (l + 1.0 - m) * (l + m + 4.0) / ((l - m - 1.0) * (l + m + 2.0))
            }),
            What::Radial1 => length(top, tb, |l| e(l) * (1.0 + 7.0 / (3.0 * l + 1.0))),
            // (its other bound only makes it shorter)
            What::Radial2 => {
                let x = x.clamp(1.1, if oblate { ANCHOR_OBL } else { ANCHOR_PRO });
                length(top, tb, |l| {
                    let any = c / q(l + 2.0).sqrt() + 2.0 / x * ((l + 2.0) * (l + 3.0) / q(l + 2.0)).max(1.0).sqrt();
                    half(l) * any * any * (1.0 + 6.0 / (3.0 * l + 1.0))
                })
            }
        });
        let (rows0, rows) = (l0 / 2.0 + 4.0, l / 2.0 + 4.0);
        // the list of Bessel functions, for the first kind beside one of their ratios
        let bessel = l + 4.0;
        let bessels = match what {
            What::Radial1 => 2.0 * bessel,
            What::Radial2 => bessel,
            _ => 0.0,
        };
        let terms = if !near {
            0.0
        } else if oblate {
            taylor(n, c, tb)
        } else {
            logarithmic(n, c, tb)
        };
        // a number with its heap: a whole mantissa is kept with room for a quarter more
        let one = match i {
            0 => size_of::<Fix<3>>() as f64,
            1 => size_of::<Fix<6>>() as f64,
            2 => size_of::<Fix<12>>() as f64,
            3 => size_of::<Fix<24>>() as f64,
            4 => size_of::<Fix<48>>() as f64,
            _ => size_of::<Big>() as f64 + bits(i) as f64 / 8.0 * 1.25 + 64.0,
        };
        // A row has four numbers. Together there are at most: the rows and coefficients of the characteristic value and the
        // rows they move to; or all rows, the old and the new coefficients and the pivots (in two lists while they are
        // made); or the rows, the coefficients and the Bessel functions; or, instead of these, two series: they grow by
        // doubling, so one is there three times at a move, the other twice.
        let lists = (5.0 * rows0 + 4.0 * rows).max(6.0 * rows + rows0).max(5.0 * rows + bessels).max(5.0 * rows + 5.0 * terms);
        // (the oblate series have a radius of 16 bytes beside each term)
        let all_here = (lists + 200.0) * one + if near && oblate { 80.0 * terms } else { 0.0 };
        all += all_here + 24.0 * (top / 2.0 + 20.0);
        largest = largest.max(one * (4.0 * rows).max(if bessels > 0.0 { bessel } else { 0.0 }).max(2.0 * terms));
    }
    // (what the allocator loses between lists of different lengths)
    Need { all: 1.25 * all + 8192.0, largest }
}

/// The terms of the prolate series about x = 1 (`series_prolate`).
fn logarithmic(n: f64, c: f64, tb: f64) -> f64 {
    let g = c * c;
    let (la, ca) = (n * (n + 1.0) + g + 1.0, 4.0 * g);
    let d = (la / 1.5 + ca * (5.0 / 3.0) / 2.25) / (0.9 - 2.0 / 3.0 - 1e-6) + 16.0;
    let k = (n / 2.0 + (n * n / 4.0 + d).sqrt()).max(n + 8.0) + 2.0;
    // from there on a term is at most 1.5 * 0.375 of the one before
    k + tb / 0.83 + 64.0
}

/// The terms of the oblate series about x = 0.8 (`taylor_oblate`).
fn taylor(n: f64, c: f64, tb: f64) -> f64 {
    let (a, h, t) = (0.8f64, 0.8, 1.0 / 1.64f64.sqrt());
    let shift = 2.0 * n * (n + 1.0) + 1.64 * c * c + 3.0;
    let shrink = |k: f64| {
        let den = (k + 1.0) * (k + 2.0);
        let w = [2.0 * a * (n + 1.0) / (k + 2.0), (2.0 * (n + 1.0) * k + shift) / den, 2.0 * a * c * c / den, c * c / den];
        h * t * (1.0 + w[0] + w[1] / t + w[2] / (t * t) + w[3] / (t * t * t)) * (1.0 + 1e-8)
    };
    let mut k = first(8.0, |k| shrink(k) < 0.9);
    let mut got = 0.0;
    while got < tb + 24.0 {
        got -= shrink(k).log2();
        k += 1.0;
    }
    k + 8.0
}
