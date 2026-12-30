//! Every field of the output against x and values recomputed here, in all ends of a run.
mod common;
use common::*;
use nlp_interior_filter::*;
use std::cell::{Cell, RefCell};
use std::collections::BTreeMap;

const INF: f64 = f64::INFINITY;

/// x'Hx/2 + b'x + d + e sin(x0), with its derivatives.
#[derive(Clone, Debug)]
struct Row { h: Vec<f64>, b: Vec<f64>, d: f64, e: f64 }
impl Row {
    fn new(g: &mut Rng, n: usize, convex: bool, linear: bool) -> Row {
        let mut h = vec![0.0; n * n];
        if !linear {
            let q: Vec<f64> = (0..n * n).map(|_| g.sym()).collect();
            for i in 0..n {
                for j in 0..n {
                    h[i * n + j] = if convex { (0..n).map(|k| q[k * n + i] * q[k * n + j]).sum::<f64>() + f64::from(u8::from(i == j)) } else { q[i * n + j] + q[j * n + i] };
                }
            }
        }
        Row { h, b: (0..n).map(|_| 2.0 * g.sym()).collect(), d: 0.0, e: if linear || convex { 0.0 } else { g.sym() } }
    }
    fn times(mut self, k: f64) -> Row {
        self.h.iter_mut().chain(&mut self.b).chain([&mut self.d, &mut self.e]).for_each(|v| *v *= k);
        self
    }
    fn v(&self, x: &[f64]) -> f64 {
        let n = x.len();
        (0..n).map(|i| x[i] * (self.b[i] + 0.5 * (0..n).map(|j| self.h[i * n + j] * x[j]).sum::<f64>())).sum::<f64>() + self.d + self.e * x[0].sin()
    }
    fn g(&self, x: &[f64], o: &mut [f64]) {
        let n = x.len();
        for i in 0..n {
            o[i] = self.b[i] + (0..n).map(|j| self.h[i * n + j] * x[j]).sum::<f64>() + if i == 0 { self.e * x[0].cos() } else { 0.0 };
        }
    }
    fn hess(&self, x: &[f64], i: usize, j: usize) -> f64 {
        self.h[i * x.len() + j] - if i + j == 0 { self.e * x[0].sin() } else { 0.0 }
    }
}

/// f, then rows with sides. `kind`: how the sides lie around a point (feasible, or some of them out of reach).
#[derive(Clone, Debug)]
struct Q { n: usize, f: Row, c: Vec<Row>, lin: usize, cl: Vec<f64>, cu: Vec<f64>, xl: Vec<f64>, xu: Vec<f64>, x0: Vec<f64> }
impl Q {
    fn new(g: &mut Rng) -> Q {
        let n = 1 + g.below(4);
        let convex = g.below(3) > 0;
        // (one in four in other units)
        let units = g.below(4) == 0;
        let unit = |g: &mut Rng, k: i32| if units { 10f64.powi(g.below(2 * k as usize + 1) as i32 - k) } else { 1.0 };
        let f = Row::new(g, n, convex, false);
        let f = f.times(unit(g, 5));
        let (lin, m) = (g.below(3), g.below(3));
        let bad = g.below(3) == 0;
        let at: Vec<f64> = (0..n).map(|_| 2.0 * g.sym()).collect();
        let (mut c, mut cl, mut cu) = (vec![], vec![], vec![]);
        for i in 0..lin + m {
            let mut r = if i < lin { Row::new(g, n, false, true) } else { let k = g.below(2) == 0; Row::new(g, n, k, false) };
            if bad && i >= lin && g.below(2) == 0 {
                // a square plus something small or large is never 0
                r = Row { h: (0..n * n).map(|k| if k % (n + 1) == 0 { 2.0 * 10f64.powi(g.below(3) as i32) } else { 0.0 }).collect(), b: vec![0.0; n], e: 0.0, d: [1e-6, 9.9e-7, 1e-5, 1e-3, 1.0][g.below(5)] };
                cl.push(if g.below(2) == 0 { 0.0 } else { -INF });
                cu.push(0.0);
                c.push(r);
                continue;
            }
            r = r.times(unit(g, 3));
            let v = r.v(&at) + if bad && i < lin { 10f64.powi(-(g.below(8) as i32)) } else { 0.0 };
            let (l, u) = match g.below(4) { 0 => (v, v), 1 => (-INF, v + g.unit()), 2 => (v - g.unit(), INF), _ => (v - g.unit(), v + g.unit()) };
            cl.push(l);
            cu.push(u);
            c.push(r);
            if bad && i < lin && i + 1 < lin {
                // the same row again with another side
                let r = c[i].clone();
                c.push(r);
                cl.push(v + 10f64.powi(-(g.below(8) as i32)));
                cu.push(cl[i + 1]);
                break;
            }
        }
        let lin = lin.min(c.len());
        let (xl, xu) = at.iter().map(|a| match g.below(6) { 0 => (a - g.unit(), INF), 1 => (-INF, a + g.unit()), 2 => (a - g.unit(), a + g.unit()), 3 if g.below(3) == 0 => (*a, *a), _ => (-INF, INF) }).unzip();
        let x0 = if g.below(3) == 0 { at.clone() } else { (0..n).map(|_| 3.0 * g.sym()).collect() };
        Q { n, f, c, lin, cl, cu, xl, xu, x0 }
    }
    fn is_fixed(&self, j: usize) -> bool {
        self.xl[j] == self.xu[j]
    }
    fn violation(&self, x: &[f64]) -> f64 {
        let out = |v: f64, l: f64, u: f64| (l - v).max(v - u).max(0.0);
        let c = (0..self.c.len()).map(|i| out(self.c[i].v(x), self.cl[i], self.cu[i]));
        c.chain((0..self.n).map(|j| out(x[j], self.xl[j], self.xu[j]))).fold(0.0, f64::max)
    }
}

