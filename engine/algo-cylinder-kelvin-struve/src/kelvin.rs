//! ber, bei, ker, kei of order 0 and their derivatives, for 0 < x <= 2^40, and their zeros. w = x e^(i pi/4);
//! ber + i bei = I_0(w), ker + i kei = K_0(w), ber' + i bei' = e^(i pi/4) I_1(w), ker' + i kei' = -e^(i pi/4) K_1(w).
//! The regions and the formulas are in SPEC.md, "Method".
use crate::complex::*;
use crate::elem::*;
use crate::tables::*;

/// K by the ascending series below, by the backward recurrence from there on
const K_SERIES: f64 = 8.25;
/// Everything by Hankel's expansions from here on
const FAR: f64 = 25.0;

/// ber, bei, ker, kei, ber', bei', ker', kei'
pub type All = [X; 8];

pub fn all(x: f64) -> All {
    if x < 1e-70 {
        tiny(x)
    } else if x < FAR {
        near(x)
    } else {
        far(x)
    }
}

/// ln(x/2) + gamma
fn log_gamma(x: f64) -> D {
    let (m, e) = frexp1(x);
    ln(D(m, 0.0)) + d(LN2).mulf((e - 1) as f64) + d(EULER)
}

/// The leading terms of the series; the next ones are below x^2 |ln x| of them
fn tiny(x: f64) -> All {
    let l = log_gamma(x);
    let one = X::new(D::ONE, 0);
    let y = X::of(x, D::ONE);
    let x2 = y.mulx(y);
    [
        one,
        x2.mul(D(0.25, 0.0)),
        X::new(-l, 0),
        X::new(-d(PI_2).scale(0.5), 0),
        x2.mulx(y).mul(D(-0.0625, 0.0)),
        y.mul(D(0.5, 0.0)),
        one.neg().over(x),
        X::new(y.m * l.scale(-2.0).addf(1.0).scale(0.25), y.e),
    ]
}

/// The ascending series, DLMF 10.65.2 and 10.65.5: with q = x^2/4, a_k = (iq)^k/k!^2 and h_k = 1 + 1/2 + .. + 1/k,
/// I_0 = sum a_k, K_0 = -(ln(x/2) + gamma + i pi/4) I_0 + sum h_k a_k, x d/dx a_k = 2k a_k. The odd terms are kept without the factor iq,
/// the sum of the even ones from k = 2 on without q^2 in the derivative.
fn near(x: f64) -> All {
    let q = D::prod(x, x).scale(0.25);
    let q2 = -q.sqr();
    let small_k = x < K_SERIES;
    // [even or odd k][sum a, sum 2k a, sum h a, sum 2k h a]
    let mut s = [[D::ONE, D::ZERO, D::ZERO, D::ZERO], [D::ONE, D(2.0, 0.0), D::ONE, D(2.0, 0.0)]];
    let (mut even, mut odd, mut h) = (D(-1.0, 0.0), D::ONE, D::ONE);
    // (q < 157: the terms fall by 1/2 or more from k = 18 on)
    for j in 1..60 {
        let k = (2 * j) as f64;
        // a_k/q^2 for the even ones, the sign included
        even = if j == 1 { D(-0.25, 0.0) } else { even * q2 };
        if j > 1 {
            let f = (k - 1.0) * k;
            even = even.divf(f).divf(f);
        }
        let f = k * (k + 1.0);
        odd = odd * q2;
        odd = odd.divf(f).divf(f);
        let (hk, hl) = (h + D(1.0, 0.0).divf(k), h + D::ONE.divf(k) + D::ONE.divf(k + 1.0));
        h = hl;
        for (v, (t, h, k)) in s.iter_mut().zip([(even, hk, k), (odd, hl, k + 1.0)]) {
            let u = t.mulf(2.0 * k);
            v[1] = v[1] + u;
            if small_k {
                v[2] = v[2] + t * h;
                v[3] = v[3] + u * h;
            }
            v[0] = v[0] + t;
        }
        if k * k > 2.0 * q.0 && even.0.abs() * q2.0.abs().max(1.0) * k * 8.0 < 1e-25 && odd.0.abs() * k * 8.0 < 1e-25 {
            break;
        }
    }
    // the even sums as they are: 1 + q^2 (..), q^2 (..)
    let qq = -q2;
    let e0 = ((s[0][0] - D::ONE) * qq).addf(1.0);
    let o = s[1];
    let ber = X::new(e0, 0);
    let bei = X::new(q * o[0], 0);
    let x_half = D(0.5 * x, 0.0);
    // (1/x) q^2 s = (x/4) q s, (1/x) q s = (x/4) s
    let berp = X::new((x_half * q * s[0][1]).scale(0.5), 0);
    let beip = X::new((x_half * o[1]).scale(0.5), 0);
    let k = if small_k {
        let l = log_gamma(x);
        let p4 = d(PI_2).scale(0.5);
        let ker = p4 * q * o[0] - l * e0 + s[0][2] * qq;
        let kei = q * (o[2] - l * o[0]) - p4 * e0;
        let kerp = -e0 + qq * (s[0][3] - l * s[0][1]) + p4 * q * o[1];
        let keip = o[3] - o[0] - l * o[1] - p4 * q * s[0][1];
        [X::new(ker, 0), X::new(kei, 0), X::new(kerp, 0).over(x), X::new((x_half * keip).scale(0.5), 0)]
    } else {
        middle(x)
    };
    [ber, bei, k[0], k[1], berp, beip, k[2], k[3]]
}

