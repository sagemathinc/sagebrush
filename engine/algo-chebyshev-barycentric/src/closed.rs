//! Closed forms: Chebyshev points of both kinds and equispaced nodes on [a, b], in ascending order, O(n) set-up.
use crate::dd::{two_product, two_sum, Dw};
use crate::meter::{Meter, PIECE};
use crate::nodes::Nodes;
use crate::num::Big;
use crate::{Cancel, Error, MAX_FAMILY};

/// The point sets with closed forms, n + 1 = `count` points.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Family {
    /// -cos((2 j + 1) pi / (2 n + 2)): the zeros of a Chebyshev polynomial.
    ChebyshevFirst,
    /// -cos(j pi / n): its extreme points, the ends included.
    ChebyshevSecond,
    /// a + j (b - a) / n.
    Equispaced,
}

/// pi to about 107 bits (tools/pi.py computes both parts).
const PI: Dw = Dw::new(std::f64::consts::PI, 1.2246467991473532e-16);

/// sin(pi p / q) for 0 <= 2 p <= q < 2^50, to within 30 * 2^-106 of its value (SPEC.md, section 3: below 18).
fn sin_pi(p: u64, q: u64) -> Dw {
    let sine = 4 * p <= q;
    let (p, q) = if sine { (p, q) } else { (q - 2 * p, 2 * q) };
    if p == 0 {
        return if sine { Dw::ZERO } else { Dw::ONE };
    }
    let t = PI.mul_f64(p as f64).div_f64(q as f64);
    let t2 = t.sqr();
    let mut s = Dw::ONE;
    let first = if sine { 2 } else { 1 };
    for k in (0..15).rev() {
        let d = (2 * k + first) * (2 * k + first + 1);
        s = Dw::ONE.sub(t2.div_f64(d as f64).mul(s));
    }
    if sine {
        t.mul(s)
    } else {
        s
    }
}

/// What the differences of a closed form's nodes come from. The nodes themselves are known only to 2^-100 of their size, which is much
/// when they lie close together far from 0; the differences have a formula without cancellation.
#[derive(Clone, Copy, Debug)]
pub(crate) struct Shape {
    family: Family,
    /// b - a, exactly.
    width: Dw,
}

impl Shape {
    /// The angles pi s / turns belong to the Chebyshev points: x_i - x_j = (b - a) sin(pi (i + j + f) / turns) sin(pi (i - j) / turns),
    /// f = 1 for the first kind, 0 for the second.
    fn turns(&self, count: usize) -> usize {
        match self.family {
            Family::ChebyshevFirst => 2 * count,
            Family::ChebyshevSecond => 2 * (count - 1),
            Family::Equispaced => 0,
        }
    }

    /// sin(pi s / turns) for s up to turns / 2.
    pub(crate) fn sines(&self, count: usize, meter: &mut Meter) -> Result<Vec<Dw>, Error> {
        let turns = self.turns(count);
        let size = if turns == 0 { 0 } else { turns / 2 + 1 };
        let mut sines = meter.room(size)?;
        for from in (0..size).step_by(PIECE) {
            let to = size.min(from + PIECE);
            meter.work(to - from)?;
            sines.extend((from..to).map(|s| sin_pi(s as u64, turns as u64)));
        }
        Ok(sines)
    }

    /// x_i - x_j for i != j, to within 100 U^2 of its size (SPEC.md, section 3).
    pub(crate) fn gap(&self, count: usize, sines: &[Dw], i: usize, j: usize) -> Big<f64> {
        let steps = i.abs_diff(j);
        let turns = self.turns(count);
        let d = if turns == 0 {
            big(self.width).times(Big::of(steps as f64)).over(Big::of((count - 1) as f64))
        } else {
            let s = i + j + usize::from(self.family == Family::ChebyshevFirst);
            big(self.width).times(big(sines[s.min(turns - s)])).times(big(sines[steps]))
        };
        if i < j {
            d.minus()
        } else {
            d
        }
    }
}

fn big(x: Dw) -> Big<f64> {
    Big::lift(x, 0)
}

/// x^n by squaring: at most 2 n roundings on the way to any term.
fn power(x: Big<f64>, mut n: usize) -> Big<f64> {
    let (mut r, mut s) = (Big::one(), x);
    while n > 0 {
        if n & 1 == 1 {
            r = r.times(s);
        }
        n >>= 1;
        if n > 0 {
            s = s.times(s);
        }
    }
    r
}

