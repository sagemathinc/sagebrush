//! From the three kinds of input to integers over one denominator, and the window's normal form.

use crate::cell::{Scale, Win};
use crate::geo::{Geo, Ints};
use crate::num::{abs_big, ldexp, round_ratio, sgn_big, split};
use crate::poll::{units, Poll};
use crate::{Error, Window};
use sagebrush_bigint::{gcd, BigInt, BigRational};
use std::cell::Cell;
use std::cmp::Ordering;

pub(crate) struct Problem {
    pub geo: Geo,
    pub win: Win,
    pub scale: Scale,
    /// the real number is integer 2^e / den
    pub den: BigInt,
    /// the caller's number of each site
    pub order: Vec<u32>,
}

/// The numbers of points and triangles are u32: with n <= 2^30 sites there are at most 2n - 2 triangles and, during one
/// insertion, n more, and with as many window vertices fewer than 2^31 + 1 points.
const MAX_POINTS: usize = 1 << 30;

fn counts(sites: usize, window: usize) -> Result<(), Error> {
    if sites > MAX_POINTS {
        return Err(Error::TooLarge("the number of sites"));
    }
    if window > MAX_POINTS {
        return Err(Error::TooLarge("the window"));
    }
    Ok(())
}

fn sizes<T>(sites: usize, weights: Option<usize>, w: &Window<T>) -> Result<(), Error> {
    if weights.is_some_and(|m| m != sites) {
        return Err(Error::LengthMismatch);
    }
    counts(sites, if let Window::Polygon(p) = w { p.len() } else { 4 })
}

/// The window's vertices.  Whether a box is flat or inverted is for `finish` to say, from the integers: `<` on `BigRational`
/// recurses once per common term of the two continued fractions and can overflow the stack.
fn corners<T: Clone>(w: &Window<T>) -> Vec<[T; 2]> {
    match w {
        Window::Box { min: [x0, y0], max: [x1, y1] } => {
            let p = |x: &T, y: &T| [x.clone(), y.clone()];
            vec![p(x0, y0), p(x1, y0), p(x1, y1), p(x0, y1)]
        }
        Window::Polygon(v) => v.clone(),
    }
}

/// Map all items, each charged with `cost` units.
fn map<A, B>(it: impl IntoIterator<Item = A>, cost: u64, poll: &mut Poll, f: impl Fn(A) -> B) -> Result<Vec<B>, Error> {
    let it = it.into_iter();
    let mut out = Vec::with_capacity(it.size_hint().0);
    for a in it {
        poll.spend(cost)?;
        out.push(f(a));
    }
    Ok(out)
}

