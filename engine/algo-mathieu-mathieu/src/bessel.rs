//! Sequences of Bessel functions of the orders 0..=n at one argument, as [`X`]: values f and x f'. J and I by backward
//! recurrence with a normalising sum (Miller's algorithm), or forward from Hankel's expansions where that is stable; Y and K
//! forward. SPEC.md, "Bessel sequences".
use crate::elem::{dw, exp, f, ln, sincos_any, X};
use crate::tables::{EULER, TWO_PI};
use crate::dd::Dw;
use crate::{ask, Cancel, Error};

#[derive(Default)]
pub struct Seq {
    pub f: Vec<X>,
    /// x f'(x)
    pub d: Vec<X>,
}
/// from here on Hankel's expansions of the orders 0 and 1 reach e^(-2x) = 2^-115
const FAR: f64 = 40.0;

/// (4 nu^2 - 1^2)(4 nu^2 - 3^2) .. (4 nu^2 - (2k-1)^2)/(k! (8x)^k), k = 0, 1, .., until below 2^-112 (DLMF 10.17.1); x >= 40
fn hankel_terms(nu: usize, x: Dw) -> Vec<Dw> {
    let r = Dw::ONE.div(x.mul_f64(8.0));
    let mu = 4.0 * (nu * nu) as f64;
    let mut v = vec![Dw::ONE];
    let mut t = Dw::ONE;
    for k in 1..100 {
        let o = (2 * k - 1) as f64;
        t = t.mul(r).mul_f64(mu - o * o).div_f64(k as f64);
        v.push(t);
        if t.hi.abs() < 1.9e-34 {
            break;
        }
    }
    v
}
/// sum of v_k s^(k/2) over k = from, from + 2, .. with alternating signs
fn alternating(v: &[Dw], from: usize) -> Dw {
    let mut s = Dw::ZERO;
    for (i, t) in v.iter().skip(from).step_by(2).enumerate().rev().map(|(i, t)| (i, *t)).collect::<Vec<_>>() {
        s = if i % 2 == 0 { s.add(t) } else { s.sub(t) };
    }
    s
}
/// J_0, J_1, Y_0, Y_1 for x >= 40 (DLMF 10.17.3-4), with omega = x - pi/4 or x - 3 pi/4 expanded
fn far_jy(x: Dw) -> [Dw; 4] {
    let (s, c) = sincos_any(x);
    // 1/sqrt(pi x) = sqrt((2/pi)/(2x))
    let g = dw(TWO_PI).div(x.mul_f64(2.0)).sqrt();
    let (a, b) = (hankel_terms(0, x), hankel_terms(1, x));
    let (p0, q0, p1, q1) = (alternating(&a, 0), alternating(&a, 1), alternating(&b, 0), alternating(&b, 1));
    // sqrt 2 cos(x - pi/4) = c + s, sqrt 2 sin(x - pi/4) = s - c; for order 1: s - c and -(c + s)
    let (cp, sm) = (c.add(s), s.sub(c));
    [
        g.mul(p0.mul(cp).sub(q0.mul(sm))),
        g.mul(p1.mul(sm).add(q1.mul(cp))),
        g.mul(p0.mul(sm).add(q0.mul(cp))),
        g.mul(q1.mul(sm).sub(p1.mul(cp))),
    ]
}
/// e^-x I_0, e^-x I_1, e^x K_0, e^x K_1 for x >= 40 (DLMF 10.40.1-2)
fn far_ik(x: Dw) -> [Dw; 4] {
    // 1/sqrt(2 pi x) = sqrt((2/pi)/x)/2, sqrt(pi/(2x)) = 1/(x sqrt((2/pi)/x))
    let g = dw(TWO_PI).div(x).sqrt();
    let k = Dw::ONE.div(x.mul(g));
    let mut r = [Dw::ZERO; 4];
    for nu in 0..2 {
        let v = hankel_terms(nu, x);
        let (mut a, mut b) = (Dw::ZERO, Dw::ZERO);
        for (i, t) in v.iter().enumerate().rev() {
            b = b.add(*t);
            a = if i % 2 == 0 { a.add(*t) } else { a.sub(*t) };
        }
        r[nu] = g.mul(a).mul_f64(0.5);
        r[nu + 2] = k.mul(b);
    }
    r
}
/// The start of the backward recurrence: beyond n (and x for J) until the ratios f_k/f_(k-1) multiply to 2^-116, so that the
/// rest of the normalising sum is negligible too
fn start(n: usize, x: f64, osc: bool) -> usize {
    let mut k = if osc { n.max(x as usize) } else { n };
    let mut s = 0.0;
    while s < 116.0 {
        k += 1;
        let kf = k as f64;
        let r = x / (kf + if osc { (kf * kf - x * x).max(0.0) } else { kf * kf + x * x }.sqrt());
        s -= r.log2();
    }
    k + 1
}
/// Unnormalised backward recurrence f_(k-1) = (2k/x) f_k -+ f_(k+1) (DLMF 10.6.1, 10.29.1) down to 0; returns f_0..f_n and
/// f_0 + 2 sum f_2k (J) or f_0 + 2 sum f_k (I), sum_(k>=1) c_k f_2k, c_k = (-1)^k/k (J) or 1/k (I), and for J the sum
/// -f_1 - sum_(k>=1) (-1)^k f_(2k+1) (2k+1)/(k (k+1))
fn backward(n: usize, x: X, osc: bool, cancel: Cancel) -> Result<(Vec<X>, X, X, X), Error> {
    let top = start(n, x.to_f64(), osc);
    let tx = X::new(f(2.0)).div(x);
    let mut v = vec![X::ZERO; n + 1];
    let (mut a, mut b) = (X::ZERO, X::ONE); // f_(k+1), f_k
    let (mut s, mut t, mut u) = (X::ZERO, X::ZERO, X::ZERO);
    let over = |b: X, c: f64| X { m: b.m.div_f64(c), e: b.e };
    let mut k = top;
    loop {
        ask(k, cancel)?;
        if k <= n {
            v[k] = b;
        }
        if k > 0 && (!osc || k % 2 == 0) {
            s = s.add(b);
        }
        if k > 0 && k % 2 == 0 {
            let j = k / 2;
            t = t.add(over(b, if osc && j % 2 == 1 { -(j as f64) } else { j as f64 }));
        }
        if osc && k % 2 == 1 {
            let j = k / 2;
            let v = if j == 0 { b } else { over(b.mulf(k as f64), (j * (j + 1)) as f64) };
            u = if j % 2 == 0 { u.sub(v) } else { u.add(v) };
        }
        if k == 0 {
            break;
        }
        let c = tx.mulf(k as f64).mul(b);
        let next = if osc { c.sub(a) } else { c.add(a) };
        (a, b) = (b, next);
        k -= 1;
    }
    let s = s.mulf(2.0).add(b);
    Ok((v, s, t, u))
}
fn forward(n: usize, x: X, f0: X, f1: X, osc: bool, sign: f64, cancel: Cancel) -> Result<Vec<X>, Error> {
    let tx = X::new(f(2.0)).div(x);
    let mut v = Vec::with_capacity(n + 1);
    v.push(f0);
    if n > 0 {
        v.push(f1);
    }
    for k in 1..n {
        ask(k, cancel)?;
        let c = tx.mulf(sign * k as f64).mul(v[k]);
        v.push(if osc { c.sub(v[k - 1]) } else { c.add(v[k - 1]) });
    }
    Ok(v)
}
/// ln(x/2) + gamma
fn log_half(x: X) -> Dw {
    ln(x.mulf(0.5)).add(dw(EULER))
}
fn scale(v: &mut [X], g: X, cancel: Cancel) -> Result<(), Error> {
    for (k, x) in v.iter_mut().enumerate() {
        ask(k, cancel)?;
        *x = x.mul(g);
    }
    Ok(())
}
/// of(k) for k = 0..=n
fn each(n: usize, cancel: Cancel, of: impl Fn(usize) -> X) -> Result<Vec<X>, Error> {
    let mut v = Vec::with_capacity(n + 1);
    for k in 0..=n {
        ask(k, cancel)?;
        v.push(of(k));
    }
    Ok(v)
}
/// J of the orders 0..=n, and Y if asked for; 0 < x <= 2^44, n >= 1
pub fn jy(n: usize, x: X, want_y: bool, cancel: Cancel) -> Result<(Seq, Option<Seq>), Error> {
    let n1 = n + 1; // (one more for the derivatives)
    let xf = x.to_f64();
    let xd = x.to_dw();
    let far = if xf >= FAR { Some(far_jy(xd)) } else { None };
    let mut y = None;
    let j = match far {
        Some(w) if n1 as f64 <= xf => forward(n1, x, X::new(w[0]), X::new(w[1]), true, 1.0, cancel)?,
        _ => {
            let (mut v, s, t, u) = backward(n1, x, true, cancel)?;
            let g = X::ONE.div(s); // 1 = J_0 + 2 J_2 + 2 J_4 + .. (DLMF 10.12.4)
            scale(&mut v, g, cancel)?;
            if want_y && far.is_none() {
                // DLMF 10.23.16, and Y_1 = -Y_0' from it term by term with 2 J_2k' = J_(2k-1) - J_(2k+1):
                // Y_1 = (2/pi) (L J_1 - J_0/x + sum (-1)^k (J_(2k-1) - J_(2k+1))/k), and that sum by the order of J is u
                let l = X::new(log_half(x));
                let p = X::new(dw(TWO_PI));
                let y0 = p.mul(l.mul(v[0]).sub(t.mul(g).mulf(2.0)));
                y = Some([y0, p.mul(l.mul(v[1]).sub(v[0].div(x)).add(u.mul(g)))]);
            }
            v
        }
    };
    if let Some(w) = far {
        y = Some([X::new(w[2]), X::new(w[3])]);
    }
    let y = match y {
        Some([a, b]) if want_y => {
            let v = forward(n1, x, a, b, true, 1.0, cancel)?;
            // x Y' = x Y_(k-1) - k Y_k (DLMF 10.6.2)
            let d = each(n, cancel, |k| if k == 0 { x.mul(v[1]).neg() } else { x.mul(v[k - 1]).sub(v[k].mulf(k as f64)) })?;
            Some(Seq { f: v, d })
        }
        _ => None,
    };
    // x J' = k J_k - x J_(k+1) (DLMF 10.6.2)
    let d = each(n, cancel, |k| j[k].mulf(k as f64).sub(x.mul(j[k + 1])))?;
    Ok((Seq { f: j, d }, y))
}
/// e^x K_0(x) for 2 <= x < 40: DLMF 10.39.6 and Tricomi's U with a = 1/2 + n, b = 1. U_(n-1) = 2(n + x) U_n - (n + 1/2)^2 U_(n+1)
/// (13.3.7), U is the minimal solution, and sum_n ((1/2)_n)^2/n! U_n = (2x)^(-1/2); all terms are positive.
/// (Derivation 2 in the SPEC.md of spf.bessel-int, mu = 0.) Returns also K_1/K_0.
fn mid_k(x: Dw) -> (Dw, Dw) {
    let n = ((x.hi + 80.0) * (x.hi + 80.0) / (8.0 * x.hi)) as usize + 2;
    let mut r = Dw::ZERO; // U_(k+1)/U_k
    let mut s = Dw::ONE;
    for k in (1..=n).rev() {
        let c = (k as f64 + 0.5) * (k as f64 + 0.5);
        r = Dw::ONE.div(x.add_f64(k as f64).mul_f64(2.0).sub(r.mul_f64(c)));
        let c = (k as f64 - 0.5) * (k as f64 - 0.5);
        s = r.mul(s).mul_f64(c).div_f64(k as f64).add_f64(1.0);
    }
    // sqrt(pi/(2x))/S
    let g = Dw::ONE.div(x.mul(dw(TWO_PI)).sqrt().mul(s));
    (g, Dw::ONE.add(Dw::from_f64(0.5).sub(r.mul_f64(0.25)).div(x)))
}
/// I of the orders 0..=n, and K if asked for; 0 < x <= 2^44, n >= 1
pub fn ik(n: usize, x: X, want_k: bool, cancel: Cancel) -> Result<(Seq, Option<Seq>), Error> {
    let n1 = n + 1;
    let xf = x.to_f64();
    let xd = x.to_dw();
    let e = exp(xd);
    let far = if xf >= FAR { Some(far_ik(xd)) } else { None };
    let mut k01 = None;
    let i = match far {
        Some(w) if (n1 as f64) * (n1 as f64) <= 4.0 * xf => forward(n1, x, X::new(w[0]).mul(e), X::new(w[1]).mul(e), false, -1.0, cancel)?,
        _ => {
            let (mut v, s, t, _) = backward(n1, x, false, cancel)?;
            let g = e.div(s); // e^x = I_0 + 2 I_1 + 2 I_2 + .. (DLMF 10.35.5)
            scale(&mut v, g, cancel)?;
            if want_k && xf < 2.0 {
                // DLMF 10.44.5, and K_1 from the Wronskian 10.28.2: (1/x - I_1 K_0)/I_0
                let k0 = t.mul(g).mulf(2.0).sub(X::new(log_half(x)).mul(v[0]));
                k01 = Some([k0, X::ONE.div(x).sub(v[1].mul(k0)).div(v[0])]);
            }
            v
        }
    };
    let k = if want_k {
        let [a, b] = match (k01, far) {
            (Some(w), _) => w,
            (_, Some(w)) => [X::new(w[2]).div(e), X::new(w[3]).div(e)],
            _ => {
                let (g, q) = mid_k(xd);
                [X::new(g).div(e), X::new(g.mul(q)).div(e)]
            }
        };
        let v = forward(n1, x, a, b, false, 1.0, cancel)?;
        // x K' = -(x K_(k-1) + k K_k) (DLMF 10.29.2)
        let d = each(n, cancel, |k| if k == 0 { x.mul(v[1]).neg() } else { x.mul(v[k - 1]).add(v[k].mulf(k as f64)).neg() })?;
        Some(Seq { f: v, d })
    } else {
        None
    };
    // x I' = k I_k + x I_(k+1) (DLMF 10.29.2)
    let d = each(n, cancel, |k| i[k].mulf(k as f64).add(x.mul(i[k + 1])))?;
    Ok((Seq { f: i, d }, k))
}
