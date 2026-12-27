//! Duplication on the square roots and the series at its end, for balls. Derivations: SPEC.md,
//! "Method and proofs". Every function returns `None` where it can't enclose (wide balls, a cut).

use crate::num::Num;
use sagebrush_ball::{Ball, Mag};

/// About sqrt(1.8 p): a step costs some 9 products and gives 2B bits, a term of the series 2.
fn order(p: u64) -> u64 {
    ((1.8 * p as f64).sqrt() as u64).clamp(8, 400)
}

/// Enough for every exact argument (SPEC.md, "Loops"): exponents up to 2^34 apart need 34 steps to come together, then
/// each step gives at least 1 bit, soon 2, of the p/order(p) + 1 wanted.
fn max_steps(p: u64) -> u64 {
    100 + p / order(p)
}

/// T_n from e = p_2, ..., p_k of P(s) = prod(1 - Z_j s) and T_0, ..., T_{n-1}: n T_n = - sum_k (n - k/2) p_k T_{n-k}.
fn next_t<T: Num>(e: &[T], t: &[T], p: u64) -> T {
    let n = t.len();
    let mut s = T::from_ball(Ball::zero());
    for (i, pk) in e.iter().enumerate() {
        let k = i + 2;
        if k <= n {
            s = s.add(&pk.mul(&t[n - k], p).mul_small((2 * n - k) as i64, p), p);
        }
    }
    s.div_small(-2 * n as i64, p)
}

fn im_of<T: Num>(z: &[T]) -> Mag {
    z.iter().fold(Mag::ZERO, |m, z| m.max(z.im_upper()))
}

/// sum_{N>=0} w_N T_N with a remainder below 2^-goal, w_N = 1/(2N+1) for `five` = false, 3/(2N+3) otherwise.
/// rho >= max |Z_j|, eta >= max |Im Z_j|. The bounds, for each part: SPEC.md, "Series".
fn series<T: Num>(e: &[T], (rho, eta): (Mag, Mag), five: bool, goal: u64, p: u64) -> Option<T> {
    if rho >= Mag::pow2(-1) {
        return None;
    }
    let goal = Mag::pow2(-(goal as i64));
    // from the term n on, pw = rho^(n-1): the remainder, and its imaginary part over eta
    let tail = |pw: Mag, n: u64| {
        if five { (pw.mul(rho).mul_u64(4 * (n + 1)), pw.mul_u64(8 * n * (n + 1))) } else { (pw.mul(rho).mul_u64(2), pw.mul_u64(2 * n)) }
    };
    let mut t: Vec<T> = vec![T::one()];
    let mut sum = T::one();
    let mut pw = Mag::pow2(0);
    let mut n = 1u64;
    let limit = 4 * order(p) + 16;
    loop {
        let (all, im) = tail(pw, n);
        if (all <= goal && (im <= goal || eta.is_zero())) || n >= limit {
            return Some(sum.add_errors(all, im.mul(eta)));
        }
        let tn = next_t(e, &t, p);
        let term = if five { tn.mul_small(3, p).div_small(2 * n as i64 + 3, p) } else { tn.div_small(2 * n as i64 + 1, p) };
        sum = sum.add(&term, p);
        t.push(tn);
        pw = pw.mul(rho);
        n += 1;
    }
}

/// Whether to stop iterating: `Go` with rho, not yet, or never.
struct Stop {
    target: Mag,
    last: Mag,
}

impl Stop {
    fn new(p: u64) -> Stop {
        Stop { target: Mag::pow2(-(p as i64 / order(p) as i64) - 1), last: Mag::INF }
    }
    /// Small enough; or no longer falling by 4 a step, as for wide balls.
    fn now(&mut self, rho: Mag, off_cut: bool) -> bool {
        let stalled = rho.mul_u64(4) >= self.last.mul_u64(3) && rho < Mag::pow2(-2);
        self.last = rho;
        off_cut && (rho <= self.target || stalled)
    }
}

/// Whether the points are certainly too far apart, by a cheap look at their roots; skips `mean`, never decides.
/// |x - y| = |a - b| |a + b| is about 2 |a|^2 d, d = |a - b|/|a|, and rho is at least about d.
struct Far {
    target: Mag,
    last: Mag,
}