pub(crate) fn from_f64(sites: &[[f64; 2]], weights: Option<&[f64]>, window: &Window<f64>, poll: &mut Poll) -> Result<Problem, Error> {
    sizes(sites.len(), weights.map(|w| w.len()), window)?;
    let finite = |p: &[f64; 2]| p[0].is_finite() && p[1].is_finite();
    let win_ok = match window {
        Window::Box { min, max } => finite(min) && finite(max),
        Window::Polygon(v) => v.iter().all(finite),
    };
    if !win_ok || !sites.iter().all(finite) || !weights.unwrap_or(&[]).iter().all(|w| w.is_finite()) {
        return Err(Error::NotFinite);
    }
    let win = corners(window);
    let mut x = map(sites.iter().chain(&win), 1, poll, |p| p[0] + 0.0)?;
    let mut y = map(sites.iter().chain(&win), 1, poll, |p| p[1] + 0.0)?;
    let mut w: Vec<f64> = match weights {
        Some(w) => map(w, 1, poll, |t| t + 0.0)?,
        None => vec![0.0; sites.len()],
    };
    w.resize(x.len(), 0.0);

    // the common exponent, and the bits above it
    let low = |v: &f64| {
        let (m, e) = split(*v);
        e + m.trailing_zeros() as i64
    };
    let high = |v: &f64| {
        let (m, e) = split(*v);
        e + 64 - m.leading_zeros() as i64
    };
    let nz = |v: &&f64| **v != 0.0;
    let mut e = i64::MAX;
    let (mut hc, mut hw) = (i64::MIN, i64::MIN);
    for v in x.iter().chain(&y).filter(nz) {
        poll.spend(1)?;
        e = e.min(low(v));
        hc = hc.max(high(v));
    }
    for v in w.iter().filter(nz) {
        poll.spend(1)?;
        e = e.min(low(v).div_euclid(2));
        hw = hw.max(high(v));
    }
    if hc == i64::MIN {
        return Err(Error::BadWindow); // all coordinates are zero
    }
    let small = hc - e <= 60 && (hw == i64::MIN || hw - 2 * e <= 120);
    let ints = if small {
        let int = |v: &f64, e: i64| -> i128 {
            let (m, f) = split(*v);
            if m == 0 {
                return 0;
            }
            let tz = m.trailing_zeros();
            let a = ((m >> tz) as i128) << (f + tz as i64 - e);
            if *v < 0.0 {
                -a
            } else {
                a
            }
        };
        Ints::Small {
            x: map(&x, 1, poll, |v| int(v, e) as i64)?,
            y: map(&y, 1, poll, |v| int(v, e) as i64)?,
            w: map(&w, 1, poll, |v| int(v, 2 * e))?,
        }
    } else {
        let int = |v: &f64, e: i64| -> BigInt {
            let (m, f) = split(*v);
            if m == 0 {
                return BigInt::from(0);
            }
            let tz = m.trailing_zeros();
            let a = BigInt::from(m >> tz) << (f + tz as i64 - e) as usize;
            if *v < 0.0 {
                -a
            } else {
                a
            }
        };
        Ints::Big {
            x: map(&x, 2, poll, |v| int(v, e))?,
            y: map(&y, 2, poll, |v| int(v, e))?,
            w: map(&w, 2, poll, |v| int(v, 2 * e))?,
        }
    };
    // The approximations are scaled only when the window is far from 1, and then without loss; numbers so far from the
    // window's that this fails (or overflows, below) are left to the exact signs.  Else all are scaled to at most 1.
    let top_win = win.iter().flatten().filter(|v| **v != 0.0).map(|v| high(v)).max().unwrap_or(0);
    let top = hc.max(if hw == i64::MIN { i64::MIN } else { (hw + 1).div_euclid(2) });
    let scaled = |k: i64, poll: &mut Poll| -> Result<_, Error> {
        let lossless = Cell::new(true);
        let mut f = |v: &[f64], k: i64| -> Result<Vec<f64>, Error> {
            let g = |t: &f64| {
                let s = ldexp(*t, k);
                lossless.set(lossless.get() && ldexp(s, -k) == *t);
                s
            };
            map(v, 1, poll, g)
        };
        let r = (f(&x, k)?, f(&y, k)?, f(&w, 2 * k)?);
        Ok((r, lossless.get()))
    };
    let mut k = 0;
    let mut exact = true;
    if !(-60..=140).contains(&top_win) {
        k = -top_win;
        let (mut r, mut ok) = scaled(k, poll)?;
        if !ok {
            k = -top;
            (r, ok) = scaled(k, poll)?;
        }
        (x, y, w) = r;
        exact = ok;
    }
    let n = sites.len();
    let max = x[n..].iter().chain(&y[n..]).fold(0.0, |m: f64, v| m.max(v.abs()));
    let geo = Geo::new(x, y, w, exact, ints);
    finish(geo, sites.len(), matches!(window, Window::Box { .. }), Scale { e, k, max, bits: top_win - e }, BigInt::from(1), poll)
}

