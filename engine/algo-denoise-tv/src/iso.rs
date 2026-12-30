//! The plane, with the length of the difference vector as penalty: an accelerated projected gradient method for the dual problem,
//! stopped by a bound for the duality gap that includes its own rounding.
use crate::scale::{finite, power};
use crate::{admit, filled, Cancel, Clock, Error};

/// The answer of `isotropic`. Rows one after the other.
#[derive(Clone, Debug, PartialEq)]
pub struct Isotropic {
    pub x: Vec<f64>,
    /// The dual point: for each pixel its share towards the pixel below and the one to the right, of length at most the penalty.
    pub dual: Vec<[f64; 2]>,
    /// The objective at x is at most this much above its minimum.
    pub gap: f64,
    /// The Euclidean distance from x to the minimiser is at most this.
    pub distance: f64,
    /// `gap` is at most the tolerance.
    pub reached: bool,
    pub rounds: u32,
}

/// The most 64-bit words `isotropic` takes, its answer included.
pub fn isotropic_words(rows: u64, cols: u64) -> u128 {
    let n = rows as u128 * cols as u128;
    // x, dual, the dual point moved ahead, two rows; the means of the rows
    n.saturating_mul(5).saturating_add(2 * cols as u128 + rows as u128)
}

/// Rounding unit of a double.
const U: f64 = f64::EPSILON / 2.0;

struct Plane<'a> {
    y: &'a [f64],
    rows: usize,
    cols: usize,
    l: f64,
}

/// The most pixels between two questions to `cancel`.
const BLOCK: usize = 1 << 16;

/// Counts pixels over all rows and loops, so that many short rows ask no more often than a long one.
struct Pace<'a> {
    left: usize,
    cancel: Cancel<'a>,
}
impl<'c> Pace<'c> {
    /// Before k <= BLOCK more pixels: asks when they would be more than BLOCK since the last question.
    #[inline(always)]
    fn pass(&mut self, k: usize) -> Result<(), Error> {
        if self.left < k {
            if (self.cancel)() {
                return Err(Error::Cancelled);
            }
            self.left = BLOCK;
        }
        self.left -= k;
        Ok(())
    }
    /// The places 0..c in blocks, each counted before it is used. The sums in `flat` depend on where the blocks end.
    fn blocks<'a>(&'a mut self, c: usize) -> impl Iterator<Item = Result<(usize, usize), Error>> + use<'a, 'c> {
        (0..c).step_by(BLOCK).map(move |lo| {
            let hi = c.min(lo + BLOCK);
            self.pass(hi - lo).map(|()| (lo, hi))
        })
    }
}

/// The round for the next look at the bounds: 8 later, or an eighth of the rounds so far if that is more.
fn after(round: u32) -> u32 {
    round.saturating_add((round / 8).max(8))
}