impl Far {
    fn new(p: u64) -> Far {
        Far { target: Mag::pow2(-(p as i64 / order(p) as i64) + 2), last: Mag::INF }
    }
    fn skip<T: Num>(&mut self, a: &T, others: &[&T]) -> bool {
        let d = others.iter().fold(Mag::ZERO, |m, b| m.max(a.sub(b, 40).upper())).div(a.upper());
        // (no longer falling: `Stop` must see it)
        let falls = d.mul_u64(2) < self.last || self.last.is_inf();
        self.last = d;
        falls && d > self.target
    }
}

/// (mean, deviations, rho) of x, y, z and a point of weight w (0, 2 or, with p = z, 2 more of z).
struct Mean<T> {
    a: T,
    z: Vec<T>,
    rho: Mag,
}

fn mean<T: Num>(pts: &[&T], weights: &[i64], p: u64) -> Option<Mean<T>> {
    let mut s = T::from_ball(Ball::zero());
    for (x, w) in pts.iter().zip(weights) {
        s = s.add(&x.mul_small(*w, p), p);
    }
    let a = s.div_small(weights.iter().sum(), p);
    let mut z = Vec::new();
    let mut rho = Mag::ZERO;
    for x in pts {
        let d = a.sub(x, p).div(&a, p)?;
        rho = rho.max(d.upper());
        z.push(d);
    }
    if rho.is_inf() {
        return None;
    }
    Some(Mean { a, z, rho })
}

/// E2, E3 of three deviations as p_2, p_3 (Carlson 1995, eq. 13).
fn sym3<T: Num>(z: &[T], p: u64) -> [T; 2] {
    let xy = z[0].mul(&z[1], p);
    [xy.sub(&z[2].sqr(p), p), xy.mul(&z[2], p).mul_small(-1, p)]
}

/// E2, ..., E5 of X, Y, Z, P, P as p_2, ..., p_5 (Carlson 1995, eq. 30, 31).
fn sym5<T: Num>(x: &T, y: &T, z: &T, q: &T, p: u64) -> [T; 4] {
    let xyz = x.mul(y, p).mul(z, p);
    let q2 = q.sqr(p);
    let q3 = q2.mul(q, p);
    let e2 = x.mul(y, p).add(&x.add(y, p).mul(z, p), p).sub(&q2.mul_small(3, p), p);
    let e2q = e2.mul(q, p);
    let e3 = xyz.add(&e2q.shift(1), p).add(&q3.shift(2), p);
    let e4 = xyz.shift(1).add(&e2q, p).add(&q3.mul_small(3, p), p).mul(q, p);
    let e5 = xyz.mul(&q2, p);
    [e2, e3.mul_small(-1, p), e4, e5.mul_small(-1, p)]
}

/// a^2 + lambda = (a+b)(a+c): the next roots. `pair`: a and b are conjugate and c is real, exactly; so are the next.
fn step<T: Num>(a: &T, b: &T, c: &T, pair: bool, p: u64) -> Option<[T; 3]> {
    let real = |x: T| if pair { x.known_real() } else { x };
    let ab = real(a.add(b, p)).sqrt(p)?;
    let ac = a.add(c, p).sqrt(p)?;
    let bc = b.add(c, p).sqrt(p)?;
    Some([ab.mul(&ac, p).shift(-1), ab.mul(&bc, p).shift(-1), real(ac.mul(&bc, p).shift(-1))])
}

/// A^(-3/2) S
fn three_halves<T: Num>(a: &T, s: &T, p: u64) -> Option<T> {
    s.div(&a.mul(&a.sqrt(p)?, p), p)
}

