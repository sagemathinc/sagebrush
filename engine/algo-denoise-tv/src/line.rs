//! One dimension. The minimiser is the slope of the shortest string through a tube around the running sums R of the samples:
//! |s_k - R_k| <= l_k, s_0 = 0, s_n = R_n. All comparisons are of integers.
use crate::scale::{finite, moved, quotient, whole, Span, Step};
use crate::{admit, room, Cancel, Clock, Error};

#[derive(Clone, Copy, Debug)]
pub enum Penalty<'a> {
    /// The same l for every pair of neighbours.
    Same(f64),
    /// l[k] for the pair k, k+1; one fewer than samples.
    Each(&'a [f64]),
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Method {
    /// Taut string: time O(n).
    String,
    /// Condat's forward scans: nothing stored but the answer, O(n^2) at worst.
    Condat,
}

/// The samples up to (not including) `end` that no earlier piece holds have the value num / length * 2^exponent.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Piece {
    pub end: usize,
    pub num: i128,
}

/// The minimiser: pieces from left to right; neighbouring pieces have different values.
#[derive(Clone, Debug, PartialEq)]
pub struct Line {
    pub pieces: Vec<Piece>,
    pub exponent: i32,
    /// The minimiser for the data as given differs from this one by at most this much in every sample; 0 when nothing was rounded.
    pub moved: f64,
}

impl Line {
    /// Each value correctly rounded: one word for each sample, within the limit.
    pub fn values(&self, max_words: usize, cancel: Cancel) -> Result<Vec<f64>, Error> {
        let n = self.pieces.last().map_or(0, |p| p.end) as u128;
        admit(n, n, max_words)?;
        let mut clock = Clock::new(cancel);
        let mut x = room(n)?;
        for p in &self.pieces {
            // pieces put together by hand can be out of order; then some are skipped
            let end = p.end.min(n as usize);
            let v = quotient(p.num, end.saturating_sub(x.len()) as u64, self.exponent);
            while x.len() < end {
                clock.tick()?;
                x.push(v);
            }
        }
        Ok(x)
    }
}

/// The most 64-bit words `line` takes for n samples, its answer included.
pub fn line_words(n: u64, method: Method) -> u128 {
    let n = n as u128;
    // pieces 4; running sums 2, two chains of 32-bit places
    match method {
        Method::String => 4 * n + 2 * (n + 1) + 2 * n.div_ceil(2),
        Method::Condat => 4 * n,
    }
}

/// Penalty of the edge between the samples k-1 and k (counted from 0), 0 at both ends.
struct Half<'a> {
    penalty: Penalty<'a>,
    same: i128,
    e: i32,
    n: usize,
}
impl Half<'_> {
    #[inline(always)]
    fn at(&self, k: usize) -> i128 {
        if k == 0 || k == self.n {
            return 0;
        }
        match self.penalty {
            Penalty::Same(_) => self.same,
            Penalty::Each(l) => l.get(k - 1).and_then(|x| whole(*x, self.e)).map_or(0, |v| v.0),
        }
    }
}

/// 2 (max |R| + max l) n < 2^127: then no comparison below overflows. Returns how far samples and penalties moved.
fn fits(y: &[f64], l: &[f64], e: i32, clock: &mut Clock) -> Result<Option<(f64, f64)>, Error> {
    let (mut r, mut top, mut most, mut dy, mut dl) = (0i128, 0u128, 0i128, 0f64, 0f64);
    for x in y {
        clock.tick()?;
        let Some((m, d)) = whole(*x, e) else { return Ok(None) };
        let Some(next) = r.checked_add(m) else { return Ok(None) };
        (r, dy) = (next, dy.max(d));
        top = top.max(r.unsigned_abs());
    }
    for x in l {
        clock.tick()?;
        let Some((m, d)) = whole(*x, e) else { return Ok(None) };
        (most, dl) = (most.max(m), dl.max(d));
    }
    let all = top.checked_add(most as u128).and_then(|s| s.checked_mul(2 * y.len() as u128));
    Ok(all.filter(|s| *s < 1 << 127).map(|_| (dy, dl)))
}

/// Exponent and movements for `step`.
pub(crate) fn exponent(y: &[f64], l: &[f64], step: Step, clock: &mut Clock) -> Result<(i32, f64, f64), Error> {
    let mut span = Span::NONE;
    for x in y.iter().chain(l) {
        clock.tick()?;
        span.see(*x);
    }
    // 2 (n 2^h + 2^h) n <= 2^(h + 2 + 2 log n) for |y|, l < 2^h
    let log = usize::BITS - y.len().leading_zeros();
    let e = span.exponent(step, 2 * log as i32 + 2, |e| Ok(fits(y, l, e, clock)?.is_some()))?;
    let (dy, dl) = fits(y, l, e, clock)?.ok_or(Error::Range)?;
    Ok((e, dy, dl))
}

