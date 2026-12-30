//! Random awkward problems, options and values through `solve` and `fmincon`, which the shared fuzz can't call: no
//! panic, no run past its limits, whatever is called a success passes a test written here, and no problem that once
//! ended with a checked claim ends without one (tests/hostile_ends.txt).
mod common;
use common::{some, Rng};
use nlp_interior_filter::*;

/// One letter per problem, compared with the stored ones. Returns how many ends with a claim (C, L) were lost and won.
fn against_baseline(part: usize, ends: &str) -> (Vec<usize>, usize) {
    let file = concat!(env!("CARGO_MANIFEST_DIR"), "/tests/hostile_ends.txt");
    let text = std::fs::read_to_string(file).unwrap_or_default();
    let old: String = text.split("\n\n").nth(part).unwrap_or("").split_whitespace().collect();
    if std::env::var("NLP_PRINT_ENDS").is_ok() {
        let lines: Vec<String> = ends.as_bytes().chunks(120).map(|c| String::from_utf8_lossy(c).into_owned()).collect();
        std::fs::write(format!("{}/ends{part}.txt", std::env::var("NLP_PRINT_ENDS").unwrap()), lines.join("\n")).unwrap();
        return (vec![], 0);
    }
    assert!(old.len() >= ends.len() && (std::env::var("NLP_FULL").is_err() || old.len() == ends.len()), "{file} doesn't fit");
    changes(&old, ends)
}
/// The problems that had a claim and now have another end (another claim too), and the number of new claims.
fn changes(old: &str, ends: &str) -> (Vec<usize>, usize) {
    let claim = |c: u8| c == b'C' || c == b'L';
    let pairs = || old.bytes().zip(ends.bytes()).enumerate();
    (pairs().filter(|(_, (a, b))| claim(*a) && a != b).map(|t| t.0).collect(), pairs().filter(|(_, (a, b))| !claim(*a) && claim(*b)).count())
}
#[test]
fn a_changed_claim_is_noticed() {
    assert_eq!(changes("CCLLSIC", "CLLCCSS"), (vec![1, 3, 6], 1));
}

fn odd(g: &mut Rng) -> f64 {
    match g.below(14) {
        0 => 0.0,
        1 => 1e-300,
        2 => 1e300,
        3 => -1e300,
        4 => 1e12 * g.sym(),
        5 => 1e-9 * g.sym(),
        6 => f64::MAX,
        7 => 5e-324,
        _ => 3.0 * g.sym(),
    }
}
fn spoil(g: &mut Rng, v: f64, rate: f64) -> f64 {
    if g.unit() < rate { [f64::NAN, f64::INFINITY, f64::NEG_INFINITY, 1e308][g.below(4)] } else { v }
}

#[derive(Clone, Debug)]
struct T { n: usize, m: usize, a: Vec<f64>, k: Vec<usize>, xl: Vec<f64>, xu: Vec<f64>, cl: Vec<f64>, cu: Vec<f64>, x0: Vec<f64> }

