//! The rules that choose the slope at each knot. SPEC.md, "Definitions" and "What is proved".
use crate::dd::Dw;
use crate::num::{ldexp, pow2, split, Num, Wide};
use crate::pp::{scale, Tail};
use crate::{poll, Cancel, Error, Samples, CHUNK};

/// The tolerance for Akima's undefined case m1 = m2, m3 = m4, relative to the four slopes.
pub const AKIMA_TIE: f64 = 1e-9;

#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Slopes {
    Pchip,
    /// `tie` in [0, 1): see `AKIMA_TIE`; 0 is the published rule on the computed slopes.
    Akima { tie: f64 },
    Makima,
    /// C2, not-a-knot.
    Spline,
    /// Keys' cubic convolution. If the knots are `equally_spaced`, secants are over the mean step.
    Convolution,
}

/// Are the steps h_i of increasing knots equal: |h_i - h_0| <= max(4 ulp(max |x|), 2^-30 h_0), ulp(v) the gap from |v| to the next larger
/// double, the steps computed in doubles? (Tested on x times a power of two that brings max |x| near 1.)
pub fn equally_spaced(x: &[f64]) -> bool {
    if x.len() < 3 {
        return true;
    }
    let big = x[0].abs().max(x[x.len() - 1].abs());
    let ulp = if big == f64::MAX { big - big.next_down() } else { big.next_up() - big };
    let f = pow2(-split(big).1.clamp(-1023, 1023));
    let h = |i: usize| x[i + 1] * f - x[i] * f;
    let first = h(0);
    let tol = (4.0 * (ulp * f)).max(pow2(-30) * first);
    (1..x.len() - 1).all(|i| (h(i) - first).abs() <= tol)
}
/// The mean step, for the convolution on equally spaced knots.
fn mean_step<T: Num>(x: &[f64], rule: Option<&Slopes>) -> Option<T> {
    let n = x.len();
    (rule == Some(&Slopes::Convolution) && equally_spaced(x)).then(|| (T::from(x[n - 1]) - T::from(x[0])) / T::from((n - 1) as f64))
}

/// Slopes d 2^e, column after column. e is empty if it is 0 throughout.
pub(crate) struct Found {
    pub(crate) d: Vec<f64>,
    pub(crate) e: Vec<i32>,
}

/// The slopes at the knots (sorted order), column after column. A NaN value makes the slopes that use it NaN.
/// `Overflow` if a slope isn't a double, or is so small that rounding it would change the curve; `Pp::interpolate` has no such limit.
pub fn slopes(s: &Samples, rule: &Slopes, cancel: Cancel) -> Result<Vec<f64>, Error> {
    let Found { mut d, e } = find(s, rule, cancel)?;
    let n = s.x.len();
    for (j, (d, &e)) in d.iter_mut().zip(&e).enumerate() {
        if j % CHUNK == CHUNK - 1 {
            poll(cancel)?;
        }
        let v = ldexp(*d, e);
        let (c, i) = (j / n, j % n);
        if v.is_infinite() {
            return Err(Error::Overflow(c, i));
        }
        if v.abs() < f64::MIN_POSITIVE && *d != 0.0 {
            // Half a unit of a subnormal, times the step, beside a unit of the change of y.
            let y = &s.y[c * n..][..n];
            for p in i.saturating_sub(1)..(i + 1).min(n - 1) {
                let moved = (s.x[p + 1] - s.x[p]) * pow2(-60) * pow2(-1015);
                let unit = ((y[p + 1] - y[p]).abs() * pow2(-53)).max(pow2(-1074));
                if moved > unit {
                    return Err(Error::Overflow(c, i));
                }
            }
        }
        *d = v;
    }
    Ok(d)
}

/// Steps, and values' differences, that need no separate exponent: 2^-200 to 2^200, or 0.
fn ordinary(v: f64) -> bool {
    v == 0.0 || (v.abs() >= pow2(-200) && v.abs() <= pow2(200))
}

