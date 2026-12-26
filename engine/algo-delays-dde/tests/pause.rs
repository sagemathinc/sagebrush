//! A run that pauses and goes on is the run that didn't pause, bit for bit, also through `into_parts`.
use nu_ode_dde::*;

struct Case {
    n: usize,
    lags: Vec<f64>,
    y0: Option<Vec<f64>>,
    jumps: Vec<Break>,
    terminal: Vec<bool>,
    direction: Vec<i8>,
    norm: Norm,
    prior: Option<Solution>,
    t: [f64; 2],
}

/// The run in pieces of `pause` numbers, the number of its parts, and what f and g were called with.
fn run(c: &Case, pause: usize, parts: bool) -> (Solution, usize, Vec<f64>) {
    let calls = std::cell::RefCell::new(Vec::new());
    let o = Options { rtol: 1e-4, y0: c.y0.clone(), jumps: c.jumps.clone(), norm: c.norm, pause, ..Options::default() };
    let (mut prior, mut count) = (c.prior.clone(), 0);
    loop {
        let n = c.n;
        let mut f = |t: f64, y: &[f64], z: &[f64], d: &mut [f64]| -> Result<(), ()> {
            calls.borrow_mut().push(t);
            for i in 0..n {
                d[i] = y[(i + 1) % n] - 2.0 * y[i] + (t * (i + 1) as f64).sin() - z.chunks(n).map(|z| 0.7 * z[i]).sum::<f64>();
            }
            Ok(())
        };
        let mut g = |t: f64, y: &[f64], _: &[f64], v: &mut [f64]| -> Result<(), ()> {
            calls.borrow_mut().push(-t);
            v.iter_mut().enumerate().for_each(|(j, v)| *v = if j == 0 { y[0] - 0.1 } else { ((j + 3) as f64 * t).sin() });
            Ok(())
        };
        let mut phi = |t: f64, y: &mut [f64]| -> Result<(), ()> { y.iter_mut().enumerate().for_each(|(i, y)| *y = (t + i as f64).cos()); Ok(()) };
        let mut p = Problem::new(n, &c.lags, History::Function(&mut phi), c.t[0], c.t[1]);
        p.events = Some(Events { g: Rhs::Lagged(&mut g), terminal: &c.terminal, direction: &c.direction });
        p.prior = prior.take();
        let s = solve(Rhs::Lagged(&mut f), p, &o).unwrap();
        count += 1;
        if s.status != Status::Paused {
            return (s, count, calls.into_inner());
        }
        prior = Some(if parts { Solution::from_parts(n, c.terminal.len(), s.clone().into_parts()).unwrap() } else { s.clone() });
        assert_eq!(prior.as_ref(), Some(&s));
    }
}

#[test]
fn the_same_bits() {
    let mut most = 0;
    for k in 0..60usize {
        let n = 1 + k % 3;
        let ng = k % 4;
        let mut c = Case {
            n,
            lags: [0.13, 1.0, 0.5, 0.0301][..k % 5].to_vec(),
            y0: (k % 7 == 0).then(|| vec![0.3; n]),
            jumps: if k % 4 == 1 { vec![Break { t: 0.77, order: 1 }, Break { t: 0.0, order: 0 }] } else { vec![] },
            terminal: (0..ng).map(|j| j == 2 && k % 8 == 3 && k % 5 != 2).collect(),
            direction: (0..ng).map(|j| [0, 1, -1][(j + k) % 3]).collect(),
            norm: [Norm::Max, Norm::Rms][k % 2],
            prior: None,
            t: [0.0, 3.0],
        };
        if k % 5 == 2 {
            c.prior = Some(run(&c, usize::MAX, false).0);
            c.t = [1.1, 4.0];
        }
        let whole = run(&c, usize::MAX, false);
        for pause in [1, 30, 200, 3000] {
            for parts in [false, true] {
                let got = run(&c, pause, parts);
                assert!(got.0 == whole.0 && got.2 == whole.2, "{k} {pause} {parts}");
                most = most.max(got.1);
            }
        }
        let end = Solution::from_parts(n, ng, whole.0.clone().into_parts()).unwrap();
        assert!(end.mesh() == whole.0.mesh() && end.breaks() == whole.0.breaks() && end.events == whole.0.events);
    }
    assert!(most > 50, "{most}");
}

#[test]
fn parts_that_dont_fit_are_refused() {
    let c = Case { n: 2, lags: vec![1.0], y0: None, jumps: vec![], terminal: vec![false], direction: vec![0], norm: Norm::Max, prior: None, t: [0.0, 2.0] };
    let good = || run(&c, usize::MAX, false).0.into_parts();
    assert!(Solution::from_parts(2, 1, good()).is_some());
    let bad: [fn(&mut Parts); 6] = [|p| { p.t.pop(); }, |p| { p.d.pop(); }, |p| p.events.push(1.0), |p| p.breaks.push(1.0), |p| p.tail.push(1.0), |p| p.rest.push(1.0)];
    for spoil in bad {
        let mut p = good();
        spoil(&mut p);
        assert!(Solution::from_parts(2, 1, p).is_none());
    }
    assert!(Solution::from_parts(3, 1, good()).is_none());
}