/// RF(a^2, b^2, c^2) and, if asked, RD(a^2, b^2, c^2). `pair`: see `step`. When the points come together beside the cut,
/// they are turned to its other side by the factor -1 (SPEC.md, "Turning"), or the disc about their mean would meet it.
pub(crate) fn rf_rd<T: Num>(roots: [T; 3], pair: bool, want_f: bool, want_d: bool, p: u64) -> Option<(Option<T>, Option<T>)> {
    let [mut a, mut b, mut c] = roots;
    let (mut stop_f, mut stop_d) = (Stop::new(p), Stop::new(p));
    let (mut f, mut d) = (None, None);
    let mut sum = T::from_ball(Ball::zero());
    let mut far = Far::new(p);
    // the given roots are i^quarter (a, b, c), so RF = i^-quarter RF(now), RD = i^quarter RD(now)
    let mut quarter = 0i64;
    for m in 0..max_steps(p) {
        sagebrush_interrupt::check();
        if !(a.finite() && b.finite() && c.finite()) {
            return None;
        }
        let skip = far.skip(&c, &[&a, &b]);
        let [x, y, z] = if skip { [T::one(), T::one(), T::one()] } else { [a.sqr(p), b.sqr(p), c.sqr(p)] };
        if want_f && f.is_none() && !skip {
            if let Some(g) = mean(&[&x, &y, &z], &[1, 1, 1], p) {
                if stop_f.now(g.rho, g.a.disc_off_cut(g.rho)) {
                    f = Some(series(&sym3(&g.z, p), (g.rho, im_of(&g.z)), false, p, p)?.div(&g.a.sqrt(p)?, p)?);
                }
            }
        }
        if want_d && d.is_none() && !skip {
            if let Some(g) = mean(&[&x, &y, &z], &[1, 1, 3], p) {
                if stop_d.now(g.rho, g.a.disc_off_cut(g.rho)) {
                    let s = series(&sym5(&g.z[0], &g.z[1], &g.z[2], &g.z[2], p), (g.rho, im_of(&g.z)), true, p, p)?;
                    d = Some(three_halves(&g.a, &s, p)?.shift(-2 * m as i64).add(&sum, p));
                }
            }
        }
        if f.is_some() >= want_f && d.is_some() >= want_d {
            return Some((f.map(|f| f.quarters(-quarter)), d.map(|d| d.quarters(quarter))));
        }
        if want_d && d.is_none() {
            // 3 / (c (c+a)(c+b)) 4^-m
            let den = c.mul(&c.add(&a, p).mul(&c.add(&b, p), p), p);
            sum = sum.add(&T::one().mul_small(3, p).div(&den, p)?.shift(-2 * m as i64), p);
        }
        [a, b, c] = step(&a, &b, &c, pair, p)?;
        let k = T::beside_cut(&[&a, &b, &c]);
        if k != 0 {
            [a, b, c] = [a, b, c].map(|r| r.quarters(-k));
            f = f.map(|f| f.quarters(k));
            d = d.map(|d| d.quarters(-k));
            sum = sum.quarters(-k);
            quarter += k;
        }
    }
    None
}

/// sum_k (-e)^k/(2k+1) = RC(1, 1+e), |e| < 1/2, with a remainder below 2^-goal.
fn atan_series<T: Num>(e: &T, goal: u64, p: u64) -> Option<T> {
    let r = e.upper();
    if r >= Mag::pow2(-1) {
        return None;
    }
    let (goal, eta) = (Mag::pow2(-(goal as i64)), e.im_upper());
    let ne = e.mul_small(-1, p);
    // the terms from k on: r^k/((2k+1)(1-r)) <= r^k, the imaginary parts sum_j j r^(j-1) eta/(2j+1) <= r^(k-1) eta
    let (mut sum, mut pw, mut bound, mut k) = (T::one(), T::one(), Mag::pow2(0), 1i64);
    while (bound.mul(r) > goal || (bound > goal && !eta.is_zero())) && k < 2 * p as i64 + 8 {
        pw = pw.mul(&ne, p);
        sum = sum.add(&pw.div_small(2 * k + 1, p), p);
        bound = bound.mul(r);
        k += 1;
    }
    Some(sum.add_errors(bound.mul(r), bound.mul(eta)))
}