impl Plane<'_> {
    /// The places lo..hi of row i of y + div p; `sink` gets the place and, for the rounding, the sum of the sizes of all results on the way.
    #[inline(always)]
    fn primal(&self, p: &[[f64; 2]], i: usize, (lo, hi): (usize, usize), mut sink: impl FnMut(usize, f64, f64)) {
        let c = self.cols;
        let (y, here) = (&self.y[i * c..][..c], &p[i * c..][..c]);
        let over = if i > 0 { &p[(i - 1) * c..][..c] } else { &[] };
        let mut left = if lo > 0 { here[lo - 1][1] } else { 0.0 };
        for j in lo..hi {
            let a = here[j][0] - over.get(j).map_or(0.0, |q| q[0]);
            let b = here[j][1] - left;
            left = here[j][1];
            let d = a + b;
            let x = y[j] + d;
            sink(j, x, a.abs() + b.abs() + d.abs() + x.abs());
        }
    }

    /// x = y + div p, and upper bounds for the gap and the distance.
    fn judge(&self, p: &[[f64; 2]], x: &mut [f64], pace: &mut Pace) -> Result<(f64, f64), Error> {
        let (r, c) = (self.rows, self.cols);
        let (mut turn, mut total, mut size) = (0.0, 0.0, 0.0);
        for i in 0..r {
            let row = &mut x[i * c..][..c];
            let mut sum = 0.0;
            for part in pace.blocks(c) {
                self.primal(p, i, part?, |j, v, e| {
                    row[j] = v;
                    sum += e * e;
                });
            }
            turn += sum;
        }
        for i in 0..r {
            let (row, p) = (&x[i * c..][..c], &p[i * c..][..c]);
            let next = if i + 1 < r { &x[(i + 1) * c..][..c] } else { row };
            let (mut t, mut s) = (0.0, 0.0);
            for part in pace.blocks(c) {
                let (lo, hi) = part?;
                for j in lo..hi {
                    let g = [next[j] - row[j], if j + 1 < c { row[j + 1] - row[j] } else { 0.0 }];
                    let h = self.l * (g[0] * g[0] + g[1] * g[1]).sqrt();
                    let (a, b) = (g[0] * p[j][0], g[1] * p[j][1]);
                    t += (h - (a + b)).max(0.0);
                    s += h + a.abs() + b.abs();
                }
            }
            total += t;
            size += s;
        }
        let n = r as f64 * c as f64;
        let long = 1.0 + 4.0 * U * (r as f64 + c as f64 + 16.0);
        let small = n * (self.l * power(-500) + power(-1060));
        Ok(self.bounds((total + 10.0 * U * size + small) * long, U * (turn * long + n * power(-1060)).sqrt()))
    }

    /// Bounds for the gap and the distance, from sum (l |g| - g p) <= t and |x - (y + div p)| <= r (SPEC.md).
    fn bounds(&self, t: f64, r: f64) -> (f64, f64) {
        let up = 1.0 + 16.0 * U;
        ((0.5 * r * r + t) * up + power(-1060), (0.5 * r + (0.25 * r * r + t).sqrt()) * up + power(-530))
    }

    /// When the penalty is large enough for one simple flow: the mean everywhere, with its bounds; p becomes that flow.
    fn flat(&self, p: &mut [[f64; 2]], x: &mut [f64], pace: &mut Pace) -> Result<Option<(f64, f64)>, Error> {
        let (r, c) = (self.rows, self.cols);
        let mut means = filled(r as u128, 0.0, pace.cancel)?;
        for (m, row) in means.iter_mut().zip(self.y.chunks_exact(c)) {
            for part in pace.blocks(c) {
                let (lo, hi) = part?;
                *m += row[lo..hi].iter().map(|v| v / c as f64).sum::<f64>();
            }
        }
        let mut mean = 0.0;
        for part in pace.blocks(r) {
            let (lo, hi) = part?;
            for m in &means[lo..hi] {
                mean += m / r as f64;
            }
        }
        let (mut down, limit) = (0.0, self.safe());
        for i in 0..r {
            down = if i + 1 < r { down + (mean - means[i]) } else { 0.0 };
            let mut right = 0.0;
            for part in pace.blocks(c) {
                let (lo, hi) = part?;
                for j in lo..hi {
                    right = if j + 1 < c { right + (means[i] - self.y[i * c + j]) } else { 0.0 };
                    if down * down + right * right > limit {
                        return Ok(None);
                    }
                    p[i * c + j] = [down, right];
                }
            }
        }
        let mut turn = 0.0;
        for i in 0..r {
            let mut sum = 0.0;
            for part in pace.blocks(c) {
                self.primal(p, i, part?, |_, v, e| {
                    let off = (mean - v).abs() * (1.0 + 4.0 * U) + U * e;
                    sum += off * off;
                });
            }
            turn += sum;
        }
        x.fill(mean);
        let n = r as f64 * c as f64;
        let long = 1.0 + 4.0 * U * (r as f64 + c as f64 + 16.0);
        Ok(Some(self.bounds(0.0, (turn * long + n * power(-1060)).sqrt() * (1.0 + 8.0 * U))))
    }

    /// a^2 + b^2, as computed, at most this: then the length of (a, b) is less than l.
    fn safe(&self) -> f64 {
        self.l * self.l * (1.0 - 16.0 * U)
    }

    /// Rounds of the method from p until the gap is at most tol. `ahead` is the point the gradient is taken at.
    fn run(&self, s: &mut Work, tol: f64, most: u32, pace: &mut Pace) -> Result<(f64, f64, u32), Error> {
        let (r, c) = (self.rows, self.cols);
        let (limit, radius) = (self.safe(), self.l * (1.0 - 16.0 * U));
        let (mut t, mut round, mut check) = (1.0f64, 0, after(0));
        let mut found = self.judge(&s.p, &mut s.x, pace)?;
        while found.0 > tol && round < most {
            let t2 = 0.5 * (1.0 + (1.0 + 4.0 * t * t).sqrt());
            let push = (t - 1.0) / t2;
            let mut turn = 0.0;
            let (mut now, mut next) = s.two.split_at_mut(c);
            for part in pace.blocks(c) {
                self.primal(&s.ahead, 0, part?, |j, v, _| now[j] = v);
            }
            for i in 0..r {
                if i + 1 < r {
                    for part in pace.blocks(c) {
                        self.primal(&s.ahead, i + 1, part?, |j, v, _| next[j] = v);
                    }
                } else {
                    next.copy_from_slice(now);
                }
                let (p, q) = (&mut s.p[i * c..][..c], &mut s.ahead[i * c..][..c]);
                let mut sum = 0.0;
                for part in pace.blocks(c) {
                    let (lo, hi) = part?;
                    let mut here = now[lo];
                    for j in lo..hi {
                        let after = if j + 1 < c { now[j + 1] } else { here };
                        let g = [next[j] - here, after - here];
                        here = after;
                        let (a, b) = (q[j][0] + 0.125 * g[0], q[j][1] + 0.125 * g[1]);
                        let size = a * a + b * b;
                        let shrink = radius / size.sqrt();
                        let f = if size <= limit { 1.0 } else { shrink };
                        let new = [a * f, b * f];
                        let d = [new[0] - p[j][0], new[1] - p[j][1]];
                        sum += g[0] * d[0] + g[1] * d[1];
                        q[j] = [new[0] + push * d[0], new[1] + push * d[1]];
                        p[j] = new;
                    }
                }
                turn += sum;
                std::mem::swap(&mut now, &mut next);
            }
            t = t2;
            if turn < 0.0 {
                // the step went against the gradient: forget the momentum
                t = 1.0;
                s.ahead.copy_from_slice(&s.p);
            }
            round += 1;
            if round >= check || round == most {
                found = self.judge(&s.p, &mut s.x, pace)?;
                check = after(round);
            }
        }
        Ok((found.0, found.1, round))
    }
}

