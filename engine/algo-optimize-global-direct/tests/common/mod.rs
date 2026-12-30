//! The nine test functions of Jones, Perttunen and Stuckman (1993), table 1,
//! as double code and as tapes.  Constants: Jamil and Yang 2013, functions
//! 22, 30, 58, 62, 63, 130-133 (PROVENANCE.md).
#![allow(dead_code)]
use nu_opt_global_direct::*;

pub const H3A: [[f64; 3]; 4] = [[3.0, 10.0, 30.0], [0.1, 10.0, 35.0], [3.0, 10.0, 30.0], [0.1, 10.0, 35.0]];
pub const H3P: [[f64; 3]; 4] =
    [[0.3689, 0.1170, 0.2673], [0.4699, 0.4387, 0.7470], [0.1091, 0.8732, 0.5547], [0.03815, 0.5743, 0.8828]];
pub const HC: [f64; 4] = [1.0, 1.2, 3.0, 3.2];
pub const H6A: [[f64; 6]; 4] = [
    [10.0, 3.0, 17.0, 3.5, 1.7, 8.0],
    [0.05, 10.0, 17.0, 0.1, 8.0, 14.0],
    [3.0, 3.5, 1.7, 10.0, 17.0, 8.0],
    [17.0, 8.0, 0.05, 10.0, 0.1, 14.0],
];
pub const H6P: [[f64; 6]; 4] = [
    [0.1312, 0.1696, 0.5569, 0.0124, 0.8283, 0.5886],
    [0.2329, 0.4135, 0.8307, 0.3736, 0.1004, 0.9991],
    [0.2348, 0.1451, 0.3522, 0.2883, 0.3047, 0.6650],
    [0.4047, 0.8828, 0.8732, 0.5743, 0.1091, 0.0381],
];
pub const SA: [[f64; 4]; 10] = [
    [4.0; 4],
    [1.0; 4],
    [8.0; 4],
    [6.0; 4],
    [3.0, 7.0, 3.0, 7.0],
    [2.0, 9.0, 2.0, 9.0],
    [5.0, 5.0, 3.0, 3.0],
    [8.0, 1.0, 8.0, 1.0],
    [6.0, 2.0, 6.0, 2.0],
    [7.0, 3.6, 7.0, 3.6],
];
pub const SC: [f64; 10] = [0.1, 0.2, 0.2, 0.4, 0.4, 0.6, 0.3, 0.7, 0.5, 0.5];

pub fn branin(x: &[f64]) -> f64 {
    let pi = std::f64::consts::PI;
    let t = x[1] - 5.1 / (4.0 * pi * pi) * x[0] * x[0] + 5.0 / pi * x[0] - 6.0;
    t * t + 10.0 * (1.0 - 1.0 / (8.0 * pi)) * x[0].cos() + 10.0
}
pub fn camel(x: &[f64]) -> f64 {
    let (a, b) = (x[0] * x[0], x[1] * x[1]);
    (4.0 - 2.1 * a + a * a / 3.0) * a + x[0] * x[1] + (4.0 * b - 4.0) * b
}
pub fn goldstein(x: &[f64]) -> f64 {
    let (a, b) = (x[0], x[1]);
    (1.0 + (a + b + 1.0).powi(2) * (19.0 - 14.0 * a + 3.0 * a * a - 14.0 * b + 6.0 * a * b + 3.0 * b * b))
        * (30.0 + (2.0 * a - 3.0 * b).powi(2) * (18.0 - 32.0 * a + 12.0 * a * a + 48.0 * b - 36.0 * a * b + 27.0 * b * b))
}
pub fn hartman3(x: &[f64]) -> f64 {
    -(0..4).map(|i| HC[i] * (-(0..3).map(|j| H3A[i][j] * (x[j] - H3P[i][j]).powi(2)).sum::<f64>()).exp()).sum::<f64>()
}
pub fn hartman6(x: &[f64]) -> f64 {
    -(0..4).map(|i| HC[i] * (-(0..6).map(|j| H6A[i][j] * (x[j] - H6P[i][j]).powi(2)).sum::<f64>()).exp()).sum::<f64>()
}
pub fn shekel(m: usize, x: &[f64]) -> f64 {
    -(0..m).map(|i| 1.0 / ((0..4).map(|j| (x[j] - SA[i][j]).powi(2)).sum::<f64>() + SC[i])).sum::<f64>()
}
pub fn shubert(x: &[f64]) -> f64 {
    x.iter().map(|&t| (1..=5).map(|i| i as f64 * ((i as f64 + 1.0) * t + i as f64).cos()).sum::<f64>()).product()
}