/// The steps in one arithmetic, and the spline's elimination.
struct Grid<T> {
    h: Vec<T>,
    el: Vec<(T, T)>,
}
fn grid<T: Num>(x: &[f64], eliminated: bool, cancel: Cancel) -> Result<Grid<T>, Error> {
    let mut h = Vec::with_capacity(x.len() - 1);
    for (i, w) in x.windows(2).enumerate() {
        if i % CHUNK == CHUNK - 1 {
            poll(cancel)?;
        }
        h.push(T::from(w[1]) - T::from(w[0]));
    }
    let el = if eliminated { eliminate(&h, cancel)? } else { Vec::new() };
    Ok(Grid { h, el })
}

const PAIRS_FROM: f64 = 4.0;
const REFUSED_FROM: f64 = (1u64 << 40) as f64;

pub(crate) fn find(s: &Samples, rule: &Slopes, cancel: Cancel) -> Result<Found, Error> {
    poll(cancel)?;
    if let Slopes::Akima { tie } = *rule {
        if !(0.0..1.0).contains(&tie) {
            return Err(Error::Param);
        }
    }
    let x = &s.x[..];
    let n = x.len();
    if !(x[n - 1] - x[0]).is_finite() {
        return Err(Error::Overflow(0, n - 1));
    }
    let mut out = Found { d: Vec::with_capacity(s.y.len()), e: Vec::new() };
    if *rule != Slopes::Spline || n < 4 {
        return columns::<f64, Wide<f64>>(s, rule, false, out, cancel);
    }
    let h = |i: usize| x[i + 1] - x[i];
    let ratio = (h(0) / h(1)).max(h(n - 2) / h(n - 3));
    // (for 4 points the pairs are needed at any ratio over 4 too, and they cost nothing)
    if n > 4 && ratio > REFUSED_FROM {
        return Err(Error::Spacing);
    }
    out = if n == 4 || ratio > PAIRS_FROM {
        columns::<Dw, Wide<Dw>>(s, rule, n > 4, out, cancel)?
    } else {
        columns::<f64, Wide<f64>>(s, rule, true, out, cancel)?
    };
    Ok(out)
}

/// All columns: in the arithmetic P if the data are ordinary, else in W.
fn columns<P: Num, W: Num>(s: &Samples, rule: &Slopes, eliminated: bool, mut out: Found, cancel: Cancel) -> Result<Found, Error> {
    fn even<T: Num>(mut g: Grid<T>, x: &[f64], rule: &Slopes) -> Grid<T> {
        if let Some(m) = mean_step(x, Some(rule)) {
            g.h.fill(m);
        }
        g
    }
    let n = s.x.len();
    let plain = s.x.windows(2).all(|w| ordinary(w[1] - w[0]));
    let (mut gp, mut gw): (Option<Grid<P>>, Option<Grid<W>>) = (None, None);
    for (c, y) in s.y.chunks_exact(n).enumerate() {
        poll(cancel)?;
        if let Some(i) = y.iter().position(|v| v.is_infinite()) {
            return Err(Error::BadY(c, i));
        }
        let mut usual = plain;
        for (i, w) in y.windows(2).enumerate() {
            let d = w[1] - w[0];
            if d.is_infinite() {
                return Err(Error::Overflow(c, i));
            }
            usual &= ordinary(d) || d.is_nan();
        }
        if usual {
            if gp.is_none() {
                gp = Some(even(grid(&s.x, eliminated, cancel)?, &s.x, rule));
            }
            if let Some(g) = &gp {
                column(g, y, rule, &mut out, cancel)?;
            }
        } else {
            if gw.is_none() {
                gw = Some(even(grid(&s.x, eliminated, cancel)?, &s.x, rule));
            }
            if let Some(g) = &gw {
                column(g, y, rule, &mut out, cancel)?;
            }
        }
    }
    if !out.e.is_empty() {
        out.e.resize(out.d.len(), 0);
    }
    Ok(out)
}

