//! The 27 NIST problems from both starts; certified values from www.itl.nist.gov/div898/strd/nls.
mod common;
use common::digits;
use curve_fit::*;

fn all(exact: bool, params: f64, sd: f64) {
    for s in &common::ALL {
        let m = common::model(s.name, exact);
        let (x, y) = common::data(s);
        for (i, b0) in s.start.iter().enumerate() {
            let f = Problem::new(&*m, Data { x: &x, k: s.k, y: &y, sy: None }).fit(b0).unwrap();
            let who = format!("{} from start {}", s.name, i + 1);
            assert_eq!(f.status, Status::Converged, "{who}");
            assert_eq!((f.rank, f.dof), (s.params.len(), y.len() - s.params.len()));
            for (a, b) in f.params.iter().zip(s.params) {
                assert!(digits(*a, *b) > params, "{who}: {a} {b}");
            }
            // Lanczos1: the certified sum of squares, 1.4e-25, is that of the rounding of y to 14 digits
            if s.name != "Lanczos1" {
                assert!(digits(f.rss, s.rss) > 9.0 && digits(f.s.unwrap(), s.rsd) > 9.0, "{who}");
                for (a, b) in f.std_errors.unwrap().iter().zip(s.sd) {
                    assert!(digits(*a, *b) > sd, "{who}: {a} {b}");
                }
            }
        }
    }
}

#[test]
fn with_derivatives() {
    all(true, 9.0, 9.0);
}

#[test]
fn with_differences() {
    all(false, 7.0, 6.5);
}
