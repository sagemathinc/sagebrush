//! Choose the printed Manin basis in the Farey quotient.
use super::{Admit, Coordinates, Error};
use sagebrush_interrupt::check;

fn root(parent: &mut [usize], mut i: usize) -> usize {
    while parent[i] != i {
        parent[i] = parent[parent[i]];
        i = parent[i];
    }
    i
}

type Row = Vec<(usize, i64)>;

// Fraction-free echelon mod a word prime. Certify every elimination
// over Q at the same time: keep centered residues and check that each
// cross product lifts without wrapping. Thus every rejected row really
// reduced to zero. On the first wrap, redo that step with wide integers
// and stay in exact arithmetic. All earlier pivots still lift exactly.
const PRIME: i64 = (1 << 31) - 1;

fn eliminate(row: &Row, k: usize, pivot: &Row, modular: &mut bool) -> Result<Row, Error> {
    let (a, b) = (pivot[0].1, row[k].1);
    let (mut i, mut j) = (0, 0);
    let mut out = Vec::with_capacity(row.len() + pivot.len());
    let mut content = 0;
    while i < row.len() || j < pivot.len() {
        if (i + j) % 1024 < 2 {
            check();
        }
        let &(x, u) = row.get(i).unwrap_or(&(usize::MAX, 0));
        let &(y, v) = pivot.get(j).unwrap_or(&(usize::MAX, 0));
        let u = if x <= y {
            i += 1;
            u
        } else {
            0
        };
        let v = if y <= x {
            j += 1;
            v
        } else {
            0
        };
        let t = if *modular {
            // Inputs have magnitude <= PRIME/2, so z fits i64.
            let z = a * u - b * v;
            let residue = (z + PRIME / 2).rem_euclid(PRIME) - PRIME / 2;
            if residue != z {
                *modular = false;
                drop(out);
                return eliminate(row, k, pivot, modular);
            }
            residue
        } else {
            let z = a as i128 * u as i128 - b as i128 * v as i128;
            i64::try_from(z).map_err(|_| Error::Arithmetic)?
        };
        if t != 0 {
            if content != 1 {
                content = super::gcd(content, t.unsigned_abs());
            }
            out.push((x.min(y), t));
        }
    }
    if content > 1 {
        for (_, t) in &mut out {
            *t = (*t as i128 / content as i128) as i64;
        }
    }
    Ok(out)
}

// Amortize checks of the live heap over blocks of n pivot entries.
// Admission failure is terminal, including when growing the table.
fn retain_pivot(admit: &mut dyn Admit, n: usize, bytes: u64, peak: &mut u64) -> Result<(), Error> {
    if bytes > *peak {
        *peak = bytes.next_multiple_of(n as u64 * 16);
        admit.admit(n as u64, *peak).map_err(Error::Refused)?;
    }
    Ok(())
}

impl Coordinates {
    /// P1List enumerates (0,1), then divisors g and first primitive
    /// lifts in increasing order, exactly _p1's order. At level one the
    /// unique pair is printed (0,0). Check the order before using indices.
    pub fn points(&self) -> Vec<(u64, u64)> {
        if self.paths.len() == 1 {
            return vec![(0, 0)];
        }
        (0..self.paths.len()).map(|i| self.symbol(i)).collect()
    }

    fn path_row(&self, a: usize, b: usize) -> Row {
        let mut row = self.terms[a..b].to_vec();
        if row.len() > 1 {
            row.sort_unstable_by_key(|t| t.0);
            row.dedup_by(|x, y| {
                if x.0 == y.0 {
                    y.1 += x.1;
                    true
                } else {
                    false
                }
            });
            row.retain(|x| x.1 != 0);
        }
        row
    }

