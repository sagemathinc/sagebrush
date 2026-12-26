//! Ctrl-C, in a process of its own: the request is global.
use ode_rosenbrock::*;

#[test]
fn stops_at_the_next_value_of_f() {
    let mut calls = 0;
    let r = sagebrush_interrupt::catch(|| {
        solve(&mut Fun(|_, y: &[f64], o: &mut [f64]| {
            calls += 1;
            if calls == 100 {
                sagebrush_interrupt::request();
            }
            o[0] = -y[0];
        }), Method::Ros3p, 0.0, 1.0, &[1.0], &Options { rtol: 1e-10, ..Options::default() })
    });
    sagebrush_interrupt::clear();
    assert!(r.is_err());
    assert_eq!(calls, 100);
}
