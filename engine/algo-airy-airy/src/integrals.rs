//! int_0^x Ai, int_0^x Bi, int_0^x Ai(-t), int_0^x Bi(-t) dt: SPEC.md, "Integrals".
use crate::db::S;
use crate::{exact, fast, known, refine, round, slow, Real, INFINITE, NAN};
use sagebrush_ball::Ball;

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Integrals {
    /// int_0^x Ai(t) dt
    pub ai: Real,
    /// int_0^x Bi(t) dt
    pub bi: Real,
    /// int_0^x Ai(-t) dt
    pub ai_neg: Real,
    /// int_0^x Bi(-t) dt
    pub bi_neg: Real,
}

fn two(x: f64) -> [S; 2] {
    let mut v = fast::integrals(S::f(x));
    if !v.iter().all(|s| known(*s)) {
        if let Some(b) = Ball::from_f64_exact(x) {
            refine(&mut v, |p| slow::integrals(&b, p).map(|w| w.map(|b| slow::to_s(&b))));
        }
    }
    v
}

pub fn integrals(x: f64) -> Integrals {
    if x.is_nan() {
        return Integrals { ai: NAN, bi: NAN, ai_neg: NAN, bi_neg: NAN };
    }
    if x == 0.0 {
        return Integrals { ai: exact(x), bi: exact(x), ai_neg: exact(x), bi_neg: exact(x) };
    }
    if x.is_infinite() {
        // DLMF 9.10.11, 9.10.12; the nearest doubles of 1/3 and 2/3 are below them by 1/3 and 2/3 of 2^-54
        let third = |k: f64| Real { value: k / 3.0, err: k * 1.86e-17, status: crate::Status::Ok };
        let v = Integrals { ai: third(1.0), bi: INFINITE, ai_neg: third(2.0), bi_neg: exact(0.0) };
        return if x > 0.0 { v } else { v.turned() };
    }
    let (p, n) = (two(x.abs()), two(-x.abs()));
    let v = Integrals { ai: round(p[0]), bi: round(p[1]), ai_neg: round(n[0].neg()), bi_neg: round(n[1].neg()) };
    if x > 0.0 { v } else { v.turned() }
}

impl Integrals {
    /// the integrals to -x: int_0^(-x) f(t) dt = -int_0^x f(-t) dt
    fn turned(self) -> Integrals {
        let m = |r: Real| Real { value: -r.value, ..r };
        Integrals { ai: m(self.ai_neg), bi: m(self.bi_neg), ai_neg: m(self.ai), bi_neg: m(self.bi) }
    }
}
