//! The coefficient tables, as data.

use crate::cx::Error;

/// One term `coef * phi_k(c z)` of a coefficient a_ij(z) or b_j(z).
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Term {
    pub coef: f64,
    pub k: usize,
    pub c: Node,
}

/// The multiples of h L that occur as arguments.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Node {
    Zero,
    Half,
    One,
}

impl Node {
    pub fn value(self) -> f64 {
        match self {
            Node::Zero => 0.0,
            Node::Half => 0.5,
            Node::One => 1.0,
        }
    }
}

/// One stage (or the update): phi_0(c h L) u + h sum_j a_j(h L) N_j.
#[derive(Clone, Debug)]
pub struct Row {
    pub c: Node,
    /// (stage j counted from 0, the terms of its coefficient)
    pub a: Vec<(usize, Vec<Term>)>,
}

/// An explicit exponential Runge-Kutta method: the rows of stages 2..s, then the update.
#[derive(Clone, Debug)]
pub struct ExpTableau {
    pub rows: Vec<Row>,
}

impl ExpTableau {
    /// Every phi_k that occurs has k <= 4.
    pub(crate) fn check(&self) -> Result<(), Error> {
        self.rows.iter().try_for_each(Row::check)
    }
    /// Row `r`, if it exists, uses only phi_0..phi_4 and only the first `stages` stages.
    pub(crate) fn row(&self, r: usize, stages: usize) -> Result<&Row, Error> {
        let row = self.rows.get(r).ok_or(Error::BadInput("the table has no such row"))?;
        row.check()?;
        if row.a.iter().any(|(j, _)| *j >= stages) {
            return Err(Error::BadInput("a row uses a stage that isn't there"));
        }
        Ok(row)
    }
}
impl Row {
    fn check(&self) -> Result<(), Error> {
        if self.a.iter().flat_map(|(_, t)| t).any(|t| t.k > 4) {
            return Err(Error::BadInput("a table uses phi_0 to phi_4 only"));
        }
        Ok(())
    }
}

const H: Node = Node::Half;
const I: Node = Node::One;

fn t(list: &[(f64, usize, Node)]) -> Vec<Term> {
    list.iter().map(|&(coef, k, c)| Term { coef, k, c }).collect()
}

fn row(c: Node, a: &[(usize, &[(f64, usize, Node)])]) -> Row {
    Row { c, a: a.iter().map(|&(j, l)| (j, t(l))).collect() }
}

/// phi_1 - 3 phi_2 + 4 phi_3, 2 phi_2 - 4 phi_3, -phi_2 + 4 phi_3: the weights that three methods share
const B1: &[(f64, usize, Node)] = &[(1.0, 1, I), (-3.0, 2, I), (4.0, 3, I)];
const B2: &[(f64, usize, Node)] = &[(2.0, 2, I), (-4.0, 3, I)];
const B4: &[(f64, usize, Node)] = &[(-1.0, 2, I), (4.0, 3, I)];

pub(crate) fn etd1() -> ExpTableau {
    ExpTableau { rows: vec![row(I, &[(0, &[(1.0, 1, I)])])] }
}

/// Hochbruck-Ostermann 2005 (5.3) with c_2 = 1, which is ETD2RK of Cox and Matthews
pub(crate) fn etdrk2() -> ExpTableau {
    ExpTableau { rows: vec![row(I, &[(0, &[(1.0, 1, I)])]), row(I, &[(0, &[(1.0, 1, I), (-1.0, 2, I)]), (1, &[(1.0, 2, I)])])] }
}

/// ETDRK4. The coefficient (1/2) phi_1(z/2) (phi_0(z/2) - 1) of stage 4 is written phi_1(z) - phi_1(z/2)
/// (the double-argument formula of phi_1).
pub(crate) fn cox_matthews() -> ExpTableau {
    ExpTableau {
        rows: vec![
            row(H, &[(0, &[(0.5, 1, H)])]),
            row(H, &[(1, &[(0.5, 1, H)])]),
            row(I, &[(0, &[(1.0, 1, I), (-1.0, 1, H)]), (2, &[(1.0, 1, H)])]),
            row(I, &[(0, B1), (1, B2), (2, B2), (3, B4)]),
        ],
    }
}

/// Hochbruck-Ostermann 2005 (5.16)
pub(crate) fn krogstad() -> ExpTableau {
    ExpTableau {
        rows: vec![
            row(H, &[(0, &[(0.5, 1, H)])]),
            row(H, &[(0, &[(0.5, 1, H), (-1.0, 2, H)]), (1, &[(1.0, 2, H)])]),
            row(I, &[(0, &[(1.0, 1, I), (-2.0, 2, I)]), (2, &[(2.0, 2, I)])]),
            row(I, &[(0, B1), (1, B2), (2, B2), (3, B4)]),
        ],
    }
}