impl Nodes<f64> {
    /// The weights belong to the exact points of the family; `points` gives them rounded (SPEC.md, section 3), and in every call a point equal
    /// to one of these numbers means the exact node. One point: the middle of the interval. `Error::Interval` unless a < b, both at most 2^900 in absolute
    /// value, b - a at least 2^-900, and the rounded nodes are distinct.
    pub fn family(family: Family, count: usize, a: f64, b: f64, max_bytes: u64, cancel: Cancel) -> Result<Self, Error> {
        let meter = &mut Meter::new(max_bytes, cancel)?;
        if count == 0 {
            return Err(Error::Empty);
        }
        if count > MAX_FAMILY {
            return Err(Error::TooLarge);
        }
        let (most, least) = (crate::num::pow2(900), crate::num::pow2(-900));
        if !(a < b && a >= -most && b <= most && b - a >= least) {
            return Err(Error::Interval);
        }
        let n = count - 1;
        let pair = |s: (f64, f64)| Dw::new(s.0, s.1);
        let (sum, width) = (pair(two_sum(a, b)), pair(two_sum(b, -a)));
        let (middle, half) = (sum.scale_half(), width.scale_half());
        let mut x = meter.room(count)?;
        let mut low = meter.room(count)?;
        let mut prod = meter.room(count)?;
        // what all l'(x_j) share: see SPEC.md, section 3
        let h = big(half);
        let two = Big::of(2.0);
        let shared = match family {
            Family::ChebyshevFirst => power(h.over(two), n).times(Big::of(count as f64)),
            Family::ChebyshevSecond => power(h.over(two), n).times(Big::of(2.0 * n as f64)),
            Family::Equispaced => power(big(width).over(Big::of(n.max(1) as f64)), n),
        };
        // equispaced: j! (n - j)!, from n! on by multiplying with (j + 1) / (n - j)
        let mut factorial = Big::one();
        if family == Family::Equispaced {
            for a in (1..=n).step_by(PIECE) {
                let b = n.min(a + PIECE - 1);
                meter.work(b - a + 1)?;
                factorial = (a..=b).fold(factorial, |f, k| f.times(Big::of(k as f64)));
            }
        }
        for from in (0..count).step_by(PIECE) {
            let to = count.min(from + PIECE);
            meter.work(to - from)?;
            for j in from..to {
                // middle -+ half sin(pi s / v): -cos(t) = -sin(pi / 2 - t)
                let ends = |s: usize, v: usize, neg: bool| {
                    let c = half.mul(sin_pi(s as u64, v as u64));
                    middle.add(if neg { c.neg() } else { c })
                };
                let (node, own) = match family {
                    _ if n == 0 => (middle, Big::one()),
                    Family::ChebyshevFirst => {
                        let s = (2 * j).abs_diff(n);
                        // sin of the angle (2 j + 1) pi / (2 n + 2), folded into the first quarter
                        let t = (2 * j + 1).min(2 * n + 1 - 2 * j);
                        (ends(s, 2 * n + 2, 2 * j < n), shared.over(big(sin_pi(t as u64, 2 * n as u64 + 2))))
                    }
                    Family::ChebyshevSecond if j == 0 => (Dw::from_f64(a), shared.times(two)),
                    Family::ChebyshevSecond if j == n => (Dw::from_f64(b), shared.times(two)),
                    Family::ChebyshevSecond => (ends((2 * j).abs_diff(n), 2 * n, 2 * j < n), shared),
                    Family::Equispaced => {
                        let v = shared.times(factorial);
                        factorial = factorial.times(Big::of((j + 1) as f64)).over(Big::of((n - j).max(1) as f64));
                        let node = match j {
                            0 => Dw::from_f64(a),
                            _ if j == n => Dw::from_f64(b),
                            _ => pair(two_product(a, (n - j) as f64)).add(pair(two_product(b, j as f64))).div_f64(n as f64),
                        };
                        (node, v)
                    }
                };
                if x.last().is_some_and(|last| *last >= node.hi) {
                    return Err(Error::Interval);
                }
                x.push(node.hi);
                low.push(node.lo);
                prod.push(if (n - j) % 2 == 1 { own.minus() } else { own });
            }
        }
        let around = if family == Family::Equispaced { 0.0 } else { middle.hi.abs() };
        Self::finish(x, low, around, Some(Shape { family, width }), prod, meter)
    }
}

