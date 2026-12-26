//! Antiderivatives, the way a calculus student finds them: a table of
//! standard integrals (with linear arguments), linearity, exact rational
//! function integration (ratint.rs), derivative-divides substitution,
//! integration by parts, powers and products of trigonometric functions,
//! square roots of quadratics, rational functions of exp, and expansion.
//! Every answer is checked by differentiating it (symbolically, else
//! numerically at several complex points) before it is returned, and the
//! rules used can be recorded as steps for teaching.

use crate::diff::{depends, diff};
use crate::err::soft;
use crate::expand::expand;
use crate::expr::*;
use crate::num::Q;
use crate::qpoly::QPoly;
use crate::simplify::{simplify_full, simplify_rational, together};
use num_traits::{One, Signed, Zero};
use std::cell::RefCell;

/// One step of a derivation: the rule, its integrand and result, and the
/// integrals it needed.
#[derive(Clone, Debug)]
pub struct Step {
    pub rule: String,
    pub integrand: Expr,
    pub var: String,
    pub result: Expr,
    pub sub: Vec<Step>,
}

thread_local! {
    static TRACE: RefCell<Option<Vec<Vec<Step>>>> = const { RefCell::new(None) };
    static WORK: std::cell::Cell<u32> = const { std::cell::Cell::new(0) };
    static FAILED: RefCell<std::collections::HashSet<(Expr, String, bool, bool)>> = RefCell::new(std::collections::HashSet::new());
    static ACTIVE: RefCell<std::collections::HashSet<(Expr, String, bool, bool)>> = RefCell::new(std::collections::HashSet::new());
}

fn step(rule: &str, f: &Expr, x: &str, run: impl FnOnce() -> Option<Expr>) -> Option<Expr> {
    #[cfg(not(target_arch = "wasm32"))]
    if std::env::var_os("SAGEBRUSH_INT_TRACE").is_some() {
        eprintln!("{} [{}] {}", rule, x, crate::to_string(f).chars().take(120).collect::<String>());
    }
    let tracing = TRACE.with(|t| match t.borrow_mut().as_mut() {
        Some(s) => {
            s.push(vec![]);
            true
        }
        None => false,
    });
    let r = run();
    if tracing {
        TRACE.with(|t| {
            let mut t = t.borrow_mut();
            let s = t.as_mut().unwrap();
            let kids = s.pop().unwrap_or_default();
            if let Some(res) = &r {
                if let Some(top) = s.last_mut() {
                    top.push(Step { rule: rule.into(), integrand: f.clone(), var: x.into(), result: res.clone(), sub: kids });
                }
            }
        });
    }
    r
}

/// An antiderivative of f in x, checked by differentiation; None if none
/// was found.
pub fn integrate(f: &Expr, x: &str) -> Option<Expr> {
    WORK.with(|w| w.set(0));
    FAILED.with(|m| m.borrow_mut().clear());
    ACTIVE.with(|m| m.borrow_mut().clear());
    let r = soft(|| Ctx { x, inv: false, lin: false }.int(f, 0).map(|r| collect_kernels(&tidy(&r), x)))?;
    if has_bad(&r) || !verify(f, &r, x) {
        return None;
    }
    Some(r)
}

/// Restores the trace state integrate_steps found, on every exit: also
/// when a Stop (or a panic) unwinds through it, so that tracing never stays
/// on and later ordinary integrations don't keep their step trees.
struct TraceGuard(Option<Vec<Vec<Step>>>);

impl Drop for TraceGuard {
    fn drop(&mut self) {
        let prev = self.0.take();
        TRACE.with(|t| *t.borrow_mut() = prev);
    }
}

/// The antiderivative with the steps that found it.
pub fn integrate_steps(f: &Expr, x: &str) -> Option<(Expr, Step)> {
    let _restore = TraceGuard(TRACE.with(|t| t.borrow_mut().replace(vec![vec![]])));
    let r = integrate(f, x);
    let steps = TRACE.with(|t| t.borrow_mut().take()).and_then(|mut s| s.pop()).unwrap_or_default();
    let r = r?;
    let mut top = steps.into_iter().last().unwrap_or(Step { rule: "".into(), integrand: f.clone(), var: x.into(), result: r.clone(), sub: vec![] });
    top.result = r.clone(); // the tidied, collected answer
    Some((r, top))
}

fn has_bad(e: &Expr) -> bool {
    e.is_infinite() || e.is_const(Const::Undefined) || e.children().iter().any(has_bad)
}

/// Whether d/dx F = f: exactly after simplification, or numerically at
/// several points off the real axis (so branch cuts do not interfere).
pub fn verify(f: &Expr, big_f: &Expr, x: &str) -> bool {
    let d = diff(big_f, x);
    let z = sub(&d, f);
    if z.is_zero() {
        return true;
    }
    // (a delta has no value off the real axis: an answer with one is checked exactly, after sifting, g(x)
    // dirac_delta(a x + b) = g(-b/a) dirac_delta(a x + b))
    if has_dirac(&z) {
        return simplify_full(&sift(&expand(&z), x)).is_zero();
    }
    let mut syms = free_symbols(f);
    syms.extend(free_symbols(big_f));
    syms.sort();
    syms.dedup();
    let pts = [(0.37, 0.11), (1.13, -0.07), (2.71, 0.23), (-0.83, 0.17), (0.61, 1.3)];
    let mut checked = 0;
    for (k, p) in pts.iter().enumerate() {
        let env = |s: &str| -> Option<(f64, f64)> {
            if s == x {
                return Some(*p);
            }
            let i = syms.iter().position(|t| t == s)? as f64;
            Some((0.7 + 0.31 * i + 0.05 * k as f64, 0.0))
        };
        let (Some(zv), Some(fv)) = (crate::eval::to_c64_env(&z, &env), crate::eval::to_c64_env(f, &env)) else { continue };
        // (an integrand value that underflows a double, as for a factor
        // 10^-400, decides nothing: such a point is not counted)
        if !zv.0.is_finite() || !zv.1.is_finite() || !fv.0.is_finite() || !fv.1.is_finite() || fv.0.hypot(fv.1) < 1e-280 {
            continue;
        }
        let err = zv.0.hypot(zv.1);
        // relative to f (and F): scaling the problem by 10^-30 must not
        // hide a wrong antiderivative under an absolute floor
        let scale = fv.0.hypot(fv.1) + 1e-9 * crate::eval::to_c64_env(big_f, &env).map_or(0.0, |v| v.0.hypot(v.1));
        if err > 1e-7 * scale {
            return simplify_full(&z).is_zero() || verify_real(&z, f, x, &syms);
        }
        checked += 1;
    }
    checked >= 3 || simplify_full(&z).is_zero() || verify_real(&z, f, x, &syms)
}

/// The numerical part of verify (no symbolic simplification).
fn verify_numeric(f: &Expr, big_f: &Expr, x: &str) -> bool {
    let z = sub(&diff(big_f, x), f);
    let mut syms = free_symbols(f);
    syms.extend(free_symbols(big_f));
    syms.sort();
    syms.dedup();
    let mut checked = 0;
    for (k, p) in [(0.37, 0.11), (1.13, -0.07), (2.71, 0.23), (-0.83, 0.17), (0.61, 1.3)].iter().enumerate() {
        let env = |s: &str| -> Option<(f64, f64)> {
            if s == x {
                return Some(*p);
            }
            let i = syms.iter().position(|t| t == s)? as f64;
            Some((0.7 + 0.31 * i + 0.05 * k as f64, 0.0))
        };
        let (Some(zv), Some(fv)) = (crate::eval::to_c64_env(&z, &env), crate::eval::to_c64_env(f, &env)) else { continue };
        // (an integrand value that underflows a double, as for a factor
        // 10^-400, decides nothing: such a point is not counted)
        if !zv.0.is_finite() || !zv.1.is_finite() || !fv.0.is_finite() || !fv.1.is_finite() || fv.0.hypot(fv.1) < 1e-280 {
            continue;
        }
        let scale = fv.0.hypot(fv.1) + 1e-9 * crate::eval::to_c64_env(big_f, &env).map_or(0.0, |v| v.0.hypot(v.1));
        if zv.0.hypot(zv.1) > 1e-7 * scale {
            return verify_real(&z, f, x, &syms);
        }
        checked += 1;
    }
    checked >= 3 || verify_real(&z, f, x, &syms)
}

/// The check at real points where f is real (antiderivatives like
/// -arcsin(1/x) for 1/(x sqrt(x^2 - 1)) hold on the real line only): at
/// least three such points, and none failing.
fn verify_real(z: &Expr, f: &Expr, x: &str, syms: &[String]) -> bool {
    let mut checked = 0;
    for p in [0.37, 1.13, 2.71, -0.83, 3.7, -2.3, 0.61, 1.9, -1.4, 5.3] {
        let env = |s: &str| -> Option<(f64, f64)> {
            if s == x {
                return Some((p, 0.0));
            }
            let i = syms.iter().position(|t| t == s)? as f64;
            Some((0.7 + 0.31 * i, 0.0))
        };
        let (Some(zv), Some(fv)) = (crate::eval::to_c64_env(z, &env), crate::eval::to_c64_env(f, &env)) else { continue };
        if !fv.0.is_finite() || fv.1.abs() > 1e-12 * (1.0 + fv.0.abs()) || !zv.0.is_finite() || !zv.1.is_finite() || fv.0.abs() < 1e-280 {
            continue;
        }
        if zv.0.hypot(zv.1) > 1e-7 * fv.0.abs() {
            return false;
        }
        checked += 1;
    }
    checked >= 3
}

/// log(e^y) = y (for real y, as in calculus), which substitutions leave;
/// and odd and even functions of a negative argument (cos(-x) = cos(x)),
/// as Maxima writes its answers.
fn tidy(e: &Expr) -> Expr {
    if e.children().is_empty() {
        return e.clone();
    }
    let e = rebuild(e, e.children().iter().map(tidy).collect());
    if let Kind::Fun(g, a) = &e.kind {
        if *g == Fun::Log {
            if let Kind::Pow(b, y) = &a[0].kind {
                if b.is_const(Const::E) {
                    return y.clone();
                }
            }
        }
        if a.len() == 1 && negative_lead(&a[0]) {
            let m = neg(&a[0]);
            match g {
                Fun::Sin | Fun::Tan | Fun::Cot | Fun::Csc | Fun::Sinh | Fun::Tanh | Fun::Asin | Fun::Atan | Fun::Asinh | Fun::Atanh | Fun::Erf => {
                    return neg(&fun1(g.clone(), &m));
                }
                Fun::Cos | Fun::Sec | Fun::Cosh | Fun::Sech => return fun1(g.clone(), &m),
                _ => {}
            }
        }
    }
    e
}

fn negative_lead(e: &Expr) -> bool {
    match &e.kind {
        Kind::Add(v) => v.iter().all(negative_lead),
        _ => split_coeff(e).0.is_negative(),
    }
}

/// Terms sharing a transcendental kernel (e^x, cos(x), ...) collected,
/// with the polynomial coefficient's content in front, as Maxima writes
/// its answers: (x - 1)*e^x, 1/4*(2*x - 1)*e^(2*x), (-x^2 + 2)*cos(x).
fn collect_kernels(e: &Expr, x: &str) -> Expr {
    let Kind::Add(v) = &e.kind else { return e.clone() };
    let mut groups: Vec<(Expr, Vec<Expr>)> = vec![];
    let mut others = vec![];
    for t in v {
        let (p, k): (Vec<Expr>, Vec<Expr>) = factors(t).into_iter().partition(|f| is_poly(f, x));
        let kernel = mul(k);
        let is_kernel = matches!(&kernel.kind, Kind::Pow(b, _) if b.is_const(Const::E))
            || matches!(&kernel.kind, Kind::Fun(Fun::Sin | Fun::Cos | Fun::Sinh | Fun::Cosh, _))
            || matches!(&kernel.kind, Kind::Mul(w) if w.iter().all(|f| matches!(&f.kind, Kind::Pow(b, _) if b.is_const(Const::E)) || matches!(&f.kind, Kind::Fun(Fun::Sin | Fun::Cos, _))));
        if !is_kernel || !depends(&kernel, x) {
            others.push(t.clone());
            continue;
        }
        match groups.iter_mut().find(|g| g.0 == kernel) {
            Some(g) => g.1.push(mul(p)),
            None => groups.push((kernel, vec![mul(p)])),
        }
    }
    for (k, ps) in groups {
        if ps.len() == 1 {
            others.push(mul2(&ps[0], &k));
            continue;
        }
        let c = expand(&add(ps));
        // the content of a rational polynomial in front
        let term = match QPoly::from_expr(&c, x) {
            Some(q) if q.deg() >= 1 => {
                let (content, prim) = crate::poly::to_zpoly(&q.0);
                // keep the sign inside, as Maxima does: (-x - 1)*e^(-x)
                let content = if content.is_negative() { -content } else { content };
                let prim_expr = expand(&div(&c, &qnum(content.clone())));
                let _ = prim;
                mul(vec![qnum(content), prim_expr, k])
            }
            _ => mul2(&c, &k),
        };
        others.push(term);
    }
    add(others)
}

