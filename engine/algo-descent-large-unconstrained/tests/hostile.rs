//! Degenerate, huge and undefined data: errors or answers, never a panic or an endless loop.
mod common;
use common::*;
use nu_opt_large_unconstrained::*;

struct R(u64);
impl R {
    fn next(&mut self) -> u64 {
        self.0 ^= self.0 << 13;
        self.0 ^= self.0 >> 7;
        self.0 ^= self.0 << 17;
        self.0 >> 8
    }
    fn pick(&mut self, pool: &[f64]) -> f64 {
        let v = pool[(self.next() % pool.len() as u64) as usize];
        if self.next() % 2 == 0 { v } else { -v }
    }
}

const WILD: [f64; 13] =
    [0.0, 0.0, 1.0, 1.0, 3.7, 1e-8, 1e8, 1e-160, 1e160, 1e-308, 1e308, 5e-324, f64::MAX];
const UNDEFINED: [f64; 4] = [1.0, f64::NAN, f64::INFINITY, 2.0];

#[test]
fn wild_subproblems() {
    let mut r = R(0x9E3779B97F4A7C15);
    let mut none = 0;
    for rep in 0..6000 {
        let n = 1 + (r.next() % 5) as usize;
        let bad = rep % 10 == 0;
        let v = |r: &mut R| if bad { r.pick(&UNDEFINED) } else { r.pick(&WILD) };
        let mut b = vec![0.0; n * n];
        for i in 0..n {
            for j in 0..=i {
                let t = v(&mut r);
                b[i * n + j] = t;
                b[j * n + i] = t;
            }
        }
        let g: Vec<f64> = (0..n).map(|_| v(&mut r)).collect();
        let rad = r.pick(&WILD).abs();
        let o = SubOptions { gap_rtol: if rep % 2 == 0 { 0.0 } else { 0.01 }, hint: r.pick(&WILD).abs(), cancel: None };
        let mut op = |v: &[f64], o: &mut [f64]| {
            for i in 0..n {
                o[i] = (0..n).map(|j| b[i * n + j] * v[j]).sum();
            }
            true
        };
        let lo = LanczosOptions::default();
        let all = [
            trs_exact(&b, &g, rad, &o),
            trs_lanczos(&mut op, &g, rad, &lo),
            trs_steihaug(&mut op, &g, rad, 1e-9, 50, None),
            cubic_exact(&b, &g, rad, &o),
            cubic_lanczos(&mut op, &g, rad, &lo),
        ];
        let dog = trs_dogleg(&b, &g, rad);
        for (k, s) in all.iter().enumerate() {
            let Ok(s) = s else { continue };
            // Steihaug's value is a running sum: positive only within its rounding
            let big = |v: &[f64]| v.iter().fold(0.0f64, |m, x| m.max(x.abs()));
            let slack = if k == 2 { 1e-10 * big(&s.p) * (big(&g) + big(&b) * big(&s.p)) } else { 0.0 };
            assert!(!s.value.is_nan() && !(s.value > slack) && !s.mu.is_nan() && s.mu >= 0.0, "{k} {b:?} {g:?} {rad:e} {s:?}");
            assert!(s.p.iter().all(|v| !v.is_nan()), "{k} {b:?} {g:?} {rad:e} {s:?}");
            if k < 3 {
                assert!(s.p.iter().all(|v| v.abs() <= rad * (1.0 + 1e-14)), "{k} {b:?} {g:?} {rad:e} {s:?}");
            }
        }
        // finite data has an answer, but for a few cases with entries more than 1e280 apart
        if !bad && rad > 0.0 {
            for s in [&all[0], &all[3]] {
                assert!(matches!(s, Ok(_) | Err(Error::OutOfRange | Error::NotConverged)), "{b:?} {g:?} {rad:e} {s:?}");
                none += usize::from(matches!(s, Err(Error::NotConverged)));
            }
            assert!(dog.is_ok());
        }
        if let Ok(Some(s)) = dog {
            assert!(!s.value.is_nan() && s.value <= 0.0 && s.p.iter().all(|v| v.is_finite()), "{b:?} {g:?} {rad:e} {s:?}");
            assert!(s.p.iter().all(|v| v.abs() <= rad * (1.0 + 1e-14)), "{b:?} {g:?} {rad:e} {s:?}");
        }
        let _ = smallest_curvature(&mut op, n, 9, 1e-7, None);
    }
    assert!(none <= 60, "{none}");
}