trait Half {
    fn scale_half(self) -> Self;
}

impl Half for Dw {
    /// Exact: the numbers here are far from the subnormal ones, or a multiple of 2^-1073 (a sum of two numbers is one of 2^-1074; what
    /// is lost there, 2^-1075, is far below the error allowed for a node on an interval of width 2^-900).
    fn scale_half(self) -> Dw {
        Dw::new(self.hi * 0.5, self.lo * 0.5)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use int_barycentric_check as check;

    /// The table of sines asks at least once for 4096 places.
    #[test]
    fn sines_ask() {
        let mut asked = 0;
        let mut cancel = || {
            asked += 1;
            false
        };
        let shape = Shape { family: Family::ChebyshevFirst, width: Dw::ONE };
        assert_eq!(shape.sines(1 << 16, &mut Meter::new(u64::MAX, &mut cancel).unwrap()).unwrap().len(), (1 << 16) + 1);
        assert!(asked >= 16, "{asked}");
    }

    /// Counts and ends (bits) of equispaced points of width about 2^-900 with (n - 1) a + b only 1 or 3 units in the last place of a.
    const TINY: [(usize, u64, u64); 2] = [
        (4099, 0x86f8000000000001, 0x07b8018000000001),
        (1048575, 0x8677fffffff55555, 0x07b7fffb7ff55557),
    ];

    /// The nodes in two parts are as near to the exact ones as `Nodes::blur` says, with room to spare.
    #[test]
    fn low_parts() {
        for (kind, family) in [Family::ChebyshevFirst, Family::ChebyshevSecond, Family::Equispaced].into_iter().enumerate() {
            for count in [2, 3, 10, 101, 640] {
                for (a, b) in [(-1.0, 1.0), (0.1, 0.7), (-1e-100, 3.3e200)] {
                    let nodes = Nodes::family(family, count, a, b, u64::MAX, &mut || false).unwrap();
                    // (that a node is 0 can't be seen in ball arithmetic)
                    let bounds: Vec<f64> = (0..count).map(|j| nodes.blur(j).max(b * 1e-60)).collect();
                    let r = check::check_parts(&check::family(kind as u8, count, a, b), &nodes.x, &nodes.low, &bounds).unwrap();
                    assert!(r.proved == count && r.share < 0.5, "{family:?} {count} {}", r.share);
                }
            }
        }
        // one point: the middle, both parts of it
        for family in [Family::ChebyshevFirst, Family::ChebyshevSecond, Family::Equispaced] {
            let one = Nodes::family(family, 1, 1.0, 1.0f64.next_up(), u64::MAX, &mut || false).unwrap();
            assert_eq!((one.x[0], one.low[0]), (1.0, crate::num::U));
        }
        // the narrowest intervals: a + (b - a) / n is 2^-972 / n or three times that, and its low part has few bits left
        for (count, a, b) in TINY {
            // (of a million nodes the first and the last ones are enough: only they are tiny)
            let some: Vec<usize> = if count < 5000 { (0..count).collect() } else { (0..40).chain(count - 40..count).collect() };
            let ends = [[f64::from_bits(a), 0.0], [f64::from_bits(b), 0.0]];
            let exact = |prec| {
                let ends = check::exact(&ends)(prec);
                let mut width = ends[1].sub(&ends[0], prec);
                width.re = width.re.div_i64(count as i64 - 1, prec);
                let node = |j: &usize| {
                    let mut x = width.clone();
                    x.re = x.re.mul_i64(*j as i64, prec);
                    x.add(&ends[0], prec)
                };
                some.iter().map(node).collect()
            };
            let nodes = Nodes::family(Family::Equispaced, count, f64::from_bits(a), f64::from_bits(b), u64::MAX, &mut || false).unwrap();
            assert!(nodes.x[1] != 0.0 && nodes.x[1].abs() < 1e-290);
            let pick = |v: &dyn Fn(usize) -> f64| some.iter().map(|j| v(*j)).collect::<Vec<f64>>();
            let r = check::check_parts(&exact, &pick(&|j| nodes.x[j]), &pick(&|j| nodes.low[j]), &pick(&|j| nodes.blur(j))).unwrap();
            assert!(r.proved == some.len() && r.share > 0.01, "{count} {}", r.share);
        }
    }
}
