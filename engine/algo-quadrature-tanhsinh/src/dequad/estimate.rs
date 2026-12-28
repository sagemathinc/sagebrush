//! The sums of every level, and what they say about the error: a heuristic, not a bound (SPEC.md, "The estimate").

use super::num::{exp2, log2, Xf};
use super::map::TURN;
use super::sum::{Sum, Term};
use super::MAX_LEVEL;

/// The spectrum is taken to fall this many times as fast (in bits) over the next octave as over the last: 2 is right for most
/// analytic integrands, 1 for a kink.
const GROWTH: f64 = 1.5;

/// The terms by the level on which their point first appears, and there by k mod 8: 1, 3, 5, 7 (level 0: all in one).
#[derive(Debug)]
pub(crate) struct Rows {
    rows: [[Sum; 4]; MAX_LEVEL as usize + 1],
    /// the squares of what the rounding of x may do to each term
    blur: Xf,
}

/// S_n with its size: the same sum with |f|.
pub(crate) struct Total {
    pub value: Term,
    pub size: Xf,
}

#[derive(Clone, Copy, Debug)]
pub(crate) struct Projection {
    /// what is expected to be left of |value - integral|, as a part of the integral of |f|
    pub part: f64,
    /// the correct digits do not grow like those of an analytic integrand
    pub slow: bool,
}

/// log2 of a part, which is 0 or more; between -300 and 0.
fn bits(x: f64) -> f64 {
    if x > 0.0 { log2(x).clamp(-300.0, 0.0) } else { -300.0 }
}

impl Rows {
    pub fn new() -> Rows {
        Rows { rows: [[Sum::default(); 4]; MAX_LEVEL as usize + 1], blur: Xf::ZERO }
    }

    /// The term at t = k 2^-level, k odd unless level is 0.
    pub fn add(&mut self, level: u32, k: i64, t: Term) {
        let class = if level == 0 { 0 } else { (k.rem_euclid(8) / 2) as usize };
        self.rows[level as usize][class].add(t);
    }

    /// One term is wrong by about this much because x is an f64.
    pub fn blur(&mut self, by: Xf) {
        self.blur = self.blur.add(by.mul(by));
    }

    /// The effect of all roundings of x on S_n, taken as independent: twice the root of the sum of the squares.
    pub fn blurred(&self, level: u32) -> Xf {
        let Xf { m, e } = self.blur;
        let odd = e.rem_euclid(2);
        Xf::new((m * (1 + odd) as f64).sqrt(), (e - odd) / 2 + 1 - i64::from(level))
    }

    pub fn total(&self, level: u32) -> Total {
        let mut all = Sum::default();
        for row in self.rows.iter().take(level as usize + 1) {
            for class in row {
                all.merge(class);
            }
        }
        Total { value: all.value(level), size: all.size(level) }
    }

    /// What the sum over one point in each gap (map.rs, `within`) should be if S_n is right: S_n and S_(n-1) hold what g has at the
    /// frequencies 0 and pi/h, and all that is seen beyond is an error of S_n, or a sign that one is near.
    pub fn expected(&self, level: u32) -> Term {
        let [s, before] = [0, 1].map(|i| self.total(level - i).value);
        s.plus(TURN, before.minus(s))
    }

    /// The Fourier integral of g at pi/(2h) and at 3 pi/(4h), h = 2^-level, by the trapezoidal sum with step h: sizes, in that order.
    /// s: S_n, S_(n-1), S_(n-2), S_(n-3).
    fn tones(&self, level: u32, s: &[Term; 4]) -> [Xf; 2] {
        let odd = |n: u32, signs: [f64; 4]| {
            let row = &self.rows[n as usize];
            (0..4).fold(Term::ZERO, |sum, i| sum.plus(signs[i], row[i].value(n)))
        };
        // sum over k of g(kh) i^k: the even k give the difference of the two levels before, the odd ones +-i
        let quarter = |n: u32, newer: Term, older: Term| (older.minus(newer).halved(), odd(n, [1.0, -1.0, 1.0, -1.0]));
        let size = |(a, b): (Term, Term)| {
            let (a, b) = (a.abs(), b.abs());
            let e = a.e.max(b.e);
            let (x, y) = (Xf { m: a.m, e: a.e - e }.value(), Xf { m: b.m, e: b.e - e }.value());
            Xf::new((x * x + y * y).sqrt(), e)
        };
        let half = quarter(level, s[1], s[2]);
        // exp(3 pi i k/4): for k = 2j it is (-i)^j
        let before = quarter(level - 1, s[2], s[3]);
        let r = std::f64::consts::FRAC_1_SQRT_2;
        let more = (before.0.halved().plus(1.0, odd(level, [-r, r, r, -r])), odd(level, [r, r, -r, -r]).plus(-0.5, before.1));
        [size(half), size(more)]
    }

    /// For level >= 3; `size` > 0 is that of level.
    pub fn project(&self, level: u32, size: Xf) -> Projection {
        let s = [0, 1, 2, 3].map(|i| self.total(level - i).value);
        let part = |x: Xf| bits(x.over(size));
        let [d1, d2, d3] = [0, 1, 2].map(|i| part(s[i].minus(s[i + 1]).abs()));
        // digits grew by less than 3/10 in the last step, or in the step before
        let slow = d1 > 1.3 * d2 || d2 > 1.3 * d3;
        let [half, more] = self.tones(level, &s).map(part);
        // the spectrum of g at pi/h: S_n - S_(n-1) alone can be small by luck, so go on from 3 pi/4h too
        // (below 2^-52 half is noise)
        let full = d1.max(2.0 * more - half.max(-52.0)).min(0.0);
        // the error is twice the spectrum at 2pi/h
        let guess = full - GROWTH * (half - full).max(0.0) + 1.0;
        Projection { part: exp2(guess.min(0.0)), slow }
    }
}