/// The largest coefficient.
fn most(r: &Row) -> f64 {
    r.h.iter().chain(&r.b).chain([&r.e]).fold(0.0, |a, v| a.max(v.abs()))
}

/// The error of a difference from rounding: eps times the sizes of the terms over a step of 6e-6 (SPEC.md, "Derivatives"), four times that.
fn blur(r: &Row, x: &[f64]) -> f64 {
    let n = x.len();
    let terms = (0..n).map(|i| x[i].abs() * (r.b[i].abs() + (0..n).map(|j| (r.h[i * n + j] * x[j]).abs()).sum::<f64>())).sum::<f64>() + r.d.abs() + r.e.abs();
    1.5e-10 * terms
}

fn near(a: f64, b: f64, e: f64) -> bool {
    a == b || (a - b).abs() <= e
}

/// What the hooks saw: x of each iteration, and whether it was one of the restoration.
struct Log { seen: Vec<(Vec<f64>, bool)>, stop: usize }
impl Hooks for Log {
    fn iterate(&mut self, i: &IterInfo) -> bool {
        self.seen.push((i.x.clone(), i.restoration));
        self.seen.len() > self.stop
    }
}

/// The best feasible point: its own numbers, and against all that was seen and the returned x.
fn best(q: &Q, tol: f64, x: &[f64], log: &Log, b: &Option<BestFeasible>, bad: &mut Vec<String>) {
    let fx = q.f.v(x);
    let ok = q.violation(x) <= tol;
    // (the last iterate of a run that went back into the restoration may not have been noted: it is seen, no more)
    let low = log.seen.iter().filter(|s| !s.1 && q.violation(&s.0) <= tol).map(|s| q.f.v(&s.0)).chain(ok.then_some(fx)).fold(INF, f64::min);
    match b {
        Some(b) => {
            if b.f != q.f.v(&b.x) || b.violation != q.violation(&b.x) || !(b.violation <= tol) {
                bad.push("bestfeasible: its own numbers".into());
            }
            if b.f != low {
                bad.push(format!("bestfeasible {} for {low}", b.f));
            }
            if ok && b.f == fx && b.x != x {
                bad.push("bestfeasible: another point with the same f".into());
            }
        }
        None if low < INF => bad.push("bestfeasible missing".into()),
        None => {}
    }
}

fn last_step(log: &Log) -> f64 {
    match &log.seen[..] {
        [.., a, b] => a.0.iter().zip(&b.0).map(|(a, b)| (a - b) * (a - b)).sum::<f64>().sqrt(),
        _ => 0.0,
    }
}