struct Ctx<'a> {
    x: &'a str,
    /// an inverse substitution (x = e^u, x = u^(1/k), ...) was made on the
    /// way here: one per chain, or log and exp substitutions alternate
    inv: bool,
    /// the integrand came from a linear substitution: another would only
    /// rename it again
    lin: bool,
}

/// (a, b) with e = a x + b, a != 0 free of x.
fn has_dirac(e: &Expr) -> bool {
    matches!(&e.kind, Kind::Fun(Fun::DiracDelta, _)) || e.children().iter().any(has_dirac)
}

/// g(x) dirac_delta(a x + b) as (g, a, b, the delta's argument): one delta factor, to the first power, of an
/// argument linear in x.
fn dirac_factor(t: &Expr, x: &str) -> Option<(Expr, Expr, Expr, Expr)> {
    let fs = factors(t);
    let i = fs.iter().position(|f| matches!(&f.kind, Kind::Fun(Fun::DiracDelta, _)))?;
    let Kind::Fun(_, a) = &fs[i].kind else { return None };
    if fs.iter().enumerate().any(|(j, f)| j != i && has_dirac(f)) {
        return None;
    }
    let (p, q) = linear(&a[0], x)?;
    let g = mul(fs.iter().enumerate().filter(|(j, _)| *j != i).map(|(_, f)| f.clone()).collect());
    Some((g, p, q, a[0].clone()))
}

/// Whether e has an infinity, NaN or a non-finite float in it.
fn no_value(e: &Expr) -> bool {
    let bad_num = match e.as_num() {
        Some(crate::num::Num::Float(a, b, _)) => !a.is_finite() || !b.is_finite(),
        Some(n) => n.mp_nan(),
        None => false,
    };
    bad_num || e.is_infinite() || e.is_const(Const::Undefined) || e.children().iter().any(no_value)
}

/// Certainly not 0: an exact nonzero number, a real float away from 0 by more than rounding, or a constant of
/// known sign.
fn clearly_nonzero(v: &Expr) -> bool {
    match v.as_num() {
        Some(crate::num::Num::Float(re, im, _)) => *im == 0.0 && re.abs() > 1e-9,
        Some(n @ crate::num::Num::Exact(..)) => !n.is_zero(),
        Some(_) => false,
        None => matches!(crate::domain::const_sign(v), Some(1 | -1)),
    }
}

/// The magnitude of a real constant (0 if it has no interval).
fn magnitude(e: &Expr) -> f64 {
    crate::interval::ival(e, "\u{0}", crate::interval::Iv(0.0, 0.0)).map_or(0.0, |i| i.0.abs().max(i.1.abs()))
}

/// The sign of s - t, two real constants: exactly, or for floats only when the two are apart by more than rounding
/// relative to scale (the size of the numbers compared); None when unknown or within rounding.
fn side(s: &Expr, t: &Expr, scale: f64) -> Option<i32> {
    let d = sub(s, t);
    match d.as_num() {
        Some(crate::num::Num::Float(re, im, _)) => {
            (*im == 0.0 && re.abs() > 1e-9 * scale.max(f64::MIN_POSITIVE)).then(|| if *re > 0.0 { 1 } else { -1 })
        }
        Some(crate::num::Num::Exact(..)) | None => crate::domain::const_sign(&d),
        Some(_) => None,
    }
}

/// n with w = heaviside(u)^n, n a positive integer (n = 1 for heaviside(u)).
fn heaviside_power(w: &Expr, u: &Expr) -> Option<Expr> {
    fun_power(w, u, Fun::Heaviside)
}

/// n with w = sgn(u)^n, n a positive integer.
fn sign_power(w: &Expr, u: &Expr) -> Option<Expr> {
    fun_power(w, u, Fun::Sign)
}

fn fun_power(w: &Expr, u: &Expr, f: Fun) -> Option<Expr> {
    let is_f = |e: &Expr| matches!(&e.kind, Kind::Fun(g, v) if *g == f && v[0] == *u);
    match &w.kind {
        _ if is_f(w) => Some(one()),
        Kind::Pow(b0, e0) if is_f(b0) && e0.as_num().is_some_and(|n| n.is_integer() && n.is_positive()) => Some(e0.clone()),
        _ => None,
    }
}

fn has_fun(e: &Expr, f: Fun) -> bool {
    matches!(&e.kind, Kind::Fun(g, _) if *g == f) || e.children().iter().any(|c| has_fun(c, f.clone()))
}

/// Whether g may jump at x = r: a heaviside, sgn or delta of an argument not clearly a nonzero number there, a floor or
/// ceil of one not a non-integer rational there, or a formal derivative of one depending on x.
fn jumps_at(g: &Expr, x: &str, r: &Expr) -> bool {
    if let Kind::Fun(f, v) = &g.kind {
        if v.iter().any(|a| depends(a, x)) {
            let at = |a: &Expr| subs(a, &[(sym(x), r.clone())]);
            let bad = match f {
                // (a linear argument: by where its root is, relative to the size of the two roots, so that a
                // step with small float coefficients is not near 0 everywhere)
                Fun::Heaviside | Fun::Sign | Fun::DiracDelta => match linear(&v[0], x) {
                    Some((p2, q2)) => {
                        let r2 = neg(&div(&q2, &p2));
                        !matches!(side(r, &r2, magnitude(r).max(magnitude(&r2))), Some(1 | -1))
                    }
                    None => !clearly_nonzero(&at(&v[0])),
                },
                Fun::Floor | Fun::Ceil => !at(&v[0]).as_num().and_then(|n| n.as_rat()).is_some_and(|q| !q.is_integer()),
                Fun::Deriv(..) => true,
                _ => false,
            };
            if bad {
                return true;
            }
        }
    }
    g.children().iter().any(|c| jumps_at(c, x, r))
}

/// Each term g(x) dirac_delta(a x + b) of a sum as g(-b/a) dirac_delta(a x + b).
fn sift(e: &Expr, x: &str) -> Expr {
    let one_term = |t: &Expr| match dirac_factor(t, x) {
        Some((g, p, q, u)) => mul2(&subs(&g, &[(sym(x), neg(&div(&q, &p)))]), &fun1(Fun::DiracDelta, &u)),
        None => t.clone(),
    };
    match &e.kind {
        Kind::Add(v) => add(v.iter().map(one_term).collect()),
        _ => one_term(e),
    }
}

/// (c g(p)) h(q) as a sum of two waves, g and h sine or cosine; c h(q) for a constant c.
fn times_wave(t: &Expr, q: &Expr, x: &str) -> Option<Expr> {
    let Kind::Fun(h, ha) = &q.kind else { return None };
    let (wave, rest): (Vec<Expr>, Vec<Expr>) = factors(t).into_iter().partition(|u| depends(u, x) && matches!(&u.kind, Kind::Fun(Fun::Sin | Fun::Cos, _)));
    let c = mul(rest);
    let [w] = &wave[..] else {
        return wave.is_empty().then(|| mul2(&c, q));
    };
    let Kind::Fun(g, ga) = &w.kind else { return None };
    let (p, q) = (&ga[0], &ha[0]);
    let (plus, minus) = (expand(&add2(p, q)), expand(&sub(p, q)));
    let r = match (g, h) {
        (Fun::Sin, Fun::Cos) => add2(&sin(&plus), &sin(&minus)),
        (Fun::Cos, Fun::Sin) => sub(&sin(&plus), &sin(&minus)),
        (Fun::Sin, Fun::Sin) => sub(&cos(&minus), &cos(&plus)),
        (Fun::Cos, Fun::Cos) => add2(&cos(&minus), &cos(&plus)),
        _ => return None,
    };
    Some(mul(vec![rat(1, 2), c, r]))
}

fn linear(e: &Expr, x: &str) -> Option<(Expr, Expr)> {
    // (sparse: a high power of x, x^(2^63 - 1), is not linear, and is never
    // made dense to find that out)
    let c = crate::poly::sparse_coeffs(e, x)?;
    if c.keys().any(|k| *k > 1) {
        return None;
    }
    let a = c.get(&1)?.clone();
    let b = c.get(&0).cloned().unwrap_or_else(zero);
    if a.is_zero() || depends(&a, x) || depends(&b, x) {
        return None;
    }
    Some((a, b))
}

/// The factors of a product (or the single factor).
fn factors(e: &Expr) -> Vec<Expr> {
    match &e.kind {
        Kind::Mul(v) => v.clone(),
        _ => vec![e.clone()],
    }
}

/// (factors free of x, factors depending on x) as two products.
pub(crate) fn split_const(e: &Expr, x: &str) -> (Expr, Expr) {
    let (c, d): (Vec<Expr>, Vec<Expr>) = factors(e).into_iter().partition(|f| !depends(f, x));
    (mul(c), mul(d))
}

fn is_poly(e: &Expr, x: &str) -> bool {
    crate::poly::coeffs(e, x).is_some()
}

/// e as a fraction with the factors common to the numerator and the
/// denominator cancelled, by their bases (no factoring, no expansion).
fn cancel(e: &Expr) -> Expr {
    let (n, d) = together(e);
    if d.is_one() {
        return n;
    }
    let mut num: Vec<(Expr, Expr)> = factors(&n).iter().map(base_exp).collect();
    let mut den: Vec<(Expr, Expr)> = vec![];
    for f in factors(&d) {
        let (b, k) = base_exp(&f);
        match num.iter_mut().find(|(c, _)| c == &b) {
            Some(entry) => entry.1 = sub(&entry.1, &k),
            None => den.push((b, k)),
        }
    }
    let up: Vec<Expr> = num.iter().map(|(b, k)| pow(b, k)).collect();
    let down: Vec<Expr> = den.iter().map(|(b, k)| pow(b, k)).collect();
    div(&mul(up), &mul(down))
}

fn is_expanded_poly(e: &Expr, x: &str) -> bool {
    expand(e) == *e && depends(e, x)
}

fn fresh(depth: u32) -> String {
    format!("_u{}", depth)
}

impl<'a> Ctx<'a> {
    fn xs(&self) -> Expr {
        sym(self.x)
    }

    fn int(&self, f: &Expr, depth: u32) -> Option<Expr> {
        sagebrush_interrupt::check();
        if depth > 14 {
            return None;
        }
        // a work budget per integrate() call, and the integrands that
        // already failed (searches revisit them by many paths)
        let key = (f.clone(), self.x.to_string(), self.inv, self.lin);
        let over = WORK.with(|w| {
            w.set(w.get() + 1);
            w.get() > 4000
        });
        if over || FAILED.with(|m| m.borrow().contains(&key)) {
            return None;
        }
        // an integrand already being integrated up the stack: a cycle
        // (expand <-> simplify), not progress
        if !ACTIVE.with(|a| a.borrow_mut().insert(key.clone())) {
            return None;
        }
        let r = self.int_search(f, depth);
        ACTIVE.with(|a| a.borrow_mut().remove(&key));
        if r.is_none() {
            FAILED.with(|m| m.borrow_mut().insert(key));
        }
        r
    }

    fn int_search(&self, f: &Expr, depth: u32) -> Option<Expr> {
        let x = self.x;
        if !depends(f, x) {
            return step("constant", f, x, || Some(mul2(f, &self.xs())));
        }
        if let Some(p) = QPoly::from_expr(f, x) {
            // a polynomial: Maxima expands it unless a nonlinear
            // substitution applies (x^2 (x^3 + 1)^4 = (x^3 + 1)^5/15)
            if p.deg() >= 1 {
                if !is_expanded_poly(f, x) {
                    if let Some(r) = self.substitution_where(f, depth, |u| linear(u, x).is_none()) {
                        return Some(r);
                    }
                }
                return step("polynomial", f, x, || crate::ratint::integrate_rational(&p, &QPoly::one(), &self.xs()));
            }
        }
        // a polynomial with symbolic coefficients: term by term, expanded
        if let Some(cs) = crate::poly::coeffs(f, x) {
            if cs.len() >= 2 && cs.iter().all(|c| !depends(c, x)) && !is_expanded_poly(f, x) {
                if let Some(r) = self.substitution_where(f, depth, |u| linear(u, x).is_none()) {
                    return Some(r);
                }
            }
            if cs.len() >= 2 && cs.iter().all(|c| !depends(c, x)) {
                return step("polynomial", f, x, || {
                    Some(add(cs.iter().enumerate().map(|(k, c)| {
                        mul2(&div(c, &int(k as i64 + 1)), &pow(&self.xs(), &int(k as i64 + 1)))
                    }).collect()))
                });
            }
        }
        if let Some(r) = self.dirac(f) {
            return Some(r);
        }
        if let Some(r) = self.formal_derivative(f) {
            return Some(r);
        }
        if let Some(r) = self.table(f) {
            return Some(r);
        }
        if let Kind::Add(v) = &f.kind {
            if let Some(r) = step("sum rule", f, x, || {
                let mut out = vec![];
                for t in v {
                    out.push(self.int(t, depth + 1)?);
                }
                Some(add(out))
            }) {
                return Some(r);
            }
        }
        let (c, g) = split_const(f, x);
        if !c.is_one() {
            return step("constant multiple", f, x, || Some(mul2(&c, &self.int(&g, depth + 1)?)));
        }
        if let Some(r) = self.rational(f) {
            return Some(r);
        }
        if let Some(r) = self.quadratic_param(f) {
            return Some(r);
        }
        if let Some(r) = self.linear_factors(f) {
            return Some(r);
        }
        if let Some(r) = self.trig(f, depth) {
            return Some(r);
        }
        if let Some(r) = self.exp_sin(f) {
            return Some(r);
        }
        if let Some(r) = self.parts(f, depth) {
            return Some(r);
        }
        if let Some(r) = self.substitution(f, depth) {
            return Some(r);
        }
        if let Some(r) = self.sqrt_quadratic(f, depth) {
            return Some(r);
        }
        if let Some(r) = self.trig_substitution(f, depth) {
            return Some(r);
        }
        if let Some(r) = self.rational_exp(f, depth) {
            return Some(r);
        }
        if let Some(r) = self.gaussian(f) {
            return Some(r);
        }
        if let Some(r) = self.hyperbolic_exp(f, depth) {
            return Some(r);
        }
        if let Some(r) = self.weierstrass(f, depth) {
            return Some(r);
        }
        let e = expand(f);
        if e != *f {
            if let Some(r) = step("expand", f, x, || self.int(&e, depth + 1)) {
                return Some(r);
            }
        }
        let (_, d) = together(f);
        if !d.is_one() {
            let q = simplify_rational(f);
            if q != *f {
                return step("simplify", f, x, || self.int(&q, depth + 1));
            }
        }
        None
    }