/// K_0(w), K_1(w) for 14 <= |w| + Re w, |w| < 25, by backward recurrence for Tricomi's U and its normalising sum: the function `middle` of
/// src/kernel.rs of the pack spf.bessel-complex at the order mu = 0 (its SPEC.md, Derivations 1 of `spf.bessel-int`, 2)
fn middle(x: f64) -> [X; 4] {
    let r = d(SQRT_1_2).mulf(x);
    let u = c(r, r);
    let w = x + r.0;
    let at = |b: f64| ((r.0 + b) * (r.0 + b) / (4.0 * w)) as i32 + 2; // (at most 45)
    let (far, near) = (at(52.0), at(22.0));
    let uf = u.lead();
    let (mut r, mut s) = (F(0.0, 0.0), F(1.0, 0.0));
    for n in (near + 1..=far).rev() {
        let (f, g) = (n as f64 + 0.5, n as f64 - 0.5);
        r = F(uf.0 + n as f64, uf.1).by(2.0).add(r.by(-f * f)).recip();
        s = r.mul(s).by(g * g / n as f64).add(F(1.0, 0.0));
    }
    let (mut r, mut s) = (r.dd(), s.dd());
    for n in (1..=near).rev() {
        let (f, g) = (n as f64 + 0.5, n as f64 - 0.5);
        r = (u.plus(n as f64).scale(2.0) - r.byf(f * f)).recip();
        s = (r * s).by(D(g * g, 0.0).divf(n as f64)).plus(1.0);
    }
    // K_0 e^w = sqrt(pi/(2w))/S, K_1/K_0 = 1 + (1/2 - r/4)/w
    let k0 = s.recip();
    let step = (C::ONE.scale(0.5) - r.scale(0.25)) * u.recip();
    times_k(x, k0, k0 * step.plus(1.0))
}

/// The numbers a e^(-w) sqrt(pi/(2w)) and -e^(i pi/4) b e^(-w) sqrt(pi/(2w)), as four parts
fn times_k(x: f64, a: C, b: C) -> [X; 4] {
    // e^(-w) w^(-1/2) = x^(-1/2) e^(-t) e^(-i (t + pi/8)), t = x/sqrt 2; pi/8 is a quarter of a quarter turn
    let t = d(SQRT_1_2).mulf(x);
    let p = quarters(t);
    let amp = X::new(D(x, 0.0), 0).rsqrt(d(SQRT_PI_2)).mul_exp(-t);
    let v = a * turn((-p).addf(-0.25));
    let v1 = b * turn((-p).addf(0.25));
    let f = |y: D| X::new(amp.m * y, amp.e);
    [f(v.re), f(v.im), f(-v1.re), f(-v1.im)]
}