impl T {
    fn new(g: &mut Rng) -> T {
        let (n, m) = (g.below(6), g.below(6));
        let wild = g.below(3) == 0;
        let num = |g: &mut Rng| if wild { odd(g) } else { 2.0 * g.sym() };
        let sides = |g: &mut Rng| {
            let (a, b) = (num(g), num(g));
            let (a, b) = (a.min(b), a.max(b));
            match g.below(6) { 0 => (a, a), 1 => (a, f64::INFINITY), 2 => (f64::NEG_INFINITY, b), 3 => (a, b), 4 => (a, a + 1e-13), _ => (f64::NEG_INFINITY, f64::INFINITY) }
        };
        let (xl, xu) = (0..n).map(|_| sides(g)).unzip();
        let (cl, cu) = (0..m).map(|_| sides(g)).unzip();
        T { n, m, a: (0..(m + 1) * n).map(|_| num(g)).collect(), k: (0..(m + 1) * n).map(|_| g.below(7)).collect(), xl, xu, cl, cu, x0: (0..n).map(|_| num(g)).collect() }
    }
    /// row 0: f, then c; each a sum of a * phi_k(x_j), with the derivative
    fn row(&self, r: usize, x: &[f64], mut d: impl FnMut(usize, f64)) -> f64 {
        let mut s = 0.0;
        for j in 0..self.n {
            let (a, x) = (self.a[r * self.n + j], x[j]);
            let (v, w) = match self.k[r * self.n + j] {
                0 => (x, 1.0),
                1 => (x * x, 2.0 * x),
                2 => (x.powi(3), 3.0 * x * x),
                3 => (x.exp(), x.exp()),
                4 => (x.ln(), 1.0 / x),
                5 => ((1.0 + x * x).sqrt(), x / (1.0 + x * x).sqrt()),
                _ => (x.sin(), x.cos()),
            };
            s += a * v;
            d(j, a * w);
        }
        s
    }
    /// A bound of the truncation h^2 |phi'''| of a three-point difference in x_j (SPEC.md, "Derivatives"); infinite
    /// where ln is nearer to 0 than its step.
    fn truncation(&self, r: usize, x: &[f64], j: usize) -> f64 {
        let (a, x) = (self.a[r * self.n + j].abs(), x[j]);
        let h = f64::EPSILON.cbrt() * x.abs().max(1.0);
        a * h * h * match self.k[r * self.n + j] { 0 | 1 => 0.0, 2 => 6.0, 3 => (x + 2.0 * h).exp(), 4 if x > 4.0 * h => 2.0 / (x - 2.0 * h).powi(3), 4 => f64::INFINITY, 5 => 3.0, _ => 1.0 }
    }
}

