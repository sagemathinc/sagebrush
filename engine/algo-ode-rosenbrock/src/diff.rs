//! f_y and f_t by differences (SPEC.md, "Differences").
use crate::System;

const EPS: f64 = f64::EPSILON;
/// longest increment / scale
const LONGEST: f64 = 1e-3;

pub(crate) struct Differences {
    central: bool,
    /// the factors begin here and don't fall below it
    start: f64,
    /// per column: increment / scale, kept from one Jacobian to the next
    factor: Vec<f64>,
}

/// What a difference quotient could not give.
pub(crate) enum Fail<E> {
    User(E),
    NotFinite,
}

pub(crate) fn eval<S: System>(s: &mut S, t: f64, y: &[f64], out: &mut [f64], calls: &mut usize) -> Result<bool, S::Error> {
    sagebrush_interrupt::check();
    *calls += 1;
    out.fill(0.0);
    s.rhs(t, y, out)?;
    Ok(out.iter().all(|x| x.is_finite()))
}

/// As `eval`, where the solution itself doesn't go.
pub(crate) fn trial<S: System>(s: &mut S, t: f64, y: &[f64], out: &mut [f64], calls: &mut usize) -> Result<bool, S::Error> {
    sagebrush_interrupt::check();
    *calls += 1;
    out.fill(0.0);
    s.trial(t, y, out)?;
    Ok(out.iter().all(|x| x.is_finite()))
}

impl Differences {
    pub fn new(n: usize, central: bool) -> Self {
        let start = if central { EPS.cbrt() } else { EPS.sqrt() };
        Differences { central, start, factor: vec![start; n] }
    }

    /// Makes all increments 100 times longer, up to the longest allowed. False: they were.
    pub fn longer(&mut self) -> bool {
        let old = self.start;
        self.start = (old * 100.0).min(LONGEST);
        self.factor.fill(self.start);
        self.start > old
    }

    /// Fills `jac` (row-major). `scale[j]` > 0 is the size on which y_j matters.
    #[allow(clippy::too_many_arguments)]
    pub fn jacobian<S: System>(&mut self, s: &mut S, t: f64, y: &[f64], f0: &[f64], scale: &[f64], jac: &mut [f64], calls: &mut usize) -> Result<(), Fail<S::Error>> {
        let n = y.len();
        let (start, cap) = (self.start, LONGEST);
        let (mut x, mut up, mut dn) = (y.to_vec(), vec![0.0; n], vec![0.0; n]);
        for j in 0..n {
            // away from 0 or, at 0, the way y_j moves
            let mut sign = if y[j] != 0.0 { y[j].signum() } else if f0[j] < 0.0 { -1.0 } else { 1.0 };
            let mut width = self.factor[j] * scale[j];
            let mut fails = 0;
            let mut raised = 0;
            let mut keep = None::<(f64, Vec<f64>)>;
            let at = loop {
                let mut to = y[j] + sign * width;
                if to == y[j] {
                    to = if sign > 0.0 { y[j].next_up() } else { y[j].next_down() };
                }
                x[j] = to;
                let ok = to.is_finite() && trial(s, t, &x, &mut up, calls).map_err(Fail::User)?;
                if !ok {
                    if let Some((a, u)) = keep.take() {
                        // a longer increment left the domain of f: back to the last one
                        up = u;
                        break a;
                    }
                    fails += 1;
                    if fails > 12 {
                        return Err(Fail::NotFinite);
                    }
                    if fails % 2 == 0 {
                        width *= 1e-2;
                    }
                    sign = -sign;
                    continue;
                }
                // the largest change, and the size of f in its row
                let (mut change, mut size) = (0.0f64, 0.0f64);
                for (u, f) in up.iter().zip(f0) {
                    if (u - f).abs() > change {
                        change = (u - f).abs();
                        size = u.abs().max(f.abs());
                    }
                }
                let lost = change <= EPS.powf(0.875) * size; // also change = 0
                if lost && fails == 0 && raised < 2 && self.factor[j] < cap {
                    self.factor[j] = (self.factor[j] * 100.0).min(cap);
                    width = self.factor[j] * scale[j];
                    raised += 1;
                    keep = Some((to, up.clone()));
                    continue;
                }
                if change > 1e-3 * size && self.factor[j] > start {
                    self.factor[j] = (self.factor[j] * 0.01).max(start);
                }
                break to;
            };
            let mut other = y[j];
            if self.central {
                x[j] = y[j] - (at - y[j]);
                if x[j] != y[j] && x[j].is_finite() && trial(s, t, &x, &mut dn, calls).map_err(Fail::User)? {
                    other = x[j];
                }
            }
            x[j] = y[j];
            let h = at - other;
            for i in 0..n {
                let from = if other == y[j] { f0[i] } else { dn[i] };
                jac[i * n + j] = (up[i] - from) / h;
            }
        }
        if jac.iter().all(|x| x.is_finite()) {
            Ok(())
        } else {
            Err(Fail::NotFinite)
        }
    }