    // ---------------------------------------------------------------- table

    fn table(&self, f: &Expr) -> Option<Expr> {
        let x = self.x;
        let xs = self.xs();
        match &f.kind {
            Kind::Sym(_) => step("power rule", f, x, || Some(div(&pow(&xs, &int(2)), &int(2)))),
            Kind::Pow(b, n) if n.as_i64() == Some(2) && matches!(b.kind, Kind::Fun(..)) => {
                // sec^2, csc^2, sech^2, csch^2 of a linear argument
                let Kind::Fun(g, args) = &b.kind else { return None };
                let (a, _) = linear(args.first()?, x)?;
                let u = &args[0];
                let r = match g {
                    Fun::Sec => fun1(Fun::Tan, u),
                    Fun::Csc => neg(&recip(&fun1(Fun::Tan, u))),
                    Fun::Sech => fun1(Fun::Tanh, u),
                    Fun::Csch => neg(&fun1(Fun::Coth, u)),
                    _ => return None,
                };
                step("table", f, x, || Some(div(&r, &a)))
            }
            Kind::Pow(b, n) if n.as_i64() == Some(-2) && matches!(b.kind, Kind::Fun(..)) => {
                // 1/cos^2 and 1/sin^2
                let Kind::Fun(g, args) = &b.kind else { return None };
                let (a, _) = linear(args.first()?, x)?;
                let u = &args[0];
                let r = match g {
                    Fun::Cos => fun1(Fun::Tan, u),
                    Fun::Sin => neg(&recip(&fun1(Fun::Tan, u))),
                    Fun::Cosh => fun1(Fun::Tanh, u),
                    _ => return None,
                };
                step("table", f, x, || Some(div(&r, &a)))
            }
            Kind::Pow(b, n) if n.is_minus_one() && matches!(b.kind, Kind::Fun(Fun::Tan | Fun::Cot | Fun::Sec | Fun::Csc | Fun::Sin | Fun::Cos, _)) => {
                // 1/tan = cot, 1/sin = csc, ...
                let Kind::Fun(g, args) = &b.kind else { return None };
                let u = &args[0];
                let (a, _) = linear(u, x)?;
                let r = match g {
                    Fun::Tan => log(&sin(u)),
                    Fun::Cot => log(&fun1(Fun::Sec, u)),
                    Fun::Sec => sin(u),
                    Fun::Csc => neg(&cos(u)),
                    Fun::Sin => neg(&log(&add2(&fun1(Fun::Cot, u), &fun1(Fun::Csc, u)))),
                    Fun::Cos => log(&add2(&fun1(Fun::Sec, u), &fun1(Fun::Tan, u))),
                    _ => return None,
                };
                step("table", f, x, || Some(div(&r, &a)))
            }
            Kind::Pow(b, n) if !depends(n, x) => {
                let (a, _) = linear(b, x)?;
                if n.is_minus_one() {
                    return step("1/u gives log(u)", f, x, || Some(div(&log(b), &a)));
                }
                // fractional and integer powers of a linear function
                step("power rule", f, x, || {
                    let n1 = add2(n, &one());
                    Some(div(&pow(b, &n1), &mul2(&n1, &a)))
                })
            }
            Kind::Pow(b, e) if !depends(b, x) => {
                let (a, _) = linear(e, x)?;
                if b.is_const(Const::E) {
                    return step("exponential", f, x, || Some(div(f, &a)));
                }
                step("exponential", f, x, || Some(div(f, &mul2(&a, &log(b)))))
            }
            Kind::Mul(v) if v.len() == 2 => {
                // sec tan, csc cot
                let (Kind::Fun(g, ga), Kind::Fun(h, ha)) = (&v[0].kind, &v[1].kind) else { return None };
                if ga != ha {
                    return None;
                }
                let (a, _) = linear(ga.first()?, x)?;
                let u = &ga[0];
                let r = match (g, h) {
                    (Fun::Sec, Fun::Tan) | (Fun::Tan, Fun::Sec) => recip(&cos(u)),
                    (Fun::Csc, Fun::Cot) | (Fun::Cot, Fun::Csc) => neg(&recip(&sin(u))),
                    (Fun::Sech, Fun::Tanh) | (Fun::Tanh, Fun::Sech) => neg(&fun1(Fun::Sech, u)),
                    _ => return None,
                };
                step("table", f, x, || Some(div(&r, &a)))
            }
            Kind::Fun(g, args) if args.len() == 1 => {
                let u = &args[0];
                let (a, _) = linear(u, x)?;
                let r = match g {
                    Fun::Sin => neg(&cos(u)),
                    Fun::Cos => sin(u),
                    Fun::Tan => log(&fun1(Fun::Sec, u)),
                    Fun::Cot => log(&sin(u)),
                    Fun::Sec => log(&add2(&fun1(Fun::Sec, u), &fun1(Fun::Tan, u))),
                    Fun::Csc => neg(&log(&add2(&fun1(Fun::Cot, u), &fun1(Fun::Csc, u)))),
                    Fun::Sinh => fun1(Fun::Cosh, u),
                    Fun::Cosh => fun1(Fun::Sinh, u),
                    Fun::Tanh => log(&fun1(Fun::Cosh, u)),
                    Fun::Coth => log(&fun1(Fun::Sinh, u)),
                    Fun::Sech => fun1(Fun::Atan, &fun1(Fun::Sinh, u)),
                    Fun::Log => sub(&mul2(u, &log(u)), u),
                    Fun::Atan => sub(&mul2(u, &fun1(Fun::Atan, u)), &div(&log(&add2(&pow(u, &int(2)), &one())), &int(2))),
                    Fun::Asin => add2(&mul2(u, &fun1(Fun::Asin, u)), &sqrt(&sub(&one(), &pow(u, &int(2))))),
                    Fun::Acos => sub(&mul2(u, &fun1(Fun::Acos, u)), &sqrt(&sub(&one(), &pow(u, &int(2))))),
                    Fun::Asinh => sub(&mul2(u, &fun1(Fun::Asinh, u)), &sqrt(&add2(&pow(u, &int(2)), &one()))),
                    Fun::Acosh => sub(&mul2(u, &fun1(Fun::Acosh, u)), &sqrt(&sub(&pow(u, &int(2)), &one()))),
                    Fun::Atanh => add2(&mul2(u, &fun1(Fun::Atanh, u)), &div(&log(&sub(&one(), &pow(u, &int(2)))), &int(2))),
                    Fun::Erf => add2(&mul2(u, &fun1(Fun::Erf, u)), &div(&exp(&neg(&pow(u, &int(2)))), &sqrt(&pi()))),
                    Fun::Erfc => sub(&mul2(u, &fun1(Fun::Erfc, u)), &div(&exp(&neg(&pow(u, &int(2)))), &sqrt(&pi()))),
                    Fun::Erfi => sub(&mul2(u, &fun1(Fun::Erfi, u)), &div(&exp(&pow(u, &int(2))), &sqrt(&pi()))),
                    Fun::Psi => fun1(Fun::LogGamma, u),
                    _ => return None,
                };
                let rule = match g {
                    Fun::Log | Fun::Atan | Fun::Asin | Fun::Acos | Fun::Asinh | Fun::Acosh | Fun::Atanh | Fun::Erf | Fun::Erfc | Fun::Erfi => "table (by parts)",
                    _ => "table",
                };
                step(rule, f, x, || Some(div(&r, &a)))
            }
            _ => None,
        }
    }

    // ---------------------------------------------------------------- rational

    /// g(x) dirac_delta(a x + b): g(-b/a)/a heaviside(a x + b), as Sage (Maxima) gives it (by its derivative and the
    /// sifting property; 1/a, not 1/|a|, as Maxima writes it).
    /// D[0](f)(p x + q): f(p x + q)/p, for a named one-argument function (floor, ceil and the functions Sage
    /// differentiates formally): integrate(diff(floor(x), x), x) is floor(x), as in Sage.
    fn formal_derivative(&self, f: &Expr) -> Option<Expr> {
        let x = self.x;
        let (c, rest) = split_coeff(f);
        let Kind::Fun(Fun::Deriv(name, idx), a) = &rest.kind else { return None };
        if idx.as_slice() != [0] || a.len() != 1 {
            return None;
        }
        let g = Fun::from_name(name)?;
        let (p, _) = linear(&a[0], x)?;
        step("formal derivative", f, x, || Some(mul(vec![num(c.clone()), recip(&p), fun1(g.clone(), &a[0])])))
    }

    fn dirac(&self, f: &Expr) -> Option<Expr> {
        let x = self.x;
        let (g, p, q, u) = dirac_factor(f, x)?;
        let c = subs(&g, &[(self.xs(), neg(&div(&q, &p)))]);
        if depends(&c, x) {
            return None;
        }
        step("sifting (dirac_delta)", f, x, || Some(mul(vec![c.clone(), recip(&p), fun1(Fun::Heaviside, &u)])))
    }

    fn rational(&self, f: &Expr) -> Option<Expr> {
        let x = self.x;
        let (n, d) = together(f);
        let qn = QPoly::from_expr(&n, x)?;
        let qd = QPoly::from_expr(&d, x)?;
        if qd.deg() < 1 && qn.deg() < 0 {
            return None;
        }
        let rule = if qd.deg() >= 1 { "partial fractions" } else { "polynomial" };
        step(rule, f, x, || crate::ratint::integrate_rational(&qn, &qd, &self.xs()))
    }

    /// (r x + s)/(A x^2 + B x + C) with symbolic coefficients: a log and
    /// an arctangent (or a log) when the sign of 4AC - B^2 is clear (sums
    /// of squares of the parameters are positive, as Maxima assumes).
    fn quadratic_param(&self, f: &Expr) -> Option<Expr> {
        let x = self.x;
        let xs = self.xs();
        let (n, d) = together(f);
        let dc = crate::poly::coeffs(&d, x)?;
        let nc = crate::poly::coeffs(&n, x)?;
        if dc.len() != 3 || nc.len() > 2 || dc.iter().chain(nc.iter()).any(|c| depends(c, x)) {
            return None;
        }
        let (a, b, c) = (&dc[2], &dc[1], &dc[0]);
        let (r, s_) = (nc.get(1).cloned().unwrap_or_else(zero), nc[0].clone());
        let disc = expand(&sub(&mul(vec![int(4), a.clone(), c.clone()]), &pow(b, &int(2))));
        let lin = add2(&mul(vec![int(2), a.clone(), xs.clone()]), b);
        let t = sub(&s_, &div(&mul2(&r, b), &mul2(&int(2), a)));
        let mut out = vec![];
        if !r.is_zero() {
            out.push(mul2(&div(&r, &mul2(&int(2), a)), &log(&d)));
        }
        if !t.is_zero() {
            // (either square root of the discriminant gives an antiderivative:
            // both forms are even in sd, so the plain root serves for every
            // value of the parameters, real or complex, as Sage's arctan(x/y)/y)
            if positive(&disc) {
                let sd = sqrt_even(&disc);
                out.push(mul(vec![int(2), t, recip(&sd), fun1(Fun::Atan, &div(&lin, &sd))]));
            } else if positive(&neg(&disc)) {
                let sd = sqrt_even(&neg(&disc));
                out.push(mul(vec![t, recip(&sd), log(&div(&sub(&lin, &sd), &add2(&lin, &sd)))]));
            } else {
                return None;
            }
        }
        step("partial fractions (quadratic)", f, x, || Some(add(out)))
    }