/// Hochbruck-Ostermann 2005 (5.19)
pub(crate) fn hochbruck_ostermann() -> ExpTableau {
    // a_52 = phi_2(z/2)/2 - phi_3(z) + phi_2(z)/4 - phi_3(z/2)/2, a_54 = phi_2(z/2)/4 - a_52,
    // a_51 = phi_1(z/2)/2 - 2 a_52 - a_54
    let a52: &[(f64, usize, Node)] = &[(0.5, 2, H), (-1.0, 3, I), (0.25, 2, I), (-0.5, 3, H)];
    let a54: &[(f64, usize, Node)] = &[(-0.25, 2, H), (1.0, 3, I), (-0.25, 2, I), (0.5, 3, H)];
    let a51: &[(f64, usize, Node)] = &[(0.5, 1, H), (-0.75, 2, H), (1.0, 3, I), (-0.25, 2, I), (0.5, 3, H)];
    ExpTableau {
        rows: vec![
            row(H, &[(0, &[(0.5, 1, H)])]),
            row(H, &[(0, &[(0.5, 1, H), (-1.0, 2, H)]), (1, &[(1.0, 2, H)])]),
            row(I, &[(0, &[(1.0, 1, I), (-2.0, 2, I)]), (1, &[(1.0, 2, I)]), (2, &[(1.0, 2, I)])]),
            row(H, &[(0, a51), (1, a52), (2, a52), (3, a54)]),
            row(I, &[(0, B1), (3, B4), (4, &[(4.0, 2, I), (-8.0, 3, I)])]),
        ],
    }
}

/// The classical Runge-Kutta method for v = e^{-tL} u
pub(crate) fn lawson4() -> ExpTableau {
    let z = Node::Zero;
    ExpTableau {
        rows: vec![
            row(H, &[(0, &[(0.5, 0, H)])]),
            row(H, &[(1, &[(0.5, 0, z)])]),
            row(I, &[(2, &[(1.0, 0, H)])]),
            row(I, &[(0, &[(1.0 / 6.0, 0, I)]), (1, &[(1.0 / 3.0, 0, H)]), (2, &[(1.0 / 3.0, 0, H)]), (3, &[(1.0 / 6.0, 0, z)])]),
        ],
    }
}

/// An additive Runge-Kutta pair: N explicit, L diagonally implicit with one constant diagonal `gamma`; the first
/// stage is explicit and the last row of `ai` is also the weight vector `b` of the implicit part.
#[derive(Clone, Debug)]
pub struct ImexTableau {
    pub c: Vec<f64>,
    pub ae: Vec<Vec<f64>>,
    pub ai: Vec<Vec<f64>>,
    /// the weights of N
    pub b: Vec<f64>,
    /// the embedded weights (of both parts), if there are any
    pub bhat: Option<Vec<f64>>,
    pub gamma: f64,
}

/// ARS(4,4,3)
pub fn ars443() -> ImexTableau {
    ImexTableau {
        c: vec![0.0, 0.5, 2.0 / 3.0, 0.5, 1.0],
        ae: vec![vec![], vec![0.5], vec![11.0 / 18.0, 1.0 / 18.0], vec![5.0 / 6.0, -5.0 / 6.0, 0.5], vec![0.25, 1.75, 0.75, -1.75]],
        ai: vec![vec![0.0], vec![0.0, 0.5], vec![0.0, 1.0 / 6.0, 0.5], vec![0.0, -0.5, 0.5, 0.5], vec![0.0, 1.5, -1.5, 0.5, 0.5]],
        b: vec![0.25, 1.75, 0.75, -1.75, 0.0],
        bhat: None,
        gamma: 0.5,
    }
}

/// ARK4(3)6L[2]SA of Kennedy and Carpenter, appendix D
pub fn ark436() -> ImexTableau {
    let q = |l: &[(i64, i64)]| l.iter().map(|&(a, b)| a as f64 / b as f64).collect::<Vec<f64>>();
    let b = [(82889, 524892), (0, 1), (15625, 83664), (69875, 102672), (-2260, 8211), (1, 4)];
    ImexTableau {
        c: q(&[(0, 1), (1, 2), (83, 250), (31, 50), (17, 20), (1, 1)]),
        ae: vec![
            vec![],
            q(&[(1, 2)]),
            q(&[(13861, 62500), (6889, 62500)]),
            q(&[(-116923316275, 2393684061468), (-2731218467317, 15368042101831), (9408046702089, 11113171139209)]),
            q(&[(-451086348788, 2902428689909), (-2682348792572, 7519795681897), (12662868775082, 11960479115383), (3355817975965, 11060851509271)]),
            q(&[(647845179188, 3216320057751), (73281519250, 8382639484533), (552539513391, 3454668386233), (3354512671639, 8306763924573), (4040, 17871)]),
        ],
        ai: vec![
            vec![0.0],
            q(&[(1, 4), (1, 4)]),
            q(&[(8611, 62500), (-1743, 31250), (1, 4)]),
            q(&[(5012029, 34652500), (-654441, 2922500), (174375, 388108), (1, 4)]),
            q(&[(15267082809, 155376265600), (-71443401, 120774400), (730878875, 902184768), (2285395, 8070912), (1, 4)]),
            q(&b),
        ],
        b: q(&b),
        bhat: Some(q(&[(4586570599, 29645900160), (0, 1), (178811875, 945068544), (814220225, 1159782912), (-3700637, 11593932), (61727, 225920)])),
        gamma: 0.25,
    }
}

/// SBDF of `steps` steps: (alpha_0, alpha = coefficients of u_n, u_{n-1}, ..., beta = of N_n, N_{n-1}, ...) in
/// alpha_0 u_{n+1} + sum alpha_j u_{n-j} = h sum beta_j N_{n-j} + h L u_{n+1}
pub fn sbdf(steps: usize) -> Option<(f64, &'static [f64], &'static [f64])> {
    match steps {
        2 => Some((1.5, &[-2.0, 0.5], &[2.0, -1.0])),
        3 => Some((11.0 / 6.0, &[-3.0, 1.5, -1.0 / 3.0], &[3.0, -3.0, 1.0])),
        4 => Some((25.0 / 12.0, &[-4.0, 3.0, -4.0 / 3.0, 0.25], &[4.0, -6.0, 4.0, -1.0])),
        _ => None,
    }
}
