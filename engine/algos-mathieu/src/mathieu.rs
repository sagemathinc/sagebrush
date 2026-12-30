//! Mathieu functions (engine/algo-mathieu-mathieu), for lib/_packs/mathieu_mathieu.py.

use algohost::*;
use spf_mathieu::{characteristic_with_cancel, coefficients_with_cancel, Error, Mathieu, Pair, Parity, RadialMathieu, Radials};

/// The pack's errors about a value: 1 to 4, in the order of `_WHY` in the Python file.  NaN never gets that far.
fn why(e: Error) -> Result<f64, i32> {
    match e {
        Error::Cancelled => Err(STOPPED),
        Error::Nan => Err(HOST),
        Error::Order => Ok(1.0),
        Error::Parameter => Ok(2.0),
        Error::Argument => Ok(3.0),
        Error::Count | Error::NoConvergence => Ok(4.0),
    }
}

const NAN: Pair = Pair { value: f64::NAN, derivative: f64::NAN };

/// What is solved once for a pair (order, q), if there is anything to solve.
enum Solved {
    Value(f64),
    Angular(Mathieu),
    Radial(RadialMathieu),
}

/// The functions of one call, by its first number: 0 a, 1 b, 2 ce, 3 se, 4 Mc1, 5 Mc2, 6 Ms1, 7 Ms2.
#[derive(Clone, Copy)]
struct Which(u32);

impl Which {
    fn parity(self) -> Parity {
        if self.0 % 2 == 1 && self.0 < 4 || self.0 >= 6 { Parity::Odd } else { Parity::Even }
    }
    fn radial(self) -> bool {
        self.0 >= 4
    }
    fn second(self) -> bool {
        self.0 == 5 || self.0 == 7
    }

    /// The value for every x, where the pair alone says it (SciPy's NaN outside the domain, and limits), or None.
    fn known(self, m: f64, q: f64) -> Option<Pair> {
        let odd = self.parity() == Parity::Odd;
        if m == 0.0 && self.0 == 3 {
            return Some(Pair { value: 0.0, derivative: 0.0 }); // se_0 = 0, in SciPy whatever q and x are
        }
        if !(m >= 0.0 && m.is_finite() && m == m.trunc()) || m == 0.0 && odd || !q.is_finite() || self.radial() && q < 0.0 {
            return Some(NAN);
        }
        None
    }

    /// The radial functions as q falls to 0: the first kind goes like h^m cosh mx or h^m sinh mx, the second like
    /// -h^-m e^-mx, and like (2/pi)(ln h + x) for m = 0.
    fn limit(self, m: f64) -> Pair {
        let zero = m == 0.0;
        if self.second() {
            Pair { value: f64::NEG_INFINITY, derivative: if zero { std::f64::consts::FRAC_2_PI } else { f64::INFINITY } }
        } else {
            Pair { value: if zero { 1.0 } else { 0.0 }, derivative: 0.0 }
        }
    }

    fn solve(self, m: f64, q: f64) -> Result<Solved, Error> {
        if m > spf_mathieu::MAX_ORDER as f64 {
            return Err(Error::Order);
        }
        let (p, n) = (self.parity(), m as u32);
        Ok(match self.0 {
            0 | 1 => Solved::Value(characteristic_with_cancel(p, n, q, &stop)?),
            2 | 3 => Solved::Angular(Mathieu::with_cancel(p, n, q, &stop)?),
            _ => Solved::Radial(RadialMathieu::with_cancel(p, n, q, &stop)?),
        })
    }

    fn at(self, s: &Solved, x: f64) -> Result<Pair, Error> {
        if x.is_nan() {
            return Ok(NAN);
        }
        match s {
            Solved::Value(value) => Ok(Pair { value: *value, derivative: 0.0 }),
            Solved::Angular(_) if x.is_infinite() => Ok(NAN),
            Solved::Angular(w) => w.angular_degrees_with_cancel(x, &stop),
            // (it falls like e^(-|x|/2), and its slope swings ever more)
            Solved::Radial(_) if x.is_infinite() => Ok(Pair { value: 0.0, derivative: f64::NAN }),
            Solved::Radial(w) => {
                let Radials { first, second } = w.at_with_cancel(x, &stop)?;
                Ok(if self.second() { second } else { first })
            }
        }
    }
}