    /// n/((p_1 x + q_1)...(p_k x + q_k)), distinct linear factors with
    /// symbolic coefficients: the residue at each root gives a log.
    fn linear_factors(&self, f: &Expr) -> Option<Expr> {
        let x = self.x;
        let xs = self.xs();
        let (n, d) = together(f);
        let nc = crate::poly::coeffs(&n, x)?;
        if nc.iter().any(|c| depends(c, x)) {
            return None;
        }
        let mut lins = vec![];
        let mut konst = vec![];
        for g in factors(&d) {
            if !depends(&g, x) {
                konst.push(g);
                continue;
            }
            let (pi, qi) = linear(&g, x)?;
            lins.push((pi, qi, g.clone()));
        }
        if lins.len() < 2 || nc.len() > lins.len() || lins.iter().any(|(_, _, g)| lins.iter().filter(|(_, _, h)| h == g).count() > 1) {
            return None;
        }
        let k = mul(konst);
        let mut out = vec![];
        for (i, (pi, qi, gi)) in lins.iter().enumerate() {
            let r = neg(&div(qi, pi));
            let mut den = mul2(pi, &k);
            for (j, (pj, qj, _)) in lins.iter().enumerate() {
                if j != i {
                    den = mul2(&den, &add2(&mul2(pj, &r), qj));
                }
            }
            let a = cancel(&div(&subs(&n, &[(xs.clone(), r.clone())]), &den));
            out.push(mul2(&div(&a, pi), &log(gi)));
        }
        step("partial fractions (linear factors)", f, x, || Some(add(out)))
    }

    // ---------------------------------------------------------------- substitution

    /// Derivative divides: f = g(u) u' for an inner expression u.
    fn substitution(&self, f: &Expr, depth: u32) -> Option<Expr> {
        self.substitution_where(f, depth, |_| true)
    }

    fn substitution_where(&self, f: &Expr, depth: u32, keep: impl Fn(&Expr) -> bool) -> Option<Expr> {
        let x = self.x;
        let xs = self.xs();
        let mut cands = vec![];
        collect_inner(f, x, &mut cands);
        // radicals of x with different indices: u = x^(1/lcm)
        let mut dens = vec![];
        exponent_denominators(f, &xs, &mut dens);
        if dens.len() >= 2 {
            // (checked: an lcm past 60 is no candidate, and past i64 it is
            // never formed; x^(1/4294967291) and x^(1/4294967279) give
            // 18446743979220271189)
            let l = dens.iter().try_fold(1i64, |acc, d| {
                let m = (acc / num_integer::gcd(acc, *d)).checked_mul(*d)?;
                (m <= 60).then_some(m)
            });
            if let Some(l) = l {
                cands.push(pow(&xs, &rat(1, l)));
            }
        }
        // a factor x^m next to powers of x: u = x^(m+1) (x/(1 + x^4): u = x^2)
        for g in factors(f) {
            let (b, e) = base_exp(&g);
            if b == xs {
                if let Some(m) = e.as_i64().filter(|m| *m >= 1) {
                    cands.push(pow(&xs, &int(m + 1)));
                }
            }
        }
        cands.retain(|u| u != &xs && u != f && keep(u) && !(self.lin && linear(u, x).is_some()));
        cands.sort_by_key(|u| std::cmp::Reverse(crate::simplify::size(u)));
        cands.dedup();
        for u in cands {
            let du = diff(&u, x);
            if du.is_zero() {
                continue;
            }
            let un = fresh(depth);
            let us = sym(&un);
            let q = div(f, &du);
            let mut g = replace_u(&q, &u, &us, x);
            let mut used_inverse = false;
            if depends(&g, x) {
                // common factors cancelled (structurally: factoring is expensive)
                let q2 = cancel(&q);
                g = replace_u(&q2, &u, &us, x);
                if depends(&g, x) {
                    // x itself in terms of u: x = (u - b)/a, u^(1/k), e^u, ...
                    let lin = linear(&u, x).is_some();
                    if self.inv && !lin {
                        continue;
                    }
                    let Some(xu) = inverse(&u, x, &us) else { continue };
                    g = subs(&g, &[(xs.clone(), xu)]);
                    if depends(&g, x) {
                        continue;
                    }
                    used_inverse = !lin;
                }
            }
            if g == *f {
                continue;
            }
            let r = step(&format!("substitute u = {}", crate::to_string(&u)), f, x, || {
                let inner = Ctx { x: &un, inv: self.inv || used_inverse, lin: linear(&u, x).is_some() };
                let h = inner.int(&g, depth + 1)?;
                let r = tidy(&subs(&h, &[(us.clone(), u.clone())]));
                // inverse substitutions (x = u^(1/k), ...) can leave branch
                // errors: check before accepting
                if used_inverse && !verify_numeric(f, &r, x) {
                    return None;
                }
                Some(r)
            });
            if r.is_some() {
                return r;
            }
        }
        None
    }

    // ---------------------------------------------------------------- parts

    fn parts(&self, f: &Expr, depth: u32) -> Option<Expr> {
        let x = self.x;
        let trans_dv = |e: &Expr| -> bool {
            match &e.kind {
                Kind::Pow(b, n) if !depends(b, x) => linear(n, x).is_some(),
                Kind::Pow(b, n) if n.as_i64() == Some(2) => matches!(&b.kind, Kind::Fun(Fun::Sec | Fun::Csc, a) if linear(&a[0], x).is_some()),
                Kind::Fun(Fun::Sin | Fun::Cos | Fun::Sinh | Fun::Cosh, a) => linear(&a[0], x).is_some(),
                _ => false,
            }
        };
        let trans_u = |e: &Expr| -> bool {
            match &e.kind {
                Kind::Fun(Fun::Log | Fun::Atan | Fun::Asin | Fun::Acos | Fun::Asinh | Fun::Acosh | Fun::Atanh | Fun::Acot, _) => true,
                Kind::Pow(b, n) => matches!(b.kind, Kind::Fun(Fun::Log, _)) && n.as_i64().map_or(false, |k| k > 0),
                _ => false,
            }
        };
        // polynomial factors and the rest
        let (p, mut t): (Vec<Expr>, Vec<Expr>) = factors(f).into_iter().partition(|g| is_poly(g, x));
        if t.len() == 2 && t.iter().all(|g| trans_dv(g)) {
            // e^(a x) sin(b x) as one factor
            t = vec![mul(t)];
        }
        if t.len() != 1 {
            return None;
        }
        let p = mul(p);
        let t = &t[0];
        if depends(&p, x) && (trans_dv(t) || matches!(t.kind, Kind::Mul(_))) {
            // u = P (a polynomial), dv = T: P V - int(P' V)
            return step("integration by parts", f, x, || {
                let v = self.int(t, depth + 1)?;
                let rest = self.int(&expand(&mul2(&diff(&p, x), &v)), depth + 1)?;
                Some(sub(&mul2(&p, &v), &rest))
            });
        }
        if trans_u(t) {
            // u = T (log, inverse trig), dv = P: T W - int(W T')
            return step("integration by parts", f, x, || {
                let w = self.int(&p, depth + 1)?;
                let rest = self.int(&cancel(&mul2(&w, &diff(t, x))), depth + 1)?;
                Some(sub(&mul2(t, &w), &rest))
            });
        }
        None
    }

    /// e^(a x + b) sin(c x + d) and e^(a x + b) cos(c x + d).
    fn exp_sin(&self, f: &Expr) -> Option<Expr> {
        let x = self.x;
        let fs = factors(f);
        if fs.len() != 2 {
            return None;
        }
        let (ex, tr) = if matches!(fs[0].kind, Kind::Pow(..)) { (&fs[0], &fs[1]) } else { (&fs[1], &fs[0]) };
        let Kind::Pow(b, e) = &ex.kind else { return None };
        if !b.is_const(Const::E) {
            return None;
        }
        let (a, _) = linear(e, x)?;
        let Kind::Fun(g, args) = &tr.kind else { return None };
        let (c, _) = linear(&args[0], x)?;
        let v = &args[0];
        let den = add2(&pow(&a, &int(2)), &pow(&c, &int(2)));
        let num = match g {
            Fun::Sin => sub(&mul2(&a, &sin(v)), &mul2(&c, &cos(v))),
            Fun::Cos => add2(&mul2(&a, &cos(v)), &mul2(&c, &sin(v))),
            _ => return None,
        };
        step("integration by parts twice", f, x, || Some(div(&mul2(&num, ex), &den)))
    }

    // ---------------------------------------------------------------- trig

    fn trig(&self, f: &Expr, depth: u32) -> Option<Expr> {
        let x = self.x;
        let fs = factors(f);
        // sin(u)^m cos(u)^n (m, n rational), tan(u)^n, sec(u)^n, csc(u)^n,
        // cot(u)^n; other trigonometric functions of u become sin and cos
        let mut arg: Option<Expr> = None;
        let (mut m, mut n) = (Q::zero(), Q::zero());
        let mut single: Option<(Fun, i64)> = None;
        let (mut tan_sec, mut cot_csc, mut other) = (false, false, false);
        for g in &fs {
            let (b, e) = base_exp(g);
            let k = e.as_rat()?.clone();
            let Kind::Fun(h, a) = &b.kind else { return None };
            if a.len() != 1 {
                return None;
            }
            match &arg {
                None => arg = Some(a[0].clone()),
                Some(u) if u != &a[0] => return self.product_to_sum(f, depth),
                _ => {}
            }
            match h {
                Fun::Sin => {
                    m += &k;
                    other = true;
                }
                Fun::Cos => {
                    n += &k;
                    other = true;
                }
                Fun::Tan => {
                    m += &k;
                    n -= &k;
                    tan_sec = true;
                }
                Fun::Sec => {
                    n -= &k;
                    tan_sec = true;
                }
                Fun::Cot => {
                    n += &k;
                    m -= &k;
                    cot_csc = true;
                }
                Fun::Csc => {
                    m -= &k;
                    cot_csc = true;
                }
                _ => return None,
            }
            if fs.len() == 1 && matches!(h, Fun::Tan | Fun::Sec | Fun::Csc | Fun::Cot) && k >= Q::from_integer(2.into()) {
                single = Some((h.clone(), k.to_integer().try_into().ok().filter(|_| k.is_integer())?));
            }
        }
        if tan_sec && !cot_csc && !other && single.is_none() {
            if let Some(r) = self.tan_sec(f, depth) {
                return Some(r);
            }
        }
        if cot_csc && !tan_sec && !other && single.is_none() {
            if let Some(r) = self.cot_csc(f, depth) {
                return Some(r);
            }
        }
        let u = arg?;
        let (a, _) = linear(&u, x)?;
        let w = sym(&fresh(depth));
        let wn = fresh(depth);
        let inner = Ctx { x: &wn, inv: self.inv, lin: false };
        if let Some((h, k)) = single {
            if k < 2 {
                return None;
            }
            if h == Fun::Sec && k % 2 == 0 {
                return self.tan_sec(f, depth);
            }
            return step("trigonometric reduction", f, x, || {
                let kq = int(k);
                let k1 = int(k - 1);
                let r = match h {
                    // tan^k = tan^(k-2) sec^2 - tan^(k-2)
                    Fun::Tan => sub(&div(&pow(&fun1(Fun::Tan, &u), &k1), &mul2(&k1, &a)), &self.int(&pow(&fun1(Fun::Tan, &u), &int(k - 2)), depth + 1)?),
                    Fun::Cot => sub(&neg(&div(&pow(&fun1(Fun::Cot, &u), &k1), &mul2(&k1, &a))), &self.int(&pow(&fun1(Fun::Cot, &u), &int(k - 2)), depth + 1)?),
                    // sec^k = sec^(k-2) tan/(k-1) + (k-2)/(k-1) int sec^(k-2)
                    Fun::Sec => add2(
                        &div(&mul2(&pow(&fun1(Fun::Sec, &u), &int(k - 2)), &fun1(Fun::Tan, &u)), &mul2(&k1, &a)),
                        &mul2(&div(&int(k - 2), &k1), &self.int(&pow(&fun1(Fun::Sec, &u), &int(k - 2)), depth + 1)?),
                    ),
                    Fun::Csc => add2(
                        &neg(&div(&mul2(&pow(&fun1(Fun::Csc, &u), &int(k - 2)), &fun1(Fun::Cot, &u)), &mul2(&k1, &a))),
                        &mul2(&div(&int(k - 2), &k1), &self.int(&pow(&fun1(Fun::Csc, &u), &int(k - 2)), depth + 1)?),
                    ),
                    _ => return None,
                };
                let _ = kq;
                Some(r)
            });
        }
        let mi = m.is_integer().then(|| m.to_integer().try_into().ok()).flatten();
        let ni = n.is_integer().then(|| n.to_integer().try_into().ok()).flatten();
        let (mq, nq) = (qnum(m.clone()), qnum(n.clone()));
        if mi.map_or(false, |v: i64| v.rem_euclid(2) == 1) {
            // w = cos u: sin^m cos^n du = -(1 - w^2)^((m-1)/2) w^n dw / a
            let mv = mi.unwrap();
            let g = mul2(&pow(&sub(&one(), &pow(&w, &int(2))), &int((mv - 1).div_euclid(2))), &pow(&w, &nq));
            return step("substitute w = cos", f, x, || {
                let h = inner.int(&expand(&g), depth + 1)?;
                Some(neg(&div(&subs(&h, &[(w.clone(), cos(&u))]), &a)))
            });
        }
        if ni.map_or(false, |v: i64| v.rem_euclid(2) == 1) {
            let nv = ni.unwrap();
            let g = mul2(&pow(&w, &mq), &pow(&sub(&one(), &pow(&w, &int(2))), &int((nv - 1).div_euclid(2))));
            return step("substitute w = sin", f, x, || {
                let h = inner.int(&expand(&g), depth + 1)?;
                Some(div(&subs(&h, &[(w.clone(), sin(&u))]), &a))
            });
        }
        let (Some(mv), Some(nv)) = (mi, ni) else { return None };
        if nv < 0 && mv >= 0 && mv + nv <= -2 {
            // tan^m sec^(-(m + n)): w = tan
            let k = -(mv + nv);
            let g = mul2(&pow(&w, &int(mv)), &pow(&add2(&one(), &pow(&w, &int(2))), &int((k - 2) / 2)));
            return step("substitute w = tan", f, x, || {
                let h = inner.int(&expand(&g), depth + 1)?;
                Some(div(&subs(&h, &[(w.clone(), fun1(Fun::Tan, &u))]), &a))
            });
        }
        if mv < 0 && nv >= 0 && mv + nv <= -2 {
            // cot^n csc^(-(m + n)): w = cot
            let k = -(mv + nv);
            let g = mul2(&pow(&w, &int(nv)), &pow(&add2(&one(), &pow(&w, &int(2))), &int((k - 2) / 2)));
            return step("substitute w = cot", f, x, || {
                let h = inner.int(&expand(&g), depth + 1)?;
                Some(neg(&div(&subs(&h, &[(w.clone(), fun1(Fun::Cot, &u))]), &a)))
            });
        }
        if mv < 0 && nv > 0 {
            // cot^2 = csc^2 - 1: cos^n = (1 - sin^2)^(n/2), term by term
            let g = expand(&mul2(&pow(&sin(&u), &int(mv)), &pow(&sub(&one(), &pow(&sin(&u), &int(2))), &int(nv / 2))));
            return step("Pythagorean identity", f, x, || self.int(&g, depth + 1));
        }
        if nv < 0 && mv > 0 {
            let g = expand(&mul2(&pow(&cos(&u), &int(nv)), &pow(&sub(&one(), &pow(&cos(&u), &int(2))), &int(mv / 2))));
            return step("Pythagorean identity", f, x, || self.int(&g, depth + 1));
        }
        if mv < 0 || nv < 0 || mv + nv < 2 {
            return None;
        }
        // both even: sin^2 = (1 - cos 2u)/2, cos^2 = (1 + cos 2u)/2
        let c2 = cos(&mul2(&int(2), &u));
        let g = mul2(
            &pow(&div(&sub(&one(), &c2), &int(2)), &int(mv / 2)),
            &pow(&div(&add2(&one(), &c2), &int(2)), &int(nv / 2)),
        );
        step("power reduction", f, x, || self.int(&expand(&g), depth + 1))
    }

