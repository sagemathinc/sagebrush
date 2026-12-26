//! `Problem::stop`: what it is asked for and what it ends.
use nu_ode_dde::*;

fn cancelled(r: Result<Solution, Error<()>>) -> bool {
    r == Err(Error::Cancelled)
}

#[test]
fn a_request_stops_the_run() {
    use std::cell::Cell;
    let asked = Cell::new(false);
    let stop = || asked.get();
    let mut f = |t: f64, _: &[f64], _: &[f64], d: &mut [f64]| -> Result<(), ()> {
        if t > 0.5 {
            asked.set(true);
        }
        d[0] = 1.0;
        Ok(())
    };
    let mut p = Problem::new(1, &[1.0], History::Constant(&[1.0]), 0.0, 1.0);
    let mut s = stop;
    p.stop = Some(&mut s);
    assert!(cancelled(solve(Rhs::Lagged(&mut f), p, &Options::default())));

    // in the search for an event: g isn't called again after the request (it comes from the first halving)
    asked.set(false);
    let (mut calls, mut inside) = (0, 0);
    let mut f = |_: f64, _: &[f64], _: &[f64], d: &mut [f64]| -> Result<(), ()> { d[0] = 1.0; Ok(()) };
    let mut g = |t: f64, _: &[f64], _: &[f64], v: &mut [f64]| -> Result<(), ()> {
        calls += 1;
        // (at 0, at the end of the only step, then inside it)
        if t > 0.0 && t < 1.0 {
            asked.set(true);
            inside += 1;
        }
        v[0] = t - 0.3;
        Ok(())
    };
    let mut p = Problem::new(1, &[], History::Constant(&[1.0]), 0.0, 1.0);
    p.events = Some(Events { g: Rhs::Lagged(&mut g), terminal: &[false], direction: &[0] });
    let mut s = stop;
    p.stop = Some(&mut s);
    let one = Options { max_step: Some(1.0), initial_step: Some(1.0), ..Options::default() };
    assert!(cancelled(solve(Rhs::Lagged(&mut f), p, &one)) && (calls, inside) == (3, 1), "{calls} {inside}");

    // while the breaks are computed: that is after phi(t0) and before the first call of f
    asked.set(false);
    let mut calls = 0;
    let mut f = |_: f64, _: &[f64], _: &[f64], d: &mut [f64]| -> Result<(), ()> { calls += 1; d[0] = 1.0; Ok(()) };
    let mut phi = |_: f64, y: &mut [f64]| -> Result<(), ()> { asked.set(true); y[0] = 1.0; Ok(()) };
    let mut p = Problem::new(1, &[0.5], History::Function(&mut phi), 0.0, 1.0);
    let mut s = stop;
    p.stop = Some(&mut s);
    assert!(cancelled(solve(Rhs::Lagged(&mut f), p, &one)) && calls == 0, "{calls}");
}

/// Many breaks: `stop` is asked while they are sorted and merged too, and every request is heard.
#[test]
fn many_breaks_can_be_stopped_anywhere() {
    let lags: Vec<f64> = (0..70).map(|i| 0.01 + (i as f64 + 2.0).sqrt().fract() / 7.0).collect();
    let run = |after: usize| {
        let mut asked = 0;
        let mut f = |_: f64, _: &[f64], _: &[f64], d: &mut [f64]| -> Result<(), ()> { d[0] = 1.0; Ok(()) };
        let mut stop = || { asked += 1; asked > after };
        let mut p = Problem::new(1, &lags, History::Constant(&[1.0]), 0.0, 1.0);
        p.stop = Some(&mut stop);
        let r = solve(Rhs::Lagged(&mut f), p, &Options { max_steps: 0, y0: Some(vec![0.0]), ..Options::default() });
        (r.map(|s| s.status), asked)
    };
    let (r, all) = run(usize::MAX);
    assert!(r == Ok(Status::MaxSteps) && all > 2100, "{r:?} {all}");
    for after in [0, 1, 75, 1500, all - 2, all - 1] {
        assert_eq!(run(after), (Err(Error::Cancelled), after + 1));
    }
}
