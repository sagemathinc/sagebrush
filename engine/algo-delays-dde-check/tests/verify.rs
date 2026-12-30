//! Random polynomial problems against the Taylor series solution, every run also through `verify`; and broken
//! outputs that `verify` must refuse.
use dde_check::taylor::{Taylor, Term, Var};
use dde_check::{expected_breaks, verify, Claim, Refusal, Step};
use nu_ode_dde::*;

struct Rng(u64);
impl Rng {
    fn u(&mut self) -> f64 {
        self.0 = self.0.wrapping_add(0x9E3779B97F4A7C15);
        let mut z = self.0;
        z = (z ^ (z >> 30)).wrapping_mul(0xBF58476D1CE4E5B9);
        z = (z ^ (z >> 27)).wrapping_mul(0x94D049BB133111EB);
        ((z ^ (z >> 31)) >> 11) as f64 / (1u64 << 53) as f64
    }
    fn r(&mut self, a: f64, b: f64) -> f64 {
        a + (b - a) * self.u()
    }
    fn n(&mut self, k: usize) -> usize {
        (self.u() * k as f64) as usize
    }
}

struct Case {
    n: usize,
    lags: Vec<f64>,
    terms: Vec<Term>,
    phi: Vec<Vec<f64>>,
    y0: Vec<f64>,
    jump: bool,
    t0: f64,
    tf: f64,
}

fn case(g: &mut Rng) -> Case {
    let n = 1 + g.n(3);
    let m = 1 + g.n(3);
    // (lags of at least 0.15, or, one time in four, one short lag that most steps are longer than)
    let short = g.n(4) == 0;
    let lags: Vec<f64> = (0..m).map(|j| if short && j == 0 { g.r(0.02, 0.05) } else { (g.r(0.15, 1.5) * 20.0).ceil() / 20.0 }).collect();
    let lags = if short { lags[..1].to_vec() } else { lags };
    let m = lags.len();
    let mut terms = Vec::new();
    for i in 0..n {
        terms.push(Term { i, c: g.r(-2.0, 0.0), vars: vec![Var::Y(i)] });
        for j in 0..m {
            terms.push(Term { i, c: g.r(-1.5, 1.5), vars: vec![Var::Z(g.n(n), j)] });
        }
        match g.n(3) {
            0 => terms.push(Term { i, c: g.r(-0.3, 0.3), vars: vec![Var::Y(g.n(n)), Var::Z(g.n(n), g.n(m))] }),
            1 => terms.push(Term { i, c: g.r(-0.5, 0.5), vars: vec![Var::Time] }),
            _ => terms.push(Term { i, c: g.r(-1.0, 1.0), vars: vec![] }),
        }
    }
    let phi: Vec<Vec<f64>> = (0..n).map(|_| (0..1 + g.n(4)).map(|_| g.r(-1.0, 1.0)).collect()).collect();
    let jump = g.n(3) == 0;
    let y0 = phi.iter().map(|p| p[0] + if jump { g.r(0.1, 1.0) } else { 0.0 }).collect();
    let t0 = if g.n(2) == 0 { 0.0 } else { g.r(-3.0, 3.0) };
    Case { n, lags, terms, phi, y0, jump, t0, tf: t0 + g.r(1.0, 4.0) }
}

impl Case {
    fn f(&self, t: f64, y: &[f64], z: &[f64], d: &mut [f64]) {
        d.fill(0.0);
        for q in &self.terms {
            d[q.i] += q.vars.iter().fold(q.c, |p, v| p * match *v { Var::Time => t - self.t0, Var::Y(k) => y[k], Var::Z(k, j) => z[j * self.n + k] });
        }
    }
    fn history(&self, t: f64, y: &mut [f64]) {
        for (y, p) in y.iter_mut().zip(&self.phi) {
            *y = p.iter().rev().fold(0.0, |s, c| s * (t - self.t0) + c);
        }
    }
    fn solve(&self, rtol: f64, atol: f64) -> Solution {
        let mut f = |t: f64, y: &[f64], z: &[f64], d: &mut [f64]| -> Result<(), ()> { self.f(t, y, z, d); Ok(()) };
        let mut phi = |t: f64, y: &mut [f64]| -> Result<(), ()> { self.history(t, y); Ok(()) };
        let o = Options { rtol, atol: vec![atol], y0: self.jump.then(|| self.y0.clone()), ..Options::default() };
        solve(Rhs::Lagged(&mut f), Problem::new(self.n, &self.lags, History::Function(&mut phi), self.t0, self.tf), &o).unwrap()
    }
    fn claim(&self, rtol: f64, atol: f64) -> Claim<'_> {
        Claim { lags: &self.lags, t0: self.t0, tf: self.tf, y0: &self.y0, y0_jumps: self.jump, jumps: &[], rtol, atol }
    }
    fn verify(&self, s: &[Step], rtol: f64, atol: f64) -> Result<(f64, f64), Refusal> {
        verify(&self.claim(rtol, atol), s, &mut |t, y, z, d| self.f(t, y, z, d), &mut |t, y| self.history(t, y), LIMITS)
    }
}
/// The largest slope error and defect accepted, in units of the tolerance. The solver bounds one number, an estimate,
/// which on a few steps is small by accident: the defect is then above 1 (measured: below 2 in nearly all runs).
const LIMITS: (f64, f64) = (1.0, 50.0);

fn steps(s: &Solution) -> Vec<Step> {
    (0..s.step_count()).map(|i| s.step(i).unwrap()).map(|v| Step { t0: v.t0, t1: v.t1, end: v.end, y0: v.y0.into(), f0: v.yp0.into(), y1: v.y1.into(), f1: v.yp1.into() }).collect()
}