    /// Products of sines and cosines of different (linear) arguments, as a sum of sines and cosines.
    fn product_to_sum(&self, f: &Expr, depth: u32) -> Option<Expr> {
        let mut fs = vec![];
        for g in factors(f) {
            let (b, e) = base_exp(&g);
            let k = e.as_i64().filter(|k| *k >= 1 && *k <= 8)?;
            if !matches!(b.kind, Kind::Fun(Fun::Sin | Fun::Cos, _)) {
                return None;
            }
            for _ in 0..k {
                fs.push(b.clone());
            }
        }
        if fs.len() < 2 {
            return None;
        }
        // One factor after another, so that the depth does not grow with the powers.
        let mut sum = fs[0].clone();
        for q in &fs[1..] {
            let terms = match &sum.kind {
                Kind::Add(v) => v.clone(),
                _ => vec![sum.clone()],
            };
            sum = tidy(&expand(&add(terms.iter().map(|t| times_wave(t, q, self.x)).collect::<Option<Vec<_>>>()?)));
        }
        step("product to sum", f, self.x, || self.int(&sum, depth + 1))
    }

    /// cot(u)^m csc(u)^n: u = cot for n even, u = csc for m odd.
    fn cot_csc(&self, f: &Expr, depth: u32) -> Option<Expr> {
        let x = self.x;
        let (mut m, mut n, mut arg) = (0i64, 0i64, None::<Expr>);
        for g in factors(f) {
            let (b, e) = base_exp(&g);
            let k = e.as_i64()?;
            let Kind::Fun(h, a) = &b.kind else { return None };
            if arg.as_ref().map_or(false, |u| u != &a[0]) {
                return None;
            }
            arg = Some(a[0].clone());
            match h {
                Fun::Cot => m += k,
                Fun::Csc => n += k,
                _ => return None,
            }
        }
        let u = arg?;
        let (a, _) = linear(&u, x)?;
        let wn = fresh(depth);
        let w = sym(&wn);
        let inner = Ctx { x: &wn, inv: self.inv, lin: false };
        if n >= 2 && n % 2 == 0 && m >= 0 {
            let g = mul2(&pow(&w, &int(m)), &pow(&add2(&one(), &pow(&w, &int(2))), &int((n - 2) / 2)));
            return step("substitute w = cot", f, x, || {
                let h = inner.int(&expand(&g), depth + 1)?;
                Some(neg(&div(&subs(&h, &[(w.clone(), fun1(Fun::Cot, &u))]), &a)))
            });
        }
        if m >= 1 && m % 2 == 1 && n >= 1 {
            let g = mul2(&pow(&sub(&pow(&w, &int(2)), &one()), &int((m - 1) / 2)), &pow(&w, &int(n - 1)));
            return step("substitute w = csc", f, x, || {
                let h = inner.int(&expand(&g), depth + 1)?;
                Some(neg(&div(&subs(&h, &[(w.clone(), fun1(Fun::Csc, &u))]), &a)))
            });
        }
        None
    }

    // ---------------------------------------------------------------- square roots

    /// Integrands with sqrt(a x^2 + b x + c): (r x + s) Q^(-1/2), Q^(1/2), Q^(-3/2).
    fn sqrt_quadratic(&self, f: &Expr, depth: u32) -> Option<Expr> {
        let x = self.x;
        let xs = self.xs();
        let fs = factors(f);
        let (mut root, mut rest) = (None, vec![]);
        for g in &fs {
            if let Kind::Pow(b, e) = &g.kind {
                if let Some(q) = e.as_rat() {
                    if q.denom() == &sagebrush_bigint::BigInt::from(2) && root.is_none() {
                        let c = crate::poly::coeffs(b, x)?;
                        if c.len() == 3 && c.iter().all(|v| !depends(v, x)) {
                            root = Some((b.clone(), q.clone(), c));
                            continue;
                        }
                    }
                }
            }
            rest.push(g.clone());
        }
        let (qq, k, c) = root?;
        let rest = mul(rest);
        let (a, b, cc) = (c[2].clone(), c[1].clone(), c[0].clone());
        let half_q = Q::new(1.into(), 2.into());
        let mhalf = -half_q.clone();
        if (k == mhalf || k == half_q) && !rest.is_one() && linear(&rest, x).is_none() {
            if let Some(r) = self.poly_sqrt(f, &rest, &qq, &k, &c, depth) {
                return Some(r);
            }
        }
        if k == mhalf {
            let lin = linear(&rest, x);
            if !rest.is_one() && lin.is_none() {
                return None;
            }
            let (r, s) = if rest.is_one() { (zero(), one()) } else { let (r, s) = lin.unwrap(); (r, s) };
            return step("square root of a quadratic", f, x, || {
                // (r x + s)/sqrt(Q) = r/(2a) Q'/sqrt(Q) + (s - r b/(2a))/sqrt(Q)
                let mut out = vec![];
                if !r.is_zero() {
                    out.push(mul2(&div(&r, &a), &sqrt(&qq)));
                }
                let t = sub(&s, &div(&mul2(&r, &b), &mul2(&int(2), &a)));
                if !t.is_zero() {
                    out.push(mul2(&t, &inv_sqrt_quadratic(&qq, &a, &b, &cc, &xs)?));
                }
                Some(add(out))
            });
        }
        if k == half_q && rest.is_one() {
            // sqrt(Q) = (2 a x + b) sqrt(Q)/(4 a) + (4 a c - b^2)/(8 a) int Q^(-1/2)
            return step("square root of a quadratic", f, x, || {
                let first = div(&mul2(&add2(&mul(vec![int(2), a.clone(), xs.clone()]), &b), &sqrt(&qq)), &mul2(&int(4), &a));
                let disc = sub(&mul(vec![int(4), a.clone(), cc.clone()]), &pow(&b, &int(2)));
                let second = mul2(&div(&disc, &mul2(&int(8), &a)), &inv_sqrt_quadratic(&qq, &a, &b, &cc, &xs)?);
                Some(add2(&first, &second))
            });
        }
        if k == Q::new((-3).into(), 2.into()) && rest.is_one() {
            return step("square root of a quadratic", f, x, || {
                let disc = sub(&mul(vec![int(4), a.clone(), cc.clone()]), &pow(&b, &int(2)));
                Some(div(&mul2(&int(2), &add2(&mul(vec![int(2), a.clone(), xs.clone()]), &b)), &mul2(&disc, &sqrt(&qq))))
            });
        }
        let _ = depth;
        None
    }

    /// P(x) Q^(+-1/2) for a polynomial P: P/sqrt(Q) = (R sqrt(Q))' + l/sqrt(Q)
    /// with deg R = deg P - 1, from R' Q + R Q'/2 + l = P (solved from the
    /// top coefficient down); and x^-m / sqrt(Q) through x = 1/t.
    fn poly_sqrt(&self, f: &Expr, rest: &Expr, qq: &Expr, k: &Q, c: &[Expr], depth: u32) -> Option<Expr> {
        let x = self.x;
        let xs = self.xs();
        let qc: Vec<Q> = c.iter().map(|v| v.as_rat().cloned()).collect::<Option<_>>()?;
        let qpoly = QPoly::new(qc);
        if let Some(p) = QPoly::from_expr(rest, x) {
            // P/sqrt(Q): with sqrt(Q) = Q/sqrt(Q) for the positive half power
            let p = if k.is_integer() || k > &Q::zero() { p.mul(&qpoly) } else { p };
            let n = p.deg();
            if n < 1 {
                return None;
            }
            // unknowns: R = r_0 + ... + r_{n-1} x^{n-1}, and l
            let dq = qpoly.derivative();
            let mut r = vec![Q::zero(); n as usize];
            let mut lhs = p.clone();
            for j in (0..n as usize).rev() {
                // the x^(j+1) coefficient of (x^j)' Q + x^j Q'/2 is (j + 1/2 * 2) a... computed directly
                let basis = QPoly::new({ let mut v = vec![Q::zero(); j + 1]; v[j] = Q::one(); v });
                let term = basis.derivative().mul(&qpoly).add(&basis.mul(&dq).scale(&Q::new(1.into(), 2.into())));
                let top = term.coeff(j + 1);
                if top.is_zero() {
                    return None;
                }
                let cj = lhs.coeff(j + 1) / &top;
                lhs = lhs.sub(&term.scale(&cj));
                r[j] = cj;
            }
            // what is left must be a constant l
            if lhs.deg() > 0 {
                return None;
            }
            let l = lhs.coeff(0);
            let rexpr = QPoly::new(r).to_expr(&xs);
            return step("reduction formula for sqrt of a quadratic", f, x, || {
                let mut out = vec![expand(&mul2(&rexpr, &sqrt(qq)))];
                if !l.is_zero() {
                    out.push(mul2(&qnum(l.clone()), &inv_sqrt_quadratic(qq, &c[2], &c[1], &c[0], &xs)?));
                }
                Some(add(out))
            });
        }
        // x^-m Q^(-1/2): x = 1/t gives -t^(m-1) / sqrt(c t^2 + b t + a) (x > 0)
        let mexp = match &rest.kind {
            Kind::Pow(b, e) if b == &xs => e.as_i64().filter(|v| *v < 0)?,
            _ => return None,
        };
        if k != &Q::new((-1).into(), 2.into()) {
            return None;
        }
        let m = -mexp;
        let tn = fresh(depth);
        let t = sym(&tn);
        let q2 = add(vec![mul2(&c[0], &pow(&t, &int(2))), mul2(&c[1], &t), c[2].clone()]);
        let g = neg(&div(&pow(&t, &int(m - 1)), &sqrt(&q2)));
        let inner = Ctx { x: &tn, inv: self.inv, lin: false };
        step("substitute x = 1/t", f, x, || {
            let h = inner.int(&g, depth + 1)?;
            // sqrt(c t^2 + b t + a) = sqrt(Q)/x for x > 0
            let h = map_pow(&h, &mut |b, e| if b == &q2 { Some(mul2(&pow(qq, e), &pow(&xs, &neg(&mul2(&int(2), e))))) } else { None }, &tn);
            let r = subs(&h, &[(t.clone(), recip(&xs))]);
            // (valid for x > 0 only, the check decides)
            verify_numeric(f, &r, x).then_some(r)
        })
    }