/// The places 0..n, with equal pairs (m, q) side by side: blocks sorted in place, then merged, so that Stop is seen.
fn grouped(m: &[f64], q: &[f64]) -> Result<Vec<u32>, i32> {
    let n = m.len();
    let mut a: Vec<u32> = (0..n as u32).collect();
    let key = |i: u32| (m[i as usize], q[i as usize]);
    let less = |i: u32, j: u32| {
        let ((a, b), (c, d)) = (key(i), key(j));
        a.total_cmp(&c).then(b.total_cmp(&d)).then(i.cmp(&j))
    };
    const BLOCK: usize = 1 << 14;
    for block in a.chunks_mut(BLOCK) {
        if stop() {
            return Err(STOPPED);
        }
        block.sort_unstable_by(|&i, &j| less(i, j));
    }
    let (mut width, mut b) = (BLOCK, Vec::new());
    while width < n {
        b.clear();
        b.reserve_exact(n);
        for pair in a.chunks(2 * width) {
            let (mut l, mut r) = pair.split_at(width.min(pair.len()));
            while let (Some(&i), Some(&j)) = (l.first(), r.first()) {
                if b.len() % BLOCK == 0 && stop() {
                    return Err(STOPPED);
                }
                if less(i, j).is_lt() {
                    b.push(i);
                    l = &l[1..];
                } else {
                    b.push(j);
                    r = &r[1..];
                }
            }
            b.extend_from_slice(l);
            b.extend_from_slice(r);
        }
        std::mem::swap(&mut a, &mut b);
        width *= 2;
    }
    Ok(a)
}

/// The most rows of the matrix solved for an order n and a |q| = t (`Mat::rows` in the pack's eigen.rs): it starts at the
/// frequency w = 2k with w^2 = a + 2t <= n^2 + 4t and goes on until bounds of the coefficients' ratios multiply to 2^-125.
/// j rows on, the bound is at most t/(t + 8 j sqrt t): below 5.6 t^(1/4) rows give 125 bits together, or each further one
/// gives a bit or more.
fn rows(n: f64, t: f64) -> f64 {
    0.5 * (n * n + 4.0 * t).sqrt() + 5.6 * t.sqrt().sqrt() + 135.0
}