pub(crate) fn from_i64(sites: &[[i64; 2]], weights: Option<&[i64]>, window: &Window<i64>, poll: &mut Poll) -> Result<Problem, Error> {
    sizes(sites.len(), weights.map(|w| w.len()), window)?;
    let win = corners(window);
    let mut col = |t: usize| map(sites.iter().chain(&win), 1, poll, |p| p[t]);
    let (x, y) = (col(0)?, col(1)?);
    let mut w: Vec<i64> = weights.map_or_else(|| vec![0; sites.len()], |w| w.to_vec());
    w.resize(x.len(), 0);
    let max = x.iter().chain(&y).map(|v| v.unsigned_abs()).max().unwrap_or(0);
    let fits = |v: &i64| v.unsigned_abs() <= 1 << 53;
    let exact = x.iter().chain(&y).chain(&w).all(fits);
    let mut f = |v: &[i64]| map(v, 1, poll, |t| *t as f64);
    let (fx, fy, fw) = (f(&x)?, f(&y)?, f(&w)?);
    let mut big = |v: &[i64]| map(v, 1, poll, |t| BigInt::from(*t));
    let ints = if max < 1 << 60 {
        Ints::Small { w: w.iter().map(|t| *t as i128).collect(), x, y }
    } else {
        Ints::Big { x: big(&x)?, y: big(&y)?, w: big(&w)? }
    };
    let geo = Geo::new(fx, fy, fw, exact, ints);
    finish(geo, sites.len(), matches!(window, Window::Box { .. }), Scale { e: 0, k: 0, max: 0.0, bits: 0 }, BigInt::from(1), poll)
}

pub(crate) fn from_rational(sites: &[[BigRational; 2]], weights: Option<&[BigRational]>, window: &Window<BigRational>, poll: &mut Poll) -> Result<Problem, Error> {
    sizes(sites.len(), weights.map(|w| w.len()), window)?;
    let win = corners(window);
    let zero = BigRational::from(BigInt::from(0));
    let empty: &[BigRational] = &[];
    let ws = weights.unwrap_or(empty);
    // one denominator S for the coordinates, S^2 for the weights
    let mut s = BigInt::from(1);
    for r in sites.iter().chain(&win).flatten().chain(ws) {
        let d = r.denom();
        if sgn_big(d) == 0 {
            return Err(Error::NotFinite);
        }
        poll.spend(1)?;
        poll.spend(units(s.bits()))?;
        if sgn_big(&(&s % d)) != 0 {
            poll.spend(units(s.bits()).saturating_mul(8))?;
            s = &s / &gcd(&s, d) * abs_big(d);
        }
    }
    let int = |r: &BigRational, s: &BigInt| r.numer() * &(s / r.denom());
    let s2 = &s * &s;
    let cost = units(s2.bits());
    let mut col = |t: usize| map(sites.iter().chain(&win), cost, poll, |p| int(&p[t], &s));
    let (x, y) = (col(0)?, col(1)?);
    let mut w = if weights.is_some() { map(ws, cost, poll, |r| int(r, &s2))? } else { vec![zero.numer().clone(); sites.len()] };
    w.resize(x.len(), zero.numer().clone());
    let hc = x.iter().chain(&y).map(|v| v.bits()).max().unwrap_or(0);
    let hw = w.iter().map(|v| v.bits()).max().unwrap_or(0);
    let top = hc.max(hw.div_ceil(2)) as i64;
    let k = if top <= 150 { 0 } else { -top };
    let one = BigInt::from(1);
    let mut f = |v: &[BigInt], k: i64| map(v, cost, poll, |t| round_ratio(t, &one, k));
    let (fx, fy, fw) = (f(&x, k)?, f(&y, k)?, f(&w, 2 * k)?);
    let exact = k == 0 && hc <= 53 && hw <= 53;
    let ints = if hc <= 60 && hw <= 120 {
        let i = |v: &BigInt| -> i128 {
            let d = v.to_u64_digits().1;
            let m = d.iter().take(2).rev().fold(0i128, |a, t| (a << 64) | *t as i128);
            if sgn_big(v) < 0 {
                -m
            } else {
                m
            }
        };
        Ints::Small { x: map(&x, 1, poll, |v| i(v) as i64)?, y: map(&y, 1, poll, |v| i(v) as i64)?, w: map(&w, 1, poll, i)? }
    } else {
        Ints::Big { x, y, w }
    };
    let geo = Geo::new(fx, fy, fw, exact, ints);
    finish(geo, sites.len(), matches!(window, Window::Box { .. }), Scale { e: 0, k, max: 0.0, bits: 0 }, s, poll)
}