    /// tan(u)^m sec(u)^n: u = tan for n even, u = sec for m odd.
    fn tan_sec(&self, f: &Expr, depth: u32) -> Option<Expr> {
        let x = self.x;
        let (mut m, mut n, mut arg) = (0i64, 0i64, None::<Expr>);
        for g in factors(f) {
            let (b, e) = base_exp(&g);
            let k = e.as_i64()?;
            let Kind::Fun(h, a) = &b.kind else { return None };
            if arg.as_ref().map_or(false, |u| u != &a[0]) {
                return None;
            }
            arg = Some(a[0].clone());
            match h {
                Fun::Tan => m += k,
                Fun::Sec => n += k,
                _ => return None,
            }
        }
        let u = arg?;
        let (a, _) = linear(&u, x)?;
        let wn = fresh(depth);
        let w = sym(&wn);
        let inner = Ctx { x: &wn, inv: self.inv, lin: false };
        if n >= 2 && n % 2 == 0 && m >= 0 {
            let g = mul2(&pow(&w, &int(m)), &pow(&add2(&one(), &pow(&w, &int(2))), &int((n - 2) / 2)));
            return step("substitute w = tan", f, x, || {
                let h = inner.int(&expand(&g), depth + 1)?;
                Some(div(&subs(&h, &[(w.clone(), fun1(Fun::Tan, &u))]), &a))
            });
        }
        if m >= 1 && m % 2 == 1 && n >= 1 {
            let g = mul2(&pow(&sub(&pow(&w, &int(2)), &one()), &int((m - 1) / 2)), &pow(&w, &int(n - 1)));
            return step("substitute w = sec", f, x, || {
                let h = inner.int(&expand(&g), depth + 1)?;
                Some(div(&subs(&h, &[(w.clone(), fun1(Fun::Sec, &u))]), &a))
            });
        }
        None
    }

    /// e^(a x^2 + b x + c): the error function.
    fn gaussian(&self, f: &Expr) -> Option<Expr> {
        let x = self.x;
        let Kind::Pow(b0, e) = &f.kind else { return None };
        if !b0.is_const(Const::E) {
            return None;
        }
        let c = crate::poly::coeffs(e, x)?;
        if c.len() != 3 || c.iter().any(|v| depends(v, x)) {
            return None;
        }
        let (a, b, cc) = (&c[2], &c[1], &c[0]);
        let av = crate::eval::to_f64(a)?;
        // a (x + b/2a)^2 + c - b^2/4a
        let shift = div(b, &mul2(&int(2), a));
        let k = exp(&sub(cc, &div(&pow(b, &int(2)), &mul2(&int(4), a))));
        let t = add2(&self.xs(), &shift);
        let r = if av < 0.0 {
            let s = sqrt(&neg(a));
            mul(vec![k, sqrt(&pi()), recip(&mul2(&int(2), &s)), fun1(Fun::Erf, &mul2(&s, &t))])
        } else {
            let s = sqrt(a);
            mul(vec![neg(&i()), k, sqrt(&pi()), recip(&mul2(&int(2), &s)), fun1(Fun::Erf, &mul(vec![i(), s.clone(), t.clone()]))])
        };
        step("Gaussian integral (erf)", f, x, || Some(r))
    }

    /// sinh, cosh, tanh, ... written with e^x (as Maxima integrates them).
    fn hyperbolic_exp(&self, f: &Expr, depth: u32) -> Option<Expr> {
        let x = self.x;
        let mut found = false;
        let g = to_exp(f, x, &mut found);
        if !found {
            return None;
        }
        step("rewrite with exponentials", f, x, || self.int(&g, depth + 1))
    }

    /// A rational function of sin(u), cos(u) (u linear): t = tan(u/2),
    /// written back as sin(u)/(cos(u) + 1), as Maxima does.
    fn weierstrass(&self, f: &Expr, depth: u32) -> Option<Expr> {
        let x = self.x;
        let mut arg = None;
        let f0 = f;
        let rewritten;
        let f = if only_sin_cos(f, x, &mut arg) {
            f
        } else {
            // tan, sec, ... of u, and sin(k u), cos(k u), in sin(u) and cos(u)
            let mut args = vec![];
            trig_args(f, x, &mut args);
            let base = args.iter().min_by_key(|a| crate::simplify::size(a))?.clone();
            let mut g = f.clone();
            for a in &args {
                let ratio = cancel(&div(a, &base));
                if ratio.as_i64().map_or(true, |k| k < 1 || k > 6) {
                    return None;
                }
            }
            let t = sym(&crate::expr::fresh("__w_t", &free_symbols(&g)));
            g = subs(&g, &[(base.clone(), t.clone())]);
            g = to_sin_cos(&multiple_angles_all(&g, &t), &t);
            rewritten = subs(&g, &[(t, base.clone())]);
            arg = None;
            if !only_sin_cos(&rewritten, x, &mut arg) {
                return None;
            }
            &rewritten
        };
        let _ = f0;
        let u = arg?;
        let (a, _) = linear(&u, x)?;
        let tn = fresh(depth);
        let t = sym(&tn);
        let t2 = add2(&one(), &pow(&t, &int(2)));
        let g = subs(f, &[(sin(&u), div(&mul2(&int(2), &t), &t2)), (cos(&u), div(&sub(&one(), &pow(&t, &int(2))), &t2))]);
        if depends(&g, x) {
            return None;
        }
        let g = simplify_rational(&mul2(&g, &div(&int(2), &mul2(&a, &t2))));
        let inner = Ctx { x: &tn, inv: self.inv, lin: false };
        step("Weierstrass substitution t = tan(x/2)", f, x, || {
            let h = inner.rational(&g)?;
            Some(subs(&h, &[(t.clone(), div(&sin(&u), &add2(&cos(&u), &one())))]))
        })
    }

    /// Trigonometric substitution for R(x) (a x^2 + b x + c)^(p/2):
    /// complete the square, then x = A sin(t), A tan(t) or A sec(t) by the
    /// signs, integrate in t, and come back through the right triangle.
    fn trig_substitution(&self, f: &Expr, depth: u32) -> Option<Expr> {
        let x = self.x;
        let xs = self.xs();
        // the radical: one quadratic base with a half-integer power
        let mut base: Option<(Expr, Vec<Expr>)> = None;
        let mut found = false;
        scan_radicals(f, x, &mut base, &mut found);
        let (qq, c) = base?;
        if !found {
            return None;
        }
        let (a, b, cc) = (c[2].clone(), c[1].clone(), c[0].clone());
        if !b.is_zero() {
            // x = t - b/(2a): a t^2 + (c - b^2/(4a))
            let tn = fresh(depth);
            let t = sym(&tn);
            let shift = div(&b, &mul2(&int(2), &a));
            let g = subs(f, &[(xs.clone(), sub(&t, &shift))]);
            let g = map_pow(&g, &mut |bb, e| {
                if expand(bb) == expand(&subs(&qq, &[(xs.clone(), sub(&t, &shift))])) {
                    Some(pow(&add2(&mul2(&a, &pow(&t, &int(2))), &sub(&cc, &div(&pow(&b, &int(2)), &mul2(&int(4), &a)))), e))
                } else {
                    None
                }
            }, &tn);
            let inner = Ctx { x: &tn, inv: self.inv, lin: true };
            return step("complete the square", f, x, || {
                let h = inner.int(&g, depth + 1)?;
                Some(subs(&h, &[(t.clone(), add2(&xs, &shift))]))
            });
        }
        let (pa, pc) = (positive(&a), positive(&cc));
        let (na, nc) = (positive(&neg(&a)), positive(&neg(&cc)));
        let tn = fresh(depth);
        let th = sym(&tn);
        let (st, ct) = (sin(&th), cos(&th));
        // (kind, A, x(t), sqrt(Q)(t), dx/dt)
        // With a parameter, A and the roots of +-c are any square roots
        // (sqrt_even): A^2 = +-c/a and root^2 = Q hold for every value of
        // the parameters, and the way back below uses only those, so no |b|
        // (|b|^2 is not b^2 for complex b). Numbers keep the positive roots
        // (sqrt(cos(2)^2) is -cos(2)), which Sage's arcsin(x/2) needs.
        let numeric = free_symbols(&a).is_empty() && free_symbols(&cc).is_empty();
        let rt = |e: &Expr| if numeric { sqrt_pos(e) } else { sqrt_even(e) };
        let (kind, big_a) = if na && pc {
            ("sin", rt(&div(&cc, &neg(&a))))
        } else if pa && pc {
            ("tan", rt(&div(&cc, &a)))
        } else if pa && nc {
            ("sec", rt(&div(&neg(&cc), &a)))
        } else {
            return None;
        };
        let (xt, root, dx) = match kind {
            "sin" => (mul2(&big_a, &st), mul2(&rt(&cc), &ct), mul2(&big_a, &ct)),
            "tan" => (mul2(&big_a, &div(&st, &ct)), div(&rt(&cc), &ct), div(&big_a, &pow(&ct, &int(2)))),
            _ => (div(&big_a, &ct), mul2(&rt(&neg(&cc)), &div(&st, &ct)), mul2(&big_a, &div(&st, &pow(&ct, &int(2))))),
        };
        // the integrand in t: Q^(k/2) -> root^k, x -> x(t)
        let g = map_pow(f, &mut |bb, e| {
            let r = e.as_rat()?;
            if bb == &qq && !r.is_integer() {
                Some(pow(&root, &qnum(r * Q::from_integer(2.into()))))
            } else {
                None
            }
        }, x);
        let g = subs(&g, &[(xs.clone(), xt.clone())]);
        if depends(&g, x) {
            return None;
        }
        let g = mul2(&g, &dx);
        let inner = Ctx { x: &tn, inv: self.inv, lin: false };
        let rule = format!("trigonometric substitution x = {}", crate::to_string(&subs(&xt, &[(th.clone(), sym("t"))])));
        step(&rule, f, x, || {
            let h = inner.int(&g, depth + 1)?;
            // back through the triangle: sin t, cos t and t itself in x.
            // s(x), c(x) below satisfy s^2 + c^2 = 1 identically, and t(x) =
            // arctan(s/c) has t' = s' c - s c', the derivative of a t with
            // sin t = s, cos t = c: right for any choice of the roots, so
            // for complex parameters too. arcsin(x/A) is that t only when
            // cos(arcsin(x/A)) = sqrt(Q)/sqrt(c), that is sqrt(1 - x^2/A^2) =
            // sqrt(Q/c) sqrt(c)/sqrt(c): true for a positive number c (Sage's
            // arcsin(x*y)/y for 1/sqrt(1 - x^2 y^2)), not for 1/sqrt(y^2 - x^2)
            // at y = i, which gets arctan(x/sqrt(y^2 - x^2)).
            let h = expand(&multiple_angles(&h, &th));
            let y = div(&xs, &big_a);
            let c_number = free_symbols(&cc).is_empty();
            let (s_x, c_x, t_x) = match kind {
                "sin" => {
                    let cos = div(&sqrt(&qq), &rt(&cc));
                    let t = if c_number { fun1(Fun::Asin, &y) } else { fun1(Fun::Atan, &div(&y, &cos)) };
                    (y.clone(), cos, t)
                }
                "tan" => {
                    let sec = div(&sqrt(&qq), &rt(&cc));
                    (div(&y, &sec), recip(&sec), fun1(Fun::Atan, &y))
                }
                _ => {
                    // t = arctan(tan t): an antiderivative for both signs of x
                    let tan = div(&sqrt(&qq), &rt(&neg(&cc)));
                    (div(&tan, &y), recip(&y), fun1(Fun::Atan, &tan))
                }
            };
            let h = to_sin_cos(&h, &th);
            // log(sec t + tan t) with a parameter: sqrt(Q)/R + x/A as is put
            // the cut of log at regular points (at x = 0 for 1/sqrt(x^2 + y^2),
            // y = -1 - i, the argument is -1), so it comes back as
            // log(sqrt(Q) + x R/A), a constant away; arcsinh(x/A) when c is a
            // positive number, where sec t = sqrt(1 + tan^2 t) on the principal
            // branch (Sage's arcsinh(x*y)/y, which also has no cancellation at
            // x y = -10^8)
            let lsec = log(&add2(&div(&st, &ct), &recip(&ct)));
            let (h, lsym) = if numeric {
                (h, None)
            } else {
                let h = merge_sec_logs(&h, &st, &lsec);
                let ln = crate::expr::fresh("__w_ls", &free_symbols(&h));
                (subs(&h, &[(lsec.clone(), sym(&ln))]), Some(ln))
            };
            let l_x = match kind {
                "tan" if c_number => fun1(Fun::Asinh, &y),
                "tan" => log(&add2(&sqrt(&qq), &mul2(&xs, &div(&rt(&cc), &big_a)))),
                "sec" => log(&add2(&sqrt(&qq), &mul2(&xs, &div(&rt(&neg(&cc)), &big_a)))),
                _ => log(&div(&add2(&s_x, &one()), &c_x)),
            };
            let h = subs(&h, &[(st.clone(), s_x), (ct.clone(), c_x)]);
            let mut r = subs(&h, &[(th.clone(), t_x)]);
            if let Some(ln) = lsym {
                r = subs(&r, &[(sym(&ln), l_x)]);
            }
            verify_numeric(f, &r, x).then_some(r)
        })
    }

    // ---------------------------------------------------------------- exp

    /// A rational function of e^(k x): w = e^(k x).
    fn rational_exp(&self, f: &Expr, depth: u32) -> Option<Expr> {
        let x = self.x;
        let mut ks: Vec<Q> = vec![];
        collect_exp_rates(f, x, &mut ks)?;
        if ks.is_empty() {
            return None;
        }
        // the common rate g: every rate is an integer multiple of it
        let mut g = ks[0].clone();
        for k in &ks[1..] {
            g = gcd_q(&g, k);
        }
        let wn = fresh(depth);
        let w = sym(&wn);
        let mut ok = true;
        let h = map_exp(f, x, &g, &w, &mut ok);
        if !ok || depends(&h, x) {
            return None;
        }
        let integrand = div(&h, &mul2(&qnum(g.clone()), &w));
        let inner = Ctx { x: &wn, inv: self.inv, lin: false };
        step("substitute w = e^x", f, x, || {
            let r = inner.int(&integrand, depth + 1)?;
            Some(subs(&r, &[(w.clone(), exp(&mul2(&qnum(g.clone()), &sym(x))))]))
        })
    }
}