    /// Fills `ft`, looking ahead at most h/4. Entries may be not finite.
    pub fn time<S: System>(&self, s: &mut S, t: f64, h: f64, y: &[f64], f0: &[f64], ft: &mut [f64], calls: &mut usize) -> Result<(), S::Error> {
        // t is known to EPS |t|: the relative size of that beside h
        let blur = (EPS * (t.abs() / h.abs()).max(1.0)).min(1.0);
        let part = if self.central { blur.cbrt() } else { blur.sqrt() };
        let mut a = t + h * part.min(0.125);
        if a == t {
            a = if h > 0.0 { t.next_up() } else { t.next_down() };
        }
        let d1 = a - t;
        let mut u = vec![0.0; y.len()];
        trial(s, a, y, &mut u, calls)?;
        if self.central {
            let b = a + d1;
            let d2 = b - t;
            let mut v = vec![0.0; y.len()];
            trial(s, b, y, &mut v, calls)?;
            // the slope at t of the parabola through the three points
            for i in 0..y.len() {
                let (p, q) = ((u[i] - f0[i]) / d1, (v[i] - f0[i]) / d2);
                ft[i] = p + (p - q) * (d1 / (d2 - d1));
            }
        } else {
            for i in 0..y.len() {
                ft[i] = (u[i] - f0[i]) / d1;
            }
        }
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn back_to_the_last_increment_inside_the_domain() {
        // the change drowns in 1e12, and a longer increment leaves the domain of f
        let mut f = crate::Fun(|_: f64, y: &[f64], o: &mut [f64]| o[0] = if (y[0] - 1.0).abs() < 1e-7 { 1e12 + y[0] } else { f64::NAN });
        let (mut jac, mut calls) = ([0.0], 0);
        let mut d = Differences::new(1, false);
        assert!(d.jacobian(&mut f, 0.0, &[1.0], &[1e12 + 1.0], &[1.0], &mut jac, &mut calls).is_ok());
        assert!(jac[0].is_finite() && calls == 2);
    }

    #[test]
    fn increments_grow_by_100_and_are_kept() {
        // a change of 1.5e-8 drowns in 1e12: twice 100 times longer, at most to 1e-3; the last is kept for the next Jacobian
        let mut f = crate::Fun(|_: f64, y: &[f64], o: &mut [f64]| o[0] = 1e12 + y[0]);
        for (central, start, last) in [(false, EPS.sqrt(), 1e4 * EPS.sqrt()), (true, EPS.cbrt(), 1e-3)] {
            let mut d = Differences::new(1, central);
            assert_eq!(d.factor, [start]);
            let (mut jac, mut calls) = ([0.0], 0);
            assert!(d.jacobian(&mut f, 0.0, &[1.0], &[1e12 + 1.0], &[1.0], &mut jac, &mut calls).is_ok());
            assert!((d.factor[0] / last - 1.0).abs() < 1e-14, "{:e}", d.factor[0]);
            assert_eq!(calls, 3 + central as usize);
        }
    }
}
