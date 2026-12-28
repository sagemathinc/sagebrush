//! Where a piecewise polynomial of degree at most 3 takes a given value.
use crate::num::{ldexp, pow2, split};
use crate::pp::{horner, horner_err};
use crate::{poll, Cancel, Error, Pp};

#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Root {
    /// The value is taken, with a change of sign or at a knot. Once for each knot; and always if the signs differ, though up to three roots may lie there.
    Point(f64),
    /// A critical point whose value can't be told from the level, with the same sign on both sides: a double root, or two or none very close.
    Touch(f64),
    /// The polynomial is the level on the whole interval.
    Interval(f64, f64),
    /// The level is crossed by a jump at this break.
    Jump(f64),
}

fn sign(v: f64) -> i32 {
    (v > 0.0) as i32 - (v < 0.0) as i32
}

/// The points in (lo, hi) where the derivative of the polynomial (degree <= 3) changes sign, increasing.
fn critical(c: &[f64], lo: f64, hi: f64) -> ([f64; 2], usize) {
    let mut out = [0.0; 2];
    let mut n = 0;
    let mut put = |v: f64| {
        if v > lo && v < hi && n < 2 {
            out[n] = v;
            n += 1;
        }
    };
    let d = c.len() - 1;
    let get = |p: usize| if p <= d { c[d - p] } else { 0.0 };
    // p' = 3 c3 s^2 + 2 c2 s + c1, divided by a power of two near its largest coefficient
    let (a, b, e) = (3.0 * (0.25 * get(3)), 0.25 * get(2), 0.25 * get(1));
    let big = a.abs().max(b.abs()).max(e.abs());
    if big > 0.0 {
        let (a, b, e) = (a / big, b / big, e / big);
        let disc = b * b - a * e;
        if a == 0.0 {
            put(-e / (2.0 * b));
        } else if disc > 0.0 {
            // a s^2 + 2 b s + e: each root in the form, Goldberg's (4) or (5), where b and the square root don't cancel
            let r = disc.sqrt();
            let (u, v) = if b >= 0.0 { (e / (-b - r), (-b - r) / a) } else { ((-b + r) / a, e / (-b + r)) };
            put(u.min(v));
            put(u.max(v));
        }
    }
    (out, n)
}

/// A key that increases with the double, one step per double.
fn key(v: f64) -> i64 {
    let b = v.to_bits() as i64;
    if b < 0 { i64::MIN - b } else { b }
}
fn unkey(k: i64) -> f64 {
    f64::from_bits(if k < 0 { i64::MIN - k } else { k } as u64)
}

/// p has sign sa at a (or just inside of it) and the other sign at b: the better of two neighbouring doubles between which it changes.
fn bisect(c: &[f64], a: f64, b: f64, sa: i32) -> f64 {
    let (mut u, mut v) = (key(a.max(f64::MIN)), key(b.min(f64::MAX)));
    while (v as i128) - (u as i128) > 1 {
        let m = ((u as i128 + v as i128) >> 1) as i64;
        match sign(horner(c, unkey(m))) {
            0 => return unkey(m),
            s if s == sa => u = m,
            _ => v = m,
        }
    }
    let (u, v) = (unkey(u), unkey(v));
    if horner(c, u).abs() <= horner(c, v).abs() { u } else { v }
}

/// The roots strictly inside (lo, hi), given the signs at the two ends. Between places with different signs there is a crossing, also where all
/// critical values between them count as 0.
fn strictly(c: &[f64], lo: f64, slo: i32, hi: f64, shi: i32, mut found: impl FnMut(f64, bool)) {
    let (crit, n) = critical(c, lo, hi);
    // the last place whose sign is known, and the first critical point after it whose value counts as 0
    let (mut at, mut s) = (lo, slo);
    let mut touch = None;
    for (j, &q) in crit[..n].iter().enumerate() {
        let v = horner(c, q);
        let e = horner_err(c, q);
        let sq = if v.abs() <= e && e.is_finite() { 0 } else { sign(v) };
        if sq == 0 {
            if s != 0 && touch.is_none() && !(j + 1 == n && shi == 0) {
                touch = Some(q);
            }
            continue;
        }
        if s * sq < 0 {
            found(bisect(c, at, q, s), false);
        } else if let Some(t) = touch {
            found(t, true);
        }
        (at, s, touch) = (q, sq, None);
    }
    if s * shi < 0 {
        found(bisect(c, at, hi, s), false);
    } else if let Some(t) = touch {
        found(t, true);
    }
}