/// Whether e is evidently positive: a sum of positive multiples of even
/// powers of the parameters (4*a^2, a^2 + b^2, 3), taken as real.
fn positive(e: &Expr) -> bool {
    let term = |t: &Expr| -> bool {
        let (c, rest) = split_coeff(t);
        if !(c.is_real() && c.is_positive()) {
            return false;
        }
        factors(&rest).iter().all(|f| {
            let (_, k) = base_exp(f);
            f.is_one() || k.as_i64().map_or(false, |k| k % 2 == 0) || matches!(f.kind, Kind::Const(Const::Pi | Const::E))
        })
    };
    match &e.kind {
        Kind::Add(v) => v.iter().all(term),
        _ => !e.is_zero() && term(e),
    }
}

/// sqrt of a positive number, with sqrt(c b^2) = sqrt(c) |b| for a
/// constant b that is not certainly positive (sqrt(cos(2)^2) = -cos(2)).
fn sqrt_pos(e: &Expr) -> Expr {
    if let Kind::Add(_) = &e.kind {
        return sqrt(e);
    }
    let (c, rest) = split_coeff(e);
    let mut out = vec![sqrt(&num(c))];
    for f in factors(&rest) {
        let (b, k) = base_exp(&f);
        match k.as_i64() {
            Some(k) if k % 2 == 0 && ((k / 2) % 2 == 0 || crate::domain::positive_const(&b)) => out.push(pow(&b, &int(k / 2))),
            Some(k) if k % 2 == 0 => out.push(pow(&fun1(Fun::Abs, &b), &int(k / 2))),
            _ => out.push(sqrt(&f)),
        }
    }
    mul(out)
}

/// k log(sin t + 1) - k log(sin t - 1), the integrals of odd powers of
/// sec t, as 2 k log(sec t + tan t) (lsec): the same derivative 2 k/cos t
/// wherever sin^2 + cos^2 = 1, and one log whose argument is not -1 at
/// sin t = 0 (sqrt(x^2 + y^2) at x = 0).
fn merge_sec_logs(h: &Expr, st: &Expr, lsec: &Expr) -> Expr {
    let Kind::Add(v) = &h.kind else { return h.clone() };
    let (lp, lm) = (log(&add2(st, &one())), log(&sub(st, &one())));
    // t = k l: k
    let coeff = |t: &Expr, l: &Expr| -> Option<Expr> {
        let mut fs = factors(t);
        let i = fs.iter().position(|f| f == l)?;
        fs.remove(i);
        Some(mul(fs))
    };
    let (mut kp, mut km) = (None, None);
    for (i, t) in v.iter().enumerate() {
        if let Some(k) = coeff(t, &lp) {
            kp = Some((i, k));
        } else if let Some(k) = coeff(t, &lm) {
            km = Some((i, k));
        }
    }
    let (Some((i, k)), Some((j, k2))) = (kp, km) else { return h.clone() };
    if !expand(&add2(&k, &k2)).is_zero() {
        return h.clone();
    }
    let mut out: Vec<Expr> = v.iter().enumerate().filter(|(n, _)| *n != i && *n != j).map(|(_, t)| t.clone()).collect();
    out.push(mul(vec![int(2), k, lsec.clone()]));
    add(out)
}

/// A square root of c b1^(2 j1) b2^(2 j2) ... as sqrt(c) b1^j1 b2^j2 ...,
/// for a formula even in the root (either root serves, so no |b| and no
/// principal-branch condition); any other expression its principal sqrt.
fn sqrt_even(e: &Expr) -> Expr {
    if let Kind::Add(_) = &e.kind {
        return sqrt(e);
    }
    let (c, rest) = split_coeff(e);
    let mut out = vec![sqrt(&num(c))];
    for f in factors(&rest) {
        let (b, k) = base_exp(&f);
        match k.as_i64() {
            Some(k) if k % 2 == 0 => out.push(pow(&b, &int(k / 2))),
            _ => out.push(sqrt(&f)),
        }
    }
    mul(out)
}

/// 1/sqrt(a x^2 + b x + c) by completing the square (a, c numbers decide
/// between arcsin, arcsinh and a log).
fn inv_sqrt_quadratic(qq: &Expr, a: &Expr, b: &Expr, c: &Expr, x: &Expr) -> Option<Expr> {
    let av = crate::eval::to_f64(a)?;
    let k = sub(c, &div(&pow(b, &int(2)), &mul2(&int(4), a))); // c - b^2/(4a)
    let kv = crate::eval::to_f64(&k)?;
    let t = add2(x, &div(b, &mul2(&int(2), a))); // x + b/(2a)
    if av < 0.0 && kv > 0.0 {
        let na = neg(a);
        return Some(div(&fun1(Fun::Asin, &div(&mul2(&sqrt(&na), &t), &sqrt(&k))), &sqrt(&na)));
    }
    if av > 0.0 && kv > 0.0 {
        return Some(div(&fun1(Fun::Asinh, &div(&mul2(&sqrt(a), &t), &sqrt(&k))), &sqrt(a)));
    }
    if av > 0.0 {
        // log(2 sqrt(a) sqrt(Q) + 2 a x + b)/sqrt(a)
        let arg = add(vec![mul(vec![int(2), sqrt(a), sqrt(qq)]), mul(vec![int(2), a.clone(), x.clone()]), b.clone()]);
        return Some(div(&log(&arg), &sqrt(a)));
    }
    None
}

/// q with the inner expression u replaced by us; radicals of u's radicand
/// become powers of us (u = L^(1/k): L^(j/k) -> us^j).
fn replace_u(q: &Expr, u: &Expr, us: &Expr, x: &str) -> Expr {
    let g = subs(q, &[(u.clone(), us.clone())]);
    if let Kind::Pow(b, k) = &u.kind {
        if b.as_sym() == Some(x) {
            if let Some(k) = k.as_i64().filter(|k| *k >= 2) {
                return map_pow(&g, &mut |b2, e| {
                    let j = e.as_i64()?;
                    (b2.as_sym() == Some(x) && j % k == 0).then(|| pow(us, &int(j / k)))
                }, x);
            }
        }
    }
    if let Kind::Pow(l, r) = &u.kind {
        if let Some(r) = r.as_rat() {
            if !r.is_integer() {
                let k = Q::from_integer(r.denom().clone());
                let l = l.clone();
                return map_pow(&g, &mut |b, e| {
                    if b == &l {
                        if let Some(p) = e.as_rat() {
                            let j = p * &k;
                            if j.is_integer() {
                                return Some(pow(us, &qnum(j)));
                            }
                        }
                    }
                    None
                }, x);
            }
        }
    }
    g
}

fn map_pow(e: &Expr, f: &mut dyn FnMut(&Expr, &Expr) -> Option<Expr>, x: &str) -> Expr {
    if !depends(e, x) {
        return e.clone();
    }
    if let Kind::Pow(b, n) = &e.kind {
        if let Some(r) = f(b, n) {
            return r;
        }
    }
    rebuild(e, e.children().iter().map(|c| map_pow(c, f, x)).collect())
}

/// x in terms of u = us for invertible inner expressions.
fn inverse(u: &Expr, x: &str, us: &Expr) -> Option<Expr> {
    if let Some((a, b)) = linear(u, x) {
        return Some(div(&sub(us, &b), &a));
    }
    match &u.kind {
        Kind::Pow(b, n) if !depends(n, x) && n.as_rat().map_or(false, |r| r.numer() == &1.into() && !r.is_integer()) => {
            // u = (a x + c)^(1/k): x = (u^k - c)/a
            let (a, c) = linear(b, x)?;
            Some(div(&sub(&pow(us, &recip(n)), &c), &a))
        }
        Kind::Pow(b, e) if b.is_const(Const::E) => {
            let (a, c) = linear(e, x)?;
            Some(div(&sub(&log(us), &c), &a))
        }
        Kind::Fun(Fun::Log, a) => {
            let (k, c) = linear(&a[0], x)?;
            Some(div(&sub(&exp(us), &c), &k))
        }
        Kind::Mul(v) if v.len() == 2 && !depends(&v[0], x) => inverse(&v[1], x, &div(us, &v[0])),
        _ => None,
    }
}

/// Hyperbolic functions as exponentials.
fn to_exp(e: &Expr, x: &str, found: &mut bool) -> Expr {
    if !depends(e, x) {
        return e.clone();
    }
    if let Kind::Fun(g, a) = &e.kind {
        if a.len() == 1 {
            let u = to_exp(&a[0], x, found);
            let (p, m) = (exp(&u), exp(&neg(&u)));
            let r = match g {
                Fun::Sinh => Some(div(&sub(&p, &m), &int(2))),
                Fun::Cosh => Some(div(&add2(&p, &m), &int(2))),
                Fun::Tanh => Some(div(&sub(&p, &m), &add2(&p, &m))),
                Fun::Coth => Some(div(&add2(&p, &m), &sub(&p, &m))),
                Fun::Sech => Some(div(&int(2), &add2(&p, &m))),
                Fun::Csch => Some(div(&int(2), &sub(&p, &m))),
                _ => None,
            };
            if let Some(r) = r {
                *found = true;
                return r;
            }
        }
    }
    rebuild(e, e.children().iter().map(|c| to_exp(c, x, found)).collect())
}

/// Whether e is built from sin(u), cos(u) (one u) and constants by + * and
/// integer powers.
fn only_sin_cos(e: &Expr, x: &str, arg: &mut Option<Expr>) -> bool {
    if !depends(e, x) {
        return true;
    }
    match &e.kind {
        Kind::Fun(Fun::Sin | Fun::Cos, a) => {
            if arg.as_ref().map_or(false, |u| u != &a[0]) {
                return false;
            }
            *arg = Some(a[0].clone());
            true
        }
        Kind::Pow(b, n) => n.as_i64().is_some() && only_sin_cos(b, x, arg),
        Kind::Add(v) | Kind::Mul(v) => v.iter().all(|t| only_sin_cos(t, x, arg)),
        _ => false,
    }
}

/// The distinct denominators (> 1) of the rational exponents of x in e.
fn exponent_denominators(e: &Expr, x: &Expr, out: &mut Vec<i64>) {
    if let Kind::Pow(b, n) = &e.kind {
        if b == x {
            if let Some(r) = n.as_rat() {
                if let Some(d) = num_traits::ToPrimitive::to_i64(r.denom()).filter(|d| *d > 1) {
                    if !out.contains(&d) {
                        out.push(d);
                    }
                }
            }
        }
    }
    for c in e.children() {
        exponent_denominators(&c, x, out);
    }
}

/// The quadratic base of a half-integer power in e (all such bases must be
/// the same); found = whether there is one.
fn scan_radicals(e: &Expr, x: &str, base: &mut Option<(Expr, Vec<Expr>)>, found: &mut bool) {
    if !depends(e, x) {
        return;
    }
    if let Kind::Pow(b, n) = &e.kind {
        if let Some(r) = n.as_rat() {
            if !r.is_integer() && r.denom() == &2.into() {
                if let Some(c) = crate::poly::coeffs(b, x).filter(|c| c.len() == 3 && c.iter().all(|t| !depends(t, x))) {
                    match base {
                        Some((q, _)) if q != b => {
                            *found = false;
                            *base = Some((zero(), vec![]));
                            return;
                        }
                        _ => {
                            *base = Some((b.clone(), c));
                            *found = true;
                        }
                    }
                    return;
                }
            }
        }
    }
    for c in e.children() {
        scan_radicals(&c, x, base, found);
    }
}

/// sin(k t), cos(k t) for integer k > 1 in powers of sin(t), cos(t).
fn multiple_angles(e: &Expr, t: &Expr) -> Expr {
    if e.children().is_empty() {
        return e.clone();
    }
    let e = rebuild(e, e.children().iter().map(|c| multiple_angles(c, t)).collect());
    if let Kind::Fun(g @ (Fun::Sin | Fun::Cos), a) = &e.kind {
        let (c, rest) = split_coeff(&a[0]);
        if &rest == t {
            if let Some(k) = num(c).as_i64().filter(|k| *k >= 2 && *k <= 12) {
                let (s1, c1) = (sin(t), cos(t));
                let (mut sk, mut ck) = (s1.clone(), c1.clone());
                for _ in 1..k {
                    let (ns, nc) = (add2(&mul2(&sk, &c1), &mul2(&ck, &s1)), sub(&mul2(&ck, &c1), &mul2(&sk, &s1)));
                    sk = ns;
                    ck = nc;
                }
                return if *g == Fun::Sin { sk } else { ck };
            }
        }
    }
    e
}

/// The arguments of the trigonometric functions in e.
fn trig_args(e: &Expr, x: &str, out: &mut Vec<Expr>) {
    if let Kind::Fun(Fun::Sin | Fun::Cos | Fun::Tan | Fun::Sec | Fun::Csc | Fun::Cot, a) = &e.kind {
        if depends(&a[0], x) && !out.contains(&a[0]) {
            out.push(a[0].clone());
        }
    }
    for c in e.children() {
        trig_args(&c, x, out);
    }
}

