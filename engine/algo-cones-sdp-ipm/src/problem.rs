//! The input: validated sparse data, and the scaled copy the solver works on.

use crate::dense::{norm, zeros};
use crate::Error;

/// One diagonal block of the matrices.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Block {
    /// a symmetric n x n matrix
    Dense(usize),
    /// a diagonal matrix: n linear variables
    Diag(usize),
}

impl Block {
    /// the order of the block
    pub fn size(self) -> usize {
        match self {
            Block::Dense(n) | Block::Diag(n) => n,
        }
    }
    /// numbers stored for it (n * n or n); `None` on overflow
    pub(crate) fn len(self) -> Option<usize> {
        match self {
            Block::Dense(n) => n.checked_mul(n),
            Block::Diag(n) => Some(n),
        }
    }
}

/// One element of C (`mat` = 0) or of A_i (`mat` = i, 1-based); block, row and column count from 0.
/// An element off the diagonal stands for both (row, col) and (col, row).
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct Entry {
    pub mat: usize,
    pub block: usize,
    pub row: usize,
    pub col: usize,
    pub value: f64,
}

/// Magnitudes the solver accepts for nonzero data.
pub const MAX_ABS: f64 = 1e100;
/// See [`MAX_ABS`].
pub const MIN_ABS: f64 = 1e-100;

/// element of a sparse symmetric matrix, row <= col
#[derive(Debug, Clone, Copy)]
pub(crate) struct Item {
    pub block: usize,
    pub row: usize,
    pub col: usize,
    pub v: f64,
}

/// A validated problem: minimise <C, X>, <A_i, X> = b_i, X psd.
#[derive(Debug, Clone)]
pub struct Problem {
    pub(crate) blocks: Vec<Block>,
    pub(crate) b: Vec<f64>,
    /// C, then A_1..A_m; each sorted by (block, col, row), without zeros
    pub(crate) mats: Vec<Vec<Item>>,
}

fn in_range(v: f64) -> bool {
    v == 0.0 || (v.abs() >= MIN_ABS && v.abs() <= MAX_ABS)
}

impl Problem {
    /// Checks the data. An off-diagonal element may be given in either triangle, or in both when the two values
    /// are equal; the same position twice is refused, as are NaN, infinities and nonzeros outside
    /// [`MIN_ABS`]..=[`MAX_ABS`].
    pub fn new(blocks: &[Block], b: &[f64], entries: &[Entry]) -> Result<Problem, Error> {
        if blocks.is_empty() || b.is_empty() {
            return Err(Error::Empty);
        }
        if blocks.iter().any(|k| k.size() == 0) {
            return Err(Error::Empty);
        }
        if let Some(i) = b.iter().position(|v| !v.is_finite()) {
            return Err(Error::NotFinite { mat: i + 1 });
        }
        if let Some(i) = b.iter().position(|&v| !in_range(v)) {
            return Err(Error::OutOfRange { mat: i + 1 });
        }
        let mut raw: Vec<(usize, Item, bool)> = Vec::new();
        raw.try_reserve_exact(entries.len()).map_err(|_| Error::OutOfMemory)?;
        for (index, e) in entries.iter().enumerate() {
            let ok = e.mat <= b.len()
                && match blocks.get(e.block) {
                    None => false,
                    Some(Block::Dense(n)) => e.row < *n && e.col < *n,
                    Some(Block::Diag(n)) => e.row < *n && e.col == e.row,
                };
            if !ok {
                return Err(Error::BadIndex { entry: index });
            }
            if !e.value.is_finite() {
                return Err(Error::NotFinite { mat: e.mat });
            }
            if !in_range(e.value) {
                return Err(Error::OutOfRange { mat: e.mat });
            }
            let item = Item { block: e.block, row: e.row.min(e.col), col: e.row.max(e.col), v: e.value };
            raw.push((e.mat, item, e.row > e.col));
        }
        raw.sort_by_key(|(m, i, low)| (*m, i.block, i.col, i.row, *low));
        let mut mats: Vec<Vec<Item>> = Vec::new();
        mats.try_reserve_exact(b.len() + 1).map_err(|_| Error::OutOfMemory)?;
        mats.resize_with(b.len() + 1, Vec::new);
        let mut prev: Option<(usize, Item, bool)> = None;
        for &(m, it, low) in &raw {
            if let Some((pm, p, plow)) = prev {
                if pm == m && (p.block, p.row, p.col) == (it.block, it.row, it.col) {
                    if plow == low {
                        return Err(Error::Duplicate { mat: m, block: it.block, row: it.row, col: it.col });
                    }
                    if p.v != it.v {
                        return Err(Error::Unsymmetric { mat: m, block: it.block, row: it.row, col: it.col });
                    }
                    prev = Some((m, it, low));
                    continue;
                }
            }
            prev = Some((m, it, low));
            if it.v != 0.0 {
                mats[m].push(it);
            }
        }
        Ok(Problem { blocks: blocks.to_vec(), b: b.to_vec(), mats })
    }

