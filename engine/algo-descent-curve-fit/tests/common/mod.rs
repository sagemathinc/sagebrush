#![allow(dead_code, clippy::all)]
//! The NIST problems as models, with exact derivatives by forward differentiation.
pub mod cases;
pub mod strd_data;
use curve_fit::{Model, PointModel};
use std::ops::{Add, Div, Mul, Neg, Sub};
pub use strd_data::{Strd, ALL};

/// A number with its gradient in up to 11 parameters.
#[derive(Clone, Copy, Debug)]
pub struct Dual {
    pub v: f64,
    pub d: [f64; 11],
}
impl Dual {
    pub fn c(v: f64) -> Dual {
        Dual { v, d: [0.0; 11] }
    }
    pub fn var(v: f64, i: usize) -> Dual {
        let mut d = Dual::c(v);
        d.d[i] = 1.0;
        d
    }
    fn map(self, v: f64, s: f64) -> Dual {
        Dual { v, d: self.d.map(|x| x * s) }
    }
    pub fn exp(self) -> Dual {
        self.map(self.v.exp(), self.v.exp())
    }
    pub fn cos(self) -> Dual {
        self.map(self.v.cos(), -self.v.sin())
    }
    pub fn sin(self) -> Dual {
        self.map(self.v.sin(), self.v.cos())
    }
    pub fn atan(self) -> Dual {
        self.map(self.v.atan(), 1.0 / (1.0 + self.v * self.v))
    }
    pub fn ln(self) -> Dual {
        self.map(self.v.ln(), 1.0 / self.v)
    }
    pub fn pow(self, e: Dual) -> Dual {
        (self.ln() * e).exp()
    }
}
impl Add for Dual {
    type Output = Dual;
    fn add(mut self, o: Dual) -> Dual {
        self.v += o.v;
        for i in 0..11 {
            self.d[i] += o.d[i];
        }
        self
    }
}
impl Neg for Dual {
    type Output = Dual;
    fn neg(self) -> Dual {
        self.map(-self.v, -1.0)
    }
}
impl Sub for Dual {
    type Output = Dual;
    fn sub(self, o: Dual) -> Dual {
        self + -o
    }
}
impl Mul for Dual {
    type Output = Dual;
    fn mul(self, o: Dual) -> Dual {
        let mut r = Dual::c(self.v * o.v);
        for i in 0..11 {
            r.d[i] = self.d[i] * o.v + self.v * o.d[i];
        }
        r
    }
}
impl Div for Dual {
    type Output = Dual;
    fn div(self, o: Dual) -> Dual {
        let mut r = Dual::c(self.v / o.v);
        for i in 0..11 {
            r.d[i] = (self.d[i] - r.v * o.d[i]) / o.v;
        }
        r
    }
}

pub type Formula = fn(&[f64], &[Dual]) -> Dual;

pub fn formula(name: &str) -> Formula {
    fn c(v: f64) -> Dual {
        Dual::c(v)
    }
    fn gauss(x: Dual, m: Dual, s: Dual) -> Dual {
        (-((x - m) * (x - m) / (s * s))).exp()
    }
    match name {
        "Misra1a" | "BoxBOD" => |x, b| b[0] * (c(1.0) - (-(b[1] * c(x[0]))).exp()),
        "Misra1b" => |x, b| {
            let t = c(1.0) + b[1] * c(x[0] / 2.0);
            b[0] * (c(1.0) - c(1.0) / (t * t))
        },
        "Misra1c" => |x, b| b[0] * (c(1.0) - (c(1.0) + b[1] * c(2.0 * x[0])).pow(c(-0.5))),
        "Misra1d" => |x, b| b[0] * b[1] * c(x[0]) / (c(1.0) + b[1] * c(x[0])),
        "Chwirut1" | "Chwirut2" => |x, b| (-(b[0] * c(x[0]))).exp() / (b[1] + b[2] * c(x[0])),
        "Lanczos1" | "Lanczos2" | "Lanczos3" => |x, b| {
            let x = c(x[0]);
            b[0] * (-(b[1] * x)).exp() + b[2] * (-(b[3] * x)).exp() + b[4] * (-(b[5] * x)).exp()
        },
        "Gauss1" | "Gauss2" | "Gauss3" => |x, b| {
            let x = c(x[0]);
            b[0] * (-(b[1] * x)).exp() + b[2] * gauss(x, b[3], b[4]) + b[5] * gauss(x, b[6], b[7])
        },
        "DanWood" => |x, b| b[0] * c(x[0]).pow(b[1]),
        "Kirby2" => |x, b| {
            let x = c(x[0]);
            (b[0] + x * (b[1] + x * b[2])) / (c(1.0) + x * (b[3] + x * b[4]))
        },
        "Hahn1" | "Thurber" => |x, b| {
            let x = c(x[0]);
            (b[0] + x * (b[1] + x * (b[2] + x * b[3]))) / (c(1.0) + x * (b[4] + x * (b[5] + x * b[6])))
        },
        // for log(y)
        "Nelson" => |x, b| b[0] - b[1] * c(x[0]) * (-(b[2] * c(x[1]))).exp(),
        "MGH17" => |x, b| b[0] + b[1] * (-(b[3] * c(x[0]))).exp() + b[2] * (-(b[4] * c(x[0]))).exp(),
        "Roszman1" => |x, b| b[0] - b[1] * c(x[0]) - (b[2] / (c(x[0]) - b[3])).atan() / c(std::f64::consts::PI),
        "ENSO" => |x, b| {
            let w = c(2.0 * std::f64::consts::PI * x[0]);
            let wave = |s: Dual, t: Dual, per: Dual| s * (w / per).cos() + t * (w / per).sin();
            b[0] + wave(b[1], b[2], c(12.0)) + wave(b[4], b[5], b[3]) + wave(b[7], b[8], b[6])
        },
        "MGH09" => |x, b| b[0] * (c(x[0] * x[0]) + c(x[0]) * b[1]) / (c(x[0] * x[0]) + c(x[0]) * b[2] + b[3]),
        "Rat42" => |x, b| b[0] / (c(1.0) + (b[1] - b[2] * c(x[0])).exp()),
        "MGH10" => |x, b| b[0] * (b[1] / (c(x[0]) + b[2])).exp(),
        "Eckerle4" => |x, b| {
            let t = (c(x[0]) - b[2]) / b[1];
            b[0] / b[1] * (c(-0.5) * t * t).exp()
        },
        "Rat43" => |x, b| b[0] / (c(1.0) + (b[1] - b[2] * c(x[0])).exp()).pow(c(1.0) / b[3]),
        "Bennett5" => |x, b| b[0] * (b[1] + c(x[0])).pow(c(-1.0) / b[2]),
        // More, Garbow, Hillstrom, problems 17 and 19
        "Osborne1" => |x, b| b[0] + b[1] * (-(b[3] * c(x[0]))).exp() + b[2] * (-(b[4] * c(x[0]))).exp(),
        "Osborne2" => |x, b| {
            let t = c(x[0]);
            let bump = |a: Dual, w: Dual, m: Dual| a * (-((t - m) * (t - m) * w)).exp();
            b[0] * (-(t * b[4])).exp() + bump(b[1], b[5], b[8]) + bump(b[2], b[6], b[9]) + bump(b[3], b[7], b[10])
        },
        _ => |_, _| c(f64::NAN),
    }
}