fn column<T: Num>(g: &Grid<T>, y: &[f64], rule: &Slopes, out: &mut Found, cancel: Cancel) -> Result<(), Error> {
    let h = &g.h[..];
    let l = h.len();
    let half = T::from(0.5);
    let mut m = Vec::with_capacity(l);
    for (i, (w, &h)) in y.windows(2).zip(h).enumerate() {
        if i % CHUNK == CHUNK - 1 {
            poll(cancel)?;
        }
        m.push((T::from(w[1]) - T::from(w[0])).over(h));
    }
    let m = &m[..];
    let mut put = |v: T| {
        let (d, e) = v.parts();
        if e != 0 {
            // (the columns before this one, and this one so far, had none)
            out.e.resize(out.d.len(), 0);
            out.e.push(e);
        }
        out.d.push(d);
    };
    if l == 1 {
        put(m[0]);
        put(m[0]);
        return Ok(());
    }
    let ask = |i: usize| if i % CHUNK == CHUNK - 1 { poll(cancel) } else { Ok(()) };
    match *rule {
        Slopes::Pchip => {
            put(pchip_end(h[0], h[1], m[0], m[1]));
            for i in 0..l - 1 {
                ask(i)?;
                put(brodlie(h[i], h[i + 1], m[i], m[i + 1]));
            }
            put(pchip_end(h[l - 1], h[l - 2], m[l - 1], m[l - 2]));
        }
        Slopes::Akima { .. } | Slopes::Makima => {
            let tie = if let Slopes::Akima { tie } = *rule { Some(tie) } else { None };
            let two = T::from(2.0);
            let (a, z) = (two * m[0] - m[1], two * m[l - 1] - m[l - 2]);
            let (aa, zz) = (two * a - m[0], two * z - m[l - 1]);
            let mut w = [aa, aa, a, m[0]];
            for i in 0..=l {
                ask(i)?;
                let next = if i + 1 < l { m[i + 1] } else if i + 1 == l { z } else { zz };
                w = [w[1], w[2], w[3], next];
                put(weighted(w, tie));
            }
        }
        Slopes::Convolution => {
            put(m[0] + half * (m[0] - m[1]));
            for (i, w) in m.windows(2).enumerate() {
                ask(i)?;
                put(half * (w[0] + w[1]));
            }
            put(m[l - 1] + half * (m[l - 1] - m[l - 2]));
        }
        Slopes::Spline if l == 2 => {
            let (a, b) = (h[0] / (h[0] + h[1]), h[1] / (h[0] + h[1]));
            put(m[0] + a * (m[0] - m[1]));
            put(b * m[0] + a * m[1]);
            put(m[1] + b * (m[1] - m[0]));
        }
        Slopes::Spline if l == 3 => cubic(h, m).into_iter().for_each(put),
        Slopes::Spline => {
            for v in spline(h, m, &g.el, None, cancel)? {
                put(v);
            }
        }
    }
    Ok(())
}

/// Same sign, neither 0.
fn same<T: Num>(a: T, b: T) -> bool {
    let (a, b) = (a.lead(), b.lead());
    (a > 0.0 && b > 0.0) || (a < 0.0 && b < 0.0)
}
fn either_nan<T: Num>(a: T, b: T) -> bool {
    a.lead().is_nan() || b.lead().is_nan()
}

/// Interior slope between secants ml (width hl) and mr (width hr).
#[inline]
fn brodlie<T: Num>(hl: T, hr: T, ml: T, mr: T) -> T {
    if either_nan(ml, mr) {
        return T::from(f64::NAN);
    }
    if !same(ml, mr) {
        return T::from(0.0);
    }
    let (one, three) = (T::from(1.0), T::from(3.0));
    let t = hl + hr;
    let (wl, wr) = (one + hr / t, one + hl / t);
    // (the smaller slope in front, the ratio of the two in [0, 1]: nothing overflows; 3/den <= 3)
    if mr.abs().less(ml.abs()) { mr * (three / (wl * (mr / ml) + wr)) } else { ml * (three / (wl + wr * (ml / mr))) }
}