/// RC(a^2, b^2).
pub(crate) fn rc<T: Num>(a: T, b: T, p: u64) -> Option<T> {
    let (mut a, mut b) = (a, b);
    let (mut stop, mut far) = (Stop::new(p), Far::new(p));
    for _ in 0..max_steps(p) {
        sagebrush_interrupt::check();
        if !(a.finite() && b.finite()) {
            return None;
        }
        // RC(x, y) = RC(1, y/x)/sqrt(x); x can only be 0 at the first step
        let skip = far.skip(&a, &[&b]) || a.is_zero();
        if skip {
            // (`Stop` compares with the step before; e is about 2 d)
            stop.last = far.last.mul_2exp(1);
        }
        if let Some(q) = if skip { None } else { b.div(&a, p) } {
            let e = q.sqr(p).sub(&T::one(), p);
            if stop.now(e.upper(), q.right()) {
                return atan_series(&e, p, p)?.div(&a, p);
            }
        }
        let g = a.add(&b, p).shift(-1);
        // the product's argument is inside (-pi, pi); its enclosure may still meet the cut
        b = match b.mul(&g, p).sqrt(p) {
            Some(r) => r,
            None => b.sqrt(p)?.mul(&g.sqrt(p)?, p),
        };
        a = g;
    }
    None
}

/// RC(1, v)
fn rc_one<T: Num>(v: &T, p: u64) -> Option<T> {
    let e = v.sub(&T::one(), p);
    if e.upper() <= Mag::pow2(-3) {
        atan_series(&e, p, p)
    } else {
        rc(T::one(), v.sqrt(p)?, p)
    }
}

/// Bits of rho wanted before `far_p`: a step costs an RC, some hundreds of products, and a term of its series about 5.
fn far_bits(p: u64) -> i64 {
    (p / (5 * order(p))).max(6) as i64
}

/// RJ(x, y, z, w) for |w| > 2^8 |A|, A the mean of x, y, z and rho <= 1/16: 3/(2 (w-A) sqrt A) sum T_N k_N with
/// k_0 = 2 - 2 sqrt(A) RC(A, w), k_N = 2/(2N+1) - u k_{N-1}, u = A/(w-A) (SPEC.md, "Large p").
/// `pair`: x and y are conjugate, z is real; then so are A and the symmetric functions, exactly.
fn far_p<T: Num>(x: &T, y: &T, z: &T, w: &T, pair: bool, goal: u64, p: u64) -> Option<T> {
    let mut g = mean(&[x, y, z], &[1, 1, 1], p)?;
    if g.rho > Mag::pow2(-4) || w.low() <= g.a.upper().mul_2exp(8) || !g.a.disc_off_cut(g.rho) {
        return None;
    }
    let goal = Mag::pow2(-(goal as i64));
    let (mut e, mut eta) = (sym3(&g.z, p), im_of(&g.z));
    if pair {
        g.a = g.a.known_real();
        e = e.map(|e| e.known_real());
        eta = Mag::ZERO;
    }
    let ra = g.a.sqrt(p)?;
    let far = w.sub(&g.a, p);
    let u = g.a.div(&far, p)?;
    let mut k = T::one().sub(&ra.mul(&rc(ra.clone(), w.sqrt(p)?, p)?, p), p).shift(1);
    let mut t = vec![T::one()];
    let mut sum = k.clone();
    let mut pw = Mag::pow2(0);
    let mut n = 1u64;
    let limit = 4 * p + 16;
    loop {
        // from the term n on: |k_N| <= kappa, |Im k_N| <= iota
        let kappa = k.upper().max(Mag::pow2(0));
        let iota = Ord::min(kappa, k.im_upper().max(u.im_upper().mul(kappa).mul_2exp(1)));
        let (all, im) = (pw.mul(g.rho).mul_u64(2 * (n + 1)), pw.mul_u64(2 * n * (n + 1)));
        if (all <= goal && (im <= goal || eta.is_zero())) || n >= limit {
            let s = sum.add_errors(all.mul(kappa), im.mul(eta).mul(kappa).add(all.mul(iota)));
            return s.mul_small(3, p).shift(-1).div(&far.mul(&ra, p), p);
        }
        k = T::one().shift(1).div_small(2 * n as i64 + 1, p).sub(&u.mul(&k, p), p);
        let tn = next_t(&e, &t, p);
        sum = sum.add(&tn.mul(&k, p), p);
        t.push(tn);
        pw = pw.mul(g.rho);
        n += 1;
    }
}