fn run_fmincon(seed: u64) -> (String, Vec<String>) {
    let mut g = Rng(seed * 7919 + 11);
    let q = Q::new(&mut g);
    let n = q.n;
    // rows: linear ones to A and Aeq, the others to c and ceq, as (row, sign, side)
    let (mut a, mut e, mut c, mut ce) = (vec![], vec![], vec![], vec![]);
    for i in 0..q.c.len() {
        let (li, eq) = (i < q.lin, q.cl[i] == q.cu[i]);
        let to = match (li, eq) { (true, true) => &mut e, (true, false) => &mut a, (false, true) => &mut ce, _ => &mut c };
        if q.cu[i] < INF {
            to.push((i, 1.0, q.cu[i]));
        }
        if !eq && q.cl[i] > -INF {
            to.push((i, -1.0, q.cl[i]));
        }
    }
    let mode = g.below(4); // 0: values; 1: gradients; 2: and the Hessian; 3: the Hessian by differences
    let calls = Cell::new(0usize);
    let row = |t: &(usize, f64, f64), x: &[f64]| t.1 * (q.c[t.0].v(x) - t.2);
    let mut p: Fmincon<()> = Fmincon::new(Box::new(|x| { calls.set(calls.get() + 1); Ok(q.f.v(x)) }));
    let dense = |l: &[(usize, f64, f64)]| Linear::by_rows(&l.iter().flat_map(|t| q.c[t.0].b.iter().map(|b| t.1 * b).collect::<Vec<f64>>()).collect::<Vec<f64>>(), n, &l.iter().map(|t| t.1 * (t.2 - q.c[t.0].d)).collect::<Vec<f64>>());
    (p.a, p.aeq, p.lb, p.ub) = (dense(&a), dense(&e), q.xl.clone(), q.xu.clone());
    p.nonlcon = Some(Nonlcon {
        nc: c.len(),
        nceq: ce.len(),
        f: Box::new(|x, o, oe| { o.iter_mut().zip(&c).for_each(|(o, t)| *o = row(t, x)); oe.iter_mut().zip(&ce).for_each(|(o, t)| *o = row(t, x)); Ok(()) }),
        grad: (mode > 0).then(|| Box::new(|x: &[f64], o: &mut [f64], oe: &mut [f64]| {
            for (o, l) in [(o, &c), (oe, &ce)] {
                for (o, t) in o.chunks_mut(n).zip(l) {
                    q.c[t.0].g(x, o);
                    o.iter_mut().for_each(|o| *o *= t.1);
                }
            }
            Ok(())
        }) as NonlconFn<()>),
    });
    if mode > 0 {
        p.grad = Some(Box::new(|x, o| { q.f.g(x, o); Ok(()) }));
    }
    if mode == 2 {
        p.hess = Some(Box::new(|x, l, le, o| {
            for i in 0..n {
                for j in 0..n {
                    o[i + j * n] = q.f.hess(x, i, j) + l.iter().zip(&c).chain(le.iter().zip(&ce)).map(|(l, t)| l * t.1 * q.c[t.0].hess(x, i, j)).sum::<f64>();
                }
            }
            Ok(())
        }));
    }
    if mode == 3 {
        p.hessian = HessianMode::Differences;
    }
    let (ot, ct) = [(1e-6, 1e-6), (1e-6, 1e-6), (1e-6, 1e-3), (1e-4, 1e-6), (1e-8, 1e-5)][g.below(5)];
    (p.optimality_tolerance, p.constraint_tolerance) = (ot, ct);
    p.max_iterations = [1000, 1000, 1000, 5, 0, 15][g.below(6)];
    p.max_function_evaluations = [3000, 3000, 40][g.below(3)];
    if g.below(8) == 0 {
        p.objective_limit = q.f.v(&q.x0) - 1.0;
    }
    let (maxit, limit) = (p.max_iterations, p.objective_limit);
    let mut log = Log { seen: vec![], stop: if g.below(10) == 0 { g.below(8) } else { usize::MAX } };
    let r = fmincon(p, &q.x0, &mut log).unwrap();
    let (x, l, o) = (&r.x, &r.lambda, &r.output);
    let mut bad = vec![];
    let mut say = |ok: bool, s: String| if !ok { bad.push(s) };
    // (linear rows are multiplied out by the solver in another order: rounding)
    let eps = 1e-13 * (1.0 + x.iter().fold(0.0f64, |a, x| a.max(x.abs()))).powi(2) * 10.0;
    let viol = q.violation(x);
    say(r.fval == q.f.v(x), format!("fval {} for {}", r.fval, q.f.v(x)));
    say(near(o.constrviolation, viol, eps), format!("constrviolation {} for {viol}", o.constrviolation));
    let mut grad = vec![0.0; n];
    q.f.g(x, &mut grad);
    let rough = if mode == 0 { 1e-6 * (1.0 + r.fval.abs() + grad.iter().fold(0.0f64, |a, g| a.max(g.abs()))) } else { 0.0 };
    for j in 0..n {
        say(near(r.grad[j], grad[j], rough) || mode == 0 && q.is_fixed(j) && r.grad[j].is_nan(), format!("grad{j} {} for {}", r.grad[j], grad[j]));
    }
    // lambda: signs, sides that don't exist, and the measure
    let ineq: Vec<_> = a.iter().zip(&l.ineqlin).chain(c.iter().zip(&l.ineqnonlin)).collect();
    let eq: Vec<_> = e.iter().zip(&l.eqlin).chain(ce.iter().zip(&l.eqnonlin)).collect();
    say(l.ineqlin.len() == a.len() && l.eqlin.len() == e.len() && l.ineqnonlin.len() == c.len() && l.eqnonlin.len() == ce.len(), "lengths".into());
    say(ineq.iter().all(|(_, l)| **l >= 0.0) && l.lower.iter().chain(&l.upper).all(|v| !(*v < 0.0)), "sign".into());
    let (mut res, mut size, mut first) = (r.grad.clone(), 1.0 + r.fval.abs() + grad.iter().map(|g| g.abs()).sum::<f64>(), 0.0f64);
    let mut d = vec![0.0; n];
    for (t, v) in ineq.iter().chain(&eq) {
        q.c[t.0].g(x, &mut d);
        for j in 0..n {
            res[j] += **v * t.1 * d[j];
            size += (**v * d[j]).abs();
        }
        size += (**v * q.c[t.0].v(x)).abs();
    }
    for (t, v) in &ineq {
        first = first.max((**v * row(t, x)).abs());
    }
    for j in (0..n).filter(|j| !q.is_fixed(*j)) {
        first = first.max((res[j] - l.lower[j] + l.upper[j]).abs());
        for (v, s) in [(l.lower[j], q.xl[j]), (l.upper[j], q.xu[j])] {
            if v != 0.0 {
                first = first.max((v * (x[j] - s)).abs());
                size += v.abs();
            }
        }
    }
    let rounded = if mode == 0 { blur(&q.f, x) + ineq.iter().chain(&eq).map(|(t, v)| v.abs() * blur(&q.c[t.0], x)).sum::<f64>() } else { 0.0 };
    let e = size * if mode == 0 { 1e-8 } else { 1e-13 };
    say(near(o.firstorderopt, first, e.max(if mode == 0 { 1e-6 } else { 1e-12 } * size) + rounded), format!("firstorderopt {} for {first} mode {mode} x {x:?} size {size}", o.firstorderopt));
    say(near(o.stepsize, last_step(&log), 1e-15), format!("stepsize {} for {}", o.stepsize, last_step(&log)));
    say(o.func_count == calls.get() && o.counts.f == o.func_count && o.iterations == o.counts.iterations && o.iterations <= maxit, format!("counts {} for {}", o.func_count, calls.get()));
    // the Hessian of f + lambda'c with the lambda returned
    let nan = r.hessian.iter().filter(|v| v.is_nan()).count();
    if mode >= 2 && r.hessian.len() == n * n {
        for i in 0..n {
            for j in 0..n {
                let h = q.f.hess(x, i, j) + ineq.iter().chain(&eq).map(|(t, l)| **l * t.1 * q.c[t.0].hess(x, i, j)).sum::<f64>();
                let v = r.hessian[i * n + j];
                // (differences: the rounding of the gradients' terms over a step of 1.5e-8)
                let terms = size + most(&q.f) + ineq.iter().chain(&eq).map(|(t, l)| l.abs() * most(&q.c[t.0])).sum::<f64>();
                say(v.is_nan() || near(v, h, if mode == 3 { terms } else { size } * if mode == 3 { 1e-6 } else { 1e-13 }), format!("hessian{i}{j} {v} for {h}"));
            }
        }
    }
    let back = o.message.contains("best feasible point");
    // (all of it NaN where lambda is no multiplier)
    let none = back || r.exitflag == -2 || o.status == Status::LocallyInfeasible;
    say(!none || nan == r.hessian.len(), "hessian without lambda".into());
    say(nan == 0 || none || mode == 3 && (0..n).any(|j| q.is_fixed(j)), "hessian NaN".into());
    say((0..n).all(|i| (0..n).all(|j| r.hessian[i * n + j].is_nan() || r.hessian[i * n + j] == r.hessian[j * n + i])), "hessian not symmetric".into());
    let feasible = o.constrviolation <= ct;
    say(match r.exitflag {
        1 => feasible && first <= ot + e && o.status == Status::Converged,
        2 => feasible,
        -2 => !feasible && o.bestfeasible.is_none(),
        0 => matches!(o.status, Status::IterationLimit | Status::EvaluationLimit),
        -1 => o.status == Status::Stopped,
        -3 => o.status == Status::Diverging || feasible && r.fval <= limit,
        _ => false,
    }, format!("flag {}", r.exitflag));
    say(o.second_order.is_none() || r.exitflag == 1 && mode == 2, "second_order".into());
    // (the linear rows' rounding may decide what is feasible at the tolerance itself)
    if !log.seen.iter().map(|s| &s.0).chain([x]).any(|x| near(q.violation(x), ct, 1e-11)) {
        best(&q, ct, x, &log, &o.bestfeasible.clone().map(|b| BestFeasible { violation: if near(b.violation, q.violation(&b.x), 1e-11) { q.violation(&b.x) } else { b.violation }, ..b }), &mut bad);
    }
    (format!("{}{}", r.exitflag, if back { " (earlier point)" } else if r.exitflag == 2 && o.status == Status::LocallyInfeasible { " (certificate)" } else { "" }), bad)
}