/// End slope: h0, m0 of the end piece, h1, m1 of the next one.
fn pchip_end<T: Num>(h0: T, h1: T, m0: T, m1: T) -> T {
    if either_nan(m0, m1) {
        return T::from(f64::NAN);
    }
    let three = T::from(3.0);
    let d = m0 + (h0 / (h0 + h1)) * (m0 - m1);
    if !same(d, m0) {
        T::from(0.0)
    } else if !same(m0, m1) && (three * m0).abs().less(d.abs()) {
        three * m0
    } else {
        d
    }
}

/// Akima (with a tie tolerance) or makima (None).
#[inline]
fn weighted<T: Num>(m: [T; 4], tie: Option<f64>) -> T {
    let (mut w1, mut w2) = ((m[3] - m[2]).abs(), (m[1] - m[0]).abs());
    let half = T::from(0.5);
    if tie.is_none() {
        w1 = w1 + half * (m[3] + m[2]).abs();
        w2 = w2 + half * (m[1] + m[0]).abs();
    }
    let w = w1 + w2;
    match tie {
        None if w.lead() == 0.0 => return T::from(0.0),
        Some(t) => {
            let big = m.iter().fold(T::from(0.0), |a, b| if a.less(b.abs()) { b.abs() } else { a });
            if !w.lead().is_nan() && !(T::from(t) * big).less(w) {
                return half * (m[1] + m[2]);
            }
        }
        _ => {}
    }
    // (from the heavier side, so that a zero weight gives the other slope exactly)
    if w1.less(w2) { m[2] + (w1 / w) * (m[1] - m[2]) } else { m[1] + (w2 / w) * (m[2] - m[1]) }
}

/// The slopes of the cubic through 4 points, in forms whose terms aren't larger than the data's own influence. SPEC.md, proof 8.
fn cubic<T: Num>(h: &[T], m: &[T]) -> [T; 4] {
    let (l, k, r) = (h[0], h[1], h[2]);
    let (lk, kr) = (l + k, k + r);
    let all = lk + r;
    let a = (m[1] - m[0]).over(lk);
    let b = (m[2] - m[1]).over(kr);
    // (an inner slope from the secant of the shorter of its two pieces)
    [
        m[0] - l * (a - (b - a) * lk.over(all)),
        if l.less(k) { m[0] + l * (a * (all + k) - b * k).over(all) } else { m[1] - k * (a * kr + b * l).over(all) },
        if r.less(k) { m[2] - r * (b * (all + k) - a * k).over(all) } else { m[1] + k * (a * r + b * lk).over(all) },
        m[2] + r * (b + (b - a) * kr.over(all)),
    ]
}

/// d 2^e.
fn raised<T: Num>(d: f64, mut e: i32) -> T {
    let mut v = T::from(d);
    while e != 0 {
        let k = e.clamp(-1000, 1000);
        v = v * T::from(pow2(k));
        e -= k;
    }
    v
}

/// v, or 0 if it is no more than the rounding errors of terms of this size.
fn snap<T: Num>(v: T, terms: T) -> T {
    if (T::from(pow2(96)) * v.abs()).less(terms) { T::from(0.0) } else { v }
}

