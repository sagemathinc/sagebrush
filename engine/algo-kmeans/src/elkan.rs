//! Elkan's E-step with outward-rounded bounds: a centre is skipped only if its computed distance is certainly larger (SPEC.md, Section 7).
use crate::data::{distance, slack, Centers, Data};
use crate::num::{filled, Meter};
use crate::Error;

const TINY: f64 = f64::from_bits((1023 - 500) << 52); // 2^-500
const UP: f64 = 1.0 + 4.0 * f64::EPSILON;
const DOWN: f64 = 1.0 - 4.0 * f64::EPSILON;

pub struct Bounds {
    slack: f64,
    /// At least the distance of point i to the centre of its label.
    upper: Vec<f64>,
    /// At most the distance of point i to centre j.
    lower: Vec<f64>,
}

impl Bounds {
    pub fn new(data: &Data, k: usize, meter: &mut Meter) -> Result<Self, Error> {
        Ok(Bounds { slack: slack(data.d), upper: filled(f64::INFINITY, data.n, meter)?, lower: filled(0.0, data.n * k, meter)? })
    }
    fn above(&self, square: f64) -> f64 {
        square.sqrt() * (1.0 + self.slack) + TINY
    }
    fn below(&self, square: f64) -> f64 {
        (square.sqrt() * (1.0 - self.slack) - TINY).max(0.0)
    }
    /// Is a centre at distance >= l certainly farther, as computed, than one at distance <= u?
    #[inline(always)]
    fn farther(&self, l: f64, u: f64) -> bool {
        l * (1.0 - 2.0 * self.slack) > u * (1.0 + 2.0 * self.slack) + 8.0 * TINY
    }

    pub fn assign(&mut self, data: &Data, c: &Centers, labels: &mut [u32], meter: &mut Meter) -> Result<(), Error> {
        let k = c.k;
        // lower bounds for the distances between centres, and for each centre the least of them
        let mut apart = filled(f64::INFINITY, k * k, meter)?;
        for a in 0..k {
            for b in 0..a {
                let t = self.below(distance(c.row(a), c.row(b)));
                apart[a * k + b] = t;
                apart[b * k + a] = t;
                meter.add(c.d)?;
            }
        }
        let mut nearest = filled(f64::INFINITY, k, meter)?;
        for (m, row) in nearest.iter_mut().zip(apart.chunks_exact(k)) {
            *m = row.iter().fold(f64::INFINITY, |m, t| m.min(*t));
            meter.add(k)?;
        }
        for i in 0..data.n {
            let mut a = labels[i] as usize;
            let mut u = self.upper[i];
            meter.add(1)?;
            if self.farther((nearest[a] - u) * DOWN, u) {
                continue;
            }
            // what is known of D(x_i, c_a): nothing, an interval, the number
            let mut own: Option<(f64, f64)> = None;
            let mut work = k;
            for j in 0..k {
                let skip = |s: &Self, a: usize, u: f64| s.farther(s.lower[i * k + j], u) || s.farther((apart[a * k + j] - u) * DOWN, u);
                if j == a || skip(self, a, u) {
                    continue;
                }
                let mine = match own {
                    Some(t) => t,
                    None => {
                        let t = data.between(i, c, a);
                        work += data.stored(i);
                        u = u.min(self.above(t.1));
                        self.lower[i * k + a] = self.below(t.0);
                        own = Some(t);
                        if skip(self, a, u) {
                            continue;
                        }
                        t
                    }
                };
                let mut mine = mine;
                let mut other = data.between(i, c, j);
                work += data.stored(i);
                if other.0 <= mine.1 && mine.0 <= other.1 {
                    // the intervals meet: the numbers decide
                    if mine.0 < mine.1 {
                        let t = data.distance(i, c, a);
                        mine = (t, t);
                        work += c.d;
                    }
                    if other.0 < other.1 {
                        let t = data.distance(i, c, j);
                        other = (t, t);
                        work += c.d;
                    }
                    own = Some(mine);
                }
                self.lower[i * k + j] = self.below(other.0);
                if other.1 < mine.0 || (other == mine && j < a) {
                    a = j;
                    u = self.above(other.1);
                    own = Some(other);
                }
            }
            labels[i] = a as u32;
            self.upper[i] = u;
            meter.add(work)?;
        }
        Ok(())
    }

    /// The centres moved, centre j by the square root of the computed `moved[j]`.
    pub fn moved(&mut self, moved: &[f64], labels: &[u32], meter: &mut Meter) -> Result<(), Error> {
        let mut by = filled(0f64, moved.len(), meter)?;
        by.iter_mut().zip(moved).for_each(|(b, m)| *b = if *m == 0.0 { 0.0 } else { self.above(*m) });
        for ((u, l), a) in self.upper.iter_mut().zip(self.lower.chunks_exact_mut(moved.len())).zip(labels) {
            *u = (*u + by[*a as usize]) * UP;
            for (l, b) in l.iter_mut().zip(&by) {
                *l = ((*l - b) * DOWN).max(0.0);
            }
            meter.add(l.len())?;
        }
        Ok(())
    }
}

/// The margins of SPEC.md, Section 7. Losing one of them changes no result that was ever seen, because the others cover it; the proof needs all.
#[test]
fn margins() {
    let e = f64::EPSILON; // 2^-52, so g = 32 e for up to 63 columns
    let mut b = Bounds { slack: slack(1), upper: vec![1.0], lower: vec![3.0] };
    assert_eq!((b.above(1.0), b.below(1.0), b.above(0.0), b.below(0.0)), (1.0 + 32.0 * e, 1.0 - 32.0 * e, TINY, 0.0));
    assert_eq!(slack(130), 34.0 * e);
    // l (1 - 64 e) > u (1 + 64 e) + 8 t
    assert!(!b.farther(1.0, 1.0 - 127.0 * e) && b.farther(1.0, 1.0 - 130.0 * e));
    assert!(!b.farther(8.0 * TINY, 0.0) && b.farther(9.0 * TINY, 0.0));
    // after a move by 1 + 32 e: strictly outside 2 + 32 e and 2 - 32 e
    let mut go = || false;
    b.moved(&[1.0], &[0], &mut Meter::new(&mut go).unwrap()).unwrap();
    assert!(b.upper[0] > 2.0 + 32.0 * e && b.upper[0] < 2.0 + 48.0 * e, "{:e}", b.upper[0] - 2.0);
    assert!(b.lower[0] < 2.0 - 32.0 * e && b.lower[0] > 2.0 - 48.0 * e, "{:e}", b.lower[0] - 2.0);
}