    /// the number m of constraints
    pub fn constraints(&self) -> usize {
        self.b.len()
    }
    /// the block structure
    pub fn blocks(&self) -> &[Block] {
        &self.blocks
    }
    /// the right-hand side
    pub fn rhs(&self) -> &[f64] {
        &self.b
    }
    /// the elements of C and of the A_i, upper triangle, without zeros
    pub fn entries(&self) -> impl Iterator<Item = Entry> + '_ {
        self.mats.iter().enumerate().flat_map(|(mat, l)| l.iter().map(move |i| Entry { mat, block: i.block, row: i.row, col: i.col, value: i.v }))
    }
}

/// A block diagonal symmetric matrix: full column-major storage for a dense block, the diagonal for a `Diag` one.
pub(crate) type BlockMat = Vec<Vec<f64>>;

pub(crate) fn zero_mat(blocks: &[Block]) -> Result<BlockMat, Error> {
    blocks.iter().map(|b| zeros(b.len().ok_or(Error::OutOfMemory)?)).collect()
}

pub(crate) fn inner(a: &BlockMat, b: &BlockMat) -> f64 {
    a.iter().zip(b).map(|(x, y)| crate::dense::dot(x, y)).sum()
}

pub(crate) fn fro(a: &BlockMat) -> f64 {
    a.iter().map(|x| norm(x)).fold(0.0, f64::hypot)
}

/// Frobenius norm of a sparse symmetric matrix, safe from overflow and underflow
pub(crate) fn sparse_norm(l: &[Item]) -> f64 {
    let m = l.iter().fold(0.0f64, |m, i| m.max(i.v.abs()));
    if m == 0.0 {
        return 0.0;
    }
    let s: f64 = l.iter().map(|i| (i.v / m) * (i.v / m) * if i.row == i.col { 1.0 } else { 2.0 }).sum();
    m * s.sqrt()
}

/// target += t * (sparse symmetric matrix), both triangles
pub(crate) fn add_sparse(blocks: &[Block], t: f64, l: &[Item], target: &mut BlockMat) {
    for i in l {
        let v = t * i.v;
        match blocks[i.block] {
            Block::Dense(n) => {
                target[i.block][i.row + i.col * n] += v;
                if i.row != i.col {
                    target[i.block][i.col + i.row * n] += v;
                }
            }
            Block::Diag(_) => target[i.block][i.row] += v,
        }
    }
}

/// <sparse symmetric matrix, U> for any (also unsymmetric) U
pub(crate) fn sparse_inner(blocks: &[Block], l: &[Item], u: &BlockMat) -> f64 {
    let mut s = 0.0;
    for i in l {
        s += match blocks[i.block] {
            Block::Dense(n) if i.row != i.col => i.v * (u[i.block][i.row + i.col * n] + u[i.block][i.col + i.row * n]),
            Block::Dense(n) => i.v * u[i.block][i.row * (n + 1)],
            Block::Diag(_) => i.v * u[i.block][i.row],
        };
    }
    s
}

/// The data the iteration sees: every A_i, and b and C, have norm 1.
/// With a_i = ||A_i||, beta = ||(b_i / a_i)|| (1 if b = 0), gamma = ||C|| (1 if C = 0):
/// X = beta X^, y_i = gamma y^_i / a_i, S = gamma S^, objective = beta gamma objective^.
pub(crate) struct Scaled {
    pub a: Vec<Vec<Item>>,
    pub c: BlockMat,
    pub b: Vec<f64>,
    pub anorm: Vec<f64>,
    pub beta: f64,
    pub gamma: f64,
}

/// The first m constraints, none of which has A_i = 0, with C.
pub(crate) fn scale(p: &Problem, m: usize) -> Result<Scaled, Error> {
    let mut a = Vec::with_capacity(m);
    let mut anorm = Vec::with_capacity(m);
    for l in &p.mats[1..=m] {
        let s = sparse_norm(l);
        a.push(l.iter().map(|x| Item { v: x.v / s, ..*x }).collect());
        anorm.push(s);
    }
    // |b_i / a_i| <= 1e200: the squares could overflow, so scale by the largest first
    let r: Vec<f64> = p.b.iter().zip(&anorm).map(|(b, s)| b / s).collect();
    let m = r.iter().fold(0.0f64, |m, x| m.max(x.abs()));
    let beta = if m == 0.0 { 1.0 } else { m * norm(&r.iter().map(|x| x / m).collect::<Vec<_>>()) };
    let b = r.iter().map(|x| x / beta).collect();
    let g = sparse_norm(&p.mats[0]);
    let gamma = if g == 0.0 { 1.0 } else { g };
    let mut c = zero_mat(&p.blocks)?;
    let l: Vec<Item> = p.mats[0].iter().map(|x| Item { v: x.v / gamma, ..*x }).collect();
    add_sparse(&p.blocks, 1.0, &l, &mut c);
    Ok(Scaled { a, c, b, anorm, beta, gamma })
}