/// c is 0 at s = 0, but for its last coefficient, and its other coefficients have rounding errors. Can't it be told from 0 all the way to z > 0?
/// Then a root at z is the one at 0 again. g: the length of the piece. SPEC.md, "Method", roots.
fn faint(c: &[f64], g: f64, z: f64) -> bool {
    let d = c.len() - 1;
    // the size of the terms at the other end, all of them sums of the same slopes
    let size = c[..d].iter().fold(0.0, |p, a| (p + a.abs()) * g);
    let small = |s: f64| {
        let (mut v, mut e) = (0.0, 0.0);
        for &a in &c[..d] {
            v = (v + a) * s;
            // (a slope that is 0 is meant to be 0)
            e = (e + (a != 0.0) as u8 as f64) * (s / g);
        }
        v.abs() <= 16.0 * f64::EPSILON * size * e
    };
    let (crit, n) = critical(c, 0.0, z);
    small(0.5 * z) && crit[..n].iter().all(|&q| small(q))
}

/// p in powers of z = g - s.
fn turned(c: &[f64], g: f64) -> Vec<f64> {
    let mut b = c.to_vec();
    let d = b.len() - 1;
    for end in (1..=d).rev() {
        for i in 1..=end {
            b[i] += b[i - 1] * g;
        }
    }
    b.iter().enumerate().map(|(i, &a)| if (d - i) % 2 == 1 { -a } else { a }).collect()
}

/// The roots beyond an end of the breaks, in increasing order. c: in s = (x-x0) sc; s = `edge`, with the sign `at_edge`, is the end.
/// The ray is searched in windows [2^(300k), 2^(300(k+1))], each in its own variable, so that no power of s leaves the range.
fn beyond(c: &[f64], x0: f64, sc: f64, edge: f64, at_edge: i32, right: bool, mut found: impl FnMut(f64, bool)) {
    const W: i32 = 300;
    let d = c.len() - 1;
    let side = if right { 1.0 } else { -1.0 };
    let unit = -split(sc).1;
    let end = side * pow2(W);
    // the polynomial in S = s 2^(-300k), its largest coefficient near 1
    let window = |k: i32| {
        let parts: Vec<(f64, i32)> = c.iter().enumerate().map(|(j, &a)| { let (m, e) = split(a); (m, e + W * k * (d - j) as i32) }).collect();
        let top = parts.iter().filter(|p| p.0 != 0.0).map(|p| p.1).max().unwrap_or(0);
        parts.iter().map(|&(m, e)| ldexp(m, e - top)).collect::<Vec<f64>>()
    };
    let mut all = Vec::new();
    let mut s = at_edge;
    for k in 0..8 {
        let p = window(k);
        let from = if k == 0 { edge } else { side };
        let to = sign(horner(&p, end));
        let put = |v: f64, touch: bool| {
            let off = ldexp(v, W * k + unit);
            let x = if off.is_finite() { x0 + off } else { 2.0 * (0.5 * x0 + ldexp(v, W * k + unit - 1)) };
            if x.is_finite() {
                all.push((x, touch));
            }
        };
        let mut put = put;
        if right { strictly(&p, from, s, end, to, &mut put) } else { strictly(&p, end, to, from, s, &mut put) }
        if to == 0 {
            put(end, false);
        }
        s = to;
    }
    all.sort_by(|a, b| a.0.total_cmp(&b.0));
    for (x, t) in all {
        found(x, t);
    }
}