#[test]
fn awkward_problems() {
    let mut count = std::collections::BTreeMap::<String, usize>::new();
    let mut ends = String::new();
    let mut checked = [0, 0]; // converged and infeasible ends that went through the checks below
    for seed in 0..some(40_000, 2) {
        let mut g = Rng(seed ^ 0xABCD);
        let t = T::new(&mut g);
        let rate = [0.0, 0.0, 0.01, 0.1][g.below(4)];
        let (n, m) = (t.n, t.m);
        let mk = |k: u64| (t.clone(), Rng(seed * 7 + k));
        let (t1, mut r1) = mk(1);
        let mut p: Problem<()> = Problem::new(t.xl.clone(), t.xu.clone(), Box::new(move |x| { let v = t1.row(0, x, |_, _| {}); Ok(spoil(&mut r1, v, rate)) }));
        let (t2, mut r2) = mk(2);
        p = p.constraints(t.cl.clone(), t.cu.clone(), Box::new(move |x, c| { for (i, c) in c.iter_mut().enumerate() { *c = spoil(&mut r2, t2.row(i + 1, x, |_, _| {}), rate); } Ok(()) }));
        let give = g.below(3);
        if give > 0 {
            let (t3, mut r3) = mk(3);
            p = p.grad(Box::new(move |x, o| { t3.row(0, x, |j, w| o[j] = w); for o in o.iter_mut() { *o = spoil(&mut r3, *o, rate); } Ok(()) }));
            let (t4, mut r4) = mk(4);
            p = p.jac(None, Box::new(move |x, o| { for i in 0..t4.m { t4.row(i + 1, x, |j, w| o[i * t4.n + j] = w); } for o in o.iter_mut() { *o = spoil(&mut r4, *o, rate); } Ok(()) }));
        }
        if give == 2 {
            // (a Hessian that is simply wrong, and sometimes not finite: slow is allowed, a false claim isn't)
            let mut r5 = Rng(seed);
            p = p.hess(None, Box::new(move |_, _, _, o| { for o in o.iter_mut() { let v = r5.sym(); *o = spoil(&mut r5, v, rate / 10.0); } Ok(()) }));
        }
        let mut o = Options { max_iter: 150, max_evals: 3000, ..Options::default() };
        o.hessian = [HessianMode::Auto, HessianMode::Bfgs, HessianMode::LimitedBfgs(g.below(4)), HessianMode::Differences][g.below(4)];
        if g.below(4) == 0 {
            (o.tol, o.mu0, o.scale_max) = (odd(&mut g).abs(), odd(&mut g).abs(), odd(&mut g).abs());
            (o.relax_c, o.relax_x, o.step_tol) = (g.unit() * 1e-3, g.unit() * 1e-3, odd(&mut g).abs());
        }
        let key = match solve(&mut p, &t.x0, &o, &mut NoHooks) {
            Err(e) => format!("{e:?}").split('(').next().unwrap().to_string(),
            Ok(s) => {
                assert!(s.counts.iterations <= 150 && s.x.len() == n && s.z.len() == n && s.y.len() == m);
                assert!(s.x.iter().all(|x| x.is_finite()), "seed {seed}");
                for j in 0..n {
                    let e = 1e-3 * t.xl[j].abs().max(t.xu[j].abs()).max(1.0);
                    assert!(o.relax_x > 0.0 && s.x[j] >= t.xl[j] - e && s.x[j] <= t.xu[j] + e || s.x[j] >= t.xl[j] && s.x[j] <= t.xu[j], "seed {seed}");
                }
                if s.status == Status::Converged && rate == 0.0 && o.tol <= 1e-6 {
                    checked[0] += 1;
                    let mut dual = vec![0.0; n];
                    let mut size = vec![1.0; n];
                    let mut noise = t.row(0, &s.x, |j, w| { dual[j] += w; size[j] += w.abs(); }).abs();
                    for i in 0..m {
                        let c = t.row(i + 1, &s.x, |j, w| { dual[j] -= s.y[i] * w; size[j] += (s.y[i] * w).abs(); });
                        noise += (s.y[i] * c).abs();
                        assert!(c >= t.cl[i] - 1.01e-6 && c <= t.cu[i] + 1.01e-6, "seed {seed}: c {c}");
                        assert!(t.cu[i] - t.cl[i] <= 1e-12 * t.cl[i].abs().max(1.0) || (s.y[i] <= 0.0 || t.cl[i].is_finite()) && (s.y[i] >= 0.0 || t.cu[i].is_finite()), "seed {seed}: sign");
                    }
                    for j in 0..n {
                        if t.xu[j] - t.xl[j] > 1e-12 * t.xl[j].abs().max(1.0) {
                            assert!((dual[j] - s.z[j]).abs() <= 1.01e-6 + if give == 0 { 1e-6 * size[j] + 1e-10 * noise } else { 1e-15 * size[j] }, "seed {seed}: give {give} dual {} {} {s:?} {t:?}", dual[j], s.z[j]);
                        }
                    }
                }
                if s.status == Status::LocallyInfeasible && rate == 0.0 {
                    checked[1] += 1;
                    // y is d_i on the violated lower side, -d_i on the upper one, and J'y + z = 0
                    let (mut r, mut size, mut any) = (vec![0.0; n], vec![0.0; n], false);
                    for i in 0..m {
                        let c = t.row(i + 1, &s.x, |j, w| { r[j] += s.y[i] * w; size[j] += (s.y[i] * w).abs(); });
                        let (d, e) = (s.report.c_scale[i], 1e-7 * t.cl[i].abs().max(t.cu[i].abs()).min(1e30).max(1.0) / s.report.c_scale[i]);
                        any |= c < t.cl[i] || c > t.cu[i];
                        assert!(s.y[i].abs() <= d * (1.0 + 1e-6), "seed {seed}");
                        assert!(!(c < t.cl[i] - e) || s.y[i] >= d * (1.0 - 1e-3), "seed {seed}: c {c} y {}", s.y[i]);
                        assert!(!(c > t.cu[i] + e) || s.y[i] <= -d * (1.0 - 1e-3), "seed {seed}: c {c} y {}", s.y[i]);
                    }
                    assert!(any, "seed {seed}");
                    for j in 0..n {
                        assert!(t.xu[j] - t.xl[j] <= 1e-12 * t.xl[j].abs().max(1.0) || (r[j] + s.z[j]).abs() < 2e-6 + if give == 0 { 1e-4 } else { 1e-9 } * size[j], "seed {seed}: {} {}", r[j], s.z[j]);
                    }
                }
                format!("{:?}", s.status)
            }
        };
        // (with spoiled values or random Hessians the end depends on the number of calls: nothing to compare)
        ends.push(if rate == 0.0 && give < 2 { key.as_bytes()[0] as char } else { '.' });
        *count.entry(key).or_default() += 1;
    }
    println!("{count:?}, checked {checked:?}");
    let (lost, won) = against_baseline(0, &ends);
    println!("claims lost {lost:?}, won {won}");
    assert!(lost.is_empty(), "problems that lost or changed their claim: {lost:?}");
}