/// Values that don't belong together, now and then undefined.
struct Noise(R, usize);
impl Problem for Noise {
    fn dim(&self) -> usize {
        self.1
    }
    fn value(&mut self, _x: &[f64]) -> f64 {
        let k = self.0.next() % 9;
        if k == 0 { self.0.pick(&UNDEFINED) } else { self.0.pick(&WILD) }
    }
    fn gradient(&mut self, _x: &[f64], g: &mut [f64]) {
        for v in g {
            *v = if self.0.next() % 30 == 0 { f64::NAN } else { self.0.pick(&WILD) };
        }
    }
    fn hessian(&mut self, _x: &[f64]) -> Option<Hessian> {
        let n = self.1;
        let mut b = vec![0.0; n * n];
        for i in 0..n {
            for j in 0..=i {
                b[i * n + j] = self.0.pick(&WILD);
                b[j * n + i] = b[i * n + j];
            }
        }
        match self.0.next() % 12 {
            0 => None,
            1 => Some(Hessian::Dense(vec![1.0; 3])),
            2 => Some(Hessian::Sparse { ptr: vec![0; n + 1], idx: vec![], val: vec![] }),
            3 => Some(Hessian::Sparse { ptr: vec![0, 9], idx: vec![1; 9], val: vec![1.0; 9] }),
            _ => Some(Hessian::Dense(b)),
        }
    }
    fn hess_vec(&mut self, _x: &[f64], _v: &[f64], out: &mut [f64]) -> bool {
        out.iter_mut().for_each(|v| *v = self.0.pick(&WILD));
        self.0.next() % 4 != 0
    }
}

#[test]
fn wild_functions() {
    let mut r = R(77);
    for rep in 0..4000 {
        let n = 1 + (r.next() % 4) as usize;
        for m in ALL {
            let x0: Vec<f64> = (0..n).map(|_| r.pick(&WILD)).collect();
            let boxed = matches!(m, Method::LbfgsB | Method::ProjectedNewton) && rep % 2 == 0;
            let (a, b): (Vec<f64>, Vec<f64>) = (0..n).map(|_| (r.pick(&WILD), r.pick(&WILD))).unzip();
            let bounds = Bounds {
                lower: a.iter().zip(&b).map(|(a, b)| a.min(*b)).collect(),
                upper: a.iter().zip(&b).map(|(a, b)| a.max(*b)).collect(),
            };
            let o = Options {
                method: m,
                max_iterations: 30,
                keep_log: true,
                gtol: if rep % 3 == 0 { 0.0 } else { 1e-5 },
                check_gradient: rep % 7 == 0,
                second_check: SecondCheck::Always,
                ..Options::default()
            };
            let mut p = Noise(R(r.next() | 1), n);
            if let Ok(s) = minimize(&mut p, &x0, boxed.then_some(&bounds), &o, Hooks::default()) {
                assert!(s.x.iter().all(|v| !v.is_nan()) && !s.f.is_nan(), "{m:?} {s:?}");
                if boxed {
                    assert!((0..n).all(|i| bounds.lower[i] <= s.x[i] && s.x[i] <= bounds.upper[i]), "{m:?} {s:?}");
                }
                if s.status == Status::GradientSmall {
                    assert!(s.pg_norm <= o.gtol);
                }
                assert!(s.log.iter().all(|t| !t.stored || t.sy >= 0.0));
            }
        }
    }
}
