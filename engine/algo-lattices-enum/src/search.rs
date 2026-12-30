//! The search of SPEC.md, steps 1 to 4 and 7, over one kind of integers.

use crate::num::Num;
use crate::Fail;

/// The triangular form (step 1): minors d_0 = 1, ..., d_n, and b_ij for j >= i, b_ii = d_{i+1} (counted from 0 here).
pub struct Triangle<T> {
    pub n: usize,
    d: Vec<T>,
    b: Vec<T>,
}

impl<T: Num> Triangle<T> {
    /// None in the inner option: not positive definite.
    pub fn of(n: usize, gram: &[T]) -> Option<Option<Triangle<T>>> {
        let (mut m, mut d) = (gram.to_vec(), vec![T::small(1)]);
        for i in 0..n {
            let p = m[i * n + i].clone();
            if p.sign() <= 0 {
                return Some(None);
            }
            for j in i + 1..n {
                for k in j..n {
                    // (symmetric: the entry (j, i) is (i, j))
                    let x = p.mul(&m[j * n + k])?.sub(&m[i * n + j].mul(&m[i * n + k])?)?;
                    m[j * n + k] = x.floor(&d[i])?; // (exact: SPEC.md, Fact A)
                }
            }
            d.push(p);
        }
        Some(Some(Triangle { n, d, b: m }))
    }

    /// C_i, the part of L_i that the coordinates after i give.
    fn rest(&self, i: usize, y: &[T]) -> Option<T> {
        let mut c = T::small(0);
        for j in i + 1..self.n {
            if y[j].sign() != 0 {
                c = c.add(&self.b[i * self.n + j].mul(&y[j])?)?;
            }
        }
        Some(c)
    }

    /// T_i from T_{i+1} and L_i, equation (2).
    fn below(&self, i: usize, t: &T, l: &T) -> Option<T> {
        self.d[i].mul(t)?.add(&l.square()?)?.floor(&self.d[i + 1])
    }

    /// The value m^2 Q(x - r/m) of the x that rounding finds, from the last coordinate down.
    pub fn rounded(&self, m: &T, r: &[T]) -> Option<T> {
        let (mut y, mut t) = (vec![T::small(0); self.n], T::small(0));
        for i in (0..self.n).rev() {
            let (c, d) = (self.rest(i, &y)?, &self.d[i + 1]);
            // (the x nearest to (d r - C) / (d m): the floor of that plus a half)
            let dm = d.mul(m)?;
            let at = d.mul(&r[i])?.sub(&c)?;
            let x = at.add(&at)?.add(&dm)?.floor(&dm.add(&dm)?)?;
            y[i] = m.mul(&x)?.sub(&r[i])?;
            t = self.below(i, &t, &d.mul(&y[i])?.add(&c)?)?;
        }
        Some(t)
    }
}

/// What is searched: the x with low <= m^2 Q(x - r/m) <= high.
pub struct Task<'a, T> {
    pub low: T,
    pub high: T,
    pub m: T,
    pub r: &'a [T],
    /// one of each pair x, -x (only for m = 1, r = 0)
    pub half: bool,
}

struct Level<T> {
    x: T,
    end: T,
    /// C_i, and T_{i+1}
    c: T,
    t: T,
    /// all coordinates after i are 0
    zero: bool,
}

