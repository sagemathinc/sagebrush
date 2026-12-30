//! Test problems written once, with first and second derivatives by forward differentiation.
#![allow(dead_code)]
pub mod hs;
use nlp_interior_filter::*;
use std::ops::*;
use std::rc::Rc;

pub const INF: f64 = f64::INFINITY;

/// Value, gradient and Hessian (full) of an expression in n variables; n = 0: the value only.
#[derive(Clone, Debug)]
pub struct D {
    pub v: f64,
    pub g: Vec<f64>,
    pub h: Vec<f64>,
}
impl D {
    pub fn con(v: f64) -> D {
        D { v, g: vec![], h: vec![] }
    }
    pub fn vars(x: &[f64], deriv: bool) -> Vec<D> {
        let n = if deriv { x.len() } else { 0 };
        x.iter().enumerate().map(|(i, &v)| D { v, g: (0..n).map(|j| f64::from(i == j)).collect(), h: vec![0.0; n * n] }).collect()
    }
    /// phi(self), given phi, phi', phi''
    fn chain(&self, v: f64, d: f64, dd: f64) -> D {
        let n = self.g.len();
        let mut h: Vec<f64> = self.h.iter().map(|a| d * a).collect();
        for i in 0..n {
            for j in 0..n {
                h[i * n + j] += dd * self.g[i] * self.g[j];
            }
        }
        D { v, g: self.g.iter().map(|a| d * a).collect(), h }
    }
    pub fn exp(&self) -> D {
        let e = self.v.exp();
        self.chain(e, e, e)
    }
    pub fn ln(&self) -> D {
        self.chain(self.v.ln(), 1.0 / self.v, -1.0 / (self.v * self.v))
    }
    pub fn sin(&self) -> D {
        self.chain(self.v.sin(), self.v.cos(), -self.v.sin())
    }
    pub fn cos(&self) -> D {
        self.chain(self.v.cos(), -self.v.sin(), -self.v.cos())
    }
    pub fn pow(&self, p: f64) -> D {
        let q = |e: f64, c: f64| if c == 0.0 { 0.0 } else { c * self.v.powf(e) };
        self.chain(self.v.powf(p), q(p - 1.0, p), q(p - 2.0, p * (p - 1.0)))
    }
    pub fn sq(&self) -> D {
        self * self
    }
}
fn lin(a: &D, b: &D, v: f64, p: f64, q: f64) -> D {
    let mix = |x: &[f64], y: &[f64]| -> Vec<f64> {
        match (x.is_empty(), y.is_empty()) {
            (true, _) => y.iter().map(|t| q * t).collect(),
            (_, true) => x.iter().map(|t| p * t).collect(),
            _ => x.iter().zip(y).map(|(s, t)| p * s + q * t).collect(),
        }
    };
    D { v, g: mix(&a.g, &b.g), h: mix(&a.h, &b.h) }
}
impl<'a> Mul<&'a D> for &'a D {
    type Output = D;
    fn mul(self, b: &D) -> D {
        let mut r = lin(self, b, self.v * b.v, b.v, self.v);
        let n = self.g.len();
        if n > 0 && b.g.len() == n {
            for i in 0..n {
                for j in 0..n {
                    r.h[i * n + j] += self.g[i] * b.g[j] + b.g[i] * self.g[j];
                }
            }
        }
        r
    }
}
impl<'a> Add<&'a D> for &'a D {
    type Output = D;
    fn add(self, b: &D) -> D {
        lin(self, b, self.v + b.v, 1.0, 1.0)
    }
}
impl<'a> Sub<&'a D> for &'a D {
    type Output = D;
    fn sub(self, b: &D) -> D {
        lin(self, b, self.v - b.v, 1.0, -1.0)
    }
}
impl<'a> Div<&'a D> for &'a D {
    type Output = D;
    fn div(self, b: &D) -> D {
        self * &b.chain(1.0 / b.v, -1.0 / (b.v * b.v), 2.0 / (b.v * b.v * b.v))
    }
}
macro_rules! forms { ($($T:ident $f:ident),*) => { $(
    impl $T<D> for D { type Output = D; fn $f(self, b: D) -> D { (&self).$f(&b) } }
    impl $T<&D> for D { type Output = D; fn $f(self, b: &D) -> D { (&self).$f(b) } }
    impl $T<D> for &D { type Output = D; fn $f(self, b: D) -> D { self.$f(&b) } }
    impl $T<f64> for D { type Output = D; fn $f(self, b: f64) -> D { (&self).$f(&D::con(b)) } }
    impl $T<f64> for &D { type Output = D; fn $f(self, b: f64) -> D { self.$f(&D::con(b)) } }
    impl $T<D> for f64 { type Output = D; fn $f(self, b: D) -> D { (&D::con(self)).$f(&b) } }
    impl $T<&D> for f64 { type Output = D; fn $f(self, b: &D) -> D { (&D::con(self)).$f(b) } }
)* } }
forms!(Mul mul, Add add, Sub sub, Div div);
impl Neg for D {
    type Output = D;
    fn neg(self) -> D {
        0.0 - self
    }
}