pub struct Problem {
    pub name: &'static str,
    pub f: fn(&[f64]) -> f64,
    pub lo: Vec<f64>,
    pub hi: Vec<f64>,
    /// The global minimum (check/check.py, 40 digits, rounded).
    pub min: f64,
    /// Jones et al., table 2: evaluations to 1 and to 0.01 percent error.
    pub jones: [usize; 2],
}
pub fn problems() -> Vec<Problem> {
    let p = |name, f, lo: &[f64], hi: &[f64], min, jones| Problem { name, f, lo: lo.to_vec(), hi: hi.to_vec(), min, jones };
    vec![
        p("S5", |x| shekel(5, x), &[0.0; 4], &[10.0; 4], -10.153199679058227, [103, 155]),
        p("S7", |x| shekel(7, x), &[0.0; 4], &[10.0; 4], -10.402940566818662, [97, 145]),
        p("S10", |x| shekel(10, x), &[0.0; 4], &[10.0; 4], -10.536409816692043, [97, 145]),
        p("H3", hartman3, &[0.0; 3], &[1.0; 3], -3.8627821478207553, [83, 199]),
        p("H6", hartman6, &[0.0; 6], &[1.0; 6], -3.322368011415515, [213, 571]),
        p("GP", goldstein, &[-2.0; 2], &[2.0; 2], 3.0, [101, 191]),
        p("BR", branin, &[-5.0, 0.0], &[10.0, 15.0], 0.39788735772973816, [63, 195]),
        p("C6", camel, &[-3.0, -2.0], &[3.0, 2.0], -1.0316284534898774, [113, 285]),
        p("SHU", shubert, &[-10.0; 2], &[10.0; 2], -186.73090883102383, [2883, 2967]),
    ]
}