impl Pp {
    /// Where column `col` equals v, in increasing order. `extrapolate`: also outside the breaks, the end pieces continued.
    /// `jumps`: report the breaks where the function jumps across v. Pieces that are NaN have no roots.
    /// If the value at a knot is v, a second root within a few units in the last place of that knot is not given apart from it, unless the curve comes `from_coefs`
    /// (SPEC.md, "Method": the curve stays within rounding of v between the two). That matters most with given slopes that are nearly 0 beside the knot.
    pub fn roots(&self, col: usize, v: f64, extrapolate: bool, jumps: bool, cancel: Cancel) -> Result<Vec<Root>, Error> {
        poll(cancel)?;
        if self.deg > 3 {
            return Err(Error::Degree);
        }
        if col >= self.k || !v.is_finite() {
            return Err(Error::Param);
        }
        let np = self.sc.len();
        let mut out: Vec<Root> = Vec::new();
        // Adds a root, unless the last one ends there.
        fn add(out: &mut Vec<Root>, r: Root) {
            let end = match out.last() {
                Some(&(Root::Point(x) | Root::Touch(x) | Root::Jump(x) | Root::Interval(_, x))) => x,
                None => f64::NEG_INFINITY,
            };
            match r {
                Root::Interval(a, b) => match out.last_mut() {
                    Some(Root::Interval(_, e)) if *e == a => *e = b,
                    Some(l) if end == a => *l = r,
                    _ => out.push(r),
                },
                Root::Point(x) | Root::Touch(x) | Root::Jump(x) => {
                    if x > end {
                        out.push(r)
                    }
                }
            }
        }
        let mut before: Option<i32> = None; // the sign at the end of the piece before
        for i in 0..np {
            if i % 1024 == 1023 {
                poll(cancel)?;
            }
            let (x0, x1, sc) = (self.x[i], self.x[i + 1], self.sc[i]);
            let end = self.right[col * np + i];
            let mut c = [0.0; 4];
            let c = &mut c[..self.deg + 1];
            c.copy_from_slice(self.piece(col, i));
            let start = c[self.deg];
            if c.iter().any(|a| a.is_nan()) || end.is_nan() {
                if start == v {
                    add(&mut out, Root::Point(x0));
                } else if end == v {
                    add(&mut out, Root::Point(x1));
                }
                before = None;
                continue;
            }
            let (s0, s1) = (sign_of(start, v), sign_of(end, v));
            level(c, v);
            let flat = c[..self.deg].iter().all(|&a| a == 0.0);
            if extrapolate && i == 0 {
                self.outer(0, col, v, s0, |r| add(&mut out, r));
            }
            if jumps && before.is_some_and(|b| b * s0 < 0) {
                add(&mut out, Root::Jump(x0));
            }
            if flat && s0 == 0 {
                add(&mut out, Root::Interval(x0, x1));
            } else {
                if s0 == 0 {
                    add(&mut out, Root::Point(x0));
                }
                let g = (x1 - x0) * sc;
                let back = if s1 == 0 && !self.exact { turned(c, g) } else { Vec::new() };
                strictly(c, 0.0, s0, g, s1, |s, t| {
                    // (a root at a knot is found there, and not again beside it)
                    let again = !self.exact && ((s0 == 0 && faint(c, g, s)) || (s1 == 0 && faint(&back, g, g - s)));
                    if !again {
                        add(&mut out, point((x0 + s / sc).clamp(x0, x1), t));
                    }
                });
                if s1 == 0 {
                    add(&mut out, Root::Point(x1));
                }
            }
            if extrapolate && i + 1 == np {
                self.outer(1, col, v, s1, |r| add(&mut out, r));
            }
            before = Some(s1);
        }
        Ok(out)
    }

    /// The roots beyond the breaks, on the left (0) or right (1), where the curve has the sign s relative to v at the end.
    fn outer(&self, side: usize, col: usize, v: f64, s: i32, mut found: impl FnMut(Root)) {
        let t = &self.tails[side];
        let (p, sc) = t.of(col);
        let end = self.x[side * self.sc.len()];
        let mut c = p.to_vec();
        level(&mut c, v);
        if c[..self.deg].iter().all(|&a| a == 0.0) {
            if s == 0 {
                found(if side == 0 { Root::Interval(f64::NEG_INFINITY, end) } else { Root::Interval(end, f64::INFINITY) });
            }
        } else {
            beyond(&c, t.x, sc, (end - t.x) * sc, s, side == 1, |x, touch| found(point(x, touch)));
        }
    }
}

fn point(x: f64, touch: bool) -> Root {
    if touch { Root::Touch(x) } else { Root::Point(x) }
}

/// p - v (halved, if a difference overflows).
fn level(c: &mut [f64], v: f64) {
    let d = c.len() - 1;
    if (c[d] - v).is_finite() {
        c[d] -= v;
    } else {
        c.iter_mut().for_each(|a| *a *= 0.5);
        c[d] -= 0.5 * v;
    }
}

fn sign_of(a: f64, v: f64) -> i32 {
    (a > v) as i32 - (a < v) as i32
}