/// The polynomial of an end piece in powers of the distance from the end: c1, c2, c3, and the number of the step whose size they are for.
/// h and m go inwards from the end; `d`: the slopes as the curve has them (at the first two points, and the last but one). SPEC.md, "Outside".
fn end_cubic<T: Num>(g: &Grid<T>, m: &[T], mean: Option<T>, rule: Option<&Slopes>, d: [T; 3], whole: bool, cancel: Cancel) -> Result<([T; 3], usize), Error> {
    let h = &g.h[..];
    let (zero, two, three) = (T::from(0.0), T::from(2.0), T::from(3.0));
    let longer = |i: usize, j: usize| if h[i].less(h[j]) { j } else { i };
    if m.len() == 1 && rule.is_some() {
        return Ok(([m[0], zero, zero], 0));
    }
    // the size of the terms of a (or b), and that divided difference
    let second = |i: usize| {
        let w = h[i] + h[i + 1];
        let t = (m[i].abs() + m[i + 1].abs()) / w;
        (snap((m[i + 1] - m[i]) / w, t), t)
    };
    // (from the piece i and the slopes at its ends)
    let from = |i: usize, u: T, v: T| {
        let (m, h) = (m[i], h[i]);
        let t = two * (u.abs() + v.abs() + m.abs());
        (snap(three * m - two * u - v, t) / h, snap(u + v - two * m, t) / h / h, t / h)
    };
    let (mut u, mut v) = (d[0], d[1]);
    match rule {
        Some(Slopes::Spline) if m.len() == 2 => {
            let (a, _) = second(0);
            return Ok(([m[0] - a * h[0], a, zero], longer(0, 1)));
        }
        Some(Slopes::Spline) if m.len() == 3 => {
            let ((a, ta), (b, tb)) = (second(0), second(1));
            let hh = h[0] + h[1];
            let all = hh + h[2];
            let c = snap((b - a) / all, (ta + tb) / all);
            let c2 = snap(a - c * (h[0] + hh), ta + c.abs() * hh);
            return Ok(([m[0] - h[0] * (a - c * hh), c2, c], longer(longer(0, 1), 2)));
        }
        Some(Slopes::Spline) => {
            let z = spline(h, m, &g.el, if whole { None } else { Some(d[2]) }, cancel)?;
            if h[0].less(h[1]) {
                // (the first two pieces are one cubic: the longer one gives it with smaller errors)
                let (b, c, t) = from(1, z[1], z[2]);
                let by = three * c * h[0];
                return Ok(([z[0], snap(b - by, t + by.abs()), c], 1));
            }
            (u, v) = (z[0], z[1]);
        }
        None => {}
        Some(Slopes::Convolution) => {
            // (the end piece is a parabola: d_0 + d_1 = 2 m_0)
            let (a, b) = if let Some(s) = mean { (m[0] * h[0] / s, m[1] * h[1] / s) } else { (m[0], m[1]) };
            let u = a + T::from(0.5) * (a - b);
            return Ok(([u, snap(m[0] - u, two * (m[0].abs() + u.abs())) / h[0], zero], 0));
        }
        Some(local) => {
            let (a, b) = match *local {
                Slopes::Pchip => (pchip_end(h[0], h[1], m[0], m[1]), brodlie(h[0], h[1], m[0], m[1])),
                _ => {
                    let tie = if let Slopes::Akima { tie } = *local { Some(tie) } else { None };
                    let a = two * m[0] - m[1];
                    let next = if m.len() > 2 { m[2] } else { two * m[1] - m[0] };
                    (weighted([two * a - m[0], a, m[0], m[1]], tie), weighted([a, m[0], m[1], next], tie))
                }
            };
            // (the more exact slopes, unless a case of the rule was decided differently: the end piece has to go on as it is)
            let near = |p: T, q: T| (T::from(pow2(40)) * (p - q).abs()).less(m[0].abs() + m[1].abs());
            if near(a, u) {
                u = a;
            }
            if near(b, v) {
                v = b;
            }
        }
    }
    let (b, c, _) = from(0, u, v);
    Ok(([u, b, c], 0))
}

/// How many points from an end decide the spline there: an error of the slope at the last of them counts less than 2^-54.
const DEEP: usize = 58;

