//! Random problems with a known solution: y = u(x), parameters q, for
//!   y' = u'(x) + A(x) (y - u) + C (sin y - sin u) + E (p - q),
//!   Ba (y(a) - u(a)) + Bb (y(b) - u(b)) + D (p - q) + 0.1 (y_1(a) - u_1(a))^2 e_1 = 0.
mod common;
use bvp_collocation::*;
use common::{certified, linspace, Rng};

struct Data {
    n: usize,
    k: usize,
    u: Vec<[f64; 4]>,
    a: Vec<f64>,
    c: Vec<f64>,
    e: Vec<f64>,
    ba: Vec<f64>,
    bb: Vec<f64>,
    d: Vec<f64>,
    q: Vec<f64>,
    ends: (f64, f64),
}

impl Data {
    fn u(&self, x: f64) -> (Vec<f64>, Vec<f64>) {
        self.u.iter().map(|w| (w[0] * (w[1] * x + w[2]).sin() + w[3] * x, w[0] * w[1] * (w[1] * x + w[2]).cos() + w[3])).unzip()
    }
    fn f(&self, x: f64, y: &[f64], p: &[f64], out: &mut [f64]) {
        let (u, du) = self.u(x);
        for i in 0..self.n {
            let mut s = du[i];
            for j in 0..self.n {
                let t = self.a[j * self.n + i] * (1.0 + 0.5 * (x + j as f64).cos());
                s += t * (y[j] - u[j]) + self.c[j * self.n + i] * (y[j].sin() - u[j].sin());
            }
            for j in 0..self.k {
                s += self.e[j * self.n + i] * (p[j] - self.q[j]);
            }
            out[i] = s;
        }
    }
    fn g(&self, a: &[f64], b: &[f64], p: &[f64], out: &mut [f64]) {
        let (ua, ub, m) = (self.u(self.ends.0).0, self.u(self.ends.1).0, self.n + self.k);
        for (i, o) in out.iter_mut().enumerate() {
            *o = 0.0;
            for j in 0..self.n {
                *o += self.ba[j * m + i] * (a[j] - ua[j]) + self.bb[j * m + i] * (b[j] - ub[j]);
            }
            for j in 0..self.k {
                *o += self.d[j * m + i] * (p[j] - self.q[j]);
            }
        }
        out[0] += 0.1 * (a[0] - ua[0]).powi(2);
    }
}

fn random(seed: u64) -> (Data, Vec<f64>, Vec<f64>) {
    let mut r = Rng(seed);
    let (n, k) = (1 + r.below(5), r.below(3));
    let m = n + k;
    let mut many = |len: usize, s: f64| (0..len).map(|_| r.real(-s, s)).collect::<Vec<f64>>();
    let (a, c, e) = (many(n * n, 2.0), many(n * n, 0.5), many(n * k, 1.0));
    let (mut ba, mut bb, mut d, q) = (many(m * n, 0.2), many(m * n, 0.2), many(m * k, 0.2), many(k, 2.0));
    // each condition is mainly about one unknown, so that most problems are well conditioned
    for i in 0..m {
        if i < n {
            if r.below(2) == 0 { ba[i * m + i] += 1.0 } else { bb[i * m + i] += 1.0 }
        } else {
            d[(i - n) * m + i] += 1.0;
        }
    }
    let u = (0..n).map(|_| [r.real(-2.0, 2.0), r.real(0.5, 6.0), r.real(0.0, 6.0), r.real(-1.0, 1.0)]).collect();
    let (l, len) = (r.real(-1.0, 1.0), r.real(0.3, 2.0));
    let ends = if r.below(4) == 0 { (l + len, l) } else { (l, l + len) };
    let start = (0..n).map(|_| r.real(-0.3, 0.3)).collect();
    let shift = (0..k).map(|_| r.real(-0.3, 0.3)).collect();
    (Data { n, k, u, a, c, e, ba, bb, d, q, ends }, start, shift)
}

#[derive(Default)]
struct Tally {
    /// error/rtol and seed
    ratios: Vec<(f64, u64)>,
    est: Vec<f64>,
    nodes: usize,
    lost: Vec<(u64, Status)>,
    others: Vec<u64>,
}