/// The minimiser of 1/2 sum (y_k - x_k)^2 + sum l_k |x_{k+1} - x_k|.
pub fn line(y: &[f64], penalty: Penalty, method: Method, step: Step, max_words: usize, cancel: Cancel) -> Result<Line, Error> {
    let n = y.len();
    admit(n as u128, line_words(n as u64, method), max_words)?;
    let mut clock = Clock::new(cancel);
    let one;
    let l = match penalty {
        Penalty::Same(v) => {
            one = [v];
            &one[..]
        }
        Penalty::Each(l) if l.len() == n.saturating_sub(1) => l,
        _ => return Err(Error::Shape),
    };
    finite(y, false, &mut clock)?;
    finite(l, true, &mut clock)?;
    // with one sample there is no pair, so the penalty is not used
    let l = if n < 2 { &[] } else { l };
    let (e, dy, dl) = exponent(y, l, step, &mut clock)?;
    let same = l.first().and_then(|x| whole(*x, e)).map_or(0, |v| v.0);
    let half = Half { penalty, same, e, n };
    let mut pieces = room(n as u128)?;
    match method {
        Method::String => string(y, &half, &mut pieces, &mut clock)?,
        Method::Condat => condat(y, &half, &mut pieces, &mut clock)?,
    }
    Ok(Line { pieces, exponent: e, moved: moved(dy, dl, 2) })
}

/// A chain of corners, first to last; corners leave at both ends and enter at the last.
struct Chain {
    at: Vec<u32>,
    first: usize,
}
impl Chain {
    fn head(&self) -> usize {
        self.at.get(self.first).map_or(0, |k| *k as usize)
    }
}

fn string(y: &[f64], half: &Half, pieces: &mut Vec<Piece>, clock: &mut Clock) -> Result<(), Error> {
    let n = y.len();
    let mut r = room::<i128>(n as u128 + 1)?;
    r.push(0);
    let mut sum = 0;
    for x in y {
        clock.tick()?;
        sum += whole(*x, half.e).map_or(0, |v| v.0);
        r.push(sum);
    }
    let low = |k: usize| r[k] - half.at(k);
    let high = |k: usize| r[k] + half.at(k);
    // from the anchor (a, s): the least concave chain above the lower wall, and the greatest convex chain below the upper wall
    let mut below = Chain { at: room(n as u128)?, first: 0 };
    let mut above = Chain { at: room(n as u128)?, first: 0 };
    let (mut a, mut s) = (0usize, 0i128);
    let rise = |k: usize, h: i128, a: usize, s: i128| (h - s, (k - a) as i128);
    for k in 1..=n {
        for (chain, sign) in [(&mut below, 1), (&mut above, -1)] {
            let wall = |k: usize| if sign == 1 { low(k) } else { high(k) };
            let new = wall(k);
            while chain.at.len() > chain.first {
                clock.tick()?;
                let b = chain.at[chain.at.len() - 1] as usize;
                let (p, hp) = if chain.at.len() - chain.first > 1 {
                    let p = chain.at[chain.at.len() - 2] as usize;
                    (p, wall(p))
                } else {
                    (a, s)
                };
                let hb = wall(b);
                let (u, v) = (rise(b, hb, p, hp), rise(k, new, b, hb));
                // a corner stays only where the lower chain turns down, the upper chain up
                if sign * u.0 * v.1 > sign * v.0 * u.1 {
                    break;
                }
                chain.at.pop();
            }
            if chain.at.len() == chain.first {
                chain.at.clear();
                chain.first = 0;
            }
            chain.at.push(k as u32);
        }
        // crossed: the string bends at the first corner of the chain that has one before k
        loop {
            clock.tick()?;
            let (i, j) = (below.head(), above.head());
            let (u, v) = (rise(i, low(i), a, s), rise(j, high(j), a, s));
            if u.0 * v.1 <= v.0 * u.1 {
                break;
            }
            let (corner, height) = if j < i { (j, high(j)) } else { (i, low(i)) };
            pieces.push(Piece { end: corner, num: height - s });
            (a, s) = (corner, height);
            if j < i { above.first += 1 } else { below.first += 1 }
        }
    }
    if n > 0 {
        pieces.push(Piece { end: n, num: r[n] - s });
    }
    Ok(())
}

fn condat(y: &[f64], half: &Half, pieces: &mut Vec<Piece>, clock: &mut Clock) -> Result<(), Error> {
    let n = y.len();
    // a: samples before the current piece; u: the dual value there, R - s
    let (mut a, mut u) = (0usize, 0i128);
    while a < n {
        // the value v of the piece is between min.1 / (min.0 - a) and max.1 / (max.0 - a): Condat's v_min with k-, v_max with k+
        let (mut min, mut max) = ((0usize, 0i128), (0usize, 0i128));
        let (mut t, mut k) = (u, a);
        loop {
            clock.tick()?;
            t += whole(y[k], half.e).map_or(0, |v| v.0);
            k += 1;
            let (h, size) = (half.at(k), (k - a) as i128);
            let (lo, hi) = (t - h, t + h);
            if min.0 > 0 && hi * ((min.0 - a) as i128) < min.1 * size {
                pieces.push(Piece { end: min.0, num: min.1 });
                (a, u) = (min.0, half.at(min.0));
                break;
            }
            if max.0 > 0 && lo * ((max.0 - a) as i128) > max.1 * size {
                pieces.push(Piece { end: max.0, num: max.1 });
                (a, u) = (max.0, -half.at(max.0));
                break;
            }
            if k == n {
                pieces.push(Piece { end: n, num: t });
                return Ok(());
            }
            if min.0 == 0 || lo * ((min.0 - a) as i128) >= min.1 * size {
                min = (k, lo);
            }
            if max.0 == 0 || hi * ((max.0 - a) as i128) <= max.1 * size {
                max = (k, hi);
            }
        }
    }
    Ok(())
}
