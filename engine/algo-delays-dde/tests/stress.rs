//! Random awkward arguments for `solve`, which packcheck's fuzz can't build: no panic, no hang, and what comes back is
//! consistent. The user's functions return NaN, infinities, huge numbers and errors now and then.
use nu_ode_dde::*;

struct Rng(u64);
impl Rng {
    fn n(&mut self, k: u64) -> u64 {
        self.0 = self.0.wrapping_mul(6364136223846793005).wrapping_add(1442695040888963407);
        (self.0 >> 33) % k
    }
    fn mild(&mut self) -> f64 {
        self.n(4001) as f64 / 1000.0 - 2.0
    }
    fn wild(&mut self) -> f64 {
        const V: [f64; 14] = [0.0, -0.0, f64::NAN, f64::INFINITY, f64::NEG_INFINITY, 1e300, -1e300, 5e-324, 1e-300, 1.0, 0.1, f64::MAX, 1e-16, 1e16];
        if self.n(6) > 0 { self.mild() } else { V[self.n(14) as usize] }
    }
    fn some(&mut self, k: u64, f: impl Fn(&mut Rng) -> f64) -> Vec<f64> {
        (0..k).map(|_| f(self)).collect()
    }
}

#[test]
fn awkward_problems() {
    run(12_000);
}

/// `cargo test --release -- --ignored`
#[test]
#[ignore = "longer; the first 12000 of these run every time"]
fn many_awkward_problems() {
    run(60_000);
}