fn run(seeds: impl Iterator<Item = u64>) -> Tally {
    let Tally { mut ratios, mut est, mut nodes, mut lost, mut others } = Tally::default();
    for seed in seeds {
        let (d, start, shift) = random(seed);
        let rtol = [1e-4, 1e-6, 1e-8][seed as usize % 3];
        let mut o = if seed % 2 == 0 { Options { atol: vec![rtol], ..Options::bvp4c(d.n) } } else { Options::solve_bvp() };
        o.rtol = rtol;
        o.max_nodes = 20_000;
        let (x0, x1) = d.ends;
        let guess = Guess::from_fn(linspace(x0, x1, 6), d.n, |x, _, y| {
            for ((y, u), s) in y.iter_mut().zip(d.u(x).0).zip(&start) {
                *y = u + s;
            }
        }, d.q.iter().zip(&shift).map(|(q, s)| q + s).collect()).unwrap();
        let mut c = FnProblem::<()>::new(
            |x, y, p, _, f| { d.f(x, y, p, f); Ok(()) },
            |a, b, p, g| { d.g(a, b, p, g); Ok(()) },
        );
        let s = solve(&mut c, &guess, &o).unwrap();
        if !s.converged() {
            println!("seed {seed} n {} k {} rtol {rtol:e} {:?} newton {} nodes {} residual {:e} max y {:e} p {:?} {:?}", d.n, d.k, s.status, s.newton_converged, s.x().len(), s.max_residual(), s.y().iter().fold(0.0f64, |a, b| a.max(b.abs())), s.p(), s.counters);
            lost.push((seed, s.status));
            continue;
        }
        let (n, y) = (d.n, s.y());
        let mut g = vec![0.0; n + d.k];
        d.g(&y[..n], &y[y.len() - n..], s.p(), &mut g);
        certified(&s, &o, &g, 1.5, |x, y, _, f| d.f(x, y, s.p(), f));
        let mut worst = s.p().iter().zip(&d.q).fold(0.0f64, |w, (p, q)| w.max((p - q).abs() / (1.0 + p.abs())));
        for (x, y) in s.x().iter().zip(y.chunks(n)) {
            for (y, u) in y.iter().zip(d.u(*x).0) {
                worst = worst.max((y - u).abs() / (1.0 + y.abs()));
            }
        }
        let e = estimate_error(&mut c, &s, &o).unwrap().expect("no estimate");
        if worst > 0.01 && worst > 10.0 * e.max_relative {
            // Another solution of the same nonlinear problem? Then it stays where it is at a much smaller tolerance.
            let fine = Options { rtol: 1e-10, atol: vec![1e-10], max_nodes: 100_000, ..o.clone() };
            let t = solve(&mut c, &s.to_guess(), &fine).unwrap();
            assert!(t.converged());
            let moved = s.x().iter().zip(s.y().chunks(n)).fold(0.0f64, |w, (x, y)| t.eval(*x, Outside::Refuse).unwrap().0.iter().zip(y).fold(w, |w, (a, b)| w.max((a - b).abs() / (1.0 + b.abs()))));
            assert!(moved <= 1.1 * e.max_relative + 1e-9, "seed {seed}: moved {moved:e}, estimate {:e}, distance {worst:e}", e.max_relative);
            others.push(seed);
            continue;
        }
        if worst > 1e-11 { est.push(e.max_relative / worst); }
        ratios.push((worst / rtol, seed));
        nodes += s.x().len();
    }
    Tally { ratios, est, nodes, lost, others }
}

#[test]
fn four_hundred_random_problems() {
    // two threads, to save time
    let (mut t, u) = std::thread::scope(|s| {
        let odd = s.spawn(|| run((1..400).step_by(2)));
        (run((0..400).step_by(2)), odd.join().unwrap())
    });
    t.ratios.extend(u.ratios);
    t.est.extend(u.est);
    t.lost.extend(u.lost);
    t.others.extend(u.others);
    let Tally { mut ratios, mut est, nodes, lost, others } = Tally { nodes: t.nodes + u.nodes, ..t };
    ratios.sort_by(|a, b| a.0.total_cmp(&b.0));
    est.sort_by(f64::total_cmp);
    let q = |v: &[f64], t: f64| v[((v.len() - 1) as f64 * t) as usize];
    println!("solved {}, another solution {others:?}, not solved {lost:?}, mean nodes {}", ratios.len(), nodes / ratios.len());
    println!("error/rtol: median {:.1e}, largest {:?}", ratios[ratios.len() / 2].0, &ratios[ratios.len() - 4..]);
    println!("estimate/error: min {:.3} 5% {:.3} median {:.4} 95% {:.3} max {:.3}", est[0], q(&est, 0.05), q(&est, 0.5), q(&est, 0.95), est[est.len() - 1]);
    assert!(ratios.len() >= 390 && others.len() + lost.len() <= 8);
    // the estimate is good where the error is not at rounding level
    assert!(est[0] > 0.8 && est[est.len() - 1] < 1.25);
}