/// Calls `leaf(y, x of the first coordinate's place, value, high)` for each; leaf may lower `high`, and ends the search
/// with false.  y = m x - r.
pub fn search<T: Num>(
    f: &Triangle<T>,
    task: Task<T>,
    stop: &mut dyn FnMut() -> bool,
    leaf: &mut dyn FnMut(&[T], &T, &mut T) -> Result<bool, Fail>,
) -> Result<(), Fail> {
    let Task { low, mut high, m, r, half } = task;
    let n = f.n;
    let zero = T::small(0);
    if high < zero {
        return Ok(());
    }
    if n == 0 {
        if low <= zero {
            leaf(&[], &zero, &mut high)?;
        }
        return Ok(());
    }
    let mut y = vec![zero.clone(); n];
    // the range of x_i under the bound, equations (3) and (4), with T_{i+1} = t
    let enter = |i: usize, y: &[T], t: T, zero_above: bool, high: &T| -> Option<Level<T>> {
        let d = &f.d[i + 1];
        let c = f.rest(i, y)?;
        let left = d.mul(high)?.sub(&t)?;
        if left.sign() < 0 {
            return Some(Level { x: T::small(1), end: T::small(0), c, t, zero: zero_above }); // (the bound was lowered)
        }
        let s = f.d[i].mul(&left)?.root();
        let (dm, shift) = (d.mul(&m)?, d.mul(&r[i])?.sub(&c)?);
        let (mut x, end) = (shift.sub(&s)?.ceil(&dm)?, shift.add(&s)?.floor(&dm)?);
        if half && zero_above && x.sign() < 0 {
            x = T::small(0);
        }
        Some(Level { x, end, c, t, zero: zero_above })
    };
    let one = T::small(1);
    let mut work = 0u32;
    let mut stack = vec![enter(n - 1, &y, zero.clone(), true, &high).ok_or(Fail::Overflow)?];
    while !stack.is_empty() {
        let i = n - stack.len();
        let top = &mut stack[n - 1 - i];
        work += 16;
        if work >= 1 << 14 {
            work = 0;
            if stop() {
                return Err(Fail::Stopped);
            }
        }
        if i > 0 {
            if top.x > top.end {
                stack.pop();
                continue;
            }
            let next = (|| {
                y[i] = m.mul(&top.x)?.sub(&r[i])?;
                top.x = top.x.add(&one)?;
                let l = f.d[i + 1].mul(&y[i])?.add(&top.c)?;
                let t = f.below(i, &top.t, &l)?;
                enter(i - 1, &y, t, top.zero && y[i].sign() == 0, &high)
            })();
            stack.push(next.ok_or(Fail::Overflow)?);
            continue;
        }
        // the last coordinate: the values along the line by their differences
        let d = &f.d[1];
        let line = (|| {
            // (step 4: |L| < u is left out)
            let need = d.mul(&low)?.sub(&top.t)?;
            let gap = if need.sign() > 0 {
                let u = need.sub(&one)?.root().add(&one)?;
                let (dm, shift) = (d.mul(&m)?, d.mul(&r[0])?.sub(&top.c)?);
                Some((shift.sub(&u)?.floor(&dm)?, shift.add(&u)?.ceil(&dm)?))
            } else {
                None
            };
            // (a step of x by 1 is one of y by m: Q grows by d (2 m y + m^2) + 2 m C, and that by 2 d m^2)
            let two_m = m.add(&m)?;
            Some((gap, two_m.clone(), two_m.mul(&top.c)?, d.mul(&m.square()?)?))
        })();
        let (gap, two_m, slope, curve) = line.ok_or(Fail::Overflow)?;
        let ranges = match gap {
            None => [Some((top.x.clone(), top.end.clone())), None],
            Some((before, after)) => {
                [Some((top.x.clone(), before.min(top.end.clone()))), Some((after.max(top.x.clone()), top.end.clone()))]
            }
        };
        for (mut x, end) in ranges.into_iter().flatten() {
            if x > end {
                continue;
            }
            let start = (|| {
                y[0] = m.mul(&x)?.sub(&r[0])?;
                let q = f.below(0, &top.t, &d.mul(&y[0])?.add(&top.c)?)?;
                let step = d.mul(&two_m.mul(&y[0])?)?.add(&curve)?.add(&slope)?;
                Some((q, step))
            })();
            let (mut q, mut step) = start.ok_or(Fail::Overflow)?;
            loop {
                if q <= high && !leaf(&y, &q, &mut high)? {
                    return Ok(());
                }
                if x >= end {
                    break;
                }
                let more = (|| {
                    x = x.add(&one)?;
                    y[0] = y[0].add(&m)?;
                    q = q.add(&step)?;
                    step = step.add(&curve)?.add(&curve)?;
                    Some(())
                })();
                more.ok_or(Fail::Overflow)?;
                work += 1;
                if work >= 1 << 14 {
                    work = 0;
                    if stop() {
                        return Err(Fail::Stopped);
                    }
                }
            }
        }
        stack.pop();
    }
    Ok(())
}