#[test]
fn random_problems() {
    let mut g = Rng(20261222);
    let mut worst = [0.0f64; 3]; // error/tol at the two tolerances; the ratio between them
    let (mut slope, mut defect, mut sweeps, mut logs) = (0.0f64, 0.0f64, 0, Vec::new());
    let (mut id, mut skipped, mut high) = (0, 0, 0);
    while id < 400 {
        let c = case(&mut g);
        let r = Taylor::solve(&c.terms, &c.lags, &c.phi, &c.y0, c.t0, c.tf, 0.05);
        // (quadratic terms can make y blow up, or grow so much that the reference itself loses digits)
        if (0..=200).any(|i| (0..c.n).any(|k| !(r.y(k, c.t0 + (c.tf - c.t0) * i as f64 / 200.0).abs() < 100.0))) {
            skipped += 1;
            continue;
        }
        id += 1;
        // two lengths of the pieces must agree: the reference's own check
        let r2 = Taylor::solve(&c.terms, &c.lags, &c.phi, &c.y0, c.t0, c.tf, 0.035);
        let mut errs = [0.0f64; 2];
        for (w, tol) in [1e-5, 1e-8].into_iter().enumerate() {
            let s = c.solve(tol, tol);
            assert_eq!(s.status, Status::Done);
            for i in 0..=200 {
                let t = if i == 200 { c.tf } else { c.t0 + (c.tf - c.t0) * i as f64 / 200.0 };
                let mut y = vec![0.0; c.n];
                assert!(s.eval(t, Side::Right, Some(&mut y), None));
                for (k, y) in y.iter().enumerate() {
                    let x = r.y(k, t);
                    assert!((x - r2.y(k, t)).abs() < 1e-11 * (1.0 + x.abs()), "{id}: the reference");
                    errs[w] = errs[w].max((y - x).abs() / (1.0 + x.abs()));
                }
            }
            let v = c.verify(&steps(&s), tol, tol).unwrap_or_else(|e| panic!("{id} {tol}: {e:?} {:?}", c.lags));
            high += (v.1 > 2.0) as usize;
            (slope, defect) = (slope.max(v.0), defect.max(v.1));
            sweeps += s.stats.sweeps;
            worst[w] = worst[w].max(errs[w] / tol);
        }
        worst[2] = worst[2].max(errs[1] / errs[0]);
        logs.push((errs[0] / errs[1]).log10());
    }
    logs.sort_by(f64::total_cmp);
    println!("largest error/tol {:?}; slope {slope}, defect {defect}; {sweeps} sweeps; {high} of 800 runs have a defect over 2; {skipped} skipped; median log10 of the error ratio {}", &worst[..2], logs[200]);
    assert!(worst[0] < 100.0 && worst[1] < 100.0 && sweeps > 1000 && high < 80 && skipped < 100);
}

#[test]
fn broken_outputs_are_refused() {
    let mut g = Rng(7);
    let mut done = 0;
    while done < 40 {
        let c = case(&mut g);
        if c.lags[0] < 0.1 { continue }
        done += 1;
        let tol = 1e-6;
        let good = steps(&c.solve(tol, tol));
        assert!(c.verify(&good, tol, tol).is_ok());
        let k = good.len() / 2;
        // a wrong value, carried on so that the steps still join
        let mut b = good.clone();
        b[k].y1[0] += 1e-3;
        b[k + 1].y0[0] += 1e-3;
        assert!(c.verify(&b, tol, tol).is_err());
        // steps that don't join
        let mut b = good.clone();
        b[k].y0[0] += 1e-9;
        assert_eq!(c.verify(&b, tol, tol), Err(Refusal::Mesh(k)));
        // the last steps left out
        assert_eq!(c.verify(&good[..k], tol, tol), Err(Refusal::Mesh(k)));
        // a missing step, a wrong slope, NaN, a wrong start
        let mut b = good.clone();
        b.remove(k);
        assert!(matches!(c.verify(&b, tol, tol), Err(Refusal::Mesh(_))));
        let mut b = good.clone();
        b[k].f1[0] += 1.0;
        assert!(c.verify(&b, tol, tol).is_err());
        let mut b = good.clone();
        b[k].f0[0] = f64::NAN;
        assert_eq!(c.verify(&b, tol, tol), Err(Refusal::NotFinite(k)));
        let mut b = good.clone();
        b[0].y0[0] += 1e-3;
        assert_eq!(c.verify(&b, tol, tol), Err(Refusal::Mesh(0)));
        // two steps joined over a break
        let breaks = expected_breaks(&c.claim(tol, tol), c.tf);
        let i = (0..good.len() - 1).find(|&i| (good[i].end - breaks[0]).abs() < 1e-12).unwrap();
        let mut b = good.clone();
        let next = b.remove(i + 1);
        (b[i].t1, b[i].end, b[i].y1, b[i].f1) = (next.t1, next.end, next.y1, next.f1);
        assert!(matches!(c.verify(&b, tol, tol), Err(Refusal::MissingBreak(_))));
        // the solution of another problem: one lag changed (checked against the true one)
        let mut o = Case { lags: c.lags.clone(), terms: c.terms.clone(), phi: c.phi.clone(), y0: c.y0.clone(), ..c };
        o.lags[0] += 0.05;
        assert!(c.verify(&steps(&o.solve(tol, tol)), tol, tol).is_err());
    }
}