pub type Fun = Rc<dyn Fn(&[D]) -> D>;
pub type Funs = Rc<dyn Fn(&[D]) -> Vec<D>>;

/// A problem and what is known about it.
#[derive(Clone)]
pub struct Case {
    pub name: String,
    pub x0: Vec<f64>,
    pub xl: Vec<f64>,
    pub xu: Vec<f64>,
    pub cl: Vec<f64>,
    pub cu: Vec<f64>,
    pub f: Fun,
    pub c: Funs,
    pub best: f64,
}

#[derive(Clone, Copy, PartialEq, Debug)]
pub enum Give {
    Values,
    First,
    Second,
}

impl Case {
    pub fn value(&self, x: &[f64]) -> f64 {
        (self.f)(&D::vars(x, false)).v
    }
    pub fn cons(&self, x: &[f64]) -> Vec<f64> {
        (self.c)(&D::vars(x, false)).iter().map(|d| d.v).collect()
    }
    pub fn problem(&self, give: Give) -> Problem<'static, String> {
        let n = self.x0.len();
        let (f, c) = (self.f.clone(), self.c.clone());
        let mut p: Problem<String> = Problem::new(self.xl.clone(), self.xu.clone(), Box::new(move |x| Ok(f(&D::vars(x, false)).v))).constraints(
            self.cl.clone(),
            self.cu.clone(),
            Box::new(move |x, o| {
                for (o, d) in o.iter_mut().zip(c(&D::vars(x, false))) {
                    *o = d.v;
                }
                Ok(())
            }),
        );
        if give != Give::Values {
            let (f, c) = (self.f.clone(), self.c.clone());
            p = p.grad(Box::new(move |x, g| {
                let d = f(&D::vars(x, true));
                g.fill(0.0);
                g[..d.g.len()].copy_from_slice(&d.g);
                Ok(())
            }));
            p = p.jac(
                None,
                Box::new(move |x, j| {
                    j.fill(0.0);
                    for (r, d) in j.chunks_mut(n).zip(c(&D::vars(x, true))) {
                        r[..d.g.len()].copy_from_slice(&d.g);
                    }
                    Ok(())
                }),
            );
        }
        if give == Give::Second {
            let (f, c) = (self.f.clone(), self.c.clone());
            p = p.hess(
                None,
                Box::new(move |x, s, w, o| {
                    let v = D::vars(x, true);
                    let mut h = vec![0.0; n * n];
                    let mut add = |d: D, w: f64| {
                        if w != 0.0 {
                            h.iter_mut().zip(&d.h).for_each(|(h, a)| *h += w * a)
                        }
                    };
                    add(f(&v), s);
                    for (d, w) in c(&v).into_iter().zip(w) {
                        add(d, *w);
                    }
                    let mut k = 0;
                    for i in 0..n {
                        for j in 0..=i {
                            o[k] = h[i * n + j];
                            k += 1;
                        }
                    }
                    Ok(())
                }),
            );
        }
        p
    }
    /// The independent check of a result, by status.
    pub fn check(&self, s: &Solution, tol: nlp_check::Tol) -> Result<(), String> {
        let (f, c) = (|x: &[f64]| self.value(x), |x: &[f64]| self.cons(x));
        let p = nlp_check::Nlp { f: &f, c: &c, xl: &self.xl, xu: &self.xu, cl: &self.cl, cu: &self.cu };
        match s.status {
            Status::Converged => {
                nlp_check::kkt(&p, &s.x, &s.y, &s.z, tol)?;
                if s.second_order == Some(true) {
                    let e = nlp_check::reduced_hessian(&p, &s.x, &s.y, &s.z);
                    let size = s.hess.iter().filter(|h| h.is_finite()).fold(0.0f64, |a, h| a.max(h.abs()));
                    if !(e >= -1e-6 * size) {
                        return Err(format!("second order claimed, eigenvalue {e}"));
                    }
                }
                Ok(())
            }
            Status::LocallyInfeasible => nlp_check::violation_stationary(&p, &s.x, &s.y, &s.z, &s.report.c_scale, tol),
            s => Err(format!("{s:?}")),
        }
    }
}

/// How many of a test's problems are run: all with NLP_FULL=1 (what RESULTS.md counts), else one in `part`.
pub fn some(all: u64, part: u64) -> u64 {
    if std::env::var("NLP_FULL").is_ok() { all } else { all / part }
}

/// A splitmix64 generator.
pub struct Rng(pub u64);
impl Rng {
    pub fn next(&mut self) -> u64 {
        self.0 = self.0.wrapping_add(0x9E37_79B9_7F4A_7C15);
        let mut z = self.0;
        z = (z ^ (z >> 30)).wrapping_mul(0xBF58_476D_1CE4_E5B9);
        z = (z ^ (z >> 27)).wrapping_mul(0x94D0_49BB_1331_11EB);
        z ^ (z >> 31)
    }
    pub fn unit(&mut self) -> f64 {
        (self.next() >> 11) as f64 / (1u64 << 53) as f64
    }
    pub fn sym(&mut self) -> f64 {
        2.0 * self.unit() - 1.0
    }
    pub fn below(&mut self, n: usize) -> usize {
        (self.unit() * n as f64) as usize
    }
}