/// The same problems in MATLAB's form, c(x) <= 0 from the upper sides and lb, ub: exitflag 1 against MATLAB's definition.
#[test]
fn awkward_fmincon() {
    let mut ends = String::new();
    let (mut ones, mut infeasible, mut coarse) = (0, 0, 0);
    for seed in 0..some(10_000, 2) {
        let mut g = Rng(seed ^ 0x5555);
        let t = T::new(&mut g);
        let (n, given) = (t.n, g.below(2) == 0);
        let rows: Vec<usize> = (0..t.m).filter(|&i| t.cu[i].is_finite()).collect();
        let (t1, t2, t3, t4) = (t.clone(), t.clone(), t.clone(), t.clone());
        let (r1, r2) = (rows.clone(), rows.clone());
        let mut p: Fmincon<()> = Fmincon::new(Box::new(move |x| Ok(t1.row(0, x, |_, _| {}))));
        (p.lb, p.ub, p.max_iterations) = (t.xl.clone(), t.xu.clone(), 150);
        p.nonlcon = Some(Nonlcon {
            nc: rows.len(),
            nceq: 0,
            f: Box::new(move |x, c, _| { for (c, &i) in c.iter_mut().zip(&r1) { *c = t2.row(i + 1, x, |_, _| {}) - t2.cu[i]; } Ok(()) }),
            grad: if given { Some(Box::new(move |x, c, _| { for (k, &i) in r2.iter().enumerate() { t3.row(i + 1, x, |j, w| c[k * n + j] = w); } Ok(()) })) } else { None },
        });
        if given {
            p.grad = Some(Box::new(move |x, o| { t4.row(0, x, |j, w| o[j] = w); Ok(()) }));
        }
        let end = match fmincon(p, &t.x0, &mut NoHooks) {
            Err(_) => 'E',
            Ok(r) => {
                let l = &r.lambda;
                assert!(r.x.iter().enumerate().all(|(j, x)| *x >= t.xl[j] && *x <= t.xu[j]), "seed {seed}");
                assert!(l.lower.iter().chain(&l.upper).chain(&l.ineqnonlin).all(|v| !(*v < 0.0)), "seed {seed}");
                assert!(r.exitflag < 1 || r.output.constrviolation <= 1e-6 && r.output.bestfeasible.is_some(), "seed {seed}: {r:?}");
                match r.exitflag {
                    1 => {
                        ones += 1;
                        let (mut dual, mut size, mut slack) = (vec![0.0; n], vec![0.0; n], 0.0f64);
                        // (by differences: rounding eps |f| / h, SPEC.md "Derivatives")
                        let mut noise = t.row(0, &r.x, |j, w| { dual[j] += w; size[j] += w.abs(); }).abs();
                        for (k, &i) in rows.iter().enumerate() {
                            let c = t.row(i + 1, &r.x, |j, w| { dual[j] += l.ineqnonlin[k] * w; size[j] += (l.ineqnonlin[k] * w).abs(); }) - t.cu[i];
                            noise += l.ineqnonlin[k] * (c.abs() + t.cu[i].abs());
                            assert!(c <= 1.01e-6, "seed {seed}: c {c}");
                            slack = slack.max((c * l.ineqnonlin[k]).abs());
                        }
                        for j in 0..n {
                            if t.xu[j] - t.xl[j] > 1e-12 * t.xl[j].abs().max(1.0) {
                                let e = dual[j] - l.lower[j] + l.upper[j];
                                let cut = if given { 0.0 } else { t.truncation(0, &r.x, j) + rows.iter().enumerate().filter(|(k, _)| l.ineqnonlin[*k] > 0.0).map(|(k, &i)| l.ineqnonlin[k] * t.truncation(i + 1, &r.x, j)).sum::<f64>() };
                                coarse += usize::from(cut > 1e-6);
                                assert!(e.abs() <= 1.01e-6 + if given { 1e-15 * size[j] } else { 1e-9 * size[j] + 1e-10 * noise + cut }, "seed {seed}: {e} {cut} {r:?} {t:?}");
                                slack = slack.max(if l.lower[j] > 0.0 { l.lower[j] * (r.x[j] - t.xl[j]) } else { 0.0 }).max(if l.upper[j] > 0.0 { l.upper[j] * (t.xu[j] - r.x[j]) } else { 0.0 });
                            }
                        }
                        // (a violated side counts as well)
                        assert!(slack <= 1.01e-6 + if noise.is_finite() { 1e-15 * noise } else { 0.0 }, "seed {seed}: {slack}");
                        'C'
                    }
                    -2 => {
                        infeasible += 1;
                        assert!(r.output.constrviolation > 1e-6 && r.output.bestfeasible.is_none(), "seed {seed}: {r:?}");
                        assert!(l.lower.iter().chain(&l.upper).chain(&l.ineqnonlin).all(|v| *v == 0.0), "seed {seed}");
                        'L'
                    }
                    0 => 'I',
                    2 => 'S',
                    _ => 'D',
                }
            }
        };
        ends.push(end);
    }
    let (lost, won) = against_baseline(1, &ends);
    println!("fmincon: {ones} with exitflag 1, {infeasible} with -2, {coarse} variables with a truncation above 1e-6; claims lost {lost:?}, won {won}");
    assert!(lost.is_empty(), "problems that lost or changed their claim: {lost:?}");
}

