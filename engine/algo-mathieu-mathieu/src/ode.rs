//! One Taylor step for w'' = (p C(x) - m) w with C = cos 2x or cosh 2x
use crate::dd::Dw;
use crate::elem::X;

pub struct Ode {
    pub p: Dw,
    pub m: Dw,
    /// cosh 2x instead of cos 2x
    pub hyperbolic: bool,
}
impl Ode {
    /// (w, w') at x0 + h from (w, w') at x0, with c = C(x0) and s = sin 2x0 or sinh 2x0. For h sqrt|p C - m| <= 2 and |h| <= 1/4
    /// the terms fall below 2^-110 within the loop's 60.
    pub fn step(&self, c: Dw, s: Dw, w: X, dw: X, h: Dw) -> (X, X) {
        let g0 = self.p.mul(c).sub(self.m);
        if h.hi.abs() < 1e-40 {
            // the next terms are smaller by h^2 (|p| + |m|) < 1e-70
            let hx = X::new(h);
            return (w.add(dw.mul(hx)), dw.add(w.mul(hx).mul(X::new(g0))));
        }
        // g_i h^(i+2), the Taylor coefficients of p C - m
        let h2 = h.sqr();
        let mut g = Vec::with_capacity(40);
        g.push(g0.mul(h2));
        let (mut c, mut s) = (self.p.mul(c).mul(h2), self.p.mul(s).mul(h2));
        let scale = g[0].hi.abs() + 1e-30 * c.hi.abs();
        for i in 1..40 {
            let u = h.mul_f64(2.0).div_f64(i as f64);
            let t = u.mul(s);
            (c, s) = (if self.hyperbolic { t } else { t.neg() }, u.mul(c));
            g.push(c);
            if c.hi.abs() + s.hi.abs() < 1e-34 * scale {
                break;
            }
        }
        // y_j = w^(j)/j! h^j with a common exponent
        let d1 = dw.mul(X::new(h));
        let e = if w.is_zero() { d1.e } else if d1.is_zero() { w.e } else { w.e.max(d1.e) };
        let mut y = Vec::with_capacity(64);
        y.push(w.at(e));
        y.push(d1.at(e));
        let (mut a, mut b) = (y[0].add(y[1]), y[1]);
        let mut quiet = 0;
        for j in 0..60 {
            let mut t = Dw::ZERO;
            for i in 0..=j.min(g.len() - 1) {
                t = t.add(g[i].mul(y[j - i]));
            }
            let t = t.div_f64(((j + 1) * (j + 2)) as f64);
            y.push(t);
            a = a.add(t);
            let d = t.mul_f64((j + 2) as f64);
            b = b.add(d);
            quiet = if d.hi.abs() <= 1e-33 * b.hi.abs() && t.hi.abs() <= 1e-33 * a.hi.abs() { quiet + 1 } else { 0 };
            if quiet == 3 {
                break;
            }
        }
        let fix = |v: Dw| {
            let mut x = X::new(v);
            if !x.is_zero() {
                x.e += e;
            }
            x
        };
        (fix(a), fix(b).div(X::new(h)))
    }
}