fn values(f: Formula, x: &[f64], b: &[f64]) -> f64 {
    let mut d = [Dual::c(0.0); 11];
    for (d, b) in d.iter_mut().zip(b) {
        d.v = *b;
    }
    f(x, &d[..b.len()]).v
}
fn grads(f: Formula, x: &[f64], b: &[f64], g: &mut [f64]) {
    let mut d = [Dual::c(0.0); 11];
    for (i, b) in b.iter().enumerate() {
        d[i] = Dual::var(*b, i);
    }
    g.copy_from_slice(&f(x, &d[..b.len()]).d[..b.len()]);
}

/// The model by name; `exact`: with derivatives, else they are left to differences.
pub fn model(name: &str, exact: bool) -> Box<dyn Model> {
    let f = formula(name);
    let m = PointModel::new(move |x, b| values(f, x, b));
    if exact {
        Box::new(m.with_grad_b(move |x, b, g| grads(f, x, b, g)))
    } else {
        Box::new(m)
    }
}

/// (x by rows, y) of a NIST problem.
pub fn data(s: &Strd) -> (Vec<f64>, Vec<f64>) {
    let (mut x, mut y) = (vec![], vec![]);
    for row in s.data.chunks(s.k + 1) {
        y.push(if s.name == "Nelson" { row[0].ln() } else { row[0] });
        x.extend_from_slice(&row[1..]);
    }
    (x, y)
}

/// The number of digits that agree.
pub fn digits(a: f64, b: f64) -> f64 {
    if a == b {
        return 17.0;
    }
    if a.is_nan() || b.is_nan() {
        return 0.0;
    }
    -((a - b).abs() / b.abs()).log10()
}

pub const OSBORNE1: [f64; 33] = [
    0.844, 0.908, 0.932, 0.936, 0.925, 0.908, 0.881, 0.850, 0.818, 0.784, 0.751, 0.718, 0.685, 0.658, 0.628, 0.603, 0.580, 0.558, 0.538,
    0.522, 0.506, 0.490, 0.478, 0.467, 0.457, 0.448, 0.438, 0.431, 0.424, 0.420, 0.414, 0.411, 0.406,
];
pub const OSBORNE2: [f64; 65] = [
    1.366, 1.191, 1.112, 1.013, 0.991, 0.885, 0.831, 0.847, 0.786, 0.725, 0.746, 0.679, 0.608, 0.655, 0.616, 0.606, 0.602, 0.626, 0.651,
    0.724, 0.649, 0.649, 0.694, 0.644, 0.624, 0.661, 0.612, 0.558, 0.533, 0.495, 0.500, 0.423, 0.395, 0.375, 0.372, 0.391, 0.396, 0.405,
    0.428, 0.429, 0.523, 0.562, 0.607, 0.653, 0.672, 0.708, 0.633, 0.668, 0.645, 0.632, 0.591, 0.559, 0.597, 0.625, 0.739, 0.710, 0.729,
    0.720, 0.636, 0.581, 0.428, 0.292, 0.162, 0.098, 0.054,
];

/// Data of the implicit example of the ODRPACK guide (NIST IR 92-4834, section 2.C.ii.b): x1, x2 by rows.
pub const ELLIPSE: [f64; 40] = [
    0.5, -0.12, 1.2, -0.6, 1.6, -1.0, 1.86, -1.4, 2.12, -2.54,
    2.36, -3.36, 2.44, -4.0, 2.36, -4.75, 2.06, -5.25, 1.74, -5.64,
    1.34, -5.97, 0.9, -6.32, -0.28, -6.44, -0.78, -6.44, -1.36, -6.41,
    -1.9, -6.25, -2.5, -5.88, -2.88, -5.5, -3.18, -5.24, -3.44, -4.86,
];