/// sum over the even and the odd k of a_k(nu)/w^k, nu = 0 or 1 (DLMF 10.17.1), x >= 25
fn hankel_sums(four_nu2: f64, xi: C) -> (C, C) {
    let (mut s, mut t) = ([C::ONE, C::ZERO], C::ONE);
    let mut k = 1usize;
    while k <= 60 {
        let o = (2 * k - 1) as f64;
        // a_k/a_(k-1) = (4 nu^2 - (2k - 1)^2)/(8k); xi = 1/(8w)
        t = (t * xi).by(D(four_nu2 - o * o, 0.0).divf(k as f64));
        s[k & 1] = s[k & 1] + t;
        k += 1;
        if t.top() < 1e-6 {
            break;
        }
    }
    let (mut u, mut r, w) = (t.lead(), [F(0.0, 0.0); 2], xi.lead());
    // (at x = 25 the smallest term is 2^-72, at k = 50)
    while k <= 60 && u.top() > 1e-23 {
        let o = (2 * k - 1) as f64;
        let old = u.top();
        u = u.mul(w).by((four_nu2 - o * o) / k as f64);
        if u.top() >= old {
            break;
        }
        r[k & 1] = r[k & 1].add(u);
        k += 1;
    }
    (s[0] + r[0].dd(), s[1] + r[1].dd())
}

/// Hankel's expansions, DLMF 10.40.2 for K and 10.40.5 (upper signs) for I = e^w/sqrt(2 pi w) sum (-1)^k a_k/w^k +- (i/pi) K,
/// + for the order 0, - for the order 1
fn far(x: f64) -> All {
    let h = d(SQRT_1_2).divf(x).scale(0.125);
    let xi = c(h, -h);
    let (e0, o0) = hankel_sums(0.0, xi);
    let (e1, o1) = hankel_sums(4.0, xi);
    let k = times_k(x, e0 + o0, e1 + o1);
    let t = d(SQRT_1_2).mulf(x);
    let p = quarters(t);
    let amp = X::new(D(x, 0.0), 0).rsqrt(d(SQRT_2_PI).scale(0.5)).mul_exp(t);
    let v = (e0 - o0) * turn(p.addf(-0.25));
    let v1 = (e1 - o1) * turn(p.addf(0.25));
    let f = |y: D| X::new(amp.m * y, amp.e);
    // (i/pi) (a + ib) = (-b + ia)/pi. For the derivatives: e^(i pi/4) I_1 has -(i/pi) e^(i pi/4) K_1 = (i/pi) (ker' + i kei')
    let inv = d(TWO_PI_INV).scale(0.5);
    let g = |y: X| y.mul(inv);
    [f(v.re).add(g(k[1]).neg()), f(v.im).add(g(k[0])), k[0], k[1], f(v1.re).add(g(k[3]).neg()), f(v1.im).add(g(k[2])), k[2], k[3]]
}

/// t/pi - m for the asymptotic zeros sqrt(2) t of the eight functions, in the order of [`All`] (DLMF 10.70)
const SHIFT: [f64; 8] = [-0.375, 0.125, -0.625, -0.125, 0.375, -0.125, -0.375, 0.125];

/// The m-th positive zero of the function number `f`, 1 <= m <= 2^36: Newton's method; the last step is not rounded
pub fn zero(f: usize, m: u64) -> f64 {
    let t = (m as f64 + SHIFT[f]) * PI.0;
    // the next term of McMahon's expansion: (4 nu^2 - 1)/(16 t) with nu = 0 for the functions, 1 for the derivatives
    let e = if f < 4 { 1.0 } else { -3.0 } / (16.0 * t);
    let mut x = std::f64::consts::SQRT_2 * (t + e);
    let mut last = D(x, 0.0);
    for _ in 0..12 {
        let v = all(x);
        // f'' of w'' = i w - w'/x: ber'' = -bei - ber'/x, bei'' = ber - bei'/x, and the same for ker, kei
        let dv = match f {
            0..=3 => v[[4, 5, 6, 7][f]],
            4 | 6 => v[f - 3].neg().add(v[f].over(x).neg()),
            _ => v[f - 5].add(v[f].over(x).neg()),
        };
        // (never 0 at a point this close to a simple zero)
        let step = X { m: v[f].m.div(dv.m), e: v[f].e - dv.e };
        let step = step.m.scale(pow2(step.e));
        last = D(x, 0.0) - step;
        if !(last.0 > 0.0) || step.0.abs() <= 1e-10 * x.sqrt() {
            break;
        }
        x = last.0;
    }
    last.0
}
