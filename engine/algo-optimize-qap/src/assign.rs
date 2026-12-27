//! Linear assignment by shortest augmenting paths, for a square matrix of finite costs.
//!
//! `assign` is adapted from SciPy 1.18.1, scipy/optimize/rectangular_lsap/rectangular_lsap.cpp (PM Larsen, BSD
//! 3-clause, see LICENSE-SCIPY.txt), which follows D. F. Crouse's pseudocode. The order in which it looks at the
//! columns is kept, since that decides between assignments of equal cost.

use crate::{Error, Poll};

/// Work arrays of `assign`, and the dual values it ends with.
pub struct Assigner {
    pub u: Vec<f64>,
    pub v: Vec<f64>,
    dist: Vec<f64>,
    path: Vec<usize>,
    row_of: Vec<usize>,
    col_of: Vec<usize>,
    seen_row: Vec<bool>,
    seen_col: Vec<bool>,
    left: Vec<usize>,
}

const NONE: usize = usize::MAX;

impl Assigner {
    pub fn new(n: usize) -> Result<Self, Error> {
        Ok(Assigner {
            u: crate::filled(n, 0.0)?,
            v: crate::filled(n, 0.0)?,
            dist: crate::filled(n, 0.0)?,
            path: crate::filled(n, NONE)?,
            row_of: crate::filled(n, NONE)?,
            col_of: crate::filled(n, NONE)?,
            seen_row: crate::filled(n, false)?,
            seen_col: crate::filled(n, false)?,
            left: crate::filled(n, 0)?,
        })
    }

    /// The column of each row in an assignment of least cost (greatest with `maximize`), of the n x n matrix `cost`.
    pub fn assign(&mut self, n: usize, cost: &[f64], maximize: bool, poll: &mut Poll) -> Result<&[usize], Error> {
        let s = if maximize { -1.0 } else { 1.0 };
        for x in [&mut self.u, &mut self.v] {
            x[..n].fill(0.0);
        }
        self.row_of[..n].fill(NONE);
        self.col_of[..n].fill(NONE);
        for current in 0..n {
            let mut remaining = n;
            for (it, j) in self.left[..n].iter_mut().enumerate() {
                *j = n - it - 1;
            }
            self.seen_row[..n].fill(false);
            self.seen_col[..n].fill(false);
            self.dist[..n].fill(f64::INFINITY);
            let (mut i, mut least) = (current, 0.0);
            let sink = loop {
                poll.work(remaining + 8)?;
                self.seen_row[i] = true;
                let (row, ui) = (&cost[i * n..(i + 1) * n], self.u[i]);
                let (mut index, mut lowest) = (NONE, f64::INFINITY);
                for (it, &j) in self.left[..remaining].iter().enumerate() {
                    let r = least + s * row[j] - ui - self.v[j];
                    if r < self.dist[j] {
                        self.path[j] = i;
                        self.dist[j] = r;
                    }
                    if self.dist[j] < lowest || (self.dist[j] == lowest && self.row_of[j] == NONE) {
                        lowest = self.dist[j];
                        index = it;
                    }
                }
                if index == NONE {
                    return Err(Error::Overflow);
                }
                least = lowest;
                let j = self.left[index];
                self.seen_col[j] = true;
                remaining -= 1;
                self.left[index] = self.left[remaining];
                if self.row_of[j] == NONE {
                    break j;
                }
                i = self.row_of[j];
            };
            self.u[current] += least;
            for i in 0..n {
                if self.seen_row[i] && i != current {
                    self.u[i] += least - self.dist[self.col_of[i]];
                }
            }
            for j in 0..n {
                if self.seen_col[j] {
                    self.v[j] -= least - self.dist[j];
                }
            }
            let mut j = sink;
            loop {
                let i = self.path[j];
                self.row_of[j] = i;
                std::mem::swap(&mut self.col_of[i], &mut j);
                if i == current {
                    break;
                }
            }
        }
        Ok(&self.col_of[..n])
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Costs with ties, row by row, and the columns linear_sum_assignment of SciPy 1.18.1 gives (1: maximize).
    const TIES: &[(u8, &str, &str)] = &[
        (1, "031221301121000003023011130333012122", "105234"),
        (1, "2311", "10"),
        (1, "010100111", "102"),
        (0, "111001001", "210"),
        (0, "0100000110011000011101101", "24310"),
        (0, "303311332", "120"),
        (1, "122012023", "102"),
        (1, "2011100221210200010221020", "02341"),
        (1, "232213001", "120"),
        (0, "3112212321110031", "2130"),
        (1, "2121002102200211002221001", "21340"),
        (0, "111202220", "012"),
        (1, "0101010010100000", "3102"),
        (0, "0103213232220232", "2130"),
        (0, "0301", "01"),
        (0, "0010010110001001010100110", "01432"),
        (0, "1023", "10"),
        (0, "2212011200021110220111121", "24031"),
        (0, "232212230121230032233013111003000131", "452310"),
        (0, "1000102212020101", "3120"),
        (0, "1000100000010110", "1203"),
        (0, "1010001001010110011100111", "43210"),
        (0, "0132", "01"),
        (1, "0021221010201021121112010", "20431"),
        (1, "011210020", "201"),
        (0, "0100110100110001111001000110100111010011100100010", "0153624"),
        (0, "301210021133232321223310123310300032", "102543"),
        (0, "2220211001022112", "3102"),
        (1, "1010", "01"),
        (0, "111010000", "021"),
        (0, "1011100110101011010011100", "10342"),
        (0, "1022011121201222112022122", "40123"),
        (0, "1010", "10"),
        (0, "0010000221110022212222011", "01324"),
        (0, "0122101122020120020100011", "40231"),
        (0, "0100", "01"),
        (1, "3313110031221102", "0123"),
        (1, "221001212001001220200202111122121000", "023541"),
        (0, "022010211", "021"),
        (0, "1002221022000011111012120", "12034"),
        (0, "0100", "01"),
        (0, "1110011001010101100011111110010000010100100101011", "3056214"),
        (1, "0130312121220221302013113100023321312302202203123", "4120356"),
        (1, "0200", "10"),
        (0, "1013202223200113", "2130"),
        (0, "1001100111010001", "1230"),
        (1, "202122110002020121201211102210002121", "051324"),
        (0, "1121003011121312331302131", "42130"),
    ];

    #[test]
    fn ties_go_as_in_scipy() {
        let mut never = || false;
        for (maximize, cost, cols) in TIES {
            let digits = |s: &str| s.bytes().map(|c| (c - b'0') as usize).collect::<Vec<_>>();
            let cost: Vec<f64> = digits(cost).into_iter().map(|c| c as f64).collect();
            let n = cols.len();
            let got = Assigner::new(n).unwrap().assign(n, &cost, *maximize == 1, &mut Poll::new(&mut never)).unwrap().to_vec();
            assert_eq!(got, digits(cols), "{cost:?}");
        }
    }
}