struct Work {
    x: Vec<f64>,
    p: Vec<[f64; 2]>,
    ahead: Vec<[f64; 2]>,
    two: Vec<f64>,
}

/// An approximation x of the minimiser of 1/2 sum (y - x)^2 + l sum sqrt((x[i+1][j] - x[i][j])^2 + (x[i][j+1] - x[i][j])^2), a
/// difference across the border being 0. It stops when the bound for the gap is at most `tolerance`, or after `max_rounds` rounds.
#[allow(clippy::too_many_arguments)]
pub fn isotropic(
    y: &[f64], rows: usize, cols: usize, penalty: f64, tolerance: f64, max_rounds: u32, max_words: usize, cancel: Cancel,
) -> Result<Isotropic, Error> {
    let n = y.len();
    if rows as u128 * cols as u128 != n as u128 {
        return Err(Error::Shape);
    }
    let words = isotropic_words(rows as u64, cols as u64);
    admit((n as u128).max(rows as u128).max(cols as u128), words, max_words)?;
    let mut clock = Clock::new(cancel);
    if tolerance.is_nan() || !penalty.is_finite() {
        return Err(Error::NotFinite);
    }
    if tolerance < 0.0 || penalty < 0.0 {
        return Err(Error::Negative);
    }
    finite(y, false, &mut clock)?;
    let mut top = 0f64;
    for v in y {
        clock.tick()?;
        top = top.max(v.abs());
    }
    if top > power(400) || top != 0.0 && top < power(-400) {
        return Err(Error::Range);
    }
    let size = n as u128;
    let mut s = Work { x: filled(size, 0.0, cancel)?, p: filled(size, [0.0; 2], cancel)?, ahead: Vec::new(), two: Vec::new() };
    if n == 0 || top == 0.0 {
        return Ok(Isotropic { x: s.x, dual: s.p, gap: 0.0, distance: 0.0, reached: true, rounds: 0 });
    }
    // above 2^60 max |y| the flow of `flat` is always short enough, so no larger penalty gets into `run` and overflows there
    let plane = Plane { y, rows, cols, l: penalty };
    let mut pace = Pace { left: 0, cancel };
    let (gap, distance, rounds) = if penalty == 0.0 {
        s.x.copy_from_slice(y);
        (0.0, 0.0, 0)
    } else if plane.l < power(-480) {
        // its square is too small to compute with: y itself, with p = 0
        let (gap, distance) = plane.judge(&s.p, &mut s.x, &mut pace)?;
        (gap, distance, 0)
    } else if let Some((gap, distance)) = plane.flat(&mut s.p, &mut s.x, &mut pace)? {
        (gap, distance, 0)
    } else {
        s.p.fill([0.0; 2]);
        s.ahead = filled(size, [0.0; 2], cancel)?;
        s.two = filled(2 * cols as u128, 0.0, cancel)?;
        plane.run(&mut s, tolerance, max_rounds, &mut pace)?
    };
    Ok(Isotropic { x: s.x, dual: s.p, gap, distance, reached: gap <= tolerance, rounds })
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::cell::Cell;

    /// The rounds at which the bounds are computed, to the end of 32 bits.
    #[test]
    fn schedule() {
        assert_eq!([0, 8, 64, 72, 80, 800].map(after), [8, 16, 72, 81, 90, 900]);
        let last = 3_817_748_707; // its next is the largest number of 32 bits
        assert_eq!([last - 1, last, last + 1, u32::MAX].map(after), [u32::MAX - 1, u32::MAX, u32::MAX, u32::MAX]);
        // every start goes up and gets to the end
        let (mut round, mut looks) = (0, 0);
        while round < u32::MAX {
            assert!(after(round) > round);
            (round, looks) = (after(round), looks + 1);
        }
        assert!(looks < 200, "{looks}");
    }

    /// Never more than BLOCK pixels after a question, whatever the lengths of the rows, and at most twice as many questions as that needs.
    #[test]
    fn pace() {
        for c in [1, 7, 300, 40_000, BLOCK - 1, BLOCK, BLOCK + 1, 200_000] {
            let (asked, passed) = (Cell::new(0usize), Cell::new(0usize));
            let ask = || {
                asked.set(asked.get() + 1);
                passed.set(0);
                false
            };
            let mut p = Pace { left: 0, cancel: &ask };
            let rows = 2_000_000usize.div_ceil(c);
            for _ in 0..rows {
                let mut at = 0;
                for part in p.blocks(c) {
                    let (lo, hi) = part.unwrap();
                    assert!(lo == at && lo % BLOCK == 0 && hi > lo && hi <= c);
                    at = hi;
                    passed.set(passed.get() + hi - lo);
                    assert!(passed.get() <= BLOCK);
                }
                assert_eq!(at, c);
            }
            assert!(asked.get() >= (rows * c).div_ceil(BLOCK) && asked.get() <= rows * c / (BLOCK / 2) + 1, "{c}: {}", asked.get());
        }
    }

    /// The bounds as functions of the two sums, against values worked out by hand. The part from |r| is too small to show in a run.
    #[test]
    fn from_sums() {
        let plane = Plane { y: &[0.0], rows: 1, cols: 1, l: 1.0 };
        for (t, r, gap, distance) in [(0.0, 1.0, 0.5, 1.0), (1.0, 0.0, 1.0, 1.0), (2.0, 2.0, 4.0, 1.0 + 3f64.sqrt()), (0.0, 0.0, 0.0, 0.0)] {
            let b = plane.bounds(t, r);
            assert!(b.0 >= gap && b.0 <= gap * (1.0 + 1e-14) + 1e-300, "{b:?}");
            assert!(b.1 >= distance && b.1 <= distance * (1.0 + 1e-14) + 1e-150, "{b:?}");
        }
    }
}