#[test]
fn malformed_input() {
    let base = || Problem::<()>::free(2, Box::new(|x| Ok(x[0] * x[0] + x[1] * x[1]))).constraints(vec![0.0], vec![1.0], Box::new(|x, c| { c[0] = x[0]; Ok(()) }));
    let run = |mut p: Problem<()>, o: Options| solve(&mut p, &[1.0, 1.0], &o, &mut NoHooks);
    let pats = [Pattern::new(vec![0], vec![2]), Pattern::new(vec![1], vec![0]), Pattern::new(vec![0, 0], vec![0]), Pattern::new(vec![0, 0], vec![1, 1])];
    for q in pats {
        let mut p = base();
        p.jac_pattern = Some(q);
        assert!(matches!(run(p, Options::default()), Err(Error::BadInput(_))));
    }
    let mut p = base();
    p.jac_known = vec![(9, 1.0)];
    assert!(matches!(run(p, Options::default()), Err(Error::BadInput(_))));
    let p = base().hess(Some(Pattern::new(vec![5], vec![0])), Box::new(|_, _, _, _| Ok(())));
    assert!(matches!(run(p, Options::default()), Err(Error::BadInput(_))));
    let mut p = base();
    p.c = None;
    assert!(matches!(run(p, Options::default()), Err(Error::BadInput(_))));
    assert!(matches!(run(base(), Options { hessian: HessianMode::Differences, ..Options::default() }), Err(Error::BadInput(_))));
    assert_eq!(run(base(), Options { max_factor: 3, ..Options::default() }).unwrap_err(), Error::TooLarge);
    // a matrix that doesn't fit, in MATLAB's form
    for a in [Linear::by_rows(&[1.0, 1.0, 1.0], 3, &[1.0]), Linear::by_columns(&[1.0; 5], &[1.0]), Linear { rhs: vec![], ..Linear::by_rows(&[1.0], 1, &[1.0]) }, Linear::by_rows(&[1.0, 1.0], 2, &[f64::NEG_INFINITY])] {
        let mut p: Fmincon<()> = Fmincon::new(Box::new(|x| Ok(x[0])));
        p.a = a;
        assert!(matches!(fmincon(p, &[0.0, 0.0], &mut NoHooks), Err(Error::BadInput(_))));
    }
}