/// RJ(a^2, b^2, c^2, w), q = sqrt(w). (w is carried along: q^2 would lose a small real part.) The caller has checked the domain (SPEC.md, "RJ"); an enclosure of
/// p' or 1+e that meets the cut gives `None`.
pub(crate) fn rj<T: Num>(roots: [T; 3], pair: bool, w: T, p: u64) -> Option<T> {
    let [mut a, mut b, mut c] = roots;
    let (mut q, mut w) = (w.sqrt(p)?, w);
    let mut stop = Stop::new(p);
    let mut sum = T::from_ball(Ball::zero());
    let mut far = Far::new(p);
    let mut last = Mag::INF;
    for m in 0..max_steps(p) {
        sagebrush_interrupt::check();
        if !(a.finite() && b.finite() && c.finite() && q.finite()) {
            return None;
        }
        let g = if far.skip(&q, &[&a, &b, &c]) { None } else { mean(&[&a.sqr(p), &b.sqr(p), &c.sqr(p), &w], &[1, 1, 1, 2], p) };
        if let Some(g) = g {
            if stop.now(g.rho, g.a.disc_off_cut(g.rho)) {
                let s = series(&sym5(&g.z[0], &g.z[1], &g.z[2], &g.z[3], p), (g.rho, im_of(&g.z)), true, p, p)?;
                return Some(three_halves(&g.a, &s, p)?.shift(-2 * m as i64).add(&sum, p));
            }
        }
        // (near enough, or no longer falling, as for wide balls)
        let gap = a.sub(&b, 40).upper().max(a.sub(&c, 40).upper()).div(a.upper());
        let near = gap <= Mag::pow2(-far_bits(p) - 1) || (gap.mul_u64(4) >= last.mul_u64(3) && gap <= Mag::pow2(-6));
        last = gap;
        if near && q.low() > a.upper().mul_2exp(3) {
            if let Some(v) = far_p(&a.sqr(p), &b.sqr(p), &c.sqr(p), &w, pair, p, p) {
                return Some(v.shift(-2 * m as i64).add(&sum, p));
            }
        }
        let real = |x: T| if pair { x.known_real() } else { x };
        let (ab, a_b) = (real(a.mul(&b, p)), real(a.add(&b, p)));
        let lambda = ab.add(&a_b.mul(&c, p), p);
        let far_q = q.low() > a.upper().max(b.upper()).max(c.upper()).mul_2exp(3);
        // (q+a)(q+b) = w + q (a+b) + ab, where it can't cancel
        let qq = if far_q { w.add(&q.mul(&a_b, p), p).add(&ab, p) } else { q.add(&a, p).mul(&q.add(&b, p), p) };
        let d = qq.mul(&q.add(&c, p), p);
        let pl = w.add(&lambda, p);
        // 1+e = 2 q (w + lambda)/d = 2 - 2 (q^2 (a+b+c) + abc)/d, the second where it is near 2
        let v = if far_q {
            let s = w.mul(&a_b.add(&c, p), p).add(&ab.mul(&c, p), p);
            T::one().sub(&s.div(&d, p)?, p).shift(1)
        } else {
            q.mul(&pl, p).shift(1).div(&d, p)?
        };
        sum = sum.add(&rc_one(&v, p)?.mul_small(6, p).div(&d, p)?.shift(-2 * m as i64), p);
        [a, b, c] = step(&a, &b, &c, pair, p)?;
        q = pl.sqrt(p)?.shift(-1);
        w = pl.shift(-2);
    }
    None
}

#[cfg(test)]
mod tests {
    use super::*;
    use sagebrush_ball::CBall;

