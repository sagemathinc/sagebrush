//! Lambert W (engine/algo-special-lambertw), for lib/_packs/special_lambertw.py.

use algohost::*;
use lambertw::balls::{Ball, CBall, Mag};
use lambertw::integers::{for_each_u64_limb, from_limbs, BigInt};
use lambertw::{lambertw_f64, Error};

/// A branch, from the low and the high half of an int64.
fn branch(k: &[u32]) -> i64 {
    (u64::from(k[1]) << 32 | u64::from(k[0])) as i64
}

/// W_k(z) for doubles, each part correctly rounded.  Arrays: the real parts, the imaginary parts (float64), the branches
/// (uint32: the low and the high half of an int64 for each).  Results: the real and the imaginary parts; nan + nan i
/// where there is no value: at z = 0 for k != 0, where z isn't finite, and where the pack gives up.
pub const DOUBLES: Kernel = Kernel {
    name: "lambertw",
    what: "Lambert W",
    // (the numbers are of at most some 5,000 bits, a few dozen at a time: 1 MB is far more than they take)
    need: |_, len| {
        let &[n, _, _] = len else { return Need::default() };
        Need { work: 16.0 * n + 1048576.0, largest: (8.0 * n).max(65536.0), results: 16.0 * n }
    },
    run: |call| {
        let (mut re, mut im, k) = (call.f64s(0)?, call.f64s(1)?, call.u32s(2)?);
        if re.len() != im.len() || k.len() != 2 * re.len() {
            return Err(HOST);
        }
        for ((x, y), k) in re.iter_mut().zip(&mut im).zip(k.chunks_exact(2)) {
            (*x, *y) = match lambertw_f64(branch(k), *x, *y, &mut stop) {
                Ok(w) => w,
                Err(Error::Cancelled) => return Err(STOPPED),
                Err(_) => (f64::NAN, f64::NAN),
            };
        }
        call.give_f64s(re)?;
        call.give_f64s(im)
    },
};

/// A part of z: the limbs of its midpoint and four numbers (its sign, its exponent, 1 if it has a radius, that radius's
/// exponent: the radius is a power of 2).
fn part(limbs: &[u32], x: &[f64]) -> Ball {
    let words: Vec<u64> = limbs.chunks(2).map(|c| u64::from(c[0]) | u64::from(*c.get(1).unwrap_or(&0)) << 32).collect();
    let m = from_limbs(x[0] < 0.0, &words);
    let radius = if x[2] != 0.0 { Mag::pow2(x[3] as i64) } else { Mag::ZERO };
    Ball::with_radius(m, x[1] as i64, radius)
}

fn limbs(m: &BigInt) -> Vec<u32> {
    let mut out = Vec::with_capacity(m.bits() as usize / 32 + 2);
    for_each_u64_limb(m, |w| out.extend([w as u32, (w >> 32) as u32]));
    out
}

/// A ball that holds W_k over the ball z.  Arrays (uint32): the limbs of the midpoints of z's two parts, lowest first,
/// and the branch as above.  Numbers: four for each part (`part`), the precision in bits.  Results: the limbs of the two
/// midpoints (uint32), and four numbers for each: its sign and exponent, its radius's mantissa and exponent.
pub const BALL: Kernel = Kernel {
    name: "lambertw_ball",
    what: "Lambert W",
    // In bytes of a number of the longest working precision: the precision asked for and what z's bits (its midpoint and
    // the gap down to its radius, which the engine keeps within 2^20 bits) can cost beside -1/e, doubled as 1 + e z is
    // tried; at most MAX_WP and guard bits.  Then the powers of a series, sqrt(bits / halvings) < 100 of them, some 50
    // numbers beside them, pi and log 2 with an eighth more bits, and the products' transforms and their tables, which
    // jump at powers of 2: up to 180 such numbers in all were seen, to 450,000 bits.  And a dozen copies of z as it came:
    // its limbs, words and integers, each once more where it is cut to the working precision.
    need: |x, len| {
        let (&[_, a, ra, pa, _, b, rb, pb, prec], &[re, im, _]) = (x, len) else { return Need::default() };
        let span = |limbs: f64, e: f64, radius: f64, r: f64| 32.0 * limbs + if radius != 0.0 { (e - r).clamp(0.0, 1048576.0) } else { 0.0 };
        let input = span(re, a, ra, pa) + span(im, b, rb, pb);
        let (number, input) = ((2.0 * (prec + 2.0 * input) + 1000.0).min(1060000.0) / 8.0, input / 8.0);
        Need { work: 500.0 * number + 12.0 * input + 1048576.0, largest: 20.0 * number + 2.0 * input + 65536.0, results: 2.0 * number }
    },
    run: |call| {
        let x: [f64; 9] = call.numbers()?;
        let (re, im, k) = (call.u32s(0)?, call.u32s(1)?, call.u32s(2)?);
        if k.len() != 2 {
            return Err(HOST);
        }
        let z = CBall::new(part(&re, &x[..4]), part(&im, &x[4..8]));
        let w = lambertw::lambertw(branch(&k), &z, x[8] as u64, &mut stop).map_err(|e| match e {
            Error::Cancelled => STOPPED,
            Error::Precision => own(0),
            Error::PrecisionLimit => own(1),
            Error::Undetermined => own(2),
            Error::Range => own(3),
            Error::Pole => own(4),
            Error::NoTrialValue => own(5),
            Error::NotFinite | Error::NotReal => HOST,
        })?;
        let mut numbers = Vec::with_capacity(8);
        for b in [&w.re, &w.im] {
            let ((m, e), radius) = (b.mid(), b.rad());
            let (rm, re) = radius.to_dyadic().ok_or(HOST)?;
            let sign = if m < BigInt::from(0) { -1.0 } else { 1.0 };
            numbers.extend([sign, e as f64, i64::try_from(&rm).map_err(|_| HOST)? as f64, re as f64]);
            let l = limbs(&m);
            let n = l.len();
            call.give(Array::U32(l), &[n])?;
        }
        call.give_f64s(numbers)
    },
};
