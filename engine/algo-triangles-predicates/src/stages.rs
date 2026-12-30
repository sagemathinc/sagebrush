//! The stages of the `f64` predicates, one by one, for tests and for counting.  Ordinary callers want the
//! functions of the crate root.  A stage answers `None` when it does not apply to the input:
//!
//! - `filter_*`: floating-point value with an error bound (stage A);
//! - `translated_*`: expansions, inside the exponent window, when every coordinate difference is exact (stage B);
//! - `expansion_*`: expansions in the original coordinates, inside the exponent window (stage C);
//! - `integer_*`: exact dyadic integers, every finite input (stage D).

use crate::float::{self, Coords, Window};
use crate::{expansion as ex, filter};

macro_rules! stage_fns {
    ($d:literal, $w:ident, $filter:ident $translated:ident $expansion:ident $integer:ident $f:ident, $($p:ident)*) => {
        pub fn $filter($($p: &[f64; $d]),*) -> Option<i8> {
            filter::$f($($p),*)
        }
        pub fn $translated($($p: &[f64; $d]),*) -> Option<i8> {
            let p = [$(*$p),*];
            if !p.inside(&Window::$w) {
                return None;
            }
            float::exact_diffs(&p).and_then(|r| ex::translated::$f(&r))
        }
        pub fn $expansion($($p: &[f64; $d]),*) -> Option<i8> {
            let p = [$(*$p),*];
            p.inside(&Window::$w).then(|| ex::original::$f(&p)).flatten()
        }
        pub fn $integer($($p: &[f64; $d]),*) -> Option<i8> {
            let p = [$(*$p),*];
            p.finite().then(|| float::integer::$f(&p))
        }
    };
}

stage_fns!(2, ORIENT2D, filter_orient2d translated_orient2d expansion_orient2d integer_orient2d orient2d, a b c);
stage_fns!(3, ORIENT3D, filter_orient3d translated_orient3d expansion_orient3d integer_orient3d orient3d, a b c d);
stage_fns!(2, INCIRCLE, filter_incircle translated_incircle expansion_incircle integer_incircle incircle, a b c d);
stage_fns!(3, INSPHERE, filter_insphere translated_insphere expansion_insphere integer_insphere insphere, a b c d e);