fn run(cases: u64) {
    let mut g = Rng(1);
    let mut seen = [0usize; 12];
    for case in 0..cases {
        let n = 1 + g.n(3) as usize;
        let tame = g.n(3) > 0;
        let pick = |g: &mut Rng| if tame { g.mild() } else { g.wild() };
        let m = g.n(4);
        let lags: Vec<f64> = g.some(m, |g| if g.n(12) == 0 { g.wild() } else { g.mild().abs() + 1e-3 });
        let y = g.some(n as u64, pick);
        let t0 = pick(&mut g);
        let tf = if g.n(10) == 0 { pick(&mut g) } else { t0 + g.mild().abs() + 0.01 };
        let k = g.n(4);
        let jumps = g.some(k, pick).into_iter().map(|t| Break { t, order: (t.to_bits() % 5) as u8 }).collect();
        let o = Options {
            rtol: [1e-3, 1e-6, 0.0, 1e-300, 1e300][g.n(5) as usize],
            atol: vec![[1e-6, 1e-3, 0.0, 1e-300, 1e300][g.n(5) as usize]],
            norm: [Norm::Max, Norm::Two, Norm::Rms][g.n(3) as usize],
            max_step: (g.n(3) == 0).then(|| pick(&mut g).abs()),
            initial_step: (g.n(3) == 0).then(|| pick(&mut g).abs()),
            y0: (g.n(3) == 0).then(|| g.some(n as u64, pick)),
            jumps,
            max_steps: 200,
            max_breaks: 300,
            max_stored: if g.n(10) == 0 { 100 } else { 100_000 },
            pause: usize::MAX,
        };
        let mut h = Rng(case);
        let bad = g.n(2) == 0;
        let shape = g.n(4);
        let mut f = |t: f64, y: &[f64], past: &mut Past<'_, u8>, d: &mut [f64]| -> Result<(), u8> {
            let mut z = vec![0.0; 1 + h.n(4) as usize];
            past.value(t - 0.3 * h.n(8) as f64, &mut z);
            for (i, d) in d.iter_mut().enumerate() {
                *d = match shape { 0 => -z[0], 1 => y[i] * y[i], 2 => t.sin() - y[i], _ => 100.0 * (z[0] - y[i]) };
            }
            if bad && h.n(60) == 0 { d[0] = h.wild() }
            if bad && h.n(400) == 0 { Err(7) } else { Ok(()) }
        };
        let mut e = |t: f64, y: &[f64], z: &[f64], v: &mut [f64]| -> Result<(), u8> {
            v[0] = y[0] - 0.1;
            v[1] = z.first().map_or((9.0 * t).sin(), |z| z - y[0]);
            Ok(())
        };
        let mut phi = |t: f64, out: &mut [f64]| -> Result<(), u8> { out.fill(if bad { 1.0 / t } else { t }); Ok(()) };
        let history = |phi| if case % 2 == 0 { History::Constant(&y) } else { History::Function(phi) };
        let mut p = Problem::new(n, &lags, history(&mut phi), t0, tf);
        let (terminal, direction) = ([case % 3 == 0, false], [0, case as i8 % 2]);
        if case % 5 < 3 {
            p.events = Some(Events { g: Rhs::Lagged(&mut e), terminal: &terminal, direction: &direction });
        }
        let r = solve(Rhs::Past(&mut f), p, &o);
        let kind = match &r {
            Ok(s) => s.status as usize,
            Err(Error::Input(_)) => 8,
            Err(Error::User(7)) => 9,
            Err(Error::TooManyBreaks) => 10,
            Err(e) => panic!("{case}: {e:?}"),
        };
        seen[kind] += 1;
        let Ok(s) = r else { continue };
        let q = s.mesh();
        assert!(q.t[0] == t0 && q.t.windows(2).all(|w| w[0] < w[1]) && *q.t.last().unwrap() == s.end(), "{case}");
        assert!(q.y.iter().chain(if s.step_count() > 0 { &q.yp[..] } else { &[] }).all(|v| v.is_finite()), "{case}: {:?}", s.status);
        assert!(s.end() <= tf && (s.status != Status::Done || s.end() == tf), "{case}");
        assert!(s.events.iter().all(|e| e.t >= t0 && e.t <= s.end()) && s.events.windows(2).all(|w| w[0].t <= w[1].t), "{case}: events");
        assert!(s.stats.steps + s.stats.rejected + s.stats.failed <= 200, "{case}");
        let kept = s.step_count() * (4 * n + 3) + s.events.len() * (n + 2);
        assert!(kept <= o.max_stored, "{case}: {kept} numbers");
        // SPEC.md, Cost: 3 calls for each sweep of each attempt, 1 at each point where y' may jump, 1 for the first step
        let c = s.stats.f_calls - 3 * (s.stats.steps + s.stats.rejected + s.stats.failed + s.stats.sweeps);
        // (an attempt given up for the memory or an event function's NaN is not counted)
        let extra = if matches!(s.status, Status::MemoryLimit | Status::NonFiniteEvent) { 3 } else { 0 };
        assert!((1..=s.breaks().len() + 1 + extra).contains(&c), "{case}: {c} {:?}", s.status);
        for b in s.breaks().iter().filter(|b| b.t >= t0) {
            assert!(q.t.contains(&b.t), "{case}: a break is not a mesh point");
        }
        // continue it, from its end or its middle
        let mut again = Problem::new(n, &lags, History::Constant(&y), t0 + (s.end() - t0) * [0.5, 1.0][case as usize % 2], tf);
        if again.t0 >= again.tf || again.t0 > s.end() { continue }
        let from = again.t0;
        again.prior = Some(s);
        if let Ok(s) = solve(Rhs::Past(&mut f), again, &Options { max_steps: 50, y0: None, ..o.clone() }) {
            let q = s.mesh();
            assert!(s.start() == t0 && s.end() >= from && q.t.windows(2).all(|w| w[0] < w[1]), "{case}: continued");
        }
    }
    println!("Done, TerminalEvent, Stopped, MaxSteps, StepTooSmall, NonFinite, NonFiniteEvent, MemoryLimit, Input, User, TooManyBreaks: {seen:?}");
    assert!([0, 1, 3, 4, 5, 7, 8, 9].iter().all(|&k| seen[k] > 20), "{seen:?}");
}