    /// Sparse rows of B^-1, each with its own denominator in the first
    /// entry. Reduce [B | I] by exact integer operations, using singleton
    /// rows first so only the complementary block needs a solve.
    pub fn sage_inverse(&self, kept: &[usize], admit: &mut dyn Admit) -> Result<Vec<Row>, Error> {
        let n = self.paths.len();
        let d = self.space.dim;
        if kept.len() != d || kept.iter().any(|&i| i >= n) {
            return Err(Error::Invariant("basis indices"));
        }
        let mut bytes = n as u64 * 512;
        let mut peak = bytes;
        admit.admit(n as u64, bytes).map_err(Error::Refused)?;
        let mut piv: Vec<Row> = vec![vec![]; d];
        let mut order: Vec<_> = (0..d).collect();
        order.sort_unstable_by_key(|&j| {
            let (a, b, _) = self.paths[kept[j]];
            b - a
        });
        let mut modular = false;
        for i in order {
            check();
            let (a, b, m) = self.paths[kept[i]];
            let mut row = self.path_row(a, b);
            for (_, v) in &mut row {
                *v *= m;
            }
            row.push((d + i, 1));
            loop {
                let j = row[0].0;
                if j >= d {
                    return Err(Error::Invariant("singular Manin basis"));
                }
                if piv[j].is_empty() {
                    bytes += row.capacity() as u64 * 16;
                    retain_pivot(admit, n, bytes, &mut peak)?;
                    piv[j] = row;
                    break;
                }
                row = eliminate(&row, 0, &piv[j], &mut modular)?;
            }
        }
        for i in (0..d).rev() {
            check();
            let mut row = std::mem::take(&mut piv[i]);
            bytes -= row.capacity() as u64 * 16;
            while let Some(&(j, _)) = row.get(1) {
                if j >= d {
                    break;
                }
                row = eliminate(&row, 1, &piv[j], &mut modular)?;
            }
            bytes += row.capacity() as u64 * 16;
            retain_pivot(admit, n, bytes, &mut peak)?;
            piv[i] = row;
        }
        for row in &mut piv {
            for (j, _) in &mut row[1..] {
                *j -= d;
            }
        }
        Ok(piv)
    }

    pub fn sage_basis(&self, sign: i32, admit: &mut dyn Admit) -> Result<Vec<usize>, Error> {
        let n = self.paths.len();
        let dim = self.space.dim;
        // Coordinates, parents, the pivot table and scratch for a path,
        // its sorted terms and a merge. Grow by retained pivot capacity.
        let mut bytes = n as u64 * 512;
        let mut peak = bytes;
        admit.admit(n as u64, bytes).map_err(Error::Refused)?;
        let mut parent: Vec<_> = (0..n).collect();
        for i in 0..n {
            check();
            if i > 0 && self.symbol(i - 1) >= self.symbol(i) {
                return Err(Error::Invariant("projective line order"));
            }
            let (c, d) = self.symbol(i);
            let (c, d) = (c as i64, d as i64);
            // As in Space._build, sigma then eta for each symbol. The
            // paths already carry the signs and kill the zero classes.
            let mut union = |j| {
                let r = root(&mut parent, i);
                parent[r] = root(&mut parent, j);
            };
            union(self.p1.index(d, -c));
            if sign != 0 {
                union(self.p1.index(-c, d));
            }
        }
        let mut modular = true;
        let mut pivots: Vec<Row> = vec![vec![]; dim];
        let mut kept = Vec::with_capacity(dim);
        for i in (0..n).rev() {
            check();
            if kept.len() == dim {
                break;
            }
            if parent[i] != i {
                continue;
            }
            let (a, b, m) = self.paths[i];
            if m == 0 || a == b {
                continue;
            }
            // Scaling by m cannot affect independence.
            let mut row = self.path_row(a, b);
            // A generator occurs on at most the two paired sides.
            if row.iter().any(|&(_, x)| x.abs() > PRIME / 2) {
                modular = false;
            }
            // Drop columns already spanned by singletons in one pass.
            row.retain(|&(j, _)| pivots[j].len() != 1);
            while let Some(&(j, _)) = row.first() {
                check();
                if pivots[j].is_empty() {
                    bytes += row.capacity() as u64 * 16;
                    retain_pivot(admit, n, bytes, &mut peak)?;
                    pivots[j] = row;
                    kept.push(i);
                    break;
                }
                row = eliminate(&row, 0, &pivots[j], &mut modular)?;
            }
        }
        // The triangular rows certify det(B) != 0 over Q.
        if kept.len() != dim {
            return Err(Error::Invariant("Manin basis rank"));
        }
        kept.reverse();
        Ok(kept)
    }
}

#[test]
fn dependent_only_modulo_prime() {
    let mut modular = true;
    let r = eliminate(
        &vec![(0, 1), (1, PRIME / 2)],
        0,
        &vec![(0, 2), (1, -1)],
        &mut modular,
    )
    .unwrap();
    assert!(!modular);
    assert_eq!(r, [(1, 1)]);
}
