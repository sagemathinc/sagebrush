//! From one point to its orbit under the octahedron group with inversion, or the rotations of the tetrahedron.

use crate::{Result, Rule};

/// Number of points of an orbit of the kinds 1..6 of the table: Lebedev's a1, a2, a3, b, c, d.
pub fn size(kind: u8) -> usize {
    match kind {
        1 => 6,
        2 => 12,
        3 => 8,
        4 | 5 => 24,
        _ => 48,
    }
}

// Signs in the order of SciPy's table: bit 0, 1, 2 set means that x, y, z is negated.
const S: [u8; 8] = [0, 1, 2, 4, 3, 6, 5, 7];
const S_AAC: [u8; 8] = [0, 1, 2, 4, 3, 5, 6, 7];
const S_ACA: [u8; 8] = [1, 2, 4, 3, 5, 6, 7, 0];
const S_XY: [u8; 4] = [0, 1, 2, 3];
const S_XZ: [u8; 4] = [0, 1, 4, 5];
const S_YZ: [u8; 4] = [0, 2, 4, 6];
const S_XZ_EDGE: [u8; 4] = [0, 4, 1, 5];

fn signed(rule: &mut Rule, p: [f64; 3], signs: &[u8], w: f64) {
    for &s in signs {
        let f = |i: usize| if s >> i & 1 == 1 { 0.0 - p[i] } else { p[i] }; // never -0
        rule.push([f(0), f(1), f(2)], w);
    }
}

/// The orbit of (a, b, c).  Kinds: (1,0,0); (h,h,0); (t,t,t); (a,a,c); (a,b,0); (a,b,c).
pub fn octahedral(rule: &mut Rule, kind: u8, [a, b, c]: [f64; 3], w: f64) {
    match kind {
        1 => {
            signed(rule, [a, 0.0, 0.0], &[0, 1], w);
            signed(rule, [0.0, a, 0.0], &[0, 2], w);
            signed(rule, [0.0, 0.0, a], &[0, 4], w);
        }
        2 => {
            signed(rule, [0.0, a, a], &S_YZ, w);
            signed(rule, [a, 0.0, a], &S_XZ_EDGE, w);
            signed(rule, [a, a, 0.0], &S_XY, w);
        }
        3 => signed(rule, [a, a, a], &S, w),
        4 => {
            signed(rule, [a, a, c], &S_AAC, w);
            signed(rule, [a, c, a], &S_ACA, w);
            signed(rule, [c, a, a], &S_AAC, w);
        }
        5 => {
            signed(rule, [a, b, 0.0], &S_XY, w);
            signed(rule, [b, a, 0.0], &S_XY, w);
            signed(rule, [a, 0.0, b], &S_XZ, w);
            signed(rule, [b, 0.0, a], &S_XZ, w);
            signed(rule, [0.0, a, b], &S_YZ, w);
            signed(rule, [0.0, b, a], &S_YZ, w);
        }
        _ => {
            for p in [[a, b, c], [b, a, c], [c, a, b], [c, b, a], [a, c, b], [b, c, a]] {
                signed(rule, p, &S, w);
            }
        }
    }
}

/// (x, y, z) with an even number of minus signs, and the cyclic exchanges of the axes.
const EVEN: [u8; 4] = [0, 6, 5, 3];
const ODD: [u8; 4] = [7, 1, 2, 4];

pub fn tetrahedral(rule: &mut Rule, [a, b, c]: [f64; 3], w: f64) {
    for p in [[a, b, c], [c, a, b], [b, c, a]] {
        signed(rule, p, &EVEN, w);
    }
}

/// The doubles nearest to: 3^(-1/2); the icosahedron's ((5-5^(1/2))/10)^(1/2) and ((5+5^(1/2))/10)^(1/2);
/// the square roots of the roots of s^3 - s^2 + s/5 - 1/105; and pi, 2 pi/3, pi/3, pi/6 (check/certify.py).
const T3: f64 = 0.5773502691896257;
const ICO: [f64; 2] = [0.5257311121191336, 0.8506508083520399];
const SNUB: [f64; 3] = [0.26663540151670473, 0.42251865376111153, 0.8662468181078206];
const W4: f64 = std::f64::consts::PI;
const W6: f64 = 2.0943951023931957;
const W12: f64 = 1.0471975511965979;
const W24: f64 = 0.5235987755982989;

/// Designs of strength 2, 3, 5 and 7: tetrahedron, octahedron, icosahedron, McLaren's improved snub cube.
pub fn small_design(t: u32) -> Result<Rule> {
    match t {
        0..=2 => {
            let mut r = Rule::with_capacity(2, 4)?;
            signed(&mut r, [T3; 3], &EVEN, W4);
            Ok(r)
        }
        3 => {
            let mut r = Rule::with_capacity(3, 6)?;
            octahedral(&mut r, 1, [1.0, 0.0, 0.0], W6);
            Ok(r)
        }
        4 | 5 => {
            let mut r = Rule::with_capacity(5, 12)?;
            let [a, b] = ICO;
            signed(&mut r, [0.0, a, b], &S_YZ, W12);
            signed(&mut r, [b, 0.0, a], &S_XZ, W12);
            signed(&mut r, [a, b, 0.0], &S_XY, W12);
            Ok(r)
        }
        _ => {
            let mut r = Rule::with_capacity(7, 24)?;
            let [a, b, c] = SNUB;
            tetrahedral(&mut r, [a, b, c], W24);
            for p in [[b, a, c], [c, b, a], [a, c, b]] {
                signed(&mut r, p, &ODD, W24);
            }
            Ok(r)
        }
    }
}
