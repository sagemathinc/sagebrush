//! The crate's functions as the tests call them: with a `stop` that never says so. tests/stops.rs has those that do.
#![allow(dead_code, unused_imports)]
pub use spf_legendre::{Branch, Error, Harmonic, Norm, Table, C, N_MAX};

macro_rules! never_stopped {
    ($($name:ident($($arg:ident: $kind:ty),*) -> $result:ty;)*) => {
        $(pub fn $name($($arg: $kind),*) -> Result<$result, Error> {
            spf_legendre::$name($($arg,)* &mut || false)
        })*
    };
}
never_stopped! {
    p(branch: Branch, n: i64, m: i64, x: f64, norm: Norm) -> [f64; 3];
    p_all(branch: Branch, n: i64, m: i64, x: f64, norm: Norm) -> Table<[f64; 3]>;
    legendre(n: i64, x: f64, norm: Norm) -> Vec<f64>;
    assoc_legendre_p(n: i64, m: i64, x: f64, cut3: bool, norm: bool) -> [f64; 3];
    assoc_legendre_p_all(n: i64, m: i64, x: f64, cut3: bool, norm: bool) -> Table<[f64; 3]>;
    lpmv(m: f64, v: f64, x: f64) -> f64;
    q(branch: Branch, n: i64, m: i64, x: f64) -> [f64; 3];
    q_all(branch: Branch, m: i64, n: i64, x: f64) -> Vec<[f64; 3]>;
    sph_legendre_p(n: i64, m: i64, theta: f64) -> [f64; 3];
    sph_legendre_p_all(n: i64, m: i64, theta: f64) -> Table<[f64; 3]>;
    sph_harm_y(n: i64, m: i64, theta: f64, phi: f64) -> Harmonic;
    sph_harm_y_all(n: i64, m: i64, theta: f64, phi: f64) -> Table<Harmonic>;
}