    fn q(n: i64, d: i64) -> Ball {
        Ball::from_i64(n).div(&Ball::from_i64(d), 400).unwrap()
    }
    fn c(re: (i64, i64), im: (i64, i64)) -> CBall {
        CBall::new(q(re.0, re.1), q(im.0, im.1))
    }
    /// The short sum contains the long one, and its remainder is what makes it so: each part's radius is above the
    /// difference, and at most `slack` bits above.
    fn covers(short: &CBall, long: &CBall, slack: i64) {
        for (s, l) in [(&short.re, &long.re), (&short.im, &long.im)] {
            let (m, e) = s.mid();
            let off = Ball::exact(m, e).sub(l, 400);
            assert!(s.contains(l), "{s} {l}");
            assert!(s.rad().top() <= off.upper_abs().top() + slack, "{s} {l}");
        }
    }

    /// Deviations with sum 0 (weights 1, 1, 1 or 1, 1, 1, 2), nearly real so that the two parts differ much.
    #[test]
    fn remainders_of_the_series() {
        for tiny in [1, 1 << 40] {
            for goal in [4, 8, 14, 22, 40] {
                let (x, y) = (c((1, 8), (1, 9 * tiny)), c((1, 9), (1, 11 * tiny)));
                let z = x.add(&y, 400).neg();
                let dev = [x.clone(), y.clone(), z];
                let bound = (dev[2].upper_abs(), im_of(&dev));
                let e = sym3(&dev, 400);
                covers(&series(&e, bound, false, goal, 400).unwrap(), &series(&e, bound, false, 300, 400).unwrap(), 16);
                let w = c((1, 7), (1, 10 * tiny));
                let r = x.add(&y, 400).add(&w, 400).mul_2exp(-1).neg();
                let bound = (r.upper_abs(), im_of(&[x.clone(), y.clone(), w.clone(), r.clone()]));
                let e = sym5(&x, &y, &w, &r, 400);
                covers(&series(&e, bound, true, goal, 400).unwrap(), &series(&e, bound, true, 300, 400).unwrap(), 20);
                for e in [c((-1, 3), (1, 5 * tiny)), c((1, 3), (-1, 7 * tiny))] {
                    covers(&atan_series(&e, goal, 400).unwrap(), &atan_series(&e, 300, 400).unwrap(), 12);
                }
            }
        }
    }

    /// Close together the first term left out is nearly all of the remainder: a bound of one order less would fail.
    #[test]
    fn remainders_at_small_deviations() {
        let k = 1 << 12;
        for (i, tiny) in [(1, 1), (1, 1 << 30), (0, 1)] {
            let (x, y) = (c((1, k), (i, 2 * k * tiny)), c((1, 2 * k), (-i, k * tiny)));
            let dev = [x.clone(), y.clone(), x.add(&y, 400).neg()];
            let bound = (dev[2].upper_abs().max(dev[0].upper_abs()), im_of(&dev));
            let e = sym3(&dev, 400);
            let one = CBall::one();
            let pts = dev.each_ref().map(|z| one.sub(z, 400));
            for goal in [4, 14, 30, 40, 55, 66] {
                covers(&series(&e, bound, false, goal, 400).unwrap(), &series(&e, bound, false, 300, 400).unwrap(), 24);
                let f = |goal| far_p(&pts[0], &pts[1], &pts[2], &c((900, 1), (1, tiny)), false, goal, 400).unwrap();
                covers(&f(goal), &f(300), 40);
            }
        }
        // x, y, z beside the cut, nearer to it than to each other
        let z = |x: i64| c((-1000 - x, 1000), (1, 1 << 20));
        assert!(far_p(&z(0), &z(1), &z(2), &c((0, 1), (900, 1)), false, 20, 400).is_none());
    }