fn run_solve(seed: u64) -> (String, Vec<String>) {
    let mut g = Rng(seed * 104_729 + 5);
    let q = Q::new(&mut g);
    let (n, m) = (q.n, q.c.len());
    let mode = g.below(4);
    let calls = RefCell::new([0usize; 5]);
    let hit = |k: usize| calls.borrow_mut()[k] += 1;
    let mut p: Problem<()> = Problem::new(q.xl.clone(), q.xu.clone(), Box::new(|x| { hit(0); Ok(q.f.v(x)) }));
    p = p.constraints(q.cl.clone(), q.cu.clone(), Box::new(|x, o| { hit(1); o.iter_mut().zip(&q.c).for_each(|(o, r)| *o = r.v(x)); Ok(()) }));
    if mode > 0 {
        p = p.grad(Box::new(|x, o| { hit(2); q.f.g(x, o); Ok(()) })).jac(None, Box::new(|x, o| { hit(3); o.chunks_mut(n).zip(&q.c).for_each(|(o, r)| r.g(x, o)); Ok(()) }));
    }
    if mode == 2 {
        p = p.hess(None, Box::new(|x, s, w, o| {
            hit(4);
            let mut k = 0;
            for i in 0..n {
                for j in 0..=i {
                    o[k] = s * q.f.hess(x, i, j) + w.iter().zip(&q.c).map(|(w, r)| w * r.hess(x, i, j)).sum::<f64>();
                    k += 1;
                }
            }
            Ok(())
        }));
    }
    let mut o = Options { max_iter: [1000, 1000, 1000, 5, 0, 15][g.below(6)], max_evals: [3000, 3000, 40][g.below(3)], strict_compl: g.below(3) == 0, ..Options::default() };
    if mode == 3 {
        o.hessian = HessianMode::Differences;
    }
    (o.tol, o.viol_tol) = [(1e-8, 1e-6), (1e-8, 1e-6), (1e-8, 1e-3), (1e-6, 1e-6)][g.below(4)];
    if g.below(8) == 0 {
        o.objective_limit = q.f.v(&q.x0) - 1.0;
    }
    let mut log = Log { seen: vec![], stop: if g.below(10) == 0 { g.below(8) } else { usize::MAX } };
    let s = solve(&mut p, &q.x0, &o, &mut log).unwrap();
    let (x, r) = (&s.x, &s.report);
    let mut bad = vec![];
    let mut say = |ok: bool, t: String| if !ok { bad.push(t) };
    say(s.f == q.f.v(x) && s.c.iter().zip(&q.c).all(|(c, r)| *c == r.v(x)) && s.c.len() == m, "f or c".into());
    say(r.violation == q.violation(x), format!("violation {} for {}", r.violation, q.violation(x)));
    let mut grad = vec![0.0; n];
    q.f.g(x, &mut grad);
    let mut jac = vec![0.0; m * n];
    jac.chunks_mut(n).zip(&q.c).for_each(|(o, r)| r.g(x, o));
    let top = s.c.iter().chain(&grad).chain(&jac).fold(1.0 + s.f.abs(), |a, v| a.max(v.abs()));
    let rounded = q.c.iter().map(|r| blur(r, x)).fold(blur(&q.f, x), f64::max);
    for (what, a, b) in [("grad", &s.grad, &grad), ("jac", &s.jac, &jac)] {
        say(a.len() == b.len() && a.iter().zip(b).enumerate().all(|(k, (a, b))| near(*a, *b, if mode == 0 { 1e-6 * top + rounded } else { 0.0 }) || mode == 0 && a.is_nan() && q.is_fixed(k % n)), format!("{what} mode {mode} {a:?} for {b:?}, x {x:?}"));
    }
    // (multipliers that overflowed: no claim is made then, and nothing below can be compared)
    if !s.y.iter().all(|y| y.is_finite()) {
        say(s.status == Status::Stalled, format!("multipliers {:?} with {:?}", s.y, s.status));
        return (format!("{:?}, infinite multipliers", s.status), bad);
    }
    let cert = s.status == Status::LocallyInfeasible;
    let (mut dual, mut size, mut compl, mut scaled) = (0.0f64, 1.0, 0.0f64, 0.0f64);
    for j in 0..n {
        let mut v = if cert { 0.0 } else { s.grad[j] };
        for i in (0..m).filter(|i| s.y[*i] != 0.0) {
            let t = s.y[i] * s.jac[i * n + j];
            v -= t;
            size += if t.is_nan() { 0.0 } else { t.abs() };
        }
        if cert {
            v = -v;
            if !q.is_fixed(j) {
                dual = dual.max((v + s.z[j]).abs());
            }
        } else if !q.is_fixed(j) {
            dual = dual.max((v - s.z[j]).abs());
        } else {
            say(near(v, s.z[j], 1e-13 * size) || s.z[j].is_nan() && mode == 0, "z of a fixed variable".into());
        }
    }
    size += s.z.iter().filter(|z| !z.is_nan()).map(|z| z.abs()).sum::<f64>();
    // (a certificate's has the residuals of the slacks too: it may only be larger)
    say(near(r.dual_infeasibility, dual, 1e-13 * (size + top)) || cert && r.dual_infeasibility > dual, format!("dual {} for {dual}", r.dual_infeasibility));
    let relax = |on: f64, b: f64| if b.is_finite() { (on * b.abs().max(1.0)).min(0.5 * o.viol_tol) } else { 0.0 };
    let sides: Vec<_> = (0..m).map(|i| (s.c[i], q.cl[i], q.cu[i], s.y[i], r.c_scale[i], o.relax_c)).chain((0..n).filter(|j| !q.is_fixed(*j)).map(|j| (x[j], q.xl[j], q.xu[j], s.z[j], 1.0, o.relax_x))).collect();
    for &(v, l, u, y, d, on) in &sides {
        let allow = if l == u { 0.0 } else { relax(on, if v < l { l } else { u }) };
        scaled = scaled.max(d * ((l - v).max(v - u).max(0.0) - allow).max(0.0));
        if l != u && y != 0.0 {
            let t = if y > 0.0 { v - l } else { u - v };
            compl = compl.max(y.abs() * if t < 0.0 { (-t - if o.strict_compl { 0.0 } else { allow }).max(0.0) } else { t });
        }
    }
    if !cert {
        say(near(r.complementarity, compl, 1e-12 * compl), format!("complementarity {} for {compl}", r.complementarity));
        // (5) of the paper, from the returned multipliers
        let norm = |k: &dyn Fn(usize) -> bool| sides.iter().enumerate().filter(|(i, s)| k(*i) && (*i >= m || s.1 != s.2 || k(usize::MAX))).map(|(i, s)| (s.3 * r.f_scale / if i < m { s.4 } else { 1.0 }).abs()).sum::<f64>();
        let ni = (0..m).filter(|i| q.cl[*i] != q.cu[*i]).count();
        let nf = sides.len() - m;
        let sd = 100f64.max(norm(&|_| true) / (nf + m).max(1) as f64) / 100.0;
        let sc = 100f64.max(norm(&|i| i != usize::MAX) / (nf + ni).max(1) as f64) / 100.0;
        say(near(r.dual_scale, sd, 1e-12 * sd) && near(r.compl_scale, sc, 1e-12 * sc), format!("scales {} {} for {sd} {sc}", r.dual_scale, r.compl_scale));
        let all = (r.f_scale * r.dual_infeasibility / sd).max(scaled).max(r.f_scale * r.complementarity / sc);
        say(near(r.scaled_error, all, 1e-12 * all + 1e-15 * top), format!("scaled_error {} for {all} y {:?} z {:?} {r:?}", r.scaled_error, s.y, s.z));
    }
    if mode >= 2 {
        // (differences: the rounding of the gradients' terms over a step of 1.5e-8)
        let terms = size + top + most(&q.f) + (0..m).map(|k| s.y[k].abs() * most(&q.c[k])).sum::<f64>();
        for i in 0..n {
            for j in 0..n {
                let h = q.f.hess(x, i, j) - (0..m).map(|k| s.y[k] * q.c[k].hess(x, i, j)).sum::<f64>();
                let v = s.hess[i * n + j];
                say(v.is_nan() && mode == 3 && q.is_fixed(i) && q.is_fixed(j) || near(v, h, terms * if mode == 3 { 1e-6 } else { 1e-13 }), format!("hess{i}{j} {v} for {h} mode {mode}"));
            }
        }
    }
    say(near(s.last_step, last_step(&log), 1e-15), "last_step".into());
    let k = *calls.borrow();
    say([s.counts.f, if m > 0 { s.counts.c } else { 0 }, s.counts.grad, if m > 0 { s.counts.jac } else { 0 }, s.counts.hess] == k, format!("counts {:?} for {k:?}", s.counts));
    say(s.counts.iterations <= o.max_iter, "iterations".into());
    say(match s.status {
        Status::Converged => r.scaled_error <= o.tol && r.violation <= o.viol_tol && r.dual_infeasibility <= o.dual_tol && r.complementarity <= o.compl_tol,
        Status::LocallyInfeasible => r.violation > o.tol,
        Status::ObjectiveLimit => s.f <= o.objective_limit && r.violation <= o.viol_tol,
        _ => true,
    }, "status".into());
    say(s.second_order.is_none() || s.status == Status::Converged && mode == 2, "second_order".into());
    best(&q, o.viol_tol, x, &log, &s.best_feasible, &mut bad);
    (format!("{:?}", s.status), bad)
}

