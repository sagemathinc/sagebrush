//! An independent check of W_k(z). From an untrusted hint, Newton's iteration finds a root of w e^w = z, the interval
//! Newton operator proves that a small box holds exactly one root, and the position of the box beside the curves
//! x = -y cot y (Corless et al. 1996, (4.4), (4.5) and Figure 4) tells the branch. Then the box is compared with what
//! was claimed. Nothing here is shared with the pack.

pub mod interval;

use interval::{exp, pi, sin_cos, Dy, Iv};
use sagebrush_bigint::BigInt;

/// A complex interval.
#[derive(Clone, Debug)]
pub struct Box2 {
    pub re: Iv,
    pub im: Iv,
}

impl Box2 {
    pub fn point(z: &(Dy, Dy)) -> Box2 {
        Box2 { re: Iv::point(z.0.clone()), im: Iv::point(z.1.clone()) }
    }
    fn real(x: Iv) -> Box2 {
        Box2 { re: x, im: Iv::int(0) }
    }
    fn add(&self, o: &Box2, p: u64) -> Box2 {
        Box2 { re: self.re.add(&o.re, p), im: self.im.add(&o.im, p) }
    }
    fn sub(&self, o: &Box2, p: u64) -> Box2 {
        Box2 { re: self.re.sub(&o.re, p), im: self.im.sub(&o.im, p) }
    }
    fn mul(&self, o: &Box2, p: u64) -> Box2 {
        Box2 { re: self.re.mul(&o.re, p).sub(&self.im.mul(&o.im, p), p), im: self.re.mul(&o.im, p).add(&self.im.mul(&o.re, p), p) }
    }
    fn div(&self, o: &Box2, p: u64) -> Option<Box2> {
        let n = o.re.sqr(p).add(&o.im.sqr(p), p);
        let q = self.mul(&Box2 { re: o.re.clone(), im: o.im.neg() }, p);
        Some(Box2 { re: q.re.div(&n, p)?, im: q.im.div(&n, p)? })
    }
    fn exp(&self, p: u64) -> Box2 {
        let r = exp(&self.re, p);
        let (s, c) = sin_cos(&self.im, p);
        if self.im.lo.sign() == 0 && self.im.hi.sign() == 0 {
            return Box2::real(r);
        }
        Box2 { re: r.mul(&c, p), im: r.mul(&s, p) }
    }
    fn mid(&self, p: u64) -> (Dy, Dy) {
        (self.re.mid(p), self.im.mid(p))
    }
    fn top(&self) -> i64 {
        self.re.abs().top().max(self.im.abs().top())
    }
    pub fn inside(&self, o: &Box2) -> bool {
        self.re.inside(&o.re) && self.im.inside(&o.im)
    }
    pub fn apart(&self, o: &Box2) -> bool {
        self.re.apart(&o.re) || self.im.apart(&o.im)
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Verdict {
    /// Proved: W_k(z) lies in the box claimed.
    Contained,
    /// Proved: it does not.
    Outside,
    /// The hint leads to the value of another branch.
    OtherBranch,
    /// Nothing proved.
    Undecided,
}

/// A small box that is proved to hold W_k(z).
pub struct Root {
    w: Box2,
    p: u64,
}

/// `Err(OtherBranch)` or `Err(Undecided)` if the hint doesn't lead to W_k(z). `p` is the working precision.
pub fn root(k: i64, z: &(Dy, Dy), hint: &(Dy, Dy), p: u64) -> Result<Root, Verdict> {
    if z.0.sign() == 0 && z.1.sign() == 0 {
        // w e^w = 0 only for w = 0, which belongs to branch 0
        return if k == 0 { Ok(Root { w: Box2::point(z), p }) } else { Err(Verdict::Undecided) };
    }
    let (zb, one) = (Box2::point(z), Box2::real(Iv::int(1)));
    let f = |w: &Box2| w.mul(&w.exp(p), p).sub(&zb, p);
    let slope = |w: &Box2| w.exp(p).mul(&w.add(&one, p), p);
    let mut w = hint.clone();
    let mut last = i64::MAX;
    for _ in 0..60 {
        // (a bad hint can throw the iteration far out, where e^w has too many digits)
        if w.0.top() > 45 || w.1.top() > 80 {
            return Err(Verdict::Undecided);
        }
        let b = Box2::point(&w);
        let d = f(&b).div(&slope(&b), p).ok_or(Verdict::Undecided)?;
        let size = d.top();
        // (it stops when the corrections no longer fall)
        if size >= last && last < b.top() - p as i64 / 2 {
            break;
        }
        last = size;
        w = Box2::point(&w).sub(&Box2::point(&d.mid(p)), p).mid(p);
    }
    let b = Box2::point(&w);
    let real = w.1.sign() == 0 && z.1.sign() == 0;
    for more in [2, 6, 12, 24] {
        let r = Dy::new(BigInt::from(1), last.max(b.top() - p as i64) + more);
        let x = Box2 { re: b.re.widen(&r, p + 60), im: if real { b.im.clone() } else { b.im.widen(&r, p + 60) } };
        let Some(q) = f(&b).div(&slope(&x), p) else { continue };
        let n = b.sub(&q, p);
        if n.inside(&x) {
            return match branch(&n, z, real, p) {
                Some(j) if j == k as i128 => Ok(Root { w: n, p }),
                Some(_) => Err(Verdict::OtherBranch),
                None => Err(Verdict::Undecided),
            };
        }
    }
    Err(Verdict::Undecided)
}

/// The branch whose range holds the one root in `w`.
fn branch(w: &Box2, z: &(Dy, Dy), real: bool, p: u64) -> Option<i128> {
    let one = Iv::int(1);
    if real {
        // [-1, oo) belongs to branch 0, (-oo, -1) to branch -1
        return match w.re.add(&one, p).sign() {
            1 => Some(0),
            -1 => Some(-1),
            _ => None,
        };
    }
    let side = z.1.sign();
    if w.im.sign() == 0 {
        // next to the real axis: x sin y / y + cos y > 0 is the range of branch 0
        let y2 = w.im.sqr(p);
        if y2.abs().top() > 0 {
            return None;
        }
        let sinc = Iv::new(one.sub(&y2, p).lo, Dy::int(1));
        let cos = sin_cos(&w.im, p).1;
        return match w.re.mul(&sinc, p).add(&cos, p).sign() {
            1 => Some(0),
            // left of -1 the signs of Im z and Im w are opposite
            -1 if side != 0 => Some(-side as i128),
            _ => None,
        };
    }
    // the upper half plane; for a value below the axis its conjugate, and then z on the cut counts as below it
    let mirrored = w.im.sign() < 0;
    let y = if mirrored { w.im.neg() } else { w.im.clone() };
    let above = if mirrored { side < 0 } else { side >= 0 };
    let (s, c) = sin_cos(&y, p);
    let t = w.re.mul(&s, p).add(&y.mul(&c, p), p).sign();
    // y / pi between a and b
    let q = y.div(&pi(p + 80), p + 80)?;
    let floor = |x: &Dy| i128::try_from(&if x.e >= 0 { &x.m << x.e as u64 } else { &x.m >> (-x.e) as u64 }).ok();
    let (a, b) = (floor(&q.lo)?, floor(&q.hi)?);
    // Between 2m pi and (2m+1) pi the curve separates branch m (t >= 0) from m + 1; the strip below belongs to m,
    // the strip above to m + 1.
    let m = a.div_euclid(2);
    let j = if a % 2 == 1 && b == a {
        m + 1
    } else if a % 2 == 1 && b == a + 1 && t > 0 {
        m + 1
    } else if a % 2 == 0 && b <= a + 1 && t < 0 {
        m + 1
    } else if a % 2 == 0 && b == a && t > 0 {
        m
    } else if a % 2 == 0 && b == a {
        // on the curve z < 0: the side of the axis on which z lies decides
        if above { m } else { m + 1 }
    } else {
        return None;
    };
    Some(if mirrored { -j } else { j })
}

impl Root {
    pub fn value(&self) -> &Box2 {
        &self.w
    }

    pub fn is_in(&self, claimed: &Box2) -> Verdict {
        compare(&self.w, claimed)
    }

    /// The Taylor coefficients c_1 .. c_n of W_k at z: n! c_n = e^(-nW) p_n(W) / (1 + W)^(2n-1), p_1 = 1,
    /// p_(n+1)(w) = -(n w + 3n - 1) p_n(w) + (1 + w) p_n'(w) (Corless et al., (3.3), (3.4)).
    pub fn coefficients(&self, n: usize) -> Option<Vec<Box2>> {
        let p = self.p;
        let one = Box2::real(Iv::int(1));
        let inv = one.div(&one.add(&self.w, p), p)?;
        let e = one.div(&self.w.exp(p), p)?;
        let mut poly = vec![BigInt::from(1)];
        let mut factor = e.mul(&inv, p);
        let ratio = e.mul(&inv.mul(&inv, p), p);
        let mut out = vec![];
        for j in 1..=n as i64 {
            let mut v = Box2::real(Iv::int(0));
            for c in poly.iter().rev() {
                v = v.mul(&self.w, p).add(&Box2::real(Iv::point(Dy::new(c.clone(), 0))), p);
            }
            out.push(v.mul(&factor, p));
            let get = |i: i64| if i < 0 { BigInt::from(0) } else { poly.get(i as usize).cloned().unwrap_or(BigInt::from(0)) };
            let next = (0..=j).map(|i| get(i - 1) * BigInt::from(-j) + get(i) * BigInt::from(1 - 3 * j + i) + get(i + 1) * BigInt::from(i + 1)).collect();
            factor = factor.mul(&ratio, p).div(&Box2::real(Iv::int(j + 1)), p)?;
            poly = next;
        }
        Some(out)
    }
}

pub fn compare(value: &Box2, claimed: &Box2) -> Verdict {
    if value.inside(claimed) {
        Verdict::Contained
    } else if value.apart(claimed) {
        Verdict::Outside
    } else {
        Verdict::Undecided
    }
}

/// The whole check, with the middle of the claimed box as the hint.
pub fn check(k: i64, z: &(Dy, Dy), claimed: &Box2, p: u64) -> Verdict {
    match root(k, z, &claimed.mid(p), p) {
        Ok(r) => r.is_in(claimed),
        Err(v) => v,
    }
}
