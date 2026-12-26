//! What is asked for, in the coordinates of the proof (SPEC.md, section 3): log z + 2 pi i k as x + i theta
//! with theta >= 0, reached by conjugation when k and the sign of Im z ask for it.

use crate::num::{above_branch_point, exact_c, near_branch_point, one_plus_ez, sign, top};
use crate::{Error, Stop};
use sagebrush_ball::CBall;

pub(crate) struct Target {
    /// The exact point, conjugated if `conj`; not 0.
    pub z: CBall,
    /// theta = arg z + 2 pi n.
    pub n: u64,
    /// arg z is -pi, not pi: z < 0 for a negative k, after the conjugation.
    pub below: bool,
    /// The value has to be conjugated at the end.
    pub conj: bool,
    /// The value is real.
    pub real: bool,
    /// 1 + e z, when z is near -1/e.
    pub s: Option<CBall>,
}

impl Target {
    pub fn new(k: i64, z: &CBall, stop: &mut Stop) -> Result<Target, Error> {
        let z = exact_c(z);
        let im = sign(&z.im);
        let negative = im == 0 && sign(&z.re) < 0;
        // theta = arg z + 2 pi k is negative for k < 0, and for k = 0 with Im z < 0
        let conj = k < 0 || (k == 0 && im < 0);
        // -1/e is a branch point of W_0, of W_-1 from above and of W_1 from below; elsewhere an ordinary point
        let sees = k == 0 || (k == -1 && im >= 0) || (k == 1 && im < 0);
        let s = if sees && near_branch_point(&z) { Some(one_plus_ez(&z, stop)?) } else { None };
        let right = sees
            && im == 0
            && match &s {
                Some(s) => s.re.is_positive(),
                None => above_branch_point(&z.re, stop)?,
            };
        let real = right && (k == 0 || (k == -1 && negative));
        let flip = |w: CBall| if conj { CBall::new(w.re, w.im.neg()) } else { w };
        Ok(Target { z: flip(z), n: k.unsigned_abs(), below: conj && negative, conj, real, s: s.map(flip) })
    }

    /// Whether this sheet has its branch point at -1/e.
    pub fn branches(&self) -> bool {
        self.n == 0 || (self.n == 1 && (self.below || sign(&self.z.im) < 0))
    }

    /// About log2(1/|1 + W|) where that is small: the bits that 1 + W has less than W.
    pub fn loss(&self) -> u64 {
        match &self.s {
            Some(s) if self.branches() => (-top(s.upper_abs()) / 2).max(0) as u64 + 2,
            _ => 0,
        }
    }

    pub fn finish(&self, w: CBall) -> CBall {
        if self.conj {
            CBall::new(w.re, w.im.neg())
        } else {
            w
        }
    }
}