/// The functions at many places, each pair (order, q) solved once.  Arrays: m, q and x (None for a and b), equally long.
/// Numbers: which (above), the largest order and |q| among those that are solved.  Results: the values, the derivatives
/// (none for a and b), and [place, reason] of one value that can't be given, or [-1, 0]: then the rest is not computed.
pub const VALUES: Kernel = Kernel {
    name: "mathieu",
    what: "a Mathieu function",
    // Two lists of places (4 bytes each) and two results.  For a pair with N rows, one pair at a time:
    // - to solve it: two lists of pivots (16 bytes an entry) and the coefficients (24): 56 N.
    // - ce, se: the coefficients (24), and as double-doubles times 1 and times the frequency (16 each, and 16 while the
    //   last is made): 72 N.  Taylor steps to at most pi/4 (cos 2x falls to a/2q > -1: pi/2), each 2/sqrt(4 t) long or 1/4:
    //   1.6 sqrt t + 9 nodes of 56 bytes, three times that while their list grows.
    // - the radial functions: sequences of Bessel functions, values and derivatives (48 bytes an order), three kept and two
    //   being made, of 4 N + 130 orders at most (`Radial::sum`): 960 N; or, while three are kept, a new solution with up to
    //   6 N + 330 rows beside up to 4 N + 130 coefficients: 1010 N.  And the coefficients.
    need: |x, len| {
        let (&[which, n, t], &[count, ..]) = (x, len) else { return Need::default() };
        let (k, nodes) = (rows(n, t), 1.6 * t.sqrt() + 9.0);
        let (solved, one) = match which as u32 {
            0 | 1 => (56.0 * k, 24.0 * k),
            2 | 3 => (72.0 * k + 168.0 * nodes, (24.0 * k).max(112.0 * nodes)),
            _ => (1040.0 * k + 50e3, 24.0 * (6.0 * k + 330.0)),
        };
        let results = if which < 2.0 { 8.0 } else { 16.0 } * count + 16.0;
        Need { work: 8.0 * count + results + solved + 8e3, largest: one.max(8.0 * count), results }
    },
    run: |call| {
        let [which, most_n, most_q] = call.numbers()?;
        let which = Which(which as u32);
        let (m, q, x) = (call.f64s(0)?, call.f64s(1)?, call.f64s_or_none(2)?);
        let (n, pairs) = (m.len(), which.0 >= 2);
        if which.0 > 7 || q.len() != n || x.is_some() != pairs || x.as_ref().is_some_and(|x| x.len() != n) {
            return Err(HOST);
        }
        let places = grouped(&m, &q)?;
        let mut value = vec![f64::NAN; n];
        let mut slope = vec![f64::NAN; if pairs { n } else { 0 }];
        let mut refused = [-1.0, 0.0];
        let mut rest = &places[..];
        'pairs: while let Some(&first) = rest.first() {
            let (order, param) = (m[first as usize], q[first as usize]);
            let same = |&&i: &&u32| m[i as usize].to_bits() == order.to_bits() && q[i as usize].to_bits() == param.to_bits();
            let (mine, others) = rest.split_at(rest.iter().take_while(same).count());
            rest = others;
            if stop() {
                return Err(STOPPED);
            }
            let arg = |i: u32| x.as_ref().map_or(0.0, |x| x[i as usize]);
            let mut put = |i: u32, p: Pair| {
                value[i as usize] = p.value;
                if let Some(s) = slope.get_mut(i as usize) {
                    *s = p.derivative;
                }
            };
            let fixed = which.known(order, param);
            if fixed.is_some() || which.radial() && param == 0.0 {
                let p = fixed.unwrap_or(which.limit(order));
                // (q = 0 and x infinite: no limit)
                mine.iter().for_each(|&i| put(i, if fixed.is_none() && !arg(i).is_finite() { NAN } else { p }));
                continue;
            }
            // (what is beyond the pack's range is refused by `solve` before it takes memory)
            let within = order <= spf_mathieu::MAX_ORDER as f64 && param.abs() <= spf_mathieu::MAX_Q;
            if within && (order > most_n || param.abs() > most_q) {
                return Err(HOST);
            }
            let solved = match which.solve(order, param) {
                Ok(s) => s,
                Err(e) => {
                    refused = [first as f64, why(e)?];
                    break;
                }
            };
            for (k, &i) in mine.iter().enumerate() {
                if k % 16 == 15 && stop() {
                    return Err(STOPPED);
                }
                match which.at(&solved, arg(i)) {
                    Ok(p) => put(i, p),
                    Err(e) => {
                        refused = [i as f64, why(e)?];
                        break 'pairs;
                    }
                }
            }
        }
        drop(places);
        call.give_f64s(value)?;
        if pairs {
            call.give_f64s(slope)?;
        }
        call.give_f64s(refused.to_vec())
    },
};

/// The Fourier coefficients of ce_m or se_m, from the lowest frequency on.  Numbers: 0 for ce, 1 for se; the order, a whole
/// number that this function has; q, finite; how many, or 0 for all down to 2^-125 of the largest.  Result: they, or
/// the pack's error, own(1) to own(4) as `why` counts them.
pub const COEFFICIENTS: Kernel = Kernel {
    name: "mathieu_coefficients",
    what: "the Fourier coefficients of a Mathieu function",
    // (as above to solve it; if more are asked for than that gives, a second time, with these many rows more, beside the first
    // one's coefficients)
    need: |x, _| {
        let &[_, n, q, count] = x else { return Need::default() };
        let k = rows(n, q.abs());
        let results = 8.0 * k.max(count);
        Need { work: 80.0 * k + 56.0 * count + results + 8e3, largest: 24.0 * (k + count), results }
    },
    run: |call| {
        let [odd, n, q, count] = call.numbers()?;
        let parity = if odd == 1.0 { Parity::Odd } else { Parity::Even };
        if n > spf_mathieu::MAX_ORDER as f64 {
            return Err(own(1));
        }
        let count = (count > 0.0).then_some(count as usize);
        match coefficients_with_cancel(parity, n as u32, q, count, &stop) {
            Ok(c) => call.give_f64s(c),
            Err(e) => Err(own(why(e)? as u32)),
        }
    },
};