#[test]
fn every_field_belongs_to_the_returned_point() {
    let var = |k: &str| std::env::var(k).ok().and_then(|v| v.parse::<u64>().ok());
    let (runs, from) = (var("NLP_FIELDS").unwrap_or(1000), var("NLP_FROM").unwrap_or(0));
    for (what, run) in [("fmincon", run_fmincon as fn(u64) -> (String, Vec<String>)), ("solve", run_solve)] {
        let mut ends = BTreeMap::<String, usize>::new();
        let mut kinds = BTreeMap::<String, (usize, String)>::new();
        for seed in from..from + runs {
            let (end, bad) = run(seed);
            for b in &bad {
                let k: String = format!("{end}: {}", b.split(|c: char| c.is_ascii_digit() || c == ' ').next().unwrap_or(""));
                kinds.entry(k).or_insert((0, format!("seed {seed}: {b}"))).0 += 1;
            }
            *ends.entry(end).or_default() += 1;
        }
        println!("{what}: {ends:?}");
        for (k, v) in &kinds {
            println!("  WRONG {k}: {v:?}");
        }
        assert!(kinds.is_empty() || runs != 1000, "{what}: {kinds:?}");
    }
}

/// A feasible point met just before the scale factors were made again is the best one in these runs.
#[test]
fn a_point_before_scaling_again_counts() {
    for seed in [58_860, 140_223, 302_859, 316_504] {
        let f = run_fmincon(seed);
        assert!(f.1.is_empty(), "{seed}: {f:?}");
    }
}
