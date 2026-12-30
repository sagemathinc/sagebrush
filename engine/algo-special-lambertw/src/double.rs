//! Doubles: the exact value of each part, rounded to nearest (SPEC.md, section 7).

use crate::num::{ball, round_f64};
use crate::step::solve;
use crate::target::Target;
use crate::{Error, Stop};
use sagebrush_ball::{Ball, CBall};

/// The accuracies tried, in bits below |W|.
const GOALS: [u64; 7] = [60, 128, 264, 536, 1080, 2168, 4344];

/// The double nearest every number of the ball, or None. `negative` is the sign of a zero.
fn nearest(b: &Ball, negative: bool) -> Option<f64> {
    let ((lm, le), (um, ue)) = (b.lower(), b.upper());
    let (l, u) = (round_f64(&lm, le), round_f64(&um, ue));
    if l != u {
        return None;
    }
    Some(if l != 0.0 {
        l
    } else if negative {
        -0.0
    } else {
        0.0
    })
}

/// W_k(re + i im), each part correctly rounded. The doubles are taken as the exact numbers they are, and -0.0 as 0:
/// on a cut the value is the limit from above. A real value has the imaginary part 0.0.
pub fn lambertw_f64(k: i64, re: f64, im: f64, cancel: &mut dyn FnMut() -> bool) -> Result<(f64, f64), Error> {
    if !re.is_finite() || !im.is_finite() {
        return Err(Error::NotFinite);
    }
    if re == 0.0 && im == 0.0 {
        return if k == 0 { Ok((0.0, 0.0)) } else { Err(Error::Pole) };
    }
    let stop = &mut Stop::new(cancel);
    let t = Target::new(k, &CBall::new(ball(re), ball(im)), stop)?;
    let mut start = None;
    for goal in GOALS {
        let (v, bits) = solve(&t, goal, start, stop)?;
        let w = t.finish(v.clone());
        let im = if t.real { Some(0.0) } else { nearest(&w.im, t.conj) };
        if let (Some(a), Some(b)) = (nearest(&w.re, w.re.is_negative()), im) {
            return Ok((a, b));
        }
        start = Some((v, bits));
    }
    Err(Error::PrecisionLimit)
}

/// The real values: W_0(x) for x > -1/e, W_-1(x) for -1/e < x < 0; `NotReal` elsewhere.
pub fn real_f64(k: i64, x: f64, cancel: &mut dyn FnMut() -> bool) -> Result<f64, Error> {
    if !x.is_finite() {
        return Err(Error::NotFinite);
    }
    if (k != 0 && k != -1) || (k == -1 && x > 0.0) {
        return Err(Error::NotReal);
    }
    if x != 0.0 && !crate::num::above_branch_point(&ball(x), &mut Stop::new(cancel))? {
        return Err(Error::NotReal);
    }
    lambertw_f64(k, x, 0.0, cancel).map(|w| w.0)
}