/// sin(k t), cos(k t), tan(k t), ... (integer k) in sin(t), cos(t).
fn multiple_angles_all(e: &Expr, t: &Expr) -> Expr {
    if e.children().is_empty() {
        return e.clone();
    }
    let e = rebuild(e, e.children().iter().map(|c| multiple_angles_all(c, t)).collect());
    if let Kind::Fun(g @ (Fun::Tan | Fun::Sec | Fun::Csc | Fun::Cot), a) = &e.kind {
        if &a[0] != t {
            let (s_, c_) = (multiple_angles(&sin(&a[0]), t), multiple_angles(&cos(&a[0]), t));
            return match g {
                Fun::Tan => div(&s_, &c_),
                Fun::Sec => recip(&c_),
                Fun::Csc => recip(&s_),
                _ => div(&c_, &s_),
            };
        }
    }
    multiple_angles(&e, t)
}

/// tan(t), sec(t), csc(t), cot(t) as quotients of sin(t) and cos(t).
fn to_sin_cos(e: &Expr, t: &Expr) -> Expr {
    if e.children().is_empty() {
        return e.clone();
    }
    let e = rebuild(e, e.children().iter().map(|c| to_sin_cos(c, t)).collect());
    if let Kind::Fun(g, a) = &e.kind {
        if &a[0] == t {
            let (s_, c_) = (sin(t), cos(t));
            return match g {
                Fun::Tan => div(&s_, &c_),
                Fun::Sec => recip(&c_),
                Fun::Csc => recip(&s_),
                Fun::Cot => div(&c_, &s_),
                _ => e.clone(),
            };
        }
    }
    e
}

/// Inner expressions u for derivative-divides: function arguments, bases
/// and exponents of powers.
fn collect_inner(e: &Expr, x: &str, out: &mut Vec<Expr>) {
    if !depends(e, x) {
        return;
    }
    match &e.kind {
        Kind::Fun(_, a) => {
            for t in a {
                if depends(t, x) {
                    out.push(t.clone());
                }
                collect_inner(t, x, out);
            }
            out.push(e.clone());
        }
        Kind::Pow(b, n) => {
            if depends(b, x) {
                out.push(b.clone());
            }
            if depends(n, x) {
                out.push(n.clone());
                out.push(e.clone());
            }
            if let Some(r) = n.as_rat() {
                // a radical of a linear expression: u = (a x + b)^(1/k)
                if !r.is_integer() && linear(b, x).is_some() {
                    out.push(pow(b, &qnum(Q::new(1.into(), r.denom().clone()))));
                }
            }
            collect_inner(b, x, out);
            collect_inner(n, x, out);
        }
        Kind::Add(v) | Kind::Mul(v) => {
            for t in v {
                collect_inner(t, x, out);
            }
        }
        _ => {}
    }
}

/// The rates k of every e^(k x) in e (None if e has another kind of x).
fn collect_exp_rates(e: &Expr, x: &str, out: &mut Vec<Q>) -> Option<()> {
    if !depends(e, x) {
        return Some(());
    }
    match &e.kind {
        Kind::Pow(b, n) if b.is_const(Const::E) => {
            let (a, c) = linear(n, x)?;
            if !c.is_zero() {
                return None;
            }
            out.push(a.as_rat()?.clone());
            Some(())
        }
        Kind::Pow(b, n) if n.as_i64().is_some() => collect_exp_rates(b, x, out),
        Kind::Add(v) | Kind::Mul(v) => {
            for t in v {
                collect_exp_rates(t, x, out)?;
            }
            Some(())
        }
        _ => None,
    }
}

fn map_exp(e: &Expr, x: &str, g: &Q, w: &Expr, ok: &mut bool) -> Expr {
    if !depends(e, x) {
        return e.clone();
    }
    match &e.kind {
        Kind::Pow(b, n) if b.is_const(Const::E) => {
            let Some((a, _)) = linear(n, x) else {
                *ok = false;
                return e.clone();
            };
            let k = a.as_rat().cloned().unwrap_or_default() / g;
            if !k.is_integer() {
                *ok = false;
                return e.clone();
            }
            pow(w, &qnum(k))
        }
        _ => rebuild(e, e.children().iter().map(|c| map_exp(c, x, g, w, ok)).collect()),
    }
}

fn gcd_q(a: &Q, b: &Q) -> Q {
    let n = num_integer::gcd(a.numer().clone() * b.denom().clone(), b.numer().clone() * a.denom().clone());
    Q::new(n, a.denom().clone() * b.denom().clone())
}

// ------------------------------------------------------------------ definite

/// The definite integral from a to b: F(b) - F(a) through one-sided
/// limits (which also handles infinite bounds).  None if no antiderivative
/// was found; an error if the integral diverges.
pub fn definite(f: &Expr, x: &str, a: &Expr, b: &Expr) -> Option<Expr> {
    // terms g(x) dirac_delta(p x + q), by sifting: g(c)/p (heaviside(p b + q) - heaviside(p a + q)), c = -q/p (the
    // antiderivative jumps there, which the general rule below refuses). Sage's (Maxima's) answers here are not
    // one rule (they are not additive over a sum, and differ between roots 0 and 1 at an end): only the cases
    // where they follow one are evaluated, every other one is unknown (None), never a different value.
    if has_dirac(f) {
        let terms = match &f.kind {
            Kind::Add(v) => v.clone(),
            _ => vec![f.clone()],
        };
        let deltas = terms.iter().filter(|t| has_dirac(t)).count();
        // equal ends: 0, before anything else
        if sub(b, a).is_zero() {
            return Some(zero());
        }
        // the direction of [a, b]: ascending, or descending (reversed only for an increasing argument, below)
        let ascending = match crate::domain::const_sign(&sub(b, a)) {
            Some(1) => true,
            Some(-1) => false,
            _ => return None,
        };
        let scale = magnitude(a).max(magnitude(b)).max(magnitude(&sub(b, a)));
        let (mut out, mut rest) = (vec![], vec![]);
        for t in terms {
            if !has_dirac(&t) {
                rest.push(t);
                continue;
            }
            let (g, p, q, u) = dirac_factor(&t, x)?;
            let increasing = match p.as_num() {
                Some(n) if n.is_positive() => true,
                Some(n) if n.is_negative() => false,
                _ => return None,
            };
            // the sign of u at each end, from where the root is relative to it (exactly, or for floats apart by more
            // than rounding relative to the size of the ends and the interval; unknown otherwise)
            let root = neg(&div(&q, &p));
            let dir = if increasing { 1 } else { -1 };
            let (sb, sa) = match (side(b, &root, scale), side(a, &root, scale)) {
                (Some(sb), Some(sa)) => (dir * sb, dir * sa),
                _ => return None,
            };
            // the root outside the interval, for either order of the ends: 0, the weight never evaluated there (it
            // may be singular, log(x) or 1/x at 0)
            if sb == sa && sb != 0 {
                continue;
            }
            if !ascending && !increasing {
                return None;
            }
            let h = |s: i32| int(if s > 0 { 1 } else { 0 });
            let (hb, ha) = (h(sb), h(sa));
            let (k, w) = split_const(&g, x);
            let power = heaviside_power(&w, &u);
            if sb == 0 || sa == 0 {
                // the root at an end: k heaviside(u)^n dirac_delta(u), n >= 1, is 0 as Sage gives it over [a, b] on
                // the side u <= 0 (heaviside(0) = 0 in F(b) - F(a)), and on either side at the root x = 0 (at x = 1 on
                // the side u >= 0 Sage gives half the jump); any other case at an end is unknown
                let other = if sb == 0 { sa } else { sb };
                if ascending && power.is_some() && (other < 0 || q.is_zero()) && !(sb == 0 && sa == 0) {
                    continue;
                }
                return None;
            }
            // k heaviside(u)^n dirac_delta(u) is the derivative of k/(p (n + 1)) heaviside(u)^(n + 1): its full jump,
            // as Sage gives it for u increasing, and for u decreasing when n = 1 (for n >= 2 Sage gives k/2^n/|p|)
            if let Some(n) = power.filter(|n| increasing || n.is_one()) {
                let n1 = add(vec![n, one()]);
                out.push(mul(vec![k, recip(&p), recip(&n1), sub(&pow(&hb, &n1), &pow(&ha, &n1))]));
                continue;
            }
            // k sgn(u)^n dirac_delta(u), n odd, alone: 0, the jump of sgn(u)^(n + 1) (Sage: 0; with other deltas in
            // the sum Sage's answers are not the sum of these, and for n even not the jump: unknown)
            if deltas == 1 && sign_power(&w, &u).is_some_and(|n| n.as_num().and_then(|n| n.as_i64()).is_some_and(|n| n % 2 == 1)) {
                continue;
            }
            // a weight with a jump (or a delta) at the root has no value there to sift, and Sage's answer with a sgn
            // in a sum of deltas, or with an abs, is not the sifted one: unknown
            if jumps_at(&g, x, &root) || (deltas > 1 && has_fun(&g, Fun::Sign)) || has_fun(&g, Fun::Abs) {
                return None;
            }
            // (no value there, x log|x| or sin(x)/x at 0: a NaN, an infinity or a division by zero is unknown)
            let c = crate::err::catch(|| subs(&g, &[(sym(x), root)])).ok()?;
            if depends(&c, x) || no_value(&c) {
                return None;
            }
            out.push(mul(vec![c, recip(&p), sub(&hb, &ha)]));
        }
        if !rest.is_empty() {
            out.push(definite(&add(rest), x, a, b)?);
        }
        return Some(add(out));
    }
    let big_f = integrate(f, x)?;
    match crate::definite::definite(f, &big_f, x, a, b, &has_bad) {
        crate::definite::Outcome::Value(v) => Some(v),
        crate::definite::Outcome::Divergent => crate::err::value_error("Integral is divergent."),
        crate::definite::Outcome::Unknown => None,
    }
}

// ------------------------------------------------------------------ tests

#[cfg(test)]
mod tests {
    use super::*;
    use crate::parse::parse;

    // integrate_steps inside a traced integration restores the outer trace
    // it found, not none (the guard's previous state)
    #[test]
    fn a_nested_traced_integration_restores_the_outer_trace() {
        let x = parse("x");
        let marker = Step { rule: "outer".into(), integrand: x.clone(), var: "x".into(), result: x.clone(), sub: vec![] };
        TRACE.with(|t| *t.borrow_mut() = Some(vec![vec![marker]]));
        assert!(integrate_steps(&parse("x^2"), "x").is_some());
        let outer = TRACE.with(|t| t.borrow_mut().take());
        let outer = outer.expect("the outer trace is back");
        assert_eq!(outer.len(), 1);
        assert_eq!(outer[0].len(), 1);
        assert_eq!(outer[0][0].rule, "outer");
    }

    // long products of unlike arguments reduce at once, a symbolic phase staying a constant factor
    #[test]
    fn products_of_sines_and_cosines() {
        check("sin(5*x)^4*cos(x)^2", Some("3/16*x + 1/704*sin(22*x) + 1/320*sin(20*x) + 1/576*sin(18*x) - 1/96*sin(12*x) - 1/40*sin(10*x) - 1/64*sin(8*x) + 3/32*sin(2*x)"));
        check("sin(x)*sin(b + x)", Some("1/2*x*cos(b) - 1/4*sin(b + 2*x)"));
        check("sin(x)*sin(2*x)*sin(3*x)", Some("1/24*cos(6*x) - 1/16*cos(4*x) - 1/8*cos(2*x)"));
    }

    // an unevaluated integral differentiates under the sign, and in its own variable gives the integrand back
    #[test]
    fn derivatives_of_unevaluated_calls() {
        let held = fun(Fun::Integral, vec![parse("exp(y*sin(x))"), sym("x")]);
        let s = |e: &Expr| crate::to_string(e);
        assert_eq!(s(&diff(&held, "y")), "integrate(e^(y*sin(x))*sin(x), x)");
        assert_eq!(s(&diff(&held, "x")), "e^(y*sin(x))");
        assert_eq!(s(&diff(&held, "t")), "0");
        let b = fun(Fun::Binomial, vec![parse("x^2"), sym("t")]);
        assert_eq!(s(&diff(&b, "x")), "2*x*D[0](binomial)(x^2, t)");
        assert_eq!(s(&diff(&b, "t")), "D[1](binomial)(x^2, t)");
    }

    fn check(f: &str, expect: Option<&str>) {
        let e = parse(f);
        let r = integrate(&e, "x");
        match (r, expect) {
            (Some(r), Some(s)) => assert_eq!(crate::to_string(&r), s, "integrate({})", f),
            (Some(r), None) => println!("integrate({}) = {}", f, crate::to_string(&r)),
            (None, Some(s)) => panic!("integrate({}) failed, expected {}", f, s),
            (None, None) => {}
        }
    }

    #[test]
    fn basics() {
        check("x^2", Some("1/3*x^3"));
        check("1/x", Some("log(x)"));
        check("sin(x)", Some("-cos(x)"));
        check("exp(2*x)", Some("1/2*e^(2*x)"));
        check("1/(1 + x^2)", Some("arctan(x)"));
    }
}
