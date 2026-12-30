//! Reader for the SDPA sparse format (as described in the SDPLIB file FORMAT).

use crate::problem::{Block, Entry, Problem};
use crate::Error;

/// Reads a problem in the SDPA sparse format:
/// (SDPA-P) min c'x, sum F_i x_i - F_0 psd; (SDPA-D) max <F_0, Y>, <F_i, Y> = c_i, Y psd.
/// SDPA-D is ours with C = -F_0, A_i = F_i, b = c, X = Y: the SDPA optimum is minus our objective, x = -y.
/// Blocks of negative size, and of size 1, become `Diag`.
pub fn read_sdpa(text: &str) -> Result<Problem, Error> {
    let mut lines = text.lines().enumerate().map(|(i, l)| (i + 1, l)).skip_while(|(_, l)| {
        let t = l.trim_start();
        t.is_empty() || t.starts_with('"') || t.starts_with('*')
    });
    let sep = |c: char| c.is_whitespace() || matches!(c, ',' | '(' | ')' | '{' | '}');
    let end = Error::Syntax { line: text.lines().count() + 1 };
    // the first number of a line, the rest is a remark
    let mut head = |least: usize| -> Result<usize, Error> {
        let (n, l) = lines.next().ok_or(end.clone())?;
        let v = l.split(sep).find(|t| !t.is_empty()).and_then(|t| t.parse::<usize>().ok());
        v.filter(|v| *v >= least).ok_or(Error::Syntax { line: n })
    };
    let m = head(1)?;
    let k = head(1)?;
    let mut blocks = Vec::new();
    while blocks.len() < k {
        let (n, l) = lines.next().ok_or(end.clone())?;
        for t in l.split(sep).filter(|t| !t.is_empty()) {
            if blocks.len() == k {
                break;
            }
            let v: i64 = t.parse().map_err(|_| Error::Syntax { line: n })?;
            let size = usize::try_from(v.unsigned_abs()).map_err(|_| Error::Syntax { line: n })?;
            blocks.push(match v {
                0 => return Err(Error::Syntax { line: n }),
                2.. => Block::Dense(size),
                _ => Block::Diag(size),
            });
        }
    }
    let mut b = Vec::new();
    let mut entries = Vec::new();
    let mut five: Vec<&str> = Vec::with_capacity(5);
    for (n, l) in lines {
        let bad = || Error::Syntax { line: n };
        for t in l.split(sep).filter(|t| !t.is_empty()) {
            if b.len() < m {
                b.push(t.parse::<f64>().map_err(|_| bad())?);
                continue;
            }
            five.push(t);
            if five.len() == 5 {
                let index = |t: &str| t.parse::<usize>().map_err(|_| bad());
                let mat = index(five[0])?;
                let from_one = |t: &str| index(t).and_then(|v| v.checked_sub(1).ok_or(bad()));
                let value: f64 = five[4].parse().map_err(|_| bad())?;
                let e = Entry { mat, block: from_one(five[1])?, row: from_one(five[2])?, col: from_one(five[3])?, value: if mat == 0 { -value } else { value } };
                entries.push(e);
                five.clear();
            }
        }
        // an element must not run over the end of its line
        if !five.is_empty() {
            return Err(bad());
        }
    }
    if b.len() < m {
        return Err(end);
    }
    Problem::new(&blocks, &b, &entries)
}