    /// `far_p`: its remainder at several lengths, against the duplication without it.
    #[test]
    fn remainder_for_large_p() {
        for tiny in [1, 1 << 40] {
            for w in [c((900, 1), (1, tiny)), c((-900, 1), (1, tiny)), c((3, 1), (2000, 1))] {
                let (x, y, z) = (c((1, 1), (1, 40 * tiny)), c((21, 20), (1, 50 * tiny)), c((22, 21), (0, 1)));
                let f = |goal| far_p(&x, &y, &z, &w, false, goal, 400).unwrap();
                let long = f(300);
                for goal in [2, 6, 12, 20, 40] {
                    covers(&f(goal), &long, 24);
                }
                // the theorem itself: RJ(x, y, z, w) = RJ(x', y', z', w')/4 + 6 RC(1, 1+e)/d, |w'| above 200 there
                let r = |v: &CBall| Num::sqrt(v, 400).unwrap();
                let j = rj([r(&x), r(&y), r(&z)], false, w.clone(), 60).unwrap();
                assert!(j.overlaps(&long) && j.re.rel_accuracy_bits() > 40, "{} {}", j.re, long.re);
            }
        }
        // imaginary parts of the deviations alone: A and w are real
        let (x, y, z, w) = (c((1, 1), (1, 1 << 40)), c((21, 20), (-1, 1 << 40)), c((22, 21), (0, 1)), c((900, 1), (0, 1)));
        let f = |goal| far_p(&x, &y, &z, &w, false, goal, 400).unwrap();
        for goal in [2, 6, 12, 20, 40] {
            covers(&f(goal), &f(300), 24);
        }
        // not where it isn't proved: x, y, z too far apart, w too near
        let one = c((1, 1), (0, 1));
        assert!(far_p(&one, &one, &c((5, 4), (0, 1)), &c((9000, 1), (0, 1)), false, 20, 400).is_none());
        assert!(far_p(&one, &one, &one, &c((200, 1), (0, 1)), false, 20, 400).is_none());
    }

    /// The limit of the steps at the ends of the exponents, at one precision (the callers would try higher ones, with a
    /// higher limit): more than 26 steps are needed at 80 bits, more than 60 at 10,649.
    #[test]
    fn steps_at_the_ends() {
        let k = 1i64 << 29;
        let r = |e: i64| CBall::real(Ball::one().mul_2exp(e));
        for p in [80, 10_649] {
            for v in [[r(k), r(-k), r(-k)], [r(-k), r(k), r(-k)], [r(-k), r(-k), r(k)]] {
                let (f, d) = rf_rd(v.clone(), false, true, true, p).unwrap();
                for x in [f.unwrap(), d.unwrap(), rj(v.clone(), false, r(3), p).unwrap(), rc(v[0].clone(), v[1].clone(), p).unwrap()] {
                    assert!(x.re.rel_accuracy_bits() > p as i64 / 2, "{p} {}", x.re);
                }
            }
        }
    }

    /// The points are turned after RD is found and before RF is (and never when RD is asked alone).
    #[test]
    fn turning_between_the_results() {
        for up in [1, -1] {
            let w = c((-857, 1000), (515 * up, 1000));
            let z = w.mul(&c((10_122, 10_000), (0, 1)), 400);
            let r = |x: &CBall| Num::sqrt(x, 80).unwrap();
            let v = [r(&w), r(&w), r(&z)];
            let (f, d) = rf_rd(v.clone(), false, true, true, 80).unwrap();
            let (f1, d1) = (rf_rd(v.clone(), false, true, false, 80).unwrap().0, rf_rd(v, false, false, true, 80).unwrap().1);
            for (x, y) in [(f, f1), (d, d1)] {
                let (x, y) = (x.unwrap(), y.unwrap());
                assert!(x.overlaps(&y) && x.re.rel_accuracy_bits() > 50, "{} {} {} {}", x.re, x.im, y.re, y.im);
            }
        }
    }

    /// Beside the cut the disc about the mean reaches over it.
    #[test]
    fn disc_and_the_cut() {
        let z = c((-1, 1), (1, 100));
        assert!(z.disc_off_cut(Mag::pow2(-7)) && !z.disc_off_cut(Mag::pow2(-6)));
        assert!(c((1, 1), (0, 1)).disc_off_cut(Mag::pow2(-1)) && !c((1, 1), (0, 1)).disc_off_cut(Mag::pow2(0)));
        assert!(!c((-1, 1), (100, 1)).disc_off_cut(Mag::pow2(1)));
        assert!(Ball::one().disc_off_cut(Mag::pow2(-1)) && !Ball::one().disc_off_cut(Mag::pow2(0)));
    }
}