/// The polynomials that continue the curve on the left and on the right, one for each column. `rule`: None for given slopes d 2^e.
pub(crate) fn tails(s: &Samples, rule: Option<&Slopes>, d: &[f64], e: &[i32], cancel: Cancel) -> Result<([Tail; 2], Vec<f64>), Error> {
    let ((a, _), (b, slopes)) = (tail(s, rule, d, e, false, cancel)?, tail(s, rule, d, e, true, cancel)?);
    Ok(([a, b], slopes))
}
fn tail(s: &Samples, rule: Option<&Slopes>, d: &[f64], e: &[i32], right: bool, cancel: Cancel) -> Result<(Tail, Vec<f64>), Error> {
    let n = s.x.len();
    let w = n.min(if rule == Some(&Slopes::Spline) && n > 4 { DEEP } else { 4 });
    let at = |i: usize| if right { n - 1 - i } else { i };
    // (positive steps, true slopes: a mirrored table with the slopes' signs kept)
    let step = |i: usize| (s.x[at(i).max(at(i + 1))], s.x[at(i).min(at(i + 1))]);
    let plain = (0..w - 1).all(|i| ordinary(step(i).0 - step(i).1));
    let (mut gp, mut gw): (Option<Grid<Dw>>, Option<Grid<Wide<Dw>>>) = (None, None);
    let mut out = Tail { x: s.x[at(0)], sc: Vec::with_capacity(s.k), c: Vec::with_capacity(4 * s.k) };
    let mut slopes = Vec::with_capacity(s.k);
    fn one<T: Num>(g: &mut Option<Grid<T>>, steps: &[(f64, f64)], y: &[f64], right: bool, x: &[f64], mean: bool, rule: Option<&Slopes>, d: [(f64, i32); 3], whole: bool, cancel: Cancel) -> Result<([(f64, i32); 3], usize), Error> {
        if g.is_none() {
            let h: Vec<T> = steps.iter().map(|&(b, a)| T::from(b) - T::from(a)).collect();
            let el = if h.len() > 3 { eliminate(&h, cancel)? } else { Vec::new() };
            *g = Some(Grid { h, el });
        }
        let Some(g) = g else { return Err(Error::Param) };
        let m: Vec<T> = y.windows(2).zip(&g.h).map(|(w, &h)| { let v = T::from(w[1]) - T::from(w[0]); (if right { v.neg() } else { v }).over(h) }).collect();
        let (c, i) = end_cubic(g, &m, mean.then(|| (T::from(x[x.len() - 1]) - T::from(x[0])) / T::from((x.len() - 1) as f64)), rule, d.map(|(d, e)| raised(d, e)), whole, cancel)?;
        Ok((c.map(|c| c.parts()), i))
    }
    let mean = rule == Some(&Slopes::Convolution) && equally_spaced(&s.x);
    let steps: Vec<(f64, f64)> = (0..w - 1).map(step).collect();
    let mut y = vec![0.0; w];
    for (col, ys) in s.y.chunks_exact(n).enumerate() {
        if col % 256 == 0 {
            poll(cancel)?;
        }
        y.iter_mut().enumerate().for_each(|(i, v)| *v = ys[at(i)]);
        let given = |i: usize| { let j = col * n + at(i); (d[j], e.get(j).copied().unwrap_or(0)) };
        let ds = [given(0), given(1), given(w.saturating_sub(2))];
        let usual = plain && y.windows(2).all(|w| ordinary(w[1] - w[0]) || (w[1] - w[0]).is_nan()) && ds.iter().all(|d| d.1 == 0 && (ordinary(d.0) || d.0.is_nan()));
        let (c, i) = if usual { one(&mut gp, &steps, &y, right, &s.x, mean, rule, ds, w == n, cancel)? } else { one(&mut gw, &steps, &y, right, &s.x, mean, rule, ds, w == n, cancel)? };
        let sc = scale(steps[i].0 - steps[i].1);
        let by = split(1.0 / sc).1;
        let mut p = [ldexp(c[2].0, c[2].1 + 3 * by), ldexp(c[1].0, c[1].1 + 2 * by), ldexp(c[0].0, c[0].1 + by), y[0]];
        if right {
            p[1] = -p[1];
        }
        if p.iter().any(|v| v.is_infinite()) {
            return Err(Error::Overflow(col, at(0).min(at(1))));
        }
        if p.iter().any(|v| v.is_nan()) || y[1].is_nan() {
            p = [f64::NAN; 4];
        }
        out.sc.push(sc);
        out.c.extend(p);
        // (0 or infinite if it isn't a double; only the derivative at the last break uses it)
        slopes.push(ldexp(c[0].0, c[0].1));
    }
    Ok((out, slopes))
}