/// Check the window (the points from n on) and bring it into normal form.
fn finish(mut geo: Geo, n: usize, is_box: bool, scale: Scale, den: BigInt, poll: &mut Poll) -> Result<Problem, Error> {
    let g = &geo;
    let m = g.x.len() - n;
    if m < 3 {
        return Err(Error::BadWindow);
    }
    let same = |i: usize, j: usize| g.cmp_x(i, j) == Ordering::Equal && g.cmp_y(i, j) == Ordering::Equal;
    // (point, input side that starts here); of a run of equal points the last one, where the side has a length
    let once = |v: Vec<(usize, usize)>, poll: &mut Poll| -> Result<Vec<(usize, usize)>, Error> {
        let k = v.len();
        let mut r = Vec::with_capacity(k);
        for t in 0..k {
            poll.tick(g)?;
            if !same(v[t].0, v[(t + 1) % k].0) {
                r.push(v[t]);
            }
        }
        Ok(r)
    };
    // a box runs from its least to its greatest corner (an inverted one is a rectangle too, but not what was meant)
    if is_box && !(g.cmp_x(n, n + 2).is_lt() && g.cmp_y(n, n + 2).is_lt()) {
        return Err(Error::BadWindow);
    }
    let v = once((0..m).map(|j| (n + j, j)).collect(), poll)?;
    let k = v.len();
    if k < 3 {
        return Err(Error::BadWindow);
    }
    let dir = |a: usize, b: usize| (g.cmp_x(b, a), g.cmp_y(b, a));
    let turn = |v: &[(usize, usize)], poll: &mut Poll| -> Result<Vec<i32>, Error> {
        let k = v.len();
        let mut r = Vec::with_capacity(k);
        for t in 0..k {
            r.push(g.orient(v[(t + k - 1) % k].0, v[t].0, v[(t + 1) % k].0));
            poll.tick(g)?;
        }
        Ok(r)
    };
    let turns = turn(&v, poll)?;
    let (left, right) = (turns.iter().any(|&t| t > 0), turns.iter().any(|&t| t < 0));
    if left == right {
        return Err(Error::BadWindow); // turns both ways, or no turn at all
    }
    let mut changes = 0;
    let up = |t: usize| {
        let (dx, dy) = dir(v[t % k].0, v[(t + 1) % k].0);
        dy == Ordering::Greater || (dy == Ordering::Equal && dx == Ordering::Greater)
    };
    for t in 0..k {
        poll.tick(g)?;
        let p = (t + k - 1) % k;
        if turns[t] == 0 && dir(v[p].0, v[t].0) != dir(v[t].0, v[(t + 1) % k].0) {
            return Err(Error::BadWindow); // back along the same line
        }
        changes += (up(p) != up(t)) as u32;
    }
    if changes != 2 {
        return Err(Error::BadWindow); // more than one revolution
    }
    // counterclockwise, without the straight vertices
    let v: Vec<(usize, usize)> = if left {
        (0..k).filter(|&t| turns[t] != 0).map(|t| v[t]).collect()
    } else {
        let r = once((0..m).rev().map(|j| (n + j, (j + m - 1) % m)).collect(), poll)?;
        let turns = turn(&r, poll)?;
        (0..r.len()).filter(|&t| turns[t] != 0).map(|t| r[t]).collect()
    };
    let mut label = vec![0; m];
    for &(p, side) in &v {
        label[p - n] = side;
    }
    let win = Win { pts: v.iter().map(|t| t.0 as u32).collect(), label, first: n };
    poll.spend(n as u64)?;
    let order = geo.renumber(n, poll)?;
    Ok(Problem { geo, win, scale, den, order })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_the_numbering_bounds_the_counts() {
        assert_eq!(counts(1 << 30, 1 << 30), Ok(()));
        assert_eq!(counts((1 << 30) + 1, usize::MAX), Err(Error::TooLarge("the number of sites")));
        assert_eq!(counts(0, (1 << 30) + 1), Err(Error::TooLarge("the window")));
    }
}