fn sum(t: &mut Tape, v: &[Node]) -> Node {
    let mut s = v[0];
    for &a in &v[1..] {
        s = t.add(s, a);
    }
    s
}
pub fn branin_tape() -> Tape {
    let mut t = Tape::new(2);
    let (x, y) = (t.var(0), t.var(1));
    let pi = t.enclosed(Iv::pi());
    let pi2 = t.powi(pi, 2);
    let four = t.constant(4.0);
    let c = t.decimal("5.1");
    let d = t.mul(four, pi2);
    let b = t.div(c, d);
    let five = t.constant(5.0);
    let e = t.div(five, pi);
    let x2 = t.powi(x, 2);
    let u = t.mul(b, x2);
    let w = t.mul(e, x);
    let s = t.sub(y, u);
    let s = t.add(s, w);
    let six = t.constant(6.0);
    let s = t.sub(s, six);
    let s = t.powi(s, 2);
    let eight = t.constant(8.0);
    let q = t.mul(eight, pi);
    let one = t.constant(1.0);
    let q = t.div(one, q);
    let q = t.sub(one, q);
    let ten = t.constant(10.0);
    let q = t.mul(ten, q);
    let co = t.cos(x);
    let q = t.mul(q, co);
    let r = t.add(s, q);
    let r = t.add(r, ten);
    t.finish(r);
    t
}
pub fn camel_tape() -> Tape {
    let mut t = Tape::new(2);
    let (x, y) = (t.var(0), t.var(1));
    let (x2, x4, x6) = (t.powi(x, 2), t.powi(x, 4), t.powi(x, 6));
    let (y2, y4) = (t.powi(y, 2), t.powi(y, 4));
    let four = t.constant(4.0);
    let c = t.decimal("2.1");
    let three = t.constant(3.0);
    let a = t.mul(four, x2);
    let b = t.mul(c, x4);
    let d = t.div(x6, three);
    let xy = t.mul(x, y);
    let e = t.mul(four, y4);
    let g = t.mul(four, y2);
    let s = t.sub(a, b);
    let s = t.add(s, d);
    let s = t.add(s, xy);
    let s = t.add(s, e);
    let s = t.sub(s, g);
    t.finish(s);
    t
}
fn hartman_tape<const N: usize>(a: &[[f64; N]; 4], p: &[[f64; N]; 4]) -> Tape {
    let mut t = Tape::new(N);
    let mut terms = Vec::new();
    for i in 0..4 {
        let mut q = Vec::new();
        for j in 0..N {
            let x = t.var(j);
            let c = t.decimal(&format!("{}", p[i][j]));
            let d = t.sub(x, c);
            let d = t.powi(d, 2);
            let w = t.decimal(&format!("{}", a[i][j]));
            q.push(t.mul(w, d));
        }
        let s = sum(&mut t, &q);
        let s = t.neg(s);
        let e = t.exp(s);
        let c = t.decimal(&format!("{}", HC[i]));
        terms.push(t.mul(c, e));
    }
    let s = sum(&mut t, &terms);
    let s = t.neg(s);
    t.finish(s);
    t
}
pub fn shekel_tape(m: usize) -> Tape {
    let mut t = Tape::new(4);
    let mut terms = Vec::new();
    for i in 0..m {
        let mut q = vec![t.decimal(&format!("{}", SC[i]))];
        for j in 0..4 {
            let x = t.var(j);
            let c = t.decimal(&format!("{}", SA[i][j]));
            let d = t.sub(x, c);
            q.push(t.powi(d, 2));
        }
        let s = sum(&mut t, &q);
        let one = t.constant(1.0);
        terms.push(t.div(one, s));
    }
    let s = sum(&mut t, &terms);
    let s = t.neg(s);
    t.finish(s);
    t
}
pub fn goldstein_tape() -> Tape {
    // sums of monomials c x^i y^j for the two quadratic forms
    let mut t = Tape::new(2);
    let (x, y) = (t.var(0), t.var(1));
    let quad = |t: &mut Tape, c: [f64; 6]| {
        let (x2, y2, xy) = (t.powi(x, 2), t.powi(y, 2), t.mul(x, y));
        let mut s = t.constant(c[0]);
        for (k, m) in [(1, x), (2, x2), (3, y), (4, xy), (5, y2)] {
            let c = t.constant(c[k]);
            let u = t.mul(c, m);
            s = t.add(s, u);
        }
        s
    };
    let q1 = quad(&mut t, [19.0, -14.0, 3.0, -14.0, 6.0, 3.0]);
    let q2 = quad(&mut t, [18.0, -32.0, 12.0, 48.0, -36.0, 27.0]);
    let l1 = quad(&mut t, [1.0, 1.0, 0.0, 1.0, 0.0, 0.0]);
    let l2 = quad(&mut t, [0.0, 2.0, 0.0, -3.0, 0.0, 0.0]);
    let (l1, l2) = (t.powi(l1, 2), t.powi(l2, 2));
    let (a, b) = (t.mul(l1, q1), t.mul(l2, q2));
    let (one, thirty) = (t.constant(1.0), t.constant(30.0));
    let (a, b) = (t.add(one, a), t.add(thirty, b));
    let r = t.mul(a, b);
    t.finish(r);
    t
}
pub fn shubert_tape() -> Tape {
    let mut t = Tape::new(2);
    let mut f = Vec::new();
    for v in 0..2 {
        let x = t.var(v);
        let mut q = Vec::new();
        for i in 1..=5 {
            let (a, b) = (t.constant(i as f64 + 1.0), t.constant(i as f64));
            let s = t.mul(a, x);
            let s = t.add(s, b);
            let s = t.cos(s);
            q.push(t.mul(b, s));
        }
        f.push(sum(&mut t, &q));
    }
    let r = t.mul(f[0], f[1]);
    t.finish(r);
    t
}
pub fn tape_of(name: &str) -> Tape {
    match name {
        "S5" => shekel_tape(5),
        "S7" => shekel_tape(7),
        "S10" => shekel_tape(10),
        "H3" => hartman_tape(&H3A, &H3P),
        "H6" => hartman_tape(&H6A, &H6P),
        "GP" => goldstein_tape(),
        "BR" => branin_tape(),
        "C6" => camel_tape(),
        _ => shubert_tape(),
    }
}
pub fn never() -> impl FnMut() -> bool {
    || false
}