/// (P_i, r_i) for the rows i = 1..=n-3, entry i-1. SPEC.md, proof 6.
fn eliminate<T: Num>(h: &[T], cancel: Cancel) -> Result<Vec<(T, T)>, Error> {
    let (one, two) = (T::from(1.0), T::from(2.0));
    let t = h[0] + h[1];
    let mut v = Vec::with_capacity(h.len());
    let mut r = h[1] / t;
    v.push((t, r));
    for (i, w) in h[..h.len() - 1].windows(2).enumerate().skip(1) {
        if i % CHUNK == 0 {
            poll(cancel)?;
        }
        let a = w[0];
        let e = w[1] * (one + r);
        let p = two * a + e;
        r = (a + e) / p;
        v.push((p, r));
    }
    Ok(v)
}

/// The not-a-knot slopes. n = m.len()+1 >= 5. `far`: the last but one slope, if it is known: then the last point is not an end, and the last slope returned means nothing.
fn spline<T: Num>(h: &[T], m: &[T], el: &[(T, T)], far: Option<T>, cancel: Cancel) -> Result<Vec<T>, Error> {
    let l = m.len();
    let (one, two, three) = (T::from(1.0), T::from(2.0), T::from(3.0));
    // The first or last row's right-hand side over h1, for the end piece h0, m0 and its neighbour h1, m1.
    let end = |h0: T, h1: T, m0: T, m1: T| {
        let a = h0 / (h0 + h1);
        (two + a) * m0 + a * (h0 / h1) * m1
    };
    // The row beside it, less h1 times that one: without the terms that cancel.
    let beside = |h0: T, h1: T, m0: T, m1: T| {
        let b = h1 / (h0 + h1);
        h1 * (b * m0) + h0 * ((two + b) * m1)
    };
    let rhs = |i: usize| three * (h[i] * m[i - 1] + h[i - 1] * m[i]);
    let first = end(h[0], h[1], m[0], m[1]);
    // z[i]: row i's right-hand side after elimination, over the pivot; then the slope
    let mut z = Vec::with_capacity(l + 1);
    let mut last = beside(h[0], h[1], m[0], m[1]) / el[0].0;
    z.extend([first, last]);
    for i in 2..l - 1 {
        if i % CHUNK == 0 {
            poll(cancel)?;
        }
        last = (rhs(i) - h[i] * last) / el[i - 1].0;
        z.push(last);
    }
    // The other end alike: hb d_{l-2} + (ha + hb) d_{l-1} = beside(..), then d_l
    let (hb, ha) = (h[l - 1], h[l - 2]);
    let mut d = far.unwrap_or_else(|| (beside(hb, ha, m[l - 1], m[l - 2]) - hb * last) / (ha + hb * el[l - 3].1));
    z.push(d);
    z.push(end(hb, ha, m[l - 1], m[l - 2]) - (one + hb / ha) * d);
    for i in (1..l - 1).rev() {
        if i % CHUNK == 0 {
            poll(cancel)?;
        }
        d = z[i] - (h[i - 1] / el[i - 1].0) * d;
        z[i] = d;
    }
    z[0] = first - (one + h[0] / h[1]) * d;
    Ok(z)
}
